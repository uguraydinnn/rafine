// Dosya okuyucu: .xlsx ve .csv dosyalarını satır dizilerine çevirir.
// Dış kitaplık kullanmaz; dosya tarayıcının içinde okunur, hiçbir yere gönderilmez.
// Eski .xls biçimi desteklenmez.

// Dosyayı okur: [{ ad: sayfa adı, satirlar: [[hücre, ...], ...] }]
export async function dosyaOku(ad, tampon) {
  const bayt = new Uint8Array(tampon);
  if (bayt[0] === 0x50 && bayt[1] === 0x4b) return xlsxOku(tampon);
  if (bayt[0] === 0xd0 && bayt[1] === 0xcf) {
    throw new Error("Eski Excel biçimi (.xls) okunamıyor. Dosyayı Excel'de açıp “Excel Çalışma Kitabı (.xlsx)” olarak kaydedin.");
  }
  return [{ ad: "", satirlar: csvOku(metneCevir(bayt)) }];
}

// ---------------------------------------------------------------- CSV

function metneCevir(bayt) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bayt);
  } catch {
    return new TextDecoder("windows-1254").decode(bayt); // Türkçe Windows'un eski kodlaması
  }
}

export function csvOku(metin) {
  metin = metin.replace(/^﻿/, "");
  const ilk = metin.split(/\r?\n/, 8).join("\n");
  const say = (a) => ilk.split(a).length - 1;
  const ayirici = [";", "\t", ",", "|"].sort((a, b) => say(b) - say(a))[0];
  const satirlar = [];
  let satir = [], hucre = "", tirnakta = false;
  for (let i = 0; i < metin.length; i++) {
    const c = metin[i];
    if (tirnakta) {
      if (c === '"') {
        if (metin[i + 1] === '"') { hucre += '"'; i++; } else tirnakta = false;
      } else hucre += c;
    } else if (c === '"' && hucre === "") tirnakta = true;
    else if (c === ayirici) { satir.push(hucre); hucre = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && metin[i + 1] === "\n") i++;
      satir.push(hucre); satirlar.push(satir); satir = []; hucre = "";
    } else hucre += c;
  }
  if (hucre !== "" || satir.length) { satir.push(hucre); satirlar.push(satir); }
  return satirlar.map((s) => s.map((h) => h.trim()));
}

// ---------------------------------------------------------------- XLSX

async function zipAc(tampon) {
  const g = new DataView(tampon);
  let son = -1;
  for (let i = g.byteLength - 22; i >= Math.max(0, g.byteLength - 66000); i--) {
    if (g.getUint32(i, true) === 0x06054b50) { son = i; break; }
  }
  if (son < 0) throw new Error("Dosya bozuk ya da Excel dosyası değil.");
  const adet = g.getUint16(son + 10, true);
  let p = g.getUint32(son + 16, true);
  const cozucu = new TextDecoder("utf-8");
  const dosyalar = new Map();
  for (let i = 0; i < adet; i++) {
    if (g.getUint32(p, true) !== 0x02014b50) break;
    const yontem = g.getUint16(p + 10, true);
    const boyut = g.getUint32(p + 20, true);
    const adUz = g.getUint16(p + 28, true), ekUz = g.getUint16(p + 30, true), notUz = g.getUint16(p + 32, true);
    const yerel = g.getUint32(p + 42, true);
    const ad = cozucu.decode(new Uint8Array(tampon, p + 46, adUz));
    dosyalar.set(ad, async () => {
      const bas = yerel + 30 + g.getUint16(yerel + 26, true) + g.getUint16(yerel + 28, true);
      const ham = new Uint8Array(tampon, bas, boyut);
      if (yontem === 0) return cozucu.decode(ham);
      if (yontem !== 8) throw new Error("Dosya okunamadı. Excel'de açıp .xlsx olarak yeniden kaydedin.");
      const akis = new Blob([ham]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return cozucu.decode(await new Response(akis).arrayBuffer());
    });
    p += 46 + adUz + ekUz + notUz;
  }
  return dosyalar;
}

const VARLIK = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function xmlCoz(m) {
  return m.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (tum, k) => {
    if (k[0] === "#") return String.fromCodePoint(k[1] === "x" ? parseInt(k.slice(2), 16) : Number(k.slice(1)));
    return VARLIK[k] ?? tum;
  });
}

function oznitelik(etiket, ad) {
  const m = new RegExp(`(?:^|\\s)${ad}="([^"]*)"`).exec(etiket);
  return m ? xmlCoz(m[1]) : null;
}

function metinler(xml) {
  // <t> parçalarını birleştirir; okunuş notları (<rPh>) atlanır.
  let m, cikti = "";
  const temiz = xml.replace(/<rPh[\s\S]*?<\/rPh>/g, "");
  const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
  while ((m = re.exec(temiz))) cikti += xmlCoz(m[1]);
  return cikti;
}

function sutunNo(ref) {
  let n = 0;
  for (const c of ref) {
    const k = c.charCodeAt(0);
    if (k < 65 || k > 90) break;
    n = n * 26 + (k - 64);
  }
  return n - 1;
}

async function xlsxOku(tampon) {
  const zip = await zipAc(tampon);
  const al = async (ad) => (zip.has(ad) ? zip.get(ad)() : null);
  const kitap = await al("xl/workbook.xml");
  const iliski = await al("xl/_rels/workbook.xml.rels");
  if (!kitap || !iliski) throw new Error("Bu bir Excel çalışma kitabı değil.");

  const ortak = [];
  const ortakXml = await al("xl/sharedStrings.xml");
  if (ortakXml) {
    const re = /<si>([\s\S]*?)<\/si>|<si\/>/g;
    let m;
    while ((m = re.exec(ortakXml))) ortak.push(m[1] ? metinler(m[1]) : "");
  }

  const hedef = {};
  for (const m of iliski.matchAll(/<Relationship\b[^>]*>/g)) hedef[oznitelik(m[0], "Id")] = oznitelik(m[0], "Target");

  const sayfalar = [];
  for (const m of kitap.matchAll(/<sheet\b[^>]*>/g)) {
    const t = hedef[oznitelik(m[0], "r:id")];
    if (!t) continue;
    const xml = await al(t.startsWith("/") ? t.slice(1) : "xl/" + t);
    if (!xml) continue;
    const satirlar = [];
    for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const satir = [];
      for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = oznitelik(c[1], "r");
        const i = ref ? sutunNo(ref) : satir.length;
        while (satir.length < i) satir.push("");
        const tur = oznitelik(c[1], "t");
        const govde = c[2] || "";
        const v = /<v>([\s\S]*?)<\/v>/.exec(govde);
        let deger = "";
        if (tur === "s") deger = v ? ortak[Number(v[1])] ?? "" : "";
        else if (tur === "inlineStr") deger = metinler(govde);
        else if (v) deger = tur === "str" ? xmlCoz(v[1]) : sayiMi(v[1]);
        satir.push(typeof deger === "string" ? deger.trim() : deger);
      }
      satirlar.push(satir);
    }
    sayfalar.push({ ad: oznitelik(m[0], "name") || "", satirlar });
  }
  return sayfalar;
}

function sayiMi(m) {
  const n = Number(m);
  return m !== "" && Number.isFinite(n) ? n : xmlCoz(m);
}

// Dosya okuyucu: .xlsx, eski .xls ve .csv dosyalarını satır dizilerine çevirir.
// Dış kitaplık kullanmaz; dosya tarayıcının içinde okunur, hiçbir yere gönderilmez.

// Dosyayı okur: [{ ad: sayfa adı, satirlar: [[hücre, ...], ...] }]
export async function dosyaOku(ad, tampon) {
  const bayt = new Uint8Array(tampon);
  if (bayt[0] === 0x50 && bayt[1] === 0x4b) return xlsxOku(tampon);
  // Rapor önizleme belgesi (.prnx): gzip ile sıkıştırılmış ya da düz XML.
  if (bayt[0] === 0x1f && bayt[1] === 0x8b) {
    const acik = new Uint8Array(await new Response(new Blob([tampon]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    const metin = new TextDecoder("utf-8").decode(acik);
    if (metin.includes("<PreviewSerializer")) return prnxOku(metin);
    return [{ ad: "", satirlar: csvOku(metin) }];
  }
  if (bayt[0] === 0x3c || (bayt[0] === 0xef && bayt[3] === 0x3c)) {
    const metin = new TextDecoder("utf-8").decode(bayt);
    if (metin.includes("<PreviewSerializer")) return prnxOku(metin);
  }
  if (bayt[0] === 0xd0 && bayt[1] === 0xcf) {
    try { return xlsOku(tampon); }
    catch (hata) {
      if (/şifre/.test(hata.message)) throw hata;
      console.error(hata);
      throw new Error("Eski Excel dosyası (.xls) okunamadı. Dosyayı Excel'de açıp “Excel Çalışma Kitabı (.xlsx)” olarak kaydedin.");
    }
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

// ---------------------------------------------------------------- eski Excel (.xls, BIFF)

// .xls bir "bileşik belge"dir: içinde küçük bir dosya sistemi, onun içinde de "Workbook" akışı durur.
// Akış kayıt kayıt okunur; hücre değerleri (metin, sayı) satır dizilerine yerleştirilir. Biçim, formül metni ve grafikler atlanır.
function xlsOku(tampon) {
  const d = new Uint8Array(tampon), g = new DataView(tampon);
  const u16 = (o) => g.getUint16(o, true), u32 = (o) => g.getUint32(o, true);
  const SON = 0xfffffffc;
  const ssz = 1 << u16(30), msz = 1 << u16(32);
  const nfat = u32(44), dizinBas = u32(48), kesim = u32(56), miniBas = u32(60), difBas = u32(68);
  const yer = (n) => 512 + n * ssz;
  const birles = (parcalar) => {
    const out = new Uint8Array(parcalar.reduce((t, p) => t + p.length, 0));
    let o = 0; for (const p of parcalar) { out.set(p, o); o += p.length; }
    return out;
  };
  const difat = [];
  for (let i = 0; i < 109; i++) difat.push(u32(76 + 4 * i));
  for (let s = difBas, tur = 0; s < SON && tur < 100000; tur++) {
    for (let i = 0; i < ssz / 4 - 1; i++) difat.push(u32(yer(s) + 4 * i));
    s = u32(yer(s) + ssz - 4);
  }
  const fat = [];
  for (const f of difat.slice(0, nfat)) if (f < SON) for (let i = 0; i < ssz / 4; i++) fat.push(u32(yer(f) + 4 * i));
  const zincir = (bas) => {
    const p = [];
    for (let s = bas, tur = 0; s < SON && tur <= fat.length; tur++) { p.push(d.subarray(yer(s), yer(s) + ssz)); s = fat[s]; }
    return birles(p);
  };
  const dizin = zincir(dizinBas), dg = new DataView(dizin.buffer, dizin.byteOffset, dizin.byteLength);
  const girisler = [];
  for (let o = 0; o + 128 <= dizin.length; o += 128) {
    const n = dg.getUint16(o + 64, true);
    girisler.push({ ad: new TextDecoder("utf-16le").decode(dizin.subarray(o, o + Math.max(0, n - 2))), tur: dizin[o + 66], bas: dg.getUint32(o + 116, true), boy: dg.getUint32(o + 120, true) });
  }
  const kitap = girisler.find((x) => x.tur === 2 && (x.ad === "Workbook" || x.ad === "Book"));
  if (!kitap) throw new Error("Workbook akışı yok");
  let w;
  if (kitap.boy < kesim) {
    const mini = zincir(girisler[0].bas), miniFat = [];
    for (let s = miniBas, tur = 0; s < SON && tur <= fat.length; tur++) { for (let i = 0; i < ssz / 4; i++) miniFat.push(u32(yer(s) + 4 * i)); s = fat[s]; }
    const p = [];
    for (let s = kitap.bas, tur = 0; s < SON && tur <= miniFat.length; tur++) { p.push(mini.subarray(s * msz, (s + 1) * msz)); s = miniFat[s]; }
    w = birles(p).subarray(0, kitap.boy);
  } else w = zincir(kitap.bas).subarray(0, kitap.boy);

  const wg = new DataView(w.buffer, w.byteOffset, w.byteLength);
  const kayitlar = [];
  for (let p = 0; p + 4 <= w.length;) { const t = wg.getUint16(p, true), n = wg.getUint16(p + 2, true); kayitlar.push([t, p + 4, n]); p += 4 + n; }
  const r16 = (o) => wg.getUint16(o, true), r32 = (o) => wg.getUint32(o, true);
  const dar = (o, n, eski) => (eski ? new TextDecoder("windows-1254").decode(w.subarray(o, o + n)) : String.fromCharCode(...w.subarray(o, o + n)));
  const genis = (o, n) => new TextDecoder("utf-16le").decode(w.subarray(o, o + 2 * n));
  const rk = (v) => {
    let x;
    if (v & 2) x = (v | 0) >> 2;
    else { const t = new DataView(new ArrayBuffer(8)); t.setUint32(4, v & 0xfffffffc, true); x = t.getFloat64(0, true); }
    return v & 1 ? x / 100 : x;
  };

  // Ortak metin tablosu (SST): metinler kayıt sınırını aşıp CONTINUE kayıtlarında sürebilir.
  const sst = [];
  for (let i = 0; i < kayitlar.length; i++) {
    if (kayitlar[i][0] !== 0x00fc) continue;
    const parca = [kayitlar[i]];
    while (i + 1 < kayitlar.length && kayitlar[i + 1][0] === 0x003c) parca.push(kayitlar[++i]);
    let pi = 0, po = parca[0][1] + 8;
    const bitis = () => parca[pi][1] + parca[pi][2];
    const ilerle = () => { while (po >= bitis() && pi + 1 < parca.length) { pi++; po = parca[pi][1]; } };
    const atla = (n) => { while (n > 0) { ilerle(); const k = Math.min(n, bitis() - po); if (k <= 0) break; po += k; n -= k; } };
    const toplam = r32(parca[0][1] + 4);
    for (let s = 0; s < toplam; s++) {
      ilerle();
      if (po + 3 > bitis()) break;
      const cch = r16(po), bayrak = w[po + 2]; po += 3;
      let nrun = 0, ek = 0;
      if (bayrak & 8) { nrun = r16(po); po += 2; }
      if (bayrak & 4) { ek = r32(po); po += 4; }
      let metin = "", kalan = cch, cift = bayrak & 1;
      while (kalan > 0) {
        if (po >= bitis()) { if (pi + 1 >= parca.length) break; pi++; po = parca[pi][1]; cift = w[po] & 1; po++; }
        const k = Math.min(kalan, Math.floor((bitis() - po) / (cift ? 2 : 1)));
        if (k <= 0) { po = bitis(); continue; }
        metin += cift ? genis(po, k) : dar(po, k);
        po += k * (cift ? 2 : 1); kalan -= k;
      }
      atla(4 * nrun + ek);
      sst.push(metin);
    }
  }

  const adlar = [], sayfalar = [];
  let akis = -1, hucre = null, biff8 = true, sonFormul = null;
  for (const [t, o, n] of kayitlar) {
    if (t === 0x002f) throw new Error("Dosya şifreli; şifresini kaldırıp yeniden deneyin.");
    if (t === 0x0085) { const c = w[o + 6]; adlar.push(biff8 ? (w[o + 7] & 1 ? genis(o + 8, c) : dar(o + 8, c)) : dar(o + 7, c, true)); continue; }
    if (t === 0x0809) {
      if (akis === -1) biff8 = r16(o) >= 0x0600;
      akis++;
      hucre = akis > 0 && r16(o + 2) === 0x0010 ? new Map() : null;
      if (hucre) sayfalar.push({ ad: adlar[akis - 1] || "", hucre });
      continue;
    }
    if (!hucre || (n < 6 && t !== 0x0207)) continue; // 0x0207: kısa formül metni
    const koy = (r, c, v) => hucre.set(r * 16384 + c, v);
    const r = r16(o), c = r16(o + 2);
    if (t === 0x00fd) koy(r, c, sst[r32(o + 6)] ?? "");
    else if (t === 0x0203) koy(r, c, wg.getFloat64(o + 6, true));
    else if (t === 0x027e) koy(r, c, rk(r32(o + 6)));
    else if (t === 0x00bd) { for (let k = 0; 4 + 6 * k + 6 <= n - 2; k++) koy(r, c + k, rk(r32(o + 4 + 6 * k + 2))); }
    else if (t === 0x0204) { const cch = r16(o + 6); koy(r, c, biff8 ? (w[o + 8] & 1 ? genis(o + 9, cch) : dar(o + 9, cch)) : dar(o + 8, cch, true)); }
    else if (t === 0x0006) {
      if (r16(o + 12) !== 0xffff) koy(r, c, wg.getFloat64(o + 6, true));
      else if (w[o + 6] === 0) sonFormul = [r, c]; // metin sonucu bir sonraki STRING kaydında
    } else if (t === 0x0207 && sonFormul) {
      const cch = r16(o); koy(sonFormul[0], sonFormul[1], biff8 ? (w[o + 2] & 1 ? genis(o + 3, cch) : dar(o + 3, cch)) : dar(o + 2, cch, true)); sonFormul = null;
    }
  }
  return sayfalar.map(({ ad, hucre }) => {
    const satirlar = [];
    for (const [k, v] of hucre) {
      const r = Math.floor(k / 16384), c = k % 16384;
      while (satirlar.length <= r) satirlar.push([]);
      const satir = satirlar[r];
      while (satir.length < c) satir.push("");
      satir[c] = typeof v === "string" ? v.trim() : v;
    }
    return { ad, satirlar };
  });
}

// ---------------------------------------------------------------- rapor önizleme belgesi (.prnx)

// Bazı eczane yazılımları raporu Excel yerine "baskı önizleme" belgesi olarak kaydeder. Belgede hücreler
// sayfadaki konumlarıyla (Rect="x,y,genişlik,yükseklik") durur; aynı y'deki hücreler bir satırdır, x sırası sütundur.
function prnxOku(metin) {
  const oz = (s, ad) => { const m = new RegExp(`\\s${ad}="([^"]*)"`).exec(s); return m ? xmlCoz(m[1]) : null; };
  const hucreler = (parca) => [...parca.matchAll(/<Item\d+ BrickType="XE(?:Text|CheckBox)"[^>]*>/g)].map((m) => {
    const r = (oz(m[0], "Rect") || "0,0").split(",").map(Number);
    const tur = oz(m[0], "TextValue_type") || oz(m[0], "Value_type") || "";
    const ham = oz(m[0], "TextValue") ?? oz(m[0], "Text") ?? oz(m[0], "Value") ?? "";
    const sayi = /Int|Decimal|Double|Single/.test(tur) && ham !== "" && Number.isFinite(Number(ham));
    return { x: r[0], y: r[1], v: sayi ? Number(ham) : String(ham).trim() };
  });
  const satirla = (liste) => {
    const y = new Map();
    for (const h of liste) { if (!y.has(h.y)) y.set(h.y, []); y.get(h.y).push(h); }
    return [...y.entries()].sort((a, b) => a[0] - b[0]).map(([, s]) => s.sort((a, b) => a.x - b.x));
  };
  // Sütun yerleri başlıktan alınır; veri hücresi en yakın başlığın sütununa konur (boş hücre atlanmış olabilir).
  const ortak = /<SharedBricks>([\s\S]*?)<\/SharedBricks>/.exec(metin);
  const baslik = ortak ? hucreler(ortak[1]).sort((a, b) => a.x - b.x) : [];
  const satirlar = baslik.length ? [baslik.map((h) => h.v)] : [];
  for (const sayfa of metin.matchAll(/<Page\d+ [\s\S]*?<\/Page\d+>/g)) {
    for (const s of satirla(hucreler(sayfa[0]))) {
      if (!baslik.length) { satirlar.push(s.map((h) => h.v)); continue; }
      const satir = baslik.map(() => "");
      for (const h of s) {
        let en = 0;
        baslik.forEach((b, i) => { if (Math.abs(b.x - h.x) < Math.abs(baslik[en].x - h.x)) en = i; });
        satir[en] = h.v;
      }
      satirlar.push(satir);
    }
  }
  return [{ ad: "", satirlar }];
}

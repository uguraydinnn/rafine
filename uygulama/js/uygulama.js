// Arayüz: veriyi yükler, çekirdeğin ürettiği listeleri ekrana döker.
// Veri tarayıcının içinde kalır; hiçbir yere gönderilmez.

import {
  VARSAYILAN_AYAR, VARSAYILAN_IADE_FILTRESI, katalogHazirla, modelKur, urunFormu, ozet, abcOzeti, iadeListesi, siparisVeAlma, kritikStokListesi,
  rafBekleyen, urunAra, ayMetni, stokListesi, hareketsizListesi, miadListesi,
  aylikMaliyet, karlilikListesi, nakitAkisi, siparisButcesi, kampanyaButcesi, kampanyaDegerlendir, sureListesi, durduListesi, fazlaStokListesi, eritListesi, karliMuadilListesi, takasListesi,
} from "./cekirdek.js";
import { birlestir, eksikler } from "./iceAktar.js";
import { depoAl, depoYaz, depoSil } from "./depo.js";
import { yuklemeAc } from "./yukle.js";

const DEPO = "ecza.ayar.v1";
const SATIR_SINIRI = 150;

const durum = {
  model: null, katalog: null, eczane: null,
  parcalar: null, // kullanıcının yüklediği veri (tür -> kayıtlar); null ise örnek veri gösteriliyor
  sekme: "bugun",
  arama: "",
  tumunuGoster: false,
  kampanya: null, // doldurulmakta olan teklif
  sira: null, // { ad, yon } — tablo başlığına tıklanınca; null ise listenin kendi sırası
  ayar: ayarOku(),
};

// ---------------------------------------------------------------- yardımcılar

function h(etiket, ozellik = {}, ...cocuklar) {
  const el = document.createElement(etiket);
  for (const [k, v] of Object.entries(ozellik)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "checked" || k === "value" || k === "hidden" || k === "selected") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of cocuklar.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

const para = (x) => x.toLocaleString("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 });
const sayi = (x) => x.toLocaleString("tr-TR");
const AYLAR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const miadYaz = (m) => { if (!m) return "bilinmiyor"; const [y, a] = m.split("-"); return `${AYLAR[a - 1]} ${y}`; };
// Miad raporunda görünmeyen ilaç: miadı raporun son ayından sonradır ("en az" bilgisi).
const miadS = (s) => (s.miad ? miadYaz(s.miad) + (s.sonrasi ? " ya da sonrası" : "") : "bilinmiyor");
const bugunIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const kisaTarih = (iso) => { const [y, a, g] = iso.split("-"); return `${Number(g)} ${AYLAR[a - 1]} ${y}`; };
const tarihYaz = (d) => d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function ayarOku() {
  try {
    return ayarDuzelt(JSON.parse(localStorage.getItem(DEPO) || "null") || {});
  } catch {
    return ayarDuzelt({});
  }
}

// Eksik ya da bozuk alanları varsayılanla tamamlar (eski kayıtlar ve yedekler için).
// Bu iki ayarda 0 anlamlıdır: "hiç ek iş" ve "küçük iş ayrımı yok".
const SIFIR_OLUR = ["hedefEkIs", "kucukIsTutar"];
function ayarDuzelt(ham) {
  const esik = {};
  for (const [k, v] of Object.entries(ham.esik || {})) {
    if (k in VARSAYILAN_AYAR && v !== "" && v !== null && Number.isFinite(Number(v)) && (Number(v) > 0 || (Number(v) === 0 && SIFIR_OLUR.includes(k)))) esik[k] = Number(v);
  }
  const depoKurali = {};
  for (const [k, v] of Object.entries(ham.depoKurali || {})) {
    if (v !== "" && Number.isFinite(Number(v)) && Number(v) >= 0) depoKurali[String(k)] = Number(v);
  }
  const filtre = { ...VARSAYILAN_IADE_FILTRESI, ...(ham.filtre || {}) };
  const BOLUMLER = ["hepsi", "ilac", "ilacDisi"];
  const bolum = BOLUMLER.includes(ham.bolum) ? ham.bolum : BOLUMLER.includes(filtre.tur) ? filtre.tur : "hepsi";
  filtre.tur = "hepsi";
  return {
    bolum,
    filtre,
    kayitli: Array.isArray(ham.kayitli) ? ham.kayitli : [],
    kampanyalar: Array.isArray(ham.kampanyalar) ? ham.kampanyalar.filter((k) => k && k.barkod) : [],
    adimlar: ham.adimlar && typeof ham.adimlar === "object" && Array.isArray(ham.adimlar.bitti) ? ham.adimlar : { gun: "", bitti: [], su: "" },
    gecmis: ham.gecmis && typeof ham.gecmis === "object" && !Array.isArray(ham.gecmis) ? ham.gecmis : {},
    notlar: Array.isArray(ham.notlar) ? ham.notlar.filter((n) => n && n.tarih && n.metin) : [],
    nakit: { kasa: "", gunlukPesin: "", ...(ham.nakit || {}), kalemler: Array.isArray(ham.nakit?.kalemler) ? ham.nakit.kalemler : [] },
    iadeEdilmez: Array.isArray(ham.iadeEdilmez) ? ham.iadeEdilmez.map(String) : [],
    esik, depoKurali,
    varsayilanDepo: typeof ham.varsayilanDepo === "string" ? ham.varsayilanDepo.trim().slice(0, 60) : "",
    eslesme: ham.eslesme && typeof ham.eslesme === "object" ? ham.eslesme : {},
  };
}

// İlaç ve ilaç dışı ayrı takip: seçilen bölüm bütün listeleri, Bugün'ü ve özet kutusunu süzer.
// Katalogda olmayan ürün ilaç dışı sayılır. Nakit akışı ve kampanyalar ortak kasadan çıktığı için süzülmez.
const bolumUyar = (u) => { const b = durum.ayar.bolum; return b === "hepsi" || ((u && u.tur === "ilac") ? "ilac" : "ilacDisi") === b; };
let gorunumOnbellek = null;
function gorunumModeli() {
  const m = durum.model, b = durum.ayar.bolum;
  if (b === "hepsi") return m;
  if (gorunumOnbellek && gorunumOnbellek.m === m && gorunumOnbellek.b === b) return gorunumOnbellek.v;
  const v = { ...m, urunler: m.urunler.filter(bolumUyar) };
  gorunumOnbellek = { m, b, v };
  return v;
}

// Dosyalarda depo yoksa eczacının girdiği depo, deposu bilinmeyen her ürüne yazılır (yalnız kendi verisinde).
function modeliKur() {
  const vd = durum.parcalar ? durum.ayar.varsayilanDepo : "";
  const eczane = vd ? { ...durum.eczane, varsayilanDepo: vd, stok: durum.eczane.stok.map((s) => (s.depo ? s : { ...s, depo: vd })) } : durum.eczane;
  durum.model = modelKur(eczane, durum.katalog, { ...VARSAYILAN_AYAR, ...durum.ayar.esik });
}
const DEPO_ONERI = ["Alliance Healthcare", "Selçuk Ecza Deposu"];
const depoOneriListesi = () => h("datalist", { id: "depoOneri" }, [...new Set([...DEPO_ONERI, ...(durum.model?.depolar || [])])].map((d) => h("option", { value: d })));
// Depo bilgisi olmayan kendi verisinde, depoya göre çalışan listelerin başında tek satırlık soru.
function depoSorusu() {
  if (!durum.parcalar || durum.ayar.varsayilanDepo || durum.model.depolar.length) return null;
  const giris = h("input", { type: "text", id: "depoAdi", list: "depoOneri", maxlength: "60", placeholder: "ör. Alliance Healthcare", "aria-describedby": "depoSoru",
    oninput: () => { hata.hidden = true; giris.removeAttribute("aria-invalid"); giris.setAttribute("aria-describedby", "depoSoru"); } });
  const hata = h("p", { class: "alan-hata", id: "depoHata", role: "alert", hidden: true }, "Depo adını yazın ya da listeden seçin.");
  const kaydet = (e) => {
    e.preventDefault();
    const ad = giris.value.trim();
    if (!ad) { hata.hidden = false; giris.setAttribute("aria-invalid", "true"); giris.setAttribute("aria-describedby", "depoSoru depoHata"); giris.focus(); return; }
    durum.ayar.varsayilanDepo = ad; ayarYaz(); veriyiGoster();
    document.getElementById("panel").focus({ preventScroll: true });
    bildir(`Deposu bilinmeyen ürünler “${ad}” sayıldı. Başka depodan aldıklarınız için Ayarlar'dan değiştirebilirsiniz.`);
  };
  return h("form", { class: "uyari depo-soru", onsubmit: kaydet },
    h("p", { id: "depoSoru" }, h("strong", {}, "Dosyalarınızda depo bilgisi yok. "), "Ürünleri çoğunlukla hangi depodan alıyorsunuz? Sipariş ve iadeler o depoya göre gruplanır, depo iade kuralı uygulanır."),
    h("div", { class: "depo-soru-satir" }, h("label", { class: "depo-etiket", for: "depoAdi" }, "Depo adı"), giris, depoOneriListesi(), h("button", { class: "dugme", type: "submit" }, "Kaydet")), hata);
}

// Aynı araç iki sekmede açıksa kayıtlar birbirini ezmesin: yalnız değişen kayıt yazılır,
// öbür sekmenin yazdığı kayıt "storage" olayıyla okunur ve ekran yenilenir.
let sonYazilan = null;
window.addEventListener("storage", (e) => {
  if (e.key !== DEPO || !e.newValue || e.newValue === sonYazilan) return;
  try { durum.ayar = ayarDuzelt(JSON.parse(e.newValue)); } catch { return; }
  sonYazilan = e.newValue;
  if (!durum.model || durum.sekme === "ayar" || durum.sekme === "yukle") return;
  modeliKur(); ciz();
});
function ayarYaz() {
  const metin = JSON.stringify(durum.ayar);
  if (metin === sonYazilan) return;
  try { localStorage.setItem(DEPO, metin); sonYazilan = metin; }
  catch (hata) {
    console.error(hata);
    if (!durum.kayitUyarildi) { durum.kayitUyarildi = true;
      setTimeout(() => bildir("İşaretler, notlar ve ayarlar bu tarayıcıya kaydedilemiyor (tarayıcının deposu dolu ya da kapalı). Sayfayı kapatınca kaybolurlar; Ayarlar'dan yedek alın.", null, "", true), 0); }
  }
}

// ---------------------------------------------------------------- yükleme

async function baslat() {
  try {
    durum.katalog = katalogHazirla(await fetch("../veri/urunler.json").then(jsonAl));
    let kayitli = null;
    try { kayitli = await depoAl("parcalar"); } catch { /* depolama kapalıysa örnek veriyle devam */ }
    if (kayitli && Object.keys(kayitli).length) {
      durum.parcalar = kayitli;
      durum.eczane = birlestir(kayitli, durum.katalog, bugunIso());
    } else {
      durum.eczane = await fetch("ornek/ornek-eczane.json").then(jsonAl);
    }
  } catch (hata) {
    const kutu = document.getElementById("hata");
    console.error(hata);
    kutu.textContent = "Sayfa açılamadı: gerekli dosyalar okunamadı. Sayfayı yenileyin; düzelmezse aracı size veren kişiye haber verin.";
    kutu.hidden = false;
    document.getElementById("eczaneBilgi").textContent = "";
    return;
  }
  const s = durum.katalog.surum;
  document.getElementById("altBilgi").textContent =
    `Katalogda ${sayi(durum.katalog.urunSayisi)} ilaç var; ilaç dışı ürünler dosyanızdaki adıyla görünür. Katalog TİTCK ve SGK EK-4/A listelerinden, ${/^\d{4}-\d{2}-\d{2}/.test(s.hazirlanma) ? kisaTarih(s.hazirlanma.slice(0, 10)) : s.hazirlanma} tarihinde hazırlandı. ` +
    "Bekleme maliyeti: stokta duran paranın başka yerde kazandıracağı tutar. Veriler bu bilgisayarda işlenir, dışarı gönderilmez. " +
    `${SURUM}. Yanlış ya da eksik bir şey görürseniz ekranın fotoğrafını çekip aracı size veren kişiye iletin.`;
  veriyiGoster();
}

// Deneme sürümü: geri bildirimde hangi sürümün görüldüğü bilinsin. Yayına her çıkışta güncellenir.
const SURUM = "Deneme sürümü 1 (18 Aralık 2026)";

// Veri değişince (ilk açılış, dosya yükleme, veriyi silme) ekranı baştan kurar.
function veriyiGoster() {
  modeliKur();
  const e = durum.model.eczane;
  // Logo yanında yalnız "Yükleniyor…" yazar; eczane adı ve veri tarihi burada gösterilmez (sahip kararı, 15 Aralık 2026).
  document.getElementById("eczaneBilgi").textContent = "";
  // Veri yüklenmemişken asıl iş veri yüklemektir (dolu düğme); yüklendikten sonra sessizleşir, sayfanın asıl düğmesi öne çıkar.
  const bilgi = document.getElementById("veriBilgi");
  bilgi.hidden = false;
  bilgi.classList.toggle("ornek", !durum.parcalar);
  if (!durum.parcalar) {
    bilgi.classList.remove("eski");
    bilgi.replaceChildren(h("div", {}, h("strong", {}, "Bu, örnek bir eczanenin verisi. "),
      h("span", { class: "ornek-uzun" }, "Rakamlar, işler ve tarih size ait değil; aracın nasıl çalıştığını göstermek için. "),
      h("button", { class: "baglanti", type: "button", onclick: () => ekranAc("yukle") }, "Kendi dosyanızı yükleyin")));
  }
  if (durum.parcalar) {
    const adlar = { stok: "Stok", satis: "Satışlar", alis: "Alışlar", hareket: "Hareketler", siparis: "Siparişler", miad: "Miad listesi" };
    const uyarilar = eksikler(durum.parcalar, { ...durum.eczane, varsayilanDepo: durum.ayar.varsayilanDepo });
    // Stok dosyası bir günden eskiyse öneriler o günün stoğuna dayanır: açıkça söylenir.
    const stokTarihi = durum.parcalar.stok?.tarih;
    const gecen = stokTarihi ? Math.round((new Date(bugunIso()) - new Date(stokTarihi)) / 86400000) : 0;
    bilgi.classList.toggle("eski", gecen >= 1);
    bilgi.replaceChildren(...[
      gecen >= 1 ? h("p", { class: "eski-veri" }, h("strong", {}, `Stok dosyası ${gecen === 1 ? "dün" : `${sayi(gecen)} gün önce`} yüklendi. `),
        "Öneriler o günün stoğuna göre; bugünkü dosyayı yükleyin. ",
        h("button", { class: "baglanti", type: "button", onclick: () => ekranAc("yukle") }, "Yeni dosya yükle")) : null,
      h("div", {}, h("strong", {}, "Kendi veriniz yüklü. "),
        Object.entries(durum.parcalar).map(([tur, p]) => `${adlar[tur]}: ${p.dosya} (${kisaTarih(p.tarih)}, ${sayi(p.kayitlar.length)} satır)`).join(" · "),
        " ", h("button", { class: "baglanti", type: "button", onclick: veriyiSil }, "Veriyi sil, örneğe dön")),
      ...(uyarilar.length ? [h("ul", {}, uyarilar.map((u) => h("li", {}, u)))] : [])].filter(Boolean));
  }
  durum.tumunuGoster = false;
  durum.demetSira = null; durum.demetDurum = null;
  ciz();
}

// Geri dönüşü olmayan işler için onay penceresi: ne olacağını söyler, istenirse önce yedek aldırır.
function onayla({ baslik, metin, tamam, yedek = true }) {
  return new Promise((coz) => {
    const d = h("dialog", { class: "onay", "aria-labelledby": "onayBaslik" });
    const kapat = (v) => { d.close(); d.remove(); coz(v); };
    d.append(h("h2", { id: "onayBaslik" }, baslik), ...[].concat(metin).map((m) => h("p", {}, m)),
      h("div", { class: "onay-dugmeler" },
        yedek ? h("button", { class: "dugme sade", type: "button", onclick: yedekAl }, "Önce yedek al") : null,
        h("span", { class: "ayrac" }),
        h("button", { class: "dugme sade", type: "button", onclick: () => kapat(false) }, "Vazgeç"),
        h("button", { class: "dugme", type: "button", onclick: () => kapat(true) }, tamam)));
    d.addEventListener("cancel", (e) => { e.preventDefault(); kapat(false); });
    document.body.append(d);
    d.showModal();
  });
}

async function veriyiSil() {
  if (!await onayla({ baslik: "Yüklediğiniz veri silinsin mi?", tamam: "Veriyi sil",
    metin: ["Stok, satış ve sipariş verisi bu bilgisayardan silinir ve örnek eczaneye dönülür. Bu geri alınamaz.",
      "Ayarlarınız, notlarınız ve kayıtlı filtreleriniz kalır."] })) return;
  try { await depoSil("parcalar"); } catch { /* yok say */ }
  durum.parcalar = null;
  durum.eczane = await fetch("ornek/ornek-eczane.json").then(jsonAl);
  veriyiGoster();
}

// Ayarlar ve Veri yükle sayfa içinde açılır; kapanınca gelinen listeye dönülür.
function ekranAc(kod) {
  if (durum.sekme !== "ayar" && durum.sekme !== "yukle") durum.onceki = durum.sekme;
  durum.ayarForm = null; durum.yukleEkran = null;
  const once = history.length;
  sec(kod);
  durum.ekranGecmis = history.length > once; // bu ekran için geçmişe kayıt düştüyse kapanırken geri alınır
}
// Ayarlar kaydedilmeden bırakılırsa değişiklik atılmaz: form saklanır, bildirimden tek tıkla geri dönülür.
function ayarBirak() {
  if (durum.sekme !== "ayar" || !durum.ayarKirli || !durum.ayarForm) return;
  const form = durum.ayarForm;
  durum.ayarKirli = false;
  bildir("Ayarlardaki değişiklikler kaydedilmedi.", () => {
    durum.ayarForm = form; durum.ayarKirli = true; durum.sekme = "ayar"; history.replaceState(null, "", "#ayar");
  }, "Ayarlara dön", true);
}
function ekranKapat() {
  ayarBirak();
  durum.ayarForm = null; durum.yukleEkran = null;
  if (durum.ekranGecmis && adrestenSekme() === durum.sekme) { durum.ekranGecmis = false; history.back(); return; }
  sec(durum.onceki && durum.onceki !== "ara" ? durum.onceki : "bugun");
}

function yukleCiz() {
  if (!durum.yukleEkran) {
    durum.yukleEkran = yuklemeAc({
      h, hatirlanan: durum.ayar.eslesme, vazgec: ekranKapat,
    tamam: async (girisler) => {
      const onceki = durum.parcalar, uyarilar = []; // uyarılar "Veri yüklendi" bildirimine eklenir, ayrı bildirimle silinmez
      const yeni = { ...(durum.parcalar || {}) };
      const turler = new Set(girisler.map((g) => g.tur));
      // Satış/alış ayrı dosyalarla "hareketler" dosyası aynı şeyi anlatır; ikisi birden tutulursa çift sayılır.
      if (turler.has("hareket")) { delete yeni.satis; delete yeni.alis; }
      if (turler.has("satis") || turler.has("alis")) delete yeni.hareket;
      for (const tur of turler) {
        let ayni = girisler.filter((g) => g.tur === tur);
        // İki stok dosyası büyük ölçüde aynı ürünleri içeriyorsa aynı stoğun iki dökümüdür: toplanırsa stok ikiye katlanır.
        if (tur === "stok" && ayni.length > 1) {
          // Her dosya kendinden sonrakilerle karşılaştırılır: aynı ürünlerin büyük kısmını içeren eski döküm bırakılır.
          const kalan = ayni.filter((g, i) => !ayni.slice(i + 1).some((s) => {
            const b = new Set(s.kayitlar.map((k) => k.barkod));
            return g.kayitlar.filter((k) => b.has(k.barkod)).length > g.kayitlar.length / 2;
          }));
          const atilan = ayni.filter((g) => !kalan.includes(g));
          if (atilan.length) uyarilar.push(`Stok dosyaları büyük ölçüde aynı ürünleri içeriyor; toplanmadı: ${atilan.map((g) => `“${g.dosya}”`).join(", ")} alınmadı, ${kalan.map((g) => `“${g.dosya}”`).join(", ")} alındı.`);
          ayni = kalan;
        }
        yeni[tur] = { kayitlar: ayni.flatMap((g) => g.kayitlar), dosya: ayni.map((g) => g.dosya).join(", "), tarih: bugunIso() };
      }
      for (const g of girisler) durum.ayar.eslesme[g.anahtar] = g.esleme;
      ayarYaz();
      durum.parcalar = yeni;
      durum.eczane = birlestir(yeni, durum.katalog, bugunIso());
      try { await depoYaz("parcalar", yeni); } catch (hata) {
        console.error(hata);
        uyarilar.push("Veri şu an görünüyor ama tarayıcıya kaydedilemedi (tarayıcının deposu dolu ya da kapalı olabilir); sayfayı kapatırsanız yeniden yüklemeniz gerekir.");
      }
      durum.yukleEkran = null; durum.ayarForm = null;
      durum.sekme = "bugun";
      history.replaceState(null, "", "#bugun");
      veriyiGoster();
      bildir(["Veri yüklendi.", ...uyarilar].join(" "), () => {
        (async () => {
          durum.parcalar = onceki;
          durum.eczane = onceki ? birlestir(onceki, durum.katalog, bugunIso()) : await fetch("ornek/ornek-eczane.json").then(jsonAl);
          try { if (onceki) await depoYaz("parcalar", onceki); else await depoSil("parcalar"); } catch (hata) { console.error(hata); }
          veriyiGoster();
        })();
      }, "Geri al", uyarilar.length > 0);
      window.scrollTo(0, 0);
    },
  }).dugumler;
  }
  return durum.yukleEkran;
}

document.getElementById("veriYukle").addEventListener("click", () => { if (durum.model) ekranAc("yukle"); });

function jsonAl(yanit) {
  if (!yanit.ok) throw new Error(`${yanit.url} (${yanit.status})`);
  return yanit.json();
}

// ---------------------------------------------------------------- çizim

function listeler() {
  const m = durum.model;
  const edilmez = new Set(durum.ayar.iadeEdilmez);
  const { siparis, alma } = siparisVeAlma(m);
  const iade = iadeListesi(m, { ...durum.ayar.filtre, tur: "hepsi" }, edilmez, durum.ayar.depoKurali);
  // Bir ürün için tek öneri: iade listesindeki "durdu"ya, ikisindeki "önce sat" ve "fazla stok"a girmez.
  const gorulen = new Set(iade.map((s) => s.urun.barkod));
  const durdu = durduListesi(m, gorulen, durum.ayar.filtre, edilmez, durum.ayar.depoKurali);
  for (const s of durdu) gorulen.add(s.urun.barkod);
  const takas = takasListesi(m, edilmez, gorulen);
  for (const s of takas) gorulen.add(s.urun.barkod);
  const l = { sure: sureListesi(m, { ...durum.ayar.filtre, tur: "hepsi" }, edilmez, durum.ayar.depoKurali), iade, alma, siparis, raf: rafBekleyen(m), durdu, takas, kampanya: kayitliKampanyalar(siparis.reduce((t, s) => t + s.deger, 0)),
           erit: eritListesi(m, gorulen), fazla: fazlaStokListesi(m, gorulen), karli: karliMuadilListesi(m), kritik: kritikStokListesi(m) };
  // Nakit girilmişse ve önerilerin tamamına yetmiyorsa: parası çıkmayan kalemler "ertele" diye işaretlenir ve sona alınır.
  const n = nakitHesapla(l);
  if (n && !n.butce.yetiyor) {
    for (const s of n.butce.ertele) s.ertele = true;
    siparis.sort((x, y) => (x.ertele ? 1 : 0) - (y.ertele ? 1 : 0));
  }
  if (durum.ayar.bolum === "hepsi") return l;
  // Nakit kontrolü bütün siparişlerle yapıldı ("ertele" işaretleri korunur); gösterilen listeler bölüme göre süzülür.
  const suzulmus = { tum: l };
  for (const [k, v] of Object.entries(l)) {
    suzulmus[k] = Array.isArray(v) ? Object.assign(v.filter((s) => !s.urun || bolumUyar(s.urun)), v.kuralDisi ? { kuralDisi: v.kuralDisi } : {}, v.yavas !== undefined ? { yavas: v.yavas } : {}) : v;
  }
  suzulmus.kampanya = l.kampanya;
  return suzulmus;
}

const SEKMELER = [
  { baslik: "Günlük" },
  { kod: "bugun", ad: "Bugün" },
  { kod: "takvim", ad: "Takvim ve notlar" },
  { kod: "nakit", ad: "Nakit akışı" },
  { kod: "karne", ad: "Haftalık karne" },
  { kod: "kampanya", ad: "Kampanya teklifi" },
  { baslik: "Yapılacaklar" },
  { kod: "sure", ad: "Süresi yaklaşan" },
  { kod: "siparis", ad: "Sipariş ver" },
  { kod: "alma", ad: "Muadili rafta" },
  { kod: "kritik", ad: "Kritik stok" },
  { kod: "durdu", ad: "Satışı durdu" },
  { kod: "iade", ad: "İade et" },
  { kod: "takas", ad: "Takasa çıkar" },
  { kod: "erit", ad: "Önce sat" },
  { kod: "fazla", ad: "Fazla stok" },
  { kod: "karli", ad: "Daha kârlısını ver" },
  { kod: "raf", ad: "Raf bekliyor" },
  { baslik: "Stok dökümü" },
  { kod: "kStok", ad: "Tüm stok" },
  { kod: "kHareketsiz", ad: "Satılmayanlar" },
  { kod: "kMiad", ad: "Miadı yaklaşanlar" },
  { kod: "kKar", ad: "Kârlılık" },
];
// Arama menüde değil, üst şeritteki kutuda durur; yazınca "ara" görünümü açılır.
const SEKME_ADI = { ...Object.fromEntries(SEKMELER.filter((s) => s.kod).map((s) => [s.kod, s.ad])), ara: "Arama sonuçları", ayar: "Ayarlar", yukle: "Veri yükle", terimler: "Terimler" };

const araKutu = document.getElementById("ustAra");
const araEtiket = araKutu.closest("label");
// Arama kutusu Stok dökümünün dört listesinin de başında durur; arama bitince gelinen listeye dönülür.
const STOK_LISTELERI = ["kStok", "kHareketsiz", "kMiad", "kKar"];
const IS_LISTELERI = ["sure", "siparis", "alma", "kritik", "durdu", "iade", "takas", "erit", "fazla", "karli", "raf"];

// Yedek düğmeleri Ayarlar sayfasında durur; düğüm baştan alınır, sayfa çizilirken yerine konur.
const yedekKutu = document.querySelector(".alt-araclar");
yedekKutu.remove();

// Dar ekranda menü, üstteki düğmeyle açılıp kapanır; bir liste seçilince kendiliğinden kapanır.
const kenar = document.getElementById("kenar"), menuDugme = document.getElementById("menuAc");
const menuKapat = () => { kenar.classList.remove("acik"); menuDugme.setAttribute("aria-expanded", "false"); };
document.addEventListener("pointerdown", (e) => { if (kenar.classList.contains("acik") && !kenar.contains(e.target)) menuKapat(); });
kenar.addEventListener("focusout", (e) => { if (kenar.classList.contains("acik") && e.relatedTarget && !kenar.contains(e.relatedTarget)) menuKapat(); });
menuDugme.addEventListener("click", () => menuDugme.setAttribute("aria-expanded", String(kenar.classList.toggle("acik"))));
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && kenar.classList.contains("acik")) { menuKapat(); menuDugme.focus(); } });

// Menü simgeleri: 20 piksellik çizgi simgeler, hepsi aynı kalınlıkta.
const SIMGE = {
  ileri: '<path d="M4 10h12M11.5 5.5L16 10l-4.5 4.5"/>',
  // Ürün formu simgeleri (kutu fotoğrafı yerine): ürünün adından çıkarılır.
  f_tablet: '<ellipse cx="10" cy="8" rx="6.5" ry="3.5"/><path d="M3.5 8v4c0 1.9 2.9 3.5 6.5 3.5s6.5-1.6 6.5-3.5V8"/><path d="M7.5 8h5"/>',
  f_kapsul: '<rect x="3" y="6.5" width="14" height="7" rx="3.5" transform="rotate(-45 10 10)"/><path d="M7.5 7.5l5 5"/>',
  f_surup: '<path d="M8 2.5h4v3l2 2.5v8a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 6 16V8l2-2.5z"/><path d="M6 11.5h8"/>',
  f_enjeksiyon: '<g transform="rotate(45 10 10)"><path d="M8 2h4M10 2v4M7 6h6"/><rect x="7.5" y="6" width="5" height="8"/><path d="M10 14v4M7.5 9h2M7.5 11.5h2"/></g>',
  f_krem: '<path d="M6 3h8l-1 11H7z"/><path d="M7.5 14h5v3h-5z"/>',
  f_damla: '<path d="M10 2.5c3 4 5 6.3 5 9a5 5 0 0 1-10 0c0-2.7 2-5 5-9z"/>',
  f_sprey: '<path d="M6.5 8.5h5V16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 16z"/><path d="M7.5 8.5v-3h3v3M10.5 6.5h2"/><path d="M15 4.5h.01M16.5 6.5h.01M15 8.5h.01"/>',
  f_inhaler: '<path d="M7 2.5h5v8H7z"/><path d="M6 10.5h7l3 6H9l-3-3z"/>',
  f_fitil: '<path d="M7 17V8a3 3 0 0 1 6 0v9z"/>',
  f_sase: '<path d="M5 3h10v14H5z"/><path d="M5 6h10M8.5 11h3"/>',
  f_flaster: '<rect x="2.5" y="6.5" width="15" height="7" rx="2" transform="rotate(-30 10 10)"/><rect x="8.25" y="8.25" width="3.5" height="3.5" transform="rotate(-30 10 10)"/>',
  f_kalem: '<g transform="rotate(45 10 10)"><rect x="7.5" y="2.5" width="5" height="11.5" rx="1.5"/><path d="M8.5 14h3v2h-3zM10 16v2M9 5.5h2v3H9z"/></g>',
  f_kutu: '<path d="M3.5 6.5L10 3l6.5 3.5v7L10 17l-6.5-3.5z"/><path d="M3.5 6.5L10 10l6.5-3.5M10 10v7"/>',
  bugun: '<circle cx="10" cy="10" r="7"/><path d="M7 10.2l2 2 4-4.5"/>',
  bos: '<circle cx="10" cy="10" r="7"/>',
  ok: '<path d="M6 8l4 4 4-4"/>',
  excel: '<path d="M11.5 2.5H5.5a1.5 1.5 0 0 0-1.5 1.5v12a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5V7z"/><path d="M11.5 2.5V7H16"/><path d="M7.5 10.5l4 4M11.5 10.5l-4 4"/>',
  yazdir: '<path d="M6 7.5V3h8v4.5"/><path d="M6 14.5H4.5A1.5 1.5 0 0 1 3 13V9a1.5 1.5 0 0 1 1.5-1.5h11A1.5 1.5 0 0 1 17 9v4a1.5 1.5 0 0 1-1.5 1.5H14"/><path d="M6 11.5h8V17H6z"/>',
  karne: '<path d="M3.5 16.5h13M6 16.5v-5M10 16.5v-9M14 16.5v-12"/>',
  notEkle: '<path d="M4 16l.8-3.6L11.4 5.8a1.4 1.4 0 0 1 2 0l.8.8a1.4 1.4 0 0 1 0 2L7.6 15.2z"/><path d="M15 2.5v5M12.5 5h5"/>',
  notlar: '<path d="M4 16l.8-3.6L13.6 3.6a1.4 1.4 0 0 1 2 0l.8.8a1.4 1.4 0 0 1 0 2L7.6 15.2z"/><path d="M12 5.2l2.8 2.8"/>',
  takvim: '<rect x="3" y="4.5" width="14" height="12.5" rx="2"/><path d="M3 8.5h14M7 3v3M13 3v3"/>',
  nakit: '<path d="M3 15l4.5-4.5 3 3L17 7"/><path d="M13 7h4v4"/>',
  kampanya: '<path d="M3 10.6V4a1 1 0 0 1 1-1h6.6l6.1 6.1a1 1 0 0 1 0 1.4l-5.2 5.2a1 1 0 0 1-1.4 0z"/><path d="M7 7h.01"/>',
  sure: '<circle cx="10" cy="10" r="7"/><path d="M10 6v4l2.5 2"/>',
  siparis: '<circle cx="10" cy="10" r="7"/><path d="M10 7v6M7 10h6"/>',
  alma: '<circle cx="10" cy="10" r="7"/><path d="M7 10h6"/>',
  kritik: '<path d="M4 16.5h12"/><path d="M4 11h12" stroke-dasharray="2 2"/><path d="M7 16.5V7M13 16.5V4"/>',
  durdu: '<circle cx="10" cy="10" r="7"/><path d="M8.2 7.5v5M11.8 7.5v5"/>',
  iade: '<path d="M7 4.5L3.5 8 7 11.5"/><path d="M3.5 8H12a4.25 4.25 0 0 1 0 8.5H8.5"/>',
  erit: '<path d="M10 16.5V4M5 9l5-5 5 5"/>',
  takas: '<path d="M4 7h11.5M12.5 4l3 3-3 3"/><path d="M16 13H4.5M7.5 10l-3 3 3 3"/>',
  fazla: '<path d="M10 3l7 3.5-7 3.5-7-3.5z"/><path d="M3 10l7 3.5 7-3.5M3 13.5L10 17l7-3.5"/>',
  karli: '<path d="M4 7h11.5M12.5 4l3 3-3 3M16 13H4.5M7.5 10l-3 3 3 3"/>',
  raf: '<path d="M3 6.5L10 3l7 3.5v7L10 17l-7-3.5z"/><path d="M3 6.5l7 3.5 7-3.5M10 10v7"/>',
  kStok: '<path d="M7.5 5H17M7.5 10H17M7.5 15H17M3.5 5h.01M3.5 10h.01M3.5 15h.01"/>',
  kHareketsiz: '<path d="M16.5 11.8A7 7 0 0 1 8.2 3.5a7 7 0 1 0 8.3 8.3z"/>',
  kMiad: '<path d="M10 3.5l7.5 13h-15z"/><path d="M10 8.5v3.5M10 14.5h.01"/>',
  kKar: '<circle cx="6.5" cy="6.5" r="2"/><circle cx="13.5" cy="13.5" r="2"/><path d="M15 5L5 15"/>',
};
function simge(kod) {
  const el = h("span", { class: "simge", "aria-hidden": "true" });
  el.innerHTML = `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${SIMGE[kod] || ""}</svg>`;
  return el;
}
let araSayaci = 0;
// Ürün adının başındaki form simgesi; ekran okuyucuya formun adını söyler.
function formSimge(ad) {
  const f = urunFormu(ad), el = simge("f_" + f.kod);
  el.className = "simge form-simge"; el.removeAttribute("aria-hidden");
  el.setAttribute("role", "img"); el.setAttribute("aria-label", f.ad); el.title = f.ad;
  return el;
}
araKutu.addEventListener("input", () => { clearTimeout(araSayaci); araSayaci = setTimeout(araUygula, 120); });
function araUygula() {
  if (!durum.model) return;
  // İş listelerinde (Önce sat, Muadili rafta…) arama o listenin içinde yapılır; sonuç satırındaki bağlantı bütün stoğa taşır.
  if (IS_LISTELERI.includes(durum.sekme)) { durum.listeAra = araKutu.value; ciz(); return; }
  durum.arama = araKutu.value;
  // Kutu boşalınca Tüm stok listesine dönülür; yazı varken sonuçlar aynı yerde gösterilir.
  if (durum.sekme !== "ara") durum.araKaynak = durum.sekme;
  const hedef = araKutu.value.trim() ? "ara" : (durum.araKaynak || "kStok");
  if (durum.sekme !== hedef) sec(hedef); else ciz();
}
document.addEventListener("keydown", (e) => {
  // "/" tuşu aramaya götürür; bir alana yazı yazılırken karışmaz.
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
  e.preventDefault();
  if (durum.sekme === "ayar" || durum.sekme === "yukle") ekranKapat(); // tam sayfa ekranda arama kutusu yok
  if (!araKutu.isConnected && durum.model) sec("kStok"); // arama kutusu Tüm stok listesinin başında durur
  araKutu.focus();
  araKutu.select();
});

// Seçili liste adres çubuğunda durur: sayfa yenilenince ya da bağlantı paylaşılınca aynı liste açılır.
function adrestenSekme() {
  const kod = decodeURIComponent(location.hash.slice(1));
  return SEKME_ADI[kod] ? kod : null;
}
durum.sekme = adrestenSekme() || durum.sekme;
window.addEventListener("hashchange", () => {
  const kod = adrestenSekme() || "bugun";
  if (kod && kod !== durum.sekme && durum.model) { const y = (durum.kaydirma || {})[kod] || 0; sec(kod); window.scrollTo(0, y); document.getElementById(kod === "bugun" ? "karsilama" : "panel").focus({ preventScroll: true }); }
});

// "Listeye geç": iş kartı varsa ilk işe, yoksa sayfanın içeriğine gider (adres değişmez, sayfa değişmez).
document.querySelector(".atla").addEventListener("click", (e) => {
  e.preventDefault();
  const ilk = [...document.querySelectorAll("main .yap")].find((x) => x.offsetParent !== null);
  const hedef = ilk || document.getElementById(durum.sekme === "bugun" ? "karsilama" : "panel");
  hedef.focus({ preventScroll: true });
  (ilk ? ilk.closest(".is-kart") : hedef).scrollIntoView({ block: ilk ? "center" : "start" });
});

function sec(kod) {
  if (kod !== durum.sekme && sonGeriAl && !bildirimKalici) { const kutu = document.getElementById("bildirim"); kutu.hidden = true; kutu.replaceChildren(); sonGeriAl = null; }
  if (kod !== "ayar") ayarBirak();
  if (kod !== "terimler") durum.terimDonus = null;
  menuKapat();
  durum.siraHafiza = durum.siraHafiza || {};
  if (durum.sekme !== kod) { durum.siraHafiza[durum.sekme] = durum.sira; (durum.kaydirma = durum.kaydirma || {})[durum.sekme] = scrollY; }
  durum.sekme = kod;
  durum.tumunuGoster = false;
  durum.listeNotAcik = null;
  durum.listeAra = "";
  durum.sira = durum.siraHafiza[kod] || null;
  durum.depoTum = new Set(); // "kalanı göster" yalnız o listede ve o depoda geçerli
  if (kod !== "ara") { durum.arama = ""; araKutu.value = ""; }
  // Arama kutusuna yazarken yapılan geçişler tıklama sayılmaz: sayfa kaymaz, odak kutuda kalır.
  const tiklandi = (navigator.userActivation ? navigator.userActivation.isActive : false) && document.activeElement !== araKutu;
  if (adrestenSekme() !== kod) history[tiklandi && kod !== "ara" ? "pushState" : "replaceState"](null, "", "#" + kod);
  ciz();
  // Kullanıcı bir başlığa tıkladıysa içerik görünür olsun: dar ekranda liste menünün çok altında kalabiliyor.
  if (tiklandi && kod !== "ara") {
    if (kod === "ayar" || kod === "yukle") { window.scrollTo(0, 0); document.getElementById("panel").focus({ preventScroll: true }); return; }
    const hedef = kod === "bugun" ? document.getElementById("karsilama") : document.getElementById("panel");
    const ust = hedef.getBoundingClientRect().top;
    if (ust < 0 || ust > innerHeight * 0.5) hedef.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    hedef.focus({ preventScroll: true });
  }
}

// Silme gibi geri alınabilir işlerden sonra kısa bildirim: "Geri al" ile eski hâline döner.
let bildirimSayaci = 0;
// Bildirim açıkken Ctrl+Z son işi geri alır: bildirim sayfanın sonunda, klavyeyle oraya 20 saniyede varılmıyor.
let sonGeriAl = null, bildirimKalici = false, bildirimKapanis = 0;
document.addEventListener("keydown", (e) => {
  if (!sonGeriAl || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== "z") return;
  if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
  e.preventDefault(); sonGeriAl();
});
// Esc, Ayarlar ve Veri yükle ekranını "Vazgeç" gibi kapatır (açık bir seçim kutusu ya da pencere varsa önce o kapanır).
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || (durum.sekme !== "ayar" && durum.sekme !== "yukle")) return;
  if (document.querySelector("dialog[open]") || e.target.closest?.(".secim, .tarih-acilir, [aria-haspopup]")) return;
  ekranKapat();
});
// İşler arasında klavyeyle gezme: J / K her yerden, aşağı / yukarı ok bir "Yapıldı" düğmesindeyken.
// Boşluk ya da Enter düğmeyi zaten işaretler; işaretlenince odak sıradaki işe kalır.
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target, tus = e.key.toLowerCase();
  const ok = e.key === "ArrowDown" || e.key === "ArrowUp";
  if (!ok && tus !== "j" && tus !== "k") return;
  if (t.closest?.("input, textarea, select, [contenteditable], dialog, [role=listbox], .secim, .kenar")) return;
  if (ok && !t.classList?.contains("yap")) return;
  const hepsi = [...document.querySelectorAll("main .is-kart .yap")].filter((x) => x.offsetParent !== null);
  if (!hepsi.length) return;
  try { localStorage.setItem("ecza.ipucu", "gizli"); } catch { /* yalnız bu oturum */ }
  document.querySelector(".klavye-ipucu")?.remove(); // kısayolu kullanan biri artık ipucuna ihtiyaç duymaz
  const ileri = e.key === "ArrowDown" || tus === "j";
  let i = hepsi.indexOf(document.activeElement);
  if (i < 0) { // odak listede değilse ekranda görünen ilk işten başla
    i = hepsi.findIndex((x) => x.getBoundingClientRect().bottom > 0);
    if (i < 0) i = 0;
  } else i = Math.max(0, Math.min(hepsi.length - 1, i + (ileri ? 1 : -1)));
  e.preventDefault();
  hepsi[i].focus({ preventScroll: true });
  const kart = hepsi[i].closest(".is-kart");
  kart.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  setTimeout(() => { const r = kart.getBoundingClientRect(); if (r.bottom > innerHeight || r.top < 0) kart.scrollIntoView({ block: "center" }); }, 450); // yumuşak kaydırma çalışmadıysa
});
function bildir(metin, geriAl, dugmeAdi = "Geri al", kalici = false) {
  const kutu = document.getElementById("bildirim");
  clearTimeout(bildirimKapanis); kutu.classList.remove("kapaniyor"); // kapanırken yeni bildirim gelirse silinmesin
  clearTimeout(bildirimSayaci);
  const kapat = () => {
    sonGeriAl = null;
    const bitir = () => { kutu.hidden = true; kutu.classList.remove("kapaniyor"); kutu.replaceChildren(); };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || kutu.hidden) return bitir();
    kutu.classList.add("kapaniyor"); bildirimKapanis = setTimeout(bitir, 120);
  };
  kutu.replaceChildren(...[h("span", {}, geriAl && dugmeAdi === "Geri al" ? metin + " (Ctrl+Z)" : metin),
    geriAl ? h("button", { class: "baglanti", type: "button", onclick: () => { geriAl(); ayarYaz(); yumusakCiz(); kapat(); } }, dugmeAdi) : null,
    kalici ? h("button", { class: "baglanti", type: "button", onclick: kapat }, "Kapat") : null].filter(Boolean));
  kutu.hidden = false; bildirimKalici = kalici;
  sonGeriAl = geriAl && dugmeAdi === "Geri al" ? () => { geriAl(); ayarYaz(); yumusakCiz(); kapat(); } : null;
  kutu.setAttribute("role", kalici && !geriAl ? "alert" : "status");
  const sure = geriAl ? 20000 : 8000;
  const kur = () => { clearTimeout(bildirimSayaci); if (!kalici) bildirimSayaci = setTimeout(kapat, sure); };
  kutu.onmouseenter = kutu.onfocusin = () => clearTimeout(bildirimSayaci);
  kutu.onmouseleave = kutu.onfocusout = kur;
  kur();
}

// İş işaretlenince liste kısa bir geçişle yenilenir (hareketi azalt açıksa ya da tarayıcı desteklemiyorsa doğrudan çizilir).
function yumusakCiz() {
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) { ciz(); return; }
  document.startViewTransition(() => ciz());
}

// Sayfa her değişiklikte baştan çizilir; klavye odağı kaybolmasın diye çizimden önce izi alınır, sonra aynı yere geri konur.
// İz: varsa öğenin kimliği; yoksa içinde durduğu kutu (data-iz) ve aynı türden öğeler arasındaki sırası.
const ODAKLANIR = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';
const odakImza = (el) => el.tagName + "." + [...el.classList].filter((c) => !["secili", "acik", "bitti"].includes(c)).sort().join(".");
function odakIzi() {
  const el = document.activeElement;
  if (!el || el === document.body || !el.closest(".kabuk")) return null;
  if (el.id) return { id: el.id };
  const kap = el.closest("[data-iz]"), imza = odakImza(el);
  const ayni = (kok) => [...kok.querySelectorAll(el.tagName)].filter((x) => odakImza(x) === imza);
  return { imza, etiket: el.tagName, kap: kap ? kap.dataset.iz : null, kapSira: kap ? ayni(kap).indexOf(el) : -1, sira: ayni(document).indexOf(el) };
}
function odakGeri(iz) {
  if (!iz || (document.activeElement && document.activeElement !== document.body)) return;
  let hedef = null;
  if (iz.id) hedef = document.getElementById(iz.id);
  else {
    const ayni = (kok) => [...kok.querySelectorAll(iz.etiket)].filter((x) => odakImza(x) === iz.imza);
    const kap = iz.kap ? [...document.querySelectorAll("[data-iz]")].find((x) => x.dataset.iz === iz.kap) : null;
    if (kap) { const a = ayni(kap); hedef = a[Math.min(iz.kapSira, a.length - 1)] || kap.querySelector(ODAKLANIR); }
    if (!hedef) { const a = ayni(document); hedef = a[Math.min(iz.sira, a.length - 1)]; }
  }
  if (hedef && !hedef.disabled) hedef.focus({ preventScroll: true });
}
function ciz() {
  document.getElementById("altBilgi").hidden = !["bugun", "yukle"].includes(durum.sekme); const iz = odakIzi(); cizIc(); odakGeri(iz); }
function cizIc() {
  const l = listeler();
  durum.rafBarkod = new Map(((l.tum || l).raf || []).map((s) => [s.urun.barkod, s.durum])); // kartlardaki "Siparişe bak" yalnız listede olana
  const gm = gorunumModeli();
  l.kStok = stokListesi(gm);
  l.kHareketsiz = hareketsizListesi(gm);
  l.kMiad = miadListesi(gm);
  l.kKar = karlilikListesi(gm);
  kutulariCiz();
  document.getElementById("kutular").hidden = durum.sekme !== "kStok"; // stok özeti yalnız Stok dökümü sayfalarında
  bolumCiz();
  const nav = document.getElementById("sekmeler");
  // İlaç araması Tüm stok listesinin başında durur. Aynı kutu yeniden yerleştirildiği için yazarken odak korunur.
  const araOdakta = document.activeElement === araKutu;
  const yapildi = new Set(gunlukAdimlar().yapilan);
  nav.replaceChildren(...SEKMELER.map((s) => {
    if (s.baslik) return h("div", { class: "yan-baslik" }, s.baslik);
    const satirlar = l[s.kod];
    const kalan = satirlar && IS_LISTELERI.includes(s.kod) ? satirlar.filter((x) => !yapildi.has(isAnahtar(s.kod, x))).length : satirlar ? satirlar.length : 0;
    return h("button", {
      class: "sekme", type: "button", "aria-current": durum.sekme === s.kod ? "page" : null, onclick: () => sec(s.kod),
    }, simge(s.kod), h("span", { class: "ad" }, s.ad),
      satirlar && kalan ? h("span", { class: "sayi" }, sayi(kalan)) : null);
  }));
  menuDugme.firstElementChild.textContent = SEKME_ADI[durum.sekme] || "Menü";
  menuDugme.setAttribute("aria-label", "Menü: " + (SEKME_ADI[durum.sekme] || "listeler"));
  document.title = `${SEKME_ADI[durum.sekme] || "Bugün"} · Rafine`;
  document.querySelector("main").classList.toggle("arama", durum.sekme === "ara");
  const tamSayfa = durum.sekme === "ayar" || durum.sekme === "yukle";
  document.querySelector("main").classList.toggle("tam-sayfa", tamSayfa);
  document.querySelector("main").classList.toggle("duz", IS_LISTELERI.includes(durum.sekme) || STOK_LISTELERI.includes(durum.sekme) || ["karne", "ara"].includes(durum.sekme));
  ustDugmeleriIsaretle();
  const karsilama = document.getElementById("karsilama");
  karsilama.hidden = durum.sekme !== "bugun";
  if (!karsilama.hidden) karsilama.replaceChildren(...karsilamaCiz(l).filter(Boolean));
  const panel = document.getElementById("panel");
  const cizici = { bugun: bugunCiz, ayar: ayarCiz, yukle: yukleCiz, takvim: takvimCiz, nakit: nakitCiz, karne: karneCiz, kKar: karlilikCiz, kampanya: kampanyaCiz, sure: sureCiz, durdu: durduCiz, erit: eritCiz, fazla: fazlaCiz, karli: karliCiz,
                   iade: iadeCiz, takas: takasCiz, terimler: terimlerCiz, alma: almaCiz, kritik: kritikCiz, siparis: siparisCiz, raf: rafCiz, ara: araCiz,
                   kStok: kStokCiz, kHareketsiz: kHareketsizCiz, kMiad: kMiadCiz }[durum.sekme];
  durum.kararlar = Object.fromEntries(kararGruplari(l).map((g) => [g.kod, g]));
  gecmisYaz(l.tum || l);
  const parcalar = cizici(durum.sekme === "nakit" || durum.sekme === "karne" ? (l.tum || l) : durum.sekme === "bugun" ? l : l[durum.sekme]);
  if (["siparis", "iade", "durdu", "sure"].includes(durum.sekme)) { const soru = depoSorusu(); if (soru) parcalar.splice(1, 0, soru); }
  if (NOT_ETIKETLERI.includes(durum.sekme)) parcalar.splice(1, 0, etiketNotlari(durum.sekme));
  // Not, Excel ve yazdır simgeleri arama kutusunun sağına alınır: tek satır, başlık sade kalır.
  const araIdx = parcalar.findIndex((p) => p && p.classList && p.classList.contains("ust-ara"));
  const simgeler = parcalar[0]?.querySelector?.(".panel-ust .araclar, .araclar");
  if (araIdx > 0 && simgeler && parcalar[0].classList.contains("panel-ust")) {
    simgeler.remove();
    parcalar[araIdx] = h("div", { class: "ara-satir" }, parcalar[araIdx], simgeler);
  }
  // Ürün araması her sayfanın başında durur; stok listelerinde ve sonuç sayfasında listenin kendi satırına iner.
  // Tek arama kutusu, her sayfada aynı yerde. İş listelerinde önce o listeyi süzer; öbür sayfalarda bütün stoğu arar.
  const araYer = document.getElementById("araYer"), listede = IS_LISTELERI.includes(durum.sekme);
  araYer.hidden = tamSayfa || durum.sekme === "kampanya"; // kampanya sayfasının kendi ürün araması var
  if (araEtiket.parentNode !== araYer) araYer.append(araEtiket);
  araEtiket.querySelector("span").textContent = listede ? "Bu listede ara" : "Ürün ara";
  araKutu.placeholder = listede && innerWidth > 560 ? `“${SEKME_ADI[durum.sekme]}” içinde ad ya da barkod` : "ad ya da barkod";
  if (listede && araKutu.value !== (durum.listeAra || "")) araKutu.value = durum.listeAra || "";
  panel.hidden = !tamSayfa && !parcalar.length;
  if (tamSayfa) {
    panel.replaceChildren(h("button", { class: "baglanti geri-don", type: "button", onclick: ekranKapat }, "Listelere dön"), ...parcalar);
    return;
  }
  panel.replaceChildren(...parcalar);
  // Liste sayısı yalnız sayfa ya da arama değişince okunur (işaretten sonra bildirim zaten konuşur); bağlantı metni okunmaz.
  const duyuru = document.getElementById("duyuru"), anahtar = `${durum.sekme}|${durum.listeAra || ""}`;
  if (duyuru && durum.sonDuyuru !== anahtar) {
    durum.sonDuyuru = anahtar;
    const p = document.querySelector("main .is-arac p");
    duyuru.textContent = p ? [...p.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim() : "";
  }
  document.querySelector("main .klavye-ipucu")?.remove();
  let ipucuGizli = false; try { ipucuGizli = localStorage.getItem("ecza.ipucu") === "gizli"; } catch { /* depolama kapalı */ }
  if (!ipucuGizli && [...document.querySelectorAll("main .is-kart .yap")].some((x) => x.offsetParent !== null)) (document.querySelector("main .is-arac") || document.querySelector("main .manset") || panel.lastElementChild).after(h("p", { class: "klavye-ipucu" }, "Klavye: ", h("kbd", {}, "J"), " / ", h("kbd", {}, "K"), " ya da ok tuşları işler arasında gezer, ", h("kbd", {}, "Boşluk"), " işaretler, ", h("kbd", {}, "Ctrl"), "+", h("kbd", {}, "Z"), " geri alır, ", h("kbd", {}, "/"), " aramaya gider. ",
    h("button", { class: "baglanti", type: "button", onclick: (e) => { try { localStorage.setItem("ecza.ipucu", "gizli"); } catch { /* yalnız bu oturumda gizlenir */ } e.target.closest(".klavye-ipucu").remove(); } }, "Bunu gösterme")));
  if (araOdakta && araKutu.isConnected) araKutu.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- bugün: kararlar

const KARAR_SAYISI = 5;

// Her grup: başlık, satırı karara çeviren işlev ve grubun toplam etkisi.
// Her iş kartı şunu söyler: eylem (ne yapılacak), miktar (kaç adet), süre (varsa son gün), neden ve parasal etki.
// ton: eylem etiketinin rengi. "yap" = yapılacak iş (siyah), "yapma" = bir şeyi yapmama kararı (çerçeveli), "kritik" = gecikmiş.
// Süresi yaklaşan iade kartı: depo kuralı adım başında bir kez yazılır; kartta yalnız bu partiye özgü kısım kalır.
function iadeSureNedeni(s) {
  const u = s.urun, depoKurali = !s.gerekce.startsWith("Depolar");
  return (depoKurali ? `${u.depo || "Depo"} kuralına göre ` : "Varsayılan kurala göre ") +
    (s.gun === 0 ? "iade için bugün son gün. " : `iade süresi ${s.gun} gün sonra doluyor. `) +
    (u.hiz <= 0 ? `Satışı yok, ${s.elde} adet elde kalır.` : `Bu hızla ${s.elde} adet miada kadar satılmaz.`);
}

function kararGruplari(l) {
  const m = durum.model;
  const ay = (x) => `ayda ${para(aylikMaliyet(m, x))} bekleme maliyeti`;
  const kacGun = (g) => (g < 0 ? "süresi geçti" : g === 0 ? "bugün son gün" : g === 1 ? "yarın son gün" : `son ${sayi(g)} gün`);
  const sonGun = (s) => ({ metin: s.gun < 0 ? "miadı geçmiş" : `${s.tur === "iade" ? "iade" : "miad"}: ${kacGun(s.gun)} · ${gunYaz(s.sonGun)}`, ton: s.gun <= 7 ? "kritik" : "dikkat" });
  const adet = (n) => `${sayi(n)} adet`;
  return [
    // Tarihe bağlı işler en önde: günü geçince yapılamaz. Süre dolana kadar her gün burada görünür.
    { kod: "sure", baslik: "Süresi yaklaşan", ozet: "tarihe bağlı", satirlar: l.sure,
      karar: (s) => ({
        eylem: s.tur === "iade" ? "İade et" : s.gun < 0 ? "Raftan çek" : "Miadı dolmadan sat", ton: s.tur === "miad" && s.gun < 0 ? "kritik" : "yap",
        miktar: adet(s.adet), sure: sonGun(s),
        neden: s.tur === "iade" ? iadeSureNedeni(s) : s.gerekce, etki: para(s.deger), etiket: s.tur === "iade" ? "geri döner" : s.elde > 0 || s.gun < 0 ? "yanacak" : "miadı dolan stok" }) },
    { kod: "siparis", baslik: "Sipariş ver", ozet: "sipariş tutarı", satirlar: l.siparis,
      karar: (s) => ({
        eylem: s.ertele ? "Ertele" : "Sipariş ver", ton: s.ertele ? "yapma" : "yap", miktar: adet(s.oneri),
        sure: s.ertele ? { metin: "nakit yetmiyor", ton: "dikkat" }
          : s.urun.adet + s.urun.bekleyen <= 0 ? { metin: "stok bitti", ton: "kritik" }
          : { metin: s.kalanGun < 1 ? "bugün biter" : `${sayi(Math.floor(s.kalanGun))} gün yeter`, ton: s.kalanGun < 3 ? "kritik" : "dikkat" },
        neden: String(s.gerekce).replace(/, stok bitti$/, ""), kacan: s.gunlukKar || 0,
        etki: para(s.deger), etiket: "sipariş tutarı" }) },
    { kod: "kampanya", baslik: "Kampanyadan al", ozet: "kazanç", satirlar: l.kampanya.filter((s) => s.sonuc.karar === "al"),
      karar: (s) => ({ eylem: "Kampanyadan al", ton: "yap", miktar: `${sayi(s.sonuc.enIyi.n)} paket (${s.teklif.x}+${s.teklif.y})`,
        neden: s.gerekce, etki: para(s.deger), etiket: "kazanç" }) },
    { kod: "alma", baslik: "Muadili rafta", ozet: "kasada kalır", satirlar: l.alma,
      karar: (s) => ({ eylem: "Muadilini ver", ton: "yapma", miktar: "sipariş vermeyin", neden: s.gerekce, etki: para(s.deger), etiket: "kasada kalır" }) },
    { kod: "kritik", baslik: "Kritik stok", ozet: "kritik stokta bağlı", satirlar: l.kritik || [],
      karar: (s) => ({ eylem: "Kritik stoğu gir", ton: "yap", miktar: `kritik stok ${sayi(s.oneri)}`, neden: s.gerekce, etki: para(s.deger), etiket: "kritik stokta bağlı" }) },
    { kod: "durdu", baslik: "Satışı durdu", ozet: "bağlı", satirlar: l.durdu,
      karar: (s) => ({ sure: s.oneri === "iade" ? iadeSonAy(s) : null, eylem: (s.oneri === "iade" ? "İade et" : s.oneri === "takas" ? "Takasa çıkar" : "Önce sat"), ton: "yap", miktar: `${adet(s.adet)} bekliyor`, neden: `${s.gerekce.replace(/\. Varsayılan kurala göre depo miada (\d+) aydan az kalanı geri almıyor$/, ". Depo geri almaz: miada $1 aydan az kalmış").replace(/\. Varsayılan kurala göre depo miada \d+ ay kalana kadar geri alıyor$/, "")}. Beklerse ${ay(s.deger)}`,
        etki: para(s.deger), etiket: "bağlı para" }) },
    { kod: "takas", baslik: "Takasa çıkar", ozet: "bağlı para", satirlar: l.takas || [],
      karar: (s) => ({ eylem: "Takasa çıkar", ton: "yap", miktar: adet(s.adet), neden: `${s.gerekce}. Beklerse ${ay(s.deger)}`, etki: para(s.deger), etiket: "bağlı para" }) },
    { kod: "iade", baslik: "İade et", ozet: "geri döner", satirlar: l.iade,
      karar: (s) => ({ eylem: "İade et", ton: "yap", miktar: adet(s.adet), sure: iadeSonAy(s), neden: `${s.gerekce}; ${ay(s.deger)}`, etki: para(s.deger), etiket: "geri döner" }) },
    { kod: "erit", baslik: "Önce sat", ozet: "miadda yanacak", satirlar: l.erit,
      karar: (s) => ({ eylem: "Önce sat", ton: "yap", miktar: adet(s.adet),
        sure: s.miad ? { metin: `miad ${miadS(s)}`, ton: s.miadAy < 3 ? "kritik" : "dikkat" } : null,
        neden: s.gerekce, etki: para(s.deger), etiket: "miadda yanacak" }) },
    { kod: "fazla", baslik: "Fazla stok", ozet: "fazladan bağlı", satirlar: l.fazla,
      karar: (s) => ({ eylem: "Yeni sipariş verme", ton: "yapma", miktar: "", neden: `${String(s.gerekce).replace(/\.\s*$/, "")}. Fazlası ayda ${para(s.aylik)} bekleme maliyeti`, etki: para(s.deger), etiket: "fazladan bağlı" }) },
    { kod: "karli", baslik: "Daha kârlısını ver", ozet: "ayda ek kâr", satirlar: l.karli,
      karar: (s) => ({ eylem: "Şunu ver", ton: "yap", miktar: s.hedef.ad, urunOnEk: "Şunun yerine: ", metaUrun: s.hedef, gordum: true, neden: s.gerekce, etki: para(s.deger), etiket: "ayda ek kâr" }) },
    { kod: "raf", baslik: "Raf bekliyor", ozet: "bekleyen sipariş", satirlar: l.raf, adimDisi: true,
      karar: (s) => ({ eylem: s.durum === "teslim" ? "Stoğa gir" : "Depoyu ara", ton: "yap", miktar: adet(s.adet),
        sure: { metin: `${sayi(s.gun)} gündür bekliyor`, ton: "dikkat" }, neden: s.durum === "teslim" ? "Teslim alındı ama stoğa girilmedi" : "Sipariş edildi, henüz gelmedi", etki: para(s.deger), etiket: "sipariş tutarı" }) },
  ];
}

// İş kartı: Bugün alanında ve öneri listelerinde aynı kart kullanılır.
// "Yapıldı" işareti o gün için saklanır; anahtar ürünü, partiyi ve işin türünü ayırır.
// Aynı parti hem "Süresi yaklaşan"da (iade süresi) hem "İade et"te çıkabilir: ikisi tek iş sayılır, birinde "Yapıldı" öbüründe de geçerli.
const isAnahtar = (kod, s) => (kod === "iade" || (kod === "sure" && s.tur === "iade"))
  ? ["iade", s.urun.barkod, s.miad || "", "", ""].join("|")
  : [kod, s.urun.barkod, s.miad || "", s.tur || "", s.durum || ""].join("|");
// "Yapıldı" işaretleri gün değişince silinmez: yeni stok dosyası yüklenene kadar geçerlidir (iş yeniden listelenmez).
// Her işaretin tarihi "kayit"ta 30 gün saklanır; Bugün'ün altındaki "Yapılanlar"da gün gün görünür.
const YAPILAN_GUN = 30;
function gunlukAdimlar() {
  const b = modelGunu(), damga = durum.parcalar?.stok?.tarih || "ornek";
  const a = durum.ayar.adimlar;
  if (!Array.isArray(a.yapilan)) a.yapilan = [];
  if (!a.kayit || typeof a.kayit !== "object" || Array.isArray(a.kayit)) a.kayit = {};
  // Eski sürümden kalan, kaydı olmayan işaretler: işaretlendikleri günün tarihiyle kayda alınır.
  for (const an of a.yapilan) if (!a.kayit[an]) {
    const barkod = an.split("|")[1], u = durum.model.urunler.find((x) => String(x.barkod) === barkod);
    a.kayit[an] = { gun: a.gun || b, ad: u ? u.ad : barkod, eylem: "Yapıldı", depo: u ? u.depo || "" : "", tutar: 0, kazanc: 0, etiket: "" };
  }
  if (a.gun !== b) {
    a.gun = b; a.bitti = []; a.su = "";
    const sinir = new Date(new Date(b + "T00:00:00Z") - YAPILAN_GUN * 86400000).toISOString().slice(0, 10);
    for (const [an, k] of Object.entries(a.kayit)) if (k.gun < sinir) { delete a.kayit[an]; a.yapilan = a.yapilan.filter((x) => x !== an); }
  }
  // Yeni stok dosyası: eski işaretler artık bağlamaz (iş hâlâ gerekiyorsa yeniden listelenir); tarihli kayıt durur.
  if (a.veri === undefined) a.veri = damga;
  if (a.veri !== damga) { a.veri = damga; a.yapilan = []; }
  return a;
}
function isIsaretle(an, bilgi) {
  const a = gunlukAdimlar();
  if (!a.yapilan.includes(an)) a.yapilan = [...a.yapilan, an];
  a.kayit[an] = { gun: modelGunu(), ...bilgi };
}
function isIsaretKaldir(an) {
  const a = gunlukAdimlar();
  a.yapilan = a.yapilan.filter((x) => x !== an);
  delete a.kayit[an];
}
const yapilanKayitlari = () => Object.entries(gunlukAdimlar().kayit).map(([an, k]) => ({ an, ...k })).sort((x, y) => y.gun.localeCompare(x.gun));
// İade sınırına bir aydan az kalan ürün: hakkı bu ay biter, kartta kırmızı rozetle söylenir.
// Varsayılan iade sınırı (İade et filtresi / Ayarlar). Boşsa sınır yoktur.
function varsayilanEsik() { const v = durum.ayar.filtre.miadEnAz; return v === "" || v === null || v === undefined ? null : Number(v); }
const varsayilanEsikMetni = () => (varsayilanEsik() === null ? "miad sınırı yok" : `miada en az ${varsayilanEsik()} ay kalan iade edilir`);
function iadeSonAy(s) {
  if (s.miadAy === null || s.miadAy === undefined || s.sonrasi) return null;
  const kural = durum.ayar.depoKurali[s.urun.depo], ham = kural ?? durum.ayar.filtre.miadEnAz;
  if (ham === "" || ham === null || ham === undefined) return null;
  const esik = Number(ham);
  if (!Number.isFinite(esik)) return null;
  const kalan = s.miadAy - esik;
  return kalan >= 0 && kalan < 1 ? { metin: "iade hakkı bu ay bitiyor", ton: "kritik" } : null;
}
// Kartlardaki para etiketinin kısa tanımı: etikete dokununca / Enter'la açılır (fare, dokunmatik ve klavye için aynı).
const ETIKET_TANIM = {
  "bağlı para": "Bu ürünün raftaki alış maliyeti; satılana ya da iade edilene kadar kasada değil.",
  "geri döner": "Depoya iade edilince geri alınacak tutar (alış maliyetiyle).",
  "miadda yanacak": "Bu satış hızıyla miada kadar satılamayıp elde kalacak kutuların maliyeti.",
  "kasada kalır": "Sipariş verilmezse harcanmayacak para.",
  "ayda ek kâr": "Daha kârlı muadil verilirse bir ayda fazladan kazanılacak tutar.",
  "sipariş tutarı": "Önerilen siparişin alış maliyetiyle tutarı.",
  "fazladan bağlı": "Gerekenden fazla tutulan kutuların alış maliyeti.",
  "kazanç": "Kampanyalı alımla normal alıma göre kazanılan tutar.",
};
const etiketTerim = (etiket) => (ETIKET_TANIM[etiket]
  ? h("details", { class: "terim" }, h("summary", {}, etiket), h("p", {}, ETIKET_TANIM[etiket], " ", h("a", { href: "#terimler" }, "Bütün terimler")))
  : h("span", {}, etiket));
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const acik = document.querySelector("details.terim[open]");
  if (acik) { const ic = acik.contains(document.activeElement); acik.open = false; if (ic) acik.querySelector("summary").focus(); }
});
document.addEventListener("pointerdown", (e) => { for (const d of document.querySelectorAll("details.terim[open]")) if (!d.contains(e.target)) d.open = false; });
const ELDEN_CIKAR = ["iade", "takas", "durdu", "erit", "fazla", "sure"];
function isKartiYap(grup, s, secenek = {}) {
  const a = gunlukAdimlar(), an = isAnahtar(grup.kod, s), bitti = a.yapilan.includes(an);
  const k = grup.karar(s), u = s.urun;
  const isaretAdi = k.ton === "yapma" || k.gordum ? "Gördüm" : "Yapıldı"; // kural listeleri (alma, fazla, karli) "Gördüm"
  const isaret = h("button", { class: "yap", type: "button", "aria-pressed": String(bitti), "aria-label": `${isaretAdi}: ${u.ad}`, onclick: () => {
    if (bitti) isIsaretKaldir(an);
    else isIsaretle(an, { ad: u.ad, eylem: k.eylem, depo: u.depo || s.depo || "", tutar: s.deger, etiket: k.etiket, kazanc: grup.kod === "siparis" || grup.kod === "raf" ? 0 : s.deger });
    ayarYaz(); yumusakCiz();
    if (!bitti) bildir(`${k.eylem}: ${u.ad} yapıldı. Bugün sayfasının altındaki "Yapılanlar"da duruyor.`, () => isIsaretKaldir(an));
  } }, h("span", { class: "yap-kutu", "aria-hidden": "true" }), isaretAdi);
  const ek = secenek.ek ? secenek.ek(s).filter(Boolean) : [];
  return h("li", { class: "is-kart" + (bitti ? " bitti" : "") },
    h("div", { class: "is-sol" },
      h("div", { class: "is-eylem" },
        h("span", { class: "eylem e-" + k.ton }, k.eylem),
        k.miktar ? h("strong", {}, k.miktar) : null,
        k.sure ? h("span", { class: "rozet " + k.sure.ton }, k.sure.metin) : null,
        secenek.hedef && !(secenek.hedef === "bugün yapılmalı" && k.sure && /bugün|bitti/.test(k.sure.metin)) ? h("span", { class: "rozet hedef" }, secenek.hedef) : null),
      h("div", { class: "is-urun" }, formSimge(u.ad), k.urunOnEk ? h("span", { class: "urun-onek" }, k.urunOnEk) : null, u.ad,
        u.sogukZincir ? h("span", { class: "rozet soguk" }, "soğuk zincir") : null),
      h("div", { class: "is-neden" }, k.neden),
      k.kacan ? h("div", { class: "is-kacan" }, "Rafta yokken günde ", h("strong", {}, para(k.kacan)), " kâr kaçar") : null,
      // Elden çıkarılması önerilen üründen yolda sipariş varsa söylenir: aynı ürün "Raf bekliyor"da da görünür.
      ELDEN_CIKAR.includes(grup.kod) && u.bekleyen > 0 ? h("div", { class: "is-yolda" }, durum.rafBarkod?.get(u.barkod) === "teslim" ? `Teslim alınan ${sayi(u.bekleyen)} adet henüz stoğa girilmedi. ` : `Siparişte ${sayi(u.bekleyen)} adet daha var, rafa girmedi. `,
        durum.rafBarkod?.has(u.barkod) ? h("button", { class: "baglanti", type: "button", onclick: () => sec("raf") }, "Siparişe bak") : null) : null,
      h("div", { class: "is-meta" }, [k.metaUrun && k.metaUrun.barkod ? `verilecek ürün ${k.metaUrun.barkod}` : null, k.metaUrun ? `yerine geçtiği ürün ${u.barkod}` : u.barkod, u.depo || s.depo, durum.ayar.bolum !== "hepsi" ? null : u.tur === "ilac" ? "ilaç" : "ilaç dışı", u.sinif ? { A: "cirosu yüksek", B: "cirosu orta", C: "cirosu düşük" }[u.sinif] : null,
        bitti && a.kayit[an] ? `yapıldı: ${a.kayit[an].gun === modelGunu() ? "bugün" : kisaTarih(a.kayit[an].gun)}` : null].filter(Boolean).join(" · "), ek.map((x) => h("span", {}, x)))),
    h("div", { class: "is-sag" },
      h("div", { class: "is-etki" }, h("strong", {}, k.etki), etiketTerim(k.etiket)),
      h("div", { class: "is-islem" }, secenek.islem ? secenek.islem(s) : null, isaret)));
}

// Öneri listesi: tablo yerine iş kartları. Yapılanlar sona iner; sıralama üstteki kutudan seçilir.
function isListesi(kod, satirlar, bosMetin, secenek = {}) {
  if (!satirlar.length) return [h("div", { class: "bos" }, bosMetin)];
  const grup = durum.kararlar[kod], a = gunlukAdimlar();
  const sira = (durum.sira && durum.sira.kart) || "oneri";
  let liste = [...satirlar];
  if (sira === "tutar") liste.sort((x, y) => y.deger - x.deger);
  else if (sira === "ad") liste.sort((x, y) => x.urun.ad.localeCompare(y.urun.ad, "tr"));
  const bittiMi = (s) => a.yapilan.includes(isAnahtar(kod, s));
  // Liste içi arama: ad ya da barkodla bu listeyi süzer; Tüm stok aramasından ayrıdır.
  const aranan = (durum.listeAra || "").trim().toLocaleLowerCase("tr");
  const toplamKalan = liste.filter((s) => !bittiMi(s)).length;
  if (aranan) liste = liste.filter((s) => s.urun.ad.toLocaleLowerCase("tr").includes(aranan) || String(s.urun.barkod).includes(aranan));
  const biten = liste.filter(bittiMi);
  liste = [...liste.filter((s) => !bittiMi(s)), ...biten];
  const depoAdi = (s) => s.urun.depo || s.depo || "";
  const depoVar = kod !== "takas" && new Set(satirlar.map(depoAdi)).size > 1; // takas bir depoyla yapılmaz
  const depoSira = sira === "depo" && depoVar;
  const gosterilen = durum.tumunuGoster || depoSira ? liste : liste.slice(0, SATIR_SINIRI);
  // Depoya göre: her deponun işi kendi başlığı altında, tutarıyla; sipariş ve iade depo depo yapıldığı için.
  const depoBolumleri = () => {
    const kalanlar = liste.filter((s) => !bittiMi(s)), adlar = [...new Set(kalanlar.map(depoAdi))].sort((x, y) => x.localeCompare(y, "tr"));
    const bolumler = adlar.flatMap((ad) => {
      durum.depoTum = durum.depoTum || new Set();
      const tumu = kalanlar.filter((s) => depoAdi(s) === ad), isler = durum.depoTum.has(ad) ? tumu : tumu.slice(0, SATIR_SINIRI);
      const hepsi = () => {
        const eklenen = isler.map((s) => isAnahtar(kod, s));
        for (const s of isler) { const k = grup.karar(s); isIsaretle(isAnahtar(kod, s), { ad: s.urun.ad, eylem: k.eylem, depo: ad, tutar: s.deger, etiket: k.etiket, kazanc: kod === "siparis" || kod === "raf" ? 0 : s.deger }); }
        ayarYaz(); yumusakCiz();
        bildir(`${ad || "Deposu belli olmayan"}: ${sayi(eklenen.length)} iş yapıldı sayıldı.`, () => { for (const an of eklenen) isIsaretKaldir(an); }, "Geri al", true);
      };
      return [h("h3", { class: "hedef-grup depo-grup" }, ad || "Deposu belli değil",
          h("span", { class: "yb-sayi" }, `${sayi(tumu.length)} iş · ${para(tumu.reduce((t, s) => t + s.deger, 0))}`),
          isler.length > 1 && !aranan ? h("button", { class: "dugme sade kucuk demet-hepsi", type: "button", onclick: hepsi }, `Bu depodaki ${sayi(isler.length)} işi yapıldı say`) : null),
        h("ul", { class: "is-kartlar" }, isler.map((s) => isKartiYap(grup, s, secenek))),
        tumu.length > isler.length ? h("div", { class: "daha" }, h("button", { class: "dugme sade", type: "button", onclick: () => { durum.depoTum.add(ad); ciz(); } }, `Kalan ${sayi(tumu.length - isler.length)} işi göster`)) : null];
    });
    return biten.length ? [...bolumler, h("h3", { class: "hedef-grup depo-grup" }, "Yapılanlar", h("span", { class: "yb-sayi" }, `${sayi(biten.length)} iş`)),
      h("ul", { class: "is-kartlar" }, biten.map((s) => isKartiYap(grup, s, secenek)))] : bolumler;
  };
  const parcalar = [
    h("div", { class: "is-arac" },
      h("p", {}, aranan
        ? [liste.length ? `${sayi(liste.length)} iş bulundu, ${sayi(toplamKalan)} işten. ` : `“${durum.listeAra.trim()}” bu listede yok. `, h("button", { class: "baglanti", type: "button", onclick: () => {
            const q = durum.listeAra.trim(); durum.araKaynak = durum.sekme; durum.arama = q; araKutu.value = q; sec("ara"); araKutu.focus(); } }, "Tüm stokta ara")]
        : `${sayi(liste.length - biten.length)} iş kaldı` + (biten.length ? ` · ${sayi(biten.length)} yapıldı` : "")),
      h("label", {}, "Sırala",
        h("select", { id: "kartSira", onchange: (e) => { durum.sira = { kart: e.target.value }; ciz(); setTimeout(() => document.getElementById("kartSira")?.closest(".secim")?.querySelector(".secim-dugme")?.focus(), 0); } },
          [["oneri", "Önerilen sıra"], depoVar ? ["depo", "Depoya göre"] : null, ["tutar", "Tutar, büyükten küçüğe"], ["ad", "Ürün adı"]].filter(Boolean).map(([v, ad]) => h("option", { value: v, selected: v === sira }, ad))))),
    ...(depoSira ? depoBolumleri() : [h("ul", { class: "is-kartlar" }, gosterilen.map((s) => isKartiYap(grup, s, secenek)))])];
  if (liste.length > gosterilen.length) {
    parcalar.push(h("div", { class: "daha" },
      h("button", { class: "dugme sade", type: "button", onclick: () => { durum.tumunuGoster = true; ciz(); } },
        `Kalan ${sayi(liste.length - gosterilen.length)} işi göster`)));
  }
  return parcalar;
}

function bugunCiz(l) {
  const m = durum.model;
  const o = ozet(m);
  const sorunlu = o.dagilim.miad + o.dagilim.hareketsiz;
  const fiyatVar = m.urunler.some((u) => u.kar !== null);
  const parcalar = [
    nakitOzeti(l),
    fiyatVar ? null : h("p", { class: "uyari" }, "Yüklenen stok dosyasında satış fiyatı sütunu yok: kâra dayalı öneriler (kaçan kâr, daha kârlı muadil) hesaplanamıyor."),
  ];
  return parcalar.filter(Boolean);
}

// ---------------------------------------------------------------- takvim ve notlar

const modelGunu = () => durum.model.bugun.toISOString().slice(0, 10);
const uzunGun = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long", timeZone: "UTC" });

// Notun bağlanabileceği listeler: not hem gününde "Bugün yapılacaklar"da hem de o listenin başında görünür.
const NOT_ETIKETLERI = ["sure", "siparis", "alma", "kritik", "durdu", "iade", "takas", "erit", "fazla", "karli", "raf", "kampanya", "nakit"];

function notSatiri(n, tarihGoster, etiketGizle) {
  const sil = () => {
    const sira = durum.ayar.notlar.indexOf(n);
    durum.ayar.notlar.splice(sira, 1); ayarYaz(); ciz();
    bildir("Not silindi.", () => durum.ayar.notlar.splice(sira, 0, n));
  };
  return h("li", { class: "not" + (n.bitti ? " bitti" : "") },
    h("label", {},
      h("input", { type: "checkbox", checked: !!n.bitti, onchange: (e) => { n.bitti = e.target.checked; ayarYaz(); ciz(); } }),
      h("span", {}, n.saat ? h("strong", { class: "not-saat" }, n.saat) : null, n.metin,
        tarihGoster ? h("span", { class: "not-tarih" }, ` · ${uzunGun(n.tarih)}`) : null)),
    n.saat && !n.bitti ? h("button", { class: "baglanti", type: "button", title: "Telefonun ya da bilgisayarın takvimine alarmıyla birlikte ekler; bu sayfa kapalıyken de çalar",
      onclick: () => takvimDosyasi(n) }, "Takvime ekle") : null,
    n.etiket && !etiketGizle && SEKME_ADI[n.etiket]
      ? h("button", { class: "rozet notr not-etiket", type: "button", title: "Bu listeyi aç", onclick: () => sec(n.etiket) }, SEKME_ADI[n.etiket]) : null,
    h("button", { class: "baglanti", type: "button", onclick: sil }, "Notu sil"));
}

// Not ekleme alanı: tarih + metin. Enter ile de eklenir.
function notFormu(tarih, etiket) {
  const gun = h("input", { type: "date", value: tarih });
  // Saat: yalnız saat başı ve buçuk; eczane günü 07:00–23:30.
  const saat = h("select", {}, h("option", { value: "" }, "Saat yok"),
    Array.from({ length: 34 }, (_, i) => { const s = `${String(7 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`; return h("option", { value: s }, s); }));
  const metin = h("input", { type: "text", placeholder: "Depoyu ara, hastanın ilacı gelecek…", maxlength: "200" });
  const konu = h("select", {}, h("option", { value: "" }, "Genel"),
    NOT_ETIKETLERI.map((k) => h("option", { value: k, selected: k === etiket }, SEKME_ADI[k])));
  const ekle = () => {
    const m = metin.value.trim();
    if (!m || !gun.value) {
      hata.textContent = !m ? "Not boş. Ne yapılacağını yazın." : "Notun gününü seçin.";
      const alan = m ? gun : metin;
      hata.hidden = false; alan.setAttribute("aria-invalid", "true"); alan.setAttribute("aria-describedby", hata.id); alan.focus(); return;
    }
    durum.ayar.notlar.push({ tarih: gun.value, saat: saat.value || undefined, metin: m, bitti: false, etiket: konu.value || undefined });
    if (durum.takvim) durum.takvim.gun = gun.value;
    durum.notFormuAcik = false; durum.listeNotAcik = null;
    ayarYaz(); ciz();
    if (saat.value) alarmIzniIste();
  };
  const hata = h("p", { class: "alan-hata", role: "alert", hidden: true, id: "notHata" });
  const hataSil = (e) => { hata.hidden = true; e.target.removeAttribute("aria-invalid"); e.target.removeAttribute("aria-describedby"); };
  metin.addEventListener("keydown", (e) => { if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return; e.preventDefault(); ekle(); });
  metin.addEventListener("input", hataSil);
  gun.addEventListener("change", hataSil); gun.addEventListener("input", hataSil);
  return h("div", { class: "not-form" },
    h("label", { class: "nf-gun" }, "Hangi gün", gun),
    h("label", { class: "nf-saat" }, "Saat (alarm için)", saat),
    h("label", { class: "nf-konu" }, "Hangi listeyle ilgili", konu),
    h("label", { class: "nf-metin" }, "Not", metin),
    h("button", { class: "dugme sade", type: "button", onclick: ekle }, "Not ekle"), hata);
}

// Saatli not = alarm. Sayfa açıkken saati gelince ekranda uyarı çıkar, ses çalar, izin verildiyse sistem bildirimi gider.
// Sayfa kapalıyken tarayıcı çalamaz; bunun için not "Takvime ekle" ile cihazın kendi takvimine alarmıyla aktarılır.
const notZamani = (n) => new Date(`${n.tarih}T${n.saat}:00`);
const ALARM_GEC = 12 * 3600 * 1000; // bundan eski kaçmış alarm çalmaz; not zaten "geciken" olarak görünür

function alarmIzniIste() {
  if (!("Notification" in window)) return;
  if (Notification.permission === "default") {
    Notification.requestPermission().then((izin) => {
      if (izin === "denied") bildir("Bildirim izni verilmedi. Alarm yalnız bu sayfa açıkken ekranda görünür.");
    }).catch(() => {});
  }
}

function alarmCal(n) {
  const kutu = document.getElementById("bildirim");
  clearTimeout(bildirimSayaci); clearTimeout(bildirimKapanis); kutu.classList.remove("kapaniyor");
  kutu.onmouseenter = kutu.onfocusin = kutu.onmouseleave = kutu.onfocusout = null; // önceki bildirimin zamanlayıcısı alarmı kapatmasın
  sonGeriAl = null; bildirimKalici = true; kutu.setAttribute("role", "alert");
  const kapat = () => { kutu.hidden = true; kutu.replaceChildren(); };
  kutu.replaceChildren(h("span", {}, h("strong", {}, `Alarm ${n.saat} `), n.metin),
    h("button", { class: "baglanti", type: "button", onclick: () => { n.bitti = true; ayarYaz(); ciz(); kapat(); } }, "Bitti"),
    h("button", { class: "baglanti", type: "button", onclick: kapat }, "Kapat"));
  kutu.hidden = false;
  try {
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("Rafine: " + n.saat, { body: n.metin, tag: `${n.tarih}T${n.saat}|${n.metin}` });
    }
  } catch { /* telefon tarayıcıları sayfadan bildirim açtırmaz; ekrandaki uyarı yeter */ }
  try {
    const ses = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.35, 0.7].forEach((t) => {
      const o = ses.createOscillator(), g = ses.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ses.destination);
      g.gain.setValueAtTime(0.0001, ses.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.25, ses.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ses.currentTime + t + 0.25);
      o.start(ses.currentTime + t); o.stop(ses.currentTime + t + 0.3);
    });
  } catch { /* ses açılamazsa sessiz kalır */ }
}

function alarmKontrol() {
  if (!durum.ayar || !Array.isArray(durum.ayar.notlar)) return;
  const simdi = Date.now();
  let degisti = false;
  for (const n of durum.ayar.notlar) {
    if (!n.saat || n.bitti || n.caldi) continue;
    const fark = simdi - notZamani(n);
    if (fark < 0) continue;
    n.caldi = true; degisti = true;
    if (fark < ALARM_GEC) alarmCal(n);
  }
  if (degisti) ayarYaz();
}
setInterval(alarmKontrol, 20000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) alarmKontrol(); });

// Notu cihazın takvimine aktaran dosya (.ics): telefon ve bilgisayar takvimleri açar, alarmı kendileri çalar.
function takvimDosyasi(n) {
  const iki = (x) => String(x).padStart(2, "0");
  const t = notZamani(n), son = new Date(+t + 15 * 60000);
  const yaz = (d) => `${d.getFullYear()}${iki(d.getMonth() + 1)}${iki(d.getDate())}T${iki(d.getHours())}${iki(d.getMinutes())}00`;
  const kacis = (s) => s.replace(/[\\;,]/g, (c) => "\\" + c).replace(/\n/g, " ");
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Stok Yardimcisi//TR", "BEGIN:VEVENT",
    `UID:${+t}-${Math.random().toString(36).slice(2)}@stok-yardimcisi`, `DTSTAMP:${yaz(new Date())}`,
    `DTSTART:${yaz(t)}`, `DTEND:${yaz(son)}`, `SUMMARY:${kacis(n.metin)}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${kacis(n.metin)}`, "TRIGGER:PT0M", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const a = h("a", { href: URL.createObjectURL(new Blob([ics], { type: "text/calendar" })), download: `not-${n.tarih}-${n.saat.replace(":", "")}.ics` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// Bir listenin başında o listeye bağlı notlar: bitmemişler (günü ne olursa olsun) ve bugün bitirilenler.
function etiketNotlari(kod) {
  const b = modelGunu();
  const notlar = durum.ayar.notlar.filter((n) => n.etiket === kod && (!n.bitti || n.tarih === b))
    .sort((x, y) => x.tarih.localeCompare(y.tarih));
  // Not ekleme, liste başındaki simge düğmesinden açılır; ne not ne açık form varsa bölüm hiç görünmez.
  const acik = durum.listeNotAcik === kod;
  return h("section", { class: "liste-notlari", id: "listeNotFormu", hidden: !notlar.length && !acik },
    notlar.length ? h("h3", {}, `Bu listeyle ilgili notlar (${sayi(notlar.length)})`) : null,
    notlar.length ? h("ul", { class: "not-liste" }, notlar.map((n) => notSatiri(n, true, true))) : null,
    acik ? h("div", { class: "liste-not-form" }, notFormu(b, kod)) : null);
}

// ---------------------------------------------------------------- Bugün: para manşeti ve demetlenmiş işler
// Bütün öneri listelerinden tek sıra: önce süresi 7 gün içinde dolanlar (yakın tarih önce), sonra para etkisi büyük olanlar.
// "Muadili rafta", "Fazla stok", "Daha kârlısını ver" yapılacak iş değil, sipariş ve tezgâh kuralıdır: ayrı durur.
const KURAL_LISTELERI = ["alma", "fazla", "karli", "kritik"];
function bugunIsleri(l) {
  const a = gunlukAdimlar(), gorulen = new Set(), isler = [];
  const esik = Number(durum.model.ayar.kucukIsTutar) || 0, haftalik = Number(durum.model.ayar.onemliHaftalikSatis) || 0;
  const aciliyet = (g, s) => g.kod === "sure" ? s.gun
    : g.kod === "siparis" ? (s.ertele ? Infinity : s.urun.adet + s.urun.bekleyen <= 0 ? 0 : Math.floor(s.kalanGun))
    : g.kod === "raf" ? 3 : Infinity;
  for (const g of kararGruplari(l)) {
    if (KURAL_LISTELERI.includes(g.kod)) continue;
    for (const s of g.satirlar) {
      const an = isAnahtar(g.kod, s);
      if (gorulen.has(an)) continue;
      gorulen.add(an);
      const gun = aciliyet(g, s);
      // Para etkisi: siparişte harcanan değil, rafta yokken bir ayda kaçacak kâr; öbürlerinde kurtarılan stok değeri.
      const etki = g.kod === "siparis" ? (s.gunlukKar ? s.gunlukKar * 30 : s.deger * 0.25) : g.kod === "raf" ? s.deger * 0.25 : s.deger;
      // Tarih yaklaştıkça ağırlık artar: bugün ×3, 3 gün ×2, hafta ×1,5, ay ×1,2.
      const agirlik = gun <= 0 ? 3 : gun <= 3 ? 2 : gun <= 7 ? 1.5 : gun <= 31 ? 1.2 : 1;
      const k = g.karar(s), acil = gun <= 7;
      // Kurtarılan para: sipariş ve raf bekleyen işlerde para kurtarılmaz (harcanır ya da zaten verilmiş sipariştir).
      isler.push({ g, s, an, gun, acil, puan: etki * agirlik, bitti: a.yapilan.includes(an),
        kazanc: g.kod === "siparis" || g.kod === "raf" ? 0 : s.deger,
        eylem: k.eylem, etiket: k.etiket, depo: s.urun.depo || s.depo || "",
        // Önemli: ürün sık satıyor ya da işin para etkisi büyük. Acil: bugün yapılmazsa satış ya da iade hakkı kaçar.
        onemli: esik <= 0 || (s.urun.hiz || 0) * 7 >= haftalik || etki >= esik });
    }
  }
  isler.sort((x, y) => y.puan - x.puan);
  // Günlük hedef veriden çıkar: süresi bugün dolan (ya da geçmiş) işlerin hepsi + geri kalanın en değerli birkaçı.
  // Yapılmış işler de sayılır ki hedef gün içinde yerinden oynamasın.
  let ek = Math.max(0, Number(durum.model.ayar.hedefEkIs) || 0);
  for (const x of isler) {
    x.bugunDolan = x.gun <= 0;
    // Dört kutu: 1 Hemen yap (acil, önemli) · 2 Planla (önemli) · 3 Toplu yap (acil, önemli değil) · 4 Bekleyebilir
    x.kare = x.bugunDolan ? (x.onemli ? 1 : 3) : (x.onemli ? 2 : 4);
    x.kucuk = x.kare === 4;
    x.hedef = x.kare === 1 || (x.kare === 2 && ek-- > 0);
  }
  return isler.sort((x, y) => (y.hedef - x.hedef) || (y.puan - x.puan));
}

// Demet: tek harekette biten işler bir arada (aynı depoya iade, aynı depoya sipariş, tezgâhta öne alınacaklar).
// İş türleri arasında gidip gelmek yerine bir demet bitirilir, sonra öbürüne geçilir.
const DEPOSUZ_EYLEM = { "Önce sat": "Önce sat", "Miadı dolmadan sat": "Önce sat", "Raftan çek": "Raftan çek",
  "Stoğa gir": "Gelen siparişi stoğa gir", "Ertele": "Siparişi ertele", "Kampanyadan al": "Kampanyadan al", "Takasa çıkar": "Takasa çıkar" };
function demetle(isler) {
  const demetler = new Map();
  for (const x of isler) {
    const ad = DEPOSUZ_EYLEM[x.eylem], anahtar = ad || `${x.eylem}|${x.depo}`;
    if (!demetler.has(anahtar)) demetler.set(anahtar, { anahtar, baslik: ad || x.eylem, depo: ad ? "" : x.depo, etiket: x.etiket, isler: [], tutar: 0, kod: x.g.kod, kodlar: new Set() });
    const dm = demetler.get(anahtar);
    dm.kodlar.add(x.g.kod);
    if (dm.kod !== x.g.kod) dm.kod = null;
    if (dm.etiket !== x.etiket) dm.etiket = dm.baslik === "İade et" ? "geri döner" : dm.baslik === "Önce sat" ? "risk altında" : "toplam tutar";
    (dm.olcu = dm.olcu || new Map()).set(x.etiket, (dm.olcu.get(x.etiket) || 0) + x.s.deger);
    dm.isler.push(x); dm.tutar += x.s.deger; dm.hedef = (dm.hedef || 0) + (x.hedef ? 1 : 0);
  }
  // Demet sırası: en önemli üç işinin puanı (kalabalık demet sırf kalabalık diye öne geçmesin).
  for (const dm of demetler.values()) dm.puan = dm.isler.slice(0, 3).reduce((t, x) => t + x.puan, 0);
  const sirali = [...demetler.values()].sort((x, y) => ((y.hedef > 0) - (x.hedef > 0)) || (y.puan - x.puan));
  // Aynı tür üç depo için arka arkaya gelmesin: her turda her türün sıradaki demeti alınır (önce her işten bir demet).
  const tur = new Map();
  for (const dm of sirali) { if (!tur.has(dm.baslik)) tur.set(dm.baslik, []); tur.get(dm.baslik).push(dm); }
  const sonuc = [];
  while (sonuc.length < sirali.length) for (const q of tur.values()) if (q.length) sonuc.push(q.shift());
  return sonuc;
}

function yeniBugunCiz(l) {
  const b = modelGunu();
  const isler = bugunIsleri(l), kalan = isler.filter((x) => !x.bitti), biten = isler.filter((x) => x.bitti);
  const kartlar = (liste) => h("ul", { class: "is-kartlar" }, liste.map((x) => isKartiYap(x.g, x.s, { hedef: x.hedef && !x.bitti && x.kare === 2 ? "en değerli" : null })));
  const gruplar = kararGruplari(l);
  const kalanSay = (kod) => { const g = gruplar.find((x) => x.kod === kod); return g ? g.satirlar.filter((s) => !gunlukAdimlar().yapilan.includes(isAnahtar(kod, s))).length : 0; };
  const kayitlar = yapilanKayitlari(), aktif = new Set(gunlukAdimlar().yapilan);
  const kurtarilan = kayitlar.filter((k) => k.gun === b).reduce((t, k) => t + (k.kazanc || 0), 0);

  // Notlar: bugünkü ve geciken açık notlar en üstte; yeni not küçük bir açılırda.
  const notlar = durum.ayar.notlar;
  const acikNotlar = notlar.filter((n) => !n.bitti && n.tarih <= b).sort((x, y) => x.tarih.localeCompare(y.tarih) || (x.saat || "99").localeCompare(y.saat || "99"));
  const notBolumu = h("section", { class: "liste-notlari bugun-not" },
    acikNotlar.length ? [h("h2", { class: "not-baslik" }, `Notlarınız (${sayi(acikNotlar.length)})`),
      h("ul", { class: "not-liste" }, acikNotlar.map((n) => notSatiri(n, n.tarih < b)))] : null,
    durum.notFormuAcik ? h("div", { class: "bugun-not-form", id: "bugunNotFormu" }, notFormu(b)) : null);
  // Not ekle ve takvim: listelerdeki Excel / yazdır gibi sağa yaslı simge düğmeleri.
  const araclar = (ters) => h("div", { class: "araclar bugun-araclar" + (ters ? " ters" : "") },
    h("button", { class: "simge-dugme" + (durum.notFormuAcik ? " acik" : ""), type: "button", title: "Not ekle", "aria-label": "Not ekle",
      "aria-expanded": String(!!durum.notFormuAcik), "aria-controls": "bugunNotFormu",
      onclick: () => { durum.notFormuAcik = !durum.notFormuAcik; ciz(); if (durum.notFormuAcik) document.querySelector("#bugunNotFormu input:not([type=date]), #bugunNotFormu textarea")?.focus(); } },
      simge("notEkle"), h("span", { class: "sd-ad" }, "Not ekle")),
    h("button", { class: "simge-dugme", type: "button", title: "Takvimi aç", "aria-label": "Takvimi aç", onclick: () => sec("takvim") }, simge("takvim"), h("span", { class: "sd-ad" }, "Takvim")));

  const listeBag = (kod, ad, sayiMetni) => h("button", { class: "liste-bag", type: "button", onclick: () => sec(kod) },
    h("span", {}, ad), h("b", {}, sayiMetni));
  const kurallar = (uzun) => h("div", { class: "bugun-kural" },
    h(uzun ? "h3" : "h2", {}, uzun ? "Akılda tut" : "Kurallar"),
    uzun ? h("p", { class: "kural-not" }, "Bunlar bugün yapılacak iş değil; sipariş verirken ve tezgâhta aklınızda olsun.") : null,
    h("ul", {},
      kalanSay("kritik") ? h("li", {}, listeBag("kritik", `${sayi(kalanSay("kritik"))} ürün için kritik stok önerisi: eczane programınıza girin`, simge("ileri"))) : null,
      kalanSay("alma") ? h("li", {}, listeBag("alma", `${sayi(kalanSay("alma"))} ürünün muadili rafta yeterli: sipariş verme`, simge("ileri"))) : null,
      kalanSay("fazla") ? h("li", {}, listeBag("fazla", `${sayi(kalanSay("fazla"))} üründe fazla stok var: yeni sipariş verme`, simge("ileri"))) : null,
      kalanSay("karli") ? h("li", {}, listeBag("karli", `${sayi(kalanSay("karli"))} üründe rafta daha kârlı muadil var: tezgâhta onu öner`, simge("ileri"))) : null));
  const gunGruplari = [...new Set(kayitlar.map((k) => k.gun))];
  const toplamKurtarilan = kayitlar.reduce((t, k) => t + (k.kazanc || 0), 0);
  const yapilanlar = kayitlar.length ? [h("h2", { class: "sr" }, "Yapılanlar"), h("details", { class: "bugun-yapilan", "data-iz": "yapilanlar", open: !!durum.yapilanAcik, ontoggle: (e) => { durum.yapilanAcik = e.target.open; } },
    h("summary", {}, h("span", { class: "ozet-h" },
      h("span", { class: "yb-ad" }, "Yapılanlar", h("span", { class: "yb-sayi" }, `son ${YAPILAN_GUN} gün · ${sayi(kayitlar.length)} iş`)),
      toplamKurtarilan ? h("span", { class: "yb-tutar" }, h("strong", {}, para(toplamKurtarilan)), " kurtarıldı") : null,
      h("span", { class: "yb-ac" }, h("span", { class: "yb-goster", "aria-hidden": "true" }), simge("ok")))),
    gunGruplari.map((gun) => {
      const liste = kayitlar.filter((k) => k.gun === gun);
      return h("div", { class: "yg-gun" },
        h("h3", {}, gun === b ? "Bugün" : uzunGun(gun), h("span", {}, `${kisaTarih(gun)} · ${sayi(liste.length)} iş`)),
        h("ul", { class: "yg-liste" }, liste.map((k) => h("li", {},
          h("span", { class: "yg-eylem" }, k.eylem),
          h("span", { class: "yg-ad" }, k.ad, k.depo ? h("span", { class: "yg-depo" }, k.depo) : null),
          k.tutar ? h("span", { class: "yg-tutar" }, h("strong", {}, para(k.tutar)), k.etiket ? ` ${k.etiket}` : "") : h("span", {}),
          aktif.has(k.an) ? h("button", { class: "baglanti", type: "button", "aria-label": `Geri al: ${k.ad}`,
            onclick: () => { const yedek = { ...gunlukAdimlar().kayit[k.an] }; isIsaretKaldir(k.an); ayarYaz(); ciz();
              bildir(`${k.ad}: işaret kaldırıldı, iş yeniden listede.`, () => { isIsaretle(k.an, yedek); gunlukAdimlar().kayit[k.an].gun = yedek.gun; }); } }, "Geri al") : h("span", {})))));
    }))] : null;
  // Dört kutu (acil / önemli). Her kutunun işleri ayrıca demetlenir: aynı depoya sipariş, aynı depoya iade…
  durum.demetAcik = durum.demetAcik || new Set();
  durum.demetDurum = durum.demetDurum || new Map(); // kullanıcının elle açıp kapattığı demetler
  durum.kareAcik = durum.kareAcik || {};
  // Grup sırası oturum içinde dondurulur: bir iş işaretlenince çalışılan grup elin altından kaçmasın. Veri ya da bölüm değişince sıfırlanır.
  durum.demetSira = durum.demetSira || [];
  const kareIsleri = (k) => kalan.filter((x) => x.kare === k);
  const demetBolum = (dm, varsayilanAcik, onEk, tumu) => {
    const gorunsun = durum.demetDurum.has(onEk + dm.anahtar) ? durum.demetDurum.get(onEk + dm.anahtar) : varsayilanAcik;
    const acik = durum.demetAcik.has(onEk + dm.anahtar) || !!tumu;
    const n = acik ? dm.isler.length : Math.min(dm.isler.length, 4);
    if (gorunsun) durum.demetDurum.set(onEk + dm.anahtar, true);
    const iz = "demet:" + onEk + dm.anahtar;
    const tutarlar = () => (dm.olcu && dm.olcu.size > 1
      ? [...dm.olcu.entries()].flatMap(([et, v], i) => [i ? " · " : "", h("strong", {}, para(v)), ` ${et}`])
      : dm.tutar > 0 ? [h("strong", {}, para(dm.tutar)), dm.etiket ? ` ${dm.etiket}` : ""] : []);
    const gizleAdi = `Gizle: ${dm.baslik}${dm.depo ? " · " + dm.depo : ""}`;
    if (!gorunsun) return h("section", { class: "demet kapali", "data-iz": iz },
      h("button", { class: "kucuk-isler", type: "button", "aria-expanded": "false", onclick: () => { durum.demetDurum.set(onEk + dm.anahtar, true); ciz(); document.querySelector(`[data-iz="${CSS.escape(iz)}"] .demet-gizle`)?.focus({ preventScroll: true }); } },
        h("span", { class: "yb-ad" }, dm.baslik, dm.depo ? h("span", { class: "demet-depo" }, dm.depo) : null, h("span", { class: "yb-sayi" }, `${sayi(dm.isler.length)} iş`)),
        h("span", { class: "yb-tutar" }, ...tutarlar()),
        h("span", { class: "yb-ac" }, "Göster", simge("ok"))));
    return h("section", { class: "demet", "data-iz": iz },
      h("div", { class: "demet-bas" },
        h("h3", {}, h("span", { class: "kare-no grup-no", "aria-hidden": "true" }, onEk[0]), " ", dm.baslik, dm.depo ? h("span", { class: "demet-depo" }, dm.depo) : null,
          dm.kodlar.size > 1 ? h("span", { class: "demet-kaynak" }, new Intl.ListFormat("tr", { type: "conjunction" }).format([...dm.kodlar].map((k) => `“${SEKME_ADI[k]}”`)) + " listelerinden") : null),
        h("p", {}, `${sayi(dm.isler.length)} iş`, ...(dm.tutar > 0 || (dm.olcu && dm.olcu.size > 1) ? [" · ", ...tutarlar()] : []),
          SEKME_ADI[dm.kod] && SEKME_ADI[dm.kod] !== dm.baslik ? h("button", { class: "baglanti demet-liste", type: "button", onclick: () => sec(dm.kod) }, `“${SEKME_ADI[dm.kod]}” listesi`) : null,
          h("button", { class: "baglanti demet-gizle", type: "button", "aria-expanded": "true", "aria-label": gizleAdi,
            onclick: () => { durum.demetDurum.set(onEk + dm.anahtar, false); durum.demetAcik.delete(onEk + dm.anahtar); ciz();
              const bt = document.querySelector(`[data-iz="${CSS.escape(iz)}"] .kucuk-isler`), d = bt?.closest("details");
              if (d && !d.open) d.open = true;
              bt?.focus(); } }, "Gizle", simge("ok")))),
      kartlar(dm.isler.slice(0, n)),
      h("div", { class: "demet-alt" },
        n < dm.isler.length ? h("button", { class: "baglanti demet-dip", type: "button", onclick: () => { durum.demetAcik.add(onEk + dm.anahtar); ciz(); } },
          `${sayi(dm.isler.length - n)} iş daha var, hepsini göster`)
          : acik && dm.isler.length > 4 ? h("button", { class: "baglanti demet-dip", type: "button", onclick: () => { durum.demetAcik.delete(onEk + dm.anahtar); ciz(); } }, "Daha az göster") : null,
        // Toplu işaret yalnız bütün işler görünürken çıkar; "daha var" bağlantısı solda, bu düğme sağda.
        dm.isler.length > 1 && n >= dm.isler.length ? h("button", { class: "dugme sade kucuk demet-hepsi", type: "button", title: "Bu gruptaki bütün işleri yapıldı sayar", onclick: (e) => {
            const a = gunlukAdimlar(), yeni = dm.isler.filter((x) => !a.yapilan.includes(x.an)), eklenen = yeni.map((x) => x.an);
            // Odak, biten grubun yerine gelen gruba gider; yoksa bölümün başlığına.
            const bu = e.currentTarget.closest("[data-iz]"), sonraki = [...document.querySelectorAll("#karsilama [data-iz^='demet:']")].slice([...document.querySelectorAll("#karsilama [data-iz^='demet:']")].indexOf(bu) + 1)[0]?.dataset.iz;
            for (const x of yeni) isIsaretle(x.an, { ad: x.s.urun.ad, eylem: x.eylem, depo: x.depo, tutar: x.s.deger, etiket: x.etiket, kazanc: x.kazanc });
            ayarYaz(); yumusakCiz();
            setTimeout(() => { const y = sonraki && document.querySelector(`[data-iz="${CSS.escape(sonraki)}"]`);
              let s = y?.querySelector(".demet-bas h3, .kucuk-isler");
              const kapali = s?.closest("details:not([open])");
              if (kapali) s = kapali.querySelector(":scope > summary");
              s = s || document.querySelector(".kare-bas h2") || document.getElementById("karsilama");
              if (s.tagName !== "BUTTON") s.tabIndex = -1; s.focus(); }, 200);
            bildir(`${dm.baslik}${dm.depo ? " · " + dm.depo : ""}: ${sayi(eklenen.length)} iş yapıldı sayıldı.`,
              () => { for (const an of eklenen) isIsaretKaldir(an); }, "Geri al", true);
          } }, `${sayi(dm.isler.length)} işi yapıldı say`) : null));
  };
  let onEkS = "";
  const sirala = (dms, onEk) => { onEkS = onEk;
    for (const dm of dms) if (!durum.demetSira.includes(onEkS + dm.anahtar)) durum.demetSira.push(onEkS + dm.anahtar);
    return dms.sort((x, y) => durum.demetSira.indexOf(onEkS + x.anahtar) - durum.demetSira.indexOf(onEkS + y.anahtar));
  };
  const KARE = {
    1: { ad: "Hemen yap", not: "Acil ve önemli: bugün yapılmazsa satış ya da iade hakkı kaçar; ürün sık satıyor ya da parası büyük." },
    2: { ad: "Planla", not: "Önemli ama acil değil: ürün sık satıyor ya da para etkisi büyük; bu hafta içinde. En değerlileri açık gelir." },
    3: { ad: "Toplu yap", not: "Acil ama önemli değil: stoğu bitti ya da süresi bugün doluyor, ama ürün az satıyor ya da tutarı küçük. Tek tek uğraşmayın; aynı depoya giden işleri tek seferde bitirin." },
    4: { ad: "Bekleyebilir", not: "Ne acil ne büyük: vakit kalınca." },
  };
  const nedir = (terim, k) => h("button", { class: "baglanti nedir", type: "button", "data-kare": String(k), "aria-label": `“${terim}” ne demek? Terimler sayfasında aç`, onclick: () => terimeGit(terim, { sekme: durum.sekme, kare: k }) }, "Ne demek?");
  const kareBaslik = (k, isler, ek) => h("div", { class: "kare-bas kare-" + k, id: "kare" + k },
    h("h2", { tabindex: "-1" }, h("span", { class: "kare-no", "aria-hidden": "true" }, String(k)), KARE[k].ad, " ",
      h("span", { class: "yb-sayi" }, `${sayi(isler.length)} iş`), ek),
    h("p", {}, KARE[k].not, " ", nedir(KARE[k].ad, k)));
  // 1 · Hemen yap: hepsi açık
  const k1 = kareIsleri(1), k2 = kareIsleri(2), k3 = kareIsleri(3), k4 = kareIsleri(4);
  const bolum1 = !k1.length ? (kalan.length ? [kareBaslik(1, k1), h("p", { class: "kare-bos" }, isler.some((x) => x.kare === 1) ? "Bugün acil ve önemli işlerin hepsi yapıldı." : "Bugün acil ve önemli iş yok.")] : [])
    : [kareBaslik(1, k1), ...sirala(demetle(k1), "1|").map((dm) => demetBolum(dm, true, "1|"))];
  // 2 · Planla: en değerli işler açık, gerisi "Diğer gruplar"da
  // Planla: içinde en değerli iş (günlük hedef) olan gruplar açık ve önde; sayıyı Ayarlar'daki "hedefEkIs" belirler.
  const hedefli = (dm) => dm.isler.some((x) => x.hedef);
  const d2 = sirala(demetle(k2), "2|").sort((x, y) => hedefli(y) - hedefli(x)).map((dm) => {
    if (hedefli(dm)) dm.isler.sort((x, y) => (y.hedef - x.hedef) || (y.puan - x.puan));
    return demetBolum(dm, hedefli(dm), "2|"); });
  const acik2 = d2.filter((d) => !d.classList.contains("kapali")), kapali2 = d2.filter((d) => d.classList.contains("kapali"));
  const bolum2 = k2.length ? [kareBaslik(2, k2), ...acik2, ...(kapali2.length > 2
    ? [h("details", { class: "diger-gruplar", open: !!durum.digerAcik, ontoggle: (e) => { durum.digerAcik = e.target.open; } },
        h("summary", {}, h("span", { class: "yb-ad" }, "Diğer gruplar", h("span", { class: "yb-sayi" }, `${sayi(kapali2.length)} grup`)), h("span", { class: "yb-ac" }, h("span", { class: "yb-goster", "aria-hidden": "true" }), simge("ok"))),
        ...kapali2)]
    : kapali2)] : [];
  // 3 ve 4: tek satırlık açılır; içinde gruplar kapalı satır olarak durur
  // Kutu tutarı türüne göre ayrı yazılır (sipariş tutarı, bağlı para…): farklı şeyler tek toplamda karışmasın.
  const tutarDokum = (isler) => { const m = new Map();
    const ekle = (e, v) => { if (v > 0) m.set(e || "", (m.get(e || "") || 0) + v); };
    for (const dm of demetle(isler)) { if (dm.olcu && dm.olcu.size > 1) for (const [e, v] of dm.olcu) ekle(e, v); else ekle(dm.etiket, dm.tutar); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([e, v]) => `${para(v)}${e ? " " + e : ""}`).join(" · "); };
  // 3 ve 4: başlığın içinde açma düğmesi (h2 > button[aria-expanded]); açılınca açıklama, tutar dökümü ve gruplar gelir.
  const kutu = (k, isler) => {
    if (!isler.length) return [];
    const acik = !!durum.kareAcik[k], td = acik ? tutarDokum(isler) : "";
    return [h("section", { class: "kare-kutu kare-" + k + (acik ? " acik" : ""), id: "kare" + k },
      h("h2", { class: "ozet-h" }, h("button", { class: "kare-ac", type: "button", "aria-expanded": String(acik), "aria-controls": "kare" + k + "Ic",
        onclick: () => { durum.kareAcik[k] = !acik; if (acik && durum.kareTum) delete durum.kareTum[k]; ciz(); document.querySelector(`#kare${k} .kare-ac`)?.focus({ preventScroll: true }); } },
        h("span", { class: "kare-no", "aria-hidden": "true" }, String(k)),
        h("span", { class: "yb-ad" }, KARE[k].ad, " ", h("span", { class: "yb-sayi" }, `${sayi(isler.length)} iş`)),
        h("span", { class: "yb-ac", "aria-hidden": "true" }, acik ? "Gizle" : "Göster", simge("ok")))),
      h("div", { id: "kare" + k + "Ic", class: "kare-ic", hidden: !acik }, ...(acik ? [
        h("p", { class: "kare-not" }, KARE[k].not, " ", nedir(KARE[k].ad, k)),
        td ? h("p", { class: "kare-not kare-tutar" }, "Tutarlar: ", td) : null,
        ...sirala(demetle(isler), k + "|").map((dm) => demetBolum(dm, !!durum.kareTum?.[k], k + "|", !!durum.kareTum?.[k]))] : [])))];
  };
  const bolum3 = kutu(3, k3), bolum4 = kutu(4, k4);
  // Bölüme git: 3 ve 4 açılır; "tamamı" istenince içindeki gruplar da açık gelir. Odak bölüm başlığına geçer.
  const kareyeGit = (k, tamami) => {
    if (k >= 3) { durum.kareAcik[k] = true; if (tamami) { durum.kareTum = durum.kareTum || {}; durum.kareTum[k] = true; } }
    ciz();
    const hedefEl = document.getElementById("kare" + k), odak = hedefEl?.querySelector(".kare-ac") || hedefEl?.querySelector("h2");
    if (!odak) return;
    hedefEl.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    odak.focus({ preventScroll: true });
  };
  const kareSay = [1, 2, 3, 4].map((k) => kalan.filter((x) => x.kare === k).length);
  durum.kareSayim = kareSay; durum.sonL = l;
  // Bölüm düğmeleri aynı zamanda günün sayacıdır: Hemen yap'ta yapılan / toplam, Planla'da en değerli işlerden yapılan / toplam.
  const ilerleme = (liste) => ({ yapilan: liste.filter((x) => x.bitti).length, toplam: liste.length });
  const p1 = ilerleme(isler.filter((x) => x.kare === 1)), p2 = ilerleme(isler.filter((x) => x.kare === 2 && x.hedef));
  const cubuk = (p) => h("span", { class: "manset-cubuk", "aria-hidden": "true" }, h("i", { style: `width: ${p.toplam ? Math.round((p.yapilan / p.toplam) * 100) : 0}%` }));
  const kareAtla = isler.length ? h("nav", { class: "kare-atla", "aria-label": "Bugün bölümleri" },
    [1, 2, 3, 4].map((k) => {
      const p = k === 1 ? p1 : k === 2 ? p2 : null;
      const ad = k === 1 ? `${KARE[1].ad}: ${sayi(p1.toplam)} işin ${sayi(p1.yapilan)} tanesi yapıldı`
        : k === 2 ? `${KARE[2].ad}: ${sayi(kareSay[1])} iş` + (p2.toplam ? `; en değerli ${sayi(p2.toplam)} işin ${sayi(p2.yapilan)} tanesi yapıldı` : "")
        : `${KARE[k].ad}: ${sayi(kareSay[k - 1])} iş`;
      return h("button", { class: "kare-git" + (p ? " ilerlemeli" : ""), type: "button", "aria-label": ad, disabled: !kareSay[k - 1] && !(p && p.toplam), onclick: () => kareyeGit(k, k === 3) },
        h("span", { class: "kare-git-ust" },
          h("span", { class: "kare-no", "aria-hidden": "true" }, String(k)), KARE[k].ad,
          h("b", {}, k === 1 ? `${sayi(p1.yapilan)}/${sayi(p1.toplam)}` : k === 2 && p2.toplam ? `${sayi(p2.yapilan)}/${sayi(p2.toplam)}` : sayi(kareSay[k - 1]))),
        h("span", { class: "kare-git-alt" }, k === 1 ? "yapıldı" : k === 2 ? (p2.toplam ? `en değerli · ${sayi(kareSay[1])} iş` : "iş") : k === 3 ? "iş · tek seferde" : "iş · vakit kalınca"),
        p && p.toplam ? cubuk(p) : h("span", { class: "manset-cubuk bos", "aria-hidden": "true" }));
    }),
    kurtarilan ? h("p", { class: "sayac-kurtarilan" }, h("strong", {}, para(kurtarilan)), " kurtarıldı") : null) : null;
  const hedef = kalan.reduce((t, x) => t + x.kazanc, 0), parali = kalan.filter((x) => x.kazanc > 0).length;
  const o = ozet(gorunumModeli());
  const manset = h("section", { class: "manset" + (hedef ? " dokumlu" : "") },
    h("div", { class: "manset-bas" }, h("p", { class: "manset-ust" }, uzunGun(b)), araclar(true)),
    h("h2", { class: "manset-ana" }, !kalan.length ? "Bugünün işleri tamam"
      : kareSay[0] ? `Bugün ${sayi(kareSay[0])} iş hemen yapılmalı`
      : "Bugün acil iş yok"),
    kalan.length ? h("p", { class: "manset-toplam" }, `Toplam ${sayi(kalan.length)} iş`, hedef ? ["; ", sayi(parali), " tanesi ", h("strong", {}, para(hedef)), " kurtarır"] : "") : null,
    h("p", { class: "manset-alt" }, `stokta ${para(o.toplam)} bağlı, ayda ${para(aylikMaliyet(durum.model, o.toplam))} bekleme maliyeti`),
    hedef ? (() => {
      const t = new Map(), kaynak = new Map();
      for (const x of kalan) if (x.kazanc > 0) {
        t.set(x.eylem, (t.get(x.eylem) || 0) + x.kazanc);
        const k = kaynak.get(x.eylem) || new Map(); k.set(x.g.kod, (k.get(x.g.kod) || 0) + x.kazanc); kaynak.set(x.eylem, k);
      }
      const sirali = [...t.entries()].sort((a, b) => b[1] - a[1]);
      return h("details", { class: "manset-dokum" },
        h("summary", {}, "Kurtarılacak para: ", sirali.map(([e, v]) => `${e} ${para(v)}`).join(" · ")),
        h("ul", {}, sirali.map(([e]) => h("li", {}, `${e}: `, [...kaynak.get(e).entries()].map(([kod, v]) => `“${SEKME_ADI[kod]}” listesinden ${para(v)}`).join(", ")))),
        h("p", {}, "Dört kutunun hepsi dahildir; grup başlıklarındaki tutarlar yalnız o grubun işleridir."),
        h("p", { class: "manset-alt-ic" }, `Toplam ${sayi(kalan.length)} iş; ${sayi(parali)} tanesi ${para(hedef)} kurtarır. Stokta ${para(o.toplam)} bağlı, ayda ${para(aylikMaliyet(durum.model, o.toplam))} bekleme maliyeti.`));
    })() : null,
    kareAtla);
  return [manset, notBolumu, ...bolum1, ...bolum2, ...bolum3, ...bolum4, kurallar(false), yapilanlar];
}

// Girişte karşılayan alan: para manşeti, notlar ve demetlenmiş işler.
function karsilamaCiz(l) { return yeniBugunCiz(l); }

// ---------------------------------------------------------------- Haftalık karne
// Her açılan gün için tek satırlık kayıt: bağlı para, miad, satılmayan, stok dönüş süresi, o gün yapılan iş ve kurtarılan para.
// Kayıt tek kaynaktan (model, özet, bugünün işleri) hesaplanır; işaretleme değişince aynı günün kaydı güncellenir.
function gecmisYaz(l) {
  const m = durum.model, gun = modelGunu(), o = ozet(m), abc = abcOzeti(m);
  const biten = yapilanKayitlari().filter((k) => k.gun === gun).map((k) => ({ kazanc: k.kazanc || 0 }));
  const kayit = { bagli: Math.round(o.toplam), miad: Math.round(o.miad), hareketsiz: Math.round(o.hareketsiz), kalem: o.kalem,
    devir: abc.devirGun === null ? null : Math.round(abc.devirGun), yapilan: biten.length, kurtarilan: Math.round(biten.reduce((t, x) => t + x.kazanc, 0)) };
  const g = durum.ayar.gecmis;
  if (JSON.stringify(g[gun]) === JSON.stringify(kayit)) return;
  g[gun] = kayit;
  for (const eski of Object.keys(g).sort().slice(0, -180)) delete g[eski]; // en çok 180 gün
  ayarYaz();
}

function karneCiz() {
  const m = durum.model, g = durum.ayar.gecmis, bugun = modelGunu();
  const gunler = Object.keys(g).filter((d) => d <= bugun).sort();
  const simdi = g[bugun], abc = abcOzeti(m);
  const gunFarki = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
  // Kıyas: 7 gün ve öncesindeki en yakın kayıt; yoksa eldeki en eski kayıt.
  const haftaOnce = gunler.filter((d) => gunFarki(d, bugun) >= 7).at(-1) || (gunler[0] !== bugun ? gunler[0] : null);
  const once = haftaOnce ? g[haftaOnce] : null;
  const kacGun = haftaOnce ? gunFarki(haftaOnce, bugun) : 0;
  const kiyasAdi = kacGun === 7 ? "geçen haftaya göre" : `${sayi(kacGun)} gün öncesine göre`;
  const fark = (anahtar, bicim, azalmasiIyi = true) => {
    if (!once) return null; // ilk gün: üstteki şerit zaten söylüyor
    if (once[anahtar] === null || once[anahtar] === undefined || simdi[anahtar] === null) return h("p", { class: "karne-fark" }, "kıyas için kayıt yok");
    const d = simdi[anahtar] - once[anahtar];
    if (!d) return h("p", { class: "karne-fark" }, `değişmedi, ${kiyasAdi}`);
    const iyi = azalmasiIyi ? d < 0 : d > 0;
    return h("p", { class: "karne-fark " + (iyi ? "iyi" : "kotu") }, h("strong", {}, `${d > 0 ? "+" : "−"}${bicim(Math.abs(d))}`), ` ${kiyasAdi} · ${iyi ? "iyileşti" : "kötüleşti"}`);
  };
  const kutu = (ad, deger, alt, farkEl) => h("div", { class: "karne-kutu" }, h("p", { class: "karne-ad" }, ad), h("p", { class: "karne-deger" }, deger),
    alt ? h("p", { class: "karne-alt" }, alt) : null, farkEl);
  const son7 = gunler.filter((d) => gunFarki(d, bugun) < 7).map((d) => g[d]);
  const yapilan7 = son7.reduce((t, x) => t + (x.yapilan || 0), 0), kurtarilan7 = son7.reduce((t, x) => t + (x.kurtarilan || 0), 0);
  // Bağlı paranın seyri: en çok son 30 kayıt, sade bir çizgi.
  const seri = gunler.slice(-30).map((d) => ({ d, v: g[d].bagli }));
  let cizgi = seri.length ? h("p", { class: "karne-aciklama" }, `Bağlı paranın seyri en az 3 günlük kayıtla çizilir; şimdilik ${sayi(seri.length)} kayıt var.`) : null;
  if (seri.length >= 3) {
    const en = Math.min(...seri.map((x) => x.v)), ust = Math.max(...seri.map((x) => x.v)), W = 600, H = 120, P = 6;
    const t0 = Date.parse(seri[0].d), tN = Date.parse(seri.at(-1).d); // noktalar kayıt sırasına göre değil tarihe göre dizilir
    const x = (i) => P + (tN > t0 ? ((Date.parse(seri[i].d) - t0) * (W - 2 * P)) / (tN - t0) : (i * (W - 2 * P)) / (seri.length - 1)), y = (v) => (ust === en ? H / 2 : H - P - ((v - en) * (H - 2 * P)) / (ust - en));
    cizgi = h("div", { class: "karne-cizgi" });
    cizgi.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${`Bağlı para: ${kisaTarih(seri[0].d)} ${para(seri[0].v)}, bugün ${para(seri.at(-1).v)}; en düşük ${para(en)}, en yüksek ${para(ust)}`}">` +
      `<polyline fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" points="${seri.map((s, i) => `${x(i).toFixed(1)},${y(s.v).toFixed(1)}`).join(" ")}"/>` +
      seri.map((s, i) => `<path d="M${x(i).toFixed(1)} ${y(s.v).toFixed(1)}h0" stroke="currentColor" stroke-width="7" stroke-linecap="round" vector-effect="non-scaling-stroke"><title>${kisaTarih(s.d)}: ${para(s.v)}</title></path>`).join("") + `</svg>`;
    cizgi.append(h("p", {}, h("span", {}, `${kisaTarih(seri[0].d)}: ${para(seri[0].v)}`), h("span", {}, `en düşük ${para(en)} · en yüksek ${para(ust)}`), h("span", {}, `bugün: ${para(seri.at(-1).v)}`)),
      h("details", { class: "karne-degerler" }, h("summary", {}, "Günlük değerler"),
        h("table", { class: "karne-tablo" }, h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Gün"), h("th", { scope: "col", class: "sayisal" }, "Bağlı para"))),
          h("tbody", {}, seri.map((s) => h("tr", {}, h("th", { scope: "row" }, kisaTarih(s.d)), h("td", { class: "sayisal", "data-ad": "Bağlı para" }, para(s.v))))))));
  }
  const yuzde = (x) => `%${Math.round(x * 100)}`;
  const SINIF_NOT = { A: "satışı taşıyan ürünler: stoksuz kalmasın", B: "orta: normal takip", C: "az satan ya da hiç satmayan: az tutun, iade ve önce satmaya aday" };
  const c = abc.siniflar.C, sinifToplam = abc.siniflar.A.kalem + abc.siniflar.B.kalem + c.kalem;
  // Her sınıf kendi kartıdır; başlığa tıklanınca ürünleri aynı kartın içinde, başlığın hemen altında açılır.
  // A ve B satış değerine, C bağlı paraya göre dizilir (C'de asıl soru paranın nerede yattığıdır).
  const gunde = (x) => (x.hiz > 0 ? (Math.round(x.hiz * (x.hiz >= 0.1 ? 10 : 100)) / (x.hiz >= 0.1 ? 10 : 100)).toString().replace(".", ",") : "0");
  const sinifKartlari = ["A", "B", "C"].map((k) => {
    const s = abc.siniflar[k], acik = durum.karneSinif === k, kimlik = "sinifDetay" + k;
    const bas = h("button", { class: "kucuk-isler sinif-bas", type: "button", "aria-expanded": String(acik), "aria-controls": kimlik,
      onclick: () => { durum.karneSinif = acik ? null : k; durum.karneSinifTum = false; ciz(); } },
      h("span", { class: "sinif-harf s-" + k }, k),
      h("span", { class: "sinif-ad" }, h("span", { class: "yb-ad" }, `${k} sınıfı · ${{ A: "cirosu yüksek", B: "cirosu orta", C: "cirosu düşük" }[k]}`, h("span", { class: "yb-sayi" }, `${sayi(s.kalem)} ürün`)),
        h("span", { class: "sinif-not" }, SINIF_NOT[k])),
      h("span", { class: "sinif-rakam" }, h("span", {}, `satışın ${yuzde(s.satisPay)}'i`), h("span", {}, `bağlı paranın ${yuzde(s.bagliPay)}'i`), h("strong", {}, para(s.bagli))),
      h("span", { class: "yb-ac" }, acik ? "Gizle" : "Göster", simge("ok")));
    if (!acik) return h("section", { class: "kucuk-bolum sinif-kart", "data-iz": "sinif:" + k }, bas);
    const anahtar = k === "C" ? "deger" : "yillikDeger";
    const urunler = m.urunler.filter((x) => (x.sinif || "C") === k && (x.adet || x.yillikDeger)).sort((x, y) => (y[anahtar] || 0) - (x[anahtar] || 0));
    const gor = durum.karneSinifTum ? urunler : urunler.slice(0, 20);
    return h("section", { class: "kucuk-bolum sinif-kart acik", "data-iz": "sinif:" + k }, bas,
      h("div", { id: kimlik, class: "kucuk-detay sinif-detay" },
        h("p", { class: "sinif-sira" }, k === "C" ? "En çok para bağlayan en üstte." : "En çok satış getiren en üstte."),
        h("div", { class: "tablo-sar" }, h("table", { class: "karne-tablo urunler" },
          h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Ürün"), h("th", { scope: "col" }, "Stok"), h("th", { scope: "col" }, "Günde satış"), h("th", { scope: "col" }, "Yıllık satış değeri"), h("th", { scope: "col" }, "Bağlı para"))),
          h("tbody", {}, gor.map((x) => h("tr", {}, h("th", { scope: "row" }, x.ad, h("span", { class: "sinif-barkod" }, [x.barkod, x.depo].filter(Boolean).join(" · "))),
            h("td", { "data-ad": "Stok" }, `${sayi(x.adet)} adet`), h("td", { "data-ad": "Günde satış" }, `${gunde(x)} adet`),
            h("td", { "data-ad": "Yıllık satış değeri" }, para(x.yillikDeger || 0)), h("td", { "data-ad": "Bağlı para" }, para(x.deger || 0))))))),
        gor.length < urunler.length ? h("div", { class: "kucuk-dip" }, h("button", { class: "baglanti", type: "button", onclick: () => { durum.karneSinifTum = true; ciz(); } },
          `${sayi(urunler.length - gor.length)} ürün daha var`)) : null));
  });
  return [
    h("div", { class: "panel-ust" }, h("div", {}, h("h2", {}, "Haftalık karne"),
      h("p", {}, "Stoğun gidişatı: bağlı para azalıyor mu, stok kaç günde dönüyor, bu hafta ne kadar iş yapıldı. Uygulamayı açtığınız her gün bir kayıt tutulur; bugünün kaydı tutuldu."))),
    !once ? h("p", { class: "bilgi" }, "Bugün ilk kayıt tutuldu. Kıyas için en az bir günlük daha kayıt gerekir; yarın açtığınızda farklar görünmeye başlar.") : null,
    h("div", { class: "karne-kutular" },
      kutu("Stokta bağlı para", para(simdi.bagli), `${sayi(simdi.kalem)} kalem stokta`, fark("bagli", para)),
      kutu("Stok kaç günde dönüyor", simdi.devir === null ? "–" : `${sayi(simdi.devir)} gün`, "bağlı para, bir günde satılanın maliyetine bölünür", fark("devir", (v) => `${sayi(v)} gün`)),
      kutu("Miadı yaklaşan", para(simdi.miad), `${m.ayar.miadOzetAy} ay içinde dolacak`, fark("miad", para)),
      kutu("Satılmayan", para(simdi.hareketsiz), `${m.ayar.hareketsizOzetAy} aydır hareketsiz`, fark("hareketsiz", para))),
    h("div", { class: "karne-kutular iki" },
      kutu("Son 7 günde yapılan iş", sayi(yapilan7), `${sayi(son7.length)} günün kaydı`, null),
      kutu("Son 7 günde kurtarılan para", para(kurtarilan7), "iade, önce satma ve miad işlerinden", null)),
    cizgi ? h("section", { class: "karne-bolum" }, h("h3", {}, "Bağlı paranın seyri"), cizgi) : null,
    h("section", { class: "karne-bolum" }, h("h3", {}, "Stok sınıfları"),
      h("p", { class: "karne-aciklama" }, "Ürünler yıllık satış değerine göre sınıflanır: satışın ilk %80'ini taşıyanlar A, sonraki %15 B, kalanı C." +
        (c.bagliPay > c.satisPay + 0.05 ? ` C sınıfı satışın ${yuzde(c.satisPay)}'ini getiriyor ama bağlı paranın ${yuzde(c.bagliPay)}'ini tutuyor (${para(c.bagli)}).` : "") +
        (sinifToplam > simdi.kalem ? ` Sınıflarda ${sayi(sinifToplam)} ürün sayılır: ${sayi(simdi.kalem)} kalem stokta, ${sayi(sinifToplam - simdi.kalem)} ürün şu an stokta yok ama son bir yılda satılmış.` : "")),
      sinifKartlari),
  ].filter(Boolean);
}

function takvimCiz() {
  const b = modelGunu();
  if (!durum.takvim) durum.takvim = { yil: +b.slice(0, 4), ay: +b.slice(5, 7) - 1, gun: b };
  const t = durum.takvim;
  const kay = (fark) => { const d = new Date(Date.UTC(t.yil, t.ay + fark, 1)); t.yil = d.getUTCFullYear(); t.ay = d.getUTCMonth(); ciz(); };
  const ayAdi = new Date(Date.UTC(t.yil, t.ay, 1)).toLocaleDateString("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" });
  const ilkGun = (new Date(Date.UTC(t.yil, t.ay, 1)).getUTCDay() + 6) % 7; // pazartesi = 0
  const gunSayisi = new Date(Date.UTC(t.yil, t.ay + 1, 0)).getUTCDate();
  const sayim = {};
  for (const n of durum.ayar.notlar) { const s = (sayim[n.tarih] ||= { acik: 0, bitti: 0 }); if (n.bitti) s.bitti++; else s.acik++; }
  const hucreler = [];
  for (let i = 0; i < ilkGun; i++) hucreler.push(h("span", { class: "tk-bos" }));
  for (let g = 1; g <= gunSayisi; g++) {
    const iso = `${t.yil}-${String(t.ay + 1).padStart(2, "0")}-${String(g).padStart(2, "0")}`;
    const s = sayim[iso];
    hucreler.push(h("button", {
      class: "tk-gun" + (iso === b ? " bugun" : "") + (iso === t.gun ? " secili" : "") + (iso < b ? " gecmis" : ""),
      type: "button", "aria-pressed": iso === t.gun ? "true" : "false",
      "aria-label": uzunGun(iso) + (iso === b ? ", bugün" : "") + (s ? `, ${s.acik + s.bitti} not` : ""),
      title: iso === b ? "Bugün" : null,
      onclick: () => { t.gun = iso; ciz(); },
    }, h("span", { class: "tk-no" }, g),
      s ? h("span", { class: "tk-not" + (s.acik ? "" : " bitti") }, s.acik ? `${s.acik} not` : "bitti") : null));
  }
  const secilenler = durum.ayar.notlar.filter((n) => n.tarih === t.gun).sort((x, y) => (x.saat || "99").localeCompare(y.saat || "99"));
  return [
    h("div", { class: "panel-ust" }, h("div", {}, h("h2", {}, "Takvim ve notlar"),
      h("p", {}, "Bir güne tıklayıp not yazın; saat verirseniz alarm çalar. Not, günü gelince Bugün sayfasının üstünde görünür ve bitirilene kadar orada kalır."))),
    h("div", { class: "tk-ust" },
      h("button", { class: "dugme sade kucuk", type: "button", onclick: () => kay(-1) }, "Önceki ay"),
      h("strong", {}, ayAdi),
      h("button", { class: "dugme sade kucuk", type: "button", onclick: () => kay(1) }, "Sonraki ay")),
    h("div", { class: "tk" },
      ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"].map((g) => h("span", { class: "tk-bas" }, g)), hucreler),
    h("h3", { class: "ara-baslik" }, uzunGun(t.gun) + (t.gun === b ? " (bugün)" : "")),
    secilenler.length ? h("ul", { class: "not-liste" }, secilenler.map((n) => notSatiri(n, false)))
      : h("p", { class: "cumle" }, "Bu güne not yazılmamış."),
    notFormu(t.gun),
  ];
}

// ---------------------------------------------------------------- nakit akışı ve kârlılık

const gunYaz = (t) => `${t.getUTCDate()} ${AYLAR[t.getUTCMonth()]}`;
const eksiPara = (x) => (x < 0 ? "−" : "") + para(Math.abs(x));
const isoGun = (t) => t.toISOString().slice(0, 10);

// Sistemin kendiliğinden bildiği ödemeler: "al" çıkan kayıtlı kampanyalar, vadesinde.
function nakitEkleri(l) {
  return l.kampanya.filter((s) => s.sonuc.karar === "al").map((s) => ({
    ad: `Kampanya: ${s.urun.ad}`, yon: "cikis", tutar: s.sonuc.enIyi.odenecek,
    tarih: isoGun(new Date(+durum.model.bugun + (Number(s.teklif.vade) || 0) * 86400000)),
  }));
}

function nakitHesapla(l) {
  const n = durum.ayar.nakit;
  if (n.kasa === "" || n.kasa === null || n.kasa === undefined) return null;
  const ekler = nakitEkleri(l);
  const akis = nakitAkisi(durum.model, n, ekler);
  return { akis, ekler, butce: siparisButcesi(durum.model, l.siparis, akis) };
}

// Bugün ekranındaki tek satırlık nakit durumu.
function nakitOzeti(l) {
  const git = h("button", { class: "baglanti", type: "button", onclick: () => sec("nakit") }, "Nakit akışını aç");
  const n = nakitHesapla(l);
  if (!n) return h("p", { class: "cumle" }, "Kasadaki parayı girerseniz sipariş önerileri nakde göre sıralanır. ", git);
  const b = n.butce;
  return h("p", { class: n.akis.enDusuk.tutar < 0 || !b.yetiyor ? "uyari" : "cumle" },
    n.akis.enDusuk.tutar < 0
      ? `Nakit açığı görünüyor: ${gunYaz(n.akis.enDusuk.tarih)} günü bakiye ${eksiPara(n.akis.enDusuk.tutar)}. `
      : `Önümüzdeki ${n.akis.ufuk} günde en düşük bakiye ${para(n.akis.enDusuk.tutar)} (${gunYaz(n.akis.enDusuk.tarih)}). `,
    b.yetiyor ? `Bugünkü ${para(b.toplam)} sipariş önerisinin tamamı karşılanıyor. `
      : `Sipariş önerilerinin ${para(b.erteleTutar)} tutarındaki ${sayi(b.ertele.length)} kalemi için nakit yetmiyor. `, git);
}

function nakitCiz(l) {
  const n = durum.ayar.nakit;
  const kaydet = () => { ayarYaz(); ciz(); };
  // Türkçe yazım da okunur: "250.000" -> 250000, "1.234,50" -> 1234.5
  const sayiAl = (v) => {
    let t = String(v).trim().replace(/\s|₺|tl$/gi, "");
    if (t === "") return "";
    const eksi = /^[-−]/.test(t); t = t.replace(/^[-−]/, "");
    const n = Number(/,/.test(t) ? t.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t);
    if (!Number.isFinite(n)) { bildir(`“${String(v).trim()}” tutar olarak okunamadı; yalnız rakam yazın (ör. 250.000 ya da 1.234,50).`); return ""; }
    return eksi ? -n : n;
  };
  const parcalar = [h("div", { class: "panel-ust" }, h("div", {}, h("h2", {}, "Nakit akışı"),
    h("p", {}, `Kasadaki parayı, beklediğiniz tahsilatları ve ödemelerinizi yazın; önümüzdeki ${durum.model.ayar.nakitUfukGun} gün hafta hafta hesaplanır ve sipariş önerileri bu paraya göre ayrılır.`)))];

  parcalar.push(h("div", { class: "filtre" },
    h("label", {}, "Bugün kasada ve bankada (₺)",
      h("input", { class: "genis", type: "text", inputmode: "decimal", value: n.kasa, placeholder: "girilmedi", onchange: (e) => { n.kasa = sayiAl(e.target.value); kaydet(); } })),
    h("label", {}, "Günlük peşin satış (₺)",
      h("input", { class: "genis", type: "text", inputmode: "decimal", value: n.gunlukPesin, placeholder: "0", onchange: (e) => { n.gunlukPesin = sayiAl(e.target.value); kaydet(); } }))));

  // Kalemler: tahsilat ve ödemeler
  const alan = (sinif, etiket, girdi) => h("label", { class: sinif }, etiket, girdi);
  const satir = (k, i) => h("li", {},
    alan("k-ad", "Açıklama", h("input", { type: "text", value: k.ad || "", placeholder: "SGK ödemesi, depo, kira…",
      onchange: (e) => { k.ad = e.target.value; kaydet(); } })),
    alan("k-yon", "Yön", h("select", { onchange: (e) => { k.yon = e.target.value; kaydet(); } },
      h("option", { value: "giris", selected: k.yon === "giris" }, "Tahsilat"),
      h("option", { value: "cikis", selected: k.yon !== "giris" }, "Ödeme"))),
    alan("k-tarih", "Tarih", h("input", { type: "date", value: k.tarih || "", onchange: (e) => { k.tarih = e.target.value; kaydet(); } })),
    alan("k-tutar", "Tutar (₺)", h("input", { type: "text", inputmode: "decimal", value: k.tutar ?? "",
      onchange: (e) => { const t = sayiAl(e.target.value); k.tutar = t === "" ? "" : Math.abs(t); if (t < 0) { e.target.value = k.tutar; bildir("Tutar artı yazılır; ödeme mi tahsilat mı olduğunu “Yön” belirler."); } kaydet(); } })),
    h("label", { class: "yatay" }, h("input", { type: "checkbox", checked: !!k.aylik, onchange: (e) => { k.aylik = e.target.checked; kaydet(); } }), "Her ay tekrarlar"),
    h("button", { class: "baglanti", type: "button", onclick: () => {
      n.kalemler.splice(i, 1); kaydet();
      bildir("Kalem silindi.", () => n.kalemler.splice(i, 0, k));
    } }, "Kalemi sil"));
  parcalar.push(
    h("h3", { class: "ara-baslik" }, "Tahsilatlar ve ödemeler"),
    n.kalemler.length ? h("ul", { class: "nakit-kalem" }, n.kalemler.map(satir))
      : h("p", { class: "cumle" }, "Henüz kalem yok. SGK ödemesini, depo ödemelerini, kira ve maaşı ekleyin."),
    h("div", { class: "araclar" },
      h("button", { class: "dugme sade", type: "button", onclick: () => {
        n.kalemler.push({ ad: "", yon: "cikis", tarih: isoGun(durum.model.bugun), tutar: "", aylik: false }); kaydet();
      } }, "Kalem ekle")));

  const s = nakitHesapla(l);
  if (!s) { parcalar.push(h("div", { class: "bos" }, "Hesap için önce kasadaki parayı girin.")); return parcalar; }
  const { akis, ekler, butce } = s;

  parcalar.push(h("div", { class: "kampanya-karar " + (akis.enDusuk.tutar < 0 ? "alma" : "al") },
    h("strong", {}, akis.enDusuk.tutar < 0 ? "Açık var" : "Yetiyor"),
    h("span", {}, akis.enDusuk.tutar < 0
      ? `${gunYaz(akis.enDusuk.tarih)} günü bakiye ${eksiPara(akis.enDusuk.tutar)} oluyor. O tarihten önce tahsilat gerekli ya da bir ödeme ertelenmeli.`
      : `Önümüzdeki ${akis.ufuk} günde bakiye hiç eksiye düşmüyor; en düşük nokta ${gunYaz(akis.enDusuk.tarih)} günü ${para(akis.enDusuk.tutar)}.`)));
  if (akis.gecmis) parcalar.push(h("p", { class: "cumle" }, `${sayi(akis.gecmis)} kalemin tarihi geçmiş; hesaba katılmadı.`));
  if (ekler.length) parcalar.push(h("p", { class: "cumle" }, `Kayıtlı kampanyalardan ${sayi(ekler.length)} ödeme (${para(ekler.reduce((t, e) => t + e.tutar, 0))}) vadesinde hesaba katıldı.`));

  parcalar.push(h("h3", { class: "ara-baslik" }, "Hafta hafta"),
    h("div", { class: "tablo-sar" }, h("table", { class: "dar-tablo" },
      h("thead", {}, h("tr", {}, ["Hafta", "Giren", "Çıkan", "Hafta sonu bakiye"].map((b, i) => h("th", { class: i ? "sayisal" : null, scope: "col" }, b)))),
      h("tbody", {}, akis.haftalar.map((w) => h("tr", {},
        h("td", {}, `${gunYaz(w.bas)} – ${gunYaz(w.son)}`),
        h("td", { class: "sayisal" }, para(w.giris)),
        h("td", { class: "sayisal" }, para(w.cikis)),
        h("td", { class: "sayisal" }, w.kapanis < 0 ? h("span", { class: "rozet kritik" }, eksiPara(w.kapanis)) : para(w.kapanis),
          w.dip < 0 && w.kapanis >= 0 ? h("span", { class: "hafta-not" }, `hafta içinde ${eksiPara(w.dip)} oldu`) : null)))))));

  // Sipariş önerileri nakde göre
  parcalar.push(h("h3", { class: "ara-baslik" }, "Sipariş önerileri bu parayla"),
    h("p", { class: "cumle" }, `Siparişin ödemesi ${sayi(butce.vade)} gün sonra çıkar sayıldı. O günden sonra bakiyenin en düşük noktası ${eksiPara(butce.butce)}; siparişe ayrılabilecek para bu. ` +
      (butce.yetiyor ? `Bugünkü ${para(butce.toplam)} önerinin tamamı karşılanıyor.`
        : `Öneriler ${para(butce.toplam)} tutuyor: ${para(butce.alTutar)} tutarındaki ${sayi(butce.al.length)} kalem alınabilir, ${para(butce.erteleTutar)} tutarındaki ${sayi(butce.ertele.length)} kalem ertelenmeli. Her liraya en çok kâr getiren önce alındı.`)));
  if (!butce.yetiyor) {
    const sutunlar = [S.urun,
      { ad: "Önerilen", sayisal: true, hucre: (x) => `${sayi(x.oneri)} adet`, csv: (x) => x.oneri },
      S.tutar("Tutar"),
      { ad: "Günlük kâr", sayisal: true, hucre: (x) => (x.gunlukKar ? para(x.gunlukKar) : "bilinmiyor"), csv: (x) => Math.round(x.gunlukKar || 0) },
      { ad: "Karar", hucre: (x) => h("span", { class: "rozet " + (x.al ? "var" : "dikkat") }, x.al ? "al" : "ertele"), csv: (x) => (x.al ? "al" : "ertele") }];
    parcalar.push(...tablo(sutunlar, [...butce.al.map((x) => ({ ...x, al: true })), ...butce.ertele.map((x) => ({ ...x, al: false }))], ""));
  }
  return parcalar;
}

function karlilikCiz(satirlar) {
  if (!satirlar.length) {
    return [h("div", { class: "panel-ust" }, h("div", {}, h("h2", {}, "Kârlılık"))),
      h("div", { class: "bos" }, "Kârlılık için stok dosyasında satış fiyatı sütunu gerekli.")];
  }
  const zarar = satirlar.filter((s) => s.deger < 0);
  const sutunlar = [S.urun, S.barkod,
    { ad: "Aylık kâr", sayisal: true, hucre: (s) => para(s.aylikKar), csv: (s) => Math.round(s.aylikKar) },
    { ad: "Bekleme maliyeti", sayisal: true, hucre: (s) => para(s.bekleme), csv: (s) => Math.round(s.bekleme) },
    { ad: "Net", sayisal: true, sinif: "para", hucre: (s) => (s.deger < 0 ? h("span", { class: "rozet kritik" }, eksiPara(s.deger)) : para(s.deger)), csv: (s) => Math.round(s.deger) },
    { ad: "Yatan paranın yıllık getirisi", baslikNot: "%100: bir yılda bağladığı para kadar kâr", sayisal: true, hucre: (s) => (s.getiri === null ? "" : `%${sayi(Math.round(s.getiri))}`), csv: (s) => (s.getiri === null ? "" : Math.round(s.getiri)) },
    S.gerekce];
  return [panelUst(`Her ürünün ayda getirdiği kâr ve bekleme maliyeti. ${sayi(zarar.length)} kalem bekleme maliyetini çıkarmıyor (${para(zarar.reduce((t, s) => t + s.bagli, 0))} bağlı).`,
    satirlar, "ayda kalan kâr (bekleme maliyeti düşülmüş)", "karlilik", sutunlar),
    ...bilgiListesi(sutunlar.filter((s) => !s.yalnizCsv), satirlar, "")];
}

// ---------------------------------------------------------------- kampanya teklifi

// Teklifteki ürünü bulur: stokta varsa oradan, yoksa katalogdan (stoksuz, satışsız).
function kampanyaUrunu(barkod) {
  const u = durum.model.barkodla.get(barkod);
  if (u) return u;
  const k = durum.katalog.bul(barkod);
  return k ? { barkod: k.barkod, ad: k.ad, adet: 0, bekleyen: 0, hiz: 0, maliyet: 0, muadiller: [], muadilStok: 0, partiler: [] } : null;
}

function kampanyaHesapla(t) {
  const u = kampanyaUrunu(t.barkod);
  if (!u) return null;
  const gunluk = t.aylik !== "" && t.aylik !== null && t.aylik !== undefined ? Number(t.aylik) / 30.4375 : u.hiz;
  return { urun: u, teklif: t, sonuc: kampanyaDegerlendir(durum.model, {
    fiyat: t.fiyat, x: t.x, y: t.y, vadeGun: t.vade, miadAy: t.miadAy === "" ? null : Number(t.miadAy),
    gunlukSatis: gunluk, eldeki: (u.adet || 0) + (u.bekleyen || 0) }) };
}

// Kasa girilmişse kampanya kararları nakde göre süzülür; girilmemişse olduğu gibi kalır.
function kampanyaNakitli(liste, siparisToplam) {
  const n = durum.ayar.nakit;
  if (n.kasa === "" || n.kasa === null || n.kasa === undefined) return liste;
  return kampanyaButcesi(durum.model, liste, siparisToplam, nakitAkisi(durum.model, n, []));
}

function kayitliKampanyalar(siparisToplam) {
  return kampanyaNakitli(durum.ayar.kampanyalar.map(kampanyaHesapla).filter(Boolean), siparisToplam).map((k) => ({
    ...k, deger: k.sonuc.enIyi ? k.sonuc.enIyi.kazanc : 0, gerekce: k.sonuc.neden,
  }));
}

function kampanyaCiz(kayitli) {
  const t = durum.kampanya;
  const sonucKutu = h("div", {});
  const alan = (etiket, ad, ek = {}) => h("label", {}, etiket,
    h("input", { type: "number", min: "0", step: "any", inputmode: "decimal", value: t[ad] ?? "", ...ek,
      oninput: (e) => { t[ad] = e.target.value === "" ? "" : Number(e.target.value); sonucYaz(); } }));

  function sonucYaz() {
    if (!t) return;
    const ham = kampanyaHesapla(t);
    const digerleri = durum.ayar.kampanyalar.filter((x) => x.barkod !== t.barkod).map(kampanyaHesapla).filter(Boolean);
    const k = kampanyaNakitli([...digerleri, ham], siparisVeAlma(durum.model).siparis.reduce((top, x) => top + x.deger, 0)).at(-1);
    const s = k.sonuc;
    if (s.karar === "eksik") { sonucKutu.replaceChildren(h("p", { class: "cumle" }, s.neden)); return; }
    const u = k.urun;
    sonucKutu.replaceChildren(
      h("div", { class: "kampanya-karar " + (s.karar === "al" ? "al" : "alma") },
        h("strong", {}, s.karar === "al" ? "Al" : s.karar === "ertele" ? "Ertele" : "Alma"), h("span", {}, s.neden)),
      h("ul", { class: "kampanya-ayrinti" },
        h("li", {}, `${s.x}+${s.y}: adet başı maliyet ${para(s.fiyat)} yerine ${para(s.birim)} (%${Math.round(s.indirim * 100)} indirim).`),
        Number.isFinite(s.degerGun) ? h("li", {}, `Yıllık %${sayi(durum.model.ayar.paraMaliyetiYillik)} para maliyeti ve ${sayi(s.vade)} gün vadeyle bu teklif parayı en çok ${sayi(Math.floor(s.degerGun))} gün bekletmeye değer.`) : null,
        h("li", {}, Number.isFinite(s.eldekiGun) ? `Elde ve yolda ${sayi((u.adet || 0) + (u.bekleyen || 0))} adet var, ${sayi(Math.floor(s.eldekiGun))} gün yeter.` : "Satış hızı bilinmiyor."),
        u.muadilStok ? h("li", {}, `Rafta muadili ${sayi(u.muadilStok)} adet var; onlar da aynı talebi karşılıyor, hesaba katılmadı.`) : null,
        ),
      s.secenekler.length ? h("div", { class: "tablo-sar" }, h("table", { class: "dar-tablo" },
        h("thead", {}, h("tr", {}, ["Paket", "Gelen adet", "Ödenecek", "Stok yeter", "Kazanç"].map((b, i) => h("th", { class: i ? "sayisal" : null, scope: "col" }, b)))),
        h("tbody", {}, s.secenekler.map((o) => h("tr", { class: s.enIyi && o.n === s.enIyi.n ? "secili-satir" : null },
          h("td", {}, `${sayi(o.n)} paket`),
          h("td", { class: "sayisal" }, sayi(o.adet)),
          h("td", { class: "sayisal" }, para(o.odenecek)),
          h("td", { class: "sayisal" }, `${sayi(Math.floor(o.yeterGun))} gün`),
          h("td", { class: "sayisal" }, (o.kazanc < 0 ? "−" : "") + para(Math.abs(o.kazanc)) + (o.yanan ? ` (${sayi(o.yanan)} adet miadda kalır)` : ""))))))) : null,
      h("div", { class: "araclar" },
        h("button", { class: "dugme sade", type: "button", onclick: () => {
          durum.ayar.kampanyalar = [...durum.ayar.kampanyalar.filter((x) => x.barkod !== t.barkod), { ...t }];
          ayarYaz(); durum.kampanya = null; ciz();
        } }, "Teklifi kaydet"),
        h("button", { class: "dugme sade", type: "button", onclick: () => { durum.kampanya = null; ciz(); } }, "Vazgeç")));
  }

  // Ürün seçimi
  const eslesenler = h("div", { class: "kampanya-eslesen" });
  const urunSec = (u) => {
    durum.kampanya = { barkod: u.barkod, fiyat: u.maliyet || "", x: 10, y: 1, vade: 60, miadAy: "",
      aylik: u.hiz ? Math.round(u.hiz * 30.4375 * 10) / 10 : "" };
    ciz();
  };
  const secici = h("input", { class: "ara-kutu", type: "search", placeholder: "ürün adı ya da barkod",
    oninput: (e) => {
      const metin = e.target.value.trim();
      const bulunan = metin.length < 2 ? [] : urunAra(durum.model, durum.katalog, metin, 8);
      eslesenler.replaceChildren(...(metin.length >= 2 && !bulunan.length
        ? [h("p", { class: "urun-alt", role: "status" }, "Eşleşen ürün yok. Adı kısaltın ya da barkodla arayın.")]
        : bulunan.map((r) => h("button", { class: "kampanya-urun", type: "button", onclick: () => urunSec(r.urun) },
          h("span", {}, r.urun.ad), h("span", { class: "urun-alt" }, r.urun.adet ? `stokta ${sayi(r.urun.adet)} adet` : "stokta yok")))));
    } });

  secici.id = "kampanyaAra";
  const parcalar = [h("div", { class: "panel-ust" }, h("div", {}, h("h2", {}, "Kampanya teklifi"),
    h("p", {}, "Deponun teklifini yazın; alıp almamanız ve kaç paket almanız gerektiği satış hızınıza, stoğunuza, paranın maliyetine ve kasanıza göre hesaplanır.")))];

  if (!t) {
    parcalar.push(h("label", { class: "alan-etiket", for: "kampanyaAra" }, "Teklifin ürünü"), secici, eslesenler);
  } else {
    const u = kampanyaUrunu(t.barkod);
    parcalar.push(
      h("p", { class: "cumle" }, h("strong", {}, u ? u.ad : t.barkod), " · ",
        h("button", { class: "baglanti", type: "button", onclick: () => { durum.kampanya = null; ciz(); } }, "Başka ürün seç")),
      h("div", { class: "filtre" },
        alan("Birim fiyat (₺)", "fiyat"),
        h("label", {}, "Mal fazlası", h("span", { class: "aralik" },
          h("input", { type: "number", min: "1", step: "1", inputmode: "numeric", value: t.x, "aria-label": "Ödenen adet", oninput: (e) => { t.x = Number(e.target.value); sonucYaz(); } }), "+",
          h("input", { type: "number", min: "0", step: "1", inputmode: "numeric", value: t.y, "aria-label": "Bedava adet", oninput: (e) => { t.y = Number(e.target.value); sonucYaz(); } }))),
        alan("Vade (gün)", "vade", { step: "1", inputmode: "numeric" }),
        alan("Gelecek malın miadı (ay)", "miadAy", { step: "1", inputmode: "numeric", placeholder: "bilinmiyor" }),
        alan("Aylık satış (adet)", "aylik", { placeholder: "satışı yok" })),
      sonucKutu);
    sonucYaz();
  }

  if (kayitli.length) {
    const sutunlar = [
      { ...S.urun, ad: "Ürün" },
      { ad: "Teklif", hucre: (s) => `${s.teklif.x}+${s.teklif.y}, ${sayi(s.teklif.vade || 0)} gün vade`, csv: (s) => `${s.teklif.x}+${s.teklif.y}` },
      { ad: "Karar", hucre: (s) => h("span", { class: "rozet " + (s.sonuc.karar === "al" ? "var" : s.sonuc.karar === "ertele" ? "dikkat" : "yok") }, s.sonuc.karar === "al" ? `al · ${sayi(s.sonuc.enIyi.n)} paket` : s.sonuc.karar === "ertele" ? "ertele" : "alma"), csv: (s) => s.sonuc.karar },
      S.tutar("Kazanç"), S.gerekce,
      { ad: "", hucre: (s) => h("span", { class: "satir-islem" },
        h("button", { class: "dugme sade kucuk", type: "button", onclick: () => { durum.kampanya = { ...s.teklif }; ciz(); } }, "Teklifi düzenle"), " ",
        h("button", { class: "dugme sade kucuk", type: "button", onclick: () => {
          durum.ayar.kampanyalar = durum.ayar.kampanyalar.filter((x) => x.barkod !== s.teklif.barkod); ayarYaz(); ciz();
          bildir("Teklif silindi.", () => durum.ayar.kampanyalar.push(s.teklif));
        } }, "Teklifi sil")) },
    ];
    parcalar.push(h("h3", { class: "ara-baslik" }, "Kayıtlı teklifler"),
      h("p", { class: "cumle" }, "Stok ve satışlar değiştikçe her gün yeniden değerlendirilir; \"al\" çıkanlar Bugün ekranında görünür. Süresi dolan teklifi silin."),
      ...tablo(sutunlar, kayitli, ""));
  }
  return parcalar;
}

function sureCiz(satirlar) {
  const a = durum.model.ayar;
  const sutunlar = [S.urun, S.barkod,
    { ad: "İş", hucre: (s) => h("span", { class: "rozet " + (s.tur === "iade" ? "muadil" : "notr") }, s.tur === "iade" ? "iade süresi" : "miad"), csv: (s) => (s.tur === "iade" ? "iade süresi" : "miad") },
    { ad: "Son gün", hucre: (s) => [`${gunYaz(s.sonGun)} `, h("span", { class: "rozet " + (s.gun <= 7 ? "kritik" : "dikkat") },
        s.gun < 0 ? "geçti" : s.gun === 0 ? "bugün" : `${sayi(s.gun)} gün`)], csv: (s) => s.gun },
    { ad: "Adet", sayisal: true, hucre: (s) => sayi(s.adet), csv: (s) => s.adet },
    { ad: "Miad", hucre: (s) => miadRozet(s.miad, s.miadAy, s.sonrasi ? " ya da sonrası" : ""), csv: (s) => s.miad },
    S.tutar("Tutar"),
    S.gerekce];
  return [panelUst(`${a.sureUyariGun} gün içinde iade süresi kapanacak ya da miadı dolacak partiler; en yakın tarih üstte. İade süresi depo kuralından (Ayarlar) hesaplanır.`,
    satirlar, "süreye bağlı stok", "suresi-yaklasan", sutunlar),
    satirlar.some((x) => x.tur === "iade" && x.gerekce.startsWith("Depolar")) ? h("p", { class: "bilgi kural-yok" },
      `Bazı depolar için ayrı kural girilmedi; o ürünlerde iade süresi varsayılan kurala göre (${varsayilanEsikMetni()}) hesaplandı. `,
      h("button", { class: "baglanti", type: "button", onclick: () => document.getElementById("ayarAc").click() }, "Depo iade kuralı ekle")) : null,
    ...isListesi("sure", satirlar, `Önümüzdeki ${a.sureUyariGun} gün içinde süresi dolacak parti yok.`, { ek: (s) => [`miad ${miadS(s)}`, s.tur === "iade" ? edilmezDugme(s.urun) : null] })];
}

function durduCiz(satirlar) {
  const sutunlar = [S.urun, S.barkod,
    { ad: "Adet", sayisal: true, hucre: (s) => sayi(s.adet), csv: (s) => s.adet },
    { ad: "Öneri", hucre: (s) => (s.oneri === "iade" ? "İade et" : s.oneri === "takas" ? "Takasa çıkar" : "Önce sat"), csv: (s) => (s.oneri === "iade" ? "İade et" : s.oneri === "takas" ? "Takasa çıkar" : "Önce sat") },
    { ad: "Kaç gündür", sayisal: true, hucre: (s) => `${sayi(s.gun)} gün`, csv: (s) => s.gun },
    { ad: "Miad", hucre: (s) => miadRozet(s.miad, s.miadAy, s.sonrasi ? " ya da sonrası" : ""), csv: (s) => s.miad || "" },
    S.tutar("Bağlı para"),
    { ad: "Aylık maliyet", sayisal: true, hucre: (s) => para(s.aylik), csv: (s) => Math.round(s.aylik) },
    S.gerekce];
  return [panelUst(`Varsayılan iade kuralı: ${varsayilanEsikMetni()}. Düzenli satılırken ${durum.model.ayar.durmaGun} gündür hiç satılmayan ürünler; hekim gitmiş ya da muadile dönülmüş olabilir. Her ürün için tek öneri var: depo geri alıyorsa iade edin, almıyorsa öne alıp satın; iade edilemiyorsa takasa çıkarın.`,
    satirlar, "bağlı para", "satisi-durdu", sutunlar),
    ...isListesi("durdu", satirlar, "Satışı aniden duran ürün görünmüyor.", { ek: (s) => [s.miad ? `miad ${miadS(s)}` : null, s.oneri !== "sat" ? edilmezDugme(s.urun) : null] })];
}

// Terimler: kartlarda ve listelerde geçen sözcüklerin kısa tanımı. Rakamlar o anki ayarlardan gelir.
// Terimin sayfadaki yeri: "Hemen yap" -> terim-hemen-yap. Bugün'deki "Ne demek?" bağlantıları buraya gelir.
function terimId(t) { return "terim-" + t.toLocaleLowerCase("tr").replace(/[çğıöşü]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" })[c]).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
function terimeGit(t, donus) {
  durum.terimDonus = donus ? { ...donus, terim: t } : null;
  sec("terimler");
  setTimeout(() => { const d = document.getElementById(terimId(t)); if (!d) return;
    d.scrollIntoView({ block: "center" }); d.focus({ preventScroll: true }); d.classList.add("vurgu"); setTimeout(() => d.classList.remove("vurgu"), 1600); }, 150);
}
function terimdenDon() {
  const d = durum.terimDonus; durum.terimDonus = null;
  if (!d) return;
  sec(d.sekme);
  setTimeout(() => { const b = document.querySelector(`.nedir[data-kare="${d.kare}"]`); if (!b) return; b.scrollIntoView({ block: "center" }); b.focus({ preventScroll: true }); }, 150);
}
function terimlerCiz() {
  const a = durum.model.ayar, esik = varsayilanEsik();
  const T = [
    ["Miad", "Ürünün son kullanma tarihi. Araç ay olarak tutar; “Ara 2028 ya da sonrası” miad raporunun o tarihe kadar listelediği, gerçek miadın daha uzak olabileceği anlamına gelir."],
    ["Muadil", "Aynı etken madde ve dozda, birbirinin yerine verilebilen ilaç (SGK eşdeğer grubu). “Muadili rafta” listesi, muadili yeterince olan ürüne yeni sipariş vermemeyi önerir."],
    ["Bağlı para", "Raftaki ürünlerin alış maliyeti toplamı: satılana kadar kasada olmayan para."],
    ["Bekleme maliyeti", `Bağlı paranın başka yerde kazandıracağı tutar. Yıllık %${sayi(a.paraMaliyetiYillik)} üzerinden hesaplanır (Ayarlar'dan değişir).`],
    ["Satış hızı", `Son ${sayi(a.hizPenceresiGun)} günde günde ortalama kaç adet satıldığı. Yavaş ürünlerde “23 günde 1 adet” diye yazılır.`],
    ["İade et", `Uzun süredir satılmayan ve depoya geri verilebilecek ürün. Varsayılan kural: ${varsayilanEsikMetni()}; depoya özel kural Ayarlar'dan girilir.`],
    ["İade hakkı bu ay bitiyor", "Miadı iade sınırına bir aydan az kalan ürün: bu ay iade edilmezse depo artık almaz."],
    ["Takasa çıkar", "Depoya iade edilemeyen (ör. ortak alımdan gelen) ve satılmayan ürün; ürünün gittiği bir eczaneyle takaslanır."],
    ["Önce sat", "Miadı yaklaşan ve bu satış hızıyla miada kadar satılamayacak ürün: tezgâhta öne alınır."],
    ["Satışı durdu", `Düzenli satılırken ${sayi(a.durmaGun)} gündür hiç satılmayan ürün; hekim gitmiş ya da muadile dönülmüş olabilir.`],
    ["Fazla stok", `Satılan ama ${sayi(a.fazlaStokGun)} günden uzun yetecek kadar tutulan ürün; fazlası satılana kadar yeni sipariş verilmez.`],
    ["Acil / önemli (dört kutu)", `Bugün sayfası işleri iki soruya göre ayırır. Acil: bugün yapılmazsa satış ya da iade hakkı kaçar. Önemli: ürün haftada en az ${sayi(a.onemliHaftalikSatis)} adet satıyor ya da işin para etkisi ${para(Number(a.kucukIsTutar))} üstünde. Para etkisi siparişte ürün rafta yokken bir ayda kaçacak kârdır (kartta yazan sipariş tutarı değil); öbür işlerde kurtarılan paradır.`],
    ["Hemen yap", "Acil ve önemli: stoğu biten sık satan ürünün siparişi, süresi bugün dolan büyük iade. Bugün yapılır."],
    ["Planla", "Önemli ama acil değil: ürün sık satıyor ya da para etkisi büyük. Bu hafta içinde yapılır; en değerlileri açık gelir."],
    ["Toplu yap", "Acil ama önemli değil: stoğu bitti ya da süresi bugün doluyor, ama ürün az satıyor ya da tutarı küçük. Tek tek uğraşılmaz; aynı depoya giden işler tek seferde bitirilir."],
    ["Bekleyebilir", "Ne acil ne büyük: vakit kalınca."],
    ["Kurtarılacak para", "Yapılacak işlerle kasaya dönecek ya da yanmaktan kurtulacak para; sipariş tutarı buna girmez."],
    ["Süresi yaklaşan", "İade hakkı ya da miadı önümüzdeki günlerde dolacak ürünler; en yakın tarih üstte."],
    ["Muadili rafta", "Rafta muadili yeterince olan ürün: yeni sipariş vermek yerine muadil verilir."],
    ["Kritik stok", `Eczane programına ürün başına girilen alt sınır: stok buna düşünce ürün eksik listesine girer. Rafine'nin önerisi, ürünün satıldığı günlerin dörtte üçünde bir günde satılan en çok adetin depo gelene kadar geçen süreye (${sayi(a.teslimSaat)} saat) düşen payı, en az 1. Yalnız haftada en az ${sayi(a.onemliHaftalikSatis)} adet satan ürünler listelenir.`],
    ["Daha kârlısını ver", "Rafta aynı etken madde ve dozda daha kârlı bir ürün varken satılan ürün; tezgâhta o önerilir (hastanın ödeyeceği farkı ve hekimin tercihini gözetin)."],
    ["Depoyu ara", "Sipariş edilip uzun süredir gelmeyen ürün: depoya sorulur."],
    ["Gelen siparişi stoğa gir", "Teslim alınmış ama eczane programına stok olarak girilmemiş sipariş."],
    ["Geri döner / sipariş tutarı / miadda yanacak", "Kartlardaki para etiketleri: iade edilince geri alınacak tutar; siparişin alış tutarı; miada kadar satılamayıp elde kalacak kutuların maliyeti."],
    ["Raf bekliyor", `Sipariş edilip ${sayi(a.rafBeklemeGun)} günden uzun süredir rafa girmemiş ürün: ya gelmedi ya da teslim alındı ama stoğa girilmedi.`],
    ["Kaçan kâr", "Ürün rafta yokken satılamayan kutuların kârı; sipariş kartlarında günlük olarak yazar."],
    ["Cirosu yüksek / orta / düşük (A, B, C)", "Ürünlerin satış tutarına göre sınıfı: satışın çoğunu getiren az sayıda ürün A, en az getirenler C."],
    ["Yatan paranın yıllık getirisi", "Kârlılık listesinde: ürünün bir yılda getirdiği kârın, rafta bağladığı paraya oranı. %100, bir yılda bağladığı para kadar kâr demektir."],
    ["Ayda kalan kâr", "Kârlılık listesinde: ürünün aylık kârından, bağladığı paranın aylık bekleme maliyeti düşüldükten sonra kalan."],
  ];
  return [h("div", { class: "panel-ust" }, h("div", {}, h("h2", {}, "Terimler"), h("p", {}, "Listelerde ve kartlarda geçen sözcüklerin kısa tanımları."))),
    h("dl", { class: "terimler" }, T.flatMap(([t, d]) => [h("dt", { id: terimId(t), tabindex: "-1" }, t), h("dd", {}, d,
      durum.terimDonus && durum.terimDonus.terim === t ? [" ", h("button", { class: "baglanti terim-donus", type: "button", onclick: terimdenDon }, "Bugün'e dön")] : null)]))];
}

function takasCiz(satirlar) {
  const sutunlar = [S.urun, S.barkod,
    { ad: "Adet", sayisal: true, hucre: (s) => sayi(s.adet), csv: (s) => s.adet },
    { ad: "Miad", hucre: (s) => miadRozet(s.miad, s.miadAy, s.sonrasi ? " ya da sonrası" : ""), csv: (s) => s.miad || "" },
    S.tutar("Bağlı para"),
    { ad: "Aylık maliyet", sayisal: true, hucre: (s) => para(s.aylik), csv: (s) => Math.round(s.aylik) },
    S.gerekce];
  return [panelUst(`“İade edilemiyor” diye işaretlediğiniz ve ${durum.model.ayar.hareketsizOzetAy} aydır satılmayan ürünler; ürünün gittiği bir eczaneyle takaslayın. Süre Ayarlar'daki “satılmayan stok” eşiğidir (İade et listesinin kendi süresi var, filtresinden değişir).`,
      satirlar, "bağlı para", "takasa-cikar", sutunlar),
    ...isListesi("takas", satirlar, "Takasa çıkacak ürün yok. İade et listesinde depoya iade edemeyeceğiniz bir ürün görürseniz “İade edilemiyor, takasa çıkar”a basın; buraya gelir.",
      { ek: (s) => [s.miad ? `miad ${miadS(s)}` : null, s.urun.sonSatis ? `son satış ${tarihYaz(s.urun.sonSatis)}` : "hiç satılmadı", edilmezDugme(s.urun)] })];
}

function eritCiz(satirlar) {
  const sutunlar = [S.urun, S.barkod,
    { ad: "Elde kalacak", sayisal: true, hucre: (s) => sayi(s.adet), csv: (s) => s.adet },
    { ad: "Miad", hucre: (s) => miadRozet(s.miad, s.miadAy, s.sonrasi ? " ya da sonrası" : ""), csv: (s) => s.miad },
    S.tutar("Yanacak para"), S.gerekce];
  return [panelUst("Bu satış hızıyla miadından önce bitmeyecek ürünler (iade edilebilenler hariç). Tezgâhta öne alın ya da muadili yerine verin.",
    satirlar, "miadda yanacak", "once-sat", sutunlar),
    ...isListesi("erit", satirlar, "Miadından önce satılamayacak ürün görünmüyor.")];
}

function fazlaCiz(satirlar) {
  const sutunlar = [S.urun, S.barkod,
    { ad: "Fazla adet", sayisal: true, hucre: (s) => sayi(s.adet), csv: (s) => s.adet },
    S.tutar("Fazladan bağlı"),
    { ad: "Aylık maliyet", sayisal: true, hucre: (s) => para(s.aylik), csv: (s) => Math.round(s.aylik) },
    S.gerekce];
  return [panelUst(`Satılan ama ${durum.model.ayar.fazlaStokGun} günden uzun yetecek kadar tutulan ürünler. Fazlası satılana kadar yeni sipariş vermeyin.`,
    satirlar, "fazladan bağlı", "fazla-stok", sutunlar),
    ...isListesi("fazla", satirlar, "Fazla tutulan ürün görünmüyor.", { ek: (s) => [`${sayi(s.adet)} adet fazla`] })];
}

function karliCiz(satirlar) {
  const sutunlar = [
    { ...S.urun, ad: "Satılan" }, S.barkod,
    { ad: "Yerine verilecek", hucre: (s) => urunHucre(s.hedef), csv: (s) => s.hedef.ad },
    { ad: "Adet başı fark", sayisal: true, hucre: (s) => para(s.fark), csv: (s) => Math.round(s.fark) },
    S.tutar("Ayda ek kâr"), S.gerekce];
  return [panelUst("Rafta aynı eşdeğer grubundan daha kârlısı varken satılan ürünler. Hastanın ödeyeceği farkı ve hekimin tercihini gözetin.",
    satirlar, "ayda ek kâr", "karli-muadil", sutunlar),
    ...isListesi("karli", satirlar, "Daha kârlı muadili rafta olan ürün yok ya da satış fiyatı verisi eksik.", { ek: (s) => [`adet başı ${para(s.fark)} fark`] })];
}

// ---------------------------------------------------------------- özet kutularının ayrıntısı

function kStokCiz(satirlar) {
  const sutunlar = [
    S.urun, S.barkod,
    { ad: "Adet", sayisal: true, hucre: (s) => sayi(s.adet), csv: (s) => s.adet },
    { ad: "Birim maliyet", sayisal: true, hucre: (s) => para(s.urun.maliyet), csv: (s) => s.urun.maliyet },
    { ad: "En yakın miad", hucre: (s) => miadS(s.urun.partiler[0] || {}), csv: (s) => s.urun.partiler[0]?.miad || "" },
    { ad: "Ciro sınıfı", hucre: (s) => (s.urun.sinif ? { A: "cirosu yüksek", B: "cirosu orta", C: "cirosu düşük" }[s.urun.sinif] : ""), csv: (s) => s.urun.sinif || "" },
    S.tutar("Stok değeri"),
    { ad: "Durum", hucre: (s) => h("div", { class: "gerekce" }, s.gerekce), csv: (s) => s.gerekce },
  ];
  return [
    panelUst("Stoktaki bütün ürünler; en çok para bağlayan en üstte. Tutarlar maliyet üzerindendir.", satirlar, "toplam stok değeri", "stok-degeri", sutunlar),
    ...bilgiListesi(sutunlar.filter((s) => !s.yalnizCsv), satirlar, "Stokta ürün yok."),
  ];
}

function kHareketsizCiz(satirlar) {
  const sutunlar = [
    S.urun, S.barkod,
    { ad: "Adet", sayisal: true, hucre: (s) => sayi(s.adet), csv: (s) => s.adet },
    { ad: "Son satış", hucre: (s) => (s.urun.sonSatis ? tarihYaz(s.urun.sonSatis) : "yok"), csv: (s) => (s.urun.sonSatis ? s.urun.sonSatis.toISOString().slice(0, 10) : "") },
    { ad: "En yakın miad", hucre: (s) => miadS(s.urun.partiler[0] || {}), csv: (s) => s.urun.partiler[0]?.miad || "" },
    S.tutar("Bağlı para"),
    S.gerekce,
  ];
  return [
    panelUst(`En az ${durum.model.ayar.hareketsizOzetAy} aydır hiç satılmamış ürünlerin tamamı. İade edilebilecek olanlar “İade et” listesinde süzülür.`,
      satirlar, "bağlı para", "satilmayan-stok", sutunlar),
    ...bilgiListesi(sutunlar.filter((s) => !s.yalnizCsv), satirlar, "Bu kadar süredir satılmayan ürün yok."),
  ];
}

function kMiadCiz(satirlar) {
  const sutunlar = [
    S.urun, S.barkod,
    { ad: "Adet", sayisal: true, hucre: (s) => sayi(s.adet), csv: (s) => s.adet },
    { ad: "Miad", hucre: (s) => miadRozet(s.miad, s.miadAy, s.sonrasi ? " ya da sonrası" : ""), csv: (s) => s.miad },
    S.tutar("Tutar"),
    S.gerekce,
  ];
  return [
    panelUst(`Miadı ${durum.model.ayar.miadOzetAy} ay içinde dolacak partiler; en yakın miad üstte. Satış hızına göre miaddan önce bitip bitmeyeceği de yazar.`,
      satirlar, "miadı yaklaşan stok", "miadi-yaklasan", sutunlar),
    ...bilgiListesi(sutunlar.filter((s) => !s.yalnizCsv), satirlar, "Miadı yaklaşan parti yok."),
  ];
}

// Üstteki özet: stokta bağlı para ve nereye bağlı olduğu.
// Bölüm seçimi: Hepsi / İlaç / İlaç dışı. Nakit, takvim, kampanya ve tam sayfalarda gizli (onlar ortak).
function bolumCiz() {
  const kutu = document.getElementById("bolum");
  const gizli = ["nakit", "takvim", "kampanya", "ayar", "yukle", "ara", "karne", "terimler"].includes(durum.sekme);
  kutu.hidden = gizli;
  if (gizli) return;
  const say = { hepsi: 0, ilac: 0, ilacDisi: 0 };
  for (const u of durum.model.urunler) if (u.adet > 0) { say.hepsi++; say[u.tur === "ilac" ? "ilac" : "ilacDisi"]++; }
  const secenekler = [["hepsi", "Hepsi"], ["ilac", "İlaç"], ["ilacDisi", "İlaç dışı"]];
  kutu.replaceChildren(...[
    h("div", { class: "bolum-sec", role: "radiogroup", "aria-label": "Gösterilen ürünler" }, secenekler.map(([v, ad]) => {
      const secili = durum.ayar.bolum === v;
      return h("button", { type: "button", role: "radio", "aria-checked": String(secili), class: secili ? "secili" : null,
        tabindex: secili ? "0" : "-1",
        onclick: () => { if (secili) return; durum.ayar.bolum = v; ayarYaz(); durum.tumunuGoster = false; durum.demetSira = null; ciz();
          document.querySelector(`#bolum [role="radio"][aria-checked="true"]`)?.focus({ preventScroll: true }); },
        onkeydown: (e) => {
          const yon = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
          if (!yon) return;
          e.preventDefault();
          const i = (secenekler.findIndex(([k]) => k === durum.ayar.bolum) + yon + 3) % 3;
          durum.ayar.bolum = secenekler[i][0]; ayarYaz(); durum.tumunuGoster = false; durum.demetSira = null; ciz();
          document.querySelector(`#bolum [role="radio"][aria-checked="true"]`)?.focus({ preventScroll: true });
        } }, ad, h("span", { class: "bolum-sayi" }, sayi(say[v])));
    })),
  ].filter(Boolean));
}

function kutulariCiz() {
  const o = ozet(gorunumModeli());
  const a = durum.model.ayar;
  const d = o.dagilim;
  const yuzde = (x) => (o.toplam ? Math.round((x / o.toplam) * 100) : 0);
  const dilimler = [
    { sinif: "d-miad", ad: `Miadı ${a.miadOzetAy} ay içinde dolacak`, tutar: d.miad, not: `${sayi(o.miadParti)} parti`, hedef: "kMiad" },
    { sinif: "d-hareketsiz", ad: `${a.hareketsizOzetAy} aydır satılmayan, miadı uzak`, tutar: d.hareketsiz, not: `${sayi(o.hareketsizNetKalem)} kalem` + (o.hareketsiz - d.hareketsiz >= 1 ? `; ayrıca ${para(o.hareketsiz - d.hareketsiz)} tutarındaki satılmayan stok miadı yakın olduğu için üstteki dilimde` : ""), hedef: "kHareketsiz" },
    { sinif: "d-saglikli", ad: "Satılan, miadı uzak", tutar: d.saglikli, not: "sorun görünmüyor", hedef: "kStok" },
  ];
  // Büyük toplam, sağda aylık bekleme maliyeti; kalın şerit (yüzdeler içinde); altta üç tutar, her biri listesini açar.
  const bolumAdi = durum.ayar.bolum === "ilac" ? " ilaç" : durum.ayar.bolum === "ilacDisi" ? " ilaç dışı ürün" : "";
  document.getElementById("kutular").replaceChildren(
    h("div", { class: "ozet-ust" },
      h("div", {},
        h("h2", {}, "Stokta bağlı para"),
        h("p", { class: "ozet-toplam" }, para(o.toplam)),
        h("p", { class: "ozet-not" }, `${sayi(o.kalem)} kalem${bolumAdi}, maliyet üzerinden`)),
      h("div", { class: "ozet-bekleme" },
        h("span", {}, "Bekleme maliyeti"),
        h("strong", {}, `${para(aylikMaliyet(durum.model, o.toplam))} / ay`))),
    h("div", { class: "dagilim", role: "img",
      "aria-label": dilimler.map((x) => `${x.ad}: yüzde ${yuzde(x.tutar)}`).join(", ") },
      dilimler.filter((x) => x.tutar > 0).map((x) => h("span", { class: x.sinif + (yuzde(x.tutar) < 12 ? " dar-gizle" : "") + (yuzde(x.tutar) < 4 ? " cok-dar" : ""), style: `flex: ${Math.max(x.tutar, 1)} 1 0` },
        `%${yuzde(x.tutar)}`))),
    h("div", { class: "dagilim-aciklama" }, dilimler.map((x) =>
      h("button", { class: "dilim " + x.sinif + (durum.sekme === x.hedef ? " secili" : ""), type: "button", "aria-current": durum.sekme === x.hedef ? "page" : null, title: `${x.not} · listeyi aç`, onclick: () => sec(x.hedef) },
        h("span", { class: "tutar" }, para(x.tutar)),
        h("span", { class: "ad" }, h("span", { class: "nokta " + x.sinif }), x.ad),
        h("span", { class: "alt-not" }, x.not)))));
}

function panelUst(aciklama, satirlar, tutarEtiketi, dosyaAdi, sutunlar) {
  const tumSatirlar = satirlar;
  if (IS_LISTELERI.includes(durum.sekme)) { const yapilan = gunlukAdimlar().yapilan; satirlar = satirlar.filter((x) => !yapilan.includes(isAnahtar(durum.sekme, x))); }
  const toplam = satirlar.reduce((t, s) => t + s.deger, 0);
  return h("div", { class: "panel-ust" },
    h("div", {}, h("h2", {}, SEKME_ADI[durum.sekme]), h("p", {}, aciklama)),
    h("div", { class: "toplam" },
      h("strong", {}, para(toplam)),
      h("span", {}, `${tutarEtiketi} · ${sayi(satirlar.length)} ${IS_LISTELERI.includes(durum.sekme) ? "iş" : durum.sekme === "kMiad" ? "parti" : "ürün"}`),
      h("div", { class: "araclar" },
        NOT_ETIKETLERI.includes(durum.sekme) ? h("button", { class: "simge-dugme" + (durum.listeNotAcik === durum.sekme ? " acik" : ""), type: "button",
          title: "Bu listeye not ekle", "aria-label": "Bu listeye not ekle", "aria-expanded": String(durum.listeNotAcik === durum.sekme), "aria-controls": "listeNotFormu",
          onclick: () => {
            durum.listeNotAcik = durum.listeNotAcik === durum.sekme ? null : durum.sekme; ciz();
            if (durum.listeNotAcik) document.querySelector("#listeNotFormu .liste-not-form input:not([type=date])")?.focus();
          } }, simge("notEkle"), h("span", { class: "sd-ad" }, "Not ekle")) : null,
        tumSatirlar.length ? h("button", { class: "simge-dugme", type: "button", title: "Excel'e al", "aria-label": "Excel'e al", onclick: () => csvIndir(dosyaAdi, sutunlar, tumSatirlar) }, simge("excel"), h("span", { class: "sd-ad" }, "Excel")) : null,
        tumSatirlar.length ? h("button", { class: "simge-dugme", type: "button", title: "Listeyi yazdır", "aria-label": "Listeyi yazdır", onclick: () => window.print() }, simge("yazdir"), h("span", { class: "sd-ad" }, "Yazdır")) : null)));
}

// Miad rozeti: 3 aydan az kritik, 6 aydan az dikkat.
function miadRozet(miad, miadAy, ek = "") {
  if (!miad) return h("span", { class: "rozet notr" }, "miad bilinmiyor");
  const alt = ek !== ""; // "ya da sonrası": gerçek miad daha uzak olabilir, renkle uyarılmaz
  const sinif = alt ? "notr" : miadAy < 3 ? "kritik" : miadAy < 6 ? "dikkat" : "notr";
  const durumAdi = alt ? "" : miadAy < 0 ? " · geçti" : miadAy < 3 ? " · 3 aydan az" : miadAy < 6 ? " · 6 aydan az" : ""; // renk tek başına anlam taşımasın
  return h("span", { class: "rozet " + sinif, title: miadAy < 0 ? "Miadı geçmiş" : `Miada ${alt ? "en az " : ""}${ayMetni(miadAy)} var` }, miadYaz(miad) + ek + durumAdi);
}

function urunHucre(u) {
  return h("td", {},
    h("div", { class: "urun-ad" }, formSimge(u.ad), u.ad,
      u.sogukZincir ? h("span", { class: "rozet soguk" }, "soğuk zincir") : null),
    h("div", { class: "urun-alt" }, [u.barkod, u.depo, u.tur === "ilac" ? "ilaç" : "ilaç dışı"].filter(Boolean).join(" · ")));
}

function muadilRozet(u) {
  if (!u.muadilStok) return null;
  return h("span", { class: "rozet muadil", title: u.muadiller.filter((d) => d.adet).map((d) => `${d.ad}: ${d.adet}`).join("\n") },
    `muadili stokta: ${sayi(u.muadilStok)}`);
}

function tablo(sutunlar, satirlar, bosMetin) {
  if (!satirlar.length) return [h("div", { class: "bos" }, bosMetin)];
  // Başlığa tıklayınca sıralama: Excel'e giden değer (csv) üzerinden; boşlar sonda kalır.
  const siraSutun = durum.sira && sutunlar.find((s) => s.ad === durum.sira.ad && s.csv);
  if (siraSutun) {
    const yon = durum.sira.yon === "azalan" ? -1 : 1;
    const bosMu = (x) => x === "" || x === null || x === undefined;
    satirlar = [...satirlar].sort((a, b) => {
      const x = siraSutun.csv(a), y = siraSutun.csv(b);
      if (bosMu(x) || bosMu(y)) return bosMu(x) - bosMu(y);
      return yon * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "tr"));
    });
  }
  const sirala = (s) => {
    const ayni = durum.sira && durum.sira.ad === s.ad;
    // Sayılarda ilk tıklama büyükten küçüğe, metinde A'dan Z'ye; üçüncü tıklama listenin kendi sırasına döner.
    const ilk = s.sayisal ? "azalan" : "artan", ikinci = s.sayisal ? "artan" : "azalan";
    durum.sira = !ayni ? { ad: s.ad, yon: ilk } : durum.sira.yon === ilk ? { ad: s.ad, yon: ikinci } : null;
    ciz();
    const dugme = [...document.querySelectorAll("#panel th .sirala")].find((d) => d.textContent === s.ad);
    if (dugme) dugme.focus();
  };
  const baslikHucre = (s) => {
    const yon = siraSutun === s ? durum.sira.yon : null;
    return h("th", { class: s.sayisal ? "sayisal" : null, scope: "col",
      "aria-sort": s.csv ? (yon === "artan" ? "ascending" : yon === "azalan" ? "descending" : "none") : null },
      s.csv ? h("button", { class: "sirala", type: "button", title: "Bu sütuna göre sırala", onclick: () => sirala(s) }, s.ad) : s.ad,
      s.baslikNot ? h("span", { class: "baslik-not" }, s.baslikNot) : null);
  };
  const gosterilen = durum.tumunuGoster ? satirlar : satirlar.slice(0, SATIR_SINIRI);
  const enBuyuk = Math.max(1, ...satirlar.map((x) => x.deger || 0));
  const parcalar = [h("div", { class: "tablo-sar" }, h("table", { class: "liste" },
    h("thead", {}, h("tr", {}, sutunlar.map(baslikHucre))),
    h("tbody", {}, gosterilen.map((satir) => h("tr", {}, sutunlar.map((s) => {
      const icerik = s.hucre(satir);
      if (icerik && icerik.nodeType && icerik.tagName === "TD") { icerik.dataset.etiket = s.ad || ""; return icerik; }
      return h("td", {
        "data-etiket": s.ad || "",
        class: [s.sayisal ? "sayisal" : "", s.sinif || ""].join(" ").trim() || null,
        style: s.sinif === "para" ? `--oran: ${(((satir.deger || 0) / enBuyuk) * 100).toFixed(1)}` : null,
      }, icerik);
    }))))))];
  if (satirlar.length > gosterilen.length) {
    parcalar.push(h("div", { class: "daha" },
      h("button", { class: "dugme sade", type: "button", onclick: () => { durum.tumunuGoster = true; ciz(); } },
        `Kalan ${sayi(satirlar.length - gosterilen.length)} satırı göster`)));
  }
  return parcalar;
}

// Stok dökümü sayfaları: tablo yerine bilgi kartları (iş kartıyla aynı görünüm, "Yapıldı" yok).
// Sütun tanımları aynen kullanılır: ürün başlık olur, ilk para sütunu sağdaki tutar, Neden/Durum açıklama, kalanlar kısa bilgi.
function bilgiListesi(sutunlar, satirlar, bosMetin) {
  if (!satirlar.length) return [h("div", { class: "bos" }, bosMetin)];
  const tutarS = sutunlar.find((s) => s.sinif === "para");
  const nedenS = sutunlar.find((s) => s.ad === "Neden" || s.ad === "Durum");
  const bilgiS = sutunlar.filter((s) => s !== S.urun && s !== tutarS && s !== nedenS && !s.yalnizCsv && !s.genis);
  const genisS = sutunlar.filter((s) => s.genis);
  const siralanir = sutunlar.filter((s) => s.csv && !s.yalnizCsv && s !== nedenS);
  const siraSutun = durum.sira && durum.sira.ad && siralanir.find((s) => s.ad === durum.sira.ad);
  let liste = satirlar;
  if (siraSutun) {
    const yon = durum.sira.yon === "azalan" ? -1 : 1;
    const bosMu = (x) => x === "" || x === null || x === undefined;
    liste = [...satirlar].sort((a, b) => {
      const x = siraSutun.csv(a), y = siraSutun.csv(b);
      if (bosMu(x) || bosMu(y)) return bosMu(x) - bosMu(y);
      return yon * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "tr"));
    });
  }
  const icerik = (s, satir) => {
    const x = s.hucre(satir);
    return x && x.nodeType && x.tagName === "TD" ? [...x.childNodes] : x;
  };
  const secenekler = [["", "Önerilen sıra"], ...siralanir.flatMap((s) => s.sayisal
    ? [[`${s.ad}|azalan`, `${s.ad}, büyükten küçüğe`]]
    : [[`${s.ad}|artan`, `${s.ad}, ${s === S.urun ? "A'dan Z'ye" : s.ad === "Sınıf" ? "A'dan C'ye" : /miad/i.test(s.ad) ? "en yakın önce" : "en eski önce"}`]])];
  const secili = siraSutun ? `${siraSutun.ad}|${durum.sira.yon}` : "";
  const gosterilen = durum.tumunuGoster ? liste : liste.slice(0, SATIR_SINIRI);
  const parcalar = [
    h("div", { class: "is-arac" },
      h("p", {}, `${sayi(liste.length)} ${durum.sekme === "kMiad" ? "parti" : "ürün"}`),
      siralanir.length < 2 ? null : h("label", {}, "Sırala",
        h("select", { id: "kartSira", onchange: (e) => {
          const [ad, yon] = e.target.value.split("|");
          durum.sira = ad ? { ad, yon } : null; ciz();
          setTimeout(() => document.getElementById("kartSira")?.closest(".secim")?.querySelector(".secim-dugme")?.focus(), 0);
        } }, secenekler.map(([v, ad]) => h("option", { value: v, selected: v === secili }, ad))))),
    h("ul", { class: "is-kartlar" }, gosterilen.map((satir) => {
      const u = satir.urun;
      return h("li", { class: "is-kart bilgi-kart" },
        h("div", { class: "is-sol" },
          h("div", { class: "is-urun" }, formSimge(u.ad), u.ad,
            u.sogukZincir ? h("span", { class: "rozet soguk" }, "soğuk zincir") : null,
            u.tur === "ilacDisi" ? h("span", { class: "rozet disi" }, "ilaç dışı") : null),
          nedenS ? h("div", { class: "is-neden" }, icerik(nedenS, satir)) : null,
          h("dl", { class: "bilgi-ozellik" },
            bilgiS.map((s) => { const d = icerik(s, satir); return d === "" || d === null ? null : h("div", {}, h("dt", {}, s.ad), h("dd", {}, d)); }),
            h("div", { class: "bilgi-kod" }, h("dt", {}, "Barkod"), h("dd", {}, [u.barkod, u.depo || satir.depo].filter(Boolean).join(" · ")))),
          genisS.map((s) => {
            const d = icerik(s, satir), kisa = d && d.classList && d.classList.contains("urun-alt");
            return h("div", { class: "bilgi-genis" + (kisa ? " kisa" : "") }, h("span", { class: "bilgi-genis-ad" }, s.ad), d);
          })),
        tutarS ? h("div", { class: "is-sag" },
          h("div", { class: "is-etki" }, h("strong", {}, icerik(tutarS, satir)), h("span", {}, tutarS.ad.toLocaleLowerCase("tr")))) : null);
    }))];
  if (liste.length > gosterilen.length) {
    parcalar.push(h("div", { class: "daha" },
      h("button", { class: "dugme sade", type: "button", onclick: () => { durum.tumunuGoster = true; ciz(); } },
        `Kalan ${sayi(liste.length - gosterilen.length)} ürünü göster`)));
  }
  return parcalar;
}

const S = {
  urun: { ad: "Ürün", hucre: (s) => urunHucre(s.urun), csv: (s) => s.urun.ad },
  barkod: { ad: "Barkod", csv: (s) => s.urun.barkod, yalnizCsv: true },
  gerekce: { ad: "Neden", hucre: (s) => h("div", { class: "gerekce" }, s.gerekce, " ", muadilRozetGerekce(s)), csv: (s) => s.gerekce },
  tutar: (ad) => ({ ad, sayisal: true, sinif: "para", hucre: (s) => (s.deger === 0 && !s.urun.maliyet ? h("span", { class: "urun-alt", title: "Bu ürünün maliyeti yüklenen dosyalarda yok" }, "maliyet yok") : para(s.deger)),
    csv: (s) => Math.round(s.deger) }),
};

function muadilRozetGerekce(s) {
  // Gerekçe muadili zaten anlatıyorsa (alma listesi) rozet tekrar etmesin.
  return /muadil/.test(s.gerekce) ? null : muadilRozet(s.urun);
}

// ---------------------------------------------------------------- İade et

function iadeCiz(satirlar) {
  const f = durum.ayar.filtre;
  const degis = (alan, deger) => { f[alan] = deger; ayarYaz(); durum.tumunuGoster = false; ciz(); };
  const sayiKutu = (alan, etiket) => h("input", {
    type: "number", min: "0", max: "60", step: "1", inputmode: "numeric", value: f[alan] ?? "", "aria-label": etiket || null,
    onchange: (e) => degis(alan, e.target.value === "" ? "" : Math.max(0, Number(e.target.value))),
  });
  const edilmezSayi = durum.ayar.iadeEdilmez.length;

  const bos = (v) => v === "" || v === null || v === undefined;
  const ozetParca = [
    bos(f.hareketsizAy) ? null : `en az ${f.hareketsizAy} aydır satılmayan`,
    !bos(f.miadEnAz) && !bos(f.miadEnCok) ? `miada ${f.miadEnAz}–${f.miadEnCok} ay kalan` : !bos(f.miadEnAz) ? `miada en az ${f.miadEnAz} ay kalan` : !bos(f.miadEnCok) ? `miada en çok ${f.miadEnCok} ay kalan` : null,
    f.sogukHaric ? null : "soğuk zincir dahil",
    f.edilmezHaric ? null : "“iade edilemiyor” işaretliler dahil",
  ].filter(Boolean);
  const filtreAcik = !!durum.filtreAcik;
  const filtreOzet = h("div", { class: "filtre-ozet", "data-iz": "filtreOzet" },
    h("p", {}, h("strong", {}, "Filtre: "), ozetParca.join(" · ") || "bütün stok"),
    h("button", { class: "baglanti", type: "button", "aria-expanded": String(filtreAcik), "aria-controls": "iadeFiltre",
      onclick: () => { durum.filtreAcik = !filtreAcik; ciz(); } }, filtreAcik ? "Filtreyi gizle" : "Filtreyi değiştir"));
  const filtre = !filtreAcik ? null : h("div", { class: "filtre", id: "iadeFiltre" },
    h("label", {}, "En az kaç aydır satılmıyor", sayiKutu("hareketsizAy")),
    h("label", {}, "Miada kalan ay",
      h("span", { class: "aralik" }, sayiKutu("miadEnAz", "Miada kalan ay, en az"), "–", sayiKutu("miadEnCok", "Miada kalan ay, en çok"))),
    h("label", { class: "yatay" },
      h("input", { type: "checkbox", checked: !f.sogukHaric, onchange: (e) => degis("sogukHaric", !e.target.checked) }),
      "Soğuk zincirli ürünleri de göster"),
    h("label", { class: "yatay" },
      h("input", { type: "checkbox", checked: !f.edilmezHaric, onchange: (e) => degis("edilmezHaric", !e.target.checked) }),
      `"İade edilemiyor" işaretlileri de göster${edilmezSayi ? ` (${edilmezSayi})` : ""}`),
    h("span", { class: "ayrac" }),
    kayitliFiltreler());

  const sutunlar = [
    S.urun, S.barkod,
    { ad: "Adet", sayisal: true, hucre: (s) => sayi(s.adet), csv: (s) => s.adet },
    { ad: "Miad", hucre: (s) => miadRozet(s.miad, s.miadAy, s.sonrasi ? " ya da sonrası" : ""), csv: (s) => s.miad || "" },
    { ad: "Son satış", hucre: (s) => (s.urun.sonSatis ? tarihYaz(s.urun.sonSatis) : "yok"), csv: (s) => (s.urun.sonSatis ? s.urun.sonSatis.toISOString().slice(0, 10) : "") },
    { ad: "Depo", csv: (s) => s.urun.depo, yalnizCsv: true },
    S.tutar("Bağlı para"),
    S.gerekce,
    { ad: "", hucre: (s) => edilmezDugme(s.urun) },
  ];
  return [
    panelUst("Uzun süredir satılmayan, miadı seçtiğiniz aralıktaki stok. Her satır bir parti; en çok para bağlayan üstte.",
      satirlar, "geri döner", "iade-listesi", sutunlar),
    filtreOzet, filtre,
    kuralNotu(satirlar.kuralDisi),
    ...isListesi("iade", satirlar, "Bu filtreye uyan stok yok. Süreleri gevşetmeyi deneyin.", { ek: (s) => [s.miad ? `miad ${miadS(s)}` : "miad bilinmiyor", s.urun.sonSatis ? `son satış ${tarihYaz(s.urun.sonSatis)}` : "hiç satılmadı", edilmezDugme(s.urun)] }),
  ].filter(Boolean);
}

function kuralNotu(kuralDisi) {
  const kurallar = Object.entries(durum.ayar.depoKurali);
  const ayarAc = h("button", { class: "baglanti", type: "button", onclick: ayarlariAc },
    kurallar.length ? "Kuralları değiştir" : "Depoya özel kural ekle");
  if (!kurallar.length) {
    return h("p", { class: "cumle" }, `Depoya özel iade kuralı yok; varsayılan kural uygulanıyor (${varsayilanEsikMetni()}). `, ayarAc);
  }
  return h("p", { class: "cumle" },
    "Depo kuralları: ", kurallar.map(([d, ay]) => `${d} miada en az ${ay} ay kalanı alır`).join("; "), ". ",
    kuralDisi.adet ? h("strong", {}, `${sayi(kuralDisi.adet)} parti (${para(kuralDisi.deger)}) bu yüzden listelenmedi. `) : null,
    ayarAc);
}

function edilmezDugme(u) {
  const isaretli = durum.ayar.iadeEdilmez.includes(u.barkod);
  return h("span", { class: "satir-islem" }, h("button", {
    class: "baglanti edilmez", type: "button",
    "aria-label": (isaretli ? "Yeniden iade edilebilir say: " : "İade edilemiyor, takasa çıkar: ") + u.ad,
    title: isaretli ? "Bu ürünü yeniden iade önerilerine al" : "Depoya iade edilemiyor (ör. ortak alımdan geldi); iade önerme, takas listesine al",
    onclick: () => {
      const l = durum.ayar.iadeEdilmez;
      if (isaretli) l.splice(l.indexOf(u.barkod), 1); else l.push(u.barkod);
      ayarYaz(); ciz();
      const geri = () => { const l2 = durum.ayar.iadeEdilmez, i = l2.indexOf(u.barkod); if (isaretli) { if (i < 0) l2.push(u.barkod); } else if (i >= 0) l2.splice(i, 1); };
      bildir(isaretli ? `${u.ad}: yeniden iade önerilerine alındı.` : `${u.ad}: iade önerilmeyecek. Uzun süredir satılmıyorsa “Takasa çıkar” listesinde.`, geri);
    },
  }, isaretli ? "Yeniden iade edilebilir say" : "İade edilemiyor, takasa çıkar"));
}

function kayitliFiltreler() {
  const k = durum.ayar.kayitli;
  const sec = h("select", { "aria-label": "Kayıtlı filtreler", onchange: (e) => {
    const secilen = k[Number(e.target.value)];
    durum.kayitliSecili = secilen ? Number(e.target.value) : null;
    if (secilen) { durum.ayar.filtre = { ...VARSAYILAN_IADE_FILTRESI, ...secilen.filtre }; ayarYaz(); ciz(); }
  } },
    h("option", { value: "" }, k.length ? "Kayıtlı filtre seç…" : "Kayıtlı filtre yok"),
    k.map((x, i) => h("option", { value: String(i), selected: i === durum.kayitliSecili }, x.ad)));
  if (durum.filtreAdAcik) {
    const giris = h("input", { type: "text", id: "filtreAd", maxlength: "40", placeholder: "ör. Ay sonu iade kontrolü" });
    const kapat = () => { durum.filtreAdAcik = false; ciz(); };
    return h("form", { class: "kayitli", "data-iz": "filtreAd", onsubmit: (e) => {
      e.preventDefault();
      const ad = giris.value.trim();
      if (!ad) { giris.setAttribute("aria-invalid", "true"); giris.setAttribute("aria-describedby", "filtreAdHata");
        if (!document.getElementById("filtreAdHata")) giris.closest("form").append(h("p", { class: "alan-hata", role: "alert", id: "filtreAdHata" }, "Filtreye bir ad yazın."));
        giris.oninput = () => { giris.removeAttribute("aria-invalid"); document.getElementById("filtreAdHata")?.remove(); };
        giris.focus(); return; }
      const mevcut = k.findIndex((x) => x.ad === ad);
      const kayit = { ad, filtre: { ...durum.ayar.filtre } };
      if (mevcut >= 0) k[mevcut] = kayit; else k.push(kayit);
      ayarYaz(); kapat(); bildir(`"${ad}" filtresi kaydedildi.`);
    } }, h("label", {}, "Filtrenin adı", giris),
      h("button", { class: "dugme", type: "submit" }, "Kaydet"),
      h("button", { class: "dugme sade", type: "button", onclick: kapat }, "Vazgeç"));
  }
  const kaydet = h("button", { class: "dugme sade", type: "button", onclick: () => {
    durum.filtreAdAcik = true; ciz(); document.getElementById("filtreAd")?.focus();
  } }, "Filtreyi kaydet");
  const sil = k.length ? h("button", { class: "dugme sade", type: "button", title: "Seçili kayıtlı filtreyi siler", onclick: () => {
    const i = Number(sec.value);
    if (sec.value === "" || !k[i]) { bildir("Önce silinecek kayıtlı filtreyi seçin."); return; }
    const silinen = k[i];
    k.splice(i, 1); durum.kayitliSecili = null; ayarYaz(); ciz();
    bildir(`"${silinen.ad}" filtresi silindi.`, () => { k.splice(i, 0, silinen); });
  } }, "Sil") : null;
  return h("div", { class: "kayitli" }, h("label", {}, "Kayıtlı filtreler", sec), kaydet, sil);
}

// ---------------------------------------------------------------- diğer listeler

function kritikCiz(satirlar) {
  const a = durum.model.ayar;
  const sutunlar = [
    S.urun, S.barkod,
    { ad: "Satış", hucre: (s) => s.urun.hiz >= 0.1 ? `günde ${sayi(Math.round(s.urun.hiz * 10) / 10)}` : `${sayi(Math.round(1 / s.urun.hiz))} günde 1`, csv: (s) => s.urun.hiz.toFixed(2) },
    { ad: "Bir günde en çok", sayisal: true, hucre: (s) => sayi(s.urun.gunlukEnCok), csv: (s) => s.urun.gunlukEnCok },
    { ad: "Önerilen kritik stok", sayisal: true, hucre: (s) => h("strong", {}, sayi(s.oneri)), csv: (s) => s.oneri },
    { ad: "Stok", sayisal: true, hucre: (s) => sayi(s.urun.adet), csv: (s) => s.urun.adet },
    S.gerekce,
  ];
  return [
    panelUst(`Eczane programınız stok kritik stoğa düşünce ürünü eksik listesine alır. Önerilen sayı: ürünün satıldığı günlerin dörtte üçünde bir günde satılan en çok adet × depo gelene kadar geçen süre (${sayi(a.teslimSaat)} saat; Ayarlar'dan değişir), en az 1. Listede haftada en az ${sayi(a.onemliHaftalikSatis)} adet satan ürünler var; en çok satan üstte, oradan başlayın.${satirlar.yavas ? ` Daha az satan ${sayi(satirlar.yavas)} ürün için kritik stok 1 yeter ya da hiç tutmayabilirsiniz.` : ""}`,
      satirlar, "kritik stokta bağlanan para", "kritik-stok", sutunlar),
    ...isListesi("kritik", satirlar, "Kritik stok önerilecek, düzenli satan ürün yok.", { ek: (s) => [`stokta ${sayi(s.urun.adet)}`] }),
  ];
}

function almaCiz(satirlar) {
  const sutunlar = [
    S.urun, S.barkod,
    { ad: "Stok", sayisal: true, hucre: (s) => sayi(s.urun.adet), csv: (s) => s.urun.adet },
    { ad: "Muadil stoğu", sayisal: true, hucre: (s) => sayi(s.urun.muadilStok), csv: (s) => s.urun.muadilStok },
    S.tutar("Almayınca bağlanmayan para"),
    S.gerekce,
  ];
  return [
    panelUst("Azalmış ama aynı eşdeğer grubundan muadili rafta yeterli olan ürünler. Sipariş vermeden önce muadilini satın.",
      satirlar, "sipariş edilseydi bağlanacak para", "alma-listesi", sutunlar),
    ...isListesi("alma", satirlar, "Muadili rafta bekleyen azalmış ürün yok.", { ek: (s) => [`stokta ${sayi(s.urun.adet)}`, `muadil stoğu ${sayi(s.urun.muadilStok)}`] }),
  ];
}

function siparisCiz(satirlar) {
  const a = durum.model.ayar;
  const ertelenen = satirlar.filter((s) => s.ertele);
  const sutunlar = [
    S.urun, S.barkod,
    { ad: "Stok", sayisal: true, hucre: (s) => sayi(s.urun.adet), csv: (s) => s.urun.adet },
    { ad: "Yeter", sayisal: true, hucre: (s) => (s.urun.adet + s.urun.bekleyen <= 0 ? h("span", { class: "rozet kritik" }, "bitti")
        : s.kalanGun < 3 ? h("span", { class: "rozet kritik" }, s.kalanGun < 1 ? "1 günden az" : `${Math.floor(s.kalanGun)} gün`)
        : h("span", { class: "rozet dikkat" }, `${Math.floor(s.kalanGun)} gün`)), csv: (s) => Math.floor(s.kalanGun) },
    { ad: "Önerilen", sayisal: true, hucre: (s) => `${sayi(s.oneri)} adet`, csv: (s) => s.oneri },
    S.tutar("Tutar"),
    ...(ertelenen.length ? [{ ad: "Nakit", hucre: (s) => h("span", { class: "rozet " + (s.ertele ? "dikkat" : "var") }, s.ertele ? "ertele" : "al"), csv: (s) => (s.ertele ? "ertele" : "al") }] : []),
    S.gerekce,
  ];
  return [
    panelUst(`Son ${a.hizPenceresiGun} günün satış hızına göre stoğu ${a.siparisEsikGun} günden az yetecek ürünler. Önerilen adet stoğu ${a.hedefGun} güne tamamlar; yoldaki siparişler düşüldü.` +
      (ertelenen.length ? ` Nakit yetmediği için ${sayi(ertelenen.length)} kalem "ertele" işaretli.` : ""),
      satirlar, "önerilen sipariş tutarı", "siparis-listesi", sutunlar),
    ...isListesi("siparis", satirlar, "Yakında bitecek ürün yok.", { ek: (s) => [`stokta ${sayi(s.urun.adet)}`, s.urun.bekleyen ? `yolda ${sayi(s.urun.bekleyen)}` : null] }),
  ];
}

function rafCiz(satirlar) {
  const sutunlar = [
    S.urun, S.barkod,
    { ad: "Adet", sayisal: true, hucre: (s) => sayi(s.adet), csv: (s) => s.adet },
    { ad: "Bekleme", sayisal: true, hucre: (s) => `${s.gun} gün`, csv: (s) => s.gun },
    { ad: "Durum", hucre: (s) => h("span", { class: "rozet " + (s.durum === "teslim" ? "dikkat" : "notr") }, s.durum === "teslim" ? "Teslim alındı, rafa girmedi" : "Yolda"), csv: (s) => s.durum },
    { ad: "Depo", hucre: (s) => s.depo, csv: (s) => s.depo },
    S.tutar("Tutar"),
    S.gerekce,
  ];
  return [
    panelUst(`Sipariş edilmiş ama ${durum.model.ayar.rafBeklemeGun} günden uzun süredir stoğa girişi yapılmamış ürünler.`,
      satirlar, "bekleyen sipariş tutarı", "raf-bekleyenler", sutunlar),
    ...isListesi("raf", satirlar, "Raf bekleyen sipariş yok."),
  ];
}

// ---------------------------------------------------------------- Ürün ara

function araCiz() {
  const sonucKutu = h("div", {});
  const yaz = () => {
    const metin = durum.arama.trim();
    if (metin.length < 2) {
      sonucKutu.replaceChildren(h("div", { class: "bos" }, "Ürün adının ya da barkodun en az iki harfini yazın."));
      return;
    }
    const sonuc = urunAra(durum.model, durum.katalog, metin);
    // Ürünün açık işleri: arayan kişi "bununla ne yapacaktım" sorusunu sonuçtan yanıtlasın.
    const acikIs = new Map(), yapilan = gunlukAdimlar().yapilan;
    for (const kod of IS_LISTELERI) for (const s of durum.kararlar?.[kod]?.satirlar || []) {
      if (yapilan.includes(isAnahtar(kod, s))) continue;
      const b = String(s.urun.barkod); if (!acikIs.has(b)) acikIs.set(b, []);
      acikIs.get(b).push({ kod, k: durum.kararlar[kod].karar(s) });
    }
    const sutunlar = [
      { ad: "Ürün", hucre: (r) => urunHucre(r.urun) },
      { ad: "Stok", hucre: (r) => [r.urun.adet
          ? h("span", { class: "rozet var" }, `var · ${sayi(r.urun.adet)} adet`)
          : h("span", { class: "rozet yok" }, "yok"), " ",
        (acikIs.get(String(r.urun.barkod)) || []).map((x) => h("button", { class: "baglanti is-bag", type: "button", title: `“${SEKME_ADI[x.kod]}” listesini aç`, onclick: () => sec(x.kod) },
          [x.k.eylem, x.k.miktar].filter(Boolean).join(" · "), simge("ileri")))] },
      { ad: "Miad", hucre: (r) => [...new Set(r.urun.partiler.map((p) => (p.miad ? miadS(p) : "miadsız")))].join(", ") },
      { ad: "Rafta muadili ya da aynı etken madde", genis: true, hucre: (r) => {
        const m = r.urun.muadiller.filter((d) => d.adet > 0 && d.barkod !== r.urun.barkod).sort((x, y) => y.adet - x.adet);
        const b = (r.urun.benzerler || []).filter((d) => d.adet > 0).sort((x, y) => y.adet - x.adet);
        const liste = (l) => h("ul", { class: "muadil-liste" }, l.slice(0, 4).map((d) => h("li", {}, `${d.ad} — ${sayi(d.adet)} adet`)),
          l.length > 4 ? h("li", {}, `ve ${l.length - 4} ürün daha`) : null);
        const topla = (l) => sayi(l.reduce((t, d) => t + d.adet, 0));
        if (!m.length && !b.length) return h("span", { class: "urun-alt" }, r.urun.grup ? "yok" : "eşdeğer grubu bilinmiyor");
        return h("div", {},
          m.length ? [h("span", { class: "rozet muadil" }, `muadil: ${topla(m)} adet`), liste(m)] : null,
          b.length ? [h("span", { class: "rozet benzer", title: "Aynı etken madde; form ya da doz farklı olabilir" },
            `aynı etken madde (muadil değil): ${topla(b)} adet`), liste(b)] : null);
      } },
    ];
    // Arama bir iş listesinden başladıysa o listedeki eşleşen işler en üstte, kart olarak durur.
    const kaynak = IS_LISTELERI.includes(durum.araKaynak) ? durum.kararlar?.[durum.araKaynak] : null;
    const kucuk = metin.toLocaleLowerCase("tr");
    const isler = kaynak ? kaynak.satirlar.filter((x) => x.urun.ad.toLocaleLowerCase("tr").includes(kucuk) || String(x.urun.barkod).includes(kucuk)) : [];
    const ust = isler.length ? [h("h3", { class: "ara-baslik" }, `“${SEKME_ADI[durum.araKaynak]}” listesinde ${sayi(isler.length)} iş`),
      h("ul", { class: "is-kartlar" }, isler.slice(0, 20).map((x) => isKartiYap(kaynak, x))),
      h("h3", { class: "ara-baslik" }, "Bütün stokta")] : [];
    sonucKutu.replaceChildren(...ust, ...bilgiListesi([S.urun, ...sutunlar.slice(1)], sonuc, "Stokta ya da ilaç kataloğunda eşleşen ürün yok. Adı kısaltmayı ya da barkodla aramayı deneyin. İlaç dışı ürünler yalnızca stoktaysa bulunur."));
  };
  yaz();
  const metin = durum.arama.trim();
  return [h("div", { class: "panel-ust" }, h("div", {}, h("h2", {}, metin.length < 2 ? "Ürün ara" : `“${metin}” için sonuçlar`),
    h("p", {}, "Stoktaki bütün ürünler (ilaç ve ilaç dışı) ile ilaç kataloğu birlikte aranır; ilaç stokta yoksa rafta muadili var mı diye de bakılır."))), sonucKutu];
}

// ---------------------------------------------------------------- dışa aktarma, yedek

function csvIndir(ad, sutunlar, satirlar) {
  const s = sutunlar.filter((x) => x.csv);
  const kacis = (v) => {
    let t = String(v ?? "");
    if (typeof v === "string" && /^[=+\-@]/.test(t)) t = "'" + t; // Excel formül sanmasın (sayılar sayı kalır)
    return /[";\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const satir = [s.map((x) => kacis(x.ad)).join(";"), ...satirlar.map((r) => s.map((x) => kacis(x.csv(r))).join(";"))];
  indir(`${ad}-${durum.model.eczane.tarih}.csv`, "﻿" + satir.join("\r\n"), "text/csv;charset=utf-8");
}

function indir(ad, icerik, tur) {
  const a = h("a", { href: URL.createObjectURL(new Blob([icerik], { type: tur })), download: ad });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Yedek tek dosyadır: ayarlar, notlar, nakit, kampanyalar, iade işaretleri, karne geçmişi ve (varsa) yüklenen stok ve satış verisi.
// Başka bilgisayara ya da tarayıcıya taşımak ve tarayıcı verisi silinirse geri dönmek için.
const YEDEK_SON = "ecza.yedek.son";
function sonYedekMetni() {
  let son = null;
  try { son = localStorage.getItem(YEDEK_SON); } catch { /* yok say */ }
  if (!son) return "Henüz yedek alınmadı.";
  const gun = Math.round((new Date(bugunIso()) - new Date(son)) / 86400000);
  return `Son yedek: ${kisaTarih(son)}${gun <= 0 ? " (bugün)" : gun === 1 ? " (dün)" : ` (${sayi(gun)} gün önce)`}.`;
}
yedekKutu.querySelector("#yedekAl").addEventListener("click", yedekAl);
function yedekAl() {
  const paket = { bicim: "ecza-ayar-1", yedekTarihi: bugunIso(), ...durum.ayar };
  if (durum.parcalar) paket.veri = durum.parcalar;
  indir(`stok-yardimcisi-yedek-${bugunIso()}.json`, JSON.stringify(paket), "application/json");
  try { localStorage.setItem(YEDEK_SON, bugunIso()); } catch { /* yok say */ }
  bildir(durum.parcalar ? "Yedek indirildi: ayarlar, kayıtlar ve yüklediğiniz veri içinde." : "Yedek indirildi: ayarlar ve kayıtlar içinde.");
  const son = document.querySelector(".yedek-son");
  if (son) son.textContent = sonYedekMetni();
}

yedekKutu.querySelector("#yedekYukle").addEventListener("change", async (e) => {
  const dosya = e.target.files[0];
  e.target.value = "";
  if (!dosya) return;
  try {
    const ham = JSON.parse(await dosya.text());
    if (ham.bicim !== "ecza-ayar-1") throw new Error("bu bir Rafine yedeği değil");
    const veriVar = ham.veri && typeof ham.veri === "object" && Object.values(ham.veri).some((x) => x && Array.isArray(x.kayitlar));
    const tarih = ham.yedekTarihi ? `${kisaTarih(ham.yedekTarihi)} tarihli yedek` : "Yedek";
    if (!await onayla({ baslik: `${tarih} yüklensin mi?`, tamam: "Yedeği yükle",
      metin: ["Şu anki ayarlar, notlar, nakit bilgileri, iade işaretleri ve karne geçmişi yedektekilerle değiştirilir. Bu geri alınamaz.",
        veriVar ? "Yüklü stok ve satış verisi de yedektekiyle değiştirilir." : "Yüklü stok ve satış verisine dokunulmaz."] })) return;
    durum.ayar = ayarDuzelt(ham);
    ayarYaz();
    if (veriVar) {
      durum.parcalar = ham.veri;
      durum.eczane = birlestir(ham.veri, durum.katalog, bugunIso());
      try { await depoYaz("parcalar", ham.veri); } catch (hata) {
        console.error(hata);
        bildir("Veri şu an görünüyor ama tarayıcıya kaydedilemedi (tarayıcının deposu dolu ya da kapalı olabilir). Sayfayı kapatırsanız yeniden yüklemeniz gerekir.", null, "", true);
      }
    }
    durum.ayarForm = null; // ayar formu yedekteki değerlerle baştan kurulsun
    if (durum.eczane) { veriyiGoster(); bildir(veriVar ? "Yedek yüklendi: ayarlar, kayıtlar ve veri geri geldi." : "Yedek yüklendi: ayarlar ve kayıtlar geri geldi."); }
  } catch (hata) {
    console.error(hata);
    bildir(/yedeği değil/.test(hata.message) ? "Yedek yüklenemedi: bu bir Rafine yedeği değil." : "Yedek yüklenemedi: dosya bozuk ya da yedek dosyası değil.", null, "", true);
  }
});

// ---------------------------------------------------------------- ayarlar ekranı

const ESIK_ALANLARI = [
  ["Sipariş", [
    ["hizPenceresiGun", "Satış hızı son kaç günden hesaplansın", "gün"],
    ["siparisEsikGun", "Stok kaç günden az yetecekse uyarılsın", "gün"],
    ["hedefGun", "Sipariş önerisi stoğu kaç güne tamamlasın", "gün"],
    ["enAzSatis", "Bu dönemde en az kaç adet satılan ürüne sipariş ve kritik stok önerilsin", "adet"],
    ["teslimSaat", "Depo siparişi kaç saatte geliyor (kritik stok önerisi bu süreyi karşılar)", "saat"],
    ["muadilYeterGun", "Muadil stoğu grubun talebini kaç gün karşılarsa ürün “Muadili rafta” listesine girsin", "gün"],
  ]],
  ["Para ve fazla stok", [
    ["paraMaliyetiYillik", "Paranın yıllık maliyeti (kredi ya da mevduat faizi)", "%"],
    ["durmaGun", "Düzenli satılan ürün kaç gündür satılmıyorsa “satışı durdu” densin", "gün"],
    ["olaganVadeGun", "Depo siparişinin ödemesi kaç gün sonra çıkıyor", "gün"],
    ["nakitUfukGun", "Nakit akışı kaç gün ileriye baksın", "gün"],
    ["kampanyaEnCokGun", "Kampanya önerisi stoğu en çok kaç güne çıkarabilsin", "gün"],
    ["fazlaStokGun", "Satılan üründe kaç günden uzun yetecek stok “fazla” sayılsın", "gün"],
    ["eritUfukAy", "“Önce sat” için miada kaç ay kalan partilere bakılsın", "ay"],
  ]],
  ["Raf ve özet", [
    ["rafBeklemeGun", "Sipariş kaç gündür rafa girmediyse listelensin", "gün"],
    ["hareketsizOzetAy", "Kaç aydır satılmayan ürün “satılmayan stok” sayılsın (özet, Satılmayanlar ve Takasa çıkar)", "ay"],
    ["miadOzetAy", "Özette “miadı yaklaşan” kaç ay içinde dolanlar olsun", "ay"],
    ["sureUyariGun", "İade süresi ya da miadı kaç gün içinde dolacaklar “süresi yaklaşan” sayılsın", "gün"],
  ]],
  ["Bugün sayfası", [
    ["hedefEkIs", "“Planla” bölümünde en değerli kaç iş açık gelsin ve günlük hedefe girsin", "iş"],
    ["onemliHaftalikSatis", "Ürün haftada en az kaç adet satıyorsa işi “önemli” sayılsın (stoğu biten ürün bugün “Hemen yap”a girer)", "adet"],
    ["kucukIsTutar", "Az satan üründe işin para etkisi kaç lirayı geçerse “önemli” sayılsın (siparişte ayda kaçacak kâr, öbür işlerde kurtarılan para; altı “Toplu yap” ya da “Bekleyebilir”; 0 = her iş önemli)", "₺"],
  ]],
];

function ayarlariAc() { ekranAc("ayar"); }

// Ayarlar'da Bugün eşikleri yazılırken dört bölümün sayıları kaydetmeden yeniden hesaplanır.
const KARE_ADLARI = ["Hemen yap", "Planla", "Toplu yap", "Bekleyebilir"];
const BUGUN_AYARLARI = ["hedefEkIs", "onemliHaftalikSatis", "kucukIsTutar"];
function bugunOnizle(form, alan) {
  const p = document.getElementById("bugunEtki");
  if (!p || !durum.sonL || !alan || !BUGUN_AYARLARI.includes(alan.name)) return;
  const yeni = {};
  for (const ad of BUGUN_AYARLARI) { const v = form.querySelector(`[name="${ad}"]`)?.value ?? ""; yeni[ad] = v === "" ? VARSAYILAN_AYAR[ad] : Number(v); }
  if (Object.values(yeni).some((v) => !Number.isFinite(v) || v < 0)) return;
  const eski = durum.model.ayar;
  let say;
  try { durum.model.ayar = { ...eski, ...yeni }; const is = bugunIsleri(durum.sonL); say = [1, 2, 3, 4].map((k) => is.filter((x) => x.kare === k && !x.bitti).length); }
  finally { durum.model.ayar = eski; }
  const ayni = say.every((v, i) => v === durum.kareSayim[i]);
  p.textContent = (ayni ? "Bu ayarlarla şu an: " : "Kaydederseniz: ") + KARE_ADLARI.map((ad, i) => `${ad} ${sayi(say[i])}` + (ayni || say[i] === durum.kareSayim[i] ? "" : ` (şimdi ${sayi(durum.kareSayim[i])})`)).join(" · ") + ".";
}

function ayarCiz() {
  if (durum.ayarForm) return durum.ayarForm;
  const deger = { ...VARSAYILAN_AYAR, ...durum.ayar.esik };
  const satir = (alan, etiket, birim, v, enAz = 1) => h("label", { class: "ayar-satir" },
    h("span", {}, etiket), " ",
    h("span", { class: "ayar-giris" },
      h("input", { type: "number", min: String(SIFIR_OLUR.includes(alan) ? 0 : enAz), max: { "₺": "10000000", ay: "60", "%": "200", "iş": "100", adet: "10000" }[birim] || "720", step: "1", inputmode: "numeric", name: alan, value: v ?? "", placeholder: alan in VARSAYILAN_AYAR ? String(VARSAYILAN_AYAR[alan]) : alan.startsWith("depo:") ? (varsayilanEsik() === null ? "sınır yok" : String(varsayilanEsik())) : "yok", title: alan in VARSAYILAN_AYAR ? `Boş bırakılırsa ${VARSAYILAN_AYAR[alan]} kullanılır` : alan.startsWith("depo:") ? `Boş bırakılırsa varsayılan kural: ${varsayilanEsikMetni()}` : null }), birim,
      alan in VARSAYILAN_AYAR && v !== undefined && Number(v) !== VARSAYILAN_AYAR[alan] ? h("span", { class: "ayar-degisti" }, `değiştirildi (varsayılan ${VARSAYILAN_AYAR[alan]})`) : null));
  const SIK_AYAR = ["Sipariş", "Bugün sayfası"];
  // Her grubun altında ayarların şu anki sonucu: rakamı değiştirmeden önce neyi etkilediği görülsün.
  const sayim = (kod, birim) => durum.kararlar && durum.kararlar[kod] ? `“${SEKME_ADI[kod]}” ${sayi(durum.kararlar[kod].satirlar.filter((s) => !gunlukAdimlar().yapilan.includes(isAnahtar(kod, s))).length)} ${birim}` : null;
  const ETKI = { "Sipariş": [["siparis", "iş"], ["alma", "iş"], ["kritik", "ürün"]], "Para ve fazla stok": [["durdu", "iş"], ["fazla", "iş"], ["erit", "iş"]], "Raf ve özet": [["raf", "iş"], ["sure", "iş"]] };
  const etki = (baslik) => { const p = baslik === "Bugün sayfası" && durum.kareSayim
      ? KARE_ADLARI.map((ad, i) => `${ad} ${sayi(durum.kareSayim[i])}`)
      : (ETKI[baslik] || []).map(([k, b]) => sayim(k, b)).filter(Boolean);
    if (baslik === "Bugün sayfası") return p.length ? h("p", { class: "ayar-not ayar-etki", id: "bugunEtki", "aria-live": "polite" }, "Bu ayarlarla şu an: " + p.join(" · ") + ".") : null;
    return p.length ? h("p", { class: "ayar-not ayar-etki" }, "Bu ayarlarla şu an: " + p.join(" · ") + ".") : null; };
  const ayarGrubu = ([baslik, alanlar]) => h("fieldset", {}, h("legend", {}, baslik), etki(baslik),
    alanlar.map(([alan, etiket, birim]) => satir(alan, etiket, birim, deger[alan])));
  const form = h("form", { class: "ayar-form", onsubmit: (e) => {
    e.preventDefault();
    const esik = {}, depoKurali = {};
    let donen = 0; const donenAdlar = [];
    for (const [k, v] of new FormData(form).entries()) {
      if (!k.startsWith("depo:") && (v === "" || (Number(v) <= 0 && !SIFIR_OLUR.includes(k))) && k in durum.ayar.esik) { donen++; donenAdlar.push(form.querySelector(`[name="${k}"]`)?.closest("label")?.querySelector("span")?.textContent || k); }
      if (k.startsWith("depo:")) { if (v !== "") depoKurali[k.slice(5)] = Number(v); }
      else if (v !== "" && (Number(v) > 0 || SIFIR_OLUR.includes(k)) && Number(v) !== VARSAYILAN_AYAR[k]) esik[k] = Number(v);
    }
    const vd = String(new FormData(form).get("varsayilanDepo") || "").trim();
    const vi = String(new FormData(form).get("varsayilanIadeAy") ?? "").trim();
    durum.ayar = ayarDuzelt({ ...durum.ayar, esik, depoKurali, varsayilanDepo: vd, filtre: { ...durum.ayar.filtre, miadEnAz: vi === "" ? "" : Number(vi) } });
    durum.ayarKirli = false;
    ayarYaz(); ekranKapat(); veriyiGoster(); bildir("Ayarlar kaydedildi; listeler yeniden hesaplandı." + (donen ? ` Boş ya da sıfır bırakıldığı için varsayılan değerine dönen: ${donenAdlar.join("; ")}.` : ""), null, "", donen > 0);
  }, oninput: (e) => { durum.ayarKirli = true; document.getElementById("ayarKirliNot").hidden = false; clearTimeout(durum.onizleSayac); const hedefAlan = e.target; durum.onizleSayac = setTimeout(() => bugunOnizle(form, hedefAlan), 300); } },
    h("div", { class: "panel-ust" }, h("div", {}, h("h2", { role: "heading", "aria-level": "1" }, "Ayarlar"),
      h("p", {}, "Önerilerin hangi eşiklerle çıkarılacağını ve depoların iade kurallarını buradan değiştirirsiniz. Kaydedince bütün listeler yeniden hesaplanır.")),
      temaDugmesi()),
    ESIK_ALANLARI.filter((g) => SIK_AYAR.includes(g[0])).map(ayarGrubu),
    h("details", { class: "ayar-ileri", open: ESIK_ALANLARI.some((g) => !SIK_AYAR.includes(g[0]) && g[1].some(([alan]) => alan in durum.ayar.esik)) },
      h("summary", {}, "Daha seyrek değişen ayarlar"),
      ESIK_ALANLARI.filter((g) => !SIK_AYAR.includes(g[0])).map(ayarGrubu)),
    h("fieldset", {}, h("legend", {}, "Depo"),
      h("label", { class: "ayar-satir" }, h("span", {}, "Dosyada depo yazmayan ürünler hangi depodan alınıyor"), " ",
        h("span", { class: "ayar-giris" }, h("input", { type: "text", name: "varsayilanDepo", list: "depoOneri", maxlength: "60", value: durum.ayar.varsayilanDepo || "", placeholder: "ör. Alliance Healthcare" }))),
      depoOneriListesi(),
      h("p", { class: "ayar-not" }, "Boş bırakılırsa bu ürünler “deposu belli değil” sayılır. Dosyanızda depo sütunu varsa o geçerlidir."),
      h("label", { class: "ayar-satir" }, h("span", {}, "Varsayılan iade kuralı: depo, miada en az kaç ay kalan ürünü geri alıyor"), " ",
        h("span", { class: "ayar-giris" }, h("input", { type: "number", name: "varsayilanIadeAy", min: "0", max: "60", step: "1", inputmode: "numeric",
          value: durum.ayar.filtre.miadEnAz ?? "", placeholder: "sınır yok", title: "Boş bırakılırsa miad sınırı uygulanmaz" }), "ay"))),
    h("fieldset", {}, h("legend", {}, "Depo iade kuralları"),
      h("p", { class: "ayar-not" }, `Depo, miada en az kaç ay kalan ürünü iade alıyor? Boş bırakılan depoda yukarıdaki varsayılan kural geçerlidir.`),
      durum.model.depolar.length
        ? durum.model.depolar.map((d) => satir("depo:" + d, d, "ay", durum.ayar.depoKurali[d], 0))
        : h("p", { class: "ayar-not" }, "Veride depo bilgisi yok.")),
    h("fieldset", {}, h("legend", {}, "Yedek"),
      h("p", { class: "ayar-not" }, "Bütün kayıtlar bu tarayıcıda durur; tarayıcı verisi silinirse ya da başka bilgisayara geçerseniz kaybolur. Yedek; ayarları, notları, nakit bilgilerini, kampanyaları, iade işaretlerini, karne geçmişini ve yüklediğiniz veriyi tek dosyaya kaydeder. Aynı dosyayla her bilgisayarda geri yüklenir."),
      h("p", { class: "ayar-not yedek-son" }, sonYedekMetni()),
      yedekKutu),
    h("div", { class: "ayar-dugmeler" },
      h("button", { class: "dugme sade", type: "button", onclick: () => {
        for (const g of form.querySelectorAll("input[type=number]")) {
          if (g.name.startsWith("depo:")) continue; // depo iade kuralları eczaneye özgüdür; varsayılanı yoktur
          if (g.name === "varsayilanIadeAy") { g.value = VARSAYILAN_IADE_FILTRESI.miadEnAz; continue; }
          g.value = VARSAYILAN_AYAR[g.name];
        }
        durum.ayarKirli = true;
        document.getElementById("ayarKirliNot").hidden = false;
        bildir("Eşikler varsayılan değerlere çekildi (depo iade kurallarına dokunulmadı); geçerli olması için “Ayarları kaydet”e basın.");
      } }, "Varsayılana dön"),
      h("span", { class: "ayrac" }),
      h("span", { class: "ayar-kirli", id: "ayarKirliNot", role: "status", hidden: !durum.ayarKirli }, "Kaydedilmemiş değişiklik var"),
      h("button", { class: "dugme sade", type: "button", onclick: ekranKapat }, "Vazgeç"),
      h("button", { class: "dugme", type: "submit", onclick: () => { const g = form.querySelector("details:not([open]) :invalid"); if (g) g.closest("details").open = true; } }, "Ayarları kaydet")));
  durum.ayarForm = [form];
  return durum.ayarForm;
}

// Tema: "sistem" bilgisayarın ayarını izler; "acik" ve "koyu" elle seçimdir. Ayarlar sayfasından değiştirilir, hemen uygulanır.
const temaSistemKoyu = matchMedia("(prefers-color-scheme: dark)");
const temaSecimi = () => document.documentElement.dataset.tema || "sistem";
function temaYansit() {
  const koyu = temaSecimi() === "sistem" ? temaSistemKoyu.matches : temaSecimi() === "koyu";
  document.querySelector('meta[name="theme-color"]').content = koyu ? "#111214" : "#ececee";
}
function temaSec(secim) {
  const kok = document.documentElement;
  if (secim === "sistem") delete kok.dataset.tema; else kok.dataset.tema = secim;
  try { if (secim === "sistem") localStorage.removeItem("ecza.tema"); else localStorage.setItem("ecza.tema", secim); } catch { /* oturumluk */ }
  temaYansit();
}
const temaKoyuMu = () => (temaSecimi() === "sistem" ? temaSistemKoyu.matches : temaSecimi() === "koyu");
// Ayarlar sayfasının köşesindeki küçük simge: tıklayınca açık ile koyu arasında geçer.
function temaDugmesi() {
  const cizgi = 'viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
  const dugme = h("button", { class: "ust-dugme tema-dugme", type: "button" });
  const yansit = () => {
    const koyu = temaKoyuMu(), ad = koyu ? "Açık görünüme geç" : "Koyu görünüme geç";
    dugme.setAttribute("aria-label", ad); dugme.title = ad;
    dugme.innerHTML = koyu
      ? `<svg ${cizgi}><circle cx="10" cy="10" r="3.5"/><path d="M10 2v1.5M10 16.5V18M2 10h1.5M16.5 10H18M4.3 4.3l1.1 1.1M14.6 14.6l1.1 1.1M4.3 15.7l1.1-1.1M14.6 5.4l1.1-1.1"/></svg>`
      : `<svg ${cizgi}><path d="M16.5 11.8A7 7 0 0 1 8.2 3.5a7 7 0 1 0 8.3 8.3z"/></svg>`;
    dugme.append(h("span", {}, koyu ? "Açık görünüm" : "Koyu görünüm"));
  };
  dugme.addEventListener("click", () => { temaSec(temaKoyuMu() ? "acik" : "koyu"); yansit(); });
  yansit();
  return dugme;
}
temaSistemKoyu.addEventListener("change", temaYansit);
temaYansit();
document.getElementById("ayarAc").addEventListener("click", () => { if (durum.model) ayarlariAc(); });
// Kaydedilmemiş ekran başka bir listeye geçilince bırakılır; üstteki iki düğme o an hangi ekranda olunduğunu gösterir.
const ustDugmeleriIsaretle = () => {
  document.getElementById("ayarAc").setAttribute("aria-pressed", String(durum.sekme === "ayar"));
  const tl = document.getElementById("terimlerAc"); if (durum.sekme === "terimler") tl.setAttribute("aria-current", "page"); else tl.removeAttribute("aria-current");
  document.getElementById("veriYukle").setAttribute("aria-pressed", String(durum.sekme === "yukle"));
  const tamSayfada = durum.sekme === "ayar" || durum.sekme === "yukle";
  document.getElementById("veriYukle").classList.toggle("ana", !durum.parcalar && !tamSayfada);
};

// ---------------------------------------------------------------- seçim kutusu
// Tarayıcının açılır listesi stil kabul etmez. Her <select> gizli olarak yerinde kalır (değeri ve change olayı aynı),
// önüne sitenin diliyle çizilmiş bir düğme ve liste konur. Sayfaya yeni eklenen seçim kutuları da kendiliğinden dönüşür.
let secimSayaci = 0;
function secimGelistir(sel) {
  if (sel.dataset.gelisti) return;
  sel.dataset.gelisti = "1";
  const no = ++secimSayaci;
  const sar = document.createElement("span");
  sar.className = "secim";
  sel.replaceWith(sar);
  const metin = h("span", { class: "secim-metin" });
  const dugme = h("button", { type: "button", class: "secim-dugme", role: "combobox", "aria-haspopup": "listbox", "aria-expanded": "false",
    "aria-controls": `secim-${no}`, "aria-label": sel.getAttribute("aria-label") }, metin,
    h("span", { class: "secim-ok", "aria-hidden": "true" }));
  const liste = h("ul", { class: "secim-liste", role: "listbox", id: `secim-${no}`, tabindex: "-1", hidden: true });
  sel.tabIndex = -1; sel.setAttribute("aria-hidden", "true"); sel.classList.add("secim-yerli");
  sar.append(dugme, sel, liste);
  for (const a of ["aria-invalid", "aria-describedby"]) if (sel.hasAttribute(a)) dugme.setAttribute(a, sel.getAttribute(a));
  // Etiketin içindeyse düğme adını etiketten alır ("Saat (alarm için) 09:30").
  const etiket = sar.closest("label");
  if (etiket && !sel.getAttribute("aria-label")) { etiket.id ||= `secim-etiket-${no}`; dugme.setAttribute("aria-labelledby", etiket.id); liste.setAttribute("aria-labelledby", etiket.id); }
  else if (sel.getAttribute("aria-label")) liste.setAttribute("aria-label", sel.getAttribute("aria-label"));

  let etkin = -1;
  const secenekler = () => [...sel.options];
  const yaz = () => { metin.textContent = sel.selectedOptions[0]?.textContent ?? ""; };
  const isaretle = (i) => {
    etkin = i;
    [...liste.children].forEach((li, j) => li.classList.toggle("etkin", j === i));
    const li = liste.children[i];
    if (li) { dugme.setAttribute("aria-activedescendant", li.id); li.scrollIntoView({ block: "nearest" }); }
  };
  const kapat = (odak = true) => {
    if (liste.hidden) return;
    liste.hidden = true; dugme.setAttribute("aria-expanded", "false"); dugme.removeAttribute("aria-activedescendant");
    sar.classList.remove("yukari");
    if (odak) dugme.focus();
  };
  const sec = (i) => {
    const o = secenekler()[i];
    if (!o) return;
    const degisti = sel.value !== o.value;
    sel.value = o.value; yaz(); kapat();
    if (degisti) sel.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const ac = () => {
    document.querySelectorAll(".secim-liste:not([hidden]), .tarih-acilir:not([hidden])").forEach((l) => l.closest(".secim")?.kapat?.(false));
    liste.replaceChildren(...secenekler().map((o, i) => h("li", { role: "option", id: `secim-${no}-${i}`,
      "aria-selected": String(o.selected), class: o.selected ? "secili" : null,
      onpointerdown: (e) => e.preventDefault(), onclick: (e) => { e.preventDefault(); sec(i); } }, o.textContent)));
    liste.hidden = false; dugme.setAttribute("aria-expanded", "true");
    // Altta yer yoksa yukarı açılır.
    const r = dugme.getBoundingClientRect();
    sar.classList.toggle("yukari", innerHeight - r.bottom < Math.min(liste.offsetHeight, 296) + 12 && r.top > innerHeight - r.bottom);
    isaretle(Math.max(0, sel.selectedIndex));
  };
  sar.kapat = kapat;
  let arama = "", aramaSayaci;
  dugme.addEventListener("click", () => (liste.hidden ? ac() : kapat()));
  dugme.addEventListener("blur", () => setTimeout(() => { if (!sar.contains(document.activeElement)) kapat(false); }, 0));
  dugme.addEventListener("keydown", (e) => {
    const n = sel.options.length, acik = !liste.hidden;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!acik) { ac(); return; }
      isaretle(Math.min(n - 1, Math.max(0, etkin + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Home" || e.key === "End") {
      if (acik) { e.preventDefault(); isaretle(e.key === "Home" ? 0 : n - 1); }
    } else if (e.key === "Enter" || e.key === " ") {
      if (e.key === " " && arama) return;
      e.preventDefault();
      if (acik) sec(etkin); else ac();
    } else if (e.key === "Escape") {
      if (acik) { e.preventDefault(); kapat(); }
    } else if (e.key === "Tab") {
      kapat(false);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Harfe basınca o harfle başlayan seçeneğe gider.
      arama += e.key.toLocaleLowerCase("tr"); clearTimeout(aramaSayaci); aramaSayaci = setTimeout(() => { arama = ""; }, 700);
      const i = secenekler().findIndex((o) => o.textContent.toLocaleLowerCase("tr").startsWith(arama));
      if (i >= 0) { if (acik) isaretle(i); else sec(i); }
    }
  });
  sel.addEventListener("change", yaz);
  yaz();
}
document.addEventListener("pointerdown", (e) => {
  document.querySelectorAll(".secim-liste:not([hidden]), .tarih-acilir:not([hidden])").forEach((l) => { const s = l.closest(".secim"); if (!s.contains(e.target)) s.kapat(false); });
});
// ---------------------------------------------------------------- tarih kutusu
// Tarayıcının takvimi de stil kabul etmez. <input type="date"> gizli kalır; önüne tarih düğmesi ve küçük bir ay takvimi konur.
const AY_ADLARI = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const GUN_KISA = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const isoYaz = (y, a, g) => `${y}-${String(a + 1).padStart(2, "0")}-${String(g).padStart(2, "0")}`;
const isoOku = (s) => { const [y, a, g] = s.split("-").map(Number); return { y, a: a - 1, g }; };
const isoEkle = (s, gun) => { const { y, a, g } = isoOku(s); const d = new Date(Date.UTC(y, a, g + gun)); return isoYaz(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
const tarihMetni = (s) => { const { y, a, g } = isoOku(s); const hg = (new Date(Date.UTC(y, a, g)).getUTCDay() + 6) % 7; return `${g} ${AY_ADLARI[a]} ${y}, ${GUN_KISA[hg]}`; };

let tarihSayaci = 0;
function tarihGelistir(inp) {
  if (inp.dataset.gelisti) return;
  inp.dataset.gelisti = "1";
  const no = ++tarihSayaci;
  const sar = document.createElement("span");
  sar.className = "secim tarih";
  inp.replaceWith(sar);
  const metin = h("span", { class: "secim-metin" });
  const dugme = h("button", { type: "button", class: "secim-dugme", "aria-haspopup": "dialog", "aria-expanded": "false",
    "aria-label": inp.getAttribute("aria-label") }, metin, simge("takvim"));
  const kutu = h("div", { class: "tarih-acilir", role: "dialog", "aria-label": "Tarih seç", hidden: true });
  inp.tabIndex = -1; inp.setAttribute("aria-hidden", "true"); inp.classList.add("secim-yerli");
  sar.append(dugme, inp, kutu);
  const etiket = sar.closest("label");
  if (etiket && !inp.getAttribute("aria-label")) { etiket.id ||= `tarih-etiket-${no}`; dugme.setAttribute("aria-labelledby", etiket.id); }

  const bugunIsoDegeri = () => { try { return modelGunu(); } catch { return new Date().toISOString().slice(0, 10); } };
  let odakGun = "";
  const yaz = () => { metin.textContent = inp.value ? tarihMetni(inp.value) : "Tarih seçin"; sar.classList.toggle("bos", !inp.value); };
  const kapat = (odak = true) => {
    if (kutu.hidden) return;
    kutu.hidden = true; dugme.setAttribute("aria-expanded", "false"); sar.classList.remove("yukari");
    if (odak) dugme.focus();
  };
  const sec = (iso) => {
    const degisti = inp.value !== iso;
    inp.value = iso; yaz(); kapat();
    if (degisti) { inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true })); }
  };
  const ciz = () => {
    const { y, a } = isoOku(odakGun);
    const ilk = (new Date(Date.UTC(y, a, 1)).getUTCDay() + 6) % 7;
    const gunSayisi = new Date(Date.UTC(y, a + 1, 0)).getUTCDate();
    const bugunIso = bugunIsoDegeri();
    const hucreler = [];
    for (let i = 0; i < ilk; i++) hucreler.push(h("span", { class: "tg-bos", "aria-hidden": "true" }));
    for (let g = 1; g <= gunSayisi; g++) {
      const iso = isoYaz(y, a, g);
      hucreler.push(h("button", { type: "button", class: "tg-gun" + (iso === inp.value ? " secili" : "") + (iso === bugunIso ? " bugun" : ""),
        tabindex: iso === odakGun ? "0" : "-1", "data-iso": iso, "aria-pressed": String(iso === inp.value),
        "aria-label": tarihMetni(iso) + (iso === bugunIso ? ", bugün" : ""),
        onclick: (e) => { e.preventDefault(); sec(iso); } }, String(g)));
    }
    const ayDegis = (n) => (e) => { e.preventDefault(); const d = new Date(Date.UTC(y, a + n, 1)); const son = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
      odakGun = isoYaz(d.getUTCFullYear(), d.getUTCMonth(), Math.min(isoOku(odakGun).g, son)); ciz();
      kutu.querySelector(n < 0 ? ".tg-ok:not(.sonraki)" : ".tg-ok.sonraki")?.focus(); };
    kutu.replaceChildren(
      h("div", { class: "tg-ust" },
        h("button", { type: "button", class: "tg-ok", "aria-label": "Önceki ay", onclick: ayDegis(-1) }, simge("ok")),
        h("strong", { "aria-live": "polite" }, `${AY_ADLARI[a]} ${y}`),
        h("button", { type: "button", class: "tg-ok sonraki", "aria-label": "Sonraki ay", onclick: ayDegis(1) }, simge("ok"))),
      h("div", { class: "tg-izgara" }, GUN_KISA.map((g) => h("span", { class: "tg-bas", "aria-hidden": "true" }, g)), hucreler),
      h("div", { class: "tg-alt" },
        h("button", { type: "button", class: "baglanti", onclick: (e) => { e.preventDefault(); sec(bugunIso); } }, "Bugün")));
  };
  const odakla = () => kutu.querySelector(`.tg-gun[data-iso="${odakGun}"]`)?.focus();
  const ac = () => {
    document.querySelectorAll(".secim-liste:not([hidden]), .tarih-acilir:not([hidden])").forEach((l) => l.closest(".secim")?.kapat?.(false));
    odakGun = inp.value || bugunIsoDegeri();
    ciz();
    kutu.hidden = false; dugme.setAttribute("aria-expanded", "true");
    const r = dugme.getBoundingClientRect();
    sar.classList.toggle("yukari", innerHeight - r.bottom < kutu.offsetHeight + 12 && r.top > innerHeight - r.bottom);
    odakla();
  };
  sar.kapat = kapat;
  dugme.addEventListener("click", (e) => { e.preventDefault(); kutu.hidden ? ac() : kapat(); });
  dugme.addEventListener("keydown", (e) => { if (e.key === "ArrowDown") { e.preventDefault(); ac(); } });
  kutu.addEventListener("click", (e) => e.preventDefault());
  kutu.addEventListener("keydown", (e) => {
    const adim = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (adim && e.target.classList.contains("tg-gun")) { e.preventDefault(); odakGun = isoEkle(odakGun, adim); ciz(); odakla(); }
    else if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault(); const { y, a, g } = isoOku(odakGun); const n = e.key === "PageUp" ? -1 : 1;
      const son = new Date(Date.UTC(y, a + n + 1, 0)).getUTCDate(); const d = new Date(Date.UTC(y, a + n, 1));
      odakGun = isoYaz(d.getUTCFullYear(), d.getUTCMonth(), Math.min(g, son)); ciz(); odakla();
    } else if (e.key === "Escape") { e.preventDefault(); kapat(); }
  });
  kutu.addEventListener("focusout", () => setTimeout(() => { if (!sar.contains(document.activeElement)) kapat(false); }, 0));
  inp.addEventListener("change", yaz);
  yaz();
}

const secimleriGelistir = () => {
  if (matchMedia("(pointer: coarse)").matches) return; // dokunmatik ekranda telefonun kendi seçicisi daha rahat
  document.querySelectorAll(".kabuk select:not([data-gelisti])").forEach(secimGelistir);
  document.querySelectorAll('.kabuk input[type="date"]:not([data-gelisti])').forEach(tarihGelistir);
};
new MutationObserver(secimleriGelistir).observe(document.body, { childList: true, subtree: true });
secimleriGelistir();

baslat();

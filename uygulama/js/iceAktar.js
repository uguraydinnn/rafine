// Dosya bağlayıcısı: herhangi bir eczane yazılımının dışa aktarımını ortak veri modeline çevirir.
// Belirli bir yazılımı tanımaz; sütunları başlık adlarından tahmin eder, kullanıcı düzeltebilir.

import { sade } from "./cekirdek.js";

export const TURLER = {
  stok: "Stok listesi",
  satis: "Satışlar",
  alis: "Alışlar",
  hareket: "Hareketler (satış ve alış birlikte)",
  siparis: "Siparişler",
  miad: "Miad listesi (ürün ve son kullanma tarihi)",
  yok: "Bu sayfayı kullanma",
};

// Her veri türünün alanları. zorunlu: eşleşmeden içeri alınamaz.
export const ALANLAR = {
  stok: [
    ["barkod", "Barkod", true], ["adet", "Stok adedi", true], ["ad", "Ürün adı"], ["maliyet", "Birim maliyet"],
    ["satis", "Satış fiyatı"], ["miad", "Miad"], ["depo", "Depo"], ["sogukZincir", "Soğuk zincir"], ["tip", "Ürün tipi"],
  ],
  satis: [["barkod", "Barkod", true], ["tarih", "Tarih", true], ["adet", "Adet", true], ["ad", "Ürün adı"]],
  alis: [["barkod", "Barkod", true], ["tarih", "Tarih", true], ["adet", "Adet", true], ["ad", "Ürün adı"], ["maliyet", "Birim fiyat"]],
  hareket: [["barkod", "Barkod", true], ["tarih", "Tarih", true], ["adet", "Adet", true], ["tur", "İşlem türü", true], ["ad", "Ürün adı"]],
  siparis: [["barkod", "Barkod", true], ["tarih", "Sipariş tarihi", true], ["adet", "Adet", true], ["durum", "Durum"], ["depo", "Depo"], ["ad", "Ürün adı"]],
  // Miad listesi stok listesinin yanına yüklenir; barkod yoksa ürün adıyla eşleşir (ikisinden biri yeter).
  miad: [["miad", "Miad (en yakın)", true], ["adet", "Adet", true], ["barkod", "Barkod"], ["ad", "Ürün adı"], ["miadUzak", "Miad (en uzak)"]],
  yok: [],
};

// Başlık adlarında aranan sözcükler (Türkçe harfsiz, küçük). Sıra önceliği gösterir.
const ES_ANLAM = {
  barkod: ["barkod", "barcode", "gtin", "karekod"],
  ad: ["urun adi", "ilac adi", "stok adi", "malzeme adi", "urun", "ilac", "aciklama", "adi", "ad"],
  adet: ["miktar", "adet", "adedi", "sayisi", "mevcut", "kalan", "bakiye", "stok"],
  maliyet: ["maliyet", "alis fiyat", "alis tutar", "depocu", "dsf", "birim fiyat", "net alis", "alis"],
  satis: ["satis fiyat", "perakende", "psf", "etiket fiyat", "kamu fiyat", "satis tutar", "satis"],
  miad: ["miad", "skt", "s.k.t", "son kullanma", "yakin"],
  miadUzak: ["uzak"],
  depo: ["depo", "tedarikci", "cari"], // "firma" alınmaz: stok dökümlerinde çoğu kez üretici firmadır, depo değil
  tip: ["urun tipi", "urun turu", "urun grubu", "tipi"],
  tarih: ["tarih"],
  tur: ["islem turu", "hareket turu", "islem tipi", "tur", "tip", "islem"],
  durum: ["durum"],
  sogukZincir: ["soguk"],
};

// ---------------------------------------------------------------- başlık ve tür tahmini

// Başlık satırını bulur: ilk 25 satırda, bilinen sözcüklerle en çok eşleşen satır.
export function baslikBul(satirlar) {
  let enIyi = { sira: -1, puan: 0 };
  const sozcukler = Object.values(ES_ANLAM).flat();
  satirlar.slice(0, 25).forEach((s, i) => {
    const dolu = s.filter((h) => String(h).trim() !== "");
    if (dolu.length < 2) return;
    const puan = dolu.filter((h) => typeof h === "string" && sozcukler.some((k) => sade(h).includes(k))).length;
    if (puan > enIyi.puan) enIyi = { sira: i, puan };
  });
  if (enIyi.puan < 2) return null;
  return { sira: enIyi.sira, basliklar: satirlar[enIyi.sira].map((h) => String(h).trim()) };
}

export function eslestir(basliklar, tur) {
  const esleme = {};
  const kullanilan = new Set();
  const adlar = basliklar.map((b) => sade(b));
  for (const [alan] of ALANLAR[tur] || []) {
    let bulunan = -1;
    for (const sozcuk of ES_ANLAM[alan] || []) {
      bulunan = adlar.findIndex((a, i) => !kullanilan.has(i) && a === sozcuk);
      if (bulunan < 0) bulunan = adlar.findIndex((a, i) => !kullanilan.has(i) && a.includes(sozcuk) && uygunMu(alan, a));
      if (bulunan >= 0) break;
    }
    if (bulunan >= 0) { esleme[alan] = bulunan; kullanilan.add(bulunan); }
  }
  return esleme;
}

// Yanlış eşleşmeleri eler: "stok adı" adet değildir, "barkod adı" barkod değildir vb.
function uygunMu(alan, baslik) {
  if (alan === "adet") return !/\badi?\b|tarih|fiyat|tutar|deger|kod/.test(baslik);
  if (alan === "ad") return !/barkod|kod|tarih|fiyat|adet|miktar/.test(baslik);
  if (alan === "maliyet") return !/satis|tarih/.test(baslik);
  if (alan === "satis") return !/tarih|adet|miktar|hiz/.test(baslik);
  if (alan === "depo") return !/fiyat|tarih|toplam|tutar|iskonto|maliyet/.test(baslik); // "Depocu Fiyat", "Depocu Toplam" para sütunudur
  if (alan === "tarih") return !/miad|skt|son kullanma/.test(baslik);
  return true;
}

export function turTahmin(basliklar, dosyaAdi = "", sayfaAdi = "") {
  const ad = sade(dosyaAdi + " " + sayfaAdi);
  const b = basliklar.map((x) => sade(x));
  const var_ = (...k) => b.some((x) => k.some((y) => x.includes(y)));
  const tarih = b.some((x) => x.includes("tarih") && !/miad|skt|son kullanma/.test(x));
  // Miad raporu: "Yakın / Uzak" tarih sütunları, ya da barkodsuz ama miadlı bir ürün listesi.
  if (var_("yakin") && var_("uzak")) return "miad";
  if (!var_("barkod", "barcode", "gtin", "karekod")) return var_("miad", "skt", "son kullanma") && var_("urun", "ilac", "adi") ? "miad" : "yok";
  if (/sipar/.test(ad) || (tarih && var_("durum"))) return "siparis";
  if (/stok|envanter|sayim/.test(ad) && !tarih) return "stok";
  if (!tarih) return "stok";
  if (var_("islem turu", "hareket turu", "islem tipi")) return "hareket";
  if (/alis|alim|fatura/.test(ad)) return "alis";
  return "satis";
}

// Aynı başlıklı dosya daha önce eşleştirildiyse o eşleşmeyi bulmak için imza.
export function imza(basliklar) {
  return basliklar.map((b) => sade(b)).join("|");
}

// ---------------------------------------------------------------- değer çevirme

export function barkodCevir(v) {
  if (v === "" || v === null || v === undefined) return "";
  let m = typeof v === "number" ? v.toFixed(0) : String(v).trim();
  if (/^\d+([.,]\d+)?[eE]\+?\d+$/.test(m)) m = Number(m.replace(",", ".")).toFixed(0);
  m = m.replace(/[.,]0+$/, "").replace(/\D/g, "");
  return m.length >= 8 && m.length <= 14 ? m : "";
}

export function sayiCevir(v) {
  if (typeof v === "number") return v;
  let m = String(v ?? "").replace(/[^\d.,\-]/g, "");
  if (!m || m === "-") return null;
  if (m.includes(",") && m.includes(".")) {
    m = m.lastIndexOf(",") > m.lastIndexOf(".") ? m.replace(/\./g, "").replace(",", ".") : m.replace(/,/g, "");
  } else if (m.includes(",")) m = m.replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(m)) m = m.replace(/\./g, "");
  const n = Number(m);
  return Number.isFinite(n) ? n : null;
}

const iki = (n) => String(n).padStart(2, "0");

// Excel gün sayısını tarihe çevirir (1900 tarih sistemi).
function seriTarih(n) {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000);
  return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
}

function tarihParcala(v) {
  if (typeof v === "number") return v > 20000 && v < 80000 ? seriTarih(v) : null;
  const m = String(v ?? "").trim();
  let e;
  if ((e = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(m))) return [+e[1], +e[2], +e[3]];
  if ((e = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(m))) return [+e[3], +e[2], +e[1]];
  if ((e = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2})(?!\d)/.exec(m))) return [2000 + +e[3], +e[2], +e[1]];
  if (/^\d{5}(\.\d+)?$/.test(m)) return tarihParcala(Number(m));
  return null;
}

export function tarihCevir(v) {
  const p = tarihParcala(v);
  if (!p || p[1] < 1 || p[1] > 12 || p[2] < 1 || p[2] > 31) return null;
  return `${p[0]}-${iki(p[1])}-${iki(p[2])}`;
}

// Miad ay duyarlığında tutulur: "06/2027", "2027-06", "30.06.2027", Excel tarihi -> "2027-06"
export function miadCevir(v) {
  if (typeof v !== "number") {
    const m = String(v ?? "").trim();
    let e;
    if ((e = /^(\d{1,2})[./-](\d{4})$/.exec(m))) return +e[1] >= 1 && +e[1] <= 12 ? `${e[2]}-${iki(+e[1])}` : null;
    if ((e = /^(\d{4})[./-](\d{1,2})$/.exec(m))) return +e[2] >= 1 && +e[2] <= 12 ? `${e[1]}-${iki(+e[2])}` : null;
  }
  const t = tarihCevir(v);
  return t ? t.slice(0, 7) : null;
}

function evetMi(v) {
  const m = sade(String(v ?? "")).trim();
  return ["evet", "e", "var", "x", "1", "true", "dogru", "soguk", "soguk zincir"].includes(m);
}

function hareketTuru(v) {
  const m = sade(String(v ?? ""));
  if (/iade/.test(m)) return "iade";
  if (/sat|cikis|recete|perakende/.test(m)) return "satis";
  if (/al|giris|fatura/.test(m)) return "alis";
  return null;
}

function siparisDurumu(v) {
  const m = sade(String(v ?? ""));
  if (/raf|stoga|stokta|giris|kabul|tamam|kapandi|kapali/.test(m)) return "rafta";
  if (/teslim|geldi|ulasti/.test(m)) return "teslim";
  return "verildi";
}

// ---------------------------------------------------------------- dönüştürme

// Bir sayfanın satırlarını, verilen sütun eşlemesiyle kayıtlara çevirir.
// Dönen: { kayitlar, okunan, atlanan: {neden: sayı} }
export function donustur(satirlar, baslikSira, esleme, tur) {
  const kayitlar = [];
  const atlanan = {};
  const atla = (neden) => { atlanan[neden] = (atlanan[neden] || 0) + 1; };
  const al = (satir, alan) => (esleme[alan] === undefined || esleme[alan] === null ? undefined : satir[esleme[alan]]);
  const metin = (v) => (v === undefined || v === null ? "" : String(v).trim());
  let okunan = 0;
  for (const satir of satirlar.slice(baslikSira + 1)) {
    if (!satir.some((h) => String(h).trim() !== "")) continue;
    okunan++;
    const barkod = barkodCevir(al(satir, "barkod"));
    if (tur === "miad") {
      // Miad listesi: barkod ya da ürün adı yeter; toplam satırı gibi adsız satırlar atlanır.
      const ad = metin(al(satir, "ad"));
      if (!barkod && !ad) { atla("ürün adı ve barkod yok (toplam satırı olabilir)"); continue; }
      const hamMiad = metin(al(satir, "miad"));
      if (!hamMiad) { atla("miad boş (toplam satırı olabilir)"); continue; }
      const miad = miadCevir(hamMiad);
      if (!miad) { atla("miad okunamadı"); continue; }
      const mAdet = sayiCevir(al(satir, "adet"));
      if (mAdet === null || mAdet <= 0) { atla("adet okunamadı ya da sıfır"); continue; }
      kayitlar.push({ barkod, ad, adet: mAdet, miad, miadUzak: miadCevir(al(satir, "miadUzak")) || miad });
      continue;
    }
    if (!barkod) { atla("barkod yok ya da geçersiz"); continue; }
    const adet = sayiCevir(al(satir, "adet"));
    if (adet === null) { atla("adet okunamadı"); continue; }
    const k = { barkod, adet, ad: metin(al(satir, "ad")) };
    if (tur === "stok") {
      if (adet <= 0) { atla("adet sıfır ya da eksi"); continue; }
      k.maliyet = sayiCevir(al(satir, "maliyet"));
      k.satis = sayiCevir(al(satir, "satis"));
      const hamMiad = al(satir, "miad");
      k.miad = miadCevir(hamMiad);
      if (!k.miad && metin(hamMiad)) atla("miad okunamadı (satır miadsız alındı)");
      k.depo = metin(al(satir, "depo"));
      k.sogukZincir = evetMi(al(satir, "sogukZincir"));
      k.tip = metin(al(satir, "tip"));
    } else {
      k.tarih = tarihCevir(al(satir, "tarih"));
      if (!k.tarih) { atla("tarih okunamadı"); continue; }
      if (tur === "hareket") {
        k.tur = hareketTuru(al(satir, "tur"));
        if (!k.tur) { atla("işlem türü tanınmadı"); continue; }
      } else if (tur === "satis" || tur === "alis") {
        k.tur = tur;
      }
      if (tur === "siparis") {
        k.durum = siparisDurumu(al(satir, "durum"));
        k.depo = metin(al(satir, "depo"));
      }
      if (tur === "alis") k.maliyet = sayiCevir(al(satir, "maliyet"));
      if (tur !== "siparis") k.adet = Math.abs(adet);
      if (k.adet === 0) { atla("adet sıfır"); continue; }
    }
    kayitlar.push(k);
  }
  return { kayitlar, okunan, atlanan };
}

// Yüklenen parçaları (tür -> kayıtlar) tek bir eczane verisine birleştirir.
// parcalar: { stok: {kayitlar, dosya, tarih}, satis: {...}, alis, hareket, siparis }
export function birlestir(parcalar, katalog, bugun, eczaneAdi = "Eczanem") {
  const urun = new Map();
  const adlar = new Map();
  const sonAlis = new Map();
  const adNot = (k) => { if (k.ad && !adlar.has(k.barkod)) adlar.set(k.barkod, k.ad); };

  for (const k of parcalar.stok?.kayitlar || []) {
    adNot(k);
    let u = urun.get(k.barkod);
    if (!u) urun.set(k.barkod, (u = { barkod: k.barkod, partiler: [], depo: "", sogukZincir: false, mTop: 0, mAdet: 0 }));
    u.partiler.push({ miad: k.miad || null, adet: k.adet });
    if (k.maliyet !== null && k.maliyet !== undefined) { u.mTop += k.maliyet * k.adet; u.mAdet += k.adet; }
    if (k.satis > 0) u.satis = k.satis;
    if (k.depo && !u.depo) u.depo = k.depo;
    if (k.sogukZincir) u.sogukZincir = true;
    if (k.tip && !u.tip) u.tip = k.tip;
  }

  // Miad listesi: stok listesinde miad yoksa buradan tamamlanır. Barkodla, yoksa ürün adıyla eşleşir;
  // aynı adı taşıyan birden çok stok ürünü varsa eşleştirilmez (yanlış ürüne miad yazmamak için).
  const miadOzet = { toplam: 0, eslesen: 0, bulunamayan: 0, belirsiz: 0, sonrasi: 0, kapsamSon: null };
  if (parcalar.miad?.kayitlar.length) {
    // Raporun kapsadığı son ay: raporda görünmeyen ilacın miadı bundan sonradır (aşağıda).
    // En yakın tarihlerin en büyüğü: raporun kesin kapsadığı son ay (en uzak tarih raporun sınırını aşabilir).
    miadOzet.kapsamSon = parcalar.miad.kayitlar.reduce((m, k) => (k.miad > m ? k.miad : m), "");
    const adaGore = new Map();
    for (const k of parcalar.stok?.kayitlar || []) {
      const a = sade(k.ad || "").replace(/\s+/g, " ").trim();
      if (!a) continue;
      if (!adaGore.has(a)) adaGore.set(a, new Set());
      adaGore.get(a).add(k.barkod);
    }
    for (const k of parcalar.miad.kayitlar) {
      miadOzet.toplam++;
      let u = k.barkod ? urun.get(k.barkod) : null;
      if (!u && k.ad) {
        const aday = adaGore.get(sade(k.ad).replace(/\s+/g, " ").trim());
        if (aday && aday.size > 1) {
          // Hangi ürüne ait olduğu bilinmiyor; ama raporda geçtikleri için "raporda yok = miadı uzak" da sayılmazlar.
          miadOzet.belirsiz++;
          for (const b of aday) { const x = urun.get(b); if (x) x.miadBelirsiz = true; }
          continue;
        }
        if (aday) u = urun.get([...aday][0]);
      }
      if (!u) { miadOzet.bulunamayan++; continue; }
      if (!u.miadEslesti) miadOzet.eslesen++; // ürün sayılır, satır değil
      if (u.miadListeden) {
        // Aynı ürün raporda birden çok satırda: en yakın tarih geçerli.
        if (k.miad < u.partiler[0].miad) u.partiler[0].miad = k.miad;
        continue;
      }
      u.miadEslesti = true;
      if (u.partiler.some((p) => p.miad)) continue; // stok dosyası miadı zaten veriyorsa o geçerlidir
      u.miadListeden = true;
      // Rapor yalnız en yakın ve en uzak tarihi verir; kaç kutunun hangi tarihte olduğu bilinmediği için
      // miadı bilinen adet temkinli davranılıp en yakın tarihe yazılır, kalanı miadsız kalır.
      const toplam = u.partiler.reduce((t, p) => t + p.adet, 0), bilinen = Math.min(k.adet, toplam);
      u.partiler = [{ miad: k.miad, adet: bilinen }];
      if (toplam > bilinen) u.partiler.push({ miad: null, adet: toplam - bilinen });
      if (k.miadUzak && k.miadUzak !== k.miad) u.miadUzak = k.miadUzak;
    }
  }

  const hareketler = [];
  for (const tur of ["satis", "alis", "hareket"]) {
    for (const k of parcalar[tur]?.kayitlar || []) {
      adNot(k);
      hareketler.push([k.barkod, k.tarih, k.tur, k.adet]);
      if (k.tur === "alis" && k.maliyet > 0) {
        const onceki = sonAlis.get(k.barkod);
        if (!onceki || k.tarih >= onceki.tarih) sonAlis.set(k.barkod, { tarih: k.tarih, maliyet: k.maliyet });
      }
    }
  }
  hareketler.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));

  const siparisler = (parcalar.siparis?.kayitlar || []).map((k) => {
    adNot(k);
    return { barkod: k.barkod, tarih: k.tarih, adet: k.adet, durum: k.durum, depo: k.depo };
  });

  // Stok listesinde olmayan ama satılan ya da sipariş edilen ürünler: stoğu bitmiş sayılır.
  for (const b of [...hareketler.map((h) => h[0]), ...siparisler.map((s) => s.barkod)]) {
    if (!urun.has(b)) urun.set(b, { barkod: b, partiler: [], depo: "", sogukZincir: false, mTop: 0, mAdet: 0 });
  }

  const stok = [...urun.values()].map((u) => {
    const k = katalog.bul(u.barkod);
    const maliyet = u.mAdet ? u.mTop / u.mAdet : sonAlis.get(u.barkod)?.maliyet ?? 0;
    const ilac = !!k || /^(pasif )?ilac$|^serum/.test(sade(u.tip || ""));
    // Miad raporu ilaçların miadını belli bir tarihe kadar listeler. Raporda görünmeyen, stokta duran ilacın miadı
    // o tarihten sonradır: "en az şu tarih" diye işaretlenir. İlaç dışı ürünler raporda hiç yer almadığı için dokunulmaz.
    if (ilac && miadOzet.kapsamSon && !u.miadEslesti && !u.miadBelirsiz && u.partiler.length && !u.partiler.some((p) => p.miad)) {
      u.partiler = [{ miad: miadOzet.kapsamSon, adet: u.partiler.reduce((t, p) => t + p.adet, 0), sonrasi: true }];
      miadOzet.sonrasi++;
    }
    return {
      barkod: u.barkod,
      ad: adlar.get(u.barkod) || (k ? k.ad : u.barkod),
      // Katalogda varsa ilaçtır; yoksa dosyadaki ürün tipine bakılır ("İLAÇ", "PASİF İLAÇ", "SERUMLAR"; "İLAÇ BERABERİ" ilaç değildir).
      tur: ilac ? "ilac" : "ilacDisi",
      sogukZincir: u.sogukZincir, maliyet: Math.round(maliyet * 100) / 100, satis: u.satis || 0, depo: u.depo, partiler: u.partiler,
    };
  });

  const ilkHareket = hareketler.length ? hareketler[0][1] : bugun;
  return {
    bicim: "ecza-ortak-1",
    eczane: { ad: eczaneAdi, tarih: bugun, donemBaslangic: ilkHareket < bugun ? ilkHareket : bugun, kaynak: "Yüklenen dosyalar", miadOzet },
    stok, hareketSutunlari: ["barkod", "tarih", "tur", "adet"], hareketler, siparisler,
  };
}

// Birleştirilmiş veride kullanıcıyı uyarmaya değer eksikler.
export function eksikler(parcalar, eczane) {
  const u = [];
  if (!parcalar.stok?.kayitlar.length) u.push("Stok listesi yüklenmedi; listeler boş kalır.");
  const satisVar = eczane.hareketler.some((h) => h[2] === "satis");
  if (!satisVar) u.push("Satış verisi yok: hangi ürünün satılmadığı ve sipariş önerileri hesaplanamaz.");
  if (parcalar.stok?.kayitlar.length && !parcalar.stok.kayitlar.some((k) => k.maliyet)) u.push("Stok listesinde maliyet sütunu yok: tutarlar 0 TL görünür.");
  const mo = eczane.eczane?.miadOzet;
  if (parcalar.miad?.kayitlar.length && mo) {
    if (!parcalar.stok?.kayitlar.length) u.push("Miad listesi yüklü ama stok listesi yok: miadlar bir ürüne bağlanamadı.");
    else {
      const stokUrun = new Set(parcalar.stok.kayitlar.map((k) => k.barkod)).size;
      const tr = (n) => n.toLocaleString("tr-TR");
      u.push(`Miad listesi: ${tr(mo.eslesen)} ürünün miadı stok listesine işlendi` +
        (mo.bulunamayan ? `; ${mo.bulunamayan} ürün stok listesinde bulunamadı` : "") +
        (mo.belirsiz ? `; ${mo.belirsiz} ürün aynı adı taşıyan birden çok stok satırı olduğu için eşleştirilmedi` : "") +
        `.` + (mo.sonrasi ? ` Raporda görünmeyen ${tr(mo.sonrasi)} ilacın miadı ${["Ocak","Şubat","Mart","Nisan","Mayıs","Haziran","Temmuz","Ağustos","Eylül","Ekim","Kasım","Aralık"][+mo.kapsamSon.slice(5, 7) - 1]} ${mo.kapsamSon.slice(0, 4)} ya da sonrası sayıldı (rapor o tarihe kadarını listeliyor).` : "") +
        ` Kalan ${tr(Math.max(0, stokUrun - mo.eslesen - mo.sonrasi))} ürünün (çoğu ilaç dışı) miadı bilinmiyor.`);
    }
  } else if (parcalar.stok?.kayitlar.length && !parcalar.stok.kayitlar.some((k) => k.miad)) u.push("Stok listesinde miad yok: süresi yaklaşan ve iade önerileri eksik kalır. Yazılımınızın miad raporunu da yükleyebilirsiniz.");
  if (parcalar.stok?.kayitlar.length && !parcalar.stok.kayitlar.some((k) => k.depo) && !eczane.varsayilanDepo) u.push("Dosyalarda depo bilgisi yok: sipariş ve iadeler depoya göre ayrılamıyor. Ürünleri çoğunlukla aldığınız depoyu Ayarlar'dan girin.");
  if (!parcalar.siparis?.kayitlar.length) u.push("Sipariş verisi yok: “Raf bekliyor” listesi boş kalır.");
  return u;
}

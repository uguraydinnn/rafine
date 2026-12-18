// Hesaplama çekirdeği: ortak veri modelinden listeleri üretir.
// Arayüzden ve veri kaynağından bağımsızdır; tarayıcıda da Node'da da çalışır.

const GUN = 86400000;

export const VARSAYILAN_AYAR = {
  hizPenceresiGun: 90,     // satış hızı son kaç günden hesaplanır
  enAzSatis: 3,            // hız penceresinde bundan az satılan ürüne sipariş önerilmez
  siparisEsikGun: 10,      // stok bu kadar günden az yetecekse "yakında bitecek"
  hedefGun: 30,            // sipariş önerisi stoğu kaç güne tamamlar
  teslimSaat: 12,          // depo siparişi kaç saatte gelir; kritik stok önerisi bu süreyi karşılar
  muadilYeterGun: 30,      // muadil stoğu grubun talebini bu kadar gün karşılıyorsa "alma"
  rafBeklemeGun: 2,        // sipariş bu kadar gündür rafa girmediyse listelenir
  hareketsizOzetAy: 6,     // özetteki "hareketsiz stok" eşiği
  miadOzetAy: 6,           // özetteki "miadı yaklaşan" eşiği
  paraMaliyetiYillik: 40,  // paranın yıllık maliyeti, yüzde (kredi ya da mevduat faizi)
  fazlaStokGun: 90,        // satılan bir üründe bundan uzun süre yetecek stok "fazla" sayılır
  durmaGun: 45,            // düzenli satılan ürün bu kadar gündür satılmıyorsa "satışı durdu" diye bakılır
  durmaBeklenen: 4,        // ...ve eski hızıyla bu sürede en az bu kadar adet satılmış olması beklenirse
  olaganVadeGun: 30,       // depo siparişinin ödemesi kaç gün sonra
  nakitUfukGun: 90,        // nakit akışı kaç gün ileriye bakar
  kampanyaEnCokGun: 180,   // kampanya önerisi stoğu en çok kaç güne çıkarabilir (satış hızı değişebilir)
  eritUfukAy: 12,          // "önce sat" için miada kaç ay kalan partilere bakılır
  sureUyariGun: 30,        // iade süresi ya da miadı bu kadar gün içinde dolacak partiler "süresi yaklaşan"
  kucukIsTutar: 1000,      // Bugün'de bu tutarın altındaki iş "önemli" sayılmaz (ürün sık satmıyorsa); 0 = her iş önemli
  onemliHaftalikSatis: 1,  // haftada en az bu kadar satan ürünün işi "önemli" sayılır (acil/önemli dört kutusu)
  hedefEkIs: 5,            // günlük hedef = süresi bugün dolan işler + en değerli bu kadar iş
};

export const VARSAYILAN_IADE_FILTRESI = {
  hareketsizAy: 12,        // en az bu kadar aydır satılmamış
  miadEnAz: 12,            // miada kalan ay, alt sınır (boş = sınırsız). Depolar çoğunlukla miadı 1 yıldan uzun olanı geri alır (eczacı, 18 Ara 2026).
  miadEnCok: "",           // miada kalan ay, üst sınır (boş = sınırsız). Miadı uzak ve satılmayan ilaç da iade edilebilir; aciliyet "Süresi yaklaşan"da
  tur: "hepsi",            // hepsi | ilac | ilacDisi
  sogukHaric: true,        // soğuk zincir ürünlerini listeleme
  edilmezHaric: true,      // "iade edilmez" işaretlenenleri listeleme
};

function tarih(metin) {
  const [y, a, g] = metin.split("-").map(Number);
  return new Date(Date.UTC(y, a - 1, g || 1));
}

// "2027-06" -> o ayın son günü
function miadSonu(metin) {
  const [y, a] = metin.split("-").map(Number);
  return new Date(Date.UTC(y, a, 0));
}

function ayFarki(bas, son) {
  return (son - bas) / GUN / 30.4375;
}

// Katalog dosyasını (veri/urunler.json) sorgulanabilir hale getirir.
export function katalogHazirla(ham) {
  const s = ham.sutunlar;
  const idx = Object.fromEntries(s.map((ad, i) => [ad, i]));
  return {
    surum: ham.surum,
    urunSayisi: Object.keys(ham.urunler).length,
    bul(barkod) {
      const b = ham.eskiBarkod[barkod] || barkod;
      const v = ham.urunler[b];
      if (!v) return null;
      return { barkod: b, ad: v[idx.ad], em: v[idx.em], atc: v[idx.atc], grup: v[idx.grup], sgk: v[idx.sgk] };
    },
    ara(metin, sinir = 30) {
      const parcalar = sade(metin).split(/\s+/).filter(Boolean);
      const sonuc = [];
      if (!parcalar.length) return sonuc;
      for (const b in ham.urunler) {
        const ad = sade(ham.urunler[b][idx.ad]);
        if (parcalar.every((p) => ad.includes(p))) {
          sonuc.push(this.bul(b));
          if (sonuc.length >= sinir) break;
        }
      }
      return sonuc;
    },
  };
}

// "E019C" -> "E019": aynı etken madde, form ya da doz farklı olabilir.
export function grupKoku(grup) {
  return grup ? grup.replace(/[A-Z]+$/, "") || grup : "";
}

// Benzerlik anahtarı: SGK grubu varsa kökü, yoksa TİTCK etken maddesi + ATC kodu.
function benzerAnahtari(k) {
  if (k.grup) return "g:" + grupKoku(k.grup);
  return k.em && k.atc ? `e:${k.em}|${k.atc}` : "";
}

export function sade(metin) {
  return String(metin)
    .replace(/[İIı]/g, "i").toLowerCase()
    .replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u");
}

// Eczane verisini (ortak model) ürün başına özetler.
// ABC sınıfı (Pareto): ürünler yıllık satış değerine (satış hızı × maliyet) göre dizilir.
// Değerin ilk %80'ini taşıyanlar A, sonraki %15 B, kalan %5 ve hiç satılmayanlar C.
export function abcSinifla(urunler) {
  const yillik = (u) => Math.max(0, u.hiz || 0) * 365 * (u.maliyet || 0);
  const toplam = urunler.reduce((t, u) => t + yillik(u), 0);
  let kumulatif = 0;
  for (const u of [...urunler].sort((a, b) => yillik(b) - yillik(a))) {
    const y = yillik(u);
    u.yillikDeger = y;
    u.sinif = !y || !toplam ? "C" : kumulatif < toplam * 0.8 ? "A" : kumulatif < toplam * 0.95 ? "B" : "C";
    kumulatif += y;
  }
}

// Sınıf özeti: kalem sayısı, satış değerindeki ve bağlı paradaki pay.
export function abcOzeti(model) {
  const o = { A: { kalem: 0, satis: 0, bagli: 0 }, B: { kalem: 0, satis: 0, bagli: 0 }, C: { kalem: 0, satis: 0, bagli: 0 } };
  let satis = 0, bagli = 0;
  for (const u of model.urunler) {
    if (!u.adet && !u.yillikDeger) continue;
    const s = o[u.sinif || "C"];
    s.kalem++; s.satis += u.yillikDeger || 0; s.bagli += u.deger || 0;
    satis += u.yillikDeger || 0; bagli += u.deger || 0;
  }
  for (const s of Object.values(o)) { s.satisPay = satis ? s.satis / satis : 0; s.bagliPay = bagli ? s.bagli / bagli : 0; }
  // Stok kaç günde dönüyor: bağlı para ÷ günlük satışın maliyeti.
  return { siniflar: o, devirGun: satis ? bagli / (satis / 365) : null };
}

export function modelKur(eczane, katalog, ayar = VARSAYILAN_AYAR) {
  const bugun = tarih(eczane.eczane.tarih);
  const donemBas = tarih(eczane.eczane.donemBaslangic);
  const hizBas = new Date(bugun - ayar.hizPenceresiGun * GUN);

  const hareket = new Map(); // barkod -> {sonSatis, satisPencere, satisToplam}
  for (const [barkod, t, tur, adet] of eczane.hareketler) {
    if (tur !== "satis") continue;
    let h = hareket.get(barkod);
    if (!h) hareket.set(barkod, (h = { sonSatis: null, satisPencere: 0, satisToplam: 0, satislar: [] }));
    const g = tarih(t);
    h.satislar.push([g, adet]);
    if (!h.sonSatis || g > h.sonSatis) h.sonSatis = g;
    if (g >= hizBas) h.satisPencere += adet;
    h.satisToplam += adet;
  }

  const bekleyen = new Map(); // barkod -> rafa girmemiş sipariş adedi
  for (const s of eczane.siparisler) {
    if (s.durum !== "rafta") bekleyen.set(s.barkod, (bekleyen.get(s.barkod) || 0) + s.adet);
  }

  const urunler = eczane.stok.map((s) => {
    const k = katalog.bul(s.barkod);
    const h = hareket.get(s.barkod) || { sonSatis: null, satisPencere: 0, satisToplam: 0 };
    const partiler = (s.partiler || [])
      .map((p) => ({ miad: p.miad || null, adet: p.adet, miadAy: p.miad ? ayFarki(bugun, miadSonu(p.miad)) : null, sonrasi: !!p.sonrasi }))
      .sort((a, b) => (a.miadAy ?? Infinity) - (b.miadAy ?? Infinity)); // miadı bilinmeyen sona
    const adet = partiler.reduce((t, p) => t + p.adet, 0);
    const hiz = h.satisPencere / ayar.hizPenceresiGun;
    // Kritik stok için: hız penceresinde satış olan günler ve satıldığı günlerin dörtte üçünde bir günde satılan en çok adet
    // (toplu satış yapılan birkaç uç gün öneriyi şişirmesin).
    const gunluk = new Map();
    for (const [g, n] of h.satislar || []) if (g >= hizBas) gunluk.set(+g, (gunluk.get(+g) || 0) + n);
    const gunler = [...gunluk.values()].filter((n) => n > 0).sort((x, y) => x - y);
    const gunlukEnCok = gunler.length ? gunler[Math.max(0, Math.ceil(gunler.length * 0.75) - 1)] : 0;
    // Hiç satılmadıysa hareketsizlik, kayıtlı dönemin başından sayılır (en az o kadar).
    const hareketsizGun = Math.round((bugun - (h.sonSatis || donemBas)) / GUN);
    // Durmadan önceki hız: son satıştan geriye 180 gün (kayıtlı dönem daha kısaysa o kadar).
    let oncekiHiz = 0;
    if (h.sonSatis) {
      const gun = Math.max(30, Math.min(180, (h.sonSatis - donemBas) / GUN));
      const bas = h.sonSatis - gun * GUN;
      oncekiHiz = h.satislar.reduce((t, [g, n]) => (g >= bas ? t + n : t), 0) / gun;
    }
    return {
      barkod: s.barkod, ad: s.ad, tur: s.tur, sogukZincir: !!s.sogukZincir, depo: s.depo || "",
      maliyet: s.maliyet, adet, deger: adet * s.maliyet, partiler,
      satis: s.satis || 0,
      kar: s.satis > 0 && s.maliyet > 0 ? s.satis - s.maliyet : null, // adet başına kâr; fiyat yoksa null
      miadAy: partiler.length ? partiler[0].miadAy : null, // en yakın miad; bilinmiyorsa null
      sonSatis: h.sonSatis, hicSatilmadi: !h.sonSatis, hareketsizGun, hareketsizAy: hareketsizGun / 30.4375,
      satisPencere: h.satisPencere, hiz, oncekiHiz, satisGunu: gunler.length, gunlukEnCok,
      kalanGun: hiz > 0 ? adet / hiz : Infinity,
      bekleyen: bekleyen.get(s.barkod) || 0,
      grup: k ? k.grup : "", em: k ? k.em : "", katalogda: !!k,
      benzerAnahtar: k ? benzerAnahtari(k) : "",
      muadiller: [], benzerler: [],
    };
  });

  // Muadil: aynı SGK eşdeğer grubundaki, stokta kaydı olan diğer ürünler.
  const grup = new Map();
  for (const u of urunler) {
    if (!u.grup) continue;
    if (!grup.has(u.grup)) grup.set(u.grup, []);
    grup.get(u.grup).push(u);
  }
  for (const u of urunler) {
    if (u.grup) u.muadiller = grup.get(u.grup).filter((d) => d !== u);
    u.benzerler = benzerBul(urunler, u.benzerAnahtar, u.grup, u.barkod);
    u.muadilStok = u.muadiller.reduce((t, d) => t + d.adet, 0);
    u.grupHiz = u.hiz + u.muadiller.reduce((t, d) => t + d.hiz, 0);
  }

  abcSinifla(urunler);
  return { bugun, donemBas, eczane: eczane.eczane, urunler, siparisler: eczane.siparisler, ayar,
           depolar: [...new Set(urunler.map((u) => u.depo).filter(Boolean))].sort((a, b) => a.localeCompare(b, "tr")),
           barkodla: new Map(urunler.map((u) => [u.barkod, u])) };
}

// Aynı etken maddeden, muadil olmayan (form ya da dozu farklı) stok kayıtları.
function benzerBul(urunler, anahtar, grup, barkod) {
  if (!anahtar) return [];
  return urunler.filter((d) => d.benzerAnahtar === anahtar && d.barkod !== barkod && !(grup && d.grup === grup));
}

export function ozet(model) {
  const a = model.ayar;
  let toplam = 0, hareketsiz = 0, hareketsizKalem = 0, miad = 0, miadKalem = 0, miadParti = 0, kalem = 0, hareketsizNet = 0, hareketsizNetKalem = 0;
  for (const u of model.urunler) {
    if (!u.adet) continue;
    kalem++;
    toplam += u.deger;
    if (u.hareketsizAy >= a.hareketsizOzetAy) { hareketsiz += u.deger; hareketsizKalem++; }
    let yakin = 0;
    // "Ya da sonrası" miad bir alt sınırdır; gerçek miad daha uzak olabileceği için "yakında dolacak" sayılmaz.
    for (const p of u.partiler) if (p.miadAy !== null && !p.sonrasi && p.miadAy <= a.miadOzetAy) { yakin += p.adet; miadParti++; }
    if (yakin) { miad += yakin * u.maliyet; miadKalem++; }
    // Dağılım şeridi için: miadı yaklaşan partiler önce sayılır, satılmayan ürünün kalanı ikinci dilime girer.
    if (u.hareketsizAy >= a.hareketsizOzetAy) {
      hareketsizNet += u.deger - yakin * u.maliyet;
      if (u.adet > yakin) hareketsizNetKalem++; // ikinci dilimde kalan kalemler (miadı yakın kısmı birinci dilimde)
    }
  }
  return { kalem, toplam, hareketsiz, hareketsizKalem, hareketsizNetKalem, miad, miadKalem, miadParti,
           dagilim: { miad, hareketsiz: hareketsizNet, saglikli: Math.max(0, toplam - miad - hareketsizNet) } };
}

// Karar desteği ----------------------------------------------------------

// Bir tutarın stokta bir ay beklemesinin maliyeti (paranın başka yerde kazandıracağı).
export function aylikMaliyet(model, tutar) {
  return (tutar * model.ayar.paraMaliyetiYillik) / 1200;
}

// Kârlılık: her ürünün ayda getirdiği kâr ile stokta beklemesinin maliyeti.
export function karlilikListesi(model) {
  const satirlar = [];
  for (const u of model.urunler) {
    if (!u.adet || u.kar === null) continue;
    const aylikKar = u.hiz * 30.4375 * u.kar;
    const bekleme = aylikMaliyet(model, u.deger);
    const net = aylikKar - bekleme;
    satirlar.push({
      urun: u, adet: u.adet, deger: net, aylikKar, bekleme, bagli: u.deger,
      getiri: u.deger > 0 ? (aylikKar * 12 / u.deger) * 100 : null, // bağlı paranın yıllık getirisi, yüzde
      gerekce: u.hiz > 0
        ? `Ayda ${(Math.round(u.hiz * 30.4375 * 10) / 10).toLocaleString("tr-TR")} adet × ${tl(u.kar)} kâr; ${tl(u.deger)} bağlı` + (net < 0 ? ". Bekleme maliyetini çıkarmıyor" : "")
        : `Satışı yok; ${tl(u.deger)} bağlı, yalnızca maliyet üretiyor`,
    });
  }
  return satirlar.sort((x, y) => y.deger - x.deger);
}

// Nakit akışı: bugünden başlayarak gün gün bakiye.
// nakit: { kasa, gunlukPesin, kalemler: [{ ad, tarih: "YYYY-AA-GG", tutar, yon: "giris"|"cikis", aylik }] }
// ekler: sistemin bildiği ödemeler (kampanya, sipariş), aynı biçimde.
export function nakitAkisi(model, nakit, ekler = []) {
  const ufuk = model.ayar.nakitUfukGun;
  const giris = new Array(ufuk + 1).fill(0), cikis = new Array(ufuk + 1).fill(0);
  const gunNo = (metin) => Math.round((tarih(metin) - model.bugun) / GUN);
  let gecmis = 0;
  const isle = (k) => {
    const tutar = Number(k.tutar) || 0;
    if (!tutar || !k.tarih) return;
    const dizi = k.yon === "giris" ? giris : cikis;
    let g = gunNo(k.tarih);
    if (!k.aylik) {
      if (g < 0) gecmis++;
      else if (g <= ufuk) dizi[g] += tutar;
      return;
    }
    // Her ay aynı gün: ufuk içindeki tüm tekrarlar.
    const ilk = tarih(k.tarih);
    for (let ay = 0; ay < 40; ay++) {
      const t = new Date(Date.UTC(ilk.getUTCFullYear(), ilk.getUTCMonth() + ay, ilk.getUTCDate()));
      g = Math.round((t - model.bugun) / GUN);
      if (g > ufuk) break;
      if (g >= 0) dizi[g] += tutar;
    }
  };
  for (const k of [...(nakit.kalemler || []), ...ekler]) isle(k);
  const pesin = Number(nakit.gunlukPesin) || 0;
  const bakiye = [];
  let b = Number(nakit.kasa) || 0;
  for (let g = 0; g <= ufuk; g++) {
    b += giris[g] - cikis[g] + (g > 0 ? pesin : 0);
    bakiye.push(b);
  }
  const haftalar = [];
  for (let bas = 0; bas <= ufuk; bas += 7) {
    const son = Math.min(ufuk, bas + 6);
    let gi = 0, ci = 0, dip = Infinity;
    for (let g = bas; g <= son; g++) { gi += giris[g] + (g > 0 ? pesin : 0); ci += cikis[g]; dip = Math.min(dip, bakiye[g]); }
    haftalar.push({ bas: new Date(+model.bugun + bas * GUN), son: new Date(+model.bugun + son * GUN), giris: gi, cikis: ci, kapanis: bakiye[son], dip });
  }
  let dipGun = 0;
  bakiye.forEach((x, g) => { if (x < bakiye[dipGun]) dipGun = g; });
  return { bakiye, haftalar, gecmis, ufuk, enDusuk: { gun: dipGun, tarih: new Date(+model.bugun + dipGun * GUN), tutar: bakiye[dipGun] } };
}

// Sipariş önerilerini nakde göre ayırır. Ödeme olağan vadede çıkar; o günden sonra bakiyenin
// düştüğü en alt nokta harcanabilecek paradır. Para yetmezse önce her liraya en çok kâr getiren alınır.
export function siparisButcesi(model, siparis, akis) {
  const vade = Math.min(model.ayar.olaganVadeGun, akis.ufuk);
  const butce = Math.min(...akis.bakiye.slice(vade));
  const toplam = siparis.reduce((t, s) => t + s.deger, 0);
  const sirali = [...siparis].sort((x, y) =>
    ((y.gunlukKar || 0) / (y.deger || 1)) - ((x.gunlukKar || 0) / (x.deger || 1)) || x.kalanGun - y.kalanGun);
  const al = [], ertele = [];
  let kalan = butce;
  for (const s of sirali) {
    if (s.deger <= kalan) { al.push(s); kalan -= s.deger; } else ertele.push(s);
  }
  return { vade, butce, toplam, yetiyor: toplam <= butce, al, ertele,
           alTutar: al.reduce((t, s) => t + s.deger, 0), erteleTutar: ertele.reduce((t, s) => t + s.deger, 0) };
}

// "Al" çıkan kampanyaları nakde göre süzer. Önce bugünkü sipariş önerilerinin parası ayrılır (ihtiyaç,
// fırsattan önce gelir); kalan parayla, her liraya en çok kazandıran kampanyadan başlanır.
// Para tam pakete yetmezse yeten en kazançlı paket sayısına inilir; tek pakete de yetmezse karar "ertele" olur.
// kampanyalar: [{ teklif: { vade }, sonuc }], akis: kampanya ödemeleri KATILMADAN hesaplanmış nakit akışı.
export function kampanyaButcesi(model, kampanyalar, siparisToplam, akis) {
  const b = [...akis.bakiye];
  for (let g = Math.min(model.ayar.olaganVadeGun, akis.ufuk); g < b.length; g++) b[g] -= siparisToplam;
  const oran = (k) => k.sonuc.enIyi.kazanc / (k.sonuc.enIyi.odenecek || 1);
  const sonuclar = new Map();
  for (const k of kampanyalar.filter((x) => x.sonuc.karar === "al").sort((x, y) => oran(y) - oran(x))) {
    const s = k.sonuc, tam = s.enIyi;
    const v = Math.min(Math.max(0, Math.round(Number(k.teklif.vade) || 0)), akis.ufuk);
    const para = Math.min(...b.slice(v));
    const uyan = (s.basamaklar || [tam]).filter((o) => o.odenecek <= para && o.kazanc > 0);
    const secilen = uyan.length ? uyan.reduce((x, y) => (y.kazanc > x.kazanc ? y : x)) : null;
    if (secilen) for (let g = v; g < b.length; g++) b[g] -= secilen.odenecek;
    if (secilen === tam) continue;
    sonuclar.set(k, secilen
      ? { ...s, enIyi: secilen, nakitKisiti: true, tamEnIyi: tam,
          neden: `${secilen.n} paket (${secilen.adet} adet) alın: nakit bu kadarına yetiyor (${tl(secilen.odenecek)}). ` +
            `${tl(secilen.kazanc)} kazandırır. Para olsaydı ${tam.n} paket önerilirdi.` }
      : { ...s, karar: "ertele", enIyi: null, nakitKisiti: true, tamEnIyi: tam,
          neden: `Teklif kazançlı (${tam.n} paket ${tl(tam.kazanc)} kazandırır) ama nakit yetmiyor: tek paket ${tl(s.basamaklar ? s.basamaklar[0].odenecek : tam.odenecek)} tutuyor, ` +
            `sipariş önerileri ayrıldıktan sonra ödeme günü kalan para ${para > 0 ? tl(para) : "yok"}.` });
  }
  return kampanyalar.map((k) => (sonuclar.has(k) ? { ...k, sonuc: sonuclar.get(k) } : k));
}

// Depo kampanyası (mal fazlası + vade) alınmalı mı, kaç paket?
// t: { fiyat, x, y, vadeGun, miadAy, gunlukSatis, eldeki } — "x+y": x adet öde, y adet bedava.
// Karşılaştırma: aynı malı ihtiyaç oldukça liste fiyatından almak. Her adet, satılacağı güne kadar
// parayı bağlar; vade bu sürenin o kadarını bedava yapar. Miaddan sonra satılacak adet kayıptır.
export function kampanyaDegerlendir(model, t) {
  const x = Math.max(1, Math.floor(t.x || 0)), y = Math.max(0, Math.floor(t.y || 0));
  const paket = x + y, fiyat = Number(t.fiyat) || 0;
  const birim = (fiyat * x) / paket, tasarruf = fiyat - birim;
  const gunlukOran = model.ayar.paraMaliyetiYillik / 36500;
  const hiz = Number(t.gunlukSatis) || 0, vade = Number(t.vadeGun) || 0, eldeki = Number(t.eldeki) || 0;
  const miadGun = t.miadAy ? t.miadAy * 30.4375 : Infinity;
  const temel = {
    x, y, paket, fiyat, birim, tasarruf, indirim: y / paket, vade,
    // Bir adet en çok kaç gün bekleyebilir ki bedava malın kazancı bekleme maliyetini karşılasın.
    degerGun: birim > 0 && gunlukOran > 0 ? vade + tasarruf / (birim * gunlukOran) : Infinity,
    eldekiGun: hiz > 0 ? eldeki / hiz : Infinity, secenekler: [],
  };
  if (!(fiyat > 0)) return { ...temel, karar: "eksik", neden: "Birim fiyatı girin." };
  if (!(hiz > 0)) return { ...temel, karar: "alma", neden: "Bu ürünün satışı yok; bedava gelen mal da rafta bekler. Aylık satış tahmini girerseniz yeniden hesaplanır." };
  if (!y) return { ...temel, karar: "alma", neden: "Mal fazlası yok: ihtiyaç oldukça almaktan farkı yok." };

  const secenekler = [];
  let kazanc = 0, k = 0, yanan = 0;
  for (let n = 1; n <= 400; n++) {
    for (let i = 0; i < paket; i++) {
      k++;
      const gun = (eldeki + k) / hiz; // bu adedin satılacağı gün
      if (gun > miadGun) { kazanc -= birim; yanan++; }
      else kazanc += tasarruf - birim * gunlukOran * Math.max(0, gun - vade);
    }
    secenekler.push({ n, adet: k, odenenAdet: n * x, odenecek: n * x * fiyat, kazanc, yeterGun: (eldeki + k) / hiz, yanan });
    if ((eldeki + k) / hiz > 1095) break;
  }
  // Hesabın en iyisi çok uzağa gidebilir; öneri, stoğu ayardaki günden fazlasına çıkarmaz.
  const sinir = model.ayar.kampanyaEnCokGun || Infinity;
  const hesapEnIyi = secenekler.reduce((a, b) => (b.kazanc > a.kazanc ? b : a));
  const enIyi = secenekler.filter((s) => s.n === 1 || s.yeterGun <= sinir).reduce((a, b) => (b.kazanc > a.kazanc ? b : a));
  const sinirli = hesapEnIyi.n > enIyi.n;
  if (enIyi.kazanc <= 0) {
    const ilk = secenekler[0];
    const neden = ilk.yanan
      ? `Tek paket bile miadından önce satılmıyor: ${ilk.yanan} adedi elde kalır.`
      : temel.eldekiGun >= temel.degerGun
        ? `Eldeki stok zaten ${Math.floor(temel.eldekiGun)} gün yetiyor. Bu teklif parayı en çok ${Math.floor(temel.degerGun)} gün bekletmeye değer; kampanyalı mal ondan sonra satılmaya başlar.`
        : `Tek paket ${Math.floor(ilk.yeterGun)} günde biter; bekleme maliyeti bedava malın kazancını aşıyor.`;
    return { ...temel, karar: "alma", secenekler: secenekler.slice(0, 4), enIyi: null, neden };
  }
  return {
    ...temel, karar: "al", enIyi, sinirli,
    basamaklar: secenekler.filter((s) => s.n <= enIyi.n), // nakit kısıtında küçültmek için bütün ara basamaklar
    // Tabloda birkaç basamak: az, yarısı, önerilen ve bir fazlası; sınır varsa hesabın en iyisi de.
    secenekler: secenekler.filter((s) => [1, 2, Math.round(enIyi.n / 2), enIyi.n - 1, enIyi.n, enIyi.n + 1, hesapEnIyi.n].includes(s.n)),
    neden: `${enIyi.n} paket (${enIyi.adet} adet) alın. İhtiyaç oldukça liste fiyatından almaya göre ${tl(enIyi.kazanc)} kazandırır; stok ${Math.floor(enIyi.yeterGun)} gün yeter.` +
      (sinirli ? ` Hesap ${hesapEnIyi.n} pakete kadar kazançlı görünüyor; satış hızı değişebileceği için öneri ${sinir} günlük stokla sınırlandı.` : ""),
  };
}

// Düzenli satılırken satışı kesilen ürünler (reçete eden hekim gitti, muadile dönüldü vb.).
// Miad kontrolünü beklemeden yakalamak için: eski hızıyla bu sürede satılması beklenen adet, hiç satılmamış.
// Her ürün için tek öneri seçilir: iade edilebiliyorsa "iade", edilemiyorsa "sat".
// İade edilebilirlik iade listesiyle aynı kurala bakar: soğuk zincir, "iade edilemiyor" işareti, deponun miad sınırı.
export function durduListesi(model, haric = new Set(), filtre = {}, iadeEdilmez = new Set(), depoKurali = {}) {
  const a = model.ayar;
  const sayi = (x) => (x === "" || x === null || x === undefined ? null : Number(x));
  const oner = (u) => {
    if (iadeEdilmez.has(u.barkod)) return ["takas", "“İade edilemiyor” diye işaretli; ürünün gittiği bir eczaneyle takaslayın"];
    if (u.sogukZincir && filtre.sogukHaric) return ["sat", "Soğuk zincir ürünü, iadesi alınmaz"];
    const kural = sayi(depoKurali[u.depo]), sinir = kural ?? sayi(filtre.miadEnAz);
    const kimin = kural !== null ? `${u.depo || "Depo"}` : "Varsayılan kurala göre depo";
    if (u.miadAy === null) return ["iade", "Miadı bilinmiyor; kutudan bakıp iade edin"];
    if (sinir !== null && !u.partiler[0]?.sonrasi && u.miadAy < sinir) return ["sat", `${kimin} miada ${sinir} aydan az kalanı geri almıyor`];
    return ["iade", sinir !== null ? `${kimin} miada ${sinir} ay kalana kadar geri alıyor` : "Miadı uzak, iade edilebilir"];
  };
  const satirlar = [];
  for (const u of model.urunler) {
    if (!u.adet || u.hicSatilmadi || haric.has(u.barkod) || u.hareketsizGun < a.durmaGun) continue;
    const beklenen = u.oncekiHiz * u.hareketsizGun;
    if (beklenen < a.durmaBeklenen) continue;
    const aylik = u.oncekiHiz * 30.4375;
    const [oneri, oneriNeden] = oner(u);
    satirlar.push({
      urun: u, adet: u.adet, deger: u.deger, aylik: aylikMaliyet(model, u.deger), gun: u.hareketsizGun, oneri, oneriNeden,
      miad: u.partiler[0]?.miad || null, miadAy: u.miadAy, sonrasi: !!u.partiler[0]?.sonrasi,
      gerekce: `Satışı kesilmeden önce ${satisMetni(u.oncekiHiz).replace("satılıyor", "satılıyordu").replace(/^G/, "g")}; ` +
        (u.hareketsizGun > 60 ? `${Math.floor(u.hareketsizGun / 30.4375)} aydır (${u.hareketsizGun} gün) hiç satılmadı` : `${u.hareketsizGun} gündür hiç satılmadı`) +
        (u.miadAy !== null ? `. Miada ${u.partiler[0]?.sonrasi ? "en az " : ""}${ayMetni(u.miadAy)} var` : "") +
        `. ${oneriNeden}`,
    });
  }
  return satirlar.sort((x, y) => y.deger - x.deger);
}

// Satılan ama gereğinden çok tutulan ürünler: eşiği aşan adet "fazla"dır.
export function fazlaStokListesi(model, haric = new Set()) {
  const a = model.ayar;
  const satirlar = [];
  for (const u of model.urunler) {
    if (haric.has(u.barkod)) continue;
    if (u.hiz <= 0 || !u.adet || u.kalanGun < a.fazlaStokGun) continue;
    const fazla = Math.floor(u.adet - u.hiz * a.fazlaStokGun);
    if (fazla < 1) continue;
    satirlar.push({
      urun: u, adet: fazla, deger: fazla * u.maliyet, aylik: aylikMaliyet(model, fazla * u.maliyet),
      gerekce: `${satisMetni(u.hiz)}; eldeki ${u.adet} adet ${Math.floor(u.kalanGun)} gün yeter, ${a.fazlaStokGun} günü aşan ${fazla} adet fazla`,
    });
  }
  return satirlar.sort((x, y) => y.deger - x.deger);
}

// Bu satış hızıyla miadından önce satılamayacak adetler. Partiler miad sırasıyla tüketilir.
// haric: başka bir önerisi (iade) olan barkodlar.
export function eritListesi(model, haric = new Set()) {
  const a = model.ayar;
  const satirlar = [];
  for (const u of model.urunler) {
    if (!u.adet || haric.has(u.barkod)) continue;
    let birikim = 0, kayip = 0, ilk = null;
    for (const p of u.partiler) {
      if (p.miadAy === null || p.sonrasi) continue; // alt sınır miadla "miadda yanacak" hesaplanmaz
      birikim += p.adet;
      if (p.miadAy > a.eritUfukAy) continue;
      const satilir = u.hiz * Math.max(0, p.miadAy) * 30.4375; // bu miada kadar satılabilecek toplam adet
      const elde = Math.min(p.adet, Math.max(0, Math.ceil(birikim - kayip - satilir)));
      if (elde > 0) { kayip += elde; ilk = ilk || p; }
    }
    if (!kayip) continue;
    const satanMuadil = u.muadiller.filter((d) => d.adet > 0 && d.hiz > u.hiz).sort((x, y) => y.hiz - x.hiz)[0];
    satirlar.push({
      urun: u, adet: kayip, deger: kayip * u.maliyet, miad: ilk.miad, miadAy: ilk.miadAy, sonrasi: ilk.sonrasi,
      gerekce: (ilk.miadAy < 0 ? "Miadı geçmiş parti var" : `En yakın miada ${ayMetni(ilk.miadAy)} var`) +
        (u.hiz > 0 ? `; ${satisMetni(u.hiz).toLowerCase()}, bu hızla ${kayip} adedi elde kalır` : `; satışı yok, ${kayip} adedi elde kalır`) +
        (satanMuadil ? `. Muadili ${kisalt(satanMuadil.ad)} daha çok satılıyor; onun yerine bunu verin` : ""),
    });
  }
  return satirlar.sort((x, y) => y.deger - x.deger);
}

// Süresi yaklaşanlar: bir tarihe bağlı, o gün geçince yapılamayacak işler. Parti bazında, en yakın tarih üstte.
//  - "iade": deponun iade aldığı son gün yaklaşıyor (miada en az N ay kala alır) ve parti bu hızla miada kadar satılmıyor.
//            N, deponun kuralıdır; depo için kural girilmemişse iade filtresindeki alt sınır kullanılır.
//  - "miad": partinin miadı uyarı süresi içinde doluyor ya da geçmiş.
export function sureListesi(model, filtre, iadeEdilmez = new Set(), depoKurali = {}) {
  const ufuk = model.ayar.sureUyariGun;
  const sayi = (x) => (x === "" || x === null || x === undefined ? null : Number(x));
  const genel = sayi(filtre.miadEnAz);
  const satirlar = [];
  for (const u of model.urunler) {
    if (!u.adet) continue;
    const iadeOlur = !(filtre.sogukHaric && u.sogukZincir) && !(filtre.edilmezHaric && iadeEdilmez.has(u.barkod));
    const kural = sayi(depoKurali[u.depo]);
    const sinir = kural ?? genel;
    let birikim = 0, kayip = 0;
    for (const p of u.partiler) {
      if (!p.miad || !p.adet) continue;
      birikim += p.adet;
      const satilir = u.hiz * Math.max(0, p.miadAy) * 30.4375; // bu miada kadar satılabilecek toplam adet
      const elde = Math.min(p.adet, Math.max(0, Math.ceil(birikim - kayip - satilir)));
      kayip += elde;
      const miadTarihi = miadSonu(p.miad);
      const miadGun = Math.round((miadTarihi - model.bugun) / GUN);
      const ortak = { urun: u, miad: p.miad, miadAy: p.miadAy, sonrasi: p.sonrasi, elde };
      if (miadGun <= ufuk && !p.sonrasi) {
        satirlar.push({ ...ortak, tur: "miad", gun: miadGun, sonGun: miadTarihi, adet: p.adet, deger: p.adet * u.maliyet,
          gerekce: miadGun < 0 ? "Miadı geçmiş; raftan çekin"
            : (miadGun === 0 ? "Miadı bugün doluyor" : `Miadı ${miadGun} gün sonra doluyor`) +
              (u.hiz <= 0 ? "; satışı yok" : elde > 0 ? `; bu hızla ${elde} adedi elde kalır` : "; bu hızla o güne kadar satılır") });
        continue;
      }
      // "Ya da sonrası" miad yalnız alt sınırdır: ondan iade son günü hesaplanmaz (yanlış uyarı olur).
      if (!iadeOlur || sinir === null || !elde || p.sonrasi) continue;
      const [y, a] = p.miad.split("-").map(Number);
      const son = new Date(Date.UTC(y, a - Math.floor(sinir), 0) - (sinir % 1) * 30.4375 * GUN);
      const gun = Math.round((son - model.bugun) / GUN);
      if (gun < 0 || gun > ufuk) continue;
      satirlar.push({ ...ortak, tur: "iade", gun, sonGun: son, adet: elde, deger: elde * u.maliyet,
        gerekce: `${kural !== null ? (u.depo || "Depo") : "Depolar"} miada en az ${sinir} ay kalan ürünü iade alıyor` +
          (kural !== null ? "" : " (varsayılan kural)") + `; ${gun === 0 ? "bugün son gün" : `${gun} gün sonra süre doluyor`}. ` +
          (u.hiz <= 0 ? `Satışı yok, ${elde} adedi elde kalır` : `Bu hızla ${elde} adedi miada kadar satılmaz`) });
    }
  }
  return satirlar.sort((x, y) => x.gun - y.gun || y.deger - x.deger);
}

// Takasa çıkar: eczacının "iade edilemiyor" diye işaretlediği (depodan alınmamış ya da depo geri almıyor)
// ve uzun süredir satılmayan ürünler. Çıkış yolu, ürünün satıldığı başka bir eczaneyle takastır.
export function takasListesi(model, iadeEdilmez = new Set(), haric = new Set()) {
  const a = model.ayar;
  return model.urunler.filter((u) => u.adet > 0 && iadeEdilmez.has(u.barkod) && !haric.has(u.barkod) && u.hareketsizAy >= a.hareketsizOzetAy)
    .map((u) => ({ urun: u, adet: u.adet, deger: u.deger, aylik: aylikMaliyet(model, u.deger),
      miad: u.partiler[0]?.miad || null, miadAy: u.miadAy, sonrasi: !!u.partiler[0]?.sonrasi,
      gerekce: `${hareketsizMetni(u).replace(/^./, (h) => h.toLocaleUpperCase("tr"))}. İade edilemiyor; ürünün gittiği bir eczaneyle takaslayın` }))
    .sort((x, y) => y.deger - x.deger);
}

// Aynı eşdeğer grubunda, rafta daha kârlısı varken satılan ürünler.
export function karliMuadilListesi(model) {
  const satirlar = [];
  for (const u of model.urunler) {
    if (u.kar === null || u.hiz <= 0 || !u.grup) continue;
    const hedef = u.muadiller.filter((d) => d.adet > 0 && d.kar !== null).sort((x, y) => y.kar - x.kar)[0];
    if (!hedef) continue;
    const fark = hedef.kar - u.kar;
    if (fark < Math.max(5, Math.abs(u.kar) * 0.15)) continue; // küçük farklar için uğraştırma
    const aylikAdet = Math.min(u.hiz * 30.4375, hedef.adet);
    if (aylikAdet < 1) continue;
    satirlar.push({
      urun: u, hedef, fark, adet: Math.round(aylikAdet), deger: aylikAdet * fark,
      gerekce: `Aynı etken madde ve doz (SGK eşdeğeri). Adet başına kâr ${tl(u.kar)} yerine ${tl(hedef.kar)}; ` +
        `bu ürün ayda yaklaşık ${Math.round(u.hiz * 30.4375)} adet satılıyor; verilecek üründen rafta ${hedef.adet} adet var`,
    });
  }
  return satirlar.sort((x, y) => y.deger - x.deger);
}

function tl(x) {
  return x.toLocaleString("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 });
}

// Özet kutularının arkasındaki listeler ------------------------------------

// Tüm stok, en çok para bağlayan en üstte.
export function stokListesi(model) {
  return model.urunler.filter((u) => u.adet > 0).map((u) => ({
    urun: u, adet: u.adet, deger: u.deger,
    gerekce: u.hicSatilmadi ? hareketsizMetni(u)
      : u.hiz > 0 ? `${satisMetni(u.hiz)}, ${u.kalanGun < 1 ? "stok bugün bitiyor" : `stok ${Math.floor(u.kalanGun)} gün yeter`}`
      : hareketsizMetni(u),
  })).sort((a, b) => b.deger - a.deger);
}

// Özetteki eşikten uzun süredir satılmayan ürünler.
export function hareketsizListesi(model) {
  return model.urunler.filter((u) => u.adet > 0 && u.hareketsizAy >= model.ayar.hareketsizOzetAy).map((u) => ({
    urun: u, adet: u.adet, deger: u.deger,
    gerekce: hareketsizMetni(u) + (u.miadAy !== null ? `, en yakın miada ${u.partiler[0]?.sonrasi ? "en az " : ""}${ayMetni(u.miadAy)} var` : ""),
  })).sort((a, b) => b.deger - a.deger);
}

// Miadı özetteki eşik içinde dolacak partiler; satış hızı yetiyor mu onu da söyler.
export function miadListesi(model) {
  const satirlar = [];
  for (const u of model.urunler) {
    for (const p of u.partiler) {
      if (p.miadAy === null || p.sonrasi || p.miadAy > model.ayar.miadOzetAy) continue;
      const satilacak = u.hiz * Math.max(0, p.miadAy) * 30.4375;
      satirlar.push({
        urun: u, miad: p.miad, miadAy: p.miadAy, sonrasi: p.sonrasi, adet: p.adet, deger: p.adet * u.maliyet,
        gerekce: p.miadAy < 0 ? "miadı geçmiş"
          : `miada ${p.sonrasi ? "en az " : ""}${ayMetni(p.miadAy)} var; ` + (u.hiz <= 0 ? "satışı yok, elde kalır"
            : satilacak >= p.adet ? "bu hızla miaddan önce satılır"
            : `bu hızla yaklaşık ${Math.ceil(p.adet - satilacak)} adedi elde kalır`),
      });
    }
  }
  return satirlar.sort((a, b) => a.miadAy - b.miadAy || b.deger - a.deger);
}

// İade listesi: parti bazında. Aynı ürünün farklı miadlı partileri ayrı satırdır.
// depoKurali: { "Depo A": 12 } -> o depo, miada en az 12 ay kalan ürünü iade alır.
// Kurala takılan partiler listelenmez; sayısı ve tutarı satirlar.kuralDisi içinde döner.
export function iadeListesi(model, filtre, iadeEdilmez = new Set(), depoKurali = {}) {
  const satirlar = [];
  const kuralDisi = { adet: 0, deger: 0 };
  const sayi = (x) => (x === "" || x === null || x === undefined ? null : Number(x));
  const enAz = sayi(filtre.miadEnAz), enCok = sayi(filtre.miadEnCok), hAy = sayi(filtre.hareketsizAy) || 0;
  for (const u of model.urunler) {
    if (!u.adet) continue;
    if (filtre.tur !== "hepsi" && u.tur !== filtre.tur) continue;
    if (filtre.sogukHaric && u.sogukZincir) continue;
    if (filtre.edilmezHaric && iadeEdilmez.has(u.barkod)) continue;
    if (u.hareketsizAy < hAy) continue;
    for (const p of u.partiler) {
      // Miadı bilinmeyen partide miad sınırı ve depo kuralı uygulanamaz; parti yine de listelenir.
      const bilinen = p.miadAy !== null;
      // "Ya da sonrası" miad bir alt sınırdır: gerçek miad en az bu kadar uzak. Alt sınırla elenmez, üst sınırla elenir.
      if (bilinen && !p.sonrasi && enAz !== null && p.miadAy < enAz) continue;
      if (bilinen && enCok !== null && p.miadAy > enCok) continue;
      const sinir = sayi(depoKurali[u.depo]);
      if (bilinen && !p.sonrasi && sinir !== null && p.miadAy < sinir) {
        kuralDisi.adet++;
        kuralDisi.deger += p.adet * u.maliyet;
        continue;
      }
      satirlar.push({
        urun: u, miad: p.miad, miadAy: p.miadAy, sonrasi: p.sonrasi, adet: p.adet, deger: p.adet * u.maliyet,
        gerekce: `${hareketsizMetni(u)}, ${bilinen ? `miada ${p.sonrasi ? "en az " : ""}${ayMetni(p.miadAy)} var` : "miad bilgisi yok"}`,
      });
    }
  }
  satirlar.sort((a, b) => b.deger - a.deger);
  satirlar.kuralDisi = kuralDisi;
  return satirlar;
}

// Azalan ürünleri ikiye ayırır: muadili rafta yeterince olanlar (alma) ve gerçekten sipariş gerekenler.
export function siparisVeAlma(model) {
  const a = model.ayar;
  const siparis = [], alma = [];
  for (const u of model.urunler) {
    if (u.satisPencere < a.enAzSatis) continue;
    const eldeki = u.adet + u.bekleyen;
    const kalan = eldeki / u.hiz;
    if (kalan >= a.siparisEsikGun) continue;
    const oneri = Math.max(1, Math.ceil(u.hiz * a.hedefGun - eldeki));
    const grupGun = u.grupHiz > 0 ? (u.adet + u.muadilStok) / u.grupHiz : Infinity;
    const satir = { urun: u, kalanGun: kalan, oneri, deger: oneri * u.maliyet, grupGun,
                    gunlukKar: u.kar !== null ? u.hiz * u.kar : null };
    if (u.muadilStok > 0 && grupGun >= a.muadilYeterGun) {
      const enCok = [...u.muadiller].sort((x, y) => y.adet - x.adet)[0];
      satir.gerekce = `Stokta ${u.adet} adet; muadili rafta ${u.muadilStok} adet (en çok: ${kisalt(enCok.ad)}), ` +
        `muadilleriyle birlikte ${Math.round(grupGun)} günlük satışa yeter`;
      alma.push(satir);
    } else {
      satir.gerekce = `${satisMetni(u.hiz)}, ${gunMetni(kalan, eldeki)}` +
        (u.bekleyen ? ` (yoldaki ${u.bekleyen} adet dahil)` : "") +
        (u.muadilStok > 0 ? `; muadil stoğu ${u.muadilStok} adet, yetmiyor` : "");
      siparis.push(satir);
    }
  }
  // Önce en yakında bitecek; aynı gün bitenlerde günlük cirosu yüksek olan üstte.
  siparis.sort((x, y) => Math.floor(x.kalanGun) - Math.floor(y.kalanGun) ||
    y.urun.hiz * y.urun.maliyet - x.urun.hiz * x.urun.maliyet);
  alma.sort((x, y) => y.deger - x.deger);
  return { siparis, alma };
}

export function rafBekleyen(model) {
  const satirlar = [];
  for (const s of model.siparisler) {
    if (s.durum === "rafta") continue;
    const gun = Math.round((model.bugun - tarih(s.tarih)) / GUN);
    if (gun < model.ayar.rafBeklemeGun) continue;
    const u = model.barkodla.get(s.barkod);
    const maliyet = u ? u.maliyet : 0;
    satirlar.push({
      urun: u || { barkod: s.barkod, ad: s.barkod, muadiller: [], muadilStok: 0 },
      adet: s.adet, deger: s.adet * maliyet, gun, durum: s.durum, depo: s.depo || "",
      gerekce: s.durum === "teslim"
        ? `${gun} gün önce sipariş edildi, teslim alındı ama stoğa girilmedi`
        : `${gun} gün önce sipariş edildi, henüz gelmedi`,
    });
  }
  return satirlar.sort((a, b) => b.deger - a.deger);
}

// Stokta ve katalogda arama: "var mı, kaç adet, muadili var mı".
export function urunAra(model, katalog, metin, sinir = 25) {
  const parcalar = sade(metin).split(/\s+/).filter(Boolean);
  if (!parcalar.length) return [];
  const uyar = (u) => {
    const hedef = sade(u.ad) + " " + u.barkod;
    return parcalar.every((p) => hedef.includes(p));
  };
  // Bir harf yanlış, eksik ya da fazla yazılmışsa da bulsun (dört harften uzun sözcüklerde).
  const birFark = (a, b) => {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, fark = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++fark > 1) return false;
      if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
    }
    return fark + (a.length - i) + (b.length - j) <= 1;
  };
  const yakin = (u) => {
    const sozcukler = sade(u.ad).split(/[^a-z0-9]+/).filter(Boolean);
    return parcalar.every((p) => p.length < 4 ? sade(u.ad).includes(p) : sozcukler.some((s) => s.startsWith(p) || [p.length - 1, p.length, p.length + 1].some((n) => birFark(s.slice(0, n), p))));
  };
  // Adı aranan sözcükle başlayan ürün öne gelir; sonra stok adedi.
  const bas = (u) => (sade(u.ad).startsWith(parcalar[0]) ? 0 : 1);
  let bulunan = model.urunler.filter(uyar);
  if (!bulunan.length) bulunan = model.urunler.filter(yakin);
  const stoktan = bulunan.sort((a, b) => bas(a) - bas(b) || b.adet - a.adet).slice(0, sinir);
  const gorulen = new Set(stoktan.map((u) => u.barkod));
  const sonuc = stoktan.map((u) => ({ urun: u, stokta: true }));
  // Stok kaydı olmayanlar: katalogdan bulunur, muadili stokta var mı bakılır.
  const tekBarkod = /^\d{8,14}$/.test(metin.trim()) ? [katalog.bul(metin.trim())].filter(Boolean) : [];
  for (const k of [...tekBarkod, ...katalog.ara(metin, sinir)]) {
    if (sonuc.length >= sinir) break;
    if (gorulen.has(k.barkod)) continue;
    gorulen.add(k.barkod);
    const muadiller = k.grup ? model.urunler.filter((u) => u.grup === k.grup) : [];
    sonuc.push({
      urun: { barkod: k.barkod, ad: k.ad, adet: 0, grup: k.grup, em: k.em, muadiller,
              benzerler: benzerBul(model.urunler, benzerAnahtari(k), k.grup, k.barkod),
              muadilStok: muadiller.reduce((t, d) => t + d.adet, 0), partiler: [], miadAy: null, tur: "ilac" },
      stokta: false,
    });
  }
  return sonuc;
}

// ---------------------------------------------------------------- metinler

export function hareketsizMetni(u) {
  if (u.hicSatilmadi) return `kayıtlı dönemde (${ayMetni(u.hareketsizAy)}) hiç satılmadı`;
  return u.hareketsizAy < 1
    ? `${ayMetni(u.hareketsizAy)}dür satılmadı`
    : `${ayMetni(u.hareketsizAy)}dır satılmadı`;
}

export function ayMetni(ay) {
  if (ay < 1) return `${Math.max(0, Math.round(ay * 30.4375))} gün`;
  return `${Math.floor(ay)} ay`;
}

function gunMetni(gun, eldeki) {
  if (eldeki <= 0) return "stok bitti";
  if (gun < 1) return "stok bugün bitiyor";
  return `${Math.floor(gun)} günlük stok kaldı`;
}

// Kritik stok önerisi: eczane programına girilen ve stok ona düşünce ürünü eksik listesine alan sınır.
// Depo gün içinde gelir; sınır, sipariş verildikten depo gelene kadar satılabilecek en yüksek miktar kadar olmalı:
// satıldığı günlerin dörtte üçünde bir günde satılan en çok adet × (teslim saati / 24), en az 1.
// Listede yalnız haftada en az "onemliHaftalikSatis" adet satan ürünler var (eczacı yüzlerce ürünü tek tek girmesin);
// daha az satanlar için kritik stok 1 ya da hiç tutmamak yeter, sayıları liste.yavas'ta.
export function kritikStokListesi(model) {
  const a = model.ayar, saat = Math.max(1, Number(a.teslimSaat) || 12);
  const liste = [], haftalik = Math.max(0, Number(a.onemliHaftalikSatis) || 0);
  let yavas = 0;
  for (const u of model.urunler) {
    if (u.satisPencere < a.enAzSatis || !u.gunlukEnCok) continue;
    if (u.hiz * 7 < haftalik) { yavas++; continue; }
    const oneri = Math.max(1, Math.ceil(u.gunlukEnCok * saat / 24));
    liste.push({ urun: u, oneri, deger: oneri * (u.maliyet || 0),
      gerekce: `${satisMetni(u.hiz)}; son ${a.hizPenceresiGun} günün ${u.satisGunu} gününde satıldı, ` +
        `satıldığı günlerin dörtte üçünde bir günde en çok ${u.gunlukEnCok} adet. Depo ${saat} saatte geliyorsa kritik stok ${oneri} yeter` });
  }
  liste.sort((x, y) => y.urun.hiz - x.urun.hiz || y.oneri - x.oneri);
  liste.yavas = yavas;
  return liste;
}

function satisMetni(hiz) {
  // Hep günlük yazılır; çok yavaş satılan üründe "0,0" çıkmasın diye iki hane.
  // Günde 0,1'in altı okunmuyor ("günde 0,04"): "25 günde 1 adet" diye yazılır.
  if (hiz > 0 && hiz < 0.1) return `${Math.round(1 / hiz)} günde 1 adet satılıyor`;
  const b = hiz >= 0.1 ? 10 : 100;
  return `Günde ${(Math.round(hiz * b) / b).toString().replace(".", ",")} adet satılıyor`;
}

function kisalt(ad, uzunluk = 80) {
  return ad.length > uzunluk ? ad.slice(0, uzunluk - 1) + "…" : ad;
}

// Ürün formu ------------------------------------------------------------
// Ürünün adından formu çıkarır (tablet, şurup, ampul...). Görsel yerine form simgesi göstermek için kullanılır;
// kutu fotoğrafı değildir, yalnız adı okur. Sıra önemlidir: özel olan kural önce gelir. Eşleşmeyen ürün "kutu" olur.
const FORM_KURALLARI = [
  ["kalem", "kalem", /KALEM|KARTUS|\bPEN\b|FLEXPEN|SOLOSTAR|KWIKPEN/],
  ["inhaler", "inhaler", /INHAL|AEROSOL|DISKUS|TURBUHALER|NEBUL|EASYHALER|SOLUNUM|RESPIMAT|ELLIPTA/],
  ["sprey", "sprey", /SPREY|SPRAY/],
  ["damla", "damla", /DAMLA/],
  ["flaster", "flaster", /FLASTER|TRANSDERMAL|\bTTS\b|\bBANT\b|\bYAMA\b/],
  ["fitil", "fitil", /SUP+OZ|FITIL|OVUL|LAVMAN|VAJINAL/],
  ["enjeksiyon", "enjeksiyon", /FLAKON|INFUZYON|ENJEK|\bINJ|AMPUL|\bAMP\b|SIRINGA|\bI\.?V\.?\b|\bI\.?M\.?\b|PARENTERAL|LIYOFILIZE|TORBA|SETLI|SETSIZ|DIALIZ/],
  ["krem", "krem", /KREM|MERHEM|POMA[DT]|KOPUK|\bJEL\b|MACUN|EMULSIYON|\bCILA/],
  ["surup", "sıvı", /SURUP|SIROP|SUSPANSIYON|COZELTI|SOLUSYON|\bSOL\b|ELIKSIR|GARGARA|LOSYON|SAMPUAN|\bSISE\b|\d\s?ML\b/],
  ["sase", "saşe", /SASE|POSET|GRAN|\bTOZ\b|\d\s?GR?\b/],
  ["kapsul", "kapsül", /KAPS/],
  ["tablet", "tablet", /TABLET|\bTAB\b|\bF?TB\b|\bTBL\b|DRAJE|PASTIL|KOMPRIME|EFERVESAN|FILM KAPLI|AGIZDA DAGILAN|SAKIZ/],
];
const formBellek = new Map();
export function urunFormu(ad) {
  const anahtar = String(ad || "");
  if (formBellek.has(anahtar)) return formBellek.get(anahtar);
  let n = anahtar.toLocaleUpperCase("tr");
  for (const [a, b] of [["İ", "I"], ["Ş", "S"], ["Ğ", "G"], ["Ü", "U"], ["Ö", "O"], ["Ç", "C"], ["Â", "A"], ["Î", "I"], ["Û", "U"]]) n = n.split(a).join(b);
  const kural = FORM_KURALLARI.find((k) => k[2].test(n));
  const sonuc = kural ? { kod: kural[0], ad: kural[1] } : { kod: "kutu", ad: "ürün" };
  formBellek.set(anahtar, sonuc);
  return sonuc;
}

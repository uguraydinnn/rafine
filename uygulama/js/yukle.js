// Veri yükleme ekranı (sayfa içinde): dosyaları okur, sütunları eşleştirir, sonucu çağırana verir.

import { dosyaOku } from "./dosya.js";
import { TURLER, ALANLAR, baslikBul, eslestir, turTahmin, imza, donustur } from "./iceAktar.js";

// secenekler: { h, hatirlanan: {"tur:imza": esleme}, tamam(girisler), vazgec() }
// Dönen: { dugumler, dosyalariAl }; dugumler çağıranın sayfaya koyacağı öğelerdir.
// girisler: [{ tur, kayitlar, dosya, anahtar, esleme }]
export function yuklemeAc({ h, hatirlanan, tamam, vazgec }) {
  const sayfalar = []; // { dosya, sayfa, satirlar, baslik, tur, esleme, sonuc }
  const hatalar = [];
  const tani = [];
  const alinanlar = new Set(); // ad|boyut|tarih
  let odakK = null; // sütun seçiminden sonra odak aynı kutuya döner (ekran baştan çizilir) // her dosya için: { uzanti, boyut, hata, sayfalar: [{ ad, satir, baslikYok }] }
  const liste = h("div", { class: "yuk-liste" });
  const hataKutu = h("div", { class: "yuk-hatalar", role: "alert" });
  const alDugme = h("button", { class: "dugme", type: "button", disabled: true, onclick: bitir }, "Dosyaları içeri al");
  const alNeden = h("span", { class: "yuk-neden", "aria-live": "polite" }, "Önce dosya seçin.");

  function eslemeBul(s) {
    return { ...(hatirlanan[`${s.tur}:${imza(s.baslik.basliklar)}`] || eslestir(s.baslik.basliklar, s.tur)) };
  }

  function hesapla(s) {
    const yok = (alan) => s.esleme[alan] === undefined || s.esleme[alan] === null;
    s.eksik = (ALANLAR[s.tur] || []).filter(([alan, , zorunlu]) => zorunlu && yok(alan));
    if (s.tur === "miad" && yok("barkod") && yok("ad")) s.eksik.push(["ad", "Barkod ya da ürün adı"]);
    s.sonuc = s.tur === "yok" || s.eksik.length ? null : donustur(s.satirlar, s.baslik.sira, s.esleme, s.tur);
  }

  async function dosyalariAl(dosyalar) {
    // Büyük dosya birkaç saniye sürebilir: okunurken ne olduğu yazsın, eczacı dosyayı yeniden bırakmasın.
    liste.prepend(h("p", { class: "yuk-okunuyor", role: "status" }, `${[...dosyalar].map((d) => d.name).join(", ")} okunuyor…`));
    await new Promise((r) => setTimeout(r, 30));
    for (const d of dosyalar) {
      // Aynı dosya ikinci kez bırakılırsa alınmaz: iki kez sayılırsa stok ikiye katlanır.
      const imzaD = `${d.name}|${d.size}|${d.lastModified}`;
      if (alinanlar.has(imzaD)) { hatalar.push(`${d.name} zaten eklendi; ikinci kez alınmadı.`); continue; }
      alinanlar.add(imzaD);
      const kayit = { uzanti: (d.name.match(/\.[^.]+$/) || ["(uzantısız)"])[0].toLowerCase(), boyut: d.size, dosya: d.name, sayfalar: [] };
      tani.push(kayit);
      try {
        for (const sayfa of await dosyaOku(d.name, await d.arrayBuffer())) {
          const baslik = baslikBul(sayfa.satirlar);
          kayit.sayfalar.push({ ad: sayfa.ad, satirlar: sayfa.satirlar, baslikYok: !baslik });
          if (!baslik) continue;
          const s = { dosya: d.name, sayfa: sayfa.ad, satirlar: sayfa.satirlar, baslik };
          s.tur = turTahmin(baslik.basliklar, d.name, sayfa.ad);
          s.esleme = eslemeBul(s);
          hesapla(s);
          sayfalar.push(s);
        }
        if (!sayfalar.some((s) => s.dosya === d.name)) { alinanlar.delete(imzaD); } // alınamadıysa yeniden denenebilsin
        if (!sayfalar.some((s) => s.dosya === d.name)) hatalar.push(`${d.name}: başlık satırı bulunamadı (barkod, adet gibi sütun adları yok). Dosyanın ilk satırlarından birinde sütun adları olmalı: eczane programınızdan raporu sütun başlıklarıyla birlikte dışa aktarıp yeniden yükleyin.`);
      } catch (hata) {
        console.error(hata);
        alinanlar.delete(imzaD);
        kayit.hata = hata.message;
        hatalar.push(`${d.name}: ${/[çğıöşüİ]|Excel|Dosya/.test(hata.message) ? hata.message : "okunamadı. Dosyayı Excel'de açıp .xlsx olarak yeniden kaydedin."}`);
      }
    }
    ciz();
  }

  // Tanılama: dosyanın biçimini anlatan, içinde veri olmayan metin. Hücrelerde harfler x, rakamlar 9 olur;
  // noktalama ve uzunluk kalır, böylece tarih ve kuruş yazımı görülür ama ürün, barkod ve tutar okunmaz.
  const maske = (v) => {
    if (v === null || v === undefined || v === "") return "(boş)";
    const tur = typeof v === "number" ? "sayı" : v instanceof Date ? "tarih" : "metin";
    const m = String(v instanceof Date ? v.toISOString() : v).slice(0, 28).replace(/\p{Lu}/gu, "X").replace(/\p{L}/gu, "x").replace(/\d/g, "9");
    return `${m} [${tur}]`;
  };
  function taniMetni() {
    const s = ["Rafine tanılama", "Bu metinde ürün adı, barkod ya da tutar yoktur: hücrelerde harfler x, rakamlar 9 ile değiştirildi. Sütun adları olduğu gibidir.", ""];
    tani.forEach((k, i) => {
      s.push(`DOSYA ${i + 1}: uzantı ${k.uzanti}, ${Math.max(1, Math.round(k.boyut / 1024)).toLocaleString("tr-TR")} KB`);
      if (k.hata) s.push(`  Okunamadı: ${k.hata}`);
      if (!k.hata && !k.sayfalar.length) s.push("  İçinde sayfa bulunamadı.");
      k.sayfalar.forEach((sy, j) => {
        const kartS = sayfalar.find((x) => x.dosya === k.dosya && x.satirlar === sy.satirlar);
        s.push(`  Sayfa ${j + 1}: ${sy.satirlar.length.toLocaleString("tr-TR")} satır`);
        if (sy.baslikYok || !kartS) {
          s.push("    Başlık satırı bulunamadı. İlk 5 satır (maskeli):");
          sy.satirlar.slice(0, 5).forEach((r, n) => s.push(`      ${n + 1}: ${r.slice(0, 20).map(maske).join(" | ")}`));
          return;
        }
        const b = kartS.baslik;
        s.push(`    Başlık ${b.sira + 1}. satırda (üstünde ${b.sira} satır var)`);
        s.push(`    Sütun adları: ${b.basliklar.map((x, n) => `${n + 1}) ${x || "(adsız)"}`).join("  ")}`);
        s.push(`    Tür tahmini: ${TURLER[kartS.tur]}`);
        s.push(`    Eşleşme: ${(ALANLAR[kartS.tur] || []).map(([alan, ad, zorunlu]) => `${ad}${zorunlu ? "*" : ""} = ${kartS.esleme[alan] === undefined || kartS.esleme[alan] === null ? "YOK" : b.basliklar[kartS.esleme[alan]] || `sütun ${kartS.esleme[alan] + 1}`}`).join("; ")}`);
        sy.satirlar.slice(b.sira + 1, b.sira + 3).forEach((r, n) => s.push(`    Örnek satır ${n + 1} (maskeli): ${b.basliklar.map((_, c) => maske(r[c])).join(" | ")}`));
        if (kartS.sonuc) {
          s.push(`    Sonuç: ${kartS.sonuc.kayitlar.length.toLocaleString("tr-TR")} satır alınır`);
          Object.entries(kartS.sonuc.atlanan).forEach(([neden, n]) => s.push(`      ${n.toLocaleString("tr-TR")} satır: ${neden}`));
        } else if (kartS.eksik.length) s.push(`    Eksik zorunlu sütun: ${kartS.eksik.map((a) => a[1]).join(", ")}`);
      });
      s.push("");
    });
    return s.join("\n");
  }
  const taniAlan = h("textarea", { class: "yuk-tani-metin", readonly: true, rows: "10", "aria-label": "Tanılama metni" });
  const taniDurum = h("span", { class: "yuk-neden", role: "status" });
  const taniKutu = h("details", { class: "yuk-tani", hidden: true },
    h("summary", {}, "Dosya beklediğiniz gibi okunmadı mı? Tanılama metni"),
    h("p", {}, "Bu metin dosyanızın yalnız biçimini anlatır; içinde ürün adı, barkod ya da tutar yoktur (harfler x, rakamlar 9 yapılır). Aracı size veren kişiye kopyalayıp gönderebilirsiniz. Gitmeden önce aşağıda tamamını görebilirsiniz."),
    taniAlan,
    h("div", { class: "yuk-tani-dugme" },
      h("button", { class: "dugme sade", type: "button", onclick: async () => {
        try { await navigator.clipboard.writeText(taniAlan.value); taniDurum.textContent = "Kopyalandı."; }
        catch { taniAlan.select(); taniDurum.textContent = "Metin seçildi; Ctrl+C ile kopyalayın."; }
      } }, "Metni kopyala"), taniDurum));

  function ozetMetni(s) {
    if (s.tur === "yok") return h("p", { class: "yuk-ozet" }, "Bu sayfa içeri alınmayacak.");
    if (s.eksik.length) {
      return h("p", { class: "yuk-ozet kotu", id: `eksik-${sayfalar.indexOf(s)}` }, `Eksik: ${s.eksik.map((a) => a[1]).join(", ")}. Yukarıdaki kutulardan ilgili sütunu seçin.`);
    }
    const atlanan = Object.entries(s.sonuc.atlanan);
    const toplamAtlanan = atlanan.filter(([n]) => !n.includes("miadsız alındı")).reduce((t, [, n]) => t + n, 0);
    const ilk = s.sonuc.kayitlar[0];
    return h("div", {},
      h("p", { class: "yuk-ozet " + (s.sonuc.kayitlar.length ? "iyi" : "kotu") },
        `${s.sonuc.kayitlar.length.toLocaleString("tr-TR")} satır alınacak`,
        toplamAtlanan ? ` · ${toplamAtlanan.toLocaleString("tr-TR")} satır atlanacak` : ""),
      atlanan.length ? h("p", { class: "yuk-not" }, atlanan.map(([neden, n]) => `${n.toLocaleString("tr-TR")} satır: ${neden}`).join("; ")) : null,
      ilk ? h("p", { class: "yuk-not" }, "İlk kayıt: ",
        [ilk.barkod || null, ilk.ad, `${ilk.adet} adet`, ilk.tarih, ilk.miad && `miad ${ilk.miad}`,
         ilk.maliyet ? `${ilk.maliyet.toLocaleString("tr-TR")} TL` : null, ilk.depo, ilk.durum].filter(Boolean).join(" · ")) : null);
  }

  function kart(s) {
    const secenekler = (secili) => [
      h("option", { value: "", selected: secili === undefined || secili === null }, "— yok —"),
      ...s.baslik.basliklar.map((b, i) => (b ? h("option", { value: String(i), selected: secili === i }, b) : null)),
    ];
    return h("section", { class: "yuk-kart" },
      h("div", { class: "yuk-bas" },
        h("strong", {}, s.dosya, s.sayfa ? ` · ${s.sayfa}` : ""),
        h("label", {}, "Bu sayfada ne var? ",
          h("select", { "data-k": `${sayfalar.indexOf(s)}:tur`, onchange: (e) => { odakK = e.target.dataset.k; s.tur = e.target.value; s.esleme = eslemeBul(s); hesapla(s); ciz(); } },
            Object.entries(TURLER).map(([kod, ad]) => h("option", { value: kod, selected: s.tur === kod }, ad))))),
      (ALANLAR[s.tur] || []).length ? h("div", { class: "yuk-alanlar" },
        ALANLAR[s.tur].map(([alan, ad, zorunlu]) => h("label", {}, ad + (zorunlu ? " (zorunlu)" : ""),
          h("select", { "data-k": `${sayfalar.indexOf(s)}:${alan}`,
            "aria-invalid": s.eksik.some((x) => x[0] === alan) ? "true" : null,
            "aria-describedby": s.eksik.some((x) => x[0] === alan) ? `eksik-${sayfalar.indexOf(s)}` : null, onchange: (e) => {
            odakK = e.target.dataset.k;
            if (e.target.value === "") delete s.esleme[alan]; else s.esleme[alan] = Number(e.target.value);
            hesapla(s); ciz();
          } }, secenekler(s.esleme[alan]))))) : null,
      ozetMetni(s));
  }

  function ciz() {
    liste.replaceChildren(...sayfalar.map(kart));
    // Hata kutusu kalıcıdır: yeni hata eklenince yalnız o okunur, her çizimde baştan duyurulmaz.
    for (const m of hatalar.slice(hataKutu.childElementCount)) hataKutu.append(h("p", { class: "hata" }, m));
    taniKutu.hidden = !tani.length; taniAlan.value = tani.length ? taniMetni() : ""; taniDurum.textContent = "";
    if (hatalar.length) taniKutu.open = true; // okunamayan dosya varsa metin açık gelsin
    const hazir = sayfalar.filter((s) => s.sonuc && s.sonuc.kayitlar.length);
    const eksikVar = sayfalar.some((s) => s.tur !== "yok" && s.eksik.length);
    alDugme.disabled = !hazir.length || eksikVar;
    alNeden.textContent = !sayfalar.length ? "Önce dosya seçin."
      : eksikVar ? "Eksik sütunları eşleştirin ya da o sayfayı “Bu sayfayı kullanma” yapın."
      : !hazir.length ? "Seçilen sayfalarda alınacak satır yok." : "";
    if (odakK) {
      const k = odakK; odakK = null;
      setTimeout(() => { const y = liste.querySelector(`select[data-k="${k}"]`); (y?.closest(".secim")?.querySelector(".secim-dugme") || y)?.focus(); }, 0);
    }
  }

  function bitir() {
    alDugme.disabled = true; alDugme.textContent = "İçeri alınıyor…"; // çift tıklamada iki kez alınmasın
    const girisler = sayfalar.filter((s) => s.sonuc && s.sonuc.kayitlar.length).map((s) => ({
      tur: s.tur, kayitlar: s.sonuc.kayitlar, dosya: s.dosya,
      anahtar: `${s.tur}:${imza(s.baslik.basliklar)}`, esleme: s.esleme,
    }));
    // Alma başarısız olur da ekran açık kalırsa düğme yeniden kullanılabilsin.
    Promise.resolve().then(() => tamam(girisler)).finally(() => { if (alDugme.isConnected) { alDugme.textContent = "Dosyaları içeri al"; ciz(); } });
  }

  const secici = h("input", { type: "file", multiple: true, accept: ".xlsx,.xls,.csv,.txt,.prnx", class: "gorunmez-giris",
    onchange: (e) => { dosyalariAl([...e.target.files]); e.target.value = ""; } });
  const alan = h("label", { class: "yuk-alan",
    ondragover: (e) => { e.preventDefault(); alan.classList.add("ustunde"); },
    ondragleave: () => alan.classList.remove("ustunde"),
    ondrop: (e) => { e.preventDefault(); alan.classList.remove("ustunde"); dosyalariAl([...e.dataTransfer.files]); },
  }, secici, h("strong", {}, "Dosyaları buraya bırakın ya da seçmek için tıklayın"),
    h("span", {}, "Eczane yazılımınızdan aldığınız Excel (.xls, .xlsx), CSV ya da rapor önizleme (.prnx) dosyaları: stok listesi, satışlar, siparişler. Birden çok dosya seçebilirsiniz."));

  const dugumler = [
    h("div", { class: "panel-ust" }, h("div", {}, h("h2", { role: "heading", "aria-level": "1" }, "Veri yükle"),
      h("p", {}, "Dosyalar bu bilgisayarda okunur ve burada saklanır; internete gönderilmez. Yüklediğiniz her tür (stok, satış, sipariş, miad listesi) öncekinin yerini alır; yüklemedikleriniz olduğu gibi kalır."))),
    h("div", { class: "yuk-yardim" },
      h("h3", { role: "heading", "aria-level": "2" }, "Dosyayı nereden alırım?"),
      h("ol", {},
        h("li", {}, "Eczane yazılımınızda stok listesini açın ve Excel'e aktarın (çoğu yazılımda “Excel'e aktar” ya da “Dışa aktar” düğmesi vardır)."),
        h("li", {}, "Varsa satış ve sipariş dökümlerini de aynı yoldan alın. Son 12 ayın satışı önerileri belirgin biçimde iyileştirir."),
        h("li", {}, "Dosyaları aşağıya bırakın. Sütunlar kendiliğinden eşleştirilir; eksik kalan olursa size sorulur.")),
      h("p", {}, h("strong", {}, "Gerekli sütunlar. "), "Stok listesi: barkod ve stok adedi (ürün adı, birim maliyet, satış fiyatı, miad ve depo varsa öneriler daha isabetli olur). " +
        "Satışlar: barkod, tarih, adet. Siparişler: barkod, sipariş tarihi, adet. " +
        "Stok listenizde miad yoksa yazılımınızın miad raporunu da bırakın (Excel ya da rapor önizleme dosyası, .prnx); barkod yoksa ürün adıyla eşleştirilir."),
      h("p", {}, "Örnek dosyalar: ",
        h("a", { href: "ornek/disa-aktarim/stok.xlsx", download: "ornek-stok.xlsx" }, "stok"), ", ",
        h("a", { href: "ornek/disa-aktarim/satislar.csv", download: "ornek-satislar.csv" }, "satışlar"), ", ",
        h("a", { href: "ornek/disa-aktarim/siparisler.xlsx", download: "ornek-siparisler.xlsx" }, "siparişler"), ".")),
    alan, hataKutu, liste, taniKutu,
    h("div", { class: "ayar-dugmeler" }, h("span", { class: "ayrac" }),
      h("button", { class: "dugme sade", type: "button", onclick: vazgec }, "Vazgeç"), alDugme, alNeden),
  ];
  return { dugumler, dosyalariAl }; // dosyalariAl: deneme ve sürükle-bırak dışı kullanım için
}

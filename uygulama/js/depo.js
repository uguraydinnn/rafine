// Yüklenen eczane verisini bu bilgisayardaki tarayıcıda saklar (IndexedDB).
// Veri bu bilgisayardan çıkmaz; tarayıcı verisi silinirse o da silinir.

const AD = "ecza";
const TABLO = "veri";

function ac() {
  return new Promise((tamam, hata) => {
    const istek = indexedDB.open(AD, 1);
    istek.onupgradeneeded = () => istek.result.createObjectStore(TABLO);
    istek.onsuccess = () => tamam(istek.result);
    istek.onerror = () => hata(istek.error);
  });
}

async function islem(kip, is) {
  const vt = await ac();
  try {
    return await new Promise((tamam, hata) => {
      const istek = is(vt.transaction(TABLO, kip).objectStore(TABLO));
      istek.onsuccess = () => tamam(istek.result);
      istek.onerror = () => hata(istek.error);
    });
  } finally {
    vt.close();
  }
}

export const depoAl = (anahtar) => islem("readonly", (t) => t.get(anahtar));
export const depoYaz = (anahtar, deger) => islem("readwrite", (t) => t.put(deger, anahtar));
export const depoSil = (anahtar) => islem("readwrite", (t) => t.delete(anahtar));

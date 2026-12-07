import { getDateKey, formatGeologicalDate } from '../constants/materials.js';

const DB_NAME = 'grava_geology_v1';
const DB_VERSION = 1;
export const SEDIMENT_BIN_COUNT = 48;

let dbInstance = null;

function openDatabase() {
  if (dbInstance) return Promise.resolve(dbInstance);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('stones')) {
        db.createObjectStore('stones', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('audioBlobs')) {
        db.createObjectStore('audioBlobs', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('strata')) {
        db.createObjectStore('strata', { keyPath: 'dateKey' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => {
      dbInstance = req.result;
      resolve(dbInstance);
    };
    req.onerror = () => reject(req.error);
  });
}

function txRequest(storeName, mode, fn) {
  return openDatabase().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const result = fn(store);
        if (result && typeof result.onsuccess !== 'undefined') {
          result.onsuccess = () => resolve(result.result);
          result.onerror = () => reject(result.error);
        } else {
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        }
      })
  );
}

function getAllFromStore(storeName) {
  return txRequest(storeName, 'readonly', (store) => store.getAll());
}

function getMeta(key) {
  return txRequest('meta', 'readonly', (store) => store.get(key)).then((rec) =>
    rec ? rec.value : undefined
  );
}

function setMeta(key, value) {
  return txRequest('meta', 'readwrite', (store) => store.put({ key, value }));
}

export function createEmptySediment(dateKey = getDateKey()) {
  return {
    dateKey,
    totalGrams: 0,
    materials: {
      cinnabar: 0,
      ochre: 0,
      copper: 0,
      cobalt: 0,
      obsidian: 0,
    },
    ashGrams: 0,
    ashCount: 0,
    fossils: [],
    heightBins: new Array(SEDIMENT_BIN_COUNT).fill(0),
    isDemo: false,
    updatedAt: Date.now(),
  };
}

function buildInitialSeedStones(now) {
  return [
    {
      id: 'seed-ochre-1',
      material: 'ochre',
      text: 'Inclíname o golpéame contra otra para fusionarnos',
      grams: 54,
      radius: 29,
      seed: 104729,
      xFrac: 0.24,
      yFrac: 0.72,
      angle: 0.22,
      createdAt: now - 1000 * 60 * 95,
      crustCracked: false,
      audioId: null,
      waveform: null,
      isBreccia: false,
      components: null,
    },
    {
      id: 'seed-copper-2',
      material: 'copper',
      text: 'Mantén pulsado el fondo para moldear. Arrastra a la izq. para audio',
      grams: 68,
      radius: 32,
      seed: 224737,
      xFrac: 0.76,
      yFrac: 0.68,
      angle: -0.18,
      createdAt: now - 1000 * 60 * 60 * 30, // >24h para mostrar sutil liquen vivo
      crustCracked: false,
      audioId: null,
      waveform: null,
      isBreccia: false,
      components: null,
    },
    {
      id: 'seed-cinnabar-3',
      material: 'cinnabar',
      text: 'Mantén pulsado sobre mí para fracturarme',
      grams: 42,
      radius: 22,
      seed: 350377,
      xFrac: 0.44,
      yFrac: 0.78,
      angle: 0.45,
      createdAt: now - 1000 * 60 * 42,
      crustCracked: false,
      audioId: null,
      waveform: null,
      isBreccia: false,
      components: null,
    },
    {
      id: 'seed-obsidian-4',
      material: 'obsidian',
      text: 'Lánzame fuerte contra una pared para desahogarte',
      grams: 48,
      radius: 23.5,
      seed: 479909,
      xFrac: 0.62,
      yFrac: 0.8,
      angle: -0.52,
      createdAt: now - 1000 * 60 * 18,
      crustCracked: false,
      audioId: null,
      waveform: null,
      isBreccia: false,
      components: null,
    },
  ];
}

function buildDemoStrata(now) {
  const dayMs = 86400000;
  const d1 = new Date(now - dayMs);
  const d2 = new Date(now - dayMs * 2);
  const k1 = getDateKey(d1);
  const k2 = getDateKey(d2);

  return [
    {
      dateKey: k1,
      label: formatGeologicalDate(k1),
      totalGrams: 194,
      materials: {
        cinnabar: 52,
        ochre: 64,
        copper: 48,
        cobalt: 30,
        obsidian: 0,
      },
      ashGrams: 46,
      ashCount: 1,
      isDemo: true,
      compactedAt: d1.getTime(),
      fossils: [
        {
          id: 'demo-f-1',
          material: 'cinnabar',
          text: 'Entregar cuaderno de campo antes de medianoche',
          grams: 52,
          createdAt: d1.getTime() - 3600000 * 7,
          fracturedAt: d1.getTime() - 3600000 * 2,
          audioId: null,
          waveform: null,
        },
        {
          id: 'demo-f-2',
          material: 'ochre',
          text: 'Probar filtro de cobre sobre papel húmedo al amanecer',
          grams: 64,
          createdAt: d1.getTime() - 3600000 * 5,
          fracturedAt: d1.getTime() - 3600000,
          audioId: null,
          waveform: null,
        },
        {
          id: 'demo-f-3',
          material: 'copper',
          text: 'Revisar inventario mineral y limpiar mesa de trabajo',
          grams: 48,
          createdAt: d1.getTime() - 3600000 * 4,
          fracturedAt: d1.getTime() - 1800000,
          audioId: null,
          waveform: null,
        },
        {
          id: 'demo-f-4',
          material: 'cobalt',
          text: 'Nota acústica de taller (muestra mineral)',
          grams: 30,
          createdAt: d1.getTime() - 3600000 * 3,
          fracturedAt: d1.getTime() - 900000,
          audioId: null,
          waveform: [0.15, 0.4, 0.85, 0.6, 0.9, 0.45, 0.3, 0.72, 0.55, 0.25, 0.65, 0.35],
        },
      ],
    },
    {
      dateKey: k2,
      label: formatGeologicalDate(k2),
      totalGrams: 248,
      materials: {
        cinnabar: 38,
        ochre: 88,
        copper: 92,
        cobalt: 30,
        obsidian: 0,
      },
      ashGrams: 94,
      ashCount: 2,
      isDemo: true,
      compactedAt: d2.getTime(),
      fossils: [
        {
          id: 'demo-f-5',
          material: 'copper',
          text: 'Caminata lenta sin pantalla durante cuarenta minutos',
          grams: 92,
          createdAt: d2.getTime() - 3600000 * 8,
          fracturedAt: d2.getTime() - 3600000 * 3,
          audioId: null,
          waveform: null,
        },
        {
          id: 'demo-f-6',
          material: 'ochre',
          text: 'Hipótesis: los pliegues guardan memoria de la presión lateral',
          grams: 88,
          createdAt: d2.getTime() - 3600000 * 6,
          fracturedAt: d2.getTime() - 3600000 * 2,
          audioId: null,
          waveform: null,
        },
        {
          id: 'demo-f-7',
          material: 'cinnabar',
          text: 'Responder carta técnica pendiente desde el martes',
          grams: 38,
          createdAt: d2.getTime() - 3600000 * 4,
          fracturedAt: d2.getTime() - 1200000,
          audioId: null,
          waveform: null,
        },
      ],
    },
  ];
}

export async function initDB() {
  await openDatabase();
  const initialized = await getMeta('initialized');
  const now = Date.now();
  const todayKey = getDateKey(new Date(now));

  if (!initialized) {
    const seedStones = buildInitialSeedStones(now);
    const demoStrata = buildDemoStrata(now);
    await saveAllStones(seedStones);
    for (const st of demoStrata) {
      await txRequest('strata', 'readwrite', (store) => store.put(st));
    }
    await saveTodaySediment(createEmptySediment(todayKey));
    await setMeta('settings', { soundEnabled: true });
    await setMeta('initialized', true);
    return;
  }

  // Detectar cambio de día y compactar automáticamente si hay sedimento pendiente
  const currentSediment = await getTodaySediment();
  if (currentSediment && currentSediment.dateKey && currentSediment.dateKey !== todayKey) {
    if (
      currentSediment.totalGrams > 0 ||
      currentSediment.ashCount > 0 ||
      (currentSediment.fossils && currentSediment.fossils.length > 0)
    ) {
      await compactSedimentRecord(currentSediment);
    }
    await saveTodaySediment(createEmptySediment(todayKey));
  } else if (!currentSediment) {
    await saveTodaySediment(createEmptySediment(todayKey));
  }
}

export function getAllStones() {
  return getAllFromStore('stones');
}

export function saveStone(stone) {
  return txRequest('stones', 'readwrite', (store) => store.put(stone));
}

export function saveAllStones(stones) {
  return openDatabase().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction('stones', 'readwrite');
        const store = tx.objectStore('stones');
        store.clear();
        for (const stone of stones) {
          store.put(stone);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  );
}

export function deleteStone(id) {
  return txRequest('stones', 'readwrite', (store) => store.delete(id));
}

export function saveAudioBlob(id, blob, meta = {}) {
  return txRequest('audioBlobs', 'readwrite', (store) =>
    store.put({
      id,
      blob,
      mimeType: blob.type || meta.mimeType || 'audio/webm',
      duration: meta.duration || 0,
      waveform: meta.waveform || [],
      createdAt: Date.now(),
    })
  );
}

export function getAudioBlob(id) {
  if (!id) return Promise.resolve(null);
  return txRequest('audioBlobs', 'readonly', (store) => store.get(id));
}

export function deleteAudioBlob(id) {
  if (!id) return Promise.resolve();
  return txRequest('audioBlobs', 'readwrite', (store) => store.delete(id));
}

export async function getTodaySediment() {
  const rec = await getMeta('todaySediment');
  return rec || createEmptySediment(getDateKey());
}

export function saveTodaySediment(sediment) {
  sediment.updatedAt = Date.now();
  return setMeta('todaySediment', sediment);
}

export async function addFossilToToday(fossilsToAdd, materialMassMap, binAdditions = null) {
  const sed = await getTodaySediment();
  const todayKey = getDateKey();
  if (sed.dateKey !== todayKey) {
    if (sed.totalGrams > 0 || sed.ashCount > 0) {
      await compactSedimentRecord(sed);
    }
    Object.assign(sed, createEmptySediment(todayKey));
  }

  for (const [mat, grams] of Object.entries(materialMassMap || {})) {
    if (!grams) continue;
    sed.materials[mat] = (sed.materials[mat] || 0) + grams;
    sed.totalGrams += grams;
  }

  if (Array.isArray(fossilsToAdd)) {
    sed.fossils.unshift(...fossilsToAdd);
  } else if (fossilsToAdd) {
    sed.fossils.unshift(fossilsToAdd);
  }

  if (Array.isArray(binAdditions)) {
    for (let i = 0; i < SEDIMENT_BIN_COUNT; i++) {
      sed.heightBins[i] = Math.min(180, (sed.heightBins[i] || 0) + (binAdditions[i] || 0));
    }
  }

  await saveTodaySediment(sed);
  return sed;
}

export async function addObsidianAshToToday(grams = 40) {
  const sed = await getTodaySediment();
  const todayKey = getDateKey();
  if (sed.dateKey !== todayKey) {
    if (sed.totalGrams > 0 || sed.ashCount > 0) {
      await compactSedimentRecord(sed);
    }
    Object.assign(sed, createEmptySediment(todayKey));
  }
  sed.ashGrams = (sed.ashGrams || 0) + Math.round(grams);
  sed.ashCount = (sed.ashCount || 0) + 1;
  await saveTodaySediment(sed);
  return sed;
}

async function compactSedimentRecord(sed) {
  const existing = await txRequest('strata', 'readonly', (store) => store.get(sed.dateKey));
  let merged;
  if (existing && !existing.isDemo) {
    merged = {
      ...existing,
      totalGrams: existing.totalGrams + sed.totalGrams,
      ashGrams: (existing.ashGrams || 0) + (sed.ashGrams || 0),
      ashCount: (existing.ashCount || 0) + (sed.ashCount || 0),
      materials: { ...existing.materials },
      fossils: [...(sed.fossils || []), ...(existing.fossils || [])],
      compactedAt: Date.now(),
    };
    for (const [k, v] of Object.entries(sed.materials || {})) {
      merged.materials[k] = (merged.materials[k] || 0) + v;
    }
  } else {
    merged = {
      dateKey: sed.dateKey,
      label: formatGeologicalDate(sed.dateKey),
      totalGrams: sed.totalGrams,
      materials: { ...sed.materials },
      ashGrams: sed.ashGrams || 0,
      ashCount: sed.ashCount || 0,
      fossils: [...(sed.fossils || [])],
      isDemo: false,
      compactedAt: Date.now(),
    };
  }
  await txRequest('strata', 'readwrite', (store) => store.put(merged));
  return merged;
}

export async function compactTodayToStratum() {
  const sed = await getTodaySediment();
  if (
    sed.totalGrams === 0 &&
    sed.ashCount === 0 &&
    (!sed.fossils || sed.fossils.length === 0)
  ) {
    return null;
  }
  const compacted = await compactSedimentRecord(sed);
  const fresh = createEmptySediment(getDateKey());
  await saveTodaySediment(fresh);
  return { compacted, todaySediment: fresh };
}

export async function getAllStrata() {
  const list = await getAllFromStore('strata');
  return list.sort((a, b) => (a.dateKey < b.dateKey ? 1 : -1));
}

export async function clearDemoStrata() {
  const list = await getAllFromStore('strata');
  const demoKeys = list.filter((s) => s.isDemo).map((s) => s.dateKey);
  if (demoKeys.length === 0) return;
  await openDatabase().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction('strata', 'readwrite');
        const store = tx.objectStore('strata');
        for (const k of demoKeys) {
          store.delete(k);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  );
}

export async function getSettings() {
  const s = await getMeta('settings');
  return s || { soundEnabled: true };
}

export function saveSettings(settings) {
  return setMeta('settings', settings);
}

const DB_NAME = 'dashboard';
const DB_VERSION = 9;
const STORES = {
  rides:             { keyPath: 'id',   indexes: [['date', 'date']] },
  expenses:          { keyPath: 'id',   indexes: [['date', 'date']] },
  hizb_log:          { keyPath: 'date' },
  cards:             { keyPath: 'id',   indexes: [['dueDate', 'dueDate']] },
  goals:             { keyPath: 'id' },
  todos:             { keyPath: 'id' },
  shifts:            { keyPath: 'id',   indexes: [['startTime', 'startTime']] },
  notes:             { keyPath: 'id',   indexes: [['updatedAt', 'updatedAt']] },
  habits:            { keyPath: 'id' },
  habit_log:         { keyPath: 'id' },
  pots:              { keyPath: 'id' },
  invoices:          { keyPath: 'id',   indexes: [['date', 'date']] },
  purchase_invoices: { keyPath: 'id',   indexes: [['date', 'date']] },
  km_log:            { keyPath: 'id',   indexes: [['date', 'date']] },
  clients:           { keyPath: 'id' },
  taxi_expenses:     { keyPath: 'id' },
  agenda_events:     { keyPath: 'id',   indexes: [['date', 'date']] },
  grammar_topics:    { keyPath: 'id' },
  // Boekjaar-instellingen, btw-aangiftes, platform-afrekeningen en dag-uren/km
  // (id-prefix: fy- / btw- / stmt- / day-) — zie js/ledger.js
  books:             { keyPath: 'id' },
  // Verwijder-markeringen zodat een verwijderd item niet via sync terugkomt
  deletions:         { keyPath: 'id' },
};

// Eén bron van waarheid voor alle store-namen (sync, backup, export).
// Nieuwe store? Alleen hierboven in STORES toevoegen — deze lijst volgt mee.
export const STORE_NAMES = Object.keys(STORES);

let _dbPromise = null;

export function openDB() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      for (const [name, cfg] of Object.entries(STORES)) {
        if (!db.objectStoreNames.contains(name)) {
          const store = db.createObjectStore(name, { keyPath: cfg.keyPath });
          (cfg.indexes || []).forEach(([idx, key]) => store.createIndex(idx, key));
        }
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Andere tab wil upgraden → verbinding loslaten, anders blijft die hangen
      db.onversionchange = () => { db.close(); _dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { _dbPromise = null; reject(req.error); };
  });
  return _dbPromise;
}

async function tx(store, mode = 'readonly') {
  const db = await openDB();
  return db.transaction(store, mode).objectStore(store);
}
function p(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const _onWriteCbs = [];
let _onStorageError = null;
export function onWrite(cb) { _onWriteCbs.push(cb); }
export function onStorageError(cb) { _onStorageError = cb; }
function fireWrite() { _onWriteCbs.forEach(cb => cb()); }

function injectUpdatedAt(value) {
  // Object-spread om mutatie van caller-object te vermijden
  return { ...value, _updatedAt: Date.now() };
}

export async function put(store, value) {
  const v = injectUpdatedAt(value);
  try {
    const res = await p((await tx(store, 'readwrite')).put(v));
    fireWrite();
    return res;
  } catch (e) {
    if (e.name === 'QuotaExceededError' && _onStorageError) _onStorageError();
    throw e;
  }
}
// Schrijven zónder nieuwe tijdstempel: alleen voor sync-merge, zodat de
// oorspronkelijke _updatedAt (en dus "nieuwste wint") bewaard blijft.
export async function putRaw(store, value) {
  const res = await p((await tx(store, 'readwrite')).put(value));
  fireWrite();
  return res;
}
export async function add(store, value) {
  const v = injectUpdatedAt(value);
  try {
    const res = await p((await tx(store, 'readwrite')).add(v));
    fireWrite();
    return res;
  } catch (e) {
    if (e.name === 'QuotaExceededError' && _onStorageError) _onStorageError();
    throw e;
  }
}
export async function get(store, key)   { return p((await tx(store)).get(key)); }
export async function del(store, key) {
  // Item + verwijder-markering in één transactie
  const db = await openDB();
  await new Promise((resolve, reject) => {
    const t = db.transaction([store, 'deletions'], 'readwrite');
    t.objectStore(store).delete(key);
    const ts = Date.now();
    t.objectStore('deletions').put({ id: `${store}:${key}`, ts, _updatedAt: ts });
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
  fireWrite();
}
// Verwijderen zonder markering (alleen voor sync-merge)
export async function delRaw(store, key) {
  return p((await tx(store, 'readwrite')).delete(key));
}
export async function all(store)        { return p((await tx(store)).getAll()); }
export async function clear(store)      {
  const res = await p((await tx(store, 'readwrite')).clear());
  fireWrite();
  return res;
}

// Tiny IndexedDB wrapper. Everything the app knows lives on this device.
// Stores:
//   songs    - song metadata + stage notes (banner, drawings, text boxes)
//   pdfs     - original PDF bytes, one record per song ({ id, data: ArrayBuffer })
//   setlists - { id, name, songIds: [] }
//   kv       - small settings ({ key, value })
import { noteChange } from './backupstate.js';

const DB_NAME = 'muz-page-turner';
const DB_VERSION = 1;
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of ['songs', 'pdfs', 'setlists']) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    const r = fn(s);
    if (r) r.onsuccess = () => { result = r.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Storage transaction aborted'));
  }));
}

export const db = {
  getAll: store => tx(store, 'readonly', s => s.getAll()),
  get: (store, id) => tx(store, 'readonly', s => s.get(id)),
  put: (store, obj) => tx(store, 'readwrite', s => s.put(obj)).then(r => { noteChange(store, obj && obj.id); return r; }),
  del: (store, id) => tx(store, 'readwrite', s => s.delete(id)).then(r => { noteChange(store, id); return r; }),
  clear: store => tx(store, 'readwrite', s => s.clear()),
  // Empties these stores and refills them as one step. If anything fails (a bad record, no space,
  // the app is closed part way), the browser puts everything back as it was.
  replaceAll: (stores, fill) => open().then(d => new Promise((resolve, reject) => {
    const t = d.transaction(stores, 'readwrite');
    let failed = null;
    t.oncomplete = () => resolve();
    t.onabort = () => reject(failed || t.error || new Error('Storage transaction aborted'));
    try {
      for (const s of stores) t.objectStore(s).clear();
      fill((store, obj) => t.objectStore(store).put(obj));   // must not wait for anything
    } catch (e) { failed = e; t.abort(); }
  })),
  async getKV(key, fallback) {
    const r = await tx('kv', 'readonly', s => s.get(key));
    return r ? r.value : fallback;
  },
  setKV: (key, value) => tx('kv', 'readwrite', s => s.put({ key, value })),
};

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

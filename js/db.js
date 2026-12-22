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
  const p = dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of ['songs', 'pdfs', 'setlists']) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
    };
    req.onsuccess = () => {
      const d = req.result;
      d.onclose = () => forget(p);                                    // the browser closed it by itself
      d.onversionchange = () => { d.close(); forget(p); };
      resolve(d);
    };
    req.onerror = () => reject(req.error);
  });
  p.catch(() => forget(p));   // a failed open is tried again next time
  return p;
}
function forget(p) { if (dbPromise === p) dbPromise = null; }

// iPadOS can drop the connection while the app is in the background, and everything after that fails
// until the app is restarted. Connect again and do the same step once more (v1.69.0). Each step is one
// transaction, so a step that failed left nothing behind.
const LOST = e => !!e && (['InvalidStateError', 'UnknownError', 'AbortError', 'TransactionInactiveError'].includes(e.name) || /connection|clos(ed|ing)|aborted/i.test(e.message || ''));
async function reconnecting(step) {
  try { return await step(await open()); }
  catch (e) {
    if (!LOST(e)) throw e;
    console.warn('storage connection lost, trying again', e);
    const old = dbPromise; dbPromise = null;
    if (old) old.then(d => d.close()).catch(() => {});
    return step(await open());
  }
}

function tx(store, mode, fn) {
  return reconnecting(db => new Promise((resolve, reject) => {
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

// A save that fails must never go unnoticed: app.js shows “Not saved” (v1.69.0). The error still goes to the caller.
const loud = job => job.catch(e => { document.dispatchEvent(new CustomEvent('save-failed', { detail: e })); throw e; });
export const whyNotSaved = e => e && e.name === 'QuotaExceededError' ? 'This device is out of storage space.' : `The device’s storage gave an error${e && e.message ? ` (${e.message})` : ''}.`;

export const db = {
  getAll: store => tx(store, 'readonly', s => s.getAll()),
  get: (store, id) => tx(store, 'readonly', s => s.get(id)),
  put: (store, obj) => loud(tx(store, 'readwrite', s => s.put(obj))).then(r => { noteChange(store, obj && obj.id); return r; }),
  del: (store, id) => loud(tx(store, 'readwrite', s => s.delete(id))).then(r => { noteChange(store, id); return r; }),
  clear: store => tx(store, 'readwrite', s => s.clear()),
  // Several saves as one step: all of them happen, or none do, even if the app is closed part way.
  // steps: [store, record] to save, [store, null, id] to delete.
  batch: steps => loud(reconnecting(d => new Promise((resolve, reject) => {
    const t = d.transaction([...new Set(steps.map(x => x[0]))], 'readwrite');
    let failed = null;
    t.oncomplete = () => resolve();
    t.onabort = () => reject(failed || t.error || new Error('Storage transaction aborted'));
    try { for (const [store, obj, id] of steps) obj ? t.objectStore(store).put(obj) : t.objectStore(store).delete(id); }
    catch (e) { failed = e; t.abort(); }
  }))).then(() => { for (const [store, obj, id] of steps) noteChange(store, obj ? obj.id : id); }),
  // Empties these stores and refills them as one step. If anything fails (a bad record, no space,
  // the app is closed part way), the browser puts everything back as it was.
  replaceAll: (stores, fill) => reconnecting(d => new Promise((resolve, reject) => {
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

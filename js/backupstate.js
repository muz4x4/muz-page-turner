// How out of date the Drive backup is, shown as a traffic light on the backup button (Muz):
//  green  = nothing changed since the last backup
//  yellow = some changes since then
//  red    = back up soon: never backed up, lots of changes, new songs, or changes older than a week
// Every save to songs, PDFs, sets or gigs is noted (once per item) until the next backup.
const KEY = 'mpt.unsaved', LAST = 'mpt.lastBackup';
const DAY = 86400000;
export const RED_ITEMS = 15, RED_PDFS = 3, RED_DAYS = 7;

const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const write = u => { localStorage.setItem(KEY, JSON.stringify(u)); ping(); };
let t = 0;
const ping = () => { clearTimeout(t); t = setTimeout(() => document.dispatchEvent(new Event('backup-state')), 150); };
let paused = false;
export function pauseTracking(on) { paused = on; }   // while a restore rewrites everything

export function noteChange(store, id) {
  if (paused || !['songs', 'pdfs', 'setlists'].includes(store)) return;
  const u = read() || { ids: {}, pdfs: 0, since: 0 };
  if (store === 'pdfs') u.pdfs = (u.pdfs || 0) + 1;
  else u.ids[store + ':' + id] = 1;
  if (!u.since) u.since = Date.now();
  write(u);
}
export function markBackedUp() {
  localStorage.setItem(LAST, new Date().toISOString());
  write({ ids: {}, pdfs: 0, since: 0 });
}
// After a restore everything matches that backup again.
export function clearChanges() { write({ ids: {}, pdfs: 0, since: 0 }); }
// First run of this feature: count what was saved after the last backup.
export function seedFrom(records) {
  if (localStorage.getItem(KEY + '.seeded')) return;
  localStorage.setItem(KEY + '.seeded', '1');
  const last = Date.parse(localStorage.getItem(LAST) || '') || 0;
  const u = read() || { ids: {}, pdfs: 0, since: 0 };
  if (last) for (const [store, r] of records) {
    const at = r.updatedAt || r.createdAt || 0;
    if (at > last) { u.ids[store + ':' + r.id] = 1; u.since = Math.min(u.since || at, at); }
  }
  write(u);
}
export function backupLevel(songCount = 0, now = Date.now()) {
  const u = read() || { ids: {}, pdfs: 0, since: 0 };
  const last = Date.parse(localStorage.getItem(LAST) || '') || 0;
  const items = Object.keys(u.ids || {}).length, pdfs = u.pdfs || 0;
  const days = u.since ? (now - u.since) / DAY : 0;
  let level = 'green';
  if (!last) level = songCount ? 'red' : 'green';
  else if (items || pdfs) level = (items >= RED_ITEMS || pdfs >= RED_PDFS || days >= RED_DAYS) ? 'red' : 'yellow';
  const ago = ms => { const d = Math.floor(ms / DAY); if (d >= 1) return d + (d === 1 ? ' day' : ' days') + ' ago'; const h = Math.floor(ms / 3600000); return h >= 1 ? h + (h === 1 ? ' hour' : ' hours') + ' ago' : 'just now'; };
  const changes = items + (pdfs ? ` change${items === 1 ? '' : 's'}, ${pdfs} new or replaced PDF${pdfs === 1 ? '' : 's'}` : ` change${items === 1 ? '' : 's'}`);
  const text = !last ? (songCount ? 'Never backed up. Back up now.' : 'No backup yet.')
    : level === 'green' ? `Backed up ${ago(now - last)}. No changes since.`
    : `Last backup ${ago(now - last)}. ${changes} since.` + (level === 'red' ? ' Back up soon.' : '');
  return { level, items, pdfs, last, text };
}

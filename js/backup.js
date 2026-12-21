import { pauseTracking } from './backupstate.js';
// One backup file holds everything: songs, original PDFs, stage notes, setlists, pedal keys.
import { db } from './db.js';
import { getKeymap, setKeymap } from './pedal.js';

export function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

export async function makeBackup() {
  const songs = await db.getAll('songs');
  const setlists = await db.getAll('setlists');
  const out = { app: 'muz-page-turner', format: 1, exportedAt: new Date().toISOString(), keymap: getKeymap(), setlists, songs: [] };
  for (const s of songs) {
    const rec = await db.get('pdfs', s.id);
    const orig = s.std && s.std.on ? await db.get('pdfs', s.id + '~orig') : null;   // standard sheet songs keep their original
    out.songs.push({ ...s, pdf: rec ? toBase64(rec.data) : null, ...(orig ? { pdfOrig: toBase64(orig.data) } : {}) });
  }
  return JSON.stringify(out);
}

// Replaces everything on this device with the backup's contents.
export async function restoreBackup(text) {
  pauseTracking(true);
  try { return await restoreBackupInner(text); } finally { pauseTracking(false); }
}
// Reads through the whole file before anything on the device is touched. Returns what is wrong, or ''.
function checkBackup(data) {
  for (const s of data.songs) {
    if (!s || typeof s !== 'object' || !s.id) return 'a song can’t be read';
    for (const p of [s.pdf, s.pdfOrig]) {
      if (p == null || p === '') continue;
      try { if (typeof p !== 'string') throw 0; fromBase64(p); } catch { return `the PDF of “${s.name || 'a song'}” can’t be read`; }
    }
  }
  if (data.setlists != null && !Array.isArray(data.setlists)) return 'the setlists can’t be read';
  for (const sl of data.setlists || []) {
    if (!sl || typeof sl !== 'object' || !sl.id) return 'a set or gig can’t be read';
    if (sl.songIds != null && !Array.isArray(sl.songIds)) return `the set “${sl.name || ''}” can’t be read`;
  }
  return '';
}

async function restoreBackupInner(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('That file is not a Muz Page Turner backup'); }
  if (!data || data.app !== 'muz-page-turner' || !Array.isArray(data.songs)) throw new Error('That file is not a Muz Page Turner backup');
  if (data.share) throw new Error('That is a band share file. Use Setlists › “Import set or gig…” instead (it keeps your own songs).');
  const damaged = checkBackup(data);
  if (damaged) throw new Error(`This backup file is damaged (${damaged}). Nothing on this device has been changed. Try another backup.`);
  try {
    await db.replaceAll(['songs', 'pdfs', 'setlists'], put => {
      for (const s of data.songs) {
        const { pdf, pdfOrig, ...meta } = s;
        if (pdf) put('pdfs', { id: meta.id, data: fromBase64(pdf) });
        if (pdfOrig) put('pdfs', { id: meta.id + '~orig', data: fromBase64(pdfOrig) });
        put('songs', meta);
      }
      for (const sl of data.setlists || []) put('setlists', sl.kind === 'gig' || sl.songIds ? sl : { ...sl, songIds: [] });
    });
  } catch (e) {
    console.error('Restore', e);
    const full = e && e.name === 'QuotaExceededError';
    throw new Error((full ? 'There isn’t enough space on this device for this backup.' : 'The backup could not be loaded.') + ' Nothing on this device has been changed.');
  }
  if (data.keymap && Array.isArray(data.keymap.next) && Array.isArray(data.keymap.back)) setKeymap(data.keymap);
  const sets = data.setlists || [];
  return { songs: data.songs.filter(s => s.kind !== 'runsheet').length, runsheet: data.songs.some(s => s.kind === 'runsheet'), setlists: sets.filter(x => x.kind !== 'gig').length, gigs: sets.filter(x => x.kind === 'gig').length };
}

// ---------- Share with band ----------
// A share file holds only the ticked gigs, their sets, the songs in them and their Run Sheets.
const isVideo = s => !s.pageCount;
export async function shareInfo(gigIds, { includeVideo = false } = {}) {
  const songs = await db.getAll('songs'), recs = await db.getAll('setlists');
  const byId = new Map(songs.map(s => [s.id, s]));
  const gigs = recs.filter(r => r.kind === 'gig' && gigIds.includes(r.id));
  const sets = recs.filter(r => r.kind !== 'gig' && gigIds.includes(r.gigId));
  const songIds = new Set();
  for (const sl of sets) for (const id of sl.songIds || []) { const s = byId.get(id); if (s && (includeVideo || !isVideo(s))) songIds.add(id); }
  return { songs, byId, gigs, sets, songIds };
}

export async function makeShare(gigIds, { includeVideo = false, drawings = true } = {}) {
  const { byId, gigs, sets, songIds } = await shareInfo(gigIds, { includeVideo });
  const out = { app: 'muz-page-turner', format: 1, share: true, drawings, exportedAt: new Date().toISOString(), setlists: [], songs: [] };
  for (const g of gigs) out.setlists.push({ ...g });
  for (const sl of sets) out.setlists.push({ ...sl, songIds: (sl.songIds || []).filter(id => songIds.has(id)) });
  const rsIds = gigs.map(g => g.runsheetId).filter(id => id && byId.has(id));
  for (const id of [...songIds, ...rsIds]) {
    const s = { ...byId.get(id) };
    if (!drawings) delete s.ann;
    delete s.ytPos;
    const rec = await db.get('pdfs', id);
    const orig = s.std && s.std.on ? await db.get('pdfs', id + '~orig') : null;
    out.songs.push({ ...s, pdf: rec ? toBase64(rec.data) : null, ...(orig ? { pdfOrig: toBase64(orig.data) } : {}) });
  }
  return { json: JSON.stringify(out), gigs: gigs.length, sets: sets.length, songs: songIds.size };
}

// Adds or updates what is in a share file. Nothing of the person's own is removed, except
// sets that came from an earlier share of the same gig and are no longer in it.
export function readShare(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('That file is not a Muz Page Turner file'); }
  if (!data || data.app !== 'muz-page-turner' || !Array.isArray(data.songs)) throw new Error('That file is not a Muz Page Turner file');
  if (!data.share) throw new Error('That is a full backup, not a band share file. Use “Restore from backup file” to replace everything.');
  const gigs = (data.setlists || []).filter(r => r.kind === 'gig');
  return { data, gigs: gigs.map(g => g.name), songs: data.songs.filter(s => s.kind !== 'runsheet').length };
}

export async function importShare(data) {
  const mySongs = await db.getAll('songs'), myRecs = await db.getAll('setlists');
  const mine = new Map(mySongs.map(s => [s.id, s]));
  // Same source = same song: a Pints file (source.driveId) or a YouTube video (source.id)
  const srcKey = src => src && (src.driveId || src.id) ? src.type + ':' + (src.driveId || src.id) : '';
  const byDrive = new Map(mySongs.filter(s => srcKey(s.source) && s.kind !== 'runsheet').map(s => [srcKey(s.source), s]));
  const idMap = new Map();   // file song id -> id on this device
  let added = 0, updated = 0;
  for (const f of data.songs) {
    const { pdf, pdfOrig, ...meta } = f;
    let have = mine.get(meta.id);
    if (!have && meta.kind !== 'runsheet' && srcKey(meta.source)) have = byDrive.get(srcKey(meta.source));
    const id = have ? have.id : meta.id;
    idMap.set(meta.id, id);
    const rec = { ...(have || {}), ...meta, id };
    if (!('ann' in meta)) rec.ann = (have && have.ann) || {};   // drawings left out: keep this device's own
    if (pdf) await db.put('pdfs', { id, data: fromBase64(pdf) });
    if (pdfOrig) await db.put('pdfs', { id: id + '~orig', data: fromBase64(pdfOrig) });
    await db.put('songs', rec);
    if (meta.kind !== 'runsheet') have ? updated++ : added++;
  }
  const myGigs = myRecs.filter(r => r.kind === 'gig');
  const myBase = myGigs.find(g => g.base);
  const gigMap = new Map();
  let gigsAdded = 0, gigsUpdated = 0;
  for (const g of (data.setlists || []).filter(r => r.kind === 'gig')) {
    // Their base gig goes into this device's base gig; other gigs keep their own id.
    let target = g.base && myBase ? myBase : myGigs.find(x => x.id === g.id);
    const rsId = g.runsheetId ? idMap.get(g.runsheetId) || null : null;
    if (target) {
      if (!target.base) { target.name = g.name; target.date = g.date; target.practice = !!g.practice; }
      if (rsId) target.runsheetId = rsId;
      gigsUpdated++;
    } else {
      target = { ...g, base: false, runsheetId: rsId };
      gigsAdded++;
    }
    target.updatedAt = Date.now();
    await db.put('setlists', target);
    gigMap.set(g.id, target.id);
  }
  const incoming = (data.setlists || []).filter(r => r.kind !== 'gig');
  const keep = new Set(incoming.map(sl => sl.id));
  for (const sl of myRecs.filter(r => r.kind !== 'gig' && r.fromShare)) {
    if (!keep.has(sl.id) && [...gigMap.keys()].includes(sl.fromShare)) await db.del('setlists', sl.id);
  }
  for (const sl of incoming) {
    const gigId = gigMap.get(sl.gigId);
    if (!gigId) continue;
    await db.put('setlists', { ...sl, gigId, fromShare: sl.gigId, songIds: (sl.songIds || []).map(id => idMap.get(id) || id) });
  }
  return { added, updated, sets: incoming.length, gigsAdded, gigsUpdated };
}

// Save a file to the iPad: share sheet if available ("Save to Files"), else a download.
export async function saveFile(name, data, mime) {
  const file = new File([data], name, { type: mime });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return true;
}

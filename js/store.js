// In-memory app state, mirrored to IndexedDB.
import { db, uid } from './db.js';
import { inspectPdf, forgetDoc } from './pdfrender.js';

// Gigs: a gig (e.g. "Royal Hotel 20 Dec") holds its own sets and its own Run Sheet.
// Gigs are kept in the 'setlists' store with kind 'gig'; each set has a gigId.
// Run Sheets are kept like songs (PDF + notes) with kind 'runsheet', one per gig.
const CUR_GIG = 'mpt.gig';
export const state = {
  songs: [], gigs: [], allSetlists: [], runsheets: new Map(),
  get gig() { return this.gigs.find(g => g.id === localStorage.getItem(CUR_GIG)) || this.gigs.find(g => g.base) || this.gigs[0] || null; },
  get setlists() { const g = this.gig; return this.allSetlists.filter(sl => g && sl.gigId === g.id); },
  get runsheet() { const g = this.gig; return (g && g.runsheetId && this.runsheets.get(g.runsheetId)) || null; },
};
export const RUNSHEET_ID = 'runsheet'; // the original (pre-gigs) Run Sheet keeps this id
export function setCurrentGig(id) { localStorage.setItem(CUR_GIG, id); }

export async function loadAll() {
  const all = await db.getAll('songs');
  state.runsheets = new Map(all.filter(s => s.kind === 'runsheet').map(s => [s.id, s]));
  state.songs = all.filter(s => s.kind !== 'runsheet');
  const recs = await db.getAll('setlists');
  state.gigs = recs.filter(r => r.kind === 'gig');
  state.allSetlists = recs.filter(r => r.kind !== 'gig');
  sortSongs();
  state.allSetlists.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  // First run with gigs (or an old backup): make the base gig and move everything into it.
  let base = state.gigs.find(g => g.base);
  if (!base) {
    base = { id: uid(), kind: 'gig', name: 'Basic Set', base: true, date: '', runsheetId: state.runsheets.has(RUNSHEET_ID) ? RUNSHEET_ID : null, createdAt: 0 };
    state.gigs.unshift(base);
    await db.put('setlists', base);
  }
  for (const sl of state.allSetlists) {
    if (!sl.gigId || !state.gigs.some(g => g.id === sl.gigId)) { sl.gigId = base.id; await db.put('setlists', sl); }
  }
  sortGigs();
}

export function sortGigs() {
  state.gigs.sort((a, b) => (b.base ? 1 : 0) - (a.base ? 1 : 0) || (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
}

export async function saveGig(g) { g.updatedAt = Date.now(); await db.put('setlists', g); sortGigs(); }

// New gig copied from another: same sets (new copies) and a copy of its Run Sheet with its notes.
export async function duplicateGig(from, name, date) {
  const g = { id: uid(), kind: 'gig', name, date: date || '', base: false, runsheetId: null, createdAt: Date.now() };
  for (const sl of state.allSetlists.filter(x => x.gigId === from.id)) {
    const c = { ...structuredClone(sl), id: uid(), gigId: g.id, createdAt: Date.now() + state.allSetlists.length };
    state.allSetlists.push(c);
    await db.put('setlists', c);
  }
  const rs = from.runsheetId && state.runsheets.get(from.runsheetId);
  if (rs) {
    const pdf = await db.get('pdfs', rs.id);
    if (pdf) {
      const copy = { ...structuredClone(rs), id: 'runsheet-' + uid() };
      await db.put('pdfs', { id: copy.id, data: pdf.data });
      await db.put('songs', copy);
      state.runsheets.set(copy.id, copy);
      g.runsheetId = copy.id;
    }
  }
  state.gigs.push(g);
  await db.put('setlists', g);
  sortGigs();
  return g;
}

export async function deleteGig(g) {
  if (g.base) throw new Error('The base gig can’t be deleted');
  for (const sl of state.allSetlists.filter(x => x.gigId === g.id)) await db.del('setlists', sl.id);
  state.allSetlists = state.allSetlists.filter(x => x.gigId !== g.id);
  if (g.runsheetId) await dropRunSheet(g.runsheetId);
  await db.del('setlists', g.id);
  state.gigs = state.gigs.filter(x => x.id !== g.id);
}

export function sortSongs() {
  state.songs.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
}

export const songById = id => state.songs.find(s => s.id === id);

export async function saveSong(song) {
  song.updatedAt = Date.now();
  await db.put('songs', song);
}

export function cleanName(fileName) {
  return fileName.replace(/\.(pdf|docx?|odt)$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export async function addSongFromPdf(name, buf, source, extra = {}) {
  const info = await inspectPdf(buf);
  const song = {
    id: uid(), name: cleanName(name) || 'Untitled', pageCount: info.pageCount, pageSizes: info.pageSizes,
    banner: { text: '', color: '#f5a623', size: 'm', allPages: false }, ann: {},
    source: source || { type: 'file', name }, createdAt: Date.now(), updatedAt: Date.now(), ...extra,
  };
  await db.batch([['pdfs', { id: song.id, data: buf }], ['songs', song]]);
  state.songs.push(song);
  sortSongs();
  return song;
}

// A song with no PDF, only a YouTube video (for practice). pageCount 0 marks it.
export const isVideoSong = s => !!s && !s.pageCount;
// How a song shows in lists: “Song name - Artist”.
export const fullName = s => s ? (s.artist ? `${s.name} - ${s.artist}` : s.name) : '';
export async function addYouTubeSong(name, videoId) {
  const song = {
    id: uid(), name: (name || '').trim() || 'YouTube video', pageCount: 0, pageSizes: [], youtube: videoId,
    banner: { text: '', color: '#f5a623', size: 'm', allPages: false }, ann: {},
    source: { type: 'youtube', id: videoId }, createdAt: Date.now(), updatedAt: Date.now(),
  };
  await db.put('songs', song);
  state.songs.push(song);
  sortSongs();
  return song;
}

// An empty gig (no sets, no Run Sheet), e.g. for practice.
export async function newEmptyGig(name, date, practice) {
  const g = { id: uid(), kind: 'gig', name, date: date || '', base: false, practice: !!practice, runsheetId: null, createdAt: Date.now() };
  state.gigs.push(g);
  await db.put('setlists', g);
  sortGigs();
  return g;
}

export async function newSetlistWith(name, songIds) {
  const sl = await newSetlist(name);
  sl.songIds = [...songIds];
  await saveSetlist(sl);
  return sl;
}

export async function deleteSong(id) {
  forgetDoc(id);
  await db.del('songs', id);
  await db.del('pdfs', id);
  await db.del('pdfs', id + '~orig');   // a kept original (standard sheet songs)
  state.songs = state.songs.filter(s => s.id !== id);
  for (const sl of state.allSetlists) {
    if (sl.songIds.includes(id)) { sl.songIds = sl.songIds.filter(x => x !== id); await db.put('setlists', sl); }
  }
}

export async function saveSetlist(sl) {
  sl.updatedAt = Date.now();
  await db.put('setlists', sl);
}

// Copy or move a set to another gig. A copy is independent. Clashing names get " (2)", " (3)"…
export async function sendSetlistTo(sl, gigId, move) {
  const taken = new Set(state.allSetlists.filter(x => x.gigId === gigId && !(move && x.id === sl.id)).map(x => x.name.toLowerCase()));
  let name = sl.name, n = 2;
  while (taken.has(name.toLowerCase())) name = `${sl.name} (${n++})`;
  if (move) { sl.gigId = gigId; sl.name = name; delete sl.fromShare; await saveSetlist(sl); return sl; }
  const copy = { id: uid(), name, songIds: [...sl.songIds], gigId, createdAt: Date.now(), updatedAt: Date.now() };
  state.allSetlists.push(copy);
  await db.put('setlists', copy);
  return copy;
}
// Append one set's songs to another (skipping songs already there). Returns an undo function.
export async function mergeSetlists(from, into, removeFrom) {
  const before = { into: [...into.songIds], from: { ...from, songIds: [...from.songIds] } };
  const add = from.songIds.filter(id => !into.songIds.includes(id));
  into.songIds.push(...add);
  await saveSetlist(into);
  if (removeFrom) await deleteSetlist(from.id);
  const undo = async () => {
    into.songIds = before.into; await saveSetlist(into);
    if (removeFrom) { state.allSetlists.push(before.from); await db.put('setlists', before.from); }
    state.allSetlists.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  };
  return { added: add.length, skipped: from.songIds.length - add.length, undo };
}
export async function newSetlist(name) {
  const sl = { id: uid(), name, songIds: [], gigId: state.gig.id, createdAt: Date.now(), updatedAt: Date.now() };
  state.allSetlists.push(sl);
  await db.put('setlists', sl);
  return sl;
}

export async function deleteSetlist(id) {
  state.allSetlists = state.allSetlists.filter(s => s.id !== id);
  await db.del('setlists', id);
}

// Set (or replace) the current gig's Run Sheet. Notes from its old Run Sheet are dropped.
export async function setRunSheet(name, buf, source) {
  const info = await inspectPdf(buf);
  const g = state.gig;
  const id = g.runsheetId || 'runsheet-' + uid();
  forgetDoc(id);
  const rs = {
    id, kind: 'runsheet', name: cleanName(name) || 'Run Sheet', pageCount: info.pageCount, pageSizes: info.pageSizes,
    banner: { text: '', color: '#f5a623', size: 'm', allPages: false }, ann: {},
    source: source || { type: 'file', name }, createdAt: Date.now(), updatedAt: Date.now(),
  };
  await db.put('pdfs', { id, data: buf });
  await db.put('songs', rs);
  state.runsheets.set(id, rs);
  if (g.runsheetId !== id) { g.runsheetId = id; await saveGig(g); }
  return rs;
}

async function dropRunSheet(id) {
  forgetDoc(id);
  await db.del('songs', id);
  await db.del('pdfs', id);
  state.runsheets.delete(id);
}

export async function removeRunSheet() {
  const g = state.gig;
  if (!g || !g.runsheetId) return;
  await dropRunSheet(g.runsheetId);
  g.runsheetId = null;
  await saveGig(g);
}

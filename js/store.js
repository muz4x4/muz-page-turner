// In-memory app state, mirrored to IndexedDB.
import { db, uid } from './db.js';
import { inspectPdf, forgetDoc } from './pdfrender.js';

export const state = { songs: [], setlists: [], runsheet: null };

// The Run Sheet is stored like a song (PDF + notes) under a fixed id, but kept out of the library.
export const RUNSHEET_ID = 'runsheet';

export async function loadAll() {
  const all = await db.getAll('songs');
  state.runsheet = all.find(s => s.id === RUNSHEET_ID) || null;
  state.songs = all.filter(s => s.id !== RUNSHEET_ID);
  state.setlists = await db.getAll('setlists');
  sortSongs();
  state.setlists.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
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

export async function addSongFromPdf(name, buf, source) {
  const info = await inspectPdf(buf);
  const song = {
    id: uid(), name: cleanName(name) || 'Untitled', pageCount: info.pageCount, pageSizes: info.pageSizes,
    banner: { text: '', color: '#f5a623', size: 'm', allPages: false }, ann: {},
    source: source || { type: 'file', name }, createdAt: Date.now(), updatedAt: Date.now(),
  };
  await db.put('pdfs', { id: song.id, data: buf });
  await db.put('songs', song);
  state.songs.push(song);
  sortSongs();
  return song;
}

export async function deleteSong(id) {
  forgetDoc(id);
  await db.del('songs', id);
  await db.del('pdfs', id);
  state.songs = state.songs.filter(s => s.id !== id);
  for (const sl of state.setlists) {
    if (sl.songIds.includes(id)) { sl.songIds = sl.songIds.filter(x => x !== id); await db.put('setlists', sl); }
  }
}

export async function saveSetlist(sl) {
  sl.updatedAt = Date.now();
  await db.put('setlists', sl);
}

export async function newSetlist(name) {
  const sl = { id: uid(), name, songIds: [], createdAt: Date.now(), updatedAt: Date.now() };
  state.setlists.push(sl);
  await db.put('setlists', sl);
  return sl;
}

export async function deleteSetlist(id) {
  state.setlists = state.setlists.filter(s => s.id !== id);
  await db.del('setlists', id);
}

// Set (or replace) the one Run Sheet. Notes from an old Run Sheet are dropped.
export async function setRunSheet(name, buf, source) {
  const info = await inspectPdf(buf);
  forgetDoc(RUNSHEET_ID);
  const rs = {
    id: RUNSHEET_ID, kind: 'runsheet', name: cleanName(name) || 'Run Sheet', pageCount: info.pageCount, pageSizes: info.pageSizes,
    banner: { text: '', color: '#f5a623', size: 'm', allPages: false }, ann: {},
    source: source || { type: 'file', name }, createdAt: Date.now(), updatedAt: Date.now(),
  };
  await db.put('pdfs', { id: RUNSHEET_ID, data: buf });
  await db.put('songs', rs);
  state.runsheet = rs;
  return rs;
}

export async function removeRunSheet() {
  forgetDoc(RUNSHEET_ID);
  await db.del('songs', RUNSHEET_ID);
  await db.del('pdfs', RUNSHEET_ID);
  state.runsheet = null;
}

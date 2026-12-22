// “Resume” (v1.69.0): the last place in a set, so one tap on Exit, or the app closing, never loses it.
// Kept on this device only. A song played on its own doesn't touch it, so you can leave a set, look
// something up and still come back.
import { state, songById, fullName } from './store.js';

const KEY = 'mpt.resume', KEEP = 24 * 3600 * 1000;   // after a day it is last night's gig: not offered
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
export const forgetPlace = () => localStorage.removeItem(KEY);

// Called by Play on every page. at = { songs, title, setId, mode, si, pi, hi, end }
export function notePlace({ songs, title, setId, mode, si, pi, hi, end }) {
  if (songs.length < 2) return;
  const old = read(), same = old && old.setId === setId && old.title === title;
  if (end) { if (same) forgetPlace(); return; }                 // played to the end: nothing to go back to
  if (!si && !pi && !hi) return;                                // only just opened: an older place stays until a page is turned
  localStorage.setItem(KEY, JSON.stringify({ v: 1, ids: songs.map(s => s.id), id: songs[si].id, title, setId, mode, si, pi, hi, at: Date.now() }));
}

// The place to go back to, or null. A set changed since then is played as it is now, from the same song.
export function placeToResume() {
  const r = read();
  if (!r || !Array.isArray(r.ids) || !songById(r.id) || Date.now() - r.at > KEEP) return null;
  const sl = r.setId && state.allSetlists.find(x => x.id === r.setId);
  if (r.setId && !sl) return null;   // that set has been deleted
  const nearest = ids => ids.reduce((best, id, i) => id === r.id && (best < 0 || Math.abs(i - r.si) < Math.abs(best - r.si)) ? i : best, -1);
  let ids = (sl ? sl.songIds : r.ids).filter(songById);
  if (r.mode === 'yt') ids = ids.filter(id => songById(id).youtube);
  let si = nearest(ids);
  if (si < 0) { ids = r.ids.filter(songById); si = nearest(ids); }
  const song = songById(r.id);
  return { ids, si, pi: Math.min(r.pi || 0, Math.max(0, (song.pageCount || 1) - 1)), hi: r.hi || 0, mode: r.mode, setId: r.setId, title: sl ? sl.name : r.title, song, name: fullName(song) };
}

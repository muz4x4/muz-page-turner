// "Make standard sheet" (v1.45.0): turn a song's own PDF (e.g. from the band's folder) into the app's
// standard sheet, keeping the original PDF on this device so you can switch back at any time.
// The original is kept as pdfs[id + '~orig'] while the standard sheet is in use.
import { db } from './db.js';
import { forgetDoc } from './pdfrender.js';
import { rebuildSheet, songChords } from './chordpro.js';

export const ORIG = id => id + '~orig';
export const canMakeStandard = s => !!s && !!s.pageCount && !s.chordpro && !(s.std && s.std.cp) && s.kind !== 'runsheet';
export const isStandard = s => !!(s && s.std && s.std.on);
export const canUseStandard = s => !!(s && s.std && !s.std.on && s.std.cp);

const dateNow = () => 'standard sheet ' + new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });

// Switch to the standard sheet, made from cp = { text, opts } (the ChordPro text in the song's original key).
// key: the key shown when the sheet was checked, for a song whose key was not known yet.
// The kept original, the new sheet and the song are saved as one step (v1.69.0): if the app closes part
// way, the song is still the original.
export async function applyStandard(song, cp, annStd, key = null) {
  // A kept original while the song is not on its standard sheet = an older version was interrupted part way:
  // that copy is the real original, and the song's own PDF may already be the standard sheet.
  const orig = await db.get('pdfs', ORIG(song.id)) || await db.get('pdfs', song.id);
  if (!orig) throw new Error('PDF missing for this song');
  const changes = {
    std: { on: true, orig: { pageCount: song.pageCount, pageSizes: song.pageSizes, chordMap: song.chordMap, ann: song.ann || {} } },
    ann: annStd || {},   // drawings on the original belong to the original page layout
    chordpro: { v: 1, text: cp.text, opts: cp.opts || { size: 'fit', cols: 1, inline: false }, date: cp.date || dateNow(), fromPdf: true },
    chordMap: { v: 0, pages: [], count: songChords(cp.text).length },
  };
  if (key && !(song.key && song.key.orig)) changes.key = key;
  await rebuildSheet(song, changes, [['pdfs', { id: ORIG(song.id), data: orig.data }]]);
}

// Back to the original PDF. The standard sheet's text, layout and drawings are kept for switching again.
export async function useOriginal(song) {
  if (!isStandard(song)) return;
  const rec = await db.get('pdfs', ORIG(song.id));
  if (!rec) throw new Error('The original PDF is not on this device. Replace the PDF or import the song again.');
  const o = song.std.orig;
  const next = { ...song, updatedAt: Date.now(), std: { on: false, cp: song.chordpro, annStd: song.ann || {} },
    pageCount: o.pageCount, pageSizes: o.pageSizes, chordMap: o.chordMap, ann: o.ann || {} };
  delete next.chordpro;
  await db.batch([['pdfs', { id: song.id, data: rec.data }], ['pdfs', null, ORIG(song.id)], ['songs', next]]);
  forgetDoc(song.id);
  delete song.chordpro;
  Object.assign(song, next);
}

export async function useStandard(song) {
  if (!canUseStandard(song)) return;
  const { cp, annStd } = song.std;
  await applyStandard(song, cp, annStd);
}


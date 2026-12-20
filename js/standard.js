// "Make standard sheet" (v1.45.0): turn a song's own PDF (e.g. from The Pints) into the app's
// standard sheet, keeping the original PDF on this device so you can switch back at any time.
// The original is kept as pdfs[id + '~orig'] while the standard sheet is in use.
import { db } from './db.js';
import { saveSong } from './store.js';
import { forgetDoc } from './pdfrender.js';
import { rebuildSheet, songChords } from './chordpro.js';

export const ORIG = id => id + '~orig';
export const canMakeStandard = s => !!s && !!s.pageCount && !s.chordpro && !(s.std && s.std.cp) && s.kind !== 'runsheet';
export const isStandard = s => !!(s && s.std && s.std.on);
export const canUseStandard = s => !!(s && s.std && !s.std.on && s.std.cp);

const dateNow = () => 'standard sheet ' + new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });

// Switch to the standard sheet, made from cp = { text, opts } (the ChordPro text in the song's original key).
export async function applyStandard(song, cp, annStd) {
  const orig = await db.get('pdfs', song.id);
  if (!orig) throw new Error('PDF missing for this song');
  await db.put('pdfs', { id: ORIG(song.id), data: orig.data });
  song.std = { on: true, orig: { pageCount: song.pageCount, pageSizes: song.pageSizes, chordMap: song.chordMap, ann: song.ann || {} } };
  song.ann = annStd || {};   // drawings on the original belong to the original page layout
  song.chordpro = { v: 1, text: cp.text, opts: cp.opts || { size: 'fit', cols: 1, inline: false }, date: cp.date || dateNow(), fromPdf: true };
  song.chordMap = { v: 0, pages: [], count: songChords(cp.text).length };
  await rebuildSheet(song);
  await saveSong(song);
}

// Back to the original PDF. The standard sheet's text, layout and drawings are kept for switching again.
export async function useOriginal(song) {
  if (!isStandard(song)) return;
  const rec = await db.get('pdfs', ORIG(song.id));
  if (!rec) throw new Error('The original PDF is not on this device. Replace the PDF or import the song again.');
  const o = song.std.orig;
  await db.put('pdfs', { id: song.id, data: rec.data });
  await db.del('pdfs', ORIG(song.id));
  song.std = { on: false, cp: song.chordpro, annStd: song.ann || {} };
  song.pageCount = o.pageCount; song.pageSizes = o.pageSizes; song.chordMap = o.chordMap; song.ann = o.ann || {};
  delete song.chordpro;
  forgetDoc(song.id);
  await saveSong(song);
}

export async function useStandard(song) {
  if (!canUseStandard(song)) return;
  const { cp, annStd } = song.std;
  await applyStandard(song, cp, annStd);
}

// A new PDF for the song (Replace PDF): forget the standard sheet and the kept original.
export async function dropStandard(song) {
  if (!song.std && !song.chordpro) return;
  delete song.std; delete song.chordpro;
  await db.del('pdfs', ORIG(song.id));
}

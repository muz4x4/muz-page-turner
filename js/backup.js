// One backup file holds everything: songs, original PDFs, stage notes, setlists, pedal keys.
import { db } from './db.js';
import { getKeymap, setKeymap } from './pedal.js';

function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(b64) {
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
    out.songs.push({ ...s, pdf: rec ? toBase64(rec.data) : null });
  }
  return JSON.stringify(out);
}

// Replaces everything on this device with the backup's contents.
export async function restoreBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('That file is not a Muz Page Turner backup'); }
  if (!data || data.app !== 'muz-page-turner' || !Array.isArray(data.songs)) throw new Error('That file is not a Muz Page Turner backup');
  await db.clear('songs'); await db.clear('pdfs'); await db.clear('setlists');
  for (const s of data.songs) {
    const { pdf, ...meta } = s;
    if (pdf) await db.put('pdfs', { id: meta.id, data: fromBase64(pdf) });
    await db.put('songs', meta);
  }
  for (const sl of data.setlists || []) await db.put('setlists', sl);
  if (data.keymap) setKeymap(data.keymap);
  const sets = data.setlists || [];
  return { songs: data.songs.filter(s => s.kind !== 'runsheet').length, runsheet: data.songs.some(s => s.kind === 'runsheet'), setlists: sets.filter(x => x.kind !== 'gig').length, gigs: sets.filter(x => x.kind === 'gig').length };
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

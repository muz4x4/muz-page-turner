// PDF loading and rendering (PDF.js), with small caches so page turns are instant.
import * as pdfjsLib from '../vendor/pdfjs/pdf.min.mjs';
import { db } from './db.js';
import { drawAnnotations, bannerBand, hasBanner } from './annot.js';
import { drawTransposed, songShift } from './transpose.js';

const base = new URL('../vendor/pdfjs/', import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';

const DOC_OPTS = {
  cMapUrl: base + 'cmaps/',
  cMapPacked: true,
  standardFontDataUrl: base + 'standard_fonts/',
  wasmUrl: base + 'wasm/',
  iccUrl: base + 'iccs/',
  isEvalSupported: false,
  enableXfa: false,
};

const docs = new Map(); // songId -> Promise<PDFDocumentProxy>, with .uses, .gone and .replaced as below
const MAX_DOCS = 6;

export async function loadPdfBytes(songId) {
  const rec = await db.get('pdfs', songId);
  if (!rec) throw new Error('PDF missing for this song');
  return rec.data;
}

export function openDoc(songId) {
  if (docs.has(songId)) {
    const p = docs.get(songId);
    docs.delete(songId); docs.set(songId, p); // LRU bump
    return p;
  }
  const p = loadPdfBytes(songId).then(buf =>
    pdfjsLib.getDocument({ ...DOC_OPTS, data: new Uint8Array(buf.slice(0)) }).promise);
  p.catch(() => docs.delete(songId));
  docs.set(songId, p);
  while (docs.size > MAX_DOCS) {
    const [k, old] = docs.entries().next().value;
    docs.delete(k);
    retire(old);
  }
  return p;
}
// Closing a PDF cancels anything still being read or drawn from it, which left the page blank (v1.80.2).
// So a PDF in use is only closed when its last user has finished. Read and draw inside withDoc().
function retire(p) {
  p.gone = true;
  if (!p.uses) p.then(d => d.loadingTask.destroy()).catch(() => {});
}
const inUse = new Map(); // songId -> Set of the PDFs being read or drawn, including any already let go of
export async function withDoc(songId, use) {
  for (let go = 0; ; go++) {
    const p = openDoc(songId);
    p.uses = (p.uses || 0) + 1;
    if (!inUse.has(songId)) inUse.set(songId, new Set());
    inUse.get(songId).add(p);
    let out;
    try { out = await use(await p); }
    catch (e) { if (!p.replaced || go >= 2) throw e; }
    finally {
      if (!--p.uses) { const s = inUse.get(songId); s.delete(p); if (!s.size) inUse.delete(songId); }
      if (p.gone) retire(p);
    }
    if (!p.replaced || go >= 2) return out;      // replaced: the sheet was swapped meanwhile, so do it again with the new one
  }
}
// Free a PDF's memory. The song's sheet is the same: what is drawn from it stays good.
export function closeDoc(songId) {
  const p = docs.get(songId);
  docs.delete(songId);
  if (p) retire(p);
}

// The song's sheet was swapped or deleted: nothing drawn from the old one may be used again.
export function forgetDoc(songId) {
  for (const p of inUse.get(songId) || []) p.replaced = true;
  closeDoc(songId);
  forgetTops(songId + ':');
  for (const k of [...cache.keys()]) if (k.startsWith(songId + ':')) evict(k);
}

// Inspect raw bytes (on import): page count + page sizes.
export async function inspectPdf(buf) {
  const doc = await pdfjsLib.getDocument({ ...DOC_OPTS, data: new Uint8Array(buf.slice(0)) }).promise;
  const sizes = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i);
    const vp = pg.getViewport({ scale: 1 });
    sizes.push([Math.round(vp.width * 100) / 100, Math.round(vp.height * 100) / 100]);
  }
  const n = doc.numPages;
  await doc.loadingTask.destroy();
  return { pageCount: n, pageSizes: sizes };
}

export function pageSize(song, i) {
  const s = song.pageSizes && song.pageSizes[i];
  return s ? { w: s[0], h: s[1] } : { w: 595.28, h: 841.89 };
}

// How much of a page is blank above its first printing, as a fraction of the page's height.
// Only read for pages with a banner. A scan with a grey or marked edge has no blank top: 0.
const tops = new Map();   // songId:page -> fraction
let topsAge = 0;          // goes up when a sheet is replaced, so a slow reading of the old one is not kept
function forgetTops(start = '') {
  topsAge++;
  for (const k of [...tops.keys()]) if (k.startsWith(start)) tops.delete(k);
}
export const blankTop = (song, i) => tops.get(`${song.id}:${i}`) || 0;
export const bannerReady = (song, i) => !hasBanner(song, i) || tops.has(`${song.id}:${i}`);
// Wait for this before using composedSize() for a page with a banner. Never fails: a page that
// can't be read counts as having no blank top, so the banner stays above it.
const reading = new Map();
export function readyBanner(song, i) {
  if (bannerReady(song, i)) return Promise.resolve();
  const key = `${song.id}:${i}`, age = topsAge, job = `${key}:${age}`;
  if (!reading.has(job)) reading.set(job, readBlankTop(song.id, i).catch(() => readBlankTop(song.id, i)).catch(e => { console.warn('top of page', e); return 0; })
    .then(v => { reading.delete(job); if (age === topsAge) tops.set(key, v); else return readyBanner(song, i); }));
  return reading.get(job);
}
const INK = 246;   // anything darker than this (0-255) counts as printing
const readBlankTop = (songId, i) => withDoc(songId, doc => blankTopOf(doc, i));
async function blankTopOf(doc, i) {
  const page = await doc.getPage(i + 1);
  const vp1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: Math.min(600 / vp1.width, Math.sqrt(1.5e6 / (vp1.width * vp1.height))) });
  const c = document.createElement('canvas');
  c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  try {
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, canvas: c, viewport: vp, background: '#ffffff' }).promise;
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    for (let k = 0; k < d.length; k += 4) {
      if (d[k] < INK || d[k + 1] < INK || d[k + 2] < INK) return Math.max(0, Math.floor(k / 4 / c.width) - 1) / c.height;
    }
    return 0;   // nothing on the page
  } finally { c.width = 0; c.height = 0; }
}

// What Play shows: the page, with its banner over the blank top margin and as far above it as needed.
export function composedSize(song, i) {
  const p = pageSize(song, i);
  const band = bannerBand(song, i, p.w, p.h, blankTop(song, i));
  return { w: p.w, h: p.h + band, band };
}

// Rendered-canvas cache: key = songId:page:pixelWidth:annVersion
const cache = new Map();
// iPadOS has a hard limit on total canvas memory. Past it, canvases go blank and the screen
// flickers. So keep few rendered pages, and free each one's memory the moment it's dropped
// (setting its size to 0; iOS otherwise holds on to it until garbage collection).
const MAX_CACHE = 4;
const stats = { renders: 0, freed: 0 };
function evict(key) {
  const c = cache.get(key);
  cache.delete(key);
  if (c && !c.isConnected) { c.width = 0; c.height = 0; stats.freed++; }
}
export function releaseIfUncached(c) {
  for (const v of cache.values()) if (v === c) return;
  c.width = 0; c.height = 0; stats.freed++;
}
export function cacheInfo() {
  let px = 0;
  for (const c of cache.values()) px += c.width * c.height;
  return { pages: cache.size, mb: Math.round(px * 4 / 1048576), renders: stats.renders, freed: stats.freed };
}
// Drop rendered pages that aren't the given width (after a rotation they're the wrong size).
export function keepOnlyWidth(pixelWidth) {
  for (const [k, c] of [...cache.entries()]) if (Math.abs(c.width - pixelWidth) > 2) evict(k);
}
const inflight = new Map();

// Safari can still have PDF.js's own scale on when a page has just been drawn, most of all the first one after the app
// opens, though it says it has not: whatever was drawn next came out small and upside down (v1.87.0). Always draw on a page through this.
function overPage(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return ctx;
}

const MAX_PIXELS = 9_000_000; // one page canvas, well under iOS limits

export function renderPage(song, i, pixelWidth, opts = {}) {
  const withAnn = opts.annotations !== false;
  const key = `${song.id}:${i}:${Math.round(pixelWidth)}:${withAnn ? (song.updatedAt || 0) : 'plain'}:t${songShift(song)}`;
  if (cache.has(key)) {
    const c = cache.get(key);
    cache.delete(key); cache.set(key, c);
    return Promise.resolve(c);
  }
  if (inflight.has(key)) return inflight.get(key);
  const job = withDoc(song.id, async doc => {
    if (withAnn) await readyBanner(song, i);
    const page = await doc.getPage(i + 1);
    const vp1 = page.getViewport({ scale: 1 });
    let scale = pixelWidth / vp1.width;
    if (vp1.width * vp1.height * scale * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (vp1.width * vp1.height));
    const vp = page.getViewport({ scale });
    const band = withAnn ? Math.round(bannerBand(song, i, vp1.width, vp1.height, blankTop(song, i)) * scale) : 0;
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height) + band;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, canvas, viewport: vp, background: '#ffffff', transform: band ? [1, 0, 0, 1, 0, band] : undefined }).promise;
    overPage(canvas);
    drawTransposed(ctx, song, i, scale, band);
    if (withAnn) drawAnnotations(ctx, song, i, canvas.width, Math.floor(vp.height), { offsetY: band });
    return canvas;
  }).then(canvas => {
    stats.renders++;
    cache.set(key, canvas);
    while (cache.size > MAX_CACHE) evict(cache.keys().next().value);
    return canvas;
  });
  inflight.set(key, job);
  job.finally(() => inflight.delete(key)).catch(() => {});
  return job;
}

// Short of picture memory: let go of every page kept only to be quick.
export function freePages() { for (const k of [...cache.keys()]) evict(k); }
export function clearRenderCache() { forgetTops(); for (const k of [...cache.keys()]) evict(k); }

// Draw every page of PDF bytes into canvases (Paste chords preview). Not cached.
// Previews share one PDF.js worker instead of starting a new one for every redraw (v1.50.2:
// on iPad the preview could stay blank). resetPreviewWorker() starts afresh after a stall.
let pvWorker = null;
function previewWorker() {
  if (!pvWorker || pvWorker.destroyed) pvWorker = new pdfjsLib.PDFWorker({ name: 'mpt-preview' });
  return pvWorker;
}
export function resetPreviewWorker() { try { pvWorker && pvWorker.destroy(); } catch {} pvWorker = null; }

// A sheet that is not saved yet, with everything Muz has added to the song on it (v1.87.0): drawings, text boxes, beats
// and the banner, laid out as Play will show them. c = page i (from 0) of doc, already drawn. Gives back the picture to
// show; its .band is the part of its height that is above the page, for the banner.
async function withNotes(c, doc, song, i) {
  const a = song.ann && song.ann[i], banner = hasBanner(song, i);
  if (!banner && !(a && [a.strokes, a.texts, a.beats].some(l => l && l.length))) return c;
  const w = c.width, tall = c.height, band = banner ? Math.round(bannerBand(song, i, w, tall, await blankTopOf(doc, i).catch(() => 0))) : 0;
  let out = c;
  if (band) {
    out = document.createElement('canvas'); out.width = w; out.height = tall + band; out.style.width = c.style.width;
    const x = out.getContext('2d');
    if (!x) return c;                       // short of memory: the words matter most
    x.fillStyle = '#fff'; x.fillRect(0, 0, w, out.height); x.drawImage(c, 0, band);
    c.width = c.height = 0;
  }
  drawAnnotations(overPage(out), song, i, w, tall, { offsetY: band });
  out.band = band / out.height;
  return out;
}

// Give back the memory of pictures no longer on show. An iPad can only hold so much, and counts them until their size is
// 0: Edit Words kept them all, and Edit Song then came up blank (v1.90.1). Safe to call twice.
export function freeCanvases(list) { for (const c of list) if (c) { c.width = 0; c.height = 0; } }

// Draw what Muz has added to it on the pages too, when a song is given. The caller frees the pictures.
export async function previewPdf(bytes, cssWidth, song = null) {
  const doc = await pdfjsLib.getDocument({ ...DOC_OPTS, data: new Uint8Array(bytes.slice(0)), worker: previewWorker() }).promise;
  const out = [];
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  try { for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: cssWidth * dpr / vp1.width });
    const c = document.createElement('canvas');
    c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    c.style.width = cssWidth + 'px';
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('the iPad is short of memory for the picture. Close and open the app, then try again');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, canvas: c, viewport: vp, background: '#ffffff' }).promise;
    page.cleanup();
    out[i - 1] = c;                         // kept at once, so it is freed if the next step fails
    if (song) out[i - 1] = await withNotes(c, doc, song, i - 1);
  } } catch (e) { freeCanvases(out); throw e; }
  finally { doc.loadingTask.destroy().catch(() => {}); }
  return out;
}

// Check view (v1.51.0): open PDF bytes (on the preview worker), draw one page at a CSS width,
// and list its text lines with their boxes in CSS pixels, to put highlights on.
export function openBytes(bytes) {
  return pdfjsLib.getDocument({ ...DOC_OPTS, data: new Uint8Array(bytes.slice(0)), worker: previewWorker() }).promise;
}
export async function drawPage(doc, i, cssWidth, song = null) {
  const page = await doc.getPage(i);
  const vp1 = page.getViewport({ scale: 1 });
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const scale = cssWidth / vp1.width;
  const vp = page.getViewport({ scale: scale * dpr });
  const c = document.createElement('canvas');
  c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  c.style.width = cssWidth + 'px'; c.style.height = (vp1.height * scale) + 'px';
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('the iPad is short of memory for the picture');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, canvas: c, viewport: vp, background: '#ffffff' }).promise;
  const tc = await page.getTextContent();
  const lines = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const y = it.transform[5], f = Math.hypot(it.transform[2], it.transform[3]) || 10;
    let l = lines.find(L => Math.abs(L.y - y) < 1.5);
    if (!l) { l = { y, f, items: [] }; lines.push(l); }
    l.f = Math.max(l.f, f); l.items.push(it);
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.transform[4] - b.transform[4]);
    l.text = l.items.map(it => it.str).join(' ');
    const x0 = l.items[0].transform[4], last = l.items[l.items.length - 1], x1 = last.transform[4] + last.width;
    l.box = { x: x0 * scale, y: (vp1.height - l.y - l.f * 0.85) * scale, w: (x1 - x0) * scale, h: l.f * 1.15 * scale };
  }
  lines.sort((a, b) => b.y - a.y);
  page.cleanup();
  const canvas = song ? await withNotes(c, doc, song, i - 1) : c, band = canvas.band ? vp1.height * scale * canvas.band / (1 - canvas.band) : 0;
  for (const l of lines) l.box.y += band;                          // the banner's room pushes the page down
  return { canvas, lines, height: vp1.height * scale + band };
}

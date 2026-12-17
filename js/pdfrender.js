// PDF loading and rendering (PDF.js), with small caches so page turns are instant.
import * as pdfjsLib from '../vendor/pdfjs/pdf.min.mjs';
import { db } from './db.js';
import { drawAnnotations, bannerBand } from './annot.js';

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

const docs = new Map(); // songId -> Promise<PDFDocumentProxy>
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
    old.then(d => d.loadingTask.destroy()).catch(() => {});
  }
  return p;
}

export function forgetDoc(songId) {
  const p = docs.get(songId);
  docs.delete(songId);
  if (p) p.then(d => d.loadingTask.destroy()).catch(() => {});
  for (const k of [...cache.keys()]) if (k.startsWith(songId + ':')) cache.delete(k);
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

// Page plus the banner strip above it (what Play shows).
export function composedSize(song, i) {
  const p = pageSize(song, i);
  const band = bannerBand(song, i, p.w);
  return { w: p.w, h: p.h + band, band };
}

// Rendered-canvas cache: key = songId:page:pixelWidth:annVersion
const cache = new Map();
const MAX_CACHE = 10;
const inflight = new Map();

const MAX_PIXELS = 15_000_000; // stay well under iOS canvas limits

export function renderPage(song, i, pixelWidth, opts = {}) {
  const withAnn = opts.annotations !== false;
  const key = `${song.id}:${i}:${Math.round(pixelWidth)}:${withAnn ? (song.updatedAt || 0) : 'plain'}`;
  if (cache.has(key)) {
    const c = cache.get(key);
    cache.delete(key); cache.set(key, c);
    return Promise.resolve(c);
  }
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    const doc = await openDoc(song.id);
    const page = await doc.getPage(i + 1);
    const vp1 = page.getViewport({ scale: 1 });
    let scale = pixelWidth / vp1.width;
    if (vp1.width * vp1.height * scale * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (vp1.width * vp1.height));
    const vp = page.getViewport({ scale });
    const band = withAnn ? Math.round(bannerBand(song, i, vp1.width) * scale) : 0;
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height) + band;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, canvas, viewport: vp, background: '#ffffff', transform: band ? [1, 0, 0, 1, 0, band] : undefined }).promise;
    if (withAnn) drawAnnotations(ctx, song, i, canvas.width, Math.floor(vp.height), { offsetY: band });
    cache.set(key, canvas);
    while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
    return canvas;
  })();
  inflight.set(key, job);
  job.finally(() => inflight.delete(key)).catch(() => {});
  return job;
}

export function clearRenderCache() { cache.clear(); }

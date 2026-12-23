// Stage-notes layer: banner, drawings and text boxes.
// All positions are stored relative to the page (0..1) so they line up at any size.
//
// song.banner = { text, color, size: 's'|'m'|'l', allPages: bool, beats: [beat] }
// song.ann = { [pageIndex]: { strokes: [{ c, w, p: [x0,y0,x1,y1,...] }],
//                             texts:   [{ id, x, y, t, c, s, halo }],
//                             beats:   [beat] } }          // v1.81.0, see beat.js. Missing when there are none.
//   stroke w and text s are fractions of the page width.
//   An arrow (v1.79.0) is a stroke with { id, arrow: true, p: [tail x, tail y, head x, head y] }.
//   App versions before that show it as a plain line.
//   v1.88.0: a third point in p = the middle of a curved arrow (older versions draw it straight). { oval: true, round } is an ellipse (round: a circle): p is the whole outline, so older versions draw it right.

import { beatSize, drawBeat } from './beat.js';

export const BANNER_COLORS = ['#f5a623', '#4cc38a', '#6cb4ff', '#f06a6a', '#ffffff'];
export const INK_COLORS = ['#e03a3a', '#1f4fd8', '#16a34a', '#111111', '#f5a623'];
export const TEXT_SIZES = { s: 0.022, m: 0.03, l: 0.042 };
export const INK_WIDTHS = { thin: 0.0035, thick: 0.007 };
const BANNER_FONT = { s: 0.026, m: 0.034, l: 0.046 }; // of page width

export function pageAnn(song, i) {
  song.ann = song.ann || {};
  if (!song.ann[i]) song.ann[i] = { strokes: [], texts: [] };
  return song.ann[i];
}

export function hasBanner(song, i) {
  const b = song.banner;
  return !!(b && ((b.text && b.text.trim()) || (b.beats && b.beats.length)) && (b.allPages || i === 0));
}

// True if anything of Muz's own is on the sheet: a banner, a drawing, a text box or a beat.
export function hasNotes(song) {
  return hasBanner(song, 0) || Object.values(song.ann || {}).some(a => a && ((a.strokes || []).length || (a.texts || []).length || (a.beats || []).length));
}

// Shared by the screen renderer and the PDF exporter so they match.
// measure(text, fontPx) -> width in the same units as W.
export function bannerLayout(song, W, measure) {
  const b = song.banner;
  const font = (BANNER_FONT[b.size] || BANNER_FONT.m) * W;
  const marginX = 0.045 * W;
  const top = 0.014 * W;
  const padX = font * 0.6;
  const padY = font * 0.38;
  const maxTextW = W - marginX * 2 - padX * 2;
  const lines = [];
  const text = (b.text || '').trim();
  for (const para of text ? text.split(/\n/) : []) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = '';
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (line && measure(test, font) > maxTextW) { lines.push(line); line = w; }
      else line = test;
    }
    lines.push(line);
  }
  const lineH = font * 1.2;
  // Beats put on the banner (v1.81.0): beside the words where they fit, else on a row of their own. The banner grows to hold them.
  const left = marginX + padX, gap = font * 0.5, rows = [];
  if (lines.length) rows.push({ h: lines.length * lineH, used: [[left, left + Math.max(...lines.map(l => measure(l, font)))]], beats: [] });
  for (const beat of [...(b.beats || [])].sort((p, q) => p.x - q.x)) {
    const size = beatSize(beat, W), k = Math.min(1, maxTextW / size.w), w = size.w * k, bh = size.h * k;
    const x = Math.max(left, Math.min(left + maxTextW - w, beat.x * W));
    let row = rows.find(r => r.used.every(([from, to]) => x >= to + gap || x + w + gap <= from));
    if (!row) rows.push(row = { h: 0, used: [], beats: [] });
    row.h = Math.max(row.h, bh); row.used.push([x, x + w]); row.beats.push({ beat, x, w, h: bh, sp: beat.s * W * k });
  }
  let y = top + padY;
  const beats = [];
  rows.forEach((r, k) => {
    if (k) y += font * 0.3;
    r.y = y;
    for (const q of r.beats) beats.push({ ...q, y: y + (r.h - q.h) / 2 });
    y += r.h;
  });
  const textY = lines.length ? rows[0].y + (rows[0].h - lines.length * lineH) / 2 : top + padY;
  return { x: marginX, y: top, w: W - marginX * 2, h: y + padY - top, font, lineH, padX, padY, textY, lines, beats, color: b.color || BANNER_COLORS[0] };
}

export function inkOn(color) {
  // dark text on light banner colours, white text on dark ones
  const c = color.replace('#', '');
  const r = parseInt(c.slice(0, 2), 16), g = parseInt(c.slice(2, 4), 16), bl = parseInt(c.slice(4, 6), 16);
  return (r * 0.299 + g * 0.587 + bl * 0.114) > 140 ? '#111111' : '#ffffff';
}

const FONT_STACK = '-apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// The shape of an arrow in the same units as W and H, shared by the screen and the PDF exporter.
// tip, left and right are the corners of the head; the shaft runs from the tail to neck, inside the head.
// A curved one has ctrl as well, the control point of its shaft.
export function arrowShape(st, W, H) {
  const [x0, y0, x1, y1] = [st.p[0] * W, st.p[1] * H, st.p[2] * W, st.p[3] * H];
  const long = Math.hypot(x1 - x0, y1 - y0) || 1;
  let ux = (x1 - x0) / long, uy = (y1 - y0) / long;
  const len = Math.min(long * 0.75, st.w * 5.8 * W)      /* a thin line has a small head (Muz, v1.88.0) */, half = len * 0.44;
  if (st.p.length >= 6) {
    const cx = 2 * st.p[4] * W - (x0 + x1) / 2, cy = 2 * st.p[5] * H - (y0 + y1) / 2;
    // the shaft ends inside the head, and the head points the way the curve is going there
    const on = t => { const s = 1 - t; return [s * s * x0 + 2 * s * t * cx + t * t * x1, s * s * y0 + 2 * s * t * cy + t * t * y1]; };
    let lo = 0, hi = 1;
    for (let k = 0; k < 20; k++) { const t = (lo + hi) / 2, [x, y] = on(t); if (Math.hypot(x1 - x, y1 - y) > len * 0.8) lo = t; else hi = t; }
    const neck = on(lo), d = Math.hypot(x1 - neck[0], y1 - neck[1]) || 1;
    ux = (x1 - neck[0]) / d; uy = (y1 - neck[1]) / d;
    const bx = x1 - ux * len, by = y1 - uy * len;
    return { tail: [x0, y0], ctrl: [x0 + (cx - x0) * lo, y0 + (cy - y0) * lo], neck, tip: [x1, y1],
      left: [bx - uy * half, by + ux * half], right: [bx + uy * half, by - ux * half] };
  }
  const bx = x1 - ux * len, by = y1 - uy * len;
  return { tail: [x0, y0], neck: [x1 - ux * len * 0.8, y1 - uy * len * 0.8], tip: [x1, y1],
    left: [bx - uy * half, by + ux * half], right: [bx + uy * half, by - ux * half] };
}

// Points along a stroke as it is seen, for a curved arrow more than are kept in p
export function outline(st) {
  if (!st.arrow || st.p.length < 6) return st.p;
  const [x0, y0, x1, y1, mx, my] = st.p, cx = 2 * mx - (x0 + x1) / 2, cy = 2 * my - (y0 + y1) / 2, out = [];
  for (let k = 0; k <= 16; k++) { const t = k / 16, s = 1 - t; out.push(s * s * x0 + 2 * s * t * cx + t * t * x1, s * s * y0 + 2 * s * t * cy + t * t * y1); }
  return out;
}

// An ellipse in the box from one corner to the other, as a line that comes back to its start
export function ovalPoints(x0, y0, x1, y1) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2, p = [];
  for (let k = 0; k <= 48; k++) { const a = k % 48 * Math.PI / 24; p.push(+(cx + rx * Math.cos(a)).toFixed(5), +(cy + ry * Math.sin(a)).toFixed(5)); }
  return p;
}

export function drawStroke(ctx, st, W, H) {
  const p = st.p;
  if (!p || p.length < 2) return;
  if (st.arrow) {
    const a = arrowShape(st, W, H);
    ctx.strokeStyle = ctx.fillStyle = st.c;
    ctx.lineWidth = Math.max(1, st.w * W);
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(...a.tail); if (a.ctrl) ctx.quadraticCurveTo(...a.ctrl, ...a.neck); else ctx.lineTo(...a.neck); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(...a.tip); ctx.lineTo(...a.left); ctx.lineTo(...a.right); ctx.closePath(); ctx.fill();
    return;
  }
  ctx.strokeStyle = st.c;
  ctx.lineWidth = Math.max(1, st.w * W);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(p[0] * W, p[1] * H);
  if (p.length === 2) { ctx.lineTo(p[0] * W + 0.1, p[1] * H); }
  else if (p.length === 4) { ctx.lineTo(p[2] * W, p[3] * H); }
  else {
    for (let k = 2; k < p.length - 2; k += 2) {
      const mx = (p[k] + p[k + 2]) / 2, my = (p[k + 1] + p[k + 3]) / 2;
      ctx.quadraticCurveTo(p[k] * W, p[k + 1] * H, mx * W, my * H);
    }
    ctx.lineTo(p[p.length - 2] * W, p[p.length - 1] * H);
  }
  ctx.stroke();
}

export function drawBanner(ctx, song, W) {
  ctx.font = `700 ${10}px ${FONT_STACK}`;
  const L = bannerLayout(song, W, (t, f) => { ctx.font = `700 ${f}px ${FONT_STACK}`; return ctx.measureText(t).width; });
  ctx.fillStyle = L.color;
  roundRect(ctx, L.x, L.y, L.w, L.h, L.font * 0.3);
  ctx.fill();
  ctx.fillStyle = inkOn(L.color);
  ctx.font = `700 ${L.font}px ${FONT_STACK}`;
  ctx.textBaseline = 'alphabetic';
  L.lines.forEach((line, k) => {
    ctx.fillText(line, L.x + L.padX, L.textY + L.lineH * k + L.font * 0.95);
  });
  for (const q of L.beats) drawBeat(ctx, q.beat, q.x, q.y, q.sp, inkOn(L.color));
}

export function drawText(ctx, tb, W, H) {
  const size = (tb.s || TEXT_SIZES.m) * W;
  ctx.font = `700 ${size}px ${FONT_STACK}`;
  ctx.textBaseline = 'top';
  const lines = String(tb.t || '').split('\n');
  const x = tb.x * W, y = tb.y * H;
  lines.forEach((line, k) => {
    const ly = y + k * size * 1.15;
    if (tb.halo !== false) {
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = size * 0.22;
      ctx.lineJoin = 'round';
      ctx.strokeText(line, x, ly);
    }
    ctx.fillStyle = tb.c;
    ctx.fillText(line, x, ly);
  });
}

let measureCtx = null;
export function screenLayout(song, W) {
  measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
  return bannerLayout(song, W, (t, f) => { measureCtx.font = `700 ${f}px ${FONT_STACK}`; return measureCtx.measureText(t).width; });
}
// From the top of the sheet to the bottom edge of the banner, in the same units as W. 0 = no banner.
export function bannerBottom(song, i, W) {
  if (!hasBanner(song, i)) return 0;
  const L = screenLayout(song, W);
  return L.y + L.h;
}

// The banner slides down over the page's blank top margin, so the title starts right under it (v1.73.0).
// It must never cover music, drawings or text boxes, so it stops UNDER_BANNER above the first of them.
// blank = the part of the page's height above the first printing (blankTop in pdfrender.js), 0 if not known.
const UNDER_BANNER = 0.0095;   // of page width: 2 mm on A4
export function freeTop(song, i, W, H, blank) {
  let top = blank * H;
  const a = song.ann && song.ann[i];
  if (a) {
    for (const st of a.strokes || []) {
      const p = st.p ? outline(st) : [];
      for (let k = 1; k < p.length; k += 2) top = Math.min(top, p[k] * H - st.w * W / 2);
      if (st.arrow) { const s = arrowShape(st, W, H); top = Math.min(top, s.left[1], s.right[1]); }
    }
    for (const tb of a.texts || []) if (String(tb.t || '').trim()) top = Math.min(top, tb.y * H - (tb.s || TEXT_SIZES.m) * W * 0.11);   // the white outline
    for (const b of a.beats || []) top = Math.min(top, b.y * H);
  }
  return Math.max(0, top);
}
// Where the page starts, measured down from the top of the sheet. Below 0 when the blank margin is
// taller than the banner: that much of the blank margin is cut off. L = the banner's layout.
export const bandFor = (L, song, i, W, H, blank) => L.y + L.h + UNDER_BANNER * W - freeTop(song, i, W, H, blank);
export function bannerBand(song, i, W, H, blank) {
  return hasBanner(song, i) ? bandFor(screenLayout(song, W), song, i, W, H, blank) : 0;
}

// Drawings and arrows look as if they are under the printing (v1.79.0): they are multiplied into the page,
// so black words stay black on top of them, on scans too. They are first drawn together on a layer of their own,
// so lines that cross don't darken each other. The editor's drawing layer does the same in CSS (canvas.ann).
function drawUnder(ctx, strokes, W, H, offsetY) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const st of strokes) {
    if (!st.p || st.p.length < 2) continue;
    const pts = outline(st).map((n, k) => n * (k % 2 ? H : W)), pad = Math.max(1, st.w * W);
    if (st.arrow) { const a = arrowShape(st, W, H); pts.push(...a.left, ...a.right); }
    for (let k = 0; k < pts.length; k += 2) {
      x0 = Math.min(x0, pts[k] - pad); x1 = Math.max(x1, pts[k] + pad);
      y0 = Math.min(y0, pts[k + 1] - pad); y1 = Math.max(y1, pts[k + 1] + pad);
    }
  }
  // only as big as the drawings, and only the part on the sheet: iPads are short of canvas memory
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(-offsetY, Math.floor(y0));
  x1 = Math.min(ctx.canvas.width, Math.ceil(x1)); y1 = Math.min(ctx.canvas.height - offsetY, Math.ceil(y1));
  if (!(x1 > x0 && y1 > y0)) return;
  const layer = document.createElement('canvas');
  layer.width = x1 - x0; layer.height = y1 - y0;
  const lc = layer.getContext('2d');
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  if (lc) {
    lc.translate(-x0, -y0);
    for (const st of strokes) drawStroke(lc, st, W, H);
    ctx.drawImage(layer, x0, y0);
  } else for (const st of strokes) drawStroke(ctx, st, W, H);   // no memory for the layer
  ctx.restore();
  layer.width = layer.height = 0;
}

// Draw everything for one page. W,H = the PDF page area; opts.offsetY = where the page starts
// (under the banner; can be above the canvas, see bandFor). opts.layer = the editor's own see-through
// drawing layer: strokes only, as its text boxes and beats are live.
export function drawAnnotations(ctx, song, i, W, H, opts = {}) {
  ctx.save();
  if (opts.banner !== false && hasBanner(song, i)) drawBanner(ctx, song, W);
  if (opts.offsetY) ctx.translate(0, opts.offsetY);
  const a = song.ann && song.ann[i];
  if (a) {
    if (opts.layer) for (const st of a.strokes || []) drawStroke(ctx, st, W, H);
    else drawUnder(ctx, a.strokes || [], W, H, opts.offsetY || 0);
    if (!opts.layer) {
      for (const tb of a.texts || []) drawText(ctx, tb, W, H);
      for (const b of a.beats || []) drawBeat(ctx, b, b.x * W, b.y * H, b.s * W);
    }
  }
  ctx.restore();
}

export function annCount(song) {
  let strokes = 0, texts = 0, beats = ((song.banner && song.banner.beats) || []).length;
  for (const k in song.ann || {}) {
    strokes += (song.ann[k].strokes || []).length;
    texts += (song.ann[k].texts || []).length;
    beats += (song.ann[k].beats || []).length;
  }
  return { strokes, texts, beats };
}

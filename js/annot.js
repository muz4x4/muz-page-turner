// Stage-notes layer: banner, drawings and text boxes.
// All positions are stored relative to the page (0..1) so they line up at any size.
//
// song.banner = { text, color, size: 's'|'m'|'l', allPages: bool }
// song.ann = { [pageIndex]: { strokes: [{ c, w, p: [x0,y0,x1,y1,...] }],
//                             texts:   [{ id, x, y, t, c, s, halo }] } }
//   stroke w and text s are fractions of the page width.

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
  return !!(b && b.text && b.text.trim() && (b.allPages || i === 0));
}

// True if anything of Muz's own is on the sheet: a banner, a drawing or a text box.
export function hasNotes(song) {
  return hasBanner(song, 0) || Object.values(song.ann || {}).some(a => a && ((a.strokes || []).length || (a.texts || []).length));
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
  for (const para of b.text.trim().split(/\n/)) {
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
  const h = lines.length * lineH + padY * 2;
  return { x: marginX, y: top, w: W - marginX * 2, h, font, lineH, padX, padY, lines, color: b.color || BANNER_COLORS[0] };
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

export function drawStroke(ctx, st, W, H) {
  const p = st.p;
  if (!p || p.length < 2) return;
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
    ctx.fillText(line, L.x + L.padX, L.y + L.padY + L.lineH * k + L.font * 0.95);
  });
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

// The banner sits in its own strip ABOVE the page. Height of that strip, in the same units as W.
let measureCtx = null;
export function bannerBand(song, i, W) {
  if (!hasBanner(song, i)) return 0;
  measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
  const L = bannerLayout(song, W, (t, f) => { measureCtx.font = `700 ${f}px ${FONT_STACK}`; return measureCtx.measureText(t).width; });
  return L.h + L.y * 2;
}

// Draw everything for one page. W,H = the PDF page area; opts.offsetY = where the page starts
// (below the banner strip). opts.skipTexts lets the editor show live text boxes instead.
export function drawAnnotations(ctx, song, i, W, H, opts = {}) {
  ctx.save();
  if (opts.banner !== false && hasBanner(song, i)) drawBanner(ctx, song, W);
  if (opts.offsetY) ctx.translate(0, opts.offsetY);
  const a = song.ann && song.ann[i];
  if (a) {
    for (const st of a.strokes || []) drawStroke(ctx, st, W, H);
    if (!opts.skipTexts) for (const tb of a.texts || []) drawText(ctx, tb, W, H);
  }
  ctx.restore();
}

export function annCount(song) {
  let strokes = 0, texts = 0;
  for (const k in song.ann || {}) {
    strokes += (song.ann[k].strokes || []).length;
    texts += (song.ann[k].texts || []).length;
  }
  return { strokes, texts };
}

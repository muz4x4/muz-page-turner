// Beats: a few bars of rhythm on a sheet or on the banner (v1.81.0, Muz). This file holds what a beat is, how it is
// set out, and how it is drawn on a canvas and as SVG. export.js draws the same layout in the PDF; beatedit.js edits it.
//
// beat = { id, x, y, s, c, box, sig, ts: [top, bottom], grp: [2, 2, 3] | null, bars: [[note, ...], ...] }
//   x, y: its top left corner as fractions of the page. s: one staff space (the size) as a fraction of the page's width.
//   box: a white box behind it. sig: the time signature shows. grp: how notes are joined in an odd time, in units of the bottom number.
// note = { d: 'w'|'h'|'q'|'e'|'s'|'b', r, dot, tie, acc, t }
//   semibreve, minim, crotchet, quaver, semiquaver, or 'b' for a whole bar rest. r: a rest. t: the name under it.
// Kept in song.ann[page].beats, or in song.banner.beats once it is put on the banner. Older app versions ignore both.
import { GLYPHS } from '../vendor/bravura/glyphs.js';

export const BEAT_SIZES = { s: 0.0075, m: 0.0098, l: 0.013 };
export const MIN_SIZE = 0.004, MAX_SIZE = 0.03;
const LONG = { w: 4, h: 2, q: 1, e: 0.5, s: 0.25 };                      // in crotchets
const ROOM = { w: 5.6, h: 4.2, q: 3.2, e: 2.45, s: 2.15, b: 4.6 };        // width on the sheet, in staff spaces
const HEAD = 1.2, TOP = -2, STEM = 1.12, NAME = 2.15;                    // note heads, stem tops, stem x, size of the names
const EPS = 1e-6;

export const barLong = b => b.ts[0] * 4 / b.ts[1];
export const noteLong = (n, b) => (n.d === 'b' ? barLong(b) : LONG[n.d] * (n.dot ? 1.5 : 1));
export const barHas = (bar, b) => bar.reduce((a, n) => a + noteLong(n, b), 0);
// Above 0: that much is missing. Below 0: too much. In crotchets.
export const barLeft = (bar, b) => { const d = barLong(b) - barHas(bar, b); return Math.abs(d) < EPS ? 0 : d; };
export const isEmpty = b => !b || !(b.bars || []).some(x => x.length);

// Where notes are joined: each group's end, in crotchets from the start of the bar
function groupEnds(b) {
  const [top, low] = b.ts, u = 4 / low, sum = (b.grp || []).reduce((a, n) => a + n, 0);
  const g = sum === top ? b.grp : low >= 8 && top % 3 === 0 && top > 3 ? Array(top / 3).fill(3) : null;
  const out = [];
  if (g) { let at = 0; for (const n of g) out.push(at += n * u); return out; }
  if (low >= 8 && top <= 4) return [barLong(b)];
  for (let at = 1; at < barLong(b) + 1; at++) out.push(at);
  return out;
}
// The ways an odd time can be joined, most usual first. Empty when there is nothing to choose.
export function groupChoices([top, low]) {
  if (low < 8 || top < 5 || top % 3 === 0 || top > 16) return [];
  const out = [], go = (left, a) => { if (!left) out.push(a); for (const n of [2, 3]) if (left >= n) go(left - n, [...a, n]); };
  go(top, []);
  const least = Math.min(...out.map(a => a.length));
  return out.filter(a => a.length === least).slice(0, 4);
}

// Widths of Helvetica Bold, so the screen and the PDF set names out the same
const WIDE = { i: .28, l: .28, j: .28, I: .28, "'": .24, '’': .28, '.': .28, ',': .28, ' ': .28, t: .33, f: .33, r: .39, '-': .33, m: .89, M: .83, W: .94, w: .78, '&': .72, '+': .58 };
const charW = c => WIDE[c] || (/[A-Z]/.test(c) ? .7 : .58);
function nameParts(t) {   // letters are text, ♯ and ♭ are drawn (the PDF's fonts don't have them)
  const parts = []; let w = 0;
  for (const c of t) {
    const g = c === '♯' ? 'sharp' : c === '♭' ? 'flat' : null;
    const cw = g ? GLYPHS[g].w * .72 + .15 : charW(c) * NAME, last = parts[parts.length - 1];
    if (!g && last && last.t) { last.t += c; last.w += cw; } else parts.push(g ? { g, x: w, w: cw } : { t: c, x: w, w: cw });
    w += cw;
  }
  return { parts, w };
}

const num = n => +n.toFixed(3);
const glyph = (name, x, y, k = 1) => GLYPHS[name].d.map(([c, ...p]) => c + p.map((n, i) => num(n * k + (i % 2 ? y : x))).join(' ')).join('');
const rect = (x, y, w, h) => `M${num(x)} ${num(y)}L${num(x + w)} ${num(y)}L${num(x + w)} ${num(y + h)}L${num(x)} ${num(y + h)}Z`;
const digitsW = n => [...String(n)].reduce((a, c) => a + GLYPHS[c].w, 0);
const digits = (n, x, y) => [...String(n)].map(c => { const d = glyph(c, x, y); x += GLYPHS[c].w; return d; }).join('');
const REST = { b: 'restBar', w: 'restBar', h: 'restH', q: 'restQ', e: 'restE', s: 'restS' };
const HEADS = { w: 'whole', h: 'half' };

// Sets a beat out, in staff spaces from its top left corner: { w, h, path, names, notes, bars }.
// edit: room for what a short bar is missing, and always room for names and accents, so nothing jumps while editing.
export function beatLayout(b, { edit = false } = {}) {
  const all = b.bars.flat(), named = edit || all.some(n => n.t), acc = edit || all.some(n => n.acc && !n.r);
  const y0 = acc ? -3.55 : -2.35, y1 = named ? 4.55 : 2.55, ends = groupEnds(b);
  const notes = [], bars = [], names = [];
  let x = 0.9, d = '';
  if (b.sig !== false || edit) {
    const w = Math.max(digitsW(b.ts[0]), digitsW(b.ts[1]));
    d += digits(b.ts[0], x + (w - digitsW(b.ts[0])) / 2, -1.1) + digits(b.ts[1], x + (w - digitsW(b.ts[1])) / 2, 1.1);
    x += w + 1;
  }
  b.bars.forEach((bar, bi) => {
    const from = x - 0.3, row = [];
    x += 0.5;
    let at = 0;
    for (const n of bar) { const e = ends.findIndex(v => at < v - EPS); row.push({ n, at, g: e < 0 ? ends.length : e }); at += noteLong(n, b); }
    const flag = r => r && !r.n.r && (r.n.d === 'e' || r.n.d === 's'), joined = (p, q) => flag(p) && flag(q) && p.g === q.g;
    row.forEach((r, i) => {
      const n = r.n, lone = flag(r) && !joined(row[i - 1], r) && !joined(r, row[i + 1]);
      const name = n.t && !n.r ? nameParts(n.t) : null;
      const w = Math.max(ROOM[n.d] + (n.dot ? 1 : 0) + (lone ? .75 : 0), name ? name.w + .5 : 0);
      if (name && name.w > 2.2) x += (name.w - 2.2) / 4;          // a long name may start a little before its note
      const nx = r.x = x + (n.d === 'b' ? 1 : 0);
      notes.push({ b: bi, i, n, x, w });
      if (n.r) {
        d += glyph(REST[n.d], nx, 0);
        if (n.d === 'b' || n.d === 'w' || n.d === 'h') d += rect(nx - .55, -.07, 2.25, .14);   // or a minim rest and a bar rest look the same
        if (n.dot) d += glyph('dot', nx + 1.5, -.5);
      } else {
        d += glyph(HEADS[n.d] || 'black', nx, HEAD);
        if (n.dot) d += glyph('dot', nx + (n.d === 'w' ? 2.1 : 1.6), HEAD - .5);
        if (n.acc) d += glyph('accent', nx - .08, -2.35);
        if (name) for (const p of name.parts) {
          const px = nx + .59 - name.w / 2 + p.x;
          if (p.g) d += glyph(p.g, px + .08, 3.5, .72); else names.push({ t: p.t, x: px, w: p.w });
        }
      }
      x += w;
    });
    for (let i = 0; i < row.length; i++) {                         // stems, beams and flags
      const a = row[i];
      if (a.n.r || a.n.d === 'w') continue;
      let j = i;
      while (joined(row[j], row[j + 1])) j++;
      const sx = r => r.x + STEM - .06;
      for (let k = i; k <= j; k++) d += rect(sx(row[k]), TOP, .13, HEAD - TOP - .17);
      if (j > i) {
        d += rect(sx(a), TOP, sx(row[j]) - sx(a) + .13, .5);
        for (let k = i; k <= j; k++) {                             // the second beam of semiquavers
          if (row[k].n.d !== 's') continue;
          if (k < j && row[k + 1].n.d === 's') d += rect(sx(row[k]), TOP + .75, sx(row[k + 1]) - sx(row[k]) + .13, .5);
          else if (k === i || row[k - 1].n.d !== 's') d += rect(k > i ? sx(row[k]) - .9 : sx(row[k]), TOP + .75, 1.03, .5);
        }
      } else if (a.n.d === 'e' || a.n.d === 's') d += glyph(a.n.d === 'e' ? 'flag8' : 'flag16', sx(a), TOP);
      i = j;
    }
    const left = barLeft(bar, b), gap = edit && left > 0 ? Math.max(1.6, Math.min(12, left * 3)) : 0;
    bars.push({ x: from, end: x, gap, left });
    x += gap ? gap + .3 : 0;
    const last = bi === b.bars.length - 1;
    d += last && !edit ? rect(x, -2, .16, 4) + rect(x + .5, -2, .5, 4) : rect(x, -2, .16, 4);
    bars[bi].w = x - from;
    x += last ? (edit ? .16 : 1) : .7;
  });
  notes.forEach((p, k) => {                                        // ties
    const q = notes[k + 1];
    if (!p.n.tie || p.n.r || !q || q.n.r) return;
    const a = p.x + .75, z = q.x + .45, m = (a + z) / 2;
    const arc = (from, to, y) => `C${num(from + (m - from) * .667)} ${y} ${num(to + (m - to) * .667)} ${y} ${num(to)} 1.9`;
    d += `M${num(a)} 1.9${arc(a, z, 2.55)}${arc(z, a, 2.28)}Z`;
  });
  return { w: num(x + .5), h: y1 - y0, y0, path: d, names, nameY: 4.2 - y0, notes, bars };
}

// Its size on the page, in the same units as W
export function beatSize(b, W) { const L = beatLayout(b); return { w: L.w * b.s * W, h: L.h * b.s * W }; }

const FONT = '-apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif';
// x, y, sp: its corner and one staff space, in canvas pixels
export function drawBeat(ctx, b, x, y, sp, color = b.c) {
  const L = beatLayout(b);
  ctx.save();
  ctx.translate(x, y);
  if (b.box) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, L.w * sp, L.h * sp); color = b.c; }
  ctx.fillStyle = color;
  ctx.font = `700 ${NAME * sp}px ${FONT}`; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'center';
  for (const n of L.names) ctx.fillText(n.t, (n.x + n.w / 2) * sp, L.nameY * sp, n.w * 1.06 * sp);
  ctx.scale(sp, sp); ctx.translate(0, -L.y0);
  ctx.fill(new Path2D(L.path));
  ctx.restore();
}

const SVGNS = 'http://www.w3.org/2000/svg';
export function svgEl(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}
export function beatSvg(b, L = beatLayout(b), color = b.c) {
  const names = L.names.map(n => svgEl('text', { x: n.x + n.w / 2, y: L.nameY, 'text-anchor': 'middle', 'font-size': NAME, 'font-weight': 700, 'font-family': FONT }, n.t));
  return svgEl('svg', { viewBox: `0 0 ${L.w} ${L.h}`, 'aria-hidden': 'true' },
    ...(b.box ? [svgEl('rect', { width: L.w, height: L.h, fill: '#fff' })] : []),
    svgEl('g', { fill: color }, svgEl('path', { d: L.path, transform: `translate(0 ${-L.y0})` }), ...names));
}
// One sign on a button of the editor
export function signSvg(kind) {
  const stem = (x, y0 = -3.4) => rect(x + STEM - .06, y0, .13, -.17 - y0), h = d => (HEADS[d] || 'black');
  let d, box = [-.8, -3.7, 3.2, 4.4];
  if (kind === 'tie') { d = glyph('black', 0, 0) + stem(0) + glyph('black', 3.6, 0) + stem(3.6) + 'M.6 .8C2 1.9 3 1.9 4.3 .8C3 1.6 2 1.6 .6 .8Z'; box = [-.4, -3.7, 5.8, 5.4]; }
  else if (kind === 'dot') d = glyph('black', 0, 0) + stem(0) + glyph('dot', 1.6, -.3, 1.5);
  else if (kind === 'acc') { d = glyph('black', 0, 0) + stem(0, -2.8) + glyph('accent', -.05, -3.3); box = [-.8, -4.7, 3.2, 5.4]; }
  else if (kind[0] === 'r') { const r = kind[1]; d = glyph(REST[r], 0, -1.5) + (r === 'b' || r === 'h' ? rect(-.8, -1.57, 2.75, .14) : ''); }
  else d = glyph(h(kind), 0, 0) + (kind === 'w' ? '' : stem(0)) + (kind === 'e' ? glyph('flag8', 1.06, -3.4) : kind === 's' ? glyph('flag16', 1.06, -3.4) : '');
  return svgEl('svg', { viewBox: box.join(' '), class: 'bt-sign', 'aria-hidden': 'true' }, svgEl('path', { d, fill: 'currentColor' }));
}

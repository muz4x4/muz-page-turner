// Beats: a few bars of rhythm on a sheet or on the banner (v1.81.0, Muz). This file holds what a beat is, how it is
// set out, and how it is drawn on a canvas and as SVG. export.js draws the same layout in the PDF; beatedit.js edits it.
//
// beat = { id, x, y, s, c, box, sig, ts: [top, bottom], grp: [2, 2, 3] | null, bars: [[note, ...], ...] }
//   x, y: its top left corner as fractions of the page. s: one staff space (the size) as a fraction of the page's width.
//   box: a white box behind it. sig: the time signature shows. grp: how notes are joined in an odd time, in units of the bottom number.
// note = { d: 'w'|'h'|'q'|'e'|'s'|'b', r, dot, tie, acc, sta, tr, t }
//   semibreve, minim, crotchet, quaver, semiquaver, or 'b' for a whole bar rest. r: a rest. t: the name under it.
//   sta (v1.89.0): staccato, a dot under the note.
//   tie: held into the next note. tr (v1.82.0): in a triplet. Notes side by side with the same number are one triplet, three in the time of two.
// reps (v1.82.0, left out when there are none): [{ a, z, n }], bars a to z (from 0) are played n times. n 1 (v1.82.1): the signs with no number. They never overlap.
// tms (v1.85.0, left out when there are none): [{ k, ts, grp }], the time signature changes at bar k (from 0) and stays until the next change. In order of k.
// pick (v1.86.0, left out when there is none): the first bar is a pickup, this long in crotchets. Bars are counted from the one after it.
// Kept in song.ann[page].beats, or in song.banner.beats once it is put on the banner. Older app versions ignore both.
import { GLYPHS } from '../vendor/bravura/glyphs.js';

export const BEAT_SIZES = { s: 0.0075, m: 0.0098, l: 0.013 };
export const MIN_SIZE = 0.004, MAX_SIZE = 0.03;
const LONG = { w: 4, h: 2, q: 1, e: 0.5, s: 0.25 };                      // in crotchets
const ROOM = { w: 5.6, h: 4.2, q: 3.2, e: 2.45, s: 2.15, b: 4.6 };        // width on the sheet, in staff spaces
const HEAD = 1.2, TOP = -2, STEM = 1.12, NAME = 2.15;                    // note heads, stem tops, stem x, size of the names
const EPS = 1e-6;

export const barLong = b => b.ts[0] * 4 / b.ts[1];
export const written = n => LONG[n.d] * (n.dot ? 1.5 : 1);               // as it is written, triplet or not
export const noteLong = (n, b) => (n.d === 'b' ? barLong(b) : written(n) * (n.tr ? 2 / 3 : 1));
export const barHas = (bar, b) => bar.reduce((a, n) => a + noteLong(n, b), 0);
// The functions above and below take the time a bar is in, from timeAt(), in place of the beat.
// Above 0: that much is missing. Below 0: too much. In crotchets.
export const barLeft = (bar, b) => { const d = barLong(b) - barHas(bar, b); return Math.abs(d) < EPS ? 0 : d; };
export const isEmpty = b => !b || !(b.bars || []).some(x => x.length);

// ---------- triplets: always whole, so a bar's sum always comes out even ----------
const TRIPLES = [0.75, 1.5, 3];                                          // three semiquavers, quavers or crotchets
// The triplet that note i of a bar is in: { from, to } (to is not included), or null
export function tripletAt(bar, i) {
  const k = bar[i] && bar[i].tr;
  if (!k) return null;
  let from = i, to = i + 1;
  while (from && bar[from - 1].tr === k) from--;
  while (to < bar.length && bar[to].tr === k) to++;
  return { from, to };
}
export const newTriplet = bar => 1 + Math.max(0, ...bar.map(n => n.tr || 0));
// The notes from i on that make a whole triplet as they are: how many, or 0
export function canJoin(bar, i) {
  let sum = 0;
  for (let k = i; k < bar.length && bar[k].d !== 'b' && !bar[k].tr && sum < 3; k++) {
    sum += written(bar[k]);
    if (k > i && TRIPLES.some(t => Math.abs(t - sum) < EPS)) return k - i + 1;
  }
  return 0;
}
// A written length as the fewest notes or rests that make it up, longest first. Null when it can't be written.
function pieces(long) {
  const out = [];
  for (const [d, dot] of [['w'], ['h', 1], ['h'], ['q', 1], ['q'], ['e', 1], ['e'], ['s']]) {
    while (long > EPS && written({ d, dot }) < long + EPS) { out.push(dot ? { d, dot } : { d }); long -= written({ d, dot }); }
  }
  return long > EPS ? null : out;
}
// Puts note in place of note i of a triplet, and keeps the triplet whole: a longer one takes the room from the notes
// after it, a shorter one leaves a rest. False, with nothing changed, when it does not fit.
export function fitTriplet(bar, i, note) {
  const { to } = tripletAt(bar, i), tr = bar[i].tr, after = bar.slice(i + 1, to);
  if (note.d === 'b') return false;
  let need = written(note) - written(bar[i]);
  while (need > EPS && after.length) {
    const n = after.shift(), long = written(n);
    if (long <= need + EPS) { need -= long; continue; }
    const [p, ...rest] = pieces(long - need) || [];
    if (!p) return false;
    const same = { ...n, ...p }; if (!p.dot) delete same.dot;
    after.unshift(same, ...rest.map(q => ({ ...q, r: 1, tr })));
    need = 0;
  }
  if (need > EPS) return false;
  if (need < -EPS) { const rests = pieces(-need); if (!rests) return false; after.unshift(...rests.map(q => ({ ...q, r: 1, tr }))); }
  bar.splice(i, to - i, { ...note, tr }, ...after);
  return true;
}

// ---------- time signature changes: they follow their bars too ----------
export const timeAt = (b, k) => { let t = b; for (const q of b.tms || []) if (q.k <= k) t = q; return t; };      // the time bar k is in: { ts, grp }
export const barName = (b, k) => (b.pick ? (k ? 'Bar ' + k : 'Pickup') : 'Bar ' + (k + 1));
// Like barLeft, for bar k of a beat: a pickup is full when it has its own few beats
export function leftIn(b, k) {
  const bar = b.bars[k], t = timeAt(b, k), short = !k && b.pick && !bar.some(n => n.d === 'b') ? barLong(t) - b.pick : 0, d = barLeft(bar, t) - short;
  return Math.abs(d) < EPS ? 0 : d;
}
export const changeAt = (b, k) => (b.tms || []).find(q => q.k === k) || null;
// Leaves out changes to the time it is in already. One just after the last bar waits for the next bar, until done.
export function tidyTimes(b, done) {
  let now = b.ts;
  const keep = [];
  for (const q of [...(b.tms || [])].sort((p, r) => p.k - r.k)) {
    if (q.k <= 0) { b.ts = now = q.ts; b.grp = q.grp; continue; }
    if (q.k > b.bars.length || (done && q.k === b.bars.length) || q.ts.join() === now.join()) continue;
    keep.push(q); now = q.ts;
  }
  if (keep.length) b.tms = keep; else delete b.tms;
  if (b.pick && b.pick > barLong(b) - EPS) delete b.pick;            // the new time is as short as that: a whole bar
}
// ts null: no change at bar k. only: back to the time before it straight after this bar.
export function changeTime(b, k, ts, only) {
  const old = changeAt(b, k), was = timeAt(b, k - 1), one = isOneBar(b, k), next = changeAt(b, k + 1);
  b.tms = (b.tms || []).filter(q => q.k !== k && !(q === next && one));
  if (ts) b.tms.push({ k, ts, grp: old && old.ts.join() === ts.join() ? old.grp : groupChoices(ts)[0] || null });
  if (ts && only && !changeAt(b, k + 1)) b.tms.push({ k: k + 1, ts: was.ts, grp: was.grp });
  b.tms.sort((p, q) => p.k - q.k);
  tidyTimes(b);
}
export const isOneBar = (b, k) => !!changeAt(b, k) && !!changeAt(b, k + 1) && changeAt(b, k + 1).ts.join() === timeAt(b, k - 1).ts.join();

// ---------- repeats: they follow their bars when a bar is put in or taken out ----------
export const repeatAt = (b, k) => (b.reps || []).find(r => r.a <= k && k <= r.z) || null;
export function insertBar(b, k, bar = []) {
  if (k < b.bars.length) for (const q of b.tms || []) if (q.k >= k) q.k++;      // a bar added at the end takes a change that waits there
  b.bars.splice(k, 0, bar);
  for (const r of b.reps || []) { if (r.a >= k) r.a++; if (r.z >= k) r.z++; }
}
export function removeBar(b, k) {
  b.bars.splice(k, 1);
  if (!k) delete b.pick;
  if (b.tms) {                                                     // the change at this bar goes to the next one, unless that has its own
    b.tms = b.tms.filter(q => q.k !== k || !changeAt(b, k + 1));
    for (const q of b.tms) if (q.k > k) q.k--;
    tidyTimes(b);
  }
  for (const r of b.reps || []) { if (r.a > k) r.a--; if (r.z >= k) r.z--; }
  if (b.reps) { b.reps = b.reps.filter(r => r.z >= r.a); if (!b.reps.length) delete b.reps; }
}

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
// bare: no bar line at the end. edit: room for what a short bar is missing, and always room for names and accents, so nothing jumps while editing.
export function beatLayout(b, { edit = false, bare = false } = {}) {
  const all = b.bars.flat(), trip = all.some(n => n.tr), high = all.some(n => n.tr && n.acc && !n.r), named = edit || all.some(n => n.t), acc = edit || all.some(n => n.acc && !n.r);
  const low = all.some(n => n.sta && n.t && !n.r) ? .6 : 0;        // names go down a little, or a staccato dot looks like part of the letter
  const y0 = high ? -4.75 : acc || trip ? -3.55 : -2.35, y1 = named ? 4.55 + low : 2.55;
  const notes = [], bars = [], names = [], signs = [], nameY = 4.2 + low - y0;
  let x = 0.9, d = '';
  const putTime = ([top, low], bi) => {
    const w = Math.max(digitsW(top), digitsW(low));
    d += digits(top, x + (w - digitsW(top)) / 2, -1.1) + digits(low, x + (w - digitsW(low)) / 2, 1.1);
    if (bi) signs.push({ x: x - .4, w: w + .8, b: bi, time: true });
    x += w + 1;
  };
  if (b.sig !== false || edit) putTime(b.ts, 0);
  b.bars.forEach((bar, bi) => {
    const rep = repeatAt(b, bi), row = [], time = timeAt(b, bi), ends = groupEnds(time);
    if (changeAt(b, bi)) { x += .15; putTime(time.ts, bi); }          // a change always shows, or the bars would look wrong
    if (rep && rep.a === bi) {                                     // start of a repeat: thick line, thin line, dots
      d += rect(x, -2, .5, 4) + rect(x + .84, -2, .16, 4) + glyph('dot', x + 1.3, -.5, 1.1) + glyph('dot', x + 1.3, .5, 1.1);
      signs.push({ x: x - .4, w: 2.4, b: bi });
      x += 1.8;
    }
    const from = x - 0.3;
    x += 0.5;
    let at = !bi && b.pick ? Math.max(0, barLong(time) - b.pick) : 0;      // a pickup is the end of a bar, and its notes are joined that way
    for (const n of bar) { const e = ends.findIndex(v => at < v - EPS); row.push({ n, at, g: n.tr ? 't' + n.tr : e < 0 ? ends.length : e }); at += noteLong(n, time); }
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
        if (n.sta) d += glyph('dot', nx + GLYPHS[HEADS[n.d] || 'black'].w / 2 - GLYPHS.dot.w / 2, 2.26);
        if (name) for (const p of name.parts) {
          const px = nx + .59 - name.w / 2 + p.x;
          if (p.g) d += glyph(p.g, px + .08, 3.5 + low, .72); else names.push({ t: p.t, x: px, w: p.w, y: nameY });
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
    for (let i = 0; i < row.length; i++) {                         // the 3 of a triplet, with a bracket unless one beam joins it all
      if (!row[i].n.tr) continue;
      const { from: f, to } = tripletAt(bar, i), set = row.slice(f, to), y = set.some(r => r.n.acc && !r.n.r) ? -4.1 : -2.85;
      const l = set[0].x - .1, z = set[set.length - 1].x + 1.35, beam = set.every((r, k) => !k || joined(set[k - 1], r));
      const m = beam ? (l + z) / 2 + .5 : (l + z) / 2;
      d += glyph('3', m - .46, y, .55);
      if (!beam) d += rect(l, y - .07, m - .75 - l, .14) + rect(l, y, .14, .5) + rect(m + .75, y - .07, z - m - .75, .14) + rect(z - .14, y, .14, .5);
      i = to - 1;
    }
    const left = leftIn(b, bi), gap = edit && left > 0 ? Math.max(1.6, Math.min(12, left * 3)) : 0;
    bars.push({ x: from, end: x, gap, left });
    x += gap ? gap + .3 : 0;
    const last = bi === b.bars.length - 1;
    bars[bi].w = x - from;
    if (rep && rep.z === bi) {                                     // end of a repeat: dots, thin line, thick line, how many times
      d += glyph('dot', x - .1, -.5, 1.1) + glyph('dot', x - .1, .5, 1.1) + rect(x + .64, -2, .16, 4) + rect(x + 1.14, -2, .5, 4);
      const t = rep.n > 1 ? '×' + rep.n : '', w = t ? .46 + nameParts(t).w : 0;
      if (t) names.push({ t, x: x + 2.1, w: w - .46, y: .78 - y0 });
      signs.push({ x: x - .3, w: 2.1 + w, b: bi });
      bars[bi].sign = x + .3;
      x += 1.64 + w + (last ? 0 : .8);
    } else if (!last && repeatAt(b, bi + 1) && repeatAt(b, bi + 1).a === bi + 1 && !changeAt(b, bi + 1)) x += .2;      // the next repeat's own sign is the bar line
    else if (!(bare && last)) {
      d += last && !edit ? rect(x, -2, .16, 4) + rect(x + .5, -2, .5, 4) : rect(x, -2, .16, 4);
      x += last ? (edit ? .16 : 1) : .7;
    }
  });
  const waits = edit && changeAt(b, b.bars.length);
  if (waits) { x += .6; putTime(waits.ts, waits.k); }
  notes.forEach((p, k) => {                                        // ties
    const q = notes[k + 1], loop = !q && bars[p.b].sign;             // on the last note of a repeat it goes to the sign: held into the start
    if (!p.n.tie || p.n.r || (q ? q.n.r : !loop)) return;
    const a = p.x + (p.n.sta ? 1 : .75), z = q ? q.x + (q.n.sta ? .2 : .45) : loop,      // clear of a staccato dot
      m = (a + z) / 2;
    const arc = (from, to, y) => `C${num(from + (m - from) * .667)} ${y} ${num(to + (m - to) * .667)} ${y} ${num(to)} 1.9`;
    d += `M${num(a)} 1.9${arc(a, z, 2.55)}${arc(z, a, 2.28)}Z`;
  });
  return { w: num(x + .5), h: y1 - y0, y0, path: d, names, notes, bars, signs };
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
  for (const n of L.names) ctx.fillText(n.t, (n.x + n.w / 2) * sp, n.y * sp, n.w * 1.06 * sp);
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
  const names = L.names.map(n => svgEl('text', { x: n.x + n.w / 2, y: n.y, 'text-anchor': 'middle', 'font-size': NAME, 'font-weight': 700, 'font-family': FONT }, n.t));
  return svgEl('svg', { viewBox: `0 0 ${L.w} ${L.h}`, 'aria-hidden': 'true' },
    ...(b.box ? [svgEl('rect', { width: L.w, height: L.h, fill: '#fff' })] : []),
    svgEl('g', { fill: color }, svgEl('path', { d: L.path, transform: `translate(0 ${-L.y0})` }), ...names));
}
// The notes of a triplet on their own, for a button of the editor
export function shapeSvg(notes) {
  const L = beatLayout({ ts: [4, 4], sig: false, s: 1, bars: [notes.map(n => ({ ...n, tr: 1 }))] }, { bare: true }), a = L.notes[0].x - .5, z = L.bars[0].end - .5;
  return svgEl('svg', { viewBox: `${num(a)} -3.6 ${num(z - a)} 5.7`, class: 'bt-sign', 'aria-hidden': 'true' }, svgEl('path', { d: L.path, fill: 'currentColor' }));
}
// One sign on a button of the editor
export function signSvg(kind) {
  const stem = (x, y0 = -3.4) => rect(x + STEM - .06, y0, .13, -.17 - y0), h = d => (HEADS[d] || 'black');
  let d, box = [-.8, -3.7, 3.2, 4.4];
  if (kind === 'tie') { d = glyph('black', 0, 0) + stem(0) + glyph('black', 3.6, 0) + stem(3.6) + 'M.6 .8C2 1.9 3 1.9 4.3 .8C3 1.6 2 1.6 .6 .8Z'; box = [-.4, -3.7, 5.8, 5.4]; }
  else if (kind === 'tr') { d = [0, 2, 4].map(x => glyph('black', x, 0) + stem(x, -2.9)).join('') + rect(1.06, -2.9, 4.13, .5) + glyph('3', 2.7, -3.9, .62); box = [-.3, -4.7, 5.9, 5.4]; }
  else if (kind === 'rep') { d = rect(0, -2, .5, 4) + rect(.84, -2, .16, 4) + rect(4.6, -2, .16, 4) + rect(5.1, -2, .5, 4) + [1.4, 3.75].map(x => glyph('dot', x, -.5, 1.2) + glyph('dot', x, .5, 1.2)).join(''); box = [-.2, -2.6, 6, 5.2]; }
  else if (kind === 'time') { d = digits(3, 0, -1.1) + digits(4, 0, 1.1); box = [-.6, -2.4, 3, 4.8]; }
  else if (kind === 'pick') { d = glyph('black', 0, 0) + stem(0) + rect(2.7, -3.5, .2, 4.1) + glyph('black', 4.2, 0) + stem(4.2); box = [-.3, -3.8, 6.2, 4.6]; }
  else if (kind === 'dot') d = glyph('black', 0, 0) + stem(0) + glyph('dot', 1.6, -.3, 1.5);
  else if (kind === 'sta') { d = glyph('black', 0, 0) + stem(0) + glyph('dot', .35, 1.15, 1.3); box = [-.8, -3.7, 3.2, 5.4]; }
  else if (kind === 'acc') { d = glyph('black', 0, 0) + stem(0, -2.8) + glyph('accent', -.05, -3.3); box = [-.8, -4.7, 3.2, 5.4]; }
  else if (kind[0] === 'r') { const r = kind[1]; d = glyph(REST[r], 0, -1.5) + (r === 'b' || r === 'h' ? rect(-.8, -1.57, 2.75, .14) : ''); }
  else d = glyph(h(kind), 0, 0) + (kind === 'w' ? '' : stem(0)) + (kind === 'e' ? glyph('flag8', 1.06, -3.4) : kind === 's' ? glyph('flag16', 1.06, -3.4) : '');
  return svgEl('svg', { viewBox: box.join(' '), class: 'bt-sign', 'aria-hidden': 'true' }, svgEl('path', { d, fill: 'currentColor' }));
}

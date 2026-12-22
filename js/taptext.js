// A tap on the drawn sheet -> the exact spot in the words box (v1.68.0, Muz).
// makeSheetPdf notes where every letter and chord is drawn and which line it came from; toChordPro
// notes which line of the box each of its lines came from. Here the two are lined up, letter by letter.
import { parseChord } from './transpose.js';

const acc = s => s.replace(/♯/g, '#').replace(/♭/g, 'b');
const isChord = s => !!parseChord(acc(s));

// The letters and chords of one line of the box: { k: 't' letter | 'c' chord in [ ] | 'b' chord without [ ], s, a, b (from, to) }
function boxToks(line) {
  const out = []; let i = 0, m;
  while (i < line.length) {
    const rest = line.slice(i);
    if ((m = /^\{\s*[a-z_]+\s*:?\s*/i.exec(rest)) || (m = /^<\/?[a-z]+>/i.exec(rest))) { i += m[0].length; continue; }   // {start_of_verse: … and <red>
    if ((m = /^\[(\s*\*?\s*)([^\[\]]{1,14}?)\s*\]/.exec(rest)) && (/\*/.test(m[1]) || /^N\.?C\.?$/i.test(m[2]) || isChord(m[2]))) {
      const a = i + 1 + m[1].length;
      out.push({ k: 'c', s: acc(m[2]), a, b: a + m[2].length }); i += m[0].length; continue;
    }
    if ((!i || /[\s|]/.test(line[i - 1])) && (m = /^[^\s|{}]+/.exec(rest)) && isChord(m[0])) out.push({ k: 'b', s: acc(m[0]), a: i, b: i + m[0].length });
    if (/\S/.test(line[i]) && line[i] !== '}') out.push({ k: 't', s: acc(line[i]).toLowerCase(), a: i, b: i + 1 });
    i++;
  }
  return out;
}
// A line of chords typed above its words: every word in it was put over the lyric.
const chordLineToks = line => [...line.matchAll(/\|+|[^\s|]+/g)].filter(m => !/^[-–—−.\/]+$/.test(m[0])).map(m => ({ k: 'c', s: acc(m[0]), a: m.index, b: m.index + m[0].length }));

// Longest match in order. Chords may differ in name (the sheet can be in another key).
function lineUp(drawn, box) {
  const n = drawn.length, w = box.length + 1, best = new Uint16Array((n + 1) * w);
  const score = (d, x) => d.k === 'c' ? (x.k === 't' ? 0 : d.s === x.s ? 3 : 2) : x.k === 't' && d.s === x.s ? 2 : 0;
  for (let i = n - 1; i >= 0; i--) for (let j = w - 2; j >= 0; j--) {
    const s = score(drawn[i], box[j]);
    best[i * w + j] = Math.max(best[(i + 1) * w + j], best[i * w + j + 1], s ? s + best[(i + 1) * w + j + 1] : 0);
  }
  const to = new Array(n).fill(null);
  for (let i = 0, j = 0; i < n && j < w - 1;) {
    const s = score(drawn[i], box[j]), v = best[i * w + j];
    if (s && v === s + best[(i + 1) * w + j + 1]) to[i++] = box[j++];
    else if (v === best[i * w + j + 1]) j++; else i++;
  }
  return to;
}

// px, py: the spot on page pi in PDF points from the top left. raw: the words the sheet was made from,
// from: toChordPro's list of source lines. Gives a position in raw, or null when nothing is drawn.
export function sheetSpot(map, from, raw, pi, px, py) {
  const all = (map.pages[pi] || []).filter(r => r.toks.length);
  if (!all.length) return null;
  const gap = r => px < r.x0 ? r.x0 - px : px > r.x1 ? px - r.x1 : 0;       // the column tapped
  const near = Math.min(...all.map(gap));
  const off = r => py < r.top ? r.top - py : py >= r.bot ? py - r.bot + .01 : 0;
  const row = all.filter(r => gap(r) === near).reduce((b, r) => off(r) < off(b) ? r : b);
  const dist = t => px < t.a ? t.a - px : px > t.b ? px - t.b : 0;
  const tok = row.toks.reduce((b, t) => dist(t) < dist(b) ? t : b);
  const part = Math.max(0, Math.min(1, (px - tok.a) / (tok.b - tok.a)));

  const lines = raw.split('\n');
  // two typed lines, chords over words, became one: its chords are in the first and its letters in the second
  const two = r => from[r.line] != null && typeof from[r.line] !== 'number', kind = t => t.k === 'c';
  const src = (r, t) => { const f = from[r.line]; return f == null ? -1 : !two(r) ? f : kind(t) ? f.chords : f.words; };
  const n = src(row, tok);
  if (n < 0 || lines[n] == null) return null;
  const start = lines.slice(0, n).reduce((a, l) => a + l.length + 1, 0);
  const drawn = map.pages.flat().filter(r => !!r.over === !!row.over).flatMap(r => r.toks.filter(t => src(r, t) === n));
  let box = two(row) && kind(tok) ? chordLineToks(lines[n]) : boxToks(lines[n]);
  if (row.over && box.some(x => x.k === 'c')) box = box.filter(x => x.k === 'c');
  const to = lineUp(drawn, box), i = drawn.indexOf(tok);
  if (to[i]) return start + to[i].a + Math.round(part * (to[i].b - to[i].a));
  // drawn but not typed (a "-" that spreads a word, a section name the app added): the closest letter that was
  for (let d = 1; d < drawn.length; d++) {
    if (to[i - d]) return start + to[i - d].b;
    if (to[i + d]) return start + to[i + d].a;
  }
  return start;
}

// The box may have been typed in since the sheet was drawn: move the spot along with the words.
export function moveSpot(pos, was, now) {
  if (was === now) return pos;
  const most = Math.min(was.length, now.length);
  let a = 0; while (a < most && was[a] === now[a]) a++;
  let z = 0; while (z < most - a && was[was.length - 1 - z] === now[now.length - 1 - z]) z++;
  return pos <= a ? pos : pos >= was.length - z ? pos + now.length - was.length : a;
}

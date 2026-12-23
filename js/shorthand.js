// The shorthand of the words box (v1.72.0, Muz): the ? pop-up that shows every option with its result on a
// real sheet, and the edits behind the Repeat and Bold buttons and the tap-to-insert examples.
import { h, modal } from './ui.js';
import { toChordPro, makeSheetPdf, repeatOf, isSection, isPair } from './chordpro.js';
import { ACCENT_RE } from './transpose.js';
import { previewPdf } from './pdfrender.js';

// ---------- edits: each gives { a, b, text, from, to }: put text in place of a..b, then select from..to ----------
const lineAt = (v, a, b) => {
  if (b > a && v[b - 1] === '\n') b--;
  const s = v.lastIndexOf('\n', a - 1) + 1, e = v.indexOf('\n', b);
  return [s, e < 0 ? v.length : e];
};
const START = /^\s*\{\s*start_of_repeat[^}]*\}\s*$/i, END = /^\s*\{\s*end_of_repeat\s*\}\s*$/i;
const HEAD = l => isSection(l);
const startNumber = l => +(/\d+/.exec(l) || [2])[0];

const INFO = /^\s*(\{\s*(title|t|artist|subtitle|st|key|capo)\s*:|(key|capo)\b\s*:?\s*[A-G\d][#b]?m?\s*$)/i;   // the top of the sheet is never repeated

// What the Repeat button is about to change (v1.79.2, Muz: it often marked the wrong lines).
// { block: [first, last], drop, n }: these lines, between a start and an end. drop = the old starts and ends to take away.
// { line, n, rest, tail }: one line or section name with x2 at its end. n = 0: not repeated yet. null = nothing to repeat.
function repeatSpot(v, a, b) {
  const lines = v.split('\n'), lineOf = p => v.slice(0, p).split('\n').length - 1, picked = b > a;
  let i0 = lineOf(a), i1 = lineOf(b);
  if (picked) {
    // a highlight that starts at the very end of a line, or stops at the very start of one, does not mean that line
    while (a < b && v[a] === '\n') { a++; i0++; }
    if (i1 > i0 && v[b - 1] === '\n') i1--;
    if (a === b) i0 = i1 = lineOf(a - 1);
  }
  const mark = l => START.test(l) || END.test(l);
  // every repeat there is now: up = its start, down = its end or -1, last = the last line it covers
  const reps = [];
  lines.forEach((l, i) => {
    if (START.test(l)) reps.push({ up: i, down: -1, n: startNumber(l) });
    else if (END.test(l) && reps.length && reps[reps.length - 1].down < 0) reps[reps.length - 1].down = i;
  });
  reps.forEach(r => {   // one with no end stops at the next blank line, as on the sheet
    r.last = r.down;
    if (r.down < 0) { const stop = lines.findIndex((l, i) => i > r.up && (!l.trim() || START.test(l))); r.last = stop < 0 ? lines.length - 1 : stop - 1; }
  });
  const skip = l => !l.trim() || mark(l) || INFO.test(l);
  let c0 = i0, c1 = i1;
  while (c0 < c1 && skip(lines[c0])) c0++;
  while (c1 > c0 && skip(lines[c1])) c1--;
  // all of it inside one repeat (or on its start or end): that one
  const inside = reps.find(r => c0 >= r.up && c1 <= r.last);
  if (inside) return { block: [inside.up + 1, inside.down < 0 ? inside.last : inside.down - 1], drop: [inside.up, inside.down].filter(i => i >= 0), n: inside.n };
  if (skip(lines[c0])) return null;
  const single = i => {
    const m = /^(.*?)(\s*\}\s*)$/.exec(lines[i]), body = (m ? m[1] : lines[i]).trimEnd(), r = repeatOf(body);
    return { line: i, n: r ? r.n : 0, rest: r ? r.rest.trimEnd() : body, tail: m ? m[2] : '' };
  };
  // the name of a section is not played: the lines under it are repeated
  const head = c0;
  while (c0 < c1 && (HEAD(lines[c0]) || skip(lines[c0]))) c0++;
  if (head < c0 && HEAD(lines[head]) && single(head).n) return single(head);   // “Chorus x3” and its lines: that number
  if (HEAD(lines[c0])) return single(c0);
  // chords and the words under them belong together, whichever of the two was touched
  if (c0 > 0 && isPair(lines[c0 - 1], lines[c0])) c0--;
  if (isPair(lines[c1], lines[c1 + 1])) c1++;
  const one = c0 === c1 || (c1 === c0 + 1 && isPair(lines[c0], lines[c1]));
  if (one) { const x = [c1, c0].map(single).find(y => y.n) || single(ACCENT_RE.test(lines[c1]) ? c0 : c1); if (!picked || x.n) return x; }
  const drop = reps.filter(r => r.up <= c1 && r.last >= c0).flatMap(r => [r.up, r.down]).filter(i => i >= 0);
  return { block: [c0, c1], drop, n: 0 };
}

// The number of times the selected lines are repeated now, 0 = not repeated (v1.74.0, Muz: any number, not only 2)
export const repeatNow = (v, a, b) => { const x = repeatSpot(v, a, b); return x ? x.n : 0; };
// Repeat them n times, whatever they had before; 0 takes the repeat away. The same words stay highlighted.
export function repeatTimes(v, a, b, n) {
  const x = repeatSpot(v, a, b);
  if (!x || (!n && !x.n)) return null;
  const lines = v.split('\n'), at = i => lines.slice(0, i).reduce((k, l) => k + l.length + 1, 0);
  if (!x.block) {
    const s = at(x.line), text = x.rest + (n ? ` x${n}` : '') + x.tail, to = s + text.length - x.tail.length;
    return { a: s, b: s + lines[x.line].length, text, from: n ? to - String(n).length : to, to };   // the number is selected: type another
  }
  const [c0, c1] = x.block, first = Math.min(c0, ...x.drop), last = Math.max(c1, ...x.drop);
  const out = [], ends = [];
  for (let i = first; i <= last; i++) {
    if (n && i === c0) out.push(`{start_of_repeat: x${n}}`);
    if (!x.drop.includes(i)) { if (i === c0) ends[0] = out.length; out.push(lines[i]); if (i === c1) ends[1] = out.length; }
    if (n && i === c1) out.push('{end_of_repeat}');
  }
  if (c1 < c0) { if (n) return null; ends[0] = ends[1] = 0; }   // a start and an end with nothing between
  const s = at(first), len = k => out.slice(0, k).reduce((q, l) => q + l.length + 1, 0);
  const from = s + len(ends[0]), text = out.join('\n'), to = Math.max(from, s + len(ends[1]) - 1);
  const e = at(last) + lines[last].length;
  // a cursor stays at its letter, a highlight becomes the repeated lines
  if (a === b) {
    const old = v.slice(0, a).split('\n'), row = old.length - 1, col = old[row].length;
    const gone = x.drop.filter(i => i < row && i >= first).length, added = n ? (row > c1 ? 2 : row >= c0 ? 1 : 0) : 0;
    const onMark = x.drop.includes(row), nl = (v.slice(0, s) + text + v.slice(e)).split('\n');
    const r = onMark ? null : row - gone + added;
    const p = r == null ? from : nl.slice(0, r).reduce((q, l) => q + l.length + 1, 0) + col;
    return { a: s, b: e, text, from: p, to: p, rows: onMark ? 0 : added - gone };
  }
  return { a: s, b: e, text, from, to, rows: first + ends[0] - c0 };   // rows: how far the words moved down
}
// The button itself: on at ×2, or off
export const repeatEdit = (v, a, b) => repeatTimes(v, a, b, repeatNow(v, a, b) ? 0 : 2);

// <b>…</b> or a colour around the selection, the word at the cursor, or the example word. The same tag again takes it off.
export function wrapEdit(v, a, b, tag, word) {
  const open = `<${tag}>`, close = `</${tag}>`;
  if (a === b) {
    const ch = /[^\s[\]<>{}|]/;
    while (a > 0 && ch.test(v[a - 1])) a--;
    while (b < v.length && ch.test(v[b])) b++;
    if (a === b) return { a, b, text: open + word + close, from: a + open.length, to: a + open.length + word.length };
  }
  if (v.slice(a - open.length, a) === open && v.slice(b, b + close.length) === close)
    return { a: a - open.length, b: b + close.length, text: v.slice(a, b), from: a - open.length, to: b - open.length };
  const was = v.slice(a, b);
  if (was.includes(open) || was.includes(close)) { const text = was.split(open).join('').split(close).join(''); return { a, b, text, from: a, to: a + text.length }; }
  // a tag works within one line, so every line gets its own
  const text = was.split('\n').map(l => (l.trim() ? l.replace(/^(\s*)(.*?)(\s*)$/, (x, p, t, q) => p + open + t + close + q) : l)).join('\n');
  return was.includes('\n') ? { a, b, text, from: a, to: a + text.length } : { a, b, text, from: a + text.indexOf(open) + open.length, to: a + text.lastIndexOf(close) };
}

// An example line on a line of its own: on this line when it is empty, else under it (above it at its very start)
function lineEdit(v, a, text, pick) {
  const [s, e] = lineAt(v, a, a), empty = !v.slice(s, e).trim(), above = !empty && a === s;
  const pos = empty ? s : above ? s : e, before = empty || above ? '' : '\n', after = above ? '\n' : '';
  const k = pick ? text.indexOf(pick) : text.length, from = pos + before.length + k;
  return { a: pos, b: empty ? e : pos, text: before + text + after, from, to: from + (pick ? pick.length : 0) };
}
// A mark at the very start of the line
function startEdit(v, a, mark) {
  const [s, e] = lineAt(v, a, a), l = v.slice(s, e), off = l.startsWith(mark);
  const p = a + (off ? -mark.length : mark.length);
  return { a: s, b: off ? s + mark.length : s, text: off ? '' : mark, from: Math.max(s, p), to: Math.max(s, p) };
}
export function insertEdit(v, a, b, ins) {
  if (ins.repeat) return repeatEdit(v, a, b) || lineEdit(v, a, ins.repeat, '2');
  if (ins.wrap) return wrapEdit(v, a, b, ins.wrap, ins.word);
  if (ins.start) return startEdit(v, a, ins.start);
  if (ins.line) return lineEdit(v, b, ins.line, ins.pick);
  const from = a + ins.at.indexOf(ins.pick);
  return { a, b: a, text: ins.at, from, to: from + ins.pick.length };
}

// ---------- the list: most useful first (Muz) ----------
const COLOURS = ['red', 'blue', 'green', 'orange', 'purple', 'pink'];
export const SHORTHAND = [
  { name: 'Chords', how: 'Put the chord in [ ] right before the letter it is played on. Or type the chords on the line above the words.',
    show: '[G]Hello from the [D]band', add: [['[G]', { at: '[G]', pick: 'G' }]] },
  { name: 'Sections', how: 'The name on a line of its own.', show: 'Chorus\n[C]Sing it [G]out',
    add: ['Verse 1', 'Chorus', 'Bridge', 'Intro', 'Outro'].map(t => [t, { line: t }]) },
  { name: 'Repeat a section', how: 'x2 after its name, or any number: x3, x4. x 3, (x3) and 3x work too.', show: 'Chorus x2', add: [['Chorus x2', { line: 'Chorus x2', pick: '2' }]] },
  { name: 'Repeat a few lines', how: 'Highlight them, tap × Repeat above the words and choose how many times. For one line, type x3 at its end.',
    show: '{start_of_repeat: x3}\n[G]Round and [D]round\n[C]Round we [G]go\n{end_of_repeat}', add: [['× Repeat', { repeat: '| G | C | x2' }]] },
  { name: 'Solos', how: 'Any instrument works: Drum solo or Solo: Drums. A plain Solo works too.', show: 'Drum solo',
    add: ['Solo', 'Guitar solo', 'Drum solo', 'Bass solo', 'Keys solo', 'Sax solo'].map(t => [t, { line: t }]) },
  { name: 'Chord-only lines', how: '| is a bar line and % repeats the bar before it.', show: '| G | C | % | x2', add: [['| G | C | % | x2', { line: '| G | C | % | x2', pick: 'G' }]] },
  { name: 'Strumming', how: 'Start with Strum: and put accents ( > ) on the line below.', show: 'Strum: x - x x\n       >   >', add: [['Strum: x - x x', { line: 'Strum: x - x x' }]] },
  { name: 'Bold', how: 'Select the words and tap B above them. Section names and chords are always bold.', show: 'Play it <b>loud</b> here', add: [['<b>loud</b>', { wrap: 'b', word: 'loud' }]] },
  { name: 'Stage note', how: 'A grey line that is not sung.', show: '{c: Watch the drummer}', add: [['{c: Watch the drummer}', { line: '{c: Watch the drummer}', pick: 'Watch the drummer' }]] },
  { name: 'Note above a word', how: 'Like a chord, but with a star. It never changes key.', show: '[*STOP]Wait for [G]it', add: [['[*STOP]', { at: '[*STOP]', pick: 'STOP' }]] },
  { name: 'Colours', how: 'Tap a colour to use it on the selected words.', show: '<red>Stop</red> and <blue>go</blue>', add: COLOURS.map(c => [`<${c}>`, { wrap: c, word: 'words' }, c]) },
  { name: 'Keep a line as typed', how: 'Start it with = and it is never read as chords or strumming.', show: '=A   E   (your own spacing)', add: [['=', { start: '=' }]] },
  { name: 'Key and capo', how: 'Near the top. They show under the title.', show: null, head: true, add: [['Key: G', { line: 'Key: G', pick: 'G' }], ['Capo 2', { line: 'Capo 2', pick: '2' }]] },
  { name: 'Hidden line', how: 'Start it with # and only you see it, here.', show: null, none: 'Not on the sheet', add: [['#', { start: '#' }]] },
];

// Every example drawn once by the app's own sheet maker, then cut out line by line, so it always shows what you will get.
let pictures = null;
async function drawExamples() {
  const lines = ['Key: G', 'Capo 2', ''], at = [];
  SHORTHAND.forEach((x, i) => { if (!x.show) return; const from = lines.length; lines.push(...x.show.split('\n')); at[i] = [from, lines.length]; lines.push(''); });
  const info = toChordPro(lines.join('\n') + '\nThe end', { name: 'Your song' });
  const { bytes, map } = await makeSheetPdf(info.text, { size: 'l', cols: 1 }, { orig: { pc: 7, minor: false }, to: null }, { name: 'Your song' });
  const pages = await previewPdf(bytes, map.W);
  const cut = (page, x0, y0, x1, y1) => {
    const src = pages[page], k = src.width / map.W, c = h('canvas');
    c.width = Math.round((x1 - x0) * k); c.height = Math.round((y1 - y0) * k);
    c.style.width = (x1 - x0) + 'px';
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(src, -x0 * k, -y0 * k);
    return c;
  };
  const rawLine = r => { const f = info.from[r.line]; return f == null ? -1 : typeof f === 'number' ? f : f.words; };
  const out = SHORTHAND.map((x, i) => {
    if (x.head) return cut(0, 34, 36, 250, 92);
    if (!at[i]) return null;
    const pi = map.pages.findIndex(p => p.some(r => rawLine(r) >= at[i][0] && rawLine(r) < at[i][1]));
    const rows = map.pages[pi].filter(r => rawLine(r) >= at[i][0] && rawLine(r) < at[i][1]);
    const right = Math.max(...rows.flatMap(r => r.toks.map(t => t.b)));
    return cut(pi, 10, Math.min(...rows.map(r => r.top)) - 1, Math.max(210, right + 12), Math.max(...rows.map(r => r.bot)));
  });
  for (const p of pages) p.width = p.height = 0;
  return out;
}

// onInsert(ins): put it in the words box. The pop-up closes first.
export function openShorthand(onInsert) {
  modal((box, close) => {
    box.parentNode.classList.add('q-back'); box.classList.add('sh-modal');
    const pics = SHORTHAND.map(x => h('div', { class: 'sh-pic' }, x.none ? h('span', null, x.none) : ''));
    box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Shorthand for the words box'), h('button', { class: 'btn', onclick: close }, 'Close')),
      h('p', { class: 'hint sh-top' }, 'Tap an amber example to put it in your song at the cursor.'),
      h('div', { class: 'sh-list' }, ...SHORTHAND.map((x, i) => h('div', { class: 'sh-item' },
        h('div', { class: 'sh-say' }, h('b', null, x.name), h('p', null, x.how),
          h('div', { class: 'sh-adds' }, ...x.add.map(([label, ins, c]) => h('button', { class: 'btn small sh-add' + (c ? ' sh-' + c : ''), onclick: () => { close(); onInsert(ins); } }, label)))),
        pics[i]))));
    (pictures || (pictures = drawExamples())).then(cs => cs.forEach((c, i) => c && pics[i].replaceChildren(c)),
      e => { pictures = null; console.warn('examples', e); pics.forEach((p, i) => { if (SHORTHAND[i].show) p.hidden = true; }); });
  });
}

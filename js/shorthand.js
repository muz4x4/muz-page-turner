// The shorthand of the words box (v1.72.0, Muz): the ? pop-up that shows every option with its result on a
// real sheet, and the edits behind the Repeat and Bold buttons and the tap-to-insert examples.
import { h, modal } from './ui.js';
import { toChordPro, makeSheetPdf, repeatOf, isSection } from './chordpro.js';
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

// Repeat: a line or a section heading gets x2 at its end; several lines get a start and an end. On again = off.
// null = nothing there to repeat.
export function repeatEdit(v, a, b) {
  let [s, e] = lineAt(v, a, b);
  const lines = v.split('\n'), at = i => lines.slice(0, i).reduce((n, l) => n + l.length + 1, 0);
  let i0 = v.slice(0, s).split('\n').length - 1, i1 = v.slice(0, e).split('\n').length - 1;
  while (i0 < i1 && !lines[i0].trim()) i0++;
  while (i1 > i0 && !lines[i1].trim()) i1--;
  if (!lines[i0].trim()) return null;
  // already between a start and an end (or on one of them): take both away
  let up = i1; while (up >= 0 && !START.test(lines[up]) && !(up < i0 && END.test(lines[up]))) up--;
  if (up >= 0 && START.test(lines[up])) {
    const down = lines.findIndex((l, i) => i > up && (END.test(l) || START.test(l)));
    if (down < 0 || down >= i0) {
      const last = down >= 0 && END.test(lines[down]) ? down : -1, inside = lines.slice(up + 1, last < 0 ? up + 1 : last);
      const from = at(up), text = inside.join('\n');
      const to = last < 0 ? Math.min(v.length, at(up + 1)) : at(last) + lines[last].length;
      return { a: from, b: to, text, from, to: from + text.length, off: true, n: startNumber(lines[up]), head: [from, from + lines[up].length] };
    }
  }
  const whole = i1 > i0 && HEAD(lines[i0]) && !lines.slice(i0 + 1, i1 + 1).some(HEAD)
    && (n => n == null || HEAD(n))(lines.slice(i1 + 1).find(l => l.trim()));   // a section and everything in it
  if (i0 === i1 || whole) {
    const l = lines[i0], start = at(i0), m = /^(.*?)(\s*\}\s*)$/.exec(l), body = (m ? m[1] : l).trimEnd(), tail = m ? m[2] : '';
    const r = repeatOf(body);
    if (r) { const t = r.rest.trimEnd(); return { a: start, b: start + l.length, text: t + tail, from: start + t.length, to: start + t.length, off: true, n: r.n, keep: t, tail }; }
    const t = body + ' x2';
    return { a: start, b: start + l.length, text: t + tail, from: start + t.length - 1, to: start + t.length };   // the 2 is selected: type another number
  }
  const open = '{start_of_repeat: x2}', from = at(i0), to = at(i1) + lines[i1].length;
  return { a: from, b: to, text: `${open}\n${v.slice(from, to)}\n{end_of_repeat}`, from: from + open.length - 2, to: from + open.length - 1 };
}

// The number of times the selected lines are repeated now, 0 = not repeated (v1.74.0, Muz: any number, not only 2)
export const repeatNow = (v, a, b) => { const x = repeatEdit(v, a, b); return x && x.off ? x.n : 0; };
// Repeat them n times, whatever they had before; 0 takes the repeat away. The number is left selected.
export function repeatTimes(v, a, b, n) {
  const x = repeatEdit(v, a, b);
  if (!x) return null;
  if (!n) return x.off ? x : null;
  if (!x.off) { const k = x.from - x.a; return { ...x, text: x.text.slice(0, k) + n + x.text.slice(k + 1), to: x.from + String(n).length }; }
  const [s, e] = x.head || [x.a, x.b], line = x.head ? `{start_of_repeat: x${n}}` : `${x.keep} x${n}${x.tail}`;
  const from = s + (x.head ? line.length - 1 : line.length - x.tail.length) - String(n).length;
  return { a: s, b: e, text: line, from, to: from + String(n).length };
}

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
  { name: 'Repeat a few lines', how: 'Select them, tap × Repeat above the words and choose how many times. For one line, type x3 at its end.',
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

// Song key: find chord lines in the PDF, guess the key, and draw transposed chords over the page.
// The original PDF is never changed: transposing only paints new chord names over the old ones
// when the page is drawn (and when a PDF is exported). Revert = draw nothing.
import { withDoc } from './pdfrender.js';

const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const PC = { C: 0, 'B#': 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, 'E#': 5, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11 };
// Names used for keys (the usual spelling for each key)
const MAJOR_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR_NAMES = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];
const FLAT_MAJORS = new Set([1, 3, 5, 8, 10]); // Db Eb F Ab Bb

const CHORD_RE = /^([(\[]?)([A-G])([#b♯♭]?)((?:maj|min|m|M|dim|aug|sus|add|\+|°|ø|-)?(?:[0-9]+|maj[0-9]*|sus[0-9]*|add[0-9]+|[b#+\-][0-9]+|M[0-9]*|\([^)]*\))*)(?:\/([A-G])([#b♯♭]?))?([)\]]?)([,.:;*]?)$/;
const SYMBOL_RE = /^(\|+:?|:?\|+|\/+|x\d+|\d+x|x+|[-–—−.]+|>+|N\.?C\.?|\(|\)|%+|&+|:|\*+|\d+)$/i;
// A line of chords (v1.60.0, Muz: "you should notice chords because they have A-G in them"):
// most of its words are chord names; bar marks, slashes, dashes, x2 and anything in brackets
// ("(x16)", "(3)", "(hold)") don't count against it. A few other words are allowed when there are
// plenty of chords ("STOP", "N.C."). toks = the line's words.
export const NOTE_RE = /^[(\[][^()\[\]]{1,20}[)\]][,.;:]?$/;
// An accent line under a strum line: "> > .      > >   ." (v1.61.0, Muz)
export const ACCENT_RE = /^(?=.*[>^])[\s>.^v<*'’`-]+$/;
export function looksLikeChords(toks) {
  let c = 0, o = 0;
  for (const t of toks) {
    if (parseChord(t)) c++;
    else if (SYMBOL_RE.test(t) || NOTE_RE.test(t)) continue;
    else o++;
  }
  return c > 0 && (o === 0 || (c >= 2 && o <= Math.floor(c / 3)));
}
const acc = a => (a === '♯' ? '#' : a === '♭' ? 'b' : a);

export function parseChord(tok) {
  const m = CHORD_RE.exec(tok);
  if (!m) return null;
  const root = PC[m[2] + acc(m[3])];
  if (root == null) return null;
  const bass = m[5] ? PC[m[5] + acc(m[6])] : null;
  const q = m[4] || '';
  return { pre: m[1], root, q, bass, post: m[7] + m[8], minor: /^(m(?!aj)|min|-)/.test(q) };
}

export function keyName(k) { return k ? (k.minor ? MINOR_NAMES : MAJOR_NAMES)[((k.pc % 12) + 12) % 12] : ''; }
export function keyOptions(minor) { return (minor ? MINOR_NAMES : MAJOR_NAMES).map((n, pc) => ({ pc, name: n })); }
export const allKeyOptions = () => [...MAJOR_NAMES.map((n, pc) => ({ pc, minor: false, name: n })), ...MINOR_NAMES.map((n, pc) => ({ pc, minor: true, name: n }))];

export function useFlats(pc, minor) { const rel = minor ? (pc + 3) % 12 : pc; return FLAT_MAJORS.has(rel) || (minor && rel === 6); } // Ebm uses flats like its name

export function transposeToken(tok, shift, flats) {
  const c = parseChord(tok);
  if (!c) return tok;
  const names = flats ? FLAT : SHARP;
  const r = names[(c.root + shift + 120) % 12];
  const b = c.bass != null ? '/' + names[(c.bass + shift + 120) % 12] : '';
  return c.pre + r + c.q + b + c.post;
}

// The semitone shift for this song, or 0 when it is in its original key.
export function songShift(song) {
  const k = song.key;
  if (!k || !k.orig || k.to == null) return 0;
  return ((k.to - k.orig.pc) % 12 + 12) % 12;
}
// Pasted songs (song.chordpro) are drawn again in the new key instead of being painted over.
export function isTransposed(song) { return song.chordpro ? !!songShift(song) : !!(song.chordMap && song.chordMap.count && songShift(song)); }
export function targetKey(song) { const k = song.key; return k && k.orig ? { pc: k.to == null ? k.orig.pc : k.to, minor: k.orig.minor } : null; }

// ---------- key guess ----------
export function guessKey(chords) {
  if (!chords.length) return null;
  let best = null;
  const first = chords[0], last = chords[chords.length - 1];
  for (let k = 0; k < 12; k++) {
    const dia = { [k]: false, [(k + 2) % 12]: true, [(k + 4) % 12]: true, [(k + 5) % 12]: false, [(k + 7) % 12]: false, [(k + 9) % 12]: true };
    let s = 0;
    for (const c of chords) {
      if (c.root in dia) s += dia[c.root] === c.minor ? ([k, (k + 5) % 12, (k + 7) % 12].includes(c.root) ? 1.3 : 1) : 0.4;
      else if (c.root === (k + 10) % 12 && !c.minor) s += 0.5; // bVII, common in rock
      else s -= 0.6;
    }
    const isI = c => c.root === k && !c.minor, isVi = c => c.root === (k + 9) % 12 && c.minor;
    if (isI(first)) s += 3; if (isI(last)) s += 3;
    if (isVi(first)) s += 2; if (isVi(last)) s += 2;
    if (!best || s > best.s) best = { s, k, minor: (isVi(first) || isVi(last)) && !(isI(first) || isI(last)) };
  }
  return best.minor ? { pc: (best.k + 9) % 12, minor: true } : { pc: best.k, minor: false };
}

// ---------- reading the chord lines from the PDF ----------
const MAP_VERSION = 5;   // 4: inline [A] chords inside lyric lines   // 2: bar-line notation (|C#m |% |&); 3: strum lines (G G D - | D x x x|)
export const needsAnalysis = song => !!song.pageCount && !song.chordpro && (!song.chordMap || song.chordMap.v !== MAP_VERSION);

// x of character idx in a text piece, using real (proportional) character widths scaled to the piece's width.
let mctx = null;
function charX(it, st, idx) {
  if (!idx) return it.transform[4];
  if (idx >= it.str.length) return it.transform[4] + it.width;
  mctx = mctx || document.createElement('canvas').getContext('2d');
  mctx.font = `100px ${st.fontFamily === 'monospace' ? 'monospace' : 'sans-serif'}`;
  const full = mctx.measureText(it.str).width || 1;
  return it.transform[4] + it.width * mctx.measureText(it.str.slice(0, idx)).width / full;
}

export const analyseSong = song => withDoc(song.id, doc => analyse(song, doc));
async function analyse(song, doc) {
  const pages = [];
  const allChords = [];
  let count = 0;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    // group text pieces into lines by baseline
    const lines = [];
    for (const it of tc.items) {
      if (!it.str) continue;
      const y = it.transform[5];
      let line = lines.find(l => Math.abs(l.y - y) < 1.5);
      if (!line) { line = { y, items: [] }; lines.push(line); }
      line.items.push(it);
    }
    const fontUse = {};
    const pageChords = [];
    for (const line of lines) {
      line.items.sort((a, b) => a.transform[4] - b.transform[4]);
      // split into tokens with positions (characters are spread evenly over each piece)
      const toks = [];
      for (const it of line.items) {
        const n = it.str.length, cw = n ? it.width / n : 0;
        const re = /\|+|[^\s|]+/g; let m;   // bar lines are their own tokens: "|C#m" -> "|", "C#m"
        while ((m = re.exec(it.str))) toks.push({ t: m[0], x: it.transform[4] + m.index * cw, w: m[0].length * cw, it });
      }
      if (!toks.length) continue;
      const chords = toks.filter(t => parseChord(t.t));
      const isChordLine = chords.length && looksLikeChords(toks.map(t => t.t));
      if (!isChordLine) {
        for (const t of toks) fontUse[t.it.fontName] = (fontUse[t.it.fontName] || 0) + t.t.length;
        // Inline chords in a lyric line: "[A]Friday night", "ot[A]her"
        for (const it of line.items) {
          const re = /\[([^[\]\s]{1,10})\]/g; let m;
          while ((m = re.exec(it.str))) {
            if (!parseChord(m[1])) continue;
            const st = tc.styles[it.fontName] || {};
            const fs = Math.hypot(it.transform[2], it.transform[3]) || Math.abs(it.transform[0]);
            const x0 = charX(it, st, m.index), x1 = charX(it, st, m.index + m[0].length);
            const [vx, vy] = vp.convertToViewportPoint(x0, line.y);
            const [vx1] = vp.convertToViewportPoint(x1, line.y);
            const w = Math.max(1, vx1 - vx);
            pageChords.push({ t: m[0], x: +vx.toFixed(2), by: +vy.toFixed(2), w: +w.toFixed(2), room: +(w * 1.06 + fs * 0.35).toFixed(2), fs: +fs.toFixed(2),
              asc: +(st.ascent || 0.8).toFixed(3), desc: +Math.abs(st.descent || 0.25).toFixed(3), mono: st.fontFamily === 'monospace', inl: 1 });
            allChords.push(parseChord(m[1]));
            count++;
          }
        }
        continue;
      }
      toks.sort((a, b) => a.x - b.x);
      toks.forEach((t, k) => {
        if (!parseChord(t.t)) return;
        const st = tc.styles[t.it.fontName] || {};
        const fs = Math.hypot(t.it.transform[2], t.it.transform[3]) || Math.abs(t.it.transform[0]);
        const next = toks[k + 1] ? toks[k + 1].x : t.x + Math.max(t.w * 2, 40);
        const [vx, vy] = vp.convertToViewportPoint(t.x, line.y);
        const [nx] = vp.convertToViewportPoint(next, line.y);
        pageChords.push({ t: t.t, x: +vx.toFixed(2), by: +vy.toFixed(2), w: +t.w.toFixed(2), room: +(nx - vx).toFixed(2), fs: +fs.toFixed(2),
          asc: +(st.ascent || 0.8).toFixed(3), desc: +Math.abs(st.descent || 0.25).toFixed(3), mono: st.fontFamily === 'monospace', f: t.it.fontName, sy: -line.y });
        allChords.push(parseChord(t.t));
        count++;
      });
    }
    for (const c of pageChords) { delete c.f; delete c.sy; }
    await sampleColours(page, vp, pageChords);
    pages.push(pageChords);
  }
  const detected = guessKey(allChords);
  song.chordMap = { v: MAP_VERSION, pages, count };
  if (!song.key || !song.key.set) song.key = { orig: detected, detected, to: song.key ? song.key.to : null, set: false };
  else song.key.detected = detected;
  return song;
}

// Find each chord's ink colour (chords are often blue or red).
async function sampleColours(page, vp, chords) {
  if (!chords.length) return;
  const scale = 1.5;
  const c = document.createElement('canvas');
  c.width = Math.ceil(vp.width * scale); c.height = Math.ceil(vp.height * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  try { await page.render({ canvasContext: ctx, canvas: c, viewport: page.getViewport({ scale }) }).promise; } catch { c.width = 0; return; }
  for (const ch of chords) {
    const x = Math.floor(ch.x * scale), y = Math.floor((ch.by - ch.asc * ch.fs) * scale);
    const w = Math.max(1, Math.ceil(ch.w * scale)), hh = Math.max(1, Math.ceil(ch.asc * ch.fs * scale));
    let best = null, bestD = 0, inked = 0, n = 0;
    try {
      const d = ctx.getImageData(x, y, w, hh).data;
      for (let k = 0; k < d.length; k += 4) {
        const dark = 765 - d[k] - d[k + 1] - d[k + 2];
        if (dark > 380) inked++;
        n++;
        if (dark > bestD) { bestD = dark; best = [d[k], d[k + 1], d[k + 2]]; }
      }
    } catch {}
    const ink = n ? inked / n : 0;
    // Bold or not: draw the chord both ways in the font we repaint with, keep the closer match.
    const ref = refInk(ch, scale);
    if (ref) ch.b = Math.abs(ink - ref.b) < Math.abs(ink - ref.n);
    ch.c = best && bestD > 200 ? '#' + best.map(v => v.toString(16).padStart(2, '0')).join('') : '#000000';
  }
  c.width = 0; c.height = 0;
}

const refCache = new Map();
function refInk(ch, scale) {
  const key = ch.t + '|' + ch.fs + '|' + ch.mono;
  if (refCache.has(key)) return refCache.get(key);
  const w = Math.max(1, Math.ceil(ch.w * scale)), hh = Math.max(1, Math.ceil(ch.asc * ch.fs * scale));
  const c = document.createElement('canvas'); c.width = w; c.height = hh;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const out = {};
  for (const bold of [false, true]) {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, hh);
    ctx.fillStyle = '#000';
    ctx.font = `${bold ? 'bold ' : ''}${ch.fs * scale}px ${fontFor(ch)}`;
    ctx.fillText(ch.t, 0, hh, w);
    const d = ctx.getImageData(0, 0, w, hh).data;
    let inked = 0;
    for (let k = 0; k < d.length; k += 4) if (765 - d[k] - d[k + 1] - d[k + 2] > 380) inked++;
    out[bold ? 'b' : 'n'] = inked / (w * hh);
  }
  c.width = 0;
  refCache.set(key, out);
  return out;
}
const fontFor = ch => (ch.mono ? '"Courier New", Courier, monospace' : 'Helvetica, Arial, sans-serif');

// ---------- drawing ----------
// The chords on page i that change, with their new names.
export function transposeChords(song, i) {
  const shift = songShift(song);
  if (!shift || !song.chordMap || song.chordpro) return [];
  const tk = targetKey(song);
  const flats = useFlats(tk.pc, tk.minor);
  const out = [];
  for (const ch of song.chordMap.pages[i] || []) {
    const text = transposeToken(ch.t, shift, flats);   // inline "[A]" keeps its brackets; drawing squeezes it to fit
    if (text !== ch.t) out.push({ ch, text });
  }
  return out;
}

// Paint transposed chord names over page i. s = pixels per PDF unit, offsetY = banner strip.
export function drawTransposed(ctx, song, i, s, offsetY = 0) {
  for (const { ch, text: nt } of transposeChords(song, i)) {
    const top = (ch.by - ch.asc * ch.fs) * s + offsetY;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(ch.x * s - 1, top - 1, ch.w * s + 2, (ch.asc + ch.desc) * ch.fs * s + 2);
    ctx.fillStyle = ch.c || '#000';
    const room = Math.max(ch.w, ch.room - ch.fs * 0.35) * s;
    ctx.font = `${ch.b ? 'bold ' : ''}${ch.fs * s}px ${fontFor(ch)}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(nt, ch.x * s, ch.by * s + offsetY, room);
  }
}

// Colour of every letter of every text item, from the page's drawing commands (the text layer has
// no colours). null = black/grey. Text items come in the same order as the drawing commands, so
// the letters are matched one by one (spaces skipped).
const NAMED = [['red', [220, 0, 0]], ['blue', [20, 90, 200]], ['green', [20, 140, 60]], ['orange', [230, 120, 0]], ['purple', [130, 40, 170]], ['pink', [220, 40, 140]]];
export const COLOUR_NAMES = NAMED.map(c => c[0]);
function colourName(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return null;
  const v = [1, 2, 3].map(k => parseInt(m[k], 16));
  if (Math.max(...v) - Math.min(...v) < 70) return null;   // black, white or grey
  let best = null, bd = 1e9;
  for (const [n, c] of NAMED) { const d = c.reduce((a, x, k) => a + (x - v[k]) ** 2, 0); if (d < bd) { bd = d; best = n; } }
  return best;
}
async function itemColours(page, items) {
  let ops;
  try { ops = await page.getOperatorList(); } catch { return items.map(() => null); }
  const O = { save: 10, restore: 11, fill: 59, show: [44, 45, 46, 47] };
  const stream = []; let col = null; const stack = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i], a = ops.argsArray[i];
    if (fn === O.save) stack.push(col);
    else if (fn === O.restore) col = stack.length ? stack.pop() : null;
    else if (fn === O.fill) col = colourName(typeof a[0] === 'string' ? a[0] : Array.isArray(a) && a.length >= 3 ? '#' + a.slice(0, 3).map(x => Math.round(x > 1 ? x : x * 255).toString(16).padStart(2, '0')).join('') : null);
    else if (O.show.includes(fn)) {
      const gl = fn === 47 ? a[2] : a[0];
      if (!Array.isArray(gl)) continue;
      for (const g of gl) if (g && typeof g === 'object' && g.unicode) for (const ch of g.unicode) if (/\S/.test(ch)) stream.push([ch, col]);
    }
  }
  if (!stream.some(s => s[1])) return items.map(() => null);
  let p = 0;
  return items.map(it => {
    const out = [];
    for (const ch of it.str || '') {
      if (!/\S/.test(ch)) { out.push(null); continue; }
      let q = p; while (q < stream.length && q < p + 40 && stream[q][0] !== ch) q++;
      if (q < stream.length && stream[q][0] === ch) { out.push(stream[q][1]); p = q + 1; } else out.push(null);
    }
    return out;
  });
}
// Units of text, each with a colour, written with <red>…</red> marks around coloured runs.
function withColours(units) {
  let s = '', cur = null;
  const next = k => { for (let j = k + 1; j < units.length; j++) if (/\S/.test(units[j].s)) return units[j].c || null; return null; };
  units.forEach((u, k) => {
    let c = u.c || null;
    if (!/\S/.test(u.s)) c = cur && next(k) === cur ? cur : null;   // a space between two red words stays inside
    if (c !== cur) { if (cur) s += `</${cur}>`; if (c) s += `<${c}>`; cur = c; }
    s += u.s;
  });
  if (cur) s += `</${cur}>`;
  return s;
}

// "Drum solo", "Lead guitar solo", "Bass solo:": a solo is usually the guitar but can be anything (v1.75.0, Muz)
export const PLAYERS = String.raw`(?:(?:lead|rhythm|acoustic|electric|slide|steel|bass|twin|dual) )?guitars?|bass|drums?|percussion|bongos?|congas?|keys|keyboards?|piano|organ|synth|accordion|sax(?:ophone)?|horns?|brass|trumpet|trombone|clarinet|flute|(?:mouth ?)?harp|harmonica|fiddle|violin|cello|strings|banjo|mandolin|ukulele|uke|whistle|vocals?|scat|lead`;
export const SOLO_RE = new RegExp(String.raw`^\s*[\[(]?\s*(?:${PLAYERS})\s+solo(\s*\d+)?\s*([\])]?\s*:?\s*$|[\])]?\s*[:|(]|[\])]?\s*(x\s?\d|\d+x))`, 'i');

// ---------- PDF text -> plain chord text (for "Make standard sheet", v1.45.0) ----------
// Each chord on a chord line is put into the words below it at the letter under it, as [C],
// using the real letter positions (the band's sheets use proportional fonts, so columns don't line up).
// notes (optional array): things for the check view to show (v1.51.0): chords that sat over a gap.
// v1.54.0: chords keep their order when several sit on one word; words like STOP or N.C. in a
// chord line become notes above the words [*STOP]; coloured text keeps its colour (<red>…</red>);
// the rest of the title line (e.g. "intro Asus4 A x4") is kept.
export const pdfToChordText = (song, notes = null) => withDoc(song.id, doc => chordText(doc, song, notes));
async function chordText(doc, song, notes) {
  const out = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const icol = await itemColours(page, tc.items);
    const lines = [];
    tc.items.forEach((it, idx) => {
      if (!it.str || !it.str.trim()) return;
      it._c = icol[idx] || null;
      const y = it.transform[5];
      let line = lines.find(l => Math.abs(l.y - y) < 1.5);
      if (!line) { line = { y, items: [] }; lines.push(line); }
      line.items.push(it);
    });
    lines.sort((a, b) => b.y - a.y);
    // Build each line's text, the x and the colour of every character.
    for (const line of lines) {
      line.items.sort((a, b) => a.transform[4] - b.transform[4]);
      let s = '', xs = [], cs = [], end = null, fs = 0;
      for (const it of line.items) {
        const st = tc.styles[it.fontName] || {};
        const f = Math.hypot(it.transform[2], it.transform[3]) || Math.abs(it.transform[0]) || 10;
        fs = Math.max(fs, f);
        const x0 = it.transform[4];
        if (end != null) {
          const gap = x0 - end;
          const n = gap <= f * 0.12 ? 0 : gap < f * 0.9 ? 1 : Math.min(6, Math.round(gap / (f * 0.3)));   // a word gap = one space; big gaps at most 6
          for (let k = 0; k < n; k++) { xs.push(end + (gap * k) / n); s += ' '; cs.push(null); }
        }
        for (let k = 0; k < it.str.length; k++) { xs.push(charX(it, st, k)); s += it.str[k]; cs.push(it._c ? it._c[k] : null); }
        end = x0 + it.width;
      }
      xs.push(end);
      line.s = s.replace(/\s+$/, ''); line.xs = xs; line.cs = cs.slice(0, line.s.length); line.fs = fs || 10;
    }
    const plain = L => withColours([...L.s].map((ch, k) => ({ s: ch, c: L.cs[k] })));
    // the usual distance from one line to the next on this page (sheets differ in line spacing)
    const steps = lines.slice(1).map((l, k) => lines[k].y - l.y).filter(d => d > 0).sort((x, y) => x - y);
    const gapStep = steps.length ? steps[Math.floor(steps.length / 2)] : 14;
    const isChordLn = s => !/^\s*[A-Ga-g][#b]?\s*\|[-0-9a-z~\/^().| ]*-{3,}/.test(s) && looksLikeChords(s.match(/\|+|[^\s|]+/g) || []);   // a tab line is not chords (v1.61.7)
    // A chord line with a word or two of instructions in it: "STOP   A E   D", "N.C.  Asus4  A", "D  (slide)"
    const noteTok = t => /^[A-Z][A-Z.!']{1,11}$/.test(t) || /^\([^()]{1,14}\)$/.test(t) || SYMBOL_RE.test(t);
    const isChordLnNotes = s => {
      if (/\|/.test(s)) return false;
      const ts = s.match(/\S+/g) || [];
      const nc = ts.filter(t => parseChord(t)).length;
      return nc > 0 && ts.every(t => parseChord(t) || noteTok(t)) && nc >= ts.length - nc;
    };
    for (let i = 0; i < lines.length; i++) {
      const L = lines[i], N = lines[i + 1];
      const prev = lines[i - 1];
      if (prev && prev.y - L.y > Math.max(gapStep * 1.6, Math.max(prev.fs, L.fs) * 1.5)) out.push('');   // a bigger gap than usual = a blank line
      if ((isChordLn(L.s) || isChordLnNotes(L.s)) && N && !isChordLn(N.s) && !isChordLnNotes(N.s) && !/\|/.test(L.s) && L.y - N.y < Math.max(L.fs, N.fs) * 2.1 && !/^\s*[\[(]?\s*(intro|verse|chorus|bridge|outro|solo|end|instrumental|strum)/i.test(N.s) && !SOLO_RE.test(N.s)) {
        // chords over words: put each chord into the words at the letter under it
        const marks = [];
        const re = /\S+/g; let m;
        while ((m = re.exec(L.s))) {
          const x = L.xs[m.index];
          let k = N.xs.findIndex(v => v >= x - N.fs * 0.2);
          if (k < 0 || k > N.s.length) k = N.s.length;
          const k0 = k;
          while (k < N.s.length && N.s[k] === ' ') k++;            // over a space: the next word
          if (notes && k - k0 >= 2 && k < N.s.length && parseChord(m[0])) { let we2 = k; while (we2 < N.s.length && N.s[we2] !== ' ') we2++; notes.push({ kind: 'gap', chord: m[0], word: N.s.slice(k, we2), line: N.s.trim(), page: p, at: i }); }
          let ws = k; while (ws > 0 && N.s[ws - 1] !== ' ') ws--;
          let we = k; while (we < N.s.length && N.s[we] !== ' ') we++;
          const into = x - N.xs[ws], wordW = (N.xs[we] || N.xs[N.xs.length - 1]) - N.xs[ws];
          const before = marks[marks.length - 1];
          // a few letters into a word: the word's start, unless an earlier chord is already on this word
          if (k < N.s.length && ws < k && (into < N.fs * 1.2 || into < wordW * 0.5) && !(before && before.k >= ws)) k = ws;
          if (before && k < before.k) k = before.k;                 // chords never swap places
          const chord = !!parseChord(m[0]);
          marks.push({ k, s: chord ? `[${m[0]}]` : `[*${m[0]}]`, c: L.cs[m.index] || null });
        }
        // the words as units (one per letter) with the chords put in, last first so equal places keep their order
        const units = [...N.s].map((ch, k) => ({ s: ch, c: N.cs[k] }));
        const extra = marks.filter(mk => mk.k >= N.s.length);
        for (const mk of marks.filter(mk => mk.k < N.s.length).reverse()) units.splice(mk.k, 0, { s: mk.s, c: mk.c });
        // chords past the end of the words go after them, a space apart
        if (extra.length) for (const mk of extra) units.push({ s: ' ' }, { s: mk.s, c: mk.c });
        out.push(withColours(units).replace(/\s+$/, ''));
        i++;
        continue;
      }
      // accents under a strum line keep their place under the strum letters: line them up by x (v1.61.0)
      if (prev && /\|/.test(prev.s) && ACCENT_RE.test(L.s)) {
        const arr = [];
        for (let k = 0; k < L.s.length; k++) {
          if (L.s[k] === ' ') continue;
          let j = 0, best = Infinity;
          for (let q = 0; q < prev.s.length; q++) { const d = Math.abs(prev.xs[q] - L.xs[k]); if (d < best) { best = d; j = q; } }
          while (arr[j]) j++;
          arr[j] = L.s[k];
        }
        out.push(Array.from(arr, ch => ch || ' ').join(''));
        continue;
      }
      if (/^\s*page \d+( of \d+)?\s*$/i.test(L.s)) continue;
      // the title line at the top of a page ("Khe Sanh – Cold Chisel"): the app has its own, but
      // anything after it on the same line is kept ("April Sun in Cuba     intro Asus4 A x4")
      // "Hurts so Good" on a sheet called "Hurt So Good" is still the title (v1.61.3): plural s and 's ignored
      const norm = t => t.toLowerCase().replace(/'s\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(w => w.length > 3 ? w.replace(/s$/, '') : w).join(' ');
      if (i === 0 && song.name && norm(L.s).includes(norm(song.name))) {
        const rest = titleRest(L.s, song);
        if (rest) out.push(rest);
        continue;
      }
      out.push(plain(L));
    }
    out.push('');
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
// What is left of a title line once the song name (and " – artist") is taken out.
function titleRest(s, song) {
  const letters = t => t.toLowerCase().replace(/[^a-z0-9]/g, '');
  const want = letters(song.name);
  // find where the name ends: the shortest start of the line that holds all its letters
  let end = -1;
  for (let k = 1; k <= s.length; k++) if (letters(s.slice(0, k)).includes(want)) { end = k; break; }
  if (end < 0) return '';
  let rest = s.slice(end);
  const art = song.artist ? letters(song.artist) : '';
  // " – The Living End", " - Dragon": the artist part (up to a big gap) goes too
  const d = /^\s*[-–—:]\s*(.*?)(\s{3,}|$)/.exec(rest);
  if (d && (!art || letters(d[1]).includes(art) || art.includes(letters(d[1])) || d[2] === '')) rest = rest.slice(d[0].length - d[2].length);
  rest = rest.trim();
  return /[a-z0-9]/i.test(rest) ? rest : '';
}

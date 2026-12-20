// Song key: find chord lines in the PDF, guess the key, and draw transposed chords over the page.
// The original PDF is never changed: transposing only paints new chord names over the old ones
// when the page is drawn (and when a PDF is exported). Revert = draw nothing.
import { openDoc } from './pdfrender.js';

const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const PC = { C: 0, 'B#': 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, 'E#': 5, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11 };
// Names used for keys (the usual spelling for each key)
const MAJOR_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR_NAMES = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];
const FLAT_MAJORS = new Set([1, 3, 5, 8, 10]); // Db Eb F Ab Bb

const CHORD_RE = /^([(\[]?)([A-G])([#b♯♭]?)((?:maj|min|m|M|dim|aug|sus|add|\+|°|ø|-)?(?:[0-9]+|maj[0-9]*|sus[0-9]*|add[0-9]+|[b#+\-][0-9]+|M[0-9]*|\([^)]*\))*)(?:\/([A-G])([#b♯♭]?))?([)\]]?)([,.:;*]?)$/;
const SYMBOL_RE = /^(\|+:?|:?\|+|\/+|x\d+|\d+x|x+|[-–—−.]+|>+|N\.?C\.?|\(|\)|%+|&+|:|\*+|\d+)$/i;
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

export async function analyseSong(song) {
  const doc = await openDoc(song.id);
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
      const isChordLine = chords.length && toks.every(t => parseChord(t.t) || SYMBOL_RE.test(t.t));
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

// ---------- PDF text -> plain chord text (for "Make standard sheet", v1.45.0) ----------
// Each chord on a chord line is put into the words below it at the letter under it, as [C],
// using the real letter positions (Pints sheets use proportional fonts, so columns don't line up).
// notes (optional array): things for the check view to show (v1.51.0): chords that sat over a gap.
export async function pdfToChordText(song, notes = null) {
  const doc = await openDoc(song.id);
  const out = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const lines = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = it.transform[5];
      let line = lines.find(l => Math.abs(l.y - y) < 1.5);
      if (!line) { line = { y, items: [] }; lines.push(line); }
      line.items.push(it);
    }
    lines.sort((a, b) => b.y - a.y);
    // Build each line's text and the x of every character.
    for (const line of lines) {
      line.items.sort((a, b) => a.transform[4] - b.transform[4]);
      let s = '', xs = [], end = null, fs = 0;
      for (const it of line.items) {
        const st = tc.styles[it.fontName] || {};
        const f = Math.hypot(it.transform[2], it.transform[3]) || Math.abs(it.transform[0]) || 10;
        fs = Math.max(fs, f);
        const x0 = it.transform[4];
        if (end != null) {
          const gap = x0 - end;
          const n = gap <= f * 0.12 ? 0 : gap < f * 0.9 ? 1 : Math.min(6, Math.round(gap / (f * 0.3)));   // a word gap = one space; big gaps at most 6
          for (let k = 0; k < n; k++) { xs.push(end + (gap * k) / n); s += ' '; }
        }
        for (let k = 0; k < it.str.length; k++) { xs.push(charX(it, st, k)); s += it.str[k]; }
        end = x0 + it.width;
      }
      xs.push(end);
      line.s = s.replace(/\s+$/, ''); line.xs = xs; line.fs = fs || 10;
    }
    // the usual distance from one line to the next on this page (sheets differ in line spacing)
    const steps = lines.slice(1).map((l, k) => lines[k].y - l.y).filter(d => d > 0).sort((x, y) => x - y);
    const gapStep = steps.length ? steps[Math.floor(steps.length / 2)] : 14;
    const isChordLn = s => { const ts = s.match(/\|+|[^\s|]+/g) || []; return ts.some(t => parseChord(t)) && ts.every(t => parseChord(t) || SYMBOL_RE.test(t)); };
    for (let i = 0; i < lines.length; i++) {
      const L = lines[i], N = lines[i + 1];
      const prev = lines[i - 1];
      if (prev && prev.y - L.y > Math.max(gapStep * 1.6, Math.max(prev.fs, L.fs) * 1.5)) out.push('');   // a bigger gap than usual = a blank line
      if (isChordLn(L.s) && N && !isChordLn(N.s) && !/\|/.test(L.s) && L.y - N.y < Math.max(L.fs, N.fs) * 2.1 && !/^\s*[\[(]?\s*(intro|verse|chorus|bridge|outro|solo|end|instrumental|strum)/i.test(N.s)) {
        // chords over words: put each chord into the words at the letter under it
        const marks = [];
        const re = /\S+/g; let m;
        while ((m = re.exec(L.s))) {
          const x = L.xs[m.index];
          let k = N.xs.findIndex(v => v >= x - N.fs * 0.2);
          if (k < 0 || k > N.s.length) k = N.s.length;
          const k0 = k;
          while (k < N.s.length && N.s[k] === ' ') k++;            // over a space: the next word
          if (notes && k - k0 >= 2 && k < N.s.length) { let we2 = k; while (we2 < N.s.length && N.s[we2] !== ' ') we2++; notes.push({ kind: 'gap', chord: m[0], word: N.s.slice(k, we2), line: N.s.trim(), page: p }); }
          let ws = k; while (ws > 0 && N.s[ws - 1] !== ' ') ws--;
          let we = k; while (we < N.s.length && N.s[we] !== ' ') we++;
          const into = x - N.xs[ws], wordW = (N.xs[we] || N.xs[N.xs.length - 1]) - N.xs[ws];
          if (k < N.s.length && ws < k && (into < N.fs * 1.2 || into < wordW * 0.5)) k = ws;   // a few letters into a word: the word's start
          marks.push({ k, c: m[0] });
        }
        let w = N.s;
        const extra = marks.filter(mk => mk.k >= w.length);
        if (extra.length) w = w.padEnd(w.length + 1, ' ');
        // chords past the end of the words go after them, a space apart
        let tail = '';
        for (const mk of extra) tail += `[${mk.c}] `;
        for (const mk of marks.filter(mk => mk.k < N.s.length).sort((a, b) => b.k - a.k)) w = w.slice(0, mk.k) + `[${mk.c}]` + w.slice(mk.k);
        out.push((w + tail).replace(/\s+$/, ''));
        i++;
        continue;
      }
      if (/^\s*page \d+( of \d+)?\s*$/i.test(L.s)) continue;
      // the title line at the top of page 1 ("Khe Sanh – Cold Chisel"): the app has its own
      const norm = t => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (i === 0 && song.name && norm(L.s).includes(norm(song.name))) continue;   // repeated at the top of each page
      out.push(L.s);
    }
    out.push('');
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

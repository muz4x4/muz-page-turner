// Paste chords: turn chords pasted from a website (or a ChordPro .cho/.pro file) into a standard
// sheet. The song is kept as ChordPro-style text (song.chordpro.text, in its ORIGINAL key) and drawn
// to a PDF with pdf-lib: same font, sizes, section tags and chord colour on every song.
// A key change rewrites the chords and draws the PDF again (nothing is painted over the page).
// The band's style is kept: bar lines | C#m | % | & |, x2, strum lines (blue, own line), inline [A]lyric.
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib/pdf-lib.esm.min.js';
import { parseChord, looksLikeChords, NOTE_RE, ACCENT_RE, transposeToken, PLAYERS, guessKey, keyName, songShift, targetKey, useFlats } from './transpose.js';

const SYMBOL_RE = /^(\|+:?|:?\|+|\/+|x\d+|\d+x|x+|[-–—−.]+|>+|N\.?C\.?|\(|\)|%+|&+|:|\*+|\d+)$/i;
const SECTION_RE = new RegExp(String.raw`^\s*[\[(]?\s*(intro|verse|chorus|pre[- ]?chorus|post[- ]?chorus|bridge|outro|(?:(?:${PLAYERS})\s+)?solo|instrumental|interlude|tag|coda|end(?:ing)?|break|riff|refrain|hook|middle ?8|turnaround|vamp|link)(\s*\d+)?\s*[\])]?\s*:?`, 'i');
// "Solo (guitar)", "Solo - drums", "Solo: bass", "Solo guitar": the instrument stays in the name (v1.75.0, Muz)
const SOLO_BY = new RegExp(String.raw`^\s*[\[(]?\s*solo(\s*\d+)?\s*[\])]?\s*([:\-–—]?)\s*(\(?)((?:${PLAYERS})(?:\s*(?:&|\+|/|,|\band\b|\bthen\b)\s*(?:${PLAYERS}))*)(?![a-z])(\)?)[\])]?\s*:?\s*`, 'i');
// Lines from chord websites that are not part of the song.
const JUNK_RE = /★|☆|\bratings?\b|\bviews\b|\blog ?in\b|\bsign ?up\b|\bdifficulty\b|\btuning\b|\bauthor\b|\bautoscroll\b|\bprint\b|\breport bad\b|\blast update\b|\bcontributors?\b|\btabs?\b.*\bchords\b.*\bpro\b|^\s*(chords|tab|tabs|lyrics|ukulele|guitar|bass|drums|video|playlists?|transpose|font|simplify)\s*$/i;

const normAcc = s => s.replace(/♯/g, '#').replace(/♭/g, 'b');
const toks = line => { const out = []; const re = /\|+|[^\s|]+/g; let m; while ((m = re.exec(line))) out.push({ t: m[0], i: m.index }); return out; };
const isChordTok = t => !!parseChord(t);
// guitar tab: "E|--8-6-8--6---|", "D|-------------|" (string name, bar, dashes and fret numbers), v1.61.7
export const TAB_RE = /^\s*[A-Ga-g][#b]?\s*\|[-0-9a-z~\/\\^().|*<> ]*-{3,}[-0-9a-z~\/\\^().|*<> ]*$/;
// "=" at the start of a line: keep it exactly as typed, never read as chords or strum (Muz, v1.61.7)
const KEEP_RE = /^\s*=/;
function chordOnly(line) {
  const e = endRep(line), ts = toks(e && e.spaced ? e.rest : line);
  return ts.length > 0 && looksLikeChords(ts.map(x => x.t));
}
// Repeats (v1.72.0, Muz): "x2", "x 2", "(x2)", "2x" and "×2" all mean the same and are drawn as a bold ×2.
const REP = String.raw`(?:[x×](\s?)(\d{1,2})|(\d{1,2})[x×])`;
const REP_END = new RegExp(String.raw`(^|\s)([(\[]\s?)?${REP}(\s?[)\]])?\s*$`, 'i');
const REP_START = new RegExp(String.raw`^([(\[]\s?)?${REP}(\s?[)\]])?(?=[\s:|]|$)`, 'i');
const repFrom = (m, i) => {
  const n = +(m[i + 2] || m[i + 3]);
  return !!m[i] !== !!m[i + 4] || n < 2 ? null : { n, spaced: !!m[i + 1] };
};
// The repeat at the end of a line: { n, rest: the line before it, spaced: typed "x 2" }
function endRep(t) {
  const m = REP_END.exec(t), r = m && repFrom(m, 2);
  if (!r) return null;
  const rest = t.slice(0, m.index + m[1].length);
  if (r.spaced && /(^|\s)x(\s|$)/i.test(rest) && /(^|\s)\d+(\s|$)/.test(rest)) return null;   // "1 x 2 x 3 x 4" counts the beats
  return { ...r, rest };
}
const loneRep = t => { const r = endRep(t.trim()); return r && !r.rest ? r : null; };
export const repeatOf = endRep;
export const isSection = l => /^\s*\{\s*(start_of_(?!repeat)|so[cvb]\b)/i.test(l) || (!hasInline(l) && !!sectionLabel(l.trim()));
// "x 2" at the end of a row of chords becomes "x2", so its x is not read as a strum
const tidyRep = t => { const r = endRep(t); return r && r.spaced ? `${r.rest}x${r.n}` : t; };
// A row of coloured chords, "<red>G D C x 2</red>", with its chords marked: "<red>[G] [D] [C] x2</red>". They were drawn
// as words before v1.72.0, so a key change left them behind. null = not such a row.
function colourChords(l) {
  if (!hasColour(l) || /\[/.test(l)) return null;
  const t = stripColours(l).trim();
  if (!chordOnly(t) || isStrum(t) || TAB_RE.test(t) || KEEP_RE.test(l)) return null;
  return l.replace(/<[^>]*>|[^\s|<]+/g, w => (w[0] !== '<' && isChordTok(w) ? `[${w}]` : w)).replace(/([x×])\s(\d{1,2})(?=\s*([)\]]|<\/[a-z]+>|\s)*$)/i, '$1$2');
}
// Does a sheet made before v1.72.0 look different now? Only with a repeat or a row of coloured chords.
export const looksNew = text => /start_of_repeat/i.test(text) || text.split('\n').some(l => !!colourChords(l) || /(^|[\s(\[*{:>])([x×]\s?\d{1,2}|\d{1,2}[x×])(?=[\s)\]|}:<]|$)/i.test(l));
// Does it have a section name on a grey band?
// Nothing on the line under the title but the date: before v1.81.0 the first grey band ran into it
export const onlyDate = x => !x.artist && !(x.key && x.key.orig) && !parseSong(x.chordpro.text).capo;
export const hasBand = text => parseSong(text).items.some(it => it.type === 'tag');
// A solo that names its instrument, other than "Guitar solo", which already was a section before v1.75.0
export const hasSolo = text => text.split('\n').some(l => { const p = stripColours(l), s = /solo/i.test(p) && !/\{\s*start_of/i.test(p) && sectionLabel(p.trim()); return !!s && /solo/i.test(s.label) && !/^(guitar )?solo( \d+)?$/i.test(s.label); });
// Two typed lines that make one line of the sheet: chords over their words, or strums over their accents
export const isPair = (l, next) => !!next && !!next.trim() && !TAB_RE.test(l) && !TAB_RE.test(next) && !/[{<]/.test(l) && (/^\s*strum(?:ming)?\s*:/i.test(l) || (chordOnly(l) && isStrum(l)) ? ACCENT_RE.test(next)
  : chordOnly(l) && !hasBar(l) && !hasInline(l) && !chordOnly(next) && !hasInline(next) && !sectionLabel(next.trim()) && !/^\s*strum/i.test(next) && !notWords(next));
// Lines that are instructions, never words: {c: …}, a hidden "#" line, "=" as typed
const notWords = l => /^\s*[{#=]/.test(l) || !!loneRep(l);
// a strum line has x's, or dashes without slash beats ("/ G - - - / C - - -" is a chord line, v1.60.0)
const isStrum = full => { const e = endRep(full), line = e ? e.rest : full; return chordOnly(line) && (toks(line).some(x => /^x+$/i.test(x.t)) || (toks(line).some(x => /^[-–—]+$/.test(x.t)) && !toks(line).some(x => /^\/+$/.test(x.t)))); };
const hasBar = line => /\|/.test(line) || /(^|\s)[%&/](\s|$)/.test(line);   // "/ G - - - / C" counts too
const hasInline = line => /\[([^\[\]\s]{1,10})\]/.test(line) && [...line.matchAll(/\[([^\[\]\s]{1,10})\]/g)].some(m => isChordTok(m[1]));
const isChordPro = text => /^\s*\{\s*(title|t|start_of_(?!repeat)[a-z]+|soc|sov|artist|subtitle|st|key)\s*(:[^}]*)?\}/im.test(text);

function sectionLabel(full) {
  // "Chorus x2", "[Chorus x2]", "Verse 1 (x2):", "Bridge (quiet) x 2": the whole section is repeated (v1.72.0, Muz)
  const inBr = /^\s*[\[(]([^\[\]()]*)[\])]\s*:?\s*$/.exec(full);
  const e = endRep(inBr ? inBr[1] : full.replace(/\s*:\s*$/, ''));
  if (e && e.rest.trim()) {
    const s = sectionAt(e.rest);
    if (s && (!s.rest || /^\([^)]*\)$/.test(s.rest))) return { ...s, rep: e.n };
  }
  const s = sectionAt(full), m = s && REP_START.exec(s.rest), r = m && repFrom(m, 1);   // "Intro x2 | G | C |"
  return r ? { ...s, rep: r.n, rest: s.rest.slice(m[0].length).replace(/^\s*:?\s*/, '') } : s;
}
function sectionAt(line) {
  const by = SOLO_BY.exec(line), more = by && line.slice(by[0].length).trim();
  if (by && !by[3] === !by[5] && (!more || /^\(/.test(more) || chordOnly(more) || hasInline(more) || REP_START.test(more))) {
    const who = by[4].toLowerCase(), colon = by[2] === ':';
    return { label: `Solo${by[1] ? ' ' + by[1].trim() : ''}${colon ? ': ' : by[2] ? ' - ' : ' '}${by[3]}${colon && !by[3] ? who[0].toUpperCase() + who.slice(1) : who}${by[5]}`, rest: more, kind: 'part' };
  }
  const m = SECTION_RE.exec(line);
  if (!m) return null;
  const word = m[1].replace(/\s+/g, ' ');
  const label = word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() + (m[2] ? ' ' + m[2].trim() : '');
  const rest = line.slice(m[0].length).trim();
  // "Verse" on its own, "[Verse 1]", "INTRO: |C#m |%", "Bridge (quiet) |F#m": the word must be the start of the line
  // and followed by nothing, a colon/bracket, chords or a short note in brackets.
  const closed = /[\]):]\s*$/.test(m[0]) || !rest || /^\(/.test(rest) || chordOnly(rest.replace(/^\([^)]*\)\s*/, '')) || hasInline(rest) || REP_START.test(rest);
  if (!closed && rest && /^[a-z]/i.test(rest) && !/:/.test(m[0])) return null;   // "Intro to love" is a lyric
  return { label, rest, kind: /^verse/i.test(word) ? 'verse' : /^chorus|^refrain/i.test(word) ? 'chorus' : /^bridge/i.test(word) ? 'bridge' : 'part' };
}

// Chord names in plain text get [ ] (used for "ring on C#m" after a label and for chord-only lines).
function bracketChords(text, all) {
  const ts = toks(text);
  let out = '', last = 0;
  for (const x of ts) {
    out += text.slice(last, x.i);
    out += isChordTok(x.t) && (all || x.t.length > 1) ? `[${x.t}]` : x.t;
    last = x.i + x.t.length;
  }
  return out + text.slice(last);
}
// Bar lines from the band's sheets "|C#m |% |&  |A B | x2" -> "| [C#m] | % | & | [A] [B] | x2" (evenly spaced).
function barLine(text) {
  // a wide gap between groups ("G Em Am D    G Em Am D") stays a gap (v1.61.3, Muz)
  const ts = toks(text);
  return ts.map((x, k) => (k && x.i - (ts[k - 1].i + ts[k - 1].t.length) >= 3 ? '   ' : k ? ' ' : '') + (isChordTok(x.t) ? `[${x.t}]` : x.t)).join('');
}
function strumText(text) { return toks(text).map(x => x.t).join(' '); }
// Accents typed under a strum line, moved to the same letters of the tidied strum text (v1.61.0)
function alignAccent(raw, acc) {
  const ts = toks(raw); if (!ts.length) return acc.trim();
  let n = 0; const starts = ts.map(x => { const st = n; n += x.t.length + 1; return st; });
  const arr = [];
  for (let j = 0; j < acc.length; j++) {
    if (acc[j] === ' ') continue;
    let k = 0; while (k + 1 < ts.length && ts[k + 1].i <= j) k++;
    const off = Math.max(0, Math.min(j - ts[k].i, ts[k].t.length));
    let at = starts[k] + off; while (arr[at]) at++;
    arr[at] = acc[j];
  }
  return Array.from(arr, ch => ch || ' ').join('');
}

// The accents under "Strum: x - x": lined up with the letters after the word Strum, or typed from the left edge
function accentUnder(line, strum, acc) {
  const p = line.length - strum.length;
  return alignAccent(strum, acc.search(/\S/) >= p ? acc.slice(p) : acc) || ' ';
}

// Put chords from a chord line (by column) into the lyric line as [C] marks.
function mergeLine(chordLine, lyric) {
  // other words in the chord line ("(3)", "STOP", "(hold)") go above the words too, as notes [*(3)] (v1.60.0)
  const cs = toks(chordLine).filter(x => !/^[-–—−.\/]+$/.test(x.t));
  // <b> and <red> take no room on the sheet: count only the letters that are seen, and never land inside a tag (v1.72.0)
  const seen = []; let out = lyric;
  for (let i = 0, m; i < out.length; i++) { TAG_RE.lastIndex = i; if (out[i] === '<' && (m = TAG_RE.exec(out)) && m.index === i) i += m[0].length - 1; else seen.push(i); }
  const at = c => (c < seen.length ? seen[c] : out.length);
  const last = cs[cs.length - 1].i, width = seen.length;
  if (width < last) { for (let k = width; k < last; k++) seen.push(out.length + k - width); out += ''.padEnd(last - width, ' '); }
  const spots = cs.map(x => at(x.i));
  for (let k = cs.length - 1; k >= 0; k--) out = out.slice(0, spots[k]) + (isChordTok(cs[k].t) ? `[${cs[k].t}]` : `[*${cs[k].t}]`) + out.slice(spots[k]);
  return out.replace(/\s+$/, '');
}

// ---------- plain text (chord website / band sheet style) -> ChordPro ----------
export function toChordPro(raw, { name = '', artist = '', fromPdf = false } = {}) {
  let text = normAcc(raw.replace(/\r\n?/g, '\n').replace(/\t/g, '        ').replace(/\u00a0/g, ' '));
  const info = { name, artist, key: '', capo: '', dropped: [], chordLines: 0, sections: 0 };
  if (isChordPro(text)) return fromChordPro(text, info);
  let lines = text.split('\n').map(l => l.replace(/\s+$/, ''));
  const isContent = l => /^\s*\{\s*start_of_repeat/i.test(l) || chordOnly(l) || hasInline(l) || !!sectionLabel(l) || /^\s*strum\s*:/i.test(l);
  const first = lines.findIndex(isContent);
  const out = [];
  // from[k] = the line of the box that out[k] came from, so a tap on the sheet can find it (v1.68.0)
  const from = []; let at = -1;
  const stamp = i => { for (let k = 0; k < out.length; k++) if (from[k] == null) from[k] = at; at = i; };
  const meta = l => {
    let m;
    if ((m = /^\s*key\s*:?\s*([A-G][#b]?m?)\b/i.exec(l))) { info.key = info.key || m[1]; return true; }
    if ((m = /^\s*capo\s*:?\s*(\d+|no capo)/i.exec(l))) { if (/\d/.test(m[1])) info.capo = m[1]; return true; }
    return false;
  };
  // Lines before the song starts: title/artist, site menus and ratings.
  for (let i = 0; i < (first < 0 ? 0 : first); i++) {
    stamp(i);
    let l = lines[i].trim();
    if (!l) continue;
    if (/^[{#=]/.test(l)) { out.push(l); continue; }   // an instruction, not a title
    let m;
    // "(The Harbour Boys)  Key: C#m   Capo 4": take the key and capo out, keep the rest
    const k0 = /\bkey\s*(?:of\s*)?:?\s*([A-G][#b]?m?)(?![a-z#])/i.exec(l), c0 = /\bcapo\s*:?\s*(\d+)/i.exec(l);
    if ((k0 || c0) && !chordOnly(l)) {
      if (k0) info.key = info.key || k0[1];
      if (c0) info.capo = info.capo || c0[1];
      const rest = l.replace(k0 ? k0[0] : '', '').replace(c0 ? c0[0] : '', '').replace(/\bcapo\s*:?\s*no capo/i, '').replace(/[\s·|,;-]+$/, '').trim();
      info.dropped.push(l);
      if (!rest) continue;
      l = rest;
    }
    if ((m = /^(.*?)\s+(?:chords|tabs?|lyrics|ukulele chords)\s+by\s+(.+?)(?:\s{2,}|\s*[★☆*]|$)/i.exec(l))) {
      info.name = info.name || m[1].trim(); info.artist = info.artist || m[2].trim(); info.dropped.push(l); continue;
    }
    if (meta(l)) { info.dropped.push(l); continue; }
    if (JUNK_RE.test(l) || /\s[·•|]\s.*\s[·•|]\s/.test(l)) { info.dropped.push(l); continue; }
    if (fromPdf && /^\(.*\)$/.test(l) && i < 3) { info.artist = info.artist || l.slice(1, -1).trim(); info.dropped.push(l); continue; }
    if (/^\(.*\)$/.test(l) && info.name && !info.artist) { info.artist = l.slice(1, -1).trim(); if (info.dropped[info.dropped.length - 1] !== lines[i].trim()) info.dropped.push(l); continue; }
    if (fromPdf) { out.push(l); continue; }   // a sheet from the app's own PDF: name and artist are known
    if (!info.name && l.length < 70 && !/[.!?,]$/.test(l)) {
      const d = /^(.+?)\s+[-–—]\s+(.+)$/.exec(l) || /^(.+?)\s+by\s+(.+)$/i.exec(l);
      if (d) { info.name = d[1].trim(); info.artist = info.artist || d[2].trim(); } else info.name = l;
      info.dropped.push(l); continue;
    }
    if (!info.artist && info.name && /^\(?[A-Z][^.!?]{1,50}\)?$/.test(l) && i < 3) { info.artist = l.replace(/^\(|\)$/g, ''); info.dropped.push(l); continue; }
    out.push(l);
  }
  for (let i = first < 0 ? lines.length : first; i < lines.length; i++) {
    stamp(i);
    const l = lines[i];
    const t = l.trim();
    if (!t) { out.push(''); continue; }
    if (/^[{#]/.test(t)) { out.push(l); continue; }
    if (JUNK_RE.test(t) && !chordOnly(t) && !hasInline(t) && t.length < 60 && /★|rating|views|log ?in|report|last update|contributor/i.test(t)) { info.dropped.push(t); continue; }
    if (meta(t)) continue;
    let m;
    if ((m = /^\s*strum(?:ming)?\s*(?:pattern)?\s*:?\s*(.*)$/i.exec(t)) && m[1]) { out.push(`{strum: ${strumText(tidyRep(m[1]))}}`); info.chordLines++;
      if (lines[i + 1] && ACCENT_RE.test(lines[i + 1])) { out.push(accentUnder(l, m[1], lines[i + 1])); from[out.length - 1] = ++i; }
      continue; }
    const sec = sectionLabel(t);
    if (sec) {
      info.sections++;
      const dir = `{start_of_${sec.kind}: ${sec.label}${sec.rep ? ' x' + sec.rep : ''}}`;
      if (!sec.rest) { out.push(dir); continue; }
      if (hasInline(sec.rest)) { out.push(dir, sec.rest); info.chordLines++; continue; }
      const note = (/^\([^)]*\)/.exec(sec.rest) || [''])[0];
      const body = tidyRep(sec.rest.slice(note.length).trim());
      if (body && isStrum(body)) { out.push(dir + (note ? ' ' + note : ''), `{strum: ${strumText(body)}}`); info.chordLines++; continue; }
      const content = body && chordOnly(body) ? barLine(body) : bracketChords(body, false);
      if (content !== body || chordOnly(body)) info.chordLines++;
      out.push(`${dir} ${note ? note + ' ' : ''}${content}`.trimEnd());
      continue;
    }
    if (TAB_RE.test(l) || KEEP_RE.test(l)) { out.push(l); continue; }
    const cc = colourChords(l);
    if (cc) { info.chordLines++; out.push(cc); continue; }
    if (chordOnly(l)) {
      info.chordLines++;
      if (isStrum(l)) {
        out.push(`{strum: ${strumText(tidyRep(l))}}`);
        if (lines[i + 1] && ACCENT_RE.test(lines[i + 1])) { out.push(alignAccent(l, lines[i + 1]) || ' '); from[out.length - 1] = ++i; }
        continue;
      }
      const next = lines[i + 1];
      if (!hasBar(l) && next && next.trim() && !chordOnly(next) && !sectionLabel(next.trim()) && !hasInline(next) && !/^\s*strum/i.test(next) && !notWords(next)) {
        out.push(mergeLine(tidyRep(l), next)); from[out.length - 1] = { chords: i, words: ++i }; continue;
      }
      out.push(hasBar(l) ? barLine(tidyRep(l)) : bracketChords(tidyRep(l), true));
      continue;
    }
    if (hasInline(l)) info.chordLines++;
    out.push(l);
  }
  // no more than one blank line in a row, none at the ends
  stamp(-1);
  const tidy = [], tidyFrom = [];
  for (const [k, l] of out.entries()) if (l || (tidy.length && tidy[tidy.length - 1] && !/^\{start_of_[a-z]+: [^}]*\}$/.test(tidy[tidy.length - 1]))) { tidy.push(l); tidyFrom.push(from[k]); }   // no blank line straight after a section name
  while (tidy.length && !tidy[tidy.length - 1]) tidy.pop();
  const tc = s => s && s === s.toUpperCase() && /[A-Z]{3}/.test(s) ? s.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (a, b, c) => b + c.toUpperCase()) : s;
  info.name = tc(info.name); info.artist = tc(info.artist);
  const head = [];
  if (info.name) head.push(`{title: ${info.name}}`);
  if (info.artist) head.push(`{artist: ${info.artist}}`);
  if (info.key || info.capo) head.push([info.key && `{key: ${info.key}}`, info.capo && `{capo: ${info.capo}}`].filter(Boolean).join(' '));
  info.text = [...head, ...tidy].join('\n');
  info.from = [...head.map(() => -1), ...tidyFrom.slice(0, tidy.length)];
  return info;
}

// A ChordPro file/paste: read title, artist, key, capo; count chords and sections.
function fromChordPro(text, info) {
  const m = (re) => (re.exec(text) || [])[1];
  info.name = info.name || (m(/\{\s*(?:title|t)\s*:\s*([^}]*)\}/i) || '').trim();
  info.artist = info.artist || (m(/\{\s*(?:artist|subtitle|st)\s*:\s*([^}]*)\}/i) || '').trim();
  info.key = (m(/\{\s*key\s*:\s*([^}]*)\}/i) || '').trim();
  info.capo = (m(/\{\s*capo\s*:\s*([^}]*)\}/i) || '').trim();
  // What you can type in a new song works in a saved one too (v1.72.0): Key:, Capo, Strum: and chords on the line above the words.
  const lines = text.replace(/\s+$/, '').split('\n'), out = [];
  info.from = [];
  const add = (l, from) => { out.push(l); info.from.push(from); };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], next = lines[i + 1]; let k;
    if (!info.key && (k = /^\s*key\s*:\s*([A-G][#b]?m?)\s*$/i.exec(l))) { info.key = k[1]; add(`{key: ${k[1]}}`, i); }
    else if (!info.capo && (k = /^\s*capo\s*:?\s*(\d{1,2})\s*$/i.exec(l))) { info.capo = k[1]; add(`{capo: ${k[1]}}`, i); }
    else if ((k = /^\s*strum(?:ming)?\s*:\s*(\S.*)$/i.exec(l))) {
      add(`{strum: ${strumText(tidyRep(k[1]))}}`, i);
      if (next && ACCENT_RE.test(next)) add(accentUnder(l, k[1], next), ++i);
    } else if (!/[\[{<]/.test(l) && chordOnly(l) && !hasBar(l) && !isStrum(l) && next && /[a-z]/i.test(next) && !/^\s*strum/i.test(next)
      && !chordOnly(next) && !hasInline(next) && !sectionLabel(next.trim()) && !notWords(next) && !TAB_RE.test(l) && !TAB_RE.test(next)) {
      add(mergeLine(tidyRep(l), next), { chords: i, words: ++i });
    } else add(l, i);
  }
  for (const l of out) {
    if (/\{\s*(start_of_(?!repeat)|so[cvb]\b)/i.test(l)) info.sections++;
    if (hasInline(l) || /\{\s*strum/i.test(l)) info.chordLines++;
  }
  info.text = out.join('\n');
  return info;
}

// ---------- ChordPro -> rows ----------
const DIR_RE = /\{\s*([a-z_]+)\s*(?::\s*([^}]*))?\}/gi;
// The words a sheet shows, with their colour tags, for the Check list (v1.61.3)
export function shownText(cp) {
  return parseSong(cp).items.map(it => it.type === 'tag' ? it.label + ' ' + (it.rest || '') : it.type === 'line' || it.type === 'plain' ? it.text : it.type === 'note' || it.type === 'strum' ? stripColours(it.text) + ' ' + (it.accent ? stripColours(it.accent) : '') : '').join('\n');
}
const fuzzyTitle = t => (t || '').toLowerCase().replace(/'s\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(w => w.length > 3 ? w.replace(/s$/, '') : w).join(' ');
const PART_W = /^(intro|verse|chorus|pre-?chorus|bridge|outro|solo|lead|riff|instrumental|interlude|break|tag|coda|ending|end|refrain|hook|repeat)$/i;
const PLAYER_W = /^(guitar|guitars|lead guitar|bass|keys|keyboard|piano|organ|sax|horns?|harmonica|drums|all|band|vocals?|solo|riff|instrumental|lead)$/i;
// A direction line: short, in capitals or starting with Repeat, first word a part name; chords at the end stay chords.
function direction(t) {
  if (!t || t.length > 40) return null;
  // "(Guitar) x2", "(Sax solo)", "(Keys) x 4": an instrument or part in brackets on its own line (Muz, v1.61.7)
  const pb = /^\(([^()]{1,25})\)\s*(x\s*\d+)?$/i.exec(t);
  if (pb && (pb[2] || PLAYER_W.test(pb[1].trim()) || PART_W.test(pb[1].trim().split(/\s+/)[0]))) {
    const lb = pb[1].trim() + (pb[2] ? ' ' + pb[2].replace(/\s+/g, '').toLowerCase() : '');
    return { label: lb.charAt(0).toUpperCase() + lb.slice(1), rest: '' };
  }
  const ts = toks(t); if (!ts.length) return null;
  const w0 = ts[0].t.replace(/^[\[(]|[:\])]+$/g, '');
  if (!PART_W.test(w0)) return null;
  const caps = !/[a-z]/.test(t);
  if (!caps && !/^repeat$/i.test(w0)) return null;
  // where the chords start (if any): the rest from there must be chords only
  let k = ts.findIndex((x, i) => i > 0 && isChordTok(x.t) && chordOnly(t.slice(x.i)));
  const words = (k < 0 ? ts : ts.slice(0, k)).map(x => x.t).join(' ').replace(/^\[|\]$|:$/g, '');
  if (k < 0 && ts.length > 5) return null;
  const roman = w => /^(I|II|III|IV|V|VI)$/.test(w) ? w : w.toLowerCase();
  const lw = words.split(' ').map(roman).join(' ');
  return { label: lw.charAt(0).toUpperCase() + lw.slice(1), rest: k < 0 ? '' : barLine(t.slice(ts[k].i)) };
}
export function parseSong(text) {
  const song = { title: '', artist: '', key: '', capo: '', items: [] };
  // each item remembers its line (src), so a tap on the sheet can find it (v1.68.0)
  let at = -1;
  // rep = the lines between {start_of_repeat: x2} and {end_of_repeat} (v1.72.0, Muz). With no end, it stops at the next blank line.
  let rg = null;
  const stamp = () => { for (let k = song.items.length - 1; k >= 0 && song.items[k].src == null; k--) { song.items[k].src = at; if (rg) song.items[k].rg = rg; } };
  const pushTag = (label, rest = '') => {
    let rep = 0; const e = endRep(stripColours(label));
    if (e && e.rest.trim()) { rep = e.n; label = label.replace(/\s*[(\[]?\s?([x×]\s?\d{1,2}|\d{1,2}[x×])\s?[)\]]?(?=\s*(<\/[a-z]+>)?\s*$)/i, ''); }
    const m = !rep && REP_START.exec(rest), r = m && repFrom(m, 1);
    if (r) { rep = r.n; rest = rest.slice(m[0].length).trim(); }
    song.items.push({ type: 'tag', label, rest, rep });
  };
  const lines = text.split('\n');
  for (const raw of lines) {
    stamp(); at++;
    if (/^\s*#/.test(raw)) continue;
    let line = raw.replace(/\s+$/, '');
    let label = null, strum = null, note = null, any = false;
    line = line.replace(DIR_RE, (all, d, v) => {
      any = true; d = d.toLowerCase(); v = (v || '').trim();
      if (d === 'title' || d === 't') song.title = v;
      else if (d === 'artist' || d === 'subtitle' || d === 'st') song.artist = song.artist || v;
      else if (d === 'key') song.key = v;
      else if (d === 'capo') song.capo = v;
      else if (d === 'strum') strum = v;
      else if (d === 'start_of_repeat') {
        const r = loneRep(v), later = lines.slice(at + 1).find(l => /\{\s*(start|end)_of_repeat/i.test(l));
        rg = { n: r ? r.n : +v || 2, open: !later || /\{\s*start_of_repeat/i.test(later) };
      } else if (d === 'end_of_repeat') rg = null;
      else if (/^(comment|c|ci|comment_italic|cb|comment_box|highlight)$/.test(d)) note = v;
      else if (/^start_of_|^so[cvbt]$/.test(d)) label = v || { soc: 'Chorus', sov: 'Verse', sob: 'Bridge', sot: 'Tab' }[d] || cap(d.replace('start_of_', '').replace(/_/g, ' '));
      else if (d === 'chorus') label = v || 'Chorus (repeat)';
      return '';
    }).replace(/^\s+$/, '');
    if (any && !line.trim() && label == null && strum == null && note == null) continue;   // {title:} {end_of_chorus} ...
    if (!any && (TAB_RE.test(line) || KEEP_RE.test(line))) { song.items.push({ type: 'plain', text: KEEP_RE.test(line) ? line.replace(/^\s*=\s?/, '') : line }); continue; }
    if (label != null) {
      // a row of chords saved as plain text after a section name gets its chords marked when drawn (v1.60.1)
      const r0 = line.trim();
      pushTag(label, r0 && !/\[/.test(r0) && !hasColour(r0) && chordOnly(r0) ? barLine(tidyRep(r0)) : r0);
      continue;
    }
    if (strum != null) {
      // "C G Am x 2" was taken for a strum line before v1.72.0 and saved like that: it is a row of chords
      const e = endRep(strum);
      if (e && e.spaced && chordOnly(e.rest) && !isStrum(e.rest)) { song.items.push({ type: 'line', text: barLine(tidyRep(strum)) }); continue; }
      song.items.push({ type: 'strum', text: strum }); continue;
    }
    if (note != null) { song.items.push({ type: 'note', text: note }); continue; }
    if (!line.trim()) { if (rg && rg.open) rg = null; song.items.push({ type: 'blank' }); continue; }
    // "x2" on its own line: straight after a section name it repeats that section, otherwise it stays with the music above it
    const lone = loneRep(stripColours(line));
    if (lone) {
      const before = song.items.filter(x => x.type !== 'blank').pop();
      if (before && before.type === 'tag' && !before.rest && !before.rep) before.rep = lone.n;
      else song.items.push({ type: 'line', text: line, lone: true });
      continue;
    }
    // "> > .   > >" straight under a strum line belongs to it, letter for letter (v1.61.0)
    const lastIt = song.items[song.items.length - 1];
    if (lastIt && lastIt.type === 'strum' && lastIt.accent == null && ACCENT_RE.test(line)) { lastIt.accent = line; lastIt.accentSrc = at; continue; }
    // a leftover title line at the top ("Hurts so Good" under the sheet's own title) is not drawn twice (v1.61.3)
    if (song.title && !song.items.some(x => x.type !== 'blank') && fuzzyTitle(stripColours(line)) === fuzzyTitle(song.title)) continue;
    // directions in capitals or starting with Repeat: "VERSE II", "INTRO TO END", "Repeat Intro G X2" -> a band (Muz, v1.61.3)
    const dir = !hasInline(line) && direction(stripColours(line).trim());
    if (dir) { pushTag(dir.label, dir.rest); continue; }
    let sec = !hasInline(line) && sectionLabel(line.trim());
    if (!sec && hasColour(line) && !hasInline(stripColours(line))) {
      // "<blue>[Verse</blue>]": the section name keeps its colour (v1.61.3)
      const cm = colourMap(line.trim()), s2 = sectionLabel(cm.plain), c = cm.cols.find(Boolean);
      if (s2) { sec = s2; if (c) sec = { ...s2, label: `<${c}>${s2.label}</${c}>` }; }
    }
    if (sec && sec.rest.length < 50) { pushTag(sec.label + (sec.rep ? ' x' + sec.rep : ''), chordOnly(sec.rest) ? barLine(tidyRep(sec.rest)) : sec.rest); continue; }
    // "LEAD AS INTRO   E B A A X2", "chords INTRO  E B A A X2": a few words naming a part, then chords ->
    // a section band with the chords under it (v1.61.1, Muz)
    if (!/\[/.test(line) && !hasColour(line)) {
      const ts = toks(line);
      for (let k = Math.min(4, ts.length - 1); k >= 1; k--) {
        const pre = ts.slice(0, k).map(x => x.t), rest = line.slice(ts[k].i);
        if (pre.some(isChordTok) || !pre.every(w => /^[a-z][a-z'.:-]*$/i.test(w))) continue;
        if (!/^(intro|verse|chorus|bridge|outro|solo|lead|riff|instrumental|ending|end|chords?|interlude|break|tag|coda)\d*$/i.test(pre[pre.length - 1].replace(/:$/, ''))) continue;
        if (toks(rest).filter(x => isChordTok(x.t)).length >= 2 && chordOnly(rest)) {
          const lbl = pre.join(' ').replace(/:$/, '').toLowerCase();
          pushTag(lbl.charAt(0).toUpperCase() + lbl.slice(1), barLine(tidyRep(rest.trim())));
          line = null; break;
        }
      }
      if (line == null) continue;
    }
    const cc = colourChords(line);
    if (cc) { song.items.push({ type: 'line', text: cc }); continue; }
    // chords saved as plain text ("A C D E (x16)", "/ G - - - / C - - -") are drawn as chords (v1.60.1)
    if (!/\[/.test(line) && !hasColour(line) && chordOnly(line)) {
      if (isStrum(line)) song.items.push({ type: 'strum', text: strumText(tidyRep(line)) });
      else song.items.push({ type: 'line', text: barLine(tidyRep(line)) });
      continue;
    }
    song.items.push({ type: 'line', text: line });
  }
  stamp();
  // Standard layout (Muz): a row of chords at the top is the Intro, at the end it is the Ending.
  const real = song.items.map((it, k) => [it, k]).filter(([it]) => it.type !== 'blank' && it.type !== 'note');
  const name = (pos, label) => {
    const [it, k] = real[pos] || [];
    if (!it || it.type !== 'line' || !chordRow(it.text)) return;
    const before = real[pos - 1];
    if (before && before[0].type === 'tag' && !before[0].rest) return;   // it already has a section name
    song.items[k] = { type: 'tag', label, rest: it.text.trim(), src: it.src, rg: it.rg };
  };
  if (real.length > 1) { name(0, 'Intro'); name(real.length - 1, 'Ending'); }
  return song;
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// Colour marks in the text (v1.54.0): <red>STOP</red>, also blue, green, orange, purple, pink.
// They are taken out before anything is lined up; each letter remembers its colour.
const COLOURS = ['red', 'blue', 'green', 'orange', 'purple', 'pink'];
// <b>loud</b> makes words bold (v1.72.0, Muz); it works inside or around a colour.
const TAG_RE = new RegExp(`<(/?)(${COLOURS.join('|')}|b)>`, 'gi');
const hasColour = t => /<\/?[a-z]+>/i.test(t);
export const stripColours = t => (t || '').replace(TAG_RE, '');
function colourMap(text) {
  let plain = '', cur = null, b = false; const cols = [], bold = []; let last = 0, m;
  const take = part => { plain += part; for (let k = 0; k < part.length; k++) { cols.push(cur); bold.push(b); } };
  TAG_RE.lastIndex = 0;
  while ((m = TAG_RE.exec(text))) {
    take(text.slice(last, m.index));
    if (/^b$/i.test(m[2])) b = !m[1]; else cur = m[1] ? null : m[2].toLowerCase();
    last = m.index + m[0].length;
  }
  take(text.slice(last));
  return { plain, cols, bold };
}
// [*STOP], [*N.C.] (and a plain [N.C.]) = a note above the words, never transposed
const isAnn = s => /^\*/.test(s) || /^N\.?C\.?$/i.test(s);

// Split a line with [C] marks into segments: {t:'text'|'chord'|'rep', s, c (colour or null), b (bold), ann}
// rep = a repeat at the end of the line; raw = how it was typed
const repText = raw => '×' + /\d+/.exec(raw)[0];
function segments(text) {
  const { plain, cols, bold } = colourMap(text);
  const out = [];
  // text split where the colour changes
  const pushText = (a, b) => {
    let k = a;
    while (k < b) { let j = k; while (j < b && cols[j] === cols[k] && bold[j] === bold[k]) j++; out.push({ t: 'text', s: plain.slice(k, j), c: cols[k] || null, b: bold[k] }); k = j; }
  };
  let last = 0; const re = /\[([^\[\]]{1,14})\]/g; let m;
  while ((m = re.exec(plain))) {
    if (m.index > last) pushText(last, m.index);
    const v = m[1].trim();
    if (/^\*/.test(v) && loneRep(v.slice(1))) out.push({ t: 'chord', s: repText(v), raw: v.replace(/^\*\s*/, ''), c: cols[m.index] || null, ann: true });
    else if (isAnn(v)) out.push({ t: 'chord', s: v.replace(/^\*\s*/, ''), c: cols[m.index] || null, ann: true });
    else if (isChordTok(v)) out.push({ t: 'chord', s: v, c: cols[m.index] || null });
    else pushText(m.index, m.index + m[0].length);
    last = m.index + m[0].length;
  }
  if (last < plain.length) {
    const e = endRep(plain.slice(last));
    const at = e ? last + e.rest.length : plain.length;
    if (at > last) pushText(last, at);
    if (e) out.push({ t: 'rep', s: '×' + e.n, raw: plain.slice(at).trim(), c: cols[at] || null });
  }
  return out;
}

// A line of only chords and bar marks: "[G]  [D]  [Em]  [C]", "| [C#m] | % | x2"
function chordRow(text) {
  const segs = segments(text);
  return segs.some(s => s.t === 'chord') && segs.every(s => s.t !== 'text' || !s.s.trim() || s.s.trim().split(/\s+/).every(w => SYMBOL_RE.test(w) || NOTE_RE.test(w)));
}
// A chord stuck to a word ("[A]Lights", "a[C#m]way") means chords go above the words.
const glued = text => GLUED_RE.test(stripColours(text));
// a chord stuck inside a beat mark ("/__[Bm7]/", Spooky ending, v1.65.2) also means chords go above
const GLUED_RE = /\[[^\[\]]{1,14}\][A-Za-z'’_\/]|[A-Za-z'’_\/]\[[^\[\]]{1,14}\]/

// Rows of monospace runs. tr(chord) gives the chord in the key to show.
// A row: { kind, runs:[{col, s, st}], tag? } st: chord | sym | text | strum | note | x
// cwid(chord) = how many letter columns a chord takes (chords are bigger than the words).
function layoutRows(song, tr, inline, cwid = c => c.length) {
  const cc = c => Math.ceil(cwid(c));
  const rows = [];
  const repRun = (col, sg) => ({ col, s: sg.s, raw: sg.raw, st: 'rep', c: sg.c });
  const runLine = (text, rowKind) => {
    // chord-only / mixed text line: keep spacing, chords coloured, bar symbols coloured
    const segs = segments(text), runs = []; let col = 0;
    for (const sg of segs) {
      if (sg.t === 'chord') { const c = sg.ann ? sg.s : tr(sg.s); runs.push({ col, s: c, raw: sg.raw, st: 'chord', c: sg.c }); col += cc(c); continue; }
      if (sg.t === 'rep') { runs.push(repRun(col, sg)); col += cc(sg.s); continue; }
      const re = /\s+|[^\s]+/g; let m;
      while ((m = re.exec(sg.s))) {
        const w = m[0];
        if (!/\S/.test(w)) { col += w.length; continue; }
        if (loneRep(w)) { const x = { s: repText(w), raw: w, c: sg.c }; runs.push(repRun(col, x)); col += Math.max(w.length, cc(x.s)); continue; }
        const st = /^(\|+:?|:?\|+|%+|&+|\/+)$/.test(w) ? 'sym' : /^\(?(x\d+|\d+x|\d+)\)?$/i.test(w) ? 'x' : 'text';
        runs.push({ col, s: w, st, c: sg.c, b: sg.b }); col += w.length;
      }
    }
    return { kind: rowKind, runs, w: col };
  };
  const strumRow = (full, accent) => {
    const rep = endRep(full), text = rep ? rep.rest : full;
    const runs = [{ col: 0, s: 'Strum', st: 'strumL' }]; let col = 7;
    const pos = [];   // each word: where it starts in the text, its length, its column on the sheet
    // chords in a strum line are as big as the other chords (v1.57.0, Muz); still blue
    const re = /\S+/g; let m;
    while ((m = re.exec(text))) { const w = m[0], ch = isChordTok(w), c = ch ? tr(w) : w; pos.push({ i: m.index, n: w.length, col, dw: ch ? cc(c) : c.length }); runs.push({ col, s: c, st: ch ? 'strumC' : 'strum' }); col += (ch ? cc(c) : c.length) + 1; }
    if (rep) { const s = '×' + rep.n; runs.push(repRun(col, { s, raw: full.slice(text.length).trim() })); col += cc(s); }
    const row = { kind: 'strum', runs, w: col };
    if (!accent || !pos.length) return [row];
    // accents sit under the same strum letters (v1.61.0, Muz)
    const ar = []; let aw = 0;
    for (let j = 0; j < accent.length; j++) {
      if (accent[j] === ' ') continue;
      let k = 0; while (k + 1 < pos.length && pos[k + 1].i <= j) k++;
      const off = Math.max(0, j - pos[k].i), p = pos[k];
      // under a (bigger) chord letter: centred on it
      const c = off < p.n ? p.col + (p.dw - p.n) / 2 + off : p.col + p.dw + (off - p.n);
      ar.push({ col: c, s: accent[j], st: 'strum' }); aw = Math.max(aw, c + 1);
    }
    return [row, { kind: 'strum', runs: ar, w: aw }];
  };
  let done = 0, src = null, rg = null, sec = null;
  // sec = the section when all of it is repeated: its rows are kept on one page, like the lines of a repeat (v1.72.0)
  const stamp = () => { for (; done < rows.length; done++) { const r = rows[done]; if (r.src == null) r.src = src; r.rg = rg; r.sec = sec; } };
  for (const [n, it] of song.items.entries()) {
    stamp(); src = it.src; rg = it.rg || null;
    if (it.type === 'blank') { rows.push({ kind: 'blank' }); continue; }
    if (it.type === 'plain') { const t = stripColours(it.text); rows.push({ kind: 'lyric', runs: [{ col: 0, s: t, st: 'text' }], w: t.length }); continue; }
    if (it.type === 'note') { const t = stripColours(it.text); rows.push({ kind: 'note', runs: [{ col: 0, s: t, st: 'note' }], w: t.length }); continue; }
    if (it.type === 'strum') { rows.push(...strumRow(stripColours(it.text), it.accent && stripColours(it.accent))); if (it.accent) rows[rows.length - 1].src = it.accentSrc; continue; }
    if (it.type === 'tag') {
      sec = null;
      if (rows.length && rows[rows.length - 1].kind !== 'blank') { rows.push({ kind: 'blank' }); rg = null; stamp(); rg = it.rg || null; }   // a little space before each section
      sec = it.rep ? it : null;
      const r = it.rest ? (glued(it.rest) ? null : runLine(it.rest, 'tagline')) : null;
      // a coloured section name keeps its colour (blue [Verse], v1.61.3)
      const lm = colourMap(it.label), tagC = lm.cols.find(Boolean) || null;
      if (r) { r.tag = lm.plain; r.tagC = tagC; r.rep = it.rep; rows.push(r); }
      else { rows.push({ kind: 'tag', tag: lm.plain, tagC, rep: it.rep, runs: [], w: 0 }); if (it.rest) rows.push(...lyricRows(it.rest)); }
      continue;
    }
    if (it.lone) {
      // no blank line between the music and its ×2, unless more music follows straight after it
      const after = song.items[n + 1];
      if (!after || after.type === 'blank' || after.type === 'tag') while (rows.length > 1 && rows[rows.length - 1].kind === 'blank') { rows.pop(); done = Math.min(done, rows.length); }
      rows.push({ ...lyricRows(it.text)[0], lone: true });
      continue;
    }
    rows.push(...lyricRows(it.text));
  }
  stamp();
  function lyricRows(text) {
    const segs = segments(text);
    if (!segs.some(s => s.t === 'chord')) {
      const runs = []; let col = 0;
      for (const sg of segs) { const rep = sg.t === 'rep'; runs.push(rep ? repRun(col, sg) : { col, s: sg.s, st: 'text', c: sg.c, b: sg.b }); col += rep ? cc(sg.s) : sg.s.length; }
      return [{ kind: 'lyric', runs, w: col }];
    }
    if (!glued(text)) return [runLine(text, 'chords')];   // "| [C#m] | % |", "ring on [C#m]": chords stay in the line
    if (inline) {
      const runs = []; let col = 0;
      for (const sg of segs) { if (sg.t === 'rep') { runs.push(repRun(col, sg)); col += cc(sg.s); continue; } const s = sg.t === 'chord' ? `[${sg.ann ? sg.s : tr(sg.s)}]` : sg.s; runs.push({ col, s, raw: sg.raw, st: sg.t === 'chord' ? 'chord' : 'text', c: sg.c, b: sg.b }); col += sg.t === 'chord' ? cc(s) : s.length; }
      return [{ kind: 'lyric', runs, w: col }];
    }
    // chords above the words: pad the words when two chords would touch
    // the words keep their colours: one run per piece of text
    let lyric = '', cEnd = 0, rep = null; const cr = [], lr = [];
    for (const sg of segs) {
      if (sg.t === 'rep') { rep = repRun(Math.max(lyric.length, lyric.trim() ? 0 : cEnd + 1), sg); continue; }
      if (sg.t === 'text') { lr.push({ col: lyric.length, s: sg.s, st: 'text', c: sg.c, b: sg.b }); lyric += sg.s; continue; }
      const c = sg.ann ? sg.s : tr(sg.s);
      // two chords close together inside a word: the second one moves a little to the right rather
      // than breaking the word with "-" (v1.54.0: "al-ready" was hard to read)
      const need = cEnd + (cr.length ? 1 : 0) - lyric.length;
      const nextText = (segs[segs.indexOf(sg) + 1] || {}).s || '';
      if (need > 0 && need <= 4 && /\S$/.test(lyric) && /^\S/.test(nextText) && sg.t === 'chord') {
        cr.push({ col: cEnd + 1, s: c, raw: sg.raw, st: 'chord', c: sg.c });
        cEnd = cEnd + 1 + cc(c);
        continue;
      }
      if (lyric.length < cEnd + (cr.length ? 1 : 0)) {
        const pad = ''.padEnd(cEnd + 1 - lyric.length, lyric.length && /\S$/.test(lyric) && /^\S/.test(nextText) ? '-' : ' ');   // '-' only inside a word
        lr.push({ col: lyric.length, s: pad, st: 'text', c: null }); lyric += pad;
      }
      cr.push({ col: lyric.length, s: c, raw: sg.raw, st: 'chord', c: sg.c });
      cEnd = lyric.length + cc(c);
    }
    return [{ kind: 'chords', runs: cr, w: cEnd, pair: true }, { kind: 'lyric', runs: [...lr.filter(r => r.s.trim()), ...(rep ? [rep] : [])], w: rep ? rep.col + cc(rep.s) : lyric.length }];
  }
  return rows;
}

// ---------- drawing the PDF ----------
const A4 = [595.28, 841.89];
const M = { x: 42, top: 40, bottom: 36 };
// Chords: plain black Helvetica Bold, 1.2x the words (Muz, v1.47.1: bigger, black and clear)
const CH = 1.2;
const COL = { chord: rgb(0, 0, 0), strum: rgb(0.08, 0.38, 0.75), text: rgb(0.07, 0.07, 0.07), grey: rgb(0.38, 0.38, 0.4), tag: rgb(0.86, 0.86, 0.88), repeat: rgb(1, 0.98, 0.87) };
// Coloured words from the original keep their colour (v1.54.0, Muz: red stays red)
const PAL = { red: rgb(0.85, 0, 0), blue: rgb(0.08, 0.35, 0.8), green: rgb(0.05, 0.55, 0.25), orange: rgb(0.9, 0.45, 0), purple: rgb(0.5, 0.15, 0.65), pink: rgb(0.85, 0.15, 0.55) };
export const SIZES = { s: 10, m: 12, l: 14 };

function safe(font, s) {
  let out = '';
  for (const ch of s) { try { font.encodeText(ch); out += ch; } catch { out += ch === '’' || ch === '‘' ? "'" : ch === '“' || ch === '”' ? '"' : '?'; } }
  return out;
}

// The key a sheet is shown in. shift = semitones from the original key.
function trFor(shift, flats) { return shift ? c => transposeToken(c, shift, flats) : c => c; }

// All chords in the song (for guessing the key).
export function songChords(text) {
  const out = [];
  const song = parseSong(text);
  for (const it of song.items) {
    const t = it.text || it.rest || '';
    if (it.type === 'strum') { for (const w of t.split(/\s+/)) { const c = parseChord(w); if (c) out.push(c); } continue; }
    for (const s of segments(t)) if (s.t === 'chord') { const c = parseChord(s.s); if (c) out.push(c); }
  }
  return out;
}
export function originalKey(text) {
  const song = parseSong(text);
  const k = song.key && parseChord(song.key.replace(/\s.*$/, ''));
  if (k) return { key: { pc: k.root, minor: k.minor }, set: true };
  const g = guessKey(songChords(text));
  return g ? { key: g, set: false } : null;
}

// Make the sheet. opts: {size:'s'|'m'|'l'|'fit', cols:1|2, inline:bool}; key: {orig, to} as on songs.
// Dates on sheets show the year (Muz, v1.51.3). Sheets made before then said just "20 Dec": the app
// only existed from Dec 2026, so those are 2026.
const withYear = d => /\b\d{1,2} [A-Z][a-z]{2,3}$/.test(d) ? d + ' 2026' : d;
export async function makeSheetPdf(text, opts = {}, keyInfo = null, extra = {}) {
  const song = parseSong(text);
  const shift = keyInfo ? (((keyInfo.to == null ? 0 : keyInfo.to - keyInfo.orig.pc) % 12) + 12) % 12 : 0;
  const tk = keyInfo && keyInfo.orig ? { pc: keyInfo.to == null ? keyInfo.orig.pc : keyInfo.to, minor: keyInfo.orig.minor } : null;
  const flats = tk ? useFlats(tk.pc, tk.minor) : false;
  const doc = await PDFDocument.create();
  const F = { m: await doc.embedFont(StandardFonts.Courier), mb: await doc.embedFont(StandardFonts.CourierBold), h: await doc.embedFont(StandardFonts.Helvetica), hb: await doc.embedFont(StandardFonts.HelveticaBold), hi: await doc.embedFont(StandardFonts.HelveticaOblique) };
  const cwid = c => F.hb.widthOfTextAtSize(safe(F.hb, c), CH) / 0.6 + 0.15;
  const rows = layoutRows(song, trFor(shift, flats), !!opts.inline, cwid);
  // Widest row over every key, so a key change never changes the font size or the page breaks.
  let maxW = 1;
  for (let s = 0; s < 12; s++) for (const r of layoutRows(song, trFor(s, useFlats(((tk ? tk.pc : 0) + s) % 12, tk && tk.minor)), !!opts.inline, cwid)) maxW = Math.max(maxW, (r.w || 0) + (r.rg && opts.cols === 2 ? (r.rg.n > 9 ? 4 : 3) : 0));   // 2 columns: room for the bracket and ×4 between them
  const [W, H] = A4;
  const cols = opts.cols === 2 ? 2 : 1, gap = 22;
  const colW = (W - M.x * 2 - gap * (cols - 1)) / cols;
  const title = extra.name || song.title || 'Untitled';
  const artist = extra.name ? (extra.artist || '') : (song.artist || extra.artist || '');
  // Header style (design options for Muz, v1.47.1): 'A' plain, 'B' page pill, 'C' dark band. Title + page number on every page.
  const hdr = extra.hdr || 'A';
  const bandH = 34;
  const headH = (hdr === 'C' ? bandH + 6 : 22 + 14) + (artist || tk || song.capo || extra.date ? 18 : 0) + 10;
  // Later pages: music starts at the same height as on page 1 (Muz, v1.47.1)

  const plan = fs => {
    // groups that must stay together: a chord row + its words; a tag + the next group
    const lh = fs * 1.22;
    const big = r => r.runs && r.runs.some(x => x.st === 'chord' || x.st === 'strumC' || x.st === 'rep');
    // a section name gets its own grey band across the column; its music starts on the next line (Muz, v1.50.0)
    const hOf = r => r.kind === 'blank' ? fs * 1.5 : r.kind === 'tag' ? fs * 1.6 : r.tag ? fs * 1.6 + (big(r) ? fs * 1.42 : lh) : big(r) ? fs * 1.42 : lh;
    const groups = [];
    for (let i = 0; i < rows.length; i++) {
      const g = [rows[i]];
      if (rows[i].pair && rows[i + 1]) g.push(rows[++i]);
      if (rows[i].kind === 'tag' && rows[i + 1] && rows[i + 1].kind !== 'blank') { g.push(rows[++i]); if (rows[i].pair && rows[i + 1]) g.push(rows[++i]); }
      const h = g.reduce((a, r) => a + hOf(r), 0), last = groups[groups.length - 1];
      // an ×2 on its own line is never parted from the line above it, or from the one below when it comes first
      if (last && last.rows[0].kind !== 'blank' && (rows[i].lone || last.rows.every(r => r.lone)) && g[0].kind !== 'blank') { last.rows.push(...g); last.h += h; }
      else groups.push({ rows: g, h });
    }
    const R = H - M.top - M.bottom - headH;   // the music's height on a page: the same on every page
    const isBlank = g => g.rows.length === 1 && g.rows[0].kind === 'blank';
    const height = gs => gs.reduce((a, g) => a + g.h, 0);
    // Blocks (a verse, a chorus…) run from one blank line to the next. A block is never split
    // between columns or pages unless it is taller than a whole page (Muz).
    const blocks = [];
    for (const g of groups) {
      const last = blocks[blocks.length - 1];
      if (isBlank(g)) blocks.push({ gs: [g], blank: true });
      else if (last && !last.blank) last.gs.push(g); else blocks.push({ gs: [g] });
    }
    // Repeated lines, or a repeated section, with blank lines in them are kept together too when they
    // fit, so nobody has to turn back a page to play them again (v1.72.0, Muz).
    const rowsOf = b => b.gs.flatMap(g => g.rows), same = (a, b) => !!a && !!b && ((!!a.rg && a.rg === b.rg) || (!!a.sec && a.sec === b.sec));
    const units = [];
    for (const [k, b] of blocks.entries()) {
      const u = units[units.length - 1], before = blocks[k - 1], after = blocks[k + 1];
      const from = b.blank ? before : before && before.blank ? blocks[k - 2] : before, to = b.blank ? after : b;
      if (u && from && to && same(rowsOf(from).pop(), rowsOf(to)[0])) u.push(b); else units.push([b]);
    }
    const copy = S => ({ c: S.c, pages: S.pages.map(p => p.map(c => c.slice())) });
    const column = S => S.pages[S.pages.length - 1][S.c], used = S => height(column(S));
    const next = S => { if (S.c + 1 < cols) { S.c++; S.pages[S.pages.length - 1].push([]); } else { S.pages.push([[]]); S.c = 0; } };
    // gs that should stay together: in this column, else at the top of the next, else as they come
    const put = (S, gs) => {
      const h = height(gs);
      if (used(S) && used(S) + h > R && h <= R) next(S);
      for (const g of gs) { if (used(S) && used(S) + g.h > R) next(S); column(S).push(g); }
    };
    const putBlock = (S, b) => {
      if (b.blank) { if (used(S) && used(S) + b.gs[0].h <= R) column(S).push(b.gs[0]); return; }
      if (height(b.gs) <= R) { put(S, b.gs); return; }
      // taller than a page: at least its repeated lines stay together
      for (let i = 0; i < b.gs.length;) {
        const rg = b.gs[i].rows[0].rg; let j = i + 1;
        while (rg && j < b.gs.length && b.gs[j].rows[0].rg === rg) j++;
        put(S, b.gs.slice(i, j)); i = j;
      }
    };
    const putUnit = (S, u) => {
      if (u.length === 1 && (u[0].blank || height(u[0].gs) <= R)) return putBlock(S, u[0]);
      if (height(u.flatMap(b => b.gs)) <= R) return put(S, u.flatMap(b => b.gs));
      // too tall for a column: 2 columns of one page may still hold all of it
      const flat = T => { const n = T.pages.length; for (const b of u) putBlock(T, b); return T.pages.length === n; };
      if (cols > 1 && u.some(b => rowsOf(b).some(r => r.rg || r.sec)) && !flat(copy(S))) {
        const T = copy(S); T.pages.push([[]]); T.c = 0;
        if ((S.c || used(S)) && flat(copy(T))) { S.pages = T.pages; S.c = 0; }
      }
      if (!u.some(b => rowsOf(b).some(r => r.rg))) { for (const b of u) putBlock(S, b); return; }
      // too tall with the music joined to it: the repeated lines alone still stay together (v1.74.0, Muz)
      const parts = [];
      for (const g of u.flatMap(b => b.gs)) {
        const rg = g.rows[0].rg || null, last = parts[parts.length - 1], blank = isBlank(g);
        if (last && rg && last.rg === rg) { last.gs.push(g); continue; }
        if (last && !rg && !last.rg && !blank && !last.blank) last.gs.push(g); else parts.push({ gs: [g], rg, blank: blank && !rg });
      }
      for (const p of parts) {
        if (!p.rg || height(p.gs) <= R) { if (p.rg) put(S, p.gs); else putBlock(S, p); continue; }
        for (const g of p.gs) if (isBlank(g)) putBlock(S, { gs: [g], blank: true }); else put(S, [g]);
      }
    };
    const S = { pages: [[[]]], c: 0 };
    for (const u of units) putUnit(S, u);
    const { pages } = S;
    // a blank line left at the bottom of a column does nothing
    for (const pg of pages) for (const col of pg) while (col.length && isBlank(col[col.length - 1])) col.pop();
    return { pages, hOf };
  };
  const widthFs = colW / (maxW * 0.6);
  let fs;
  if (opts.size === 'fit') {
    fs = Math.min(16, widthFs);
    while (fs > 10 && plan(fs).pages.length > 1) fs -= 0.5;   // not below 10: still readable on stage
    if (plan(fs).pages.length > 1) {
      // too long for one page: the biggest size (up to M) that needs no more pages than size 9 would
      const least = plan(Math.min(9, widthFs)).pages.length;
      fs = Math.min(SIZES.m, widthFs);
      while (fs > 9 && plan(fs).pages.length > least) fs -= 0.5;
    }
  } else fs = Math.min(SIZES[opts.size] || SIZES.m, widthFs);
  fs = Math.max(6, fs);
  const { pages, hOf } = plan(fs);
  const cw = fs * 0.6;
  const subText = [artist, tk ? (shift ? `Key ${keyName(tk)} (transposed from ${keyName(keyInfo.orig)})` : `Key ${keyName(tk)}`) : '', song.capo && song.capo !== '0' ? `Capo ${song.capo}` : '', withYear(extra.date || '')].filter(Boolean).join('  ·  ');

  // where every letter and chord is drawn, so a tap on the preview finds its spot in the text (v1.61.5, exact since v1.68.0, Muz)
  const map = { W, H, pages: [] };
  const wide = (font, s, size) => font.widthOfTextAtSize(safe(font, s), size);
  const letters = (font, s, size, x) => { const out = []; for (const ch of s) { const w = wide(font, ch, size); if (/\S/.test(ch)) out.push({ k: 't', s: ch.toLowerCase(), a: x, b: x + w }); x += w; } return out; };
  // an ×2 leads to the x and the 2 as they were typed
  const repToks = (s, raw, size, x) => { const t = raw.replace(/[^x×\d]/gi, '').toLowerCase(), w = wide(F.hb, s, size) / t.length; return [...t].map((ch, k) => ({ k: 't', s: ch, a: x + k * w, b: x + (k + 1) * w })); };
  // Repeated lines: square brackets round them on a very light background, with a bold ×4 at the end of the last line
  // (v1.74.0, Muz). A repeat that runs on to another page or column leaves the brackets open there, and its ×4 is at its real end.
  const ends = new Map();
  for (const r of rows) if (r.rg && r.kind !== 'blank') { const e = ends.get(r.rg); if (e) e[1] = r; else ends.set(r.rg, [r, r]); }
  function drawRepeats(page, groups, x0, ci, top, hOf) {
    const spans = [];
    let y = top;
    for (const r of groups.flatMap(g => g.rows)) {
      const rh = hOf(r);
      if (r.rg && r.kind !== 'blank') {
        let b = spans[spans.length - 1];
        if (!b || b.rg !== r.rg) spans.push(b = { rg: r.rg, top: y, first: r, right: x0 });
        b.bot = y - rh; b.last = r; b.band = b.band || (!!r.tag && cols === 1);
        b.right = Math.max(b.right, r.tag && cols === 1 ? x0 + colW + 6 : x0 + (r.w || 0) * cw);
      }
      y -= rh;
    }
    const lines = spans.map(b => {
      const s = '×' + b.rg.n, th = 2.4, arm = fs * 0.45, left = x0 - 11, edge = ci === cols - 1 ? W - 8 : x0 + colW + gap - 13;
      const near = b.right + (b.band ? 1 : fs * 0.35), size = Math.max(fs * 0.9, Math.min(fs * 1.4, (edge - near - th - 3) / F.hb.widthOfTextAtSize(s, 1))), w = F.hb.widthOfTextAtSize(s, size);
      const right = Math.max(near, Math.min(b.right + fs * 0.9, edge - w - 3 - th));
      const y1 = b.top - fs * 0.05, y0 = b.bot + fs * 0.05;
      const starts = ends.get(b.rg)[0] === b.first, stops = ends.get(b.rg)[1] === b.last;
      page.drawRectangle({ x: left, y: y0, width: right + th - left, height: y1 - y0, color: COL.repeat });
      (map.repeats || (map.repeats = [])).push({ page: map.pages.length - 1, col: ci, n: b.rg.n, starts, stops, left, right: right + th, end: right + th + 3 + w, size, top: H - y1, bot: H - y0 });
      return () => {
        for (const [bx, ax] of [[left, left], [right, right + th - arm]]) {
          page.drawRectangle({ x: bx, y: y0, width: th, height: y1 - y0, color: COL.chord });
          if (starts) page.drawRectangle({ x: ax, y: y1 - th, width: arm, height: th, color: COL.chord });
          if (stops) page.drawRectangle({ x: ax, y: y0, width: arm, height: th, color: COL.chord });
        }
        if (stops) page.drawText(s, { x: right + th + 3, y: b.bot + fs * 0.2, size, font: F.hb, color: COL.chord });
      };
    });
    return () => lines.forEach(f => f());   // the brackets go on top of a grey band
  }
  pages.forEach((pcols, pi) => {
    const page = doc.addPage(A4);
    const mrows = []; map.pages.push(mrows);
    let top = H - M.top;
    const many = pages.length > 1, n = pages.length;
    const pgTxt = hdr === 'B' ? `Page ${pi + 1} of ${n}` : `${pi + 1} / ${n}`;
    const pgSize = hdr === 'B' ? 14 : 20;
    const pgFont = F.hb;
    const pgW = many ? pgFont.widthOfTextAtSize(pgTxt, pgSize) + (hdr === 'B' ? 20 : 0) : 0;
    const tMax = 22;
    let ts = tMax; while (ts > 12 && F.hb.widthOfTextAtSize(safe(F.hb, title), ts) > W - M.x * 2 - pgW - 16) ts -= 1;
    if (hdr === 'C') {
      page.drawRectangle({ x: M.x - 10, y: top - bandH, width: W - (M.x - 10) * 2, height: bandH, color: rgb(0.1, 0.1, 0.11) });
      page.drawText(safe(F.hb, title), { x: M.x, y: top - bandH + (bandH - ts * 0.72) / 2, size: ts, font: F.hb, color: rgb(1, 1, 1) });
      if (many) page.drawText(pgTxt, { x: W - M.x - pgW, y: top - bandH + (bandH - pgSize * 0.72) / 2, size: pgSize, font: pgFont, color: rgb(1, 0.78, 0.3) });
      if (pi === 0 && subText) page.drawText(safe(F.h, subText), { x: M.x, y: top - bandH - 6 - 13, size: 12, font: F.h, color: COL.grey });
      top -= headH;
    } else {
      page.drawText(safe(F.hb, title), { x: M.x, y: top - ts, size: ts, font: F.hb, color: COL.text });
      if (many) {
        if (hdr === 'B') {
          page.drawRectangle({ x: W - M.x - pgW, y: top - 22 - 3, width: pgW, height: 26, color: rgb(0.15, 0.15, 0.17) });
          page.drawText(pgTxt, { x: W - M.x - pgW + 10, y: top - 22 + 4, size: pgSize, font: pgFont, color: rgb(1, 1, 1) });
        } else page.drawText(pgTxt, { x: W - M.x - pgW, y: top - 20, size: pgSize, font: pgFont, color: COL.text });
      }
      if (pi === 0) {
        // a line under the title, artist / key / date just under it (Muz, v1.50.0)
        page.drawLine({ start: { x: M.x, y: top - 30 }, end: { x: W - M.x, y: top - 30 }, thickness: 0.8, color: COL.grey });
        if (subText) page.drawText(safe(F.h, subText), { x: M.x, y: top - 22 - 8 - 18, size: 12, font: F.h, color: COL.grey });
        top -= headH;
      } else {
        page.drawLine({ start: { x: M.x, y: top - 28 }, end: { x: W - M.x, y: top - 28 }, thickness: 0.8, color: COL.grey });
        top -= headH;
      }
    }
    pcols.forEach((groups, ci) => {
      const x0 = M.x + ci * (colW + gap);
      let y = top;
      const drawBrackets = drawRepeats(page, groups, x0, ci, top, hOf);
      for (const g of groups) for (let gi = 0; gi < g.rows.length; gi++) {
        const r = g.rows[gi];
        const rh = hOf(r);
        const spot = { top: H - y, bot: H - y + rh, x0, x1: x0 + colW, line: r.src, over: r.kind === 'chords' && !!r.pair, toks: [] };
        if (r.kind !== 'blank') mrows.push(spot);
        // a chord row sits close to its own words below (Muz, v1.61.1): lower in its row, clear of the letters
        const base = y - rh + fs * (r.pair && r.kind === 'chords' ? 0.12 : 0.32);
        let x = x0;
        if (r.tag) {
          // grey band right across the column; the word lines up with the left edge of the words and chords
          const bh = fs * 1.35, by = y - fs * 0.15 - bh;
          page.drawRectangle({ x: x0 - 6, y: by, width: colW + 12, height: bh, color: COL.tag });
          // as big as the chords, so it stands out over the words (v1.76.0, Muz). The band keeps its height, so no line
          // or page break moves. A long name in a narrow column is made to fit.
          const rs = r.rep ? '×' + r.rep : '', room = colW / (wide(F.hb, r.tag, CH) + (rs ? wide(F.hb, rs, 1.3) + 0.6 : 0));
          const k = Math.min(1, room / fs), ns = fs * CH * k, ny = by + fs * 0.27;
          page.drawText(safe(F.hb, r.tag), { x: x0, y: ny, size: ns, font: F.hb, color: r.tagC && PAL[r.tagC] ? PAL[r.tagC] : COL.text });
          const name = letters(F.hb, r.tag, ns, x0);
          if (r.rep) {   // the whole section is repeated: seen before the first note of it (v1.72.0, Muz)
            const size = fs * 1.3 * k, rx = x0 + wide(F.hb, r.tag, ns) + fs * 0.6 * k;
            page.drawText(rs, { x: rx, y: ny, size, font: F.hb, color: COL.chord });
            name.push(...repToks(rs, 'x' + r.rep, size, rx));
          }
          if (r.kind === 'tag') { spot.toks = name; y -= rh; continue; }
          mrows.splice(-1, 0, { ...spot, bot: spot.top + fs * 1.6, toks: name }); spot.top += fs * 1.6;
        }
        for (const run of r.runs || []) {
          const st = run.st;
          const font = run.b && st === 'text' ? F.mb : st === 'rep' ? F.hb : st === 'chord' || st === 'strumC' ? F.hb : st === 'sym' || st === 'strum' || st === 'strumL' || st === 'x' ? F.mb : st === 'note' ? F.hi : F.m;
          const color = run.c && PAL[run.c] ? PAL[run.c] : st === 'chord' || st === 'sym' || st === 'rep' ? COL.chord : st === 'strum' || st === 'strumL' || st === 'strumC' ? COL.strum : st === 'note' ? COL.grey : COL.text;
          const big = st === 'chord' || st === 'strumC', size = st === 'note' ? fs * 0.95 : big || st === 'rep' ? fs * CH : fs, rx = x + run.col * cw;
          page.drawText(safe(font, run.s), { x: rx, y: base, size, font, color });
          if (big) spot.toks.push({ k: 'c', s: run.raw || run.s.replace(/^\[|\]$/g, ''), a: rx, b: rx + wide(font, run.s, size) });
          else if (st === 'rep') spot.toks.push(...repToks(run.s, run.raw, size, rx));
          else if (st !== 'strumL') spot.toks.push(...letters(font, run.s, size, rx));
        }
        y -= rh;
      }
      drawBrackets();
    });
  });
  const bytes = await doc.save();
  return { bytes, pageCount: pages.length, fs, map };
}

// Draw a pasted song again in its current key (after a key change) and save it. The PDF and the song
// are saved as one step, with any other steps given, so neither can be there without the other (v1.69.0).
// changes: new values for the song. The song itself only changes once everything is saved.
export async function rebuildSheet(target, changes = {}, steps = []) {
  const song = { ...target, ...changes, updatedAt: Date.now() }, cp = song.chordpro;
  const { bytes } = await makeSheetPdf(cp.text, cp.opts, song.key && song.key.orig ? song.key : null, { name: song.name, artist: song.artist, date: cp.date });
  const { db } = await import('./db.js');
  const { inspectPdf, forgetDoc } = await import('./pdfrender.js');
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const info = await inspectPdf(buf);
  song.pageCount = info.pageCount; song.pageSizes = info.pageSizes;
  await db.batch([...steps, ['pdfs', { id: song.id, data: buf }], ['songs', song]]);
  forgetDoc(song.id);
  Object.assign(target, song);
}

export { songShift, targetKey };

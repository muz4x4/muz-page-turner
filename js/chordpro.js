// Paste chords: turn chords pasted from a website (or a ChordPro .cho/.pro file) into a standard
// sheet. The song is kept as ChordPro-style text (song.chordpro.text, in its ORIGINAL key) and drawn
// to a PDF with pdf-lib: same font, sizes, section tags and chord colour on every song.
// A key change rewrites the chords and draws the PDF again (nothing is painted over the page).
// Pints style is kept: bar lines | C#m | % | & |, x2, strum lines (blue, own line), inline [A]lyric.
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib/pdf-lib.esm.min.js';
import { parseChord, looksLikeChords, NOTE_RE, ACCENT_RE, transposeToken, guessKey, keyName, songShift, targetKey, useFlats } from './transpose.js';

const SYMBOL_RE = /^(\|+:?|:?\|+|\/+|x\d+|\d+x|x+|[-–—−.]+|>+|N\.?C\.?|\(|\)|%+|&+|:|\*+|\d+)$/i;
const SECTION_RE = /^\s*[\[(]?\s*(intro|verse|chorus|pre[- ]?chorus|post[- ]?chorus|bridge|outro|solo|guitar solo|instrumental|interlude|tag|coda|end(?:ing)?|break|riff|refrain|hook|middle ?8|turnaround|vamp|link)(\s*\d+)?\s*[\])]?\s*:?/i;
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
  const ts = toks(line);
  return ts.length > 0 && looksLikeChords(ts.map(x => x.t));
}
// a strum line has x's, or dashes without slash beats ("/ G - - - / C - - -" is a chord line, v1.60.0)
const isStrum = line => chordOnly(line) && (toks(line).some(x => /^x+$/i.test(x.t)) || (toks(line).some(x => /^[-–—]+$/.test(x.t)) && !toks(line).some(x => /^\/+$/.test(x.t))));
const hasBar = line => /\|/.test(line) || /(^|\s)[%&/](\s|$)/.test(line);   // "/ G - - - / C" counts too
const hasInline = line => /\[([^\[\]\s]{1,10})\]/.test(line) && [...line.matchAll(/\[([^\[\]\s]{1,10})\]/g)].some(m => isChordTok(m[1]));
const isChordPro = text => /^\s*\{\s*(title|t|start_of_[a-z]+|soc|sov|artist|subtitle|st|key)\s*(:[^}]*)?\}/im.test(text);

function sectionLabel(line) {
  const m = SECTION_RE.exec(line);
  if (!m) return null;
  const word = m[1].replace(/\s+/g, ' ');
  const label = word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() + (m[2] ? ' ' + m[2].trim() : '');
  const rest = line.slice(m[0].length).trim();
  // "Verse" on its own, "[Verse 1]", "INTRO: |C#m |%", "Bridge (quiet) |F#m": the word must be the start of the line
  // and followed by nothing, a colon/bracket, chords or a short note in brackets.
  const closed = /[\]):]\s*$/.test(m[0]) || !rest || /^\(/.test(rest) || chordOnly(rest.replace(/^\([^)]*\)\s*/, '')) || hasInline(rest);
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
// Bar lines from The Pints "|C#m |% |&  |A B | x2" -> "| [C#m] | % | & | [A] [B] | x2" (evenly spaced).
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

// Put chords from a chord line (by column) into the lyric line as [C] marks.
function mergeLine(chordLine, lyric) {
  // other words in the chord line ("(3)", "STOP", "(hold)") go above the words too, as notes [*(3)] (v1.60.0)
  const cs = toks(chordLine).filter(x => !/^[-–—−.\/]+$/.test(x.t));
  let out = lyric;
  if (out.length < cs[cs.length - 1].i) out = out.padEnd(cs[cs.length - 1].i, ' ');
  for (let k = cs.length - 1; k >= 0; k--) out = out.slice(0, cs[k].i) + (isChordTok(cs[k].t) ? `[${cs[k].t}]` : `[*${cs[k].t}]`) + out.slice(cs[k].i);
  return out.replace(/\s+$/, '');
}

// ---------- plain text (chord website / Pints style) -> ChordPro ----------
export function toChordPro(raw, { name = '', artist = '', fromPdf = false } = {}) {
  let text = normAcc(raw.replace(/\r\n?/g, '\n').replace(/\t/g, '        ').replace(/\u00a0/g, ' '));
  const info = { name, artist, key: '', capo: '', dropped: [], chordLines: 0, sections: 0 };
  if (isChordPro(text)) return fromChordPro(text, info);
  let lines = text.split('\n').map(l => l.replace(/\s+$/, ''));
  const isContent = l => chordOnly(l) || hasInline(l) || !!sectionLabel(l) || /^\s*strum\s*:/i.test(l);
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
    if (JUNK_RE.test(t) && !chordOnly(t) && !hasInline(t) && t.length < 60 && /★|rating|views|log ?in|report|last update|contributor/i.test(t)) { info.dropped.push(t); continue; }
    if (meta(t)) continue;
    let m;
    if ((m = /^\s*strum(?:ming)?\s*(?:pattern)?\s*:?\s*(.*)$/i.exec(t)) && m[1]) { out.push(`{strum: ${strumText(m[1])}}`); info.chordLines++; continue; }
    const sec = sectionLabel(t);
    if (sec) {
      info.sections++;
      const dir = `{start_of_${sec.kind}: ${sec.label}}`;
      if (!sec.rest) { out.push(dir); continue; }
      if (hasInline(sec.rest)) { out.push(dir, sec.rest); info.chordLines++; continue; }
      const note = (/^\([^)]*\)/.exec(sec.rest) || [''])[0];
      const body = sec.rest.slice(note.length).trim();
      if (body && isStrum(body)) { out.push(dir + (note ? ' ' + note : ''), `{strum: ${strumText(body)}}`); info.chordLines++; continue; }
      const content = body && chordOnly(body) ? barLine(body) : bracketChords(body, false);
      if (content !== body || chordOnly(body)) info.chordLines++;
      out.push(`${dir} ${note ? note + ' ' : ''}${content}`.trimEnd());
      continue;
    }
    if (TAB_RE.test(l) || KEEP_RE.test(l)) { out.push(l); continue; }
    if (chordOnly(l)) {
      info.chordLines++;
      if (isStrum(l)) {
        out.push(`{strum: ${strumText(l)}}`);
        if (lines[i + 1] && ACCENT_RE.test(lines[i + 1])) { out.push(alignAccent(l, lines[i + 1]) || ' '); from[out.length - 1] = ++i; }
        continue;
      }
      const next = lines[i + 1];
      if (!hasBar(l) && next && next.trim() && !chordOnly(next) && !sectionLabel(next.trim()) && !hasInline(next) && !/^\s*strum/i.test(next)) {
        out.push(mergeLine(l, next)); from[out.length - 1] = { chords: i, words: ++i }; continue;
      }
      out.push(hasBar(l) ? barLine(l) : bracketChords(l, true));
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
  for (const l of text.split('\n')) {
    if (/\{\s*(start_of_|so[cvb]\b)/i.test(l)) info.sections++;
    if (hasInline(l) || /\{\s*strum/i.test(l)) info.chordLines++;
  }
  info.text = text.replace(/\s+$/, '');
  info.from = info.text.split('\n').map((l, i) => i);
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
  const stamp = () => { for (let k = song.items.length - 1; k >= 0 && song.items[k].src == null; k--) song.items[k].src = at; };
  for (const raw of text.split('\n')) {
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
      song.items.push({ type: 'tag', label, rest: r0 && !/\[/.test(r0) && !hasColour(r0) && chordOnly(r0) ? barLine(r0) : r0 });
      continue;
    }
    if (strum != null) { song.items.push({ type: 'strum', text: strum }); continue; }
    if (note != null) { song.items.push({ type: 'note', text: note }); continue; }
    if (!line.trim()) { song.items.push({ type: 'blank' }); continue; }
    // "> > .   > >" straight under a strum line belongs to it, letter for letter (v1.61.0)
    const lastIt = song.items[song.items.length - 1];
    if (lastIt && lastIt.type === 'strum' && lastIt.accent == null && ACCENT_RE.test(line)) { lastIt.accent = line; lastIt.accentSrc = at; continue; }
    // a leftover title line at the top ("Hurts so Good" under the sheet's own title) is not drawn twice (v1.61.3)
    if (song.title && !song.items.some(x => x.type !== 'blank') && fuzzyTitle(stripColours(line)) === fuzzyTitle(song.title)) continue;
    // directions in capitals or starting with Repeat: "VERSE II", "INTRO TO END", "Repeat Intro G X2" -> a band (Muz, v1.61.3)
    const dir = !hasInline(line) && direction(stripColours(line).trim());
    if (dir) { song.items.push({ type: 'tag', label: dir.label, rest: dir.rest }); continue; }
    let sec = !hasInline(line) && sectionLabel(line.trim());
    if (!sec && hasColour(line) && !hasInline(stripColours(line))) {
      // "<blue>[Verse</blue>]": the section name keeps its colour (v1.61.3)
      const cm = colourMap(line.trim()), s2 = sectionLabel(cm.plain), c = cm.cols.find(Boolean);
      if (s2) { sec = s2; if (c) sec = { ...s2, label: `<${c}>${s2.label}</${c}>` }; }
    }
    if (sec && sec.rest.length < 50) { song.items.push({ type: 'tag', label: sec.label, rest: chordOnly(sec.rest) ? barLine(sec.rest) : sec.rest }); continue; }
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
          song.items.push({ type: 'tag', label: lbl.charAt(0).toUpperCase() + lbl.slice(1), rest: barLine(rest.trim()) });
          line = null; break;
        }
      }
      if (line == null) continue;
    }
    // chords saved as plain text ("A C D E (x16)", "/ G - - - / C - - -") are drawn as chords (v1.60.1)
    if (!/\[/.test(line) && !hasColour(line) && chordOnly(line)) {
      if (isStrum(line)) song.items.push({ type: 'strum', text: strumText(line) });
      else song.items.push({ type: 'line', text: barLine(line) });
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
    song.items[k] = { type: 'tag', label, rest: it.text.trim(), src: it.src };
  };
  if (real.length > 1) { name(0, 'Intro'); name(real.length - 1, 'Ending'); }
  return song;
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// Colour marks in the text (v1.54.0): <red>STOP</red>, also blue, green, orange, purple, pink.
// They are taken out before anything is lined up; each letter remembers its colour.
const COLOURS = ['red', 'blue', 'green', 'orange', 'purple', 'pink'];
const TAG_RE = new RegExp(`<(/?)(${COLOURS.join('|')})>`, 'gi');
const hasColour = t => /<\/?[a-z]+>/i.test(t);
export const stripColours = t => (t || '').replace(TAG_RE, '');
function colourMap(text) {
  let plain = '', cur = null; const cols = []; let last = 0, m;
  TAG_RE.lastIndex = 0;
  while ((m = TAG_RE.exec(text))) {
    const part = text.slice(last, m.index);
    plain += part; for (let k = 0; k < part.length; k++) cols.push(cur);
    cur = m[1] ? null : m[2].toLowerCase();
    last = m.index + m[0].length;
  }
  const part = text.slice(last); plain += part; for (let k = 0; k < part.length; k++) cols.push(cur);
  return { plain, cols };
}
// [*STOP], [*N.C.] (and a plain [N.C.]) = a note above the words, never transposed
const isAnn = s => /^\*/.test(s) || /^N\.?C\.?$/i.test(s);

// Split a line with [C] marks into segments: {t:'text'|'chord', s, c (colour or null), ann}
function segments(text) {
  const { plain, cols } = colourMap(text);
  const out = [];
  // text split where the colour changes
  const pushText = (a, b) => {
    let k = a;
    while (k < b) { let j = k; while (j < b && cols[j] === cols[k]) j++; out.push({ t: 'text', s: plain.slice(k, j), c: cols[k] || null }); k = j; }
  };
  let last = 0; const re = /\[([^\[\]]{1,14})\]/g; let m;
  while ((m = re.exec(plain))) {
    if (m.index > last) pushText(last, m.index);
    const v = m[1].trim();
    if (isAnn(v)) out.push({ t: 'chord', s: v.replace(/^\*\s*/, ''), c: cols[m.index] || null, ann: true });
    else if (isChordTok(v)) out.push({ t: 'chord', s: v, c: cols[m.index] || null });
    else pushText(m.index, m.index + m[0].length);
    last = m.index + m[0].length;
  }
  if (last < plain.length) pushText(last, plain.length);
  return out;
}

// A line of only chords and bar marks: "[G]  [D]  [Em]  [C]", "| [C#m] | % | x2"
function chordRow(text) {
  const segs = segments(text);
  return segs.some(s => s.t === 'chord') && segs.every(s => s.t === 'chord' || !s.s.trim() || s.s.trim().split(/\s+/).every(w => SYMBOL_RE.test(w) || NOTE_RE.test(w)));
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
  const runLine = (text, rowKind) => {
    // chord-only / mixed text line: keep spacing, chords coloured, bar symbols coloured
    const segs = segments(text), runs = []; let col = 0;
    for (const sg of segs) {
      if (sg.t === 'chord') { const c = sg.ann ? sg.s : tr(sg.s); runs.push({ col, s: c, st: 'chord', c: sg.c }); col += cc(c); continue; }
      const re = /\s+|[^\s]+/g; let m;
      while ((m = re.exec(sg.s))) {
        const w = m[0];
        if (!/\S/.test(w)) { col += w.length; continue; }
        const st = /^(\|+:?|:?\|+|%+|&+|\/+)$/.test(w) ? 'sym' : /^\(?(x\d+|\d+x|\d+)\)?$/i.test(w) ? 'x' : 'text';
        runs.push({ col, s: w, st, c: sg.c }); col += w.length;
      }
    }
    return { kind: rowKind, runs, w: col };
  };
  const strumRow = (text, accent) => {
    const runs = [{ col: 0, s: 'Strum', st: 'strumL' }]; let col = 7;
    const pos = [];   // each word: where it starts in the text, its length, its column on the sheet
    // chords in a strum line are as big as the other chords (v1.57.0, Muz); still blue
    const re = /\S+/g; let m;
    while ((m = re.exec(text))) { const w = m[0], ch = isChordTok(w), c = ch ? tr(w) : w; pos.push({ i: m.index, n: w.length, col, dw: ch ? cc(c) : c.length }); runs.push({ col, s: c, st: ch ? 'strumC' : 'strum' }); col += (ch ? cc(c) : c.length) + 1; }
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
  let done = 0, src = null;
  const stamp = () => { for (; done < rows.length; done++) if (rows[done].src == null) rows[done].src = src; };
  for (const it of song.items) {
    stamp(); src = it.src;
    if (it.type === 'blank') { rows.push({ kind: 'blank' }); continue; }
    if (it.type === 'plain') { const t = stripColours(it.text); rows.push({ kind: 'lyric', runs: [{ col: 0, s: t, st: 'text' }], w: t.length }); continue; }
    if (it.type === 'note') { const t = stripColours(it.text); rows.push({ kind: 'note', runs: [{ col: 0, s: t, st: 'note' }], w: t.length }); continue; }
    if (it.type === 'strum') { rows.push(...strumRow(stripColours(it.text), it.accent && stripColours(it.accent))); if (it.accent) rows[rows.length - 1].src = it.accentSrc; continue; }
    if (it.type === 'tag') {
      if (rows.length && rows[rows.length - 1].kind !== 'blank') rows.push({ kind: 'blank' });   // a little space before each section
      const r = it.rest ? (glued(it.rest) ? null : runLine(it.rest, 'tagline')) : null;
      // a coloured section name keeps its colour (blue [Verse], v1.61.3)
      const lm = colourMap(it.label), tagC = lm.cols.find(Boolean) || null;
      if (r) { r.tag = lm.plain; r.tagC = tagC; rows.push(r); }
      else { rows.push({ kind: 'tag', tag: lm.plain, tagC, runs: [], w: 0 }); if (it.rest) rows.push(...lyricRows(it.rest)); }
      continue;
    }
    rows.push(...lyricRows(it.text));
  }
  stamp();
  function lyricRows(text) {
    const segs = segments(text);
    if (!segs.some(s => s.t === 'chord')) {
      const runs = []; let col = 0;
      for (const sg of segs) { runs.push({ col, s: sg.s, st: 'text', c: sg.c }); col += sg.s.length; }
      return [{ kind: 'lyric', runs, w: col }];
    }
    if (!glued(text)) return [runLine(text, 'chords')];   // "| [C#m] | % |", "ring on [C#m]": chords stay in the line
    if (inline) {
      const runs = []; let col = 0;
      for (const sg of segs) { const s = sg.t === 'chord' ? `[${sg.ann ? sg.s : tr(sg.s)}]` : sg.s; runs.push({ col, s, st: sg.t === 'chord' ? 'chord' : 'text', c: sg.c }); col += sg.t === 'chord' ? cc(s) : s.length; }
      return [{ kind: 'lyric', runs, w: col }];
    }
    // chords above the words: pad the words when two chords would touch
    // the words keep their colours: one run per piece of text
    let lyric = '', cEnd = 0; const cr = [], lr = [];
    for (const sg of segs) {
      if (sg.t === 'text') { lr.push({ col: lyric.length, s: sg.s, st: 'text', c: sg.c }); lyric += sg.s; continue; }
      const c = sg.ann ? sg.s : tr(sg.s);
      // two chords close together inside a word: the second one moves a little to the right rather
      // than breaking the word with "-" (v1.54.0: "al-ready" was hard to read)
      const need = cEnd + (cr.length ? 1 : 0) - lyric.length;
      const nextText = (segs[segs.indexOf(sg) + 1] || {}).s || '';
      if (need > 0 && need <= 4 && /\S$/.test(lyric) && /^\S/.test(nextText) && sg.t === 'chord') {
        cr.push({ col: cEnd + 1, s: c, st: 'chord', c: sg.c });
        cEnd = cEnd + 1 + cc(c);
        continue;
      }
      if (lyric.length < cEnd + (cr.length ? 1 : 0)) {
        const pad = ''.padEnd(cEnd + 1 - lyric.length, lyric.length && /\S$/.test(lyric) && /^\S/.test(nextText) ? '-' : ' ');   // '-' only inside a word
        lr.push({ col: lyric.length, s: pad, st: 'text', c: null }); lyric += pad;
      }
      cr.push({ col: lyric.length, s: c, st: 'chord', c: sg.c });
      cEnd = lyric.length + cc(c);
    }
    return [{ kind: 'chords', runs: cr, w: cEnd, pair: true }, { kind: 'lyric', runs: lr.filter(r => r.s.trim()), w: lyric.length }];
  }
  return rows;
}

// ---------- drawing the PDF ----------
const A4 = [595.28, 841.89];
const M = { x: 42, top: 40, bottom: 36 };
// Chords: plain black Helvetica Bold, 1.2x the words (Muz, v1.47.1: bigger, black and clear)
const CH = 1.2;
const COL = { chord: rgb(0, 0, 0), strum: rgb(0.08, 0.38, 0.75), text: rgb(0.07, 0.07, 0.07), grey: rgb(0.38, 0.38, 0.4), tag: rgb(0.86, 0.86, 0.88) };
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
  for (let s = 0; s < 12; s++) for (const r of layoutRows(song, trFor(s, useFlats(((tk ? tk.pc : 0) + s) % 12, tk && tk.minor)), !!opts.inline, cwid)) maxW = Math.max(maxW, r.w || 0);
  const [W, H] = A4;
  const cols = opts.cols === 2 ? 2 : 1, gap = 22;
  const colW = (W - M.x * 2 - gap * (cols - 1)) / cols;
  const title = extra.name || song.title || 'Untitled';
  const artist = extra.name ? (extra.artist || '') : (song.artist || extra.artist || '');
  // Header style (design options for Muz, v1.47.1): 'A' plain, 'B' page pill, 'C' dark band. Title + page number on every page.
  const hdr = extra.hdr || 'A';
  const bandH = 34;
  const headH = (hdr === 'C' ? bandH + 6 : 22 + 14) + (artist || tk || song.capo ? 18 : 0) + 10;
  // Later pages: music starts at the same height as on page 1 (Muz, v1.47.1)
  const head2H = headH;

  const plan = fs => {
    // groups that must stay together: a chord row + its words; a tag + the next group
    const lh = fs * 1.22;
    const big = r => r.runs && r.runs.some(x => x.st === 'chord' || x.st === 'strumC');
    // a section name gets its own grey band across the column; its music starts on the next line (Muz, v1.50.0)
    const hOf = r => r.kind === 'blank' ? fs * 1.5 : r.kind === 'tag' ? fs * 1.6 : r.tag ? fs * 1.6 + (big(r) ? fs * 1.42 : lh) : big(r) ? fs * 1.42 : lh;
    const groups = [];
    for (let i = 0; i < rows.length; i++) {
      const g = [rows[i]];
      if (rows[i].pair && rows[i + 1]) g.push(rows[++i]);
      if (rows[i].kind === 'tag' && rows[i + 1] && rows[i + 1].kind !== 'blank') { g.push(rows[++i]); if (rows[i].pair && rows[i + 1]) g.push(rows[++i]); }
      groups.push({ rows: g, h: g.reduce((a, r) => a + hOf(r), 0) });
    }
    const pages = [[[]]]; let c = 0;
    const room = p => H - M.top - M.bottom - (p === 0 ? headH : head2H);
    const isBlank = g => g.rows.length === 1 && g.rows[0].kind === 'blank';
    // Blocks (a verse, a chorus…) run from one blank line to the next. A block is never split
    // between columns or pages unless it is taller than a whole page (Muz).
    const blocks = [];
    for (const g of groups) {
      if (isBlank(g)) { blocks.push({ gs: [g], h: g.h, blank: true }); continue; }
      const last = blocks[blocks.length - 1];
      if (last && !last.blank) { last.gs.push(g); last.h += g.h; } else blocks.push({ gs: [g], h: g.h });
    }
    const next = () => { if (c + 1 < cols) { c++; pages[pages.length - 1].push([]); } else { pages.push([[]]); c = 0; } };
    const used = () => pages[pages.length - 1][c].reduce((a, x) => a + x.h, 0);
    for (const b of blocks) {
      if (b.blank) { if (used() && used() + b.h <= room(pages.length - 1)) pages[pages.length - 1][c].push(b.gs[0]); continue; }
      if (used() && used() + b.h > room(pages.length - 1) && b.h <= room(pages.length)) next();
      for (const g of b.gs) {
        if (used() && used() + g.h > room(pages.length - 1)) next();
        pages[pages.length - 1][c].push(g);
      }
    }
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
      top -= pi === 0 ? headH : head2H;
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
        top -= head2H;
      }
    }
    pcols.forEach((groups, ci) => {
      const x0 = M.x + ci * (colW + gap);
      let y = top;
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
          page.drawText(safe(F.hb, r.tag), { x: x0, y: by + fs * 0.38, size: fs * 0.95, font: F.hb, color: r.tagC && PAL[r.tagC] ? PAL[r.tagC] : COL.text });
          const name = letters(F.hb, r.tag, fs * 0.95, x0);
          if (r.kind === 'tag') { spot.toks = name; y -= rh; continue; }
          mrows.splice(-1, 0, { ...spot, bot: spot.top + fs * 1.6, toks: name }); spot.top += fs * 1.6;
        }
        for (const run of r.runs || []) {
          const st = run.st;
          const font = st === 'chord' || st === 'strumC' ? F.hb : st === 'sym' || st === 'strum' || st === 'strumL' || st === 'x' ? F.mb : st === 'note' ? F.hi : F.m;
          const color = run.c && PAL[run.c] ? PAL[run.c] : st === 'chord' || st === 'sym' ? COL.chord : st === 'strum' || st === 'strumL' || st === 'strumC' ? COL.strum : st === 'note' ? COL.grey : COL.text;
          const big = st === 'chord' || st === 'strumC', size = st === 'note' ? fs * 0.95 : big ? fs * CH : fs, rx = x + run.col * cw;
          page.drawText(safe(font, run.s), { x: rx, y: base, size, font, color });
          if (big) spot.toks.push({ k: 'c', s: run.s.replace(/^\[|\]$/g, ''), a: rx, b: rx + wide(font, run.s, size) });
          else if (st !== 'strumL') spot.toks.push(...letters(font, run.s, size, rx));
        }
        y -= rh;
      }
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

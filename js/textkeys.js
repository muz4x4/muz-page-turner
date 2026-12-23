// The arrow keys in the words box, with and without Shift, as any text editor does it (v1.90.0, Muz). The words box works it
// out here instead of leaving it to Safari: Safari's own keys scroll the whole page (v1.79.1), and asking Safari to do
// it from a script forgets the column when the highlight goes up or down past a short line.
//
// s = { anchor, head, col }: where the highlight began, its moving end, and the column to keep going up and down (or null).
// Lines are never wrapped in the words box, so a line on the screen is a line of the text.
const WORD = /[\p{L}\p{N}\p{M}_'’]/u;
const lineStart = (t, i) => t.lastIndexOf('\n', i - 1) + 1;
const lineEnd = (t, i) => { const e = t.indexOf('\n', i); return e < 0 ? t.length : e; };

// One letter on, or back: never into the middle of an accented letter or an emoji
function step(t, i, on) {
  if (on ? i >= t.length : i <= 0) return i;
  const a = lineStart(t, i), e = lineEnd(t, i);
  if (on ? i === e : i === a) return on ? i + 1 : i - 1;
  const part = on ? t.slice(i, e) : t.slice(a, i);
  const all = typeof Intl !== 'undefined' && Intl.Segmenter ? [...new Intl.Segmenter().segment(part)].map(x => x.segment) : [...part];
  return on ? i + all[0].length : i - all[all.length - 1].length;
}
function word(t, i, on) {
  const at = k => (on ? t[k] : t[k - 1]), go = on ? 1 : -1, more = k => (on ? k < t.length : k > 0);
  while (more(i) && !WORD.test(at(i))) i += go;
  while (more(i) && WORD.test(at(i))) i += go;
  return i;
}
function lines(t, s, n) {          // n lines down, or up when below 0
  let a = lineStart(t, s.head);
  const col = s.col == null ? s.head - a : s.col;
  for (let k = Math.abs(n); k > 0; k--) {
    if (n < 0) { if (!a) return { head: k === Math.abs(n) ? 0 : Math.min(col, lineEnd(t, 0)), col }; a = lineStart(t, a - 1); }
    else { const e = lineEnd(t, a); if (e === t.length) return { head: k === n ? e : Math.min(a + col, e), col }; a = e + 1; }
  }
  return { head: Math.min(a + col, lineEnd(t, a)), col };
}

// The highlight after a key pressed with Shift, or null for a key that is not one of these.
// alt: by word, and to the start or end of the line's words up and down. meta: to the end of the line or of the text. page: how many lines the box shows.
export function stretch(t, s, key, { alt = false, meta = false, page = 10 } = {}) {
  const i = s.head, to = head => ({ anchor: s.anchor, head, col: null });
  switch (key) {
    case 'ArrowLeft': return to(meta ? lineStart(t, i) : alt ? word(t, i, false) : step(t, i, false));
    case 'ArrowRight': return to(meta ? lineEnd(t, i) : alt ? word(t, i, true) : step(t, i, true));
    case 'Home': return to(meta ? 0 : lineStart(t, i));
    case 'End': return to(meta ? t.length : lineEnd(t, i));
    case 'ArrowUp':
      if (meta) return to(0);
      if (alt) return to(i > lineStart(t, i) ? lineStart(t, i) : lineStart(t, Math.max(0, i - 1)));
      return { anchor: s.anchor, ...lines(t, s, -1) };
    case 'ArrowDown':
      if (meta) return to(t.length);
      if (alt) return to(i < lineEnd(t, i) ? lineEnd(t, i) : lineEnd(t, Math.min(t.length, i + 1)));
      return { anchor: s.anchor, ...lines(t, s, 1) };
    case 'PageUp': return { anchor: s.anchor, ...lines(t, s, -page) };
    case 'PageDown': return { anchor: s.anchor, ...lines(t, s, page) };
    default: return null;
  }
}

// The cursor after the same key without Shift, or null for a key the browser does itself. s.anchor and s.head differ when words are highlighted.
export function move(t, s, key, how = {}) {
  if (!key.startsWith('Arrow')) return null;
  const a = Math.min(s.anchor, s.head), z = Math.max(s.anchor, s.head), back = key === 'ArrowLeft' || key === 'ArrowUp', up = key === 'ArrowUp' || key === 'ArrowDown';
  let from = s;
  if (a !== z && !how.alt && !how.meta) {                          // a highlight ends at the side the arrow points to
    if (!up) return { anchor: back ? a : z, head: back ? a : z, col: null };
    from = { anchor: 0, head: back ? a : z, col: null };
  }
  const { head, col } = stretch(t, from, key, how);
  return { anchor: head, head, col };
}

// Turns both on for a box whose lines never wrap. show(at): scroll the box so this spot can be seen.
export function textKeys(ta, show, pageLines) {
  // What a key here did last. It holds only until anything else moves the cursor: a tap, the iPad's own handles, typing.
  // Then the column starts from where the cursor is now, never from where it was before (v1.90.0, Muz).
  let last = null;
  const same = () => last && last.text === ta.value && Math.min(last.anchor, last.head) === ta.selectionStart && Math.max(last.anchor, last.head) === ta.selectionEnd;
  ta.addEventListener('keydown', e => {
    if (e.ctrlKey || e.isComposing || /^(Shift|Alt|Meta|Control|CapsLock)$/.test(e.key)) return;
    const a = ta.selectionStart, z = ta.selectionEnd;
    // a word tapped twice has no direction yet: the end on the side of the arrow moves
    const flip = ta.selectionDirection === 'backward' || (ta.selectionDirection === 'none' && /Left|Up|Home/.test(e.key));
    const now = same() ? last : flip ? { anchor: z, head: a, col: null } : { anchor: a, head: z, col: null };
    const next = (e.shiftKey ? stretch : move)(ta.value, now, e.key, { alt: e.altKey, meta: e.metaKey, page: pageLines() });
    last = null;
    if (!next) return;
    e.preventDefault();
    ta.setSelectionRange(Math.min(next.anchor, next.head), Math.max(next.anchor, next.head), next.head < next.anchor ? 'backward' : 'forward');
    last = { ...next, text: ta.value };
    show(next.head);
  });
  const moved = () => { if (!ta.isConnected) document.removeEventListener('selectionchange', moved); else if (last && document.activeElement === ta && !same()) last = null; };
  document.addEventListener('selectionchange', moved);
  const tapped = () => { if (!ta.isConnected) document.removeEventListener('pointerdown', tapped, true); else last = null; };
  document.addEventListener('pointerdown', tapped, true);
}

// "Paste chords" window: paste a song from a chord website (or open a ChordPro file), see the
// standard sheet, then add it to the Library as a normal song (a PDF made by the app).
import { h, toast, modal, confirmBox, pickFiles, clearable } from './ui.js';
import { artistPicker } from './artists.js';
import { addSongFromPdf } from './store.js';
import { toChordPro, makeSheetPdf, originalKey, songChords, rebuildSheet } from './chordpro.js';
import { applyStandard, isStandard, ORIG } from './standard.js';
import { db } from './db.js';
import { openBytes } from './pdfrender.js';
import { keyName } from './transpose.js';
import { previewPdf, resetPreviewWorker, drawPage } from './pdfrender.js';
import { sheetSpot, moveSpot } from './taptext.js';
import { sheetZoom } from './sheetzoom.js';
import { zoomHint } from './zoomhint.js';
import { openShorthand, repeatNow, repeatTimes, wrapEdit, insertEdit } from './shorthand.js';
import { openCheck, makeIssues } from './checkview.js';

const OPTS_KEY = 'mpt.pasteOpts';
const loadOpts = () => { try { return { size: 'fit', cols: 1, inline: false, ...JSON.parse(localStorage.getItem(OPTS_KEY) || '{}') }; } catch { return { size: 'fit', cols: 1, inline: false }; } };
const today = () => 'added ' + new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });

// Chord websites to copy from (Muz, v1.54.0): open in Safari, copy the song, come back and paste.
// Links only: the app never reads these sites itself.
export const CHORD_SITES = {
  rock: [['Ultimate Guitar', 'https://www.ultimate-guitar.com/'], ['E-Chords', 'https://www.e-chords.com/'], ['Chordie', 'https://www.chordie.com/']],
  jazz: [['Learn Jazz Standards', 'https://www.learnjazzstandards.com/'], ['JazzStandards.com', 'https://www.jazzstandards.com/'], ['iReal Pro', 'https://www.irealpro.com/']],
};
function siteRow() {
  const a = ([t, u]) => h('a', { class: 'btn small pc-site', href: u, target: '_blank', rel: 'noopener noreferrer' }, t + ' ↗');
  return h('div', { class: 'pc-sites' },
    h('div', null, h('span', { class: 'lbl' }, 'Rock & pop'), ...CHORD_SITES.rock.map(a)),
    h('div', null, h('span', { class: 'lbl' }, 'Jazz standards'), ...CHORD_SITES.jazz.map(a)));
}

// iPad and iPhone Safari may indent the words in a text box by a few points more than its padding, and it has varied.
// So measure it: how much wider than the words must a box be before they fit on one line? Half of that is on the left (v1.71.0).
let inset = null;
function textInset() {
  if (inset != null) return inset;
  const css = 'position:absolute;left:0;top:0;visibility:hidden;margin:0;border:0;padding:0;font:16px/20px monospace;';
  const words = h('span', { style: css + 'white-space:pre' }, 'nnnnnnnnnn'), t = h('textarea', { tabindex: '-1', style: css + 'height:0;min-height:0;min-width:0;overflow:hidden;white-space:pre-wrap;word-break:break-all;box-sizing:content-box' });
  t.value = 'nnnnnnnnnn'; document.body.append(words, t);
  const w = Math.ceil(words.getBoundingClientRect().width);
  let extra = 0;
  for (; extra <= 16; extra++) { t.style.width = w + extra + 'px'; if (t.scrollHeight < 30) break; }
  words.remove(); t.remove();
  return (inset = extra > 16 ? 0 : extra / 2);
}

// song given = change the chord text of a pasted song.
// onClose runs however the window goes away (also a tap outside it), before onDone or onCancel.
// conv = { song, text }: "Make standard sheet" from a song's own PDF (v1.45.0); the original is kept.
// compare: open straight on the comparison with the kept original (Edit Song › Compare, v1.80.0)
export function pasteChords(onDone, song = null, conv = null, onCancel = null, onClose = null, { compare = false } = {}) {
  const cs = conv && conv.song;
  // What Muz has added is drawn on the sheet here too (v1.87.0). Drawings on an original stay with the original, so a new standard sheet has only the banner.
  const notes = song || (cs ? { ...cs, ann: {} } : null);
  let shut = () => {};
  let mayDrop = async () => true;
  modal((box, close) => {
    box.classList.add('pc-modal');
    const opts = song ? { size: 'fit', cols: 1, inline: false, ...song.chordpro.opts } : loadOpts();
    const name = h('input', { class: 'text-input', placeholder: 'Song name', 'aria-label': 'Song name' });
    const artistBox = artistPicker(), artist = artistBox.input;
    let nameTyped = !!song, artistTyped = !!song;
    if (song || cs) { const x = song || cs; name.value = x.name; artist.value = x.artist || ''; nameTyped = artistTyped = true; }
    name.addEventListener('input', () => { nameTyped = !!name.value; later(); });
    artist.addEventListener('input', () => { artistTyped = !!artist.value; later(); });
    const ta = h('textarea', { class: 'text-input pc-text', rows: 10, spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off',
      placeholder: 'Paste the song here.\n\nIn Safari, open the song on a chord website, select the chords and words, tap Copy, then come back and tap here › Paste.\nSection names like [Verse] or Chorus:, bar lines | C#m | % | and strum lines are kept.' });
    if (song) ta.value = song.chordpro.text;
    if (conv) ta.value = conv.text;
    // Leaving with something typed or pasted asks first, also for a tap outside the window (v1.70.0)
    const startText = ta.value;
    let asking = false;
    mayDrop = async () => {
      if (ta.value === startText) return true;
      if (asking) return false;
      asking = true;
      const ok = await confirmBox(song || conv ? 'Drop your changes?' : 'Drop what you pasted?', 'It is not saved yet and can’t be brought back.', 'Drop it', true, 'Keep editing');
      asking = false; return ok;
    };
    ta.addEventListener('input', later);
    // The iPad's own cursor is a hair-thin line: an amber band marks its line and a thick bar its letter (v1.67.1, Muz).
    // The bar flashes and the thin one is hidden behind it, so there is only ever one (v1.71.0, Muz).
    // The hidden copy of the words before the cursor puts the bar at the right spot, tabs and all.
    const curBefore = h('span', { class: 'pc-cur-before' }), curBar = h('span', { class: 'pc-cur-bar' });
    const curLine = h('div', { class: 'pc-cur-line', hidden: true }, curBefore, curBar);
    const taWrap = h('div', { class: 'pc-tawrap' }, ta, h('div', { class: 'pc-cur', 'aria-hidden': 'true' }, curLine));
    let placed = false, was = '';
    const lineH = () => parseFloat(getComputedStyle(ta).lineHeight) || tsz * 1.4;
    function markCursor() {
      const at = ta.selectionStart;
      const on = document.activeElement;
      if (on === ta) placed = true;
      // putting the iPad keyboard away leaves the mark, dimmed; typing in another box takes it off (v1.68.0)
      curLine.hidden = !placed || (on !== ta && /^(INPUT|TEXTAREA)$/.test(on && on.tagName)) || at !== ta.selectionEnd || !ta.value;
      curLine.classList.toggle('dim', on !== ta);
      // the thin one comes back for an empty box or a selection: hiding it may hide the iPad's selection handles too
      ta.classList.toggle('marked', on === ta && !curLine.hidden);
      if (curLine.hidden) return;
      // solid for a moment after every move, like any cursor
      const now = at + ta.value;
      if (now !== was) { was = now; curBar.style.animation = 'none'; void curBar.offsetWidth; curBar.style.animation = ''; }
      curBefore.style.paddingLeft = textInset() + 'px';
      const before = ta.value.slice(0, at), start = before.lastIndexOf('\n') + 1, cs = getComputedStyle(ta);
      curBefore.textContent = before.slice(start);
      Object.assign(curLine.style, { font: cs.font, letterSpacing: cs.letterSpacing, height: lineH() + 'px', lineHeight: lineH() + 'px', paddingLeft: cs.paddingLeft,
        top: parseFloat(cs.paddingTop) + (before.split('\n').length - 1) * lineH() - ta.scrollTop + 'px' });
      curBefore.style.marginLeft = -ta.scrollLeft + 'px';
    }
    // Bring the cursor into view: its line near the top, and sideways when the line is wider than the box.
    // top: stay at this place when the line can be seen there, so the words don't jump (v1.79.2)
    function showCursor(top) {
      const before = ta.value.slice(0, ta.selectionStart), y = (before.split('\n').length - 1) * lineH();
      ta.scrollTop = top != null && y >= top && y + 2 * lineH() <= top + ta.clientHeight ? top : Math.max(0, y - 2 * lineH());
      ta.scrollLeft = 0;
      markCursor();
      const x = curBefore.offsetWidth, room = ta.clientWidth - 60;
      if (x > room) ta.scrollLeft = x - room / 2;
      markCursor();
      taWrap.scrollIntoView({ block: 'nearest' });   // iPhone: the sheet is under the words, so the box may be off the screen
    }
    for (const ev of ['input', 'scroll', 'focus', 'blur', 'keyup', 'click', 'select']) ta.addEventListener(ev, markCursor);
    // Safari says the cursor is at 0 while the box is being selected again, and may not report the real spot: look again after.
    for (const ev of ['focus', 'blur']) ta.addEventListener(ev, () => setTimeout(markCursor));
    // (moving the cursor by a long press or arrow keys only shows up here)
    const onSel = () => { if (ta.isConnected) markCursor(); else document.removeEventListener('selectionchange', onSel); };
    document.addEventListener('selectionchange', onSel);
    // The words box stops above the on-screen keyboard, so the iPad has no reason to slide the page (v1.73.1, Muz).
    // The gap goes under the box: nothing else in the window moves.
    const vv = window.visualViewport;
    function fitWords() {
      if (!ta.isConnected) { vv.removeEventListener('resize', fitWords); return; }
      const y = ta.scrollTop;
      for (const el of [taWrap, ta]) el.style.minHeight = '';
      taWrap.style.maxHeight = taWrap.style.marginBottom = '';
      const r = taWrap.getBoundingClientRect(), room = Math.floor(vv.height - r.top - 8);
      if (document.activeElement === ta && room >= 120 && room < r.height) {
        for (const el of [taWrap, ta]) el.style.minHeight = '0';
        taWrap.style.maxHeight = room + 'px'; taWrap.style.marginBottom = r.height - room + 'px';
      }
      ta.scrollTop = y;
      // the cursor's line may have been in the part that went
      if (document.activeElement === ta && ta.selectionStart === ta.selectionEnd) {
        const low = parseFloat(getComputedStyle(ta).paddingTop) + ta.value.slice(0, ta.selectionStart).split('\n').length * lineH() + 8;
        if (low > y + ta.clientHeight && low - lineH() < y + r.height) ta.scrollTop = low - ta.clientHeight;
      }
      markCursor();
    }
    if (vv) {
      vv.addEventListener('resize', fitWords);
      for (const ev of ['focus', 'blur']) ta.addEventListener(ev, () => setTimeout(fitWords));
    }
    // Shift + arrows, done here instead of by Safari (v1.79.1, Muz: the whole screen flashed). When Safari's own keys
    // stretch a highlight it forgets this window is pinned to the screen and scrolls the page under it to "show" the
    // highlight. The same change made from here never scrolls the page, so the box is scrolled here instead.
    ta.addEventListener('keydown', e => {
      const way = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'backward', ArrowDown: 'forward' }[e.key], s = getSelection();
      if (!way || !e.shiftKey || e.ctrlKey || e.isComposing || !s || !s.modify) return;
      e.preventDefault();
      const up = way === 'backward' || way === 'forward';
      s.modify('extend', way, e.metaKey ? (up ? 'documentboundary' : 'lineboundary') : e.altKey ? (up ? 'paragraph' : 'word') : up ? 'line' : 'character');
      showEnd();
    });
    // Scroll the box just enough to show the moving end of the highlight.
    function showEnd() {
      const cs = getComputedStyle(ta), at = ta.selectionDirection === 'backward' ? ta.selectionStart : ta.selectionEnd;
      const lines = ta.value.slice(0, at).split('\n'), lh = lineH(), top = parseFloat(cs.paddingTop) + (lines.length - 1) * lh;
      if (top < ta.scrollTop) ta.scrollTop = lines.length === 1 ? 0 : top;
      else if (top + lh > ta.scrollTop + ta.clientHeight) ta.scrollTop = top + lh - ta.clientHeight;
      const g = document.createElement('canvas').getContext('2d'); g.font = cs.font;
      const x = parseFloat(cs.paddingLeft) + textInset() + g.measureText(lines.at(-1)).width;
      if (x - 20 < ta.scrollLeft) ta.scrollLeft = x - 20;
      else if (x + 20 > ta.scrollLeft + ta.clientWidth) ta.scrollLeft = x + 20 - ta.clientWidth;
    }
    const pills = h('div', { class: 'pc-pills' });
    const prev = h('div', { class: 'pc-prev' });
    const prevHead = h('div', { class: 'pc-prev-head' }, 'Preview');
    const addBtn = h('button', { class: 'btn primary', disabled: true, onclick: save }, conv ? 'Use standard sheet' : song ? 'Save changes' : 'Add to Library');
    // Check view (v1.51.0): compare with the original, page by page (Make standard sheet only).
    let issues = null, ckPage = 0, editing = null, editFrom = '', autoChecked = false;
    // A song that is already standard compares with its kept original (v1.51.1, Muz).
    const stdSong = song && isStandard(song) ? song : null;
    const ckSong = cs || stdSong;
    const checkBtn = h('button', { class: 'btn ck-open', hidden: !ckSong, onclick: () => showCheck() }, 'Compare ›');
    // Cancel on Make standard sheet goes back to Edit Song for the song (Muz, v1.51.0)
    async function cancel() { if (!await mayDrop()) return; close(); const f = (conv && conv.onCancel) || onCancel; f && f(); }
    function showCheck() {
      if (!issues) return;
      if (editing && ta.value !== editFrom) editing.done = 'edited';
      editing = null; checkBtn.textContent = 'Compare ›'; checkBtn.classList.remove('primary');
      openCheck({ song: ckSong, issues, page: ckPage,
        useLabel: stdSong ? 'Save changes' : null,
        getOrigDoc: stdSong ? async () => { const r = await db.get('pdfs', ORIG(stdSong.id)); if (!r) throw new Error('the original PDF is not on this device'); return openBytes(r.data); } : null,
        getStdBytes: async () => (await sheetOut()).bytes,
        onEdit: (x, page) => {
          ckPage = page; editing = x; editFrom = ta.value;
          checkBtn.textContent = 'Save & back to compare';
          if (x && x.find) selectLine(x.find, x.occ || 0);
        },
        onUse: () => save(),
        onCancel: () => cancel() });
    }
    // Tap the sheet: the cursor goes to that letter or chord in the words (v1.61.5, exact since v1.68.0, Muz)
    function tapSheet(c, cx, cy) {
      if (!drawnFrom) return;
      const { map, from, raw } = drawnFrom, r = c.getBoundingClientRect();
      const band = pgs[pgi].band || 0, y = ((cy - r.top) / r.height - band) / (1 - band);      // the banner's room is above the page
      if (y < 0) return;
      const spot = sheetSpot(map, from, raw, pgi, (cx - r.left) / r.width * map.W, y * map.H);
      if (spot == null) return;
      const pos = moveSpot(spot, raw, ta.value);
      ta.focus(); ta.setSelectionRange(pos, pos);
      showCursor();
    }
    function selectLine(find, occ = 0) {
      const n = t => t.toLowerCase().replace(/<\/?[a-z]+>/g, '').replace(/\[[^\]]*\]/g, '').replace(/[^a-z0-9]+/g, '');
      const k = n(find).slice(0, 40);
      const lines = ta.value.split('\n'); let at = 0;
      for (const l of lines) {
        if (k && n(l).includes(k) && occ-- <= 0) {
          ta.focus(); ta.setSelectionRange(at, at + l.length);
          // scroll the box so the line is in view
          const lh = parseFloat(getComputedStyle(ta).lineHeight) || tsz * 1.4;
          ta.scrollTop = Math.max(0, ta.value.slice(0, at).split('\n').length - 3) * lh;
          return;
        }
        at += l.length + 1;
      }
      ta.focus();
    }
    const seg = (label, items, cur, set) => h('div', { class: 'pc-seg' }, h('span', { class: 'lbl' }, label),
      ...items.map(([v, t]) => h('button', { class: 'btn small' + (cur() === v ? ' on' : ''), onclick: e => { set(v); [...e.target.parentNode.querySelectorAll('.btn')].forEach(b => b.classList.toggle('on', b === e.target)); if (!song) localStorage.setItem(OPTS_KEY, JSON.stringify(opts)); later(0); } }, t)));
    const optRow = h('div', { class: 'pc-opts' },
      seg('PDF text', [['s', 'S'], ['m', 'M'], ['l', 'L'], ['fit', 'Fit page']], () => opts.size, v => { opts.size = v; }),
      seg('Columns', [[1, '1'], [2, '2']], () => opts.cols, v => { opts.cols = v; }),
      seg('Chords', [[false, 'Above lyrics'], [true, '[Inline]']], () => opts.inline, v => { opts.inline = v; }));
    const fileBtn = h('button', { class: 'btn', onclick: openFile }, 'ChordPro file…');
    // Text size of the box, remembered on this device (Muz, v1.50.0)
    const FONT_KEY = 'mpt.pasteFont';
    let tsz = Math.min(24, Math.max(11, +localStorage.getItem(FONT_KEY) || 15));
    const tszEl = h('b', { class: 'pc-tsz' });
    const setT = d => { tsz = Math.min(24, Math.max(11, tsz + d)); localStorage.setItem(FONT_KEY, String(tsz)); ta.style.fontSize = tsz + 'px'; tszEl.textContent = String(tsz); markCursor(); };
    const sizeRow = h('div', { class: 'pc-size' }, h('span', { class: 'lbl' }, 'Text size'),
      h('button', { class: 'btn small', 'aria-label': 'Smaller text', onclick: () => setT(-1) }, 'A−'), tszEl,
      h('button', { class: 'btn small', 'aria-label': 'Bigger text', onclick: () => setT(1) }, 'A+'));
    // Repeat, Bold and the shorthand pop-up (v1.72.0, Muz). They keep the words box selected, so the selection is not lost.
    let spotSel = [0, 0];
    // What is highlighted. A box that has lost the keyboard may not say so any more in Safari: then the last highlight counts (v1.79.2).
    let lastSel = null;
    const sel = () => (document.activeElement === ta || !lastSel || lastSel[1] > ta.value.length ? [ta.selectionStart, ta.selectionEnd] : lastSel);
    const tool = (label, name, fn) => h('button', { class: 'btn small', type: 'button', 'aria-label': name, onpointerdown: e => e.preventDefault(), onmousedown: e => e.preventDefault(), onclick: fn }, label);
    const words = (f, [s, e] = sel()) => { const x = f(ta.value, s, e); if (x) apply(x); return !!x; };
    function apply({ a, b, text, from, to, rows = 0 }) {
      const top = Math.max(0, ta.scrollTop + rows * lineH());
      ta.focus(); ta.setSelectionRange(a, b);
      // typed in, not set, so the iPad's own Undo can take it back
      const want = ta.value.slice(0, a) + text + ta.value.slice(b);
      try { document.execCommand(text ? 'insertText' : 'delete', false, text); } catch { /* set below */ }
      if (ta.value !== want) { ta.value = want; ta.dispatchEvent(new Event('input', { bubbles: true })); }
      ta.setSelectionRange(from, to); showCursor(top); ta.setSelectionRange(from, to);
      lastSel = [from, to];
    }
    // Repeat starts at ×2 and shows the other numbers, for lines played 3 or 4 times (v1.74.0, Muz)
    let target = [0, 0];   // the lines the numbers are for
    const times = (n, at) => words((v, a, b) => repeatTimes(v, a, b, n), at);
    const timesRow = h('div', { class: 'pc-times', role: 'group', 'aria-label': 'How many times', hidden: true });
    // the row moves the words box down or up: it must still stop above the on-screen keyboard
    const rowOn = on => { if (timesRow.hidden === !on) return; timesRow.hidden = !on; if (vv) fitWords(); };
    const showTimes = now => {
      const pick = (label, name, n) => { const b = tool(label, name, () => { rowOn(false); times(n, target); }); b.classList.toggle('on', n === now); return b; };
      timesRow.replaceChildren(...[...new Set([2, 3, 4, 5, 6, 7, 8, now])].map(n => pick('×' + n, n + ' times', n)), pick('No repeat', 'No repeat', 0));
      target = sel();
      rowOn(true);
    };
    // Another highlight, however it was made (the iPad's blue handles send no tap or key): the numbers were for the old one
    let selT = 0;
    const onPick = () => {
      if (!ta.isConnected) { document.removeEventListener('selectionchange', onPick); return; }
      clearTimeout(selT);
      selT = setTimeout(() => {   // Safari may say 0 for a moment while the box is being selected again
        if (document.activeElement !== ta) return;
        lastSel = [ta.selectionStart, ta.selectionEnd];
        if (lastSel[0] !== target[0] || lastSel[1] !== target[1]) rowOn(false);
      }, 60);
    };
    document.addEventListener('selectionchange', onPick);
    for (const ev of ['select', 'blur']) ta.addEventListener(ev, onPick);
    ta.addEventListener('pointerdown', () => rowOn(false));
    ta.addEventListener('keydown', () => rowOn(false));
    const toolRow = h('div', { class: 'pc-tools' },
      tool([h('b', null, '×'), ' Repeat'], 'Repeat the selected lines', () => {
        if (!timesRow.hidden) { rowOn(false); return; }
        const now = repeatNow(ta.value, ...sel());
        if (now || times(2)) showTimes(now || 2);
        else toast('Highlight the lines that repeat, or tap one line, then tap Repeat');
      }),
      tool(h('b', null, 'B'), 'Bold', () => words((v, a, b) => wrapEdit(v, a, b, 'b', 'loud'))),
      tool('? Shorthand', 'Shorthand help', () => {
        spotSel = sel();
        openShorthand(ins => { words((v, a, b) => insertEdit(v, a, b, ins), spotSel); });
      }));
    setT(0);
    // The preview shows one page at a time, with buttons to go left and right (Muz, v1.50.0)
    let pgi = 0, pgs = [];
    // Zoom the sheet to tap the exact letter; another page starts at normal size (v1.68.0, Muz)
    let drawnFrom = null, sheetDoc = null;
    const normal = h('button', { class: 'zoom-pill', hidden: true, onclick: () => zoom.reset() }, 'Normal size');
    const zoom = sheetZoom({ onTap: tapSheet, onZoom: z => { normal.hidden = z <= 1; if (z > 1) hint.hide(); },
      sharpen: async w => {
        const d = drawnFrom; if (!d) return null;
        const doc = sheetDoc || (sheetDoc = await openBytes(d.bytes));
        if (d !== drawnFrom) return null;
        return (await drawPage(doc, pgi + 1, w, notes)).canvas;
      } });
    const closeDoc = () => { const d = sheetDoc; sheetDoc = null; if (d) d.loadingTask.destroy(); };
    // Big blue ‹ › on the preview's edges, the same as every other PDF screen (v1.61.0, Muz)
    const bigPrev = h('button', { class: 'ed-bigpg left', 'aria-label': 'Previous page', hidden: true, onclick: () => showPg(pgi - 1) }, '‹');
    const bigNext = h('button', { class: 'ed-bigpg right', 'aria-label': 'Next page', hidden: true, onclick: () => showPg(pgi + 1) }, '›');
    function showPg(i, redrawn = false) {
      const was = pgi;
      pgi = Math.max(0, Math.min(pgs.length - 1, i));
      if (pgs[pgi]) zoom.show(pgs[pgi], redrawn && was === pgi);   // typing keeps the zoom, another page does not
      if (pgs.length) prevHead.textContent = `Page ${pgi + 1} of ${pgs.length}`;
      bigPrev.hidden = pgi <= 0; bigNext.hidden = pgi >= pgs.length - 1;
    }
    // Splitter between the words and the sheet: drag to share the width, remembered (Muz, v1.51.0)
    const SPLIT_KEY = 'mpt.pcSplit';
    let frac = Math.min(.75, Math.max(.25, +localStorage.getItem(SPLIT_KEY) || (matchMedia('(orientation: portrait)').matches ? .42 : .5)));
    const splitter = h('div', { class: 'pc-splitter', role: 'separator', 'aria-label': 'Drag to change the widths' }, h('span'));
    const prevOuter = h('div', { class: 'pc-prev-outer' }, h('div', { class: 'pc-prev-wrap' }, prevHead, prev), bigPrev, bigNext);
    const hint = zoomHint(prevOuter, { title: 'The sheet', points: () => [
      ['Tap a word or chord', 'to put the cursor there in the words.'],
      ...(song ? [['Your drawings, text, beats and banner', 'show here as they will in Play. They stay where they are on the page when the words move. Change them in Edit Song.']] : []),
      ['The blue ‹ ›', 'turn the page, back at normal size.'],
      ['Drag the amber bar', 'to share the width between the words and the sheet.'],
      ...(conv ? [['Check it against your original:', 'fix a word in the box, or move a [chord] to the right letter. Your original PDF stays on this device, with its drawings and text boxes, and you can switch back any time.']] : []),
      ...(conv || stdSong ? [['Compare ›', 'shows your original beside this sheet.']] : []),
      ...(conv || song ? [] : [['Add to Library', 'saves it as a PDF, offline like every other song. Nothing is fetched from the website.']]),
    ] });
    prevOuter.append(hint.btn);
    let hinted = false;
    const splitEl = h('div', { class: 'pc-split' }, h('div', { class: 'pc-left' }, h('div', { class: 'pc-bar' }, toolRow, sizeRow, timesRow), taWrap, pills, optRow), splitter, prevOuter);
    const setFrac = f => { frac = Math.min(.75, Math.max(.25, f)); splitEl.style.setProperty('--pcl', frac + 'fr'); splitEl.style.setProperty('--pcr', (1 - frac) + 'fr'); };
    setFrac(frac);
    splitter.addEventListener('pointerdown', e => {
      e.preventDefault(); splitter.setPointerCapture(e.pointerId); splitter.classList.add('drag');
      const r = splitEl.getBoundingClientRect();
      const move = ev => setFrac((ev.clientX - r.left) / r.width);
      const up = () => { splitter.removeEventListener('pointermove', move); splitter.classList.remove('drag'); localStorage.setItem(SPLIT_KEY, String(frac)); later(0); };
      splitter.addEventListener('pointermove', move);
      splitter.addEventListener('pointerup', up, { once: true }); splitter.addEventListener('pointercancel', up, { once: true });
    });
    box.append(
      h('div', { class: 'modal-head' }, h('h2', null, conv ? 'Make standard sheet' : song ? 'Change chord text' : 'Paste chords'), h('div', { class: 'pc-headbtns' }, fileBtn, checkBtn, h('button', { class: 'btn', onclick: cancel }, 'Cancel'), addBtn)),
      conv || song ? '' : siteRow(),
      conv ? '' : h('div', { class: 'pc-names' }, h('label', null, h('span', { class: 'lbl' }, 'Name'), clearable(name)), h('div', { class: 'pc-artist' }, h('span', { class: 'lbl' }, 'Artist'), artistBox.el)),
      // iPad: words on the left, the sheet on the right (Muz, v1.51.0)
      splitEl);
    if (song || conv) { fileBtn.hidden = true; }
    setTimeout(() => (song || conv ? null : ta.focus()), 50);

    let timer = null, cur = null, job = 0;
    function later(ms = 450) { clearTimeout(timer); timer = setTimeout(update, ms); }
    async function update() {
      const raw = ta.value;
      if (!raw.trim()) { pills.replaceChildren(); prev.replaceChildren(h('p', { class: 'hint pc-empty' }, 'The sheet shows here after you paste.')); pgs = []; drawnFrom = null; closeDoc(); bigPrev.hidden = bigNext.hidden = true; addBtn.disabled = true; cur = null; prevHead.textContent = 'Preview'; return; }
      const info = readBox();
      if (!nameTyped && info.name) name.value = info.name;
      if (!artistTyped && info.artist) artist.value = info.artist;
      const k = keyFor(info);
      const n = songChords(info.text).length;
      pills.replaceChildren(
        h('span', { class: 'pc-pill' }, 'Found ', h('b', null, String(info.chordLines)), ` chord line${info.chordLines === 1 ? '' : 's'} · `, h('b', null, String(info.sections)), ` section${info.sections === 1 ? '' : 's'}`),
        k ? h('span', { class: 'pc-pill' }, 'Key ', h('b', null, keyName(k.key)), k.set ? ' (from the sheet)' : ' (guessed, change in Edit Song)') : h('span', { class: 'pc-pill warn' }, 'No chords found yet'),
        ...(info.dropped.length ? [h('span', { class: 'pc-pill ok', title: info.dropped.join('\n') }, `✓ ${info.dropped.length} title, menu or rating line${info.dropped.length === 1 ? '' : 's'} left out`)] : []));
      const my = ++job;
      // Show that work is going on, and never leave the box blank: after 15 s offer Try again (v1.50.2).
      prevHead.textContent = 'Preview · making…';
      let step = 'making the sheet';
      const stall = setTimeout(() => {
        if (my !== job) return;
        resetPreviewWorker();
        prev.replaceChildren(h('p', { class: 'hint warn' }, `The preview is stuck (${step}). `,
          h('button', { class: 'btn small', onclick: () => { prev.replaceChildren(); update(); } }, 'Try again')));
        prevHead.textContent = 'Preview';
      }, 15000);
      try {
        const out = await sheetOut(info, k);
        if (my !== job) return;
        if (conv && !issues) issues = makeIssues({ notes: conv.notes || [], dropped: info.dropped, text: conv.text, cp: info.text });
        if (stdSong && !issues) issues = makeIssues({ text: stdSong.chordpro.text });
        // The sheet itself is made: saving works even if the picture below is slow.
        cur = { info, k, n, opts: { ...opts } };
        addBtn.disabled = !name.value.trim() && !info.name;
        step = 'drawing the pages';
        let high = 0, w = Math.max(200, Math.min(prev.clientWidth, 900));   // as wide as its side of the window (v1.71.0, Muz)
        // side by side on iPad: the whole page fits the height (no scrolling to see the bottom)
        if (getComputedStyle(splitEl).display === 'grid') { const at = prev.parentNode, ph = at.clientHeight - (prev.getBoundingClientRect().top - at.getBoundingClientRect().top + at.scrollTop) - 8; if (ph > 300) high = ph, w = Math.max(200, Math.min(w, Math.floor(ph / 1.4142))); }
        const pages = await previewPdf(out.bytes, w, notes);
        if (my !== job) return;
        if (high) for (const c of pages) if (w * c.height / c.width > high) c.style.width = Math.floor(high * c.width / c.height) + 'px';      // the banner makes a page taller
        prev.replaceChildren(h('div', { class: 'pc-zoom-box' }, zoom.el, normal));
        if (!hinted) { hinted = true; hint.show(); }
        closeDoc(); drawnFrom = { map: out.map, from: info.from, raw, bytes: out.bytes };
        pgs = pages; showPg(pgi, true);   // stays on the page you were looking at
        if ((conv || (compare && stdSong)) && !autoChecked) { autoChecked = true; showCheck(); }   // Make standard sheet opens on the comparison
      } catch (e) {
        if (my === job) { prevHead.textContent = 'Preview'; prev.replaceChildren(h('p', { class: 'hint warn' }, 'Could not show the sheet: ' + e.message + ' ', h('button', { class: 'btn small', onclick: () => { resetPreviewWorker(); update(); } }, 'Try again'))); }
      } finally { clearTimeout(stall); }
    }
    // The words box as a song. The preview, Check and Save all read it here, so what is saved is what was checked (v1.69.0).
    function readBox() {
      return toChordPro(ta.value, { name: nameTyped ? name.value.trim() : '', artist: artistTyped ? artist.value.trim() : '', fromPdf: !!conv || !!(song && song.chordpro.fromPdf) });
    }
    function sheetOut(info = null, k = null) {
      if (!info) { info = readBox(); k = keyFor(info); }
      const x = song || cs;
      const keyInfo = k ? { orig: k.key, to: x && x.key && x.key.orig && x.key.to != null ? x.key.to : null } : null;
      return makeSheetPdf(info.text, opts, keyInfo, { name: name.value.trim() || 'Untitled', artist: artist.value.trim(), date: song ? song.chordpro.date : conv ? 'standard sheet ' + new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : today() });
    }
    // The song's own key wins when it has one (you set it, or the app read it from the PDF).
    function keyFor(info) {
      const x = song || cs;
      if (x && x.key && x.key.orig && (x.key.set || conv)) return { key: x.key.orig, set: !!x.key.set };
      return originalKey(info.text);
    }
    async function openFile() {
      const [f] = await pickFiles('', false);   // no filter: iPad greys out .cho/.pro files otherwise
      if (!f) return;
      if (f.size > 500_000) { toast('That file is too big for a song'); return; }
      ta.value = await f.text();
      nameTyped = false; artistTyped = false; name.value = ''; artist.value = '';
      update();
    }
    async function save() {
      if (!cur) return;
      // Read the box and options again: a tap on an option just before Add must count.
      clearTimeout(timer);
      { const info = readBox();
        cur = { info, k: keyFor(info), n: songChords(info.text).length, opts: { ...opts } }; }
      const nm = name.value.trim() || cur.info.name || 'Untitled';
      addBtn.disabled = true;
      try {
        if (conv) {
          await applyStandard(cs, { text: cur.info.text, opts: cur.opts }, null, cur.k ? { orig: cur.k.key, detected: cur.k.key, to: null, set: cur.k.set } : null);
          close(); toast('Standard sheet made. Your original is kept: Library › ⋯ to switch back.'); onDone && onDone(cs);
          return;
        }
        if (song) {
          const changes = { name: nm, artist: artist.value.trim() || undefined, chordpro: { ...song.chordpro, text: cur.info.text, opts: cur.opts }, chordMap: { v: 0, pages: [], count: cur.n } };
          if (!(song.key && song.key.set)) changes.key = cur.k ? { orig: cur.k.key, detected: cur.k.key, to: song.key ? song.key.to : null, set: cur.k.set } : null;
          await rebuildSheet(song, changes);
          close(); toast('Sheet updated'); onDone && onDone(song);
          return;
        }
        const date = today();
        const keyInfo = cur.k ? { orig: cur.k.key, to: null } : null;
        const out = await makeSheetPdf(cur.info.text, cur.opts, keyInfo, { name: nm, artist: artist.value.trim(), date });
        const bytes = out.bytes;
        const extra = { name: nm, chordpro: { v: 1, text: cur.info.text, opts: cur.opts, date }, chordMap: { v: 0, pages: [], count: cur.n } };
        if (artist.value.trim()) extra.artist = artist.value.trim();
        if (cur.k) extra.key = { orig: cur.k.key, detected: cur.k.key, to: null, set: cur.k.set };
        const s = await addSongFromPdf(nm, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), { type: 'paste' }, extra);
        close(); toast(`Added “${nm}”`); onDone && onDone(s);
      } catch (e) { addBtn.disabled = false; toast('Could not save: ' + e.message); }
    }
    shut = () => { job++; clearTimeout(timer); zoom.reset(); closeDoc(); };
    setTimeout(update, 0);   // after the window is on screen, so the preview knows its width
  }, { mayClose: () => mayDrop(), onClose: () => { shut(); onClose && onClose(); } });
}

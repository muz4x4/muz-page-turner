// Check view (v1.51.0, Muz's design): the original PDF and the standard sheet side by side, one
// page at a time, with numbered highlights on things worth checking. Amber = please check,
// blue = just so you know. Tap a highlight (or Edit) to open the song text at that line; Save
// brings you back here on the same page.
import { h } from './ui.js';
import { loadPdfBytes, openBytes, drawPage, freeCanvases } from './pdfrender.js';
import { shownText, stripColours } from './chordpro.js';
import { parseChord } from './transpose.js';
import { pinchZoom } from './pinch.js';
import { zoomHint } from './zoomhint.js';
import { setPedalHandler } from './pedal.js';

// Words of a text (no chords, no colour tags) and its coloured words, for comparing original and sheet (v1.61.3)
const CT_RE = /<(\/?)(red|blue|green|orange|purple|pink)>/gi;
function wordsOf(t) {
  const out = [];
  for (const raw of stripColours(t).replace(/\|/g, ' ').replace(/\{[a-z_]+:?/gi, ' ').replace(/[{}]/g, ' ').replace(/\[\*?([^\]]*)\]/g, ' $1 ').split(/\s+/)) {
    const w = raw.toLowerCase().replace(/^[^a-z0-9#]+|[^a-z0-9#]+$/g, '');
    if (!w || /^[|%&x\d\-–.\/>^]+$/i.test(w) || parseChord(raw.replace(/^[(\[]+|[)\],.]+$/g, ''))) continue;
    out.push(w);
  }
  return out;
}
function colourWords(t) {
  const out = []; let cur = null, last = 0, m; CT_RE.lastIndex = 0;
  const take = part => { if (cur) for (const w of wordsOf(part)) out.push(cur + ':' + w); };
  while ((m = CT_RE.exec(t))) { take(t.slice(last, m.index)); cur = m[1] ? null : m[2].toLowerCase(); last = m.index + m[0].length; }
  take(t.slice(last));
  return out;
}
function missing(a, b) {
  const left = new Map(); for (const w of b) left.set(w, (left.get(w) || 0) + 1);
  const out = []; for (const w of a) { const n = left.get(w) || 0; if (n) left.set(w, n - 1); else out.push(w); }
  return out;
}

// A line with no words ("| /__/ /__/ / /__/ | / ||") is matched by its marks instead (Spooky item 2, v1.65.2)
const norm = t => { const b = (t || '').replace(/<\/?[a-z]+>/gi, '').replace(/\[[^\]]*\]/g, ''); const a = b.toLowerCase().replace(/[^a-z0-9]+/g, ''); return a.length >= 3 ? a : b.replace(/\s+/g, ''); };

// issues: [{ kind, tone:'amber'|'blue', text, find (line of words to highlight), side:'both'|'orig'|'std', done }]
export function makeIssues({ notes = [], dropped = [], origPages = 0, stdPages = 0, text = '', cp = '' }) {
  const out = [];
  // Every word and every coloured word of the original must be on the sheet (Muz, v1.61.3)
  if (cp && text) {
    // every line read as a strum line, so it can be checked; "=" at the start of the line stops it (Muz, v1.61.7)
    for (const m of cp.matchAll(/\{strum:\s*([^}]*)\}/gi)) out.push({ kind: 'strum', tone: 'blue', side: 'both', find: m[1], text: `Read as a strum line: “${m[1].slice(0, 40)}”. If it isn’t one, Edit and start that line with = (it then stays exactly as typed).` });
    const shown = shownText(cp);
    const droppedW = new Set(dropped.flatMap(wordsOf));
    const lineOf = w => text.split('\n').find(l => wordsOf(l).includes(w)) || '';
    const lost = missing(wordsOf(text), wordsOf(shown)).filter(w => !droppedW.has(w));
    const byL = new Map(); for (const w of lost) { const l = lineOf(w); if (!byL.has(l)) byL.set(l, []); byL.get(l).push(w); }
    for (const [l, ws] of byL) out.push({ kind: 'lost', tone: 'amber', side: 'orig', find: stripColours(l), text: `Not on the standard sheet: “${ws.slice(0, 6).join(' ')}${ws.length > 6 ? '…' : ''}”. Put it back in the text (Edit).` });
    const lostC = missing(colourWords(text), colourWords(shown));
    const byC = new Map(); for (const cw of lostC) { const [c, w] = cw.split(':'); const l = lineOf(w); const k = l + '|' + c; if (!byC.has(k)) byC.set(k, { l, c, ws: [] }); byC.get(k).ws.push(w); }
    for (const { l, c, ws } of byC.values()) out.push({ kind: 'colour', tone: 'amber', side: 'both', find: stripColours(l), text: `Colour lost: “${ws.slice(0, 6).join(' ')}” is ${c} in the original but not on the standard sheet. Edit the text to colour it.` });
  }
  // Bar lines spread out over the words in the original are drawn close together on the standard sheet.
  const ls = text.split('\n');
  const spread = ls.findIndex((l, i) => /\|/.test(l) && /\S\s{4,}\S/.test(l.trim()) && ls[i + 1] && /[a-z]{3}/i.test(ls[i + 1]) && !/\|/.test(ls[i + 1]));
  if (spread >= 0) out.push({ kind: 'bars', tone: 'blue', side: 'both', find: ls[spread + 1], text: 'Bar lines like | C#m | % | are drawn close together above the words, not spread over them as in the original. The chords and bars are all there.' });
  for (const d of dropped) out.push({ kind: 'dropped', tone: 'amber', side: 'orig', find: d, text: `Left out: “${d.length > 50 ? d.slice(0, 50) + '…' : d}”. It looked like a title, menu or note line. Put it back in the text if it belongs in the song.` });
  // chords over gaps: one item per line, however many chords (v1.54.0: three items on one line hid each other)
  const byLine = new Map();
  // the same words on 3 lines = 3 items (v1.60.0)
  for (const n of notes) { const k = (n.page || 0) + '|' + (n.at != null ? n.at : n.line); if (!byLine.has(k)) byLine.set(k, []); byLine.get(k).push(n); }
  for (const ns of byLine.values()) {
    const list = ns.map(n => `${n.chord} (on “${n.word}”)`);
    const one = ns.length === 1;
    out.push({ kind: 'gap', tone: 'amber', side: 'both', find: ns[0].line, chord: ns[0].chord, text: one ? `Chord ${ns[0].chord} was over a gap between words. Check it sits on the right word (“${ns[0].word}”).` : `Chords ${list.slice(0, -1).join(', ')} and ${list[list.length - 1]} were over gaps between words. Check each sits on the right word.` });
  }
  // the same words more than once: item 2 is the 2nd copy, and so on
  const seen = new Map();
  for (const x of out) if (x.find) { const k = norm(x.find); x.occ = seen.get(k) || 0; seen.set(k, x.occ + 1); }
  if (origPages && stdPages && origPages !== stdPages) out.push({ kind: 'pages', tone: 'blue', side: 'none', text: stdPages < origPages ? `The standard sheet fits on ${stdPages} page${stdPages === 1 ? '' : 's'} (the original has ${origPages}). Nothing is missing, the music is just closer together.` : `The standard sheet needs ${stdPages} pages (the original has ${origPages}), because the text is bigger and blocks are kept together.` });
  return out;
}

// opts: { song, getStdBytes: async () => bytes, issues, page, seen: { o, s } (the song with the graphics of each sheet, v1.90.0), onEdit(issue), onUse(), onCancel() }
export function openCheck(opts) {
  const { song, issues, seen = {} } = opts;
  let pg = opts.page || 0, nOrig = 0, nStd = 0, origDoc = null, stdDoc = null, alive = true, job = 0;
  const wrap = h('div', { class: 'ck-overlay', role: 'dialog', 'aria-label': 'Check standard sheet' });
  const lbl = h('b', { class: 'ck-pglbl' });
  const colO = h('div', { class: 'ck-page' }), colS = h('div', { class: 'ck-page' });
  const nameO = song.source && song.source.type === 'pints' ? 'ORIGINAL (THE PINTS)' : 'ORIGINAL', nameS = 'STANDARD SHEET';
  const headO = h('div', { class: 'ck-colhead' }, nameO), headS = h('div', { class: 'ck-colhead' }, nameS);
  // Big ‹ › on the pages (v1.56.0, Muz): ‹ on the left edge of the original, › on the right edge of
  // the standard sheet; both sheets turn together. Hidden when there is no page that way.
  const bigPrev = h('button', { class: 'ed-bigpg ck-bigpg left', 'aria-label': 'Previous page', onclick: () => go(pg - 1) }, '‹');
  const bigNext = h('button', { class: 'ed-bigpg ck-bigpg right', 'aria-label': 'Next page', onclick: () => go(pg + 1) }, '›');
  function placeBig() {
    // where the pages are at normal size, so the buttons stay put while the sheets are zoomed (v1.71.0, Muz)
    const at = c => { const r = c.parentNode.getBoundingClientRect(), left = r.left + c.offsetLeft, top = r.top + c.offsetTop; return { left, top, right: left + c.offsetWidth, bottom: top + c.offsetHeight }; };
    const W = wrap.getBoundingClientRect(), a = at(colO), b = at(colS);
    const top = Math.max(a.top, W.top + 60), bottom = Math.min(Math.max(a.bottom, b.bottom), W.bottom - 10);
    const y = (top + bottom) / 2 - W.top;
    bigPrev.style.left = (a.left - W.left + 6) + 'px'; bigPrev.style.top = y + 'px';
    bigNext.style.left = (b.right - W.left - 6 - (bigNext.offsetWidth || 64)) + 'px'; bigNext.style.right = 'auto'; bigNext.style.top = y + 'px';
  }
  const list = h('div', { class: 'ck-list' });
  // Pages still being drawn. Closing waits for them before it lets the PDF go: pulling it away part way gave an error (v1.70.0).
  const drawing = new Set();
  // Pictures no longer on show give their memory back: iPads are short of it (v1.90.1).
  const free = (...sides) => freeCanvases(sides.map(r => r && r.canvas));
  const draw = (...a) => { const p = drawPage(...a); drawing.add(p); p.catch(() => {}).finally(() => drawing.delete(p)); return p; };
  const letGo = () => { for (const d of [origDoc, stdDoc]) if (d) d.loadingTask.destroy().catch(() => {}); };
  const close = () => { alive = false; setPedalHandler(null); hint.hide(); zoom.reset(); ro && ro.disconnect(); wrap.remove(); free(cur.o, cur.s); cur = { o: null, s: null }; Promise.allSettled([...drawing]).then(letGo); };
  const hint = zoomHint(wrap, { title: 'Compare', points: () => [
    ['Both sheets', 'zoom and move together.'],
    ['Your drawings, text, beats and banner', 'show on the sheet they were put on. Change them in Edit Song.'],
    ['The blue ‹ › or the pedal', 'turn both pages, back at normal size.'],
    ['Tap an item', 'in the list to light it up on both pages.'],
    ['Tap a highlight, or Edit,', 'to open the words at that line. Save brings you back here, on the same page.'],
    ['OK', 'clears an item you are happy with.'],
  ] });
  wrap.append(
    h('div', { class: 'ck-head' },
      h('h2', null, 'Check standard sheet', h('span', { class: 'ck-song' }, ' · ' + (song.name || ''))),
      h('div', { class: 'ck-nav' }, lbl),
      h('div', { class: 'ck-btns' }, hint.btn,
        h('button', { class: 'btn', onclick: () => { close(); opts.onEdit(null, pg); } }, 'Edit text'),
        h('button', { class: 'btn', onclick: () => { close(); opts.onCancel(); } }, 'Cancel'),
        h('button', { class: 'btn primary', onclick: () => { close(); opts.onUse(); } }, opts.useLabel || 'Use standard sheet'))),
    h('div', { class: 'ck-body' },
      h('div', { class: 'ck-col' }, headO, colO),
      h('div', { class: 'ck-col' }, headS, colS),
      list));
  const normal = h('button', { class: 'zoom-pill', hidden: true, onclick: () => zoom.reset() }, 'Normal size');   // the same as Play
  wrap.append(bigPrev, bigNext, normal);
  document.body.append(wrap);
  // Two fingers zoom both sheets together, one finger then moves them; another page is at normal size (v1.70.0).
  const zoom = pinchZoom([colO.parentNode, colS.parentNode], {
    at: t => { const col = t.target.closest('.ck-col') || colO.parentNode, r = col.getBoundingClientRect(), p = col.querySelector('.ck-page'); return [t.clientX - r.left - p.offsetLeft, t.clientY - r.top - p.offsetTop]; },
    size: () => [colO.offsetWidth, Math.max(colO.offsetHeight, colS.offsetHeight)],
    onZoom: (z, x, y) => { for (const c of [colO, colS]) c.style.transform = z > 1 ? `translate(${x}px, ${y}px) scale(${z})` : ''; wrap.classList.toggle('zoomed', z > 1); normal.hidden = z <= 1; if (z > 1) hint.hide(); },
    onRest: sharpen });
  setPedalHandler(dir => go(pg + (dir === 'next' ? 1 : -1)));
  const ro = new ResizeObserver(() => placeBig()); ro.observe(wrap);
  wrap.querySelector('.ck-body').addEventListener('scroll', placeBig, { passive: true });

  // Find each issue's page and box on each side (once per side, the first match).
  const where = { o: new Map(), s: new Map() }, nth = { o: new Map(), s: new Map() };
  async function locate(doc, n, side) {
    const m = where[side]; m.clear(); nth[side].clear();
    const hits = new Map();
    const want = issues.filter(x => x.find && (x.side === 'both' || x.side === (side === 'o' ? 'orig' : 'std')));
    if (!want.length) return;
    for (let i = 1; i <= n && m.size < want.length; i++) {
      const pgTxt = await (await doc.getPage(i)).getTextContent();
      const lines = groupLines(pgTxt.items);
      for (const x of want) {
        if (m.has(x)) continue;
        const k = norm(x.find).slice(0, 40);
        if (k.length < 3) continue;
        const c = lines.filter(t => norm(t).includes(k)).length || (k.length > 12 && lines.some(t => norm(t).includes(k.slice(0, 12))) ? 1 : 0);
        const before = hits.get(x) || 0, occ = x.occ || 0;
        if (before + c > occ) { m.set(x, i); nth[side].set(x, occ - before); } else hits.set(x, before + c);
      }
    }
  }
  function groupLines(items) {
    const ls = [];
    for (const it of items) { if (!it.str || !it.str.trim()) continue; const y = it.transform[5]; let l = ls.find(L => Math.abs(L.y - y) < 1.5); if (!l) { l = { y, s: [] }; ls.push(l); } l.s.push([it.transform[4], it.str]); }
    return ls.map(l => l.s.sort((a, b) => a[0] - b[0]).map(v => v[1]).join(' '));
  }

  function numOf(x) { return issues.indexOf(x) + 1; }
  // The item being looked at (v1.54.0, Muz): tap an item in the list and it lights up on both
  // pages, each side turning to its own page. Item 1 is chosen when the window opens.
  let sel = null;
  function renderList() {
    const open = issues.filter(x => !x.done);
    list.replaceChildren(
      h('div', { class: 'ck-colhead' }, open.length ? `${open.length} THING${open.length === 1 ? '' : 'S'} TO CHECK` : 'NOTHING TO CHECK'),
      ...(issues.length ? [] : [h('p', { class: 'hint' }, 'The app found nothing unusual. Still look through each page against the original.')]),
      ...issues.map(x => h('div', { class: `ck-item ${x.tone}${x.done ? ' done' : ''}${x === sel ? ' sel' : ''}`, onclick: () => select(x) },
        h('div', null, h('b', { class: 'ck-n' }, String(numOf(x))), ' ', x.done ? (x.done === 'edited' ? '✓ Edited. ' : '✓ OK. ') : '', x.text),
        x.done ? '' : h('div', { class: 'ck-ibtns' },
          h('button', { class: 'btn small', onclick: e => { e.stopPropagation(); x.done = 'ok'; if (sel === x) sel = issues.find(y => !y.done && y.find && (where.o.has(y) || where.s.has(y))) || null; renderList(); paintBoxes(); } }, 'OK'),
          x.find && x.kind !== 'pages' ? h('button', { class: 'btn small', onclick: e => { e.stopPropagation(); close(); opts.onEdit(x, pg); } }, 'Edit') : ''))),
      h('p', { class: 'hint ck-key' }, 'Amber = please check. Blue = just so you know.')
      );
  }
  function select(x) {
    sel = x;
    zoom.reset();
    renderList();
    const po = where.o.get(x), ps = where.s.get(x);
    if (!po && !ps) { paintBoxes(); return; }
    const want = { o: po ? po - 1 : null, s: ps ? ps - 1 : null };
    if ((want.o == null || want.o === shown.o) && (want.s == null || want.s === shown.s)) { paintBoxes(); scrollToSel(); return; }
    go(want.s != null ? want.s : want.o, want);
  }
  function scrollToSel() {
    const b = wrap.querySelector('.ck-box.sel');
    if (b) b.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  let cur = { o: null, s: null }, shown = { o: 0, s: 0 };
  // Zoomed in: draw both pages again with more detail once the fingers rest.
  async function sharpen(z) {
    if (z < 1.15) return;
    const my = job, dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const [side, doc] of [['o', origDoc], ['s', stdDoc]]) {
      const r = cur[side]; if (!r) continue;
      const w = parseFloat(r.canvas.style.width), want = Math.min(w * z, 2600 / dpr);   // an iPad limits how big a picture can be
      if (want * dpr <= r.canvas.width * 1.1) continue;
      const n = await draw(doc, shown[side] + 1, want, seen[side]).catch(() => null);
      if (!alive || my !== job || !n) return free(n);
      n.canvas.style.width = w + 'px'; n.canvas.style.height = r.canvas.style.height;
      r.canvas.replaceWith(n.canvas); r.canvas.width = r.canvas.height = 0;
      r.canvas = n.canvas;
    }
  }
  function paintBoxes() {
    for (const [side, col] of [['o', colO], ['s', colS]]) {
      col.querySelectorAll('.ck-box, .ck-num').forEach(b => b.remove());
      const r = cur[side]; if (!r) continue;
      const W = r.canvas.clientWidth || r.canvas.width;
      // the chosen item last, so it sits on top; otherwise lower numbers on top
      const list = issues.filter(x => !x.done && where[side].get(x) === shown[side] + 1).sort((a, b) => (a === sel) - (b === sel) || numOf(b) - numOf(a));
      for (const x of list) {
        const k = norm(x.find).slice(0, 40);
        const same = r.lines.filter(L => norm(L.text).includes(k));
        const l = same[nth[side].get(x) || 0] || same[0] || r.lines.find(L => k.length > 12 && norm(L.text).includes(k.slice(0, 12)));
        if (!l) continue;
        const b = l.box, on = x === sel;
        const tone = `${x.tone}${on ? ' sel' : sel ? ' dim' : ''}`;
        col.append(h('button', { class: `ck-box ${tone}`, style: `left:${b.x - 4}px;top:${b.y - 3}px;width:${b.w + 8}px;height:${b.h + 6}px`, 'aria-label': 'Fix this', onclick: () => { close(); opts.onEdit(x, pg); } }));
        // the number sits beside the line, never on the words: right of it, else left, else above
        const D = 26, cy = b.y + b.h / 2 - D / 2;
        let nx = b.x + b.w + 10, ny = cy;
        if (nx + D > W - 2) { nx = b.x - 10 - D; if (nx < 2) { nx = Math.min(W - D - 2, b.x + b.w - D); ny = b.y - 6 - D; } }
        col.append(h('button', { class: `ck-num ${tone}`, style: `left:${nx}px;top:${ny}px`, 'aria-label': 'Item ' + numOf(x), onclick: () => select(x) }, String(numOf(x))));
      }
    }
  }

  // i = the page for both sides; each = { o, s } to show a different page on each side
  async function go(i, each = null) {
    const n = Math.max(nOrig, nStd, 1);
    pg = Math.max(0, Math.min(n - 1, i));
    zoom.reset();
    const wantO = each && each.o != null ? each.o : pg, wantS = each && each.s != null ? each.s : pg;
    // The shorter sheet stays on its last page instead of going blank, and its heading says so (v1.77.0, Muz)
    const po = Math.min(wantO, Math.max(nOrig - 1, 0)), ps = Math.min(wantS, Math.max(nStd - 1, 0));
    lbl.textContent = wantO === wantS ? `Page ${pg + 1} of ${n}` : `Pages ${po + 1} · ${ps + 1} of ${n}`;
    bigPrev.hidden = pg <= 0; bigNext.hidden = pg >= n - 1;
    const my = ++job;
    const w = Math.floor(Math.min(620, colWidth()));
    const [o, s] = await Promise.all([
      po < nOrig ? draw(origDoc, po + 1, w, seen.o) : null,
      ps < nStd ? draw(stdDoc, ps + 1, w, seen.s) : null]);
    if (!alive || my !== job) return free(o, s);
    const old = cur;
    cur = { o, s }; shown = { o: po, s: ps };
    headO.textContent = po < wantO ? `ORIGINAL ENDS HERE (PAGE ${po + 1})` : nameO;
    headS.textContent = ps < wantS ? `STANDARD ENDS HERE (PAGE ${ps + 1})` : nameS;
    colO.replaceChildren(o ? o.canvas : h('p', { class: 'hint ck-none' }, 'The original has no page ' + (po + 1) + '.'));
    colS.replaceChildren(s ? s.canvas : h('p', { class: 'hint ck-none' }, 'The standard sheet has no page ' + (ps + 1) + '.'));
    free(old.o, old.s);
    paintBoxes();
    placeBig();
    if (sel) scrollToSel();
  }
  function colWidth() { return Math.max(200, colO.clientWidth || 300); }

  (async () => {
    try {
      lbl.textContent = 'Loading…';
      origDoc = opts.getOrigDoc ? await opts.getOrigDoc() : await openBytes(await loadPdfBytes(song.id));   // its own copy: the app lets go of the shared one after reading a song's key, and the pages stopped turning (v1.70.0)
      stdDoc = await openBytes(await opts.getStdBytes());
      if (!alive) { letGo(); return; }   // closed while loading
      nOrig = origDoc.numPages; nStd = stdDoc.numPages;
      if (!issues.some(x => x.kind === 'pages')) issues.push(...makeIssues({ origPages: nOrig, stdPages: nStd }));
      await locate(origDoc, nOrig, 'o'); await locate(stdDoc, nStd, 's');
      // item 1 first (or the first one still to do) when the window opens
      if (!opts.page) sel = issues.find(x => !x.done && x.find && (where.o.has(x) || where.s.has(x))) || null;
      renderList();
      if (sel) { const po = where.o.get(sel), ps = where.s.get(sel); await go(ps ? ps - 1 : po - 1, { o: po ? po - 1 : null, s: ps ? ps - 1 : null }); }
      else await go(pg);
      if (alive) hint.show();
    } catch (e) { colS.replaceChildren(h('p', { class: 'hint warn' }, 'Could not show the pages: ' + e.message)); }
  })();
  return { close };
}

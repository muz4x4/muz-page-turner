// Stage-notes editor: banner, finger/Pencil drawing, movable transparent text boxes.
import { h, icon, confirmBox } from './ui.js';
import { renderPage, pageSize } from './pdfrender.js';
import { drawAnnotations, drawBanner, bannerBand, pageAnn, BANNER_COLORS, INK_COLORS, TEXT_SIZES, INK_WIDTHS } from './annot.js';
import { saveSong } from './store.js';
import { setPedalHandler } from './pedal.js';
import { uid } from './db.js';
import { needsAnalysis, analyseSong, allKeyOptions, keyOptions, keyName, songShift } from './transpose.js';

const prefs = JSON.parse(localStorage.getItem('mpt.editorPrefs') || 'null') ||
  { mode: 'draw', ink: INK_COLORS[0], width: 'thin', textSize: 'm', halo: true };
const savePrefs = () => localStorage.setItem('mpt.editorPrefs', JSON.stringify(prefs));

export function openEditor(container, song, { onDone, noBanner = false }) {
  let pi = 0;
  let disp = { w: 0, h: 0 };   // the PDF page area on screen (CSS px, before zoom)
  let bandPx = 0;              // banner strip above the page (CSS px)
  let zoom = { z: 1, x: 0, y: 0 };
  let gesture = null, gestureHappened = false;
  let selected = null;     // selected text box id
  let penSeen = false;
  const undo = [];
  let saveTimer = null;
  let renderToken = 0;

  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => saveSong(song), 300); };
  const flush = () => { clearTimeout(saveTimer); return saveSong(song); };
  const snapshot = () => { undo.push({ pi, a: JSON.stringify(pageAnn(song, pi)) }); if (undo.length > 100) undo.shift(); };

  // ---------- DOM ----------
  const root = h('div', { class: 'ed' });
  const titleEl = h('h1', null, song.name);
  const pageInfo = h('span', { class: 'pageinfo' });
  const fitBtn = h('button', { class: 'btn', onclick: () => { setZoom(1, 0, 0); hiRes(); } }, 'Fit page');
  const prevBtn = h('button', { class: 'btn icon', 'aria-label': 'Previous page', onclick: () => go(pi - 1) }, icon('left'));
  const nextBtn = h('button', { class: 'btn icon', 'aria-label': 'Next page', onclick: () => go(pi + 1) }, icon('right'));
  const doneBtn = h('button', { class: 'btn primary', onclick: done }, 'Done');
  const gestureHint = h('p', { class: 'ed-hint' }, 'One finger to draw · Two fingers to move and zoom');
  root.append(h('div', { class: 'ed-head' }, h('div', { class: 'ed-title' }, titleEl, gestureHint), fitBtn, prevBtn, pageInfo, nextBtn, doneBtn));

  const stage = h('div', { class: 'ed-stage' });
  const wrap = h('div', { class: 'page-wrap' });
  const bannerCanvas = h('canvas', { class: 'banner-cv', 'aria-label': 'Stage notes banner' });
  const area = h('div', { class: 'page-area' });
  const pdfCanvas = h('canvas', { 'aria-label': 'Song page' });
  const annCanvas = h('canvas', { class: 'ann', 'aria-label': 'Drawing layer' });
  const textLayer = h('div', { style: { position: 'absolute', inset: 0, pointerEvents: 'none' } });
  area.append(pdfCanvas, annCanvas, textLayer);
  wrap.append(bannerCanvas, area);
  stage.append(wrap);
  root.append(stage);

  // ---------- tools ----------
  const bannerText = h('textarea', { class: 'text-input banner-text', placeholder: 'e.g. INTRO: 4 bars drums, then riff x2', rows: 2 });
  bannerText.value = song.banner.text || '';
  let refitT = null;
  const refit = () => { clearTimeout(refitT); refitT = setTimeout(fit, 120); };
  bannerText.addEventListener('input', () => { song.banner.text = bannerText.value; refit(); save(); });
  const bannerSw = BANNER_COLORS.map(c => h('button', { class: 'swatch', style: { background: c }, 'aria-label': 'Banner colour ' + c,
    onclick: () => { song.banner.color = c; fit(); save(); refreshTools(); } }));
  const bannerSizes = ['s', 'm', 'l'].map(sz => h('button', { class: 'btn', onclick: () => { song.banner.size = sz; fit(); save(); refreshTools(); } },
    { s: 'Small', m: 'Medium', l: 'Large' }[sz]));
  const allPagesBtn = h('button', { class: 'btn', onclick: () => { song.banner.allPages = !song.banner.allPages; fit(); save(); refreshTools(); } });

  const modeBtns = ['draw', 'text', 'erase'].map(m => h('button', { class: 'btn', onclick: () => setMode(m) }, { draw: 'Draw', text: 'Text', erase: 'Erase' }[m]));
  const undoBtn = h('button', { class: 'btn', onclick: doUndo }, 'Undo');
  const clearBtn = h('button', { class: 'btn danger', onclick: clearPage }, 'Clear');
  const inkSw = INK_COLORS.map(c => h('button', { class: 'swatch', style: { background: c }, 'aria-label': 'Ink colour ' + c, onclick: () => {
    prefs.ink = c; savePrefs();
    const tb = selTb(); if (tb) { snapshot(); tb.c = c; renderTexts(); save(); }
    refreshTools();
  } }));
  const widthBtns = ['thin', 'thick'].map(w => h('button', { class: 'btn small', onclick: () => { prefs.width = w; savePrefs(); refreshTools(); } }, w === 'thin' ? 'Thin' : 'Thick'));
  const sizeBtns = ['s', 'm', 'l'].map(sz => h('button', { class: 'btn small', style: { fontSize: { s: '12px', m: '16px', l: '21px' }[sz] }, onclick: () => {
    prefs.textSize = sz; savePrefs();
    const tb = selTb(); if (tb) { snapshot(); tb.s = TEXT_SIZES[sz]; renderTexts(); save(); }
    refreshTools();
  } }, 'A'));
  const haloBtn = h('button', { class: 'btn small', onclick: () => {
    prefs.halo = !prefs.halo; savePrefs();
    const tb = selTb(); if (tb) { snapshot(); tb.halo = prefs.halo; renderTexts(); save(); }
    refreshTools();
  } }, 'White outline');
  const delTextBtn = h('button', { class: 'btn small danger', onclick: () => { const tb = selTb(); if (tb) removeText(tb.id); } }, 'Delete text');

  // ---------- key / transpose ----------
  const keyBody = h('div', { class: 'key-body' });
  const keyGroup = noBanner ? null : h('div', { class: 'tool-group' }, h('h3', null, 'Key'), keyBody);
  async function renderKey() {
    if (!keyGroup) return;
    keyBody.replaceChildren(h('p', { class: 'hint' }, 'Reading the chords…'));
    if (needsAnalysis(song)) {
      try { await analyseSong(song); await flush(); }
      catch (e) { keyBody.replaceChildren(h('p', { class: 'hint' }, 'Could not read the chords: ' + e.message)); return; }
    }
    const k = song.key;
    if (!song.chordMap.count || !k || !k.orig) {
      keyBody.replaceChildren(h('p', { class: 'hint' }, 'No chord lines found in this song, so it can’t be transposed.'));
      return;
    }
    const kv = o => o.pc + (o.minor ? 'm' : '');
    const origSel = h('select', { class: 'text-input key-sel', 'aria-label': 'Song key' },
      ...allKeyOptions().map(o => h('option', { value: kv(o) }, o.name)));
    origSel.value = kv(k.orig);
    origSel.addEventListener('change', async () => {
      const [pc, minor] = [parseInt(origSel.value, 10), origSel.value.endsWith('m')];
      k.orig = { pc, minor }; k.set = true; k.to = null;
      await changed();
    });
    const toSel = h('select', { class: 'text-input key-sel', 'aria-label': 'Play in key' },
      ...keyOptions(k.orig.minor).map(o => {
        let d = ((o.pc - k.orig.pc) % 12 + 12) % 12; if (d > 6) d -= 12;
        return h('option', { value: o.pc }, o.name + (d ? ` (${d > 0 ? '+' : ''}${d})` : ' (original)'));
      }));
    toSel.value = String(k.to == null ? k.orig.pc : k.to);
    toSel.addEventListener('change', async () => { const pc = parseInt(toSel.value, 10); k.to = pc === k.orig.pc ? null : pc; await changed(); });
    const revert = h('button', { class: 'btn', disabled: !songShift(song), onclick: async () => { k.to = null; await changed(); } }, 'Revert to original key');
    const hasMarks = Object.values(song.ann || {}).some(a => (a.strokes && a.strokes.length) || (a.texts && a.texts.length));
    keyBody.replaceChildren(
      h('div', { class: 'tool-row' }, h('span', { class: 'lbl' }, 'Song is in'), origSel,
        h('span', { class: 'hint' }, k.set ? '(you set this)' : '(guessed from the chords, change it if wrong)')),
      h('div', { class: 'tool-row' }, h('span', { class: 'lbl' }, 'Play in'), toSel, revert),
      songShift(song) && hasMarks ? h('p', { class: 'hint warn' }, 'Drawings and text boxes stay where you put them. Check they still line up with the new chords.') : '');
  }
  async function changed() { await flush(); hiRes(); renderKey(); }

  root.append(h('div', { class: 'ed-tools' }, keyGroup,
    noBanner ? null : h('div', { class: 'tool-group' },
      h('h3', null, 'Stage notes banner'),
      bannerText,
      h('div', { class: 'tool-row' }, h('span', { class: 'lbl' }, 'Colour'), ...bannerSw),
      h('div', { class: 'tool-row' }, h('span', { class: 'lbl' }, 'Size'), h('div', { class: 'seg' }, ...bannerSizes)),
      allPagesBtn),
    h('div', { class: 'tool-group' },
      h('h3', null, 'Finger or Apple Pencil'),
      h('div', { class: 'tool-row' }, h('div', { class: 'seg' }, ...modeBtns, undoBtn, clearBtn)),
      h('div', { class: 'tool-row' }, h('span', { class: 'lbl' }, 'Colour'), ...inkSw),
      h('div', { class: 'tool-row' }, h('span', { class: 'lbl' }, 'Line'), ...widthBtns),
      h('div', { class: 'tool-row' }, h('span', { class: 'lbl' }, 'Text'), ...sizeBtns, haloBtn, delTextBtn)),
  ));

  container.replaceChildren(root);

  function refreshTools() {
    bannerSw.forEach((b, k) => b.classList.toggle('on', song.banner.color === BANNER_COLORS[k]));
    bannerSizes.forEach((b, k) => b.classList.toggle('on', song.banner.size === ['s', 'm', 'l'][k]));
    allPagesBtn.textContent = song.banner.allPages ? 'Banner on every page' : 'Banner on first page only';
    modeBtns.forEach((b, k) => b.classList.toggle('on', prefs.mode === ['draw', 'text', 'erase'][k]));
    const tb = selTb();
    const color = tb ? tb.c : prefs.ink;
    inkSw.forEach((b, k) => b.classList.toggle('on', color === INK_COLORS[k]));
    widthBtns.forEach((b, k) => b.classList.toggle('on', prefs.width === ['thin', 'thick'][k]));
    const size = tb ? Object.keys(TEXT_SIZES).find(k => Math.abs(TEXT_SIZES[k] - tb.s) < 1e-6) : prefs.textSize;
    sizeBtns.forEach((b, k) => b.classList.toggle('on', size === ['s', 'm', 'l'][k]));
    haloBtn.classList.toggle('on', tb ? tb.halo !== false : prefs.halo);
    delTextBtn.disabled = !tb;
    undoBtn.disabled = !undo.length;
    wrap.className = 'page-wrap mode-' + prefs.mode;
    gestureHint.textContent = { draw: 'One finger to draw · Two fingers to move and zoom',
      text: 'Tap the page to add text · Two fingers to move and zoom',
      erase: 'One finger to erase · Two fingers to move and zoom' }[prefs.mode];
    fitBtn.disabled = zoom.z === 1;
    prevBtn.disabled = pi === 0;
    nextBtn.disabled = pi >= song.pageCount - 1;
    pageInfo.textContent = `Page ${pi + 1} of ${song.pageCount}`;
  }

  function setMode(m) {
    prefs.mode = m; savePrefs();
    if (m !== 'text') select(null);
    refreshTools();
  }

  // ---------- sizing & rendering ----------
  function fit() {
    const r = stage.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return;
    const { w: pw, h: ph } = pageSize(song, pi);
    const band = bannerBand(song, pi, pw);
    const scale = Math.min(r.width / pw, r.height / (ph + band));
    disp = { w: Math.floor(pw * scale), h: Math.floor(ph * scale) };
    bandPx = Math.round(band * scale);
    wrap.style.width = disp.w + 'px';
    wrap.style.height = (disp.h + bandPx) + 'px';
    area.style.top = bandPx + 'px';
    area.style.height = disp.h + 'px';
    bannerCanvas.style.height = bandPx + 'px';
    bannerCanvas.hidden = !bandPx;
    applyZoom();
    renderTexts();
    hiRes();
  }

  // Draw the page, drawings and banner sharp at the current zoom.
  function hiRes() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    let res = dpr * zoom.z;
    const maxRes = Math.sqrt(8e6 / Math.max(1, disp.w * (disp.h + bandPx)));
    res = Math.min(res, maxRes);
    annCanvas.width = Math.round(disp.w * res);
    annCanvas.height = Math.round(disp.h * res);
    redrawAnn();
    redrawBanner(res);
    const my = ++renderToken;
    renderPage(song, pi, disp.w * res, { annotations: false }).then(c => {
      if (my !== renderToken) return;
      pdfCanvas.width = c.width; pdfCanvas.height = c.height;
      pdfCanvas.getContext('2d').drawImage(c, 0, 0);
    }).catch(e => console.error(e));
  }

  function redrawBanner(res) {
    if (!bandPx) return;
    bannerCanvas.width = Math.round(disp.w * res);
    bannerCanvas.height = Math.round(bandPx * res);
    const ctx = bannerCanvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, bannerCanvas.width, bannerCanvas.height);
    drawBanner(ctx, song, bannerCanvas.width);
  }

  // ---------- pinch zoom (two fingers zoom and pan, one finger draws) ----------
  function applyZoom() {
    wrap.style.transformOrigin = '0 0';
    wrap.style.transform = zoom.z === 1 ? '' : `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.z})`;
    fitBtn.disabled = zoom.z === 1;
  }
  function setZoom(z, x, y) {
    z = Math.min(5, Math.max(1, z));
    if (z <= 1.001) { z = 1; x = 0; y = 0; }
    zoom = { z, x, y };
    applyZoom();
  }
  const touches = new Map();
  let hiResT = null;
  const pt = e => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  stage.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch') return;
    if (!touches.size) gestureHappened = false;
    touches.set(e.pointerId, pt(e));
    if (touches.size === 2) {
      gestureHappened = true;
      cancelStroke();
      const [a, b] = [...touches.values()];
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const o = { x: wrap.offsetLeft, y: wrap.offsetTop };
      gesture = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: zoom.z,
        px: (m.x - o.x - zoom.x) / zoom.z, py: (m.y - o.y - zoom.y) / zoom.z, o };
      e.stopPropagation();
    }
  }, true);
  stage.addEventListener('pointermove', e => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, pt(e));
    if (!gesture || touches.size < 2) { if (gesture) e.stopPropagation(); return; }
    e.stopPropagation(); e.preventDefault();
    const [a, b] = [...touches.values()];
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const z = Math.min(5, Math.max(1, gesture.z0 * Math.hypot(a.x - b.x, a.y - b.y) / gesture.d0));
    setZoom(z, m.x - gesture.o.x - gesture.px * z, m.y - gesture.o.y - gesture.py * z);
  }, true);
  const touchEnd = e => {
    if (!touches.has(e.pointerId)) return;
    touches.delete(e.pointerId);
    if (gesture || gestureHappened) e.stopPropagation();
    if (gesture && touches.size < 2) {
      gesture = null;
      clearTimeout(hiResT); hiResT = setTimeout(hiRes, 200);
    }
  };
  stage.addEventListener('pointerup', touchEnd, true);
  stage.addEventListener('pointercancel', touchEnd, true);

  function cancelStroke() {
    if (!cur) return;
    if (!cur.erase || !cur.hit) undo.pop();
    cur = null;
    redrawAnn();
  }

  function redrawAnn() {
    const ctx = annCanvas.getContext('2d');
    ctx.clearRect(0, 0, annCanvas.width, annCanvas.height);
    drawAnnotations(ctx, song, pi, annCanvas.width, annCanvas.height, { skipTexts: true, banner: false });
  }

  // ---------- text boxes ----------
  const selTb = () => selected && pageAnn(song, pi).texts.find(t => t.id === selected);

  function renderTexts() {
    textLayer.replaceChildren();
    for (const tb of pageAnn(song, pi).texts) textLayer.appendChild(textEl(tb));
  }

  function textEl(tb) {
    const tx = h('span', { class: 'tx', contenteditable: 'plaintext-only', spellcheck: 'false', autocapitalize: 'sentences' });
    tx.textContent = tb.t;
    const grip = h('button', { class: 'grip', 'aria-label': 'Move text' }, icon('move'));
    const del = h('button', { class: 'del', 'aria-label': 'Delete text' }, icon('x'));
    const el = h('div', { class: 'tbox' + (tb.halo !== false ? ' halo' : '') + (tb.id === selected ? ' sel' : ''), 'data-id': tb.id }, grip, del, tx);
    Object.assign(el.style, {
      left: (tb.x * disp.w - 4) + 'px', top: (tb.y * disp.h - 2) + 'px',
      fontSize: (tb.s * disp.w) + 'px', color: tb.c,
    });
    let before = null;
    tx.addEventListener('focus', () => { before = JSON.stringify(pageAnn(song, pi)); select(tb.id, false); });
    tx.addEventListener('input', () => { tb.t = tx.innerText.replace(/\n$/, ''); save(); });
    tx.addEventListener('blur', () => {
      if (before && before !== JSON.stringify(pageAnn(song, pi))) { undo.push({ pi, a: before }); refreshTools(); }
      if (!tb.t.trim()) setTimeout(() => { if (selected !== tb.id) removeText(tb.id, true); }, 0);
    });
    el.addEventListener('pointerdown', e => { if (prefs.mode === 'text') { e.stopPropagation(); if (selected !== tb.id) select(tb.id, false); } });
    del.addEventListener('pointerup', e => { e.stopPropagation(); removeText(tb.id); });
    grip.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      grip.setPointerCapture(e.pointerId);
      snapshot();
      const sx = e.clientX, sy = e.clientY, ox = tb.x, oy = tb.y;
      const move = ev => {
        tb.x = Math.min(0.98, Math.max(0, ox + (ev.clientX - sx) / (disp.w * zoom.z)));
        tb.y = Math.min(0.98, Math.max(0, oy + (ev.clientY - sy) / (disp.h * zoom.z)));
        el.style.left = (tb.x * disp.w - 4) + 'px';
        el.style.top = (tb.y * disp.h - 2) + 'px';
      };
      const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); save(); refreshTools(); };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
    });
    return el;
  }

  function select(id, rerender = true) {
    if (selected === id) return;
    const prev = selected;
    selected = id;
    textLayer.querySelectorAll('.tbox').forEach(el => el.classList.toggle('sel', el.dataset.id === id));
    if (prev && prev !== id) {
      const old = pageAnn(song, pi).texts.find(t => t.id === prev);
      if (old && !old.t.trim()) removeText(prev, true);
    }
    if (rerender) renderTexts();
    refreshTools();
  }

  function addText(x, y) {
    snapshot();
    const tb = { id: uid(), x, y, t: '', c: prefs.ink, s: TEXT_SIZES[prefs.textSize], halo: prefs.halo };
    pageAnn(song, pi).texts.push(tb);
    selected = tb.id;
    renderTexts();
    refreshTools();
    const tx = textLayer.querySelector(`[data-id="${tb.id}"] .tx`);
    if (tx) tx.focus();
  }

  function removeText(id, silent) {
    const a = pageAnn(song, pi);
    const tb = a.texts.find(t => t.id === id);
    if (!tb) return;
    if (!silent && tb.t.trim()) snapshot();
    a.texts = a.texts.filter(t => t.id !== id);
    if (selected === id) selected = null;
    renderTexts(); refreshTools(); save();
  }

  // ---------- drawing / erasing / placing text ----------
  let cur = null;
  let textDown = null;
  annCanvas.addEventListener('pointerup', e => {
    const d = textDown; textDown = null;
    if (!d || d.id !== e.pointerId || prefs.mode !== 'text' || gestureHappened) return;
    if (Math.hypot(e.clientX - d.cx, e.clientY - d.cy) > 12) return;
    if (selected) { document.activeElement && document.activeElement.blur(); select(null); return; }
    addText(d.x, d.y);
  });
  annCanvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'pen') penSeen = true;
    const r = annCanvas.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (prefs.mode === 'text') { textDown = { id: e.pointerId, cx: e.clientX, cy: e.clientY, x, y }; e.preventDefault(); return; }
    if (penSeen && e.pointerType === 'touch') return; // palm rejection once the Pencil is in use
    e.preventDefault();
    annCanvas.setPointerCapture(e.pointerId);
    if (prefs.mode === 'erase') { snapshot(); cur = { erase: true, id: e.pointerId, hit: false }; eraseAt(x, y); return; }
    snapshot();
    cur = { id: e.pointerId, st: { c: prefs.ink, w: INK_WIDTHS[prefs.width], p: [x, y] } };
  });
  annCanvas.addEventListener('pointermove', e => {
    if (!cur || e.pointerId !== cur.id) return;
    const r = annCanvas.getBoundingClientRect();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of (evs.length ? evs : [e])) {
      const x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
      if (cur.erase) { eraseAt(x, y); continue; }
      const p = cur.st.p;
      const lx = p[p.length - 2], ly = p[p.length - 1];
      if (Math.hypot((x - lx) * r.width, (y - ly) * r.height) < 1.5) continue;
      p.push(+x.toFixed(5), +y.toFixed(5));
      const ctx = annCanvas.getContext('2d');
      ctx.strokeStyle = cur.st.c; ctx.lineWidth = Math.max(1, cur.st.w * annCanvas.width); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(lx * annCanvas.width, ly * annCanvas.height); ctx.lineTo(x * annCanvas.width, y * annCanvas.height); ctx.stroke();
    }
  });
  const endStroke = e => {
    if (!cur || e.pointerId !== cur.id) return;
    if (cur.erase) { if (!cur.hit) undo.pop(); }
    else { pageAnn(song, pi).strokes.push(cur.st); }
    cur = null;
    redrawAnn(); save(); refreshTools();
  };
  annCanvas.addEventListener('pointerup', endStroke);
  annCanvas.addEventListener('pointercancel', endStroke);

  function eraseAt(x, y) {
    const a = pageAnn(song, pi);
    const rad = 14;
    const before = a.strokes.length;
    a.strokes = a.strokes.filter(st => {
      for (let k = 0; k < st.p.length; k += 2) {
        if (Math.hypot((st.p[k] - x) * disp.w, (st.p[k + 1] - y) * disp.h) < rad / zoom.z + st.w * disp.w / 2) return false;
      }
      return true;
    });
    if (a.strokes.length !== before) { cur.hit = true; redrawAnn(); }
  }

  function doUndo() {
    const u = undo.pop();
    if (!u) return;
    song.ann[u.pi] = JSON.parse(u.a);
    selected = null;
    if (u.pi !== pi) { pi = u.pi; fit(); } else { redrawAnn(); renderTexts(); }
    save(); refreshTools();
  }

  async function clearPage() {
    const a = pageAnn(song, pi);
    if (!a.strokes.length && !a.texts.length) return;
    if (!await confirmBox('Clear this page?', 'Removes the drawings and text boxes on this page. The banner stays. You can undo.', 'Clear page', true)) return;
    snapshot();
    song.ann[pi] = { strokes: [], texts: [] };
    selected = null;
    redrawAnn(); renderTexts(); save(); refreshTools();
  }

  function go(n) {
    if (n < 0 || n >= song.pageCount || n === pi) return;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    selected = null;
    pi = n;
    zoom = { z: 1, x: 0, y: 0 };
    fit(); refreshTools();
  }

  async function done() {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    await flush();
    cleanup();
    onDone();
  }

  const ro = new ResizeObserver(() => fit());
  ro.observe(stage);
  setPedalHandler(dir => go(pi + (dir === 'next' ? 1 : -1)));
  refreshTools();
  renderKey();

  function cleanup() {
    ro.disconnect(); setPedalHandler(null);
    for (const c of [pdfCanvas, annCanvas, bannerCanvas]) { c.width = 0; c.height = 0; } // free iPad canvas memory
  }
  return { cleanup: () => { flush(); cleanup(); } };
}

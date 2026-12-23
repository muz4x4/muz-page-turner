// Run Sheet: one PDF (the gig's list of sets) shown in a floating window that stays on top,
// even over Play. Move it by its title bar, resize it by the corner, pinch to zoom.
// Where it sits, its size and zoom are remembered, separately for portrait and landscape.
import { h, icon } from './ui.js';
import { state } from './store.js';
import { gigName } from './gigs.js';
import { renderPage, pageSize, releaseIfUncached } from './pdfrender.js';
import { zoomHint } from './zoomhint.js';
import { nextZ } from './floatwin.js';

const LS = 'mpt.runsheet.geo';
const MIN_W = 280, MIN_H = 200, HEAD = 56;
const MAX_ZOOM = 5;

let W = null; // the open window
let hooks = { onEdit: null, onChoose: null, canEdit: () => true };

export function initRunSheet(h0) { hooks = { ...hooks, ...h0 }; }
export const isRunSheetOpen = () => !!W;

const orient = () => (innerWidth > innerHeight ? 'landscape' : 'portrait');

function loadGeo() {
  let all = {};
  try { all = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch {}
  const o = orient();
  // Stored as fractions of the screen, so it lands in a sensible place after a rotation.
  const def = o === 'landscape' ? { x: 0.5, y: 0.08, w: 0.48, h: 0.84, zoom: 1, sx: 0, sy: 0 }
                                : { x: 0.06, y: 0.42, w: 0.88, h: 0.5, zoom: 1, sx: 0, sy: 0 };
  return { ...def, ...(all[o] || {}) };
}
function saveGeo() {
  if (!W) return;
  let all = {};
  try { all = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch {}
  const b = W.body;
  all[W.orient] = {
    // Divide by the screen size the window was laid out for (after a rotation innerWidth is already new).
    x: W.px.x / W.vw, y: W.px.y / W.vh, w: W.px.w / W.vw, h: W.px.h / W.vh,
    zoom: W.zoom,
    sx: b.scrollWidth > b.clientWidth ? b.scrollLeft / (b.scrollWidth - b.clientWidth) : 0,
    sy: b.scrollHeight > b.clientHeight ? b.scrollTop / (b.scrollHeight - b.clientHeight) : 0,
  };
  localStorage.setItem(LS, JSON.stringify(all));
}
let saveT = null;
const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(saveGeo, 250); };

// Fit the window on screen (after a move, resize or rotation).
function clampPx(p) {
  const vw = innerWidth, vh = innerHeight;
  const w = Math.min(Math.max(MIN_W, p.w), vw), hh = Math.min(Math.max(MIN_H, p.h), vh);
  const x = Math.min(Math.max(0, p.x), vw - w), y = Math.min(Math.max(0, p.y), vh - hh);
  return { x, y, w, h: hh };
}

function applyPx() {
  W.px = clampPx(W.px);
  W.vw = innerWidth; W.vh = innerHeight;
  Object.assign(W.el.style, { left: W.px.x + 'px', top: W.px.y + 'px', width: W.px.w + 'px', height: W.px.h + 'px' });
}

export function toggleRunSheet() { W ? closeRunSheet() : openRunSheet(); }

export function openRunSheet() {
  if (W) { refreshRunSheet(); return; }
  const g = loadGeo();
  const el = h('div', { class: 'rs-win', role: 'dialog', 'aria-label': 'Run Sheet' });
  const title = h('span', { class: 'rs-title' }, 'Run Sheet');
  // pinch and Normal size, the same as every other sheet (v1.72.0, Muz)
  const normal = h('button', { class: 'zoom-pill', hidden: true, onclick: () => normalSize() }, 'Normal size');
  const hint = zoomHint(el, { title: 'Run Sheet', points: () => [
    ['One finger', 'also scrolls down the page at normal size.'],
    ['Drag the title bar', 'to move the window, and its bottom right corner to change its size.'],
    ['Its place, size and zoom', 'are remembered, separately for portrait and landscape.'],
    ['Edit', 'draws and writes on it, and ⋯ picks another file. Both are hidden while you play.'],
  ] });
  const editBtn = h('button', { class: 'btn rs-b', onclick: () => hooks.onEdit && hooks.onEdit() }, icon('pencil'), 'Edit');
  const fileBtn = h('button', { class: 'btn icon rs-b', 'aria-label': 'Run Sheet file', onclick: () => hooks.onChoose && hooks.onChoose() }, icon('more'));
  const closeBtn = h('button', { class: 'btn rs-close', 'aria-label': 'Close Run Sheet', onclick: closeRunSheet }, icon('x'), 'Close');
  const head = h('div', { class: 'rs-head' }, h('span', { class: 'rs-grip' }, icon('move')), title, hint.btn, editBtn, fileBtn, closeBtn);
  const pages = h('div', { class: 'rs-pages' });
  const body = h('div', { class: 'rs-body' }, pages);
  const corner = h('div', { class: 'rs-corner', 'aria-label': 'Resize' });
  el.append(head, body, corner, normal);
  document.body.appendChild(el);
  el.style.zIndex = String(nextZ());
  el.addEventListener('pointerdown', () => { el.style.zIndex = String(nextZ()); }, true);

  W = { el, head, body, pages, title, editBtn, fileBtn, normal, hint, zoom: g.zoom || 1, orient: orient(),
    px: { x: g.x * innerWidth, y: g.y * innerHeight, w: g.w * innerWidth, h: g.h * innerHeight },
    canvases: [], token: 0, restore: { sx: g.sx, sy: g.sy } };
  applyPx();

  // ----- move by the title bar -----
  head.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    head.setPointerCapture(e.pointerId);
    const sx = e.clientX, sy = e.clientY, ox = W.px.x, oy = W.px.y;
    const move = ev => { W.px.x = ox + ev.clientX - sx; W.px.y = oy + ev.clientY - sy; applyPx(); };
    const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); saveGeo(); };
    head.addEventListener('pointermove', move);
    head.addEventListener('pointerup', up);
    head.addEventListener('pointercancel', up);
  });

  // ----- resize by the corner -----
  corner.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    corner.setPointerCapture(e.pointerId);
    const sx = e.clientX, sy = e.clientY, ow = W.px.w, oh = W.px.h;
    const move = ev => { W.px.w = ow + ev.clientX - sx; W.px.h = oh + ev.clientY - sy; applyPx(); layoutPages(false); };
    const up = () => { corner.removeEventListener('pointermove', move); corner.removeEventListener('pointerup', up); corner.removeEventListener('pointercancel', up); layoutPages(true); saveGeo(); };
    corner.addEventListener('pointermove', move);
    corner.addEventListener('pointerup', up);
    corner.addEventListener('pointercancel', up);
  });

  // ----- one finger pans, two fingers zoom (the app handles both, so nothing leaks to the page behind) -----
  const touches = new Map();
  let pan = null, pinch = null;
  body.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    e.stopPropagation();
    body.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 1) pan = { x: e.clientX, y: e.clientY, sl: body.scrollLeft, st: body.scrollTop };
    if (touches.size === 2) {
      pan = null;
      const [a, b] = [...touches.values()];
      const r = body.getBoundingClientRect();
      const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
      pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: W.zoom,
        cx: (body.scrollLeft + mx) / W.zoom, cy: (body.scrollTop + my) / W.zoom, mx, my };
    }
  });
  body.addEventListener('pointermove', e => {
    if (!touches.has(e.pointerId)) return;
    e.stopPropagation();
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size >= 2) {
      const [a, b] = [...touches.values()];
      const z = Math.min(MAX_ZOOM, Math.max(1, pinch.z0 * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d0));
      setZoom(z, pinch.cx * z - pinch.mx, pinch.cy * z - pinch.my, false);
    } else if (pan) {
      body.scrollLeft = pan.sl - (e.clientX - pan.x);
      body.scrollTop = pan.st - (e.clientY - pan.y);
    }
  });
  const end = e => {
    if (!touches.has(e.pointerId)) return;
    e.stopPropagation();
    touches.delete(e.pointerId);
    if (pinch && touches.size < 2) { pinch = null; layoutPages(true); }
    if (!touches.size) { pan = null; saveSoon(); }
  };
  body.addEventListener('pointerup', end);
  body.addEventListener('pointercancel', end);
  body.addEventListener('wheel', e => { e.stopPropagation(); saveSoon(); }, { passive: true });
  body.addEventListener('scroll', saveSoon, { passive: true });
  el.addEventListener('contextmenu', e => e.preventDefault());

  // ----- rotation / window size -----
  let rT = null;
  W.onResize = () => {
    clearTimeout(rT);
    rT = setTimeout(() => {
      if (!W) return;
      const o = orient();
      if (o !== W.orient) {
        saveGeo();
        W.orient = o;
        const g2 = loadGeo();
        W.px = { x: g2.x * innerWidth, y: g2.y * innerHeight, w: g2.w * innerWidth, h: g2.h * innerHeight };
        W.zoom = g2.zoom || 1;
        W.restore = { sx: g2.sx, sy: g2.sy };
      }
      applyPx();
      layoutPages(true);
    }, 250);
  };
  window.addEventListener('resize', W.onResize);
  window.addEventListener('orientationchange', W.onResize);

  refreshRunSheet();
  if (state.runsheet) hint.show();
}

export function closeRunSheet() {
  if (!W) return;
  saveGeo();
  window.removeEventListener('resize', W.onResize);
  window.removeEventListener('orientationchange', W.onResize);
  for (const c of W.canvases) releaseIfUncached(c);
  W.el.remove();
  W = null;
  document.dispatchEvent(new CustomEvent('runsheet-change'));
}

// Re-read the Run Sheet (after import or editing) and redraw.
export function refreshRunSheet() {
  if (!W) return;
  const rs = state.runsheet;
  const playing = updateRunSheetButtons();
  W.title.textContent = state.gig ? `Run Sheet · ${gigName(state.gig)}` : 'Run Sheet';
  for (const c of W.canvases) releaseIfUncached(c);
  W.canvases = [];
  W.pages.replaceChildren();
  if (!rs) {
    W.pages.append(h('div', { class: 'rs-empty' },
      h('p', null, 'This gig has no Run Sheet yet.'),
      playing ? h('p', null, 'Exit Play to choose one.') :
        h('button', { class: 'btn primary', onclick: () => hooks.onChoose && hooks.onChoose() }, 'Choose the Run Sheet file')));
    W.pages.style.width = '';
    document.dispatchEvent(new CustomEvent('runsheet-change'));
    return;
  }
  for (let i = 0; i < rs.pageCount; i++) W.pages.append(h('div', { class: 'rs-page' }));
  layoutPages(true);
  document.dispatchEvent(new CustomEvent('runsheet-change'));
}

// Edit and file buttons are hidden while playing a set.
export function updateRunSheetButtons() {
  if (!W) return false;
  const rs = state.runsheet;
  const playing = !hooks.canEdit();
  W.editBtn.hidden = !rs || playing;
  W.fileBtn.hidden = playing;
  W.hint.btn.hidden = !rs;
  if (!rs) W.normal.hidden = true;
  return playing;
}

function setZoom(z, sl, st, render = true) {
  W.zoom = Math.min(MAX_ZOOM, Math.max(1, z));
  layoutPages(render);
  W.body.scrollLeft = sl; W.body.scrollTop = st;
  if (render) saveSoon();
}
function normalSize() {   // the lines in the middle stay in the middle
  const b = W.body, cy = (b.scrollTop + b.clientHeight / 2) / W.zoom;
  setZoom(1, 0, cy - b.clientHeight / 2);
}

// Size the pages: zoom 1 = page width fits the window. render=false just stretches (during gestures).
function layoutPages(render) {
  const rs = state.runsheet;
  if (!W || !rs) return;
  const bw = W.body.clientWidth;
  if (bw < 20) return;
  const cssW = Math.floor(bw * W.zoom);
  W.pages.style.width = cssW + 'px';
  W.normal.hidden = W.zoom < 1.02;
  if (!W.normal.hidden) W.hint.hide();
  const slots = [...W.pages.children];
  slots.forEach((slot, i) => {
    const { w, h: ph } = pageSize(rs, i);
    slot.style.height = Math.round(cssW * ph / w) + 'px';
  });
  if (W.restore) {
    const { sx, sy } = W.restore; W.restore = null;
    requestAnimationFrame(() => {
      if (!W) return;
      const b = W.body;
      b.scrollLeft = sx * (b.scrollWidth - b.clientWidth);
      b.scrollTop = sy * (b.scrollHeight - b.clientHeight);
    });
  }
  if (!render) return;
  const my = ++W.token;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  slots.forEach((slot, i) => {
    renderPage(rs, i, cssW * dpr).then(c => {
      if (!W || my !== W.token) return;
      const old = slot.firstChild;
      if (old === c) return;
      slot.replaceChildren(c);
      W.canvases = W.canvases.filter(x => x !== old);
      if (old) releaseIfUncached(old);
      W.canvases.push(c);
    }).catch(e => { if (W) slot.replaceChildren(h('p', { class: 'rs-empty' }, 'Could not show the Run Sheet: ' + e.message)); });
  });
}

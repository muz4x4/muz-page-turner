// A floating window that stays on top (also over Play): drag the title bar to move,
// drag the amber corner to resize. Place and size are remembered per orientation.
import { h, icon } from './ui.js';

const MIN_W = 300, MIN_H = 220;
let topZ = 150;
export const nextZ = () => ++topZ;
const orient = () => (innerWidth > innerHeight ? 'landscape' : 'portrait');

export function createFloatWin({ key, defaults, title = '', buttons = [], onClose, onResize, className = '', keepOnClose = false }) {
  let LS = 'mpt.win.' + key, minW = MIN_W, minH = MIN_H;
  const loadGeo = () => {
    let all = {};
    try { all = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch {}
    return { ...defaults[orient()], ...(all[orient()] || {}) };
  };
  const el = h('div', { class: 'rs-win ' + className, role: 'dialog', 'aria-label': title });
  const titleEl = h('span', { class: 'rs-title' }, title);
  const closeBtn = h('button', { class: 'btn rs-close', 'aria-label': 'Close ' + title, onclick: () => close() }, icon('x'), 'Close');
  const head = h('div', { class: 'rs-head' }, h('span', { class: 'rs-grip' }, icon('move')), titleEl, ...buttons, closeBtn);
  const body = h('div', { class: 'fw-body' });
  const corner = h('div', { class: 'rs-corner', 'aria-label': 'Resize' });
  el.append(head, body, corner);
  document.body.appendChild(el);

  const g = loadGeo();
  const W = { orient: orient(), px: { x: g.x * innerWidth, y: g.y * innerHeight, w: g.w * innerWidth, h: g.h * innerHeight }, vw: innerWidth, vh: innerHeight };
  const apply = () => {
    const vw = innerWidth, vh = innerHeight, p = W.px;
    const w = Math.min(Math.max(minW, p.w), vw), hh = Math.min(Math.max(minH, p.h), vh);
    W.px = { w, h: hh, x: Math.min(Math.max(0, p.x), vw - w), y: Math.min(Math.max(0, p.y), vh - hh) };
    W.vw = vw; W.vh = vh;
    Object.assign(el.style, { left: W.px.x + 'px', top: W.px.y + 'px', width: W.px.w + 'px', height: W.px.h + 'px' });
  };
  const save = () => {
    let all = {};
    try { all = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch {}
    all[W.orient] = { x: W.px.x / W.vw, y: W.px.y / W.vh, w: W.px.w / W.vw, h: W.px.h / W.vh };
    localStorage.setItem(LS, JSON.stringify(all));
  };
  const front = () => { el.style.zIndex = String(nextZ()); };
  front();
  apply();

  el.addEventListener('pointerdown', front, true);
  const dragger = (handle, fn) => handle.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    e.preventDefault(); e.stopPropagation();
    handle.setPointerCapture(e.pointerId);
    const sx = e.clientX, sy = e.clientY, o = { ...W.px };
    const move = ev => { fn(o, ev.clientX - sx, ev.clientY - sy); apply(); onResize && onResize(); };
    const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up); save(); };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  });
  dragger(head, (o, dx, dy) => { W.px.x = o.x + dx; W.px.y = o.y + dy; });
  dragger(corner, (o, dx, dy) => { W.px.w = o.w + dx; W.px.h = o.h + dy; });

  let rT = null;
  const onWin = () => {
    clearTimeout(rT);
    rT = setTimeout(() => {
      if (!el.isConnected) return;
      if (orient() !== W.orient) {
        save();
        W.orient = orient();
        const g2 = loadGeo();
        W.px = { x: g2.x * innerWidth, y: g2.y * innerHeight, w: g2.w * innerWidth, h: g2.h * innerHeight };
      }
      apply(); onResize && onResize();
    }, 250);
  };
  window.addEventListener('resize', onWin);
  window.addEventListener('orientationchange', onWin);

  // keepOnClose: just hide the window, so what is inside (like a video player) stays ready for next time.
  function close() {
    if (!el.isConnected || el.hidden) return;
    save();
    if (keepOnClose) { el.hidden = true; onClose && onClose(); return; }
    window.removeEventListener('resize', onWin);
    window.removeEventListener('orientationchange', onWin);
    el.remove();
    onClose && onClose();
  }
  const show = () => { el.hidden = false; apply(); front(); };
  // Switch to another remembered place and size (e.g. the YouTube mini tile), with its own smallest size.
  const useGeo = (k, defs, mw = MIN_W, mh = MIN_H) => {
    save(); LS = 'mpt.win.' + k; defaults = defs; minW = mw; minH = mh;
    const g2 = loadGeo(); W.orient = orient();
    W.px = { x: g2.x * innerWidth, y: g2.y * innerHeight, w: g2.w * innerWidth, h: g2.h * innerHeight };
    apply(); onResize && onResize();
  };
  return { el, body, close, front, show, useGeo, isShown: () => el.isConnected && !el.hidden, setTitle: t => { titleEl.textContent = t; } };
}

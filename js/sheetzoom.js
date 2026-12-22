// Pinch zoom for the sheet beside the words box (v1.68.0, Muz): two fingers zoom, one finger moves
// the sheet when zoomed, a tap is passed on. The page keeps its size on the screen; it zooms inside it.
import { h } from './ui.js';
const MAX = 5, EDGE = 60;   // EDGE: how far a zoomed page may be pulled past its edge, clear of the big ‹ › buttons

// onTap(canvas, x, y) in screen points; sharpen(width) resolves to a canvas of the page on show drawn at that width.
export function sheetZoom({ onTap, onZoom, sharpen }) {
  const el = h('div', { class: 'pc-zoom' });
  let c = null, w = 0, ht = 0, z = 1, x = 0, y = 0, g = null, moved = false, timer = null, job = 0, sharp = null, sharpW = 0;
  function apply() {
    const e = z > 1 ? EDGE : 0;
    x = Math.min(e, Math.max(w - w * z - e, x)); y = Math.min(e, Math.max(ht - ht * z - e, y));
    for (const k of [c, sharp]) if (k) k.style.transform = z > 1 ? `translate(${x}px, ${y}px) scale(${z})` : '';
    el.classList.toggle('zoomed', z > 1);
    onZoom(z);
  }
  function dropSharp() { job++; clearTimeout(timer); if (sharp) { sharp.remove(); sharp.width = sharp.height = 0; } sharp = null; sharpW = 0; }
  // Draw the page again at the zoomed size once the fingers rest, so small words stay clear.
  function later() {
    clearTimeout(timer);
    if (z <= 1) return dropSharp();
    timer = setTimeout(async () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1), want = Math.min(w * z, 2800 / dpr), my = ++job;   // iPad limits how big a picture can be
      if (want <= sharpW * 1.1) return;
      try {
        const s = await sharpen(want);
        if (my !== job || !s) return;
        if (sharp) { sharp.remove(); sharp.width = sharp.height = 0; }
        sharp = s; sharpW = want;
        s.style.width = w + 'px'; s.style.height = ht + 'px'; s.classList.add('pc-sharp');
        el.append(s); apply();
      } catch { /* the first picture stays, only less sharp */ }
    }, 250);
  }
  function zoomAt(nz, px, py) {
    nz = Math.max(1, Math.min(MAX, nz)); if (nz < 1.03) nz = 1;
    x = px - (px - x) / z * nz; y = py - (py - y) / z * nz; z = nz;
    apply(); later();
  }
  const pt = t => { const r = el.getBoundingClientRect(); return { x: t.clientX - r.left, y: t.clientY - r.top }; };
  const two = e => { const a = pt(e.touches[0]), b = pt(e.touches[1]); return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  el.addEventListener('pointerdown', e => { if (e.isPrimary) moved = false; });
  el.addEventListener('touchstart', e => {
    if (e.touches.length === 1) { moved = false; g = z > 1 ? { pan: pt(e.touches[0]), x, y } : null; }
    else if (e.touches.length === 2) { e.preventDefault(); moved = true; g = { pinch: two(e), z, x, y }; }
  }, { passive: false });
  el.addEventListener('touchmove', e => {
    if (!g) return;
    if (g.pinch && e.touches.length >= 2) {
      e.preventDefault();
      const n = two(e), nz = Math.max(1, Math.min(MAX, g.z * n.d / g.pinch.d));
      x = n.x - (g.pinch.x - g.x) / g.z * nz; y = n.y - (g.pinch.y - g.y) / g.z * nz; z = nz;
      apply(); later();
    } else if (g.pan) {
      const p = pt(e.touches[0]), dx = p.x - g.pan.x, dy = p.y - g.pan.y;
      if (!moved && Math.hypot(dx, dy) < 8) return;
      moved = true; if (e.cancelable) e.preventDefault();
      x = g.x + dx; y = g.y + dy; apply();
    }
  }, { passive: false });
  const end = e => {
    if (g && g.pinch && z < 1.03) { z = 1; apply(); later(); }
    // one finger left after a pinch carries on moving the sheet
    g = e.touches.length === 1 && z > 1 ? { pan: pt(e.touches[0]), x, y } : null;
  };
  el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
  // Safari's own page zoom must not join in
  for (const n of ['gesturestart', 'gesturechange']) el.addEventListener(n, e => e.preventDefault());
  // mouse or trackpad: pinch (ctrl + wheel) zooms, scrolling moves a zoomed sheet
  el.addEventListener('wheel', e => {
    if (e.ctrlKey) { e.preventDefault(); const p = pt(e); zoomAt(z * Math.exp(-e.deltaY / 200), p.x, p.y); }
    else if (z > 1) { e.preventDefault(); x -= e.deltaX; y -= e.deltaY; apply(); }
  }, { passive: false });
  el.addEventListener('mousedown', e => e.preventDefault());   // the words box stays selected while the sheet is touched
  el.addEventListener('click', e => { if (moved) { moved = false; return; } if (c) onTap(c, e.clientX, e.clientY); });
  return {
    el,
    // show a page; keep = the same page drawn again after typing, so the zoom stays
    show(canvas, keep) {
      dropSharp(); c = canvas;
      const nw = parseFloat(c.style.width), nh = nw * c.height / c.width;
      if (keep && w) { x *= nw / w; y *= nh / ht; } else { z = 1; x = y = 0; g = null; }
      w = nw; ht = nh;
      el.style.width = w + 'px'; el.style.height = ht + 'px';
      el.replaceChildren(c); apply(); later();
    },
    // the buttons keep the left edge, where the lines start
    step(d) { zoomAt(d > 0 ? z * 1.5 : z / 1.5, 0, ht / 2); },
    reset() { z = 1; x = y = 0; g = null; dropSharp(); if (c) apply(); },
  };
}

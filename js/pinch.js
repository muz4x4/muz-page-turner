// Pinch to zoom for sheets that are only read (v1.70.0): Play and Check. Two fingers zoom around the
// point between them, one finger moves a zoomed sheet, and a trackpad pinch works too.
// els = where fingers are watched. at(touch or mouse event) = that point, measured from the corner that
// stays still when zooming. size() = [width, height] of the window the sheet is seen through.
// onZoom(z, x, y): draw it like that. onRest(): the fingers stopped moving.
const MAX = 5;
export function pinchZoom(els, { at, size, onZoom, onRest = () => {}, enabled = () => true }) {
  const Z = { z: 1, x: 0, y: 0 };
  let g = null, timer = null;
  function apply() {
    const [w, h] = size();
    if (Z.z < 1.04) Z.z = 1;
    Z.x = Math.min(0, Math.max(w * (1 - Z.z), Z.x)); Z.y = Math.min(0, Math.max(h * (1 - Z.z), Z.y));
    onZoom(Z.z, Z.x, Z.y);
    clearTimeout(timer); timer = setTimeout(() => onRest(Z.z), 250);
  }
  function to(z, [px, py], from, [qx, qy] = [px, py]) {   // the point px,py of `from` ends up under qx,qy
    z = Math.max(1, Math.min(MAX, z));
    Z.x = qx - (px - from.x) / from.z * z; Z.y = qy - (py - from.y) / from.z * z; Z.z = z;
    apply();
  }
  const two = e => { const a = at(e.touches[0]), b = at(e.touches[1]); return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; };
  for (const el of els) {
    el.addEventListener('touchstart', e => {
      if (!enabled()) return;
      if (e.touches.length === 2) { e.preventDefault(); g = { pinch: two(e), ...Z }; }
      else g = Z.z > 1 && e.touches.length === 1 ? { pan: at(e.touches[0]), ...Z } : null;
    }, { passive: false });
    el.addEventListener('touchmove', e => {
      if (!g) return;
      if (g.pinch && e.touches.length >= 2) { e.preventDefault(); const n = two(e); to(g.z * n.d / g.pinch.d, g.pinch.m, g, n.m); }
      else if (g.pan) {
        const p = at(e.touches[0]);
        if (!g.moved && Math.hypot(p[0] - g.pan[0], p[1] - g.pan[1]) < 8) return;   // still a tap
        g.moved = true; e.preventDefault(); Z.x = g.x + p[0] - g.pan[0]; Z.y = g.y + p[1] - g.pan[1]; apply();
      }
    }, { passive: false });
    // one finger left after a pinch carries on moving the sheet
    const end = e => { g = e.touches.length === 1 && Z.z > 1 ? { pan: at(e.touches[0]), ...Z } : null; };
    el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
    for (const n of ['gesturestart', 'gesturechange']) el.addEventListener(n, e => e.preventDefault());   // Safari's own page zoom must not join in
    el.addEventListener('wheel', e => {
      if (!enabled() || !(e.ctrlKey || Z.z > 1)) return;
      e.preventDefault();
      if (e.ctrlKey) to(Z.z * Math.exp(-e.deltaY / 200), at(e), { ...Z }); else { Z.x -= e.deltaX; Z.y -= e.deltaY; apply(); }
    }, { passive: false });
  }
  return { get z() { return Z.z; }, get x() { return Z.x; }, get y() { return Z.y; },
    reset() { g = null; clearTimeout(timer); if (Z.z === 1) return; Z.z = 1; Z.x = Z.y = 0; onZoom(1, 0, 0); } };
}

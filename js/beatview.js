// The music window of the Beat editor (v1.83.0, Muz: as big as possible, with zoom, so the editor need not be closed to see the sheet).
// It shows the whole sheet with the beat where it will be. Pinch zooms, one finger moves, ‹ › show the other pages,
// and “Full sheet” gives it the whole screen. A drag that starts on the beat puts it somewhere else (v1.85.0, Muz), on
// the banner too. Nothing else on the sheet can be changed from here.
import { h, icon } from './ui.js';
import { composedSize, pageSize, readyBanner, renderPage } from './pdfrender.js';
import { bannerBottom, drawAnnotations, screenLayout } from './annot.js';
import { beatSize, beatSvg, isEmpty } from './beat.js';

const MAX = 5, PIXELS = 6e6;      // Edit Song's own pictures of the page are behind this one, and iPads limit them all together

// page: the page the beat goes on. place(beat, where): the beat, where it will be put on the sheet. onMove({ x, y, held }): it was dragged there.
export function beatView({ song, page, isNew, place, onFull, onMove }) {
  const cv = h('canvas', { 'aria-label': 'The sheet with the beat' }), spot = h('div', { class: 'bt-spot', hidden: true }), over = h('div', { class: 'bt-over', hidden: true }), sheet = h('div', { class: 'bt-page' }, cv, over, spot);
  const grip = h('div', { class: 'bt-grip' }, icon('move'), h('span', null, 'Drag to place'));
  const many = song.pageCount > 1;
  const prev = h('button', { class: 'ed-bigpg left', 'aria-label': 'Previous page', onclick: () => go(-1) }, '‹'), next = h('button', { class: 'ed-bigpg right', 'aria-label': 'Next page', onclick: () => go(1) }, '›');
  const count = h('div', { class: 'bt-count', role: 'status', hidden: !many });
  const fullBtn = h('button', { class: 'zoom-pill bt-full', onclick: () => setFull(!full) }, 'Full sheet');
  const normal = h('button', { class: 'zoom-pill', hidden: true, onclick: () => { p === page || turn(page); home(); } }, 'Normal size');
  const el = h('div', { class: 'bt-sheet' }, sheet, prev, next, count, fullBtn, normal);

  let where = { held: false, set: false }, hold = null;     // hold: the beat's own box, to take hold of
  let p = page, beat = null, full = false, moved = false, kept = null, job = 0, timer = null, box = null, seen = [0, 0];
  let W = 0, H = 0, band = 0;                       // the page at zoom 1, as wide as the window, with the banner's room at the top
  const v = { z: 1, x: 0, y: 0 };
  const least = () => Math.min(1, seen[1] / H), base = () => (full ? least() : 1);

  // The song as it will be, without the beat itself: that is drawn over it, so a new note shows at once.
  function shown() {
    const s = { ...song }, others = list => list.filter(q => !beat || q.id !== beat.id), a = song.ann && song.ann[page], on = (song.banner && song.banner.beats) || [];
    if (where.held || on.length) s.banner = { ...song.banner, beats: [...others(on), ...(where.held && beat ? [beat] : [])] };
    if (a && a.beats) s.ann = { ...song.ann, [page]: { ...a, beats: others(a.beats) } };
    return s;
  }
  function measure() {
    const r = el.getBoundingClientRect();
    if (r.width < 20 || r.height < 20) return false;
    const { w, h: tall } = pageSize(song, p), k = r.width / w;
    band = composedSize(shown(), p).band * k;
    seen = [r.width, r.height]; W = r.width; H = tall * k + band;
    Object.assign(sheet.style, { width: W + 'px', height: H + 'px' });
    return true;
  }
  function placeBeat() {
    box = hold = null; spot.replaceChildren(); spot.hidden = true;
    if (p !== page || !beat) return;
    if (where.held) {         // the banner draws it
      const L = screenLayout(shown(), W), q = L.beats.find(r => r.beat === beat);
      box = { x: L.x, y: 0, w: L.w, h: L.y + L.h };
      if (q && !isEmpty(beat)) putSpot({ x: q.x, y: q.y, w: q.w, h: q.h });
      return;
    }
    const q = place(beat, where), s = beatSize(q, W);
    box = { x: q.x * W, y: band + q.y * tallPage(), w: s.w, h: s.h };
    if (!isEmpty(beat)) putSpot(box, q);
  }
  const tallPage = () => pageSize(song, p).h * W / pageSize(song, p).w;
  function putSpot(at, q) {
    hold = { ...at };
    spot.hidden = false; spot.replaceChildren(...(q ? [beatSvg(q)] : []), grip);
    grip.classList.toggle('says', isNew && !where.set);
    spot.classList.toggle('low', at.y + at.h > H - 60);      // no room for the grip under it
    Object.assign(spot.style, { left: at.x + 'px', top: at.y + 'px', width: at.w + 'px', height: at.h + 'px' });
  }
  function apply() {
    const [w, tall] = seen, cw = W * v.z, ch = H * v.z;
    v.x = cw <= w ? (w - cw) / 2 : Math.min(0, Math.max(w - cw, v.x));
    v.y = ch <= tall ? (tall - ch) / 2 : Math.min(0, Math.max(tall - ch, v.y));
    sheet.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.z})`; sheet.style.setProperty('--unzoom', 1 / v.z);
    // one button: back to normal size, or back to the beat when it is out of sight
    const mx = box ? v.x + (box.x + box.w / 2) * v.z : -1, my = box ? v.y + (box.y + box.h / 2) * v.z : -1, lost = !box || mx < 0 || my < 0 || mx > w || my > tall;
    normal.hidden = !lost && v.z <= base() + .02;
    normal.textContent = lost ? 'Show the beat' : 'Normal size';
  }
  function home() {           // normal size, with the beat in the middle
    moved = false; v.z = base();
    v.x = box ? seen[0] / 2 - (box.x + box.w / 2) * v.z : 0; v.y = box ? seen[1] / 2 - (box.y + box.h / 2) * v.z : 0;
    apply(); draw();
  }
  async function draw() {     // the page itself, sharp at the size it is seen
    const my = ++job, s = shown(), dpr = Math.min(3, window.devicePixelRatio || 1);
    try {
      await readyBanner(s, p);
      if (my !== job) return;
      const res = Math.min(dpr * Math.max(1, v.z), Math.sqrt(PIXELS / (W * H))), c = await renderPage(song, p, W * res, { annotations: false });
      if (my !== job || !c.width) return;
      const k = c.width / pageSize(s, p).w, top = Math.round(composedSize(s, p).band * k), ctx = cv.getContext('2d');
      cv.width = c.width; cv.height = c.height + top;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(c, 0, top);
      drawAnnotations(ctx, s, p, cv.width, c.height, { offsetY: top });
      cv.dataset.page = p + 1;
      if (Math.abs(composedSize(s, p).band * W / pageSize(s, p).w - band) > .5) fit();     // the banner's room was only known now
    } catch (e) { console.warn('beat view', e); }
  }
  const rest = () => { clearTimeout(timer); timer = setTimeout(draw, 200); };
  function fit() {            // the window changed size, or the banner did: keep the same part of the sheet in view
    const cx = W ? (seen[0] / 2 - v.x) / (W * v.z) : 0, cy = H ? (seen[1] / 2 - v.y) / (H * v.z) : 0;
    if (!measure()) return;
    placeBeat();
    if (!moved) return home();
    v.z = Math.max(least(), v.z); v.x = seen[0] / 2 - cx * W * v.z; v.y = seen[1] / 2 - cy * H * v.z;
    apply(); draw();
  }
  function turn(to) {
    p = to; prev.hidden = !p; next.hidden = p === song.pageCount - 1;
    count.textContent = `Page ${p + 1} of ${song.pageCount}`;
    if (measure()) { placeBeat(); apply(); draw(); }
  }
  function go(by) {           // the zoom stays, as it does in Edit Song
    const to = p + by;
    if (to < 0 || to >= song.pageCount) return;
    moved = true; v.y = 0; turn(to);
  }
  function setFull(on) {
    if (on === full) return;
    if (on) kept = { ...v, p, moved };
    full = on; fullBtn.textContent = on ? 'Back to notes' : 'Full sheet';
    onFull(on);               // the editor hides or shows the rest
    if (!on && kept.p !== p) turn(kept.p);
    measure(); placeBeat();
    if (!on && kept.moved) { Object.assign(v, { z: kept.z, x: kept.x, y: kept.y }); moved = true; apply(); draw(); } else home();
  }

  // ---------- fingers, mouse and trackpad ----------
  const fingers = new Map();
  let g = null;
  const at = e => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function zoomTo(z, from, q, to = q) {              // the point q of `from` ends up under `to`
    z = Math.max(least(), Math.min(MAX, z));
    v.x = to.x - (q.x - from.x) / from.z * z; v.y = to.y - (q.y - from.y) / from.z * z; v.z = z;
    moved = true; apply(); rest();
  }
  const two = () => { const [a, b] = [...fingers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  // ---------- the beat in the hand ----------
  const onSheet = q => ({ x: (q.x - v.x) / v.z, y: (q.y - v.y) / v.z });
  function onBeat(e) {        // small beats are easier to take hold of than they look
    if (!hold) return false;
    if (e.target.closest('.bt-grip')) return true;
    const q = onSheet(at(e)), px = Math.max(8, (44 - hold.w * v.z) / 2) / v.z, py = Math.max(8, (44 - hold.h * v.z) / 2) / v.z;
    return q.x >= hold.x - px && q.x <= hold.x + hold.w + px && q.y >= hold.y - py && q.y <= hold.y + hold.h + py;
  }
  function lift() {
    const s = beatSize(beat, W), was = where, f = Math.min(1, .96 * W / s.w);
    where = { ...where, held: false };
    g.cover = bannerBottom(shown(), p, W); g.w = s.w * f; g.h = s.h * f;
    where = was;
    g.off = { x: g.off.x * g.w / hold.w, y: g.off.y * g.h / hold.h };      // on the banner it may be shown smaller
    putSpot({ x: hold.x, y: hold.y, w: g.w, h: g.h }, beat);
    g.on = moved = true; spot.classList.add('up'); over.style.height = g.cover + 'px';
    g.tick = requestAnimationFrame(edge);
  }
  function carry() {
    const q = onSheet(g.at), x = Math.max(0, Math.min(W - g.w, q.x - g.off.x)), y = Math.max(g.cover ? 0 : band, Math.min(H - g.h, q.y - g.off.y));
    Object.assign(g, { x, y, over: y + g.h / 2 < g.cover });
    spot.style.left = x + 'px'; spot.style.top = y + 'px'; over.hidden = !g.over;
  }
  function edge() {           // held near an edge, the sheet moves along under it
    const near = (q, long) => (q < 44 ? 1 - Math.max(0, q) / 44 : q > long - 44 ? -(1 - Math.max(0, long - q) / 44) : 0) * 9;
    const dx = near(g.at.x, seen[0]), dy = near(g.at.y, seen[1]);
    if (dx || dy) { v.x += dx; v.y += dy; apply(); carry(); }
    g.tick = requestAnimationFrame(edge);
  }
  function putDown(keep) {
    const d = g;
    cancelAnimationFrame(d.tick); g = null;
    spot.classList.remove('up'); over.hidden = true;
    if (keep && d.on) onMove({ x: +(d.x / W).toFixed(5), y: d.over ? 0 : +((d.y - band) / tallPage()).toFixed(5), held: d.over }); else { placeBeat(); apply(); }
  }
  const grab = () => { g = fingers.size > 1 ? { pinch: two(), ...v } : fingers.size ? { pan: { ...[...fingers.values()][0] }, ...v } : null; };
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('button') || e.button > 0) return;
    e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch { /* already lifted */ }
    fingers.set(e.pointerId, at(e));
    if (g && g.beat) putDown(false);                       // a second finger: zoom instead
    if (fingers.size === 1 && onBeat(e)) { const q = onSheet(at(e)); g = { beat: true, from: at(e), at: at(e), off: { x: q.x - hold.x, y: q.y - hold.y } }; return; }
    grab();
  });
  el.addEventListener('pointermove', e => {
    if (!g || !fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, at(e));
    if (g.beat) {
      g.at = at(e);
      if (!g.on) { if (Math.hypot(g.at.x - g.from.x, g.at.y - g.from.y) < 6) return; lift(); }
      return carry();
    }
    if (g.pinch) { const n = two(); return zoomTo(g.z * n.d / g.pinch.d, g, g.pinch, n); }
    const q = at(e), dx = q.x - g.pan.x, dy = q.y - g.pan.y;
    if (!g.on && Math.hypot(dx, dy) < 6) return;
    g.on = moved = true; v.x = g.x + dx; v.y = g.y + dy; apply();
  });
  const up = e => { if (!fingers.delete(e.pointerId)) return; if (g && g.beat) putDown(e.type === 'pointerup'); grab(); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', e => {
    e.preventDefault();
    if (e.ctrlKey) return zoomTo(v.z * Math.exp(-e.deltaY / 200), { ...v }, at(e));
    moved = true; v.x -= e.deltaX; v.y -= e.deltaY; apply();
  }, { passive: false });

  const watch = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (Math.abs(r.width - seen[0]) > 1 || Math.abs(r.height - seen[1]) > 1) fit(); });
  watch.observe(el);
  turn(page);
  return { el, go, get full() { return full; },
    show(b, at) {             // the beat changed, or where it is. The zoom and place stay once Muz has moved the sheet.
      const flat = where.held || at.held;
      beat = b; where = at;
      if (g && g.beat) { cancelAnimationFrame(g.tick); g = null; spot.classList.remove('up'); over.hidden = true; }
      if (!W && !measure()) return;
      if (flat) return fit();
      placeBeat(); if (moved) apply(); else home();
    },
    close() { job++; clearTimeout(timer); if (g && g.tick) cancelAnimationFrame(g.tick); watch.disconnect(); cv.width = cv.height = 0; } };
}

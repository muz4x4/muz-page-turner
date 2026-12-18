// Tiled button area for the YouTube players.
// The buttons live in 6 groups that always fill the area, with no gaps and no overlaps, like the
// panels of a design tool. The arrangement is a fixed tree of splits; "Arrange" lets you drag the
// borders between groups (snapping in 5% steps), hide groups (their space goes to the neighbours),
// pick Grow (buttons scale with the group) or Spread (buttons keep their size) for each group, and
// drag a button onto another in the same group to swap them.
// Saved per player and per orientation on this device. Positions are fractions, so the layout
// reshapes itself as the player changes size.
import { h, toast } from './ui.js';

const orient = () => (innerHeight > innerWidth ? 'p' : 'l');
const clone = o => JSON.parse(JSON.stringify(o));
const SNAP = 0.05, MIN = 0.1, MAGNET = 14;   // MAGNET: px within which a border lines up with a button edge

// The tree: { dir: 'row'|'col', kids: [node | groupId] }. Fractions live separately in L.fr[path].
export const DEFAULT_TREE = {
  dir: 'col', kids: [
    'N',
    { dir: 'row', kids: [{ dir: 'col', kids: ['A', 'T'] }, { dir: 'col', kids: [{ dir: 'row', kids: ['B', 'X'] }, 'C'] }] },
    { dir: 'row', kids: ['D', 'E', 'F'] },   // F = Ads? (floating window only), full height right of Speed
  ],
};
const TREE_V = 4;   // bump when the tree changes: saved border positions from an older tree are dropped
const DEFAULT_FR = { '': [0.12, 0.53, 0.35], '1': [0.4, 0.6], '1.0': [0.75, 0.25], '1.1': [0.5, 0.5], '1.1.0': [0.72, 0.28], '2': [0.45, 0.45, 0.1] };

// groups: [{ id, name, items: [{ id, el, big? }] }]; sizes: { p, l } = default share of the player for the buttons
export function controlLayout({ key, groups, sizes, tree = DEFAULT_TREE, fractions = DEFAULT_FR }) {
  const storeKey = o => `mpt.ytl2.${key}.${o}`;
  const fresh = o => {
    const d = { tv: TREE_V, size: sizes[o], fr: clone(fractions), groups: {} };
    for (const g of groups) d.groups[g.id] = { hidden: false, mode: 'grow', order: g.items.map(i => i.id) };
    return d;
  };
  const load = o => {
    const d = fresh(o);
    try {
      const s = JSON.parse(localStorage.getItem(storeKey(o)) || 'null');
      if (s) {
        if (typeof s.size === 'number') d.size = s.size;
        if (s.tv === TREE_V || s.tv === 3) for (const k in d.fr) if (s.fr && Array.isArray(s.fr[k]) && s.fr[k].length === d.fr[k].length) d.fr[k] = s.fr[k];
        // v3 had no Ads panel: keep the Start/Speed border where it was and give Ads a slice of Speed
        if (s.tv === 3 && s.fr && Array.isArray(s.fr['2']) && s.fr['2'].length === 2) { const [a, b] = s.fr['2']; const f = Math.min(0.1, b / 3); d.fr['2'] = [a, b - f, f]; }
        for (const g of groups) {
          const v = s.groups && s.groups[g.id]; if (!v) continue;
          const ids = g.items.map(i => i.id); let ord = (v.order || []).filter(x => ids.includes(x));
          // an untouched old default order moves to the new default
          if (g.was && ord.filter(x => g.was.includes(x)).join() === g.was.filter(x => ids.includes(x)).join()) ord = [];
          Object.assign(d.groups[g.id], { hidden: !!v.hidden, mode: v.mode === 'spread' ? 'spread' : 'grow', order: [...ord, ...ids.filter(x => !ord.includes(x))] });
        }
      }
    } catch {}
    return d;
  };
  let o = orient(), L = load(o), snap = null, arranging = false;
  const avail = {};                      // groups the player has switched off (e.g. no song list)
  const stage = h('div', { class: 'ytl-stage' });
  const area = h('div', { class: 'ytl-area' }, stage);
  const bar = h('div', { class: 'ytl-bar', role: 'separator', 'aria-label': 'Drag to make the button area bigger or smaller' }, h('span'));
  const arrBtn = h('button', { class: 'btn small ytl-arrange', onclick: () => (arranging ? null : startArrange()) }, '⚙ Arrange');
  bar.append(arrBtn);
  const G = {};
  for (const g of groups) {
    const inner = h('div', { class: 'ytl-in' });
    const modeBtn = h('button', { class: 'ytl-mode', onclick: e => { e.stopPropagation(); const s = L.groups[g.id]; s.mode = s.mode === 'grow' ? 'spread' : 'grow'; place(); } });
    const hideBtn = h('button', { class: 'ytl-hide', 'aria-label': 'Hide ' + g.name, onclick: e => { e.stopPropagation(); setHidden(g.id, true); } }, '✕');
    const tab = h('div', { class: 'ytl-tab' }, h('b', null, g.name), modeBtn, hideBtn);
    const box = h('div', { class: 'ytl-group', 'data-g': g.id }, tab, inner);
    G[g.id] = { g, box, inner, modeBtn, items: Object.fromEntries(g.items.map(i => [i.id, i])) };
    stage.append(box);
    for (const it of g.items) { it.el.classList.add('ytl-item'); if (it.big) it.el.classList.add('ytl-big'); it.el.dataset.item = it.id; dragItem(G[g.id], it); }
  }
  const splitLayer = h('div', { class: 'ytl-splits' });
  stage.append(splitLayer);

  // ---------- working out where everything goes ----------
  const shown = id => !!L.groups[id] && !L.groups[id].hidden && avail[id] !== false;   // a group this player doesn't have counts as hidden
  const has = n => (typeof n === 'string' ? shown(n) : n.kids.some(has));
  // Fills rects{id:[x,y,w,h]} (fractions of the area) and splits[] for the borders between visible neighbours.
  function layout(n, path, x, y, w, hh, rects, splits) {
    if (typeof n === 'string') { rects[n] = [x, y, w, hh]; return; }
    const fr = L.fr[path], vis = n.kids.map((k, i) => (has(k) ? i : -1)).filter(i => i >= 0);
    const tot = vis.reduce((s, i) => s + fr[i], 0) || 1;
    let pos = 0;
    vis.forEach((i, j) => {
      const part = fr[i] / tot, kp = path === '' ? String(i) : path + '.' + i;
      if (n.dir === 'row') layout(n.kids[i], kp, x + pos * w, y, part * w, hh, rects, splits);
      else layout(n.kids[i], kp, x, y + pos * hh, w, part * hh, rects, splits);
      pos += part;
      if (j < vis.length - 1) splits.push({ path, dir: n.dir, a: i, b: vis[j + 1], vis, x, y, w, hh, at: pos });
    });
  }
  const pct = v => (Math.round(v * 100000) / 1000) + '%';
  function place() {
    const rects = {}, splits = [];
    if (has(tree)) layout(tree, '', 0, 0, 1, 1, rects, splits);
    for (const id in G) {
      const x = G[id], r = rects[id], s = L.groups[id];
      x.box.hidden = !r;
      if (r) Object.assign(x.box.style, { left: pct(r[0]), top: pct(r[1]), width: pct(r[2]), height: pct(r[3]) });
      x.box.classList.toggle('spread', s.mode === 'spread');
      x.modeBtn.textContent = s.mode === 'grow' ? 'Grow' : 'Spread';
      x.inner.replaceChildren(...s.order.map(i => x.items[i].el));
    }
    splitLayer.replaceChildren(...(arranging ? splits.map(splitter) : []));
    sizeArea();
    requestAnimationFrame(fitAll);
  }
  function sizeArea() { area.style.flex = `0 0 ${Math.round(L.size * 1000) / 10}%`; }

  // ---------- the borders ----------
  // Where this border would have to be for the buttons beside it to line up with button edges (and borders) in the
  // other panels. Measured once when the drag starts; panels the drag moves are left out.
  function lineUpTargets(sp, v, ar) {
    const X0 = ar.left + ar.width * sp.x, Y0 = ar.top + ar.height * sp.y, X1 = X0 + ar.width * sp.w, Y1 = Y0 + ar.height * sp.hh;
    const bpos = v ? ar.left + ar.width * (sp.x + sp.at * sp.w) : ar.top + ar.height * (sp.y + sp.at * sp.hh);
    const inside = r => r.left >= X0 - 1 && r.right <= X1 + 1 && r.top >= Y0 - 1 && r.bottom <= Y1 + 1;
    const lo = r => (v ? r.left : r.top), hi = r => (v ? r.right : r.bottom);
    const btns = box => [...box.querySelectorAll('.ytl-item')].filter(e => !e.hidden && e.offsetParent).map(e => e.getBoundingClientRect());
    // gap from the border to the nearest button edge on each side
    let offA = null, offB = null;
    for (const id in G) {
      const b = G[id].box; if (b.hidden) continue;
      const r = b.getBoundingClientRect(); if (!inside(r)) continue;
      for (const q of btns(b)) {
        if (Math.abs(hi(r) - bpos) < 3) offA = Math.min(offA ?? 1e9, bpos - hi(q));
        if (Math.abs(lo(r) - bpos) < 3) offB = Math.min(offB ?? 1e9, lo(q) - bpos);
      }
    }
    const out = [];
    for (const id in G) {
      const b = G[id].box; if (b.hidden) continue;
      const r = b.getBoundingClientRect(); if (inside(r)) continue;
      out.push(lo(r), hi(r));                       // other borders
      for (const q of btns(b)) for (const e of [lo(q), hi(q)]) { if (offA != null) out.push(e + offA); if (offB != null) out.push(e - offB); }
    }
    return out;
  }
  function splitter(sp) {
    const v = sp.dir === 'row';     // a row's border is a vertical line
    const el = h('div', { class: 'ytl-split ' + (v ? 'v' : 'h'), role: 'separator', 'aria-label': 'Drag to resize the groups on both sides' }, h('i'));
    // pulled in a little at the ends so a border never covers the one it meets
    if (v) Object.assign(el.style, { left: pct(sp.x + sp.at * sp.w), top: `calc(${pct(sp.y)} + 16px)`, height: `calc(${pct(sp.hh)} - 32px)` });
    else Object.assign(el.style, { top: pct(sp.y + sp.at * sp.hh), left: `calc(${pct(sp.x)} + 16px)`, width: `calc(${pct(sp.w)} - 32px)` });
    el.addEventListener('pointerdown', e => {
      e.preventDefault(); el.setPointerCapture(e.pointerId);
      const ar = stage.getBoundingClientRect(), fr = L.fr[sp.path];
      const tot = sp.vis.reduce((s, i) => s + fr[i], 0), pair = fr[sp.a] + fr[sp.b];
      // where the pair starts, as a share of this split's visible length
      const before = sp.vis.slice(0, sp.vis.indexOf(sp.a)).reduce((s, i) => s + fr[i], 0) / tot;
      const len = v ? ar.width * sp.w : ar.height * sp.hh, start = v ? ar.left + ar.width * sp.x : ar.top + ar.height * sp.y;
      let moved = false;
      const magnets = lineUpTargets(sp, v, ar);
      const mv = ev => {
        const px = v ? ev.clientX : ev.clientY;
        // line up with button edges in other panels when close (Muz: no scrappy edges), otherwise 5% steps
        let best = null;
        for (const m of magnets) if (Math.abs(m - px) <= MAGNET && (best == null || Math.abs(m - px) < Math.abs(best - px))) best = m;
        el.classList.toggle('lined', best != null);
        let p = ((best != null ? best : px) - start) / len;     // 0..1 along this split
        if (best == null) p = Math.round(p / SNAP) * SNAP;
        let a = (p - before) * tot;                                  // new share for the first group
        a = Math.max(MIN * tot, Math.min(pair - MIN * tot, a));
        if (Math.abs(a - fr[sp.a]) < 1e-9) return;
        fr[sp.a] = a; fr[sp.b] = pair - a; moved = true;
        rePlace();
      };
      // while dragging, move the groups and this border without rebuilding the border under the finger
      const rePlace = () => {
        const rects = {}, splits = [];
        layout(tree, '', 0, 0, 1, 1, rects, splits);
        for (const id in rects) { const r = rects[id]; Object.assign(G[id].box.style, { left: pct(r[0]), top: pct(r[1]), width: pct(r[2]), height: pct(r[3]) }); }
        const me = splits.find(s => s.path === sp.path && s.a === sp.a);
        if (me) { if (v) el.style.left = pct(me.x + me.at * me.w); else el.style.top = pct(me.y + me.at * me.hh); }
        requestAnimationFrame(fitAll);
      };
      const up = () => { el.classList.remove('lined'); el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); if (moved) place(); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    });
    return el;
  }

  // ---------- fitting buttons into a group ----------
  // labels that change while playing: size for their longest text
  const MINCH = { time: 11, play: 5, auto: 8, title: 12 };
  // fixed layouts: text width to plan for (two-line buttons), and text height as a share of the cell
  const CHARS = { fine: 11, auto: 5, clear: 2 };
  const TALL = { pos: 0.55, title: 0.55, fine: 0.3, auto: 0.36 };
  // Grow: pick the column count that gives the most comfortable button shape, then scale the text.
  function fit(x) {
    const s = L.groups[x.g.id];
    const items = s.order.map(i => x.items[i]).filter(it => !it.el.hidden);
    const W = x.inner.clientWidth, H = x.inner.clientHeight;
    x.inner.style.gridTemplateColumns = x.inner.style.gridTemplateRows = '';
    items.forEach(it => { it.el.style.gridRow = it.el.style.gridColumn = ''; it.el.style.fontSize = ''; });
    if (s.mode === 'spread' || !items.length || !W || !H) return;
    // a group can fix where its buttons go (one line of steps, speed rows): { cols, rows, at: { id: [col, row, colSpan, rowSpan] } }
    const fixed = x.g.layout && x.g.layout(items.map(it => it.id));
    if (fixed) {
      x.inner.style.gridTemplateColumns = typeof fixed.cols === 'string' ? fixed.cols : `repeat(${fixed.cols}, minmax(0, 1fr))`;
      x.inner.style.gridTemplateRows = `repeat(${fixed.rows}, minmax(0, 1fr))`;
      const nc = typeof fixed.cols === 'number' ? fixed.cols : 1, cw1 = W / nc, ch1 = H / fixed.rows;
      items.forEach(it => {
        const a = fixed.at[it.id] || [1, 1, 1, 1];
        it.el.style.gridColumn = `${a[0]} / span ${a[2]}`; it.el.style.gridRow = `${a[1]} / span ${a[3]}`;
        const cw = (fixed.w && fixed.w[it.id]) || cw1 * a[2], ch = ch1 * a[3];
        const chars = CHARS[it.id] || Math.max(MINCH[it.id] || 2, (it.el.textContent || '').trim().length + (it.el.querySelector('.yt-g') ? 2 : 0));
        const k = TALL[it.id] || (it.big ? 0.45 : 0.36);
        const want = Math.min(it.big ? 44 : 34, Math.max(11, Math.min(TALL[it.id] ? ch * k : ch1 * 0.4, ch * k)));
        it.el.style.fontSize = Math.max(10, Math.round(Math.min(want, (cw - 14) / (chars * 0.6)))) + 'px';
      });
      shrink(items);
      // buttons of a kind share one text size so a row looks even
      for (const ids of fixed.same || []) {
        const els = items.filter(it => ids.includes(it.id)).map(it => it.el);
        const m = Math.min(...els.map(e => parseFloat(e.style.fontSize)));
        els.forEach(e => { e.style.fontSize = m + 'px'; });
      }
      return;
    }
    const cells = items.reduce((n, it) => n + (it.big ? 2 : 1), 0);
    let best = null;
    for (let c = 1; c <= cells; c++) {
      const r = Math.ceil(cells / c), cw = W / c, ch = H / r;
      const score = Math.abs(Math.log((cw / ch) / 2.2)) + (r * c - cells) * 0.7;
      if (!best || score < best.score) best = { c, r, cw, ch, score };
    }
    x.inner.style.gridTemplateColumns = `repeat(${best.c}, minmax(0, 1fr))`;
    x.inner.style.gridTemplateRows = `repeat(${best.r}, minmax(0, 1fr))`;
    const fs = Math.max(11, Math.min(34, best.ch * 0.36, best.cw * 0.2));
    items.forEach(it => {
      const wide = it.big && best.r < 2;
      if (it.big) { if (best.r >= 2) it.el.style.gridRow = 'span 2'; else it.el.style.gridColumn = 'span 2'; }
      // never bigger than the text can take across its cell
      const chars = Math.max(MINCH[it.id] || 2, (it.el.textContent || '').trim().length + (it.el.querySelector('.yt-g') ? 2 : 0));
      const byWidth = (best.cw * (wide ? 2 : 1) - 14) / (chars * (it.id === 'time' ? 0.7 : 0.6));
      const want = it.big ? Math.min(fs * 1.5, 44) : (it.id === 'time' ? Math.min(fs * 1.3, 40) : fs);
      it.el.style.fontSize = Math.max(it.id === 'time' ? 8 : 10, Math.round(Math.min(want, byWidth))) + 'px';
    });
    shrink(items);
  }
  // small windows: shrink any text that still does not fit its button
  function shrink(items) {
    items.forEach(it => {
      let f = parseFloat(it.el.style.fontSize);
      while (f > 7 && (it.el.scrollWidth > it.el.clientWidth + 1 || it.el.scrollHeight > it.el.clientHeight + 1)) it.el.style.fontSize = --f + 'px';
    });
  }
  function fitAll() { for (const id in G) if (!G[id].box.hidden) fit(G[id]); }
  const ro = new ResizeObserver(() => {
    const now = orient();
    if (now !== o && !arranging) { o = now; L = load(o); place(); return; }
    fitAll();
  });
  ro.observe(area);
  // buttons that show and hide themselves (start mark, song nav) need a re-fit
  const mo = new MutationObserver(() => requestAnimationFrame(fitAll));
  for (const g of groups) for (const it of g.items) mo.observe(it.el, { attributes: true, attributeFilter: ['hidden'] });

  // ---------- the bar between video and buttons ----------
  bar.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    e.preventDefault(); bar.setPointerCapture(e.pointerId);
    const ph = area.parentElement.getBoundingClientRect().height, y0 = e.clientY, s0 = L.size;
    const mv = ev => { L.size = Math.max(0.18, Math.min(0.8, s0 - (ev.clientY - y0) / ph)); sizeArea(); };
    const up = () => { bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up); if (!arranging) save(); };
    bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
  });
  bar.addEventListener('dblclick', e => { if (e.target.closest('button')) return; L.size = sizes[o]; sizeArea(); if (!arranging) save(); });

  // ---------- buttons inside a group: drag one onto another to swap ----------
  function dragItem(x, it) {
    it.el.addEventListener('pointerdown', e => {
      if (!arranging) return;
      e.preventDefault(); e.stopPropagation(); it.el.setPointerCapture(e.pointerId);
      it.el.classList.add('ytl-lift');
      const clear = () => x.inner.querySelectorAll('.ytl-drop').forEach(n => n.classList.remove('ytl-drop'));
      const mv = ev => { clear(); const t = targetAt(x, ev.clientX, ev.clientY, it); if (t) t.el.classList.add('ytl-drop'); };
      const up = ev => {
        it.el.removeEventListener('pointermove', mv); it.el.removeEventListener('pointerup', up); it.el.removeEventListener('pointercancel', up);
        it.el.classList.remove('ytl-lift'); clear();
        const t = ev.type === 'pointerup' && targetAt(x, ev.clientX, ev.clientY, it);
        if (t) { const ord = L.groups[x.g.id].order, a = ord.indexOf(it.id), b = ord.indexOf(t.id); [ord[a], ord[b]] = [ord[b], ord[a]]; place(); }
      };
      it.el.addEventListener('pointermove', mv); it.el.addEventListener('pointerup', up); it.el.addEventListener('pointercancel', up);
    });
    // no button actions while arranging
    it.el.addEventListener('click', e => { if (arranging) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  }
  function targetAt(x, cx, cy, not) {
    for (const id of L.groups[x.g.id].order) {
      const t = x.items[id]; if (t === not || t.el.hidden) continue;
      const r = t.el.getBoundingClientRect();
      if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) return t;
    }
    return null;
  }

  // ---------- the floating Arrange window ----------
  let panel = null, tray = null;
  function setHidden(id, v) {
    if (v && groups.filter(g => shown(g.id) && g.id !== id).length === 0) { toast('Keep at least one group'); return; }
    L.groups[id].hidden = v; place(); drawPanel();
  }
  function drawPanel() {
    if (!tray) return;
    const off = groups.filter(g => L.groups[g.id].hidden);
    tray.replaceChildren(...(off.length ? off.map(g => h('button', { class: 'btn small ytl-chip', onclick: () => setHidden(g.id, false) }, '+ ' + g.name))
      : [h('span', { class: 'ytl-none' }, 'None. Tap ✕ on a group’s tab to hide it.')]));
  }
  function startArrange() {
    arranging = true; snap = clone(L);
    area.classList.add('arranging'); bar.classList.add('arranging');
    tray = h('div', { class: 'ytl-tray' });
    const body = h('div', { class: 'ytl-pbody' },
      h('p', { class: 'ytl-tip' }, 'Drag the blue borders to resize groups. Tap Grow/Spread on a tab to switch it. Tap ✕ on a tab to hide a group. Drag a button onto another in its group to swap them. Drag the bar above the buttons to change the whole area.'),
      h('div', { class: 'ytl-trayhead' }, 'Hidden groups (tap to show):'), tray,
      h('div', { class: 'ytl-acts' },
        h('button', { class: 'btn small', onclick: () => { const keep = L.size; L = fresh(o); L.size = keep; place(); drawPanel(); } }, 'Reset layout'),
        h('button', { class: 'btn small', onclick: () => finish(false) }, 'Cancel'),
        h('button', { class: 'btn primary', onclick: () => finish(true) }, 'Save layout')));
    const min = h('button', { class: 'btn small ytl-min', 'aria-label': 'Shrink this window', onclick: () => { panel.classList.toggle('mini'); min.textContent = panel.classList.contains('mini') ? '▢' : '–'; } }, '–');
    const head = h('div', { class: 'ytl-phead' }, h('b', null, '⠿ Arrange buttons'), min);
    panel = h('div', { class: 'ytl-panel', role: 'dialog', 'aria-label': 'Arrange buttons' }, head, body);
    document.body.append(panel);
    drawPanel(); place();
    // start it over the video, away from the buttons
    const r = area.getBoundingClientRect(), pw = Math.min(320, innerWidth - 16);
    panel.style.left = Math.max(8, Math.min(innerWidth - pw - 8, r.right - pw - 8)) + 'px';
    panel.style.top = Math.max(8, r.top - panel.offsetHeight - 30) + 'px';
    head.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      e.preventDefault(); head.setPointerCapture(e.pointerId);
      const pr = panel.getBoundingClientRect(), dx = e.clientX - pr.left, dy = e.clientY - pr.top;
      const mv = ev => { panel.style.left = Math.max(0, Math.min(innerWidth - 80, ev.clientX - dx)) + 'px'; panel.style.top = Math.max(0, Math.min(innerHeight - 40, ev.clientY - dy)) + 'px'; };
      const up = () => { head.removeEventListener('pointermove', mv); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); };
      head.addEventListener('pointermove', mv); head.addEventListener('pointerup', up); head.addEventListener('pointercancel', up);
    });
  }
  function finish(keep) {
    if (!keep) L = snap;
    arranging = false; snap = null;
    area.classList.remove('arranging'); bar.classList.remove('arranging');
    if (panel) { panel.remove(); panel = tray = null; }
    if (keep) { save(); toast('Layout saved'); }
    place();
  }
  function save() { localStorage.setItem(storeKey(o), JSON.stringify(L)); }

  place();
  return {
    area, bar,
    setAvail(id, on) { if (avail[id] !== on) { avail[id] = on; place(); } },
    relayout: () => requestAnimationFrame(fitAll),
    destroy() { ro.disconnect(); mo.disconnect(); if (arranging) finish(false); },
  };
}

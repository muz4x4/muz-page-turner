// Tiled button area for the YouTube players.
// The buttons live in groups that always fill the area, with no gaps and no overlaps, on a fixed tree of splits.
// Only the main groups show; "More buttons" adds the rest (v1.70.0; it replaced the Arrange window, whose saved
// layouts under mpt.ytl2.* are left alone so an older version of the app still finds them).
// The bar above the buttons sets how much of the player they take, saved per player and per orientation on this device.
import { h } from './ui.js';

const orient = () => (innerHeight > innerWidth ? 'p' : 'l');
const MORE_KEY = 'mpt.ytMore';
const EXTRA = ['N', 'X', 'C', 'F'];   // groups that wait under "More buttons"

// The tree: { dir: 'row'|'col', kids: [node | groupId] }. Fractions live separately in FR[path].
const TREE = {
  dir: 'col', kids: [
    'N',
    { dir: 'row', kids: [{ dir: 'col', kids: ['A', 'T'] }, { dir: 'col', kids: [{ dir: 'row', kids: ['B', 'X'] }, 'C'] }] },
    { dir: 'row', kids: ['D', 'E', 'F'] },   // F = Ads? (floating window only), full height right of Speed
  ],
};
// On an iPhone held upright the groups stack in one column, so every button is wide enough for a finger (v1.70.0).
const PHONE_TREE = { dir: 'col', kids: ['N', 'A', 'T', 'B', 'X', 'C', 'D', 'E', 'F'] };
const PHONE_FR = { '': [36, 128, 34, 58, 58, 58, 104, 108, 58] };   // px each row wants
export const isPhone = () => Math.min(innerWidth, innerHeight) < 500;
const FR = { '': [0.12, 0.53, 0.35], '1': [0.4, 0.6], '1.0': [0.75, 0.25], '1.1': [0.5, 0.5], '1.1.0': [0.72, 0.28], '2': [0.45, 0.45, 0.1] };
const FR_MAIN = { ...FR, '1': [0.68, 0.32] };   // only the main buttons: Play gets the room

// groups: [{ id, name, items: [{ id, el, big? }] }]; sizes: { p, l } = default share of the player for the buttons
export function controlLayout({ key, groups, sizes }) {
  const storeKey = (o, v = 3) => `mpt.ytl${v}.${key}.${o}`;
  const loadSize = o => {
    for (const v of [3, 2]) { try { const n = JSON.parse(localStorage.getItem(storeKey(o, v)) || '{}').size; if (n >= 0.18 && n <= 0.8) return n; } catch {} }
    return sizes[o];
  };
  let o = orient(), size = loadSize(o), more = localStorage.getItem(MORE_KEY) === '1';
  let narrow = false;
  const avail = {};                      // groups the player has switched off (e.g. no song list)
  const stage = h('div', { class: 'ytl-stage' });
  const area = h('div', { class: 'ytl-area' }, stage);
  const bar = h('div', { class: 'ytl-bar', role: 'separator', 'aria-label': 'Drag to make the button area bigger or smaller' }, h('span'));
  const moreBtn = h('button', { class: 'btn small ytl-more', onclick: () => { more = !more; localStorage.setItem(MORE_KEY, more ? '1' : '0'); place(); } });
  bar.append(moreBtn);
  const G = {};
  for (const g of groups) {
    const inner = h('div', { class: 'ytl-in' });
    const box = h('div', { class: 'ytl-group', 'data-g': g.id }, inner);
    G[g.id] = { g, box, inner };
    stage.append(box);
    for (const it of g.items) { it.el.classList.add('ytl-item'); if (it.big) it.el.classList.add('ytl-big'); it.el.dataset.item = it.id; }
    inner.append(...g.items.map(i => i.el));
  }

  // ---------- working out where everything goes ----------
  const shown = id => !!G[id] && avail[id] !== false && (more || !EXTRA.includes(id));   // a group this player doesn't have counts as hidden
  const has = n => (typeof n === 'string' ? shown(n) : n.kids.some(has));
  // Fills rects{id:[x,y,w,h]} (fractions of the area).
  function layout(n, path, x, y, w, hh, rects) {
    if (typeof n === 'string') { rects[n] = [x, y, w, hh]; return; }
    const fr = (narrow ? phoneFr() : more ? FR : FR_MAIN)[path], vis = n.kids.map((k, i) => (has(k) ? i : -1)).filter(i => i >= 0);
    const tot = vis.reduce((s, i) => s + fr[i], 0) || 1;
    let pos = 0;
    vis.forEach(i => {
      const part = fr[i] / tot, kp = path === '' ? String(i) : path + '.' + i;
      if (n.dir === 'row') layout(n.kids[i], kp, x + pos * w, y, part * w, hh, rects);
      else layout(n.kids[i], kp, x, y + pos * hh, w, part * hh, rects);
      pos += part;
    });
  }
  const pct = v => (Math.round(v * 100000) / 1000) + '%';
  // the Start row needs two lines only once the song has a start flag
  const phoneFr = () => ({ '': PHONE_FR[''].map((n, i) => (PHONE_TREE.kids[i] === 'D' && G.D.g.items.some(it => it.id === 'fine' && it.el.hidden) ? 58 : n)) });
  function place() {
    const rects = {};
    narrow = isPhone() && innerWidth < 500;
    layout(narrow ? PHONE_TREE : TREE, '', 0, 0, 1, 1, rects);
    for (const id in G) {
      const { box } = G[id], r = rects[id];
      box.hidden = !r;
      if (r) Object.assign(box.style, { left: pct(r[0]), top: pct(r[1]), width: pct(r[2]), height: pct(r[3]) });
    }
    moreBtn.textContent = more ? 'Fewer buttons' : 'More buttons';
    moreBtn.setAttribute('aria-expanded', more);
    sizeArea();
    // on a phone the buttons keep a size a finger can hit; if they don't fit, the area scrolls
    const need = narrow ? phoneFr()[''].reduce((s, n, i) => s + (has(PHONE_TREE.kids[i]) ? n : 0), 0) : isPhone() ? (more ? 380 : 290) : 0;
    stage.style.minHeight = need ? need + 'px' : '';
    requestAnimationFrame(fitAll);
  }
  function sizeArea() { area.style.flex = `0 0 ${Math.round(size * 1000) / 10}%`; }

  // ---------- fitting buttons into a group ----------
  // labels that change while playing: size for their longest text
  const MINCH = { time: 11, play: 5, auto: 8, title: 12 };
  // fixed layouts: text width to plan for (two-line buttons), and text height as a share of the cell
  const CHARS = { fine: 11, auto: 5, clear: 2 };
  const TALL = { play: 0.3, back10: 0.4, b5: 0.4, fwd10: 0.4, pos: 0.55, title: 0.55, fine: 0.3, auto: 0.36 };
  // Pick the column count that gives the most comfortable button shape, then scale the text.
  function fit(x) {
    const items = x.g.items.filter(it => !it.el.hidden);
    const W = x.inner.clientWidth, H = x.inner.clientHeight;
    x.inner.style.gridTemplateColumns = x.inner.style.gridTemplateRows = '';
    items.forEach(it => { it.el.style.gridRow = it.el.style.gridColumn = ''; it.el.style.fontSize = ''; });
    if (!items.length || !W || !H) return;
    // a group can fix where its buttons go (one line of steps, speed rows): { cols, rows, at: { id: [col, row, colSpan, rowSpan] } }
    const fixed = x.g.layout && x.g.layout(items.map(it => it.id), narrow);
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
    if (now !== o) { o = now; size = loadSize(o); place(); return; }
    fitAll();
  });
  ro.observe(area);
  // buttons that show and hide themselves (start mark, song nav) need a re-fit
  const mo = new MutationObserver(() => (narrow ? place() : requestAnimationFrame(fitAll)));
  for (const g of groups) for (const it of g.items) mo.observe(it.el, { attributes: true, attributeFilter: ['hidden'] });

  // ---------- the bar between video and buttons ----------
  bar.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    e.preventDefault(); bar.setPointerCapture(e.pointerId);
    const ph = area.parentElement.getBoundingClientRect().height, y0 = e.clientY, s0 = size;
    const mv = ev => { size = Math.max(0.18, Math.min(0.8, s0 - (ev.clientY - y0) / ph)); sizeArea(); };
    const up = () => { bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up); save(); };
    bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
  });
  bar.addEventListener('dblclick', e => { if (e.target.closest('button')) return; size = sizes[o]; sizeArea(); save(); });

  function save() { localStorage.setItem(storeKey(o), JSON.stringify({ size })); }

  place();
  return {
    area, bar,
    setAvail(id, on) { if (avail[id] !== on) { avail[id] = on; place(); } },
    relayout: () => requestAnimationFrame(fitAll),
    destroy() { ro.disconnect(); mo.disconnect(); },
  };
}

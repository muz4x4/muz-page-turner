// Big-tile set picker: the 5 most-used sets always in view, plus "All sets…" for the full grid.
import { h, icon, modal } from './ui.js';
import { songById, isVideoSong } from './store.js';

const USE_KEY = 'mpt.setUse';
const uses = () => { try { return JSON.parse(localStorage.getItem(USE_KEY) || '{}') || {}; } catch { return {}; } };
export function noteUse(id) {
  const all = uses(); const u = all[id] || { n: 0, at: 0 };
  all[id] = { n: u.n + 1, at: Date.now() };
  localStorage.setItem(USE_KEY, JSON.stringify(all));
}

// The 5 most used (ties: most recent, then newest). The current set always shows.
export function topSets(sets, currentId, n = 5) {
  const all = uses();
  const score = s => all[s.id] || { n: 0, at: 0 };
  const ranked = [...sets].sort((a, b) => score(b).n - score(a).n || score(b).at - score(a).at || (b.createdAt || 0) - (a.createdAt || 0));
  const top = ranked.slice(0, n);
  const cur = sets.find(s => s.id === currentId);
  if (cur && !top.includes(cur)) top[top.length - 1] = cur;
  return top;
}

function info(sl) {
  const songs = sl.songIds.map(songById).filter(Boolean);
  const vids = songs.filter(isVideoSong).length;
  return { n: songs.length, vids };
}

export function setTile(sl, { on, onPick }) {
  const { n, vids } = info(sl);
  return h('button', { class: 'set-tile' + (on ? ' on' : ''), 'aria-pressed': String(!!on), onclick: () => onPick(sl) },
    h('b', null, sl.name),
    h('span', { class: 'st-sub' }, `${n} song${n === 1 ? '' : 's'}`,
      vids ? h('span', { class: 'st-yt' }, vids === n ? '▶ YouTube' : `▶ ${vids}`) : null));
}

// The always-visible row. extra: more tiles after "All sets…".
export function setTilesRow({ sets, currentId, onPick, onNew, title }) {
  const top = topSets(sets, currentId);
  const all = h('button', { class: 'set-tile all', onclick: () => allSets({ sets, currentId, onPick, onNew, title }) },
    h('b', null, 'All sets…'), h('span', { class: 'st-sub' }, onNew ? `${sets.length} · + New` : `${sets.length} in this gig`));
  const tiles = [...top.map(sl => setTile(sl, { on: sl.id === currentId, onPick })), all];
  const row = h('div', { class: 'set-tiles' }, ...tiles);
  row.style.setProperty('--n', tiles.length);
  return row;
}

const SORT_KEY = 'mpt.setSort';
export function allSets({ sets, currentId, onPick, onNew, title }) {
  modal((box, close) => {
    box.classList.add('modal-full');
    let q = '';
    const grid = h('div', { class: 'set-grid' });
    const input = h('input', { type: 'search', placeholder: 'Search sets', 'aria-label': 'Search sets' });
    const clear = h('button', { class: 'search-clear', 'aria-label': 'Clear search', hidden: true, onclick: () => { input.value = ''; q = ''; clear.hidden = true; fill(); input.focus(); } }, icon('x'));
    input.addEventListener('input', () => { q = input.value.trim().toLowerCase(); clear.hidden = !q; fill(); });
    const sortBtns = [['az', 'A–Z'], ['new', 'Newest'], ['used', 'Most used']].map(([k, l]) => h('button', { class: 'sf-chip', onclick: () => { localStorage.setItem(SORT_KEY, k); fill(); } }, l));
    const pick = sl => { close(); onPick(sl); };
    function fill() {
      const sort = localStorage.getItem(SORT_KEY) || 'az';
      sortBtns.forEach((b, k) => b.classList.toggle('on', ['az', 'new', 'used'][k] === sort));
      let list = sets.filter(s => !q || s.name.toLowerCase().includes(q));
      if (sort === 'az') list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
      else if (sort === 'new') list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      else { const top = topSets(list, null, list.length); list = top; }
      grid.replaceChildren(
        ...(onNew && !q ? [h('button', { class: 'set-tile new', onclick: () => { close(); onNew(); } }, h('b', null, '+ New set'))] : []),
        ...list.map(sl => setTile(sl, { on: sl.id === currentId, onPick: pick })),
        ...(list.length ? [] : [h('p', { class: 'hint' }, 'No sets match.')]));
    }
    box.append(h('div', { class: 'modal-head' }, h('h2', null, title || 'All sets'), h('button', { class: 'btn', onclick: close }, 'Close')),
      h('label', { class: 'search' }, icon('search'), input, clear),
      h('div', { class: 'sf-chips' }, h('span', { class: 'lbl' }, 'Sort'), ...sortBtns),
      grid);
    fill();
  });
}

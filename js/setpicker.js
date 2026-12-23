// Big-tile set picker: the 5 most-used sets always in view, plus "All sets…" for the full grid.
import { h, icon, modal } from './ui.js';
import { songById, isVideoSong } from './store.js';

// What counts as using a set: playing it, once a day (v1.71.0, Muz: by most used, not most recent).
// Only looking at a set, or starting it again the same day, changes nothing.
const PLAYS_KEY = 'mpt.setPlays', ORDER_KEY = 'mpt.setOrder';
const OLD_KEY = 'mpt.setUse';   // up to v1.70.0 every tap counted; now it only gives the first order
const LEAD = 3;                 // a set moves up only when it leads the one before it by this many days
const read = (key, empty) => { try { return JSON.parse(localStorage.getItem(key)) || empty; } catch { return empty; } };
export function noteUse(id, now = new Date()) {
  const all = read(PLAYS_KEY, {}), u = all[id] || { n: 0 }, day = now.toDateString();
  if (u.day === day) return;
  all[id] = { n: u.n + 1, day };
  localStorage.setItem(PLAYS_KEY, JSON.stringify(all));
}

// Every set, most used first. The order is remembered, so the tiles stay where the hand expects them.
export function setsByUse(sets) {
  const plays = read(PLAYS_KEY, {}), old = read(OLD_KEY, {}), saved = read(ORDER_KEY, []);
  const n = s => (plays[s.id] || { n: 0 }).n, before = s => (old[s.id] || { n: 0 }).n;
  const known = saved.map(id => sets.find(s => s.id === id)).filter(Boolean);
  const list = [...known, ...sets.filter(s => !known.includes(s)).sort((a, b) => before(b) - before(a) || (a.createdAt || 0) - (b.createdAt || 0))];
  for (let i = 1; i < list.length; i++) for (let j = i; j > 0 && n(list[j]) - n(list[j - 1]) >= LEAD; j--) [list[j - 1], list[j]] = [list[j], list[j - 1]];
  const ids = list.map(s => s.id), next = JSON.stringify([...saved.filter(id => !ids.includes(id)), ...ids]);
  if (next !== JSON.stringify(saved)) localStorage.setItem(ORDER_KEY, next);
  return list;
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
  // A set that is open but not in the 5 is named on “All sets…”, so it never pushes a tile out of its place.
  const top = setsByUse(sets).slice(0, 5), cur = sets.find(s => s.id === currentId), out = cur && !top.includes(cur);
  const all = h('button', { class: 'set-tile all' + (out ? ' on' : ''), onclick: () => allSets({ sets, currentId, onPick, onNew, title }) },
    h('b', null, 'All sets…'), out ? h('span', { class: 'st-open' }, 'Open: ' + cur.name) : h('span', { class: 'st-sub' }, onNew ? `${sets.length} · + New` : `${sets.length} in this gig`));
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
      else { const order = setsByUse(sets); list.sort((a, b) => order.indexOf(a) - order.indexOf(b)); }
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

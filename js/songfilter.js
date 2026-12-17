// Filter chips for song lists: All, Sheets, YouTube only, Has YouTube, No YouTube.
import { h } from './ui.js';
import { state, isVideoSong } from './store.js';

export const FILTERS = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'sheets', label: 'Sheets', test: s => !isVideoSong(s) },
  { id: 'video', label: '▶ YouTube only', test: s => isVideoSong(s) },
  { id: 'hasyt', label: 'Sheets + YouTube', test: s => !isVideoSong(s) && !!s.youtube },
  { id: 'noyt', label: 'Sheets, no YouTube', test: s => !isVideoSong(s) && !s.youtube },
];
const KEY = where => 'mpt.songFilter.' + where;
export const getFilter = where => FILTERS.find(f => f.id === localStorage.getItem(KEY(where))) || FILTERS[0];

// Songs that pass the chip filter and the search text.
export function filterSongs(where, text) {
  const f = getFilter(where), t = (text || '').toLowerCase();
  return state.songs.filter(s => f.test(s) && (!t || s.name.toLowerCase().includes(t)));
}

// The row of chips. Counts follow the search text; onChange redraws the list.
export function filterChips(where, onChange) {
  const box = h('div', { class: 'sf-chips', role: 'group', 'aria-label': 'Show songs' });
  let text = '';
  const draw = () => {
    const cur = getFilter(where), t = text.toLowerCase();
    const pool = state.songs.filter(s => !t || s.name.toLowerCase().includes(t));
    box.replaceChildren(...FILTERS.map(f => h('button', {
      class: 'sf-chip' + (f === cur ? ' on' : ''), 'aria-pressed': String(f === cur),
      onclick: () => { localStorage.setItem(KEY(where), f.id); draw(); onChange(); },
    }, f.label, h('span', { class: 'sf-n' }, String(pool.filter(f.test).length)))));
  };
  draw();
  return { el: box, setText: v => { text = v || ''; draw(); } };
}

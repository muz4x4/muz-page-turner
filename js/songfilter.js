// Filter chips for song lists: All, Sheets, YouTube only, Has YouTube, No YouTube.
import { h } from './ui.js';
import { state, isVideoSong } from './store.js';
import { artistTest, artistSearch } from './artists.js';

export const FILTERS = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'sheets', label: 'Sheets', test: s => !isVideoSong(s) },
  { id: 'video', label: '▶ YouTube only', test: s => isVideoSong(s) },
  { id: 'hasyt', label: 'Sheets + YouTube', test: s => !isVideoSong(s) && !!s.youtube },
  { id: 'noyt', label: 'Sheets, no YouTube', test: s => !isVideoSong(s) && !s.youtube },
];
const KEY = where => 'mpt.songFilter.' + where;
export const getFilter = where => FILTERS.find(f => f.id === localStorage.getItem(KEY(where))) || FILTERS[0];

// The search box matches the title or the artist.
const textHit = (s, t) => !t || s.name.toLowerCase().includes(t) || (s.artist || '').toLowerCase().includes(t);

// Songs that pass the chip filter and the search text.
export function filterSongs(where, text) {
  const f = getFilter(where), t = (text || '').toLowerCase(), a = artistTest(where);
  return state.songs.filter(s => f.test(s) && a(s) && textHit(s, t));
}

// The row of chips. Counts follow the search text; onChange redraws the list.
export function filterChips(where, onChange) {
  const box = h('div', { class: 'sf-chips', role: 'group', 'aria-label': 'Show songs' });
  let text = '';
  const draw = () => {
    const cur = getFilter(where), t = text.toLowerCase(), at = artistTest(where);
    const pool = state.songs.filter(s => at(s) && textHit(s, t));
    box.replaceChildren(...FILTERS.map(f => h('button', {
      class: 'sf-chip' + (f === cur ? ' on' : ''), 'aria-pressed': String(f === cur),
      onclick: () => { localStorage.setItem(KEY(where), f.id); draw(); onChange(); },
    }, f.label, h('span', { class: 'sf-n' }, String(pool.filter(f.test).length)))));
  };
  draw();
  return { el: box, setText: v => { text = v || ''; draw(); } };
}

// The search row that sits right above a song list: song search (title or artist) and the artist picker.
export function searchRow(where, { value = '', placeholder = 'Search songs or artists', onText, onArtist }) {
  const inp = h('input', { type: 'search', placeholder, value, 'aria-label': placeholder });
  inp.addEventListener('input', () => onText(inp.value));
  const ic = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ic.setAttribute('viewBox', '0 0 24 24'); ic.innerHTML = '<circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 20l-4-4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>';
  return { el: h('div', { class: 'search-row' }, h('label', { class: 'search' }, ic, inp), artistSearch(where, onArtist)), input: inp };
}

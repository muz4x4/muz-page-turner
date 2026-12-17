// Setlists: pick a set, drag songs in from the library, reorder by drag or arrows.
import { ytButton } from './youtube.js';
import { gigBar } from './gigs.js';
import { h, icon, confirmBox, toast, alphaIndex, letterOf } from './ui.js';
import { filterChips, filterSongs, getFilter } from './songfilter.js';
import { state, songById, saveSetlist, newSetlist, deleteSetlist } from './store.js';

let currentId = localStorage.getItem('mpt.currentSetlist') || null;
let libFilter = '';

export function renderSetlists(container, { onPlay, onPlaySong, onGigChange }) {
  if (!state.setlists.find(s => s.id === currentId)) currentId = state.setlists[0] ? state.setlists[0].id : null;
  const sl = state.setlists.find(s => s.id === currentId);
  const rerender = () => renderSetlists(container, { onPlay, onPlaySong, onGigChange });

  const tabs = h('div', { class: 'setlist-tabs' },
    ...state.setlists.map(s => h('button', { class: 'setlist-tab' + (s.id === currentId ? ' on' : ''),
      onclick: () => { currentId = s.id; localStorage.setItem('mpt.currentSetlist', s.id); rerender(); } },
      h('b', null, s.name), h('small', null, `${s.songIds.length} song${s.songIds.length === 1 ? '' : 's'}`))),
    h('button', { class: 'setlist-tab new', onclick: async () => {
      const s = await newSetlist(`Set ${state.setlists.length + 1}`);
      currentId = s.id; localStorage.setItem('mpt.currentSetlist', s.id); rerender();
      setTimeout(() => { const i = container.querySelector('.sl-name'); if (i) { i.focus(); i.select(); } }, 50);
    } }, '+ New setlist'));

  const view = h('div', { class: 'view' }, h('div', { class: 'view-head' }, h('h1', null, 'Setlists'), gigBar(() => { rerender(); onGigChange && onGigChange(); })), tabs);

  if (!sl) {
    view.append(h('div', { class: 'empty' }, h('h2', null, 'No setlists yet'), h('p', null, 'This gig has no sets yet. Tap “+ New setlist”, then drag songs in from the library.')));
    container.replaceChildren(view);
    return;
  }

  // ----- left: the setlist -----
  const nameInput = h('input', { class: 'text-input sl-name', value: sl.name, 'aria-label': 'Setlist name', style: { fontWeight: 700, fontSize: '18px', flex: 1 } });
  nameInput.addEventListener('change', async () => { sl.name = nameInput.value.trim() || 'Setlist'; await saveSetlist(sl); rerender(); });
  nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') nameInput.blur(); });

  const setList = h('div', { class: 'list', 'data-drop': 'set', 'data-sk': 'set-' + sl.id });
  sl.songIds.forEach((id, idx) => {
    const s = songById(id);
    if (!s) return;
    const handle = h('span', { class: 'handle', 'aria-label': 'Drag to reorder' }, icon('grip'));
    const startIdx = sl.songIds.slice(0, idx).filter(x => songById(x)).length;
    const row = h('div', { class: 'row sl-row', 'data-idx': idx, onclick: e => { if (!e.target.closest('button, .handle')) onPlay(sl, startIdx); } },
      handle, h('span', { class: 'idx' }, String(idx + 1)),
      h('button', { class: 'nm nm-play', 'aria-label': 'Play from ' + s.name, onclick: () => onPlay(sl, startIdx) }, s.name),
      ytButton(s, rerender),
      h('button', { class: 'btn icon', 'aria-label': 'Move up', disabled: idx === 0, onclick: () => move(idx, idx - 1) }, icon('up')),
      h('button', { class: 'btn icon', 'aria-label': 'Move down', disabled: idx === sl.songIds.length - 1, onclick: () => move(idx, idx + 1) }, icon('down')),
      h('button', { class: 'btn icon danger', 'aria-label': 'Remove from setlist', onclick: async () => { sl.songIds.splice(idx, 1); await saveSetlist(sl); rerender(); } }, icon('x')));
    startDrag(handle, row, s.name, { from: 'set', idx });
    setList.append(row);
  });
  setList.append(h('div', { class: 'dropzone' }, sl.songIds.length ? 'Drop songs here' : 'Drag songs here from the library, or tap +'));

  async function move(from, to) {
    if (to < 0 || to >= sl.songIds.length) return;
    const [id] = sl.songIds.splice(from, 1);
    sl.songIds.splice(to, 0, id);
    await saveSetlist(sl); rerender();
  }

  const left = h('div', { class: 'sl-col' },
    h('div', { style: { display: 'flex', gap: '10px' } }, nameInput,
      h('button', { class: 'btn primary', disabled: !sl.songIds.length, onclick: () => onPlay(sl) }, icon('play'), 'Play setlist')),
    h('p', { class: 'hint' }, `${sl.songIds.length} songs · tap a song to play from there · drag the dots to reorder`),
    setList,
    h('button', { class: 'btn danger small', style: { alignSelf: 'flex-start' }, onclick: async () => {
      if (!await confirmBox('Delete this setlist?', `“${sl.name}” will be removed. The songs stay in your library.`, 'Delete setlist', true)) return;
      await deleteSetlist(sl.id); currentId = null; rerender();
    } }, 'Delete setlist'));

  // ----- right: library -----
  const libList = h('div', { class: 'list', 'data-sk': 'lib' });
  const chips = filterChips('setlists', () => fillLib());
  const fillLib = () => {
    libList.replaceChildren();
    chips.setText(libFilter);
    const shown = filterSongs('setlists', libFilter);
    if (state.songs.length && !shown.length) libList.append(h('div', { class: 'empty' }, getFilter('setlists').id === 'all' ? 'No songs match.' : 'No songs match this filter.'));
    for (const s of shown) {
      const inSet = sl.songIds.includes(s.id);
      const handle = h('span', { class: 'handle', 'aria-label': 'Drag into setlist' }, icon('grip'));
      const row = h('div', { class: 'row lib-row', 'data-letter': letterOf(s.name) }, handle,
        h('button', { class: 'nm nm-play', 'aria-label': 'Play ' + s.name, onclick: () => onPlaySong(s) }, s.name),
        inSet ? h('span', { class: 'in-set' }, 'In set') : null,
        h('button', { class: 'btn icon', style: { color: 'var(--amber)' }, 'aria-label': 'Add to setlist', onclick: async () => {
          sl.songIds.push(s.id); await saveSetlist(sl); rerender(); toast(`Added ${s.name}`);
        } }, icon('plus')));
      startDrag(handle, row, s.name, { from: 'lib', id: s.id });
      libList.append(row);
    }
    if (!state.songs.length) libList.append(h('div', { class: 'empty' }, 'No songs yet. Import some first.'));
  };
  const search = h('input', { type: 'search', placeholder: 'Search library', value: libFilter, 'aria-label': 'Search library' });
  search.addEventListener('input', () => { libFilter = search.value; fillLib(); });
  fillLib();
  const right = h('div', { class: 'sl-col' }, h('h2', { style: { margin: '0', fontSize: '20px' } }, 'Library'), h('p', { class: 'hint' }, 'Tap a song to play it, + to add it to this set.'),
    h('label', { class: 'search' }, icon('search'), search), chips.el, alphaIndex(libList));

  view.append(h('div', { class: 'sl-cols' }, left, right));
  container.replaceChildren(view);

  // ----- pointer drag and drop (works with finger, Pencil and mouse) -----
  function startDrag(handle, row, label, payload) {
    handle.addEventListener('pointerdown', e => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      const ghost = h('div', { class: 'drag-ghost' }, label);
      document.body.appendChild(ghost);
      row.classList.add('dragging-src');
      const line = h('div', { class: 'drop-line' });
      let target = null;
      const pos = ev => { ghost.style.left = ev.clientX + 'px'; ghost.style.top = ev.clientY + 'px'; };
      pos(e);
      const move = ev => {
        pos(ev);
        line.remove(); target = null;
        const lr = setList.getBoundingClientRect();
        if (ev.clientX < lr.left || ev.clientX > lr.right || ev.clientY < lr.top - 20 || ev.clientY > lr.bottom + 20) return;
        // auto-scroll near the edges
        if (ev.clientY < lr.top + 40) setList.scrollTop -= 12; else if (ev.clientY > lr.bottom - 40) setList.scrollTop += 12;
        const rows = [...setList.querySelectorAll('.sl-row')];
        let idx = rows.length;
        for (let k = 0; k < rows.length; k++) {
          const rr = rows[k].getBoundingClientRect();
          if (ev.clientY < rr.top + rr.height / 2) { idx = k; break; }
        }
        target = idx;
        if (idx < rows.length) setList.insertBefore(line, rows[idx]); else setList.insertBefore(line, setList.querySelector('.dropzone'));
      };
      const up = async () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', cancel);
        ghost.remove(); line.remove(); row.classList.remove('dragging-src');
        if (target == null) return;
        if (payload.from === 'set') {
          const [id] = sl.songIds.splice(payload.idx, 1);
          sl.songIds.splice(target > payload.idx ? target - 1 : target, 0, id);
        } else {
          sl.songIds.splice(target, 0, payload.id);
        }
        await saveSetlist(sl); rerender();
      };
      const cancel = () => { target = null; up(); };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', cancel);
    });
  }
}

export function setlistSongs(sl) { return sl.songIds.filter(id => songById(id)); }

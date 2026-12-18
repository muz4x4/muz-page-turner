// Setlists: pick a set, drag songs in from the library, reorder by drag or arrows.
import { ytButton, addFromYouTube } from './youtube.js';
import { gigBar, gigLabel } from './gigs.js';
import { h, icon, confirmBox, toast, modal, alphaIndex, letterOf } from './ui.js';
import { filterChips, filterSongs, getFilter } from './songfilter.js';
import { setTilesRow, noteUse, setTile } from './setpicker.js';
import { state, songById, saveSetlist, newSetlist, deleteSetlist, sendSetlistTo, setCurrentGig, mergeSetlists } from './store.js';

let currentId = localStorage.getItem('mpt.currentSetlist') || null;
let libFilter = '';

export function renderSetlists(container, { onPlay, onPlaySong, onGigChange }) {
  if (!state.setlists.find(s => s.id === currentId)) currentId = state.setlists[0] ? state.setlists[0].id : null;
  const sl = state.setlists.find(s => s.id === currentId);
  const rerender = () => renderSetlists(container, { onPlay, onPlaySong, onGigChange });

  const newSet = async () => {
    const s = await newSetlist(`Set ${state.setlists.length + 1}`);
    currentId = s.id; localStorage.setItem('mpt.currentSetlist', s.id); noteUse(s.id); rerender();
    setTimeout(() => { const i = container.querySelector('.sl-name'); if (i) { i.focus(); i.select(); } }, 50);
  };
  const tabs = setTilesRow({ sets: state.setlists, currentId, title: 'All sets in this gig', onNew: newSet,
    onPick: s => { currentId = s.id; localStorage.setItem('mpt.currentSetlist', s.id); noteUse(s.id); rerender(); } });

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
      ytButton(s, rerender, () => sl.songIds.map(songById).filter(Boolean)),
      h('button', { class: 'btn icon sl-send', 'aria-label': 'Move or copy ' + s.name + ' to another set', title: 'Move or copy to another set', onclick: () => sendSong(sl, idx, s) }, '⇄'),
      h('button', { class: 'btn icon danger', 'aria-label': 'Remove from setlist', onclick: async () => { sl.songIds.splice(idx, 1); await saveSetlist(sl); rerender(); } }, icon('x')));
    startDrag(handle, row, s.name, { from: 'set', idx });
    setList.append(row);
  });
  setList.append(h('div', { class: 'dropzone' }, sl.songIds.length ? 'Drop songs here' : 'Drag songs here from the library, tap +, or “+ Add YouTube” below'));


  const left = h('div', { class: 'sl-col' },
    h('div', { style: { display: 'flex', gap: '10px' } }, nameInput,
      h('button', { class: 'btn primary', disabled: !sl.songIds.length, onclick: () => onPlay(sl) }, icon('play'), 'Play setlist')),
    h('p', { class: 'hint' }, `${sl.songIds.length} songs · tap a song to play from there · drag the dots to reorder`),
    setList,
    h('div', { class: 'sl-actions' },
      h('button', { class: 'btn small outline sl-ytadd', onclick: () => addFromYouTube(rerender, sl) }, '+ Add YouTube'),
      h('button', { class: 'btn small', onclick: () => sendTo(false) }, 'Copy to gig…'),
      h('button', { class: 'btn small', onclick: () => sendTo(true) }, 'Move to gig…'),
      h('button', { class: 'btn small', onclick: () => mergeInto() }, 'Merge into…'),
    h('button', { class: 'btn danger small', onclick: async () => {
      if (!await confirmBox('Delete this setlist?', `“${sl.name}” will be removed. The songs stay in your library.`, 'Delete setlist', true)) return;
      await deleteSetlist(sl.id); currentId = null; rerender();
    } }, 'Delete setlist')));

  // Move or copy one song to another set in this gig (added to the end). Undo straight after.
  function sendSong(from, idx, song) {
    const MODE = 'mpt.songSend';
    modal((box, close) => {
      let move = localStorage.getItem(MODE) !== 'copy';
      const modeBtns = [['move', 'Move'], ['copy', 'Copy']].map(([k, l]) => h('button', { class: 'sf-chip', onclick: () => { move = k === 'move'; localStorage.setItem(MODE, k); show(); } }, l));
      const hint = h('p', { class: 'hint' });
      const show = () => {
        modeBtns[0].classList.toggle('on', move); modeBtns[1].classList.toggle('on', !move);
        hint.textContent = move ? `Tap a set: “${song.name}” leaves “${from.name}” and goes on the end of that set.`
          : `Tap a set: “${song.name}” stays in “${from.name}” and a copy goes on the end of that set.`;
      };
      const pick = async to => {
        close();
        const before = { from: from.songIds.slice(), to: to.songIds.slice() };
        const had = to.songIds.includes(song.id);
        if (!had) to.songIds.push(song.id);
        if (move) from.songIds.splice(idx, 1);
        if (!had) await saveSetlist(to);
        if (move) await saveSetlist(from);
        rerender();
        if (had && !move) { toast(`“${song.name}” is already in “${to.name}”`); return; }
        const msg = had ? `“${song.name}” was already in “${to.name}”, so it was just taken out of “${from.name}”`
          : `${move ? 'Moved' : 'Copied'} “${song.name}” to “${to.name}”`;
        toast(msg, { label: 'Undo', ms: 20000, fn: async () => {
          from.songIds = before.from; to.songIds = before.to;
          await saveSetlist(from); await saveSetlist(to); rerender(); toast('Undone');
        } });
      };
      const newTile = h('button', { class: 'set-tile new', onclick: async () => {
        const t = await newSetlist(`Set ${state.setlists.length + 1}`); await pick(t);
      } }, h('b', null, '+ New set'));
      const others = state.setlists.filter(x => x.id !== from.id);
      box.classList.add('modal-full');
      box.append(h('div', { class: 'modal-head' }, h('h2', null, song.name), h('button', { class: 'btn', onclick: close }, 'Cancel')),
        h('div', { class: 'sf-chips' }, ...modeBtns), hint,
        h('div', { class: 'set-grid' }, ...others.map(x => setTile(x, { on: false, onPick: pick })), newTile));
      show();
    });
  }

  function mergeInto() {
    const here = state.gig;
    const gigs = [here, ...state.gigs.filter(g => g.id !== here.id && !g.archived)];
    const groups = gigs.map(g => ({ g, sets: state.allSetlists.filter(x => x.gigId === g.id && x.id !== sl.id) })).filter(x => x.sets.length);
    modal((box, close) => {
      const del = h('input', { type: 'checkbox', checked: true });
      const pick = async target => {
        close();
        const r = await mergeSetlists(sl, target, del.checked);
        if (del.checked || target.gigId === here.id) { currentId = target.gigId === here.id ? target.id : null; localStorage.setItem('mpt.currentSetlist', currentId || ''); }
        rerender();
        const msg = `Added ${r.added} song${r.added === 1 ? '' : 's'} to “${target.name}”` + (r.skipped ? ` (${r.skipped} already there)` : '') + (del.checked ? `. “${sl.name}” deleted.` : '.');
        toast(msg, { label: 'Undo', ms: 20000, fn: async () => {
          await r.undo(); currentId = sl.id; localStorage.setItem('mpt.currentSetlist', sl.id); rerender(); toast('Merge undone: both sets are back as they were');
        } });
      };
      box.append(h('div', { class: 'modal-head' }, h('h2', null, `Merge “${sl.name}” into…`), h('button', { class: 'btn', onclick: close }, 'Cancel')),
        h('p', { class: 'hint' }, `Its songs are added to the end of the set you tap, in order. Songs already in that set are skipped. You can Undo straight after.`),
        h('label', { class: 'check-row' }, del, h('span', null, `Delete “${sl.name}” after merging`)),
        groups.length ? h('div', { class: 'list' }, ...groups.flatMap(({ g, sets }) => [
          h('div', { class: 'merge-gig' }, gigLabel(g) + (g.id === here.id ? ' (this gig)' : '')),
          ...sets.map(x => h('button', { class: 'row gig-pick', onclick: () => pick(x) }, h('span', { class: 'nm' }, x.name),
            h('small', { class: 'sub' }, `${x.songIds.length} song${x.songIds.length === 1 ? '' : 's'}`)))]))
          : h('p', null, 'There is no other set to merge into yet.'));
    });
  }

  function sendTo(move) {
    const here = state.gig;
    const gigs = state.gigs.filter(g => !g.archived || g.id === here.id).filter(g => move ? g.id !== here.id : true);
    modal((box, close) => {
      const pick = async g => {
        if (move && here.base && !await confirmBox('Move it out of Basic Set?', `New gigs are copied from Basic Set, so “${sl.name}” won’t be in new gigs any more. Use Copy to keep it in Basic Set too.`, 'Move it')) return;
        close();
        const r = await sendSetlistTo(sl, g.id, move);
        const where = g.id === here.id ? 'this gig' : g.name;
        if (move) currentId = null;
        rerender();
        toast(`${move ? 'Moved' : 'Copied'} “${r.name}” to ${where}`, g.id === here.id ? undefined : { label: 'Go to gig', fn: () => {
          setCurrentGig(g.id); currentId = r.id; localStorage.setItem('mpt.currentSetlist', r.id); rerender(); onGigChange && onGigChange();
        } });
      };
      box.append(h('div', { class: 'modal-head' }, h('h2', null, `${move ? 'Move' : 'Copy'} “${sl.name}” to…`), h('button', { class: 'btn', onclick: close }, 'Cancel')),
        h('p', { class: 'hint' }, move ? 'The set leaves this gig and goes to the gig you tap.' : 'The copy is separate: changing one set doesn’t change the other. Songs, notes and keys are shared as always.'),
        gigs.length ? h('div', { class: 'list' }, ...gigs.map(g => h('button', { class: 'row gig-pick', onclick: () => pick(g) },
          h('span', { class: 'nm' }, gigLabel(g) + (g.id === here.id ? ' (this gig: makes a duplicate)' : '')),
          g.base ? h('span', { class: 'chip' }, 'Base') : null, g.practice ? h('span', { class: 'chip practice-chip' }, 'Practice') : null,
          h('small', { class: 'sub' }, (n => `${n} set${n === 1 ? '' : 's'}`)(state.allSetlists.filter(x => x.gigId === g.id).length)))))
          : h('p', null, 'There are no other gigs yet. Make one in “Change gig” first.'));
    });
  }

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

  const cols = h('div', { class: 'sl-cols' });
  const split = h('div', { class: 'sl-split', role: 'separator', 'aria-label': 'Drag to change the width of the Library. Double tap to reset.' }, h('span'));
  cols.append(left, split, right);
  colSizer(cols, split, right);
  view.append(cols);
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

// Drag the bar between the set and the Library to change the Library's width. Remembered per orientation.
const SL_KEY = () => 'mpt.slLib.' + (innerWidth > innerHeight ? 'l' : 'p');
function colSizer(cols, split, right) {
  const apply = () => {
    const v = +localStorage.getItem(SL_KEY());
    cols.classList.toggle('sized', !!v);
    if (v) cols.style.setProperty('--sl-lib', v + 'px'); else cols.style.removeProperty('--sl-lib');
  };
  let d = null;
  split.addEventListener('pointerdown', e => {
    e.preventDefault(); split.setPointerCapture(e.pointerId);
    d = { x: e.clientX, w: right.getBoundingClientRect().width, max: cols.clientWidth - 260 };
    split.classList.add('on');
  });
  split.addEventListener('pointermove', e => {
    if (!d) return;
    d.v = Math.round(Math.min(d.max, Math.max(220, d.w - (e.clientX - d.x))));
    cols.classList.add('sized'); cols.style.setProperty('--sl-lib', d.v + 'px');
  });
  const end = () => { if (d && d.v) localStorage.setItem(SL_KEY(), d.v); d = null; split.classList.remove('on'); };
  split.addEventListener('pointerup', end); split.addEventListener('pointercancel', end);
  split.addEventListener('dblclick', () => { localStorage.removeItem(SL_KEY()); apply(); });
  apply();
}

export function setlistSongs(sl) { return sl.songIds.filter(id => songById(id)); }

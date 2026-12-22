// Setlists: pick a set, drag songs in from the library, reorder by drag or arrows.
import { ytButton, addFromYouTube } from './youtube.js';
import { gigBar, gigLabel, gigName } from './gigs.js';
import { h, icon, confirmBox, toast, modal, alphaIndex, letterOf } from './ui.js';
import { filterChips, filterSongs, getFilter, searchRow } from './songfilter.js';
import { setTilesRow, noteUse, setTile } from './setpicker.js';
import { nameParts, setArtistMany, swapMany } from './artists.js';
import { hasPlayChoice, playModeNow, playModeSwitch } from './playmode.js';
import { sendDialog, importDialog } from './send.js';
import { loadAll, fullName, state, songById, saveSetlist, newSetlist, deleteSetlist, sendSetlistTo, setCurrentGig, mergeSetlists } from './store.js';

let currentId = localStorage.getItem('mpt.currentSetlist') || null;
let libFilter = '';
let pickSet = null;            // set songs ticked in Select mode (indexes into songIds), or null when not selecting
let pickFor = null;

export function renderSetlists(container, { onPlay, onPlaySong, onGigChange }) {
  if (!state.setlists.find(s => s.id === currentId)) currentId = state.setlists[0] ? state.setlists[0].id : null;
  const sl = state.setlists.find(s => s.id === currentId);
  const rerender = () => renderSetlists(container, { onPlay, onPlaySong, onGigChange });
  const ytMode = playModeNow() === 'yt';

  const newSet = async () => {
    const s = await newSetlist(`Set ${state.setlists.length + 1}`);
    currentId = s.id; localStorage.setItem('mpt.currentSetlist', s.id); noteUse(s.id); rerender();
    setTimeout(() => { const i = container.querySelector('.sl-name'); if (i) { i.focus(); i.select(); } }, 50);
  };
  const tabs = setTilesRow({ sets: state.setlists, currentId, title: 'All sets in this gig', onNew: newSet,
    onPick: s => { currentId = s.id; localStorage.setItem('mpt.currentSetlist', s.id); noteUse(s.id); rerender(); } });

  const importSet = () => importDialog(async () => { await loadAll(); rerender(); });
  const view = h('div', { class: 'view' }, h('div', { class: 'view-head' }, h('h1', null, 'Sets'), gigBar(() => { rerender(); onGigChange && onGigChange(); })), tabs);

  if (!sl) {
    view.append(h('div', { class: 'empty' }, h('h2', null, 'No sets yet'), h('p', { class: 'simple-only' }, 'Tap Full at the top to make one.'),
      h('p', { class: 'full-only' }, 'Make a set, then add songs to it.'),
      h('div', { class: 'full-only empty-btns' }, h('button', { class: 'btn primary', onclick: newSet }, '+ New set'), h('button', { class: 'btn', onclick: importSet }, 'Import a set or gig…'))));
    container.replaceChildren(view);
    return;
  }

  // ----- left: the setlist -----
  const nameInput = h('input', { class: 'sl-name', value: sl.name, 'aria-label': 'Set name', autocomplete: 'off' });
  // Renaming needs Save or Cancel, so the name box isn't mistaken for a search box (Muz, v1.50.1)
  const nameSave = h('button', { class: 'btn primary small sl-name-save', hidden: true, onclick: async () => { sl.name = nameInput.value.trim() || 'Set'; await saveSetlist(sl); rerender(); toast('Set name saved'); } }, 'Save');
  const nameCancel = h('button', { class: 'btn small sl-name-cancel', hidden: true, onclick: () => { nameInput.value = sl.name; nameInput.dispatchEvent(new Event('input')); nameInput.blur(); } }, 'Cancel');
  nameInput.addEventListener('input', () => { const ch = nameInput.value !== sl.name; nameSave.hidden = nameCancel.hidden = !ch; playBtn.hidden = ch; });
  nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') nameSave.click(); if (e.key === 'Escape') nameCancel.click(); });

  if (pickFor !== sl.id) { pickSet = null; pickFor = null; }
  const selecting = !!pickSet;
  const setList = h('div', { class: 'list' + (selecting ? ' selecting' : ''), 'data-drop': 'set', 'data-sk': 'set-' + sl.id });
  sl.songIds.forEach((id, idx) => {
    const s = songById(id);
    if (!s) return;
    if (selecting) {
      const on = pickSet.has(idx);
      const toggle = () => { on ? pickSet.delete(idx) : pickSet.add(idx); rerender(); };
      setList.append(h('div', { class: 'row sl-row sl-pick' + (on ? ' sel' : ''), 'data-idx': idx, onclick: e => { if (e.target.type !== 'checkbox') toggle(); } },
        h('input', { type: 'checkbox', class: 'sel-box', checked: on, 'aria-label': 'Select ' + s.name, onclick: e => { e.stopPropagation(); toggle(); } }),
        h('span', { class: 'idx' }, String(idx + 1)), h('span', { class: 'nm' }, fullName(s))));
      return;
    }
    const handle = h('span', { class: 'handle', 'aria-label': 'Drag to reorder' }, icon('grip'));
    const startIdx = sl.songIds.slice(0, idx).filter(x => songById(x)).length;
    const row = h('div', { class: 'row sl-row' + (ytMode && !s.youtube ? ' no-vid' : ''), title: ytMode && !s.youtube ? 'No YouTube link: skipped when playing YouTube' : null, 'data-idx': idx, onclick: e => { if (!e.target.closest('button, .handle')) onPlay(sl, startIdx); } },
      handle, h('span', { class: 'idx' }, String(idx + 1)),
      h('button', { class: 'nm nm-play', 'aria-label': 'Play from ' + s.name, onclick: () => onPlay(sl, startIdx) }, ...nameParts(s)),
      ytButton(s, rerender, () => sl.songIds.map(songById).filter(Boolean)),
      h('button', { class: 'btn icon sl-send', 'aria-label': 'Move or copy ' + s.name + ' to another set', title: 'Move or copy to another set', onclick: () => sendSongs(sl, [idx]) }, icon('toset')),
      h('button', { class: 'btn icon take-out', 'aria-label': 'Take ' + s.name + ' out of this set', title: 'Take out of this set', onclick: async () => {
        const before = sl.songIds.slice();
        sl.songIds.splice(idx, 1); await saveSetlist(sl); rerender();
        toast(`Took “${s.name}” out of “${sl.name}”`, { label: 'Undo', ms: 20000, fn: async () => { sl.songIds = before; await saveSetlist(sl); rerender(); toast('Undone'); } });
      } }, icon('minus')));
    startDrag(handle, row, s.name, { from: 'set', idx });
    setList.append(row);
  });
  if (!selecting) setList.append(h('div', { class: 'dropzone' }, sl.songIds.length ? 'Drop songs here' : 'Drag songs here from the library, tap +, or “+ Add YouTube” below'));

  // Select mode: tick several songs, then move/copy them to another set, or take them out of this set
  const live = sl.songIds.map((id, i) => songById(id) ? i : -1).filter(i => i >= 0);
  const nPick = selecting ? pickSet.size : 0;
  const selBar = selecting ? h('div', { class: 'sel-bar sl-selbar' },
    h('span', { class: 'sel-count' }, `${nPick} selected`),
    h('button', { class: 'btn small', onclick: () => { live.forEach(i => pickSet.add(i)); rerender(); } }, 'Select all'),
    h('button', { class: 'btn small', onclick: () => { pickSet.clear(); rerender(); } }, 'Select none'),
    h('button', { class: 'btn small sl-selsend', disabled: !nPick, onclick: () => sendSongs(sl, [...pickSet].sort((a, b) => a - b)) }, icon('toset'), 'Move / Copy…'),
    h('button', { class: 'btn small sl-selart', disabled: !nPick, onclick: () => setArtistMany([...pickSet].map(i => songById(sl.songIds[i])), rerender) }, icon('person'), 'Set artist…'),
    h('button', { class: 'btn small sl-selswap', disabled: !nPick, onclick: () => swapMany([...pickSet].map(i => songById(sl.songIds[i])), rerender) }, '⇄ Swap song/artist'),
    h('button', { class: 'btn small danger sl-selrm', disabled: !nPick, onclick: async () => {
      const n0 = pickSet.size;
      if (!await confirmBox(`Remove ${n0} song${n0 === 1 ? '' : 's'} from “${sl.name}”?`, 'They stay in your Library and in any other sets. Undo is on the message straight after.', `Remove ${n0}`, true)) return;
      const before = sl.songIds.slice(), n = pickSet.size;
      sl.songIds = sl.songIds.filter((x, i) => !pickSet.has(i)); pickSet.clear();
      await saveSetlist(sl); rerender();
      toast(`Took ${n} song${n === 1 ? '' : 's'} out of “${sl.name}”`, { label: 'Undo', ms: 20000, fn: async () => { sl.songIds = before; await saveSetlist(sl); rerender(); toast('Undone'); } });
    } }, 'Remove from set'),
    h('button', { class: 'btn primary small', onclick: () => { pickSet = null; pickFor = null; rerender(); } }, 'Done')) : null;
  const selBtn = h('button', { class: 'btn outline sel-icon sl-select', hidden: selecting || !sl.songIds.length, title: 'Select songs', 'aria-label': 'Select songs', onclick: () => { pickSet = new Set(); pickFor = sl.id; rerender(); } }, icon('select'));


  const nVid = sl.songIds.map(songById).filter(x => x && x.youtube).length;
  const playBtn = h('button', { class: 'btn primary', disabled: !sl.songIds.length || (ytMode && !nVid), onclick: () => onPlay(sl) }, icon('play'), ytMode ? 'Play YouTube' : 'Play set');
  // Everything for the whole set sits under one ⋯ (v1.70.0)
  const delSet = async () => {
    if (!await confirmBox('Delete this set?', `“${sl.name}” will be removed. The songs stay in your library.`, 'Delete set', true)) return;
    await deleteSetlist(sl.id); currentId = null; rerender();
  };
  const moreBtn = h('button', { class: 'btn icon sl-more', 'aria-label': 'More for this set', onclick: () => modal((box, close) => {
    const item = (ic, label, fn, cls = '') => h('button', { class: 'btn ' + cls, onclick: () => { close(); fn(); } }, ic ? icon(ic) : null, label);
    box.append(h('div', { class: 'modal-head' }, h('h2', null, sl.name), h('button', { class: 'btn', onclick: close }, 'Close')),
      h('div', { class: 'menu-list' },
        item('send', 'Send to a friend…', () => sendDialog(sl)),
        item('receive', 'Import a set or gig…', importSet),
        item(null, 'Copy to another gig…', () => sendTo(false)),
        item(null, 'Move to another gig…', () => sendTo(true)),
        item(null, 'Merge into another set…', () => mergeInto()),
        item('bin', 'Delete set', delSet, 'danger')));
  }) }, icon('more'));
  const left = h('div', { class: 'sl-col' },
    h('div', { class: 'sl-namerow' }, selBtn, h('label', { class: 'sl-name-wrap', title: 'Set name: tap to rename' }, h('span', { class: 'sl-name-lbl' }, 'Set name'), nameInput), nameSave, nameCancel, playBtn, moreBtn),
    hasPlayChoice() ? h('div', { class: 'pm-row' }, playModeSwitch(rerender),
      ytMode ? h('span', { class: 'pm-note' }, `${nVid} of ${sl.songIds.length} have a video`) : null) : null,
    h('div', { class: 'sl-hintrow' }, h('p', { class: 'hint' }, selecting ? 'Tick songs, then Move / Copy… to send them to another set, Set artist… to give them one artist, or ⇄ Swap song/artist to swap the two. Tap Done to finish.' : `${sl.songIds.length} songs · tap a song to play from there · drag the dots to reorder`)),
    selBar, setList,
    h('div', { class: 'sl-actions' },
      h('button', { class: 'btn small outline sl-ytadd', onclick: () => addFromYouTube(rerender, sl) }, '+ Add YouTube')));

  // Move or copy songs (indexes into from.songIds) to another set in this gig, added to the end. Undo straight after.
  function sendSongs(from, idxs) {
    const MODE = 'mpt.songSend';
    const songs = idxs.map(i => songById(from.songIds[i])).filter(Boolean);
    if (!songs.length) return;
    const one = songs.length === 1;
    const what = one ? `“${songs[0].name}”` : `${songs.length} songs`;
    modal((box, close) => {
      let move = localStorage.getItem(MODE) !== 'copy';
      const modeBtns = [['move', 'Move'], ['copy', 'Copy']].map(([k, l]) => h('button', { class: 'sf-chip', onclick: () => { move = k === 'move'; localStorage.setItem(MODE, k); show(); } }, l));
      const hint = h('p', { class: 'hint' });
      const show = () => {
        modeBtns[0].classList.toggle('on', move); modeBtns[1].classList.toggle('on', !move);
        hint.textContent = move ? `Tap a set: ${what} ${one ? 'leaves' : 'leave'} “${from.name}” and ${one ? 'goes' : 'go'} on the end of that set.`
          : `Tap a set: ${what} ${one ? 'stays' : 'stay'} in “${from.name}” and ${one ? 'a copy goes' : 'copies go'} on the end of that set.`;
      };
      const pick = async to => {
        close();
        const before = { from: from.songIds.slice(), to: to.songIds.slice() };
        const added = [];
        for (const s of songs) if (!to.songIds.includes(s.id)) { to.songIds.push(s.id); added.push(s); }
        const skip = songs.length - added.length;
        if (move) { const drop = new Set(idxs); from.songIds = from.songIds.filter((x, i) => !drop.has(i)); }
        if (added.length) await saveSetlist(to);
        if (move) await saveSetlist(from);
        if (pickSet) { pickSet = null; pickFor = null; }
        rerender();
        if (!added.length && !move) { toast(one ? `“${songs[0].name}” is already in “${to.name}”` : `All ${songs.length} songs are already in “${to.name}”`); return; }
        let msg = one && skip ? `“${songs[0].name}” was already in “${to.name}”, so it was just taken out of “${from.name}”`
          : `${move ? 'Moved' : 'Copied'} ${one ? what : added.length + ' song' + (added.length === 1 ? '' : 's')} to “${to.name}”`;
        if (!one && skip) msg += ` (${skip} already there)`;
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
      box.append(h('div', { class: 'modal-head' }, h('h2', null, one ? songs[0].name : `${songs.length} songs`), h('button', { class: 'btn', onclick: close }, 'Cancel')),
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
        if (move && here.base && !await confirmBox(`Move it out of “${gigName(here)}”?`, `New gigs are copied from “${gigName(here)}”, so “${sl.name}” won’t be in new gigs any more. Use Copy to keep it there too.`, 'Move it')) return;
        close();
        const r = await sendSetlistTo(sl, g.id, move);
        const where = g.id === here.id ? 'this gig' : gigName(g);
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

  // Some songs are played twice in a night, so ask instead of refusing (v1.70.0).
  const okToAdd = async s => !sl.songIds.includes(s.id) || confirmBox('Already in this set. Add again?', `“${s.name}” is already in “${sl.name}”.`, 'Add again');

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
      const handle = h('span', { class: 'handle', 'aria-label': 'Drag into set' }, icon('grip'));
      const row = h('div', { class: 'row lib-row', 'data-letter': letterOf(s.name) }, handle,
        h('button', { class: 'nm nm-play', 'aria-label': 'Play ' + s.name, onclick: () => onPlaySong(s) }, ...nameParts(s)),
        inSet ? h('span', { class: 'in-set' }, 'In set') : null,
        h('button', { class: 'btn icon', style: { color: 'var(--amber)' }, 'aria-label': 'Add to set', onclick: async () => {
          if (!await okToAdd(s)) return;
          sl.songIds.push(s.id); await saveSetlist(sl); rerender(); toast(`Added ${s.name}`);
        } }, icon('plus')));
      startDrag(handle, row, s.name, { from: 'lib', id: s.id });
      libList.append(row);
    }
    if (!state.songs.length) libList.append(h('div', { class: 'empty' }, 'No songs yet. Import some first.'));
  };
  const sr = searchRow('setlists', { value: libFilter, placeholder: 'Search songs or artists', onText: v => { libFilter = v; fillLib(); }, onArtist: () => fillLib() });
  fillLib();
  const right = h('div', { class: 'sl-col' }, h('h2', { style: { margin: '0', fontSize: '20px' } }, 'Library'), h('p', { class: 'hint' }, 'Tap a song to play it, + to add it to this set.'),
    chips.el, sr.el, alphaIndex(libList));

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
          if (!await okToAdd(songById(payload.id))) return;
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

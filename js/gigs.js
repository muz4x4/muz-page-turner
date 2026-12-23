// Gig picker: choose, add, duplicate, rename, archive and delete gigs.
// The base gig ("My usual sets") is the master: it can be renamed but never deleted or archived.
import { h, icon, toast, modal, confirmBox, actionHead } from './ui.js';
import { state, setCurrentGig, saveGig, duplicateGig, deleteGig, newEmptyGig } from './store.js';

// The base gig is stored as "Basic Set" (older versions and backups expect that); on screen it is "My usual sets" (v1.70.0).
export const gigName = g => (g.base && g.name === 'Basic Set' ? 'My usual sets' : g.name);
export function gigLabel(g) {
  if (!g) return '';
  const d = g.date ? new Date(g.date + 'T12:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '';
  return d ? `${gigName(g)} · ${d}` : gigName(g);
}

// The "Gig: …  Change" strip shown above the sets.
export function gigBar(onChange) {
  const g = state.gig;
  return h('div', { class: 'gig-bar' },
    h('span', { class: 'lbl' }, 'Gig'),
    h('button', { class: 'gig-name', onclick: () => openGigPicker(onChange), 'aria-label': 'Change gig' },
      h('b', null, g ? gigName(g) : '—'), g && g.date ? h('span', { class: 'sub' }, gigLabel(g).split(' · ')[1]) : null,
      g && g.base ? h('span', { class: 'chip' }, 'Base') : null, g && g.practice ? h('span', { class: 'chip practice-chip' }, 'Practice') : null),
    h('button', { class: 'btn', onclick: () => openGigPicker(onChange) }, 'Change gig'));
}

function gigForm(title, { name = '', date = '', practice = false } = {}, okLabel = 'Save') {
  return new Promise(resolve => {
    let done = false;
    modal((box, close) => {
      const nameIn = h('input', { class: 'text-input', value: name, placeholder: 'e.g. Royal Hotel', 'aria-label': 'Gig name' });
      const dateIn = h('input', { class: 'text-input', type: 'date', value: date, 'aria-label': 'Gig date' });
      const prIn = h('input', { type: 'checkbox', 'aria-label': 'Practice' }); prIn.checked = !!practice;
      const ok = () => { const n = nameIn.value.trim(); if (!n) { nameIn.focus(); return; } done = true; resolve({ name: n, date: dateIn.value, practice: prIn.checked }); close(); };
      nameIn.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
      box.append(actionHead(title, close, h('button', { class: 'btn primary', onclick: ok }, okLabel)),
        h('label', { class: 'field' }, h('span', null, 'Name (venue)'), nameIn),
        h('label', { class: 'field' }, h('span', null, 'Date (optional)'), dateIn),
        h('label', { class: 'check-row' }, prIn, h('span', null, 'Practice (not a real gig): marked “Practice” in the list')));
      setTimeout(() => nameIn.focus(), 50);
    }, { onClose: () => { if (!done) resolve(null); } });
  });
}

export function openGigPicker(onChange) {
  let showArchived = false;
  modal((box, close) => {
    const list = h('div', { class: 'list gig-list' });
    const pick = g => { setCurrentGig(g.id); close(); onChange && onChange(); toast(`Gig: ${gigName(g)}`); };
    const newFrom = async from => {
      const f = await gigForm(`New gig (copy of “${gigName(from)}”)`, {}, 'Create');
      if (!f) return;
      const g = await duplicateGig(from, f.name, f.date);
      if (f.practice) { g.practice = true; await saveGig(g); }
      pick(g);
    };
    const menu = g => modal((mb, mclose) => {
      mb.append(h('div', { class: 'modal-head' }, h('h2', null, gigName(g)), h('button', { class: 'btn', onclick: mclose }, 'Close')),
        h('div', { class: 'menu-list' },
          h('button', { class: 'btn', onclick: async () => {
            mclose();
            const f = await gigForm('Rename gig', { name: gigName(g), date: g.date, practice: g.practice });
            if (f) { if (f.name !== gigName(g)) g.name = f.name; g.date = f.date; g.practice = f.practice; await saveGig(g); fill(); onChange && onChange(); }
          } }, icon('pencil'), 'Rename, date or Practice'),
          h('button', { class: 'btn', onclick: () => { mclose(); newFrom(g); } }, icon('plus'), 'Duplicate (new gig from this one)'),
          g.base ? null : h('button', { class: 'btn', onclick: async () => {
            mclose(); g.archived = !g.archived; await saveGig(g);
            if (g.archived && state.gig === g) { const b = state.gigs.find(x => x.base); setCurrentGig(b.id); onChange && onChange(); }
            fill(); toast(g.archived ? 'Gig archived' : 'Gig back in the list');
          } }, g.archived ? 'Unarchive' : 'Archive (hide from the list)'),
          g.base ? h('p', { class: 'hint' }, 'This is your base gig. It can’t be deleted.') : h('button', { class: 'btn danger', onclick: async () => {
            mclose();
            if (!await confirmBox('Delete this gig?', `“${g.name}”, its sets and its Run Sheet will be removed. Songs stay in your library.`, 'Delete gig', true)) return;
            const wasCurrent = state.gig === g;
            await deleteGig(g);
            if (wasCurrent) { setCurrentGig(state.gigs.find(x => x.base).id); onChange && onChange(); }
            fill(); toast('Gig deleted');
          } }, icon('bin'), 'Delete gig')));
    });
    const fill = () => {
      list.replaceChildren();
      const cur = state.gig;
      const archived = state.gigs.filter(g => g.archived);
      for (const g of state.gigs.filter(g => showArchived || !g.archived)) {
        const sets = state.allSetlists.filter(s => s.gigId === g.id).length;
        list.append(h('div', { class: 'row gig-row' + (g === cur ? ' on' : '') + (g.archived ? ' archived' : ''), onclick: e => { if (!e.target.closest('button')) pick(g); } },
          h('button', { class: 'nm nm-play', onclick: () => pick(g) }, gigLabel(g)),
          g.base ? h('span', { class: 'chip' }, 'Base') : null,
          g.archived ? h('span', { class: 'chip' }, 'Archived') : null,
          g.practice ? h('span', { class: 'chip practice-chip' }, 'Practice') : null,
          h('span', { class: 'sub' }, `${sets} set${sets === 1 ? '' : 's'}${g.runsheetId ? ' · Run Sheet' : ''}`),
          h('button', { class: 'btn icon', 'aria-label': 'More for ' + gigName(g), onclick: () => menu(g) }, icon('more'))));
      }
      if (archived.length) list.append(h('button', { class: 'btn small', style: { margin: '10px' }, onclick: () => { showArchived = !showArchived; fill(); } },
        showArchived ? 'Hide archived gigs' : `Show archived gigs (${archived.length})`));
    };
    const base = state.gigs.find(g => g.base);
    box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Gigs'), h('button', { class: 'btn', onclick: close }, 'Close')),
      h('p', { class: 'hint' }, 'Each gig has its own sets and Run Sheet. Songs, notes, keys and YouTube links are shared by every gig.'),
      h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } }, h('button', { class: 'btn primary', onclick: () => newFrom(base) }, '+ New gig from “' + gigName(base) + '”'),
        h('button', { class: 'btn', onclick: async () => {
          const f = await gigForm('New practice gig (empty)', { practice: true }, 'Create');
          if (!f) return;
          pick(await newEmptyGig(f.name, f.date, f.practice));
        } }, '+ New practice gig (empty)')),
      list);
    fill();
  });
}

// Send sets or gigs to a friend (v1.43.0, Muz design send-1..4): one .mpt file through the iPad's
// share sheet (Mail, Messages, AirDrop, Files). The friend imports it from Setlists › Import.
// Their own songs are never changed: songs they already have are matched (same id, same Pints file or
// same YouTube video) and kept as they are; only new songs are added.
import { h, toast, modal, pickFiles, confirmBox } from './ui.js';
import { db, uid } from './db.js';
import { state, isVideoSong } from './store.js';
import { gigName } from './gigs.js';
import { toBase64, fromBase64, saveFile, readShare, importShare } from './backup.js';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const fmtMB = b => b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} KB` : `${(b / 1e6).toFixed(1)} MB`;
const safeName = s => s.replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 80) || 'Muz Page Turner';
const srcKey = src => src && (src.driveId || src.id) ? src.type + ':' + (src.driveId || src.id) : '';

// A big tick box like the design: title, sub line, amber when on.
function optTile(title, sub, on) {
  const box = h('input', { type: 'checkbox', class: 'snd-cb' }); box.checked = on;
  const subEl = h('span', { class: 'snd-sub' }, sub);
  const el = h('label', { class: 'snd-opt' + (on ? ' on' : '') }, box, h('span', { class: 'snd-txt' }, h('b', null, title), subEl));
  box.addEventListener('change', () => el.classList.toggle('on', box.checked));
  return { el, box, sub: t => { subEl.textContent = t; }, set: v => { box.checked = v; el.classList.toggle('on', v); } };
}

// ---------------- Send ----------------
export function sendDialog(currentSet) {
  modal((box, close) => {
    // Tick list: each gig (whole gig) with its sets under it. Several can be ticked (Muz).
    const rows = [];
    const tree = h('div', { class: 'snd-tree' });
    for (const g of state.gigs) {
      const sets = state.allSetlists.filter(s => s.gigId === g.id);
      const gBox = h('input', { type: 'checkbox', 'aria-label': 'Whole gig ' + gigName(g) });
      const sBoxes = sets.map(s => { const b = h('input', { type: 'checkbox', 'aria-label': s.name }); b.checked = !!currentSet && s.id === currentSet.id; return { s, b }; });
      gBox.addEventListener('change', () => { sBoxes.forEach(x => { x.b.checked = gBox.checked; x.b.disabled = gBox.checked; }); update(); });
      sBoxes.forEach(x => x.b.addEventListener('change', update));
      rows.push({ g, gBox, sBoxes });
      tree.append(h('div', { class: 'snd-gig' },
        h('label', { class: 'snd-gigrow' }, gBox, h('b', null, gigName(g)), g.date ? h('span', { class: 'sub' }, g.date) : null,
          g.practice ? h('span', { class: 'chip practice-chip' }, 'Practice') : null, h('span', { class: 'snd-whole' }, 'whole gig')),
        sets.length ? h('div', { class: 'snd-sets' }, ...sBoxes.map(x => h('label', { class: 'snd-setrow' }, x.b, h('span', null, x.s.name), h('span', { class: 'chip' }, String(x.s.songIds.length))))) : h('p', { class: 'hint snd-none' }, 'No sets')));
    }
    const oPdf = optTile('Song PDFs', '', true);
    const oYt = optTile('YouTube links and start marks', '', true);
    const oNotes = optTile('My notes', 'Banners, drawings, text boxes and beats. Leave off to send clean sheets.', false);
    const oRs = optTile('The gig’s Run Sheet', 'Only when sending a whole gig', false);
    [oPdf, oYt, oNotes, oRs].forEach(o => o.box.addEventListener('change', update));
    const info = h('div', { class: 'snd-info' });
    const sendBtn = h('button', { class: 'btn primary', onclick: send }, 'Email / share…');

    const picked = () => {
      const gigs = rows.filter(r => r.gBox.checked).map(r => r.g);
      const sets = rows.filter(r => !r.gBox.checked).flatMap(r => r.sBoxes.filter(x => x.b.checked).map(x => x.s));
      return { gigs, sets };
    };
    const songsOf = ({ gigs, sets }) => {
      const all = [...gigs.flatMap(g => state.allSetlists.filter(s => s.gigId === g.id)), ...sets];
      const ids = new Set(all.flatMap(s => s.songIds));
      return { all, songs: [...ids].map(id => state.songs.find(s => s.id === id)).filter(Boolean) };
    };
    function fileName({ gigs, sets }) {
      if (gigs.length === 1 && !sets.length) return safeName(gigs[0].name) + '.mpt';
      if (!gigs.length && sets.length === 1) { const g = state.gigs.find(x => x.id === sets[0].gigId); return safeName(sets[0].name + (g ? ' - ' + gigName(g) : '')) + '.mpt'; }
      const n = gigs.length + sets.length;
      return `Muz Page Turner - ${plural(n, gigs.length && !sets.length ? 'gig' : 'item')}.mpt`;
    }
    let sizeRun = 0;
    async function update() {
      const p = picked(), { all, songs } = songsOf(p);
      const sheets = songs.filter(s => !isVideoSong(s)), vids = songs.filter(s => s.youtube);
      oPdf.sub(`So they get the songs, not just the list (${plural(sheets.length, 'song')} with a sheet)`);
      oYt.sub(`${plural(vids.length, 'song')} ${vids.length === 1 ? 'has' : 'have'} a video` + (songs.length - sheets.length ? `; ${plural(songs.length - sheets.length, 'YouTube-only song')} need${songs.length - sheets.length === 1 ? 's' : ''} this` : ''));
      const anyGig = p.gigs.length > 0;
      oRs.box.disabled = !anyGig; if (!anyGig) oRs.set(false);
      if (!p.gigs.length && !p.sets.length) { info.replaceChildren(h('span', null, 'Tick a whole gig or one or more sets.')); sendBtn.disabled = true; return; }
      sendBtn.disabled = false;
      const run = ++sizeRun;
      let bytes = 2000 + songs.length * 600;
      if (oPdf.box.checked) for (const s of sheets) { const r = await db.get('pdfs', s.id); if (r && r.data) bytes += r.data.byteLength * 1.34; }
      if (oRs.box.checked) for (const g of p.gigs) if (g.runsheetId) { const r = await db.get('pdfs', g.runsheetId); if (r && r.data) bytes += r.data.byteLength * 1.34; }
      if (run !== sizeRun) return;
      info.replaceChildren(
        h('div', null, 'File: ', h('b', { class: 'amb' }, fileName(p)), ' · about ', h('b', { class: 'amb' }, fmtMB(bytes))),
        h('div', null, (p.gigs.length ? `${plural(p.gigs.length, 'whole gig')}, ` : '') + `${plural(all.length, 'set')}, ${plural(songs.length, 'song')}.`),
        h('div', null, bytes > 20e6 ? 'Too big for most email: use AirDrop or Messages.' : 'Email is fine up to about 20 MB. Bigger: use AirDrop or Messages.'));
    }
    async function send() {
      const p = picked();
      sendBtn.disabled = true; sendBtn.textContent = 'Preparing…';
      try {
        const json = await buildFile(p, { pdfs: oPdf.box.checked, youtube: oYt.box.checked, notes: oNotes.box.checked, runsheet: oRs.box.checked });
        const ok = await saveFile(fileName(p), json, 'application/json');
        if (ok) { close(); toast('File ready. Your friend opens it in Sets › ⋯ › Import.'); }
      } catch (e) { toast('Could not make the file: ' + e.message); }
      sendBtn.disabled = false; sendBtn.textContent = 'Email / share…';
    }
    box.classList.add('snd-modal');
    // Cancel + the action together at the top right, like every window that changes something (v1.52.1, Muz)
    box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Send to a friend'), h('div', { class: 'snd-btns' }, h('button', { class: 'btn', onclick: close }, 'Cancel'), sendBtn)),
      h('p', { class: 'hint' }, 'Tick a whole gig, or any sets from any gigs.'), tree,
      h('div', { class: 'snd-opts' }, oPdf.el, oYt.el, oNotes.el, oRs.el), info);
    update();
  });
}

async function songOut(s, o) {
  const out = { ...s };
  delete out.ytPos;
  delete out.std;   // a friend gets the sheet in use; the kept original (standard sheet songs) stays here
  if (!o.notes) { out.banner = { ...(s.banner || {}), text: '', beats: undefined }; out.ann = {}; }
  if (!o.youtube) { delete out.youtube; delete out.ytStart; delete out.ytRate; }
  out.pdf = null;
  if (o.pdfs && !isVideoSong(s)) { const r = await db.get('pdfs', s.id); out.pdf = r ? toBase64(r.data) : null; }
  return out;
}
export async function buildFile({ gigs, sets }, o) {
  const out = { app: 'muz-page-turner', format: 1, send: 1, exportedAt: new Date().toISOString(), opts: o, gigs: [], sets: [], songs: [] };
  const ids = new Set();
  for (const g of gigs) {
    const gs = state.allSetlists.filter(s => s.gigId === g.id);
    gs.forEach(s => s.songIds.forEach(id => ids.add(id)));
    out.gigs.push({ name: g.name, date: g.date || '', practice: !!g.practice, sets: gs.map(s => ({ name: s.name, songIds: [...s.songIds] })),
      runsheet: o.runsheet && g.runsheetId && state.runsheets.get(g.runsheetId) ? await songOut(state.runsheets.get(g.runsheetId), { ...o, pdfs: true }) : null });
  }
  for (const s of sets) {
    s.songIds.forEach(id => ids.add(id));
    const g = state.gigs.find(x => x.id === s.gigId);
    out.sets.push({ name: s.name, gigName: g ? g.name : '', songIds: [...s.songIds] });
  }
  for (const id of ids) { const s = state.songs.find(x => x.id === id); if (s) out.songs.push(await songOut(s, o)); }
  return JSON.stringify(out);
}

// An old band share file: adds or updates its gigs and songs, keeps everything of your own.
async function importOldShare(data, onDone) {
  let info;
  try { info = readShare(JSON.stringify(data)); } catch (e) { toast(e.message); return; }
  if (!await confirmBox('Import band share file?', `This file is from the old “Share with band” button. It adds or updates ${info.songs} song${info.songs === 1 ? '' : 's'} and the gig${info.gigs.length === 1 ? '' : 's'} ${info.gigs.join(', ')}. Your own songs, sets and practice gigs stay. Songs you already have are updated (PDF, banner, key and link).`, 'Import')) return;
  try {
    const r = await importShare(info.data);
    toast(`Imported: ${r.added} new song${r.added === 1 ? '' : 's'}, ${r.updated} updated, ${r.sets} set${r.sets === 1 ? '' : 's'}`);
    onDone && await onDone();
  } catch (e) { toast('Import failed: ' + e.message); }
}

// ---------------- Import ----------------
export async function importDialog(onDone) {
  const [f] = await pickFiles('', false);
  if (!f) return;
  let data;
  try { data = JSON.parse(await f.text()); } catch { toast('That file is not a Muz Page Turner file'); return; }
  if (data && data.app === 'muz-page-turner' && data.share) { await importOldShare(data, onDone); return; }   // old "Share with band" files (before v1.45.0)
  if (!data || data.app !== 'muz-page-turner' || !data.send) {
    toast(data && data.songs ? 'That is a full backup: use Settings › Restore.' : 'That file is not a Muz Page Turner set or gig file');
    return;
  }
  // Which songs they already have (kept as they are) and which are new.
  const mine = new Map(state.songs.map(s => [s.id, s]));
  const bySrc = new Map(state.songs.filter(s => srcKey(s.source)).map(s => [srcKey(s.source), s]));
  const plan = new Map();   // file song id -> { have } | { add } | { skip }
  for (const s of data.songs) {
    const have = mine.get(s.id) || (srcKey(s.source) && bySrc.get(srcKey(s.source)));
    if (have) plan.set(s.id, { have });
    else if (s.pdf || (s.youtube && (isVideoSong(s) || !s.pdf))) plan.set(s.id, { add: s });
    else plan.set(s.id, { skip: s });
  }
  const nHave = [...plan.values()].filter(p => p.have).length, nAdd = [...plan.values()].filter(p => p.add).length, nSkip = [...plan.values()].filter(p => p.skip).length;
  const nYt = data.songs.filter(s => s.youtube).length;
  const hasNotes = data.opts && data.opts.notes;

  modal((box, close) => {
    const head = data.gigs.length === 1 && !data.sets.length ? data.gigs[0].name : data.sets.length === 1 && !data.gigs.length ? data.sets[0].name : f.name.replace(/\.mpt$/i, '');
    const sum = h('div', { class: 'snd-info' },
      h('div', null, 'From: ', h('b', { class: 'amb' }, f.name), data.exportedAt ? ` (sent ${new Date(data.exportedAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })})` : ''),
      h('div', null, `${plural(data.songs.length, 'song')}: `, h('b', { class: 'amb' }, `${nHave} you already have`), ' (kept as they are), ', h('b', { class: 'amb' }, `${nAdd} new`), ' (added to your Library)',
        nSkip ? `, ${nSkip} left out (no PDF in the file)` : '', ` · ${plural(nYt, 'YouTube link')} · ${hasNotes ? 'with notes' : 'no notes'}`));
    const body = h('div', { class: 'snd-body' });
    // Choices: loose sets go into one gig picked by tiles; each name clash is Keep both (rename) or Replace.
    const fromGig = (data.sets.find(s => s.gigName) || {}).gigName || 'Imported';
    let target = state.gig ? state.gig.id : (state.gigs[0] && state.gigs[0].id);   // gig id or 'new'
    const choice = new Map();   // key -> { mode: 'keep'|'replace', name }
    const taken = (names, base) => { let n = base, k = 2; while (names.has(n.toLowerCase())) n = `${base} (${k++})`; return n; };
    function clashBlock(key, kind, theirName, whereLabel, existingNames) {
      if (!existingNames.has(theirName.toLowerCase())) { choice.set(key, { mode: 'new', name: theirName }); return null; }
      const c = choice.get(key) && choice.get(key).mode !== 'new' ? choice.get(key) : { mode: 'keep', name: taken(existingNames, theirName) };
      choice.set(key, c);
      const nameIn = h('input', { class: 'text-input', value: c.name, 'aria-label': 'New name' });
      nameIn.addEventListener('input', () => { c.name = nameIn.value; });
      const keep = h('button', { class: 'snd-ch keep' + (c.mode === 'keep' ? ' on' : ''), onclick: e => { if (e.target === nameIn) return; c.mode = 'keep'; draw(); } },
        h('b', null, 'Keep both'), h('span', { class: 'snd-sub' }, 'Import it as'), nameIn);
      const rep = h('button', { class: 'snd-ch rep' + (c.mode === 'replace' ? ' on' : ''), onclick: () => { c.mode = 'replace'; draw(); } },
        h('b', null, `Replace my “${theirName}”`),
        h('span', { class: 'snd-sub' }, kind === 'gig' ? `Your “${theirName}” sets are replaced by theirs. Your songs and notes are not deleted.` : `Your “${theirName}” song list and order are replaced by theirs. Your songs and notes are not deleted.`));
      return h('div', { class: 'snd-clash' },
        h('p', { class: 'snd-warn-t' }, `You already have a ${kind} called “${theirName}”${whereLabel ? ' in ' + whereLabel : ''}.`),
        h('div', { class: 'snd-chs' }, keep, rep),
        c.mode === 'replace' ? h('div', { class: 'snd-warn' }, '⚠ Replace changes your ' + kind + '. Undo works for 30 seconds; after that only a backup brings your old ' + kind + ' back.') : null);
    }
    function draw() {
      body.replaceChildren();
      if (data.sets.length) {
        const gigTile = (id, title, sub) => h('button', { class: 'set-tile' + (target === id ? ' on' : ''), onclick: () => { target = id; draw(); } }, h('b', null, title), h('span', { class: 'st-sub' }, sub));
        body.append(h('h3', { class: 'snd-q' }, data.sets.length === 1 ? `Put “${data.sets[0].name}” in which gig?` : `Put the ${data.sets.length} sets in which gig?`),
          h('div', { class: 'set-grid snd-gigs' }, ...state.gigs.map(g => gigTile(g.id, gigName(g), plural(state.allSetlists.filter(s => s.gigId === g.id).length, 'set'))),
            gigTile('new', '+ New gig', `named “${fromGig}”`)));
        const tg = state.gigs.find(g => g.id === target);
        const names = new Set(target === 'new' ? [] : state.allSetlists.filter(s => s.gigId === target).map(s => s.name.toLowerCase()));
        data.sets.forEach((s, i) => { const b = clashBlock('s' + i + ':' + target, 'set', s.name, tg ? gigName(tg) : '', names); if (b) body.append(b); });
      }
      const gnames = new Set(state.gigs.filter(g => !g.base).map(g => g.name.toLowerCase()));
      data.gigs.forEach((g, i) => {
        body.append(h('h3', { class: 'snd-q' }, `Gig “${g.name}” (${plural(g.sets.length, 'set')})`));
        const b = clashBlock('g' + i, 'gig', g.name, '', gnames);
        body.append(b || h('p', { class: 'hint' }, 'Added as a new gig.'));
      });
    }
    async function go() {
      try {
        const undo = await doImport(data, plan, target, fromGig, choice);
        close(); await onDone();
        toast(`Imported: ${plural(nAdd, 'new song')}, ${plural(data.sets.length + data.gigs.reduce((n, g) => n + g.sets.length, 0), 'set')}`, { label: 'Undo', ms: 30000, fn: async () => { await undo(); await onDone(); toast('Import undone'); } });
      } catch (e) { toast('Import failed: ' + e.message); }
    }
    box.classList.add('snd-modal');
    box.append(h('div', { class: 'modal-head' }, h('h2', null, `Import “${head}”`), h('div', { class: 'snd-btns' }, h('button', { class: 'btn', onclick: close }, 'Cancel'), h('button', { class: 'btn primary', onclick: go }, 'Import'))),
      sum, body);
    draw();
  });
}

async function doImport(data, plan, target, fromGig, choice) {
  // Snapshot every set and gig so Undo can put them back exactly; remember the songs added.
  const before = await db.getAll('setlists');
  const addedSongs = [];
  const idMap = new Map();
  const addSong = async s => {
    const { pdf, ...meta } = s;
    const id = state.songs.some(x => x.id === meta.id) || (await db.get('songs', meta.id)) ? uid() : meta.id;
    const rec = { ...meta, id, createdAt: Date.now(), updatedAt: Date.now() };
    if (!pdf) { rec.pageCount = 0; rec.pageSizes = []; }
    if (pdf) await db.put('pdfs', { id, data: fromBase64(pdf) });
    await db.put('songs', rec);
    addedSongs.push(id);
    return id;
  };
  for (const [fid, p] of plan) {
    if (p.have) idMap.set(fid, p.have.id);
    else if (p.add) idMap.set(fid, await addSong(p.add));
  }
  const mapIds = ids => ids.map(id => idMap.get(id)).filter(Boolean);
  const now = Date.now();
  const putSet = async (gigId, name, songIds, k) => db.put('setlists', { id: uid(), name, songIds: mapIds(songIds), gigId, createdAt: now + k, updatedAt: now });
  // Loose sets into the chosen gig
  if (data.sets.length) {
    let gigId = target;
    if (target === 'new') {
      const names = new Set(state.gigs.map(g => g.name.toLowerCase())); let n = fromGig, k = 2; while (names.has(n.toLowerCase())) n = `${fromGig} (${k++})`;
      const g = { id: uid(), kind: 'gig', name: n, date: '', base: false, practice: false, runsheetId: null, createdAt: now };
      await db.put('setlists', g); gigId = g.id;
    }
    for (let i = 0; i < data.sets.length; i++) {
      const s = data.sets[i], c = choice.get('s' + i + ':' + target) || { mode: 'new', name: s.name };
      const mine = c.mode === 'replace' && state.allSetlists.find(x => x.gigId === gigId && x.name.toLowerCase() === s.name.toLowerCase());
      if (mine) await db.put('setlists', { ...mine, songIds: mapIds(s.songIds), updatedAt: now });
      else await putSet(gigId, (c.name || s.name).trim() || s.name, s.songIds, i);
    }
  }
  // Whole gigs
  for (let i = 0; i < data.gigs.length; i++) {
    const g = data.gigs[i], c = choice.get('g' + i) || { mode: 'new', name: g.name };
    let gig = c.mode === 'replace' && state.gigs.find(x => !x.base && x.name.toLowerCase() === g.name.toLowerCase());
    if (gig) {
      for (const s of state.allSetlists.filter(x => x.gigId === gig.id)) await db.del('setlists', s.id);
      gig = { ...gig, date: g.date || gig.date, updatedAt: now };
    } else gig = { id: uid(), kind: 'gig', name: (c.name || g.name).trim() || g.name, date: g.date || '', base: false, practice: !!g.practice, runsheetId: null, createdAt: now };
    if (g.runsheet && g.runsheet.pdf) {
      const rsId = 'runsheet-' + uid();
      const { pdf, ...meta } = g.runsheet;
      await db.put('pdfs', { id: rsId, data: fromBase64(pdf) });
      await db.put('songs', { ...meta, id: rsId, kind: 'runsheet' });
      addedSongs.push(rsId);
      gig.runsheetId = rsId;
    }
    await db.put('setlists', gig);
    for (let k = 0; k < g.sets.length; k++) await putSet(gig.id, g.sets[k].name, g.sets[k].songIds, k);
  }
  return async () => {
    for (const r of await db.getAll('setlists')) await db.del('setlists', r.id);
    for (const r of before) await db.put('setlists', r);
    for (const id of addedSongs) { await db.del('songs', id); await db.del('pdfs', id); }
  };
}

// Muz Page Turner: main app shell, Library, Import and Settings screens.
import { installSteps } from './install.js';
import { h, icon, toast, modal, confirmBox, actionHead, pickFiles, isPickingFiles, alphaIndex, letterOf } from './ui.js';
import { fullName, state, loadAll, saveSong, addSongFromPdf, deleteSong, sortSongs, setRunSheet, removeRunSheet, isVideoSong } from './store.js';
import { ytButton, editLink, addFromYouTube } from './youtube.js';
import { gigBar, gigLabel, gigName } from './gigs.js';
import { initRunSheet, toggleRunSheet, openRunSheet, closeRunSheet, refreshRunSheet, updateRunSheetButtons, isRunSheetOpen } from './runsheet.js';
import { annCount, BANNER_COLORS, hasNotes } from './annot.js';
import { filterChips, filterSongs, getFilter, searchRow } from './songfilter.js';
import { setTilesRow, noteUse } from './setpicker.js';
import { needsAnalysis, analyseSong, keyName, isTransposed, targetKey } from './transpose.js';
import { openEditor } from './editor.js';
import { renderSetlists, setlistSongs } from './setlists.js';
import { startPlay, isPlaying } from './play.js';
import { placeToResume, forgetPlace } from './resume.js';
import { hasPlayChoice, playModeNow, playModeSwitch } from './playmode.js';
import { getKeymap, keyLabel, learnKey, cancelLearn, resetKeymap, onPedalSeen, setPedalHandler } from './pedal.js';
import * as drive from './drive.js';
import { makeBackup, restoreBackup, saveFile } from './backup.js';
import { exportAnnotatedPdf } from './export.js';
import { clearRenderCache, forgetDoc, closeDoc } from './pdfrender.js';
import { HELP, HELP_INTRO } from './help.js';
import { editSongName, tidyArtists, nameParts, setArtistMany } from './artists.js';
import { sendDialog, importDialog } from './send.js';
import { pasteChords } from './paste.js';
import { canMakeStandard, isStandard, canUseStandard, useOriginal, useStandard, ORIG } from './standard.js';
import { db, whyNotSaved } from './db.js';
import { pdfToChordText } from './transpose.js';
import { rebuildSheet, looksNew, hasSolo, hasBand, onlyDate } from './chordpro.js';
import { initUiMode, isSimple } from './uimode.js';
import { backupLevel, markBackedUp, clearChanges, seedFrom } from './backupstate.js';
import { HELP_SHOTS } from './helpshots.js';
import { newerElsewhere, setBase, getBase, skip as skipSync, whenText, deviceName, setDeviceName, guessDeviceName } from './sync.js';

export const APP_VERSION = '1.92.0';
// After a rotation, make sure nothing is left scrolled (iPadOS sometimes keeps an old scroll offset).
// iPad/iPhone: tapping a search or text box makes iOS slide the whole app up, so the top bar ends
// up under the status bar (blurred) and stays there. The app never scrolls as a whole: put it back
// unless the box being typed in would then sit under the keyboard (v1.51.2, Muz).
let fixQueued = false;
function fixPageScroll() {
  fixQueued = false;
  if (!window.scrollY && !window.scrollX) return;
  const a = document.activeElement, vv = window.visualViewport;
  let to = 0;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) {
    // Everything in the app is pinned to the screen, so a box's place doesn't change as the page slides.
    // Slide only as far as it takes to clear the keyboard, and never past the top of the box (v1.73.1, Muz).
    const r = a.getBoundingClientRect(), hidden = r.bottom + 8 - (vv ? vv.height : window.innerHeight);
    to = Math.max(0, Math.min(hidden, r.top - 8));
    if (window.scrollY <= to + 1 && !window.scrollX) return;
  }
  window.scrollTo(0, to);
  if (document.scrollingElement) document.scrollingElement.scrollTop = to;
}
const queueFix = (ms = 0) => { if (fixQueued) return; fixQueued = true; setTimeout(fixPageScroll, ms); };
window.addEventListener('scroll', () => queueFix(60), { passive: true });
// A box that goes away with its window (Edit Words) says nothing in Safari, and while the keyboard is still going down the
// iPad ignores being put back: the app stayed under the status bar (v1.90.1). So look again until it has settled.
const settle = () => { for (const ms of [120, 450, 1000]) setTimeout(fixPageScroll, ms); };
document.addEventListener('focusout', () => queueFix(120));
if (window.visualViewport) window.visualViewport.addEventListener('resize', () => queueFix(150));
window.addEventListener('orientationchange', () => setTimeout(() => { window.scrollTo(0, 0); document.scrollingElement && (document.scrollingElement.scrollTop = 0); }, 300));
// Stop Safari zooming the whole app on a pinch; the editor does its own zoom.
document.addEventListener('gesturestart', e => e.preventDefault());
let swReg = null;
const headerUpdateBtn = document.getElementById('updateBtn');
const UPDATE_LABEL = `Update version ${APP_VERSION}`;
// Long label on iPad, short on iPhone.
const setUpdLabel = (long, short) => headerUpdateBtn.replaceChildren(h('span', { class: 'u-long' }, long), h('span', { class: 'u-short' }, short));
setUpdLabel(UPDATE_LABEL, 'v' + APP_VERSION);
headerUpdateBtn.addEventListener('click', () => checkForUpdate(headerUpdateBtn));
function markUpdateReady() { setUpdLabel(`New version ready · tap to update (now ${APP_VERSION})`, 'Update!'); headerUpdateBtn.classList.add('outline'); }

const main = document.querySelector('main');
const ownRisk = (cls = '') => h('p', { class: cls }, '© 2026 Muz. Free to use at your own risk. ', h('a', { style: 'color:inherit', href: 'https://muz4x4.github.io/muz-apps/terms.html', target: '_blank', rel: 'noopener noreferrer' }, 'Terms'));
// One line under the screens, the first time the app opens on this device.
const firstOpen = !localStorage.getItem('mpt.opened');
try { localStorage.setItem('mpt.opened', '1'); } catch { /* a full device: it shows again next time */ }

// Any save that fails says so, wherever it happened (v1.69.0). Edit Song has its own message.
document.addEventListener('save-failed', e => { if (!editor) toast(`Not saved. ${whyNotSaved(e.detail)}`, { label: 'OK', ms: 20000, fn: () => {} }); });

// Keep each list's scroll position when a screen is redrawn (after Edit Song, YouTube, rename, Play...).
const scrollMem = {};
const scrollers = () => [...main.querySelectorAll('.view, .list')].filter(el => !el.closest('.ed'));
const scrollKey = (el, all = scrollers()) => view + ':' + (el.dataset.sk || all.indexOf(el));
main.addEventListener('scroll', e => {
  const el = e.target;
  if (el instanceof Element && el.matches('.view, .list') && !el.closest('.ed')) scrollMem[scrollKey(el)] = el.scrollTop;
}, true);
function restoreScroll() {
  const all = scrollers();
  for (const el of all) { const y = scrollMem[scrollKey(el, all)]; if (y) el.scrollTop = y; }
}
new MutationObserver(() => { restoreScroll(); requestAnimationFrame(restoreScroll); }).observe(main, { childList: true });
const tabbar = document.querySelector('.tabbar');
let view = 'library';
let editor = null;
let libFilter = '';
let selMode = false;            // Library select mode (delete several songs)
const selected = new Set();
let pedalSeenAt = 0;

// ---------------- header ----------------
const pedalPill = document.getElementById('pedalPill');
pedalPill.addEventListener('click', openPedalSetup);
// The cloud button asks first, so a stray tap never starts a backup.
document.getElementById('backupBtn').addEventListener('click', () => startBackup());

// Back-up window: where it goes, Drive space, and the file name (can be changed) before anything starts.
function startBackup() {
  if (!drive.isConfigured()) { backupNow(); return; }
  const last = localStorage.getItem('mpt.lastBackup'), bl = backupLevel(state.songs.length);
  modal((box, close) => {
    const standardName = drive.defaultBackupName();
    const name = h('input', { type: 'text', class: 'bk-name bk-file', value: standardName, maxlength: 100, enterkeyhint: 'go', 'aria-label': 'Backup file name',
      onkeydown: e => { if (e.key === 'Enter') go1(); } });
    const space = h('p', { class: 'bk-space' }, drive.isSignedIn() ? 'Checking Google Drive space…' : 'Google Drive space shows once you are connected.');
    // Name left as it is: backupToDrive puts in the time the file is saved.
    const go1 = () => { const n = name.value; close(); backupNow(n === standardName ? undefined : n); };
    // Folder tiles right here: tap one to back up there (it becomes the folder from now on).
    const path = h('b', { class: 'bk-path' }, drive.backupFolderPath());
    const tiles = h('div', { class: 'set-tiles bk-tiles' }, h('span', { class: 'hint' }, drive.isSignedIn() ? 'Loading folders…' : drive.backupFolderName()));
    const input = h('input', { type: 'text', class: 'bk-name bk-fname', placeholder: 'New folder name', maxlength: 60, onkeydown: e => { if (e.key === 'Enter') make(); } });
    const newRow = h('div', { class: 'bkf-new', hidden: true }, input, h('button', { class: 'btn primary', onclick: () => make() }, 'Create'));
    let folders = [];
    const draw = () => {
      const cur = drive.chosenBackupFolder();
      tiles.replaceChildren(...folders.map(f => {
        const on = cur ? f.id === cur.id : f.isDefault;
        return h('button', { class: 'set-tile' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { drive.setBackupFolder(f); path.textContent = drive.backupFolderPath(); draw(); } },
          h('b', null, f.name), h('span', { class: 'st-sub' }, `${f.count} backup${f.count === 1 ? '' : 's'}`));
      }), h('button', { class: 'set-tile new', onclick: () => { newRow.hidden = false; input.focus(); } }, h('b', null, '+ New folder')));
      tiles.style.setProperty('--n', Math.min(folders.length + 1, 4));
    };
    async function make() {
      try { const f = await drive.createBackupFolder(input.value); folders.push(f); drive.setBackupFolder(f); path.textContent = drive.backupFolderPath(); input.value = ''; newRow.hidden = true; draw(); }
      catch (e) { if (e instanceof drive.NeedSignIn) { close(); drive.signIn('backup'); } else toast(e.message); }
    }
    if (drive.isSignedIn()) drive.listBackupFolders().then(l => { folders = l; path.textContent = drive.backupFolderPath(); draw(); })
      .catch(() => tiles.replaceChildren(h('span', { class: 'hint' }, drive.backupFolderName())));
    box.append(actionHead('Back up to Google Drive', close, h('button', { class: 'btn primary', onclick: go1 }, icon('cloud'), 'Back up now')),
      h('p', { class: 'bk-status bk-' + bl.level }, bl.text + (last ? ` Last backup: ${new Date(last).toLocaleString('en-AU')}.` : '')),
      otherDevices(),
      h('p', null, 'Saves all songs, notes, sets and gigs online in the cloud, in your Google Drive: ', path, '.'),
      h('div', { class: 'bk-pick' }, h('span', { class: 'bk-pick-l' }, 'Backup folder'), tiles, newRow),
      space,
      h('label', { class: 'bk-name-row' }, h('span', null, 'Backup file name'), h('span', { class: 'bk-name-box' }, name, h('span', { class: 'muted' }, '.json'))),
      h('p', { class: 'hint' }, 'The time is updated to when the file is saved. Backups with the standard name: the 10 newest are kept. If you change the name, that backup is kept until you delete it in Google Drive.'),
      h('p', { class: 'bk-warn' }, '⚠ Keep the app open with the screen on until it says “Backed up”.'));
    if (drive.isSignedIn()) showSpace(space);
  });
}
// Has another device backed up something newer? The backup window says what is known.
function otherDevices() {
  const unseen = notChecked();
  if (!unseen) return syncSeenAt && !syncShown ? h('p', { class: 'hint bk-others' }, `Checked for newer data from your other devices at ${whenText(syncSeenAt)}: none found.`) : null;
  return h('div', { class: 'bk-others not' }, h('span', null, h('b', null, 'Not checked: '), 'another device may have backed up newer data. ', drive.isSignedIn() ? 'It looks again by itself.' : 'Connect Google to find out.'),
    drive.isSignedIn() ? null : h('button', { class: 'btn small', onclick: connectGoogle }, 'Connect Google'));
}
// The Home Screen app has no Back button, so don't leave it for a Google page that won't load.
async function connectGoogle(e) {
  const btn = e.currentTarget;
  if (!navigator.onLine) {
    btn.disabled = true; btn.textContent = 'Checking…';
    const ok = await drive.canReach();
    btn.disabled = false; btn.textContent = 'Connect Google';
    if (!ok) { toast('Could not reach Google. Try again when you have internet.'); return; }
  }
  drive.signIn('');
}
// Fill a <p> with the Drive space line, coloured green / yellow / red.
async function showSpace(el) {
  try { const sp = drive.spaceLevel(await drive.driveSpace()); el.textContent = sp.text; el.className = 'bk-space bk-status bk-' + sp.level; }
  catch (e) { el.textContent = e instanceof drive.NeedSignIn ? 'Google Drive space shows once you are connected.' : 'Could not check Google Drive space (no internet?).'; }
}
// Traffic light on the backup button: green backed up, yellow some changes, red back up soon.
const backupBtn = document.getElementById('backupBtn');
const bkDot = h('span', { class: 'bk-dot', 'aria-hidden': 'true' });
backupBtn.append(bkDot);
// The “newer data” bar can only appear after a look at Google Drive. When that hasn't happened, say so
// on the button instead of staying silent (v1.69.0).
const bkNote = h('span', { class: 'bk-note' });
{ const lbl = backupBtn.querySelector('.lbl'), words = h('span', { class: 'bk-words' }); lbl.replaceWith(words); words.append(lbl, bkNote); }
let syncSeenAt = 0;   // when this device last managed to look
function notChecked() {
  if (!drive.isConfigured() || !state.songs.length) return '';
  // Google's sign-in lasts about an hour. After that newer data goes unseen, so say so again (v1.92.0).
  if (syncSeenAt) return drive.isSignedIn() ? '' : 'Not checking, connect Google';
  if (!navigator.onLine) return 'Not checked, no internet';
  return drive.isSignedIn() ? '' : 'Not checked, connect Google';
}
function showBackupState() {
  const b = backupLevel(state.songs.length);
  backupBtn.classList.remove('bk-green', 'bk-yellow', 'bk-red');
  backupBtn.classList.add('bk-' + b.level);
  backupBtn.title = b.text;
  const unseen = notChecked();
  backupBtn.classList.toggle('bk-unseen', !!unseen);
  bkNote.textContent = unseen;
  if (unseen) backupBtn.title += ' Other devices: ' + unseen + '.';
  backupBtn.setAttribute('aria-label', 'Back up to my Drive. ' + b.text + (unseen ? ` Other devices: ${unseen}.` : ''));
  const st = document.querySelector('.bk-status'); if (st) { st.textContent = b.text; st.className = 'bk-status bk-' + b.level; }
}
document.addEventListener('backup-state', showBackupState);
setInterval(showBackupState, 5 * 60 * 1000);   // ages into red after a week even with no new changes, and notices when Google's sign-in ends
document.getElementById('playBtn').addEventListener('click', choosePlay);
const runSheetBtn = document.getElementById('runSheetBtn');
runSheetBtn.addEventListener('click', () => toggleRunSheet());
document.addEventListener('runsheet-change', () => runSheetBtn.classList.toggle('on', isRunSheetOpen()));
initRunSheet({ onEdit: editRunSheet, onChoose: chooseRunSheet, canEdit: () => !isPlaying() });
onPedalSeen(() => {
  pedalSeenAt = Date.now();
  pedalPill.classList.add('seen', 'flash');
  setTimeout(() => pedalPill.classList.remove('flash'), 180);
});

tabbar.addEventListener('click', e => {
  const b = e.target.closest('button[data-view]');
  if (b) go(b.dataset.view);
});

initUiMode(simple => {
  if (editor) return;   // leave an open Edit Song screen alone; the switch applies when it closes
  go(simple && view === 'import' ? 'library' : view);
  toast(simple ? 'Simple screens: just finding and playing songs. Tap Full for adding and editing.' : 'Full screens: everything for adding and editing.');
});

function go(v) {
  if (isSimple() && v === 'import') v = 'library';
  if (editor) { editor.cleanup(); editor = null; }
  if (v !== 'import') sheetFor = null;
  setPedalHandler(null);
  view = v;
  tabbar.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.view === (v === 'import' ? 'library' : v)));   // The search of the band's folder belongs to the Library
  render();
}

function render() {
  if (view === 'library') renderLibrary();
  else if (view === 'setlists') renderSetlists(main, { onPlay: (sl, start = 0) => { if (play(setlistSongs(sl), sl.name, start, playModeNow(), { setId: sl.id }) !== false) noteUse(sl.id); }, onPlaySong: s => play([s.id], s.name), onGigChange: () => refreshRunSheet() });
  else if (view === 'import') renderImport();
  else if (view === 'settings') renderSettings();
  else if (view === 'help') renderHelp();
  if (firstOpen) main.append(ownRisk('first-open'));
}

// mode 'yt' plays only the songs with a YouTube link, as videos (practice).
function play(ids, title, startSong = 0, mode = 'sheets', more = {}) {
  if (!ids.length) { toast('Nothing to play yet'); return false; }
  if (editor) { editor.cleanup(); editor = null; }
  if (!startPlay(ids, { title, startSong, mode, ...more, onEdit: openSongEditor, onExit: () => { render(); updateRunSheetButtons(); } })) {
    toast(mode === 'yt' ? 'None of these songs has a YouTube link' : 'Nothing to play yet'); return false;
  }
  updateRunSheetButtons(); // an open Run Sheet stays on top while playing
}

// “Resume Set 1, song 7”: in the Play window and at the top of the Library (v1.69.0).
function resumeBar(before) {
  const r = placeToResume();
  if (!r) return null;
  const go = () => { before && before(); if (r.setId) noteUse(r.setId); play(r.ids, r.title, r.si, r.mode, { setId: r.setId, startPage: r.pi, startStop: r.hi }); };
  const bar = h('div', { class: 'resume-bar' },
    h('button', { class: 'btn primary resume-btn', onclick: go }, icon('play'), h('span', null, `Resume ${r.title}, song ${r.si + 1}`)),
    h('span', { class: 'sub' }, r.name + (r.pi ? `, page ${r.pi + 1}` : '')),
    h('button', { class: 'btn icon', 'aria-label': 'Forget this place', onclick: () => { forgetPlace(); bar.remove(); } }, icon('x')));
  return bar;
}

function choosePlay() {
  modal((box, close) => {
    box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Play'), h('button', { class: 'btn', onclick: close }, 'Close')),
      gigBar(() => { close(); refreshRunSheet(); render(); choosePlay(); }));
    const go = sl => { if (!setlistSongs(sl).length) { toast('That set has no songs yet'); return; } if (play(setlistSongs(sl), sl.name, 0, playModeNow(), { setId: sl.id }) !== false) { close(); noteUse(sl.id); } };
    const cur = localStorage.getItem('mpt.currentSetlist');
    const rb = resumeBar(close); if (rb) box.append(rb);
    if (hasPlayChoice()) box.append(h('div', { class: 'pm-row' }, h('span', { class: 'pm-lab' }, 'Play as'), playModeSwitch()));
    box.append(h('p', { class: 'hint' }, 'Tap a set to play it. Your 5 most-used sets are here; “All sets…” shows every set. In Play: pedal, tap (left third = back, rest = next) or swipe.'),
      state.setlists.length ? setTilesRow({ sets: state.setlists, currentId: cur, onPick: go, title: 'Play which set?' }) : h('p', null, 'This gig has no sets yet.'),
      h('button', { class: 'pick-row', disabled: !state.songs.length, onclick: () => { if (play(state.songs.map(s => s.id), 'All songs', 0, playModeNow()) !== false) close(); } },
        icon('play'), h('b', null, 'Whole library (A–Z)'), h('span', { class: 'chip' }, `${state.songs.length} songs`)));
  });
}

// ---------------- Library ----------------
function renderLibrary() {
  const listEl = h('div', { class: 'list' });
  const sr = searchRow('library', { value: libFilter, onText: v => { libFilter = v; fill(); }, onArtist: () => fill() });
  const count = h('span', { class: 'sub' });
  const chips = filterChips('library', () => fill());
  const selCount = h('span', { class: 'sel-count' });
  const delBtn = h('button', { class: 'btn danger', onclick: () => deleteSelected() }, icon('bin'), 'Delete selected');
  const artBtn = h('button', { class: 'btn small', onclick: () => setArtistMany(state.songs.filter(x => selected.has(x.id)), render) }, icon('person'), 'Set artist…');
  const selBar = h('div', { class: 'sel-bar', hidden: !selMode },
    selCount,
    h('button', { class: 'btn small', onclick: () => { shown.forEach(x => selected.add(x.id)); fill(); } }, 'Select all shown'),
    h('button', { class: 'btn small', onclick: () => { selected.clear(); fill(); } }, 'Select none'),
    artBtn, delBtn,
    h('button', { class: 'btn primary', onclick: () => { selMode = false; selected.clear(); render(); } }, 'Done'));
  // Select = small ticked-square icon left of the search box (Muz, v1.47.1)
  const selBtn = h('button', { class: 'btn outline sel-icon', hidden: selMode, title: 'Select songs', 'aria-label': 'Select songs', onclick: () => { selMode = true; selected.clear(); render(); } }, icon('select'));
  sr.el.prepend(selBtn);
  let shown = [];
  const updSel = () => {
    for (const id of [...selected]) if (!state.songs.some(x => x.id === id)) selected.delete(id);
    selCount.textContent = `${selected.size} selected`;
    delBtn.disabled = artBtn.disabled = !selected.size;
  };
  async function deleteSelected() {
    const songs = state.songs.filter(x => selected.has(x.id));
    if (!songs.length) return;
    const used = new Map();
    for (const sl of state.allSetlists) {
      const g = state.gigs.find(x => x.id === sl.gigId);
      for (const x of songs) if (sl.songIds.includes(x.id)) used.set(sl.id, `${sl.name}${g ? ' (' + gigName(g) + ')' : ''}`);
    }
    const inSets = songs.filter(x => state.allSetlists.some(sl => sl.songIds.includes(x.id))).length;
    const names = songs.slice(0, 8).map(x => x.name).join(', ') + (songs.length > 8 ? `, and ${songs.length - 8} more` : '');
    const warn = inSets ? ` ${inSets} of them ${inSets === 1 ? 'is' : 'are'} in sets and will be taken out of: ${[...used.values()].slice(0, 6).join(', ')}${used.size > 6 ? '…' : ''}.` : '';
    if (!await confirmBox(`Delete ${songs.length} song${songs.length === 1 ? '' : 's'}?`, `${names}.${warn} Their notes go too. This can’t be undone unless you have a backup.`, `Delete ${songs.length}`, true)) return;
    for (const x of songs) await deleteSong(x.id);
    selected.clear(); toast(`Deleted ${songs.length} song${songs.length === 1 ? '' : 's'}`); render();
  }
  // "Tidy names…" sits on the search line, right of the artist box (Muz, v1.39.1).
  if (!selMode && state.songs.length) sr.el.append(h('button', { class: 'btn outline tidy-btn', onclick: () => tidyArtists(render), 'aria-label': 'Tidy names' }, h('span', { class: 't-long' }, 'Tidy names…'), h('span', { class: 't-short' }, 'Tidy…')));
  const fill = () => {
    listEl.replaceChildren();
    const songs = filterSongs('library', libFilter);
    shown = songs;
    chips.setText(libFilter);
    count.textContent = `${state.songs.length} song${state.songs.length === 1 ? '' : 's'} on this device`;
    songs.forEach((s, i) => listEl.append(songRow(s, i, selMode && { on: selected.has(s.id), toggle: () => { selected.has(s.id) ? selected.delete(s.id) : selected.add(s.id); fill(); } }, () => shown)));
    listEl.classList.toggle('selecting', selMode);
    updSel();
    if (!state.songs.length) {
      const install = installSteps();
      listEl.append(h('div', { class: 'empty welcome' }, h('h2', null, 'Welcome'),
        h('p', null, 'Your sheet music on stage, with a pedal to turn the pages and no internet needed.'),
        install && h('h3', null, 'Do this first'),
        install && h('p', null, `${install} Then always open it the same way, because the browser and the icon keep separate songs.`),
        h('h3', null, 'Your songs'),
        h('p', null, 'They stay on this device. If you back up to your own Google Drive, a copy is kept there too.'),
        h('p', null, 'Used it on another device? Go to Settings and restore your backup.'),
        h('h3', null, 'Start'),
        h('p', null, 'Tap “+ Add songs” to add them from YouTube, your band’s folder, a chord website or PDFs on this device.')));
    } else if (!songs.length) listEl.append(h('div', { class: 'empty' }, getFilter('library').id === 'all' ? 'No songs match.' : `No songs match. Showing only “${getFilter('library').label}”: tap All to see every song.`));
  };
  fill();
  main.replaceChildren(h('div', { class: 'view' },
    // one button for every way to add songs (v1.70.0); the choices are in addMenu
    h('div', { class: 'view-head lib-head' }, h('h1', null, 'Song library'), count,
      h('button', { class: 'btn primary add-one', onclick: () => addMenu() }, '+ Add songs')),
    selMode ? null : resumeBar(),
    h('p', { class: 'hint simple-only' }, 'Tap a song to play it. To add or change songs, tap Full at the top.'),
    h('p', { class: 'hint lib-view-hint' }, selMode ? 'Tap songs to tick them, then Set artist or Delete selected. Tap Done to finish.' : 'Tap a song to play it. ⋯ changes its name, artist and more.'),
    chips.el,
    sr.el,
    selBar,   // under the search box, just above the list (Muz, v1.50.1)
    alphaIndex(listEl)));
}

const sheetKind = s => (!isVideoSong(s) && (s.chordpro || (s.std && s.std.on)) ? h('span', { class: 'sheet-kind std', title: 'Standard sheet' }, 'Standard') : null);

function songRow(s, i, sel, list) {
  // Tap the name to play the song (practice). ⋯ renames it. In select mode a tap ticks it.
  const name = h('button', { class: 'name-input name-play', 'aria-label': (sel ? 'Select ' : 'Play ') + s.name, onclick: () => sel ? sel.toggle() : play([s.id], s.name) },
    icon('play'), h('span', null, ...nameParts(s)));
  const startRename = () => editSongName(s, render);
  const { strokes, texts, beats } = annCount(s);
  const marks = [strokes && `${strokes} drawing${strokes > 1 ? 's' : ''}`, texts && `${texts} text`, beats && `${beats} beat${beats > 1 ? 's' : ''}`].filter(Boolean).join(' · ');
  const hasB = s.banner && s.banner.text && s.banner.text.trim();
  const preview = h('span', { class: 'note-preview' },
    hasB || marks ? h('span', { class: 'sep' }, '|') : null,
    hasB ? h('span', { class: 'cdot', style: { background: s.banner.color, borderColor: s.banner.color } }) : null,
    hasB ? h('span', { class: 't' }, s.banner.text.replace(/\n/g, ' · ')) : null,
    marks ? h('span', { class: 'chip' }, marks) : null);
  const row = h('div', { class: 'row song-row' + (sel && sel.on ? ' sel' : ''), 'data-letter': letterOf(s.name), onclick: e => { if (!e.target.closest('button, input, a')) sel ? sel.toggle() : play([s.id], s.name); } },
    sel ? h('input', { type: 'checkbox', class: 'sel-box', checked: sel.on, 'aria-label': 'Select ' + s.name, onclick: e => { e.stopPropagation(); sel.toggle(); } }) : h('span', { class: 'num' }, String(i + 1)), name,
    // Video songs (most of the library) show no tag; songs with a sheet get a small grey page mark (Muz, v1.41.0).
    h('span', { class: 'song-details' + (isVideoSong(s) && !hasB && !marks ? ' sd-empty' : '') },
    sheetKind(s),
    isVideoSong(s) ? null : h('span', { class: 'pages-chip sheet-mark', title: 'Has a chord sheet' }, icon('doc'), `${s.pageCount} page${s.pageCount === 1 ? '' : 's'}`),
    isVideoSong(s) ? null : h('span', { class: 'chip key-chip' + (isTransposed(s) ? ' on' : '') + (s.key && s.key.orig ? '' : ' none'), title: 'Key' },
      !(s.key && s.key.orig) ? '' : isTransposed(s) ? `${keyName(s.key.orig)} → ${keyName(targetKey(s))}` : `Key ${keyName(s.key.orig)}`),
    preview),
    // Only a standard sheet is labelled (v1.70.0).
    // Two copies: phone Full mode shows the one inside the details line, everything else the one beside YouTube.
    sheetKind(s),
    ytButton(s, render, list),
    h('button', { class: 'btn edit-song-btn', onclick: () => openSongEditor(s) }, icon('editsong'), editWord(s)),
    h('button', { class: 'btn icon', 'aria-label': 'More for ' + s.name, onclick: () => songMenu(s, startRename) }, icon('more')));
  return row;
}

// inPlay: opened from the Edit Song button in Play (v1.67.0). The editor sits in its own layer above
// Play, and every way out of it goes back to the sheet: { page, done, reopen } come from play.js.
function openSongEditor(s, inPlay = null, back = null) {
  if (isVideoSong(s)) { videoSongEditor(s, inPlay); return; }
  settle();
  if (editor) editor.cleanup();
  if (inPlay) {
    const layer = h('div', { class: 'play-edit' });
    document.body.append(layer);
    const leave = () => { editor = null; layer.remove(); };
    const { done, reopen } = inPlay;
    editor = openEditor(layer, s, { page: inPlay.page, read: inPlay.read, back: inPlay.back, onDone: () => { leave(); done(); },
      onSheet: (what, at) => {
        // the editor stays up (it takes no taps) until the other sheet is ready, so a quick second tap can't land on Play
        if (what === 'standard' || what === 'original') { switchSheet(s, what === 'standard', () => { leave(); reopen(null); }, true); return; }
        leave();
        const again = () => reopen(at);
        if (what === 'make') makeStandard(s, () => reopen(null), inPlay);
        else if (what === 'edit') pasteChords(again, s, null, again, done, { page: at.page });
        else if (what === 'compare') pasteChords(again, s, null, again, done, { compare: true, page: at.page }); } });
    return;
  }
  tabbar.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.view === 'library'));
  view = 'library';
  editor = openEditor(main, s, { page: back ? back.page : 0, back, onDone: () => { editor = null; render(); },
    // The switch: the editor stays up until the other sheet is ready. The rest: it closes, the change is made, then it opens again.
    onSheet: (what, at) => { editor = null;
      if (what === 'standard' || what === 'original') { switchSheet(s, what === 'standard', () => openSongEditor(s), true); return; }
      render();
      const again = () => openSongEditor(s, null, at);
      if (what === 'make') makeStandard(s, () => openSongEditor(s));
      else if (what === 'edit') pasteChords(() => { render(); again(); }, s, null, again, null, { page: at.page });
      else if (what === 'compare') pasteChords(() => { render(); again(); }, s, null, again, null, { compare: true, page: at.page }); } });
}

// A YouTube-only song has a note, not a sheet, so its button says what it does.
const editWord = s => (isVideoSong(s) ? 'Video note' : 'Edit Song');
// A YouTube-only song has no page to draw on: it can have a banner note (shown above the video) and get a PDF later.
function videoSongEditor(s, inPlay = null) {
  const refresh = () => { render(); if (inPlay) inPlay.done(); };
  modal((box, close) => {
    const ta = h('textarea', { class: 'text-input banner-text', placeholder: 'e.g. Capo 2 · practise the solo at 0.75×', rows: 3 });
    ta.value = s.banner.text || '';
    let saved = Promise.resolve(true);
    const put = () => { saved = saveSong(s).then(() => true, () => false); return saved; };
    const done = async () => { if (await saved || await put()) close(); };   // not saved: the window stays open
    ta.addEventListener('input', () => { s.banner.text = ta.value; put(); });
    const sw = () => h('div', { class: 'tool-row' }, ...BANNER_COLORS.map(c => h('button', { class: 'swatch' + (s.banner.color === c ? ' on' : ''), style: { background: c }, 'aria-label': 'Banner colour ' + c,
      onclick: e => { s.banner.color = c; put(); e.currentTarget.parentNode.replaceWith(sw()); } })));
    box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Video note · ' + s.name), h('button', { class: 'btn primary', onclick: done }, 'Done')),
      h('p', { class: 'hint' }, 'This song is a YouTube video only. The note shows above the video in Play.'),
      ta, sw(),
      h('div', { class: 'menu-list' },
        h('button', { class: 'btn', onclick: () => { close(); editLink(s, refresh); } }, 'Change the YouTube link'),
        h('button', { class: 'btn', onclick: async () => { close(); if (await replacePdf(s)) refresh(); } }, icon('doc'), 'Attach a PDF (makes it a normal song)'),
        inPlay ? null : h('button', { class: 'btn', onclick: () => { close(); findSheetFor(s); } }, icon('search'), 'Find its sheet in your band’s folder')));
  }, { onClose: refresh });
}

// iPhone: one "+ Add songs" button opens big tiles for the three ways to add (YouTube, the band's folder, Files: Muz's order of use).
function addMenu() {
  modal((box, close) => {
    const tile = (t, sub, fn) => h('button', { class: 'set-tile add-tile', onclick: () => { close(); fn(); } }, h('b', null, t), h('span', { class: 'st-sub' }, sub));
    box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Add songs'), h('button', { class: 'btn', onclick: close }, 'Close')),
      h('div', { class: 'set-grid add-grid' },
        tile('From YouTube', 'One or many video links, or a playlist', () => addFromYouTube(render)),
        tile('From your band', 'Search your band’s Google Drive folder', () => go('import')),
        tile('Paste chords', 'Copy a song from a chord website, paste it here. Also opens ChordPro files.', () => pasteChords(() => render())),
        tile('PDFs from Files', 'PDFs saved on this device', importFromFiles)));
  });
}

function songMenu(s, rename) {
  modal((box, close) => {
    box.append(h('div', { class: 'modal-head' }, h('h2', null, s.name), h('button', { class: 'btn', onclick: close }, 'Close')),
      h('div', { class: 'menu-list' },
        rename ? h('button', { class: 'btn', onclick: () => { close(); setTimeout(rename, 50); } }, icon('pencil'), 'Song name and artist') : null,
        h('button', { class: 'btn', onclick: () => { close(); play([s.id], s.name); } }, icon('play'), 'Play this song'),
        h('button', { class: 'btn', onclick: () => { close(); openSongEditor(s); } }, icon('editsong'), editWord(s)),
        h('button', { class: 'btn', onclick: () => { close(); editLink(s, render); } }, s.youtube ? 'Change or remove YouTube link' : 'Add YouTube link'),
        s.chordpro ? h('button', { class: 'btn', onclick: () => { close(); pasteChords(() => render(), s); } }, icon('pencil'), 'Edit Words') : null,
        canMakeStandard(s) ? h('button', { class: 'btn', onclick: () => { close(); makeStandard(s); } }, icon('doc'), 'Make standard sheet…') : null,
        isStandard(s) ? h('button', { class: 'btn', onclick: () => { close(); switchSheet(s, false); } }, icon('doc'), 'Switch back to the original sheet') : null,
        canUseStandard(s) ? h('button', { class: 'btn', onclick: () => { close(); switchSheet(s, true); } }, icon('doc'), 'Use the standard sheet') : null,
        isVideoSong(s) ? null : h('button', { class: 'btn', onclick: async () => { close(); await exportOne(s); } }, icon('doc'), 'Save PDF with my notes'),
        isVideoSong(s) ? h('button', { class: 'btn', onclick: () => { close(); findSheetFor(s); } }, icon('search'), 'Find its sheet in your band’s folder') : null,
        h('button', { class: 'btn', onclick: async () => { close(); await replacePdf(s); } }, isVideoSong(s) ? 'Attach a PDF (makes it a normal song)' : 'Replace PDF…'),
        h('button', { class: 'btn danger', onclick: async () => {
          close();
          if (!await confirmBox('Delete this song?', `“${s.name}” and its notes will be removed from this device and from every set.`, 'Delete song', true)) return;
          await deleteSong(s.id); render(); toast('Song deleted');
        } }, icon('bin'), 'Delete song')));
  });
}

// "Make standard sheet" (v1.45.0): read the chords and words from the song's PDF and show them
// in the Paste chords window to check, then use the standard sheet. The original is kept.
async function makeStandard(s, after, inPlay = null) {
  try {
    toast('Reading the song…');
    const notes = [];
    const text = await pdfToChordText(s, notes);
    if (!text.trim()) { toast('No words or chords could be read from this PDF (it may be a scan or a picture).'); if (inPlay) inPlay.done(); return; }
    pasteChords(() => { render(); after && after(); }, null, { song: s, text, notes, onCancel: inPlay ? inPlay.reopen : () => openSongEditor(s) }, null, inPlay && inPlay.done);
  } catch (e) { toast('Could not read the PDF: ' + e.message); if (inPlay) inPlay.done(); }
}
async function switchSheet(s, std, after, inEditor = false) {
  try {
    if (std) await useStandard(s); else await useOriginal(s);
    toast(inEditor ? `This song now plays the ${std ? 'standard' : 'original'} sheet` : std ? 'Showing the standard sheet' : 'Showing the original sheet. The standard sheet is kept: ⋯ › Use the standard sheet.');
  } catch (e) { toast(e.message); }
  render(); after && after();
}

async function exportOne(s) {
  try {
    toast('Making PDF…');
    const bytes = await noReload(() => exportAnnotatedPdf(s));
    await saveFile(`${s.name}.pdf`, bytes, 'application/pdf');
  } catch (e) { toast('Could not make the PDF: ' + e.message); }
}

// What Replace PDF takes away on a song with a standard sheet, in words (v1.69.0).
function replaceLoses(s) {
  const drawn = a => { const { strokes, texts, beats } = annCount({ ann: a || {} }); return [strokes && `${strokes} drawing${strokes === 1 ? '' : 's'}`, texts && `${texts} text box${texts === 1 ? '' : 'es'}`, beats && `${beats} beat${beats === 1 ? '' : 's'}`].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1'); };
  const out = [];
  if (isStandard(s)) {
    out.push('The original PDF kept with this song');
    const d = drawn(s.std.orig && s.std.orig.ann); if (d) out.push(`Your notes on the original: ${d}`);
  }
  if (s.chordpro || (s.std && s.std.cp)) out.push('The standard sheet and its chord text, with any corrections you made');
  if (canUseStandard(s)) { const d = drawn(s.std.annStd); if (d) out.push(`Your notes on the standard sheet: ${d}`); }
  return out;
}
const askReplace = (s, lost) => new Promise(res => modal((box, close) => {
  const answer = v => { res(v); close(); };
  box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Replace the PDF?')),
    h('p', null, `A new PDF for “${s.name}” deletes these for good:`),
    h('ul', { class: 'lose-list' }, ...lost.map(t => h('li', null, t))),
    h('p', { class: 'hint' }, 'The name, artist, banner, YouTube link and sets stay. To keep a copy of the rest, Cancel and back up first.'),
    h('div', { class: 'ask-orig-btns' }, h('button', { class: 'btn', onclick: () => answer(false) }, 'Cancel'),
      h('button', { class: 'btn danger', onclick: () => answer(true) }, 'Choose the new PDF…')));
}, { onClose: () => res(false) }));

async function replacePdf(s) {
  const lost = replaceLoses(s);
  if (lost.length && !await askReplace(s, lost)) return;
  const [file] = await pickFiles('application/pdf,.pdf', false);
  if (!file) return;
  try {
    const was = isVideoSong(s);
    await noReload(async () => putPdf(s, await file.arrayBuffer()));
    render(); toast(was ? 'PDF attached: it is now a normal song (the YouTube link stays)' : 'PDF replaced');
    return true;
  } catch (e) { toast('Could not read that PDF: ' + e.message); }
}
// Give a song this PDF; name, artist, banner, YouTube link and sets stay.
async function putPdf(s, buf, more = {}) {
  const { inspectPdf } = await import('./pdfrender.js');
  const info = await inspectPdf(buf);
  const next = { ...s, ...more, pageCount: info.pageCount, pageSizes: info.pageSizes, key: s.key ? { ...s.key, to: null } : s.key, updatedAt: Date.now() };
  const gone = ['chordMap', 'std', 'chordpro'];   // a new PDF: any standard sheet and kept original go
  for (const k of gone) delete next[k];
  await db.batch([['pdfs', { id: s.id, data: buf }], ['pdfs', null, ORIG(s.id)], ['songs', next]]);
  forgetDoc(s.id);
  for (const k of gone) delete s[k];
  Object.assign(s, next);
}

async function importFromFiles() {
  const files = await pickFiles('application/pdf,.pdf', true);
  if (files.length) await noReload(() => addFiles(files));
}
async function addFiles(files) {
  let ok = 0;
  for (const f of files) {
    try {
      toast(`Adding ${f.name}…`);
      await addSongFromPdf(f.name, await f.arrayBuffer(), { type: 'file', name: f.name });
      ok++;
    } catch (e) { toast(`Couldn't read ${f.name}: ${e.message}`); }
  }
  if (ok) toast(`Added ${ok} song${ok > 1 ? 's' : ''}`);
  findKeys();
  askPersist();
  render();
}

async function askPersist() {
  try { if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch {}
}

// ---------------- Run Sheet ----------------
function editRunSheet() {
  if (!state.runsheet || isPlaying()) return;
  closeRunSheet();
  if (editor) editor.cleanup();
  editor = openEditor(main, state.runsheet, { noBanner: true, onDone: () => { editor = null; render(); openRunSheet(); } });
}

async function useRunSheet(name, buf, source) {
  const old = state.runsheet;
  if (old) {
    const { strokes, texts, beats } = annCount(old);
    if ((strokes || texts || beats) && !await confirmBox('Replace the Run Sheet?', `The new file replaces “${old.name}” and the writing on it. Back up first if you want to keep it.`, 'Replace', true)) return false;
  }
  await setRunSheet(name, buf, source);
  askPersist();
  openRunSheet();
  refreshRunSheet();
  toast('Run Sheet ready');
  return true;
}

function chooseRunSheet() {
  if (isPlaying()) return;
  const rs = state.runsheet;
  modal((box, close) => {
    box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Run Sheet file'), h('button', { class: 'btn', onclick: close }, 'Close')),
      h('p', { class: 'hint' }, rs ? `Now showing: ${rs.name}. Choosing a new file replaces it.` : 'Pick the Run Sheet from the Play Lists folder in your band’s folder. It is converted to PDF like the songs. Your band’s folder is only read, never changed.'));
    const band = h('div', { class: 'card' });
    box.append(band);
    if (bandReady(band, 'runsheet', () => { close(); chooseRunSheet(); })) {
      const input = h('input', { type: 'search', placeholder: 'Or search all of your band’s folder', value: '', 'aria-label': 'Search your band’s folder' });
      const status = h('p', { class: 'hint' });
      const results = h('div', { class: 'list', style: { maxHeight: '40vh' } });
      let t = null, busy = false;
      const run = async () => {
        status.className = 'hint'; status.textContent = 'Searching…';
        try {
          // Empty search box: list the "Play Lists" folder. Typing searches the band's whole folder.
          let found, where = '';
          const term = input.value.trim();
          const pl = term ? null : await drive.listPlaylists();
          if (pl) { found = pl.files; where = ` in the ${pl.folder} folder`; }
          else found = await drive.searchBand(term);
          status.textContent = `${found.length} file${found.length === 1 ? '' : 's'}${where}`;
          results.replaceChildren(...found.map(f => {
            const btn = h('button', { class: 'btn primary small', onclick: async () => {
              if (busy) return; busy = true;
              try {
                const pdf = await drive.convertToPdf(f, step => { status.textContent = step; });
                status.textContent = 'Saving to this device…';
                if (await useRunSheet(f.name, pdf, { type: 'drive', driveId: f.id, name: f.name })) close();
                else status.textContent = '';
              } catch (e) {
                if (e instanceof drive.NeedSignIn) { close(); toast(e.message, { label: 'Connect', fn: () => drive.signIn('runsheet') }); }
                else { status.className = 'status-err'; status.textContent = 'Error: ' + e.message; }
              } finally { busy = false; }
            } }, 'Use as Run Sheet');
            return h('div', { class: 'row' }, icon('doc'), h('span', { style: { flex: 1, fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } }, f.name), btn);
          }));
          if (!found.length) results.append(h('div', { class: 'empty' }, 'No files found. Try another word.'));
        } catch (e) { handleDriveError(e, status, 'runsheet'); }
      };
      input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 450); });
      input.addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(t); run(); } });
      band.append(h('h3', { style: { margin: 0 } }, `Pick from “${drive.bandFolder().name}”`), h('label', { class: 'search' }, icon('search'), input), status, results);
      run();
    }
    const more = h('div', { class: 'menu-list' },
      h('button', { class: 'btn', onclick: async () => {
        const [file] = await pickFiles('application/pdf,.pdf', false);
        if (!file) return;
        try { if (await useRunSheet(file.name, await file.arrayBuffer(), { type: 'file', name: file.name })) close(); }
        catch (e) { toast('Could not read that PDF: ' + e.message); }
      } }, icon('doc'), 'Use a PDF from Files instead'));
    if (rs) more.append(
      h('button', { class: 'btn', onclick: async () => { close(); await exportOne(rs); } }, icon('doc'), 'Save Run Sheet PDF with writing'),
      h('button', { class: 'btn danger', onclick: async () => {
        close();
        if (!await confirmBox('Remove the Run Sheet?', `“${rs.name}” and the writing on it will be removed from this device.`, 'Remove', true)) return;
        await removeRunSheet(); refreshRunSheet(); toast('Run Sheet removed');
      } }, icon('bin'), 'Remove Run Sheet'));
    box.append(more);
  });
}

// ---------------- Import (YouTube, the band's folder, then Files: Muz's order of use) ----------------
let bandResults = null;
let bandTerm = '';
let sheetFor = null;   // the video song a sheet is being looked for, if any (v1.70.0)
// The video-only song a band file belongs to: the one asked for, or one with the same name.
const plainName = t => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const videoFor = base => (sheetFor && isVideoSong(sheetFor) && state.songs.includes(sheetFor) ? sheetFor : state.songs.find(s => isVideoSong(s) && plainName(s.name) === plainName(base)));
function findSheetFor(s) { sheetFor = s; bandTerm = s.name; bandResults = null; go('import'); }
const convertStatus = new Map(); // driveId -> text

// True once the band's folder can be searched. Until then, the card shows the next step.
function bandReady(card, pending, refresh) {
  const step = (text, label, fn) => { card.append(h('p', null, text), h('div', null, h('button', { class: 'btn primary', onclick: fn }, label))); return false; };
  if (!drive.isSignedIn()) return step('Connect Google Drive to search your band’s folder. You will be sent to Google and brought back here.', 'Connect Google Drive', () => drive.signIn(pending));
  if (!drive.bandFolder()) return step('Choose the Google Drive folder your band keeps its songs in. You do this once on each device. Songs already here stay as they are.', 'Choose your band’s folder', () => chooseBandFolder(refresh));
  return true;
}

// Pick the band's folder from the folders this Google account can see.
function chooseBandFolder(onDone) {
  modal((box, close) => {
    const input = h('input', { type: 'search', placeholder: 'Folder name', 'aria-label': 'Search your Google Drive folders' });
    const status = h('p', { class: 'hint' }), grid = h('div', { class: 'set-grid bkf-grid' });
    const cur = drive.bandFolder();
    let t = null, latest = 0;
    const run = async () => {
      const mine = ++latest;
      status.className = 'hint'; status.textContent = 'Searching…';
      try {
        const found = await drive.listFolders(input.value);
        if (mine !== latest) return;   // a newer search is on its way
        status.textContent = !found.length ? 'No folders found. Try another word.' : found.length > 100 ? `Showing 100 of ${found.length} folders. Type part of the name to find yours.` : 'Tap your band’s folder.';
        grid.replaceChildren(...found.slice(0, 100).map(f => h('button', { class: 'set-tile' + (cur && cur.id === f.id ? ' on' : ''),
          onclick: () => { drive.setBandFolder(f); bandResults = null; close(); onDone(); } }, h('b', null, f.name))));
      } catch (e) { handleDriveError(e, status, 'settings'); }
    };
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 450); });
    box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Your band’s folder'), h('button', { class: 'btn', onclick: close }, 'Close')),
      h('p', { class: 'hint' }, 'Its songs and Play Lists are only read, never changed.'),
      h('label', { class: 'search' }, icon('search'), input), status, grid);
    run();
  });
}

function renderImport() {
  const v = h('div', { class: 'view' }, h('div', { class: 'view-head' }, h('h1', null, sheetFor ? `Find a sheet for “${sheetFor.name}”` : 'Add from your band'), h('button', { class: 'btn', onclick: () => go('library') }, '‹ Library')));
  const folder = drive.bandFolder();
  const band = h('div', { class: 'card' }, h('div', { class: 'view-head' }, h('h2', null, `From ${folder ? `“${folder.name}”` : 'your band’s folder'} (Google Drive)`),
    h('span', { class: 'badge-ro' }, icon('lock'), 'Read-only: nothing in your band’s folder is ever changed')));
  v.append(band);

  if (bandReady(band, 'import', render)) {
    band.append(h('div', { class: 'steps' },
      h('div', null, h('b', null, '1 '), 'Copy the .docx into a temp file in your own Drive'),
      h('div', null, h('b', null, '2 '), 'Google converts it to PDF'),
      h('div', null, h('b', null, '3 '), 'Temp copy deleted'),
      h('div', null, h('b', null, '4 '), 'PDF saved on this device, works offline')));
    const input = h('input', { type: 'search', placeholder: 'Search your band’s folder by song name', value: bandTerm, 'aria-label': 'Search your band’s folder' });
    const results = h('div', { class: 'list', style: { maxHeight: '60vh' } });
    const status = h('p', { class: 'hint' });
    let t = null;
    const run = async () => {
      bandTerm = input.value;
      status.textContent = 'Searching…';
      try { bandResults = await drive.searchBand(bandTerm); status.textContent = `${bandResults.length} file${bandResults.length === 1 ? '' : 's'}`; fillResults(); }
      catch (e) { handleDriveError(e, status, 'import'); }
    };
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 450); });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(t); run(); } });
    const fillResults = () => {
      results.replaceChildren();
      for (const f of bandResults || []) {
        const base = f.name.replace(/\.(docx?|pdf)$/i, '').toLowerCase();
        const inLib = state.songs.some(s => !isVideoSong(s) && ((s.source && s.source.driveId === f.id) || s.name.toLowerCase() === base));
        const vid = videoFor(base);
        const st = convertStatus.get(f.id);
        let right;
        if (st && st !== 'done') right = h('span', { class: st.startsWith('Error') ? 'status-err' : 'status-busy' }, st);
        else if (vid && st !== 'done' && (sheetFor === vid || !inLib)) right = h('button', { class: 'btn primary small', onclick: () => convertOne(f, fillResults, vid) }, 'Add this sheet to your video song');
        else if (inLib || st === 'done') right = h('span', { class: 'status-ok' }, 'In library');
        else right = h('button', { class: 'btn primary small', onclick: () => convertOne(f, fillResults) }, 'Convert and add');
        results.append(h('div', { class: 'row' }, icon('doc'), h('span', { style: { flex: 1, fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } }, f.name),
          h('span', { class: 'sub' }, f.modifiedTime ? 'Modified ' + new Date(f.modifiedTime).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }) : ''), right));
      }
      if (bandResults && !bandResults.length) results.append(h('div', { class: 'empty' }, 'No files found.'));
    };
    band.append(h('label', { class: 'search' }, icon('search'), input), status, results);
    if (bandResults) fillResults(); else run();
  }
  main.replaceChildren(v);
}

// onto: a video-only song that gets the sheet, instead of a new song. The band's file is only read either way.
async function convertOne(f, refresh, onto = null) {
  const set = s => { convertStatus.set(f.id, s); if (view === 'import') refresh(); };
  try {
    await noReload(async () => {
      const pdf = await drive.convertToPdf(f, step => set(step));
      set('Saving to this device…');
      const source = { type: 'drive', driveId: f.id, name: f.name };
      if (onto) { await putPdf(onto, pdf, { source }); if (sheetFor === onto) sheetFor = null; }
      else await addSongFromPdf(f.name, pdf, source);
    });
    set('done');
    findKeys();
    toast(onto ? `“${onto.name}” now has its sheet. The video stays with it.` : `Added ${f.name.replace(/\.(docx?|pdf)$/i, '')}`);
    askPersist();
  } catch (e) {
    if (e instanceof drive.NeedSignIn) { convertStatus.delete(f.id); toast(e.message, { label: 'Connect', fn: () => drive.signIn('import') }); refresh(); return; }
    set('Error: ' + e.message);
  }
}

function handleDriveError(e, statusEl, pending) {
  if (e instanceof drive.NeedSignIn) {
    statusEl.textContent = e.message;
    toast(e.message, { label: 'Connect', fn: () => drive.signIn(pending) });
  } else {
    statusEl.className = 'status-err';
    statusEl.textContent = e.message;
  }
}

// ---------------- Backup ----------------
// A short fingerprint of everything that shows in a song's PDF with notes. Only what is drawn counts
// (v1.54.0: it used to include the save time, so just opening Make standard or Edit Song and
// cancelling made the PDF upload again, Muz).
const hash = str => { let h1 = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h1 ^= str.charCodeAt(i); h1 = Math.imul(h1, 16777619); } return (h1 >>> 0).toString(36) + '.' + str.length.toString(36); };
function pdfSig(s) {
  const cp = s.chordpro ? { text: s.chordpro.text, opts: s.chordpro.opts, date: s.chordpro.date } : null;
  return '2.' + hash(JSON.stringify({ n: s.name, b: s.banner, a: s.ann, k: s.key, m: s.chordMap, p: s.pageCount, z: s.pageSizes, std: s.std ? !!s.std.on : null, cp, bl: hasNotes(s) && (s.banner && (s.banner.text || '').trim()) ? 1 : undefined,
    un: annCount(s).strokes ? 1 : undefined }));   // sent once more: bl = songs with a banner (its place changed in v1.73.0), un = songs with drawings (under the words from v1.79.0)
}
// the fingerprint as backups before v1.54.0 made it, so songs backed up then are not sent again
function oldPdfSig(s) {
  return hash(JSON.stringify(s, (k, v) => (/^(yt|youtube|played|lastPlayed|uses|plays)/i.test(k) ? undefined : v)));
}

const driveFull = e => /quota|storage.*(full|exceeded)/i.test(e.message || '');
async function backupNow(fileName) {
  if (!drive.isConfigured()) {
    toast('Drive backup needs the one-time Google setup. For now you can save a backup file to this iPad.', { label: 'Settings', fn: () => go('settings') });
    return;
  }
  if (!await okIfEmpty('An empty backup would become the newest one in your Drive, and other devices would offer to get it.')) return;
  if (!drive.isSignedIn()) { drive.signIn('backup'); return; }
  // The window shows from the first moment, and only its Stop button (which asks) ends the backup. The look
  // for newer data takes a few seconds: with nothing on the screen, a tap in that gap stopped the backup (Muz, v1.91.5).
  const stop = new AbortController(), win = backupWindow(() => stop.abort());
  // keep the screen awake, and notice if the app is sent to the background part way through
  let lock = null, wentAway = false, away = false;   // away: left the screen during this try
  const onVis = () => { if (document.visibilityState === 'hidden') wentAway = away = true; };
  document.addEventListener('visibilitychange', onVis);
  const tidy = () => { win.close(); document.removeEventListener('visibilitychange', onVis); try { lock && lock.release(); } catch {} };
  drive.backupToDrive.lastFile = null;
  try { await noReload(() => drive.stoppable(stop.signal, runAndRetry)); }
  catch (e) {
    tidy();
    const file = drive.backupToDrive.lastFile;   // set once the data itself is safe in Drive
    if (file) { markBackedUp(); setBase(file.id, file.at); hideSync(); }
    if (stop.signal.aborted) toast(file ? 'Backup stopped. Your songs, notes and sets are backed up, but not all the song PDFs.' : 'Backup stopped before it finished.', { label: 'Back up again', ms: 15000, fn: () => startBackup() });
    else if (e.noSpace) toast(e.message, { label: 'OK', ms: 30000, fn: () => {} });
    else if (driveFull(e)) toast('Google Drive is full, so the backup could not be saved. Free up space in Google Drive, then try again.', { label: 'OK', ms: 30000, fn: () => {} });
    else if (file) toast(`Songs, notes and sets are backed up. The song PDFs ${e.pdfsTotal ? `stopped at ${e.pdfsDone} of ${e.pdfsTotal}` : 'were not finished'}${wentAway ? ' because the app left the screen' : ''}.`, { label: 'Back up again', ms: 15000, fn: () => startBackup() });
    else if (e instanceof drive.NeedSignIn) toast(e.message, { label: 'Connect', fn: () => drive.signIn('backup') });
    else if (wentAway) toast('Backup stopped because the app left the screen. Keep it open with the screen on, then try again.', { label: 'Back up now', ms: 15000, fn: () => startBackup() });
    else toast('Backup failed: ' + e.message, { label: 'Try again', ms: 15000, fn: () => startBackup() });
  }

  // iPadOS cuts the internet off when the app leaves the screen. When it is back, try again by itself (Muz, v1.91.6):
  // three tries each time you come back. Any other failure is reported straight away.
  async function runAndRetry() {
    for (let tries = 0; ;) {
      away = document.visibilityState === 'hidden';
      try { return await run(); }
      catch (e) {
        if (away) tries = 0; else if (!tries) throw e;
        if (stop.signal.aborted || e.noSpace || driveFull(e) || e instanceof drive.NeedSignIn || ++tries > 3) throw e;
        if (!await backOnScreen(tries * 1000)) throw e;
      }
    }
  }
  // Waits for the app to be on the screen with internet, then a moment more. false = no internet for a minute.
  async function backOnScreen(pause) {
    const wait = async ms => { await new Promise(res => setTimeout(res, ms)); stop.signal.throwIfAborted(); };
    win.show('The backup was interrupted. Trying again…');
    while (document.visibilityState === 'hidden') await wait(250);
    for (let ms = 0; !navigator.onLine; ms += 250) {
      if (ms >= 60000) return false;
      win.show('Waiting for the internet…');
      if (ms % 5000 === 0 && await drive.canReach()) break;   // the device can wrongly say it is offline
      await wait(250);
    }
    await wait(pause);
    return true;
  }
  async function run() {
    const saved = drive.backupToDrive.lastFile;   // an earlier try got the data there: only the song PDFs are left
    try { if (navigator.wakeLock) lock = await navigator.wakeLock.request('screen'); } catch {}
    // Another device backed up newer data: backing up now would make this device's (older) data the newest.
    let nw = null;
    if (!saved) try { nw = newerElsewhere(await drive.listDriveBackups(), { ignoreSkip: true }); }
    catch (e) { if (e instanceof drive.NeedSignIn) { tidy(); drive.signIn('backup'); return; } }
    stop.signal.throwIfAborted();
    if (nw) {
      win.hide(true);
      if (!await confirmBox(`Newer data from ${nw.from}`, `${nw.from} backed up newer data (${whenText(nw.at)}) than this ${deviceName()} has. If you back up now, this ${deviceName()}’s data becomes the newest backup and ${nw.from}’s changes are not on this ${deviceName()}. To get them first, tap Cancel, then “Get it” on the blue bar.`, `Back up this ${deviceName()} anyway`, true, 'Cancel', true)) { tidy(); showSync(nw); return; }
      win.hide(false);
    }
    win.show('Getting your songs ready…');
    const json = saved ? '' : await makeBackup();
    // Song PDFs are only made for songs that changed since the last backup (see drive.backupToDrive).
    const edited = [];
    for (const s of state.songs.filter(x => !isVideoSong(x)))
      edited.push({ name: s.name, sig: pdfSig(s), oldSig: oldPdfSig(s), notes: hasNotes(s), make: () => exportAnnotatedPdf(s) });
    for (const g of state.gigs) {
      const rs = g.runsheetId && state.runsheets.get(g.runsheetId);
      if (rs) edited.push({ name: `Run Sheet - ${gigLabel(g).replace(' · ', ' ')}`, sig: pdfSig(rs), oldSig: oldPdfSig(rs), notes: hasNotes(rs), make: () => exportAnnotatedPdf(rs) });
    }
    stop.signal.throwIfAborted();
    const where = await drive.backupToDrive(json, edited, win.show, fileName, saved);
    tidy();
    markBackedUp();
    if (drive.backupToDrive.lastFile) setBase(drive.backupToDrive.lastFile.id, drive.backupToDrive.lastFile.at);
    hideSync();
    const mk = drive.backupToDrive.lastMade || 0, nt = drive.backupToDrive.lastNoted || 0;
    toast(`Backed up ${state.songs.length} songs and ${state.gigs.length} gig${state.gigs.length === 1 ? '' : 's'} to ${where}. ${mk ? `${mk} song PDF${mk === 1 ? '' : 's'} updated (${nt} with notes)` : 'No song PDFs needed updating'}.`);
  }
}
// The window while a backup runs. A tap outside it does nothing; Stop asks first.
// The bar slides until there is a real amount to show.
function backupWindow(onStop) {
  const label = h('p', { class: 'hint', role: 'status' }, 'Checking your Google Drive…');
  const prog = h('div', { class: 'progress waiting' }, h('div'));
  let el, question = null;
  const ask = () => modal((box, close) => { question = close;
    box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Stop the backup?')),
      h('p', { class: 'hint' }, 'It has not finished yet.'),
      h('div', { class: 'bk-stop' }, h('button', { class: 'btn danger', onclick: () => { close(); onStop(); } }, 'Stop backup'),
        h('button', { class: 'btn primary', onclick: close }, 'Keep backing up'))); });
  const closeWin = modal(box => { el = box;
    box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Backing up to your Drive'), h('button', { class: 'btn', onclick: ask }, 'Stop')),
      h('p', { class: 'bk-warn' }, '⚠ Keep this app open and the screen on until it says “Backed up”. Switching apps or locking the screen interrupts the backup. It tries again when you come back.'),
      label, prog); }, { mayClose: () => false });
  const shut = () => { if (question) question(); };
  return {
    show(msg, frac = 0) { label.textContent = msg; prog.classList.toggle('waiting', !frac); prog.firstChild.style.width = frac ? Math.round(frac * 100) + '%' : ''; },
    hide(on) { shut(); el.parentElement.style.display = on ? 'none' : ''; },
    close() { shut(); closeWin(); },
  };
}

async function restoreFromDrive() {
  try {
    const files = await drive.listDriveBackups();
    if (!files.length) { toast('No backups found in your Drive yet'); return; }
    modal((box, close) => {
      box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Restore from my Drive'), h('button', { class: 'btn', onclick: close }, 'Cancel')),
        h('p', { class: 'hint' }, 'Restoring replaces everything on this device with the backup.'));
      const list = h('div', { class: 'list' });
      for (const f of files.slice(0, 15)) {
        list.append(h('button', { class: 'pick-row', onclick: async () => {
          close();
          if (!await confirmBox('Replace everything?', `Songs, notes and sets on this device will be replaced by “${f.name}”.` + restoreWarning(f), 'Restore', true)) return;
          try { await noReload(async () => { toast('Restoring…'); const r = await restoreBackup(await drive.downloadDriveBackup(f.id)); setBase(f.id, f.createdTime); await afterRestore(r); hideSync(); }); }
          catch (e) { toast('Restore failed: ' + e.message); }
        } }, h('b', null, f.name), h('span', { class: 'muted' }, ' · ' + f.folder + (f.createdTime ? ' · ' + whenText(Date.parse(f.createdTime)) : ''))));
      }
      box.append(list);
    });
  } catch (e) {
    if (e instanceof drive.NeedSignIn) drive.signIn('restore');
    else toast('Could not list backups: ' + e.message);
  }
}

// Ask for a file name (shown first, can be changed). Resolves to the name without .json, or null.
function askFileName(title, value) {
  return new Promise(res => modal((box, close) => {
    const input = h('input', { type: 'text', class: 'bk-name', value, maxlength: 100, enterkeyhint: 'done', 'aria-label': 'File name',
      onkeydown: e => { if (e.key === 'Enter') ok(); } });
    const ok = () => { const n = input.value.replace(/\.json$/i, '').replace(/[\\/:*?"<>|]/g, '-').trim(); res(n || value); close(); };
    box.append(actionHead(title, () => { res(null); close(); }, h('button', { class: 'btn primary', onclick: ok }, 'Save')),
      h('label', { class: 'bk-name-row' }, h('span', null, 'File name'), h('span', { class: 'bk-name-box' }, input, h('span', { class: 'muted' }, '.json'))));
  }, { onClose: () => res(null) }));
}

// An empty app must never quietly become the newest backup (v1.69.0). true = go ahead.
async function okIfEmpty(where) {
  if (state.songs.length) return true;
  return confirmBox('There are no songs to back up', `This ${deviceName()} has 0 songs. ${where} If you expected to see your songs here, tap Cancel and don’t back up. Restore an older backup instead: Settings › Backup.`, 'Back up 0 songs anyway', true);
}

// Choose which folder Drive backups go to. All are new folders the app makes inside
// My Drive › Muz Page Turner, so the app never writes anywhere else.
async function chooseBackupFolder() {
  let folders;
  try { toast('Reading your backup folders…'); folders = await drive.listBackupFolders(); }
  catch (e) {
    if (e instanceof drive.NeedSignIn) toast(e.message, { label: 'Connect', fn: () => drive.signIn('bkfolder') });
    else toast('Could not read your folders: ' + e.message);
    return;
  }
  const cur = drive.chosenBackupFolder();
  const curF = folders.find(f => cur ? f.id === cur.id : f.isDefault) || folders[0];
  modal((box, close) => {
    const grid = h('div', { class: 'set-grid bkf-grid' });
    const tile = f => h('button', { class: 'set-tile' + (f === curF ? ' on' : ''), 'aria-pressed': String(f === curF), onclick: () => pick(f) },
      h('b', null, f.name), h('span', { class: 'st-sub' }, `${f.count} backup${f.count === 1 ? '' : 's'}${f.isDefault ? ' · default' : ''}${f === curF ? ' · in use' : ''}`));
    const input = h('input', { type: 'text', placeholder: 'New folder name, e.g. Gigs 2027', maxlength: 60, enterkeyhint: 'done',
      onkeydown: e => { if (e.key === 'Enter') make(); } });
    const newRow = h('div', { class: 'bkf-new', hidden: true }, input,
      h('button', { class: 'btn primary', onclick: () => make() }, 'Create'));
    const newTile = h('button', { class: 'set-tile new', onclick: () => { newRow.hidden = false; newTile.hidden = true; input.focus(); } }, h('b', null, '+ New folder'));
    grid.append(...folders.map(tile), newTile);
    async function make() {
      try { const f = await drive.createBackupFolder(input.value); close(); await pick(f, true); }
      catch (e) { if (e instanceof drive.NeedSignIn) { close(); drive.signIn('bkfolder'); } else toast(e.message); }
    }
    async function pick(f, made) {
      if (f === curF) { close(); return; }
      close();
      let move = false;
      if (curF && curF.count) {
        move = await new Promise(res => modal((b, c) => {
          b.append(h('div', { class: 'modal-head' }, h('h2', null, `Use “${f.name}” for backups`)),
            h('p', { class: 'hint' }, `“${curF.name}” has ${curF.count} backup${curF.count === 1 ? '' : 's'}. Restore can still find them either way.`),
            h('div', { class: 'set-grid bkf-grid' },
              h('button', { class: 'set-tile', onclick: () => { res(true); c(); } }, h('b', null, 'Move my backups there'), h('span', { class: 'st-sub' }, `${curF.count} file${curF.count === 1 ? '' : 's'} move to “${f.name}”`)),
              h('button', { class: 'set-tile', onclick: () => { res(false); c(); } }, h('b', null, 'Leave them where they are'), h('span', { class: 'st-sub' }, `New backups go to “${f.name}”`))),
            h('div', { style: { display: 'flex', justifyContent: 'flex-end' } }, h('button', { class: 'btn', onclick: () => { res(null); c(); } }, 'Cancel')));
        }, { onClose: () => res(null) }));
        if (move === null) return;
      }
      try {
        if (move) { toast('Moving backups…'); await drive.moveBackups(curF.id, f.id); }
        drive.setBackupFolder(f);
        toast(`Backups now go to “${f.name}”${move ? '. Old backups moved there.' : ''}`);
        if (view === 'settings') go('settings');
      } catch (e) {
        if (e instanceof drive.NeedSignIn) toast(e.message, { label: 'Connect', fn: () => drive.signIn('bkfolder') });
        else toast('Could not change folder: ' + e.message);
      }
    }
    box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Backup folder'), h('button', { class: 'btn', onclick: close }, 'Close')),
      h('p', { class: 'hint' }, `Tap a folder to send backups there. All of them are in My Drive › Muz Page Turner. Each folder keeps its 10 newest backups.`),
      grid, newRow);
  });
}


// ---------- backup sync between devices (v1.46.0) ----------
// On opening (online and connected to Google) look for a newer backup made on another device and offer it.
// Never restores by itself, never merges.
function restoreWarning(f) {
  const bl = backupLevel(state.songs.length), base = getBase();
  let w = '';
  const n = bl.items + bl.pdfs;
  if (!state.songs.length) {}   // a new device with nothing on it: nothing to lose
  else if (n) w += ` ⚠ This ${deviceName()} has ${n} change${n === 1 ? ' that is' : 's that are'} not backed up; ${n === 1 ? 'it' : 'they'} will be lost. To keep ${n === 1 ? 'it' : 'them'}, Cancel and back up this ${deviceName()} first.`;
  else if (!bl.last && state.songs.length) w += ` ⚠ This ${deviceName()} has never been backed up; its songs and notes will be lost.`;
  if (base && f.createdTime && Date.parse(f.createdTime) < base.at - 60000) w += ' ⚠ This backup is OLDER than the data on this device now.';
  return w;
}
// While the app is updating the bar waits, so it (and its “Get it” window) can't get in the way of the
// update. It shows straight after: on the new version, or on this one if there was nothing to update.
let syncEl = null, syncShown = null, syncHeld = null, syncCheckedAt = 0, syncBusy = false;
const updateSteps = new Set();   // 'launch' and 'tap': update checks still running
function holdSync(step) {
  updateSteps.add(step);
  if (syncEl) { const nw = syncShown; hideSync(); syncHeld = nw; }
}
function releaseSync(step) {
  updateSteps.delete(step);
  if (!updateSteps.size && syncHeld) showSync(syncHeld);
}
function hideSync() { syncHeld = syncShown = null; if (syncEl) { syncEl.remove(); syncEl = null; } backupBtn.classList.remove('bk-newer'); showBackupState(); }
function showSync(nw) {
  hideSync();
  if (updateSteps.size) { syncHeld = nw; return; }
  syncShown = nw;
  backupBtn.classList.add('bk-newer');
  backupBtn.title = `Newer data from ${nw.from} (${whenText(nw.at)}). ` + backupBtn.title;
  syncEl = h('div', { class: 'sync-bar', role: 'status' },
    h('span', { class: 'sync-ic', 'aria-hidden': 'true' }, '⟳'),
    h('span', { class: 'sync-t' }, h('b', null, `Newer data from ${nw.from}`), ` (${whenText(nw.at)}). Get it?`),
    h('button', { class: 'btn primary small', onclick: () => getNewer(nw) }, 'Get it'),
    h('button', { class: 'btn small', onclick: () => { skipSync(nw.file.id); hideSync(); toast('OK. It shows again when there is a newer backup. Restore it any time: Settings › Restore from my Drive.'); } }, 'Not now'));
  document.body.append(syncEl);
}
async function getNewer(nw) {
  if (isPlaying()) { toast('Finish playing first'); return; }
  const f = nw.file;
  if (!await confirmBox(`Get ${nw.from}’s data?`, `Replaces the songs, notes, sets and gigs on this ${deviceName()} with ${nw.from}’s backup from ${whenText(nw.at)} (“${f.name}”).` + restoreWarning(f), 'Get it', true)) return;
  try {
    await noReload(async () => {
      toast('Getting the newer data…');
      const r = await restoreBackup(await drive.downloadDriveBackup(f.id));
      setBase(f.id, f.createdTime);
      hideSync();
      await afterRestore(r);
    });
  } catch (e) {
    if (e instanceof drive.NeedSignIn) toast(e.message, { label: 'Connect', fn: () => drive.signIn('settings') });
    else toast('Could not get it: ' + e.message);
  }
}
// It tries even when the device says it is offline, because that can be wrong: the result decides (v1.92.0).
let syncRetry = null, syncWait = 30000;
const syncAgain = () => { clearTimeout(syncRetry); syncRetry = setTimeout(() => { if (isPlaying() || document.visibilityState === 'hidden') syncAgain(); else checkSync(); }, syncWait); };
async function checkSync(force) {
  if (syncBusy || !drive.isConfigured()) return;
  if (!drive.isSignedIn()) { showBackupState(); return; }
  if (!force && Date.now() - syncCheckedAt < 5 * 60 * 1000) return;
  syncBusy = true; clearTimeout(syncRetry);
  try {
    const tooLong = new Promise((ok, fail) => setTimeout(() => fail(new Error('no answer')), 60000));
    const nw = newerElsewhere(await Promise.race([drive.listDriveBackups(), tooLong]));
    syncSeenAt = syncCheckedAt = Date.now(); syncWait = 30000;
    showBackupState(); if (nw) showSync(nw); else hideSync();
  }
  catch (e) {   // say nothing, but try again: after 30 seconds, then less and less often
    showBackupState();
    if (!(e instanceof drive.NeedSignIn)) { syncAgain(); syncWait = Math.min(syncWait * 2, 300000); }
  }
  finally { syncBusy = false; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !isPlaying()) checkSync(); });
for (const ev of ['online', 'offline']) window.addEventListener(ev, () => { showBackupState(); checkSync(); });

async function afterRestore(r) {
  clearRenderCache();
  await loadAll();
  clearChanges();
  render();
  refreshRunSheet();
  toast(`Restored ${r.songs} songs, ${r.setlists} sets${r.gigs ? ` in ${r.gigs} gig${r.gigs === 1 ? '' : 's'}` : ''}${r.runsheet ? ' and Run Sheets' : ''}`);
}

// ---------------- Settings ----------------
function renderSettings() {
  const v = h('div', { class: 'view' }, h('div', { class: 'view-head' }, h('h1', null, 'Settings')));

  const build = h('span', null, '');
  buildId().then(id => { if (id) build.textContent = ` (build ${id})`; });
  const upBtn = h('button', { class: 'btn primary', onclick: () => checkForUpdate(upBtn) }, 'Check for updates');
  v.append(h('div', { class: 'card' }, h('h2', null, 'App version'),
    h('p', null, `Muz Page Turner version ${APP_VERSION}`, build),
    h('div', null, upBtn),
    h('p', null, 'Updating only replaces the app itself. Your songs, notes and sets stay on this device.')));

  v.append(h('div', { class: 'card' }, h('h2', null, 'BlueTurn pedal'),
    h('p', null, `Next: ${getKeymap().next.map(keyLabel).join(' · ')}. Back: ${getKeymap().back.map(keyLabel).join(' · ')}.`),
    h('div', null, h('button', { class: 'btn primary', onclick: openPedalSetup }, 'Pedal setup and test'))));

  // Backup
  const last = localStorage.getItem('mpt.lastBackup');
  const spaceP = h('p', { class: 'bk-space' }, drive.isSignedIn() ? 'Checking Google Drive space…' : 'Google Drive space shows once you are connected.');
  v.append(h('div', { class: 'card' }, h('h2', null, 'Backup'),
    h('p', null, last ? `Last Google Drive backup: ${new Date(last).toLocaleString('en-AU')}` : 'No Google Drive backup yet.'),
    h('p', { class: 'bk-status bk-' + backupLevel(state.songs.length).level }, backupLevel(state.songs.length).text),
    (() => {   // this device's name goes on its backups, so other devices can say "Newer data from iPhone"
      const inp = h('input', { type: 'text', class: 'text-input dev-name', value: localStorage.getItem('mpt.deviceName') || '', placeholder: guessDeviceName(), maxlength: 30, 'aria-label': 'This device’s name',
        onchange: () => { setDeviceName(inp.value); toast(`This device is “${deviceName()}” on its backups`); } });
      return h('label', { class: 'dev-row' }, h('span', null, 'This device’s name'), inp,
        h('span', { class: 'hint' }, 'Put on each backup. When another iPad or iPhone has backed up newer data, a blue bar offers to get it when the app opens.'));
    })(),
    h('h3', { class: 'bk-h' }, icon('cloud'), 'Google Drive (online, in the cloud)'),
    h('p', null, 'Saved in your Google account, not on this iPad, so they are safe if the iPad is lost and can be restored on any device. They need internet.'),
    h('div', { class: 'bkf-line' }, h('span', null, 'Backups go to: ', h('b', null, drive.backupFolderPath())),
      h('button', { class: 'btn', disabled: !drive.isConfigured(), onclick: chooseBackupFolder }, icon('folder'), 'Choose backup folder…')),
    spaceP,
    h('div', { class: 'view-head' },
      h('button', { class: 'btn primary', disabled: !drive.isConfigured(), onclick: () => startBackup() }, icon('cloud'), 'Back up to my Drive'),
      h('button', { class: 'btn full-only', disabled: !drive.isConfigured(), onclick: restoreFromDrive }, 'Restore from my Drive')),
    h('p', { class: 'hint' }, 'Each Drive backup also saves every sheet song as a PDF, with any notes drawn in. Only songs that changed are sent again. The 10 newest standard-named backups are kept in each folder; older ones go to the Drive bin.'),
    h('h3', { class: 'bk-h' }, icon('ipad'), 'On this device (local file)'),
    h('p', null, 'Saves one backup file on this iPad, not online. In the box that opens, tap “Save to Files” and pick a folder, for example On My iPad › Downloads. The app can’t see which folder you picked, so remember it. If you pick iCloud Drive instead, the file goes to the cloud too.'),
    h('div', { class: 'view-head' },
      h('button', { class: 'btn', onclick: async () => {
        if (!await okIfEmpty('The backup file would be empty.')) return;
        const n = await askFileName('Save backup file to this iPad', 'Muz Page Turner backup ' + drive.localStamp());
        if (!n) return;
        try { toast('Preparing backup file…'); await saveFile(n + '.json', await makeBackup(), 'application/json'); }
        catch (e) { toast('Could not save: ' + e.message); }
      } }, 'Save backup file to this iPad'),
      h('button', { class: 'btn full-only', onclick: async () => {
        const [f] = await pickFiles('application/json,.json', false);
        if (!f) return;
        try {
          const text = await f.text();
          let made = '', nm = 0;   // when the file was made and how many songs it holds; a wrong file is refused by restoreBackup below
          try { const d = JSON.parse(text); made = d.exportedAt || ''; nm = (d.songs || []).filter(s => s && s.kind !== 'runsheet').length; } catch {}
          if (!await confirmBox('Replace everything?', `Songs, notes and sets on this device will be replaced by “${f.name}”${made ? `, saved ${whenText(Date.parse(made))} with ${nm} song${nm === 1 ? '' : 's'}` : ''}.` + restoreWarning({ createdTime: made }), 'Restore', true)) return;
          await noReload(async () => afterRestore(await restoreBackup(text)));
        } catch (e) { toast(e.message); }
      } }, 'Restore from backup file')),
    h('p', { class: 'hint simple-only' }, 'Restore and Delete everything are hidden in Simple, so nobody can wipe your songs by accident. Tap Full at the top to see them.'),
    h('p', { class: 'hint' }, 'A backup holds every song PDF, your notes, sets, gigs, Run Sheets and pedal keys.')));
  if (drive.isSignedIn()) showSpace(spaceP);

  // Send to a friend (v1.43.0): same as the buttons in Setlists
  v.append(h('div', { class: 'card' }, h('h2', null, 'Send sets or gigs to a friend'),
    h('p', null, 'Tick any sets or whole gigs and send them as one file by Mail, Messages or AirDrop, with the PDFs and YouTube links. Your friend imports it in Sets › ⋯. Songs they already have are kept as they are.'),
    h('div', { class: 'view-head' },
      h('button', { class: 'btn primary', onclick: () => sendDialog(null) }, icon('send'), 'Send to a friend…'),
      h('button', { class: 'btn', onclick: () => importDialog(async () => { clearRenderCache(); await loadAll(); render(); }) }, icon('receive'), 'Import a set or gig…'))));

  // Google
  const folder = drive.bandFolder();
  const gStatus = drive.isSignedIn() ? 'Connected' : 'Not connected right now';
  v.append(h('div', { class: 'card' }, h('h2', null, 'Google Drive'),
    h('p', null, `Status: ${gStatus}. Used to search your band’s folder (read-only), convert .docx to PDF, and back up to your own Drive.`),
    h('p', null, 'Your band’s folder: ', folder ? h('b', null, folder.name) : 'not chosen yet'),
    h('div', { class: 'view-head' },
      drive.isSignedIn() ? h('button', { class: 'btn', onclick: () => chooseBandFolder(render) }, folder ? 'Change your band’s folder' : 'Choose your band’s folder') : null,
      !drive.isSignedIn() ? h('button', { class: 'btn primary', onclick: () => drive.signIn('settings') }, 'Connect Google Drive') : null,
      drive.isSignedIn() ? h('button', { class: 'btn', onclick: () => { drive.signOut(); render(); } }, 'Disconnect') : null)));

  // Storage + install
  const storeP = h('p', null, 'Checking storage…');
  (async () => {
    try {
      const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null;
      const persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false;
      storeP.textContent = `${state.songs.length} songs. ${est ? `Using ${(est.usage / 1048576).toFixed(1)} MB.` : ''} ${persisted ? 'Storage is protected.' : ''}`;
    } catch { storeP.textContent = `${state.songs.length} songs.`; }
  })();
  const install = installSteps();
  v.append(h('div', { class: 'card' }, h('h2', null, 'This device'), storeP,
    h('p', null, install ? `Install: ${install} Then always open it the same way: songs added in the browser are kept separately from the installed app.` : 'Running as a Home Screen app. Works offline.'),
    h('p', null, 'At gigs: open the app full screen, set Auto-Lock to Never (Settings › Display & Brightness), and use Guided Access (Settings › Accessibility) so the pedal can’t reach another app.')));

  const dbgBox = h('input', { type: 'checkbox', checked: localStorage.getItem('mpt.debug') === '1', style: { width: '24px', height: '24px' },
    onchange: e => localStorage.setItem('mpt.debug', e.target.checked ? '1' : '0') });
  v.append(h('div', { class: 'card' }, h('h2', null, 'Troubleshooting'),
    h('label', { style: { display: 'flex', gap: '12px', alignItems: 'center' } }, dbgBox, 'Show debug info in Play (screen sizes and page drawing, for reporting problems)')));
  v.append(h('div', { class: 'card full-only' }, h('h2', null, 'Start again'),
    h('p', null, 'Deletes every song, note and set on this device. Back up first.'),
    h('div', null, h('button', { class: 'btn danger', onclick: async () => {
      if (!await confirmBox('Delete everything on this device?', 'All songs, notes and sets on this device will be removed. This can’t be undone unless you have a backup.', 'Delete everything', true)) return;
      await db.clear('songs'); await db.clear('pdfs'); await db.clear('setlists');
      clearRenderCache(); await loadAll(); closeRunSheet(); render(); toast('Everything deleted');
    } }, 'Delete everything'))));
  main.replaceChildren(v);
}

// ---------------- Help ----------------
function renderHelp() {
  const v = h('div', { class: 'view' }, h('div', { class: 'view-head' }, h('h1', null, 'Help'),
    h('span', { class: 'sub' }, `Muz Page Turner ${APP_VERSION}`)));
  // Menu of sections, plus Top and Menu buttons that always float over Help (Muz, v1.53.1)
  const jump = h('div', { class: 'help-jump', id: 'help-menu' }, h('div', { class: 'help-menu-title' }, 'Menu'));
  HELP.forEach((sec, k) => {
    const id = 'help-' + k;
    jump.append(h('button', { class: 'btn', onclick: () => document.getElementById(id).scrollIntoView({ block: 'start' }) }, sec.title));
  });
  const I = HELP_INTRO, secId = t => 'help-' + HELP.findIndex(x => x.title === t);
  v.append(h('div', { class: 'card help-intro' },
    h('p', { class: 'hi-what' }, I.what),
    h('div', { class: 'hi-thumbs' }, ...I.thumbs.map(t => h('button', { class: 'hi-thumb', onclick: () => { const el = document.getElementById(secId(t.sec)); if (el) el.scrollIntoView({ block: 'start' }); } },
      h('img', { src: t.src, alt: t.cap, loading: 'lazy' }), h('span', null, t.cap)))),
    h('h2', null, 'Why you’ll like it'),
    h('ul', { class: 'hi-why' }, ...I.why.map(t => h('li', null, t)))), jump);
  HELP.forEach((sec, k) => v.append(h('div', { class: 'card', id: 'help-' + k }, h('h2', null, sec.title),
    ...(HELP_SHOTS[sec.title] || []).map(sh => h('figure', { class: 'help-shot' },
      h('img', { src: sh.src, alt: sh.alt, loading: 'lazy' }),
      h('ol', { class: 'help-keys' }, ...sh.notes.map(t => h('li', null, t))))),
    sec.files && ownRisk(),
    h('ol', { class: 'help-list' }, ...sec.items.map(t => h('li', null, t))),
    ...(sec.files || []).map(([name, src]) => {
      const text = h('pre', null);
      return h('details', { class: 'help-lic', ontoggle: async () => { text.textContent ||= await fetch(src).then(r => r.text()).catch(() => 'Couldn’t open this. Try again with internet.'); } }, h('summary', null, name), text);
    }))));
  v.append(h('div', { class: 'help-float' },
    h('button', { class: 'btn', onclick: () => jump.scrollIntoView({ block: 'start' }) }, '☰ Menu'),
    h('button', { class: 'btn primary', onclick: () => v.firstChild.scrollIntoView({ block: 'start' }) }, '↑ Top')));
  main.replaceChildren(v);
}

// ---------------- Pedal setup ----------------
function openPedalSetup() {
  let lastEl;
  modal((box, close) => {
    const km = getKeymap();
    lastEl = h('b', null, pedalSeenAt ? 'Working' : 'Press either pedal to test');
    const dot = h('span', { class: 'cdot', style: pedalSeenAt ? { background: 'var(--green)', borderColor: 'var(--green)' } : null });
    const off = onPedalSeen((key, dir) => {
      lastEl.textContent = `Working · last press: ${dir === 'next' ? 'Next' : 'Back'} (${keyLabel(key)})`;
      dot.style.background = dot.style.borderColor = 'var(--green)';
    });
    const nextKeys = h('span', { class: 'keys' }, km.next.map(keyLabel).join(' · '));
    const backKeys = h('span', { class: 'keys' }, km.back.map(keyLabel).join(' · '));
    const learn = (dir, btn, el) => async () => {
      btn.textContent = 'Press the pedal…';
      const k = await learnKey(dir);
      btn.textContent = 'Learn key';
      if (k) { toast(`${dir === 'next' ? 'Next' : 'Back'} = ${keyLabel(k)}`); }
      nextKeys.textContent = getKeymap().next.map(keyLabel).join(' · ');
      backKeys.textContent = getKeymap().back.map(keyLabel).join(' · ');
    };
    const lnBtn = h('button', { class: 'btn' }, 'Learn key');
    const lbBtn = h('button', { class: 'btn' }, 'Learn key');
    lnBtn.onclick = learn('next', lnBtn); lbBtn.onclick = learn('back', lbBtn);
    box.append(
      h('div', { class: 'modal-head' }, h('h2', null, 'BlueTurn pedal'), h('button', { class: 'btn primary', onclick: () => { off(); cancelLearn(); close(); } }, 'Done')),
      h('div', { class: 'card' }, h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center' } }, dot, lastEl),
        h('p', null, 'Press either pedal to test. The app only knows the pedal works when a key arrives; iPadOS doesn’t tell web apps whether it’s connected.')),
      h('div', { class: 'list' },
        h('div', { class: 'keyrow' }, h('b', { style: { color: 'var(--amber)' } }, 'Next page'), nextKeys, lnBtn),
        h('div', { class: 'keyrow' }, h('b', { style: { color: 'var(--blue)' } }, 'Back'), backKeys, lbBtn)),
      h('div', null, h('button', { class: 'btn small', onclick: () => { resetKeymap(); nextKeys.textContent = getKeymap().next.map(keyLabel).join(' · '); backKeys.textContent = getKeymap().back.map(keyLabel).join(' · '); } }, 'Reset to defaults')),
      h('div', { class: 'always-on' }, h('b', null, 'Always on. '), 'Pedal keys are caught before anything else, so they still turn the page while a text box is selected. (Space is the one exception: it types a space while you are typing.)'),
      h('ol', null,
        h('li', null, 'In Play the pedal turns the pages of the set. In Edit Song it flips the page you are editing.'),
        h('li', null, 'The pedal only reaches this app while it is the app in front. If another app is open in Split View or Slide Over and you tapped it last, iPadOS sends the pedal there. At gigs, run this app full screen. Guided Access can lock the iPad to it.'),
        h('li', null, 'While the pedal is connected, iPadOS treats it as a keyboard and may hide the on-screen keyboard. To type notes, tap the keyboard button at the bottom right of the screen.')));
  }, { onClose: () => cancelLearn() });
}

// ---------------- version & updates ----------------
function buildId() {
  const c = navigator.serviceWorker && navigator.serviceWorker.controller;
  if (!c) return Promise.resolve('');
  return new Promise(res => {
    const ch = new MessageChannel();
    ch.port1.onmessage = e => res(String(e.data || '').slice(0, 7));
    c.postMessage('version', [ch.port2]);
    setTimeout(() => res(''), 1500);
  });
}

// A new version takes over and the app reloads only when nothing is going on: never in Play, Edit Song,
// an open window (it may hold typing), or part way through a restore or backup (v1.69.0).
let saving = 0, quietAt = 0, askedToUpdate = false;
const OPEN_WINDOWS = '.modal-back, .ck-overlay, .play-edit';
const FLOATING = '.rs-win';   // the Run Sheet or a video. It may stay open for hours, so tapping Update goes ahead over it
const busy = () => saving > 0 || Date.now() < quietAt || isPickingFiles() || isPlaying() || !!editor || !!document.querySelector(OPEN_WINDOWS) || (!askedToUpdate && !!document.querySelector(FLOATING));
const whenFree = fn => { if (!busy()) fn(); else setTimeout(() => whenFree(fn), 500); };
function reloadApp() { whenFree(() => location.reload()); }
function takeUpdate(w) {   // the page reloads once the new version is in charge
  askedToUpdate = true;
  whenFree(() => {
    sessionStorage.setItem(UPDATED_FROM, APP_VERSION);
    w.postMessage('skipWaiting');
    setTimeout(reloadApp, 10000);   // in case the browser never says it has
  });
}
async function noReload(fn) {
  saving++;
  try { return await fn(); }
  finally { if (!--saving) quietAt = Date.now() + 1500; }   // time to read the “Restored” message
}

// Wait until a new version has finished downloading (or failed), however slow the internet is.
const downloaded = w => new Promise(res => {
  const done = () => { if (w.state !== 'installing') { w.removeEventListener('statechange', done); res(); } };
  w.addEventListener('statechange', done);
  done();
});
const UPDATED_FROM = 'mpt.updatedFrom';   // sessionStorage: the version you tapped Update on

async function checkForUpdate(btn) {
  const label = btn === headerUpdateBtn ? UPDATE_LABEL : btn.textContent;
  if (!swReg) { toast('Updates work once the app is opened from its web address'); return; }
  const reset = () => { btn.disabled = false; btn === headerUpdateBtn ? setUpdLabel(UPDATE_LABEL, 'v' + APP_VERSION) : (btn.textContent = label); releaseSync('tap'); };
  btn.disabled = true; btn.textContent = 'Checking…';
  holdSync('tap');
  try {
    await swReg.update();
    const w = swReg.installing || swReg.waiting;
    if (w && w.state === 'installing') { btn.textContent = 'Downloading update…'; await downloaded(w); }
    if (!w) {
      toast(`You have the latest version (${APP_VERSION})`);
      reset();
    } else if (w.state === 'redundant') {
      toast(`The update did not finish downloading, so you still have version ${APP_VERSION} and it works as before. Check the internet and try again in 10 minutes.`, { label: 'OK', fn: () => {} });
      reset();
    } else {
      btn.textContent = 'Updating…';
      takeUpdate(w);
    }
  } catch (e) {
    toast(navigator.onLine ? 'Could not check for updates: ' + e.message : 'No internet right now. Try again when you are online.');
    reset();
  }
}

// Read each song's chords once (in the background) to find its key. Skipped while playing or editing.
let findingKeys = false;
async function findKeys() {
  if (findingKeys) return;
  findingKeys = true;
  let changed = 0;
  try {
    for (const s of [...state.songs]) {
      if (!needsAnalysis(s)) continue;
      while (isPlaying() || editor) await new Promise(r => setTimeout(r, 3000));
      if (!state.songs.includes(s) || !needsAnalysis(s)) continue;
      try { await analyseSong(s); await saveSong(s); changed++; } catch (e) { console.warn('key', s.name, e); s.chordMap = { v: 1, pages: [], count: 0 }; }
      closeDoc(s.id);
      await new Promise(r => setTimeout(r, 50));
    }
  } finally { findingKeys = false; }
  if (changed && view === 'library' && !editor && !isPlaying() && !(document.activeElement && document.activeElement.matches('input, textarea'))) render();
}

// Standard sheets are saved as PDFs, so a better layout only shows once they are drawn again.
// Bump REDRAW_V when the layout changes: every standard sheet is then redrawn once from its text
// (same key, notes and drawings; v1.60.0, Muz: strum chords and chord-only lines were still small).
// v10 (v1.72.0) only changed how repeats and rows of coloured chords look, so only sheets with one (or with a row of coloured chords) are redrawn. One with drawings or text boxes
// on it is left as it was, because its lines may move out from under them: it changes when you edit it.
// v11 (v1.74.0): only repeated lines changed (brackets, light background, ×4 at the end), so after v10 only sheets with those.
// v12 (v1.75.0): a solo with its instrument, "Drum solo", got the grey band of a section.
// v13 (v1.76.0): bigger section names in the grey bands.
// v14 (v1.81.0): the date no longer runs into the first grey band, on sheets with no artist, key or capo.
const REDRAW_V = 14, REDRAW_KEY = 'mpt.stdRedraw';
async function redrawStandards() {
  const was = +localStorage.getItem(REDRAW_KEY) || 0;
  if (was >= REDRAW_V) return;
  const list = state.songs.filter(x => x.chordpro && x.chordpro.text && !isVideoSong(x) && (!x.std || x.std.on));
  const marked = x => Object.values(x.ann || {}).some(a => (a.strokes && a.strokes.length) || (a.texts && a.texts.length) || (a.beats && a.beats.length));
  let done = 0, left = 0;
  for (const x of list) {
    const t = x.chordpro.text;
    if (was >= 9 && !(was < 10 && looksNew(t)) && !(was < 11 && /start_of_repeat/i.test(t)) && !(was < 12 && hasSolo(t)) && !(was < 13 && hasBand(t)) && !(was < 14 && onlyDate(x))) continue;
    if (was >= 9 && marked(x)) { left++; continue; }
    try { await rebuildSheet(x); done++; } catch (e) { console.warn('redraw', x.name, e); }
  }
  localStorage.setItem(REDRAW_KEY, String(REDRAW_V));
  if (done) { clearRenderCache(); if (view === 'library' && !editor && !isPlaying()) render(); }
  const n = (k, w) => `${k} standard sheet${k === 1 ? '' : 's'} ${w}`;
  if (done || left) toast([done && n(done, 'redrawn with the new layout'), left && n(left, 'with your drawings left as before')].filter(Boolean).join('. '), left ? { label: 'OK', fn: () => {} } : undefined);
}

// ---------------- start-up ----------------
async function start() {
  // Any update found at launch goes first; a newer backup is offered after it.
  holdSync('launch');
  setTimeout(() => releaseSync('launch'), 15000);
  const from = sessionStorage.getItem(UPDATED_FROM);
  sessionStorage.removeItem(UPDATED_FROM);
  const r = drive.handleRedirect();
  await loadAll();
  seedFrom([...state.songs.map(x => ['songs', x]), ...state.allSetlists.map(x => ['setlists', x]), ...state.gigs.map(x => ['setlists', x])]);
  showBackupState();
  if (r && r.error) toast('Google sign-in: ' + r.error);
  if (r && r.pending === 'backup') { go('library'); setTimeout(() => toast('Google Drive connected. Your backup has not started yet.', { label: 'Back up now', ms: 30000, fn: () => startBackup() }), 300); }
  else if (r && r.pending === 'restore') { go('settings'); restoreFromDrive(); }
  else if (r && r.pending === 'import') go('import');
  else if (r && r.pending === 'settings') go('settings');
  else if (r && r.pending === 'bkfolder') { go('settings'); chooseBackupFolder(); }
  else if (r && r.pending === 'runsheet') { go('library'); openRunSheet(); chooseRunSheet(); }
  else go('library');
  window.mptOpened?.();   // the “didn't open” message in starthelp.js is not needed
  if (r && !r.error && r.pending !== 'backup') toast('Google Drive connected');
  if (from && from !== APP_VERSION) toast(`Updated to version ${APP_VERSION}`);
  setTimeout(findKeys, 1500);
  setTimeout(() => checkSync(true), 2500);
  setTimeout(redrawStandards, 4000);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
      swReg = reg;
      const prompt = w => { markUpdateReady(); toast('A new version of the app is ready.', { label: 'Update', fn: () => takeUpdate(w) }); };
      if (reg.waiting && navigator.serviceWorker.controller) prompt(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller && !isPlaying()) prompt(w); });
      });
      // At launch nothing is in progress, so install any waiting update straight away.
      const launchedAt = Date.now();
      const applyIfFresh = w => { if (w && Date.now() - launchedAt < 15000 && !isPickingFiles() && !isPlaying() && !editor && !document.querySelector(OPEN_WINDOWS + ', ' + FLOATING)) w.postMessage('skipWaiting'); };
      if (navigator.serviceWorker.controller) {
        applyIfFresh(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const w = reg.installing;
          w && w.addEventListener('statechange', () => { if (w.state === 'installed') applyIfFresh(w); });
        });
        // Nothing new: the newer-backup bar can show now. Otherwise it waits for the new version (15 s at most).
        reg.update().catch(() => {}).then(() => { if (!reg.installing && !reg.waiting) releaseSync('launch'); });
      } else releaseSync('launch');
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; if (firstOpen) localStorage.removeItem('mpt.opened'); /* so the line outlasts this reload */ reloadApp(); } });
    } catch (e) { releaseSync('launch'); console.warn('Service worker', e); }
  } else releaseSync('launch');
}

start();

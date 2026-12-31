// Edit Song editor. The song fills the screen; tools sit in a slim icon rail
// (right side in landscape, bottom row in portrait) and open one small panel at a time.
//  One finger: move the page.  Two fingers: zoom.  Apple Pencil: draws (or erases / adds text).
//  "Finger draws" toggle lets a finger draw too.
//  Arrows (Draw › Arrow): drag from the tail to the head.
//  Drawings and arrows: tap to select (Draw › Select, or a finger that isn't drawing), then drag to move. An arrow's ends move too.
//  Text boxes: tap to select, tap again to type, drag a selected box to move it, 🗑 to delete.
//  Beats (beat.js): the same, but tap again opens the Beat editor, and the corner changes the size. One dropped on the banner stays on it.
import { h, icon, confirmBox, modal, toast } from './ui.js';
import { zoomHint, ZOOM_SAYS } from './zoomhint.js';
import { renderPage, freePages, freeCanvases, pageSize, composedSize, bannerReady, readyBanner } from './pdfrender.js';
import { drawAnnotations, drawStroke, drawBanner, screenLayout, bannerBottom, pageAnn, hasBanner, BANNER_COLORS, INK_COLORS, TEXT_SIZES, INK_WIDTHS, outline, ovalPoints } from './annot.js';
import { BEAT_SIZES, MIN_SIZE, MAX_SIZE, beatSize, beatSvg, isEmpty } from './beat.js';
import { openBeatEditor } from './beatedit.js';
import { beatView } from './beatview.js';
import { saveSong } from './store.js';
import { setPedalHandler } from './pedal.js';
import { uid, whyNotSaved } from './db.js';
import { needsAnalysis, analyseSong, allKeyOptions, keyOptions, songShift, keyName } from './transpose.js';
import { rebuildSheet } from './chordpro.js';

const DEFAULT_PREFS = { mode: 'draw', drawTool: 'pen', ink: INK_COLORS[0], width: 'thin', textSize: 'm', halo: true, fingerDraw: false,
  fit: { land: 'page', port: 'page' }, railHidden: { land: false, port: false }, landOpen: { banner: true, key: true } };
const prefs = { ...DEFAULT_PREFS, ...(JSON.parse(localStorage.getItem('mpt.editorPrefs') || 'null') || {}) };
prefs.fit = { ...DEFAULT_PREFS.fit, ...(prefs.fit || {}) };
// v1.68.5 (Muz): Edit Song starts on the whole page. Reset a remembered "Fit width" once; the Fit button still changes it.
if (!prefs.fitV2) { prefs.fit = { ...DEFAULT_PREFS.fit }; prefs.fitV2 = 1; }
prefs.railHidden = { ...DEFAULT_PREFS.railHidden, ...(prefs.railHidden || {}) };
prefs.landOpen = { ...DEFAULT_PREFS.landOpen, ...(prefs.landOpen || {}) };
if (!['draw', 'text', 'erase'].includes(prefs.mode)) prefs.mode = 'draw';
const savePrefs = () => localStorage.setItem('mpt.editorPrefs', JSON.stringify(prefs));
const orient = () => (innerWidth > innerHeight ? 'land' : 'port');

const SVG = {
  done: '<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  draw: '<path d="M4 20h4L19 9l-4-4L4 16z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  pick: '<path d="M4 9V4h5M15 4h5v5M4 15v5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M11 11l9 3.6-3.9 1.5L14.6 20z" fill="currentColor"/>',
  arrow: '<path d="M5 19L14 10" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M20 4l-3 10-7-7z" fill="currentColor"/>',
  circle: '<circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="2.2"/>',
  oval: '<ellipse cx="12" cy="12" rx="9.5" ry="5.5" fill="none" stroke="currentColor" stroke-width="2.2"/>',
  bend: '<path d="M4 18C6 8 18 8 20 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M12 2l3 4H9z" fill="currentColor"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  beat: '<path d="M8 18V6l10-2v12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><ellipse cx="5.6" cy="18" rx="3" ry="2.3" fill="currentColor"/><ellipse cx="15.6" cy="16" rx="3" ry="2.3" fill="currentColor"/>',
  erase: '<path d="M8 20h12M5 15l8-9 6 6-6.5 7H9z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  undo: '<path d="M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  banner: '<rect x="3" y="5" width="18" height="7" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5 16h14M5 20h9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  key: '<path d="M9 4v16M15 4v16M5 9h14M5 15h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  finger: '<path d="M9 11V5a1.5 1.5 0 0 1 3 0v5m0-1a1.5 1.5 0 0 1 3 0v2m0-1a1.5 1.5 0 0 1 3 0v4a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-3l-2-4a1.5 1.5 0 0 1 2.5-1.5L9 15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  fitw: '<path d="M3 12h18M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  fitp: '<rect x="6" y="3" width="12" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/>',
  hide: '<path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  compare: '<rect x="3" y="4" width="7.5" height="16" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/><rect x="13.5" y="4" width="7.5" height="16" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/>',
  std: '<rect x="5" y="3" width="14" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 8h8M8 12h8M8 16h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="18" cy="18" r="3.2" fill="currentColor"/>',
  trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>',
};
const svg = name => { const s = icon('x'); s.innerHTML = SVG[name]; s.setAttribute('width', '22'); s.setAttribute('height', '22'); return s; };

export function openEditor(container, song, { onDone, onSheet, noBanner = false, page = 0, read = null, back = null }) {
  let pi = Math.max(0, Math.min(page, song.pageCount - 1));
  let disp = { w: 0, h: 0 };     // page area size at zoom 1 (CSS px)
  let bandPx = 0;                // where the page starts (CSS px, zoom 1); below 0 when the banner covers only part of a big blank margin
  let bandAt = 0;                // the same in PDF units, as last laid out
  let coverPx = 0;               // the bottom edge of the banner (CSS px, zoom 1)
  let fitPageZ = 1;              // the zoom that shows the whole page
  let view = { z: 1, x: 0, y: 0 };
  let selected = null, editing = null;
  let picked = null;             // the selected drawing or arrow (its entry in strokes); never at the same time as a selected text box
  let reading = false;           // opened at the size of Half page in Play
  let panel = null;              // open panel name
  const undo = back && back.pages === song.pageCount ? back.undo : [];
  let saveTimer = null, renderToken = 0, lastOrient = orient();

  // Only save when something really changed (v1.54.0): opening a song and leaving it must not
  // count as a change for the backup light or the backup's PDFs with notes (Muz).
  const look = () => JSON.stringify(song, (k, v) => (k === 'updatedAt' ? undefined : v));
  let savedLook = look(), lastSaved = savedLook, sheetStale = false;
  // Resolves to true when everything is saved. A failed save shows “Not saved” until one works (v1.69.0).
  async function saveIfChanged() {
    const l = look();
    if (l === savedLook && !sheetStale) { showUnsaved(null); return true; }
    try {
      if (sheetStale) {   // a key change on a standard sheet: the sheet is drawn again and saved with the song
        await rebuildSheet(song); sheetStale = false;
        lastSaved = look(); savedLook = ''; save();   // anything done while it was being drawn is saved next
      } else { await saveSong(song); savedLook = lastSaved = l; }
      showUnsaved(null);
      return true;
    } catch (e) { console.warn('save', e); showUnsaved(e); return false; }
  }
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveIfChanged, 300); refit(); };
  const flush = () => { clearTimeout(saveTimer); return saveIfChanged(); };
  // Leaving the app right after a change: save now, because the app may be closed before the timer runs (v1.92.0)
  const onHide = e => { if (e.type === 'pagehide' || document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', onHide); window.addEventListener('pagehide', onHide);
  const bannerBeats = () => (song.banner && song.banner.beats) || [];
  const now = () => ({ pi, a: JSON.stringify(pageAnn(song, pi)), b: JSON.stringify(bannerBeats()), also: [] });   // also: other pages the same step changes
  const snapshot = () => { undo.push(now()); if (undo.length > 100) undo.shift(); refreshRail(); };

  // ---------- DOM ----------
  const root = h('div', { class: 'ed' });
  const stage = h('div', { class: 'ed-stage' });
  const wrap = h('div', { class: 'page-wrap' });
  const bannerCanvas = h('canvas', { class: 'banner-cv', 'aria-label': 'Banner' });
  const area = h('div', { class: 'page-area' });
  const pdfCanvas = h('canvas', { 'aria-label': 'Song page' });
  const annCanvas = h('canvas', { class: 'ann', 'aria-label': 'Drawing layer' });
  const textLayer = h('div', { class: 'text-layer' });
  // Around the selected drawing: a box, or an arrow's two ends, and a bin. They only show where to grab: grabPicked() does the work.
  const arrowEnds = ['tail', 'head'].map(n => h('i', { class: 'arrow-end ' + n }));
  const pickBox = h('i', { class: 'pick-box' }), pickBend = h('i', { class: 'pick-bend' }, svg('bend')), pickSize = h('i', { class: 'pick-size' });      // to curve an arrow, and to size a circle or ellipse
  const pickDel = h('button', { class: 'pick-del', onclick: removePicked }, svg('trash'));
  const pickLayer = h('div', { class: 'pick-layer', hidden: true }, pickBox, ...arrowEnds, pickBend, pickSize, pickDel);
  area.append(pdfCanvas, annCanvas, textLayer, pickLayer);
  const beatLayer = h('div', { class: 'beat-layer' });     // above the banner too, so a beat can be dragged onto it and off it
  wrap.append(bannerCanvas, area, beatLayer);
  const panelEl = h('div', { class: 'ed-panel', hidden: true });
  const showTab = h('button', { class: 'rail-tab', 'aria-label': 'Show tools', onclick: () => setRailHidden(false) }, 'Tools');
  // Big ‹ › page buttons on the left and right edges of the page area (v1.55.0, Muz); the small
  // ones in the tool strip stay. Each is hidden when there is no page that way.
  const bigPrev = h('button', { class: 'ed-bigpg left', 'aria-label': 'Previous page', onclick: () => go(pi - 1) }, '‹');
  const bigNext = h('button', { class: 'ed-bigpg right', 'aria-label': 'Next page', onclick: () => go(pi + 1) }, '›');
  // Beside the bin of whatever is selected: send it to the page before or after (v1.84.0, Muz)
  const moveBar = h('div', { class: 'mv-bar', hidden: true });
  const unsavedEl = h('button', { class: 'ed-unsaved', role: 'alert', hidden: true, onclick: () => flush() }, '⚠ Not saved. Tap to try again');
  // The page could not be drawn: say so, so a blank page is never taken for a lost song (v1.90.1)
  const noPage = h('div', { class: 'ed-nopage', role: 'alert', hidden: true },
    h('b', null, 'The sheet did not draw'),
    h('span', null, 'Your song is still saved. The iPad may be short of memory. If this keeps happening, close the app and open it again.'),
    h('button', { class: 'btn primary', onclick: () => { noPage.hidden = true; hiRes(); } }, 'Try again'));
  function showUnsaved(e) { unsavedEl.hidden = !e; unsavedEl.title = e ? whyNotSaved(e) : ''; lastError = e; }
  let lastError = null;
  // Before closing: everything must be saved, or the person says to drop it. false = stay in the editor.
  async function okToLeave() {
    endEdit();
    if (await flush()) return true;
    return new Promise(res => modal((box, close) => {
      const answer = v => { res(v); close(); };
      box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Not saved')),
        h('p', null, `${whyNotSaved(lastError)} Your last changes to “${song.name}” are still here, but they are not saved on this device yet.`),
        h('p', { class: 'hint' }, 'If storage is full, delete something you don’t need on this device (photos, videos or other apps), then come back here and tap Try again.'),
        h('div', { class: 'ask-orig-btns' },
          h('button', { class: 'btn danger', onclick: () => { drop(); answer(true); } }, 'Leave without saving'),
          h('button', { class: 'btn', onclick: () => answer(false) }, 'Keep editing'),
          h('button', { class: 'btn primary', onclick: async () => { if (await flush()) answer(true); } }, 'Try again')));
    }, { onClose: () => res(false) }));
  }
  function drop() {   // put the song back to how it was last saved
    clearTimeout(saveTimer);
    for (const k of Object.keys(song)) delete song[k];
    Object.assign(song, JSON.parse(lastSaved), { updatedAt: Date.now() });
    savedLook = lastSaved = look(); sheetStale = false;
  }
  // “Normal size” here is the size the page opened at (v1.72.0, Muz)
  let baseZ = 1;
  const normal = h('button', { class: 'zoom-pill', hidden: true, onclick: () => { const r = stage.getBoundingClientRect(); zoomAt(baseZ, r.width / 2, r.height / 2); hiRes(); } }, 'Normal size');
  stage.append(wrap, bigPrev, bigNext, moveBar, panelEl, normal, showTab, unsavedEl, noPage);
  const hint = zoomHint(stage, { title: 'Edit Song', says: () => (prefs.fingerDraw ? 'Pinch to zoom · drag with two fingers to move' : ZOOM_SAYS),
    zoom: () => [['Pinch', 'zooms the sheet in and out.'], prefs.fingerDraw ? ['Two fingers', 'move it, because “Finger draw” is on and one finger draws.'] : ['One finger', 'moves it.'], ['Normal size', 'at the bottom right goes back.']],
    points: () => [
      ['Draw and Erase', 'use the Apple Pencil. Turn on “Finger draw” to use a finger.'],
      ['Arrow:', 'in Draw, choose Arrow and drag from the tail to the head. Select it and drag its blue button to curve it.'],
      ['Circle and Ellipse:', 'in Draw, drag from corner to corner. Drag the corner of a selected one to change its size.'],
      ['Select:', 'in Draw, choose Select and tap a drawing or arrow, then drag it to move it. Drag an end of an arrow to move just that end.'],
      ['Text:', 'tap the page to add a box. Tap a box to select it, tap it again to type, and drag it to move it.'],
      ['Beat:', 'makes a few bars of rhythm. Tap one to select it, then drag it to move it, drag its corner to change its size, or tap it again to edit it. Drop it on the banner and it stays there.'],
      ['Copy', 'beside the bin makes another one of what is selected. Drag it, or send it to another page.'],
      ['The blue ‹ › or the pedal', 'turn the page. Here the zoom stays, so you can keep working at the same size.'],
      ['Fit width / Whole page', 'changes the size the page starts at.'],
    ] });

  const railBtn = (name, label, onclick, extra = {}) => h('button', { class: 'rail-btn', 'aria-label': extra.aria || label, onclick, ...extra }, svg(name), h('span', null, label));
  const doneBtn = h('button', { class: 'rail-btn done', onclick: done, 'aria-label': 'Done' }, svg('done'), h('span', null, 'Done'));
  const pageLbl = h('span', { class: 'rail-page' });
  const fitBtn = railBtn('fitw', 'Fit', () => { prefs.fit[orient()] = reading || prefs.fit[orient()] === 'width' ? 'page' : 'width'; reading = false; savePrefs(); fit(false); }, { aria: 'Fit width or whole page' });
  const fingerBtn = railBtn('finger', 'Finger draw', () => { prefs.fingerDraw = !prefs.fingerDraw; savePrefs(); refreshRail(); hint.show(); }, { aria: 'Draw with finger' });
  const modeBtns = { draw: railBtn('draw', 'Draw', () => toolTap('draw')), text: railBtn('text', 'Text', () => toolTap('text')), erase: railBtn('erase', 'Erase', () => toolTap('erase')) };
  const beatBtn = railBtn('beat', 'Beat', newBeat, { aria: 'New beat' });
  const undoBtn = railBtn('undo', 'Undo', doUndo);
  const bannerBtn = noBanner ? null : railBtn('banner', 'Banner', () => secTap('banner'));
  const keyBtn = noBanner ? null : railBtn('key', 'Key', () => secTap('key'));
  const hideBtn = railBtn('hide', 'Hide', () => setRailHidden(true), { aria: 'Hide tools' });
  // The Standard | Original switch, at the top because Muz uses it most (v1.80.0). The tick shows the sheet that plays.
  // One tap switches (no question first, as in v1.68.2): both sheets are kept, and one tap goes back.
  const hasStd = !!(song.std && song.std.on), canEdit = hasStd || !!song.chordpro;   // a pasted song has only a standard sheet, so no switch
  const sheets = !!onSheet && !noBanner && song.kind !== 'runsheet';
  let leaving = false;
  // Compare and Edit Words come back to this page, at this zoom, with Undo as it was (v1.90.0, Muz)
  const place = () => ({ page: pi, z: view.z / fitPageZ, x: (stage.clientWidth / 2 - view.x) / (disp.w * view.z), y: (stage.clientHeight / 2 - view.y) / ((disp.h + bandPx) * view.z), undo, pages: song.pageCount });
  async function goSheet(what) {
    if (leaving) return;
    leaving = true;
    try { if (await okToLeave()) { cleanup(); const at = place(); stage.inert = rail.inert = true; onSheet(what, at); } } finally { leaving = false; }
  }
  const swBtn = (on, label, aria, what) => h('button', { class: 'sheet-btn' + (on ? ' on' : ''), 'aria-label': aria, 'aria-pressed': String(on), onclick: () => { if (!on) goSheet(what); } }, on ? svg('done') : null, h('span', null, label));
  const kept = hasStd || !!(song.std && song.std.cp);
  const sheetSwitch = sheets && (kept || !canEdit) ? h('div', { class: 'sheet-switch', role: 'group', 'aria-label': 'Sheet that plays' },
    kept ? swBtn(hasStd, 'Standard', 'Use standard sheet', 'standard') : swBtn(false, 'Make standard', 'Make standard sheet', 'make'),
    swBtn(!hasStd, 'Original', 'Use the original sheet', 'original')) : null;
  const editBtns = sheets && canEdit ? h('div', { class: 'rail-grp rail-two sheet-edit' }, railBtn('std', 'Edit Words', () => goSheet('edit')), hasStd ? railBtn('compare', 'Compare', () => goSheet('compare'), { aria: 'Compare with the original' }) : null) : null;
  const secEls = noBanner ? {} : { banner: h('div', { class: 'rail-opts rail-sec', hidden: true }), key: h('div', { class: 'rail-opts rail-sec', hidden: true }) };
  const optsEl = h('div', { class: 'rail-opts' });      // landscape: the current tool's options, always on show
  const rail = h('div', { class: 'ed-rail' },
    h('div', { class: 'rail-grp rail-top' }, doneBtn, h('div', { class: 'rail-pages' }, pageLbl, hint.btn)),
    sheetSwitch, editBtns, sheetSwitch ? h('i', { class: 'rail-brk one' }) : null, sheetSwitch ? h('i', { class: 'rail-brk two' }) : null,
    h('div', { class: 'rail-grp rail-tools' }, modeBtns.draw, modeBtns.text, beatBtn, modeBtns.erase),
    optsEl,
    h('div', { class: 'rail-grp rail-two' }, fingerBtn, undoBtn),
    noBanner ? null : h('div', { class: 'rail-grp rail-two' }, bannerBtn, keyBtn),
    secEls.banner, secEls.key,
    h('div', { class: 'rail-grp rail-two rail-view' }, fitBtn, hideBtn));
  rail.classList.toggle('has-switch', !!sheetSwitch);
  root.append(stage, rail);
  container.replaceChildren(root);

  function setRailHidden(v) { prefs.railHidden[orient()] = v; savePrefs(); refreshRail(); fit(true); }

  function refreshRail() {
    const o = orient();
    root.classList.toggle('rail-hidden', !!prefs.railHidden[o]);
    for (const [m, b] of Object.entries(modeBtns)) b.classList.toggle('on', prefs.mode === m);
    modeBtns.draw.firstChild.innerHTML = SVG[{ arrow: 'arrow', circle: 'circle', oval: 'oval', select: 'pick' }[prefs.drawTool] || 'draw'];
    fingerBtn.classList.toggle('lit', prefs.fingerDraw);
    fingerBtn.querySelector('span').replaceChildren('Finger', h('i', { class: 'land-only' }, ' draw'), prefs.fingerDraw ? ': on' : ': off');
    const secOn = n => (o === 'land' ? !!prefs.landOpen[n] : panel === n);
    if (bannerBtn) bannerBtn.classList.toggle('on', secOn('banner'));
    if (keyBtn) keyBtn.classList.toggle('on', secOn('key'));
    undoBtn.disabled = !undo.length;
    bigPrev.hidden = pi === 0; bigNext.hidden = pi >= song.pageCount - 1;
    pageLbl.textContent = `Page ${pi + 1} of ${song.pageCount}`;
    const w = reading || prefs.fit[o] === 'width';
    fitBtn.replaceChildren(svg(w ? 'fitp' : 'fitw'), h('span', null, w ? 'Whole page' : 'Fit width'));
    wrap.className = 'page-wrap mode-' + prefs.mode;
    if (keyBtn) {
      const k = song.key, kn = o => keyName({ pc: o, minor: k.orig.minor });
      keyBtn.querySelector('span').replaceChildren('Key', h('i', { class: 'land-only' }, k && k.orig ? (songShift(song) ? ` ${keyName(k.orig)} → ${kn(k.to)}` : ` ${keyName(k.orig)}`) : ''));
    }
    if (bannerBtn) bannerBtn.querySelector('span').replaceChildren('Banner', h('i', { class: 'land-only' }, (song.banner.text || '').trim() ? ' ✓' : ''));
    layoutRail();
  }
  // Portrait with the switch: all the tools on one row where they fit, so the sheet stays big; else two (v1.80.0).
  // Measured, because letter widths differ between devices.
  function layoutRail() {
    if (!sheetSwitch) return;
    if (inline() || innerWidth <= 700) { rail.classList.remove('one-row'); return; }
    rail.classList.add('one-row');
    if (rail.querySelector('.rail-pages').getBoundingClientRect().right > doneBtn.getBoundingClientRect().left) rail.classList.remove('one-row');
  }
  const inline = () => orient() === 'land';
  let optsFor = null;
  // Banner and Key: inline sections in the landscape panel, pop-up panels in portrait.
  function secTap(name) {
    endEdit();
    if (inline()) { prefs.landOpen[name] = !prefs.landOpen[name]; savePrefs(); refreshSec(name); refreshRail(); }
    else togglePanel(name);
  }
  function refreshSec(name) {
    const el = secEls[name];
    if (!el) return;
    if (inline() && prefs.landOpen[name]) {
      const body = h('div', { class: 'panel-body' });
      el.replaceChildren(h('div', { class: 'opts-title' }, name === 'key' ? 'Key' : 'Banner'), body);
      el.hidden = false;
      buildPanel(name, body, true);
    } else { el.hidden = true; el.replaceChildren(); }
    if (panel === name) { if (inline()) closePanel(); else openPanel(name); }
  }
  function refreshOpts() {      // redraw the tool options wherever they are shown
    if (inline()) {
      optsFor = prefs.mode;
      const body = h('div', { class: 'panel-body' });
      buildPanel(prefs.mode, body, true);
      optsEl.replaceChildren(h('div', { class: 'opts-title' }, { draw: 'Draw options', text: 'Text options', erase: 'Erase' }[prefs.mode]), body);
    } else if (optsFor) { optsFor = null; optsEl.replaceChildren(); }
    if (panel && ['draw', 'text', 'erase'].includes(panel)) { if (inline()) closePanel(); else openPanel(panel); }
  }

  // ---------- panels (one at a time) ----------
  function toolTap(m) {
    if (m !== 'text') endEdit();   // done typing: the pedal turns pages again
    if (prefs.mode !== m) pick(null);
    if (inline()) { if (prefs.mode !== m) { prefs.mode = m; savePrefs(); if (m !== 'text') select(null); } refreshOpts(); }
    else if (prefs.mode !== m) { prefs.mode = m; savePrefs(); if (m !== 'text') select(null); openPanel(m); }
    else togglePanel(m);
    refreshRail();
  }
  function togglePanel(name) { panel === name ? closePanel() : openPanel(name); }
  function closePanel() { panel = null; panelEl.hidden = true; panelEl.replaceChildren(); refreshRail(); }
  function openPanel(name) {
    panel = name;
    panelEl.hidden = false;
    const title = { draw: 'Draw', text: 'Text', erase: 'Erase', banner: 'Banner', key: 'Key' }[name];
    panelEl.replaceChildren(h('div', { class: 'panel-head' }, h('b', null, title), h('button', { class: 'btn icon', 'aria-label': 'Close', onclick: closePanel }, icon('x'))));
    const body = h('div', { class: 'panel-body' });
    panelEl.append(body);
    buildPanel(name, body);
    refreshRail();
  }
  const inkRow = () => h('div', { class: 'tool-row' }, ...INK_COLORS.map(c => h('button', { class: 'swatch' + ((selDrawing() || selTb() || { c: prefs.ink }).c === c ? ' on' : ''), style: { background: c }, 'aria-label': 'Colour ' + c,
    onclick: () => { prefs.ink = c; savePrefs(); const dr = selDrawing(); if (dr) { snapshot(); dr.c = c; redrawAnn(); save(); } const tb = selTb(); if (tb) { snapshot(); tb.c = c; renderTexts(); save(); } refreshOpts(); } })));
  const fingerRow = () => h('button', { class: 'btn' + (prefs.fingerDraw ? ' primary' : ''), onclick: () => { prefs.fingerDraw = !prefs.fingerDraw; savePrefs(); refreshRail(); refreshOpts(); hint.show(); } },
    prefs.fingerDraw ? 'Finger draws (on)' : 'Finger draws (off): finger moves the page');
  function buildPanel(name, body, inl = false) {
    if (name === 'draw') {
      const dr = selDrawing(), width = dr ? Object.keys(INK_WIDTHS).find(k => INK_WIDTHS[k] === dr.w) : prefs.width;
      body.append(
        h('div', { class: 'tool-row draw-tools' }, ...[['pen', 'draw', 'Pen'], ['arrow', 'arrow', 'Arrow'], ['circle', 'circle', 'Circle'], ['oval', 'oval', 'Ellipse'], ['select', 'pick', 'Select']].map(([t, pic, label]) => h('button', { class: 'btn small' + (prefs.drawTool === t ? ' on' : ''), 'aria-pressed': String(prefs.drawTool === t),
          onclick: () => { prefs.drawTool = t; savePrefs(); if (t !== 'select') pick(null); refreshOpts(); refreshRail(); } }, svg(pic), label))),
        prefs.drawTool === 'pen' ? '' : h('p', { class: 'hint' }, prefs.drawTool === 'arrow' ? 'Drag from the tail to the head. Tap an arrow to select it, then drag an end or its middle. Drag the blue button to curve it.'
          : prefs.drawTool !== 'select' ? `Drag from corner to corner. Tap ${prefs.drawTool === 'oval' ? 'an ellipse' : 'a circle'} to select it, then drag it, or its corner to change the size.`
          : 'Tap a drawing or arrow to select it, then drag it to move it. The bin deletes it.'),
        inkRow(),
        h('div', { class: 'tool-row' }, ...['thin', 'thick'].map(w => h('button', { class: 'btn small' + (width === w ? ' on' : ''), onclick: () => {
          prefs.width = w; savePrefs(); const sel = selDrawing(); if (sel) { snapshot(); sel.w = INK_WIDTHS[w]; redrawAnn(); save(); } refreshOpts();
        } }, w === 'thin' ? 'Thin line' : 'Thick line'))),
        inl ? '' : fingerRow(),
        h('button', { class: 'btn danger small', onclick: () => clearKind('strokes') }, 'Clear all drawings on this page'));
    } else if (name === 'erase') {
      body.append(h('p', { class: 'hint' }, 'Rub over a line with the Pencil to remove it.'), inl ? '' : fingerRow(), h('button', { class: 'btn danger small', onclick: () => clearKind('strokes') }, 'Clear all drawings on this page'));
    } else if (name === 'text') {
      const tb = selTb();
      body.append(h('p', { class: 'hint' }, 'Tap the page to add a box. Tap a box to select it, tap again to type. Drag a selected box to move it.'),
        inkRow(),
        h('div', { class: 'tool-row' }, ...['s', 'm', 'l'].map(sz => {
          const cur = tb ? Object.keys(TEXT_SIZES).find(k => Math.abs(TEXT_SIZES[k] - tb.s) < 1e-6) : prefs.textSize;
          return h('button', { class: 'btn small' + (cur === sz ? ' on' : ''), style: { fontSize: { s: '12px', m: '16px', l: '21px' }[sz] }, onclick: () => {
            prefs.textSize = sz; savePrefs(); const t = selTb(); if (t) { snapshot(); t.s = TEXT_SIZES[sz]; renderTexts(); save(); } refreshOpts();
          } }, 'A');
        }),
        h('button', { class: 'btn small' + ((tb ? tb.halo !== false : prefs.halo) ? ' on' : ''), onclick: () => {
          prefs.halo = !(tb ? tb.halo !== false : prefs.halo); savePrefs(); const t = selTb(); if (t) { snapshot(); t.halo = prefs.halo; renderTexts(); save(); } refreshOpts();
        } }, 'White outline')),
        tb ? h('button', { class: 'btn danger small', onclick: () => removeText(tb.id) }, 'Delete selected text') : '',
        // mousedown: a box being typed in must not close and redraw the panel under the tap
        h('button', { class: 'btn danger small', onmousedown: e => e.preventDefault(), onclick: () => clearKind('texts') }, 'Clear all text on this page'));
    } else if (name === 'banner') {
      const ta = h('textarea', { class: 'text-input banner-text', placeholder: 'e.g. INTRO: 4 bars drums, then riff x2', rows: 3 });
      ta.value = song.banner.text || '';
      let t = null;
      ta.addEventListener('input', () => { song.banner.text = ta.value; save(); clearTimeout(t); t = setTimeout(() => fit(true), 150); });
      const opt = (label, on, fn) => h('button', { class: 'btn small' + (on ? ' on' : ''), onclick: () => { fn(); save(); fit(true); refreshSec('banner'); } }, label);
      body.append(ta,
        h('div', { class: 'tool-row' }, ...BANNER_COLORS.map(c => h('button', { class: 'swatch' + (song.banner.color === c ? ' on' : ''), style: { background: c }, 'aria-label': 'Banner colour ' + c,
          onclick: () => { song.banner.color = c; save(); fit(true); refreshSec('banner'); } }))),
        h('div', { class: 'tool-row' }, ...['s', 'm', 'l'].map(sz => opt({ s: 'Small', m: 'Medium', l: 'Large' }[sz], song.banner.size === sz, () => { song.banner.size = sz; }))),
        h('div', { class: 'tool-row' }, opt('First page only', !song.banner.allPages, () => { song.banner.allPages = false; }), opt('Every page', song.banner.allPages, () => { song.banner.allPages = true; })));
    } else if (name === 'key') {
      renderKey(body);
    }
  }

  // ---------- key / transpose ----------
  async function renderKey(body) {
    body.replaceChildren(h('p', { class: 'hint' }, 'Reading the chords…'));
    if (needsAnalysis(song)) {
      try { await analyseSong(song); await flush(); }
      catch (e) { body.replaceChildren(h('p', { class: 'hint' }, 'Could not read the chords: ' + e.message)); return; }
    }
    if (!body.isConnected) return;
    const k = song.key;
    if (!song.chordMap.count || !k || !k.orig) {
      body.replaceChildren(h('p', { class: 'hint' }, 'No chord lines found in this song, so it can’t be transposed.')); return; }
    const kv = o => o.pc + (o.minor ? 'm' : '');
    const origSel = h('select', { class: 'text-input key-sel', 'aria-label': 'Song key' }, ...allKeyOptions().map(o => h('option', { value: kv(o) }, o.name)));
    origSel.value = kv(k.orig);
    origSel.addEventListener('change', async () => { k.orig = { pc: parseInt(origSel.value, 10), minor: origSel.value.endsWith('m') }; k.set = true; k.to = null; await keyChanged(); });
    const toSel = h('select', { class: 'text-input key-sel', 'aria-label': 'Play in key' }, ...keyOptions(k.orig.minor).map(o => {
      let d = ((o.pc - k.orig.pc) % 12 + 12) % 12; if (d > 6) d -= 12;
      return h('option', { value: o.pc }, o.name + (d ? ` (${d > 0 ? '+' : ''}${d})` : ' (original)'));
    }));
    toSel.value = String(k.to == null ? k.orig.pc : k.to);
    toSel.addEventListener('change', async () => { const pc = parseInt(toSel.value, 10); k.to = pc === k.orig.pc ? null : pc; await keyChanged(); });
    const hasMarks = Object.values(song.ann || {}).some(a => (a.strokes && a.strokes.length) || (a.texts && a.texts.length) || (a.beats && a.beats.length)) || bannerBeats().length;
    body.replaceChildren(
      h('div', { class: 'tool-row' }, h('span', { class: 'lbl' }, 'Song is in'), origSel),
      h('p', { class: 'hint' }, k.set ? 'You set this key.' : 'Guessed from the chords. Change it if it’s wrong.'),
      song.chordpro ? h('p', { class: 'hint' }, 'Standard sheet: a key change writes the new chords into the sheet itself.') : '',
      h('div', { class: 'tool-row' }, h('span', { class: 'lbl' }, 'Play in'), toSel),
      h('button', { class: 'btn', disabled: !songShift(song), onclick: async () => { k.to = null; await keyChanged(); } }, 'Revert to original key'),
      songShift(song) && hasMarks ? h('p', { class: 'hint warn' }, 'Drawings, text boxes and beats stay as you made them. Check they still line up.') : '');
  }
  async function keyChanged() {
    // Pasted songs: draw the sheet again in the new key (chords rewritten, nothing painted over).
    if (song.chordpro) sheetStale = true;
    await flush(); refit(); hiRes(); refreshRail(); refreshSec('key');
  }

  // ---------- sizing, zoom and panning ----------
  function fit(keep) {
    const r = stage.getBoundingClientRect();
    if (r.width < 20 || r.height < 20) return;
    const { w: pw, h: ph } = pageSize(song, pi);
    const { band } = composedSize(song, pi);
    if (!bannerReady(song, pi)) refit();   // drawn now, put right once the page has been read
    const sPage = Math.min(r.width / pw, r.height / (ph + band));
    const sWidth = r.width / pw;
    const mode = prefs.fit[orient()];
    const s = mode === 'width' ? sWidth : sPage;
    // remember which point of the page is in the middle, to keep it there
    let cx = 0.5, cy = 0;
    const oldW = disp.w * view.z, oldH = (disp.h + bandPx) * view.z;
    if (keep && oldW) { cx = (r.width / 2 - view.x) / oldW; cy = (r.height / 2 - view.y) / oldH; }
    baseZ = 1;
    disp = { w: Math.floor(pw * s), h: Math.floor(ph * s) };
    bandPx = Math.round(band * s); bandAt = band;
    coverPx = Math.ceil(bannerBottom(song, pi, pw) * s);
    fitPageZ = Math.min(1, sPage / s);
    Object.assign(wrap.style, { width: disp.w + 'px', height: (disp.h + bandPx) + 'px' });
    Object.assign(area.style, { top: bandPx + 'px', height: disp.h + 'px', clipPath: bandPx < 0 ? `inset(${-bandPx}px -100vw -100vh)` : '' });
    Object.assign(beatLayer.style, { top: bandPx + 'px', height: disp.h + 'px' });
    bannerCanvas.style.height = coverPx + 'px';
    bannerCanvas.hidden = !coverPx;
    if (keep && oldW) {
      view.z = Math.max(fitPageZ, Math.min(5, view.z));
      view.x = r.width / 2 - cx * disp.w * view.z;
      view.y = r.height / 2 - cy * (disp.h + bandPx) * view.z;
    } else { view = { z: 1, x: 0, y: 0 }; }
    clampView(); applyView();
    renderTexts(); hiRes(); refreshRail();
  }
  // After a drawing or text box changes: the banner makes room for it, or slides back down.
  function refit() {
    if (!disp.w || editing || g) return;
    if (!bannerReady(song, pi)) { const p = pi; readyBanner(song, p).then(() => { if (p === pi && root.isConnected) refit(); }); return; }
    if (Math.abs(bandAt - composedSize(song, pi).band) > 0.01) fit(true);
  }
  function clampView() {
    const r = stage.getBoundingClientRect();
    const cw = disp.w * view.z, ch = (disp.h + bandPx) * view.z;
    view.x = cw <= r.width ? (r.width - cw) / 2 : Math.min(0, Math.max(r.width - cw, view.x));
    view.y = ch <= r.height ? (r.height - ch) / 2 : Math.min(0, Math.max(r.height - ch, view.y));
  }
  function applyView() { wrap.style.setProperty('--unzoom', 1 / view.z); normal.hidden = view.z <= baseZ + 0.02; if (!normal.hidden) hint.hide(); wrap.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`; barSoon(); }
  function zoomAt(z, px, py) {   // zoom keeping stage point (px,py) still
    z = Math.max(fitPageZ, Math.min(5, z));
    const fx = (px - view.x) / view.z, fy = (py - view.y) / view.z;
    view.z = z; view.x = px - fx * z; view.y = py - fy * z;
    clampView(); applyView();
  }

  // Draw the page, drawings and banner sharp at the current zoom. An iPad short of picture memory draws nothing, so
  // let go of the pages kept only to be quick, try again, then try a smaller picture (v1.90.1).
  const AGAIN = [150, 500, 1200, 1500];   // ms before each new try
  let againT = null, drawnPage = -1;
  function hiRes() {
    if (!disp.w) return;
    clearTimeout(againT);
    const my = ++renderToken;
    const go = async n => {
      try { await drawSheet(my, n === AGAIN.length ? 0.5 : 1); if (my === renderToken) noPage.hidden = true; }
      catch (e) {
        if (my !== renderToken) return;
        console.warn('page', pi + 1, 'try', n + 1, e);
        freePages();
        if (drawnPage !== pi) freeCanvases([pdfCanvas]);   // never another page's words under these graphics
        if (n < AGAIN.length) againT = setTimeout(() => { if (my === renderToken) go(n + 1); }, AGAIN[n]);
        else noPage.hidden = drawnPage === pi;   // the page is there, only less sharp: say nothing
      }
    };
    go(0);
  }
  async function drawSheet(my, sharp) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const res = sharp * Math.min(dpr * Math.max(1, view.z), Math.sqrt(8e6 / Math.max(1, disp.w * (disp.h + Math.max(0, bandPx)))));
    annCanvas.width = Math.round(disp.w * res);
    annCanvas.height = Math.round(disp.h * res);
    redrawAnn();
    if (coverPx) {
      bannerCanvas.width = Math.round(disp.w * res);
      bannerCanvas.height = Math.round(coverPx * res);
      paintBanner();
    }
    const c = await renderPage(song, pi, disp.w * res, { annotations: false });
    if (my !== renderToken) return;
    if (!c.width) throw new Error('the page was let go of');
    drawnPage = -1;
    pdfCanvas.width = c.width; pdfCanvas.height = c.height;
    pdfCanvas.getContext('2d').drawImage(c, 0, 0);
    if (!painted(pdfCanvas)) throw new Error('nothing was drawn');
    drawnPage = pi;
  }
  // A drawn sheet has white paper right to its corner. Short of memory, Safari can also draw nothing without saying so.
  let dot = null;
  function painted(c) {
    dot = dot || h('canvas', { width: 1, height: 1 });
    const x = dot.getContext('2d', { willReadFrequently: true });
    x.clearRect(0, 0, 1, 1); x.drawImage(c, 0, 0, 1, 1, 0, 0, 1, 1);
    return x.getImageData(0, 0, 1, 1).data[3] > 0;
  }
  function paintBanner() {
    const ctx = bannerCanvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, bannerCanvas.width, bannerCanvas.height);
    if (hasBanner(song, pi)) drawBanner(ctx, song, bannerCanvas.width);
  }
  function redrawAnn() {
    const ctx = annCanvas.getContext('2d');
    ctx.clearRect(0, 0, annCanvas.width, annCanvas.height);
    drawAnnotations(ctx, song, pi, annCanvas.width, annCanvas.height, { layer: true, banner: false });
    placePicked();
  }

  // ---------- touch, Pencil and mouse ----------
  const touches = new Map();
  let g = null;          // current gesture
  let penDown = false;
  const stagePt = e => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const pagePt = e => { const r = annCanvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  const onPage = p => p.x >= 0 && p.x <= 1 && p.y >= Math.max(0, coverPx - bandPx) / disp.h && p.y <= 1;   // not on the banner

  // A touch anywhere else ends typing in the banner, so the pedal turns pages again (v1.80.4). The page cancels
  // its touches, so the iPad would leave the cursor in the box.
  root.addEventListener('pointerdown', e => {
    const a = document.activeElement;
    if (a && a.matches('.banner-text') && root.contains(a) && e.target !== a) a.blur();
  }, true);

  stage.addEventListener('pointerdown', e => {
    if (e.target.closest('.ed-panel, .rail-tab, .zoom-pill, .ed-bigpg, .ed-unsaved, .ed-nopage, .mv-bar')) return;   // no drawing starts on the page buttons
    if (e.target.closest('.tbox .del, .pick-del, .beat .del')) return;
    const tbEl = e.target.closest('.tbox, .beat');
    if (tbEl && tbEl.classList.contains('editing')) return;         // typing: let the text box handle it
    if (panel && panel !== 'key' && panel !== 'banner' && !tbEl) closePanel();
    const pen = e.pointerType === 'pen' || e.pointerType === 'mouse';
    if (e.pointerType === 'touch' && penDown) return;                 // palm while the Pencil is down
    if (pen) penDown = e.pointerType === 'pen';
    e.preventDefault();
    stage.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, stagePt(e));
    if (touches.size === 2 && e.pointerType === 'touch') {           // two fingers: zoom and move
      cancelStroke();
      const [a, b] = [...touches.values()];
      g = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: view.z, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v0: { ...view } };
      return;
    }
    if (touches.size > 1) return;
    const p = pagePt(e);
    const sp = stagePt(e);
    const tb = tbEl && (pageAnn(song, pi).texts.find(t => t.id === tbEl.dataset.id) || beatById(tbEl.dataset.id));
    if (tb && e.target.closest('.beat .size')) { snapshot(); g = { type: 'sizebeat', id: e.pointerId, tb, s0: tb.s, moved: false }; return; }
    const draws = pen || prefs.fingerDraw;
    // the selected drawing, or an end of the selected arrow. With Pen chosen, whatever draws keeps drawing.
    const grab = draws && prefs.drawTool === 'pen' ? null : grabPicked(p);
    if (grab) { g = { type: 'move', id: e.pointerId, st: selDrawing(), part: grab, p, p0: [...selDrawing().p], s: sp, moved: false }; return; }
    const drawMode = prefs.mode === 'erase' || (prefs.mode === 'draw' && prefs.drawTool !== 'select');
    if ((!tb || selected !== tb.id) && drawMode && draws && onPage(p)) {   // draw straight over unselected text
      endEdit();
      pick(null);
      snapshot();
      if (prefs.mode === 'erase') { g = { type: 'erase', id: e.pointerId, hit: false }; eraseAt(p.x, p.y); }
      else if (prefs.drawTool === 'arrow') g = { type: 'newarrow', id: e.pointerId, from: p, st: { id: uid(), arrow: true, c: prefs.ink, w: INK_WIDTHS[prefs.width], p: [p.x, p.y, p.x, p.y].map(n => +n.toFixed(5)) } };
      else if (prefs.drawTool === 'circle' || prefs.drawTool === 'oval') g = { type: 'newarrow', id: e.pointerId, from: p, st: { id: uid(), oval: true, ...(prefs.drawTool === 'circle' ? { round: true } : {}), c: prefs.ink, w: INK_WIDTHS[prefs.width], p: ovalPoints(p.x, p.y, p.x, p.y) } };
      else g = { type: 'stroke', id: e.pointerId, st: { c: prefs.ink, w: INK_WIDTHS[prefs.width], p: [+p.x.toFixed(5), +p.y.toFixed(5)] } };
      if (tb && tb.bars) g.beat = tb;
      return;
    }
    g = { type: 'tap', id: e.pointerId, s: sp, p, tb, v0: { ...view }, t: performance.now(), moved: false, pen };
  });

  stage.addEventListener('pointermove', e => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, stagePt(e));
    if (!g) return;
    if (e.pointerId === g.id) g.at = e;
    if (g.type === 'pinch' && touches.size >= 2) {
      const [a, b] = [...touches.values()];
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const z = Math.max(fitPageZ, Math.min(5, g.z0 * Math.hypot(a.x - b.x, a.y - b.y) / g.d0));
      const fx = (g.m0.x - g.v0.x) / g.v0.z, fy = (g.m0.y - g.v0.y) / g.v0.z;
      view.z = z; view.x = m.x - fx * z; view.y = m.y - fy * z;
      clampView(); applyView();
      return;
    }
    if (e.pointerId !== g.id) return;
    if (g.type === 'newarrow') {
      const p = pagePt(e);
      if (g.st.oval) g.st.p = ovalTo(g.st, g.from, p); else { g.st.p[2] = inPage(p.x); g.st.p[3] = inPage(p.y); }
      redrawAnn();
      if (bigEnough(g.st)) drawStroke(annCanvas.getContext('2d'), g.st, annCanvas.width, annCanvas.height);
      return;
    }
    if (g.type === 'move') {
      const sp = stagePt(e), p = pagePt(e);
      if (!g.moved && Math.hypot(sp.x - g.s.x, sp.y - g.s.y) < 4) return;
      if (!g.moved) { g.moved = true; snapshot(); }
      moveDrawing(g, p.x - g.p.x, p.y - g.p.y);
      redrawAnn();
      overPageButton(e);
      return;
    }
    if (g.type === 'stroke' || g.type === 'erase') {
      const r = annCanvas.getBoundingClientRect();
      const evs = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
      for (const ev of evs) {
        const x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
        if (g.type === 'erase') { eraseAt(x, y); continue; }
        const pts = g.st.p, lx = pts[pts.length - 2], ly = pts[pts.length - 1];
        if (Math.hypot((x - lx) * r.width, (y - ly) * r.height) < 1.5) continue;
        pts.push(+x.toFixed(5), +y.toFixed(5));
        const ctx = annCanvas.getContext('2d');
        ctx.strokeStyle = g.st.c; ctx.lineWidth = Math.max(1, g.st.w * annCanvas.width); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(lx * annCanvas.width, ly * annCanvas.height); ctx.lineTo(x * annCanvas.width, y * annCanvas.height); ctx.stroke();
      }
      return;
    }
    if (g.type === 'sizebeat') { resizeBeat(g, e); return; }
    if (g.type === 'tap' || g.type === 'pan' || g.type === 'movebox') {
      const sp = stagePt(e);
      const dx = sp.x - g.s.x, dy = sp.y - g.s.y;
      if (g.type === 'tap' && Math.hypot(dx, dy) > 8) {
        if (g.tb && selected === g.tb.id) { snapshot(); g.type = 'movebox'; if (g.tb.bars) liftBeat(g.tb); wrap.classList.add(g.tb.bars ? 'moving-beat' : 'moving'); g.ox = g.tb.x; g.oy = g.tb.y; }
        else g.type = 'pan';
      }
      if (g.type === 'pan') { view.x = g.v0.x + dx; view.y = g.v0.y + dy; clampView(); applyView(); }
      if (g.type === 'movebox' && g.tb.bars) moveBeat(g, dx, dy);
      else if (g.type === 'movebox') {
        g.tb.x = Math.min(0.98, Math.max(0, g.ox + dx / (disp.w * view.z)));
        g.tb.y = Math.min(0.98, Math.max(0, g.oy + dy / (disp.h * view.z)));
        const el = textLayer.querySelector(`[data-id="${g.tb.id}"]`);
        if (el) { el.style.left = (g.tb.x * disp.w - 4) + 'px'; el.style.top = (g.tb.y * disp.h - 2) + 'px'; }
      }
      if (g.type === 'movebox') overPageButton(e);
    }
  });

  const endPointer = e => {
    if (!touches.has(e.pointerId)) return;
    touches.delete(e.pointerId);
    if (e.pointerType === 'pen') penDown = false;
    if (!g) return;
    barSoon();
    if (g.type === 'pinch') { if (touches.size < 2) { g = null; clearTimeout(hiT); hiT = setTimeout(hiRes, 150); } return; }
    if (e.pointerId !== g.id) return;
    const cur = g; g = null; letGo();
    wrap.classList.remove('moving', 'moving-beat', 'over-banner');
    // a tap, not a line, on a beat chooses it, whatever the tool
    if (cur.beat && e.type !== 'pointercancel' && (cur.st ? (cur.st.arrow || cur.st.oval ? !bigEnough(cur.st) : cur.st.p.length === 2) : !cur.hit)) { undo.pop(); redrawAnn(); tapAt({ tb: cur.beat }); refreshRail(); }
    else if (cur.type === 'stroke') { if (e.type !== 'pointercancel') pageAnn(song, pi).strokes.push(cur.st); else undo.pop(); redrawAnn(); save(); refreshRail(); }
    else if (cur.type === 'newarrow') {
      const ok = e.type !== 'pointercancel', drawn = ok && bigEnough(cur.st);
      if (drawn) { pageAnn(song, pi).strokes.push(cur.st); pick(cur.st); save(); } else undo.pop();
      if (ok && !drawn) { select(null); pick(drawingAt(cur.from)); }     // a tap, not a drag: choose what is under it
      redrawAnn(); refreshRail();
    }
    else if (cur.type === 'move') {
      if (e.type === 'pointercancel') putBack(cur);
      else if (cur.moved) save();
      else pick(drawingAt(cur.p) || cur.st);      // a tap inside the box on another drawing chooses that one
    }
    else if (cur.type === 'erase') { if (!cur.hit) undo.pop(); else save(); refreshRail(); }
    else if (cur.type === 'movebox') { if (cur.tb.bars) dropBeat(cur.tb); else save(); }
    else if (cur.type === 'sizebeat') { if (cur.moved) { fit(true); save(); } else undo.pop(); refreshRail(); }
    else if (cur.type === 'tap' && e.type !== 'pointercancel') tapAt(cur);
  };
  let hiT = null;
  stage.addEventListener('pointerup', endPointer);
  stage.addEventListener('pointercancel', endPointer);
  stage.addEventListener('wheel', e => {          // mouse / trackpad: scroll, ctrl or pinch = zoom
    e.preventDefault();
    if (e.ctrlKey) { const sp = stagePt(e); zoomAt(view.z * Math.exp(-e.deltaY / 200), sp.x, sp.y); clearTimeout(hiT); hiT = setTimeout(hiRes, 200); }
    else { view.x -= e.deltaX; view.y -= e.deltaY; clampView(); applyView(); }
  }, { passive: false });
  stage.addEventListener('contextmenu', e => e.preventDefault());

  function tapAt(t) {
    if (t.tb) {                                      // tap on a text box: select, then tap again to type
      if (selected !== t.tb.id) select(t.tb.id); else if (t.tb.bars) editBeat(t.tb); else startEdit(t.tb.id);
      return;
    }
    if (editing || selected) { endEdit(); select(null); return; }
    if (prefs.mode === 'draw') { pick(drawingAt(t.p)); return; }
    if (prefs.mode === 'text' && onPage(t.p)) addText(t.p.x, t.p.y);
  }

  function cancelStroke() {
    letGo(); barSoon();
    if (g && g.type === 'newarrow') { undo.pop(); g = null; redrawAnn(); refreshRail(); }
    if (g && g.type === 'move') { const cur = g; g = null; putBack(cur); }
    if (g && (g.type === 'stroke' || g.type === 'erase')) { if (g.type === 'stroke' || !g.hit) undo.pop(); g = null; redrawAnn(); refreshRail(); }
    if (g && (g.type === 'sizebeat' || (g.type === 'movebox' && g.tb.bars))) { g = null; wrap.classList.remove('moving-beat', 'over-banner'); restore(undo.pop()); return; }
    if (g && g.type === 'movebox') { g = null; wrap.classList.remove('moving'); renderTexts(); save(); }
  }

  // ---------- selecting and moving drawings and arrows ----------
  const selDrawing = () => (picked && pageAnn(song, pi).strokes.includes(picked) ? picked : null);
  const inPage = n => +Math.min(1, Math.max(0, n)).toFixed(5);
  const onScreen = (x, y) => [x * disp.w * view.z, y * disp.h * view.z];
  const arrowLen = st => { const [ax, ay] = onScreen(st.p[0], st.p[1]), [bx, by] = onScreen(st.p[2], st.p[3]); return Math.hypot(bx - ax, by - ay); };
  const arrowLong = st => arrowLen(st) >= 14;      // shorter is a tap, not an arrow
  const bigEnough = st => { if (!st.oval) return arrowLong(st); const b = boxOf(st.p), [w, tall] = onScreen(b.x1 - b.x0, b.y1 - b.y0); return Math.max(w, tall) >= 14; };
  // A circle or ellipse from the corner `from` to the finger. A circle is round on every page shape, and stops at the page's edge.
  function ovalTo(st, from, p) {
    const x0 = inPage(from.x), y0 = inPage(from.y);
    let x = inPage(p.x), y = inPage(p.y);
    if (st.round) {
      const sx = p.x < x0 ? -1 : 1, sy = p.y < y0 ? -1 : 1;
      const d = Math.min(Math.max(Math.abs(p.x - x0) * disp.w, Math.abs(p.y - y0) * disp.h), (sx < 0 ? x0 : 1 - x0) * disp.w, (sy < 0 ? y0 : 1 - y0) * disp.h);
      x = x0 + sx * d / disp.w; y = y0 + sy * d / disp.h;
    }
    return ovalPoints(x0, y0, x, y);
  }
  // Screen distance from a point on the page to one piece of a line
  function toLine(p, x0, y0, x1, y1) {
    const [px, py] = onScreen(p.x, p.y), [ax, ay] = onScreen(x0, y0), [bx, by] = onScreen(x1, y1);
    const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }
  // How far a drawing is from a point, and the box around it (as fractions of the page)
  function awayFrom(p, st) {
    const q = outline(st);
    let d = Infinity;
    for (let k = 0; k < q.length; k += 2) d = Math.min(d, toLine(p, ...q.slice(Math.max(0, k - 2), k + 2), ...(k ? [] : q.slice(0, 2))));
    return d;
  }
  function boxOf(p) {
    const xs = p.filter((n, k) => !(k % 2)), ys = p.filter((n, k) => k % 2);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  }
  const BOX_PAD = 12;      // screen pixels between a drawing and its box
  let bendAt = { x: 0, y: 0 };      // where the button that curves the selected arrow is, as fractions of the page
  // Which part of the selected one is under the finger: 'tail', 'head', 'bend', 'size', 'all' or null
  function grabPicked(p) {
    const st = selDrawing();
    if (!st) return null;
    if (!st.arrow) {       // anywhere in its box, so a circle can be held by its middle
      const b = boxOf(st.p), [x, y] = onScreen(p.x, p.y), [x0, y0] = onScreen(b.x0, b.y0), [x1, y1] = onScreen(b.x1, b.y1);
      if (st.oval && Math.hypot(x - x1 - BOX_PAD, y - y1 - BOX_PAD) <= 22) return 'size';
      return x >= x0 - BOX_PAD && x <= x1 + BOX_PAD && y >= y0 - BOX_PAD && y <= y1 + BOX_PAD ? 'all' : null;
    }
    const reach = Math.max(10, Math.min(26, arrowLen(st) / 3));    // on a short arrow, leave a middle to hold
    const tail = toLine(p, st.p[0], st.p[1], st.p[0], st.p[1]), head = toLine(p, st.p[2], st.p[3], st.p[2], st.p[3]);
    if (toLine(p, bendAt.x, bendAt.y, bendAt.x, bendAt.y) <= 22) return 'bend';
    if (Math.min(tail, head) <= reach) return head <= tail ? 'head' : 'tail';
    return awayFrom(p, st) <= 18 ? 'all' : null;
  }
  // The drawing or arrow under a tap: the closest one, the newest if they cross there
  function drawingAt(p) {
    let best = null, near = 18;
    for (const st of pageAnn(song, pi).strokes) { const d = awayFrom(p, st); if (d <= near) { best = st; near = d; } }
    return best;
  }
  function moveDrawing({ st, part, p0 }, dx, dy) {
    if (part === 'all') {       // keep all of it on the page, so it never changes shape. A line drawn past the edge may stay there.
      const keep = (d, lo, hi) => Math.min(Math.max(0, 1 - hi), Math.max(Math.min(0, -lo), d)), b = boxOf(outline({ ...st, p: p0 }));
      dx = keep(dx, b.x0, b.x1); dy = keep(dy, b.y0, b.y1);
      st.p = p0.map((n, k) => +(n + (k % 2 ? dy : dx)).toFixed(5));
      return;
    }
    if (part === 'size') {
      const b = boxOf(p0), least = 12 / view.z;
      st.p = ovalTo(st, { x: b.x0, y: b.y0 }, { x: Math.max(b.x0 + least / disp.w, b.x1 + dx), y: Math.max(b.y0 + least / disp.h, b.y1 + dy) });
      return;
    }
    const ends = p0.slice(0, 4), curved = p0.length >= 6;
    if (part === 'bend') {      // the middle of the arrow follows the finger. Close to straight is straight.
      const [mx, my] = curved ? p0.slice(4) : [(ends[0] + ends[2]) / 2, (ends[1] + ends[3]) / 2], m = [inPage(mx + dx), inPage(my + dy)];
      st.p = toLine({ x: m[0], y: m[1] }, ...ends) < 6 ? ends : [...ends, ...m];
      return;
    }
    const next = ends.map((n, k) => ((part === 'tail') === (k < 2) ? inPage(n + (k % 2 ? dy : dx)) : n));
    if (!arrowLong({ p: next })) return;      // an end can't be dropped on the other end
    if (curved) {               // the curve turns and stretches with the arrow
      const at = (p, k) => [p[k] * disp.w, p[k + 1] * disp.h], [a, b, m, a2, b2] = [at(p0, 0), at(p0, 2), at(p0, 4), at(next, 0), at(next, 2)];
      const ux = b[0] - a[0], uy = b[1] - a[1], vx = b2[0] - a2[0], vy = b2[1] - a2[1], n = ux * ux + uy * uy || 1, qx = m[0] - a[0], qy = m[1] - a[1];
      const s = (qx * ux + qy * uy) / n, t = (qy * ux - qx * uy) / n;
      next.push(inPage((a2[0] + s * vx - t * vy) / disp.w), inPage((a2[1] + s * vy + t * vx) / disp.h));
    }
    st.p = next;
  }
  function putBack(cur) {
    if (cur.turned) { restore(undo.pop()); return; }      // it is on another page by now
    if (cur.moved) { cur.st.p = cur.p0; undo.pop(); }
    redrawAnn(); refreshRail();
  }
  function pick(st) {
    if (picked === st) return;
    if (st) { endEdit(); select(null); }
    picked = st;
    placePicked();
    if (prefs.mode === 'draw' || panel === 'draw') refreshOpts();
  }
  function placePicked() {
    const st = selDrawing();
    pickLayer.hidden = !st; barSoon();
    if (!st) return;
    pickLayer.classList.toggle('arrow', !!st.arrow); pickLayer.classList.toggle('oval', !!st.oval);
    pickDel.setAttribute('aria-label', st.arrow ? 'Delete arrow' : st.oval ? (st.round ? 'Delete circle' : 'Delete ellipse') : 'Delete drawing');
    const at = (el, x, y) => { el.style.left = x + 'px'; el.style.top = y + 'px'; };
    if (!st.arrow) {
      const b = boxOf(st.p), pad = BOX_PAD / view.z, off = 34 / view.z, x = b.x0 * disp.w - pad, y = b.y0 * disp.h - pad, x2 = b.x1 * disp.w + pad, y2 = b.y1 * disp.h + pad;
      at(pickBox, x, y); pickBox.style.width = (x2 - x) + 'px'; pickBox.style.height = (y2 - y) + 'px';
      at(pickSize, x2, y2);
      // the bin goes outside the box, above its right corner; below it at the top of the sheet
      at(pickDel, Math.max(off, Math.min(disp.w - off, x2 - 10 / view.z)), y - off < Math.max(0, coverPx - bandPx) + off ? Math.min(disp.h - off, y2 + off) : y - off);
      return;
    }
    const [x0, y0, x1, y1] = [st.p[0] * disp.w, st.p[1] * disp.h, st.p[2] * disp.w, st.p[3] * disp.h];
    at(arrowEnds[0], x0, y0); at(arrowEnds[1], x1, y1);
    // the bin sits beside the middle, on the side with more room, and the button that curves it on the other side
    const long = Math.hypot(x1 - x0, y1 - y0) || 1, off = 48 / view.z;
    let nx = -(y1 - y0) / long, ny = (x1 - x0) / long;
    const curved = st.p.length >= 6, mx = curved ? st.p[4] * disp.w : (x0 + x1) / 2, my = curved ? st.p[5] * disp.h : (y0 + y1) / 2;
    if (nx * (disp.w / 2 - mx) + ny * (disp.h / 2 - my) < 0) { nx = -nx; ny = -ny; }
    let bx = mx - nx * off, by = my - ny * off, dx = mx + nx * off, dy = my + ny * off;
    const edge = 20 / view.z, top = Math.max(0, coverPx - bandPx);
    if (bx < edge || by < top + edge || bx > disp.w - edge || by > disp.h - edge) {      // no room there: next to the bin
      const ux = (x1 - x0) / long * 24 / view.z, uy = (y1 - y0) / long * 24 / view.z;
      bx = dx - ux; by = dy - uy; dx += ux; dy += uy;
    }
    at(pickDel, dx, dy); at(pickBend, bx, by);
    bendAt = { x: bx / disp.w, y: by / disp.h };
  }
  function removePicked() {
    const a = pageAnn(song, pi), st = selDrawing();
    if (!st) return;
    snapshot();
    a.strokes = a.strokes.filter(s => s !== st);
    pick(null);
    redrawAnn(); save(); refreshRail();
  }

  // ---------- text boxes ----------
  const selTb = () => selected && pageAnn(song, pi).texts.find(t => t.id === selected);

  function renderTexts() {
    renderBeats(); barSoon();
    const texts = pageAnn(song, pi).texts;
    // The box being typed in stays on the page and is only restyled: taking it out, even for a moment, drops the
    // cursor. This runs whenever the space for the page changes, such as when a keyboard connects (v1.80.4).
    const typing = editing ? texts.findIndex(t => t.id === editing) : -1;
    const el = typing < 0 ? null : textLayer.querySelector(`[data-id="${editing}"]`);
    if (!el) { textLayer.replaceChildren(...texts.map(textEl)); return; }
    for (const other of [...textLayer.children]) if (other !== el) other.remove();
    el.before(...texts.slice(0, typing).map(textEl));
    el.after(...texts.slice(typing + 1).map(textEl));
    placeText(el, texts[typing]);
  }
  function placeText(el, tb) {
    el.classList.toggle('halo', tb.halo !== false);
    Object.assign(el.style, { left: (tb.x * disp.w - 4) + 'px', top: (tb.y * disp.h - 2) + 'px', fontSize: (tb.s * disp.w) + 'px', color: tb.c });
  }
  function textEl(tb) {
    const tx = h('span', { class: 'tx', spellcheck: 'false', autocapitalize: 'sentences' });
    tx.textContent = tb.t;
    const del = h('button', { class: 'del', 'aria-label': 'Delete text', onclick: e => { e.stopPropagation(); removeText(tb.id); } }, svg('trash'));
    const el = h('div', { class: 'tbox' + (tb.id === selected ? ' sel' : '') + (tb.id === editing ? ' editing' : ''), 'data-id': tb.id }, del, tx);
    placeText(el, tb);
    tx.addEventListener('input', () => { tb.t = tx.innerText.replace(/\n$/, ''); save(); });
    tx.addEventListener('blur', () => { if (editing === tb.id) endEdit(); });
    return el;
  }
  function select(id) {
    if (selected === id) return;
    if (id) pick(null);
    const prev = selected;
    selected = id;
    if (prev) { const old = pageAnn(song, pi).texts.find(t => t.id === prev); if (old && !old.t.trim()) { removeText(prev, true); return; } }
    wrap.querySelectorAll('.tbox, .beat').forEach(el => el.classList.toggle('sel', el.dataset.id === id));
    barSoon();
    if (prefs.mode === 'text' || panel === 'text') refreshOpts();
  }
  let editBefore = null;
  function startEdit(id) {
    if (editing === id) return;
    endEdit();
    select(id);
    editing = id;
    editBefore = now();
    const el = textLayer.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    el.classList.add('editing');
    const tx = el.querySelector('.tx');
    tx.contentEditable = 'plaintext-only';
    if (tx.contentEditable !== 'plaintext-only') tx.contentEditable = 'true';
    tx.focus();
    const r = document.createRange(); r.selectNodeContents(tx); r.collapse(false);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  function endEdit() {
    if (!editing) return;
    const id = editing; editing = null;
    const el = textLayer.querySelector(`[data-id="${id}"]`);
    if (el) { el.classList.remove('editing'); const tx = el.querySelector('.tx'); tx.contentEditable = 'false'; if (document.activeElement === tx) tx.blur(); }
    const tb = pageAnn(song, pi).texts.find(t => t.id === id);
    if (editBefore && editBefore.a !== JSON.stringify(pageAnn(song, pi))) { undo.push(editBefore); refreshRail(); }
    editBefore = null;
    if (tb && !tb.t.trim()) removeText(id, true);
    save();
  }
  function addText(x, y) {
    snapshot();
    pick(null);
    const tb = { id: uid(), x, y, t: '', c: prefs.ink, s: TEXT_SIZES[prefs.textSize], halo: prefs.halo };
    pageAnn(song, pi).texts.push(tb);
    selected = tb.id;
    renderTexts();
    startEdit(tb.id);
    editBefore = null;     // the add itself is already on the undo stack
    if (prefs.mode === 'text' || panel === 'text') refreshOpts();
  }
  function removeText(id, silent) {
    const a = pageAnn(song, pi);
    const tb = a.texts.find(t => t.id === id);
    if (!tb) return;
    if (!silent && tb.t.trim()) snapshot();
    if (editing === id) editing = null;
    a.texts = a.texts.filter(t => t.id !== id);
    if (selected === id) selected = null;
    renderTexts(); save(); refreshRail();
    if (prefs.mode === 'text' || panel === 'text') refreshOpts();
  }

  // ---------- beats (v1.81.0) ----------
  const pageBeats = () => pageAnn(song, pi).beats || [];
  const beatById = id => pageBeats().find(b => b.id === id) || (hasBanner(song, pi) && bannerBeats().find(b => b.id === id)) || null;
  const onBanner = b => bannerBeats().includes(b);
  // The lists are only kept while they hold something, so opening a song never counts as a change
  function setPageBeats(list) { const a = pageAnn(song, pi); if (list.length) a.beats = list; else delete a.beats; }
  function setBannerBeats(list) { if (list.length) song.banner.beats = list; else if (song.banner) delete song.banner.beats; }
  function dropFrom(b) { if (onBanner(b)) setBannerBeats(bannerBeats().filter(q => q !== b)); else setPageBeats(pageBeats().filter(q => q !== b)); }

  function renderBeats() {
    if (!disp.w) return;
    const held = hasBanner(song, pi) ? screenLayout(song, disp.w).beats : [];
    beatLayer.replaceChildren(...pageBeats().map(b => beatEl(b)), ...held.map(q => beatEl(q.beat, q)));
  }
  // held: where it is on the banner, which draws it itself
  function beatEl(b, held) {
    const el = h('div', { class: 'beat' + (b.id === selected ? ' sel' : ''), 'data-id': b.id, role: 'img', 'aria-label': 'Beat' }, held ? null : beatSvg(b),
      h('button', { class: 'del', 'aria-label': 'Delete beat', onclick: e => { e.stopPropagation(); removeBeat(b); } }, svg('trash')), h('i', { class: 'size' }));
    placeBeat(el, b, held);
    return el;
  }
  function placeBeat(el, b, held) {
    const { w, h: tall } = held || beatSize(b, disp.w);
    el.classList.toggle('held', !!held);
    el.classList.toggle('at-top', (held ? held.y : b.y * disp.h + bandPx) < 44);      // no room for the bin above it
    Object.assign(el.style, { left: (held ? held.x : b.x * disp.w) + 'px', top: (held ? held.y - bandPx : b.y * disp.h) + 'px', width: w + 'px', height: tall + 'px' });
  }
  // Its size and place, kept on the page
  function keepIn(b, top = 0) {
    const f = beatSize(b, disp.w);
    b.x = Math.max(0, Math.min(1 - f.w / disp.w, b.x));
    b.y = Math.max(top, Math.min(1 - f.h / disp.h, b.y));
  }
  function liftBeat(b) {      // off the banner and into the hand
    if (!onBanner(b)) return;
    const q = screenLayout(song, disp.w).beats.find(p => p.beat === b);
    dropFrom(b);
    b.x = q.x / disp.w; b.y = (q.y - bandPx) / disp.h;
    setPageBeats([...pageBeats(), b]);
    paintBanner(); renderBeats();
  }
  const overBanner = b => coverPx > 0 && b.y * disp.h + bandPx + beatSize(b, disp.w).h / 2 < coverPx;
  function moveBeat(m, dx, dy) {
    m.tb.x = m.ox + dx / (disp.w * view.z); m.tb.y = m.oy + dy / (disp.h * view.z);
    keepIn(m.tb, coverPx ? -bandPx / disp.h : 0);
    wrap.classList.toggle('over-banner', overBanner(m.tb));
    const el = beatLayer.querySelector(`[data-id="${m.tb.id}"]`);
    if (el) placeBeat(el, m.tb);
  }
  function dropBeat(b) {
    if (overBanner(b)) { dropFrom(b); b.y = 0; setBannerBeats([...bannerBeats(), b]); } else keepIn(b);
    fit(true); save(); refreshRail();
  }
  function resizeBeat(m, e) {      // the corner follows the finger, and the shape stays the same
    const el = beatLayer.querySelector(`[data-id="${m.tb.id}"]`), r = el.getBoundingClientRect();
    if (!m.box) Object.assign(m, { box: { x: r.left, y: r.top, w: r.width, h: r.height }, from: { x: e.clientX, y: e.clientY } });
    const { box, from } = m, dx = e.clientX - from.x, dy = e.clientY - from.y;
    if (!m.moved && Math.hypot(dx, dy) < 4) return;
    m.moved = true;
    const k = 1 + (dx * box.w + dy * box.h) / (box.w ** 2 + box.h ** 2), b = m.tb, held = onBanner(b);
    b.s = m.s0;
    const widest = held ? MAX_SIZE : b.s * (1 - b.x) / (beatSize(b, disp.w).w / disp.w);
    b.s = +Math.max(MIN_SIZE, Math.min(MAX_SIZE, widest, m.s0 * k)).toFixed(6);
    if (held) { paintBanner(); placeBeat(el, b, screenLayout(song, disp.w).beats.find(q => q.beat === b)); } else placeBeat(el, b);
  }
  function removeBeat(b) {
    snapshot();
    dropFrom(b);
    if (selected === b.id) selected = null;
    fit(true); save(); refreshRail();
  }
  // ---------- to another page (v1.84.0, Muz) ----------
  // The selected drawing, text box or beat, and the list it is in. One on the banner belongs to no page.
  function chosen() {
    const it = selDrawing() || selTb() || pageBeats().find(b => b.id === selected);
    return it ? { it, kind: it.bars ? 'beats' : it.p ? 'strokes' : 'texts' } : null;
  }
  // ---------- a copy (v1.88.0, Muz) ----------
  // Of the selected item, a beat on the banner too. It is put beside the first one, on the page and in sight, selected
  // and ready to drag. The two have nothing to do with each other after that.
  const chosenToo = () => chosen() || bannerBeats().filter(b => b.id === selected).map(it => ({ it, kind: 'beats', held: true }))[0] || null;
  function copyIt() {
    endEdit();
    const c = chosenToo();
    if (!c || g) return;
    snapshot();
    const q = structuredClone(c.it), top = Math.max(0, coverPx - bandPx) / disp.h, z = view.z, r = stage.getBoundingClientRect();
    if (q.id) q.id = uid();
    if (c.held) {                      // from the banner: under it, on this page
      q.x = screenLayout(song, disp.w).beats.find(p => p.beat === c.it).x / disp.w; q.y = top + 0.01;
    } else {
      let b;
      if (c.kind === 'strokes') { const k = boxOf(outline(q)); b = { x: k.x0, y: k.y0, w: k.x1 - k.x0, h: k.y1 - k.y0 }; }
      else if (c.kind === 'beats') { const k = beatSize(q, disp.w); b = { x: q.x, y: q.y, w: k.w / disp.w, h: k.h / disp.h }; }
      else { const el = wrap.querySelector(`.tbox[data-id="${c.it.id}"]`); b = { x: q.x, y: q.y, w: el.offsetWidth / disp.w, h: el.offsetHeight / disp.h }; }
      // the part of the page that is in sight
      const x0 = Math.max(0, -view.x / (disp.w * z)), x1 = Math.min(1, (r.width - view.x) / (disp.w * z)), y0 = Math.max(top, (-view.y / z - bandPx) / disp.h), y1 = Math.min(1, ((r.height - view.y) / z - bandPx) / disp.h);
      const gap = 0.012, nudge = 0.03, side = b.y + b.h > 0.9 ? -nudge : nudge;
      const [dx, dy] = [[0, b.h + gap], [0, -b.h - gap], [b.w + gap, 0], [-b.w - gap, 0]].find(([p, s]) => b.x + p >= x0 && b.x + b.w + p <= x1 && b.y + s >= y0 && b.y + b.h + s <= y1) || [0, side];
      if (c.kind === 'strokes') q.p = q.p.map((n, k) => inPage(n + (k % 2 ? dy : dx)));
      else { q.x = Math.max(0, q.x + dx); q.y = Math.max(0, q.y + dy); }
    }
    if (c.kind === 'beats') { keepIn(q); setPageBeats([...pageBeats(), q]); selected = q.id; fit(true); }
    else if (c.kind === 'texts') { q.y = Math.min(0.98, q.y); pageAnn(song, pi).texts.push(q); renderTexts(); select(q.id); }
    else { pageAnn(song, pi).strokes.push(q); redrawAnn(); pick(q); }
    save(); refreshRail(); barSoon();
    toast('Copied. Drag the copy to where you want it.');
  }
  // Turns to page n with an item in hand. It leaves one page and joins the other in one go, so a save can never
  // catch it on neither. The step to undo is the last one on the list, and has to know both pages.
  function takeTo(n, { it, kind }) {
    const u = undo[undo.length - 1], from = pageAnn(song, pi), to = pageAnn(song, n), a = pageSize(song, pi), b = pageSize(song, n);
    if (n !== u.pi && !u.also.some(q => q.pi === n)) u.also.push({ pi: n, a: JSON.stringify(to) });
    from[kind] = from[kind].filter(q => q !== it);
    if (kind === 'beats' && !from.beats.length) delete from.beats;
    to[kind] = [...(to[kind] || []), it];
    const whole = view.z <= fitPageZ + 0.002;
    pi = n;
    fit(true);                       // the same part of the page and the same zoom, so it stays where the eye is
    if (whole && view.z !== fitPageZ) { view.z = fitPageZ; clampView(); applyView(); hiRes(); }
    return (a.h / a.w) / (b.h / b.w);          // how much further down the page the same distance is
  }
  // The same drawing on a page of another shape: not stretched, and all of it on the page
  function reshape(p, k) {
    if (Math.abs(k - 1) < 0.001) return p;
    const b = boxOf(p), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, f = Math.min(1, 1 / Math.max(1e-6, (b.y1 - b.y0) * k));
    const keep = (c, half) => Math.min(1 - half, Math.max(half, c)), x = keep(cx, (b.x1 - b.x0) * f / 2), y = keep(cy, (b.y1 - b.y0) * k * f / 2);
    return p.map((q, j) => inPage(j % 2 ? y + (q - cy) * k * f : x + (q - cx) * f));
  }
  function sendTo(n) {               // the buttons beside the bin
    endEdit();
    const c = chosen();
    if (!c || g || n < 0 || n >= song.pageCount) return;
    snapshot();
    const k = takeTo(n, c);
    if (c.kind === 'strokes') { c.it.p = reshape(c.it.p, k); redrawAnn(); }
    if (c.kind === 'beats') { keepIn(c.it); renderBeats(); }
    save(); refreshRail();
    toast(`Moved to page ${n + 1}`);
  }
  // Something is being dragged, and can go along when the page turns
  const carrying = () => !!g && !!g.at && (g.type === 'movebox' || (g.type === 'move' && g.part === 'all' && g.moved));
  function carryTo(n) {
    const c = chosen();
    if (!c || n < 0 || n >= song.pageCount || n === pi) return;
    // where on the item the finger is, in page fractions, so it is still there on the new page
    const spot = s => [(s.x - view.x) / (disp.w * view.z), ((s.y - view.y) / view.z - bandPx) / disp.h];
    if (g.type === 'movebox') {
      const [x, y] = spot(g.s), dx = x - g.ox, dy = y - g.oy, k = takeTo(n, c);
      g.s = stagePt(g.at);
      const [x2, y2] = spot(g.s);
      g.ox = x2 - dx; g.oy = y2 - dy * k;
      if (c.kind === 'beats') moveBeat(g, 0, 0);
      else { c.it.x = Math.min(0.98, Math.max(0, g.ox)); c.it.y = Math.min(0.98, Math.max(0, g.oy)); renderTexts(); }
    } else {
      const was = boxOf(g.p0), k = takeTo(n, c);
      g.p0 = reshape(g.p0, k);
      const b = boxOf(g.p0), p = pagePt(g.at), f = (b.x1 - b.x0) / ((was.x1 - was.x0) || 1) || 1;
      g.p = { x: (b.x0 + b.x1) / 2 + (g.p.x - (was.x0 + was.x1) / 2) * f, y: (b.y0 + b.y1) / 2 + (g.p.y - (was.y0 + was.y1) / 2) * k * f };
      moveDrawing(g, p.x - g.p.x, p.y - g.p.y);
      redrawAnn();
    }
    g.turned = true;
  }
  // Held on a blue page button for a moment: the page turns with the item still in hand. The buttons sit over the
  // sheet's edges, so passing over one does nothing. For yet another page, come off the button and back.
  const HOLD = 550;
  let holdOn = null, holdT = null;
  function overPageButton(e) {
    stage.classList.toggle('carrying', carrying());
    if (!moveBar.hidden) barSoon();
    const on = carrying() && [bigPrev, bigNext].find(b => { const r = b.getBoundingClientRect(); return !b.hidden && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; }) || null;
    if (on === holdOn) return;
    notHeld();
    holdOn = on;
    if (!on) return;
    on.classList.add('hold');
    holdT = setTimeout(() => { on.classList.remove('hold'); if (carrying()) carryTo(pi + (on === bigNext ? 1 : -1)); }, HOLD);
  }
  function notHeld() { clearTimeout(holdT); if (holdOn) holdOn.classList.remove('hold'); holdOn = null; }
  function letGo() { notHeld(); stage.classList.remove('carrying'); }

  // The buttons go where they cover least: beside, above or below the bin, and never off the screen.
  let barT = 0;
  function barSoon() { if (!barT) barT = requestAnimationFrame(() => { barT = 0; placeBar(); }); }
  function placeBar() {
    const c = !editing && !(g && g.type !== 'tap') && root.isConnected ? chosenToo() : null;
    const el = c && (c.kind === 'strokes' ? pickLayer : wrap.querySelector(`.tbox[data-id="${c.it.id}"], .beat[data-id="${c.it.id}"]`));
    const bin = el && el.querySelector('.del, .pick-del');
    moveBar.hidden = !bin;
    if (!bin) return;
    const to = c.held ? [] : [pi - 1, pi + 1].filter(n => n >= 0 && n < song.pageCount);
    if (moveBar.dataset.to !== to.join()) {
      moveBar.dataset.to = to.join();
      moveBar.replaceChildren(h('button', { 'aria-label': 'Copy it', onclick: copyIt }, 'Copy'), ...to.map(n => h('button', { 'aria-label': `Move to page ${n + 1}`, onclick: () => sendTo(n) }, n < pi ? `‹ To page ${n + 1}` : `To page ${n + 1} ›`)));
    }
    const s = stage.getBoundingClientRect(), rect = q => { const r = q.getBoundingClientRect(); return { x: r.left - s.left, y: r.top - s.top, w: r.width, h: r.height }; };
    const { w, h: tall } = rect(moveBar), b = rect(bin), gap = 8;
    const body = c.kind !== 'strokes' ? [rect(el)] : c.it.arrow ? arrowEnds.map(rect) : [rect(pickBox)];
    if (c.it.arrow) {
      const l = outline(c.it), r = rect(pickLayer), size = body[0].w, along = l.length > 4 ? l : [.25, .5, .75].flatMap(t => [l[0] + (l[2] - l[0]) * t, l[1] + (l[3] - l[1]) * t]);
      for (let k = 0; k < along.length; k += 2) body.push({ x: r.x + along[k] * r.w - size / 2, y: r.y + along[k + 1] * r.h - size / 2, w: size, h: size });
      body.push(rect(pickBend));
    }
    if (c.it.oval) body.push(rect(pickSize));
    if (body.slice(0, 2).every(r => r.x > s.width || r.y > s.height || r.x + r.w < 0 || r.y + r.h < 0)) { moveBar.hidden = true; return; }      // out of sight
    const near = [b, ...body, ...[...el.querySelectorAll('.size'), bigPrev, bigNext].filter(q => !q.hidden).map(rect)];
    const covers = (x, y) => near.reduce((n, r) => n + Math.max(0, Math.min(x + w, r.x + r.w) - Math.max(x, r.x)) * Math.max(0, Math.min(y + tall, r.y + r.h) - Math.max(y, r.y)), 0);
    const mid = b.y + (b.h - tall) / 2, right = b.x + b.w, low = Math.max(...body.map(r => r.y + r.h)) + 26;
    let best = null;
    for (let [x, y] of [[b.x - gap - w, mid], [right + gap, mid], [right - w, b.y - gap - tall], [b.x, b.y - gap - tall], [right - w, b.y + b.h + gap], [b.x, b.y + b.h + gap], [body[0].x, low]]) {
      x = Math.max(gap, Math.min(s.width - w - gap, x)); y = Math.max(gap, Math.min(s.height - tall - gap, y));
      const n = covers(x, y);
      if (!best || n < best.n) best = { x, y, n };
    }
    moveBar.style.transform = `translate(${Math.round(best.x)}px, ${Math.round(best.y)}px)`;
  }

  let beatEd = null;
  // place(beat, where): puts it where it goes on the sheet. The editor's music window shows it there while it is made.
  function openBeat(b, isNew, held, onDone, place) {
    endEdit(); closePanel();
    if (beatEd) return;
    stage.inert = rail.inert = true;
    beatEd = openBeatEditor(root, b, { isNew, held, onDone,
      view: (onFull, onMove) => beatView({ song, page: pi, isNew, onFull, onMove, place: (q, where) => { q = { ...q }; place(q, where); return q; } }),
      onClose: () => { beatEd = null; stage.inert = rail.inert = false; if (root.isConnected) listen(); } });
  }
  function newBeat() {
    select(null); pick(null);
    const r = stage.getBoundingClientRect(), at = (px, off, size) => Math.min(1, Math.max(0, (px - off) / (size * view.z)));
    const b = { id: uid(), x: 0, y: at(r.height / 2, view.y + bandPx * view.z, disp.h), s: BEAT_SIZES.m, c: '#111111', box: false, sig: true, ts: [4, 4], grp: null, ...(prefs.beat || {}), bars: [] };
    const middle = at(r.width / 2, view.x, disp.w);
    const place = (q, where) => {
      const w = beatSize(q, disp.w).w / disp.w;
      if (w > 0.96) q.s *= 0.96 / w;         // a long one is made to fit the page
      if (where.set) { keepIn(q); return; }  // dragged into place while it was made (v1.85.0)
      q.x = middle - beatSize(q, disp.w).w / disp.w / 2;
      keepIn(q, Math.max(0, coverPx - bandPx) / disp.h);
    };
    openBeat(b, true, false, (out, where) => {
      snapshot();
      if (where.held) { out.y = 0; setBannerBeats([...bannerBeats(), out]); } else { place(out, where); setPageBeats([...pageBeats(), out]); }
      selected = out.id;
      prefs.beat = { c: out.c, box: out.box, sig: out.sig, ts: out.ts, grp: out.grp }; savePrefs();
      if (where.held) fit(true); else renderBeats();
      save(); refreshRail();
      if (!where.set) toast('Drag it to where you want it. Drag the corner to change its size.');
    }, place);
  }
  function editBeat(b) {
    const held = onBanner(b), place = q => { const f = beatSize(q, disp.w).w / disp.w; if (f > 1) q.s /= f; keepIn(q); };
    openBeat(b, false, held, (out, where) => {
      if (isEmpty(out)) { removeBeat(b); return; }
      snapshot();
      for (const k of Object.keys(b)) if (!(k in out)) delete b[k];      // such as a repeat taken off
      Object.assign(b, out);
      if (where.held !== held) { dropFrom(b); if (where.held) setBannerBeats([...bannerBeats(), b]); else setPageBeats([...pageBeats(), b]); }
      if (where.held) b.y = 0; else place(b);
      selected = b.id;
      fit(true); save(); refreshRail();
    }, place);
  }

  function eraseAt(x, y) {
    const a = pageAnn(song, pi);
    const before = a.strokes.length;
    a.strokes = a.strokes.filter(st => {
      if (st.arrow || st.oval) return awayFrom({ x, y }, st) >= 14 + st.w * disp.w * view.z / 2;
      for (let k = 0; k < st.p.length; k += 2) {
        if (Math.hypot((st.p[k] - x) * disp.w, (st.p[k + 1] - y) * disp.h) < 14 / view.z + st.w * disp.w / 2) return false;
      }
      return true;
    });
    if (a.strokes.length !== before) { g.hit = true; redrawAnn(); }
  }

  function doUndo() {
    endEdit();
    const u = undo.pop();
    if (!u) return;
    restore(u);
  }
  function restore(u) {
    const banner = u.b !== JSON.stringify(bannerBeats());
    for (const q of [u, ...u.also]) song.ann[q.pi] = JSON.parse(q.a);
    setBannerBeats(JSON.parse(u.b));
    selected = null; pick(null);
    if (u.pi !== pi) { pi = u.pi; fit(false); } else { redrawAnn(); renderTexts(); if (banner) fit(true); }
    save(); refreshRail();
  }

  // Each tool clears only its own thing on this page (Muz, v1.78.0): Draw and Erase the drawings, Text the text boxes
  async function clearKind(kind) {
    endEdit();
    const text = kind === 'texts', n = pageAnn(song, pi)[kind].length;
    if (!n) { toast(text ? 'No text on this page' : 'No drawings on this page'); return; }
    if (!await (text
      ? confirmBox('Clear all text on this page?', `Removes ${n === 1 ? 'the text box' : `all ${n} text boxes`} on this page. Drawings and the banner stay. You can undo.`, 'Clear text', true)
      : confirmBox('Clear all drawings on this page?', 'Removes everything drawn on this page. Text boxes and the banner stay. You can undo.', 'Clear drawings', true))) return;
    snapshot();
    pageAnn(song, pi)[kind] = [];
    pick(null);
    if (text) { selected = null; renderTexts(); } else redrawAnn();
    save(); refreshRail(); refreshOpts();
  }

  function listen() { setPedalHandler(dir => go(pi + (dir === 'next' ? 1 : -1)), { arrowsType: true }); }
  function go(n) {
    if (n < 0 || n >= song.pageCount || n === pi) return;
    if (carrying()) { carryTo(n); return; }        // the pedal, or a tap with the other hand, while something is being dragged
    if (g && g.type !== 'pinch') cancelStroke();
    endEdit(); select(null); pick(null);
    pi = n;
    // keep the zoom (Muz): zoomed out to the whole page stays the whole page; any other zoom stays, at the top of the page
    const z = view.z, x = view.x, whole = z <= fitPageZ + 0.002;
    fit(false);
    if (Math.abs(z - 1) > 0.001) {
      view.z = whole ? fitPageZ : Math.max(fitPageZ, Math.min(5, z));
      view.x = x; view.y = 0; clampView(); applyView(); hiRes();
    }
  }

  async function done() {
    if (!await okToLeave()) return;
    cleanup();
    onDone();
  }

  // ---------- rotation / resize ----------
  let roT = null;
  const ro = new ResizeObserver(() => {
    clearTimeout(roT);
    roT = setTimeout(() => {
      const o = orient();
      if (o !== lastOrient) { lastOrient = o; reading = false; refreshRail(); refreshOpts(); refreshSec('banner'); refreshSec('key'); fit(false); }  // new orientation: its own fit and tool layout
      else { layoutRail(); fit(true); }                                                       // same orientation: keep place and zoom
    }, 120);
  });
  ro.observe(stage);
  // Safari scrolls the stage to show the end of a highlight in a text box: move the sheet by that much instead, or every tap would land off (v1.90.0)
  stage.addEventListener('scroll', () => {
    const { scrollLeft: dx, scrollTop: dy } = stage;
    if (!dx && !dy) return;
    stage.scrollTo(0, 0); view.x -= dx; view.y -= dy; applyView();
  });
  listen();
  refreshRail();
  refreshOpts();
  refreshSec('banner'); refreshSec('key');
  requestAnimationFrame(async () => {
    await readyBanner(song, pi);
    if (!root.isConnected) return;
    fit(false);
    (async () => { for (let p = 0; p < song.pageCount && root.isConnected; p++) await readyBanner(song, p); })();   // so turning the page doesn't make the banner jump
    if (back && disp.w && back.page === pi && Number.isFinite(back.x + back.y)) {
      const r = stage.getBoundingClientRect();
      view.z = Math.max(fitPageZ, Math.min(5, back.z * fitPageZ));
      view.x = r.width / 2 - back.x * disp.w * view.z; view.y = r.height / 2 - back.y * (disp.h + bandPx) * view.z;
      clampView(); applyView(); hiRes(); refreshRail();
      return;
    }
    if (!read || !disp.w) return;   // opened from Half page in Play: full width, from the same line down. The remembered fit is not changed.
    view.z = Math.max(fitPageZ, Math.min(5, stage.getBoundingClientRect().width / disp.w));
    baseZ = view.z;
    view.x = 0; view.y = -read.top * (disp.h + bandPx) * view.z;
    clampView(); applyView(); hiRes();
    reading = true; refreshRail();
  });
  hint.show();

  function cleanup() {
    ro.disconnect(); setPedalHandler(null); hint.hide();
    document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', onHide);
    renderToken++; clearTimeout(againT);
    for (const c of [pdfCanvas, annCanvas, bannerCanvas]) { c.width = 0; c.height = 0; } // free iPad canvas memory
  }
  return { cleanup: () => { if (beatEd) beatEd.close(); endEdit(); flush(); cleanup(); } };
}

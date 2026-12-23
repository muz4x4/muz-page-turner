// Stage mode: full screen, pedal / tap / swipe page turns through a setlist.
//  Portrait: whole page fits the screen.
//  Landscape: page at (nearly) full width; first press shows the bottom half, next press the next page.
import { h, icon, modal, toast } from './ui.js';
import { renderPage, openDoc, composedSize, bannerReady, readyBanner, keepOnlyWidth, cacheInfo, releaseIfUncached } from './pdfrender.js';
import { setPedalHandler, onPedalSeen } from './pedal.js';
import { state, songById, isVideoSong, fullName } from './store.js';
import { notePlace } from './resume.js';
import { pinchZoom } from './pinch.js';
import { zoomHint } from './zoomhint.js';
import { openVideo, videoPanel, autoNextOn, ytIcon, attachSheet, detachSheet, sheetTurned } from './youtube.js';

let P = null; // current play session

export function isPlaying() { return !!P; }
// Shown as a video: YouTube-only songs, or every song in YouTube practice mode.
const asVid = s => !!s && ((P && P.yt) || isVideoSong(s));

// mode 'yt': YouTube practice. Only songs with a YouTube link are kept (the rest are skipped) and every song plays as video.
export function startPlay(songIds, { title = '', startSong = 0, startPage = 0, startStop = 0, setId = null, onExit, onEdit, mode = 'sheets' } = {}) {
  let songs = songIds.map(songById).filter(Boolean);
  const yt = mode === 'yt';
  if (yt) {
    const from = songs.slice(startSong).find(s => s.youtube);   // starting on a song with no video: start at the next one that has one
    songs = songs.filter(s => s.youtube);
    startSong = from ? songs.indexOf(from) : 0;
  }
  if (!songs.length) return false;
  const root = h('div', { class: 'play' });
  const stage = h('div', { class: 'play-stage' });
  const bar = h('div', { class: 'play-bar' });
  root.append(bar, stage);
  if (yt) root.classList.add('yt-practice');
  document.body.appendChild(root);

  P = { root, stage, bar, songs, title, setId, yt, si: Math.min(startSong, songs.length - 1), pi: startPage, hi: startStop, canvas: null, onExit, onEdit, editing: false, token: 0,
    autoStart: yt || isVideoSong(songs[Math.min(startSong, songs.length - 1)]) };   // the tap that opened a video song starts it (v1.70.0)

  // ----- top bar -----
  const exitBtn = h('button', { class: 'btn play-exit', onclick: exit, 'aria-label': 'Exit play' }, icon('x'), 'Exit');
  P.posEl = h('span', { class: 'pos' });
  P.titleEl = h('button', { class: 'title', onclick: jumpList, 'aria-label': 'Jump to a song' });
  P.pgEl = h('span', { class: 'pg' });
  P.nextEl = h('span', { class: 'next-up' });
  P.dotEl = h('span', { class: 'btn pedal-pill', style: { border: 0, background: 'none', padding: '0 6px' }, title: 'Pedal' }, h('span', { class: 'dot' }));
  P.ytBtn = h('button', { class: 'btn play-yt', hidden: true, onclick: () => openVideo(P.songs[P.si]) }, ytIcon(), 'YouTube');
  // Edit the song on show without leaving the set (Muz, v1.67.0). Hidden by Simple, like every other Edit Song button.
  P.editBtn = h('button', { class: 'btn edit-song-btn', hidden: !onEdit, onclick: () => editSong(), 'aria-label': 'Edit Song' }, icon('editsong'), h('span', { class: 'es-lbl' }, 'Edit Song'));
  // Landscape page view (Muz, v1.49.0): Half page (top then bottom), Whole page, or 2 pages side by side.
  // Tapping the lit one moves on to the next choice (on a phone only the lit one shows).
  P.viewSw = h('div', { class: 'view-sw', role: 'group', 'aria-label': 'Landscape page view' },
    ...VIEWS.map(([v, label]) => h('button', { class: 'btn', 'data-v': v, onclick: () => {
      const cur = landView();
      setLandView(v === cur ? VIEWS[(VIEWS.findIndex(x => x[0] === cur) + 1) % VIEWS.length][0] : v);
    } }, label)));
  // On stage the pop-up shows by itself only the first few times, so it never gets in the way (v1.72.0, Muz)
  P.hint = zoomHint(stage, { title: 'Play', times: { key: 'mpt.playHint', max: 3 }, onOpen: close => { P.closeList = close; }, onClose: () => { if (P) P.closeList = null; }, points: () => [
    ['Next page:', 'the right pedal, a tap on the right of the sheet, a swipe left, or the blue ›.'],
    ['Back:', 'the left pedal, a tap on the left third, a swipe right, or the blue ‹.'],
    ['Turning the page', 'goes back to normal size. While it is zoomed, a tap never turns the page.'],
    ['Tap the song name', 'for the set’s list, or to find any song.'],
    ['Landscape', 'has Half page, Whole page and 2 pages at the top.'],
  ] });
  bar.append(P.posEl, P.titleEl, P.pgEl, P.nextEl, P.dotEl, P.viewSw, P.hint.btn, P.ytBtn, P.editBtn, exitBtn); // Exit top right like every Done/Close (v1.61.0, Muz)

  // ----- on-screen buttons -----
  // Same big blue ‹ › as Edit Song and Check, on the middle of each edge (v1.61.0, Muz)
  // They fade once the pedal is used and come back at a touch; each hides when there is no page that way (v1.70.0)
  const backBtn = P.backBtn = h('button', { class: 'play-btn back pg-big', 'aria-label': 'Back (left pedal)' }, '‹');
  const nextBtn = P.nextBtn = h('button', { class: 'play-btn next pg-big', 'aria-label': 'Next (right pedal)' }, '›');
  for (const [b, fn] of [[backBtn, back], [nextBtn, next]]) {
    // They stay while the sheet is zoomed (v1.71.0, Muz), so a finger that lands on one to move or pinch the sheet must not turn the page.
    let at = null;
    b.addEventListener('pointerdown', e => { e.stopPropagation(); at = [e.clientX, e.clientY, P.zoom.z]; });
    b.addEventListener('pointerup', e => { e.stopPropagation(); const d = at; at = null; if (d && P.zoom.z === d[2] && Math.hypot(e.clientX - d[0], e.clientY - d[1]) < 24) fn(); });
  }
  P.loading = h('div', { class: 'play-loading', hidden: true }, 'Loading…');
  if (localStorage.getItem('mpt.debug') === '1' || /[?&]debug/.test(location.search)) {
    P.debugEl = h('div', { class: 'play-debug' });
    stage.append(P.debugEl);
  }
  P.toastEl = h('div', { class: 'play-toast', style: { opacity: 0 } });
  // Page-left indicators: blue bars on the screen edges when there is more of this song that way.
  P.prevInd = h('div', { class: 'pg-ind left', 'aria-hidden': 'true' }, h('span', null, '‹'));
  P.nextInd = h('div', { class: 'pg-ind right', 'aria-hidden': 'true' }, h('span', null, '›'));
  P.songTag = h('div', { class: 'song-tag', 'aria-hidden': 'true' });
  // the long blue edge bars are gone: the big ‹ › buttons are the only page marks (v1.61.1, Muz)
  stage.append(P.loading, P.songTag, backBtn, nextBtn, P.toastEl);

  // ----- touch: tap zones + swipe -----
  let down = null;
  // Pinch zooms the sheet, a finger then moves it, and the next page turn goes back to normal size (v1.70.0).
  // While it is zoomed a tap or swipe never turns the page; the pedal always does.
  const pill = h('button', { class: 'zoom-pill', hidden: true, onclick: () => P.zoom.reset() }, 'Normal size');
  for (const ev of ['pointerdown', 'pointerup']) pill.addEventListener(ev, e => e.stopPropagation());
  stage.append(pill);
  P.zoom = pinchZoom([stage], {
    at: t => { const r = stage.getBoundingClientRect(); return [t.clientX - r.left, t.clientY - r.top]; },
    size: () => { const r = stage.getBoundingClientRect(); return [r.width, r.height]; },
    enabled: () => !!P && !!P.canvas && !P.problem && !asVid(P.songs[P.si]),
    onZoom: z => { if (!P) return; pill.hidden = z === 1; if (z > 1) P.hint.hide(); root.classList.toggle('zoomed', z > 1); placeAll(false); },
    onRest: sharpen });
  stage.addEventListener('pointerdown', e => {
    if (!e.isPrimary || P.zoom.z > 1) { down = null; return; }
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
  });
  stage.addEventListener('pointercancel', () => { down = null; });
  stage.addEventListener('pointerup', e => {
    if (!down || !e.isPrimary) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y, dt = performance.now() - down.t;
    down = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) { dx < 0 ? next() : back(); return; }
    if (Math.hypot(dx, dy) < 18 && dt < 700) {
      const r = stage.getBoundingClientRect();
      (e.clientX - r.left < r.width / 3) ? back() : next();
    }
  });
  stage.addEventListener('contextmenu', e => e.preventDefault());

  setPedalHandler(turn);
  root.addEventListener('pointerdown', () => root.classList.remove('by-pedal'), true);
  P.unseen = onPedalSeen(() => {
    if (P.editing) return;
    root.classList.add('by-pedal');
    P.dotEl.classList.add('seen', 'flash');
    setTimeout(() => P && P.dotEl.classList.remove('flash'), 180);
  });
  // Rotation: iPadOS fires a burst of size changes. Rescale the current page at once (CSS only),
  // then re-render once the size has settled, so nothing can feed back into another resize.
  P.lastSize = '';
  P.onResize = () => {
    if (!P) return;
    const r = P.stage.getBoundingClientRect();
    const size = Math.round(r.width) + 'x' + Math.round(r.height);
    if (size === P.lastSize || r.width < 50 || r.height < 50) return;
    P.lastSize = size;
    dbg(`resize ${size}`);
    if (asVid(P.songs[P.si])) return;
    if (P.canvas) placeAll(false);
    clearTimeout(P.resizeTimer);
    P.resizeTimer = setTimeout(() => {
      if (!P || asVid(P.songs[P.si])) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      keepOnlyWidth(Math.floor(layout(P.songs[P.si], P.pi).dw * dpr));
      show(false);
    }, 300);
  };
  P.ro = new ResizeObserver(P.onResize);
  P.ro.observe(stage);
  window.addEventListener('orientationchange', P.onResize);
  P.onVis = () => { if (document.visibilityState === 'visible') wakeLock(); };
  document.addEventListener('visibilitychange', P.onVis);

  followSheet();
  enterFullscreen();
  wakeLock();
  P.lastSize = Math.round(stage.getBoundingClientRect().width) + 'x' + Math.round(stage.getBoundingClientRect().height);
  show(false);
  if (!yt) showZones(1800);
  if (!asVid(songs[P.si])) { const s = P; setTimeout(() => { if (P === s && !P.editing && P.zoom.z === 1 && !asVid(P.songs[P.si])) P.hint.auto(); }, 2500); }
  flash(`${P.si + 1}/${songs.length} · ${songs[P.si].name}`);
  return true;
}

// the floating YouTube window follows the sheet (v1.66.0, Muz)
const followSheet = () => attachSheet({ songs: P.songs, at: () => P.si, goTo: i => { if (P.editing) toast('Tap Done in Edit Song first, then change songs'); else goSong(i); } });

// The pedal closes the song list if it is open, then turns the page as always (v1.70.0).
const turn = dir => { if (P && P.closeList) P.closeList(); return dir === 'next' ? next() : back(); };

// A song from outside the set (v1.70.0): played by itself, then back to the same place in the set.
// P.ret holds the set while that song is on show.
function playExtra(song) {
  if (!P.ret) P.ret = { songs: P.songs, si: P.si, pi: P.pi, hi: P.hi };
  P.songs = [song]; P.shownSi = null;
  followSheet();
  tapSong(0, `${song.name} · then back to ${P.ret.songs[P.ret.si].name}`);
}
function backToSet(i = null) {
  const r = P.ret;
  P.ret = null; P.songs = r.songs; P.shownSi = null;
  followSheet();
  if (i != null) { tapSong(i); return; }
  P.si = r.si; P.pi = r.pi; P.hi = r.hi;
  show(false);
  flash(`Back to ${P.si + 1}/${P.songs.length} · ${P.songs[P.si].name}`);
}

// Edit Song opens on top of Play, which stays open underneath: same set, same song, same page, and the
// floating video carries on. onEdit gets the page on show, done() to come back to the sheet (safe to call
// twice), and reopen(back) to edit the same song again (after its sheet was switched). back: where the editor was.
function editSong(back = null) {
  if (!P || P.editing || !P.onEdit) return;
  const session = P, song = P.songs[P.si];
  P.editing = true;
  if (P.vid && !isVideoSong(song)) P.vid.pause();   // YouTube practice: the editor covers this video
  setPedalHandler(null);
  // Half page: the editor opens as wide as the sheet being read, at the same lines (v1.70.0)
  const L = asVid(song) ? null : layout(song, P.pi), read = L && L.stops.length > 1 ? { top: L.stops[P.hi] / L.dh } : null;
  P.onEdit(song, { page: back ? back.page : P.pi, read: back ? null : read, back, done: () => { if (P === session) backToSheet(); }, reopen: back => { if (P === session) { P.editing = false; editSong(back); } } });
}
function backToSheet() {
  const song = P.songs[P.si];
  P.editing = false;
  setPedalHandler(turn);
  if (P.vid && !asVid(song)) P.shownSi = null;                     // a PDF was attached: the floating video may come back
  if (P.vid && P.vidLink !== song.youtube) leaveVideo();           // the link was changed: load the new one
  if (P.pi > Math.max(0, song.pageCount - 1)) { P.pi = Math.max(0, song.pageCount - 1); P.hi = 0; }   // the new sheet is shorter
  P.canvasKey = null;                                              // draw the page again with the changes
  show(false);
}

function exit() {
  if (!P) return;
  const { onExit } = P;
  P.ro.disconnect();
  P.zoom.reset();
  clearTimeout(P.resizeTimer);
  window.removeEventListener('orientationchange', P.onResize);
  document.removeEventListener('visibilitychange', P.onVis);
  P.unseen();
  leaveVideo();
  detachSheet();
  if (P.lock) P.lock.release().catch(() => {});
  P.root.remove();
  for (const c of P.canvases || []) releaseIfUncached(c);
  P = null;
  setPedalHandler(null);
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  else if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
  onExit && onExit();
}

function enterFullscreen() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) return;
  const el = document.documentElement;
  try {
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
  } catch {}
}

async function wakeLock() {
  try { if (P && navigator.wakeLock) P.lock = await navigator.wakeLock.request('screen'); } catch {}
}

// Layout for one page: display size, offset, and the scroll stops ("halves").
const VIEWS = [['half', 'Half page'], ['whole', 'Whole page'], ['two', '2 pages']];
const VIEW_KEY = 'mpt.landView';
const landView = () => { const v = localStorage.getItem(VIEW_KEY); return VIEWS.some(x => x[0] === v) ? v : 'half'; };
function setLandView(v) {
  localStorage.setItem(VIEW_KEY, v);
  if (!P) return;
  P.hi = 0; P.canvasKey = null;
  show(false);
  flash(VIEWS.find(x => x[0] === v)[1]);
}
const isLand = () => { const r = P.stage.getBoundingClientRect(); return r.width > r.height * 1.05; };
const twoUp = () => isLand() && landView() === 'two';
const GAP = 16;
// The page shown on the right in 2-page view: the next page, or the first page of the next song with sheet music.
function rightSlot() {
  const s = P.songs[P.si];
  if (P.pi + 1 < s.pageCount) return [s, P.pi + 1];
  const n = P.songs[P.si + 1];
  return n && !asVid(n) && n.pageCount ? [n, 0] : null;
}
function layout(song, pi, slot = 0) {
  const r = P.stage.getBoundingClientRect();
  const sw = r.width, sh = r.height;
  const { w: pw, h: ph } = composedSize(song, pi);
  const landscape = sw > sh * 1.05;
  const view = landscape ? landView() : 'half';
  if (view === 'two') {
    const slotW = (sw - GAP) / 2, scale = Math.min(slotW / pw, sh / ph);
    const dw = pw * scale, dh = ph * scale;
    // the left page sits against the middle gap, the right page too
    const left = slot === 0 ? slotW - dw : slotW + GAP;
    return { sw, sh, dw, dh, left, top: Math.max(0, (sh - dh) / 2), stops: [0], landscape };
  }
  if (view === 'whole') {
    const scale = Math.min(sw / pw, sh / ph), dw = pw * scale, dh = ph * scale;
    return { sw, sh, dw, dh, left: (sw - dw) / 2, top: Math.max(0, (sh - dh) / 2), stops: [0], landscape };
  }
  let scale = landscape ? sw / pw : Math.min(sw / pw, sh / ph), presses = 1;
  if (landscape && ph * scale > sh) ({ scale, presses } = halfPage(pw, ph, scale, sh));
  const dw = pw * scale, dh = ph * scale;
  const left = (sw - dw) / 2;
  const stops = Array.from({ length: presses }, (_, k) => presses > 1 ? (dh - sh) * k / (presses - 1) : 0);
  const top = Math.max(0, (sh - dh) / 2);
  return { sw, sh, dw, dh, left, top, stops, landscape };
}

// Half page never skips a line (v1.69.0): every press repeats a line or two of the one before.
// The page shrinks a little so that two presses cover it. If that would make the words more than
// a fifth smaller (iPhone, a very tall page), there is an extra stop instead.
const REPEAT = 0.04, SMALLEST = 0.8;   // the repeated strip, as a share of the page's width: a chord line and its words
function halfPage(pw, ph, full, sh) {
  const fits = n => n * sh / (ph + (n - 1) * REPEAT * pw);   // the scale at which n presses show the whole page
  let n = 1;
  while (fits(n) < full * (n === 1 ? 0.98 : SMALLEST)) n++;
  return { scale: Math.min(full, fits(n)), presses: n };
}

function stopsFor(si, pi) { return asVid(P.songs[si]) ? 1 : layout(P.songs[si], pi).stops.length; }

// Songs with no PDF (YouTube only): the video fills the stage, with the set's song list beside it.
// The song list beside (landscape) or under (portrait) the video: drag the bar to resize. Remembered per orientation.
const PV_KEY = () => 'mpt.pvList.' + (innerWidth > innerHeight ? 'l' : 'p');
function listSizer(wrap, split, list) {
  const land = () => innerWidth > innerHeight;
  const apply = () => {
    const v = +localStorage.getItem(PV_KEY());
    wrap.style.removeProperty('--pv-w'); wrap.style.removeProperty('--pv-h');
    if (v) wrap.style.setProperty(land() ? '--pv-w' : '--pv-h', v + 'px');
  };
  let d = null;
  split.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation(); split.setPointerCapture(e.pointerId);
    const r = list.getBoundingClientRect();
    d = { x: e.clientX, y: e.clientY, w: r.width, h: r.height };
    split.classList.add('on');
  });
  split.addEventListener('pointermove', e => {
    if (!d) return;
    if (land()) { d.v = Math.round(Math.min(innerWidth * 0.7, Math.max(180, d.w - (e.clientX - d.x)))); wrap.style.setProperty('--pv-w', d.v + 'px'); }
    else { d.v = Math.round(Math.min(innerHeight * 0.6, Math.max(90, d.h - (e.clientY - d.y)))); wrap.style.setProperty('--pv-h', d.v + 'px'); }
  });
  const end = () => { if (d && d.v) localStorage.setItem(PV_KEY(), d.v); d = null; split.classList.remove('on'); };
  split.addEventListener('pointerup', end); split.addEventListener('pointercancel', end);
  split.addEventListener('dblclick', () => { localStorage.removeItem(PV_KEY()); apply(); });
  apply();
  addEventListener('resize', apply);
}

function setListOpen(open) {
  P.listOpen = open;
  P.vidWrap.classList.toggle('pv-closed', !open);
  const land = innerWidth > innerHeight;
  P.vidTog.textContent = open ? (land ? '›' : '⌄') : (land ? '‹ Songs' : '⌃ Songs');
  P.vidTog.setAttribute('aria-label', open ? 'Hide the song list' : 'Show the song list');
}
function showVideoSong(autoplay) {
  const song = P.songs[P.si];
  if (!P.vid) {
    P.vid = videoPanel({ onEnded: () => { if (P && !P.editing && autoNextOn() && (P.ret || P.si < P.songs.length - 1)) { P.autoStart = true; next(); } }, onPrev: () => back(), onNext: () => next() });
    P.vidList = h('div', { class: 'pv-list' });
    // Big open/close button on the divider (Muz, v1.43.2); one song on its own starts closed.
    const tog = h('button', { class: 'pv-tog', onclick: e => { e.stopPropagation(); setListOpen(!P.listOpen); } });
    tog.addEventListener('pointerdown', e => e.stopPropagation());
    const split = h('div', { class: 'pv-split', role: 'separator', 'aria-label': 'Drag to resize the song list. Double tap to reset.' }, h('span'), tog);
    P.vidWrap = h('div', { class: 'play-vid' }, P.vid.el, split, P.vidList);
    P.vidTog = tog;
    if (P.listOpen == null) P.listOpen = P.songs.length > 1;
    setListOpen(P.listOpen);
    addEventListener('resize', () => { if (P && P.vidWrap && P.vidTog) setListOpen(P.listOpen); });
    listSizer(P.vidWrap, split, P.vidList);
    for (const ev of ['pointerdown', 'pointerup']) P.vidWrap.addEventListener(ev, e => e.stopPropagation());   // no tap-zone page turns here
    P.stage.append(P.vidWrap);
  }
  P.vidList.replaceChildren(h('div', { class: 'pv-list-head' }, P.title || 'Songs'),
    ...P.songs.map((s, i) => h('button', { class: 'pv-item' + (i === P.si ? ' cur' : ''), onclick: () => tapSong(i) },
      h('span', { class: 'n' }, String(i + 1)), h('span', { class: 't' }, fullName(s)), isVideoSong(s) ? h('span', { class: 'yt-dot' }, '▶') : null)));
  const curEl = P.vidList.querySelector('.cur');
  if (curEl) curEl.scrollIntoView({ block: 'nearest' });
  P.vidLink = song.youtube;
  P.vid.load(song, autoplay, { i: P.si, n: P.songs.length });
  if (P.canvas) P.canvas.hidden = true;
  P.prevInd.hidden = P.nextInd.hidden = P.songTag.hidden = true;
  P.root.classList.add('video-mode');
}
function leaveVideo() {
  if (!P.vid) return;
  P.vid.destroy(); P.vidWrap.remove();
  P.vid = P.vidWrap = P.vidList = null;
  P.root.classList.remove('video-mode');
}

async function show(animate) {
  const song = P.songs[P.si];
  P.zoom.reset();
  const my = ++P.token;   // a page still being drawn for an earlier press is now out of date and is ignored (v1.69.0)
  P.loading.hidden = true;
  clearProblem();
  const turned = P.shownSi !== P.si; P.shownSi = P.si;
  const vidOn = !!P.autoStart || !!(P.vid && P.vid.isPlaying());
  if (asVid(song)) {
    P.pi = 0; P.hi = 0;
    updateBar(null);
    const floatOn = turned && sheetTurned(song, { inPage: true, playing: vidOn });
    const auto = vidOn || !!floatOn; P.autoStart = false;   // keep playing when skipping from a playing video
    showVideoSong(auto);
    prefetch(Math.min(window.devicePixelRatio || 1, 2));
    return;
  }
  leaveVideo();
  if (turned && sheetTurned(song, { inPage: false, playing: vidOn }) !== null) P.autoStart = false;
  for (const c of P.canvases || []) c.hidden = false;
  const right = twoUp() ? rightSlot() : null;
  if (!bannerReady(song, P.pi) || (right && !bannerReady(...right))) {   // the page's size depends on where the banner goes
    const slow = setTimeout(() => { if (P && P.token === my) P.loading.hidden = false; }, 200);
    await Promise.all([readyBanner(song, P.pi), right && readyBanner(...right)]);
    clearTimeout(slow);
    if (!P || P.token !== my) return;
    P.loading.hidden = true;
  }
  const L = layout(song, P.pi);
  if (P.hi > L.stops.length - 1) P.hi = L.stops.length - 1;
  const slots = [[song, P.pi]];
  const r2 = twoUp() ? rightSlot() : null;
  if (r2) slots.push(r2);
  P.slots = slots;
  updateBar(L);
  const key = slots.map(([s, i]) => `${s.id}:${i}`).join('|');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (P.canvasKey === key && P.canvas && Math.abs(parseFloat(P.canvas.style.width) - L.dw) < 1) {
    placeAll(animate);
  } else {
    const slow = setTimeout(() => { if (P && P.token === my) P.loading.hidden = false; }, 200);
    let canvases;
    dbg(`render p${P.pi + 1} ${Math.round(L.dw * dpr)}px`);
    const jobs = slots.map(([s, i], k) => renderPage(s, i, layout(s, i, k).dw * dpr));
    // 2 pages: when only the right-hand page can't be drawn, the left one still shows
    if (jobs[1]) jobs[1] = jobs[1].catch(e => { console.warn('right page', e); return null; });
    try { canvases = await Promise.all(jobs); }
    catch (e) { clearTimeout(slow); if (P && P.token === my) await showProblem(song, e, my); return; }
    clearTimeout(slow);
    if (!P || P.token !== my) return;
    canvases = canvases.filter(Boolean);
    P.loading.hidden = true;
    for (const old of P.canvases || []) if (!canvases.includes(old)) { old.remove(); releaseIfUncached(old); }
    dbg(`shown ${canvases[0].width}x${canvases[0].height} · cache ${cacheInfo().pages} pages ${cacheInfo().mb} MB`);
    for (const c of canvases.slice().reverse()) { c.classList.remove('anim'); P.stage.insertBefore(c, P.stage.firstChild); }
    P.canvases = canvases; P.canvas = canvases[0]; P.canvasKey = key;
    placeAll(false);
  }
  prefetch(dpr);
}
// A damaged or missing PDF: take the last song's page away, say so, and offer the next song (v1.69.0).
// When the whole file can't be opened one pedal press goes on to the next song; when only this page
// is bad the pedal goes through the pages as usual.
async function showProblem(song, e, my) {
  console.warn('page', song.name, e);
  P.loading.hidden = true;
  for (const c of P.canvases || []) { c.remove(); releaseIfUncached(c); }
  P.canvases = []; P.canvas = P.canvasKey = null;
  const more = P.ret ? P.ret.songs[P.ret.si] : P.songs[P.si + 1];
  P.problem = h('div', { class: 'play-problem', role: 'alert' },
    h('b', null, 'This sheet can’t be shown'),
    h('span', null, `The PDF for “${song.name}” is damaged or missing. The other songs are not affected.`),
    more ? h('button', { class: 'btn primary', onclick: () => (P.ret ? backToSet() : goSong(P.si + 1)) }, `${P.ret ? 'Back to' : 'Next song'}: ${more.name}`) : h('span', null, 'This is the last song.'),
    h('small', null, e.message));
  const b = P.problem.querySelector('button');
  if (b) for (const ev of ['pointerdown', 'pointerup']) b.addEventListener(ev, x => x.stopPropagation());   // not a page-turn tap
  P.stage.append(P.problem);
  prefetch(Math.min(window.devicePixelRatio || 1, 2));
  const whole = await openDoc(song.id).then(() => false, () => true);
  if (P && P.token === my) P.badSong = whole;
}
function clearProblem() {
  if (P.problem) P.problem.remove();
  P.problem = null; P.badSong = false;
}

function placeAll(animate) {
  (P.canvases || []).forEach((c, k) => { const sl = P.slots[k]; if (sl) place(c, layout(sl[0], sl[1], k), animate && k === 0); });
}

function place(canvas, L, animate) {
  canvas.classList.toggle('pg-right', L.left > L.sw / 2 - 1 && landView() === 'two');
  canvas.style.width = L.dw + 'px';
  canvas.style.height = L.dh + 'px';
  canvas.style.left = L.left + 'px';
  canvas.style.top = L.top + 'px';
  canvas.classList.toggle('anim', !!animate);
  const { z, x, y } = P.zoom;
  canvas.style.transform = (z > 1 ? `translate(${x + (z - 1) * L.left}px, ${y + (z - 1) * L.top}px) scale(${z}) ` : '') + `translateY(${-L.stops[P.hi]}px)`;
}

// Zoomed in: draw the page again with more detail once the fingers rest, so small words stay clear.
// pdfrender.js caps the size, as an iPad limits how big a picture can be.
async function sharpen(z) {
  if (!P || z < 1.15 || !P.canvas) return;
  const my = P.token, slots = P.slots, dpr = Math.min(window.devicePixelRatio || 1, 2);
  for (let k = 0; k < P.canvases.length; k++) {
    const [s, i] = slots[k], old = P.canvases[k];
    const c = await renderPage(s, i, layout(s, i, k).dw * dpr * Math.min(z, 3)).catch(() => null);
    if (!P || P.token !== my || !c) return;
    if (c === old || c.width <= old.width * 1.1 || P.canvases[k] !== old) continue;
    c.classList.remove('anim');
    old.replaceWith(c); releaseIfUncached(old);
    P.canvases[k] = c; if (!k) P.canvas = c;
    placeAll(false);
  }
}

function prefetch(dpr) {
  if (P.yt) return;   // practice mode shows videos only
  const targets = [];
  const s = P.songs[P.si];
  if (P.pi + 1 < s.pageCount) targets.push([s, P.pi + 1]);
  else if (P.si + 1 < P.songs.length && !asVid(P.songs[P.si + 1])) targets.push([P.songs[P.si + 1], 0]);
  if (P.pi > 0) targets.push([s, P.pi - 1]);
  if (P.pi + 2 < s.pageCount) targets.push([s, P.pi + 2]);
  if (twoUp()) { const n = P.songs[P.si + 1]; if (n && !asVid(n) && P.pi + 2 >= s.pageCount) { if (P.pi + 1 < s.pageCount) targets.push([n, 0]); else if (n.pageCount > 1) targets.push([n, 1]); } }
  setTimeout(async () => {
    for (const [song, pi] of targets) {
      await readyBanner(song, pi);
      if (!P) return;
      renderPage(song, pi, layout(song, pi).dw * dpr).catch(() => {});
    }
  }, 60);
}

function updateBar(L) {
  const song = P.songs[P.si];
  P.posEl.textContent = P.ret ? 'Extra' : `${P.si + 1}/${P.songs.length}`;
  P.editBtn.setAttribute('aria-label', P.editBtn.lastChild.textContent = isVideoSong(song) ? 'Video note' : 'Edit Song');
  P.titleEl.textContent = song.name;   // the name alone, so it can be big enough to read on a stand (v1.70.0)
  P.ytBtn.hidden = !song.youtube;
  const nStops = L ? L.stops.length : 1;
  const sameRight = P.slots && P.slots[1] && P.slots[1][0] === song;
  let pg = L ? (sameRight ? `Pages ${P.pi + 1}–${P.pi + 2} of ${song.pageCount}` : `Page ${P.pi + 1} of ${song.pageCount}`) : 'YouTube';
  P.viewSw.hidden = !L || !L.landscape;
  P.hint.btn.hidden = !L;   // a video has no sheet to zoom
  if (!L) P.hint.hide();
  const lv = landView();
  P.viewSw.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === lv));
  if (nStops > 2) pg += ` · part ${P.hi + 1} of ${nStops}`;
  else if (nStops > 1) pg += P.hi === 0 ? ' · top half' : ' · bottom half';
  P.pgEl.textContent = pg;
  notePlace({ songs: P.songs, title: P.title, setId: P.setId, mode: P.yt ? 'yt' : 'sheets', si: P.si, pi: P.pi, hi: P.hi,
    end: P.si === P.songs.length - 1 && (!L || (P.pi >= song.pageCount - 1 && P.hi >= nStops - 1)) });
  P.ytBtn.hidden = !song.youtube || asVid(song);
  const lastView = !L || (P.pi === song.pageCount - 1 && P.hi === nStops - 1);
  const nextSong = P.ret ? P.ret.songs[P.ret.si] : P.songs[P.si + 1];
  P.nextEl.textContent = lastView ? (P.ret ? `Back to: ${nextSong.name}` : nextSong ? `Next song: ${nextSong.name}` : 'Last song') : '';
  const firstView = P.pi === 0 && P.hi === 0;
  P.backBtn.classList.toggle('gone', firstView && P.si === 0 && !P.ret);
  P.nextBtn.classList.toggle('gone', lastView && !nextSong);
  P.prevInd.hidden = firstView;
  P.nextInd.hidden = lastView;
  P.songTag.hidden = !lastView;
  P.songTag.classList.toggle('end', !nextSong);
  P.songTag.textContent = nextSong ? `${P.ret ? 'BACK TO' : 'NEXT SONG'} › ${nextSong.name}` : 'END OF SET';
}
function pulse(el) {          // brief flash on the side the page moved towards
  if (!el || el.hidden) return;
  el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse');
}

function next() {
  if (!P || P.editing) return;
  const song = P.songs[P.si];
  if (P.badSong && P.ret) { backToSet(); return; }
  if (P.badSong && P.si < P.songs.length - 1) { goSong(P.si + 1); return; }   // nothing in this song can be shown
  const n = stopsFor(P.si, P.pi);
  if (P.hi < n - 1) { P.hi++; show(true); pulse(P.prevInd); return; }
  if (!asVid(song) && P.pi < song.pageCount - 1) { P.pi++; P.hi = 0; show(false); pulse(P.prevInd); return; }
  if (P.si < P.songs.length - 1) {
    P.si++; P.pi = 0; P.hi = 0; show(false);
    flash(`${P.si + 1}/${P.songs.length} · ${P.songs[P.si].name}`);
    return;
  }
  if (P.ret) { backToSet(); return; }
  flash('End of set');
}

function back() {
  if (!P || P.editing) return;
  if (P.badSong) P.hi = P.pi = 0;
  if (P.hi > 0) { P.hi--; show(true); pulse(P.nextInd); return; }
  if (P.pi > 0) { P.pi--; P.hi = stopsFor(P.si, P.pi) - 1; show(false); pulse(P.nextInd); return; }
  if (P.si > 0) {
    P.si--;
    const s = P.songs[P.si];
    P.pi = asVid(s) ? 0 : Math.max(0, s.pageCount - 1); P.hi = stopsFor(P.si, P.pi) - 1; show(false);
    flash(`Back to ${P.si + 1}/${P.songs.length} · ${s.name}`);
    return;
  }
  if (P.ret) { backToSet(); return; }
  flash('Start of set');
}

// A song picked by its name: a video starts with that tap (v1.70.0). Turning to it with the pedal doesn't start it.
function tapSong(i, msg) { P.autoStart = asVid(P.songs[i]); goSong(i, msg); }
function goSong(i, msg = `${i + 1}/${P.songs.length} · ${P.songs[i].name}`) {
  P.si = i; P.pi = 0; P.hi = 0; show(false);
  flash(msg);
}

function dbg(msg) {
  if (!P || !P.debugEl) return;
  const t = new Date().toLocaleTimeString('en-AU', { hour12: false }) + '.' + String(Date.now() % 1000).padStart(3, '0');
  P.debugLines = [`${t} ${msg}`, ...(P.debugLines || [])].slice(0, 14);
  P.debugEl.textContent = `win ${innerWidth}x${innerHeight} dpr ${devicePixelRatio}\n` + P.debugLines.join('\n');
}

let flashTimer = null;
function flash(msg) {
  if (!P) return;
  P.toastEl.textContent = msg;
  P.toastEl.style.opacity = 1;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { if (P) P.toastEl.style.opacity = 0; }, 1600);
}

function showZones(ms) {
  if (!P) return;
  const z = h('div', { class: 'zone-hint' },
    h('div', { class: 'zb' }, h('span', null, 'Tap: Back')),
    h('div', { class: 'zn' }, h('span', null, 'Tap: Next · or swipe left')));
  P.stage.appendChild(z);
  setTimeout(() => { z.style.opacity = 0; }, ms);
  setTimeout(() => z.remove(), ms + 700);
}

// The set's song list, with a search of the whole Library above it (v1.70.0).
function jumpList() {
  modal((box, close) => {
    P.closeList = close;
    const set = P.ret ? P.ret.songs : P.songs, now = P.ret ? P.ret.si : P.si;
    const inSet = i => { close(); if (P.ret) backToSet(i); else tapSong(i); };
    const kind = s => h('span', { class: 'chip' }, asVid(s) ? '▶ YouTube' : `${s.pageCount} p`);
    const list = h('div', { class: 'list' }, ...set.map((s, i) =>
      h('button', { class: 'pick-row' + (i === now ? ' cur' : ''), onclick: () => inSet(i) },
        h('span', { class: 'idx', style: { color: 'var(--amber)', fontWeight: 700, width: '28px' } }, String(i + 1)),
        h('b', null, fullName(s)), kind(s))));
    const found = h('div', { class: 'list', hidden: true });
    const box2 = h('input', { type: 'search', placeholder: 'Find any song in your Library', 'aria-label': 'Find any song in your Library', autocomplete: 'off' });
    box2.addEventListener('input', () => {
      const words = box2.value.toLowerCase().split(/\s+/).filter(Boolean);
      found.hidden = !words.length; list.hidden = !!words.length;
      if (!words.length) return;
      const hits = state.songs.filter(s => (P.yt ? s.youtube : s.pageCount || s.youtube) && words.every(w => fullName(s).toLowerCase().includes(w)));
      found.replaceChildren(...(hits.length ? hits.map(s => {
        const i = set.indexOf(s);
        return h('button', { class: 'pick-row', onclick: () => { if (i >= 0) inSet(i); else { close(); playExtra(s); } } },
          h('b', null, fullName(s)), i >= 0 ? h('span', { class: 'chip' }, 'In this set') : null, kind(s));
      }) : [h('p', { class: 'hint pick-none' }, 'No song matches.')]));
    });
    box.append(h('div', { class: 'modal-head' }, h('h2', null, P.title || 'Songs'), h('button', { class: 'btn', onclick: close }, 'Close')),
      h('label', { class: 'search jump-find' }, icon('search'), box2),
      h('p', { class: 'hint' }, P.ret ? 'You are playing a song from outside this set. Tap a song to go back to the set.' : 'A song from outside this set plays once, then you are back where you were.'),
      found, list);
  }, { onClose: () => { if (P) P.closeList = null; } });
}

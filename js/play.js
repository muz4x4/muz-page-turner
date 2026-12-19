// Stage mode: full screen, pedal / tap / swipe page turns through a setlist.
//  Portrait: whole page fits the screen.
//  Landscape: page at full width; first press shows the bottom half, next press the next page.
import { h, icon, modal } from './ui.js';
import { renderPage, composedSize, keepOnlyWidth, cacheInfo, releaseIfUncached } from './pdfrender.js';
import { setPedalHandler, onPedalSeen } from './pedal.js';
import { songById, isVideoSong, fullName } from './store.js';
import { openVideo, videoPanel, autoNextOn } from './youtube.js';

let P = null; // current play session

export function isPlaying() { return !!P; }
// Shown as a video: YouTube-only songs, or every song in YouTube practice mode.
const asVid = s => !!s && ((P && P.yt) || isVideoSong(s));

// mode 'yt': YouTube practice. Only songs with a YouTube link are kept (the rest are skipped) and every song plays as video.
export function startPlay(songIds, { title = '', startSong = 0, onExit, mode = 'sheets' } = {}) {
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

  P = { root, stage, bar, songs, title, yt, si: Math.min(startSong, songs.length - 1), pi: 0, hi: 0, canvas: null, onExit, token: 0 };

  // ----- top bar -----
  const exitBtn = h('button', { class: 'btn play-exit', onclick: exit, 'aria-label': 'Exit play' }, icon('x'), 'Exit');
  P.posEl = h('span', { class: 'pos' });
  P.titleEl = h('button', { class: 'title', onclick: jumpList, 'aria-label': 'Jump to a song' });
  P.pgEl = h('span', { class: 'pg' });
  P.nextEl = h('span', { class: 'next-up' });
  P.dotEl = h('span', { class: 'btn pedal-pill', style: { border: 0, background: 'none', padding: '0 6px' }, title: 'Pedal' }, h('span', { class: 'dot' }));
  const zonesBtn = P.zonesBtn = h('button', { class: 'btn zones-btn', onclick: () => showZones(2500) }, 'Tap zones');
  const btnsBtn = P.btnsBtn = h('button', { class: 'btn', onclick: () => {
    const hide = localStorage.getItem('mpt.hideButtons') !== '1';
    localStorage.setItem('mpt.hideButtons', hide ? '1' : '0');
    root.classList.toggle('no-btns', hide);
  } }, 'Buttons');
  root.classList.toggle('no-btns', localStorage.getItem('mpt.hideButtons') === '1');
  P.ytBtn = h('button', { class: 'btn', hidden: true, onclick: () => openVideo(P.songs[P.si]) }, 'YouTube');
  bar.append(exitBtn, P.posEl, P.titleEl, P.pgEl, P.nextEl, P.dotEl, P.ytBtn, zonesBtn, btnsBtn);

  // ----- on-screen buttons -----
  const backBtn = h('button', { class: 'play-btn back', 'aria-label': 'Back' }, 'Back', h('small', null, 'Left pedal'));
  const nextBtn = h('button', { class: 'play-btn next', 'aria-label': 'Next' }, 'Next', h('small', null, 'Right pedal'));
  for (const [b, fn] of [[backBtn, back], [nextBtn, next]]) {
    b.addEventListener('pointerdown', e => e.stopPropagation());
    b.addEventListener('pointerup', e => { e.stopPropagation(); fn(); });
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
  stage.append(P.loading, P.prevInd, P.nextInd, P.songTag, backBtn, nextBtn, P.toastEl);

  // ----- touch: tap zones + swipe -----
  let down = null;
  stage.addEventListener('pointerdown', e => {
    if (!e.isPrimary) { down = null; return; }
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

  setPedalHandler(dir => (dir === 'next' ? next() : back()));
  P.unseen = onPedalSeen(() => {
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
    if (P.canvas) place(P.canvas, layout(P.songs[P.si], P.pi), false);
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

  enterFullscreen();
  wakeLock();
  P.lastSize = Math.round(stage.getBoundingClientRect().width) + 'x' + Math.round(stage.getBoundingClientRect().height);
  show(false);
  if (!yt) showZones(1800);
  flash(`${P.si + 1}/${songs.length} · ${songs[P.si].name}`);
  return true;
}

function exit() {
  if (!P) return;
  const { onExit } = P;
  P.ro.disconnect();
  clearTimeout(P.resizeTimer);
  window.removeEventListener('orientationchange', P.onResize);
  document.removeEventListener('visibilitychange', P.onVis);
  P.unseen();
  leaveVideo();
  if (P.lock) P.lock.release().catch(() => {});
  P.root.remove();
  if (P.canvas) releaseIfUncached(P.canvas);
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
function layout(song, pi) {
  const r = P.stage.getBoundingClientRect();
  const sw = r.width, sh = r.height;
  const { w: pw, h: ph } = composedSize(song, pi);
  const landscape = sw > sh * 1.05;
  let scale = landscape ? sw / pw : Math.min(sw / pw, sh / ph);
  const dw = pw * scale, dh = ph * scale;
  const left = (sw - dw) / 2;
  let stops, top;
  if (!landscape || dh <= sh * 1.02) { stops = [0]; top = Math.max(0, (sh - dh) / 2); }
  else { stops = [0, dh - sh]; top = 0; }
  return { sw, sh, dw, dh, left, top, stops, landscape };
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
    P.vid = videoPanel({ onEnded: () => { if (P && autoNextOn() && P.si < P.songs.length - 1) { P.autoStart = true; next(); } }, onPrev: () => back(), onNext: () => next() });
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
    ...P.songs.map((s, i) => h('button', { class: 'pv-item' + (i === P.si ? ' cur' : ''), onclick: () => goSong(i) },
      h('span', { class: 'n' }, String(i + 1)), h('span', { class: 't' }, fullName(s)), isVideoSong(s) ? h('span', { class: 'yt-dot' }, '▶') : null)));
  const curEl = P.vidList.querySelector('.cur');
  if (curEl) curEl.scrollIntoView({ block: 'nearest' });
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
  if (asVid(song)) {
    P.pi = 0; P.hi = 0;
    updateBar(null);
    const auto = !!P.autoStart || !!(P.vid && P.vid.isPlaying()); P.autoStart = false;   // keep playing when skipping from a playing video
    showVideoSong(auto);
    prefetch(Math.min(window.devicePixelRatio || 1, 2));
    return;
  }
  leaveVideo();
  if (P.canvas) P.canvas.hidden = false;
  const L = layout(song, P.pi);
  if (P.hi > L.stops.length - 1) P.hi = L.stops.length - 1;
  updateBar(L);
  const key = `${song.id}:${P.pi}`;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (P.canvasKey === key && P.canvas && Math.abs(parseFloat(P.canvas.style.width) - L.dw) < 1) {
    place(P.canvas, L, animate);
  } else {
    const my = ++P.token;
    const slow = setTimeout(() => { if (P && P.token === my) P.loading.hidden = false; }, 200);
    let canvas;
    dbg(`render p${P.pi + 1} ${Math.round(L.dw * dpr)}px`);
    try { canvas = await renderPage(song, P.pi, L.dw * dpr); }
    catch (e) { clearTimeout(slow); if (P) { P.loading.hidden = false; P.loading.textContent = 'Could not show this page: ' + e.message; } return; }
    clearTimeout(slow);
    if (!P || P.token !== my) return;
    P.loading.hidden = true;
    P.loading.textContent = 'Loading…';
    if (P.canvas && P.canvas !== canvas) { const old = P.canvas; old.remove(); releaseIfUncached(old); }
    dbg(`shown ${canvas.width}x${canvas.height} · cache ${cacheInfo().pages} pages ${cacheInfo().mb} MB`);
    canvas.classList.remove('anim');
    P.stage.insertBefore(canvas, P.stage.firstChild);
    P.canvas = canvas; P.canvasKey = key;
    place(canvas, L, false);
  }
  prefetch(dpr);
}

function place(canvas, L, animate) {
  canvas.style.width = L.dw + 'px';
  canvas.style.height = L.dh + 'px';
  canvas.style.left = L.left + 'px';
  canvas.style.top = L.top + 'px';
  canvas.classList.toggle('anim', !!animate);
  canvas.style.transform = `translateY(${-L.stops[P.hi]}px)`;
}

function prefetch(dpr) {
  if (P.yt) return;   // practice mode shows videos only
  const targets = [];
  const s = P.songs[P.si];
  if (P.pi + 1 < s.pageCount) targets.push([s, P.pi + 1]);
  else if (P.si + 1 < P.songs.length && !asVid(P.songs[P.si + 1])) targets.push([P.songs[P.si + 1], 0]);
  if (P.pi > 0) targets.push([s, P.pi - 1]);
  if (P.pi + 2 < s.pageCount) targets.push([s, P.pi + 2]);
  setTimeout(() => {
    for (const [song, pi] of targets) {
      if (!P) return;
      renderPage(song, pi, layout(song, pi).dw * dpr).catch(() => {});
    }
  }, 60);
}

function updateBar(L) {
  const song = P.songs[P.si];
  P.posEl.textContent = `${P.si + 1}/${P.songs.length}`;
  P.titleEl.textContent = fullName(song);
  P.ytBtn.hidden = !song.youtube;
  const nStops = L ? L.stops.length : 1;
  let pg = L ? `p${P.pi + 1}/${song.pageCount}` : 'YouTube';
  if (nStops > 1) pg += P.hi === 0 ? ' · top half' : ' · bottom half';
  P.pgEl.textContent = pg;
  P.ytBtn.hidden = !song.youtube || asVid(song);
  P.zonesBtn.hidden = P.btnsBtn.hidden = asVid(song);   // page-turn helpers only for sheet music
  const lastView = !L || (P.pi === song.pageCount - 1 && P.hi === nStops - 1);
  const nextSong = P.songs[P.si + 1];
  P.nextEl.textContent = lastView ? (nextSong ? `Next song: ${nextSong.name}` : 'Last song') : '';
  const firstView = P.pi === 0 && P.hi === 0;
  P.prevInd.hidden = firstView;
  P.nextInd.hidden = lastView;
  P.songTag.hidden = !lastView;
  P.songTag.classList.toggle('end', !nextSong);
  P.songTag.textContent = nextSong ? `NEXT SONG › ${nextSong.name}` : 'END OF SET';
}
function pulse(el) {          // brief flash on the side the page moved towards
  if (!el || el.hidden) return;
  el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse');
}

function next() {
  if (!P) return;
  const song = P.songs[P.si];
  const n = stopsFor(P.si, P.pi);
  if (P.hi < n - 1) { P.hi++; show(true); pulse(P.prevInd); return; }
  if (!asVid(song) && P.pi < song.pageCount - 1) { P.pi++; P.hi = 0; show(false); pulse(P.prevInd); return; }
  if (P.si < P.songs.length - 1) {
    P.si++; P.pi = 0; P.hi = 0; show(false);
    flash(`${P.si + 1}/${P.songs.length} · ${P.songs[P.si].name}`);
    return;
  }
  flash('End of setlist');
}

function back() {
  if (!P) return;
  if (P.hi > 0) { P.hi--; show(true); pulse(P.nextInd); return; }
  if (P.pi > 0) { P.pi--; P.hi = stopsFor(P.si, P.pi) - 1; show(false); pulse(P.nextInd); return; }
  if (P.si > 0) {
    P.si--;
    const s = P.songs[P.si];
    P.pi = asVid(s) ? 0 : Math.max(0, s.pageCount - 1); P.hi = stopsFor(P.si, P.pi) - 1; show(false);
    flash(`Back to ${P.si + 1}/${P.songs.length} · ${s.name}`);
    return;
  }
  flash('Start of setlist');
}

function goSong(i) {
  P.si = i; P.pi = 0; P.hi = 0; show(false);
  flash(`${i + 1}/${P.songs.length} · ${P.songs[i].name}`);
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

function jumpList() {
  modal((box, close) => {
    box.append(h('div', { class: 'modal-head' }, h('h2', null, P.title || 'Songs'), h('button', { class: 'btn primary', onclick: close }, 'Close')));
    const list = h('div', { class: 'list' });
    P.songs.forEach((s, i) => list.append(
      h('button', { class: 'pick-row' + (i === P.si ? ' cur' : ''), onclick: () => { close(); goSong(i); } },
        h('span', { class: 'idx', style: { color: 'var(--amber)', fontWeight: 700, width: '28px' } }, String(i + 1)),
        h('b', null, fullName(s)), h('span', { class: 'chip' }, asVid(s) ? '▶ YouTube' : `${s.pageCount} p`))));
    box.append(list);
  });
}

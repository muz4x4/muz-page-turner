// One YouTube link per song, played in a floating window with big practice buttons:
// play/pause, back 1/2/3/5/10 seconds and playback speed. Needs internet (YouTube streams it).
import { h, icon, toast, modal, confirmBox, actionHead } from './ui.js';
import { saveSong, state, addYouTubeSong, newSetlistWith, isVideoSong, saveSetlist } from './store.js';
import { createFloatWin } from './floatwin.js';
import { controlLayout, isPhone } from './ytlayout.js';

// Speed ladder for − / +: 0.05 steps from 0.25× to 1.5×, then 2×, 2.5×, 3× (Muz, 19 Dec).
const STEP_RATES = [...Array.from({ length: 26 }, (_, i) => Math.round((0.25 + i * 0.05) * 100) / 100), 2, 2.5, 3];
function nextRate(r, dir, player) {
  r = r || 1;
  const t = dir > 0 ? STEP_RATES.find(x => x > r + 0.001) : [...STEP_RATES].reverse().find(x => x < r - 0.001);
  if (t === undefined) return r;
  let max = 2;
  try { const av = player && player.getAvailablePlaybackRates && player.getAvailablePlaybackRates(); if (av && av.length) max = Math.max(...av); } catch {}
  if (t > max + 0.001) { toast(`YouTube only allows up to ${max}× here`); return r; }
  return t;
}

// Player button graphics (style A: solid rounded, Muz chose 19 Dec). Sized in em so they grow with the button text.
const GLYPH = {
  prev: '<rect x="3" y="4" width="4" height="16" rx="1.5"/><path d="M20 5.2v13.6a1.2 1.2 0 0 1-1.9 1L8.6 13a1.2 1.2 0 0 1 0-2l9.5-6.8a1.2 1.2 0 0 1 1.9 1z"/>',
  next: '<rect x="17" y="4" width="4" height="16" rx="1.5"/><path d="M4 5.2v13.6a1.2 1.2 0 0 0 1.9 1L15.4 13a1.2 1.2 0 0 0 0-2L5.9 4.2A1.2 1.2 0 0 0 4 5.2z"/>',
  flag: '<rect x="5" y="2.5" width="2.4" height="19" rx="1.2"/><path d="M8.6 4h10.6a.9.9 0 0 1 .7 1.5L17.2 9l2.7 3.5a.9.9 0 0 1-.7 1.5H8.6z" fill="#f5a623"/>',
  start: '<rect x="3" y="4" width="4" height="16" rx="1.5" fill="#f5a623"/><path d="M20 5.2v13.6a1.2 1.2 0 0 1-1.9 1L8.6 13a1.2 1.2 0 0 1 0-2l9.5-6.8a1.2 1.2 0 0 1 1.9 1z" opacity=".6"/>',
  zero: '<rect x="3" y="4" width="4" height="16" rx="1.5"/><path d="M20 5.2v13.6a1.2 1.2 0 0 1-1.9 1L8.6 13a1.2 1.2 0 0 1 0-2l9.5-6.8a1.2 1.2 0 0 1 1.9 1z" opacity=".6"/>',
  auto: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M20.5 3.5v5h-5z"/><path d="M10 8.6v6.8a.8.8 0 0 0 1.2.7l5.2-3.4a.8.8 0 0 0 0-1.4l-5.2-3.4a.8.8 0 0 0-1.2.7z"/>',
  flagoff: '<path d="M6 21V4M6 4h11l-2.5 4L17 12H6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M3.5 3.5l17 17" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  play: '<path d="M7 4.6v14.8a1.3 1.3 0 0 0 2 1.1l11.3-7.4a1.3 1.3 0 0 0 0-2.2L9 3.5a1.3 1.3 0 0 0-2 1.1z"/>',
  pause: '<rect x="5" y="4" width="5" height="16" rx="1.6"/><rect x="14" y="4" width="5" height="16" rx="1.6"/>',
  back: '<path d="M12 5l-7 7 7 7M20 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>',
  fwd: '<path d="M4 5l7 7-7 7M12 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>',
};
function glyph(name) {
  const sp = document.createElement('span'); sp.className = 'yt-g yt-g-' + name; sp.setAttribute('aria-hidden', 'true');
  sp.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor">${GLYPH[name]}</svg>`;
  return sp;
}
// Speed shown with at least one decimal: 1.0×, 0.25×, 1.05×
const fmtRate = r => !(r > 0) ? '1.0×' : (Math.round(r * 100) / 100).toFixed(Math.round(r * 100) % 10 ? 2 : 1) + '×';
// Auto-next button: a graphic with a small "Auto: on/off" underneath
function autoButton(onclick) {
  const lbl = h('span', { class: 'yt-auto-l' });
  const btn = h('button', { class: 'btn pv-auto', 'aria-label': 'Auto-next', onclick }, glyph('auto'), lbl);
  return { btn, show: on => { lbl.textContent = on ? 'Auto: on' : 'Auto: off'; btn.classList.toggle('on', on); } };
}
// Where videos open (Muz, v1.42.0): "Start ⚑" = the song's start flag (or 0:00); "⟲ Resume" = where it was left.
const FROM_KEY = 'mpt.ytFrom';
const MINI_KEY = 'mpt.ytMini';
const isMini = () => localStorage.getItem(MINI_KEY) === '1';
const fromStart = () => localStorage.getItem(FROM_KEY) !== 'resume';
let fromBtns = [];
function fromButton(getSong) {
  const btn = h('button', { class: 'btn yt-from', 'aria-label': 'Where videos open: start flag or resume', onclick: () => {
    localStorage.setItem(FROM_KEY, fromStart() ? 'resume' : 'start');
    fromBtns = fromBtns.filter(f => f.btn.isConnected); fromBtns.forEach(f => f.show());
    toast(fromStart() ? 'Videos now open at the start flag (or 0:00)' : 'Videos now carry on where you left off');
  } });
  const show = () => {
    // Always "Start ⚑" or "⟲ Resume", flag or not (Muz, v1.47.1)
    btn.replaceChildren(...(fromStart() ? [h('span', null, 'Start'), glyph('flag')] : [h('span', { class: 'yt-from-g' }, '⟲'), h('span', null, 'Resume')]));
    btn.classList.toggle('resume', !fromStart());
  };
  const f = { btn, show };
  fromBtns.push(f); show();
  return f;
}
// The song panel: "2 of 9" on the left, the title centred
function songLine() {
  const pos = h('span', { class: 'yt-songpos' }), title = h('span', { class: 'yt-songtitle' });
  return { pos, title, set(i, n, name) { pos.textContent = n > 1 && i >= 0 ? `${i + 1} of ${n}` : ''; pos.hidden = !(n > 1 && i >= 0); title.textContent = name || ''; } };
}
// Play/Pause: a big graphic with the word under it
function setPlayLabel(btn, playing) {
  const want = playing ? 'pause' : 'play';
  if (btn.dataset.st === want) return;
  btn.dataset.st = want;
  btn.replaceChildren(glyph(want), h('span', { class: 'yt-play-w' }, playing ? 'Pause' : 'Play'));
}
// icon + words in a button; after=true puts the icon on the right
const gl = (name, text, after) => after ? [h('span', null, text), glyph(name)] : [glyph(name), h('span', null, text)];

// Accepts a full YouTube link (watch, youtu.be, shorts, embed, live, music) or a bare 11-character id.
// Start time in a link: t=45, t=45s, t=1m30s, start=45.
export function ytTime(text) {
  try {
    const s = (text || '').trim();
    const u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s);
    const t = u.searchParams.get('t') || u.searchParams.get('start') || (u.hash.match(/t=([\dhms]+)/) || [])[1];
    if (!t) return null;
    if (/^\d+$/.test(t)) return +t || null;
    const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
    if (!m) return null;
    const v = (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
    return v || null;
  } catch { return null; }
}

export function ytId(text) {
  const s = (text || '').trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s);
    const host = u.hostname.replace(/^(www|m|music)\./, '');
    if (host === 'youtu.be') { const id = u.pathname.slice(1, 12); return /^[\w-]{11}$/.test(id) ? id : null; }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const v = u.searchParams.get('v');
      if (v && /^[\w-]{11}/.test(v)) return v.slice(0, 11);
      const m = u.pathname.match(/\/(embed|shorts|live|v)\/([\w-]{11})/);
      if (m) return m[2];
    }
  } catch {}
  return null;
}

export const ytIcon = () => {
  const s = icon('play');
  s.innerHTML = '<rect x="2" y="5" width="20" height="14" rx="4" fill="#e62117"/><path d="M10 9l5 3-5 3z" fill="#fff"/>';
  return s;
};

// The YouTube button on a song row: plays the video, or asks for a link if there isn't one yet.
// list (optional): a function giving the songs around it (a set, or the filtered library) for Previous / Next song.
// The Fine-tune popup: drag its title to move it. Where you leave it is remembered (portrait and landscape separately).
const FT_KEY = () => 'mpt.ftPos.' + (innerWidth > innerHeight ? 'l' : 'p');
function ftMovable(box, head) {
  const place = (x, y) => {
    const r = box.getBoundingClientRect();
    x = Math.max(4, Math.min(innerWidth - r.width - 4, x)); y = Math.max(4, Math.min(innerHeight - r.height - 4, y));
    Object.assign(box.style, { left: x + 'px', top: y + 'px', right: 'auto', transform: 'none' });
    return [x, y];
  };
  try { const v = JSON.parse(localStorage.getItem(FT_KEY()) || 'null'); if (v) place(v[0], v[1]); } catch (e) { /* ignore a bad saved value */ }
  let d = null;
  head.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation(); head.setPointerCapture(e.pointerId);
    const r = box.getBoundingClientRect(); d = { dx: e.clientX - r.left, dy: e.clientY - r.top }; box.classList.add('moving');
  });
  head.addEventListener('pointermove', e => { if (d) d.at = place(e.clientX - d.dx, e.clientY - d.dy); });
  const end = () => { if (d && d.at) localStorage.setItem(FT_KEY(), JSON.stringify(d.at)); d = null; box.classList.remove('moving'); };
  head.addEventListener('pointerup', end); head.addEventListener('pointercancel', end);
}

export function ytButton(song, onChanged, list) {
  const has = !!song.youtube;
  return h('button', {
    class: 'btn yt-btn' + (has ? '' : ' yt-none'),
    'aria-label': has ? 'Play YouTube video for ' + song.name : 'Add YouTube link for ' + song.name,
    title: has ? 'Play YouTube' : 'Add YouTube link',
    onclick: e => { e.stopPropagation(); has ? openVideo(song, list && list()) : editLink(song, onChanged); },
  }, ytIcon(), h('span', { class: 'yt-lbl' }, has ? 'YouTube' : '+ YouTube'));
}

export function editLink(song, onChanged) {
  modal((box, close) => {
    const input = h('input', { class: 'text-input', type: 'url', placeholder: 'Paste the YouTube link here', value: song.youtube ? 'https://youtu.be/' + song.youtube : '', 'aria-label': 'YouTube link' });
    const err = h('p', { class: 'status-err', hidden: true });
    const save = async () => {
      const id = ytId(input.value);
      if (!id) { err.hidden = false; err.textContent = 'That doesn’t look like a YouTube link. In the YouTube app tap Share › Copy link, then paste it here.'; return; }
      const t = ytTime(input.value), was = song.youtube, wasStart = song.ytStart;
      const put = async (link, start) => {
        song.youtube = link;
        if (start == null) delete song.ytStart; else song.ytStart = start;
        await saveSong(song);
        if (cur && cur.song.id === song.id) cur.linkChanged(song);
        onChanged && onChanged();
      };
      await put(id, t || (was === id ? wasStart : null));
      close();
      toast('YouTube link saved', was && was !== id ? { label: 'Undo', fn: () => put(was, wasStart) } : null);
    };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
    // A pasted YouTube link replaces what is in the box and saves by itself, so Save isn't another tap (Muz, v1.80.3).
    const pasted = text => { input.value = text.trim(); if (ytId(input.value)) save(); };
    input.addEventListener('paste', e => {
      const c = e.clipboardData, text = c && (c.getData('text/plain') || c.getData('text/uri-list'));
      if (text && ytId(text)) { e.preventDefault(); pasted(text); }
    });
    // The iPad shows its own small "Paste" bubble when an app reads the clipboard. No web app can turn that off.
    const paste = navigator.clipboard && navigator.clipboard.readText ? h('button', { class: 'btn', onclick: async () => {
      let text; try { text = await navigator.clipboard.readText(); } catch { toast('Tap and hold in the box, then Paste'); return; }
      pasted(text);
    } }, 'Paste') : null;
    box.append(actionHead('YouTube link', close, h('button', { class: 'btn primary', onclick: save }, 'Save')),
      h('p', { class: 'hint' }, `One video for “${song.name}”. In YouTube tap Share › Copy link, then paste it here. It saves by itself.`),
      h('div', { style: { display: 'flex', gap: '8px' } }, input, paste), err,
      h('div', { style: { display: 'flex', gap: '10px', justifyContent: 'flex-end' } },
        song.youtube && !isVideoSong(song) ? h('button', { class: 'btn danger', onclick: async () => {
          delete song.youtube; delete song.ytRate; await saveSong(song);
          if (cur && cur.song === song) cur.win.close();
          close(); toast('YouTube link removed'); onChanged && onChanged();
        } }, icon('bin'), 'Remove link') : null));
    setTimeout(() => input.focus(), 50);
  });
}

// ---------- YouTube IFrame API ----------
let apiP = null;
export function loadApi() {
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (apiP) return apiP;
  apiP = new Promise((resolve, reject) => {
    const fail = () => { apiP = null; reject(new Error('YouTube needs an internet connection')); };
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev && prev(); resolve(); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { s.remove(); fail(); };
    document.head.appendChild(s);
    setTimeout(() => { if (!(window.YT && window.YT.Player)) fail(); }, 20000);
  });
  return apiP;
}

// iPad Safari sometimes leaves the picture inside the YouTube frame laid out for an old size (the
// video drawn half off the side, black on the other). Nudging the frame's width by one pixel makes
// the player lay itself out again. Done when the video area changes size, when the app comes back
// to the front, and twice after a video loads (v1.58.0, Muz).
function nudgeFrame(video, hard) {
  const f = video.querySelector('iframe');
  if (!f || !video.isConnected) return;
  const w = video.clientWidth;
  if (!w) return;
  // v1.65.1 "hard" refit: Muz still saw a cut-off black picture on opening Play that only turning the
  // iPad fixed. A 1 px nudge is too small for YouTube to notice, so shrink the frame a lot for a moment
  // (like a rotation does), then put it back.
  if (hard) {
    f.style.width = Math.round(w * 0.6) + 'px'; f.style.height = '60%'; f.style.transform = 'translateZ(0)';
    setTimeout(() => { f.style.width = ''; f.style.height = ''; f.style.transform = ''; requestAnimationFrame(() => nudgeFrame(video)); }, 180);
    return;
  }
  // v1.60.0: also make iPadOS throw away and rebuild the frame's drawing layer, which is what
  // switching to another app and back does (Muz found that fixes it): hide it for two frames and
  // give it a new layer, then put everything back. The video keeps playing.
  f.style.width = (w - 1) + 'px';
  f.style.visibility = 'hidden';
  f.style.transform = 'translateZ(0)';
  requestAnimationFrame(() => requestAnimationFrame(() => { f.style.width = ''; f.style.visibility = ''; f.style.transform = ''; }));
}
// A small button on the video to re-fit the picture by hand, if it is ever still cut off.
function refitButton(video) {
  const b = h('button', { class: 'yt-refit', 'aria-label': 'Re-fit the video picture', title: 'Re-fit picture', onclick: e => { e.stopPropagation(); nudgeFrame(video, true); setTimeout(() => nudgeFrame(video), 600); } }, '⤢');
  // the player replaces the video area's contents, so put the button back each time
  new MutationObserver(() => { if (!b.isConnected && video.querySelector('iframe')) video.append(b); }).observe(video, { childList: true });
  return b;
}
function keepFitted(video) {
  let t = null, lastW = 0, lastH = 0;
  const later = (ms = 150) => { clearTimeout(t); t = setTimeout(() => nudgeFrame(video), ms); };
  const ro = new ResizeObserver(() => {
    const w = video.clientWidth, hh = video.clientHeight;
    if (w === lastW && hh === lastH) return;
    lastW = w; lastH = hh; later();
  });
  ro.observe(video);
  let seen = false;
  const gone = () => { if (video.isConnected) { seen = true; return false; } if (!seen) return false; ro.disconnect(); document.removeEventListener('visibilitychange', vis); window.removeEventListener('orientationchange', rot); return true; };
  const vis = () => { if (!gone() && document.visibilityState === 'visible') later(400); };
  const rot = () => { if (!gone()) later(600); };
  let hardDone = false;
  document.addEventListener('visibilitychange', vis);
  window.addEventListener('orientationchange', rot);
  // playing(): the first time each video starts playing, refit hard (picture laid out only now on iPad), and once more a second later
  return { loaded: () => { hardDone = false; later(300); setTimeout(() => nudgeFrame(video), 1500); },
    newVideo: () => { hardDone = false; },
    playing: () => { if (hardDone) return; hardDone = true; setTimeout(() => nudgeFrame(video, true), 250); setTimeout(() => nudgeFrame(video, true), 1300); } };
}

// ---------- the player window ----------
let cur = null; // { win, song, player, ready, timer }
// Play with sheet music (Muz, v1.66.0): the floating video follows the sheet. Play sets this while a set is open:
// { songs, at() = the song on show, goTo(i) = turn the sheet to a song }.
let sheet = null;
const LOAD_MS = 4000;   // a video told to play counts as playing for this long while it loads
export function attachSheet(s) { sheet = s; }
export function detachSheet() {
  sheet = null;
  if (!cur) return;
  cur.parked = false;
  cur.win.close();   // leaving the set closes the video too (Muz, v1.66.1); it is paused and its place kept
}
// The sheet moved to another song: load its video, playing only if the last one was.
// inPage: this song is shown as a big video by Play itself, so the floating one steps aside until the next sheet.
// playing: was Play's own big video playing. Returns whether a video was playing, or null if no floating video is in use.
export function sheetTurned(song, { inPage, playing }) {
  if (!cur || !(cur.win.isShown() || cur.parked)) return null;
  const was = cur.parked ? playing : cur.wasPlaying();
  if (inPage) { if (!cur.parked) { cur.win.close(); cur.parked = true; } return was; }
  if (cur.parked) { cur.parked = false; cur.win.show(); }
  else if (cur.song.id === song.id) { cur.showNav(); return was; }
  cur.go(song, was);
  return was;
}
export const isVideoOpen = () => !!cur && cur.win.isShown();

const RATES = [0.25, 0.5, 0.75, 1];

// Where each song's video was left, so it carries on from there next time (kept on this device).
const POS_KEY = 'mpt.ytPos';
const getPos = id => { try { return (JSON.parse(localStorage.getItem(POS_KEY) || '{}') || {})[id] || 0; } catch { return 0; } };
function setPos(id, t) {
  let all = {};
  try { all = JSON.parse(localStorage.getItem(POS_KEY) || '{}') || {}; } catch {}
  all[id] = Math.max(0, Math.floor(t || 0));
  localStorage.setItem(POS_KEY, JSON.stringify(all));
}
// Save where a player is. Inside the last 10 seconds counts as finished, so next time it opens from the start flag.
function savePos(id, player) {
  const t = player.getCurrentTime(), d = player.getDuration();
  setPos(id, d > 0 && t >= d - 10 ? 0 : t);
}
// Only once it has really played: turning past a waiting video must not wipe where it was left.
const remember = () => { if (cur && cur.ready && cur.played) { try { savePos(cur.vid, cur.player); } catch {} } };
// Where a video opens: Start mode = the start flag (or 0:00); Resume mode = where it was left (else the flag).
const startOf = song => (fromStart() ? (song.ytStart || 0) : (getPos(song.youtube) || song.ytStart || 0));
// "Set start" controls shared by both players. getP() gives { song, player, ready }.
function markControls(getP, after) {
  const markLbl = h('span', { class: 'yt-mark-t' });
  // Clear flag lives in the Fine-tune popup (Muz, v1.43.1: the ✕ on the Start panel looked out of place)
  // Padlock (Muz, v1.65.0): once a song has a start flag, Set start shows "🔒 Locked" and Fine-tune / Clear are greyed.
  // Tap 🔒 to unlock for 15 s; it locks again after Set start, Fine-tune Save/Cancel, Clear, a song change or the 15 s.
  let unlocked = false, lockT = null, lockSong = null;
  const isLocked = () => { const s = getP().song; return !!(s && s.ytStart != null && !unlocked); };
  const relock = () => { clearTimeout(lockT); lockT = null; if (!unlocked) return; unlocked = false; show(); };
  const armLock = () => { clearTimeout(lockT); lockT = setTimeout(() => { if (fine) { armLock(); return; } relock(); }, 15000); };
  const lockedMsg = () => toast('The start is locked. Tap Locked first to change it.');
  const clearFlag = async song => {
    const was = song.ytStart; delete song.ytStart; await saveSong(song); relock(); show();
    toast('Start flag cleared: videos open at 0:00', { label: 'Undo', fn: async () => { song.ytStart = was; await saveSong(song); show(); } });
  };
  const fineTxt = h('span', { class: 'yt-fine-t' }, '± Fine-tune popup');
  const fineBtn = h('button', { class: 'btn yt-fine', 'aria-label': 'Fine-tune the start', onclick: () => { if (isLocked()) { lockedMsg(); return; } fineTune(); } }, fineTxt);
  let fine = null;
  // A vertical slider, up to 3 s either way. Each move jumps the video to the new start and plays it so you can hear it.
  function fineTune() {
    const P = getP(); if (!P.song || P.song.ytStart == null) return;
    if (fine) { fine.close(); return; }
    const song = P.song, base = song.ytStart, RANGE = 3;
    let off = 0, drag = false;
    const val = h('b', { class: 'ft-val' }), offEl = h('span', { class: 'ft-off' });
    const thumb = h('div', { class: 'ft-thumb' }), fillEl = h('div', { class: 'ft-fill' });
    const track = h('div', { class: 'ft-track', role: 'slider', 'aria-label': 'Start adjustment', 'aria-valuemin': -RANGE, 'aria-valuemax': RANGE, tabindex: 0 }, h('div', { class: 'ft-mid' }), fillEl, thumb);
    const t = () => Math.max(0, Math.round((base + off) * 10) / 10);
    const draw = () => {
      const f = (RANGE - off) / (2 * RANGE);          // 0 = top (+3 s), 1 = bottom (−3 s)
      thumb.style.top = `calc(16px + ${f} * (100% - 32px))`;
      fillEl.style.top = `calc(16px + ${Math.min(f, 0.5)} * (100% - 32px))`; fillEl.style.bottom = `calc(16px + ${1 - Math.max(f, 0.5)} * (100% - 32px))`;
      val.textContent = fmtT(t());
      offEl.textContent = off === 0 ? 'no change' : (off > 0 ? '+' : '−') + Math.abs(off).toFixed(1) + ' s';
      track.setAttribute('aria-valuenow', off);
    };
    const test = () => { const Q = getP(); if (!Q.ready || Q.song !== song) return; Q.player.seekTo(t(), true); Q.player.playVideo(); after(); };
    const setOff = (o, play) => { off = Math.round(Math.max(-RANGE, Math.min(RANGE, o)) * 10) / 10; if (base + off < 0) off = Math.round(-base * 10) / 10; draw(); if (play) test(); };
    const fromY = y => { const r = track.getBoundingClientRect(); return RANGE - ((y - r.top - 16) / (r.height - 32)) * 2 * RANGE; };
    track.addEventListener('pointerdown', e => { e.preventDefault(); drag = true; track.setPointerCapture(e.pointerId); setOff(fromY(e.clientY)); });
    track.addEventListener('pointermove', e => { if (drag) setOff(fromY(e.clientY)); });
    const up = () => { if (!drag) return; drag = false; test(); };
    track.addEventListener('pointerup', up); track.addEventListener('pointercancel', up);
    track.addEventListener('keydown', e => { if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); setOff(off + 0.1, true); } if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); setOff(off - 0.1, true); } });
    const head = h('div', { class: 'ft-head', title: 'Drag to move' }, h('span', { class: 'ft-grip', 'aria-hidden': 'true' }, '⠿'), 'Fine-tune start');
    const box = h('div', { class: 'yt-ft', role: 'dialog', 'aria-label': 'Fine-tune start' },
      head,
      val, offEl,
      h('button', { class: 'btn small ft-step', 'aria-label': 'Later by 0.1 second', onclick: () => setOff(off + 0.1, true) }, '▲ +0.1'),
      h('div', { class: 'ft-scale' }, h('span', null, '+3 s'), track, h('span', null, '−3 s')),
      h('button', { class: 'btn small ft-step', 'aria-label': 'Earlier by 0.1 second', onclick: () => setOff(off - 0.1, true) }, '▼ −0.1'),
      h('button', { class: 'btn ft-test', onclick: test }, '▶ Test'),
      h('button', { class: 'btn primary', onclick: async () => {
        const was = song.ytStart; song.ytStart = t(); await saveSong(song); close(); relock(); show();
        toast(`Start set at ${fmtT(song.ytStart)} for ${song.name} (locked)`, { label: 'Undo', ms: 20000, fn: async () => { song.ytStart = was; await saveSong(song); show(); } });
      } }, 'Save'),
      h('button', { class: 'btn', onclick: () => close() }, 'Cancel'));
    const close = () => { box.remove(); fine = null; fineBtn.classList.remove('on'); fineTxt.textContent = '± Fine-tune popup'; relock(); };
    fine = { close, song };
    fineBtn.classList.add('on'); fineTxt.textContent = '✕ Close popup';
    document.body.append(box); draw();
    ftMovable(box, head);
  }
  const go = t => { const P = getP(); if (!P.ready) return; P.player.seekTo(Math.max(0, t), true); setPos(P.song.youtube, t); after(); };
  const startBtn = h('button', { class: 'btn yt-back', 'aria-label': 'Back to the marked start', onclick: () => go(getP().song.ytStart || 0) }, ...gl('start', 'Start'), glyph('flag'));
  // Clear flag sits in the Start panel under Set start, Fine-tune to the right, only while a flag is set (Muz, v1.46.0; swapped v1.47.1)
  const clearBtn = h('button', { class: 'btn yt-back yt-clear', 'aria-label': 'Clear the start flag', onclick: () => { const P = getP(); if (isLocked()) { lockedMsg(); return; } if (P.song && P.song.ytStart != null) { closeFine(); clearFlag(P.song); } } }, glyph('flagoff'), markLbl);
  // Amber outline, crossed-out flag + start time, no word (Muz, v1.47.1)
  // The start time shows on Clear ⚑, not on Fine-tune (Muz, v1.47.1)
  const zeroBtn = h('button', { class: 'btn yt-back', 'aria-label': 'Back to the very beginning', onclick: () => go(0) }, ...gl('zero', '0:00'));
  const setLbl = h('span', null, 'Set start'), setFlag = glyph('flag');
  const setBtn = h('button', { class: 'btn yt-back yt-set', onclick: async () => {
    if (isLocked()) { unlocked = true; armLock(); show(); toast('Unlocked for 15 s: tap Set start, Fine-tune or Clear. It locks again after.'); return; }
    const P = getP(); if (!P.ready) return;
    const now = Math.max(0, Math.round(P.player.getCurrentTime() * 10) / 10);
    // At 0:00 a start flag means nothing: offer to turn the flag off instead (Muz, v1.44.0)
    if (now < 0.5) {
      if (P.song.ytStart == null) { toast('The video is at 0:00. Play to where the song starts, then tap Set start.'); return; }
      const song = P.song;
      if (await confirmBox('Reset the start to 0:00?', `The video is at the very beginning. This turns off the start flag for “${song.name}” (it was ${fmtT(song.ytStart)}), so the video plays from 0:00 and the flag buttons hide.`, 'Reset to 0:00', true)) clearFlag(song);
      return;
    }
    const song = P.song, was = song.ytStart;
    song.ytStart = now; await saveSong(song); relock(); show();
    toast(`Start set at ${fmtT(song.ytStart)} for ${song.name} (locked)`, { label: 'Undo', ms: 20000, fn: async () => { if (was == null) delete song.ytStart; else song.ytStart = was; await saveSong(song); show(); } });
  } }, setLbl, setFlag);
  function show() {
    const { song } = getP();
    const has = song && song.ytStart != null;
    // No start flag yet: only "Set start ⚑" (and 0:00) show; the flag buttons appear once one is set (Muz, v1.42.1)
    fineBtn.hidden = startBtn.hidden = clearBtn.hidden = !has;
    if (song !== lockSong) { lockSong = song; if (unlocked) { unlocked = false; clearTimeout(lockT); } }
    const lk = has && !unlocked, open = has && unlocked;
    setBtn.classList.toggle('yt-locked', lk); setBtn.classList.toggle('yt-unlocked', open);
    setLbl.className = 'ic-lbl'; setLbl.replaceChildren(...(lk ? [icon('lock'), 'Locked'] : open ? [icon('unlock'), 'Set start'] : ['Set start'])); setFlag.style.display = lk ? 'none' : '';
    setBtn.setAttribute('aria-label', lk ? 'Start locked: tap to unlock' : 'Set the start here');
    fineBtn.classList.toggle('yt-lk-dim', lk); clearBtn.classList.toggle('yt-lk-dim', lk);
    if (has) markLbl.textContent = fmtT(song.ytStart);
    if (fine && fine.song !== song) fine.close();
    if (mk.onShow) mk.onShow();
  }
  const closeFine = () => { if (fine) fine.close(); };
  const mk = { startBtn, zeroBtn, setBtn, fineBtn, clearBtn, show, closeFine };
  return mk;
}
const fmt = t => { t = Math.max(0, Math.floor(t || 0)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
// The button groups shared by both players (see ytlayout.js). b holds the elements.
function playerGroups(b) {
  const I = (id, el, big) => ({ id, el, big });
  const rateIds = b.rateBtns.map((x, k) => 'r' + k);
  return [
    { id: 'N', name: 'Song', items: [I('pos', b.line.pos), I('title', b.line.title)],
      layout: () => ({ cols: 6, rows: 1, at: { pos: [1, 1, 1, 1], title: [2, 1, 4, 1] }, same: [['pos', 'title']] }) },
    { id: 'A', name: 'Play', items: [I('play', b.play, true), I('back10', b.back10), I('b5', b.backs[3]), I('fwd10', b.fwd10)],
      layout: () => ({ cols: 3, rows: 5, at: { play: [1, 1, 3, 3], back10: [1, 4, 1, 2], b5: [2, 4, 1, 2], fwd10: [3, 4, 1, 2] }, same: [['back10', 'b5', 'fwd10']] }) },
    { id: 'T', name: 'Time', items: [I('time', b.time)] },
    { id: 'B', name: 'Songs', items: [I('prev', b.prev), I('next', b.next)] },
    // Auto-next on top (half height), the Start ⚑ / ⟲ Resume switch under it (Muz, v1.42.0)
    { id: 'X', name: 'Auto-next', items: [I('auto', b.auto), I('from', b.from)],
      layout: (ids, wide) => ({ cols: wide ? ids.length : 1, rows: wide ? 1 : ids.length, at: Object.fromEntries(ids.map((id, k) => [id, wide ? [k + 1, 1, 1, 1] : [1, k + 1, 1, 1]])), same: [ids] }) },
    // small steps always on one line (Muz)
    { id: 'C', name: 'Small steps', items: b.backs.slice(0, 3).map(x => I('b' + x.dataset.n, x)),
      layout: ids => ({ cols: ids.length, rows: 1, at: Object.fromEntries(ids.map((id, k) => [id, [k + 1, 1, 1, 1]])), same: [ids] }) },
    // Start, Set start, 0:00 and Fine-tune with its ✕; with no start mark Set start fills Fine-tune's place
    // with a flag: Clear flag ⚑ on the right, the height of both rows
    { id: 'D', name: 'Start', items: [I('start', b.MK.startBtn), I('set', b.MK.setBtn), I('zero', b.MK.zeroBtn), I('fine', b.MK.fineBtn), I('clear', b.MK.clearBtn)],
      layout: ids => { const f = ids.includes('fine'), st = ids.includes('start'), c = ids.includes('clear'); if (!st) return { cols: 2, rows: 1, at: { zero: [1, 1, 1, 1], set: [2, 1, 1, 1] } }; const C = c ? 16 : 12;
        return { cols: C, rows: 2, at: { start: [1, 1, 6, 1], set: [7, 1, 6, f ? 1 : 2], zero: st ? [1, 2, 6, 1] : [1, 1, 6, 2], fine: [13, 1, 4, 2], clear: [7, 2, 6, 1] }, same: st ? [['start', 'zero']] : [] }; } },
    // − 1.0× + on one line, the four speeds on the next
    { id: 'E', name: 'Speed', items: [I('slower', b.slower), I('rate', b.rate), I('faster', b.faster), ...b.rateBtns.map((x, k) => I('r' + k, x))],
      layout: () => { const at = { slower: [1, 1, 4, 1], rate: [5, 1, 4, 1], faster: [9, 1, 4, 1] }; rateIds.forEach((id, k) => { at[id] = [1 + k * 3, 2, 3, 1]; }); return { cols: 12, rows: 2, at, same: [rateIds, ['slower', 'faster']] }; } },
    // Ads? gets its own panel right of Speed, top to bottom; drag the border to size it (Muz). Floating window only.
    ...(b.ads ? [{ id: 'F', name: 'Ads', items: [I('ads', b.ads)] }] : []),
  ];
}
// Like fmt but keeps tenths when there are any (a fine-tuned start such as 1:23.4).
const fmtT = t => { const d = Math.round(Math.max(0, t || 0) * 10); return fmt(Math.floor(d / 10)) + (d % 10 ? '.' + (d % 10) : ''); };

export function openVideo(song, list) {
  if (!song || !song.youtube) return;
  const songs = (list || []).filter(x => x && x.youtube);
  if (cur) {
    // The player is kept between opens, so this tap can start it straight away (iPad allows play from a tap).
    const wasHidden = !cur.win.isShown();
    cur.list = songs.length > 1 ? songs : (songs.length ? songs : wasHidden ? [] : cur.list);
    if (wasHidden) cur.win.show();
    cur.parked = false;
    if (cur.song.id === song.id && !cur.blank && (!cur.vid || cur.vid === song.youtube)) { cur.hold = true; cur.showNav(); if (cur.ready) cur.player.playVideo(); return; }
    cur.go(song, true);
    return;
  }
  const linkBtn = h('button', { class: 'btn rs-b yt-linkb', 'aria-label': 'YouTube link for this song', title: 'Change or remove the YouTube link', onclick: () => editLink(cur.song) }, ytIcon(), 'Link');
  // Mini: a small video tile in a corner, so you can listen and watch while reading the sheet music (Muz, v1.48.0).
  // YouTube must stay visible to play, so it is a small picture, not sound only.
  const miniBtn = h('button', { class: 'btn rs-b yt-minib', 'aria-label': 'Make the video small', title: 'Small video in a corner', onclick: () => setMini(!isMini()) });
  const PH = isPhone();
  const FULL_KEY = PH ? 'youtube-ph' : 'youtube';   // iPhone: a taller window with finger-size buttons (v1.70.0)
  const FULL_GEO = PH ? { portrait: { x: 0.02, y: 0.06, w: 0.96, h: 0.87 }, landscape: { x: 0.02, y: 0.02, w: 0.96, h: 0.96 } } : { portrait: { x: 0.08, y: 0.08, w: 0.84, h: 0.5 }, landscape: { x: 0.02, y: 0.1, w: 0.55, h: 0.8 } };
  // default: bottom right, above the Back/Next buttons; wider on a phone
  const MINI_GEO = { portrait: PH ? { x: 0.38, y: 0.6, w: 0.6, h: 0.24 } : { x: 0.56, y: 0.62, w: 0.42, h: 0.22 }, landscape: { x: 0.7, y: 0.46, w: 0.28, h: 0.36 } };
  const win = createFloatWin({
    key: isMini() ? 'youtube-mini' : FULL_KEY, title: song.name, className: 'yt-win', buttons: [miniBtn, linkBtn],
    defaults: isMini() ? MINI_GEO : FULL_GEO,
    keepOnClose: true,
    onClose: () => { MK.closeFine(); remember(); if (cur && cur.ready) { try { cur.player.pauseVideo(); } catch {} } },
  });
  const video = h('div', { class: 'yt-video' }, h('div', { class: 'yt-msg' }, 'Loading YouTube…'));
  const fitted = keepFitted(video);
  const refit = refitButton(video);
  const playBtn = h('button', { class: 'btn primary yt-play', onclick: () => {
    if (!cur.ready) return;
    const st = cur.player.getPlayerState();
    if (st === 1 || st === 3) { cur.pend = 0; cur.player.pauseVideo(); } else cur.player.playVideo();
  } });
  setPlayLabel(playBtn, false);
  const timeEl = h('span', { class: 'yt-time' }, '0:00');
  const MK = markControls(() => cur, () => tick());
  const jump = n => () => { if (!cur.ready) return; cur.player.seekTo(Math.max(0, cur.player.getCurrentTime() + n), true); tick(); };
  const back10 = h('button', { class: 'btn yt-back yt-big10', 'aria-label': 'Back 10 seconds', onclick: jump(-10) }, ...gl('back', '10 s'));
  const fwd10 = h('button', { class: 'btn yt-back yt-big10', 'aria-label': 'Forward 10 seconds', onclick: jump(10) }, ...gl('fwd', '10 s', true));
  const backs = [1, 2, 3, 5].map(n => h('button', { class: 'btn yt-back', 'data-n': n, 'aria-label': `Back ${n} seconds`, onclick: jump(-n) }, ...gl('back', n + 's')));
  const rateEl = h('span', { class: 'yt-rate' }, '1.0×');
  const step = d => () => setRate(nextRate(cur.song.ytRate || 1, d, cur.ready && cur.player));
  const rateBtns = RATES.map(r => h('button', { class: 'btn small', onclick: () => setRate(r) }, fmtRate(r)));
  // Reminder of the Safari setting that lets YouTube Premium (no ads) work in the app.
  const SETTING = 'Prevent Cross-Site Tracking';
  const copyBtn = h('button', { class: 'btn small', onclick: async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(SETTING); ok = true; } catch {}
    if (!ok) {
      const ta = h('textarea', { style: { position: 'fixed', opacity: 0 } }); ta.value = SETTING;
      document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch {}
      ta.remove();
    }
    toast(ok ? 'Copied. In iPad Settings, tap Search and paste.' : 'Could not copy. Search Settings for: ' + SETTING);
  } }, 'Copy setting name');
  const adsTip = h('div', { class: 'yt-tip', hidden: true },
    h('span', null, `Ads showing? In iPad Settings search “${SETTING}” (Apps › Safari) and turn it OFF. Then swipe this app away and open it again. Sign in to YouTube Premium in Safari first.`),
    copyBtn);
  const adsBtn = h('button', { class: 'btn small yt-ads', onclick: () => { adsTip.hidden = !adsTip.hidden; } }, 'Ads?');
  const line = songLine();
  const prevBtn = h('button', { class: 'btn yt-skip', 'aria-label': 'Previous song', onclick: () => skip(-1) }, ...gl('prev', 'Previous'));
  const nextBtn = h('button', { class: 'btn yt-skip', 'aria-label': 'Next song', onclick: () => skip(1) }, ...gl('next', 'Next', true));
  const AU = autoButton(() => { localStorage.setItem(AUTO_KEY, autoNextOn() ? '0' : '1'); showNav(); });
  const FR = fromButton(() => cur && cur.song); MK.onShow = FR.show;
  const LY = controlLayout({ key: 'float', sizes: { p: PH ? 0.6 : 0.5, l: 0.5 }, groups: playerGroups({
    play: playBtn, back10, fwd10, time: timeEl, prev: prevBtn, line, next: nextBtn, auto: AU.btn, from: FR.btn, backs, MK,
    slower: h('button', { class: 'btn yt-back', 'aria-label': 'Slower', onclick: step(-0.05) }, '−'), rate: rateEl,
    faster: h('button', { class: 'btn yt-back', 'aria-label': 'Faster', onclick: step(0.05) }, '+'), rateBtns, ads: adsBtn }) });
  LY.area.classList.add('yt-area');
  LY.area.append(adsTip);
  const miniPlay = h('button', { class: 'btn primary yt-mplay', 'aria-label': 'Play or pause', onclick: () => playBtn.click() });
  const miniTime = h('span', { class: 'yt-mtime' }, '0:00');
  setPlayLabel(miniPlay, false);
  const miniBar = h('div', { class: 'yt-mini-bar' },
    h('button', { class: 'btn yt-mb', 'aria-label': 'Back 5 seconds', onclick: jump(-5) }, ...gl('back', '5s')),
    miniPlay, miniTime,
    h('button', { class: 'btn yt-mb', 'aria-label': 'Forward 10 seconds', onclick: jump(10) }, ...gl('fwd', '10s', true)));
  win.body.append(video, LY.bar, LY.area, miniBar);
  win.body.classList.add('yt-body');
  function showMini() {
    const m = isMini();
    win.el.classList.toggle('yt-mini', m);
    miniBtn.replaceChildren(h('span', { class: 'yt-mini-g', 'aria-hidden': 'true' }, m ? '⤢' : '▭'), m ? 'Big' : 'Mini');
    miniBtn.setAttribute('aria-label', m ? 'Make the video big again' : 'Make the video small');
    if (m) MK.closeFine();
  }
  function setMini(m) {
    localStorage.setItem(MINI_KEY, m ? '1' : '0');
    win.useGeo(m ? 'youtube-mini' : FULL_KEY, m ? MINI_GEO : FULL_GEO, m ? 200 : 300, m ? 150 : 220);
    showMini();
  }
  if (isMini()) win.useGeo('youtube-mini', MINI_GEO, 200, 150);
  showMini();
  // loaded: the YouTube player is there. blank: the song on show has no video, so every button waits (ready is false).
  // vid: the video the player really holds (the song's link can change under it).
  // hold: start playing once it can. pend: told to play, still loading. parked: hidden while Play shows a big video.
  cur = { win, song, player: null, vid: null, loaded: false, blank: false, hold: true, pend: 0, played: false, parked: false, timer: null, list: songs.length > 1 ? songs : [],
    get ready() { return this.loaded && !this.blank; } };
  cur.wasPlaying = () => {
    if (!cur.ready) return cur.hold;
    const st = cur.player.getPlayerState();
    return st === 1 || st === 3 || Date.now() < cur.pend;
  };
  const noVid = h('div', { class: 'yt-msg yt-novid' }, 'No video for this song');
  const idx = () => cur.list.findIndex(x => x.id === cur.song.id);
  function showNav() {
    const L = sheet ? sheet.songs : cur.list, i = sheet ? sheet.at() : idx();   // in Play the buttons go through the set
    const on = L.length > 1 && i >= 0;
    line.set(i, L.length, cur.song.name);
    // one video on its own: Previous, Next and Auto-next do nothing, so show them greyed out
    prevBtn.disabled = !on || i <= 0; nextBtn.disabled = !on || i >= L.length - 1;
    AU.btn.disabled = !on;
    AU.show(autoNextOn());
  }
  function go(sg, autoplay) {
    remember();
    cur.song = sg; cur.lastSaved = 0; cur.played = false;
    cur.hold = !!autoplay; cur.pend = 0;
    cur.blank = !sg.youtube;
    win.setTitle(sg.name);
    if (cur.blank) {
      video.append(noVid);
      if (cur.loaded) cur.player.pauseVideo();
      setPlayLabel(playBtn, false); setPlayLabel(miniPlay, false);
      timeEl.textContent = miniTime.textContent = '–';
      showRate();
    } else {
      noVid.remove();
      if (cur.ready) loadSong(autoplay);
    }
    showNav(); MK.show();
  }
  function loadSong(autoplay) {
    const o = { videoId: cur.song.youtube, startSeconds: startOf(cur.song) };
    fitted.newVideo();
    cur.vid = o.videoId;
    if (autoplay) { cur.pend = Date.now() + LOAD_MS; cur.player.loadVideoById(o); } else cur.player.cueVideoById(o);
    applyRate();
  }
  function skip(d) {
    if (sheet) { const k = sheet.at() + d; if (sheet.songs[k]) sheet.goTo(k); return; }   // in Play the sheet moves, and the video follows it
    const i = idx(), n = cur.list[i + d];
    if (i < 0 || !n) return;
    const st = cur.ready ? cur.player.getPlayerState() : -1;
    go(n, st === 1 || st === 3);
  }
  // A new link was saved for the song on show: swap the video now. Playing stays playing, paused stays paused.
  // While the window is closed nothing is loaded; opening it again does that.
  cur.linkChanged = sg => {
    if (!cur.win.isShown()) return;
    if (cur.blank || (cur.vid && cur.vid !== sg.youtube)) go(sg, cur.wasPlaying()); else MK.show();
  };
  cur.go = go; cur.showNav = showNav;
  showNav(); MK.show();

  function setRate(r) {
    r = Math.min(3, Math.max(0.25, r));
    cur.song.ytRate = r; saveSong(cur.song);
    applyRate();
  }
  function applyRate() {
    const want = cur.song.ytRate || 1;
    if (cur.ready) cur.player.setPlaybackRate(want);
    showRate();
  }
  function showRate() {
    let r = cur && cur.ready ? cur.player.getPlaybackRate() : 0;
    if (!(r > 0)) r = cur.song.ytRate || 1;   // the player can report nothing before it has started (showed NaN×)
    rateEl.textContent = fmtRate(r);
    rateBtns.forEach((b, k) => b.classList.toggle('on', Math.abs(RATES[k] - r) < 0.001));
  }
  function tick() {
    if (!cur || !cur.ready) return;
    const t = cur.player.getCurrentTime();
    if (cur.played && Math.abs(t - (cur.lastSaved || 0)) >= 2) { savePos(cur.vid, cur.player); cur.lastSaved = t; }
    timeEl.textContent = fmt(t) + ' / ' + fmt(cur.player.getDuration());
    miniTime.textContent = fmt(t);
    const st = cur.player.getPlayerState();
    setPlayLabel(playBtn, st === 1 || st === 3);
    setPlayLabel(miniPlay, st === 1 || st === 3);
  }
  showRate();

  loadApi().then(() => {
    if (!cur || cur.win !== win) return;
    const holder = h('div');
    video.replaceChildren(holder);
    if (cur.blank) video.append(noVid);
    cur.vid = song.youtube;
    cur.player = new window.YT.Player(holder, {
      videoId: cur.vid, width: '100%', height: '100%',
      playerVars: { start: Math.floor(startOf(song)), playsinline: 1, rel: 0, modestbranding: 1, origin: location.origin },
      events: {
        onReady: () => {
          if (!cur) return; cur.loaded = true; fitted.loaded(); applyRate(); tick(); cur.timer = setInterval(tick, 500);
          if (cur.blank) return;
          const play = cur.hold && cur.win.isShown();
          if (cur.song.youtube && cur.song.youtube !== cur.vid) { loadSong(play); return; }   // the sheet was turned, or the link changed, while YouTube was loading
          if (!play) return;
          cur.pend = Date.now() + LOAD_MS;
          { const s0 = startOf(cur.song); if (s0 % 1) cur.player.seekTo(s0, true); }
          // Start playing straight away (the tap on the YouTube button allows it). If the iPad blocks it, say so.
          try { cur.player.playVideo(); } catch {}
          setTimeout(() => { if (cur && cur.ready && ![1, 3].includes(cur.player.getPlayerState())) toast('Tap Play (or the video) to start it'); }, 2500);
        },
        onStateChange: e => {
          if (!cur) return;
          if (e.data === 1 && (cur.blank || !cur.win.isShown())) { cur.player.pauseVideo(); return; }   // started late, after we moved on
          if (cur.blank) return;
          if (e.data === 1) { cur.pend = 0; cur.played = true; }
          tick();
          if (e.data === 1) fitted.playing();
          if (e.data === 0) setPos(cur.vid, 0);
          if (e.data === 0 && sheet) {
            // In Play a finished video turns the sheet to the next song, only from Mini and only with Auto-next on.
            const i = sheet.at();
            if (autoNextOn() && isMini() && cur.win.isShown() && sheet.songs[i + 1]) { cur.pend = Date.now() + LOAD_MS; sheet.goTo(i + 1); }
            return;
          }
          if (e.data === 0 && autoNextOn()) { const i = idx(); if (i >= 0 && cur.list[i + 1]) { go(cur.list[i + 1], true); } }
        },
        onPlaybackRateChange: () => showRate(),
        onError: e => {
          if (Date.now() < cur.pend) cur.pend = Infinity;   // can't play: treat it like a song with no video, so the next one still starts
          const msg = { 2: 'That YouTube link is not valid.', 5: 'This video can’t play here.', 100: 'This video was removed or is private.', 101: 'The owner doesn’t allow this video to play outside YouTube.', 150: 'The owner doesn’t allow this video to play outside YouTube.' }[e.data] || 'YouTube could not play this video.';
          toast(msg, { label: 'Open YouTube', fn: () => window.open('https://youtu.be/' + cur.song.youtube, '_blank') });
        },
      },
    });
  }).catch(e => { video.replaceChildren(h('div', { class: 'yt-msg' }, e.message)); });

  // Tapping the video moves keyboard focus into YouTube's frame, where the pedal can't be heard.
  // Take focus straight back so the pedal always turns pages.
  window.addEventListener('blur', keepKeys);
}

function keepKeys() {
  setTimeout(() => {
    const a = document.activeElement;
    if (cur && a && a.tagName === 'IFRAME' && cur.win.el.contains(a)) { a.blur(); window.focus(); }
  }, 0);
}


// ---------- YouTube-only songs and playlists ----------
// The playlist id in a link like ...?list=PL... (also on a watch link that is part of a playlist).
export function playlistId(text) {
  const t = (text || '').trim();
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t);
    const l = u.searchParams.get('list');
    return l && /^[\w-]{10,}$/.test(l) ? l : null;
  } catch { return null; }
}

const waitFor = (fn, ms = 8000, step = 200) => new Promise(resolve => {
  const t0 = Date.now();
  const go = () => { let v = null; try { v = fn(); } catch {} if (v) return resolve(v); if (Date.now() - t0 > ms) return resolve(null); setTimeout(go, step); };
  go();
});

// A hidden player used only to read playlists and video titles (no key needed).
let helperP = null;
function helperPlayer() {
  if (helperP) return helperP;
  helperP = loadApi().then(() => new Promise((resolve, reject) => {
    const box = h('div', { class: 'yt-helper', 'aria-hidden': 'true' });
    const inner = h('div');
    box.append(inner); document.body.append(box);
    const p = new window.YT.Player(inner, { width: '320', height: '180', playerVars: { playsinline: 1, origin: location.origin }, events: { onReady: () => resolve(p) } });
    setTimeout(() => reject(new Error('YouTube did not answer')), 20000);
  })).catch(e => { helperP = null; throw e; });
  return helperP;
}
let helperQ = Promise.resolve();
const withHelper = fn => (helperQ = helperQ.then(() => helperPlayer().then(fn)).catch(() => null));

export async function videoTitle(id) {
  try {   // YouTube's own oEmbed answer (no key)
    const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id));
    if (r.ok) { const j = await r.json(); if (j && j.title) return String(j.title).trim(); }
  } catch {}
  return withHelper(async p => {   // or ask a hidden player for the video's details
    p.cueVideoById(id);
    const t = await waitFor(() => { const d = p.getVideoData && p.getVideoData(); return d && d.video_id === id && d.title; });
    return t ? String(t).trim() : null;
  });
}

// Reads a playlist with its own fresh hidden player, so an earlier playlist can never be returned.
export async function playlistIds(listId) {
  await loadApi();
  const box = h('div', { class: 'yt-helper', 'aria-hidden': 'true' });
  const inner = h('div');
  box.append(inner); document.body.append(box);
  let p = null;
  try {
    p = await new Promise((resolve, reject) => {
      const pl = new window.YT.Player(inner, { width: '320', height: '180',
        playerVars: { listType: 'playlist', list: listId, playsinline: 1, origin: location.origin },
        events: { onReady: () => resolve(pl), onError: () => {} } });
      setTimeout(() => reject(new Error('YouTube did not answer')), 20000);
    });
    const ids = await waitFor(() => {
      const pid = p.getPlaylistId ? p.getPlaylistId() : null;
      if (pid && pid !== listId) return null;          // still the wrong list
      const l = p.getPlaylist && p.getPlaylist();
      return l && l.length ? l.slice() : null;
    }, 15000);
    if (!ids || !ids.length) throw new Error();
    return ids;
  } catch {
    throw new Error('Could not read that playlist. It must be public or unlisted, and the iPad needs internet.');
  } finally {
    try { p && p.destroy(); } catch {}
    box.remove();
  }
}

// The playlist's own name, from YouTube (no key). Null if it can't be read.
export async function playlistTitle(listId) {
  try {
    const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/playlist?list=' + listId));
    if (r.ok) { const j = await r.json(); if (j && j.title) return String(j.title).trim(); }
  } catch {}
  return null;
}

// Every video link in a block of pasted text (one per line, or separated by spaces), in order, no repeats.
export function videoLinks(text) {
  const out = [], seen = new Set();
  for (const tok of (text || '').split(/\s+/)) {
    const id = tok && ytId(tok);
    if (id && !seen.has(id)) { seen.add(id); out.push({ id, t: ytTime(tok) }); }
  }
  return out;
}

// "Add from YouTube": a video link adds one song; several links add several (after a tick list);
// a playlist link adds every video and a new set. With toSet, the songs also go on the end of that set.
export function addFromYouTube(onChanged, toSet) {
  modal((box, close) => {
    const input = h('textarea', { class: 'text-input yt-links', rows: 3, placeholder: 'Paste one or more YouTube links (one per line), or a playlist link', 'aria-label': 'YouTube links' });
    const status = h('p', { class: 'hint' });
    const err = h('p', { class: 'status-err', hidden: true });
    const addBtn = h('button', { class: 'btn primary', onclick: () => go() }, 'Add');
    const listBtn = h('button', { class: 'btn', hidden: true, onclick: () => go('list') }, 'Import whole playlist');
    const oneBtn = h('button', { class: 'btn', hidden: true, onclick: () => go('one') }, 'Just this video');
    const paste = navigator.clipboard && navigator.clipboard.readText ? h('button', { class: 'btn', onclick: async () => {
      try { const c = (await navigator.clipboard.readText()).trim(); input.value = (input.value.trim() ? input.value.trim() + '\n' : '') + c; input.dispatchEvent(new Event('input')); } catch { toast('Tap and hold in the box, then Paste'); }
    } }, 'Paste') : null;
    const showErr = m => { err.hidden = false; err.textContent = m; status.textContent = ''; addBtn.disabled = listBtn.disabled = oneBtn.disabled = false; };
    input.addEventListener('input', () => {
      const many = videoLinks(input.value).length > 1;
      const both = !many && !!(playlistId(input.value) && ytId(input.value.trim()));
      listBtn.hidden = oneBtn.hidden = !both; addBtn.hidden = both; err.hidden = true;
    });
    // Songs go on the end of the set (once each).
    const intoSet = async songs => {
      if (!toSet) return 0;
      const add = songs.map(x => x.id).filter(id => !toSet.songIds.includes(id));
      toSet.songIds.push(...add); await saveSetlist(toSet); return add.length;
    };
    async function go(which) {
      err.hidden = true;
      const links = videoLinks(input.value);
      const list = links.length > 1 ? null : playlistId(input.value), vid = links.length ? links[0].id : null;
      if (!list && !vid) return showErr('That doesn’t look like a YouTube link. In YouTube tap Share › Copy link, then paste it here.');
      addBtn.disabled = listBtn.disabled = oneBtn.disabled = true;
      if (list && which !== 'one') return importPlaylist(list);
      if (links.length > 1) return importMany(links);
      status.textContent = 'Reading the video title…';
      const have = state.songs.find(x => isVideoSong(x) && x.youtube === vid);
      if (have && !toSet) { close(); toast(`Already in your library: ${have.name}`); return; }
      let song = have, title = null;
      if (!song) {
        title = await videoTitle(vid);
        song = await addYouTubeSong(title || 'YouTube video', vid);
        if (links[0].t) { song.ytStart = links[0].t; await saveSong(song); }
      }
      const n = await intoSet([song]);
      close();
      toast(toSet ? (have ? `${song.name} was already in your library` : `Added ${song.name}`) + (n ? ` and put it in “${toSet.name}”` : ` (already in “${toSet.name}”)`)
        : `Added ${song.name}` + (title ? '' : ' (tap ⋯ to name it)'));
      onChanged && onChanged();
    }
    // Several video links: read every title, then the same tick list as a playlist.
    async function importMany(links) {
      const items = links.map(l => ({ id: l.id, t: l.t, have: state.songs.find(x => isVideoSong(x) && x.youtube === l.id), title: null }));
      let n = 0, next = 0;
      const show = () => { status.textContent = `Found ${items.length} videos. Reading titles ${n}/${items.length}…`; };
      show();
      const worker = async () => { while (next < items.length) { const it = items[next++]; it.title = it.have ? it.have.name : await videoTitle(it.id); n++; show(); } };
      await Promise.all([worker(), worker(), worker(), worker()]);
      reviewList(null, items, null);
    }
    async function importPlaylist(list) {
      status.textContent = 'Reading the playlist…';
      let ids;
      let plTitle = null;
      try { [ids, plTitle] = await Promise.all([playlistIds(list), playlistTitle(list)]); } catch (e) { return showErr(e.message); }
      ids = [...new Set(ids)];
      // Read every title first so the list can be checked before anything is added.
      const items = ids.map(id => ({ id, have: state.songs.find(x => isVideoSong(x) && x.youtube === id), title: null }));
      let n = 0, next = 0;
      const show = () => { status.textContent = `Found ${items.length} videos. Reading titles ${n}/${items.length}…`; };
      show();
      const worker = async () => {
        while (next < items.length) {
          const it = items[next++];
          it.title = it.have ? it.have.name : await videoTitle(it.id);
          n++; show();
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      reviewList(list, items, plTitle);
    }
    function reviewList(list, items, plTitle) {
      const makeSet = !!list && !toSet;    // a playlist with no set picked becomes a new set
      const setName = h('input', { class: 'text-input', value: plTitle || ('YouTube playlist ' + new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })), 'aria-label': 'Name of the new set' });
      const count = h('span', { class: 'yr-count' });
      const addSel = h('button', { class: 'btn primary', onclick: () => commit() });
      const rows = items.map((it, k) => {
        const cb = h('input', { type: 'checkbox', checked: true });
        cb.addEventListener('change', upd);
        it.cb = cb;
        return h('label', { class: 'yr-row' }, cb, h('span', { class: 'yr-n' }, String(k + 1)),
          h('span', { class: 'yr-title' }, it.title || `YouTube video ${k + 1} (title not found)`,
            it.have ? h('span', { class: 'yr-have' }, 'Already in your library') : null));
      });
      function upd() {
        const c = items.filter(it => it.cb.checked).length;
        count.textContent = `${c} of ${items.length} ticked`;
        const what = `${c} song${c === 1 ? '' : 's'}`;
        addSel.textContent = !c ? 'Tick at least one' : `Add ${what}`;
        addSel.disabled = !c;
      }
      const all = v => { items.forEach(it => { it.cb.checked = v; }); upd(); };
      box.replaceChildren(
        actionHead('Pick the videos to add', close, addSel),
        list ? h('div', { class: 'yr-pl' }, h('b', null, plTitle || 'Playlist'), h('span', null, ` · ${items.length} video${items.length === 1 ? '' : 's'} · ID ${list}`)) : null,
        h('p', { class: 'hint' }, (list ? 'Check this is the playlist you meant. ' : '') + 'Untick any you don’t want. Nothing is added until you tap Add. ' +
          (makeSet ? 'The ticked videos become songs and a new set in this gig, in playlist order.'
            : toSet ? `The ticked videos go into your library and onto the end of “${toSet.name}”, in this order. Ones already in your library are not doubled.`
            : 'The ticked videos go into your library. Ones already there are not doubled.')),
        h('div', { class: 'yr-bar' }, h('button', { class: 'btn small', onclick: () => all(true) }, 'Select all'),
          h('button', { class: 'btn small', onclick: () => all(false) }, 'Select none'), count),
        h('div', { class: 'yr-list' }, ...rows),
        makeSet ? h('div', { class: 'field' }, h('label', null, 'Name of the new set'), setName) : null);
      upd();
      async function commit() {
        addSel.disabled = true; addSel.textContent = 'Adding…';
        const songs = [];
        for (const [k, it] of items.entries()) {
          if (!it.cb.checked) continue;
          let sg = it.have;
          if (!sg) { sg = await addYouTubeSong(it.title || `YouTube video ${k + 1}`, it.id); if (it.t) { sg.ytStart = it.t; await saveSong(sg); } }
          songs.push(sg);
        }
        state.songs.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
        const what = `${songs.length} song${songs.length === 1 ? '' : 's'}`;
        if (makeSet) {
          const name = setName.value.trim() || 'YouTube playlist';
          await newSetlistWith(name, songs.map(x => x.id));
          close(); toast(`Added ${what} in the new set “${name}”`);
        } else {
          const n = await intoSet(songs);
          close(); toast(toSet ? `Added ${what} to “${toSet.name}”` + (n < songs.length ? ` (${songs.length - n} already there)` : '') : `Added ${what} to the library`);
        }
        onChanged && onChanged();
      }
    }
    box.append(actionHead(toSet ? `Add YouTube to “${toSet.name}”` : 'Add from YouTube', close, addBtn),
      h('p', { class: 'hint' }, (toSet ? `Adds to your library and to the end of “${toSet.name}”. ` : 'For practice songs with no chord sheet. ') +
        'Paste one video link, or several (one per line) to tick which to add. ' + (toSet ? 'A playlist link adds the videos you tick. ' : 'A playlist link adds every video in it and makes a new set in the current gig. ') +
        'In YouTube tap Share › Copy link. Playlists must be public or unlisted. Needs internet.'),
      h('div', { style: { display: 'flex', gap: '8px' } }, input, paste), err, status,
      h('div', { style: { display: 'flex', gap: '10px', justifyContent: 'flex-end', flexWrap: 'wrap' } }, oneBtn, listBtn));
    setTimeout(() => input.focus(), 50);
  });
}

// ---------- the big player used in Play for songs with no PDF ----------
const AUTO_KEY = 'mpt.ytAuto';
export const autoNextOn = () => localStorage.getItem(AUTO_KEY) !== '0';

export function videoPanel({ onEnded, onPrev, onNext }) {
  const video = h('div', { class: 'yt-video' }, h('div', { class: 'yt-msg' }, 'Loading YouTube…'));
  const fitted = keepFitted(video);
  const refit = refitButton(video);
  const banner = h('div', { class: 'pv-banner', hidden: true });
  const timeEl = h('span', { class: 'yt-time' }, '0:00');
  const rateEl = h('span', { class: 'yt-rate' }, '1.0×');
  const V = { song: null, player: null, ready: false, timer: null, want: null, pend: 0 };
  const playBtn = h('button', { class: 'btn primary yt-play', onclick: () => {
    if (!V.ready) return;
    const st = V.player.getPlayerState();
    if (st === 1 || st === 3) { V.pend = 0; V.player.pauseVideo(); } else V.player.playVideo();
  } });
  setPlayLabel(playBtn, false);
  const seek = t => { if (!V.ready) return; V.player.seekTo(Math.max(0, t), true); tick(); };
  const MK = markControls(() => V, () => tick());
  const jump = n => () => V.ready && seek(V.player.getCurrentTime() + n);
  const back10 = h('button', { class: 'btn yt-back yt-big10', 'aria-label': 'Back 10 seconds', onclick: jump(-10) }, ...gl('back', '10 s'));
  const fwd10 = h('button', { class: 'btn yt-back yt-big10', 'aria-label': 'Forward 10 seconds', onclick: jump(10) }, ...gl('fwd', '10 s', true));
  const backs = [1, 2, 3, 5].map(n => h('button', { class: 'btn yt-back', 'data-n': n, 'aria-label': `Back ${n} seconds`, onclick: jump(-n) }, ...gl('back', n + 's')));
  const rateBtns = RATES.map(r => h('button', { class: 'btn small', onclick: () => setRate(r) }, fmtRate(r)));
  const AU = autoButton(() => { localStorage.setItem(AUTO_KEY, autoNextOn() ? '0' : '1'); AU.show(autoNextOn()); });
  const FR = fromButton(() => V.song); MK.onShow = FR.show;
  AU.show(autoNextOn());
  const line = songLine();
  const prevB = h('button', { class: 'btn yt-skip pv-prev', 'aria-label': 'Previous song', onclick: () => onPrev() }, ...gl('prev', 'Previous'));
  const nextB = h('button', { class: 'btn yt-skip pv-next', 'aria-label': 'Next song', onclick: () => onNext() }, ...gl('next', 'Next', true));
  const LY = controlLayout({ key: 'panel', sizes: { p: isPhone() ? 0.56 : 0.42, l: 0.5 }, groups: playerGroups({
    play: playBtn, back10, fwd10, time: timeEl, line,
    prev: prevB, next: nextB,
    auto: AU.btn, from: FR.btn, backs, MK,
    slower: h('button', { class: 'btn yt-back', 'aria-label': 'Slower', onclick: () => setRate(nextRate(V.song.ytRate || 1, -1, V.ready && V.player)) }, '−'), rate: rateEl,
    faster: h('button', { class: 'btn yt-back', 'aria-label': 'Faster', onclick: () => setRate(nextRate(V.song.ytRate || 1, 1, V.ready && V.player)) }, '+'), rateBtns }) });
  LY.area.classList.add('pv-area');
  const el = h('div', { class: 'pv-main' }, banner, video, LY.bar, LY.area);
  function setRate(r) { r = Math.min(3, Math.max(0.25, r)); V.song.ytRate = r; saveSong(V.song); if (V.ready) V.player.setPlaybackRate(r); showRate(); }
  function showRate() {
    let r = V.ready ? V.player.getPlaybackRate() : 0;
    if (!(r > 0)) r = (V.song && V.song.ytRate) || 1;
    rateEl.textContent = fmtRate(r);
    rateBtns.forEach((b, k) => b.classList.toggle('on', Math.abs(RATES[k] - r) < 0.001));
  }
  function tick() {
    if (!V.ready) return;
    const t = V.player.getCurrentTime();
    if (Math.abs(t - (V.lastSaved || 0)) >= 2) { savePos(V.song.youtube, V.player); V.lastSaved = t; }
    timeEl.textContent = fmt(t) + ' / ' + fmt(V.player.getDuration());
    const st = V.player.getPlayerState();
    setPlayLabel(playBtn, st === 1 || st === 3);
  }
  function showBanner() {
    const b = V.song.banner || {};
    banner.hidden = !(b.text && b.text.trim());
    banner.textContent = b.text || '';
    banner.style.background = b.color || '#f5a623';
  }
  function load(song, autoplay, at) {
    if (at) line.set(at.i, at.n, song.name); else line.set(-1, 0, song.name);
    const n = at ? at.n : 1, i = at ? at.i : 0;
    prevB.disabled = i <= 0; nextB.disabled = i >= n - 1; AU.btn.disabled = n <= 1;
    if (V.song && V.ready && V.song.id === song.id) { showBanner(); if (autoplay && ![1, 3].includes(V.player.getPlayerState())) { V.pend = Date.now() + LOAD_MS; V.player.playVideo(); } return; }   // same song: leave it as it is
    if (V.song && V.ready) { try { savePos(V.song.youtube, V.player); } catch {} }
    V.song = song; V.lastSaved = 0;
    showBanner(); showRate();
    MK.show();
    const start = startOf(song);
    if (V.ready) {
      const o = { videoId: song.youtube, startSeconds: start };
      fitted.newVideo();
      V.pend = autoplay ? Date.now() + LOAD_MS : 0;
      autoplay ? V.player.loadVideoById(o) : V.player.cueVideoById(o);
      V.player.setPlaybackRate(song.ytRate || 1);
      return;
    }
    V.want = { autoplay };
    if (V.player) return;
    loadApi().then(() => {
      if (V.dead) return;
      const holder = h('div');
      video.replaceChildren(holder);
      V.player = new window.YT.Player(holder, {
        videoId: V.song.youtube, width: '100%', height: '100%',
        playerVars: { start: Math.floor(startOf(V.song)), playsinline: 1, rel: 0, modestbranding: 1, origin: location.origin },
        events: {
          onReady: () => { if (V.dead) return; V.ready = true; fitted.loaded(); { const s0 = startOf(V.song); if (s0 % 1) V.player.seekTo(s0, true); } V.player.setPlaybackRate(V.song.ytRate || 1); showRate(); if (V.want && V.want.autoplay) { V.pend = Date.now() + LOAD_MS; V.player.playVideo(); setTimeout(() => { if (!V.dead && V.want.autoplay && V.pend && ![1, 3].includes(V.player.getPlayerState())) toast('Tap Play (or the video) to start it'); }, 2500); } tick(); V.timer = setInterval(tick, 500); },
          onStateChange: e => { tick(); if (e.data === 1) { V.pend = 0; fitted.playing(); } if (e.data === 0) { setPos(V.song.youtube, 0); onEnded && onEnded(); } },
          onPlaybackRateChange: () => showRate(),
          onError: () => toast('YouTube could not play this video.', { label: 'Open YouTube', fn: () => window.open('https://youtu.be/' + V.song.youtube, '_blank') }),
        },
      });
    }).catch(e => { video.replaceChildren(h('div', { class: 'yt-msg' }, e.message)); });
  }
  // Keep the pedal working after the video is tapped (YouTube's frame would take the keys).
  const keep = () => setTimeout(() => { const a = document.activeElement; if (a && a.tagName === 'IFRAME' && el.contains(a)) { a.blur(); window.focus(); } }, 0);
  window.addEventListener('blur', keep);
  function destroy() {
    V.dead = true; MK.closeFine(); LY.destroy();
    if (V.song && V.ready) { try { savePos(V.song.youtube, V.player); } catch {} }
    clearInterval(V.timer); window.removeEventListener('blur', keep);
    try { V.player && V.player.destroy(); } catch {}
  }
  const isPlaying = () => { try { if (!V.ready) return !!(V.want && V.want.autoplay); const st = V.player.getPlayerState(); return st === 1 || st === 3 || Date.now() < V.pend; } catch { return false; } };
  const pause = () => { V.pend = 0; if (V.want) V.want.autoplay = false; try { V.ready && V.player.pauseVideo(); } catch {} };
  return { el, load, destroy, isPlaying, pause, refreshBanner: () => V.song && showBanner() };
}

// One YouTube link per song, played in a floating window with big practice buttons:
// play/pause, back 1/2/3/5/10 seconds and playback speed. Needs internet (YouTube streams it).
import { h, icon, toast, modal } from './ui.js';
import { saveSong } from './store.js';
import { createFloatWin } from './floatwin.js';

// Accepts a full YouTube link (watch, youtu.be, shorts, embed, live, music) or a bare 11-character id.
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

const ytIcon = () => {
  const s = icon('play');
  s.innerHTML = '<rect x="2" y="5" width="20" height="14" rx="4" fill="#e62117"/><path d="M10 9l5 3-5 3z" fill="#fff"/>';
  return s;
};

// The YouTube button on a song row: plays the video, or asks for a link if there isn't one yet.
export function ytButton(song, onChanged) {
  const has = !!song.youtube;
  return h('button', {
    class: 'btn yt-btn' + (has ? '' : ' yt-none'),
    'aria-label': has ? 'Play YouTube video for ' + song.name : 'Add YouTube link for ' + song.name,
    title: has ? 'Play YouTube' : 'Add YouTube link',
    onclick: e => { e.stopPropagation(); has ? openVideo(song) : editLink(song, onChanged); },
  }, ytIcon(), h('span', { class: 'yt-lbl' }, has ? 'YouTube' : '+ YouTube'));
}

export function editLink(song, onChanged) {
  modal((box, close) => {
    const input = h('input', { class: 'text-input', type: 'url', placeholder: 'Paste the YouTube link here', value: song.youtube ? 'https://youtu.be/' + song.youtube : '', 'aria-label': 'YouTube link' });
    const err = h('p', { class: 'status-err', hidden: true });
    const save = async () => {
      const id = ytId(input.value);
      if (!id) { err.hidden = false; err.textContent = 'That doesn’t look like a YouTube link. In the YouTube app tap Share › Copy link, then paste it here.'; return; }
      song.youtube = id; await saveSong(song);
      close(); toast('YouTube link saved'); onChanged && onChanged();
    };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
    const paste = navigator.clipboard && navigator.clipboard.readText ? h('button', { class: 'btn', onclick: async () => {
      try { input.value = (await navigator.clipboard.readText()).trim(); } catch { toast('Tap and hold in the box, then Paste'); }
    } }, 'Paste') : null;
    box.append(h('div', { class: 'modal-head' }, h('h2', null, 'YouTube link'), h('button', { class: 'btn', onclick: close }, 'Cancel')),
      h('p', { class: 'hint' }, `One video for “${song.name}”. In YouTube tap Share › Copy link, then paste it here.`),
      h('div', { style: { display: 'flex', gap: '8px' } }, input, paste), err,
      h('div', { style: { display: 'flex', gap: '10px', justifyContent: 'flex-end' } },
        song.youtube ? h('button', { class: 'btn danger', onclick: async () => {
          delete song.youtube; delete song.ytRate; await saveSong(song);
          if (cur && cur.song === song) cur.win.close();
          close(); toast('YouTube link removed'); onChanged && onChanged();
        } }, 'Remove link') : null,
        h('button', { class: 'btn primary', onclick: save }, 'Save')));
    setTimeout(() => input.focus(), 50);
  });
}

// ---------- YouTube IFrame API ----------
let apiP = null;
function loadApi() {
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

// ---------- the player window ----------
let cur = null; // { win, song, player, ready, timer }
export const isVideoOpen = () => !!cur;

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
const remember = () => { if (cur && cur.ready) { try { setPos(cur.song.youtube, cur.player.getCurrentTime()); } catch {} } };
const fmt = t => { t = Math.max(0, Math.floor(t || 0)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };

export function openVideo(song) {
  if (!song || !song.youtube) return;
  if (cur) {
    if (cur.song.id === song.id) { cur.win.front(); return; }
    remember();
    cur.song = song;
    cur.win.setTitle(song.name);
    if (cur.player && cur.ready) { cur.player.cueVideoById({ videoId: song.youtube, startSeconds: getPos(song.youtube) }); applyRate(); }
    return;
  }
  const linkBtn = h('button', { class: 'btn rs-b', onclick: () => editLink(cur.song) }, 'Link');
  const win = createFloatWin({
    key: 'youtube', title: song.name, className: 'yt-win', buttons: [linkBtn],
    defaults: { portrait: { x: 0.08, y: 0.08, w: 0.84, h: 0.5 }, landscape: { x: 0.02, y: 0.1, w: 0.55, h: 0.8 } },
    onClose: () => { remember(); if (cur) { clearInterval(cur.timer); try { cur.player && cur.player.destroy(); } catch {} } cur = null; window.removeEventListener('blur', keepKeys); },
  });
  const video = h('div', { class: 'yt-video' }, h('div', { class: 'yt-msg' }, 'Loading YouTube…'));
  const playBtn = h('button', { class: 'btn primary yt-play', onclick: () => {
    if (!cur.ready) return;
    const st = cur.player.getPlayerState();
    st === 1 || st === 3 ? cur.player.pauseVideo() : cur.player.playVideo();
  } }, 'Play');
  const timeEl = h('span', { class: 'yt-time' }, '0:00');
  const startBtn = h('button', { class: 'btn yt-back', 'aria-label': 'Back to the start', onclick: () => {
    if (!cur.ready) return;
    cur.player.seekTo(0, true); setPos(cur.song.youtube, 0); tick();
  } }, '⏮ Start');
  const backs = [10, 5, 3, 2, 1].map(n => h('button', { class: 'btn yt-back', 'aria-label': `Back ${n} seconds`, onclick: () => {
    if (!cur.ready) return;
    cur.player.seekTo(Math.max(0, cur.player.getCurrentTime() - n), true);
    tick();
  } }, '−' + n + 's'));
  const rateEl = h('span', { class: 'yt-rate' }, '1×');
  const step = d => () => setRate(Math.round(((cur.song.ytRate || 1) + d) * 100) / 100);
  const rateBtns = RATES.map(r => h('button', { class: 'btn small', onclick: () => setRate(r) }, r + '×'));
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
  const ctrl = h('div', { class: 'yt-ctrl' },
    h('div', { class: 'yt-row' }, playBtn, timeEl, startBtn, ...backs),
    h('div', { class: 'yt-row' }, h('span', { class: 'lbl' }, 'Speed'),
      h('button', { class: 'btn yt-back', 'aria-label': 'Slower', onclick: step(-0.05) }, '−'), rateEl,
      h('button', { class: 'btn yt-back', 'aria-label': 'Faster', onclick: step(0.05) }, '+'), ...rateBtns, adsBtn),
    adsTip);
  win.body.append(video, ctrl);
  win.body.classList.add('yt-body');
  cur = { win, song, player: null, ready: false, timer: null };

  function setRate(r) {
    r = Math.min(2, Math.max(0.25, r));
    cur.song.ytRate = r; saveSong(cur.song);
    applyRate();
  }
  function applyRate() {
    const want = cur.song.ytRate || 1;
    if (cur.ready) cur.player.setPlaybackRate(want);
    showRate();
  }
  function showRate() {
    const r = cur && cur.ready ? cur.player.getPlaybackRate() : (cur.song.ytRate || 1);
    rateEl.textContent = (Math.round(r * 100) / 100) + '×';
    rateBtns.forEach((b, k) => b.classList.toggle('on', Math.abs(RATES[k] - r) < 0.001));
  }
  function tick() {
    if (!cur || !cur.ready) return;
    const t = cur.player.getCurrentTime();
    if (Math.abs(t - (cur.lastSaved || 0)) >= 2) { setPos(cur.song.youtube, t); cur.lastSaved = t; }
    timeEl.textContent = fmt(t) + ' / ' + fmt(cur.player.getDuration());
    const st = cur.player.getPlayerState();
    playBtn.textContent = st === 1 || st === 3 ? 'Pause' : 'Play';
  }
  showRate();

  loadApi().then(() => {
    if (!cur || cur.win !== win) return;
    const holder = h('div');
    video.replaceChildren(holder);
    cur.player = new window.YT.Player(holder, {
      videoId: song.youtube, width: '100%', height: '100%',
      playerVars: { start: getPos(song.youtube), playsinline: 1, rel: 0, modestbranding: 1, origin: location.origin },
      events: {
        onReady: () => { if (!cur) return; cur.ready = true; applyRate(); tick(); cur.timer = setInterval(tick, 500); },
        onStateChange: () => tick(),
        onPlaybackRateChange: () => showRate(),
        onError: e => {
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

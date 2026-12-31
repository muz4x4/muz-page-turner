// Small DOM helpers, icons, modals and toasts.

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

const P = {
  copy: '<path d="M9 9h11v11H9zM15 9V4H4v11h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  bin: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13M10.5 11v5.5M13.5 11v5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  person: '<circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4.5 20.5c.8-4 3.8-6 7.5-6s6.7 2 7.5 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  send: '<path d="M12 15V3.5M7.5 8L12 3.5 16.5 8M5 12.5V20.5h14v-8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  receive: '<path d="M12 3.5V15M7.5 10.5L12 15l4.5-4.5M5 12.5V20.5h14v-8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  toset: '<path d="M3.5 12h10M9.5 7.5L14 12l-4.5 4.5M14 4.5h6.5v15H14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  unlock: '<rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  minus: '<path d="M5 12h14" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
  tapzones: '<rect x="3" y="4" width="18" height="16" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 4v16" stroke="currentColor" stroke-width="2" stroke-dasharray="2.5 2"/><circle cx="15" cy="12" r="2.6" fill="currentColor"/>',
  buttons: '<rect x="2.5" y="8" width="7.5" height="8" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><rect x="14" y="8" width="7.5" height="8" rx="2.5" fill="currentColor"/>',
  select: '<rect x="4" y="4" width="16" height="16" rx="3.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 12.2l2.8 2.8L16.2 9.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  logo: '<rect x="4" y="2" width="16" height="20" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 7h8M8 11h8M8 15h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  search: '<circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 20l-4-4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  play: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 15V10m-2.5 2.5L12 10l2.5 2.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  ipad: '<rect x="5" y="2.5" width="14" height="19" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M11 18.5h2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  left: '<path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  right: '<path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  up: '<path d="M5 15l7-7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  down: '<path d="M5 9l7 7 7-7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  x: '<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  grip: '<circle cx="9" cy="6" r="1.6" fill="currentColor"/><circle cx="15" cy="6" r="1.6" fill="currentColor"/><circle cx="9" cy="12" r="1.6" fill="currentColor"/><circle cx="15" cy="12" r="1.6" fill="currentColor"/><circle cx="9" cy="18" r="1.6" fill="currentColor"/><circle cx="15" cy="18" r="1.6" fill="currentColor"/>',
  move: '<path d="M12 3v18M3 12h18M12 3l-3 3m3-3l3 3M12 21l-3-3m3 3l3-3M3 12l3-3m-3 3l3 3M21 12l-3-3m3 3l-3 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  more: '<circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
  editsong: '<path d="M5 2h9l4 4v6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M5 2v20h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8 8h6M8 12h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M13 22h2.5l6-6-2.5-2.5-6 6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M13.5 6.5l4 4" stroke="currentColor" stroke-width="2"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/>',
  doc: '<path d="M6 2h8l5 5v15H6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M9 12h7M9 16h7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
};

export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('width', '18');
  s.setAttribute('height', '18');
  s.style.flex = 'none';
  s.innerHTML = P[name] || '';
  return s;
}

let toastTimer = null;
export function toast(msg, action) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const el = h('div', { class: 'toast', role: 'status' }, h('span', null, msg),
    action ? h('button', { onclick: () => { el.remove(); action.fn(); } }, action.label) : null);
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), action ? (action.ms || 10000) : 3500);
}

// mayClose: asked before a tap outside closes the window (resolve false to stay).
export function modal(build, { onClose, mayClose } = {}) {
  const back = h('div', { class: 'modal-back' });
  const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' });
  back.appendChild(box);
  const close = () => { back.remove(); onClose && onClose(); };
  back.addEventListener('pointerdown', async e => { if (e.target === back && (!mayClose || await mayClose())) close(); });
  build(box, close);
  document.body.appendChild(back);
  return close;
}

// The top of a window that changes something: the main button is always top right, with Cancel beside it (v1.70.0).
// Yes/No questions (confirmBox) keep their buttons under the question.
export const actionHead = (title, onCancel, ...main) => h('div', { class: 'modal-head' }, h('h2', null, title),
  h('div', { class: 'snd-btns' }, h('button', { class: 'btn', onclick: onCancel }, 'Cancel'), ...main));

// mustAnswer: only its buttons close it, so a stray tap outside is not taken as a no.
export function confirmBox(title, text, okLabel = 'OK', danger = false, noLabel = 'Cancel', mustAnswer = false) {
  return new Promise(resolve => {
    modal((box, close) => {
      box.append(
        h('div', { class: 'modal-head' }, h('h2', null, title)),
        h('p', { style: { margin: 0, color: 'var(--muted)' } }, text),
        h('div', { style: { display: 'flex', gap: '10px', justifyContent: 'flex-end' } },
          h('button', { class: 'btn', onclick: () => { resolve(false); close(); } }, noLabel),
          h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => { resolve(true); close(); } }, okLabel)),
      );
    }, { onClose: () => resolve(false), mayClose: mustAnswer ? () => false : null });
  });
}

// While the file window is open, and just after a choice, the app must not reload itself or the choice is lost (v1.92.0).
// The time limits are for older iPads, which never say that the window was cancelled.
let pickingUntil = 0;
export const isPickingFiles = () => Date.now() < pickingUntil;
export function pickFiles(accept, multiple = true) {
  pickingUntil = Date.now() + 120000;
  return new Promise(resolve => {
    const inp = h('input', { type: 'file', accept, style: { display: 'none' } });
    if (multiple) inp.multiple = true;
    const done = (files, hold) => { pickingUntil = Date.now() + hold; resolve(files); inp.remove(); };
    inp.addEventListener('change', () => done([...inp.files], 5000));
    inp.addEventListener('cancel', () => done([], 0));
    document.body.appendChild(inp);
    inp.click();
  });
}

// Every search box (label.search) gets a big ✕ button that clears it. Added automatically.
function addClear(label) {
  const input = label.querySelector('input');
  if (!input || label.querySelector('.search-clear')) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'search-clear';
  btn.setAttribute('aria-label', 'Clear search');
  btn.appendChild(icon('x'));
  const sync = () => { btn.hidden = !input.value; };
  btn.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    sync(); input.focus();
  });
  input.addEventListener('input', sync);
  label.appendChild(btn);
  sync();
}
// Any text box: wrap it with a round ✕ inside its right end that empties it (artist boxes, Muz v1.63.0).
export function clearable(input, onClear) {
  const btn = h('button', { type: 'button', class: 'clr-x', 'aria-label': 'Clear', onmousedown: e => e.preventDefault() }, '✕');
  const sync = () => { btn.hidden = !input.value; };
  btn.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true }));
    sync(); input.focus(); onClear && onClear();
  });
  input.addEventListener('input', sync);
  const wrap = h('span', { class: 'clr-wrap' }, input, btn);
  sync();
  // value set from code (a pick from the list, ⇄ swap) also shows or hides the ✕
  const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  Object.defineProperty(input, 'value', { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); sync(); } });
  return wrap;
}
const scan = root => { if (root.querySelectorAll) root.querySelectorAll('label.search').forEach(addClear); };
new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches('label.search')) addClear(n); scan(n); } })
  .observe(document.documentElement, { childList: true, subtree: true });
scan(document);

// A–Z picker down the right of a scrolling list. Rows need data-letter (set by letterOf).
// If the screen is too short for every letter, letters are grouped (A–C, D–F …).
const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
export function letterOf(name) {
  const c = (name || '').trim().charAt(0).normalize('NFD').charAt(0).toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '#';
}
export function alphaIndex(list) {
  const strip = h('div', { class: 'az', 'aria-label': 'Jump to letter' });
  const bubble = h('div', { class: 'az-bubble', hidden: true });
  const wrap = h('div', { class: 'az-wrap' }, list, strip, bubble);
  let groups = [];
  const build = () => {
    const hgt = strip.clientHeight;
    if (hgt < 40) return;
    const fit = Math.max(3, Math.floor(hgt / 22));
    const n = Math.min(LETTERS.length, fit);
    const size = Math.ceil(LETTERS.length / n);
    groups = [];
    for (let k = 0; k < LETTERS.length; k += size) groups.push(LETTERS.slice(k, k + size));
    strip.replaceChildren(...groups.map(g => h('span', null, g.length === 1 ? g[0] : g[0] + '–' + g[g.length - 1])));
    dim();
  };
  // Letters with no songs in the list (after search or filter) are dimmed.
  const dim = () => {
    const have = new Set([...list.querySelectorAll('[data-letter]')].map(r => r.dataset.letter));
    groups.forEach((g, k) => strip.children[k] && strip.children[k].classList.toggle('dim', !g.some(l => have.has(l))));
  };
  new MutationObserver(dim).observe(list, { childList: true });
  const jump = clientY => {
    const r = strip.getBoundingClientRect();
    if (!groups.length) return;
    const gi = Math.min(groups.length - 1, Math.max(0, Math.floor((clientY - r.top) / r.height * groups.length)));
    const g = groups[gi];
    const rows = [...list.querySelectorAll('[data-letter]')];
    // first row in this group, else the next one after it
    const from = LETTERS.indexOf(g[0]);
    let target = null;
    for (const row of rows) if (LETTERS.indexOf(row.dataset.letter) >= from) { target = row; break; }
    if (!target && rows.length) target = rows[rows.length - 1];
    if (target) list.scrollTop = target.offsetTop - list.firstElementChild.offsetTop;
    bubble.textContent = strip.children[gi].textContent;
    bubble.hidden = false;
    [...strip.children].forEach((s, k) => s.classList.toggle('on', k === gi));
  };
  let active = false;
  strip.addEventListener('pointerdown', e => { e.preventDefault(); active = true; strip.setPointerCapture(e.pointerId); jump(e.clientY); });
  strip.addEventListener('pointermove', e => { if (active) jump(e.clientY); });
  const end = () => { active = false; setTimeout(() => { if (!active) { bubble.hidden = true; [...strip.children].forEach(s => s.classList.remove('on')); } }, 500); };
  strip.addEventListener('pointerup', end);
  strip.addEventListener('pointercancel', end);
  new ResizeObserver(build).observe(strip);
  return wrap;
}

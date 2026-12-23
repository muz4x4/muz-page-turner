// BlueTurn pedal = a Bluetooth keyboard. We listen on window in the CAPTURE phase,
// so pedal keys are seen before anything else (including a focused text box)
// and turn the page. The one exception: in Edit Song, arrows move the cursor while you type (v1.80.4, Muz).

const DEFAULT_MAP = {
  next: ['ArrowRight', 'ArrowDown', 'PageDown', ' '],
  back: ['ArrowLeft', 'ArrowUp', 'PageUp'],
};
const LS_KEY = 'mpt.keymap';

let keymap = load();
let handler = null;     // (dir: 'next'|'back', key) => void
let arrowsType = false; // this screen lets the arrow keys move the cursor in a text box
let learning = null;    // { dir, resolve }
let listeners = new Set(); // indicator listeners (key, dir)
let lastAt = 0;

function load() {
  try {
    const m = JSON.parse(localStorage.getItem(LS_KEY));
    if (m && Array.isArray(m.next) && Array.isArray(m.back)) return m;
  } catch {}
  return structuredClone(DEFAULT_MAP);
}
function save() { localStorage.setItem(LS_KEY, JSON.stringify(keymap)); }

export function getKeymap() { return keymap; }
export function resetKeymap() { keymap = structuredClone(DEFAULT_MAP); save(); }
export function setKeymap(m) { keymap = m; save(); }
export function setPedalHandler(fn, opts = {}) { handler = fn; arrowsType = !!opts.arrowsType; }
export function onPedalSeen(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function keyLabel(k) {
  return ({ ' ': 'Space', ArrowRight: 'Right arrow', ArrowLeft: 'Left arrow', ArrowUp: 'Up arrow',
    ArrowDown: 'Down arrow', PageDown: 'Page Down', PageUp: 'Page Up', Enter: 'Return' })[k] || k;
}

// Learn: the next key press becomes the first key for that direction.
export function learnKey(dir) {
  return new Promise(resolve => { learning = { dir, resolve }; });
}
export function cancelLearn() { if (learning) { learning.resolve(null); learning = null; } }

function isTyping(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const t = el.tagName;
  return t === 'TEXTAREA' || (t === 'INPUT' && !['button', 'checkbox', 'radio', 'range', 'file'].includes(el.type));
}

function dirFor(key) {
  if (keymap.next.includes(key)) return 'next';
  if (keymap.back.includes(key)) return 'back';
  return null;
}

// A key that belongs to the text box being typed in, not to the pedal.
function forTyping(e) {
  if (!isTyping(e.target)) return false;
  return !handler                                      // outside Play and the editor there is no page to turn
    || e.key.length === 1                              // Space and other printable keys are typed
    || e.shiftKey                                      // Shift + arrow highlights; the pedal never holds Shift (v1.73.1, Muz)
    || (arrowsType && e.key.startsWith('Arrow'));      // Page Up and Page Down still turn the page
}

window.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (learning) {
    if (e.key === 'Escape') { cancelLearn(); return; }
    if (['Shift', 'Meta', 'Control', 'Alt', 'CapsLock', 'Tab'].includes(e.key)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const { dir, resolve } = learning;
    learning = null;
    const other = dir === 'next' ? 'back' : 'next';
    keymap[other] = keymap[other].filter(k => k !== e.key);
    keymap[dir] = [e.key, ...keymap[dir].filter(k => k !== e.key)];
    save();
    resolve(e.key);
    return;
  }
  const dir = dirFor(e.key);
  if (!dir) return;
  if (forTyping(e)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  for (const fn of listeners) fn(e.key, dir);
  if (e.repeat) return;              // holding the pedal doesn't race through pages
  const now = performance.now();
  if (now - lastAt < 120) return;    // ignore switch bounce
  lastAt = now;
  if (handler) handler(dir, e.key);
}, true);

window.addEventListener('keyup', e => {
  if (dirFor(e.key) && !forTyping(e)) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);

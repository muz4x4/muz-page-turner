// The same zoom help on every screen that shows a sheet (v1.72.0, Muz): one short pop-up that fades by itself,
// and a small ? that brings it back and lists what else the screen can do. No fixed words around the sheet.
import { h, modal } from './ui.js';

export const ZOOM_SAYS = 'Pinch to zoom · drag to move';
const ZOOM_POINTS = [['Pinch', 'zooms the sheet in and out.'], ['One finger', 'moves it while it is zoomed.'], ['Normal size', 'at the bottom right goes back.']];
const SHOW_MS = 4000;

// host: the pop-up is put in here. points(): this screen's other options, as [what, does what] pairs.
// says(), zoom(): only for a screen whose fingers work differently. times: show it by itself only the first few times.
export function zoomHint(host, { title, points, says = () => ZOOM_SAYS, zoom = () => ZOOM_POINTS, times = null, onOpen, onClose }) {
  const el = h('div', { class: 'zoom-hint', role: 'status', hidden: true });
  host.append(el);
  let timer = null;
  const hide = () => { clearTimeout(timer); el.hidden = true; };
  const show = () => { el.textContent = says(); el.hidden = true; void el.offsetWidth; el.hidden = false; clearTimeout(timer); timer = setTimeout(hide, SHOW_MS); };
  function auto() {
    if (times) {
      const n = +localStorage.getItem(times.key) || 0;
      if (n >= times.max) return;
      localStorage.setItem(times.key, String(n + 1));
    }
    show();
  }
  const btn = h('button', { class: 'btn q-btn', type: 'button', 'aria-label': 'What can I do here?', onclick: () => {
    show();
    modal((box, close) => {
      box.parentNode.classList.add('q-back'); box.classList.add('q-modal');
      onOpen && onOpen(close);
      box.append(h('div', { class: 'modal-head' }, h('h2', null, title), h('button', { class: 'btn', onclick: close }, 'Close')),
        h('ul', { class: 'q-list' }, ...[...zoom(), ...points()].map(([a, b]) => h('li', null, h('b', null, a), ' ' + b))));
    }, { onClose });
  } }, '?');
  return { btn, show, auto, hide };
}

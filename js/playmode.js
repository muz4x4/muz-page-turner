// Sheets or YouTube: how a set from a sheet gig plays.
//  Sheets  = read the music on stage (pages, pedal).
//  YouTube = practice: each song's YouTube video in turn; songs with no video are skipped.
import { h } from './ui.js';
import { state } from './store.js';

const KEY = 'mpt.playMode';
export const getPlayMode = () => localStorage.getItem(KEY) === 'yt' ? 'yt' : 'sheets';
// Practice gigs hold YouTube songs already, so the choice only shows for sheet gigs.
export const hasPlayChoice = () => !!(state.gig && !state.gig.practice);
export const playModeNow = () => hasPlayChoice() ? getPlayMode() : 'sheets';

export function playModeSwitch(onChange) {
  const wrap = h('div', { class: 'pm-switch', role: 'group', 'aria-label': 'Play as' });
  const mk = (m, glyph, label, sub) => h('button', { class: 'pm-opt', 'data-mode': m, 'aria-pressed': 'false', onclick: () => {
    localStorage.setItem(KEY, m); paint(); onChange && onChange(m);
  } }, h('span', { class: 'pm-g', 'aria-hidden': 'true' }, glyph), h('span', { class: 'pm-t' }, h('b', null, label), h('small', null, sub)));
  const opts = [mk('sheets', '♫', 'Sheets', 'read music on stage'), mk('yt', '▶', 'YouTube', 'practise along')];
  const paint = () => opts.forEach(b => { const on = b.dataset.mode === getPlayMode(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  wrap.append(...opts); paint();
  return wrap;
}

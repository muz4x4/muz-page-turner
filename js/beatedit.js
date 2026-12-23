// The Beat editor (v1.81.0, Muz chose the whole screen one): makes and changes a few bars of rhythm. Edit Song opens it.
// It works on a copy. Nothing on the sheet changes until “Put on sheet” or “Save”, and Cancel leaves it as it was.
import { h, icon, confirmBox, toast } from './ui.js';
import { INK_COLORS } from './annot.js';
import { setPedalHandler } from './pedal.js';
import { BEAT_SIZES, barLeft, beatLayout, beatSvg, groupChoices, isEmpty, noteLong, signSvg, svgEl } from './beat.js';

const TIMES = [[4, 4], [3, 4], [6, 8], [2, 4]], MAX_BARS = 8;
const NOTES = [['q', 'Crotchet'], ['e', 'Quaver'], ['s', 'Semiquaver'], ['h', 'Minim'], ['w', 'Semibreve']];
const RESTS = [['q', 'Crotchet rest'], ['e', 'Quaver rest'], ['s', 'Semiquaver rest'], ['h', 'Minim rest'], ['b', 'Whole bar rest']];
const FRAC = { 0.125: '⅛', 0.25: '¼', 0.375: '⅜', 0.5: '½', 0.625: '⅝', 0.75: '¾', 0.875: '⅞' };
const copy = x => JSON.parse(JSON.stringify(x));

// A length in words, in units of the time signature's bottom number: “1½ beats”, “3 quavers”
export function longText(crotchets, [, low]) {
  const n = crotchets * low / 4, whole = Math.floor(n + 1e-6), part = FRAC[Math.round((n - whole) * 1000) / 1000];
  const unit = { 2: 'minim', 4: 'beat', 8: 'quaver', 16: 'semiquaver' }[low];
  return `${part ? (whole || '') + part : Math.round(n * 100) / 100} ${unit}${n > 1 ? 's' : ''}`;
}

// preview(beat): an element that shows it on the sheet at its real size.
export function openBeatEditor(root, beat, { isNew, preview, onDone, onClose }) {
  let b = copy(beat), sel = null, tapped = false, cur, custom = !TIMES.some(t => t.join() === b.ts.join()), typing = false;
  if (!b.bars.length) b.bars = [[]];
  const start = JSON.stringify(b), undo = [];
  const toEnd = () => { cur = { b: b.bars.length - 1, i: b.bars[b.bars.length - 1].length }; };
  toEnd();

  // ---------- changing the bars ----------
  const noteAt = p => (p && b.bars[p.b] && b.bars[p.b][p.i]) || null;
  const step = fn => { undo.push(JSON.stringify({ b, sel, tapped, cur })); if (undo.length > 200) undo.shift(); fn(); draw(); };
  function doUndo() {
    const u = undo.pop();
    if (!u) return;
    ({ b, sel, tapped, cur } = JSON.parse(u));
    custom = !TIMES.some(t => t.join() === b.ts.join());
    draw();
  }
  function newBarAt(k) { b.bars.splice(k, 0, []); cur = { b: k, i: 0 }; }
  function add(d, r) {
    const note = r ? { d, r: 1 } : { d };
    if (tapped && noteAt(sel)) {                                   // a note chosen by tapping it: change it, keep its name and signs
      const old = noteAt(sel);
      if (d === 'b' && b.bars[sel.b].length > 1) return toast('A whole bar rest needs a bar of its own');
      step(() => { b.bars[sel.b][sel.i] = r ? { ...note, ...(old.dot && d !== 'b' ? { dot: 1 } : {}) } : { ...old, d, r: undefined }; });
      return;
    }
    const bar = b.bars[cur.b], atEnd = cur.i === bar.length;
    const next = atEnd && bar.length && (barLeft(bar, b) <= 0 || d === 'b');
    if (next && b.bars.length >= MAX_BARS) return toast(`A beat can have up to ${MAX_BARS} bars. Make a second beat for more.`);
    if (!next && d === 'b' && bar.length) return toast('A whole bar rest needs a bar of its own');
    step(() => {
      if (next) newBarAt(cur.b + 1);
      b.bars[cur.b].splice(cur.i, 0, note);
      sel = { ...cur }; tapped = false;
      cur = { b: cur.b, i: cur.i + 1 };
      // this bar is full now: carry on in the next one if it has room
      const after = b.bars[cur.b + 1];
      if (cur.i === b.bars[cur.b].length && barLeft(b.bars[cur.b], b) <= 0 && after && barLeft(after, b) > 0) cur = { b: cur.b + 1, i: after.length };
    });
  }
  function toggle(key) {
    const n = noteAt(sel);
    if (n) step(() => { if (n[key]) delete n[key]; else n[key] = 1; });
  }
  function remove() {
    if (!noteAt(sel)) return;
    step(() => {
      b.bars[sel.b].splice(sel.i, 1);
      cur = { ...sel };
      if (!b.bars[sel.b].length && b.bars.length > 1) {
        b.bars.splice(sel.b, 1);
        cur.b = Math.max(0, sel.b - 1); cur.i = b.bars[cur.b].length;
      }
      sel = cur.i ? { b: cur.b, i: cur.i - 1 } : cur.b ? { b: cur.b - 1, i: b.bars[cur.b - 1].length - 1 } : null;
      tapped = false;
    });
  }
  function copyBar() {
    const from = tapped && sel ? sel.b : b.bars[cur.b].length ? cur.b : cur.b - 1;
    if (from < 0 || !b.bars[from].length) return;
    if (b.bars.length >= MAX_BARS && b.bars[b.bars.length - 1].length) return toast(`A beat can have up to ${MAX_BARS} bars`);
    step(() => {
      const c = copy(b.bars[from]);
      if (!b.bars[from + 1] || b.bars[from + 1].length) b.bars.splice(from + 1, 0, c); else b.bars[from + 1] = c;
      sel = { b: from + 1, i: c.length - 1 }; tapped = false; cur = { b: from + 1, i: c.length };
    });
  }
  function choose(p) { sel = p; tapped = true; typing = false; cur = { b: p.b, i: p.i + 1 }; draw(); }
  function moveSel(by) {
    const all = b.bars.flatMap((bar, bi) => bar.map((n, i) => ({ b: bi, i }))), k = sel ? all.findIndex(p => p.b === sel.b && p.i === sel.i) : all.length;
    const to = all[k + by];
    if (to) choose(to);
    else if (by > 0 && tapped) { toEnd(); tapped = false; draw(); }      // past the last note: carry on adding
  }
  function addAfter() { tapped = false; draw(); }
  function setName(t) { const n = noteAt(sel); if (n && !n.r) step(() => { if (t) n.t = t; else delete n.t; }); }
  function sign(s) {
    const n = noteAt(sel);
    if (!n || n.r || !n.t) return;
    setName(n.t.endsWith(s) ? n.t.slice(0, -1) : n.t.replace(/[♯♭]$/, '') + s);
  }
  const setTime = ts => step(() => { b.ts = ts; b.grp = groupChoices(ts)[0] || null; });

  // ---------- the screen ----------
  const btn = (cls, onclick, ...kids) => h('button', { class: cls, onclick }, ...kids);
  const undoBtn = btn('btn', doUndo, 'Undo'), okBtn = btn('btn primary', finish, isNew ? 'Put on sheet' : 'Save');
  const times = h('div', { class: 'bt-times' }), customRow = h('div', { class: 'bt-custom' });
  const strip = h('div', { class: 'bt-strip', 'aria-label': 'The beat' });
  const says = h('span', { class: 'bt-says' }), afterBtn = btn('btn small', addAfter, 'Add after it');
  const prev = h('button', { class: 'btn small', 'aria-label': 'Note before', onclick: () => moveSel(-1) }, '‹'), next = h('button', { class: 'btn small', 'aria-label': 'Next note', onclick: () => moveSel(1) }, '›');
  const longs = [];
  const noteBtn = r => ([d, name]) => {
    const small = h('small'), el = h('button', { class: 'bt-note' + (r ? ' rest' : ''), 'aria-label': name, onclick: () => add(d, r) }, signSvg((r ? 'r' : '') + d), h('span', null, r ? h('i', null, name) : name), small);
    longs.push({ d, r, el, small });
    return el;
  };
  const mark = (key, name) => h('button', { class: 'bt-note mark', 'aria-label': name, onclick: () => toggle(key) }, signSvg(key), h('span', null, name));
  const marks = { dot: mark('dot', 'Dot'), tie: mark('tie', 'Tie'), acc: mark('acc', 'Accent') };
  const copyBtn = btn('bt-note mark', copyBar, icon('copy'), h('span', null, 'Copy bar')), delBtn = btn('bt-note mark danger', remove, icon('bin'), h('span', null, 'Delete note'));
  const names = h('div', { class: 'bt-names' }), look = h('div', { class: 'bt-look' });
  const real = h('div', { class: 'bt-real' });
  const part = (name, title, ...kids) => h('section', { class: 'bt-part', 'data-part': name }, title ? h('div', { class: 'opts-title' }, title) : null, ...kids);
  const tabs = h('div', { class: 'bt-tabs' }, ...['Notes', 'Names', 'Look'].map(t => btn('btn', () => { el.dataset.tab = t; typing = false; draw(); }, t)));
  const el = h('div', { class: 'bt', role: 'dialog', 'aria-label': 'Beat editor', 'data-tab': 'Notes' },
    h('div', { class: 'bt-head' }, h('h2', null, 'Beat'), times, h('div', { class: 'bt-go' }, btn('btn', cancel, 'Cancel'), undoBtn, okBtn)),
    h('div', { class: 'bt-body' }, customRow, strip,
      h('div', { class: 'bt-hint' }, prev, next, says, afterBtn), tabs,
      part('Notes', '', h('div', { class: 'bt-row' }, ...NOTES.map(noteBtn(0))), h('div', { class: 'bt-row' }, ...RESTS.map(noteBtn(1))),
        h('div', { class: 'bt-row' }, marks.dot, marks.tie, marks.acc, copyBtn, delBtn)),
      part('Names', 'Name under the note (optional)', names),
      part('Look', 'Look', look),
      h('div', { class: 'opts-title bt-real-title' }, 'Real size'), real));
  root.append(el);
  strip.addEventListener('click', e => {
    const svg = strip.querySelector('svg'), r = svg.getBoundingClientRect(), L = strip.layout, x = (e.clientX - r.left) / r.width * L.w;
    const hit = L.notes.find(n => x >= n.x - .7 && x < n.x + n.w - .7);
    if (hit) return choose({ b: hit.b, i: hit.i });
    let k = L.bars.findIndex(q => x < q.x + q.w + .5);             // the space at the end of a bar: carry on there
    if (k < 0) k = L.bars.length - 1;
    cur = { b: k, i: b.bars[k].length }; tapped = false;
    sel = cur.i ? { b: k, i: cur.i - 1 } : null;
    draw();
  });

  function drawStrip() {
    const L = strip.layout = beatLayout(b, { edit: true }), svg = beatSvg({ ...b, box: false }, L, '#111'), tall = L.h + 2.3, bottom = L.h - .1;
    const sp = Math.max(innerWidth < 700 ? 6.5 : 9, Math.min(17, innerHeight / 58 + (innerHeight > 900 ? 4 : 0), (strip.clientWidth - 16) / L.w));
    svg.setAttribute('viewBox', `0 0 ${L.w} ${tall}`);
    svg.style.width = L.w * sp + 'px'; svg.style.height = tall * sp + 'px';
    const under = [];
    L.bars.forEach((q, k) => {
      if (q.left < 0) under.push(svgEl('rect', { class: 'over', x: q.x, y: .1, width: q.w - .1, height: bottom, rx: .5 }));
      if (q.gap) under.push(svgEl('rect', { class: 'gap', x: q.end - .2, y: 1.3, width: q.gap, height: 4.4, rx: .5 }));
      const msg = !q.left ? `✓ Bar ${k + 1}` : `Bar ${k + 1}: ${longText(Math.abs(q.left), b.ts)} ${q.left > 0 ? 'left' : 'over'}`;
      svg.append(svgEl('text', { class: 'say ' + (!q.left ? 'ok' : q.left > 0 ? 'short' : 'over'), x: q.x + q.w / 2, y: L.h + 1.6, 'text-anchor': 'middle', 'font-size': 1.4, 'font-weight': 700 }, msg));
    });
    const s = sel && L.notes.find(n => n.b === sel.b && n.i === sel.i);
    if (s) under.push(svgEl('rect', { class: 'sel', x: s.x - .6, y: .2, width: Math.max(1.9, s.w - .35), height: bottom - .2, rx: .5 }));
    svg.prepend(...under);
    if (!tapped) {
      const n = L.notes.find(q => q.b === cur.b && q.i === cur.i), at = n ? n.x - .85 : L.bars[cur.b].end - .35;
      svg.append(svgEl('rect', { class: 'cursor', x: at, y: .7, width: .3, height: 5.7, rx: .15 }));
      strip.replaceChildren(svg);
      strip.scrollLeft = Math.max(0, at * sp - strip.clientWidth * .7);
    } else {
      strip.replaceChildren(svg);
      if (s && (s.x * sp < strip.scrollLeft || (s.x + s.w) * sp > strip.scrollLeft + strip.clientWidth)) strip.scrollLeft = s.x * sp - strip.clientWidth / 2;
    }
  }
  function drawTimes() {
    const is = t => t.join() === b.ts.join(), chip = (on, label, fn, aria) => h('button', { class: 'btn' + (on ? ' on' : ''), 'aria-pressed': String(!!on), 'aria-label': aria || null, onclick: fn }, label);
    times.replaceChildren(...TIMES.map(t => chip(is(t) && !custom, t.join('/'), () => { custom = false; is(t) ? draw() : setTime(t); })),
      chip(custom, custom ? b.ts.join('/') + ' custom' : 'Custom', () => { custom = true; draw(); }));
    customRow.hidden = !custom;
    if (!custom) return;
    const [top, low] = b.ts, ways = groupChoices(b.ts);
    customRow.replaceChildren(h('span', null, 'Top'), chip(false, '−', () => top > 1 && setTime([top - 1, low]), 'Top number down'), h('b', { class: 'bt-top' }, String(top)), chip(false, '+', () => top < 32 && setTime([top + 1, low]), 'Top number up'),
      h('span', null, 'Bottom'), ...[2, 4, 8, 16].map(n => chip(n === low, String(n), () => n !== low && setTime([top, n]), 'Bottom ' + n)),
      ...(ways.length > 1 ? [h('span', null, 'Join'), ...ways.map(w => chip((b.grp || []).join() === w.join(), w.join('+'), () => step(() => { b.grp = w; })))] : []));
  }
  function drawNames() {
    const n = noteAt(sel), can = !!n && !n.r, t = (can && n.t) || '';
    if (typing && can) {
      if (names.querySelector('input')) return;
      const inp = h('input', { class: 'text-input', type: 'text', maxlength: 12, value: t, 'aria-label': 'Name under the note', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' });
      const ok = () => { typing = false; const v = inp.value.trim(); v === t ? draw() : setName(v); };
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
      names.replaceChildren(h('div', { class: 'bt-type' }, inp, btn('btn primary', ok, 'OK')));
      inp.focus();
      return;
    }
    typing = false;
    const key = (label, on, fn, cls = '') => h('button', { class: 'btn ' + cls + (on ? ' on' : ''), disabled: !can, onclick: fn }, label);
    names.replaceChildren(...[...'CDEFGAB'].map(c => key(c, t[0] === c && t.replace(/[♯♭]$/, '') === c, () => setName(c))),
      key('♯', /♯$/.test(t), () => sign('♯')), key('♭', /♭$/.test(t), () => sign('♭')), key('No name', false, () => setName(''), 'word'), key('Type…', false, () => { typing = true; draw(); }, 'word'));
  }
  function drawLook() {
    const opt = (label, on, fn, extra = {}) => h('button', { class: 'btn' + (on ? ' on' : ''), 'aria-pressed': String(!!on), onclick: () => step(fn), ...extra }, label);
    look.replaceChildren(...INK_COLORS.map(c => h('button', { class: 'swatch' + (b.c === c ? ' on' : ''), style: { background: c }, 'aria-label': 'Colour ' + c, onclick: () => step(() => { b.c = c; }) })),
      ...['s', 'm', 'l'].map(k => opt('A', Math.abs(b.s - BEAT_SIZES[k]) < 1e-6, () => { b.s = BEAT_SIZES[k]; }, { 'aria-label': { s: 'Small', m: 'Medium', l: 'Large' }[k], style: { fontSize: { s: '12px', m: '16px', l: '21px' }[k] } })),
      opt('See-through', !b.box, () => { b.box = false; }), opt('White box', b.box, () => { b.box = true; }), opt('Time signature', b.sig !== false, () => { b.sig = b.sig === false; }));
  }
  function draw() {
    const n = noteAt(sel), pitch = !!n && !n.r;
    drawTimes(); drawStrip(); drawNames(); drawLook();
    undoBtn.disabled = !undo.length; okBtn.disabled = isNew && isEmpty(b);
    says.textContent = tapped && n ? 'Tap a length to change this note.' : isEmpty(b) ? 'Tap a note to add it.' : 'Tap a note below to add it. Tap one above to change it.';
    afterBtn.hidden = !(tapped && n);
    prev.disabled = isEmpty(b) || (!!sel && tapped && sel.b === 0 && sel.i === 0); next.disabled = !sel || (!tapped && sel.b === b.bars.length - 1 && sel.i === b.bars[sel.b].length - 1);
    for (const l of longs) {
      l.small.textContent = l.d === 'b' ? 'fills the bar' : longText(noteLong({ d: l.d }, b), b.ts);
      l.el.classList.toggle('on', !!n && n.d === l.d && !!n.r === !!l.r);
    }
    marks.dot.disabled = !n || n.d === 'b'; marks.tie.disabled = marks.acc.disabled = !pitch;
    for (const k of ['dot', 'tie', 'acc']) marks[k].classList.toggle('on', !!n && !!n[k]);
    delBtn.disabled = !n; copyBtn.disabled = isEmpty(b);
    [...tabs.children].forEach(t => t.classList.toggle('on', t.textContent === el.dataset.tab));
    real.replaceChildren(preview(isEmpty(b) ? { ...b, bars: [[]] } : tidy(b)));
  }
  const tidy = x => ({ ...x, bars: x.bars.filter(q => q.length) });

  // ---------- keys (Muz) ----------
  // Arrows from a Bluetooth keyboard, or the pedal, go from note to note and never turn the page behind.
  // While a name is being typed, arrows and Delete belong to the text box.
  const busy = () => typing || !!document.querySelector('.modal-back');
  const go = by => { if (!busy()) moveSel(by); };
  setPedalHandler(dir => go(dir === 'next' ? 1 : -1), { arrowsType: true });
  const onKey = e => {
    if (e.metaKey || e.ctrlKey || e.altKey || busy()) return;
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];      // only when the pedal was set to other keys
    if (by) go(by); else if (e.key === 'Delete' || e.key === 'Backspace') remove(); else return;
    e.preventDefault();
  };
  addEventListener('keydown', onKey);

  // ---------- leaving ----------
  const onResize = () => draw();
  addEventListener('resize', onResize);
  function close() { removeEventListener('resize', onResize); removeEventListener('keydown', onKey); setPedalHandler(null); el.remove(); onClose(); }
  function finish() {
    const inp = names.querySelector('input');                      // still typing a name: keep it
    if (inp && noteAt(sel)) { const v = inp.value.trim(); if (v) noteAt(sel).t = v; else delete noteAt(sel).t; }
    const out = copy(tidy(b));
    close(); onDone(out);
  }
  async function cancel() {
    if (JSON.stringify(b) !== start && !await confirmBox(isNew ? 'Leave without this beat?' : 'Leave without your changes?', isNew ? 'It has not been put on the sheet.' : 'The beat on the sheet stays as it was.', 'Leave', true, 'Keep editing')) return;
    close();
  }
  draw();
  return { close };
}

// The Beat editor (v1.81.0, Muz chose the whole screen one): makes and changes a few bars of rhythm. Edit Song opens it.
// It works on a copy. Nothing on the sheet changes until “Put on sheet” or “Save”, and Cancel leaves it as it was.
import { h, icon, confirmBox, toast } from './ui.js';
import { zoomHint } from './zoomhint.js';
import { INK_COLORS } from './annot.js';
import { setPedalHandler } from './pedal.js';
import { BEAT_SIZES, barHas, barLong, barName, beatLayout, beatSvg, canJoin, changeAt, changeTime, fitTriplet, groupChoices, insertBar, isEmpty, isOneBar, leftIn, newTriplet, noteLong, removeBar, repeatAt, shapeSvg, signSvg, svgEl, tidyTimes, timeAt, tripletAt, written } from './beat.js';

const TIMES = [[4, 4], [3, 4], [6, 8], [2, 4]], MAX_BARS = 8, MAX_TIMES = 16;
const NOTES = [['q', 'Crotchet'], ['e', 'Quaver'], ['s', 'Semiquaver'], ['h', 'Minim'], ['w', 'Semibreve']];
const RESTS = [['q', 'Crotchet rest'], ['e', 'Quaver rest'], ['s', 'Semiquaver rest'], ['h', 'Minim rest'], ['b', 'Whole bar rest']];
// Ready-made triplets (v1.82.0): one tap puts in all of it, then any note of it can be changed.
const SHAPES = [['Three quavers', 'e e e'], ['Crotchet, quaver', 'q e'], ['Quaver, crotchet', 'e q'], ['Quaver, rest, quaver', 'e re e'], ['Rest, two quavers', 're e e'], ['Two quavers, rest', 'e e re'], ['Three crotchets', 'q q q'], ['Three semiquavers', 's s s']]
  .map(([name, s]) => [name, s.split(' ').map(x => (x[0] === 'r' ? { d: x[1], r: 1 } : { d: x }))]);
const FRAC = { 0.125: '⅛', 0.25: '¼', 0.375: '⅜', 0.5: '½', 0.625: '⅝', 0.75: '¾', 0.875: '⅞' };
const copy = x => JSON.parse(JSON.stringify(x));

// A length in words, in units of the time signature's bottom number: “1½ beats”, “3 quavers”
export function longText(crotchets, [, low]) {
  const n = crotchets * low / 4, whole = Math.floor(n + 1e-6), part = FRAC[Math.round((n - whole) * 1000) / 1000];
  const unit = { 2: 'minim', 4: 'beat', 8: 'quaver', 16: 'semiquaver' }[low];
  return `${part ? (whole || '') + part : Math.round(n * 100) / 100} ${unit}${n > 1 ? 's' : ''}`;
}

// view(onFull, onMove): makes the music window, which shows the sheet with the beat on it (beatview.js).
// held: it is on the banner. onDone(beat, where): where.held says if it is there now, and where.set if it was dragged into place.
export function openBeatEditor(root, beat, { isNew, held = false, view, onDone, onClose }) {
  let b = copy(beat), sel = null, tapped = false, cur, custom = !TIMES.some(t => t.join() === b.ts.join()), typing = false, panel = null;
  if (!b.bars.length) b.bars = [[]];
  let where = { held, set: false };
  const start = JSON.stringify(b), undo = [];
  const toEnd = () => { cur = { b: b.bars.length - 1, i: b.bars[b.bars.length - 1].length }; };
  toEnd();

  // ---------- changing the bars ----------
  const noteAt = p => (p && b.bars[p.b] && b.bars[p.b][p.i]) || null;
  const step = fn => { undo.push(JSON.stringify({ b, sel, tapped, cur, where })); if (undo.length > 200) undo.shift(); fn(); draw(); };
  function doUndo() {
    const u = undo.pop();
    if (!u) return;
    ({ b, sel, tapped, cur, where } = JSON.parse(u));
    custom = !TIMES.some(t => t.join() === b.ts.join());
    draw();
  }
  function newBarAt(k) { insertBar(b, k); cur = { b: k, i: 0 }; }
  const inTriplet = () => (noteAt(sel) && noteAt(sel).tr ? tripletAt(b.bars[sel.b], sel.i) : null);
  // Nothing goes in between the notes of a triplet: it goes after it
  function clearOfTriplet() { const bar = b.bars[cur.b], t = cur.i && tripletAt(bar, cur.i - 1); if (t && cur.i < t.to) cur.i = t.to; }
  // Puts note in place of the chosen one. In a triplet, the notes after it make room, or a rest fills it up.
  function change(note) {
    const bar = b.bars[sel.b];
    if (!inTriplet()) return step(() => { bar[sel.i] = note; });
    const c = copy(bar);
    if (!fitTriplet(c, sel.i, note)) return toast('That does not fit in this triplet');
    step(() => { b.bars[sel.b] = c; });
  }
  function add(d, r) {
    const note = r ? { d, r: 1 } : { d };
    if (tapped && noteAt(sel)) {                                   // a note chosen by tapping it: change it, keep its name and signs
      const old = noteAt(sel);
      if (d === 'b' && b.bars[sel.b].length > 1) return toast('A whole bar rest needs a bar of its own');
      const now = r ? { ...note, ...(old.dot && d !== 'b' ? { dot: 1 } : {}) } : { ...old, d };
      if (!r) delete now.r;
      return change(now);
    }
    putIn([note], d === 'b');
  }
  // Puts notes in at the cursor, in a new bar when this one is full
  function putIn(notes, whole) {
    clearOfTriplet();
    const bar = b.bars[cur.b], atEnd = cur.i === bar.length;
    const next = atEnd && bar.length && (leftIn(b, cur.b) <= 0 || whole);
    if (next && b.bars.length >= MAX_BARS) return toast(`A beat can have up to ${MAX_BARS} bars. Make a second beat for more.`);
    if (!next && whole && bar.length) return toast('A whole bar rest needs a bar of its own');
    step(() => {
      if (next) newBarAt(cur.b + 1);
      b.bars[cur.b].splice(cur.i, 0, ...notes);
      cur = { b: cur.b, i: cur.i + notes.length }; tapped = false;
      sel = { b: cur.b, i: cur.i - 1 };
      // this bar is full now: carry on in the next one if it has room
      const after = b.bars[cur.b + 1];
      if (cur.i === b.bars[cur.b].length && leftIn(b, cur.b) <= 0 && after && leftIn(b, cur.b + 1) > 0) cur = { b: cur.b + 1, i: after.length };
    });
  }
  function toggle(key) {
    const n = noteAt(sel);
    if (!n) return;
    if (key === 'tie' && !n.tie) { const q = after(sel); if (q && q.r) return toast('A tie needs a note next. This one is followed by a rest.'); }
    if (key !== 'dot') return step(() => { if (n[key]) delete n[key]; else n[key] = 1; });
    const now = { ...n };
    if (n.dot) delete now.dot; else now.dot = 1;
    change(now);
  }
  const after = p => b.bars[p.b][p.i + 1] || (b.bars.slice(p.b + 1).find(x => x.length) || [])[0];      // the next note, in the next bar if need be

  // ---------- triplets ----------
  function addTriplet(shape) {
    const old = tapped && noteAt(sel), t = inTriplet(), bar = b.bars[tapped && sel ? sel.b : cur.b];
    const long = shape.reduce((a, n) => a + written(n), 0);
    if (!old) { clearOfTriplet(); const tr = newTriplet(b.bars[cur.b]); return putIn(shape.map(n => ({ ...n, tr }))); }
    // a note chosen by tapping it: the triplet takes its place, and the names stay on the notes
    const from = t ? t.from : sel.i, was = t ? bar.slice(t.from, t.to) : [old], tr = newTriplet(bar);
    if (t && Math.abs(was.reduce((a, n) => a + written(n), 0) - long) > 1e-6) return toast('That is a different length. Take the 3 off first.');
    const keep = was.filter(n => !n.r);
    step(() => {
      bar.splice(from, was.length, ...shape.map(n => { const k = !n.r && keep.shift(), o = { ...n, tr }; if (k && k.t) o.t = k.t; if (k && k.acc) o.acc = 1; if (k && k.sta) o.sta = 1; return o; }));
      sel = { b: sel.b, i: from }; cur = { b: sel.b, i: from + shape.length };
    });
  }
  function joinTriplet() {
    const bar = b.bars[sel.b], n = canJoin(bar, sel.i), tr = newTriplet(bar);
    if (n) step(() => { for (let k = 0; k < n; k++) bar[sel.i + k].tr = tr; });
  }
  function noTriplet() { const t = inTriplet(); if (t) step(() => { for (let k = t.from; k < t.to; k++) delete b.bars[sel.b][k].tr; }); }

  // ---------- repeats ----------
  // The bar being worked on. A new bar with nothing in it yet doesn't count.
  const barNow = () => { const k = tapped && sel ? sel.b : cur.b; return b.bars[k].length || !k ? k : k - 1; };
  let repBar = 0;                                                  // the panel shows the repeat this bar is in
  function openRepeat(k) {
    repBar = k; panel = 'rep';
    if (repeatAt(b, k)) return draw();
    let a = k;
    while (a > (b.pick ? 1 : 0) && !repeatAt(b, a - 1)) a--;       // from the start, but not the pickup, or from the end of the last repeat
    step(() => { b.reps = [...(b.reps || []), { a, z: k, n: 2 }].sort((p, q) => p.a - q.a); });
  }
  function noRepeat() { step(() => { b.reps = b.reps.filter(r => r !== repeatAt(b, repBar)); if (!b.reps.length) delete b.reps; }); panel = null; draw(); }
  const setRepeat = (key, to) => step(() => { const r = repeatAt(b, repBar); r[key] = to; repBar = r.a; });

  // ---------- a pickup: a first bar with only a few beats (v1.86.0, Muz) ----------
  const small = () => (b.ts[1] > 8 ? .25 : .5);                    // how finely its length can be set, in crotchets
  function openPickup() {
    panel = 'pick';
    if (b.pick) return draw();
    const has = barHas(b.bars[0], b), full = has > 0 && leftIn(b, 0) <= 0;
    if (full && b.bars.length >= MAX_BARS) { panel = null; draw(); return toast(`A beat can have up to ${MAX_BARS} bars`); }
    step(() => {
      if (full) { insertBar(b, 0); cur = { b: 0, i: 0 }; sel = null; tapped = false; }      // bar 1 stays as it is: the pickup goes before it
      b.pick = !full && has ? has : Math.min(4 / b.ts[1], barLong(b) - small()) || small();
    });
  }
  function noPickup() {
    panel = null;
    step(() => { if (b.bars[0].length || b.bars.length < 2) delete b.pick; else { removeBar(b, 0); sel = null; tapped = false; toEnd(); } });
  }

  // ---------- time signature changes (v1.85.0, Muz) ----------
  // The bar the next note goes in, or the bar of the chosen note
  const barNext = () => {
    if (tapped && sel) return sel.b;
    const bar = b.bars[cur.b];
    return cur.i === bar.length && bar.length && leftIn(b, cur.b) <= 0 && cur.b + 1 < MAX_BARS ? cur.b + 1 : cur.b;
  };
  const lastBar = () => (b.bars[b.bars.length - 1].length && b.bars.length < MAX_BARS ? b.bars.length : b.bars.length - 1);      // a change can start a new bar
  let timeBar = 1, oneBar = false, ownTime = false;
  function openTimes(k) { timeBar = Math.max(1, k); panel = 'time'; const c = changeAt(b, timeBar); ownTime = !!c && !TIMES.some(t => t.join() === c.ts.join()); draw(); }
  const newTime = (ts, only = changeAt(b, timeBar) ? isOneBar(b, timeBar) : oneBar) => step(() => {
    if (ts && timeBar === b.bars.length) { b.bars.push([]); cur = { b: timeBar, i: 0 }; tapped = false; }
    changeTime(b, timeBar, ts, only);
  });
  function remove() {
    const n = noteAt(sel), t = inTriplet();
    if (!n) return;
    if (t && !n.r) return step(() => { b.bars[sel.b][sel.i] = { d: n.d, ...(n.dot ? { dot: 1 } : {}), r: 1, tr: n.tr }; });      // a triplet stays whole: its note turns into a rest
    step(() => {
      if (t) { b.bars[sel.b].splice(t.from, t.to - t.from - 1); sel.i = t.from; }      // its rest: the whole triplet goes
      b.bars[sel.b].splice(sel.i, 1);
      cur = { ...sel };
      if (!b.bars[sel.b].length && b.bars.length > 1) {
        removeBar(b, sel.b);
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
      if (!b.bars[from + 1] || b.bars[from + 1].length) {
        const wait = changeAt(b, b.bars.length);                   // the copy is in the same time: a change that waits, waits for the bar after
        insertBar(b, from + 1, c);
        if (wait && from + 2 === b.bars.length) wait.k++;
      } else b.bars[from + 1] = c;
      sel = { b: from + 1, i: c.length - 1 }; tapped = false; cur = { b: from + 1, i: c.length };
    });
  }
  function choose(p) { sel = p; tapped = true; typing = false; cur = { b: p.b, i: p.i + 1 }; clearOfTriplet(); draw(); }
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
  const setTime = ts => step(() => { b.ts = ts; b.grp = groupChoices(ts)[0] || null; tidyTimes(b); });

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
  const marks = { dot: mark('dot', 'Dot'), tie: mark('tie', 'Tie'), acc: mark('acc', 'Accent'), sta: mark('sta', 'Staccato') };
  const panelBtn = (key, name, fn) => h('button', { class: 'bt-note mark', 'aria-label': name, onclick: fn }, signSvg(key), h('span', null, name));
  const trBtn = panelBtn('tr', 'Triplet', () => { panel = panel === 'tr' ? null : 'tr'; draw(); show(); }), repBtn = panelBtn('rep', 'Repeat', () => { if (panel === 'rep') { panel = null; draw(); } else { openRepeat(barNow()); show(); } });
  const timeBtn = panelBtn('time', 'Time change', () => { if (panel === 'time') { panel = null; draw(); } else { openTimes(barNext()); show(); } });
  const pickBtn = panelBtn('pick', 'Pickup', () => { if (panel === 'pick') { panel = null; draw(); } else { openPickup(); show(); } });
  const more = h('div', { class: 'bt-more' }), show = () => { if (panel) more.scrollIntoView({ block: 'nearest' }); };      // on a phone it opens below the screen
  const copyBtn = btn('bt-note mark', copyBar, icon('copy'), h('span', null, 'Copy bar')), delBtn = btn('bt-note mark danger', remove, icon('bin'), h('span', null, 'Delete note'));
  const names = h('div', { class: 'bt-names' }), look = h('div', { class: 'bt-look' });
  const music = view(on => el.classList.toggle('full', on), to => step(() => { b.x = to.x; b.y = to.y; where = { held: to.held, set: true }; }));
  const hint = zoomHint(music.el, { title: 'Beat editor', times: { key: 'mpt.beatHint2', max: 3 }, says: () => 'Drag the beat to place it · pinch to zoom',
    zoom: () => [['Pinch', 'zooms the sheet in and out.'], ['One finger', 'moves it, anywhere but on the beat.'], ['Normal size', 'goes back, with the beat in the middle. “Show the beat” is there when the beat is out of sight.']],
    points: () => [
      ['Drag the beat', 'to put it where you want it. Dropped on the banner, it stays on the banner.'],
      ['Full sheet', 'gives the sheet the whole screen. “Back to notes” returns, and nothing is lost.'],
      ['The blue ‹ ›', 'show the song’s other pages.'],
      ['Tap a note', 'at the top to change or delete it.'],
      ['Arrow keys or the pedal', 'go from note to note. On the full sheet they turn its pages.'],
    ] });
  const part = (name, title, ...kids) => h('section', { class: 'bt-part', 'data-part': name }, title ? h('div', { class: 'opts-title' }, title) : null, ...kids);
  const tabs = h('div', { class: 'bt-tabs' }, ...['Notes', 'Names', 'Look'].map(t => btn('btn', () => { el.dataset.tab = t; typing = false; draw(); }, t)));
  const el = h('div', { class: 'bt', role: 'dialog', 'aria-label': 'Beat editor', 'data-tab': 'Notes' },
    h('div', { class: 'bt-head' }, h('h2', null, 'Beat'), times, h('div', { class: 'bt-go' }, btn('btn', cancel, 'Cancel'), undoBtn, hint.btn, okBtn)),
    h('div', { class: 'bt-main' }, h('div', { class: 'bt-body' }, customRow, strip,
      h('div', { class: 'bt-hint' }, prev, next, says, afterBtn), tabs,
      part('Notes', '', h('div', { class: 'bt-row' }, ...NOTES.map(noteBtn(0))), h('div', { class: 'bt-row' }, ...RESTS.map(noteBtn(1))),
        h('div', { class: 'bt-row marks' }, marks.dot, marks.tie, marks.acc, marks.sta, trBtn, repBtn, timeBtn, pickBtn, copyBtn, delBtn), more),
      part('Names', 'Name', names),
      part('Look', '', look)), music.el));
  root.append(el);
  strip.addEventListener('click', e => {
    const svg = strip.querySelector('svg'), r = svg.getBoundingClientRect(), L = strip.layout, x = (e.clientX - r.left) / r.width * L.w;
    const sign = L.signs.find(q => x >= q.x && x < q.x + q.w);
    if (sign) { el.dataset.tab = 'Notes'; return sign.time ? openTimes(sign.b) : openRepeat(sign.b); }     // a repeat sign or a time signature: change that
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
    const sp = Math.max(innerWidth < 700 ? 6.5 : 9, Math.min(15, innerHeight / 58, (strip.clientWidth - 16) / L.w));
    svg.setAttribute('viewBox', `0 0 ${L.w} ${tall}`);
    svg.style.width = L.w * sp + 'px'; svg.style.height = tall * sp + 'px';
    const under = [], lift = -3.55 - L.y0;                         // a 3 above an accent needs more room at the top
    L.bars.forEach((q, k) => {
      if (q.left < 0) under.push(svgEl('rect', { class: 'over', x: q.x, y: .1, width: q.w - .1, height: bottom, rx: .5 }));
      if (q.gap) under.push(svgEl('rect', { class: 'gap', x: q.end - .2, y: 1.3 + lift, width: q.gap, height: 4.4, rx: .5 }));
      const msg = !q.left ? '✓ ' + barName(b, k) : `${barName(b, k)}: ${longText(Math.abs(q.left), timeAt(b, k).ts)} ${q.left > 0 ? 'left' : 'over'}`;
      svg.append(svgEl('text', { class: 'say ' + (!q.left ? 'ok' : q.left > 0 ? 'short' : 'over'), x: q.x + q.w / 2, y: L.h + 1.6, 'text-anchor': 'middle', 'font-size': Math.max(.9, Math.min(1.4, q.w / msg.length / .58)), 'font-weight': 700 }, msg));
    });
    const s = sel && L.notes.find(n => n.b === sel.b && n.i === sel.i);
    if (s) under.push(svgEl('rect', { class: 'sel', x: s.x - .6, y: .2, width: Math.max(1.9, s.w - .35), height: bottom - .2, rx: .5 }));
    svg.prepend(...under);
    if (!tapped) {
      const n = L.notes.find(q => q.b === cur.b && q.i === cur.i), at = n ? n.x - .85 : L.bars[cur.b].end - .35;
      svg.append(svgEl('rect', { class: 'cursor', x: at, y: .7 + lift, width: .3, height: 5.7, rx: .15 }));
      strip.replaceChildren(svg);
      strip.scrollLeft = Math.max(0, at * sp - strip.clientWidth * .7);
    } else {
      strip.replaceChildren(svg);
      if (s && (s.x * sp < strip.scrollLeft || (s.x + s.w) * sp > strip.scrollLeft + strip.clientWidth)) strip.scrollLeft = s.x * sp - strip.clientWidth / 2;
    }
  }
  const chip = (on, label, fn, aria) => h('button', { class: 'btn' + (on ? ' on' : ''), 'aria-pressed': String(!!on), 'aria-label': aria || null, onclick: fn }, label);
  // Any other time signature. t: the time as it is, { ts, grp }
  function ownTimes(t, set) {
    const [top, low] = t.ts, ways = groupChoices(t.ts);
    return [h('span', null, 'Top'), chip(false, '−', () => top > 1 && set([top - 1, low]), 'Top number down'), h('b', { class: 'bt-top' }, String(top)), chip(false, '+', () => top < 32 && set([top + 1, low]), 'Top number up'),
      h('span', null, 'Bottom'), ...[2, 4, 8, 16].map(n => chip(n === low, String(n), () => n !== low && set([top, n]), 'Bottom ' + n)),
      ...(ways.length > 1 ? [h('span', null, 'Join'), ...ways.map(w => chip((t.grp || []).join() === w.join(), w.join('+'), () => step(() => { t.grp = w; })))] : [])];
  }
  function drawTimes() {
    const is = t => t.join() === b.ts.join();
    times.replaceChildren(...TIMES.map(t => chip(is(t) && !custom, t.join('/'), () => { custom = false; is(t) ? draw() : setTime(t); })),
      chip(custom, custom ? b.ts.join('/') + ' custom' : 'Custom', () => { custom = true; draw(); }));
    customRow.hidden = !custom;
    if (!custom) return;
    customRow.replaceChildren(...ownTimes(b, setTime));
  }
  function drawMore() {
    more.hidden = !panel;
    el.classList.toggle('has-more', !!panel);
    trBtn.classList.toggle('on', panel === 'tr' || !!inTriplet()); repBtn.classList.toggle('on', panel === 'rep'); timeBtn.classList.toggle('on', panel === 'time'); pickBtn.classList.toggle('on', panel === 'pick' || !!b.pick);
    if (panel === 'tr') {
      const t = inTriplet(), n = tapped && noteAt(sel) && !t ? canJoin(b.bars[sel.b], sel.i) : 0;
      more.className = 'bt-more tr';
      more.replaceChildren(...SHAPES.map(([name, s]) => h('button', { class: 'bt-note mark', 'aria-label': 'Triplet: ' + name, onclick: () => addTriplet(s) }, shapeSvg(s), h('small', null, 'in ' + longText(s.reduce((a, q) => a + written(q), 0) * 2 / 3, timeAt(b, barNext()).ts)))),
        ...(t ? [btn('btn wide', noTriplet, 'Take the 3 off')] : n ? [btn('btn wide', joinTriplet, `Make these ${n} notes a triplet`)] : []));
    } else if (panel === 'rep') {
      const r = repeatAt(b, repBar);
      if (!r) { panel = null; return drawMore(); }
      const free = k => k >= 0 && k < b.bars.length && !repeatAt(b, k), full = k => free(k) && b.bars[k].length > 0;
      const pick = (label, value, less, plus, key, by) => h('div', { class: 'bt-pick' }, h('span', null, label),
        h('button', { class: 'btn', 'aria-label': label + ' down', disabled: !less, onclick: () => setRepeat(key, r[key] - by) }, '−'), h('b', { class: /^[NP]/.test(value) ? 'word' : '' }, value),
        h('button', { class: 'btn', 'aria-label': label + ' up', disabled: !plus, onclick: () => setRepeat(key, r[key] + by) }, '+'));
      more.className = 'bt-more rep';
      more.replaceChildren(pick('From bar', barName(b, r.a).replace('Bar ', ''), free(r.a - 1), r.a < r.z, 'a', 1), pick('To bar', barName(b, r.z).replace('Bar ', ''), r.z > r.a, full(r.z + 1), 'z', 1),
        pick('Times', r.n > 1 ? '×' + r.n : 'No number', r.n > 1, r.n < MAX_TIMES, 'n', 1), btn('btn', noRepeat, 'No repeat'));
    } else if (panel === 'pick') {
      if (!b.pick) { panel = null; return drawMore(); }
      const by = small(), less = (Math.ceil(b.pick / by - 1e-6) - 1) * by, plus = (Math.floor(b.pick / by + 1e-6) + 1) * by, set = n => step(() => { b.pick = n; });
      more.className = 'bt-more rep';
      more.replaceChildren(h('div', { class: 'bt-pick' }, h('span', null, 'The pickup has'), h('button', { class: 'btn', 'aria-label': 'Shorter pickup', disabled: less < by, onclick: () => set(less) }, '−'),
        h('b', { class: 'word' }, longText(b.pick, b.ts)), h('button', { class: 'btn', 'aria-label': 'Longer pickup', disabled: plus > barLong(b) - 1e-6, onclick: () => set(plus) }, '+')), btn('btn', noPickup, 'No pickup'));
    } else if (panel === 'time') {
      const k = timeBar = Math.max(1, Math.min(timeBar, lastBar())), c = changeAt(b, k), now = timeAt(b, k), one = c ? isOneBar(b, k) : oneBar, to = by => openTimes(k + by);
      const which = on => () => { oneBar = on; if (c && on !== one) newTime(c.ts, on); else draw(); };
      more.className = 'bt-more rep time';
      more.replaceChildren(h('div', { class: 'bt-pick' }, h('span', null, 'At bar'), h('button', { class: 'btn', 'aria-label': 'At bar down', disabled: k <= 1, onclick: () => to(-1) }, '−'), h('b', null, barName(b, k).replace('Bar ', '')),
        h('button', { class: 'btn', 'aria-label': 'At bar up', disabled: k >= lastBar(), onclick: () => to(1) }, '+')),
      h('div', { class: 'bt-pick' }, ...TIMES.map(t => chip(!ownTime && t.join() === now.ts.join(), t.join('/'), () => { ownTime = false; if (t.join() === timeAt(b, k - 1).ts.join()) c ? newTime(null) : draw(); else newTime(t); }, `${barName(b, k)} in ${t.join('/')}`)),
        chip(ownTime, ownTime ? now.ts.join('/') + ' custom' : 'Custom', () => { ownTime = true; draw(); }, `${barName(b, k)} in a custom time`)),
      ...(ownTime ? [h('div', { class: 'bt-custom' }, ...ownTimes(now, newTime))] : []),
      h('div', { class: 'bt-pick' }, chip(!one, 'From here on', which(false)), chip(one, 'This bar only', which(true))),
      h('button', { class: 'btn', disabled: !c, onclick: () => { ownTime = false; newTime(null); } }, 'No change'));
    }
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
    drawTimes(); drawStrip(); drawMore(); drawNames(); drawLook();
    undoBtn.disabled = !undo.length; okBtn.disabled = isNew && isEmpty(b);
    const open = n && n.tie && !after(sel) && !(repeatAt(b, sel.b) && repeatAt(b, sel.b).z === sel.b);
    says.textContent = open ? 'The tie goes to the next note you add.' : tapped && n && n.tr ? 'Tap a length to change this note. The triplet stays full.' : tapped && n ? 'Tap a length to change this note.' : isEmpty(b) ? 'Tap a note to add it.' : b.bars.length === 1 && !b.pick && leftIn(b, 0) > 0 ? 'Tap a note to add it. For a short first bar, tap Pickup.' : 'Tap a note below to add it. Tap one above to change it.';
    afterBtn.hidden = !(tapped && n);
    prev.disabled = isEmpty(b) || (!!sel && tapped && sel.b === 0 && sel.i === 0); next.disabled = !sel || (!tapped && sel.b === b.bars.length - 1 && sel.i === b.bars[sel.b].length - 1);
    for (const l of longs) {
      l.small.textContent = l.d === 'b' ? 'fills the bar' : longText(noteLong({ d: l.d }, b), timeAt(b, barNext()).ts);
      l.el.classList.toggle('on', !!n && n.d === l.d && !!n.r === !!l.r);
    }
    marks.dot.disabled = !n || n.d === 'b'; marks.tie.disabled = marks.acc.disabled = marks.sta.disabled = !pitch;
    for (const k of ['dot', 'tie', 'acc', 'sta']) marks[k].classList.toggle('on', !!n && !!n[k]);
    delBtn.disabled = !n; copyBtn.disabled = timeBtn.disabled = isEmpty(b);
    [...tabs.children].forEach(t => t.classList.toggle('on', t.textContent === el.dataset.tab));
    music.show(isEmpty(b) ? { ...b, bars: [[]] } : tidy(b), where);
  }
  const tidy = x => { const c = copy(x); for (let k = c.bars.length - 1; k >= 0; k--) if (!c.bars[k].length) removeBar(c, k); if (c.tms) tidyTimes(c, true); return c; };

  // ---------- keys (Muz) ----------
  // Arrows from a Bluetooth keyboard, or the pedal, go from note to note and never turn the page behind.
  // While a name is being typed, arrows and Delete belong to the text box.
  const busy = () => typing || !!document.querySelector('.modal-back');
  const go = by => { if (busy()) return; if (music.full) music.go(by); else moveSel(by); };      // on the full sheet they turn its pages
  setPedalHandler(dir => go(dir === 'next' ? 1 : -1), { arrowsType: true });
  const onKey = e => {
    if (e.metaKey || e.ctrlKey || e.altKey || busy()) return;
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];      // only when the pedal was set to other keys
    if (by) go(by); else if (e.key === 'Delete' || e.key === 'Backspace') { if (!music.full) remove(); } else return;
    e.preventDefault();
  };
  addEventListener('keydown', onKey);

  // ---------- leaving ----------
  const onResize = () => draw();
  addEventListener('resize', onResize);
  function close() { removeEventListener('resize', onResize); removeEventListener('keydown', onKey); setPedalHandler(null); hint.hide(); music.close(); el.remove(); onClose(); }
  function finish() {
    const inp = names.querySelector('input');                      // still typing a name: keep it
    if (inp && noteAt(sel)) { const v = inp.value.trim(); if (v) noteAt(sel).t = v; else delete noteAt(sel).t; }
    const out = copy(tidy(b));
    close(); onDone(out, where);
  }
  async function cancel() {
    if (JSON.stringify(b) !== start && !await confirmBox(isNew ? 'Leave without this beat?' : 'Leave without your changes?', isNew ? 'It has not been put on the sheet.' : 'The beat on the sheet stays as it was.', 'Leave', true, 'Keep editing')) return;
    close();
  }
  draw(); hint.auto();
  return { close };
}

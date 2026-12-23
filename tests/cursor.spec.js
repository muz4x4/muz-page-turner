import { test, expect, openApp } from './helpers.js';

// Tapping the sheet in the chord text window: the cursor must be in view and clearly marked (v1.67.1).
const SONG = ['[Verse]', ...Array.from({ length: 40 }, (_, i) => `[G]Made up line num[C]ber ${'abcdefghijklmnopqrstuvwxyz'[i % 26].repeat(3 + i % 4)} sings a[D]long and carries on for quite a lot of [Em]extra words zebra`)].join('\n');
const WORDS = '.pc-text', BAR = '.pc-cur-bar', LINE = '.pc-cur-line';

async function openWords(page, text = SONG) {
  await openApp(page);
  await page.evaluate(async () => (await import('/js/paste.js')).pasteChords(() => {}));
  await page.locator(WORDS).fill(text);
  await expect(page.locator('.pc-prev canvas').first()).toBeVisible();
  // the same message as every other sheet screen; it fades by itself (v1.72.0, Muz)
  await expect(page.locator('.zoom-hint')).toHaveText('Pinch to zoom · drag to move');
}
const cursor = page => page.locator(WORDS).evaluate(t => ({ at: t.selectionStart, end: t.selectionEnd, focused: document.activeElement === t }));
// Where the letter really is, measured from the box's own font.
const wanted = page => page.locator(WORDS).evaluate(t => {
  const cs = getComputedStyle(t), g = document.createElement('canvas').getContext('2d'), r = t.getBoundingClientRect();
  g.font = cs.font;
  const b = t.value.slice(0, t.selectionStart).split('\n');
  return { x: r.left + 1 + parseFloat(cs.paddingLeft) + g.measureText(b.at(-1)).width - t.scrollLeft,
    y: r.top + 1 + parseFloat(cs.paddingTop) + (b.length - .5) * parseFloat(cs.lineHeight) - t.scrollTop };
});
async function expectMarked(page) {
  await expect(page.locator(LINE)).toBeVisible();
  await expect(async () => {
    const w = await wanted(page), b = await page.locator(BAR).boundingBox(), box = await page.locator(WORDS).boundingBox();
    expect(Math.abs(b.x + b.width / 2 - w.x)).toBeLessThan(3);
    expect(Math.abs(b.y + b.height / 2 - w.y)).toBeLessThan(3);
    expect(b.x).toBeGreaterThan(box.x);
    expect(b.x + b.width).toBeLessThan(box.x + box.width);
    expect(b.y).toBeGreaterThan(box.y);
    expect(b.y + b.height).toBeLessThan(box.y + box.height);
  }).toPass({ timeout: 5000 });
}

for (const [name, size] of [['iPad portrait', { width: 820, height: 1180 }], ['iPad landscape', { width: 1180, height: 820 }], ['iPhone', { width: 390, height: 844 }]]) {
  test(`tapping the sheet marks the cursor, in view: ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await openWords(page);
    const c = page.locator('.pc-prev canvas').first(), b = await c.boundingBox();
    for (const [fx, fy] of [[.3, .3], [.8, .7]]) {
      await c.click({ position: { x: b.width * fx, y: b.height * fy } });
      const at = await cursor(page);
      expect(at.focused).toBe(true);
      expect(at.at).toBe(at.end);
      expect(at.at).toBeGreaterThan(0);
      await expectMarked(page);
      // and really on the screen, not scrolled away (iPhone: the sheet is under the words)
      await expect.poll(() => page.locator(BAR).evaluate(b => { const r = b.getBoundingClientRect(), t = document.elementFromPoint(r.left + 1, r.top + r.height / 2); return !!t && t.classList.contains('pc-text'); })).toBe(true);
    }
  });
}

test('the mark follows typing, scrolling and text size, and goes when the box is left', async ({ page }) => {
  await openWords(page);
  await page.locator(WORDS).evaluate(t => { t.focus(); t.setSelectionRange(30, 30); t.scrollTop = 0; t.scrollLeft = 0; });
  await expectMarked(page);
  await page.keyboard.type('new');
  expect((await cursor(page)).at).toBe(33);
  await expectMarked(page);
  await page.locator(WORDS).evaluate(t => { t.scrollLeft = 40; });
  await expectMarked(page);
  await page.getByRole('button', { name: 'Bigger text' }).click();
  await page.locator(WORDS).evaluate(t => t.focus());
  await expectMarked(page);
  // a selection already shows itself
  await page.locator(WORDS).evaluate(t => t.setSelectionRange(2, 8));
  await expect(page.locator(LINE)).toBeHidden();
  await page.locator(WORDS).evaluate(t => t.setSelectionRange(8, 8));
  await expect(page.locator(LINE)).toBeVisible();
  await page.locator('.pc-names input').first().focus();
  await expect(page.locator(LINE)).toBeHidden();
});

// ---- exact taps and zoom (v1.68.0). Made-up songs in every style the box takes.
const REPEATS = `[Verse]
{strum: G - D - x x D}
[G]La la la [D]la la
{strum: G - D - x x D}
[G]La la la [D]la la
[Chorus]
{strum: Em - C - x x C}
[Em]Over the [C]river
{strum: G - D - x x D}
[G]La la la [D]la la`;
const STYLES = {
  'strum lines and repeated lines': REPEATS,
  'chords typed above the words': 'Made Up Song\n\nVerse 1\nG        D      STOP\nMorning comes around\nEm       C\nMorning comes around\n\nChorus\nG   D   Em   C\nG   D   Em   C\nStrum: G - D - x D\n>   >   >\nStrum: G - D - x D',
  'bar lines, notes, colours and tabs': 'INTRO: |C#m |% |&  |A B | x2\n[Verse 2] (quiet)\n<red>Stop</red> [A]right a[C#m]way\n{c: slow down here}\n|C#m |% |A\n|C#m |% |A\ne|--0-2-3--|\n[N.C.]Then the [*hold]end\nRepeat Intro G X2',
};
// Taps every drawn letter and chord and lists those that don't land on the same letter or chord in the words.
const missed = (page, raw, opts, up = 0) => page.evaluate(async ([raw, opts, up]) => {
  const { toChordPro, makeSheetPdf, originalKey } = await import('/js/chordpro.js'), { sheetSpot } = await import('/js/taptext.js');
  const info = toChordPro(raw), k = originalKey(info.text).key;
  const { map } = await makeSheetPdf(info.text, opts, { orig: k, to: up ? (k.pc + up) % 12 : null }, { name: 'Made up' });
  const bad = [], hit = {}; let n = 0;
  map.pages.forEach((rows, pi) => rows.forEach(r => r.toks.forEach(t => {
    n++;
    const y = (r.top + r.bot) / 2, a = sheetSpot(map, info.from, raw, pi, t.a + .01, y), b = sheetSpot(map, info.from, raw, pi, t.b - .01, y);
    const got = raw.slice(a, b);
    if (t.k === 'c' ? (up ? !got : got !== t.s) : got.toLowerCase() !== t.s) bad.push([t.s, got, r.line]);
    else if (hit[a] != null) bad.push(['twice', t.s, a]);
    hit[a] = 1;
  })));
  return { bad, n };
}, [raw, opts, up]);

for (const [style, raw] of Object.entries(STYLES)) {
  test(`every letter and chord on the sheet leads to its own spot: ${style}`, async ({ page }) => {
    await openApp(page);
    for (const [opts, up] of [[{ size: 'fit' }, 0], [{ size: 'l', cols: 2 }, 0], [{ size: 's', inline: true }, 0], [{ size: 'm' }, 3]]) {
      const { bad, n } = await missed(page, raw, opts, up);
      expect(n).toBeGreaterThan(40);
      expect(bad, JSON.stringify([opts, up])).toEqual([]);
    }
  });
}

// The zoom buttons and % are gone (v1.71.0, Muz): how far it is zoomed is read off the sheet itself.
const zoomed = page => page.locator('.pc-zoom').evaluate(z => Math.round(z.querySelector('canvas').getBoundingClientRect().width / z.clientWidth * 100));
const normal = page => page.locator('.pc-zoom-box').getByRole('button', { name: 'Normal size' });
// Pinch with two made-up fingers, in the engine's own touch events where it has them.
const pinch = (page, by, fx = .5, fy = .5) => page.locator('.pc-zoom').evaluate((el, [by, fx, fy]) => {
  const r = el.getBoundingClientRect(), cx = r.left + r.width * fx, cy = r.top + r.height * fy;
  const send = (type, d) => { const e = new Event(type, { bubbles: true, cancelable: true }); e.touches = d == null ? [] : [-d, d].map(o => ({ clientX: cx + o, clientY: cy })); el.dispatchEvent(e); };
  send('touchstart', 30); for (let i = 1; i <= 5; i++) send('touchmove', 30 * (1 + (by - 1) * i / 5)); send('touchend');
}, [by, fx, fy]);
const LONG = Array.from({ length: 12 }, (_, i) => `[Verse ${i + 1}]\n{strum: G - D - x D}\n[G]Same words every [D]time we sing\n[Em]Same words every [C]time we sing\n`).join('\n');

test('pinch zooms the sheet, a tap lands on the letter, and another page is back to normal size', async ({ page }) => {
  await openWords(page, LONG);
  const box = page.locator('.pc-zoom'), size = await box.boundingBox();
  await expect(page.locator('.zoom-hint')).toBeVisible();     // the sheet says it zooms (v1.68.4)
  await pinch(page, 3, .3, .4);
  expect(await zoomed(page)).toBe(300);
  await expect(normal(page)).toBeVisible();
  await expect(page.locator('.zoom-hint')).toBeHidden();
  expect(await box.boundingBox()).toEqual(size);
  await expect(page.locator('.pc-sharp')).toBeVisible();   // drawn again, sharp
  await page.locator('.pc-zoom').click({ position: { x: size.width * .5, y: size.height * .5 } });
  await expectMarked(page);
  // the letter under the finger is the letter at the cursor: ask the sheet's own picture of itself
  const same = await page.evaluate(async () => {
    const { toChordPro, makeSheetPdf, originalKey } = await import('/js/chordpro.js'), { sheetSpot } = await import('/js/taptext.js');
    const t = document.querySelector('.pc-text'), z = document.querySelector('.pc-zoom').getBoundingClientRect(), c = document.querySelector('.pc-zoom canvas').getBoundingClientRect();
    const info = toChordPro(t.value), { map } = await makeSheetPdf(info.text, { size: 'fit', cols: 1 }, { orig: originalKey(info.text).key, to: null }, { name: info.name || 'Untitled', date: 'added 1 Jan 2026' });
    const x = z.left + z.width * .5, y = z.top + z.height * .5;
    return [t.selectionStart, sheetSpot(map, info.from, t.value, 0, (x - c.left) / c.width * map.W, (y - c.top) / c.height * map.H), c.width / z.width];
  });
  expect(same[0]).toBe(same[1]);
  expect(same[2]).toBeCloseTo(3, 1);
  // typing keeps the zoom
  await page.keyboard.type('z');
  await expect(page.locator('.pc-prev-head')).toContainText('making');
  await expect(page.locator('.pc-prev-head')).toHaveText(/Page 1 of [2-9]/);
  expect(await zoomed(page)).toBe(300);
  // the blue › is there while zoomed, and turns to page 2 at normal size
  await page.locator('.pc-prev-outer').getByRole('button', { name: 'Next page' }).click();
  await expect(page.locator('.pc-prev-head')).toContainText('Page 2');
  expect(await zoomed(page)).toBe(100);
  await expect(normal(page)).toBeHidden();
  expect((await page.locator('.pc-zoom canvas').boundingBox()).width).toBeCloseTo(size.width, 0);
  await pinch(page, 1.5);
  expect(await zoomed(page)).toBe(150);
  await normal(page).click();
  expect(await zoomed(page)).toBe(100);
});

test('a pinch or a drag never moves the cursor', async ({ page }) => {
  await openWords(page, REPEATS);
  await page.locator(WORDS).evaluate(t => { t.focus(); t.setSelectionRange(5, 5); });
  await pinch(page, 2);
  await page.locator('.pc-zoom').evaluate(el => {
    const r = el.getBoundingClientRect(), send = (type, x) => { const e = new Event(type, { bubbles: true, cancelable: true }); e.touches = x == null ? [] : [{ clientX: r.left + x, clientY: r.top + 100 }]; el.dispatchEvent(e); };
    send('touchstart', 100); send('touchmove', 60); send('touchend'); el.click();
  });
  expect((await cursor(page)).at).toBe(5);
});

test('the cursor stays marked, dimmed, when the keyboard is put away', async ({ page }) => {
  await openWords(page, REPEATS);
  await page.locator(WORDS).evaluate(t => { t.focus(); t.setSelectionRange(5, 5); t.blur(); });
  await expect(page.locator(LINE)).toBeVisible();
  await expect(page.locator(LINE)).toHaveClass(/dim/);
});

// More room for the sheet (v1.71.0, Muz): nothing sits above it but the page number.
for (const [name, size, least] of [['portrait', { width: 834, height: 1194 }, 420], ['landscape', { width: 1194, height: 834 }, 400]]) {
  test(`the sheet beside the words is big and all of the page is in view: iPad ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await openWords(page, LONG);
    const s = await page.locator('.pc-zoom').boundingBox(), w = await page.locator('.pc-prev-wrap').boundingBox();
    expect(s.width).toBeGreaterThan(least);   // 336 and 338 in v1.70.0
    expect(s.y - w.y).toBeLessThan(40);
    expect(s.y + s.height).toBeLessThanOrEqual(w.y + w.height);
    expect(s.x + s.width).toBeLessThanOrEqual(w.x + w.width);
    await expect(page.locator('.pc-prev-outer button:visible')).toHaveCount(2);   // the blue › and the ? (v1.72.0)
    await expect(page.locator('.pc-seg .lbl').first()).toHaveText('PDF text');
  });
}

test('there is only one cursor, it flashes, and a selection or an empty box gets the usual one', async ({ page }) => {
  await openWords(page, REPEATS);
  const look = () => page.evaluate(() => { const b = document.querySelector('.pc-cur-bar'), t = document.querySelector('.pc-text'); return [getComputedStyle(t).caretColor, getComputedStyle(b).animationName, b.offsetParent !== null]; });
  await page.locator(WORDS).evaluate(t => { t.focus(); t.setSelectionRange(5, 5); });
  await expect.poll(look).toEqual(['rgba(0, 0, 0, 0)', 'pc-blink', true]);
  await page.locator(WORDS).evaluate(t => t.setSelectionRange(2, 8));
  await expect.poll(look).toEqual(['rgb(245, 166, 35)', 'pc-blink', false]);
  await page.locator(WORDS).evaluate(t => t.setSelectionRange(5, 5));
  await expect.poll(look).toEqual(['rgba(0, 0, 0, 0)', 'pc-blink', true]);
  await page.locator(WORDS).evaluate(t => t.blur());
  await expect.poll(look).toEqual(['rgb(245, 166, 35)', 'none', true]);   // keyboard put away: a still, dim mark
  await page.locator(WORDS).fill('');
  await expect.poll(async () => (await look())[0]).toBe('rgb(245, 166, 35)');
});

// ---------- v1.87.0 (Muz): drawings, text, beats and the banner show on the sheet while its words are changed ----------
async function openSaved(page, text, { banner = '', allPages = false } = {}) {
  await openApp(page);
  await page.evaluate(async ([text, banner, allPages]) => {
    const { toChordPro, originalKey } = await import('/js/chordpro.js'), { addSongFromPdf, saveSong } = await import('/js/store.js'), { applyStandard } = await import('/js/standard.js'), { PDFDocument } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
    const d = await PDFDocument.create(); d.addPage([595, 842]);
    const { key } = originalKey(toChordPro(text).text), s = await addSongFromPdf('Made Up Song', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
    await applyStandard(s, { text: toChordPro(text, { name: 'Made Up Song' }).text, opts: { size: 'm', cols: 1 } }, {}, { orig: key, detected: key, to: null, set: true });
    const beat = { x: .6, y: .1, s: .011, c: '#e03a3a', box: false, sig: true, ts: [4, 4], grp: null, bars: [[{ d: 'h' }, { d: 'h' }]] };
    s.banner = { text: banner, color: '#f5a623', size: 'm', allPages, ...(banner ? { beats: [{ ...beat, id: 'b0', y: 0, c: '#111111' }] } : {}) };
    s.ann = {
      0: { strokes: [{ c: '#16a34a', w: .007, p: [.1, .3, .4, .32] }, { id: 'a', arrow: true, c: '#e03a3a', w: .007, p: [.8, .5, .6, .6] }], texts: [{ id: 't', x: .6, y: .4, t: 'Watch here', c: '#1f4fd8', s: .03, halo: true }], beats: [{ ...beat, id: 'b1' }] },
      1: { strokes: [], texts: [{ id: 't2', x: .1, y: .6, t: 'Slow down', c: '#1f4fd8', s: .042, halo: true }] },
    };
    await saveSong(s); window.S = s;
    (await import('/js/paste.js')).pasteChords(() => {}, s);
  }, [text, banner, allPages]);
  await expect(page.locator('.pc-prev-head')).toHaveText(/Page 1 of [2-9]/);
}
// Of the coloured parts of the page in Play (drawings, text, beats, banner), how many are missing from the sheet on show, and the other way round
const unlikePlay = (page, i, sel = '.pc-zoom canvas') => page.evaluate(async ([i, sel]) => {
  const { renderPage } = await import('/js/pdfrender.js'), W = 300, c = document.querySelector(sel), H = Math.round(W * c.height / c.width);
  const [a, b] = [c, await renderPage(S, i, c.width)].map(q => { const k = document.createElement('canvas'); k.width = W; k.height = H; const x = k.getContext('2d'); x.drawImage(q, 0, 0, W, H); return x.getImageData(0, 0, W, H).data; });
  const gone = (from, to) => {
    let n = 0, all = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const k = (y * W + x) * 4, p = [from[k], from[k + 1], from[k + 2]];
      if (Math.max(...p) - Math.min(...p) < 110) continue;
      all++;
      let near = false;
      for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) { const q = k + (dy * W + dx) * 4; near ||= Math.abs(to[q] - p[0]) + Math.abs(to[q + 1] - p[1]) + Math.abs(to[q + 2] - p[2]) < 90; }
      if (!near) n++;
    }
    return [n, all];
  };
  const [lost, own] = gone(b, a), [extra] = gone(a, b);
  return [lost + extra, own];
}, [i, sel]);

for (const [name, opts] of [['no banner', {}], ['a banner on page 1', { banner: 'Count in 4' }], ['a tall banner on every page', { banner: 'Count in 4\nBand comes in at the second verse\nWatch the ending', allPages: true }]]) {
  test(`the sheet shows everything added to the song, where Play shows it: ${name}`, async ({ page }) => {
    await openSaved(page, LONG, opts);
    const same = async (i, sel) => { const [off, own] = await unlikePlay(page, i, sel); expect(own).toBeGreaterThan(80); expect(off).toBeLessThan(own / 20); };
    await same(0);
    await pinch(page, 2);                                   // and on the sharp picture of a zoomed sheet
    await expect(page.locator('.pc-sharp')).toBeVisible();
    await same(0, '.pc-sharp');
    await normal(page).click();
    await page.locator('.pc-prev-outer').getByRole('button', { name: 'Next page' }).click();
    await same(1);
    // the whole page still fits beside the words
    const box = await page.locator('.pc-zoom').boundingBox(), room = await page.locator('.pc-prev-wrap').boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(room.y + room.height + 1);
  });
}

// Safari drew them small and upside down on the first sheet after the app opened
for (const where of ['Play', 'Edit standard']) test(`what was added is in its place on the very first sheet drawn: ${where}`, async ({ page }) => {
  await openSaved(page, LONG);
  const id = await page.evaluate(() => S.id);
  await page.reload();
  await expect.poll(() => page.evaluate(async ([id, where]) => {
    const { renderPage, previewPdf, loadPdfBytes } = await import('/js/pdfrender.js'), song = await (await import('/js/db.js')).db.get('songs', id);
    if (!song) return 'no song';
    window.first ||= where === 'Play' ? await renderPage(song, 0, 600) : (await previewPdf(await loadPdfBytes(id), 600, song))[0];
    // the red beat, near the top right
    const c = document.createElement('canvas'); c.width = first.width; c.height = first.height;
    const x = c.getContext('2d'); x.drawImage(first, 0, 0);
    const d = x.getImageData(c.width * .6 | 0, c.height * .1 | 0, c.width * .16 | 0, c.height * .04 | 0).data; let n = 0;
    for (let k = 0; k < d.length; k += 4) if (d[k] > 180 && d[k + 1] < 110) n++;
    return n > 50;
  }, [id, where])).toBe(true);
});

test('a tap finds the right letter under a banner, and saving keeps what was added', async ({ page }) => {
  await openSaved(page, LONG, { banner: 'Count in 4\nBand comes in at the second verse' });
  const before = await page.evaluate(() => JSON.stringify([S.ann, S.banner]));
  // where a word of the second verse is drawn, on the page itself and then under the banner
  const at = await page.evaluate(async () => {
    const { toChordPro, makeSheetPdf } = await import('/js/chordpro.js'), { sheetSpot } = await import('/js/taptext.js'), { composedSize, pageSize, readyBanner } = await import('/js/pdfrender.js');
    await readyBanner(S, 0);
    const t = document.querySelector('.pc-text').value, info = toChordPro(t, { name: 'Made Up Song' }), { map } = await makeSheetPdf(info.text, S.chordpro.opts, { orig: S.key.orig, to: null }, { name: S.name, date: S.chordpro.date });
    const p = pageSize(S, 0), all = composedSize(S, 0), x = p.w * .3;
    for (let y = p.h * .3; y < p.h; y += 2) { const s = sheetSpot(map, info.from, t, 0, x, y), up = sheetSpot(map, info.from, t, 0, x, y - 3), low = sheetSpot(map, info.from, t, 0, x, y + 3); if (s != null && s === up && s === low) return { s, fx: x / all.w, fy: (y + all.band) / all.h }; }
  });
  const b = await page.locator('.pc-zoom').boundingBox();
  await page.locator('.pc-zoom').click({ position: { x: b.width * at.fx, y: b.height * at.fy } });
  expect((await cursor(page)).at).toBe(at.s);
  await page.keyboard.type('new ');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('.pc-modal')).toHaveCount(0);
  expect(await page.evaluate(async () => { const s = (await (await import('/js/db.js')).db.get('songs', S.id)); return [JSON.stringify([s.ann, s.banner]), s.chordpro.text.includes('new ')]; })).toEqual([before, true]);
});

test('the beat editor shows everything added to the song too', async ({ page }) => {
  await openSaved(page, LONG, { banner: 'Count in 4' });
  await page.evaluate(async () => {
    document.querySelector('.modal-back').remove();
    const el = document.createElement('div'); el.style.cssText = 'position:fixed;inset:0;z-index:50;display:grid;background:#121316'; document.body.append(el);
    (await import('/js/editor.js')).openEditor(el, S, { onDone() {} });
  });
  await page.getByRole('button', { name: 'New beat' }).click();
  await expect(page.locator('.bt-page canvas')).toHaveAttribute('data-page', '1');
  await expect(async () => { const [off, own] = await unlikePlay(page, 0, '.bt-page canvas'); expect(own).toBeGreaterThan(80); expect(off).toBeLessThan(own / 20); }).toPass({ timeout: 5000 });
});

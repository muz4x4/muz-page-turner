import { test, expect, openApp } from './helpers.js';

// Beats, drawings, arrows and text boxes can go to another page (Muz, v1.84.0): with the button beside the bin, or
// by holding them on a blue page button. Nothing may be lost or doubled on the way.
const RING = { c: '#e03a3a', w: 0.0035, p: [] };
for (let a = 0; a <= 6.3; a += 0.3) RING.p.push(+(0.5 + 0.1 * Math.cos(a)).toFixed(5), +(0.3 + 0.07 * Math.sin(a)).toFixed(5));
const ARROW = { id: 'a', arrow: true, c: '#1f4fd8', w: 0.007, p: [0.3, 0.5, 0.6, 0.5] };
const TEXT = { id: 't', x: 0.3, y: 0.6, t: 'Riff', c: '#111111', s: 0.03, halo: true };
const BEAT = { id: 'b', x: 0.3, y: 0.7, s: 0.02, c: '#111111', box: false, sig: true, ts: [4, 4], grp: null, bars: [[{ d: 'q' }, { d: 'q' }, { d: 'h' }]] };
const KINDS = [['a drawing', 'strokes', RING, [0.6, 0.3], [0.5, 0.3]], ['an arrow', 'strokes', ARROW, [0.45, 0.5], [0.45, 0.5]], ['a text box', 'texts', TEXT, [0.32, 0.61], [0.32, 0.61]], ['a beat', 'beats', BEAT, [0.36, 0.715], [0.36, 0.715]]];
const EVERY = { strokes: [RING, ARROW], texts: [TEXT], beats: [BEAT] };

async function openEditor(page, { pages = [[595, 842], [595, 842], [595, 842]], ann = { 0: EVERY }, banner = null, start = 0 } = {}) {
  await page.addInitScript(() => localStorage.setItem('mpt.editorPrefs', JSON.stringify({ mode: 'draw', fitV2: 1, drawTool: 'select', fingerDraw: false })));
  await openApp(page);
  const id = await page.evaluate(async ({ pages, ann, banner, start }) => {
    const { PDFDocument } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
    const { addSongFromPdf, saveSong } = await import('/js/store.js');
    const d = await PDFDocument.create(); for (const p of pages) d.addPage(p).drawText('Made up', { x: 60, y: p[1] - 40 });
    const s = await addSongFromPdf('Made up', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
    s.ann = ann; if (banner) s.banner = banner;
    await saveSong(s);
    const el = document.createElement('div'); document.body.append(el);
    (await import('/js/editor.js')).openEditor(el, s, { page: start, onDone() {} });
    return s.id;
  }, { pages, ann, banner, start });
  await expect(page.locator('.ed .rail-page')).toHaveText(`Page ${start + 1} of ${pages.length}`);
  // Reading where the first page's printing starts can hold a Safari that has only just started up for more than half a
  // second. The banner and beats are drawn again right after it, so wait for that first.
  await page.evaluate(async ({ i, n }) => (await import('/js/pdfrender.js')).readyBanner(await (await import('/js/db.js')).db.get('songs', i), n), { i: id, n: start });
  // Opening draws the page again once the banner has been measured, later in Safari. Wait until it has been still for a moment.
  await page.evaluate(() => new Promise(done => {
    let t = setTimeout(end, 500);
    const seen = new MutationObserver(() => { clearTimeout(t); t = setTimeout(end, 500); });
    function end() { seen.disconnect(); done(); }
    seen.observe(document.querySelector('.ed .page-wrap'), { childList: true, subtree: true, attributes: true });
  }));
  return id;
}
const song = (page, id) => page.evaluate(async i => { const s = await (await import('/js/db.js')).db.get('songs', i); return { ann: s.ann, banner: s.banner }; }, id);
const list = (s, n, kind) => (s.ann[n] || {})[kind] || [];
// everything on every page, so a lost or doubled one shows
const count = s => ['strokes', 'texts', 'beats'].map(k => Object.values(s.ann).reduce((n, a) => n + (a[k] || []).length, 0)).join() + ' ' + ((s.banner || {}).beats || []).length;
const at = async (page, x, y) => { const r = await page.locator('.ed .page-area').boundingBox(); return [r.x + r.width * x, r.y + r.height * y]; };
const tap = async (page, x, y) => page.mouse.click(...await at(page, x, y));
const middle = async loc => { const r = await loc.boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
const undo = page => page.locator('.ed .rail-btn', { hasText: 'Undo' }).click();
const onPage = (page, n, of = 3) => expect(page.locator('.ed .rail-page')).toHaveText(`Page ${n} of ${of}`);
const to = (page, n) => page.getByRole('button', { name: `Move to page ${n}` });

for (const [what, kind, item, spot, hold] of KINDS) {
  test(`the button beside the bin sends ${what} to the next page and back, and Undo works`, async ({ page }) => {
    const id = await openEditor(page), key = item.id;
    await tap(page, ...spot);
    await expect(to(page, 2)).toBeVisible();
    await expect(to(page, 1)).toHaveCount(0);
    await to(page, 2).click();
    await onPage(page, 2);
    await expect.poll(async () => list(await song(page, id), 1, kind)).toEqual([item]);      // the same item, in the same place
    let s = await song(page, id);
    expect(list(s, 0, kind)).toEqual(EVERY[kind].filter(q => q !== item));
    expect(count(s)).toBe('2,1,1 0');
    await expect(to(page, 1)).toBeVisible(); await expect(to(page, 3)).toBeVisible();        // still selected
    await to(page, 3).click();
    await onPage(page, 3);
    await expect.poll(async () => list(await song(page, id), 2, kind).length).toBe(1);
    expect(count(await song(page, id))).toBe('2,1,1 0');
    await undo(page); await onPage(page, 2);
    await expect.poll(async () => list(await song(page, id), 1, kind)).toEqual([item]);
    await undo(page); await onPage(page, 1);
    await expect.poll(async () => list(await song(page, id), 0, kind)).toEqual(EVERY[kind]);
    s = await song(page, id);
    expect(count(s)).toBe('2,1,1 0'); expect(key === undefined || list(s, 0, kind).some(q => q.id === key)).toBe(true);
  });

  test(`holding ${what} on the blue page button turns the page with it, and one Undo puts it back`, async ({ page }) => {
    const id = await openEditor(page), next = page.locator('.ed-bigpg.right');
    await tap(page, ...spot);
    await page.mouse.move(...await at(page, ...hold)); await page.mouse.down();
    const b = await middle(next);
    await page.mouse.move(...b, { steps: 8 });
    await onPage(page, 1);                                       // not at once
    await onPage(page, 2);
    await page.waitForTimeout(900);
    await onPage(page, 2);                                       // and only one page at a time
    await page.mouse.move(...await at(page, 0.5, 0.45), { steps: 6 }); await page.mouse.up();
    await page.waitForTimeout(600);                              // saved a moment after letting go
    let s = await song(page, id);
    expect(count(s)).toBe('2,1,1 0');
    expect(list(s, 0, kind)).toEqual(EVERY[kind].filter(q => q !== item));
    const moved = list(s, 1, kind)[0];                           // dropped where the finger let go, from where it was held
    const x0 = item.p ? item.p[0] : item.x, y0 = item.p ? item.p[1] : item.y, x = moved.p ? moved.p[0] : moved.x, y = moved.p ? moved.p[1] : moved.y;
    expect(x - x0).toBeCloseTo(0.5 - hold[0], 1); expect(y - y0).toBeCloseTo(0.45 - hold[1], 1);
    expect({ ...moved, x: 0, y: 0, p: 0 }).toEqual({ ...item, x: 0, y: 0, p: 0 });
    await undo(page); await onPage(page, 1);
    await expect.poll(async () => list(await song(page, id), 0, kind)).toEqual(EVERY[kind]);
    expect(count(await song(page, id))).toBe('2,1,1 0');
  });
}

test('passing over a blue button does nothing, and an end of an arrow never leaves its page', async ({ page }) => {
  const id = await openEditor(page), next = page.locator('.ed-bigpg.right');
  await tap(page, 0.36, 0.715);
  await page.mouse.move(...await at(page, 0.36, 0.715)); await page.mouse.down();
  await page.mouse.move(...await middle(next), { steps: 4 });
  await expect(next).toHaveClass(/hold/);
  await page.waitForTimeout(150);
  await page.mouse.move(...await at(page, 0.5, 0.3), { steps: 4 });
  await expect(next).not.toHaveClass(/hold/);
  await page.waitForTimeout(700);
  await page.mouse.up(); await onPage(page, 1);
  await tap(page, 0.45, 0.9);                                  // lets go of the beat
  await tap(page, 0.45, 0.5);
  await page.mouse.move(...await at(page, 0.6, 0.5)); await page.mouse.down();
  await page.mouse.move(...await middle(next), { steps: 4 });
  await page.waitForTimeout(800); await page.mouse.up();
  await onPage(page, 1);
  await expect.poll(async () => list(await song(page, id), 0, 'strokes')[1].p[2]).toBeGreaterThan(0.85);
  expect(count(await song(page, id))).toBe('2,1,1 0');
});

test('a pedal press while something is being dragged takes it along', async ({ page }) => {
  const id = await openEditor(page);
  await tap(page, 0.32, 0.61);
  await page.mouse.move(...await at(page, 0.32, 0.61)); await page.mouse.down();
  await page.mouse.move(...await at(page, 0.5, 0.4), { steps: 4 });
  await page.keyboard.press('PageDown'); await onPage(page, 2);
  await page.mouse.up();
  await expect.poll(async () => list(await song(page, id), 1, 'texts').length).toBe(1);
  expect(count(await song(page, id))).toBe('2,1,1 0');
});

test('a beat goes from the banner to page 2, and from page 2 onto the banner', async ({ page }) => {
  const banner = { text: 'Count in 4', color: '#f5a623', size: 'm', allPages: false, beats: [{ ...BEAT, x: 0.5, y: 0 }] };
  const id = await openEditor(page, { ann: {}, banner });
  const beat = page.locator('.ed .beat');
  await page.mouse.click(...await middle(beat));
  await expect(page.locator('.mv-bar button')).toHaveText(['Copy']);      // on the banner it is on no page, so it can't go to another
  await page.mouse.move(...await middle(beat)); await page.mouse.down();
  await page.mouse.move(...await middle(page.locator('.ed-bigpg.right')), { steps: 6 }); await onPage(page, 2);
  await page.mouse.move(...await at(page, 0.5, 0.4), { steps: 4 }); await page.mouse.up();
  await expect.poll(async () => list(await song(page, id), 1, 'beats').length).toBe(1);
  expect(count(await song(page, id))).toBe('0,0,1 0');
  await page.mouse.move(...await middle(beat)); await page.mouse.down();
  await page.mouse.move(...await middle(page.locator('.ed-bigpg.left')), { steps: 6 }); await onPage(page, 1);
  await page.mouse.move(...await middle(page.locator('.ed .banner-cv')), { steps: 4 }); await page.mouse.up();
  await expect.poll(async () => count(await song(page, id))).toBe('0,0,0 1');
  await undo(page); await onPage(page, 2);
  await expect.poll(async () => count(await song(page, id))).toBe('0,0,1 0');
  await undo(page); await onPage(page, 1);
  await expect.poll(async () => count(await song(page, id))).toBe('0,0,0 1');
});

test('on a page of another shape a drawing is not stretched and stays on the page', async ({ page }) => {
  const id = await openEditor(page, { pages: [[595, 842], [842, 595]] });
  await tap(page, 0.6, 0.3); await to(page, 2).click(); await onPage(page, 2, 2);
  await expect.poll(async () => list(await song(page, id), 1, 'strokes').length).toBe(1);
  const p = list(await song(page, id), 1, 'strokes')[0].p, xs = p.filter((q, k) => !(k % 2)), ys = p.filter((q, k) => k % 2);
  const wide = (Math.max(...xs) - Math.min(...xs)) * 842, tall = (Math.max(...ys) - Math.min(...ys)) * 595;
  expect(wide / tall).toBeCloseTo(0.2 * 595 / (0.14 * 842), 1);
  expect(Math.min(...xs, ...ys)).toBeGreaterThan(0); expect(Math.max(...xs, ...ys)).toBeLessThan(1);
});

for (const [shape, size] of [['iPad', { width: 820, height: 1180 }], ['iPad sideways', { width: 1180, height: 820 }], ['iPhone', { width: 390, height: 844 }]])
  test(`the move buttons are easy to tap and cover neither the bin nor the page buttons: ${shape}`, async ({ page }) => {
    await page.setViewportSize(size);
    await openEditor(page, { ann: { 1: EVERY }, start: 1 });
    for (const [, , , spot] of KINDS) {
      await tap(page, ...spot);
      await expect(to(page, 1)).toBeVisible();
      await page.waitForTimeout(80);
      const bad = await page.evaluate(() => {
        const r = e => e.getBoundingClientRect(), bar = [...document.querySelectorAll('.mv-bar button')].map(r), stage = r(document.querySelector('.ed-stage'));
        const near = [...document.querySelectorAll('.pick-del, .del, .ed-bigpg')].filter(e => r(e).width).map(r);
        return bar.filter(b => b.height < 40 || b.left < stage.left || b.right > stage.right || b.top < stage.top || b.bottom > stage.bottom || near.some(n => b.left < n.right - 1 && b.right > n.left + 1 && b.top < n.bottom - 1 && b.bottom > n.top + 1)).length;
      });
      expect(bad).toBe(0);
      await tap(page, 0.5, 0.95);
      await expect(to(page, 1)).toBeHidden();
    }
  });

import { test, expect, openApp } from './helpers.js';

// Compare in Edit Song (v1.90.0, Muz): nothing just added or moved is lost, both sheets show their own graphics, and
// coming back lands on the same page, at the same zoom, with Undo still working.
const ARROW = { id: 'a', arrow: true, c: '#e03a3a', w: 0.007, p: [0.55, 0.5, 0.85, 0.5] };
const RIFF = { id: 't', x: 0.55, y: 0.6, t: 'Riff', c: '#e03a3a', s: 0.04, halo: true };
const BEAT = { id: 'b', x: 0.55, y: 0.7, s: 0.02, c: '#e03a3a', box: false, sig: true, ts: [4, 4], grp: null, bars: [[{ d: 'h' }, { d: 'h' }]] };
const MARK = { c: '#16a34a', w: 0.01, p: [0.1, 0.4, 0.4, 0.42] };

// std and orig: the graphics on the standard sheet and on the original
async function openSong(page, { std = {}, orig = {}, banner = '' } = {}) {
  await page.addInitScript(() => localStorage.setItem('mpt.editorPrefs', JSON.stringify({ mode: 'draw', fitV2: 1, drawTool: 'select', fingerDraw: false })));
  await openApp(page);
  const id = await page.evaluate(async ({ std, orig, banner }) => {
    const { PDFDocument } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js'), { addSongFromPdf, saveSong } = await import('/js/store.js'), { applyStandard } = await import('/js/standard.js');
    const d = await PDFDocument.create(); for (let k = 0; k < 2; k++) d.addPage([595, 842]).drawText('Made up original', { x: 60, y: 760 });
    const s = await addSongFromPdf('Made up', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
    s.ann = orig; if (banner) s.banner = { text: banner, color: '#f5a623', size: 'm', allPages: false };
    await saveSong(s);
    await applyStandard(s, { text: '{title: Made up}\n' + Array.from({ length: 32 }, (_, i) => `[G]Made up line [D]number ${i}`).join('\n'), opts: { size: 'm', cols: 1 } }, std, { orig: { tonic: 7, minor: false }, set: true });
    return s.id;
  }, { std, orig, banner });
  await openApp(page);
  await page.locator('.song-row', { hasText: 'Made up' }).locator('.edit-song-btn').click();
  await expect(page.locator('.ed .rail-page')).toHaveText('Page 1 of 2');
  await page.waitForTimeout(600);
  return id;
}
const saved = (page, id) => page.evaluate(async i => { const s = await (await import('/js/db.js')).db.get('songs', i); return { ann: s.ann, orig: s.std.orig.ann }; }, id);
const compare = async page => { await page.locator('.ed').getByRole('button', { name: 'Compare with the original' }).click(); await expect(page.locator('.ck-col canvas')).toHaveCount(2); };
const cancel = async page => { await page.locator('.ck-overlay').getByRole('button', { name: 'Cancel' }).click(); await expect(page.locator('.ed .rail-page')).toBeVisible(); await page.waitForTimeout(500); };
const at = async (page, x, y) => { const r = await page.locator('.ed .page-area').boundingBox(); return [r.x + r.width * x, r.y + r.height * y]; };
const drag = async (page, from, to) => { const a = await at(page, ...from), b = await at(page, ...to); await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps: 3 }); await page.mouse.move(...b, { steps: 3 }); await page.mouse.up(); };
// how much red and green ink a sheet in Compare has, and how far down it starts (as a part of its height)
const ink = (page, col) => page.locator('.ck-col canvas').nth(col).evaluate(c => {
  const x = c.getContext('2d'), d = x.getImageData(0, 0, c.width, c.height).data, out = { red: 0, green: 0, amber: 0, top: 1 };
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
    if (r > 190 && g < 90 && b < 90) { out.red++; out.top = Math.min(out.top, Math.floor(i / 4 / c.width) / c.height); }
    else if (g > 130 && r < 60 && b < 110) out.green++;
    else if (r > 235 && Math.abs(g - 166) < 8 && b < 60) out.amber++;
  }
  return out;
});

test('Compare straight after moving things keeps them, and comes back to the same page and zoom with Undo', async ({ page }) => {
  const id = await openSong(page, { std: { 1: { strokes: [ARROW], texts: [RIFF], beats: [BEAT] } } });
  await page.locator('.ed .ed-bigpg.right').click();
  await expect(page.locator('.ed .rail-page')).toHaveText('Page 2 of 2');
  await page.mouse.click(...await at(page, 0.65, 0.5));
  await drag(page, [0.65, 0.5], [0.55, 0.3]);
  // zoomed in a little, then Compare at once: before the change has had time to save by itself
  const r = await page.locator('.ed .ed-stage').boundingBox();
  await page.evaluate(([x, y]) => {
    Element.prototype.setPointerCapture = () => {};                // these fingers are pretended
    const el = document.querySelector('.ed .page-wrap'), send = (type, gap, on = true) => {
      for (const k of [0, 1]) el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 50 + k, pointerType: 'touch', isPrimary: !k, clientX: x + (k ? gap : -gap), clientY: y, buttons: on ? 1 : 0 }));
    };
    send('pointerdown', 60); send('pointermove', 80); send('pointermove', 100); send('pointerup', 100, false);
  }, [r.x + r.width / 2, r.y + r.height / 2]);
  const seen = () => page.locator('.ed .page-area').boundingBox();
  const before = await seen();
  expect(before.width).toBeGreaterThan(r.width * 1.1);
  await compare(page);
  const moved = (await saved(page, id)).ann[1].strokes[0].p;
  expect(moved).toEqual([0.45, 0.3, 0.75, 0.3].map(n => expect.closeTo(n, 1)));
  await expect(page.locator('.ck-pglbl')).toHaveText('Page 2 of 2');      // it opens on the page you were on
  await cancel(page);
  await expect(page.locator('.ed .rail-page')).toHaveText('Page 2 of 2');
  const after = await seen();
  for (const k of ['x', 'y', 'width', 'height']) expect(Math.abs(after[k] - before[k]), k).toBeLessThan(3);
  expect((await saved(page, id)).ann[1]).toEqual({ strokes: [{ ...ARROW, p: moved }], texts: [RIFF], beats: [BEAT] });
  await page.locator('.ed .rail-btn', { hasText: 'Undo' }).click();
  await expect.poll(async () => (await saved(page, id)).ann[1].strokes[0].p).toEqual(ARROW.p);
});

test('a text box still being typed in is kept by Compare', async ({ page }) => {
  const id = await openSong(page, { std: { 0: { strokes: [], texts: [RIFF] } } });
  await page.locator('.ed .rail-btn', { hasText: 'Text' }).first().click();
  const close = page.locator('.ed-panel').getByRole('button', { name: 'Close' });
  if (await close.isVisible()) await close.click();
  await page.mouse.click(...await at(page, 0.58, 0.62)); await page.waitForTimeout(400);
  if (!await page.locator('.ed .tbox.editing').count()) await page.mouse.click(...await at(page, 0.58, 0.62));
  await expect(page.locator('.ed .tbox.editing .tx')).toBeFocused();
  await page.keyboard.press('End'); await page.keyboard.type(' twice');
  await compare(page);
  expect((await saved(page, id)).ann[0].texts[0].t.trim()).toBe('Riff twice');
});

test('Compare shows each sheet with its own graphics, and the banner above them', async ({ page }) => {
  const id = await openSong(page, { std: { 0: { strokes: [ARROW], texts: [RIFF], beats: [BEAT] } }, orig: { 0: { strokes: [MARK], texts: [] } }, banner: 'Count in 4' });
  const before = await saved(page, id);
  await compare(page);
  const o = await ink(page, 0), s = await ink(page, 1);
  expect(o.green).toBeGreaterThan(300); expect(o.red).toBe(0);
  expect(s.red).toBeGreaterThan(400); expect(s.green).toBe(0);
  expect(o.amber).toBeGreaterThan(1000); expect(s.amber).toBeGreaterThan(1000);
  expect(s.top).toBeGreaterThan(0.45); expect(s.top).toBeLessThan(0.58);      // the arrow, halfway down the page, plus the banner's room
  await cancel(page);
  expect(await saved(page, id), 'looking changes nothing').toEqual(before);
});

test('the numbered highlights in Compare still sit on their lines below a banner', async ({ page }) => {
  await openSong(page, { banner: 'Count in 4\nThen the riff' });
  const box = await page.evaluate(async () => {
    const { state } = await import('/js/store.js'), { openBytes, drawPage } = await import('/js/pdfrender.js'), { db } = await import('/js/db.js');
    const s = state.songs.find(x => x.name === 'Made up'), doc = await openBytes((await db.get('pdfs', s.id)).data);
    const at = async song => { const r = await drawPage(doc, 1, 500, song), l = r.lines.find(q => /line number 9/.test(q.text.replace(/\s+/g, ' '))), k = r.canvas.width / 500, d = r.canvas.getContext('2d').getImageData(l.box.x * k | 0, l.box.y * k | 0, l.box.w * k | 0, l.box.h * k | 0).data;
      let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 90) dark++; return { y: l.box.y, dark }; };
    return [await at(null), await at(s)];
  });
  expect(box[1].y).toBeGreaterThan(box[0].y);
  expect(box[1].dark / box[0].dark).toBeCloseTo(1, 1);
});

test('opened from Play, Compare comes back to the page being edited, and Done goes back to the sheet', async ({ page }) => {
  const id = await openSong(page, { std: { 1: { strokes: [ARROW], texts: [] } } });
  await page.locator('.ed').getByRole('button', { name: 'Done' }).click();
  await page.locator('.song-row', { hasText: 'Made up' }).locator('.name-play, .name').first().click();
  await page.locator('.edit-song-btn:visible').last().click();
  const ed = page.locator('.play-edit .ed');
  await expect(ed.locator('.rail-page')).toHaveText('Page 1 of 2');
  await ed.locator('.ed-bigpg.right').click();
  await compare(page); await cancel(page);
  await expect(ed.locator('.rail-page')).toHaveText('Page 2 of 2');
  await ed.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.play-edit')).toHaveCount(0);
  expect((await saved(page, id)).ann[1].strokes).toEqual([ARROW]);
});

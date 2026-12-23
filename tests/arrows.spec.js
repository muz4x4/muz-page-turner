import { test, expect, openApp, restore, fixture, makeBackup } from './helpers.js';

// Coloured arrows in Edit Song (Muz, v1.79.0): draw one, then move all of it or just the tail or head.
const box = { id: 't', x: 0.1, y: 0.8, t: 'Riff', c: '#111111', s: 0.03, halo: true };
async function openEditor(page, { strokes = [], fingerDraw = false } = {}) {
  await page.addInitScript(f => localStorage.setItem('mpt.editorPrefs', JSON.stringify({ mode: 'draw', drawTool: 'arrow', fingerDraw: f, fitV2: 1 })), fingerDraw);
  await openApp(page);
  const id = await page.evaluate(async ([strokes, box]) => {
    const { PDFDocument } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
    const { addSongFromPdf, saveSong } = await import('/js/store.js');
    const d = await PDFDocument.create(); d.addPage([595, 842]); d.addPage([595, 842]);
    const s = await addSongFromPdf('Made up', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
    s.ann = { 0: { strokes, texts: [box] } };
    await saveSong(s);
    const el = document.createElement('div'); document.body.append(el);
    (await import('/js/editor.js')).openEditor(el, s, { onDone() {} });
    return s.id;
  }, [strokes, box]);
  await expect(page.locator('.ed .tbox')).toBeVisible();
  return id;
}
const at = async (page, x, y) => { const r = await page.locator('.ed .page-area').boundingBox(); return [r.x + r.width * x, r.y + r.height * y]; };
async function drag(page, from, to) {
  const a = await at(page, ...from), b = await at(page, ...to);
  await page.mouse.move(...a); await page.mouse.down();
  await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps: 4 }); await page.mouse.move(...b, { steps: 4 });
  await page.mouse.up();
}
const tap = async (page, x, y) => page.mouse.click(...await at(page, x, y));
// what is really stored on the device
const saved = (page, id) => page.evaluate(async i => {
  const s = await (await import('/js/db.js')).db.get('songs', i);
  return s.ann[0].strokes.map(k => ({ arrow: !!k.arrow, c: k.c, w: k.w, p: k.p.map(n => Math.round(n * 100) / 100) }));
}, id);
const points = async (page, id) => (await saved(page, id)).map(s => s.p);
const ends = page => page.locator('.ed .arrow-layer');
const near = p => p.map(n => expect.closeTo(n, 1));
const ARROW = { id: 'a1', arrow: true, c: '#e03a3a', w: 0.0035, p: [0.3, 0.6, 0.7, 0.4] };

for (const [shape, size] of [['iPad', { width: 820, height: 1180 }], ['iPad sideways', { width: 1180, height: 820 }], ['iPhone', { width: 390, height: 844 }]])
  test(`an arrow is drawn, then its head, its tail and all of it can be moved: ${shape}`, async ({ page }) => {
    await page.setViewportSize(size);
    const id = await openEditor(page);
    await drag(page, [0.3, 0.6], [0.7, 0.4]);
    await expect(ends(page)).toBeVisible();
    await expect.poll(() => points(page, id)).toEqual([near([0.3, 0.6, 0.7, 0.4])]);
    await drag(page, [0.7, 0.4], [0.6, 0.2]);          // the head only
    await expect.poll(() => points(page, id)).toEqual([near([0.3, 0.6, 0.6, 0.2])]);
    await drag(page, [0.3, 0.6], [0.2, 0.5]);          // the tail only
    await expect.poll(() => points(page, id)).toEqual([near([0.2, 0.5, 0.6, 0.2])]);
    await drag(page, [0.4, 0.35], [0.5, 0.55]);        // the middle: all of it, same shape
    await expect.poll(() => points(page, id)).toEqual([near([0.3, 0.7, 0.7, 0.4])]);
    await page.locator('.ed .rail-btn', { hasText: 'Undo' }).click();
    await expect.poll(() => points(page, id)).toEqual([near([0.2, 0.5, 0.6, 0.2])]);
  });

test('a tap chooses a saved arrow, and its colour, width and bin work on it', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  const id = await openEditor(page, { strokes: [ARROW] });
  await expect(ends(page)).toBeHidden();
  await tap(page, 0.5, 0.5);
  await expect(ends(page)).toBeVisible();
  await page.locator('.ed .rail-opts').getByRole('button', { name: 'Colour #16a34a' }).click();
  await page.locator('.ed .rail-opts').getByRole('button', { name: 'Thick line' }).click();
  await expect.poll(() => saved(page, id)).toEqual([{ arrow: true, c: '#16a34a', w: 0.007, p: ARROW.p }]);
  await tap(page, 0.1, 0.1);
  await expect(ends(page)).toBeHidden();
  expect(await points(page, id), 'a tap on empty page adds nothing').toHaveLength(1);
  await tap(page, 0.5, 0.5);
  await page.getByRole('button', { name: 'Delete arrow' }).click();
  await expect.poll(() => saved(page, id)).toEqual([]);
  await page.locator('.ed .rail-btn', { hasText: 'Undo' }).click();
  await expect.poll(() => points(page, id)).toEqual([ARROW.p]);
});

test('a finger moves a chosen arrow even with Finger draw off, and never draws one', async ({ page }) => {
  const id = await openEditor(page, { strokes: [ARROW] });
  const finger = async (type, x, y) => {
    const [clientX, clientY] = await at(page, x, y);
    await page.evaluate(([type, clientX, clientY]) => {
      const stage = document.querySelector('.ed-stage');
      stage.setPointerCapture = () => {};
      stage.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', clientX, clientY, bubbles: true, cancelable: true }));
    }, [type, clientX, clientY]);
  };
  const swipe = async (a, b) => { await finger('pointerdown', ...a); await finger('pointermove', ...b); await finger('pointerup', ...b); };
  await swipe([0.2, 0.2], [0.5, 0.2]);
  await swipe([0.5, 0.5], [0.5, 0.5]);
  await expect(ends(page)).toBeVisible();
  await swipe([0.7, 0.4], [0.8, 0.3]);
  await expect.poll(() => points(page, id)).toEqual([near([0.3, 0.6, 0.8, 0.3])]);
  // interrupted by the iPad part way: back where it was
  await finger('pointerdown', 0.8, 0.3); await finger('pointermove', 0.4, 0.1); await finger('pointercancel', 0.4, 0.1);
  await page.waitForTimeout(500);
  expect(await points(page, id)).toEqual([near([0.3, 0.6, 0.8, 0.3])]);
});

test('an arrow stops at the edge without changing shape, and the eraser removes it from anywhere along it', async ({ page }) => {
  const id = await openEditor(page, { strokes: [ARROW] });
  await tap(page, 0.5, 0.5);
  await drag(page, [0.5, 0.5], [0.98, 0.5]);
  await expect.poll(() => points(page, id)).toEqual([near([0.6, 0.6, 1, 0.4])]);
  await page.locator('.ed').getByRole('button', { name: 'Erase', exact: true }).click();
  await expect(ends(page)).toBeHidden();
  await page.locator('.ed .ed-panel').getByRole('button', { name: 'Close' }).click();
  await drag(page, [0.8, 0.45], [0.8, 0.55]);
  await expect.poll(() => saved(page, id)).toEqual([]);
});

test('the arrow looks the same on the sheet in Play and in the PDF with notes', async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(async arrow => {
    const { PDFDocument } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
    const { addSongFromPdf } = await import('/js/store.js');
    const { renderPage, openBytes, drawPage } = await import('/js/pdfrender.js');
    const { exportAnnotatedPdf } = await import('/js/export.js');
    const d = await PDFDocument.create(); d.addPage([600, 800]);
    const s = await addSongFromPdf('Made up', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
    s.ann = { 0: { strokes: [arrow], texts: [] } };
    const look = c => {
      const g = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const red = (x, y) => { const k = (Math.round(y * c.height) * c.width + Math.round(x * c.width)) * 4; return g[k] > 200 && g[k + 1] < 90; };
      let tall = 0; for (let y = 0; y < c.height; y++) if (red(0.68, y / c.height)) tall++;      // through the head
      let thin = 0; for (let y = 0; y < c.height; y++) if (red(0.4, y / c.height)) thin++;       // through the line
      return { tip: red(0.695, 0.5), tail: red(0.301, 0.5), past: red(0.71, 0.5), head: tall / c.height * 800, line: thin / c.height * 800 };
    };
    const doc = await openBytes((await exportAnnotatedPdf(s)).slice().buffer);
    return { play: look(await renderPage(s, 0, 1200)), pdf: look((await drawPage(doc, 1, 1200)).canvas) };
  }, { ...ARROW, p: [0.3, 0.5, 0.7, 0.5] });
  for (const v of [r.play, r.pdf]) {
    expect(v).toMatchObject({ tip: true, tail: true, past: false });
    expect(v.head).toBeGreaterThan(v.line * 3);
  }
  expect(Math.abs(r.play.head - r.pdf.head)).toBeLessThan(1.5);
});

test('a backup with an arrow comes back the same', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.79.json'));
  const strokes = d => d.songs.find(s => s.id === 'song1').ann[0].strokes;
  expect(strokes(await makeBackup(page))).toEqual(strokes(JSON.parse(fixture('backup-v1.79.json'))));
});

import { test, expect, openApp } from './helpers.js';

// Select a drawing, then move or delete it (Muz, v1.79.0). Drawings made before then have no id and must work too.
const ring = (cx, cy, r) => { const p = []; for (let a = 0; a <= 6.3; a += 0.3) p.push(+(cx + r * Math.cos(a)).toFixed(5), +(cy + r * Math.sin(a)).toFixed(5)); return p; };
const RING = { c: '#e03a3a', w: 0.0035, p: ring(0.4, 0.4, 0.1) }, LINE = { c: '#1f4fd8', w: 0.007, p: [0.2, 0.7, 0.35, 0.7, 0.5, 0.7] };
async function openEditor(page, { drawTool = 'select', fingerDraw = false, strokes = [RING, LINE] } = {}) {
  await page.addInitScript(p => localStorage.setItem('mpt.editorPrefs', JSON.stringify({ mode: 'draw', fitV2: 1, ...p })), { drawTool, fingerDraw });
  await openApp(page);
  const id = await page.evaluate(async strokes => {
    const { PDFDocument } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
    const { addSongFromPdf, saveSong } = await import('/js/store.js');
    const d = await PDFDocument.create(); d.addPage([595, 842]); d.addPage([595, 842]);
    const s = await addSongFromPdf('Made up', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
    s.ann = { 0: { strokes, texts: [{ id: 't', x: 0.1, y: 0.85, t: 'Riff', c: '#111111', s: 0.03, halo: true }] } };
    await saveSong(s);
    const el = document.createElement('div'); document.body.append(el);
    (await import('/js/editor.js')).openEditor(el, s, { onDone() {} });
    return s.id;
  }, strokes);
  await expect(page.locator('.ed .tbox')).toBeVisible();
  return id;
}
const at = async (page, x, y) => { const r = await page.locator('.ed .page-area').boundingBox(); return [r.x + r.width * x, r.y + r.height * y]; };
async function drag(page, from, to) {
  const a = await at(page, ...from), b = await at(page, ...to);
  await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move(...b, { steps: 6 }); await page.mouse.up();
}
const tap = async (page, x, y) => page.mouse.click(...await at(page, x, y));
const saved = (page, id) => page.evaluate(async i => (await (await import('/js/db.js')).db.get('songs', i)).ann[0].strokes, id);
// how far each drawing has moved, and that its shape is the same
const shift = async (page, id, was, k) => { const p = (await saved(page, id))[k].p; const dx = p[0] - was.p[0], dy = p[1] - was.p[1];
  expect(p).toHaveLength(was.p.length); p.forEach((n, i) => expect(Math.abs(n - was.p[i] - (i % 2 ? dy : dx))).toBeLessThan(0.0001));
  return [Math.round(dx * 100) / 100, Math.round(dy * 100) / 100]; };
const pickedBox = page => page.locator('.ed .pick-box');
const undo = page => page.locator('.ed .rail-btn', { hasText: 'Undo' }).click();

for (const [shape, size] of [['iPad', { width: 820, height: 1180 }], ['iPad sideways', { width: 1180, height: 820 }], ['iPhone', { width: 390, height: 844 }]])
  test(`a drawing is selected with a tap, moved, deleted and brought back: ${shape}`, async ({ page }) => {
    await page.setViewportSize(size);
    const id = await openEditor(page);
    await tap(page, 0.5, 0.4);                     // on the ring's edge
    await expect(pickedBox(page)).toBeVisible();
    await drag(page, [0.4, 0.4], [0.6, 0.3]);      // held by its empty middle
    await expect.poll(() => shift(page, id, RING, 0)).toEqual([0.2, -0.1]);
    expect(await shift(page, id, LINE, 1), 'the other drawing stays').toEqual([0, 0]);
    await undo(page);
    await expect.poll(() => shift(page, id, RING, 0)).toEqual([0, 0]);
    await tap(page, 0.35, 0.7);
    await page.getByRole('button', { name: 'Delete drawing' }).click();
    await expect.poll(async () => (await saved(page, id)).length).toBe(1);
    await expect(pickedBox(page)).toBeHidden();
    await undo(page);
    await expect.poll(async () => (await saved(page, id)).length).toBe(2);
  });

test('a drawing stops at the edge of the page and keeps its shape', async ({ page }) => {
  const id = await openEditor(page);
  await tap(page, 0.5, 0.4);
  await drag(page, [0.4, 0.4], [0.98, 0.4]);
  await expect.poll(() => shift(page, id, RING, 0)).toEqual([0.5, 0]);
});

test('Select never draws, a tap on nothing lets go, and colour and width change the selected one', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  const id = await openEditor(page, { fingerDraw: true });
  await drag(page, [0.7, 0.2], [0.8, 0.3]);
  await tap(page, 0.35, 0.7);
  await expect(pickedBox(page)).toBeVisible();
  await page.locator('.ed .rail-opts').getByRole('button', { name: 'Colour #16a34a' }).click();
  await page.locator('.ed .rail-opts').getByRole('button', { name: 'Thin line' }).click();
  await expect.poll(async () => (await saved(page, id)).map(s => [s.c, s.w])).toEqual([[RING.c, RING.w], ['#16a34a', 0.0035]]);
  await tap(page, 0.8, 0.2);
  await expect(pickedBox(page)).toBeHidden();
  expect(await saved(page, id)).toHaveLength(2);
});

test('with Pen chosen, drawing over a selected drawing still draws', async ({ page }) => {
  const id = await openEditor(page, { drawTool: 'pen' });
  // a finger tap selects while Finger draw is off
  const [clientX, clientY] = await at(page, 0.5, 0.4);
  await page.evaluate(([clientX, clientY]) => {
    const stage = document.querySelector('.ed-stage'), real = stage.setPointerCapture;
    stage.setPointerCapture = () => {};
    for (const type of ['pointerdown', 'pointerup']) stage.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', clientX, clientY, bubbles: true, cancelable: true }));
    stage.setPointerCapture = real;
  }, [clientX, clientY]);
  await expect(pickedBox(page)).toBeVisible();
  await drag(page, [0.4, 0.4], [0.45, 0.45]);      // the mouse draws, like the Pencil
  await expect(pickedBox(page)).toBeHidden();
  await expect.poll(async () => (await saved(page, id)).length).toBe(3);
  expect(await shift(page, id, RING, 0)).toEqual([0, 0]);
});

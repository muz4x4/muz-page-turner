import { test, expect, openApp } from './helpers.js';

// The Text tool's “Clear all text on this page” (Muz, v1.78.0): text boxes only, drawings stay.
const box = (id, y, t) => ({ id, x: 0.3, y, t, c: '#d32f2f', s: 0.03, halo: true });
const line = { c: '#d32f2f', w: 0.004, p: [0.2, 0.7, 0.6, 0.7] };
async function openEditor(page) {
  await openApp(page);
  const id = await page.evaluate(async ann => {
    const { PDFDocument } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
    const { addSongFromPdf, saveSong } = await import('/js/store.js');
    const d = await PDFDocument.create(); d.addPage([595, 842]); d.addPage([595, 842]);
    const s = await addSongFromPdf('Made up', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
    s.banner = { text: 'Capo 2', color: '#f5a623', size: 'm', allPages: false };
    s.ann = ann;
    await saveSong(s);
    const el = document.createElement('div'); document.body.append(el);
    (await import('/js/editor.js')).openEditor(el, s, { onDone() {} });
    return s.id;
  }, { 0: { strokes: [line], texts: [box('a', 0.4, 'Riff'), box('b', 0.5, 'Stop')] }, 1: { strokes: [], texts: [box('c', 0.4, 'Page two')] } });
  await expect(page.locator('.ed .tbox')).toHaveCount(2);
  await page.locator('.ed').getByRole('button', { name: 'Text', exact: true }).click();
  return id;
}
// what is really stored on the device
const saved = (page, id) => page.evaluate(async i => {
  const s = await (await import('/js/db.js')).db.get('songs', i), n = k => { const a = s.ann[k] || { strokes: [], texts: [] }; return [a.strokes.length, a.texts.length]; };
  return { one: n(0), two: n(1), banner: s.banner.text };
}, id);
const clear = page => page.locator('.ed').getByRole('button', { name: 'Clear all text on this page' });
const confirm = page => page.getByRole('button', { name: 'Clear text', exact: true });

for (const [shape, size] of [['iPad', { width: 820, height: 1180 }], ['iPad sideways', { width: 1180, height: 820 }], ['iPhone', { width: 390, height: 844 }]])
  test(`Text can clear all the text on a page, drawings stay, and Undo brings it all back: ${shape}`, async ({ page }) => {
    await page.setViewportSize(size);
    const id = await openEditor(page);
    await clear(page).click();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.locator('.ed .tbox')).toHaveCount(2);
    await clear(page).click();
    await confirm(page).click();
    await expect(page.locator('.ed .tbox')).toHaveCount(0);
    await expect.poll(() => saved(page, id)).toEqual({ one: [1, 0], two: [0, 1], banner: 'Capo 2' });
    await page.locator('.ed .rail-btn', { hasText: 'Undo' }).click();
    await expect(page.locator('.ed .tbox')).toHaveCount(2);
    await expect.poll(() => saved(page, id)).toEqual({ one: [1, 2], two: [0, 1], banner: 'Capo 2' });
  });

test('clearing while still typing in a new box works on the first tap', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });   // sideways, the tool options stay open while typing
  const id = await openEditor(page);
  const at = await page.locator('.ed .page-area').boundingBox();
  await page.mouse.click(at.x + at.width * 0.5, at.y + at.height * 0.6);
  await expect(page.locator('.ed .tbox.editing')).toHaveCount(1);
  await clear(page).click();
  await confirm(page).click();
  await expect(page.locator('.ed .tbox')).toHaveCount(0);
  await expect(page.locator('.ed').getByRole('button', { name: 'Delete selected text' })).toHaveCount(0);
  await expect.poll(() => saved(page, id)).toEqual({ one: [1, 0], two: [0, 1], banner: 'Capo 2' });
});

test('with no text on the page it says so, and Draw still clears both', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  const id = await openEditor(page);
  await clear(page).click();
  await confirm(page).click();
  await expect(page.locator('.ed .tbox')).toHaveCount(0);
  await clear(page).click();
  await expect(page.getByText('No text on this page')).toBeVisible();
  await page.locator('.ed .rail-btn', { hasText: 'Undo' }).click();
  await page.locator('.ed').getByRole('button', { name: 'Draw', exact: true }).click();
  await page.locator('.ed').getByRole('button', { name: 'Clear this page' }).click();
  await page.getByRole('button', { name: 'Clear page', exact: true }).click();
  await expect.poll(() => saved(page, id)).toEqual({ one: [0, 0], two: [0, 1], banner: 'Capo 2' });
});

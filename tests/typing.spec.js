import { test, expect, openApp } from './helpers.js';

// Edit Song: while the cursor is in the banner or a text box, the arrow keys move it (Muz, v1.80.4).
// As soon as typing ends, the same keys are the pedal again and turn the page.
const press = async (page, key) => { await page.keyboard.press(key); await page.waitForTimeout(150); };   // presses closer than 120 ms are ignored
const pageNo = page => page.locator('.ed .rail-page');
const tapSheet = async (page, x, y) => { const r = await page.locator('.ed .ed-stage').boundingBox(); await page.touchscreen.tap(r.x + r.width * x, r.y + r.height * y); };

async function openSong(page, size) {
  await page.setViewportSize(size);
  await page.addInitScript(() => localStorage.setItem('mpt.editorPrefs', JSON.stringify({ mode: 'draw', fitV2: 1 })));
  await openApp(page);
  await page.evaluate(async () => {
    const { PDFDocument } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
    const { addSongFromPdf } = await import('/js/store.js');
    const d = await PDFDocument.create(); d.addPage([595, 842]); d.addPage([595, 842]);
    const s = await addSongFromPdf('Made up', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
    const el = document.createElement('div'); document.body.append(el);
    (await import('/js/editor.js')).openEditor(el, s, { onDone() {} });
  });
  await expect(pageNo(page)).toHaveText('Page 1 of 2');
}
const openBanner = async page => { if (!await page.locator('.ed .banner-text').isVisible()) await tool(page, 'Banner'); };   // sideways it may be open already
const tool = (page, name) => page.locator('.ed .rail-btn', { hasText: name }).first().click();

// The words typed are "one two" on the first line and "six" on the second. The letters typed after each move show where the cursor is.
async function moveAbout(page) {
  for (let i = 0; i < 3; i++) await press(page, 'ArrowLeft');
  await page.keyboard.type('L');
  await press(page, 'ArrowRight');
  await page.keyboard.type('R');
  await press(page, 'ArrowUp');
  await page.keyboard.type('U');
  await press(page, 'ArrowDown');
  await page.keyboard.type('D');
  await expect(pageNo(page)).toHaveText('Page 1 of 2');
}
function check(text) {
  expect(text.replace(/[LRUD]/g, '')).toBe('one two\nsix');
  const [top, low] = text.split('\n');
  expect(low).toMatch(/^LsR/);     // left three, then right one
  expect(top).toMatch(/U/);
  expect(low).toMatch(/D/);
}

for (const [shape, size] of [['iPad', { width: 820, height: 1180 }], ['iPad sideways', { width: 1180, height: 820 }], ['iPhone', { width: 390, height: 844 }]]) {
  test(`the arrows move the cursor in the banner, and a tap on the page gives them back to the pedal: ${shape}`, async ({ page }) => {
    await openSong(page, size);
    await openBanner(page);
    const box = page.locator('.ed .banner-text');
    await box.fill('');
    await box.click();
    await page.keyboard.type('one two'); await page.keyboard.press('Enter'); await page.keyboard.type('six');
    await moveAbout(page);
    check(await box.inputValue());
    await tapSheet(page, 0.5, 0.75);
    await expect(box).not.toBeFocused();
    await press(page, 'ArrowRight');
    await expect(pageNo(page)).toHaveText('Page 2 of 2');
    await press(page, 'ArrowLeft');
    await expect(pageNo(page)).toHaveText('Page 1 of 2');
  });

  test(`the arrows move the cursor in a text box, and a tap on the page gives them back to the pedal: ${shape}`, async ({ page }) => {
    await openSong(page, size);
    await tool(page, 'Text');
    if (await page.locator('.ed-panel').isVisible()) await page.locator('.ed-panel').getByRole('button', { name: 'Close' }).click();
    await tapSheet(page, 0.3, 0.6);
    const box = page.locator('.ed .tbox.editing .tx');
    await expect(box).toBeFocused();
    await page.keyboard.type('one two'); await page.keyboard.press('Enter'); await page.keyboard.type('six');
    await moveAbout(page);
    check((await box.evaluate(t => t.innerText)).replace(/\n$/, ''));
    await tapSheet(page, 0.5, 0.85);
    await expect(page.locator('.ed .tbox.editing')).toHaveCount(0);
    await press(page, 'ArrowRight');
    await expect(pageNo(page)).toHaveText('Page 2 of 2');
  });
}

test('choosing another tool ends typing in a text box, so the pedal turns the page', async ({ page }) => {
  await openSong(page, { width: 1180, height: 820 });
  await tool(page, 'Text');
  await tapSheet(page, 0.3, 0.6);
  await expect(page.locator('.ed .tbox.editing .tx')).toBeFocused();
  await page.keyboard.type('Riff');
  await tool(page, 'Draw');
  await expect(page.locator('.ed .tbox.editing')).toHaveCount(0);
  await expect(page.locator('.ed .tbox', { hasText: 'Riff' })).toHaveCount(1);
  await press(page, 'ArrowRight');
  await expect(pageNo(page)).toHaveText('Page 2 of 2');
});

test('Page Down is never a cursor key here: it turns the page even while typing in the banner', async ({ page }) => {
  await openSong(page, { width: 820, height: 1180 });
  await openBanner(page);
  await page.locator('.ed .banner-text').click();
  await press(page, 'PageDown');
  await expect(pageNo(page)).toHaveText('Page 2 of 2');
  await press(page, 'PageUp');
  await expect(pageNo(page)).toHaveText('Page 1 of 2');
});

test('the cursor stays in a text box when the space for the page changes, as when a keyboard connects', async ({ page }) => {
  await openSong(page, { width: 820, height: 1180 });
  await tool(page, 'Text');
  await page.locator('.ed-panel').getByRole('button', { name: 'Close' }).click();
  await tapSheet(page, 0.3, 0.6);
  const box = page.locator('.ed .tbox.editing .tx');
  await expect(box).toBeFocused();
  await page.keyboard.type('one');
  const wide = await page.locator('.ed .page-area').boundingBox();
  await page.setViewportSize({ width: 700, height: 1000 });
  await expect.poll(async () => (await page.locator('.ed .page-area').boundingBox()).width).toBeLessThan(wide.width);
  await expect(box).toBeFocused();
  await press(page, 'ArrowLeft');
  await page.keyboard.type('X');
  await expect(box).toHaveText('onXe');
  await expect(pageNo(page)).toHaveText('Page 1 of 2');
});

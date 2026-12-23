import { test, expect, openApp, restore, fixture } from './helpers.js';

// One zoom rule on every sheet screen (v1.72.0, Muz): the same pop-up, a ? with the other options, and Normal size.
const SAYS = 'Pinch to zoom · drag to move';
const screens = {
  'Play': { host: '.play', open: async page => page.evaluate(async () => { (await import('/js/play.js')).startPlay(['song1', 'song2'], { title: 'Example Set' }); }) },
  'Edit Song': { host: '.ed', open: async page => page.locator('.song-row .edit-song-btn').first().click() },
  'Compare': { host: '.ck-overlay', open: async page => page.evaluate(async () => {
    const { songById } = await import('/js/store.js'), { pasteChords } = await import('/js/paste.js');
    pasteChords(() => {}, null, { song: songById('song1'), text: '[Verse]\nG        D\nMade up words here', notes: [] }); }) },
  'The sheet': { host: '.pc-prev-outer', open: async page => { await page.evaluate(async () => { (await import('/js/paste.js')).pasteChords(() => {}); }); await page.locator('.pc-text').fill('Verse\n[G]Made up'); } },
  'Run Sheet': { host: '.rs-win', open: async page => page.evaluate(async () => { (await import('/js/runsheet.js')).openRunSheet(); }) },
};
for (const [title, { host, open }] of Object.entries(screens)) {
  test(`${title}: says how to zoom, then fades, and ? lists the options`, async ({ page }) => {
    await openApp(page);
    await restore(page, fixture('backup-v1.65.json'));
    await open(page);
    const hint = page.locator(host + ' .zoom-hint');
    await expect(hint).toBeVisible({ timeout: 10000 });
    await expect(hint).toHaveText(SAYS);
    await expect(hint).toBeHidden({ timeout: 8000 });
    await page.locator(host + ' .q-btn').click();
    await expect(hint).toBeVisible();
    await expect(page.locator('.q-modal h2')).toHaveText(title);
    await expect(page.locator('.q-modal')).toContainText('Normal size');
    expect(await page.locator('.q-modal li').count()).toBeGreaterThan(5);
    // on top of everything, so it can be read and closed
    await page.locator('.q-modal').getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('.q-modal')).toHaveCount(0);
  });
}

test('Play shows the pop-up by itself only the first 3 times, and the pedal closes the ? list', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.evaluate(() => localStorage.setItem('mpt.playHint', '3'));
  await screens.Play.open(page);
  await page.waitForTimeout(3200);
  await expect(page.locator('.play .zoom-hint')).toBeHidden();
  await page.locator('.play .q-btn').click();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.q-modal')).toHaveCount(0);
  await expect(page.locator('.play .pg')).toContainText('Page 2 of 2');
});

const wheel = (page, sel, by) => page.locator(sel).evaluate((el, by) => { const r = el.getBoundingClientRect(); el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: by, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })); }, by);
test('Edit Song: Normal size shows while zoomed and goes back to the size the page opened at', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await screens['Edit Song'].open(page);
  await page.waitForTimeout(400);
  const wrap = page.locator('.ed .page-wrap'), was = await wrap.boundingBox(), normal = page.locator('.ed .zoom-pill');
  await expect(normal).toBeHidden();
  await wheel(page, '.ed-stage', -200);
  await expect(normal).toBeVisible();
  expect((await wrap.boundingBox()).width).toBeGreaterThan(was.width * 1.5);
  await normal.click();
  await expect(normal).toBeHidden();
  expect((await wrap.boundingBox()).width).toBeCloseTo(was.width, 0);
});

test('Run Sheet: no − and + buttons, a pinch zooms it, and Normal size goes back', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await screens['Run Sheet'].open(page);
  await expect(page.locator('.rs-page canvas').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Zoom (in|out)/ })).toHaveCount(0);
  const width = async () => (await page.locator('.rs-page').first().boundingBox()).width, was = await width(), normal = page.locator('.rs-win .zoom-pill');
  await expect(normal).toBeHidden();
  await page.locator('.rs-body').evaluate(el => {
    el.setPointerCapture = () => {};
    const r = el.getBoundingClientRect(), y = r.top + 100, send = (type, id, x) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: id, pointerType: 'touch', clientX: r.left + x, clientY: y }));
    send('pointerdown', 11, 100); send('pointerdown', 12, 200); send('pointermove', 12, 300); send('pointerup', 12, 300); send('pointerup', 11, 100);
  });
  expect(await width()).toBeCloseTo(was * 2, -1);
  await normal.click();
  expect(await width()).toBeCloseTo(was, 0);
  await expect(normal).toBeHidden();
});

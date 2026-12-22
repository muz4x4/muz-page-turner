import { test, expect, openApp, restore, fixture } from './helpers.js';

// The top bar, the big ‹ › buttons and the song list in Play (v1.70.0).
const back = page => page.getByRole('button', { name: 'Back (left pedal)' }), next = page => page.getByRole('button', { name: 'Next (right pedal)' });
const press = async (page, key = 'ArrowRight') => { await page.keyboard.press(key); await page.waitForTimeout(300); };
async function play(page, ids = ['song1', 'song2'], more = {}) {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.evaluate(async ([i, m]) => (await import('/js/play.js')).startPlay(i, { title: 'Example Set', ...m }), [ids, more]);
  await expect(page.locator('.play-stage > canvas')).toHaveCount(1);
  await page.waitForTimeout(300);
}

test('the blue ‹ › hide once the pedal is used, come back at a touch, and hide where there is no page', async ({ page }) => {
  await play(page);
  await expect(back(page)).toBeHidden();   // first page of the set
  await expect(next(page)).toBeVisible();
  await next(page).click();
  await expect(page.locator('.play')).toContainText('Example Song One');
  await expect(back(page)).toBeVisible();
  await expect(back(page)).toHaveCSS('opacity', '1');

  await press(page);   // the pedal
  await expect(page.locator('.play')).toContainText('Example Song Two');
  await expect(back(page)).toHaveCSS('opacity', '0');
  await page.locator('.play-stage').click({ position: { x: 100, y: 100 } });   // a tap still turns the page, and they are back
  await expect(back(page)).toHaveCSS('opacity', '1');
  await expect(page.locator('.play')).toContainText('Example Song One');
  await next(page).click();
  await expect(next(page)).toBeHidden();   // last page of the set
  await expect(page.locator('.play-bar')).not.toContainText(/Tap zones|Buttons/);
});

test('the song name is big, and every sheet says “Page 1 of 2”', async ({ page }) => {
  await play(page);
  const bar = page.locator('.play-bar');
  await expect(bar.locator('.title')).toHaveText('Example Song One');
  await expect(bar.locator('.title')).toHaveCSS('font-size', '22px');
  await expect(bar.locator('.pg')).toHaveText('Page 1 of 2');
  await page.locator('.play-exit').click();
  await page.locator('.song-row', { hasText: 'Example Song One' }).locator('.edit-song-btn').click();
  await expect(page.locator('.ed .rail-page')).toHaveText('Page 1 of 2');
});

test('from Half page, Edit Song opens at full width on the same lines', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.locator('.tabbar [data-view=setlists]').click();
  await page.locator('.nm-play').first().click();
  await page.waitForTimeout(500);
  const look = async (box, sheet) => { const a = await page.locator(box).boundingBox(), c = await page.locator(sheet).first().boundingBox(); return { width: c.width / a.width, top: (a.y - c.y) / c.height, bottom: (a.y + a.height - c.y) / c.height }; };
  await press(page);   // the lower half
  const inPlay = await look('.play-stage', '.play-stage > canvas');
  expect(inPlay.top).toBeGreaterThan(0.2);
  await page.locator('.play-bar .edit-song-btn').click();
  await page.waitForTimeout(500);
  const inEdit = await look('.ed-stage', '.ed .page-wrap');
  expect(inEdit.width).toBeGreaterThan(0.98);
  expect(inEdit.top).toBeGreaterThan(0.2);
  expect(inEdit.top).toBeLessThanOrEqual(inPlay.top + 0.01);
  expect(inEdit.bottom).toBeGreaterThan(0.99);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mpt.editorPrefs') || '{}').fit?.land || 'page')).toBe('page');
  await page.getByRole('button', { name: 'Fit width or whole page' }).click();
  expect((await look('.ed-stage', '.ed .page-wrap')).width, 'one tap shows the whole page').toBeLessThan(0.8);
  await page.locator('.ed').getByRole('button', { name: 'Done' }).click();
  // from Whole page it opens on the whole page, as before
  await page.locator('.view-sw').getByRole('button', { name: 'Whole page' }).click();
  await page.waitForTimeout(300);
  await page.locator('.play-bar .edit-song-btn').click();
  await page.waitForTimeout(400);
  expect((await look('.ed-stage', '.ed .page-wrap')).width).toBeLessThan(0.8);
});

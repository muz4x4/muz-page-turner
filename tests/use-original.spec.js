import { test, expect, openApp, restore, fixture } from './helpers.js';

// Edit Song › "Use original" asks first (v1.68.2, Muz): "Just compare" must leave the song on its
// standard sheet; only "Use original from now on" switches it.
const saved = (page, id) => page.evaluate(async i => (await (await import('/js/db.js')).db.get('songs', i)), id);

async function openStandardInEditSong(page) {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.evaluate(async () => {
    const { songById } = await import('/js/store.js'), { applyStandard } = await import('/js/standard.js');
    await applyStandard(songById('song1'), { text: '{title: Example Song One}\n[Am]a made up [C]line' });
  });
  await openApp(page);
  await page.locator('.song-row', { hasText: 'Example Song One' }).locator('.edit-song-btn').click();
  await expect(page.locator('.ed')).toBeVisible();
  await page.locator('.ed button[aria-label="Use the original sheet"]').click();
  await expect(page.locator('.modal', { hasText: 'Show the original sheet?' })).toBeVisible();
}

test('Use original › Just compare shows the comparison and keeps the standard sheet', async ({ page }) => {
  await openStandardInEditSong(page);
  await page.locator('.modal .ask-orig-cmp').click();
  await expect(page.locator('.ck-overlay')).toBeVisible();
  expect((await saved(page, 'song1')).std.on).toBe(true);
});

test('Use original › Use original from now on switches to the original PDF', async ({ page }) => {
  await openStandardInEditSong(page);
  await page.locator('.modal .ask-orig-use').click();
  await expect.poll(async () => (await saved(page, 'song1')).std.on).toBe(false);
});

test('Use original › Cancel changes nothing', async ({ page }) => {
  await openStandardInEditSong(page);
  await page.locator('.modal button', { hasText: 'Cancel' }).click();
  await expect(page.locator('.modal', { hasText: 'Show the original sheet?' })).toHaveCount(0);
  await expect(page.locator('.ed')).toBeVisible();
  expect((await saved(page, 'song1')).std.on).toBe(true);
});

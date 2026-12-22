import { test, expect, openApp, restore, fixture } from './helpers.js';

// The simpler Library and Sets screens (v1.70.0).
const row = (page, name) => page.locator('.song-row', { hasText: name });
const songs = page => page.locator('.song-row .name-play').allInnerTexts();
async function open(page, change = () => {}) {
  await openApp(page);
  const d = JSON.parse(fixture('backup-v1.65.json'));
  change(d);
  await restore(page, JSON.stringify(d));
}

test('Library: one add button with every way in, three filters, and rename under ⋯', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('mpt.songFilter.library', 'noyt'));   // a filter that is gone: show everything
  await open(page);
  expect(await songs(page)).toHaveLength(3);
  await page.getByRole('button', { name: '+ Add songs' }).click();
  await expect(page.locator('.add-tile b')).toHaveText(['From YouTube', 'From The Pints', 'Paste chords', 'PDFs from Files']);
  await page.locator('.modal').getByRole('button', { name: 'Close' }).click();

  const chip = t => page.locator('.sf-chip', { hasText: t });
  await expect(page.locator('.sf-chip')).toHaveCount(3);
  await chip('Videos').click();
  expect((await songs(page)).join()).toBe('Example Video');
  await chip('Sheets').click();
  expect(await songs(page)).toHaveLength(2);
  await chip('All').click();

  // only the standard sheet has a label
  await expect(page.locator('.song-row .sheet-kind:visible')).toHaveText(['Standard']);
  await expect(row(page, 'Example Song Two').locator('.sheet-kind:visible')).toHaveCount(1);

  await row(page, 'Example Video').getByRole('button', { name: /^More for/ }).click();
  await page.locator('.modal').getByRole('button', { name: 'Song name and artist' }).click();
  await expect(page.locator('.modal input').first()).toHaveValue('Example Video');
});

import { test, expect, openApp, restore, fixture } from './helpers.js';

// The artist drop-down in the chord text window (v1.71.0, Muz): the same as the Library's.
const ARTISTS = ['The Made Ups', 'Porch Band', 'Another Pretend Group'];
const box = page => page.locator('.pc-artist input'), rows = page => page.locator('.pc-artist .ar-row b');
async function open(page) {
  await openApp(page);
  const d = JSON.parse(fixture('backup-v1.65.json'));
  d.songs.filter(s => !s.kind).forEach((s, i) => { s.artist = ARTISTS[i % 3]; });
  await restore(page, JSON.stringify(d));
  await page.evaluate(async () => (await import('/js/paste.js')).pasteChords(() => {}));
  await page.locator('.pc-text').fill('[Verse]\n[G]Made up [D]words');
  await expect(page.locator('.pc-zoom canvas').first()).toBeVisible();
}
const save = async page => { await page.locator('.pc-names input').first().fill('My New Song'); await page.getByRole('button', { name: 'Add to Library' }).click(); await expect(page.locator('.pc-modal')).toHaveCount(0); };
const saved = page => page.evaluate(async () => (await import('/js/store.js')).state.songs.find(s => s.name === 'My New Song').artist);

test('tap for every artist, type to narrow, and the one picked is saved', async ({ page }) => {
  await open(page);
  await box(page).click();
  await expect(rows(page)).toHaveText([...ARTISTS].sort((a, b) => a.localeCompare(b)));
  await box(page).pressSequentially('porch');
  await expect(rows(page)).toHaveText(['+ New artist “porch”', 'Porch Band']);
  await rows(page).last().click();
  await expect(box(page)).toHaveValue('Porch Band');
  await expect(page.locator('.pc-artist .ar-pop')).toBeHidden();
  // open again: the whole list, with the present one marked
  await box(page).click();
  await expect(rows(page)).toHaveCount(3);
  await expect(page.locator('.pc-artist .ar-row.on b')).toHaveText('Porch Band');
  await save(page);
  expect(await saved(page)).toBe('Porch Band');
});

test('a new artist can be typed, with or without tapping “+ New artist”, and ✕ clears it', async ({ page }) => {
  await open(page);
  await box(page).fill('Someone Else');
  await expect(rows(page)).toHaveText(['+ New artist “Someone Else”']);
  await page.locator('.pc-artist').getByRole('button', { name: 'Clear' }).click();
  await expect(box(page)).toHaveValue('');
  await expect(rows(page)).toHaveCount(3);
  await box(page).fill('Someone Else');
  await save(page);
  expect(await saved(page)).toBe('Someone Else');
});

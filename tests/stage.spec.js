import { test, expect, openApp, restore, fixture } from './helpers.js';

test('every screen opens, and nothing is sent anywhere at start-up', async ({ page, outside }) => {
  await openApp(page);
  await page.locator('#modeSw [data-m=full]').click();
  for (const v of ['setlists', 'settings', 'help', 'library']) {
    await page.locator(`.tabbar [data-view=${v}]`).click();
    await expect(page.locator(`.tabbar [data-view=${v}]`)).toHaveClass(/on/);
    await expect(page.locator('main')).not.toBeEmpty();
  }
  // The search of the band's folder has no tab of its own since v1.70.0: + Add songs opens it
  await page.getByRole('button', { name: '+ Add songs' }).click();
  await page.locator('.add-tile', { hasText: 'From your band' }).click();
  await expect(page.locator('main h1')).toHaveText('Add from your band');
  await page.getByRole('button', { name: '‹ Library' }).click();
  await expect(page.locator('main h1')).toHaveText('Song library');
  expect(outside).toEqual([]);
});

test('welcomes someone with no songs, and goes once there are some', async ({ page }) => {
  const welcome = page.locator('.welcome');
  await openApp(page);
  await expect(welcome).toContainText('They stay on this device');
  await expect(welcome).toContainText('Do this first');
  await restore(page, fixture('backup-v1.65.json'));
  await expect(welcome).toHaveCount(0);
});

test('shows the copyright the first time, and with the licences in Help', async ({ page }) => {
  const line = page.getByText('© 2026 Muz. Free to use at your own risk.');
  await openApp(page);
  await expect(line).toBeVisible();
  await openApp(page);
  await expect(line).toHaveCount(0);
  await page.locator('.tabbar [data-view=help]').click();
  await expect(page.locator('.card', { has: line }).locator('h2')).toHaveText('Licences');
  await expect(page.getByRole('button', { name: '☰ Menu' })).toHaveCount(1);
  await page.locator('.help-jump').getByRole('button', { name: 'Licences' }).click();
  for (const licence of await page.locator('.help-lic').all()) {
    await licence.locator('summary').click();
    await expect(licence.locator('pre')).toContainText(/copyright|licen[cs]e/i);
  }
});

async function play(page) {
  await restore(page, fixture('backup-v1.65.json'));
  await page.evaluate(async () => { const { startPlay } = await import('/js/play.js'); startPlay(['song1', 'song2'], { title: 'Example Set' }); });
  await expect(page.locator('.play canvas').first()).toBeVisible();
}
const press = async (page, key) => { await page.keyboard.press(key); await page.waitForTimeout(200); };   // the app ignores presses closer than 120 ms

test('the pedal turns pages forward, on to the next song, and back', async ({ page }) => {
  await openApp(page);
  await play(page);
  const title = page.locator('.play .title'), pg = page.locator('.play .pg');
  await expect(title).toContainText('Example Song One');
  const first = await pg.textContent();
  await press(page, 'ArrowRight');
  await expect(pg).not.toHaveText(first);
  await expect(title).toContainText('Example Song One');
  await press(page, 'ArrowRight');
  await expect(title).toContainText('Example Song Two');
  await press(page, 'ArrowLeft');
  await expect(title).toContainText('Example Song One');
});

test('the pedal still works while a text box is selected', async ({ page }) => {
  await openApp(page);
  await play(page);
  await page.evaluate(() => { const i = document.createElement('input'); i.id = 'box'; document.querySelector('.play').append(i); i.focus(); });
  const pg = page.locator('.play .pg'), first = await pg.textContent();
  await press(page, 'ArrowRight');
  await expect(pg).not.toHaveText(first);
});

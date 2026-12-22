import { test, expect, openApp, restore, fixture } from './helpers.js';

// iPhone size (v1.70.0): the screens that used to be cut off or too small to tap.
test.use({ viewport: { width: 390, height: 844 } });
const fake = () => { window.YT = { Player: class {
  constructor(el, o) { const f = document.createElement('iframe'); el.replaceWith(f); this.st = 5; setTimeout(() => o.events.onReady({}), 0); }
  playVideo() { this.st = 1; } pauseVideo() { this.st = 2; } loadVideoById() { this.st = 1; } cueVideoById() {} seekTo() {} destroy() {} setPlaybackRate() {}
  getPlayerState() { return this.st; } getCurrentTime() { return 0; } getDuration() { return 200; } getPlaybackRate() { return 1; } getAvailablePlaybackRates() { return [1]; }
} }; };
async function open(page) { await page.addInitScript(fake); await openApp(page); await restore(page, fixture('backup-v1.65.json')); await page.reload(); }
const row = (page, name) => page.locator('.song-row', { hasText: name });
const noSideways = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test('iPhone: nothing runs off the side of any screen', async ({ page }) => {
  await open(page);
  for (const v of ['library', 'setlists', 'settings', 'help']) {
    await page.locator(`.tabbar [data-view=${v}]`).click();
    expect(await noSideways(page), v).toBeLessThanOrEqual(0);
  }
  await page.locator('.tabbar [data-view=library]').click();
  await row(page, 'Example Song One').getByRole('button', { name: /^More for/ }).click();
  for (const b of await page.locator('.menu-list .btn').all()) expect(await b.evaluate(e => e.scrollWidth - e.clientWidth), await b.innerText()).toBeLessThanOrEqual(0);
  await expect(page.locator('.menu-list')).toContainText('Replace PDF…');
});

test('iPhone: Done is in the top right corner of Edit Song', async ({ page }) => {
  await open(page);
  await row(page, 'Example Song One').locator('.edit-song-btn').click();
  const b = await page.locator('.rail-btn.done').boundingBox();
  expect(b.x + b.width).toBeGreaterThan(375); expect(b.y).toBeLessThan(80);
  for (const o of await page.locator('.ed-rail button:visible:not(.done)').all()) {
    const r = await o.boundingBox();
    expect(r.x + r.width <= b.x || r.y >= b.y + b.height, await o.innerText()).toBe(true);   // nothing sits under Done
  }
});

for (const where of ['Play', 'the floating window']) test(`iPhone: video buttons in ${where} are big enough to tap`, async ({ page }) => {
  await open(page);
  const s = row(page, 'Example Video');
  if (where === 'Play') await s.locator('.name-play').click(); else await s.locator('.yt-btn').click();
  const area = page.locator('.ytl-area:visible');
  await expect(area.locator('.yt-play')).toBeVisible();
  for (const more of [false, true]) {
    if (more) await page.locator('.ytl-more:visible').click();
    await page.waitForTimeout(150);
    for (const b of await area.locator('button:visible').all()) {
      const r = await b.boundingBox();
      expect(Math.min(r.width, r.height), await b.innerText()).toBeGreaterThanOrEqual(38);
    }
  }
});

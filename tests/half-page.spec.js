import { test, expect, openApp, restore, fixture } from './helpers.js';

// Landscape Half page must never jump past a line (v1.69.0). On an 11-inch iPad one press used to
// skip 8% of the page.
const press = async (page, key) => { await page.keyboard.press(key); await page.waitForTimeout(300); };
// The part of the page on the screen, as fractions of its height.
const onShow = page => page.locator('.play-stage').evaluate(s => {
  const a = s.getBoundingClientRect(), c = s.querySelector('canvas').getBoundingClientRect();
  return { from: (a.top - c.top) / c.height, to: (a.bottom - c.top) / c.height, width: c.width / a.width };
});

const screens = [['11-inch iPad', 1194, 834, 2], ['iPad mini', 1133, 744, 2], ['10.2-inch iPad', 1080, 810, 2], ['13-inch iPad', 1376, 1032, 2], ['iPhone', 844, 390, 3]];
for (const [name, width, height, presses] of screens) for (const banner of [false, true]) {
  test(`Half page shows every line: ${name}${banner ? ' with a big banner' : ''}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openApp(page);
    const data = JSON.parse(fixture('backup-v1.65.json'));
    data.songs[0].banner = { text: banner ? 'Drums start\nthen everyone in\nwatch the ending' : '', color: '#f5a623', size: 'l', allPages: true };
    await restore(page, JSON.stringify(data));
    await page.evaluate(async () => (await import('/js/play.js')).startPlay(['song1', 'song2'], { title: 'Example Set' }));
    await expect(page.locator('.play canvas').first()).toBeVisible();
    await page.waitForTimeout(300);
    let last = await onShow(page), n = 1;
    expect(last.from).toBeLessThan(0.002);
    expect(last.width, 'the words never shrink by more than a fifth').toBeGreaterThan(0.795);
    while (last.to < 0.998 && n < 8) {
      await press(page, 'ArrowRight');
      const now = await onShow(page);
      expect(now.from, 'nothing between one press and the next is skipped').toBeLessThan(last.to - 0.01);
      last = now; n++;
    }
    expect(last.to, 'the bottom of the page is reached').toBeGreaterThan(0.998);
    if (!banner) expect(n).toBe(presses);
    await expect(page.locator('.play .pg')).toContainText('Page 1 of 2');
    await press(page, 'ArrowRight');
    await expect(page.locator('.play .pg')).toContainText('Page 2 of 2');
    await press(page, 'ArrowLeft');   // and back lands on the bottom of page 1
    expect((await onShow(page)).to).toBeGreaterThan(0.998);
  });
}

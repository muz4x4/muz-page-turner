import { test, expect, openApp, restore, fixture } from './helpers.js';

// Pinch to zoom in Play and Check (v1.70.0). Fingers are pretend touch events, so both engines can run it.
const touches = (page, sel, type, points) => page.locator(sel).first().evaluate((el, [type, points]) => {
  const list = points.map(([x, y], i) => ({ identifier: i, clientX: x, clientY: y, target: el }));
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(e, { touches: { value: list }, changedTouches: { value: list } });
  el.dispatchEvent(e);
}, [type, points]);
async function pinch(page, sel, [cx, cy], from = 100, to = 200) {
  await touches(page, sel, 'touchstart', [[cx - from / 2, cy], [cx + from / 2, cy]]);
  await touches(page, sel, 'touchmove', [[cx - to / 2, cy], [cx + to / 2, cy]]);
  await touches(page, sel, 'touchend', []);
}
const sheet = page => page.locator('.play-stage > canvas').first();
const width = async loc => (await loc.boundingBox()).width;

async function play(page, ids = ['song1', 'song2']) {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.evaluate(async i => (await import('/js/play.js')).startPlay(i, { title: 'Example Set' }), ids);
  await expect(sheet(page)).toBeVisible();
  await page.waitForTimeout(300);
}

test('Play: a pinch zooms, one finger moves, and the pedal turns the page at normal size', async ({ page }) => {
  await play(page);
  const normal = await width(sheet(page)), box = await sheet(page).boundingBox();
  const spot = [box.x + 200, box.y + 300];
  await pinch(page, '.play-stage', spot);
  expect(await width(sheet(page))).toBeCloseTo(normal * 2, 0);
  // the point between the fingers stays under them
  const z = await sheet(page).boundingBox();
  expect((spot[0] - z.x) / z.width).toBeCloseTo(200 / box.width, 2);
  expect((spot[1] - z.y) / z.height).toBeCloseTo(300 / box.height, 2);

  await touches(page, '.play-stage', 'touchstart', [[400, 600]]);
  await touches(page, '.play-stage', 'touchmove', [[340, 550]]);
  await touches(page, '.play-stage', 'touchend', []);
  const moved = await sheet(page).boundingBox();
  expect([moved.x - z.x, moved.y - z.y].map(Math.round)).toEqual([-60, -50]);

  // it can't be dragged off the screen
  await touches(page, '.play-stage', 'touchstart', [[400, 600]]);
  await touches(page, '.play-stage', 'touchmove', [[5000, 5000]]);
  await touches(page, '.play-stage', 'touchend', []);
  expect((await sheet(page).boundingBox()).x).toBeLessThanOrEqual(box.x * 2 + 1);

  // a tap while zoomed does not turn the page
  await page.locator('.play-stage').click({ position: { x: 600, y: 500 } });
  await expect(page.locator('.play .pg')).toContainText(/1( of |\/)2/);
  await page.waitForTimeout(400);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.play .pg')).toContainText(/2( of |\/)2/);
  await page.waitForTimeout(300);
  expect(await sheet(page).evaluate(c => c.style.transform)).not.toContain('scale');
  await expect(page.locator('.zoom-pill')).toBeHidden();
});

test('Play: “Normal size” goes back, and a tap then turns the page', async ({ page }) => {
  await play(page);
  const normal = await width(sheet(page));
  await pinch(page, '.play-stage', [400, 500], 100, 300);
  await page.waitForTimeout(600);   // drawn again with more detail
  expect(await width(sheet(page))).toBeCloseTo(normal * 3, 0);
  await expect(page.locator('.play-stage > canvas')).toHaveCount(1);
  await page.locator('.zoom-pill').click();
  expect(await width(sheet(page))).toBeCloseTo(normal, 0);
  await page.locator('.play-stage').click({ position: { x: 600, y: 900 } });
  await expect(page.locator('.play .pg')).toContainText(/2( of |\/)2/);
});

test('Play: 2 pages zoom together', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await page.addInitScript(() => localStorage.setItem('mpt.landView', 'two'));
  await play(page);
  const boxes = async () => { const out = []; for (const c of await page.locator('.play-stage > canvas').all()) out.push(await c.boundingBox()); return out.sort((a, b) => a.x - b.x); };
  const [a, b] = await boxes();
  await pinch(page, '.play-stage', [597, 400]);
  const [c, d] = await boxes();
  expect(c.width).toBeCloseTo(a.width * 2, 0);
  expect(d.x - (c.x + c.width)).toBeCloseTo((b.x - (a.x + a.width)) * 2, 0);
  expect(c.y).toBeCloseTo(d.y, 0);
});

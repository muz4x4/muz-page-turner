import { test, expect, openApp, restore, fixture } from './helpers.js';

// Drag bars (v1.68.7, Muz): wide enough to grab, but nothing invisible may spill over the scroll bars
// or the video slider beside them (v1.65.0's wider touch area did, so those could not be used).
const hitIs = (page, sel, dx, dy, edge) => page.evaluate(([sel, dx, dy, edge]) => {
  const r = document.querySelector(sel).getBoundingClientRect();
  const x = edge === 'left' ? r.left + dx : edge === 'right' ? r.right + dx : r.left + r.width / 2;
  const y = edge === 'top' ? r.top + dy : edge === 'bottom' ? r.bottom + dy : r.top + r.height / 2;
  const t = document.elementFromPoint(x, y);
  return !!(t && t.closest(sel));
}, [sel, dx, dy, edge]);

test('Setlists divider is wide, and the set list scroll bar beside it stays usable', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.locator('.tabbar button[data-view=setlists]').click();
  const split = page.locator('.sl-split');
  await expect(split).toBeVisible();
  expect((await split.boundingBox()).width).toBeGreaterThanOrEqual(28);
  expect(await hitIs(page, '.sl-split', -3, 0, 'left')).toBe(false);    // just left of the bar: the set list, not the bar
  expect(await hitIs(page, '.sl-split', 3, 0, 'right')).toBe(false);    // just right: the Library
  expect(await hitIs(page, '.sl-split', 4, 0, 'left')).toBe(true);
});

test('Chord text window splitter is wide, and the words box scroll bar beside it stays usable', async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => (await import('/js/paste.js')).pasteChords(() => {}));
  const split = page.locator('.pc-splitter');
  await expect(split).toBeVisible();
  expect((await split.boundingBox()).width).toBeGreaterThanOrEqual(28);
  expect(await hitIs(page, '.pc-splitter', -3, 0, 'left')).toBe(false);
  expect(await hitIs(page, '.pc-splitter', 3, 0, 'right')).toBe(false);
  expect(await hitIs(page, '.pc-splitter', 4, 0, 'left')).toBe(true);
});

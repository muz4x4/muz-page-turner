import { test, expect, openApp, restore, fixture } from './helpers.js';

// The 5 set tiles: most used first, and they stay put (v1.71.0, Muz).
const tiles = page => page.locator('.set-tiles .set-tile:not(.all) b').allInnerTexts();
const setsTab = page => page.locator('.tabbar [data-view=setlists]').click();
async function open(page, names, old = null) {
  await openApp(page);
  const d = JSON.parse(fixture('backup-v1.65.json')), base = d.setlists.find(x => !x.kind);
  d.setlists = [...d.setlists.filter(x => x.kind), ...names.map((n, i) => ({ ...base, id: n, name: n, createdAt: 1000 + i }))];
  if (old) await page.evaluate(o => localStorage.setItem('mpt.setUse', JSON.stringify(o)), old);
  await restore(page, JSON.stringify(d));
  await page.reload();
  await setsTab(page);
}
const days = (page, id, from, n) => page.evaluate(async ([id, from, n]) => {
  const { noteUse } = await import('/js/setpicker.js');
  for (let i = 0; i < n; i++) noteUse(id, new Date(2027, 0, from + i, 20));
}, [id, from, n]);
const SIX = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'];

test('looking at sets never moves a tile, and an open set outside the 5 is named on All sets', async ({ page }) => {
  await open(page, SIX);
  expect(await tiles(page)).toEqual(SIX.slice(0, 5));
  for (const n of ['Four', 'Two', 'Four', 'Five']) await page.locator('.set-tiles .set-tile', { hasText: n }).click();
  expect(await tiles(page)).toEqual(SIX.slice(0, 5));
  await page.locator('.set-tile.all').click();
  await page.locator('.set-grid .set-tile', { hasText: 'Six' }).click();
  expect(await tiles(page)).toEqual(SIX.slice(0, 5));
  await expect(page.locator('.set-tile.all')).toContainText('Open: Six');
  await expect(page.locator('.set-tile.all')).toHaveClass(/ on/);
});

test('playing counts once a day, and a set moves up only with a clear lead', async ({ page }) => {
  await open(page, SIX);
  await page.locator('.set-tiles .set-tile', { hasText: 'Three' }).click();
  for (let i = 0; i < 4; i++) { await page.locator('.nm-play').first().click(); await page.locator('.play-exit').click(); }
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mpt.setPlays')).Three.n)).toBe(1);
  await setsTab(page);
  expect(await tiles(page)).toEqual(SIX.slice(0, 5));
  await days(page, 'Six', 1, 2); await setsTab(page);
  expect(await tiles(page)).toEqual(SIX.slice(0, 5));       // 2 days: not yet
  await days(page, 'Six', 3, 2); await setsTab(page);
  expect(await tiles(page)).toEqual(['Six', 'One', 'Two', 'Three', 'Four']);
  // the most recent does not jump ahead: One is played last, on fewer days
  await days(page, 'One', 5, 3); await setsTab(page);
  expect(await tiles(page)).toEqual(['Six', 'One', 'Two', 'Three', 'Four']);
  await page.reload(); await setsTab(page);
  expect(await tiles(page)).toEqual(['Six', 'One', 'Two', 'Three', 'Four']);
});

test('the counts from before this version give the first order, and a deleted or new set breaks nothing', async ({ page }) => {
  await open(page, SIX, { Five: { n: 9, at: 1 }, Two: { n: 4, at: 5 }, Gone: { n: 50, at: 2 } });
  expect(await tiles(page)).toEqual(['Five', 'Two', 'One', 'Three', 'Four']);
  await page.evaluate(async () => { const s = await import('/js/store.js'); await s.deleteSetlist('Two'); await s.newSetlist('Brand new'); });
  await setsTab(page);
  expect(await tiles(page)).toEqual(['Five', 'One', 'Three', 'Four', 'Six']);
  await page.evaluate(() => { localStorage.setItem('mpt.setOrder', '{broken'); localStorage.setItem('mpt.setPlays', 'null'); });
  await setsTab(page);
  expect(await tiles(page)).toHaveLength(5);
});

import { test, expect, openApp, restore, fixture } from './helpers.js';

// Leaving Play by accident, or the app closing, must never lose the place in a set.
const SET = 'Example Set';
const resume = page => page.locator('.resume-btn');

async function playSet(page) {
  await page.locator('.tabbar [data-view=setlists]').click();
  await page.locator('.nm-play').first().click();
  await expect(page.locator('.play')).toBeVisible();
  await page.waitForTimeout(300);
}
const leave = async page => { await page.locator('.play-exit').click(); await expect(page.locator('.play')).toHaveCount(0); };
const toLibrary = page => page.locator('.tabbar [data-view=library]').click();

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
});

test('Resume goes back to the same song and page, even after the app was closed', async ({ page }) => {
  await playSet(page);
  await expect(page.locator('.play')).toContainText('Example Song One');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  await leave(page);
  await toLibrary(page);
  await expect(resume(page)).toHaveText(new RegExp(`Resume ${SET}, song 1`));
  await expect(page.locator('.resume-bar')).toContainText('page 2');

  await page.reload();
  await page.locator('#playBtn').click();
  await page.locator('.modal .resume-btn').click();
  await expect(page.locator('.play')).toContainText('Example Song One');
  await page.waitForTimeout(300);
  // Page 2 is the last page of song one, so one press must reach song two.
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.play')).toContainText('Example Song Two');
});

test('only opening a set, or playing one song by itself, keeps the older place', async ({ page }) => {
  await playSet(page);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  await leave(page);
  await playSet(page);
  await leave(page);
  await toLibrary(page);
  await expect(page.locator('.resume-bar')).toContainText('page 2');
  await page.evaluate(async () => (await import('/js/resume.js')).notePlace({ songs: [{ id: 'song2' }], title: 'x', si: 0, pi: 1, hi: 0 }));
  await toLibrary(page);
  await expect(page.locator('.resume-bar')).toContainText('page 2');
});

test('nothing is offered once the set was played to the end, or was deleted, or a day has passed', async ({ page }) => {
  await playSet(page);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  await leave(page);
  await toLibrary(page);
  await expect(resume(page)).toHaveCount(1);
  const kept = await page.evaluate(() => localStorage.getItem('mpt.resume'));

  await playSet(page);
  for (let i = 0; i < 6; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250); }
  if (await page.locator('.play').count()) await leave(page);
  await toLibrary(page);
  await expect(resume(page)).toHaveCount(0);

  const offered = change => page.evaluate(async ([kept, change]) => {
    const r = { ...JSON.parse(kept), ...change };
    localStorage.setItem('mpt.resume', JSON.stringify(r));
    return !!(await import('/js/resume.js')).placeToResume();
  }, [kept, change]);
  expect(await offered({})).toBe(true);
  expect(await offered({ at: Date.now() - 25 * 3600e3 })).toBe(false);
  expect(await offered({ setId: 'gone' })).toBe(false);
});

test('a set put in a new order resumes at the same song', async ({ page }) => {
  await playSet(page);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  await leave(page);
  const at = await page.evaluate(async () => {
    const { state } = await import('/js/store.js'), { placeToResume } = await import('/js/resume.js');
    const before = placeToResume(), sl = state.allSetlists.find(s => s.id === before.setId);
    sl.songIds.reverse();
    const after = placeToResume();
    return { id: before.song.id, si: before.si, same: after.song.id, on: after.ids[after.si], si2: after.si };
  });
  expect(at.same).toBe(at.id);
  expect(at.on).toBe(at.id);
  expect(at.si2).not.toBe(at.si);
});

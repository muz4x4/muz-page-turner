import { test, expect, openApp, restore, fixture } from './helpers.js';

// What Play does when a page is slow, or can't be drawn at all (v1.69.0).
const press = async (page, key) => { await page.keyboard.press(key); await page.waitForTimeout(200); };
const title = page => page.locator('.play .title'), pg = page => page.locator('.play .pg');
const problem = page => page.locator('.play-problem');
const sheets = page => page.locator('.play-stage > canvas');

async function play(page, ids, change = () => {}) {
  await openApp(page);
  const data = JSON.parse(fixture('backup-v1.65.json'));
  change(data);
  await restore(page, JSON.stringify(data));
  await page.evaluate(async i => (await import('/js/play.js')).startPlay(i, { title: 'Example Set' }), ids);
}
const damaged = Buffer.from('%PDF-1.4 this is not a real PDF').toString('base64');

test('a page that finishes drawing late never replaces the page on show', async ({ page }) => {
  await play(page, ['song1', 'song2']);
  await expect(sheets(page)).toHaveCount(1);
  await page.waitForTimeout(500);
  await page.evaluate(async () => {   // from now on page 2 takes a long time
    const r = await import('/js/pdfrender.js');
    r.clearRenderCache();
    const doc = await r.openDoc('song1'), real = doc.getPage.bind(doc);
    doc.getPage = async n => { if (n === 2) await new Promise(ok => setTimeout(ok, 1200)); return real(n); };
  });
  const first = await sheets(page).evaluate(c => c.toDataURL());
  await press(page, 'ArrowRight');
  await expect(pg(page)).toContainText('Page 2 of 2');
  await press(page, 'ArrowLeft');
  await expect(pg(page)).toContainText('Page 1 of 2');
  await page.waitForTimeout(1600);
  await expect(sheets(page)).toHaveCount(1);
  expect(await sheets(page).evaluate(c => c.toDataURL())).toBe(first);
  await expect(page.locator('.play-loading')).toBeHidden();
});

test('a late page never lands on top of a video song', async ({ page }) => {
  await play(page, ['song1', 'video1']);
  await expect(sheets(page)).toHaveCount(1);
  await page.waitForTimeout(500);
  await page.evaluate(async () => {
    const r = await import('/js/pdfrender.js');
    r.clearRenderCache();
    const doc = await r.openDoc('song1'), real = doc.getPage.bind(doc);
    doc.getPage = async n => { if (n === 2) await new Promise(ok => setTimeout(ok, 1000)); return real(n); };
  });
  await press(page, 'ArrowRight');
  await press(page, 'ArrowRight');
  await expect(title(page)).toContainText('Example Video');
  await page.waitForTimeout(1300);
  await expect(page.locator('.play-stage > canvas:visible')).toHaveCount(0);
});

test('a damaged PDF says so, clears the old page, and the pedal moves on', async ({ page }) => {
  // song1 is between two good songs and claims 2 pages: one press must still leave it
  await play(page, ['song2', 'song1', 'song2'], d => { d.songs.find(s => s.id === 'song1').pdf = damaged; });
  await expect(sheets(page)).toHaveCount(1);
  await press(page, 'ArrowRight');
  await expect(title(page)).toContainText('Example Song One');
  await expect(problem(page)).toContainText('can’t be shown');
  await expect(sheets(page), 'the last song’s music must go').toHaveCount(0);
  await page.waitForTimeout(300);
  await press(page, 'ArrowRight');
  await expect(title(page)).toContainText('Example Song Two');
  await expect(problem(page)).toHaveCount(0);
  await expect(sheets(page)).toHaveCount(1);
  await press(page, 'ArrowLeft');   // back onto it, then back off it
  await expect(problem(page)).toBeVisible();
  await page.waitForTimeout(300);
  await press(page, 'ArrowLeft');
  await expect(page.locator('.play .pos')).toHaveText('1/3');
  await expect(problem(page)).toHaveCount(0);
  await expect(sheets(page)).toHaveCount(1);
  await press(page, 'ArrowRight');
  await problem(page).getByRole('button', { name: /Next song/ }).click();
  await expect(page.locator('.play .pos')).toHaveText('3/3');
});

test('a missing PDF as the last song shows the message without a Next button', async ({ page }) => {
  await play(page, ['song2', 'song1'], d => { d.songs.find(s => s.id === 'song1').pdf = null; });
  await press(page, 'ArrowRight');
  await expect(problem(page)).toContainText('This is the last song');
  await expect(problem(page).getByRole('button')).toHaveCount(0);
  await press(page, 'ArrowRight');
  await expect(title(page)).toContainText('Example Song One');
});

test('2 pages: a damaged next song does not hide the page being played', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await page.addInitScript(() => localStorage.setItem('mpt.landView', 'two'));
  await play(page, ['song2', 'song1'], d => { d.songs.find(s => s.id === 'song1').pdf = damaged; });
  await expect(sheets(page)).toHaveCount(1);
  await expect(problem(page)).toHaveCount(0);
  await expect(title(page)).toContainText('Example Song Two');
});

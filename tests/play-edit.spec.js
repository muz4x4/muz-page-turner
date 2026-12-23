import { test, expect, openApp, restore, fixture } from './helpers.js';

// Edit Song from inside Play (v1.67.0): the set must stay exactly where it was.
const press = async (page, key) => { await page.keyboard.press(key); await page.waitForTimeout(200); };
const title = page => page.locator('.play .title'), pg = page => page.locator('.play .pg');
const editBtn = page => page.locator('.play-bar .edit-song-btn');
const ed = page => page.locator('.play-edit .ed');
const saved = (page, id) => page.evaluate(async i => (await (await import('/js/db.js')).db.get('songs', i)), id);

// Through the app's own Play button, so the real wiring is tested.
// standard: Song One is first turned into a standard sheet (made-up words), with its original kept.
async function playAll(page, { mode = 'full', standard = false } = {}) {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  if (standard) await page.evaluate(async () => {
    const { songById } = await import('/js/store.js'), { applyStandard } = await import('/js/standard.js');
    await applyStandard(songById('song1'), { text: '{title: Example Song One}\n[Am]a made up [C]line' });
  });
  await page.locator(`#modeSw [data-m=${mode}]`).click();
  await page.locator('#playBtn').click();
  await page.locator('.modal .pick-row', { hasText: 'Whole library' }).click();
  await expect(page.locator('.play')).toBeVisible();
  await page.locator('.play .title').click();
  await page.locator('.modal .pick-row', { hasText: 'Example Song One' }).click();
  await expect(title(page)).toContainText('Example Song One');
  await expect(page.locator('.play canvas').first()).toBeVisible();
}

test('Edit Song in Play opens the page on show, and Done returns to it with the change saved', async ({ page }) => {
  await playAll(page);
  await press(page, 'ArrowRight');
  await expect(pg(page)).toContainText('Page 2 of 2');
  const before = await page.locator('.play canvas').first().evaluate(c => c.toDataURL());
  await editBtn(page).click();
  await expect(ed(page).locator('.rail-page')).toHaveText('Page 2 of 2');
  await press(page, 'ArrowLeft');   // the pedal flips the song being edited, not the set
  await expect(ed(page).locator('.rail-page')).toHaveText('Page 1 of 2');
  await press(page, 'ArrowRight');
  await press(page, 'ArrowRight');  // past the last page: still this song
  await expect(title(page)).toContainText('Example Song One');
  await ed(page).getByRole('button', { name: 'Banner' }).click();
  await ed(page).locator('.banner-text').fill('Watch the drummer');
  await ed(page).getByRole('button', { name: 'Every page' }).click();
  await ed(page).getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.play-edit')).toHaveCount(0);
  await expect(title(page)).toContainText('Example Song One');
  await expect(pg(page)).toContainText('Page 2 of 2');
  await expect.poll(() => page.locator('.play canvas').first().evaluate(c => c.toDataURL())).not.toBe(before);
  expect((await saved(page, 'song1')).banner.text).toBe('Watch the drummer');
  await press(page, 'ArrowRight');  // and the pedal runs the set again
  await expect(title(page)).toContainText('Example Song Two');
});

test('switching the sheet from Play goes back to the editor, then to the set', async ({ page }) => {
  await playAll(page, { standard: true });
  await expect(pg(page)).toContainText('Page 1 of 1');
  await editBtn(page).click();
  await ed(page).getByRole('button', { name: 'Use the original sheet' }).click();
  await expect(ed(page).getByRole('button', { name: 'Use the original sheet', pressed: true })).toBeVisible();   // one tap, no question (v1.80.0)
  await expect(ed(page)).toHaveCount(1);
  await ed(page).getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.play-edit')).toHaveCount(0);
  await expect(title(page)).toContainText('Example Song One');
  await expect(pg(page)).toContainText('Page 1 of 2');   // the original has 2 pages
  await press(page, 'ArrowRight');
  await expect(pg(page)).toContainText('Page 2 of 2');
});

for (const how of ['Save', 'Cancel', 'a tap outside']) test(`leaving the standard sheet window by ${how} never leaves the pedal dead`, async ({ page }) => {
  await playAll(page, { standard: true });
  await editBtn(page).click();
  await ed(page).getByRole('button', { name: 'Edit Words' }).click();
  const win = page.locator('.pc-modal');
  await expect(win).toBeVisible();
  await expect(win.getByRole('heading')).toHaveText('Edit Words');   // the same name as the button (v1.88.0, Muz)
  if (how === 'a tap outside') await page.locator('.modal-back').dispatchEvent('pointerdown');
  else {
    await win.getByRole('button', { name: how === 'Save' ? 'Save changes' : 'Cancel' }).click();
    await ed(page).getByRole('button', { name: 'Done' }).click();
  }
  await expect(win).toHaveCount(0);
  await expect(page.locator('.play-edit')).toHaveCount(0);
  await expect(title(page)).toContainText('Example Song One');
  await press(page, 'ArrowRight');
  await expect(title(page)).toContainText('Example Song Two');
});

test('a video-only song opens its note, and the note shows in Play', async ({ page }) => {
  await playAll(page);
  await page.locator('.play .title').click();
  await page.locator('.modal .pick-row', { hasText: 'Example Video' }).click();
  await editBtn(page).click();
  await page.locator('.modal .banner-text').fill('Capo 2');
  await page.locator('.modal').getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.play .pv-banner')).toHaveText('Capo 2');
  await press(page, 'ArrowLeft');
  await expect(title(page)).not.toContainText('Example Video');
});

test('Simple has no Edit Song button in Play', async ({ page }) => {
  await playAll(page, { mode: 'simple' });
  await expect(editBtn(page)).toBeHidden();
});

// v1.68.3 (Muz): zoomed out to the whole page in landscape, the next page must not jump back to full width.
test('Edit Song keeps a zoomed-out whole page when the page changes', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('mpt.landView', 'whole'));   // since v1.70.0 Half page opens it at full width
  await page.setViewportSize({ width: 1180, height: 820 });
  await playAll(page);
  await editBtn(page).click();
  await expect(ed(page).locator('.rail-page')).toHaveText('Page 1 of 2');
  const scale = () => ed(page).locator('.page-wrap').evaluate(w => +(/scale\(([\d.]+)\)/.exec(w.style.transform) || [0, 1])[1]);
  await ed(page).getByRole('button', { name: 'Fit width or whole page' }).click();   // whole page is the start (v1.68.5): go to full width first
  expect(await scale()).toBe(1);
  await expect(ed(page).locator('.zoom-hint')).toHaveText('Pinch to zoom · drag to move');   // the same words as every other sheet (v1.72.0, Muz)
  await expect(ed(page).locator('.ed-zcue')).toHaveCount(0);
  await ed(page).locator('.ed-stage').evaluate(s => {
    const r = s.getBoundingClientRect();
    s.dispatchEvent(new WheelEvent('wheel', { deltaY: -200, ctrlKey: true, clientX: r.left + 100, clientY: r.top + 100, bubbles: true, cancelable: true }));
  });
  expect(await scale()).toBeGreaterThan(1);
  await ed(page).locator('.ed-stage').evaluate(s => {
    const r = s.getBoundingClientRect();
    for (let i = 0; i < 6; i++) s.dispatchEvent(new WheelEvent('wheel', { deltaY: 200, ctrlKey: true, clientX: r.left + 100, clientY: r.top + 100, bubbles: true, cancelable: true }));
  });
  const whole = () => ed(page).locator('.ed-stage').evaluate(s =>
    s.querySelector('.page-wrap').getBoundingClientRect().height <= s.getBoundingClientRect().height + 1);
  expect(await scale()).toBeLessThan(1);
  expect(await whole()).toBe(true);
  await press(page, 'ArrowRight');
  await expect(ed(page).locator('.rail-page')).toHaveText('Page 2 of 2');
  expect(await scale()).toBeLessThan(1);
  expect(await whole()).toBe(true);
  await ed(page).locator('.ed-bigpg').first().click();   // the big ‹ button too
  await expect(ed(page).locator('.rail-page')).toHaveText('Page 1 of 2');
  expect(await whole()).toBe(true);
});

// v1.68.5 (Muz): Edit Song starts on the whole page, also on a device that remembered "Fit width".
// Since v1.70.0 Half page in Play opens it at full width (tested in play-bar.spec.js), so this one plays Whole page.
test('Edit Song opens on the whole page, and a later Fit width choice is still remembered', async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem('mpt.landView', 'whole'); localStorage.setItem('mpt.editorPrefs', JSON.stringify({ fit: { land: 'width', port: 'page' } })); } });
  await page.setViewportSize({ width: 1180, height: 820 });
  await playAll(page);
  await editBtn(page).click();
  const whole = () => ed(page).locator('.ed-stage').evaluate(s =>
    s.querySelector('.page-wrap').getBoundingClientRect().height <= s.getBoundingClientRect().height + 1);
  await expect(ed(page).locator('.rail-page')).toBeVisible();
  await expect.poll(whole).toBe(true);
  await ed(page).getByRole('button', { name: 'Fit width or whole page' }).click();
  await expect.poll(whole).toBe(false);
  await ed(page).getByRole('button', { name: 'Done' }).click();
  await editBtn(page).click();
  await expect.poll(whole).toBe(false);   // the choice made now is kept
});

import { test, expect, openApp, restore, fixture } from './helpers.js';

// Edit Song › the Standard | Original switch (v1.80.0). One tap switches, with no question first, and
// the switch shows which sheet the song plays. “Compare” must leave the song on its standard sheet.
const saved = (page, id) => page.evaluate(async i => (await (await import('/js/db.js')).db.get('songs', i)), id);
const ed = page => page.locator('.ed');
const std = (page, on) => ed(page).getByRole('button', { name: 'Use standard sheet', pressed: on });
const orig = (page, on) => ed(page).getByRole('button', { name: 'Use the original sheet', pressed: on });

async function openInEditSong(page, { standard = true, pasted = false } = {}) {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  if (standard) await page.evaluate(async pasted => {
    const { songById, saveSong } = await import('/js/store.js'), { applyStandard } = await import('/js/standard.js');
    const s = songById('song1');
    await applyStandard(s, { text: '{title: Example Song One}\n[Am]a made up [C]line' });
    if (pasted) { delete s.std; await saveSong(s); }
  }, pasted);
  await openApp(page);
  await page.locator('.song-row', { hasText: 'Example Song One' }).locator('.edit-song-btn').click();
  await expect(ed(page)).toBeVisible();
}

test('one tap switches to the original and one tap goes back, each with its own drawings', async ({ page }) => {
  await openInEditSong(page);
  await expect(std(page, true)).toBeVisible();
  await page.evaluate(async () => {
    const { songById, saveSong } = await import('/js/store.js'), s = songById('song1');
    s.ann = { 0: { strokes: [{ id: 'd1', c: '#e53935', w: 0.004, p: [0.2, 0.6, 0.5, 0.6] }], texts: [] } };
    await saveSong(s);
  });
  await orig(page, false).click();
  await expect(orig(page, true)).toBeVisible();
  await expect(page.locator('.modal')).toHaveCount(0);
  let s = await saved(page, 'song1');
  expect(s.std.on).toBe(false);
  expect(s.pageCount).toBe(2);
  expect(s.ann[0]?.strokes ?? []).toHaveLength(0);
  await std(page, false).click();
  await expect(std(page, true)).toBeVisible();
  s = await saved(page, 'song1');
  expect(s.std.on).toBe(true);
  expect(s.chordpro.text).toContain('made up');
  expect(s.ann[0].strokes).toHaveLength(1);
});

test('tapping the sheet that is already on changes nothing', async ({ page }) => {
  await openInEditSong(page);
  const before = await saved(page, 'song1');
  await std(page, true).click();
  await expect(std(page, true)).toBeVisible();
  expect(await saved(page, 'song1')).toEqual(before);
});

test('two quick taps switch once and stay in Edit Song', async ({ page }) => {
  await openInEditSong(page);
  await orig(page, false).evaluate(b => { b.click(); b.click(); });
  await expect(orig(page, true)).toBeVisible();
  await expect(ed(page)).toHaveCount(1);
  expect((await saved(page, 'song1')).std.on).toBe(false);
});

test('Compare shows both sheets and keeps the standard sheet', async ({ page }) => {
  await openInEditSong(page);
  await ed(page).getByRole('button', { name: 'Compare with the original' }).click();
  await expect(page.locator('.ck-overlay')).toBeVisible();
  expect((await saved(page, 'song1')).std.on).toBe(true);
});

test('a song without a standard sheet offers Make standard; a pasted song has no switch', async ({ page }) => {
  await openInEditSong(page, { standard: false });
  await expect(orig(page, true)).toBeVisible();
  await ed(page).getByRole('button', { name: 'Make standard sheet' }).click();
  await expect(page.locator('.ck-overlay, .pc-modal').first()).toBeVisible();
  await openInEditSong(page, { pasted: true });
  await expect(ed(page).locator('.sheet-switch')).toHaveCount(0);
  await expect(ed(page).getByRole('button', { name: 'Edit standard' })).toBeVisible();
});

for (const [where, width, height] of [['iPad portrait', 834, 1194], ['smaller iPad portrait', 810, 1080], ['iPad landscape', 1194, 834], ['iPhone', 390, 844]]) test.describe(where, () => {
  test.use({ viewport: { width, height } });
  test('the switch is above the other tools, and no tools overlap', async ({ page }) => {
    await openInEditSong(page);
    for (const sheet of ['standard', 'original']) {
      if (sheet === 'original') { await orig(page, false).click(); await expect(orig(page, true)).toBeVisible(); }
      const all = [];
      for (const el of await ed(page).locator('.ed-rail').locator('.sheet-switch, .rail-btn, .rail-pages').all()) if (await el.isVisible()) all.push([await el.innerText(), await el.boundingBox()]);
      const sw = await ed(page).locator('.sheet-switch').boundingBox(), draw = await ed(page).getByRole('button', { name: 'Draw', exact: true }).boundingBox();
      expect(sw.y < draw.y || (Math.abs(sw.y - draw.y) < 12 && sw.x < draw.x), sheet).toBe(true);
      for (const [i, [a, r]] of all.entries()) {
        expect(r.x >= 0 && r.x + r.width <= width, `${sheet}: ${a} is on the screen`).toBe(true);
        for (const [b, q] of all.slice(i + 1)) expect(r.x + r.width <= q.x + 1 || q.x + q.width <= r.x + 1 || r.y + r.height <= q.y + 1 || q.y + q.height <= r.y + 1, `${sheet}: ${a} / ${b}`).toBe(true);
      }
    }
  });
});

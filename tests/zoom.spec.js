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
  await expect(page.locator('.play .pg')).toContainText('Page 1 of 2');
  await page.waitForTimeout(400);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.play .pg')).toContainText('Page 2 of 2');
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
  await expect(page.locator('.play .pg')).toContainText('Page 2 of 2');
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

test('Check: a pinch zooms both sheets together, and the pedal turns their pages', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.evaluate(async () => {
    const { songById } = await import('/js/store.js'), { pasteChords } = await import('/js/paste.js');
    const text = '[Verse]\n' + 'G        D\nMade up words here\n'.repeat(60);
    pasteChords(() => {}, null, { song: songById('song1'), text, notes: [] });
  });
  const lbl = page.locator('.ck-pglbl'), both = page.locator('.ck-page > canvas');
  await expect(lbl).toHaveText(/Page 1 of [2-9]/);
  await expect(both).toHaveCount(2);
  const before = await Promise.all([0, 1].map(i => both.nth(i).boundingBox()));
  await pinch(page, '.ck-page', [before[0].x + 120, before[0].y + 150]);
  await page.waitForTimeout(700);
  await expect(both).toHaveCount(2);
  let after;   // no size for an instant while the sharper pages go in: look again
  await expect.poll(async () => (after = await Promise.all([0, 1].map(i => both.nth(i).boundingBox()))).every(Boolean)).toBe(true);
  for (const i of [0, 1]) expect(after[i].width).toBeCloseTo(before[i].width * 2, 0);
  expect(after[0].x - before[0].x).toBeCloseTo(after[1].x - before[1].x, 0);
  expect(after[0].x - before[0].x).toBeCloseTo(-120, 0);

  await page.keyboard.press('ArrowRight');
  await expect(lbl).toHaveText(/Page 2 of/);
  await expect.poll(async () => Math.round((await both.nth(1).boundingBox())?.width)).toBe(Math.round(before[1].width));   // no size for an instant while the new page goes in: look again
  await page.waitForTimeout(200);
  await page.keyboard.press('ArrowLeft');
  await expect(lbl).toHaveText(/Page 1 of/);
  // closed: the pedal is free again
  await page.locator('.ck-overlay').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.ck-overlay')).toHaveCount(0);
});

test('Check: closing it while pages are still being drawn gives no error', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  for (const wait of [0, 5, 15, 30, 60]) {
    await page.evaluate(async () => {
      const { songById } = await import('/js/store.js'), { pasteChords } = await import('/js/paste.js');
      pasteChords(() => {}, null, { song: songById('song1'), text: '[Verse]\n' + 'G        D\nMade up words here\n'.repeat(60), notes: [] });
    });
    await expect(page.locator('.ck-page > canvas')).toHaveCount(2);
    await page.evaluate(async ms => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      if (ms) await new Promise(r => setTimeout(r, ms));
      [...document.querySelectorAll('.ck-btns .btn')].find(b => b.textContent === 'Cancel').click();
    }, wait);
    await expect(page.locator('.ck-overlay')).toHaveCount(0);
    await page.waitForTimeout(300);
  }
});   // the page itself fails the test if it reports an error

test('Check: the original keeps turning when the app lets go of that song in the background', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.evaluate(async () => {
    const { songById } = await import('/js/store.js'), { pasteChords } = await import('/js/paste.js');
    pasteChords(() => {}, null, { song: songById('song1'), text: '[Verse]\n' + 'G        D\nMade up words here\n'.repeat(60), notes: [] });
  });
  const original = page.locator('.ck-page').first().locator('canvas');
  await expect(original).toHaveCount(1);
  await page.waitForTimeout(300);
  await original.evaluate(c => { c.id = 'first-page'; });
  await page.evaluate(async () => (await import('/js/pdfrender.js')).forgetDoc('song1'));   // what reading its key does at the end
  await page.waitForTimeout(200);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#first-page')).toHaveCount(0);   // page 2 took its place
  await expect(original).toHaveCount(1);
});

// ‹ › stay on screen while zoomed, and pressing one turns the page at normal size (v1.71.0, Muz).
test('Check: the blue ‹ › stay put while zoomed, turn the page and go back to normal size', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.evaluate(async () => {
    const { songById } = await import('/js/store.js'), { pasteChords } = await import('/js/paste.js');
    pasteChords(() => {}, null, { song: songById('song1'), text: '[Verse]\n' + 'G        D\nMade up words here\n'.repeat(60), notes: [] });
  });
  const both = page.locator('.ck-page > canvas'), lbl = page.locator('.ck-pglbl'), btn = n => page.locator('.ck-overlay').getByRole('button', { name: n });
  await expect(lbl).toHaveText(/Page 1 of [2-9]/);
  await expect(both).toHaveCount(2);
  await page.waitForTimeout(200);
  const before = await both.first().boundingBox(), next = await btn('Next page').boundingBox();
  await pinch(page, '.ck-page', [before.x + 120, before.y + 150]);
  expect(await width(both.first())).toBeCloseTo(before.width * 2, 0);
  await page.locator('.ck-body').evaluate(b => b.dispatchEvent(new Event('scroll')));
  expect(await btn('Next page').boundingBox()).toEqual(next);
  await btn('Next page').click();
  await expect(lbl).toHaveText(/Page 2 of/);
  await expect.poll(async () => Math.round((await both.first().boundingBox())?.width)).toBe(Math.round(before.width));
  await expect(btn('Normal size')).toBeHidden();
  await pinch(page, '.ck-page', [before.x + 120, before.y + 150]);
  await expect(btn('Previous page')).toBeVisible();
  await btn('Normal size').click();
  expect(await width(both.first())).toBeCloseTo(before.width, 0);
  await expect(lbl).toHaveText(/Page 2 of/);
});

test('Play: the blue ‹ › stay while zoomed, turn the page at normal size, and moving the sheet from one does not turn it', async ({ page }) => {
  await play(page);
  const normal = await width(sheet(page)), next = page.locator('.play-btn.next'), at = await next.boundingBox();
  await pinch(page, '.play-stage', [400, 500]);
  await expect(next).toBeVisible();
  expect(await next.boundingBox()).toEqual(at);
  const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 80, y - 30, { steps: 4 });
  await next.dispatchEvent('pointerup', { clientX: x - 80, clientY: y - 30 });   // a finger's lift goes to where it landed
  await page.mouse.up();
  await expect(page.locator('.play .pg')).toContainText('Page 1 of 2');
  expect(await width(sheet(page))).toBeCloseTo(normal * 2, 0);
  await next.click();
  await expect(page.locator('.play .pg')).toContainText('Page 2 of 2');
  await page.waitForTimeout(300);
  await expect(page.locator('.zoom-pill')).toBeHidden();
  expect(await sheet(page).evaluate(c => c.style.transform)).not.toContain('scale');
});

// The small page buttons are gone: only the blue ones turn pages, and the page number stays (v1.71.0).
test('Edit Song and Check have one pair of page buttons', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.reload();
  await page.locator('.song-row .edit-song-btn').first().click();
  await expect(page.locator('.rail-page')).toHaveText(/Page 1 of 2/);
  await expect(page.getByRole('button', { name: /(Previous|Next) page/ })).toHaveCount(1);
  await page.locator('.ed-bigpg.right').click();
  await expect(page.locator('.rail-page')).toHaveText(/Page 2 of 2/);
  await page.locator('.rail-btn.done').click();
  await page.evaluate(async () => {
    const { songById } = await import('/js/store.js'), { pasteChords } = await import('/js/paste.js');
    pasteChords(() => {}, null, { song: songById('song1'), text: '[Verse]\n' + 'G        D\nMade up words here\n'.repeat(60), notes: [] });
  });
  await expect(page.locator('.ck-pglbl')).toHaveText(/Page 1 of [2-9]/);
  await expect(page.locator('.ck-nav button')).toHaveCount(0);
  await page.locator('.ck-bigpg.right').click();
  await expect(page.locator('.ck-pglbl')).toHaveText(/Page 2 of/);
});

// Compare with a different number of pages: the shorter sheet stays on its last page, never blank (v1.77.0, Muz).
for (const [name, lines, shorter, longer, head] of [
  ['original', 150, 0, 1, /ORIGINAL ENDS HERE \(PAGE 2\)/],
  ['standard sheet', 1, 1, 0, /STANDARD ENDS HERE \(PAGE 1\)/],
]) {
  test(`Compare: a shorter ${name} stays on its last page`, async ({ page }) => {
    await openApp(page);
    await restore(page, fixture('backup-v1.65.json'));
    await page.evaluate(async n => {
      const { songById } = await import('/js/store.js'), { pasteChords } = await import('/js/paste.js');
      pasteChords(() => {}, null, { song: songById('song1'), text: '[Verse]\n' + 'G        D\nMade up words here\n'.repeat(n), notes: [] });
    }, lines);
    const label = page.locator('.ck-pglbl'), next = page.locator('.ck-bigpg.right');
    const col = i => page.locator('.ck-col').nth(i);
    const picture = i => col(i).locator('canvas').evaluate(c => c.toDataURL());
    await expect(label).toHaveText(/^Page 1 of \d+$/);
    const total = Number((await label.textContent()).split(' of ')[1]), last = name === 'original' ? 2 : 1;
    expect(total).toBeGreaterThan(last);
    const turnTo = async n => {
      await next.click();
      await expect(label).toHaveText(`Page ${n} of ${total}`);
      await page.waitForTimeout(300);
      await expect(page.locator('.ck-none')).toHaveCount(0);   // nothing blank on any page
      if (n > last) await expect(col(shorter).locator('.ck-colhead')).toHaveText(head);
    };
    for (let n = 2; n <= last; n++) await turnTo(n);
    await page.waitForTimeout(500);
    await expect(col(shorter).locator('.ck-colhead')).not.toHaveText(head);
    const kept = await picture(shorter), before = await picture(longer);
    for (let n = last + 1; n <= total; n++) await turnTo(n);
    expect(await picture(shorter)).toBe(kept);
    expect(await picture(longer)).not.toBe(before);
    await expect(next).toBeHidden();
    await page.keyboard.press('ArrowLeft');   // the pedal still goes back one page at a time
    await expect(label).toHaveText(`Page ${total - 1} of ${total}`);
  });
}

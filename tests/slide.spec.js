import { test, expect, openApp, restore, fixture } from './helpers.js';

// Highlighting text with Shift slid the whole app off the screen on the iPad, and it stayed there (v1.73.1).
// The test engines have no on-screen keyboard and never slide by themselves, so both are pretended here:
// `keys` is how much of the screen the keyboard covers, and slide() moves the page as iPadOS does.
const SONG = ['[Verse]', ...Array.from({ length: 60 }, (_, i) => `[G]Made up line num[C]ber ${i} sings a[D]long`)].join('\n');
const WORDS = '.pc-text';

async function openWords(page, size) {
  await page.setViewportSize(size);
  await page.addInitScript(() => {
    const vv = new EventTarget(); let keys = 0;
    Object.defineProperties(vv, { height: { get: () => innerHeight - keys }, width: { get: () => innerWidth }, offsetTop: { value: 0 }, scale: { value: 1 } });
    Object.defineProperty(window, 'visualViewport', { value: vv });
    window.keyboard = px => { keys = px; vv.dispatchEvent(new Event('resize')); };
  });
  await openApp(page);
  await page.evaluate(async () => {
    document.body.append(Object.assign(document.createElement('div'), { style: 'height:3000px' }));   // room to slide
    (await import('/js/paste.js')).pasteChords(() => {});
  });
  await page.locator(WORDS).fill(SONG);
  await expect(page.locator('.pc-prev canvas').first()).toBeVisible();
}
const slide = (page, y) => page.evaluate(y => { document.scrollingElement.scrollTop = y; return window.scrollY; }, y);
const select = (page, a, b) => page.locator(WORDS).evaluate((t, [a, b]) => { t.focus(); t.setSelectionRange(a, b); }, [a, b]);
const box = page => page.locator(WORDS).evaluate(t => { const r = t.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height }; });

for (const [name, size, keys] of [
  ['iPad portrait, on-screen keyboard', { width: 834, height: 1194 }, 420],
  ['iPad landscape, on-screen keyboard', { width: 1194, height: 834 }, 440],
  ['iPad portrait, attached keyboard', { width: 834, height: 1194 }, 69],
  ['iPad landscape, attached keyboard', { width: 1194, height: 834 }, 69],
]) {
  test(`highlighting never leaves the app slid off the screen: ${name}`, async ({ page }) => {
    await openWords(page, size);
    await select(page, SONG.length - 6, SONG.length - 6);   // Muz: Shift with left and right, past the end of the last line
    await page.evaluate(k => keyboard(k), keys);
    for (let i = 0; i < 12; i++) await page.keyboard.press('Shift+ArrowRight');
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowLeft');
    const sel = () => page.locator(WORDS).evaluate(t => [t.selectionStart, t.selectionEnd]);
    const was = await sel();
    expect(was).toEqual([SONG.length - 6, SONG.length - 3]);
    expect(await slide(page, 600)).toBe(600);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    expect(await sel()).toEqual(was);   // still highlighted
  });
}

test('the words box stops above the on-screen keyboard, with the cursor in view, and grows back after', async ({ page }) => {
  await openWords(page, { width: 834, height: 1194 });
  const full = await box(page);
  await page.locator(WORDS).evaluate(t => { t.focus(); t.scrollTop = 0; const at = t.value.split('\n').slice(0, 28).join('\n').length; t.setSelectionRange(at, at); t.scrollTop = 0; });
  await page.evaluate(() => keyboard(420));
  const small = await box(page);
  expect(small.top).toBe(full.top);
  expect(small.bottom).toBeLessThanOrEqual(1194 - 420);
  expect(small.height).toBeGreaterThan(300);
  const bar = await page.locator('.pc-cur-bar').boundingBox();
  expect(bar.y).toBeGreaterThan(small.top);
  expect(bar.y + bar.height).toBeLessThan(small.bottom);
  await page.evaluate(() => keyboard(0));
  expect(await box(page)).toEqual(full);
});

test('the words box still stops above the keyboard while the repeat numbers are showing', async ({ page }) => {
  await openWords(page, { width: 834, height: 1194 });
  await select(page, 8, 60);
  await page.evaluate(() => keyboard(420));
  const before = await box(page);
  await page.getByRole('button', { name: /Repeat/ }).first().click();
  await expect(page.locator('.pc-times')).toBeVisible();
  const during = await box(page);
  expect(during.top).toBeGreaterThan(before.top);
  expect(during.bottom).toBeLessThanOrEqual(1194 - 420);
  await page.locator('.pc-times .btn', { hasText: '×4' }).click();
  await expect(page.locator('.pc-times')).toBeHidden();
  expect(await box(page)).toEqual(before);
});

test('a box low on the screen slides only far enough to clear the keyboard', async ({ page }) => {
  await openWords(page, { width: 834, height: 1194 });
  await page.evaluate(() => {
    const i = Object.assign(document.createElement('input'), { id: 'low', style: 'position:fixed;left:20px;top:1100px;height:40px;z-index:999' });
    document.body.append(i); i.focus({ preventScroll: true }); keyboard(420);
  });
  await slide(page, 900);
  // its bottom edge is at 1140 and the keyboard starts at 774
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1140 - 774 + 8);
});

test('Edit Song: Shift with an arrow highlights in a text box, and the pedal turns the page once typing ends', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.locator('#modeSw [data-m=full]').click();
  await page.locator('.song-row', { hasText: 'Example Song One' }).locator('.edit-song-btn').click();
  const ed = page.locator('.ed'), at = ed.locator('.rail-page');
  await expect(at).toHaveText('Page 1 of 2');
  await ed.getByRole('button', { name: 'Banner' }).click();
  const words = ed.locator('.banner-text');
  await words.fill('Watch the drummer');
  await words.evaluate(t => { t.focus(); t.setSelectionRange(5, 5); });
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Shift+ArrowRight'); await page.waitForTimeout(150); }
  await expect(at).toHaveText('Page 1 of 2');
  expect(await words.evaluate(t => [t.selectionStart, t.selectionEnd])).toEqual([5, 9]);
  await page.locator('.ed .rail-page').click();   // typing ends (v1.80.4: until then a plain arrow moves the cursor)
  await page.keyboard.press('ArrowRight');   // the pedal: no Shift
  await expect(at).toHaveText('Page 2 of 2');
});

// Safari scrolls the whole page when its own Shift + arrow stretches a highlight past the edge of what can be seen,
// even though the window is pinned (v1.79.1, Muz: the screen flashed). Here the words box runs off the bottom.
test('Shift with the arrows never moves the page, even with the last line out of sight', async ({ page }) => {
  await openWords(page, { width: 834, height: 1194 });
  await page.evaluate(() => {
    document.documentElement.style.cssText = document.body.style.cssText = 'overflow:visible;height:auto';
    document.querySelector('.modal-back').style.bottom = '-700px';
    Object.assign(document.querySelector('.pc-modal').style, { height: '1894px', maxHeight: 'none' });
    window.moves = []; addEventListener('scroll', () => { if (scrollY) moves.push(scrollY); });
  });
  await select(page, SONG.length - 6, SONG.length - 6);
  expect((await box(page)).bottom).toBeGreaterThan(1194);
  for (const k of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown']) { await page.keyboard.press('Shift+' + k); await page.waitForTimeout(60); }
  expect(await page.evaluate(() => [scrollY, ...moves])).toEqual([0]);
});

test('Shift with the arrows highlights as before, and the words box follows the moving end', async ({ page }) => {
  await openWords(page, { width: 834, height: 1194 });
  const at = () => page.locator(WORDS).evaluate(t => [t.selectionStart, t.selectionEnd]), press = async (k, n) => { for (let i = 0; i < n; i++) await page.keyboard.press(k); };
  const seen = () => page.locator(WORDS).evaluate(t => {   // the line at the moving end is inside the box
    const end = t.selectionDirection === 'backward' ? t.selectionStart : t.selectionEnd, cs = getComputedStyle(t), lh = parseFloat(cs.lineHeight);
    const top = parseFloat(cs.paddingTop) + (t.value.slice(0, end).split('\n').length - 1) * lh - t.scrollTop;
    return top > -1 && top + lh < t.clientHeight + 1;
  });
  const L = SONG.split('\n'), start = n => L.slice(0, n).join('\n').length + (n ? 1 : 0);
  await select(page, start(3) + 4, start(3) + 4);
  await press('Shift+ArrowRight', 3);
  expect(await at()).toEqual([start(3) + 4, start(3) + 7]);
  await press('Shift+ArrowLeft', 5);      // back past where it began
  expect(await at()).toEqual([start(3) + 2, start(3) + 4]);
  await press('Shift+ArrowRight', 2);
  await press('Shift+ArrowDown', 50);
  expect((await at())[0]).toBe(start(3) + 4);
  expect(SONG.slice(0, (await at())[1]).split('\n').length).toBe(54);
  expect(await seen()).toBe(true);
  await press('Shift+ArrowUp', 53);
  expect((await at())[1]).toBe(start(3) + 4);
  expect((await at())[0]).toBeLessThan(start(1));
  expect(await seen()).toBe(true);
  await page.keyboard.press('ArrowRight');   // a plain arrow still ends the highlight
  const [a, b] = await at(); expect(a).toBe(b);
});

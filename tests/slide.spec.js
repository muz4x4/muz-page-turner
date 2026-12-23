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

// v1.90.0, Muz: “Highlighting the words in the editor using arrow keys needs to work correctly like a normal text editor.”
// Safari forgot the column when the highlight passed a short or empty line.
test('Shift with the arrows works like any text editor: columns, words, ends of lines, and back again', async ({ page }) => {
  await openWords(page, { width: 834, height: 1194 });
  const T = ['[Verse]', 'A long made up line, 1st one', 'x', '', 'Another long made up line here', 'don’t stop 👍🏽 now'], text = T.join('\n');
  await page.locator(WORDS).fill(text);
  const start = n => T.slice(0, n).join('\n').length + (n ? 1 : 0);
  const at = () => page.locator(WORDS).evaluate(t => [t.selectionStart, t.selectionEnd, t.selectionStart === t.selectionEnd ? '' : t.selectionDirection]);
  const go = async (from, ...keys) => { await select(page, from, from); for (const k of keys) await page.keyboard.press('Shift+' + k); return at(); };
  const D = 'ArrowDown', U = 'ArrowUp', L = 'ArrowLeft', R = 'ArrowRight', a = start(1) + 20;
  expect(await go(a, D, D, D), 'down past the short lines, back in the same column').toEqual([a, start(4) + 20, 'forward']);
  expect(await go(a, D, D, D, U, U, U), 'and all the way back').toEqual([a, a, '']);
  expect(await go(start(4) + 20, U, U, U)).toEqual([start(1) + 20, start(4) + 20, 'backward']);
  expect(await go(a, D, R, D), 'a step sideways sets a new column').toEqual([a, start(4), 'forward']);
  expect(await go(a, R, R, R, L)).toEqual([a, a + 2, 'forward']);
  expect(await go(a, R, L, L)).toEqual([a - 1, a, 'backward']);
  expect(await go(start(0) + 3, U)).toEqual([0, 3, 'backward']);
  expect(await go(start(5) + 2, D)).toEqual([start(5) + 2, text.length, 'forward']);
  expect(await go(a, 'Alt+ArrowRight')).toEqual([a, start(1) + 24, 'forward']);
  expect(await go(a, 'Alt+ArrowLeft')).toEqual([start(1) + 15, a, 'backward']);
  expect(await go(start(5), 'Alt+ArrowRight'), 'don’t is one word').toEqual([start(5), start(5) + 5, 'forward']);
  expect(await go(a, 'Alt+ArrowUp')).toEqual([start(1), a, 'backward']);
  expect(await go(a, 'Alt+ArrowDown', 'Alt+ArrowDown')).toEqual([a, start(2) + 1, 'forward']);
  expect(await go(a, 'Meta+ArrowLeft')).toEqual([start(1), a, 'backward']);
  expect(await go(a, 'Meta+ArrowRight', L)).toEqual([a, start(1) + T[1].length - 1, 'forward']);
  expect(await go(a, 'Meta+ArrowUp')).toEqual([0, a, 'backward']);
  expect(await go(a, 'Meta+ArrowDown')).toEqual([a, text.length, 'forward']);
  expect(await go(a, 'Home', 'End')).toEqual([a, start(1) + T[1].length, 'forward']);
  expect(await go(start(5) + 11, R), 'an emoji is one letter').toEqual([start(5) + 11, start(5) + 15, 'forward']);
  // typing replaces what is highlighted, and a plain arrow ends it
  await go(a, 'Alt+ArrowRight'); await page.keyboard.type('Z');
  expect(await page.locator(WORDS).inputValue()).toBe(text.slice(0, a) + 'Z' + text.slice(start(1) + 24));
  await go(a, D, D); await page.keyboard.press(R);
  const [s, e] = await at(); expect(s).toBe(e);
});

test('a tap or a plain arrow forgets the old column, and a highlight made by hand is stretched from the right end', async ({ page }) => {
  await openWords(page, { width: 834, height: 1194 });
  const T = ['A long made up line', 'x', 'Another long line'];
  await page.locator(WORDS).fill(T.join('\n'));
  const at = () => page.locator(WORDS).evaluate(t => [t.selectionStart, t.selectionEnd]);
  await select(page, 12, 12); await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('ArrowRight');                       // at the end of the x
  expect(await at()).toEqual([21, 21]);
  await page.keyboard.press('Shift+ArrowDown');
  expect(await at()).toEqual([21, 23]);
  await page.locator(WORDS).evaluate(t => t.setSelectionRange(7, 11, 'backward'));
  await page.keyboard.press('Shift+ArrowRight');
  expect(await at()).toEqual([8, 11]);
  await page.locator(WORDS).evaluate(t => t.setSelectionRange(7, 11, 'forward'));
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await at()).toEqual([7, 10]);
});

// Muz: “If I am one start of line below and then go shift up I expect the whole line above to be highlighted. Not just from where the cursor was before.”
test('from the start of a line, Shift with Up or Down takes the whole line, however the cursor got there', async ({ page }) => {
  await openWords(page, { width: 834, height: 1194 });
  const T = ['A long made up line', 'Another long made up line', 'One more made up line', 'x'], start = n => T.slice(0, n).join('\n').length + (n ? 1 : 0);
  await page.locator(WORDS).fill(T.join('\n'));
  const at = () => page.locator(WORDS).evaluate(t => [t.selectionStart, t.selectionEnd]), press = async (...keys) => { for (const k of keys) await page.keyboard.press(k); };
  const tap = async (line, col) => {
    const [x, y] = await page.locator(WORDS).evaluate((t, [line, col]) => { const r = t.getBoundingClientRect(), c = getComputedStyle(t), g = document.createElement('canvas').getContext('2d'); g.font = c.font;
      return [r.x + parseFloat(c.paddingLeft) + 1 + parseFloat(c.borderLeftWidth) + g.measureText('x').width * col, r.y + parseFloat(c.paddingTop) + parseFloat(c.lineHeight) * (line + .5)]; }, [line, col]);
    await page.mouse.click(x, y);
  };
  const above = [start(1), start(2)], own = [start(2), start(3)];
  const ways = {
    'tapped': () => tap(2, 0),
    'tapped after going down from the middle of a line': async () => { await tap(0, 12); await press('ArrowDown', 'ArrowDown'); await tap(2, 0); },
    'tapped after a highlight from the middle of a line': async () => { await tap(0, 12); await press('Shift+ArrowDown', 'Shift+ArrowDown'); await tap(2, 0); },
    'walked there': async () => { await tap(1, 4); await press('ArrowDown', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft'); },
    'jumped there': async () => { await tap(1, 12); await press('ArrowDown', 'Meta+ArrowLeft'); },
    'put there without a tap or a key, as the iPad’s space bar does': async () => { await tap(1, 0); await press('Meta+ArrowRight', 'ArrowDown'); await select(page, start(2), start(2)); await page.waitForTimeout(50); },
  };
  for (const [how, go] of Object.entries(ways)) {
    await go(); expect(await at(), how).toEqual([start(2), start(2)]);
    await press('Shift+ArrowUp'); expect(await at(), how + ', up').toEqual(above);
    await press('Shift+ArrowDown'); expect(await at(), how + ', and back').toEqual([start(2), start(2)]);
    await go();
    await press('Shift+ArrowDown'); expect(await at(), how + ', down').toEqual(own);
  }
});

test('the arrows without Shift move like any text editor: columns, words, ends, and out of a highlight', async ({ page }) => {
  await openWords(page, { width: 834, height: 1194 });
  const T = ['A long made up line', 'x', '', 'Another long made up line'], text = T.join('\n'), start = n => T.slice(0, n).join('\n').length + (n ? 1 : 0);
  await page.locator(WORDS).fill(text);
  const at = () => page.locator(WORDS).evaluate(t => (t.selectionStart === t.selectionEnd ? t.selectionStart : [t.selectionStart, t.selectionEnd]));
  const go = async (a, b, ...keys) => { await select(page, a, b); for (const k of keys) await page.keyboard.press(k); return at(); };
  const D = 'ArrowDown', U = 'ArrowUp', L = 'ArrowLeft', R = 'ArrowRight';
  expect(await go(12, 12, D, D, D)).toBe(start(3) + 12);
  expect(await go(12, 12, D, D, D, U, U, U)).toBe(12);
  expect(await go(12, 12, D, 'Shift+' + D, 'Shift+' + D), 'the column carries on into a highlight').toEqual([start(1) + 1, start(3) + 12]);
  expect(await go(4, 9, L)).toBe(4);
  expect(await go(4, 9, R)).toBe(9);
  expect(await go(start(3) + 4, start(3) + 9, U, U, U), 'up goes from the start of a highlight').toBe(4);
  expect(await go(2, 6, D, D, D), 'down goes from its end').toBe(start(3) + 6);
  expect(await go(4, 4, U)).toBe(0);
  expect(await go(start(3) + 3, start(3) + 3, D)).toBe(text.length);
  expect(await go(start(1), start(1), L)).toBe(start(1) - 1);
  expect(await go(3, 3, 'Alt+' + R)).toBe(6);
  expect(await go(9, 9, 'Alt+' + L)).toBe(7);
  expect(await go(9, 9, 'Meta+' + L)).toBe(0);
  expect(await go(9, 9, 'Meta+' + R, D)).toBe(start(1) + 1);
  expect(await go(9, 9, 'Meta+' + D)).toBe(text.length);
  await expect(page.locator('.pc-cur-line')).toBeVisible();        // the thick cursor follows
});

test('Edit Song: when a highlight in a text box makes the browser scroll, the sheet moves by that much and taps still land', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.locator('.song-row', { hasText: 'Example Song One' }).locator('.edit-song-btn').click();
  await expect(page.locator('.ed .rail-page')).toHaveText('Page 1 of 2');
  await page.waitForTimeout(500);
  const top = () => page.locator('.ed .page-area').evaluate(e => e.getBoundingClientRect().top), was = await top();
  await page.locator('.ed .ed-stage').evaluate(s => { s.append(Object.assign(document.createElement('i'), { style: 'position:absolute;top:0;width:1px;height:' + (s.clientHeight + 90) + 'px' })); s.scrollTop = 40; });
  await expect.poll(() => page.locator('.ed .ed-stage').evaluate(s => s.scrollTop)).toBe(0);
  expect(await top()).toBeCloseTo(was - 40, 0);
});

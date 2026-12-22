import { test, expect, openApp } from './helpers.js';

// Tapping the sheet in the chord text window: the cursor must be in view and clearly marked (v1.67.1).
const SONG = ['[Verse]', ...Array.from({ length: 40 }, (_, i) => `[G]Made up line num[C]ber ${'abcdefghijklmnopqrstuvwxyz'[i % 26].repeat(3 + i % 4)} sings a[D]long and carries on for quite a lot of [Em]extra words zebra`)].join('\n');
const WORDS = '.pc-text', BAR = '.pc-cur-bar', LINE = '.pc-cur-line';

async function openWords(page, text = SONG) {
  await openApp(page);
  await page.evaluate(async () => (await import('/js/paste.js')).pasteChords(() => {}));
  await page.locator(WORDS).fill(text);
  await expect(page.locator('.pc-taphint')).toBeVisible();
  await expect(page.locator('.pc-prev canvas').first()).toBeVisible();
}
const cursor = page => page.locator(WORDS).evaluate(t => ({ at: t.selectionStart, end: t.selectionEnd, focused: document.activeElement === t }));
// Where the letter really is, measured from the box's own font.
const wanted = page => page.locator(WORDS).evaluate(t => {
  const cs = getComputedStyle(t), g = document.createElement('canvas').getContext('2d'), r = t.getBoundingClientRect();
  g.font = cs.font;
  const b = t.value.slice(0, t.selectionStart).split('\n');
  return { x: r.left + 1 + parseFloat(cs.paddingLeft) + g.measureText(b.at(-1)).width - t.scrollLeft,
    y: r.top + 1 + parseFloat(cs.paddingTop) + (b.length - .5) * parseFloat(cs.lineHeight) - t.scrollTop };
});
async function expectMarked(page) {
  await expect(page.locator(LINE)).toBeVisible();
  await expect(async () => {
    const w = await wanted(page), b = await page.locator(BAR).boundingBox(), box = await page.locator(WORDS).boundingBox();
    expect(Math.abs(b.x + b.width / 2 - w.x)).toBeLessThan(3);
    expect(Math.abs(b.y + b.height / 2 - w.y)).toBeLessThan(3);
    expect(b.x).toBeGreaterThan(box.x);
    expect(b.x + b.width).toBeLessThan(box.x + box.width);
    expect(b.y).toBeGreaterThan(box.y);
    expect(b.y + b.height).toBeLessThan(box.y + box.height);
  }).toPass({ timeout: 5000 });
}

for (const [name, size] of [['iPad portrait', { width: 820, height: 1180 }], ['iPad landscape', { width: 1180, height: 820 }], ['iPhone', { width: 390, height: 844 }]]) {
  test(`tapping the sheet marks the cursor, in view: ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await openWords(page);
    const c = page.locator('.pc-prev canvas').first(), b = await c.boundingBox();
    for (const [fx, fy] of [[.3, .3], [.8, .7]]) {
      await c.click({ position: { x: b.width * fx, y: b.height * fy } });
      const at = await cursor(page);
      expect(at.focused).toBe(true);
      expect(at.at).toBe(at.end);
      expect(at.at).toBeGreaterThan(0);
      await expectMarked(page);
    }
  });
}

test('the mark follows typing, scrolling and text size, and goes when the box is left', async ({ page }) => {
  await openWords(page);
  await page.locator(WORDS).evaluate(t => { t.focus(); t.setSelectionRange(30, 30); t.scrollTop = 0; t.scrollLeft = 0; });
  await expectMarked(page);
  await page.keyboard.type('new');
  expect((await cursor(page)).at).toBe(33);
  await expectMarked(page);
  await page.locator(WORDS).evaluate(t => { t.scrollLeft = 40; });
  await expectMarked(page);
  await page.getByRole('button', { name: 'Bigger text' }).click();
  await page.locator(WORDS).evaluate(t => t.focus());
  await expectMarked(page);
  // a selection already shows itself
  await page.locator(WORDS).evaluate(t => t.setSelectionRange(2, 8));
  await expect(page.locator(LINE)).toBeHidden();
  await page.locator(WORDS).evaluate(t => t.setSelectionRange(8, 8));
  await expect(page.locator(LINE)).toBeVisible();
  await page.locator('.pc-names input').first().focus();
  await expect(page.locator(LINE)).toBeHidden();
});

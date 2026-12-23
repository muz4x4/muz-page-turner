import { test, expect, openApp } from './helpers.js';

// After a while in Edit Words, Edit Song showed the graphics on a blank white page (v1.90.0, Muz). An iPad only has so
// much memory for pictures, and Edit Words kept every picture of the sheet it had ever drawn. Past the limit nothing more
// can be drawn. The song itself was never touched.
test.describe.configure({ retries: 0 });
const LINES = Array.from({ length: 32 }, (_, i) => `[G]Made up line [D]number ${i}`).join('\n');

// pictureLimit: how many MB of pictures the pretend iPad can hold. As on the real one, a picture counts until its size is set to 0.
async function openSong(page) {
  await page.setViewportSize({ width: 1366, height: 1024 });
  await page.addInitScript(() => {
    localStorage.setItem('mpt.stdRedraw', '999');   // a new app draws its standard sheets once more in the background: not part of this
    const all = new Set(), real = HTMLCanvasElement.prototype.getContext;
    window.pictureMB = () => { let n = 0; for (const c of all) n += c.width * c.height * 4 / 1048576; return n; };
    window.pictureLimit = 1e6;
    HTMLCanvasElement.prototype.getContext = function (...a) {
      if (!all.has(this) && window.pictureMB() + this.width * this.height * 4 / 1048576 > window.pictureLimit) return null;
      all.add(this);
      return real.apply(this, a);
    };
  });
  await openApp(page);
  const id = await page.evaluate(async lines => {
    const { PDFDocument } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js'), { addSongFromPdf } = await import('/js/store.js'), { applyStandard } = await import('/js/standard.js');
    const d = await PDFDocument.create(); d.addPage([595, 842]).drawText('Made up original', { x: 60, y: 760 });
    const s = await addSongFromPdf('Made up', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
    await applyStandard(s, { text: '{title: Made up}\n' + lines, opts: { size: 'm', cols: 1 } }, { 0: { texts: [{ id: 't', x: 0.55, y: 0.6, t: 'Riff', c: '#e03a3a', s: 0.04, halo: true }] } }, { orig: { pc: 7, minor: false }, set: true });
    return s.id;
  }, LINES);
  await openApp(page);
  await page.locator('.song-row', { hasText: 'Made up' }).locator('.edit-song-btn').click();
  await expect(page.locator('.ed .rail-page')).toHaveText('Page 1 of 2');
  await expectSheet(page);
  return id;
}
// how many dark dots the sheet itself has in Edit Song, without the graphics
const words = page => page.locator('.ed .page-area canvas').first().evaluate(c => {
  if (!c.width || !c.height) return 0;
  const x = c.getContext('2d'); if (!x) return 0;
  const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] + d[i + 1] + d[i + 2] < 300) n++;
  return n;
});
const expectSheet = page => expect.poll(() => words(page), { timeout: 8000 }).toBeGreaterThan(2000);
const editWords = async page => { await page.locator('.ed').getByRole('button', { name: 'Edit Words' }).click(); await expect(page.locator('.pc-prev canvas').first()).toBeVisible(); };
async function type(page, times) {
  const box = page.locator('.pc-text');
  for (let k = 0; k < times; k++) {
    const was = await page.locator('.pc-prev canvas').first().evaluateHandle(c => c);
    await box.evaluate((t, k) => { t.value += `\nExtra [A]made up ${k}`; t.dispatchEvent(new Event('input', { bubbles: true })); }, k);
    await expect.poll(() => was.evaluate(c => c.isConnected)).toBe(false);
  }
}

const save = page => page.getByRole('button', { name: 'Save changes' }).click();
const cancel = async (page, changed = false) => {
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  if (changed) await page.getByRole('button', { name: 'Drop it' }).click();
};
for (const [how, leave] of [['Save', save], ['Cancel', cancel]]) {
  test(`a long time in Edit Words, then ${how}: the sheet still shows`, async ({ page }) => {
    await openSong(page);
    const before = await page.evaluate(() => window.pictureMB());
    await editWords(page);
    await type(page, 16);
    await page.evaluate(() => { window.pictureLimit = 60; });   // MB: room for several screens
    await leave(page, true);
    await expect(page.locator('.ed .rail-page')).toHaveText(how === 'Save' ? /^Page 1 of/ : 'Page 1 of 2');
    await expectSheet(page);
    await expect(page.locator('.ed-nopage')).toBeHidden();
    expect(await page.evaluate(() => window.pictureMB())).toBeLessThan(before * 2 + 10);
  });
}

test('going in and out of Edit Words and Compare leaves no pictures behind', async ({ page }) => {
  await openSong(page);
  const used = [];
  for (let k = 0; k < 5; k++) {
    await editWords(page); await cancel(page); await expectSheet(page);
    await page.locator('.ed').getByRole('button', { name: 'Compare with the original' }).click();
    await expect(page.locator('.ck-col canvas')).toHaveCount(2);
    await page.locator('.ck-overlay').getByRole('button', { name: 'Cancel' }).click();
    await expectSheet(page);
    used.push(await page.evaluate(() => window.pictureMB()));
  }
  expect(used[4]).toBeLessThan(used[0] + 3);
});

test('a sheet that can’t be drawn is tried again by itself', async ({ page }) => {
  await openSong(page);
  await editWords(page);
  await page.evaluate(() => { window.pictureLimit = 0; setTimeout(() => { window.pictureLimit = 1e6; }, 900); });
  await cancel(page);
  await expectSheet(page);
  await expect(page.locator('.ed-nopage')).toBeHidden();
});

test('a sheet that still can’t be drawn says so, says the song is saved, and Try again draws it', async ({ page }) => {
  const id = await openSong(page);
  const stored = () => page.evaluate(async i => { const { db } = await import('/js/db.js'); return [(await db.get('songs', i)).chordpro.text, (await db.get('pdfs', i)).data.byteLength]; }, id);
  const was = await stored();
  await editWords(page);
  await page.evaluate(() => { window.pictureLimit = 0; });
  await cancel(page);
  await expect(page.locator('.ed-nopage')).toBeVisible();
  await expect(page.locator('.ed-nopage')).toContainText('Your song is still saved');
  expect(await stored()).toEqual(was);
  await page.evaluate(() => { window.pictureLimit = 1e6; });
  await page.locator('.ed-nopage').getByRole('button', { name: 'Try again' }).click();
  await expectSheet(page);
  await expect(page.locator('.ed-nopage')).toBeHidden();
});

// The iPad ignores being put back while the keyboard is going down, and says nothing more afterwards.
test('leaving Edit Words with the app slid up puts it back once the keyboard has gone', async ({ page }) => {
  await openSong(page);
  await editWords(page);
  await page.locator('.pc-text').focus();
  await page.evaluate(() => {
    document.body.append(Object.assign(document.createElement('div'), { style: 'height:3000px' }));   // room to slide
    const real = window.scrollTo.bind(window), el = document.scrollingElement, top = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
    window.goingDown = true;
    window.scrollTo = (...a) => { if (!window.goingDown) real(...a); };
    Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => top.get.call(el), set: v => { if (!window.goingDown) top.set.call(el, v); } });
    window.slide = y => top.set.call(el, y);
  });
  await page.evaluate(() => { window.slide(55); });
  await cancel(page);
  await page.evaluate(() => new Promise(r => setTimeout(() => { window.goingDown = false; r(); }, 300)));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

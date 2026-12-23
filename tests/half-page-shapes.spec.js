import { test, expect, openApp } from './helpers.js';

// Half page on page shapes other than A4 (half-page.spec.js walks the A4 one): no line may be skipped.
// Walks through a page press by press and adds up the parts of it that were on the screen.
const SCREENS = { 'iPad 11': [1194, 834], 'iPad 10.2': [1080, 810], 'iPad 9.7': [1024, 768], iPhone: [844, 390] };
const PAGES = { A4: [595, 842], Letter: [612, 792], 'a tall scan': [500, 1000], 'a wide sheet': [842, 595] };
for (const [device, [width, height]] of Object.entries(SCREENS)) test(`Half page on ${device}, sideways: every part of every page is shown, with a line repeated`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await openApp(page);
  for (const [shape, size] of Object.entries(PAGES)) for (const banner of ['', 'Capo 2, watch the ending']) {
    const what = `${shape}${banner ? ' with a banner' : ''}`;
    await page.evaluate(async ([size, banner]) => {
      const { PDFDocument } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
      const { addSongFromPdf } = await import('/js/store.js');
      const d = await PDFDocument.create();
      d.addPage(size); d.addPage(size);
      const s = await addSongFromPdf('Made up', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
      s.banner.text = banner;
      (await import('/js/play.js')).startPlay([s.id], { title: 'Example' });
    }, [size, banner]);
    await expect(page.locator('.play canvas').first()).toBeVisible();
    const pg = page.locator('.play .pg'), shown = [];
    await expect(pg).toContainText('Page 1 of 2');
    for (let n = 0; n < 8 && (await pg.innerText()).includes('Page 1'); n++) {
      await page.waitForTimeout(450);   // the page slides to its place
      shown.push(await page.evaluate(() => {
        const s = document.querySelector('.play-stage').getBoundingClientRect(), all = [...document.querySelectorAll('.play canvas')].filter(c => c.offsetParent && !c.hidden);
        const c = all.map(x => x.getBoundingClientRect()).sort((a, b) => b.height * b.width - a.height * a.width)[0];
        return [Math.max(0, (s.top - c.top) / c.height), Math.min(1, (s.bottom - c.top) / c.height)];
      }));
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(200);
    }
    expect(shown[0][0], `${what}: starts at the top`).toBeLessThan(0.005);
    expect(shown.at(-1)[1], `${what}: reaches the bottom`).toBeGreaterThan(0.995);
    for (let k = 1; k < shown.length; k++) expect(shown[k - 1][1] - shown[k][0], `${what}: press ${k} repeats a strip`).toBeGreaterThan(0.01);
    await page.keyboard.press('Escape');
    await page.locator('.play-exit').click();
  }
});

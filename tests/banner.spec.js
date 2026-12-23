import { test, expect, openApp } from './helpers.js';

// The banner sits right above the first printing on the page (v1.73.0), and never on top of anything.
// Made-up A4 pages: `top` = blank points above a black block that runs across the page.
async function addSheet(page, { top = 60, edge = false, ann = {}, banner = 'Capo 2, watch the ending', pages = 1 } = {}) {
  return page.evaluate(async ([top, edge, ann, banner, pages]) => {
    const { PDFDocument, rgb } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
    const { addSongFromPdf, saveSong } = await import('/js/store.js');
    const d = await PDFDocument.create();
    for (let i = 0; i < pages; i++) {
      const p = d.addPage([595, 842]);
      p.drawRectangle({ x: 60, y: 842 - top - 20, width: 475, height: 20, color: rgb(0, 0, 0) });
      p.drawRectangle({ x: 60, y: 30, width: 475, height: 20, color: rgb(0, 0, 0.8) });   // the last line
      if (edge) p.drawRectangle({ x: 0, y: 0, width: 6, height: 842, color: rgb(0.8, 0.8, 0.8) });   // a scan's grey edge
    }
    const s = await addSongFromPdf('Made up', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
    s.banner = { text: banner, color: '#f5a623', size: 'm', allPages: true };
    s.ann = ann;
    await saveSong(s);
    return s.id;
  }, [top, edge, ann, banner, pages]);
}
const play = (page, id) => page.evaluate(async i => (await import('/js/play.js')).startPlay([i], { title: 'Example' }), id);

// Rows of a picture, in A4 points (595 across), where each colour starts and ends.
const COLOURS = `({
  amber: (r, g, b) => r > 235 && g > 150 && g < 180 && b < 60, black: (r, g, b) => r < 40 && g < 40 && b < 40,
  blue: (r, g, b) => r < 40 && g < 40 && b > 180, red: (r, g, b) => r > 200 && g < 60 && b < 60 })`;
const rows = (canvas) => canvas.evaluate(readRows, COLOURS);
function readRows(c, colours) {
  const T = eval(colours), out = {}, d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, u = 595 / c.width;
  // looked for between 100 and 500 points across; red anywhere
  for (const [name, is] of Object.entries(T)) for (let y = 0; y < c.height; y++) for (let x = name === 'red' ? 0 : Math.round(100 / u); x < (name === 'red' ? c.width : Math.round(500 / u)); x += 2) {
    const k = (y * c.width + x) * 4;
    if (is(d[k], d[k + 1], d[k + 2])) { (out[name] = out[name] || [y * u, 0])[1] = (y + 1) * u; if (name !== 'black') break; }
  }
  // black: the block, not the banner's words
  let run = 0; out.black = null;
  for (let y = 0; y < c.height; y++) { const k = (y * c.width + Math.round(530 / u)) * 4; if (T.black(d[k], d[k + 1], d[k + 2])) { out.black = out.black || [y * u, 0]; out.black[1] = (y + 1) * u; run++; } }
  return { ...out, height: c.height * u };
}
const shown = async page => { await expect(page.locator('.play canvas').first()).toBeVisible(); return rows(page.locator('.play canvas').first()); };

for (const top of [30, 60, 150]) test(`the first line starts right under the banner, ${top} points of blank margin`, async ({ page }) => {
  await openApp(page);
  await play(page, await addSheet(page, { top }));
  const r = await shown(page);
  const gap = r.black[0] - r.amber[1];
  expect(gap, 'clear of the printing').toBeGreaterThan(3);
  expect(gap, 'only a sliver of white').toBeLessThan(9);
  expect(r.black[1] - r.black[0], 'the whole first line shows').toBeGreaterThan(18);
  expect(r.amber[0], 'the whole banner shows').toBeGreaterThan(5);
  expect(r.height - r.blue[1], 'the bottom of the page is all there').toBeGreaterThan(28);
});

test('a scan with a grey edge keeps the banner above the page', async ({ page }) => {
  await openApp(page);
  await play(page, await addSheet(page, { edge: true }));
  const r = await shown(page);
  expect(r.height - 842, 'the page is all there, below the banner').toBeGreaterThanOrEqual(r.amber[1] + 3);
});

test('a drawing or text box in the top margin is never covered', async ({ page }) => {
  await openApp(page);
  for (const ann of [{ strokes: [{ c: '#ff0000', w: 0.007, p: [0.3, 0.05, 0.5, 0.03] }], texts: [] },
    { strokes: [], texts: [{ id: 't', x: 0.3, y: 0.03, t: 'MMMM', c: '#ff0000', s: 0.03, halo: true }] }]) {
    await play(page, await addSheet(page, { top: 150, ann: { 0: ann } }));
    const r = await shown(page);
    expect(r.red[0] - r.amber[1]).toBeGreaterThan(3);
    expect(r.black[0] - r.red[0], 'it stays where it was put').toBeGreaterThan(100);
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.querySelector('.play-exit').click());
    await expect(page.locator('.play')).toHaveCount(0);
  }
});

test('a page without a banner is not changed', async ({ page }) => {
  await openApp(page);
  await play(page, await addSheet(page, { banner: '' }));
  const r = await shown(page);
  expect(Math.abs(r.height - 842)).toBeLessThan(2);
  expect(Math.abs(r.black[0] - 60)).toBeLessThan(2);
});

test('the saved PDF has the banner in the same place as the screen', async ({ page }) => {
  await openApp(page);
  for (const top of [30, 150]) {
    const id = await addSheet(page, { top, ann: { 0: { strokes: [{ c: '#ff0000', w: 0.007, p: [0.3, 0.5, 0.5, 0.5] }], texts: [] } } });
    await page.evaluate(async i => {
      const { songById } = await import('/js/store.js'), { exportAnnotatedPdf } = await import('/js/export.js'), { openBytes, drawPage } = await import('/js/pdfrender.js');
      const { canvas } = await drawPage(await openBytes((await exportAnnotatedPdf(songById(i))).slice().buffer), 1, 595);
      canvas.id = 'saved'; const o = document.getElementById('saved'); if (o) o.remove(); document.body.append(canvas);
    }, id);
    const pdf = await rows(page.locator('#saved'));
    await play(page, id);
    const seen = await shown(page);
    for (const c of ['amber', 'black', 'red', 'blue']) for (const k of [0, 1]) expect(Math.abs(pdf[c][k] - seen[c][k]), `${c} with ${top}`).toBeLessThan(3);
    await page.evaluate(() => document.querySelector('.play-exit').click());
  }
});

test('when the sheet is swapped, the banner is placed for the new one', async ({ page }) => {
  await openApp(page);
  const id = await addSheet(page, { top: 150 });
  await play(page, id);
  await shown(page);
  await page.evaluate(() => document.querySelector('.play-exit').click());
  await page.evaluate(async i => {
    const { songById } = await import('/js/store.js'), { applyStandard } = await import('/js/standard.js');
    await applyStandard(songById(i), { text: '{title: Example Song One}\n[Am]a made up [C]line' });
  }, id);
  const both = async () => { const c = page.locator('.play canvas').first(); await expect(c).toBeVisible(); return c.evaluate(c => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, u = 595 / c.width; let last = 0, first = 0;
    const row = (y, is) => { for (let x = 0; x < c.width; x++) { const k = (y * c.width + x) * 4; if (is(d[k], d[k + 1], d[k + 2])) return true; } return false; };
    for (let y = 0; y < 200 / u; y++) if (row(y, (r, g, b) => r > 235 && g > 150 && g < 180 && b < 60)) last = y + 1;
    for (let y = last; y < c.height && !first; y++) if (row(y, (r, g, b) => r < 120 && g < 120 && b < 120)) first = y;
    return (first - last) * u;
  }); };
  await play(page, id);
  const gap = await both();
  expect(gap).toBeGreaterThan(3); expect(gap).toBeLessThan(9);
});

test('Edit Song shows the banner in the same place, and it makes room for a text box dragged up to it', async ({ page }) => {
  await openApp(page);
  const id = await addSheet(page, { top: 150, ann: { 0: { strokes: [], texts: [{ id: 't', x: 0.4, y: 0.4, t: 'Riff', c: '#ff0000', s: 0.03, halo: true }] } } });
  await page.evaluate(async i => {
    const box = document.createElement('div'); document.body.append(box);
    const { songById } = await import('/js/store.js');
    (await import('/js/editor.js')).openEditor(box, songById(i), { onDone() {} });
  }, id);
  // in A4 points: how far the page's own top is above (below 0: under or past) the banner's bottom edge
  const place = () => page.evaluate(() => {
    const b = document.querySelector('.ed .banner-cv').getBoundingClientRect(), a = document.querySelector('.ed .page-area').getBoundingClientRect(), t = document.querySelector('.ed .tbox').getBoundingClientRect(), u = 595 / a.width;
    return { ink: (a.top - b.bottom) * u + 150, text: (t.top - b.bottom) * u, bottom: b.bottom, tx: t.left + t.width / 2, ty: t.top + t.height / 2 };
  });
  await expect(page.locator('.ed .tbox')).toBeVisible();
  await expect.poll(async () => { const p = await place(); return p.ink > 3 && p.ink < 9; }).toBe(true);
  const before = await place();
  await page.locator('.ed').getByRole('button', { name: 'Text', exact: true }).click();
  await page.mouse.click(before.tx, before.ty);
  const at = await place();
  await page.mouse.move(at.tx, at.ty);
  await page.mouse.down();
  await page.mouse.move(at.tx, at.ty - 40, { steps: 4 });
  await page.mouse.move(at.tx, at.bottom - 15, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await place()).text, 'the banner has moved up, clear of the text').toBeGreaterThan(0);
  expect((await place()).ink).toBeGreaterThan(20);
  await page.locator('.ed .rail-btn', { hasText: 'Undo' }).click();
  await expect.poll(async () => (await place()).ink).toBeLessThan(9);
});

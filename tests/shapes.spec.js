import { test, expect, openApp, restore, fixture, makeBackup } from './helpers.js';

// Edit Song, v1.88.0 (Muz): copy anything on the sheet, curve an arrow, and draw circles and ellipses.
const RING = { c: '#e03a3a', w: 0.0035, p: [] };
for (let a = 0; a <= 6.3; a += 0.3) RING.p.push(+(0.5 + 0.1 * Math.cos(a)).toFixed(5), +(0.25 + 0.07 * Math.sin(a)).toFixed(5));
const ARROW = { id: 'a', arrow: true, c: '#1f4fd8', w: 0.007, p: [0.3, 0.5, 0.7, 0.5] };
const TEXT = { id: 't', x: 0.3, y: 0.62, t: 'Riff', c: '#111111', s: 0.03, halo: true };
const BEAT = { id: 'b', x: 0.3, y: 0.75, s: 0.02, c: '#111111', box: false, sig: true, ts: [4, 4], grp: null, pick: 1, bars: [[{ d: 'q' }], [{ d: 'q' }, { d: 'q' }, { d: 'h' }]] };
const KINDS = [['a drawing', 'strokes', RING, [0.6, 0.25]], ['an arrow', 'strokes', ARROW, [0.45, 0.5]], ['a text box', 'texts', TEXT, [0.32, 0.63]], ['a beat', 'beats', BEAT, [0.36, 0.765]]];

async function openEditor(page, { ann = {}, banner = null, tool = 'select', pages = 2 } = {}) {
  await page.addInitScript(t => { if (!localStorage.getItem('mpt.editorPrefs')) localStorage.setItem('mpt.editorPrefs', JSON.stringify({ mode: 'draw', fitV2: 1, drawTool: t, fingerDraw: false })); }, tool);
  await openApp(page);
  const id = await page.evaluate(async ({ ann, banner, pages }) => {
    const { PDFDocument } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js'), { addSongFromPdf, saveSong } = await import('/js/store.js');
    const d = await PDFDocument.create(); for (let k = 0; k < pages; k++) d.addPage([595, 842]).drawText('Made up', { x: 60, y: 800 });
    const s = await addSongFromPdf('Made up', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
    s.ann = ann; if (banner) s.banner = banner;
    await saveSong(s);
    const el = document.createElement('div'); document.body.append(el);
    (await import('/js/editor.js')).openEditor(el, s, { onDone() {} });
    return s.id;
  }, { ann, banner, pages });
  await expect(page.locator('.ed .rail-page')).toHaveText(`Page 1 of ${pages}`);
  // Reading where the first page's printing starts can hold a Safari that has only just started up for more than half a
  // second. The banner and beats are drawn again right after it, so wait for that first.
  await page.evaluate(async i => (await import('/js/pdfrender.js')).readyBanner(await (await import('/js/db.js')).db.get('songs', i), 0), id);
  await page.evaluate(() => new Promise(done => {      // Safari draws the page again a moment after opening
    let t = setTimeout(end, 500);
    const seen = new MutationObserver(() => { clearTimeout(t); t = setTimeout(end, 500); });
    function end() { seen.disconnect(); done(); }
    seen.observe(document.querySelector('.ed .page-wrap'), { childList: true, subtree: true, attributes: true });
  }));
  return id;
}
const saved = (page, id) => page.evaluate(async i => { const s = await (await import('/js/db.js')).db.get('songs', i); return { ann: s.ann, banner: s.banner }; }, id);
const strokes = async (page, id) => ((await saved(page, id)).ann[0] || {}).strokes || [];
const at = async (page, x, y) => { const r = await page.locator('.ed .page-area').boundingBox(); return [r.x + r.width * x, r.y + r.height * y]; };
const tap = async (page, x, y) => page.mouse.click(...await at(page, x, y));
const middle = async loc => { const r = await loc.boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
async function pull(page, a, b) { await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps: 4 }); await page.mouse.move(...b, { steps: 4 }); await page.mouse.up(); }
const drag = async (page, from, to) => pull(page, await at(page, ...from), await at(page, ...to));
const nudge = async (page, loc, dx, dy) => { const m = await middle(loc), r = await page.locator('.ed .page-area').boundingBox(); await pull(page, m, [m[0] + dx * r.width, m[1] + dy * r.height]); };
const undo = page => page.locator('.ed .rail-btn', { hasText: 'Undo' }).click();
const copy = page => page.getByRole('button', { name: 'Copy it' });
// the tools: always there sideways, behind the Draw button upright
const opts = async page => { const o = page.locator('.ed .rail-opts:visible, .ed-panel:visible'); if (!await o.count()) await page.locator('.ed .rail-btn', { hasText: 'Draw' }).first().click(); return o.first(); };
const box = p => { const xs = p.filter((n, k) => !(k % 2)), ys = p.filter((n, k) => k % 2); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
const near = (list, d = 2) => list.map(n => expect.closeTo(n, d));

for (const [what, kind, item, spot] of KINDS) test(`Copy makes another ${what.replace(/^an? /, '')}, which has nothing to do with the first`, async ({ page }) => {
  const id = await openEditor(page, { ann: { 0: { strokes: [RING, ARROW], texts: [TEXT], beats: [BEAT] } } });
  const list = async (n = 0) => ((await saved(page, id)).ann[n] || {})[kind] || [];
  await tap(page, ...spot);
  await copy(page).click();
  await expect.poll(async () => (await list()).length).toBe(kind === 'strokes' ? 3 : 2);
  let twin = (await list()).at(-1);
  expect((await list()).slice(0, -1), 'the first is untouched').toEqual(kind === 'strokes' ? [RING, ARROW] : [item]);
  if (item.id) expect(twin.id).not.toBe(item.id);
  const same = ({ id, x, y, p, ...rest }) => rest;
  expect(same(twin)).toEqual(same(item));
  expect(twin.p || [twin.x, twin.y], 'beside it, not on top of it').not.toEqual(item.p || [item.x, item.y]);
  // it is the selected one: it goes to page 2 and the first one stays
  await page.getByRole('button', { name: 'Move to page 2' }).click();
  await expect.poll(async () => (await list(1)).length).toBe(1);
  expect(await list()).toEqual(kind === 'strokes' ? [RING, ARROW] : [item]);
  await undo(page); await undo(page);
  await expect.poll(async () => [(await list()).length, (await list(1)).length]).toEqual([kind === 'strokes' ? 2 : 1, 0]);
});

test('a beat on the banner is copied onto the page, on a song with one page too', async ({ page }) => {
  const id = await openEditor(page, { pages: 1, banner: { text: 'Count in 4', color: '#f5a623', size: 'm', allPages: false, beats: [{ ...BEAT, x: 0.5, y: 0 }] } });
  await page.mouse.click(...await middle(page.locator('.ed .beat')));
  await copy(page).click();
  await expect.poll(async () => { const s = await saved(page, id); return [s.banner.beats.length, ((s.ann[0] || {}).beats || []).length]; }).toEqual([1, 1]);
  const [cover, twin] = [await page.locator('.ed .banner-cv').boundingBox(), await page.locator('.ed .beat.sel').boundingBox()];
  expect(twin.y).toBeGreaterThan(cover.y + 10);
  await undo(page);
  await expect.poll(async () => { const s = await saved(page, id); return [s.banner.beats.length, ((s.ann[0] || {}).beats || []).length]; }).toEqual([1, 0]);
});

for (const [shape, size] of [['iPad', { width: 820, height: 1180 }], ['iPad sideways', { width: 1180, height: 820 }], ['iPhone', { width: 390, height: 844 }]])
  test(`an arrow already on the sheet is curved, moved, and made straight again: ${shape}`, async ({ page }) => {
    await page.setViewportSize(size);
    const id = await openEditor(page, { ann: { 0: { strokes: [ARROW], texts: [] } } }), bend = page.locator('.ed .pick-bend'), p = async () => (await strokes(page, id))[0].p;
    await tap(page, 0.45, 0.5);
    await nudge(page, bend, 0, 0.1);
    await expect.poll(p).toEqual(near([0.3, 0.5, 0.7, 0.5, 0.5, 0.6]));
    await tap(page, 0.05, 0.9); await expect(bend).toBeHidden();
    await tap(page, 0.5, 0.5); await expect(bend, 'nothing where the straight one was').toBeHidden();
    await tap(page, 0.5, 0.6); await expect(bend).toBeVisible();
    await drag(page, [0.5, 0.6], [0.5, 0.7]);                     // held by its curve, all of it moves
    await expect.poll(p).toEqual(near([0.3, 0.6, 0.7, 0.6, 0.5, 0.7]));
    await drag(page, [0.7, 0.6], [0.7, 0.4]);                     // an end moves and it stays a curve
    await expect.poll(async () => (await p()).slice(0, 4)).toEqual(near([0.3, 0.6, 0.7, 0.4]));
    expect(await p()).toHaveLength(6);
    await undo(page);
    await expect.poll(p).toEqual(near([0.3, 0.6, 0.7, 0.6, 0.5, 0.7]));
    await tap(page, 0.5, 0.7);
    await nudge(page, bend, 0, -0.1);
    await expect.poll(p).toEqual(near([0.3, 0.6, 0.7, 0.6]));     // straight, as if it never was curved
  });

test('a thin arrow has a small head and a thick one keeps the head it had, curved or not', async ({ page }) => {
  await openApp(page);
  expect(await page.evaluate(async a => {
    const { arrowShape } = await import('/js/annot.js'), wide = s => Math.round(Math.hypot(s.left[0] - s.right[0], s.left[1] - s.right[1]));
    return [0.0035, 0.007].flatMap(w => [a.p, [...a.p, 0.5, 0.6]].map(p => wide(arrowShape({ ...a, w, p }, 1000, 1000))));
  }, ARROW)).toEqual([18, 18, 36, 36]);
});

for (const [tool, name, round] of [['circle', 'Circle', true], ['oval', 'Ellipse', false]]) test(`${name}: drawn corner to corner, moved, sized, recoloured, rubbed out and deleted`, async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  const id = await openEditor(page), o = await opts(page), area = await page.locator('.ed .page-area').boundingBox();
  await o.getByRole('button', { name, exact: true }).click();
  await tap(page, 0.8, 0.8);
  await drag(page, [0.2, 0.3], [0.6, 0.4]);
  await expect.poll(async () => (await strokes(page, id)).length).toBe(1);      // and a tap draws nothing
  const px = async () => { const b = box((await strokes(page, id))[0].p); return [(b[2] - b[0]) * area.width, (b[3] - b[1]) * area.height]; };
  let [w, tall] = await px();
  expect(w).toBeCloseTo(0.4 * area.width, -1);
  expect(tall).toBeCloseTo(round ? w : 0.1 * area.height, -1);
  const first = box((await strokes(page, id))[0].p);
  await nudge(page, page.locator('.ed .pick-size'), 0.1, 0.05);
  await expect.poll(async () => (await px())[0]).toBeGreaterThan(w + 20);
  const [w2, tall2] = await px();
  if (round) expect(Math.abs(w2 - tall2)).toBeLessThan(1); else expect(tall2).toBeCloseTo(0.15 * area.height, -1);
  expect(box((await strokes(page, id))[0].p).slice(0, 2), 'the other corner stays').toEqual(near(first.slice(0, 2)));
  const b = box((await strokes(page, id))[0].p), mid = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  await drag(page, mid, [mid[0] + 0.1, mid[1] + 0.1]);            // held by its middle
  await expect.poll(async () => box((await strokes(page, id))[0].p)).toEqual(near([b[0] + 0.1, b[1] + 0.1, b[2] + 0.1, b[3] + 0.1]));
  await o.getByRole('button', { name: 'Colour #16a34a' }).click();
  await expect.poll(async () => (await strokes(page, id))[0].c).toBe('#16a34a');
  await page.getByRole('button', { name: `Delete ${name.toLowerCase()}` }).click();
  await expect.poll(async () => (await strokes(page, id)).length).toBe(0);
  await undo(page);
  await expect.poll(async () => (await strokes(page, id)).length).toBe(1);
  // the eraser takes it from anywhere on its line, between two of its points too
  await page.locator('.ed .rail-btn', { hasText: 'Erase' }).click();
  const q = (await strokes(page, id))[0].p;
  await tap(page, (q[10] + q[12]) / 2, (q[11] + q[13]) / 2);
  await expect.poll(async () => (await strokes(page, id)).length).toBe(0);
});

test('curves and circles look the same in Play and in the PDF, and come back from a backup', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.88.json'));
  const ann = d => d.songs.find(x => x.id === 'song1').ann[0];
  expect(ann(await makeBackup(page))).toEqual(ann(JSON.parse(fixture('backup-v1.88.json'))));
  const r = await page.evaluate(async () => {
    const { db } = await import('/js/db.js'), { renderPage, openBytes, drawPage, composedSize, pageSize } = await import('/js/pdfrender.js'), { exportAnnotatedPdf } = await import('/js/export.js');
    const s = await db.get('songs', 'song1'), W = 600, play = await renderPage(s, 0, W), doc = await openBytes(await exportAnnotatedPdf(s)), pdf = (await drawPage(doc, 1, W)).canvas;
    const size = composedSize(s, 0), page = pageSize(s, 0), look = (c, x, y) => { const k = c.width / size.w, X = Math.round(x * page.w * k), Y = Math.round((size.band + y * page.h) * k), d = c.getContext('2d').getImageData(X - 3, Y - 3, 7, 7).data; let n = 0; for (let j = 0; j < d.length; j += 4) if (Math.max(d[j], d[j + 1], d[j + 2]) - Math.min(d[j], d[j + 1], d[j + 2]) > 90) n++; return n > 3; };
    const spots = [[0.5, 0.6], [0.5, 0.5], [0.8, 0.8], [0.7, 0.8]];      // the curve, where a straight one would be, the circle's line and its middle
    return [play, pdf].map(c => spots.map(q => look(c, ...q)));
  });
  expect(r).toEqual([[true, false, true, false], [true, false, true, false]]);
});

test('the blue page buttons are slim and see-through until something is dragged', async ({ page }) => {
  const id = await openEditor(page, { ann: { 0: { strokes: [RING], texts: [] } } }), next = page.locator('.ed-bigpg.right');
  const look = () => next.evaluate(b => { const r = b.getBoundingClientRect(), c = getComputedStyle(b).backgroundColor.match(/[\d.]+/g); return { w: Math.round(r.width), tall: r.height >= 100, solid: c.length < 4 || +c[3] > 0.5, atEdge: Math.abs(r.right - b.parentElement.getBoundingClientRect().right) < 1 }; });
  expect(await look()).toEqual({ w: 38, tall: true, solid: false, atEdge: true });
  await tap(page, 0.6, 0.25);
  await page.mouse.move(...await at(page, 0.6, 0.25)); await page.mouse.down(); await page.mouse.move(...await at(page, 0.7, 0.4), { steps: 4 });
  expect(await look()).toMatchObject({ w: 64, solid: true });
  await page.mouse.up();
  expect(await look()).toMatchObject({ w: 38, solid: false });
  await next.click();
  await expect(page.locator('.ed .rail-page')).toHaveText('Page 2 of 2');
  expect(await strokes(page, id)).toHaveLength(1);
});

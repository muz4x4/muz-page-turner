import { test, expect, openApp } from './helpers.js';

// “Save PDF with my notes”: notes must land where they were drawn, also on scans saved sideways (v1.70.0).
// Each page is made up: 300 x 400 as stored, marked to be shown turned by `turn`.
for (const turn of [0, 90, 180, 270]) for (const banner of [false, true]) test(`export: a page turned ${turn}°${banner ? ' with a banner' : ''} keeps its notes in place`, async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(async ([turn, banner]) => {
    const { PDFDocument, degrees } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
    const { openBytes, drawPage } = await import('/js/pdfrender.js');
    const { exportAnnotatedPdf } = await import('/js/export.js');
    const { addSongFromPdf } = await import('/js/store.js');
    const d = await PDFDocument.create(), p = d.addPage([300, 400]);
    p.setRotation(degrees(turn));
    const s = await addSongFromPdf('Made up scan', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
    // a red line across, a quarter of the way down the page as you see it; blue text lower right
    s.ann = { 0: { strokes: [{ p: [0.2, 0.25, 0.4, 0.25], c: '#ff0000', w: 0.02 }], texts: [{ id: 't', t: 'MMMM', x: 0.6, y: 0.7, s: 0.06, c: '#0000ff', halo: false }] } };
    if (banner) s.banner = { text: 'Capo', color: '#00aa00', size: 'm', allPages: false };
    const doc = await openBytes((await exportAnnotatedPdf(s)).slice().buffer);
    const { canvas } = await drawPage(doc, 1, 600);
    const g = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const box = test => { let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) { const k = (y * canvas.width + x) * 4; if (test(g[k], g[k + 1], g[k + 2])) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } } return [x0, y0, x1, y1]; };
    return { w: canvas.width, h: canvas.height, seen: s.pageSizes[0], red: box((r, g, b) => r > 200 && g < 60 && b < 60), blue: box((r, g, b) => b > 200 && r < 60 && g < 60), green: box((r, g, b) => g > 140 && r < 60 && b < 60) };
  }, [turn, banner]);
  const [sw, sh] = turn % 180 ? [400, 300] : [300, 400], H = r.w * sh / sw, top = r.h - H;   // the banner strip is on top of the page as seen
  if (banner) { expect(top).toBeGreaterThan(20); expect(r.green[3]).toBeLessThanOrEqual(top); expect(r.green[2] - r.green[0]).toBeGreaterThan(r.w * 0.1); }
  else expect(Math.abs(top)).toBeLessThan(2);
  const near = (a, b) => expect(Math.abs(a - b)).toBeLessThan(r.w * 0.025);
  near(r.red[0], r.w * 0.2); near(r.red[2], r.w * 0.4); near((r.red[1] + r.red[3]) / 2, top + H * 0.25);
  near(r.blue[0], r.w * 0.6); expect(r.blue[2] - r.blue[0]).toBeGreaterThan(r.blue[3] - r.blue[1]);   // reads across, not up the side
  expect(r.blue[1]).toBeGreaterThan(top + H * 0.68); expect(r.blue[3]).toBeLessThan(top + H * 0.85);
});

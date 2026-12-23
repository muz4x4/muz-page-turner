import { test, expect, openApp } from './helpers.js';

// No second try: in v1.79.0 the sheet sometimes stayed blank in Edit Song in Safari, and the second try hid it.
test.describe.configure({ retries: 0 });

// Drawings and arrows sit under the printed words, in Edit Song, Play and the PDF with notes (Muz, v1.79.0).
// Each made-up page has a printed black bar with a thick line and an arrow drawn straight over it.
for (const paper of ['white', 'scan']) for (const banner of [false, true]) test(`printing stays readable under drawings: ${paper} page${banner ? ' with a banner' : ''}`, async ({ page }) => {
  await openApp(page);
  await page.evaluate(async ([paper, banner]) => {
    const { PDFDocument, rgb } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
    const { addSongFromPdf } = await import('/js/store.js');
    const d = await PDFDocument.create(), p = d.addPage([600, 800]);
    if (paper === 'scan') {
      const c = document.createElement('canvas'); c.width = 600; c.height = 800;
      const x = c.getContext('2d'); x.fillStyle = '#ebe6da'; x.fillRect(0, 0, 600, 800); x.fillStyle = '#282828'; x.fillRect(280, 200, 40, 400);
      p.drawImage(await d.embedPng(await (await fetch(c.toDataURL())).arrayBuffer()), { x: 0, y: 0, width: 600, height: 800 });
    } else p.drawRectangle({ x: 280, y: 200, width: 40, height: 400, color: rgb(0, 0, 0) });
    const s = await addSongFromPdf('Made up', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
    s.ann = { 0: { strokes: [
      { c: '#e03a3a', w: 0.02, p: [0.2, 0.4, 0.8, 0.4] }, { c: '#e03a3a', w: 0.02, p: [0.3, 0.35, 0.3, 0.45] },      // these two cross
      { id: 'a', arrow: true, c: '#f5a623', w: 0.02, p: [0.2, 0.6, 0.8, 0.6] },
    ], texts: [{ id: 't', t: 'MMMMMM', x: 0.42, y: 0.68, s: 0.06, c: '#16a34a', halo: false }] } };
    if (banner) s.banner = { text: 'Capo 2', color: '#4cc38a', size: 'm', allPages: false };
    window.song = s;
    // points as fractions of the page itself; the banner strip is above it
    window.look = (c, H = c.width * 800 / 600) => {
      const ctx = c.getContext('2d'), at = (x, y) => [...ctx.getImageData(Math.round(x * c.width), Math.round(c.height - H + y * H), 1, 1).data].slice(0, 3);
      let green = 0; for (let x = 0.47; x < 0.53; x += 0.002) { const [r, g, b] = at(x, 0.705); if (g > 140 && r < 60 && b < 120) green++; }
      return { word: at(0.5, 0.4), wordArrow: at(0.5, 0.6), red: at(0.4, 0.4), cross: at(0.3, 0.4), amber: at(0.4, 0.6), text: green > 3 };
    };
  }, [paper, banner]);
  const r = await page.evaluate(async () => {
    const { renderPage, openBytes, drawPage } = await import('/js/pdfrender.js');
    const { exportAnnotatedPdf } = await import('/js/export.js');
    const doc = await openBytes((await exportAnnotatedPdf(window.song)).slice().buffer);
    return { play: window.look(await renderPage(window.song, 0, 900)), pdf: window.look((await drawPage(doc, 1, 900)).canvas) };
  });
  // Edit Song mixes its layers in CSS, so look at a real picture of the screen
  await page.evaluate(async () => {
    const el = document.createElement('div'); document.body.append(el);
    (await import('/js/editor.js')).openEditor(el, window.song, { onDone() {} });
  });
  await expect(page.locator('.ed .tbox')).toBeVisible();
  const area = page.locator('.ed .page-area');
  const shot = async () => page.evaluate(async b64 => {
    const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0);
    return window.look(c, c.height);
  }, (await area.screenshot()).toString('base64'));
  await expect.poll(async () => { const s = await shot(); return Math.max(...s.word) < 60 && s.red[0] > 180; }).toBe(true);
  r.edit = await shot();
  for (const [where, v] of Object.entries(r)) {
    expect(Math.max(...v.word), `${where}: the word under a line`).toBeLessThan(60);
    expect(Math.max(...v.wordArrow), `${where}: the word under an arrow`).toBeLessThan(60);
    expect(v.red[0], `${where}: the line keeps its colour`).toBeGreaterThan(190); expect(v.red[1]).toBeLessThan(80);
    expect(v.amber[0], `${where}: the arrow keeps its colour`).toBeGreaterThan(210); expect(v.amber[2]).toBeLessThan(60);
    v.cross.forEach((n, k) => expect(Math.abs(n - v.red[k]), `${where}: lines that cross don't go darker`).toBeLessThan(6));
    expect(v.text, `${where}: a text box stays on top of the words`).toBe(true);
  }
});

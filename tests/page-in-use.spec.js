import { test, expect, openApp } from './helpers.js';

// A song's PDF is closed in the background to save memory, for example once a new song's key is found.
// That must never cancel a page that is being drawn: it left Edit Song and Play with no words (v1.80.2).
test.describe.configure({ retries: 0 });
const setup = page => page.evaluate(async () => {
  const { PDFDocument, rgb } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
  const { addSongFromPdf } = await import('/js/store.js');
  // a sheet with one bar of printing in the given colour, and lots of small marks so that drawing takes a while
  window.sheet = async colour => {
    const d = await PDFDocument.create(), p = d.addPage([600, 800]);
    p.drawRectangle({ x: 200, y: 300, width: 200, height: 200, color: rgb(...colour) });
    for (let i = 0; i < 3000; i++) p.drawText('.', { x: 10 + (i % 100) * 5, y: 20 + Math.floor(i / 100) * 5, size: 6 });
    return (await d.save()).slice().buffer;
  };
  window.song = await addSongFromPdf('Made up', await window.sheet([0, 0, 0]), { type: 'file', name: 'x' });
  window.middle = c => [...c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data].slice(0, 3);
  window.pause = ms => new Promise(r => setTimeout(r, ms));
});

test('closing a song’s PDF never cancels a page being drawn from it', async ({ page }) => {
  await openApp(page);
  await setup(page);
  const seen = await page.evaluate(async () => {
    const R = await import('/js/pdfrender.js'), close = R.closeDoc || R.forgetDoc, out = [];
    for (let k = 0; k < 16; k++) {
      const job = R.renderPage(window.song, 0, 800 + k * 3, { annotations: false }).then(window.middle, e => e.name);
      if (k) await window.pause(k * 3); // close it at a different moment each time
      close(window.song.id);
      out.push(await job);
    }
    return out;
  });
  expect(seen).toEqual(Array(16).fill([0, 0, 0]));
});

test('a sheet swapped while its page is being drawn shows the new sheet, not the old one or nothing', async ({ page }) => {
  await openApp(page);
  await setup(page);
  const seen = await page.evaluate(async () => {
    const R = await import('/js/pdfrender.js'), { db } = await import('/js/db.js'), out = [];
    for (let k = 0; k < 8; k++) {
      const red = k % 2 === 0, buf = await window.sheet(red ? [1, 0, 0] : [0, 0, 0]);
      const job = R.renderPage(window.song, 0, 900 + k * 3, { annotations: false }).then(window.middle, e => e.name);
      await window.pause(k * 5);
      await db.put('pdfs', { id: window.song.id, data: buf });
      R.forgetDoc(window.song.id);
      await job;
      out.push([red, window.middle(await R.renderPage(window.song, 0, 900 + k * 3, { annotations: false }))]);
    }
    return out;
  });
  for (const [red, dot] of seen) expect(dot).toEqual(red ? [255, 0, 0] : [0, 0, 0]);
});

// v1.80.2 missed this one: once closeDoc() had let go of a PDF still being drawn, a swap no longer knew about it,
// so the old sheet was kept and shown.
test('a sheet swapped just after its PDF was closed in the background shows the new sheet', async ({ page }) => {
  await openApp(page);
  await setup(page);
  const seen = await page.evaluate(async () => {
    const R = await import('/js/pdfrender.js'), { db } = await import('/js/db.js'), out = [];
    for (let k = 0; k < 6; k++) {
      const red = k % 2 === 0, width = 1000 + k * 3;
      await R.openDoc(window.song.id);                 // the old sheet is open
      await db.put('pdfs', { id: window.song.id, data: await window.sheet(red ? [1, 0, 0] : [0, 0, 0]) });
      const job = R.renderPage(window.song, 0, width, { annotations: false });
      R.closeDoc(window.song.id);
      R.forgetDoc(window.song.id);
      out.push([red, window.middle(await job), window.middle(await R.renderPage(window.song, 0, width, { annotations: false }))]);
    }
    return out;
  });
  for (const [red, first, again] of seen) for (const dot of [first, again]) expect(dot).toEqual(red ? [255, 0, 0] : [0, 0, 0]);
});

test('the PDF is really closed once nothing uses it', async ({ page }) => {
  await openApp(page);
  await setup(page);
  expect(await page.evaluate(async () => {
    const R = await import('/js/pdfrender.js');
    const doc = await R.openDoc(window.song.id), job = R.renderPage(window.song, 0, 800, { annotations: false });
    R.closeDoc(window.song.id);
    const during = doc.loadingTask.destroyed;
    await job; await window.pause(50);
    return [during, doc.loadingTask.destroyed];
  })).toEqual([false, true]);
});

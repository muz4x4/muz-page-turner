import { test, expect, openApp } from './helpers.js';

// Section names in the grey bands are as big as the chords (v1.76.0, Muz). Made-up songs only.
test('a section name is as big as the chords, and always fits its column', async ({ page }) => {
  await openApp(page);
  const out = await page.evaluate(async () => {
    const { toChordPro, makeSheetPdf } = await import('/js/chordpro.js');
    const { PDFDocument, StandardFonts } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.HelveticaBold), res = [];
    for (const size of ['s', 'm', 'l', 'fit']) for (const cols of [1, 2]) {
      const cp = toChordPro('Chorus\nG   D\nHello there now\n\nSolo: Lead guitar and harmonica x12\nG D', { name: 'Made Up' }).text;
      const { map, fs } = await makeSheetPdf(cp, { size, cols }, null, { name: 'Made Up' });
      const rows = map.pages.flat(), word = r => r.toks.map(t => t.s).join('');
      const c = rows.find(r => word(r) === 'chorus'), s = rows.find(r => word(r).startsWith('solo:'));
      res.push({ at: size + cols, size: (c.toks.at(-1).b - c.toks[0].a) / font.widthOfTextAtSize('Chorus', fs), over: Math.max(...s.toks.map(t => t.b)) - s.x1, band: (c.bot - c.top) / fs });
    }
    return res;
  });
  for (const r of out) {
    expect(r.size, r.at).toBeCloseTo(1.2, 1);      // the chords are 1.2 times the words
    expect(r.over, r.at).toBeLessThanOrEqual(1);   // a long name shrinks instead of running out of its column
    expect(r.band, r.at).toBeCloseTo(1.6, 2);      // the band keeps its height, so no page break moves
  }
});

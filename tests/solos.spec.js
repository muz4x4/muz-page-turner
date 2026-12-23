import { test, expect, openApp, restore, fixture } from './helpers.js';

// A solo is usually the guitar, but it can be any instrument (v1.75.0, Muz). Made-up songs only.
const bands = (page, raw) => page.evaluate(async raw => {
  const { toChordPro, parseSong } = await import('/js/chordpro.js');
  const text = toChordPro(raw, { name: 'Made Up' }).text, of = t => parseSong(t).items.filter(i => i.type === 'tag').map(i => [i.label, i.rep || 0]);
  return { text, first: of(text), again: of(toChordPro(text, { name: 'Made Up' }).text) };
}, raw);

test('a solo with any instrument is a section, kept as typed', async ({ page }) => {
  await openApp(page);
  for (const [typed, label, n = 0] of [['Solo', 'Solo'], ['Guitar solo', 'Guitar solo'], ['Drum solo', 'Drum solo'], ['DRUM SOLO', 'Drum solo'], ['[Bass Solo]', 'Bass solo'], ['Sax solo:', 'Sax solo'],
    ['Lead guitar solo', 'Lead guitar solo'], ['Keys solo x4', 'Keys solo', 4], ['Piano solo 2', 'Piano solo 2'], ['Solo (guitar)', 'Solo (guitar)'], ['Solo - drums', 'Solo - drums'], ['Solo: Guitar', 'Solo: Guitar'], ['SOLO: DRUMS', 'Solo: Drums'], ['[Solo: Bass]', 'Solo: Bass'],
    ['Solo: Guitar x2', 'Solo: Guitar', 2], ['Solo 2: Sax', 'Solo 2: Sax'], ['Solo: guitar and keys', 'Solo: Guitar and keys'], ['Solo: Guitar | G | C |', 'Solo: Guitar']]) {
    // chords straight under the name, and chords straight above it (they must not be drawn into the name)
    const s = await bands(page, `Verse 1\nHello there\nG  D\n${typed}\nEm  C\n\nOutro\nG`);
    expect(s.first, typed).toEqual([['Verse 1', 0], [label, n], ['Outro', 0]]);
    expect(s.again, 'saved: ' + typed).toEqual(s.first);
  }
});

test('words about a solo stay words', async ({ page }) => {
  await openApp(page);
  for (const typed of ['He played a guitar solo', 'Solo tonight again', 'Guitar solo man', 'Going solo', 'So low I go'])
    expect((await bands(page, `Verse 1\nHello there\n${typed}\n\nOutro\nG`)).first, typed).toEqual([['Verse 1', 0], ['Outro', 0]]);
});

test('solos can be tapped in from the shorthand list', async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => (await import('/js/paste.js')).pasteChords(() => {}));
  const ta = page.locator('.pc-text');
  await ta.fill('Verse 1\nHello\n');
  await ta.evaluate(t => t.setSelectionRange(14, 14));
  await page.getByRole('button', { name: 'Shorthand help' }).click();
  await page.getByRole('button', { name: 'Drum solo', exact: true }).click();
  await expect(ta).toHaveValue('Verse 1\nHello\nDrum solo');
});

test('after the update, only sheets with a section name are redrawn, and not the ones with drawings', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.evaluate(async () => {
    const { db } = await import('/js/db.js'), song = await db.get('songs', 'song2'), pdf = await db.get('pdfs', 'song2');
    const text = s => `{title: Made Up}\n${s}\n[G]Made up words`;
    for (const [id, t, ann] of [['drum', text('Drum solo'), {}], ['none', text('Made up words first'), {}], ['verse', text('{start_of_verse: Verse 1}'), {}], ['drawn', text('Drum solo'), { 0: { strokes: [{ c: '#f00', w: .003, p: [.1, .1, .2, .2] }], texts: [] } }]]) {
      await db.put('songs', { ...song, id, name: id, std: undefined, ann, chordpro: { v: 1, text: t, opts: { size: 'fit', cols: 1 } }, updatedAt: 5 });
      await db.put('pdfs', { ...pdf, id });
    }
    localStorage.setItem('mpt.stdRedraw', '11');
  });
  await openApp(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('mpt.stdRedraw')), { timeout: 15000 }).toBe('13');
  expect(await page.evaluate(async () => { const { db } = await import('/js/db.js'); const o = {}; for (const id of ['drum', 'none', 'verse', 'drawn']) o[id] = (await db.get('songs', id)).updatedAt !== 5; return o; })).toEqual({ drum: true, none: false, verse: true, drawn: false });
});

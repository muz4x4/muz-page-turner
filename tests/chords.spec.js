import { test, expect, openApp } from './helpers.js';

const run = (page, fn, arg) => page.evaluate(`(async () => { const t = await import('/js/transpose.js'); return (${fn})(t, ${JSON.stringify(arg)}); })()`);

test('chords transpose correctly', async ({ page }) => {
  await openApp(page);
  // chord, semitones up, use flats, expected
  const cases = [['G', 2, false, 'A'], ['F#m', 1, false, 'Gm'], ['Bb', 2, true, 'C'], ['A', 1, true, 'Bb'], ['D/F#', 2, false, 'E/G#'], ['Cmaj7', 5, true, 'Fmaj7'],
    ['Esus4', 3, false, 'Gsus4'], ['B', 1, false, 'C'], ['C', 11, false, 'B'], ['(Am)', 2, false, '(Bm)'], ['verse', 2, false, 'verse']];
  const got = await run(page, (t, cs) => cs.map(([c, n, f]) => t.transposeToken(c, n, f)), cases);
  expect(got).toEqual(cases.map(c => c[3]));
});

test('12 steps up, one at a time, returns to the same chord', async ({ page }) => {
  await openApp(page);
  const got = await run(page, t => ['C', 'F#m7', 'Bb', 'D/F#'].map(c => { let x = c; for (let i = 0; i < 12; i++) x = t.transposeToken(x, 1, c === 'Bb'); return x; }));
  expect(got).toEqual(['C', 'F#m7', 'Bb', 'D/F#']);
});

test('chord lines and words are told apart', async ({ page }) => {
  await openApp(page);
  const lines = { 'G D Em C': true, '| G / / / | C / / / |': true, 'Am F (x2)': true, 'A long time ago': false, 'Be my friend': false, 'She came in through the door': false };
  expect(await run(page, (t, ls) => ls.map(l => t.looksLikeChords(l.split(' '))), Object.keys(lines))).toEqual(Object.values(lines));
});

test('the key is guessed from the chords', async ({ page }) => {
  await openApp(page);
  const got = await run(page, (t, ls) => ls.map(l => t.keyName(t.guessKey(l.split(' ').map(t.parseChord)))), ['G C D G', 'Am F C G Am', 'E A B7 E']);
  expect(got).toEqual(['G', 'Am', 'E']);
});

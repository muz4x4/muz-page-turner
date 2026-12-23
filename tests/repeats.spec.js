import { test, expect, openApp, restore, fixture } from './helpers.js';

// Repeats, bold and what can be typed in the words box (v1.72.0). Made-up songs only.
// What a text gives: its section bands, the rows with an ×2, the bars beside repeated lines, and which page each line is on.
const sheet = (page, raw, opts = { size: 'm', cols: 1 }) => page.evaluate(async ([raw, opts]) => {
  const { toChordPro, parseSong, makeSheetPdf, originalKey } = await import('/js/chordpro.js');
  const info = toChordPro(raw, { name: 'Made Up' }), song = parseSong(info.text), k = originalKey(info.text);
  const { map, pageCount } = await makeSheetPdf(info.text, opts, k && { orig: k.key, to: null }, { name: 'Made Up' });
  return { text: info.text, items: song.items.map(i => ({ type: i.type, label: i.label, rep: i.rep || 0, rest: i.rest, text: i.text, rg: i.rg && i.rg.n })), pageCount,
    pages: map.pages.map(rows => rows.map(r => r.toks.map(t => t.s).join(''))), cols: map.pages.map(rows => rows.map(r => Math.round(r.x0))) };
}, [raw, opts]);
const tags = s => s.items.filter(i => i.type === 'tag').map(i => [i.label, i.rep]);
const WORDS = '\n[G]Made up [D]words\n';

test('x2, x 2, (x2), 2x and ×2 after a section name all repeat the section', async ({ page }) => {
  await openApp(page);
  for (const [typed, label, n] of [['Chorus x2', 'Chorus', 2], ['Chorus x 2', 'Chorus', 2], ['Chorus (x2)', 'Chorus', 2], ['Chorus (x 2)', 'Chorus', 2], ['Chorus 2x', 'Chorus', 2], ['Chorus ×2', 'Chorus', 2],
    ['CHORUS X2', 'Chorus', 2], ['[Chorus x2]', 'Chorus', 2], ['[Chorus] x2', 'Chorus', 2], ['Chorus x2:', 'Chorus', 2], ['Chorus: x3', 'Chorus', 3], ['Verse 1 (x2)', 'Verse 1', 2], ['Verse 2 x 4', 'Verse 2', 4],
    ['Verse 2', 'Verse 2', 0], ['Bridge (quiet) x2', 'Bridge', 2], ['Chorus\n\nx2', 'Chorus', 2]]) {
    const s = await sheet(page, `Verse 9${WORDS}\n${typed}${WORDS}\nOutro${WORDS}`);
    expect(tags(s)[1], typed).toEqual([label, n]);
    expect(tags(s), typed).toHaveLength(3);
    // typed again in the saved song: the same
    const again = await sheet(page, `{title: Made Up}\n{start_of_verse: Verse 9}${WORDS}\n${typed}${WORDS}`);
    expect(tags(again)[1], 'saved: ' + typed).toEqual([label, n]);
  }
  const lead = await sheet(page, `Intro x2 | G | C |\n\nVerse${WORDS}`);
  expect(tags(lead)[0]).toEqual(['Intro', 2]);
  expect(lead.items[0].rest).toBe('| [G] | [C] |');
});

test('“C G Am x 2” is a row of chords, not a strum line, also in songs saved before', async ({ page }) => {
  await openApp(page);
  for (const l of ['C G Am x 2', 'C G Am x2', 'C G Am (x 2)', 'C G Am 2x', '| C | G | Am | x 2']) {
    const s = await sheet(page, `Verse${WORDS}${l}\n\nOutro${WORDS}`);
    expect(s.items.filter(i => i.type === 'strum'), l).toEqual([]);
    expect(s.pages.flat().some(r => /CGAm(x2|2x)$/.test(r.replace(/\|/g, ''))), l + ' ' + JSON.stringify(s.pages)).toBe(true);
  }
  const old = await sheet(page, `{title: Made Up}\n{start_of_verse: Verse}${WORDS}{strum: C G Am x 2}\n[G]Words`);
  expect(old.items.map(i => i.type)).toEqual(['tag', 'line', 'line', 'line', ...old.items.slice(4).map(i => i.type)].slice(0, old.items.length));
  // real strum lines stay strum lines, and counting is not a repeat
  for (const l of ['G - D - x x', 'Strum: x - x x x 2', 'G x x D x', 'Strum: 1 x 2 x']) {
    const s = await sheet(page, `Verse${WORDS}${l}\n\nOutro${WORDS}`);
    expect(s.items.filter(i => i.type === 'strum'), l).toHaveLength(1);
  }
});

test('a row of coloured chords is read as chords, so a key change moves it', async ({ page }) => {
  await openApp(page);
  const rows = await page.evaluate(async () => {
    const { toChordPro, makeSheetPdf } = await import('/js/chordpro.js'), out = [];
    for (const saved of [false, true]) {
      const raw = 'Verse\n[G]Made up\n<red>G D C x 2</red>\n<blue>| G | D |</blue>\n<red>Go again</red>\n\n<blue>Chorus x2</blue>\n[G]Words';
      const text = saved ? '{title: Made Up}\n' + raw : toChordPro(raw, { name: 'Made Up' }).text;
      const { map } = await makeSheetPdf(text, { size: 'm' }, { orig: { pc: 7, minor: false }, to: 9 }, { name: 'Made Up' });
      out.push(map.pages[0].map(r => r.toks.map(t => t.s).join('')));
    }
    return out;
  });
  for (const r of rows) expect(r).toEqual(['verse', 'A', 'madeup', 'AEDx2', '|A|E|', 'goagain', 'chorusx2', 'A', 'words']);
});

test('words that only look like a repeat are left alone', async ({ page }) => {
  await openApp(page);
  const s = await sheet(page, `Verse\n[G]My 4x4 is [D]red\n[G]Take 2 and x marks [D]it\n=C G x 2\n\nOutro${WORDS}`);
  expect(s.pages.flat()).toContain('my4x4isred');
  expect(s.items.find(i => i.type === 'plain').text).toBe('C G x 2');
});

const line = (w, i) => `G        D\nMade up ${w} line ${'abcdefghijklmnopqrstuvwxyz'[i]}`;
const block = (w, n) => Array.from({ length: n }, (_, i) => line(w, i)).join('\n');
const pageOf = (s, w) => [...new Set(s.pages.flatMap((p, i) => p.some(r => r.includes(w)) ? [i] : []))];

test('an x2 on its own line is never alone on the next page', async ({ page }) => {
  await openApp(page);
  for (let n = 5; n < 40; n++) {
    const s = await sheet(page, `Verse 1\n${block('verse', n)}\n\nx2\n\nOutro${WORDS}`);
    const at = s.pages.findIndex(p => p.includes('x2'));
    const row = s.pages[at].indexOf('x2');
    expect(s.pages[at][row - 1], `${n} lines`).toContain('madeupverseline');
  }
});

test('repeated lines and repeated sections stay on one page when they fit, blank lines and all', async ({ page }) => {
  await openApp(page);
  for (const cols of [1, 2]) for (let n = 3; n < 24; n += 2) {
    const rep = await sheet(page, `Verse 1\n${block('verse', n)}\n\nChorus\n{start_of_repeat: x2}\n${block('repeat', 4)}\n\n${block('repeat', 4)}\n{end_of_repeat}\n\nOutro${WORDS}`, { size: 'm', cols });
    expect(pageOf(rep, 'repeat'), `${cols} columns, ${n} lines before`).toHaveLength(1);
    const sec = await sheet(page, `Verse 1\n${block('verse', n)}\n\nChorus x2\n${block('repeat', 4)}\n\n${block('repeat', 4)}\n\nOutro${WORDS}`, { size: 'm', cols });
    expect(pageOf(sec, 'repeat'), `section, ${cols} columns, ${n} lines before`).toHaveLength(1);
    expect(pageOf(sec, 'chorus')).toEqual(pageOf(sec, 'repeat'));
  }
  // taller than a column, but 2 columns of one page hold it
  const tall = await sheet(page, `Verse 1\n${block('verse', 6)}\n\nChorus x2\n${block('repeat', 14)}\n\n${block('repeat', 14)}\n\nOutro${WORDS}`, { size: 'm', cols: 2 });
  expect(pageOf(tall, 'repeat')).toHaveLength(1);
  // too long for any page: nothing is lost
  const huge = await sheet(page, `Chorus x2\n${block('repeat', 26)}\n\n${block('repeat', 26)}`);
  expect(huge.pages.flat().filter(r => r.includes('madeuprepeatline'))).toHaveLength(52);
});

test('a repeat with no end stops at the next blank line', async ({ page }) => {
  await openApp(page);
  const s = await sheet(page, `Verse\n{start_of_repeat: x3}\n[G]One\n[G]Two\n\n[G]Three\n[G]Four`);
  expect(s.items.filter(i => i.type === 'line').map(i => i.rg || 0)).toEqual([3, 3, 0, 0]);
});

test('every letter, chord and x2 on a sheet with repeats and bold leads to its own spot in the words', async ({ page }) => {
  await openApp(page);
  const raw = 'Verse 1 x2\nG        D\nMorning <b>comes</b> around\n{start_of_repeat: x2}\n[G]Over the [C]river\n[Em]Under the [C]bridge x3\n{end_of_repeat}\nC G Am x 2\n| G | C | x2\n\nChorus (x4)\n[G]La la <red><b>la</b></red> [D]la\nStrum: G - D - x\nx2';
  const bad = await page.evaluate(async raw => {
    const { toChordPro, makeSheetPdf, originalKey } = await import('/js/chordpro.js'), { sheetSpot } = await import('/js/taptext.js');
    const info = toChordPro(raw), { map } = await makeSheetPdf(info.text, { size: 'fit' }, { orig: originalKey(info.text).key, to: null }, { name: 'Made up' });
    const out = [];
    map.pages.forEach((rows, pi) => rows.forEach(r => r.toks.forEach(t => {
      const y = (r.top + r.bot) / 2, got = raw.slice(sheetSpot(map, info.from, raw, pi, t.a + .01, y), sheetSpot(map, info.from, raw, pi, t.b - .01, y));
      if (t.k === 'c' ? got !== t.s : got.toLowerCase() !== t.s) out.push([t.s, got, r.line]);
    })));
    return out;
  }, raw);
  expect(bad).toEqual([]);
});

test('Key, Capo, Strum and chords over words can also be typed into a saved song', async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(async () => { const { toChordPro } = await import('/js/chordpro.js'); const i = toChordPro('{title: Made Up}\nKey: D\nCapo 2\n{start_of_verse: Verse}\nD        A\nMade up words\nStrum: x - x x\n       >   >\n# note to self'); return { text: i.text, key: i.key, capo: i.capo, from: i.from }; });
  expect(r).toEqual({ key: 'D', capo: '2', from: [0, 1, 2, 3, { chords: 4, words: 5 }, 6, 7, 8],
    text: '{title: Made Up}\n{key: D}\n{capo: 2}\n{start_of_verse: Verse}\n[D]Made up w[A]ords\n{strum: x - x x}\n>   >\n# note to self' });
});

test('Repeat and Bold change the right words, and the same button again takes it off', async ({ page }) => {
  await openApp(page);
  const run = (fn, v, a, b, ...more) => page.evaluate(async ([fn, v, a, b, more]) => {
    const x = (await import('/js/shorthand.js'))[fn](v, a, b, ...more);
    return x && { v: v.slice(0, x.a) + x.text + v.slice(x.b), sel: (v.slice(0, x.a) + x.text + v.slice(x.b)).slice(x.from, x.to), from: x.from, to: x.to };
  }, [fn, v, a, b, more]);
  const song = 'Verse\nG   D\nOne two\nThree\n\nChorus\nFour\nFive';
  const lines = await run('repeatEdit', song, 8, 20);
  expect(lines).toMatchObject({ v: 'Verse\n{start_of_repeat: x2}\nG   D\nOne two\n{end_of_repeat}\nThree\n\nChorus\nFour\nFive', sel: 'G   D\nOne two' });   // the same lines stay highlighted (v1.79.2)
  expect((await run('repeatEdit', lines.v, 40, 40)).v).toBe(song);
  expect((await run('repeatEdit', lines.v, lines.from, lines.to)).v).toBe(song);
  const one = await run('repeatEdit', song, 23, 23);
  expect(one).toMatchObject({ v: song.replace('Three', 'Three x2'), sel: '2' });
  expect((await run('repeatEdit', one.v, 23, 23)).v).toBe(song);
  const at = song.indexOf('Chorus');
  expect((await run('repeatEdit', song, at, song.length)).v).toBe(song.replace('Four\nFive', '{start_of_repeat: x2}\nFour\nFive\n{end_of_repeat}'));   // highlighted lines always get the brackets, never the name above them (v1.79.2)
  expect((await run('repeatEdit', song, at, at)).v).toBe(song.replace('Chorus', 'Chorus x2'));   // a tap on the name: the whole section
  expect((await run('repeatEdit', '{start_of_chorus: Chorus}\nFour', 3, 3)).v).toBe('{start_of_chorus: Chorus x2}\nFour');
  expect(await run('repeatEdit', 'One\n\nTwo', 4, 4)).toBe(null);
  const bold = await run('wrapEdit', 'Play it loud here', 10, 10, 'b', 'loud');
  expect(bold).toMatchObject({ v: 'Play it <b>loud</b> here', sel: 'loud' });
  expect((await run('wrapEdit', bold.v, bold.from, bold.to, 'b', 'loud')).v).toBe('Play it loud here');
  expect((await run('wrapEdit', 'One\nTwo', 0, 7, 'b', 'loud')).v).toBe('<b>One</b>\n<b>Two</b>');
});

test('the Repeat button takes any number, changes it later, and takes it off', async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => (await import('/js/paste.js')).pasteChords(() => {}));
  const ta = page.locator('.pc-text'), repeat = page.getByRole('button', { name: 'Repeat the selected lines' }), row = page.locator('.pc-times');
  const pick = n => row.getByRole('button', { name: n, exact: true }).click();
  const song = 'Chorus\nG   D\nOne two\nThree\n\nOutro\nFour';
  const select = (a, b) => ta.evaluate((t, [a, b]) => t.setSelectionRange(a, b), [a, b]);
  await ta.fill(song);
  await expect(row).toBeHidden();
  // several lines: ×2 at once, then 4
  await select(7, 20);
  await repeat.click();
  await expect(row.locator('.on')).toHaveText('×2');
  await pick('4 times');
  await expect(row).toBeHidden();
  await expect(ta).toHaveValue(song.replace('G   D\nOne two', '{start_of_repeat: x4}\nG   D\nOne two\n{end_of_repeat}'));
  // from anywhere inside: shows what it is now, changes it, takes it off
  await select(40, 40);
  await repeat.click();
  await expect(row.locator('.on')).toHaveText('×4');
  await pick('3 times');
  await expect(ta).toHaveValue(/start_of_repeat: x3\}/);
  await repeat.click();
  await pick('No repeat');
  await expect(ta).toHaveValue(song);
  // a section, and a number typed by hand that is not on a button
  await ta.fill('Chorus (x 12)\nOne');
  await select(2, 2);
  await repeat.click();
  await expect(row.locator('.on')).toHaveText('×12');
  await pick('5 times');
  await expect(ta).toHaveValue('Chorus x5\nOne');
  await repeat.click();
  await expect(row.locator('.on')).toHaveText('×5');
  await page.keyboard.type('6');   // the number is still selected, so it can be typed too
  await expect(ta).toHaveValue('Chorus x6\nOne');
  await expect(row).toBeHidden();
});

test('Repeat takes exactly the highlighted lines, however they were highlighted', async ({ page }) => {
  await openApp(page);
  // « » = the highlight before; after ×3, and then No repeat gives the words back
  const cases = [
    ['part of two lines', '[G]One t«wo\n[D]Thr»ee\nFour', '<\n[G]One two\n[D]Three\n>\nFour'],
    ['from the end of the line above', 'One«\nTwo\nThree»\nFour', 'One\n<\nTwo\nThree\n>\nFour'],
    ['to the start of the line below', '«One\nTwo\n»Three', '<\nOne\nTwo\n>\nThree'],
    ['words without the chords above them', 'G  D\nOne two\nG   D\n«Three four»\nFive', 'G  D\nOne two\n<\nG   D\nThree four\n>\nFive'],
    ['ending on chords, without their words', '«G  D\nOne two\nG   D»\nThree four', '<\nG  D\nOne two\nG   D\nThree four\n>'],
    ['one line', 'One\n«Two»\nThree', 'One\n<\nTwo\n>\nThree'],
    ['a section name and its lines', 'Chorus\nOne\n\n«Bridge\nTwo\nThree»', 'Chorus\nOne\n\nBridge\n<\nTwo\nThree\n>'],
    ['the whole song', '«{title: Made Up}\n{key: G}\n{start_of_verse: Verse 1}\nOne\nTwo»', '{title: Made Up}\n{key: G}\n{start_of_verse: Verse 1}\n<\nOne\nTwo\n>'],
    ['right under another repeat', '<\nOne\n>\n«Two\nThree»', '<\nOne\n>\n<\nTwo\nThree\n>'],
    ['more than an old repeat', '«One\n<\nTwo\n>\nThree»', '<\nOne\nTwo\nThree\n>', 'One\nTwo\nThree'],
    ['half of an old repeat', '<\nOne\n«Two\n>\nThree»\nFour', 'One\n<\nTwo\nThree\n>\nFour', 'One\nTwo\nThree\nFour'],
    ['part of an old repeat', '<\nOne\nT«w»o\n>\nThree', '<\nOne\nTwo\n>\nThree', 'One\nTwo\nThree'],
  ];
  const long = t => t.replace(/^<$/gm, '{start_of_repeat: x3}').replace(/^>$/gm, '{end_of_repeat}');
  for (const [name, before, after, off] of cases) {
    const got = await page.evaluate(async t => {
      const { repeatTimes } = await import('/js/shorthand.js');
      const a = t.indexOf('«'), b = t.indexOf('»') - 1, v = t.replace(/[«»]/g, '');
      const put = (v, x) => v.slice(0, x.a) + x.text + v.slice(x.b), x = repeatTimes(v, a, b, 3), on = put(v, x), y = repeatTimes(on, x.from, x.to, 0);
      return { v, on, off: put(on, y) };
    }, long(before));
    expect(got.on, name).toBe(long(after));
    expect(got.off, name).toBe(off || got.v);
  }
});

test('the Repeat button keeps the lines highlighted and in place, and follows a new highlight', async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => (await import('/js/paste.js')).pasteChords(() => {}));
  const ta = page.locator('.pc-text'), repeat = page.getByRole('button', { name: 'Repeat the selected lines' }), row = page.locator('.pc-times');
  const L = i => `Line ${i} of a made up song`, song = Array.from({ length: 80 }, (_, i) => L(i)).join('\n');
  const highlight = (from, to) => ta.evaluate((t, [f, e]) => { t.focus(); t.setSelectionRange(t.value.indexOf(f), t.value.indexOf(e) + e.length, 'backward'); }, [L(from), L(to)]);
  const now = () => ta.evaluate(t => ({ words: t.value.slice(t.selectionStart, t.selectionEnd), y: (t.value.slice(0, t.selectionStart).split('\n').length - 1) * parseFloat(getComputedStyle(t).lineHeight) - t.scrollTop }));
  await ta.fill(song);
  await highlight(40, 43);
  await ta.evaluate(t => { t.scrollTop = 36 * parseFloat(getComputedStyle(t).lineHeight); });
  const before = await now();
  await repeat.click();
  await expect(row).toBeVisible();
  for (const pick of [null, '4 times']) {
    if (pick) await row.getByRole('button', { name: pick, exact: true }).click();
    const after = await now();
    expect(after.words).toBe(before.words);
    expect(Math.abs(after.y - before.y)).toBeLessThan(3);   // the words did not jump
  }
  await expect(ta).toHaveValue(new RegExp(`${L(39)}\\n\\{start_of_repeat: x4\\}\\n${L(40)}`));
  // other lines highlighted without a tap or a key, as the iPad's blue handles do: the numbers go, and one tap marks the new lines
  await repeat.click();
  await expect(row.locator('.on')).toHaveText('×4');
  await highlight(50, 51);
  await expect(row).toBeHidden();
  await repeat.click();
  await expect(ta).toHaveValue(new RegExp(`\\{start_of_repeat: x2\\}\\n${L(50)}\\n${L(51)}\\n\\{end_of_repeat\\}`));
  // the box loses the keyboard before a number is picked: it is still for those lines
  await ta.evaluate(t => { t.blur(); t.setSelectionRange(0, 0); });
  await row.getByRole('button', { name: '3 times', exact: true }).click();
  await expect(ta).toHaveValue(new RegExp(`\\{start_of_repeat: x3\\}\\n${L(50)}\\n${L(51)}\\n\\{end_of_repeat\\}`));
});

test('any number is read from the text and drawn', async ({ page }) => {
  await openApp(page);
  const s = await sheet(page, `Verse 1${WORDS}\nChorus x3\nG   D\nOne two (x 4)\nC G Am 5x\n| G | C | x16\n{start_of_repeat: x12}\nThree\nFour\n{end_of_repeat}`);
  expect(tags(s)[1]).toEqual(['Chorus', 3]);
  expect(s.items.find(i => i.rg)).toMatchObject({ text: 'Three', rg: 12 });
  const drawn = s.pages.flat().join('\n');
  for (const x of ['x4', '5x', 'x16']) expect(drawn, x).toContain(x);   // the page shows ×, a tap finds the x in the words
});

test('the shorthand pop-up shows every option on a real sheet, and a tap puts it in at the cursor', async ({ page }) => {
  await openApp(page);
  await page.evaluate(async () => (await import('/js/paste.js')).pasteChords(() => {}));
  const ta = page.locator('.pc-text'), help = page.getByRole('button', { name: 'Shorthand help' });
  await ta.fill('Verse 1\nHello there\n');
  await ta.evaluate(t => t.setSelectionRange(14, 14));
  await help.click();
  const names = page.locator('.sh-say > b');
  expect((await names.allTextContents()).slice(0, 4)).toEqual(['Chords', 'Sections', 'Repeat a section', 'Repeat a few lines']);
  await expect(page.locator('.sh-pic canvas')).toHaveCount(await names.count() - 1);   // all but the hidden line
  await page.getByRole('button', { name: '[G]', exact: true }).click();
  await expect(page.locator('.sh-modal')).toHaveCount(0);
  await expect(ta).toHaveValue('Verse 1\nHello [G]there\n');
  await page.keyboard.type('D');   // the G was selected
  await expect(ta).toHaveValue('Verse 1\nHello [D]there\n');
  await help.click();
  await page.getByRole('button', { name: 'Chorus x2' }).click();
  await expect(ta).toHaveValue('Verse 1\nHello [D]there\nChorus x2\n');
  await page.keyboard.type('3');
  await expect(ta).toHaveValue('Verse 1\nHello [D]there\nChorus x3\n');
  await ta.evaluate(t => t.setSelectionRange(0, 22));
  await page.getByRole('button', { name: 'Repeat the selected lines' }).click();
  await expect(ta).toHaveValue('Verse 1\n{start_of_repeat: x2}\nHello [D]there\n{end_of_repeat}\nChorus x3\n');
  // every example can be put in and drawn without an error
  for (let i = 0; i < 40; i++) { await help.click(); const b = page.locator('.sh-add'); if (i >= await b.count()) break; await b.nth(i).click(); }
  await expect(page.locator('.pc-prev canvas').first()).toBeVisible();
});

test('repeated lines get brackets with the number at the end, and stay on one page unless they are longer than one', async ({ page }) => {
  await openApp(page);
  const spans = (raw, opts) => page.evaluate(async ([raw, opts]) => {
    const { toChordPro, makeSheetPdf } = await import('/js/chordpro.js');
    const { map, fs } = await makeSheetPdf(toChordPro(raw, { name: 'Made Up' }).text, opts, null, { name: 'Made Up' });
    return { fs, W: map.W, rows: map.pages, reps: map.repeats || [] };
  }, [raw, opts]);
  for (const cols of [1, 2]) for (const size of ['m', 'fit']) for (const join of ['\n', '\n\n']) for (let n = 1; n < 26; n += 4) {
    const s = await spans(`Verse 1\n${block('verse', n)}${join}{start_of_repeat: x${n % 3 ? 4 : 12}}\n${block('repeat', 4)}\n\n${block('repeat', 4)}\n{end_of_repeat}${join}${block('after', 3)}`, { size, cols });
    const say = `${cols} columns, ${size}, ${n} lines before`;
    expect(s.reps, say).toHaveLength(1);
    const [r] = s.reps, inside = s.rows[r.page].filter(x => x.top >= r.top - 2 && x.bot <= r.bot + 2 && x.x0 > r.left && x.x0 < r.right);
    expect(r, say).toMatchObject({ starts: true, stops: true, n: n % 3 ? 4 : 12 });
    expect(inside.filter(x => x.toks.map(t => t.s).join('').startsWith('madeuprepeat')), say).toHaveLength(8);
    expect(Math.max(...inside.flatMap(x => x.toks.map(t => t.b))), say).toBeLessThan(r.right);   // the bracket is clear of the words
    expect(r.end, say).toBeLessThan(s.W);
  }
  // longer than a page: open at the page end, the number only at the real end
  const long = await spans(`{start_of_repeat: x3}\n${block('repeat', 30)}\n{end_of_repeat}`, { size: 'm', cols: 1 });
  expect(long.reps.map(r => [r.page, r.starts, r.stops])).toEqual([[0, true, false], [1, false, true]]);
  expect((await spans(`Chorus x3\n${block('repeat', 3)}`, { size: 'm', cols: 1 })).reps).toEqual([]);   // a section has its number in the grey band
});

test('after the update, sheets with repeats are redrawn once; sheets with drawings are left alone', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.evaluate(async () => {
    const { db } = await import('/js/db.js'), song = await db.get('songs', 'song2'), pdf = await db.get('pdfs', 'song2');
    const text = '{title: Made Up}\n{start_of_chorus: Chorus}\n[G]Made up words x2\n[D]More of them';
    for (const [id, t, ann] of [['rep', text, {}], ['drawn', text, { 0: { strokes: [{ c: '#f00', w: .003, p: [.1, .1, .2, .2] }], texts: [] } }], ['plain', text.replace(' x2', '').replace('{start_of_chorus: Chorus}\n', ''), {}]]) {
      await db.put('songs', { ...song, id, name: id, std: undefined, ann, chordpro: { v: 1, text: t, opts: { size: 'fit', cols: 1 } }, updatedAt: 5 });
      await db.put('pdfs', { ...pdf, id });
    }
    localStorage.setItem('mpt.stdRedraw', '9');
  });
  await openApp(page);
  await expect(page.locator('.toast')).toContainText('1 standard sheet with your drawings left as before', { timeout: 15000 });
  const state = await page.evaluate(async () => { const { db } = await import('/js/db.js'); const out = {}; for (const id of ['rep', 'drawn', 'plain']) out[id] = (await db.get('songs', id)).updatedAt !== 5; return out; });
  expect(state).toEqual({ rep: true, drawn: false, plain: false });
  // from v1.72.0 on, repeated lines look different again (and from v1.76.0 section names do, so 'rep' has none here)
  await page.evaluate(async () => {
    const { db } = await import('/js/db.js'), rep = await db.get('songs', 'rep'), pdf = await db.get('pdfs', 'song2');
    await db.put('songs', { ...rep, updatedAt: 5, chordpro: { ...rep.chordpro, text: rep.chordpro.text.replace('{start_of_chorus: Chorus}\n', '') } });
    await db.put('songs', { ...rep, id: 'lines', name: 'lines', updatedAt: 5, chordpro: { ...rep.chordpro, text: '{title: Made Up}\n{start_of_repeat: x3}\n[G]Made up words\n[D]More of them\n{end_of_repeat}' } });
    await db.put('pdfs', { ...pdf, id: 'lines' });
    localStorage.setItem('mpt.stdRedraw', '10');
  });
  await openApp(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('mpt.stdRedraw'))).toBe('13');
  expect(await page.evaluate(async () => { const { db } = await import('/js/db.js'); return [(await db.get('songs', 'rep')).updatedAt !== 5, (await db.get('songs', 'lines')).updatedAt !== 5]; })).toEqual([false, true]);
});

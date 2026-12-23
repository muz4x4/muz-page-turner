import { test, expect, openApp, restore, fixture, makeBackup } from './helpers.js';

// Beats (v1.81.0, Muz): a few bars of rhythm made in the Beat editor, on the sheet or on the banner.
const BEAT = { id: 'b1', x: 0.3, y: 0.4, s: 0.0098, c: '#ff0000', box: false, sig: true, ts: [4, 4], grp: null,
  bars: [[{ d: 'q', t: 'E' }, { d: 'e', t: 'G' }, { d: 'e', t: 'F♯' }, { d: 'q', r: 1 }, { d: 'q' }]] };

// v1.82.0: triplets (one with a rest, one long and short, one with an accent), ties and repeats
const BEAT82 = { ...BEAT, bars: [[{ d: 'e', tr: 1, t: 'E' }, { d: 'e', tr: 1, r: 1 }, { d: 'e', tr: 1, tie: 1 }, { d: 'q', tr: 2 }, { d: 'e', tr: 2 }, { d: 'h', tie: 1 }], [{ d: 'q', tr: 1, acc: 1 }, { d: 'q', tr: 1 }, { d: 'q', tr: 1 }, { d: 'h', tie: 1 }]], reps: [{ a: 0, z: 0, n: 3 }, { a: 1, z: 1, n: 2 }] };
const NONUM = { ...BEAT82, reps: [{ a: 0, z: 0, n: 1 }, { a: 1, z: 1, n: 1 }] };      // v1.82.1: repeat signs with no number

async function openEditor(page, { beats = [], held = [], text = 'Count in 4', pages = 2 } = {}) {
  await openApp(page);
  const id = await page.evaluate(async ([beats, held, text, pages]) => {
    const { PDFDocument, rgb } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
    const { addSongFromPdf, saveSong } = await import('/js/store.js');
    const d = await PDFDocument.create();
    for (let i = 0; i < pages; i++) d.addPage([595, 842]).drawRectangle({ x: 60, y: 760, width: 475, height: 20, color: rgb(0, 0, 0) });
    const s = await addSongFromPdf('Made up', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
    s.banner = { text, color: '#f5a623', size: 'm', allPages: false, ...(held.length ? { beats: held } : {}) };
    if (beats.length) s.ann = { 0: { strokes: [], texts: [], beats } };
    // the app reads a new song's key in the background, but never while Edit Song is open: have that done first
    await (await import('/js/transpose.js')).analyseSong(s);
    await saveSong(s);
    const el = document.createElement('div'); el.style.cssText = 'position:fixed;inset:0;z-index:50;display:grid'; document.body.append(el);
    (await import('/js/editor.js')).openEditor(el, s, { onDone() {} });
    return s.id;
  }, [beats, held, text, pages]);
  await expect(page.locator('.ed .rail-page')).toHaveText(`Page 1 of ${pages}`);
  await expect.poll(() => page.evaluate(() => !!document.querySelector('.ed .page-area').offsetWidth)).toBe(true);
  await page.waitForTimeout(300);
  return id;
}
// what is really stored on the device
const saved = (page, id) => page.evaluate(async i => { const s = await (await import('/js/db.js')).db.get('songs', i); return { page: (s.ann[0] || {}).beats || [], banner: s.banner.beats || [] }; }, id);
const bt = page => page.locator('.ed .bt');
const tap = (page, name) => bt(page).getByRole('button', { name, exact: true }).click();
const says = page => bt(page).locator('.bt-strip .say').allTextContents();
const onSheet = page => page.locator('.ed .beat');
const centre = async loc => { const r = await loc.boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
async function drag(page, a, b) {
  await page.mouse.move(...a); await page.mouse.down();
  await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps: 4 }); await page.mouse.move(...b, { steps: 4 });
  await page.mouse.up();
}
const chosen = page => page.evaluate(() => { const s = document.querySelector('.bt-strip .sel'); return s ? Math.round(+s.getAttribute('x')) : null; });

for (const [shape, size] of [['iPad', { width: 820, height: 1180 }], ['iPad sideways', { width: 1180, height: 820 }], ['iPhone', { width: 390, height: 844 }]])
  test(`make a beat, move it, resize it by its corner and edit it again: ${shape}`, async ({ page }) => {
    await page.setViewportSize(size);
    const id = await openEditor(page);
    await page.getByRole('button', { name: 'New beat' }).click();
    for (const n of ['Crotchet', 'Quaver', 'Quaver', 'Crotchet rest', 'Crotchet', 'Minim']) await tap(page, n);
    expect(await says(page)).toEqual(['✓ Bar 1', 'Bar 2: 2 beats left']);
    await tap(page, 'Put on sheet');
    await expect(onSheet(page)).toHaveClass(/sel/);
    await expect.poll(async () => (await saved(page, id)).page.map(b => b.bars)).toEqual([[[{ d: 'q' }, { d: 'e' }, { d: 'e' }, { d: 'q', r: 1 }, { d: 'q' }], [{ d: 'h' }]]]);
    const r0 = await onSheet(page).boundingBox(), at = await centre(onSheet(page));
    await drag(page, at, [at[0] + 20, at[1] + 40]);
    const r1 = await onSheet(page).boundingBox();
    expect(r1.x - r0.x).toBeCloseTo(20, 0); expect(r1.y - r0.y).toBeCloseTo(40, 0);
    await drag(page, [r1.x + r1.width, r1.y + r1.height], [r1.x + r1.width * 1.3, r1.y + r1.height * 1.3]);
    const r2 = await onSheet(page).boundingBox();
    expect(r2.width / r1.width).toBeCloseTo(1.3, 1);
    expect(r2.width / r2.height, 'the same shape').toBeCloseTo(r1.width / r1.height, 1);
    expect(Math.abs(r2.x - r1.x) + Math.abs(r2.y - r1.y), 'the other corner stays').toBeLessThan(2);
    await expect.poll(async () => (await saved(page, id)).page[0].s).toBeGreaterThan(0.012);
    // a slow computer can save part of the way through the drag: wait for the size that is on the sheet
    await expect.poll(async () => (await saved(page, id)).page[0].s * r1.width / r2.width).toBeCloseTo(0.0098, 4);
    const before = (await saved(page, id)).page[0];
    await page.mouse.click(...await centre(onSheet(page)));      // it is selected, so this opens it
    await expect(bt(page)).toBeVisible();
    await tap(page, 'Minim');
    await tap(page, 'Save');
    await expect.poll(async () => (await saved(page, id)).page[0].bars[1]).toEqual([{ d: 'h' }, { d: 'h' }]);
    expect((await saved(page, id)).page[0]).toMatchObject({ x: before.x, y: before.y, s: before.s });
    for (let i = 0; i < 4; i++) await page.locator('.ed .rail-btn', { hasText: 'Undo' }).click();
    await expect(onSheet(page)).toHaveCount(0);
    await expect.poll(async () => (await saved(page, id)).page).toEqual([]);
  });

test('the bars follow the time signature, and say what is missing or over', async ({ page }) => {
  await openEditor(page);
  await page.getByRole('button', { name: 'New beat' }).click();
  await tap(page, '3/4');
  for (let i = 0; i < 4; i++) await tap(page, 'Crotchet');
  expect(await says(page)).toEqual(['✓ Bar 1', 'Bar 2: 2 beats left']);
  await tap(page, 'Dot');
  expect(await says(page)).toEqual(['✓ Bar 1', 'Bar 2: 1½ beats left']);
  await tap(page, 'Semibreve');
  expect((await says(page))[1]).toBe('Bar 2: 2½ beats over');
  await tap(page, 'Delete note'); await tap(page, 'Delete note');
  expect(await says(page)).toEqual(['✓ Bar 1']);
  await tap(page, 'Whole bar rest');
  expect(await says(page)).toEqual(['✓ Bar 1', '✓ Bar 2']);
  await tap(page, 'Copy bar');
  expect(await says(page)).toHaveLength(3);
  await tap(page, 'Custom');
  await tap(page, 'Bottom 8');
  for (let i = 0; i < 4; i++) await bt(page).getByRole('button', { name: 'Top number up' }).click();
  await expect(bt(page).getByRole('button', { name: '7/8 custom' })).toBeVisible();
  expect(await says(page)).toEqual(['Bar 1: 1 quaver left', '✓ Bar 2', '✓ Bar 3']);
  await tap(page, '3+2+2');
  await expect(bt(page).getByRole('button', { name: '3+2+2' })).toHaveAttribute('aria-pressed', 'true');
});

test('quavers are joined by the beat, and by the chosen way in 7/8', async ({ page }) => {
  await openApp(page);
  const beams = await page.evaluate(async () => {
    const { beatLayout } = await import('/js/beat.js');
    // a beam is the only thing half a space thick, along the top of the stems
    const count = (ts, grp, n) => (beatLayout({ ts, grp, sig: false, s: 0.01, bars: [Array.from({ length: n }, () => ({ d: 'e' }))] }).path.match(/M[\d.]+ -2L[\d.]+ -2L[\d.]+ -1\.5L/g) || []).length;
    return [count([4, 4], null, 8), count([3, 4], null, 6), count([6, 8], null, 6), count([7, 8], [2, 2, 3], 7), count([12, 8], null, 12)];
  });
  expect(beams).toEqual([4, 3, 2, 3, 4]);
});

test('arrow keys go from note to note and never turn the page; Delete removes one; they move the cursor in a name', async ({ page }) => {
  const id = await openEditor(page, { beats: [BEAT] });
  await page.mouse.click(...await centre(onSheet(page)));
  await page.mouse.click(...await centre(onSheet(page)));
  await expect(bt(page)).toBeVisible();
  const press = async k => { await page.waitForTimeout(140); await page.keyboard.press(k); return chosen(page); };
  const last = await press('ArrowLeft'), before = await press('ArrowLeft'), first = await press('ArrowUp');
  expect(before).toBeLessThan(last); expect(first).toBeLessThan(before);
  expect(await press('ArrowRight')).toBe(before);
  await press('PageDown'); await press('PageUp');                 // a pedal set to page keys does the same
  expect(await chosen(page)).toBe(before);
  await press('Delete');                                         // the crotchet rest goes
  expect(await says(page)).toEqual(['Bar 1: 1 beat left']);
  await tap(page, 'Type…');
  const box = bt(page).getByRole('textbox', { name: 'Name under the note' });
  await box.fill('ab');
  await page.waitForTimeout(140);
  await page.keyboard.press('ArrowLeft'); await page.keyboard.type('x'); await page.keyboard.press('Backspace'); await page.keyboard.type('c');
  await expect(box).toHaveValue('acb');
  await page.keyboard.press('Enter');
  await tap(page, 'Save');
  await expect(page.locator('.ed .rail-page')).toHaveText('Page 1 of 2');
  await expect.poll(async () => (await saved(page, id)).page[0].bars[0].map(n => n.t || n.d)).toEqual(['E', 'G', 'acb', 'q']);
  await page.waitForTimeout(140);
  await page.keyboard.press('ArrowRight');                       // back on the sheet, the pedal turns pages again
  await expect(page.locator('.ed .rail-page')).toHaveText('Page 2 of 2');
});

test('a beat dropped on the banner stays on it, the banner grows, and it can be taken off again', async ({ page }) => {
  const id = await openEditor(page, { beats: [BEAT] });
  const banner = page.locator('.ed .banner-cv'), small = await banner.boundingBox();
  await page.mouse.click(...await centre(onSheet(page)));
  await drag(page, await centre(onSheet(page)), [small.x + small.width * 0.65, small.y + small.height / 2]);
  await expect.poll(async () => { const s = await saved(page, id); return [s.page.length, s.banner.length]; }).toEqual([0, 1]);
  const big = await banner.boundingBox(), on = await onSheet(page).boundingBox();
  expect(big.height).toBeGreaterThan(small.height + 10);
  expect(on.y).toBeGreaterThan(big.y); expect(on.y + on.height).toBeLessThan(big.y + big.height);
  await drag(page, await centre(onSheet(page)), [big.x + big.width / 2, big.y + 500]);
  await expect.poll(async () => { const s = await saved(page, id); return [s.page.length, s.banner.length]; }).toEqual([1, 0]);
  expect((await banner.boundingBox()).height).toBeCloseTo(small.height, 0);
  await page.locator('.ed .rail-btn', { hasText: 'Undo' }).click();
  await expect.poll(async () => (await saved(page, id)).banner.length).toBe(1);
});

for (const [what, beat] of [['a beat', BEAT], ['triplets, ties and repeats', BEAT82], ['repeats with no number', NONUM]]) test(`Play and the PDF with notes show ${what} in the same place, on the sheet and on the banner`, async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(async beat => {
    const { PDFDocument } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js'), { addSongFromPdf } = await import('/js/store.js');
    const { renderPage, openBytes, drawPage } = await import('/js/pdfrender.js'), { exportAnnotatedPdf } = await import('/js/export.js');
    const d = await PDFDocument.create(); d.addPage([595, 842]);
    const box = (c, is) => {
      const g = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, u = 595 / c.width; let b = [9e9, 9e9, -1, -1];
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const k = (y * c.width + x) * 4; if (is(g[k], g[k + 1], g[k + 2])) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; }
      return b.map(n => n * u);
    };
    const out = [];
    for (const color of ['#f5a623', '#ffffff']) {
      const s = await addSongFromPdf('Made up', (await d.save()).slice().buffer, { type: 'file', name: 'x' });
      s.ann = { 0: { strokes: [], texts: [], beats: [beat] } };
      s.banner = { text: '', color, size: 'm', allPages: false, beats: [{ ...beat, id: 'b2', x: 0.5 }] };
      const doc = await openBytes((await exportAnnotatedPdf(s)).slice().buffer);
      for (const c of [await renderPage(s, 0, 1190), (await drawPage(doc, 1, 1190)).canvas]) out.push([box(c, (r, g, b) => r > 200 && g < 80 && b < 80), box(c, (r, g, b) => r < 60 && g < 60 && b < 60)]);
    }
    return out;
  }, beat);
  for (const [seen, pdf] of [[r[0], r[1]], [r[2], r[3]]]) for (const k of [0, 1]) {
    expect(seen[k][2] - seen[k][0], 'it is there').toBeGreaterThan(60);
    for (let i = 0; i < 4; i++) expect(Math.abs(seen[k][i] - pdf[k][i])).toBeLessThan(2.5);
  }
});

test('opening Edit Song or the Beat editor and leaving changes nothing', async ({ page }) => {
  const id = await openEditor(page, { beats: [BEAT] });
  const all = () => page.evaluate(async i => JSON.stringify(await (await import('/js/db.js')).db.get('songs', i)), id);
  const was = await all();
  await page.mouse.click(...await centre(onSheet(page)));
  await page.mouse.click(...await centre(onSheet(page)));
  await tap(page, 'Crotchet');
  await tap(page, 'Cancel');
  await page.getByRole('button', { name: 'Leave' }).click();
  await expect(bt(page)).toHaveCount(0);
  await page.locator('.ed').getByRole('button', { name: 'Done', exact: true }).click();
  await page.waitForTimeout(500);
  expect(await all()).toBe(was);
});

for (const v of ['v1.81', 'v1.82']) test(`a backup with beats comes back the same: ${v}`, async ({ page }) => {
  await openApp(page);
  await restore(page, fixture(`backup-${v}.json`));
  const beats = d => { const s = d.songs.find(x => x.id === 'song1'); return [s.ann[0].beats, s.banner.beats]; };
  expect(beats(await makeBackup(page))).toEqual(beats(JSON.parse(fixture(`backup-${v}.json`))));
});

test('the date under the title is clear of the first grey band when there is no artist or key', async ({ page }) => {
  await openApp(page);
  const [plain, artist] = await page.evaluate(async () => {
    const { makeSheetPdf } = await import('/js/chordpro.js'), { openBytes, drawPage } = await import('/js/pdfrender.js');
    const top = async extra => {
      const { bytes } = await makeSheetPdf('{start_of_verse: Verse}\nMade up words', { size: 'm' }, null, { name: 'Made Up', date: '23 Dec 2026', ...extra });
      const { canvas: c } = await drawPage(await openBytes(bytes.slice().buffer), 1, 595), g = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      for (let y = 0; y < c.height; y++) { const k = (y * c.width + Math.round(c.width * .8)) * 4; if (g[k] > 200 && g[k] < 240) return y; }
    };
    return [await top({}), await top({ artist: 'Example Band' })];
  });
  expect(plain).toBeGreaterThan(0);
  expect(plain).toBe(artist);
});

test('sending a set without my notes leaves the beats out, and with my notes takes them along', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.81.json'));
  const [clean, noted] = await page.evaluate(async () => {
    const { buildFile } = await import('/js/send.js');
    const sent = async notes => { const f = JSON.parse(await buildFile({ gigs: [], sets: [{ name: 'Set', songIds: ['song1'] }] }, { notes })); return f.songs.map(s => [(s.ann[0] || {}).beats || [], s.banner.beats || []].map(b => b.length)); };
    return [await sent(false), await sent(true)];
  });
  expect(clean).toEqual([[0, 0]]);
  expect(noted).toEqual([[1, 1]]);
});

// ---------- v1.82.0 (Muz): triplets, repeats, and ties across both ----------
// The notes in the editor, saved through “Put on sheet”: q, e. (dotted), re (rest), e3 (in a triplet), ~ (tied)
const short = bars => bars.map(bar => bar.map(n => (n.r ? 'r' : '') + n.d + (n.dot ? '.' : '') + (n.tr ? '3' : '') + (n.tie ? '~' : '')).join(' '));
async function put(page, id) {
  await tap(page, 'Put on sheet');
  await expect.poll(async () => (await saved(page, id)).page.length).toBe(1);
  return (await saved(page, id)).page[0];
}
const newBeat = async page => { const id = await openEditor(page); await page.getByRole('button', { name: 'New beat' }).click(); return id; };
// ‹: from the note just added (it is the one lit up), 1 is the note before it. Just opened, 1 is the last note.
const left = async (page, n = 1) => { for (let i = 0; i < n; i++) await bt(page).getByRole('button', { name: 'Note before' }).click(); };

test('triplets go in with one tap and are counted right', async ({ page }) => {
  const id = await newBeat(page);
  await tap(page, 'Triplet');
  await tap(page, 'Triplet: Three quavers');
  expect(await says(page)).toEqual(['Bar 1: 3 beats left']);
  await tap(page, 'Triplet: Crotchet, quaver');
  await tap(page, 'Triplet: Three crotchets');
  expect(await says(page)).toEqual(['✓ Bar 1']);
  await tap(page, 'Triplet: Three semiquavers');                 // the bar is full: a new one
  expect(await says(page)).toEqual(['✓ Bar 1', 'Bar 2: 3½ beats left']);
  const b = await put(page, id);
  expect(short(b.bars)).toEqual(['e3 e3 e3 q3 e3 q3 q3 q3', 's3 s3 s3']);
  expect(b.bars[0].map(n => n.tr)).toEqual([1, 1, 1, 2, 2, 3, 3, 3]);
});

test('a triplet stays full when its notes are changed or deleted', async ({ page }) => {
  const id = await newBeat(page), now = () => page.evaluate(() => [...document.querySelectorAll('.bt-strip .say')].map(e => e.textContent).join());
  await tap(page, 'Triplet');
  await tap(page, 'Triplet: Three quavers');
  await left(page, 2);                                           // the first note
  await tap(page, 'Crotchet');                                   // takes the second one's room
  expect(await now()).toBe('Bar 1: 3 beats left');
  await tap(page, 'Minim');                                      // too long: nothing changes
  await tap(page, 'Quaver');                                     // short again: a rest fills it
  await tap(page, 'Dot');                                        // takes half of the rest
  expect(await now()).toBe('Bar 1: 3 beats left');
  await bt(page).getByRole('button', { name: 'Add after it' }).click();
  await tap(page, 'Crotchet');                                   // goes after the triplet, never inside it
  expect(await now()).toBe('Bar 1: 2 beats left');
  expect(short((await put(page, id)).bars)).toEqual(['e.3 rs3 e3 q']);
  await page.mouse.click(...await centre(onSheet(page)));
  await left(page, 2);
  await tap(page, 'Delete note');                                // turns into a rest
  await tap(page, 'Save');
  await expect.poll(async () => short((await saved(page, id)).page[0].bars)).toEqual(['e.3 rs3 re3 q']);
  await page.mouse.click(...await centre(onSheet(page)));
  await left(page, 2);
  await tap(page, 'Delete note');                                // a rest: the whole triplet goes
  await tap(page, 'Save');
  await expect.poll(async () => short((await saved(page, id)).page[0].bars)).toEqual(['q']);
});

test('notes already there become a triplet, and the 3 comes off again', async ({ page }) => {
  const id = await newBeat(page);
  for (const n of ['Crotchet', 'Quaver', 'Quaver', 'Quaver']) await tap(page, n);
  await left(page, 2);
  await tap(page, 'Triplet');
  await tap(page, 'Make these 3 notes a triplet');
  expect(await says(page)).toEqual(['Bar 1: 2 beats left']);
  await tap(page, 'Take the 3 off');
  expect(await says(page)).toEqual(['Bar 1: 1½ beats left']);
  await tap(page, 'Undo');
  expect(short((await put(page, id)).bars)).toEqual(['q e3 e3 e3']);
});

test('ties go in and out of triplets, over bar lines and repeat signs, but not to a rest', async ({ page }) => {
  await newBeat(page);
  const arcs = () => page.evaluate(() => (document.querySelector('.bt-strip g path').getAttribute('d').match(/M[\d.]+ 1\.9C/g) || []).length);
  await tap(page, 'Minim'); await tap(page, 'Crotchet'); await tap(page, 'Tie');
  expect(await arcs()).toBe(0);
  await expect(bt(page).locator('.bt-says')).toHaveText('The tie goes to the next note you add.');
  await tap(page, 'Triplet'); await tap(page, 'Triplet: Three quavers'); await tap(page, 'Tie');
  expect(await arcs(), 'into the triplet').toBe(1);
  await tap(page, 'Semibreve'); await tap(page, 'Tie');
  expect(await arcs(), 'out of it, over the bar line').toBe(2);
  await tap(page, 'Repeat');
  expect(await arcs(), 'back to the start of the repeat').toBe(3);
  await tap(page, 'Whole bar rest');
  expect(await arcs(), 'nothing to hold into now').toBe(2);
  await left(page, 1);
  await tap(page, 'Tie'); await tap(page, 'Tie');                // off, then refused
  await expect(page.locator('.toast', { hasText: 'A tie needs a note next' })).toBeVisible();
});

test('repeats: pick the bars and how many times, they follow their bars, and a tap on the sign opens them', async ({ page }) => {
  const id = await newBeat(page), more = bt(page).locator('.bt-more');
  for (let i = 0; i < 3; i++) await tap(page, 'Semibreve');
  await tap(page, 'Repeat');
  await expect(more.locator('b')).toHaveText(['1', '3', '×2']);
  await tap(page, 'From bar up'); await tap(page, 'Times up'); await tap(page, 'Times up');
  await expect(more.locator('b')).toHaveText(['2', '3', '×4']);
  await expect(bt(page).locator('.bt-strip g text')).toHaveText(['×4']);
  await tap(page, 'Repeat');                                     // closes it
  await expect(more).toBeHidden();
  await left(page, 2);                                           // bar 1
  await tap(page, 'Copy bar');
  await left(page, 1);
  await tap(page, 'Repeat');                                     // bar 1 gets one of its own, up to where it is
  await expect(more.locator('b')).toHaveText(['1', '1', '×2']);
  await tap(page, 'To bar up');
  await expect(bt(page).getByRole('button', { name: 'To bar up' }), 'stops at the next repeat').toBeDisabled();
  await tap(page, 'Repeat');
  // asked of the page itself: boundingBox() is not reliable for words inside a drawing in Safari's engine
  const sign = await bt(page).locator('.bt-strip g text').nth(1).evaluate(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y + r.height / 2 }; });
  await page.mouse.click(sign.x - 6, sign.y);
  await expect(more).toBeVisible();
  await expect(more.locator('b')).toHaveText(['3', '4', '×4']);
  await tap(page, 'No repeat');
  await expect(more).toBeHidden();
  await tap(page, 'Undo');
  await tap(page, 'Delete note');                                // the chosen note is bar 1's: the whole bar goes
  const b = await put(page, id);
  expect([b.bars.length, b.reps]).toEqual([3, [{ a: 0, z: 0, n: 2 }, { a: 1, z: 2, n: 4 }]]);
});

test('a beat from v1.81.0 opens, and saving it unchanged keeps it the same', async ({ page }) => {
  const old = JSON.parse(fixture('backup-v1.81.json')).songs.find(s => s.id === 'song1').ann[0].beats[0];
  const id = await openEditor(page, { beats: [old] });
  await page.mouse.click(...await centre(onSheet(page)));
  await page.mouse.click(...await centre(onSheet(page)));
  expect(await says(page)).toEqual(['✓ Bar 1', '✓ Bar 2']);
  await tap(page, 'Save');
  await page.waitForTimeout(500);
  expect((await saved(page, id)).page).toEqual([old]);
});

// Muz, v1.81.0 on a real iPad: the top buttons sat under the status bar. A test browser has no status bar, so its room is pretended.
for (const [shape, size, [top, right, bottom, left]] of [['iPad', { width: 820, height: 1180 }, [32, 0, 25, 0]], ['iPad sideways', { width: 1180, height: 820 }, [32, 0, 25, 0]],
  ['iPhone', { width: 390, height: 844 }, [59, 0, 34, 0]], ['iPhone sideways', { width: 844, height: 390 }, [0, 59, 21, 59]]])
  test(`the Beat editor stays clear of the status bar and the edges of the screen: ${shape}`, async ({ page }) => {
    await page.setViewportSize(size);
    await openEditor(page);
    await page.addStyleTag({ content: `:root { --sat: ${top}px !important; --sar: ${right}px !important; --sab: ${bottom}px !important; --sal: ${left}px !important; }` });
    await page.getByRole('button', { name: 'New beat' }).click();
    await tap(page, 'Crotchet'); await tap(page, 'Triplet');
    const out = await page.evaluate(([top, right, bottom, left]) => {
      const bad = [], body = document.querySelector('.bt-body'), inside = r => r.top >= top && r.left >= left && r.right <= innerWidth - right;
      for (const b of document.querySelectorAll('.bt-head button')) { const r = b.getBoundingClientRect(), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); if (!inside(r) || !(b === at || b.contains(at))) bad.push('top: ' + b.textContent); }
      for (const b of body.querySelectorAll('button')) { const r = b.getBoundingClientRect(); if (r.width && (r.left < left || r.right > innerWidth - right)) bad.push('side: ' + (b.getAttribute('aria-label') || b.textContent)); }
      const last = document.querySelector('.bt-sheet').getBoundingClientRect();      // the music window goes right down to the edge
      if (body.getBoundingClientRect().bottom > innerHeight - bottom || last.bottom > innerHeight - bottom || last.bottom < innerHeight - bottom - 1) bad.push('bottom');
      return bad;
    }, [top, right, bottom, left]);
    expect(out).toEqual([]);
  });

test('a repeat can show its signs with no number (Muz, v1.82.1)', async ({ page }) => {
  const id = await newBeat(page), more = bt(page).locator('.bt-more'), numbers = bt(page).locator('.bt-strip g text');
  const wide = () => page.evaluate(() => [document.querySelector('.bt-strip').layout.w, document.querySelector('.bt-strip').layout.signs.length]);
  await tap(page, 'Semibreve');
  await tap(page, 'Repeat');
  await expect(numbers).toHaveText(['×2']);
  const [w2] = await wide();
  await tap(page, 'Times down');
  await expect(more.locator('b')).toHaveText(['1', '1', 'No number']);
  await expect(bt(page).getByRole('button', { name: 'Times down' })).toBeDisabled();
  await expect(numbers).toHaveCount(0);
  const [w1, signs] = await wide();
  expect(signs, 'both signs are still there').toBe(2);
  expect(w1, 'no gap left where the number was').toBeLessThan(w2 - 2);
  await tap(page, 'Times up');
  await expect(numbers).toHaveText(['×2']);
  await tap(page, 'Times down');
  expect((await put(page, id)).reps).toEqual([{ a: 0, z: 0, n: 1 }]);
});

// ---------- v1.83.0 (Muz): a music window as big as possible, with zoom, so the editor need not be closed ----------
const win = page => page.evaluate(() => { const r = e => { const b = document.querySelector(e).getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }; return { win: r('.bt-sheet'), page: r('.bt-page'), beat: r('.bt-spot') }; });
const drawn = (page, n) => expect(bt(page).locator('.bt-page canvas')).toHaveAttribute('data-page', String(n));

for (const [shape, size, least] of [['iPad', { width: 820, height: 1180 }, [820, 420]], ['iPad sideways', { width: 1180, height: 820 }, [500, 700]], ['iPhone', { width: 390, height: 844 }, [390, 120]]])
  test(`the music window has all the spare room, and shows the beat where it will go: ${shape}`, async ({ page }) => {
    await page.setViewportSize(size);
    const id = await openEditor(page);
    await page.getByRole('button', { name: 'New beat' }).click();
    for (const n of ['Crotchet', 'Quaver', 'Quaver', 'Minim']) await tap(page, n);
    await drawn(page, 1);
    const a = await win(page);
    expect(a.win.w).toBeGreaterThanOrEqual(least[0]); expect(a.win.h).toBeGreaterThanOrEqual(least[1]);
    expect(a.beat.y).toBeGreaterThan(a.win.y); expect(a.beat.y + a.beat.h).toBeLessThan(a.win.y + a.win.h);
    const b = await put(page, id), band = a.page.h - a.page.w * 842 / 595;
    expect((a.beat.x - a.page.x) / a.page.w).toBeCloseTo(b.x, 2);
    expect((a.beat.y - a.page.y - band) / (a.page.h - band)).toBeCloseTo(b.y, 2);
  });

test('pinch and drag in the music window; the zoom stays while notes are added; Normal size goes back', async ({ page }) => {
  await openEditor(page);
  await page.getByRole('button', { name: 'New beat' }).click();
  await tap(page, 'Crotchet'); await drawn(page, 1);
  const a = await win(page), mid = [a.win.x + a.win.w / 2, a.win.y + a.win.h / 2], normal = bt(page).getByRole('button', { name: 'Normal size' });
  await expect(normal).toBeHidden();
  await page.evaluate(([x, y]) => {                               // two fingers, moving apart to twice the distance
    const el = document.querySelector('.bt-sheet'), ev = (t, id, dx) => el.dispatchEvent(new PointerEvent(t, { pointerId: id, pointerType: 'touch', clientX: x + dx, clientY: y, bubbles: true, cancelable: true }));
    ev('pointerdown', 11, -50); ev('pointerdown', 12, 50); ev('pointermove', 11, -100); ev('pointermove', 12, 100); ev('pointerup', 11, -100); ev('pointerup', 12, 100);
  }, mid);
  const b = await win(page);
  expect(b.page.w / a.page.w).toBeCloseTo(2, 1);
  await drag(page, [mid[0], mid[1] + 150], [mid[0] + 40, mid[1] + 110]);      // off the beat: a drag on it moves the beat (v1.85.0)
  const c = await win(page);
  expect(c.page.x - b.page.x).toBeCloseTo(40, 0); expect(c.page.y - b.page.y).toBeCloseTo(-40, 0);
  await tap(page, 'Minim'); await tap(page, 'Crotchet');
  expect((await win(page)).page).toEqual(c.page);
  await normal.click();
  expect((await win(page)).page.w).toBeCloseTo(a.page.w, 0);
  await expect(normal).toBeHidden();
  await drag(page, mid, [mid[0], mid[1] + 5000]);                // the beat is out of sight: a way back to it
  if (await bt(page).getByRole('button', { name: 'Show the beat' }).isVisible()) await tap(page, 'Show the beat');
  const d = await win(page);
  expect(d.beat.y).toBeGreaterThan(d.win.y);
});

test('Full sheet fills the screen, its pages turn, and Back to notes loses nothing', async ({ page }) => {
  const id = await openEditor(page), more = n => bt(page).getByRole('button', { name: n, exact: true });
  await page.getByRole('button', { name: 'New beat' }).click();
  await tap(page, 'Crotchet'); await tap(page, 'Minim');
  const before = await says(page);
  await tap(page, 'Full sheet');
  await expect(more('Crotchet')).toBeHidden(); await expect(more('Put on sheet')).toBeHidden();
  const a = await win(page);
  expect(a.win).toEqual({ x: 0, y: 0, w: 820, h: 1180 });
  expect(a.page.h, 'the whole page is in view').toBeLessThanOrEqual(1181);
  expect(a.beat.w).toBeGreaterThan(20);
  await expect(more('Previous page')).toBeHidden();
  await page.keyboard.press('ArrowRight');                       // the pedal turns its pages here
  await drawn(page, 2);
  await expect(bt(page).locator('.bt-count')).toHaveText('Page 2 of 2');
  await page.keyboard.press('Delete');                           // nothing is deleted out of sight
  await tap(page, 'Show the beat');
  await drawn(page, 1);
  await more('Next page').click();
  await drawn(page, 2);
  await tap(page, 'Back to notes');
  await drawn(page, 1);
  expect(await says(page)).toEqual(before);
  await page.waitForTimeout(140);
  await page.keyboard.press('ArrowLeft');                        // and note to note again
  await tap(page, 'Quaver');
  expect(short((await put(page, id)).bars)).toEqual(['e h']);
  await expect(page.locator('.ed .rail-page')).toHaveText('Page 1 of 2');
});

test('a beat on the banner shows there in the music window as it changes', async ({ page }) => {
  await openEditor(page, { held: [{ ...BEAT, x: 0.5, y: 0 }] });
  await page.mouse.click(...await centre(onSheet(page))); await page.mouse.click(...await centre(onSheet(page)));
  await drawn(page, 1);
  const reach = () => page.evaluate(() => {                      // how far across the amber banner the black ink goes
    const c = document.querySelector('.bt-page canvas'), w = c.width, g = c.getContext('2d').getImageData(0, 0, w, Math.round(w * .3)).data; let far = 0;
    for (let y = 0; y < Math.round(w * .3); y++) {
      let ink = 0, amber = 0;
      for (let x = 0; x < w; x++) { const k = (y * w + x) * 4; if (g[k] < 60 && g[k + 1] < 60 && g[k + 2] < 60) ink = x; else if (g[k] > 230 && g[k + 2] < 60) amber++; }
      if (amber > w * .1) far = Math.max(far, ink);
    }
    return far / w;
  });
  await expect.poll(reach).toBeGreaterThan(.5);
  const was = await reach();
  await tap(page, 'Minim'); await tap(page, 'Copy bar');
  await expect.poll(reach).toBeGreaterThan(was + .03);
  const labels = await page.evaluate(() => [...document.querySelectorAll('.bt-strip .say')].map(t => { const r = t.getBoundingClientRect(); return [r.left, r.right]; }));
  for (let k = 1; k < labels.length; k++) expect(labels[k][0], 'the words under the bars do not run together').toBeGreaterThan(labels[k - 1][1]);
});

// ---------- v1.85.0 (Muz): the time signature can change part of the way through ----------
const timeOf = b => [b.ts, ...(b.tms || []).map(q => [q.k, ...q.ts])];
const inBar = (page, n, t) => bt(page).getByRole('button', { name: `Bar ${n} in ${t}` }).click();

test('a time signature change starts a new bar, holds from there on, or for one bar only', async ({ page }) => {
  const id = await openEditor(page);
  await page.getByRole('button', { name: 'New beat' }).click();
  await expect(bt(page).getByRole('button', { name: 'Time change' })).toBeDisabled();
  await tap(page, 'Semibreve');
  await tap(page, 'Time change');
  await inBar(page, 2, '3/4');                                   // bar 1 is full, so it is for the next one
  expect(await says(page)).toEqual(['✓ Bar 1', 'Bar 2: 3 beats left']);
  for (let i = 0; i < 6; i++) await tap(page, 'Crotchet');
  expect(await says(page)).toEqual(['✓ Bar 1', '✓ Bar 2', '✓ Bar 3']);
  await tap(page, 'This bar only');                              // the panel is still on bar 2, so bar 3 is in 4/4 again
  expect(await says(page)).toEqual(['✓ Bar 1', '✓ Bar 2', 'Bar 3: 1 beat left']);
  await tap(page, 'Crotchet');
  await tap(page, 'Whole bar rest');                             // a whole bar rest is as long as its bar
  expect(await says(page)).toEqual(['✓ Bar 1', '✓ Bar 2', '✓ Bar 3', '✓ Bar 4']);
  await tap(page, 'Put on sheet');
  await expect.poll(async () => (await saved(page, id)).page.map(timeOf)).toEqual([[[4, 4], [1, 3, 4], [2, 4, 4]]]);
  await page.mouse.click(...await centre(onSheet(page)));
  const x = await page.evaluate(() => { const s = document.querySelector('.bt-strip'), v = s.querySelector('svg').getBoundingClientRect(), q = s.layout.signs.find(q => q.time && q.b === 1); return [v.x + (q.x + q.w / 2) / s.layout.w * v.width, v.y + v.height * .4]; });
  await page.mouse.click(...x);                                  // tap the 3/4 itself to change it
  await inBar(page, 2, '6/8');
  expect((await says(page))[1]).toBe('✓ Bar 2');                 // three crotchets fill 6/8 too
  await tap(page, 'No change');
  expect((await says(page))[1]).toBe('Bar 2: 1 beat left');
  await tap(page, 'Undo');
  await tap(page, 'Save');
  await expect.poll(async () => (await saved(page, id)).page.map(timeOf)).toEqual([[[4, 4], [1, 6, 8], [2, 4, 4]]]);
});

test('a custom time part of the way through, and the first time signature still sets the start', async ({ page }) => {
  const id = await openEditor(page);
  await page.getByRole('button', { name: 'New beat' }).click();
  await tap(page, 'Semibreve'); await tap(page, 'Time change'); await inBar(page, 2, '6/8');
  await bt(page).getByRole('button', { name: 'Bar 2 in a custom time' }).click();
  await tap(page, 'Top number up');
  await tap(page, '2+3+2');
  for (let i = 0; i < 7; i++) await tap(page, 'Quaver');
  expect(await says(page)).toEqual(['✓ Bar 1', '✓ Bar 2']);
  await tap(page, '2/4');                                        // the row at the top
  expect(await says(page)).toEqual(['Bar 1: 2 beats over', '✓ Bar 2']);
  await tap(page, '4/4');
  await tap(page, 'Put on sheet');
  await expect.poll(async () => (await saved(page, id)).page.map(b => b.tms)).toEqual([[{ k: 1, ts: [7, 8], grp: [2, 3, 2] }]]);
});

test('time changes follow their bars when a bar is put in, copied or taken out', async ({ page }) => {
  await openApp(page);
  expect(await page.evaluate(async () => {
    const { changeTime, insertBar, removeBar, tidyTimes, barLeft, timeAt } = await import('/js/beat.js'), q = () => ({ d: 'q' });
    const beat = (tms, bars = 4) => ({ ts: [4, 4], grp: null, bars: Array.from({ length: bars }, () => [q()]), tms: tms.map(([k, ...ts]) => ({ k, ts, grp: null })) });
    const out = b => [b.ts.join('/'), ...(b.tms || []).map(t => t.k + ':' + t.ts.join('/'))].join(' '), r = {};
    let b = beat([[2, 3, 4]]); insertBar(b, 1); r.before = out(b); insertBar(b, 4); r.after = out(b);
    b = beat([[2, 3, 4], [3, 4, 4]]); removeBar(b, 2); r.oneBarGone = out(b);
    b = beat([[2, 3, 4]]); removeBar(b, 2); r.goesToNext = out(b);
    b = beat([[1, 3, 4]]); removeBar(b, 0); r.first = out(b);
    b = beat([[4, 3, 4]]); insertBar(b, 4); r.waits = [out(b), barLeft([q()], timeAt(b, 4))]; b = beat([[4, 3, 4]]); tidyTimes(b, true); r.done = [out(b), 'tms' in b];
    b = beat([[1, 3, 4], [3, 4, 4]]); changeTime(b, 1, [4, 4], false); r.same = out(b);
    b = beat([]); delete b.tms; changeTime(b, 1, [2, 4], true); r.one = out(b); changeTime(b, 1, [2, 4], false); r.on = out(b); changeTime(b, 1, null); r.none = out(b);
    return r;
  })).toEqual({ before: '4/4 3:3/4', after: '4/4 3:3/4', oneBarGone: '4/4', goesToNext: '4/4 2:3/4', first: '3/4', waits: ['4/4 4:3/4', 2], done: ['4/4', false], same: '4/4', one: '4/4 1:2/4 2:4/4', on: '4/4 1:2/4', none: '4/4' });
});

test('a beat with no time change is drawn and saved as before, and one from v1.85.0 comes back from a backup', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.85.json'));
  const beats = d => { const s = d.songs.find(x => x.id === 'song1'); return [s.ann[0].beats, s.banner.beats]; };
  expect(beats(await makeBackup(page))).toEqual(beats(JSON.parse(fixture('backup-v1.85.json'))));
  const r = await page.evaluate(async b => {
    const { beatLayout } = await import('/js/beat.js'), L = x => beatLayout(x);
    const plain = L(b), changed = L({ ...b, tms: [{ k: 1, ts: [3, 4], grp: null }] }), hidden = L({ ...b, sig: false, tms: [{ k: 1, ts: [3, 4], grp: null }] });
    return { signs: [plain, changed, hidden].map(l => l.signs.filter(s => s.time).length), wider: changed.w > plain.w + 1.5, clear: changed.notes.filter(n => n.b === 1).every(n => n.x > changed.signs.find(s => s.time).x + 1.5) };
  }, BEAT82);
  expect(r).toEqual({ signs: [0, 1, 1], wider: true, clear: true });
});

test('taking the last repeat or time change off a beat already on the sheet really takes it off', async ({ page }) => {
  const id = await openEditor(page, { beats: [{ ...BEAT, bars: [[{ d: 'w' }], [{ d: 'h', dot: 1 }]], reps: [{ a: 0, z: 0, n: 2 }], tms: [{ k: 1, ts: [3, 4], grp: null }] }] });
  await page.mouse.click(...await centre(onSheet(page))); await page.mouse.click(...await centre(onSheet(page)));
  await tap(page, 'Time change'); await tap(page, 'At bar down'); await tap(page, 'No change');
  const sign = await page.evaluate(() => { const s = document.querySelector('.bt-strip'), v = s.querySelector('svg').getBoundingClientRect(), q = s.layout.signs[0]; return [v.x + (q.x + q.w / 2) / s.layout.w * v.width, v.y + v.height * .4]; });
  await page.mouse.click(...sign); await tap(page, 'No repeat');
  await tap(page, 'Save');
  await expect.poll(async () => { const b = (await saved(page, id)).page[0]; return ['tms' in b, 'reps' in b]; }).toEqual([false, false]);
});

// ---------- v1.85.0 (Muz): put the beat where it goes while it is being made ----------
const spotAt = async (page, dx = 0) => { const b = (await win(page)).beat; return [b.x + b.w / 2 + dx, b.y + b.h / 2]; };
for (const [shape, size] of [['iPad', { width: 820, height: 1180 }], ['iPad sideways', { width: 1180, height: 820 }], ['iPhone', { width: 390, height: 844 }]])
  test(`drag the beat into place in the music window and on Full sheet, and carry on with the notes: ${shape}`, async ({ page }) => {
    await page.setViewportSize(size);
    const id = await openEditor(page);
    await page.getByRole('button', { name: 'New beat' }).click();
    await tap(page, 'Crotchet'); await tap(page, 'Crotchet'); await drawn(page, 1);
    const a = await win(page), p = await spotAt(page);
    await drag(page, p, [p[0] + 30, p[1] - 12]);
    const b = await win(page);
    expect(b.beat.x - a.beat.x).toBeCloseTo(30, 0); expect(b.beat.y - a.beat.y).toBeCloseTo(-12, 0);
    expect(b.page, 'the sheet stays still').toEqual(a.page);
    await tap(page, 'Minim');
    const c = await win(page);
    expect(c.beat.x, 'more notes go on to the right of where it was put').toBeCloseTo(b.beat.x, 0); expect(c.beat.y).toBeCloseTo(b.beat.y, 0);
    await tap(page, 'Full sheet'); await page.waitForTimeout(200);
    const q = await spotAt(page), f = await win(page), to = [f.page.x + f.page.w * .5, f.page.y + f.page.h * .8];
    await drag(page, q, to);
    const g = await win(page);
    expect(g.beat.y + g.beat.h / 2).toBeCloseTo(to[1], 0); expect(g.page).toEqual(f.page);
    await tap(page, 'Back to notes');
    await tap(page, 'Undo');                                     // back to where it was put the first time
    await tap(page, 'Full sheet'); await page.waitForTimeout(200);
    expect((await win(page)).beat.y).toBeCloseTo(f.beat.y, 0);
    await drag(page, await spotAt(page), to);
    const last = await win(page);
    await tap(page, 'Back to notes'); await tap(page, 'Put on sheet');
    await expect.poll(async () => (await saved(page, id)).page.length).toBe(1);
    const s = (await saved(page, id)).page[0], band = last.page.h - last.page.w * 842 / 595;
    expect(s.x).toBeCloseTo((last.beat.x - last.page.x) / last.page.w, 2);
    expect(s.y).toBeCloseTo((last.beat.y - last.page.y - band) / (last.page.h - band), 2);
    expect(s.bars).toEqual([[{ d: 'q' }, { d: 'q' }, { d: 'h' }]]);
  });

test('a beat is dropped on the banner and taken off it inside the editor, and Cancel leaves it alone', async ({ page }) => {
  const id = await openEditor(page, { beats: [{ ...BEAT, y: .1 }] }), mid = async () => centre(onSheet(page));
  await page.mouse.click(...await mid()); await page.mouse.click(...await mid());
  await drawn(page, 1);
  await tap(page, 'Full sheet'); await page.waitForTimeout(300);
  let w = await win(page);
  await drag(page, await spotAt(page), [w.page.x + w.page.w * .6, w.page.y + 34]);
  await page.waitForTimeout(400);
  await tap(page, 'Back to notes'); await tap(page, 'Save');
  await expect.poll(async () => { const s = await saved(page, id); return [s.page.length, s.banner.length]; }).toEqual([0, 1]);
  await page.mouse.click(...await mid()); if (!await bt(page).isVisible()) await page.mouse.click(...await mid());
  await drawn(page, 1); await tap(page, 'Full sheet'); await page.waitForTimeout(400);
  w = await win(page);
  await drag(page, await spotAt(page), [w.page.x + w.page.w * .5, w.page.y + w.page.h * .5]);
  await tap(page, 'Back to notes'); await tap(page, 'Cancel');
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
  expect((await saved(page, id)).banner.length).toBe(1);
  await page.mouse.click(...await mid()); if (!await bt(page).isVisible()) await page.mouse.click(...await mid());
  await drawn(page, 1); await tap(page, 'Full sheet'); await page.waitForTimeout(400);
  await drag(page, await spotAt(page), [w.page.x + w.page.w * .5, w.page.y + w.page.h * .5]);
  await tap(page, 'Back to notes'); await tap(page, 'Save');
  await expect.poll(async () => { const s = await saved(page, id); return [s.page.length, s.banner.length]; }).toEqual([1, 0]);
  expect((await saved(page, id)).page[0].y).toBeGreaterThan(.4);
});

test('held near the edge of the music window, the sheet moves along; a second finger zooms instead', async ({ page }) => {
  await openEditor(page);
  await page.getByRole('button', { name: 'New beat' }).click();
  await tap(page, 'Crotchet'); await drawn(page, 1);
  const a = await win(page), p = await spotAt(page);
  await page.mouse.move(...p); await page.mouse.down();
  await page.mouse.move(a.win.x + 200, a.win.y + 12, { steps: 5 });
  await expect.poll(async () => (await win(page)).page.y).toBeGreaterThan(a.page.y + 60);
  await page.mouse.up();
  const b = await win(page), q = await spotAt(page);
  await page.evaluate(([x, y]) => {
    const el = document.querySelector('.bt-sheet'), ev = (t, id, dx) => el.dispatchEvent(new PointerEvent(t, { pointerId: id, pointerType: 'touch', clientX: x + dx, clientY: y, bubbles: true, cancelable: true }));
    ev('pointerdown', 11, 0); ev('pointermove', 11, 30); ev('pointerdown', 12, 130); ev('pointermove', 12, 230); ev('pointerup', 11, 30); ev('pointerup', 12, 230);
  }, q);
  const c = await win(page);
  expect(c.page.w / b.page.w).toBeCloseTo(2, 1);
  expect((c.beat.x - c.page.x) / c.page.w, 'the beat is where it was').toBeCloseTo((b.beat.x - b.page.x) / b.page.w, 2);
});

// ---------- v1.86.0 (Muz): the first bar may have only some of its beats ----------
const picks = async (page, id) => (await saved(page, id)).page.map(b => [b.pick, b.bars.map(x => x.map(n => n.d).join(' '))]);

test('a pickup: two beats of 4/4, then full bars counted from the one after it', async ({ page }) => {
  const id = await openEditor(page);
  await page.getByRole('button', { name: 'New beat' }).click();
  await tap(page, 'Crotchet'); await tap(page, 'Crotchet');
  expect(await says(page)).toEqual(['Bar 1: 2 beats left']);
  await tap(page, 'Pickup');
  expect(await says(page)).toEqual(['✓ Pickup']);
  for (const n of ['Minim', 'Minim', 'Crotchet']) await tap(page, n);
  expect(await says(page)).toEqual(['✓ Pickup', '✓ Bar 1', 'Bar 2: 3 beats left']);
  await tap(page, 'Repeat');                                     // from bar 1, not from the pickup
  await expect(bt(page).locator('.bt-pick', { hasText: 'From bar' }).locator('b')).toHaveText('1');
  await tap(page, 'From bar down');
  await expect(bt(page).locator('.bt-pick', { hasText: 'From bar' }).locator('b')).toHaveText('Pickup');
  await tap(page, 'No repeat');
  await tap(page, 'Put on sheet');
  await expect.poll(() => picks(page, id)).toEqual([[2, ['q q', 'h h', 'q']]]);
  await page.mouse.click(...await centre(onSheet(page)));
  await tap(page, 'Pickup'); await tap(page, 'Longer pickup');
  expect((await says(page))[0]).toBe('Pickup: ½ beat left');
  await tap(page, 'Undo'); expect((await says(page))[0]).toBe('✓ Pickup');
  await tap(page, 'No pickup');
  expect((await says(page)).slice(0, 2)).toEqual(['Bar 1: 2 beats left', '✓ Bar 2']);
  await tap(page, 'Save');
  await expect.poll(async () => 'pick' in (await saved(page, id)).page[0]).toBe(false);
});

test('a pickup goes in front of a first bar that is already full, and an empty one is not kept', async ({ page }) => {
  const id = await openEditor(page);
  await page.getByRole('button', { name: 'New beat' }).click();
  await tap(page, 'Semibreve'); await tap(page, 'Pickup');
  expect(await says(page)).toEqual(['Pickup: 1 beat left', '✓ Bar 1']);
  await tap(page, 'No pickup');
  expect(await says(page)).toEqual(['✓ Bar 1']);
  await tap(page, 'Pickup'); await tap(page, 'Quaver'); await tap(page, 'Quaver');
  expect(await says(page)).toEqual(['✓ Pickup', '✓ Bar 1']);
  await tap(page, 'Put on sheet');
  await expect.poll(() => picks(page, id)).toEqual([[1, ['e e', 'w']]]);
});

test('a pickup is joined like the end of a bar, follows time changes, and comes back from a backup', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.86.json'));
  const beats = d => { const s = d.songs.find(x => x.id === 'song1'); return [s.ann[0].beats, s.banner.beats]; };
  expect(beats(await makeBackup(page))).toEqual(beats(JSON.parse(fixture('backup-v1.86.json'))));
  expect(await page.evaluate(async () => {
    const { beatLayout, leftIn, removeBar, tidyTimes } = await import('/js/beat.js'), e = () => ({ d: 'e' });
    const beat = pick => ({ ts: [4, 4], grp: null, sig: false, bars: [[e(), e(), e()], [{ d: 'w' }]], ...(pick ? { pick } : {}) });
    // the three quavers of a pickup: one on its own, then two joined. In a whole bar the first two are.
    const gaps = b => { const n = beatLayout(b).notes; return [n[1].x - n[0].x, n[2].x - n[1].x].map(v => v > 3); };
    const a = beat(1.5), c = beat(1.5), d = beat(3); removeBar(a, 0); c.ts = [1, 4]; tidyTimes(c); d.ts = [3, 4]; tidyTimes(d);
    return [gaps(beat(1.5)), gaps(beat()), leftIn(beat(1.5), 0), leftIn(beat(), 0), leftIn(beat(1.5), 1), 'pick' in a, 'pick' in c, 'pick' in d];
  })).toEqual([[true, false], [false, false], 0, 2.5, 0, false, false, false]);
});

test('staccato: a dot under the note, clear of its tie and name, kept when the note changes and never on a rest', async ({ page }) => {
  const id = await newBeat(page), mark = name => bt(page).getByRole('button', { name, exact: true });
  await tap(page, 'Crotchet'); await tap(page, 'Staccato');
  await expect(mark('Staccato')).toHaveClass(/on/);
  await tap(page, 'Accent'); await tap(page, 'E');
  await tap(page, 'Crotchet'); await expect(mark('Staccato')).not.toHaveClass(/on/);      // only on the note it was put on
  await tap(page, 'Crotchet rest'); await expect(mark('Staccato')).toBeDisabled();
  await left(page, 2);
  await tap(page, 'Staccato'); await expect(mark('Staccato')).not.toHaveClass(/on/);      // off, and on again
  await tap(page, 'Staccato');
  const b = await put(page, id);
  expect(b.bars).toEqual([[{ d: 'q', sta: 1, acc: 1, t: 'E' }, { d: 'q' }, { d: 'q', r: 1 }]]);

  const seen = await page.evaluate(async () => {
    const { beatLayout } = await import('/js/beat.js'), e = more => ({ d: 'q', ...more });
    const ink = bars => {                                          // the separate marks under the note heads, left to right
      const L = beatLayout({ ts: [4, 4], sig: false, bars }), k = 40, c = new OffscreenCanvas(L.w * k, L.h * k), x = c.getContext('2d');
      x.scale(k, k); x.translate(0, -L.y0); x.fill(new Path2D(L.path));
      const y = Math.round((1.95 - L.y0) * k), d = x.getImageData(0, y, c.width, Math.round((2.5 - 1.95) * k)), on = i => { for (let r = 0; r < d.height; r++) if (d.data[(r * d.width + i) * 4 + 3] > 90) return true; return false; };
      let n = 0; for (let i = L.notes[0].x * k | 0; i < L.bars[0].end * k; i++) if (on(i) && !on(i - 1)) n++;
      return { n, h: L.h };
    };
    const plain = ink([[e(), e()]]);
    return { plain: plain.n, one: ink([[e({ sta: 1 }), e()]]).n, named: ink([[e({ sta: 1, t: 'E' }), e()]]).n, tied: ink([[e({ sta: 1, tie: 1 }), e({ sta: 1 })]]).n, same: ink([[e({ sta: 1 }), e()]]).h === plain.h };
  });
  expect(seen).toEqual({ plain: 0, one: 1, named: 1, tied: 3, same: true });
});

test('staccato stays on the notes made into a triplet, and comes back from a backup', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.89.json'));
  const beats = d => { const s = d.songs.find(x => x.id === 'song1'); return [s.ann[0].beats, s.banner.beats]; };
  const back = beats(await makeBackup(page));
  expect(back).toEqual(beats(JSON.parse(fixture('backup-v1.89.json'))));
  expect(back.flat().every(b => b.bars.flat().some(n => n.sta))).toBe(true);
});

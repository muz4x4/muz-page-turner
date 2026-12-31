import { test, expect, openApp, restore, fixture } from './helpers.js';

// Nothing the person does may be lost without the app saying so (v1.69.0).
const song = (page, id) => page.evaluate(async i => (await import('/js/db.js')).db.get('songs', i), id);
const pdf = (page, id) => page.evaluate(async i => { const r = await (await import('/js/db.js')).db.get('pdfs', i); return r ? (await import('/js/backup.js')).toBase64(r.data) : null; }, id);
const originalPdf = JSON.parse(fixture('backup-v1.65.json')).songs.find(s => s.id === 'song1').pdf;
const row = (page, name) => page.locator('.song-row', { hasText: name });
// Every save fails as if storage were full, until allowed again.
const storageFull = page => page.evaluate(() => { window.realPut = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
const storageOk = page => page.evaluate(() => { IDBObjectStore.prototype.put = window.realPut; });
async function open(page, change = () => {}) {
  await openApp(page);
  const data = JSON.parse(fixture('backup-v1.65.json'));
  change(data);
  await restore(page, JSON.stringify(data));
}

test('a lost storage connection is made again without a restart', async ({ page }) => {
  await open(page);
  const kill = () => page.evaluate(() => {   // the connection in use now is dead for good, as iPadOS leaves it
    const real = window.realTx || (window.realTx = IDBDatabase.prototype.transaction); let dead = null;
    IDBDatabase.prototype.transaction = function (...a) {
      dead = dead || this;
      if (this === dead) throw new DOMException('The database connection is closing.', 'InvalidStateError');
      return real.apply(this, a);
    };
  });
  await kill();
  await page.evaluate(async () => (await import('/js/play.js')).startPlay(['song1', 'song2'], { title: 'Example Set' }));
  await expect(page.locator('.play-stage > canvas')).toHaveCount(1);
  await expect(page.locator('.play-problem')).toHaveCount(0);
  await page.locator('.play-exit').click();
  await kill();
  await page.evaluate(async () => { const { songById, saveSong } = await import('/js/store.js'); const s = songById('song1'); s.banner.text = 'after'; await saveSong(s); });
  expect((await song(page, 'song1')).banner.text).toBe('after');
});

test('Make standard sheet saves exactly the words that were checked', async ({ page }) => {
  await open(page, d => { delete d.songs.find(s => s.id === 'song1').artist; });
  const checked = await page.evaluate(async () => {
    const { songById } = await import('/js/store.js'), { pasteChords } = await import('/js/paste.js'), { toChordPro } = await import('/js/chordpro.js');
    const text = 'Drums start then everyone in\n\n[Verse]\nG        D\nMade up words here\n';
    pasteChords(() => {}, null, { song: songById('song1'), text, notes: [] });
    return toChordPro(text, { name: songById('song1').name, artist: '', fromPdf: true }).text;
  });
  await page.locator('.ck-overlay').getByRole('button', { name: 'Use standard sheet' }).click();
  await expect(page.locator('.pc-modal')).toHaveCount(0);
  const s = await song(page, 'song1');
  expect(s.chordpro.text).toBe(checked);
  expect(s.chordpro.text).toContain('Drums start then everyone in');
});

test('Edit Song says when a change was not saved, and keeps it until it is', async ({ page }) => {
  await open(page);
  await row(page, 'Example Song One').locator('.edit-song-btn').click();
  await storageFull(page);
  const ed = page.locator('.ed');
  await ed.getByRole('button', { name: 'Banner' }).click();
  await ed.locator('.banner-text').fill('Watch the drummer');
  await expect(ed.locator('.ed-unsaved')).toBeVisible();
  await ed.getByRole('button', { name: 'Done' }).click();
  const box = page.locator('.modal', { hasText: 'Not saved' });
  await expect(box).toContainText('out of storage space');
  await box.getByRole('button', { name: 'Try again' }).click();   // still full
  await expect(box).toBeVisible();
  await box.getByRole('button', { name: 'Keep editing' }).click();
  await expect(ed.locator('.banner-text')).toHaveValue('Watch the drummer');
  await storageOk(page);
  await ed.locator('.ed-unsaved').click();
  await expect(ed.locator('.ed-unsaved')).toBeHidden();
  await ed.getByRole('button', { name: 'Done' }).click();
  await expect(ed).toHaveCount(0);
  expect((await song(page, 'song1')).banner.text).toBe('Watch the drummer');
});

test('Leave without saving puts the song back as it was', async ({ page }) => {
  await open(page);
  const before = (await song(page, 'song1')).banner.text;
  await row(page, 'Example Song One').locator('.edit-song-btn').click();
  await storageFull(page);
  await page.locator('.ed').getByRole('button', { name: 'Banner' }).click();
  await page.locator('.ed .banner-text').fill('Never saved');
  await page.locator('.ed').getByRole('button', { name: 'Done' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Leave without saving' }).click();
  await expect(page.locator('.ed')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('Never saved');
  await storageOk(page);
  expect((await song(page, 'song1')).banner.text).toBe(before);
});

test('a failed save on a video note or anywhere else says so', async ({ page }) => {
  await open(page);
  await row(page, 'Example Video').locator('.edit-song-btn').click();
  await storageFull(page);
  await page.locator('.modal .banner-text').fill('Capo 2');
  await expect(page.locator('.toast')).toContainText('Not saved');
  await page.locator('.modal').getByRole('button', { name: 'Done' }).click();
  await page.waitForTimeout(300);
  await expect(page.locator('.modal .banner-text')).toHaveValue('Capo 2');
  await storageOk(page);
  await page.locator('.modal').getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.modal')).toHaveCount(0);
  expect((await song(page, 'video1')).banner.text).toBe('Capo 2');
});

// The app closing half way is the same as one of the saves never happening.
const failSong = page => page.evaluate(() => { const real = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...a) { if (this.name === 'songs') { IDBObjectStore.prototype.put = real; throw new DOMException('gone', 'DataError'); } return real.apply(this, a); }; });
const makeStandard = page => page.evaluate(async () => { try { await (await import('/js/standard.js')).applyStandard((await import('/js/store.js')).songById('song1'), { text: '{title: Example Song One}\n[Am]a made up [C]line' }); return ''; } catch (e) { return e.name; } });

test('Make standard sheet stopped half way leaves the original PDF as it was', async ({ page }) => {
  await open(page);
  const before = await song(page, 'song1');
  await failSong(page);
  expect(await makeStandard(page)).not.toBe('');
  expect(await pdf(page, 'song1')).toBe(originalPdf);
  expect(await pdf(page, 'song1~orig')).toBe(null);
  expect(await song(page, 'song1')).toEqual(before);
  expect(await page.evaluate(async () => { const s = (await import('/js/store.js')).songById('song1'); return [!!s.std, !!s.chordpro, s.pageCount]; })).toEqual([false, false, 2]);
  expect(await makeStandard(page)).toBe('');   // a second go works, and the kept original is the real one
  expect(await pdf(page, 'song1~orig')).toBe(originalPdf);
  await failSong(page);
  expect(await page.evaluate(async () => { try { await (await import('/js/standard.js')).useOriginal((await import('/js/store.js')).songById('song1')); return ''; } catch (e) { return 'failed'; } })).toBe('failed');
  expect((await song(page, 'song1')).std.on).toBe(true);
  expect(await pdf(page, 'song1~orig')).toBe(originalPdf);
  await page.evaluate(async () => (await import('/js/standard.js')).useOriginal((await import('/js/store.js')).songById('song1')));
  expect(await pdf(page, 'song1')).toBe(originalPdf);
});

test('an original kept by an interrupted older version is not overwritten', async ({ page }) => {
  await open(page);
  await page.evaluate(async () => { const { db } = await import('/js/db.js'); const r = await db.get('pdfs', 'song1');
    await db.put('pdfs', { id: 'song1~orig', data: r.data }); await db.put('pdfs', { id: 'song1', data: new Uint8Array([1, 2, 3]).buffer }); });
  expect(await makeStandard(page)).toBe('');
  expect(await pdf(page, 'song1~orig')).toBe(originalPdf);
});

test('Replace PDF on a standard sheet song lists what goes, and Cancel keeps it all', async ({ page }) => {
  await open(page, d => { d.songs.find(s => s.id === 'song1').ann = { 0: { strokes: [{ c: '#f00', w: .004, p: [.1, .1, .2, .2] }], texts: [] } }; });
  await makeStandard(page);
  await openApp(page);
  const before = await song(page, 'song1');
  const menu = async () => { await row(page, 'Example Song One').getByRole('button', { name: /^More for/ }).click(); await page.locator('.modal .btn', { hasText: 'Replace PDF' }).click(); };
  await menu();
  const box = page.locator('.modal', { hasText: 'Replace the PDF?' });
  await expect(box).toContainText('original PDF');
  await expect(box).toContainText('1 drawing');
  await expect(box).toContainText('chord text');
  await box.getByRole('button', { name: 'Cancel' }).click();
  expect(await song(page, 'song1')).toEqual(before);
  await menu();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), box.getByRole('button', { name: /Choose/ }).click()]);
  const other = JSON.parse(fixture('backup-v1.65.json')).songs.find(s => s.id === 'song2');
  await chooser.setFiles({ name: 'new.pdf', mimeType: 'application/pdf', buffer: Buffer.from(other.pdf, 'base64') });
  await expect(page.locator('.toast')).toContainText('PDF replaced');
  const after = await song(page, 'song1');
  expect([after.name, after.pageCount, after.std, after.chordpro]).toEqual([before.name, 1, undefined, undefined]);
  expect(await pdf(page, 'song1')).toBe(other.pdf);
  expect(await pdf(page, 'song1~orig')).toBe(null);
});

test('Replace PDF on an ordinary song goes straight to the file picker', async ({ page }) => {
  await open(page);
  await row(page, 'Example Song One').getByRole('button', { name: /^More for/ }).click();
  await Promise.all([page.waitForEvent('filechooser'), page.locator('.modal .btn', { hasText: 'Replace PDF' }).click()]);
});

for (const how of ['Cancel', 'a tap outside']) test(`Paste chords: ${how} asks before dropping what was pasted, and not when nothing was`, async ({ page }) => {
  await openApp(page);
  const win = page.locator('.pc-modal'), words = win.locator('textarea');
  const open = () => page.evaluate(async () => { (await import('/js/paste.js')).pasteChords(() => {}); });
  const leave = () => (how === 'Cancel' ? win.getByRole('button', { name: 'Cancel' }).click() : page.locator('.modal-back').first().dispatchEvent('pointerdown'));
  await open();
  await leave();
  await expect(win).toHaveCount(0);   // nothing typed: no question
  await open();
  await words.fill('C   G\nMade up words');
  await leave();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(words).toHaveValue('C   G\nMade up words');
  await leave();
  await page.getByRole('button', { name: 'Drop it' }).click();
  await expect(win).toHaveCount(0);
});

test('a change made just before the app leaves the screen is saved at once', async ({ page }) => {
  await open(page);
  await row(page, 'Example Song One').locator('.edit-song-btn').click();
  const ed = page.locator('.ed');
  await ed.getByRole('button', { name: 'Banner' }).click();
  await page.evaluate(() => {   // the app is closed before its own save timer comes round
    const real = window.setTimeout; window.setTimeout = (f, ms, ...a) => real(f, ms === 300 ? 60000 : ms, ...a);
  });
  await ed.locator('.banner-text').fill('Last word');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect.poll(async () => (await song(page, 'song1')).banner.text).toBe('Last word');
});

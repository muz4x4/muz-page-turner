import { test, expect, openApp, restore, makeBackup, fixture } from './helpers.js';

test('a backup from before gigs still restores', async ({ page }) => {
  await openApp(page);
  const r = await restore(page, fixture('backup-before-gigs.json'));
  expect(r).toMatchObject({ songs: 2, setlists: 1, runsheet: true });
  await expect(page.getByText('Example Song One').first()).toBeVisible();
  // The set and Run Sheet move into the base gig.
  const now = await makeBackup(page);
  const base = now.setlists.find(x => x.kind === 'gig' && x.base);
  expect(base).toMatchObject({ name: 'Basic Set', runsheetId: 'runsheet' });
  expect(now.setlists.find(x => x.id === 'set1')).toMatchObject({ gigId: base.id, songIds: ['song1', 'song2'] });
});

test('backing up and restoring loses nothing', async ({ page }) => {
  await openApp(page);
  const text = fixture('backup-v1.65.json'), before = JSON.parse(text);
  // Restore and back up again before the app reopens, so nothing else has touched the data.
  const after = await page.evaluate(async t => { const b = await import('/js/backup.js'); await b.restoreBackup(t); return JSON.parse(await b.makeBackup()); }, text);
  const byId = list => Object.fromEntries(list.map(x => [x.id, x]));
  expect(byId(after.songs)).toEqual(byId(before.songs));
  expect(byId(after.setlists)).toEqual(byId(before.setlists));
  expect(after.keymap).toEqual(before.keymap);
});

test('a wrong file is refused and nothing is lost', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  const share = JSON.stringify({ ...JSON.parse(fixture('backup-v1.65.json')), share: true });
  for (const bad of ['not json', '{}', '{"app":"another-app","songs":[]}', share]) {
    const msg = await page.evaluate(async t => { try { await (await import('/js/backup.js')).restoreBackup(t); return ''; } catch (e) { return e.message; } }, bad);
    expect(msg).not.toBe('');
  }
  expect((await makeBackup(page)).songs).toHaveLength(4);
});

test('importing a band share file keeps your own songs and drawings', async ({ page }) => {
  await openApp(page);
  const mine = JSON.parse(fixture('backup-v1.65.json'));
  mine.songs[1].ann = { 0: { texts: [{ t: 'my note' }] } };
  await restore(page, JSON.stringify(mine));
  const them = JSON.parse(fixture('backup-v1.65.json'));
  const song2 = { ...them.songs[1], name: 'Example Song Two (new name)' };
  delete song2.ann;
  const share = { app: 'muz-page-turner', format: 1, share: true, setlists: [{ id: 'theirs', kind: 'gig', name: 'Their Gig', base: false, createdAt: 9 }, { id: 'theirset', name: 'Their Set', gigId: 'theirs', songIds: ['song2'], createdAt: 9 }], songs: [song2] };
  await page.evaluate(async d => (await import('/js/backup.js')).importShare(d), share);
  const now = await makeBackup(page);
  expect(now.songs.map(s => s.id).sort()).toEqual(['runsheet', 'song1', 'song2', 'video1']);
  const s2 = now.songs.find(s => s.id === 'song2');
  expect(s2.name).toBe('Example Song Two (new name)');
  expect(s2.ann[0].texts[0].t).toBe('my note');
  expect(now.setlists.map(s => s.id)).toEqual(expect.arrayContaining(['base', 'gig2', 'set1', 'set2', 'theirs', 'theirset']));
});

// Restoring replaces everything, so a restore that fails must leave the device exactly as it was.
test('a damaged backup changes nothing on the device', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  const before = await makeBackup(page);
  const damage = {
    'unreadable PDF': d => { d.songs[1].pdf = '%%%damaged%%%'; },
    'unreadable original PDF': d => { d.songs[1].pdfOrig = '%%%'; },
    'song with no id': d => { delete d.songs[2].id; },
    'empty song': d => { d.songs[3] = null; },
    'unreadable set': d => { d.setlists[0].songIds = 'song1'; },
    'setlists not a list': d => { d.setlists = { a: 1 }; },
  };
  for (const [what, spoil] of Object.entries(damage)) {
    const d = JSON.parse(fixture('backup-before-gigs.json').replace('Example Song One', 'From the damaged file'));
    d.songs.push({ ...d.songs[0], id: 'extra' });
    spoil(d);
    const msg = await page.evaluate(async t => { try { await (await import('/js/backup.js')).restoreBackup(t); return ''; } catch (e) { return e.message; } }, JSON.stringify(d));
    expect(msg, what).toContain('Nothing on this device has been changed');
    const now = await makeBackup(page);
    expect({ ...now, exportedAt: 0 }, what).toEqual({ ...before, exportedAt: 0 });
  }
});

test('running out of space part way through a restore changes nothing', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  const before = await makeBackup(page);
  const msg = await page.evaluate(async t => {
    const real = IDBObjectStore.prototype.put; let n = 0;
    IDBObjectStore.prototype.put = function (...a) { if (++n === 4) throw new DOMException('full', 'QuotaExceededError'); return real.apply(this, a); };
    try { await (await import('/js/backup.js')).restoreBackup(t); return ''; } catch (e) { return e.message; } finally { IDBObjectStore.prototype.put = real; }
  }, fixture('backup-before-gigs.json'));
  expect(msg).toContain('enough space');
  expect({ ...await makeBackup(page), exportedAt: 0 }).toEqual({ ...before, exportedAt: 0 });
});

test('a set with no song list loads as an empty set', async ({ page }) => {
  await openApp(page);
  const d = JSON.parse(fixture('backup-before-gigs.json'));
  delete d.setlists[0].songIds;
  expect(await restore(page, JSON.stringify(d))).toMatchObject({ songs: 2, setlists: 1 });
  expect((await makeBackup(page)).setlists.find(s => s.id === 'set1').songIds).toEqual([]);
});

test('restoring from a file warns about work that is not backed up', async ({ page }) => {
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.evaluate(async () => {
    const s = await import('/js/store.js');
    localStorage.setItem('mpt.lastBackup', new Date(Date.now() - 1000).toISOString());
    s.songById('song1').name = 'Changed Today';
    await s.saveSong(s.songById('song1'));
  });
  const box = page.locator('.modal').last();
  const pick = async text => {
    await page.locator('.tabbar [data-view=settings]').click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Restore from backup file' }).click();
    await (await chooser).setFiles({ name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  };
  await pick(fixture('backup-v1.65.json'));
  await expect(box).toContainText('“old.json”');
  await expect(box).toContainText('with 3 songs');
  await expect(box).toContainText('not backed up');
  await box.getByRole('button', { name: 'Cancel' }).click();
  expect((await makeBackup(page)).songs.find(s => s.id === 'song1').name).toBe('Changed Today');

  await pick(fixture('backup-v1.65.json'));
  await box.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText(/Restored 3 songs|Restored 4 songs/)).toBeVisible();
  expect((await makeBackup(page)).songs.find(s => s.id === 'song1').name).toBe('Example Song One');
});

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

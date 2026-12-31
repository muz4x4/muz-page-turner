import { test, expect, openApp, restore, fixture } from './helpers.js';

const FOLDER = 'application/vnd.google-apps.folder', DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// A small pretend Google Drive. It records every request that could change something.
async function fakeDrive(page, pdf = '%PDF-1.4 pretend', chosen = { id: 'band', name: 'Example Band' }) {
  const files = [
    { id: 'band', name: 'Example Band', mimeType: FOLDER, parents: ['shared'] },
    { id: 'band-lists', name: 'Play Lists', mimeType: FOLDER, parents: ['band'] },
    { id: 'band-song', name: 'Example.docx', mimeType: DOCX, parents: ['band'] },
    { id: 'band-run', name: 'Run.docx', mimeType: DOCX, parents: ['band-lists'] },
  ];
  const changes = []; let n = 0;
  const add = f => { files.push(f); return f; };
  const match = (f, q) => {
    if (q.includes("'me' in owners") && f.parents[0].startsWith('shared')) return false;
    const name = /name = '([^']*)'/.exec(q), has = /name contains '([^']*)'/.exec(q);
    if (name && f.name !== name[1]) return false;
    if (has && !f.name.toLowerCase().includes(has[1].toLowerCase())) return false;
    const types = [...q.matchAll(/mimeType = '([^']*)'/g)].map(m => m[1]);
    if (types.length && !types.includes(f.mimeType)) return false;
    const parents = [...q.matchAll(/'([^']*)' in parents/g)].map(m => m[1]);
    return !parents.length || parents.some(p => f.parents.includes(p));
  };
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' };
  await page.route('https://www.googleapis.com/**', async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    const json = b => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(b) });
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const [, id, action] = /\/files\/?([^/]*)\/?([^/]*)$/.exec(url.pathname) || [];
    if (method === 'GET') {
      if (url.pathname.endsWith('/about')) return json({ storageQuota: { limit: '15000000000', usage: '1000' } });
      if (!id) return json({ files: files.filter(f => match(f, url.searchParams.get('q') || '')) });
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/pdf', body: pdf });
    }
    const body = (req.postDataBuffer() || '').toString(), meta = /\{[\s\S]*?"parents":\["([^"]*)"\]/.exec(body);
    const change = { method, id, action, parent: meta ? meta[1] : null, add: url.searchParams.get('addParents'), upload: url.pathname.startsWith('/upload/') };
    changes.push(change);
    const tags = /"appProperties":(\{[^}]*\})/.exec(body), appProperties = tags ? JSON.parse(tags[1]) : undefined;
    if (method === 'POST') {
      const nameM = /"name":"([^"]*)"/.exec(body), typeM = /"mimeType":"([^"]*)"/.exec(body);
      return json(add({ id: 'own' + ++n, name: nameM ? nameM[1] : 'x', mimeType: typeM ? typeM[1] : '', parents: [change.parent || 'unknown'], createdTime: new Date().toISOString(), appProperties }));
    }
    if (method === 'DELETE') { files.splice(files.findIndex(f => f.id === id), 1); return route.fulfill({ status: 204, headers: cors }); }
    const f = files.find(x => x.id === id), newName = /^\{"name":"([^"]*)"\}$/.exec(body);
    if (f && newName) f.name = newName[1];
    if (f && appProperties) f.appProperties = { ...f.appProperties, ...appProperties };
    return json({ id });
  });
  await page.addInitScript(chosen => {
    if (chosen) localStorage.setItem('mpt.bandFolder', JSON.stringify(chosen));
    localStorage.setItem('mpt.googleToken', JSON.stringify({ accessToken: 'pretend', expiresAt: Date.now() + 3600e3 }));
    // Safari's engine hides uploaded files (Blobs) from the test tool, so send the same bytes in a form it can see.
    const realFetch = window.fetch;
    window.fetch = async (url, o) => realFetch(url, o && o.body instanceof Blob ? { ...o, body: await o.body.arrayBuffer() } : o);
  }, chosen);
  return { files, changes };
}

// The only request allowed to name a band file is "copy", which reads it and makes a new file elsewhere.
function expectBandUntouched({ files, changes }) {
  for (const c of changes) {
    if (c.id.startsWith('band')) expect(c, 'a change aimed at the band’s folder').toMatchObject({ method: 'POST', action: 'copy' });
    if (c.method === 'POST') expect(c.parent, 'every new file says which folder it goes in').toBeTruthy();
    for (const p of [c.parent, c.add]) if (p) expect(p, 'a new file put in the band’s folder').not.toMatch(/^band/);
  }
  expect(files.filter(f => f.id.startsWith('band'))).toHaveLength(4);
}

test('importing from the band’s folder never changes it', async ({ page }) => {
  const drive = await fakeDrive(page);
  await openApp(page);
  const r = await page.evaluate(async () => {
    const d = await import('/js/drive.js');
    const found = await d.searchBand('example'), lists = await d.listPlaylists();
    const pdf = await d.convertToPdf(found[0]);
    return { found: found.map(f => f.name), lists: lists.files.map(f => f.name), bytes: pdf.byteLength };
  });
  expect(r.found).toEqual(['Example.docx']);
  expect(r.lists).toEqual(['Run.docx']);
  expect(r.bytes).toBeGreaterThan(0);
  expect(drive.changes.some(c => c.action === 'copy')).toBe(true);
  expect(drive.files.some(f => f.name.startsWith('TEMP')), 'the temporary copy is cleaned up').toBe(false);
  expectBandUntouched(drive);
});

test('backing up only writes to the app’s own folder', async ({ page }) => {
  const drive = await fakeDrive(page);
  await openApp(page);
  await page.evaluate(async () => {
    const d = await import('/js/drive.js');
    await d.findBand();
    await d.backupToDrive('{"app":"muz-page-turner","songs":[]}', [{ name: 'Example', sig: 'a', bytes: new Uint8Array([1, 2, 3]) }]);
  });
  expect(drive.files.some(f => /^Muz Page Turner backup .*\.json$/.test(f.name))).toBe(true);
  expect(drive.files.some(f => f.name === 'Example.pdf')).toBe(true);
  expectBandUntouched(drive);
});

test('the safety guard refuses to move files into or out of the band’s folder', async ({ page }) => {
  const drive = await fakeDrive(page);
  await openApp(page);
  const messages = await page.evaluate(async () => {
    const d = await import('/js/drive.js');
    await d.findBand();
    const own = (await d.listBackupFolders())[0].id, out = [];
    for (const [a, b] of [['band', own], [own, 'band'], ['someone-elses', own]]) {
      try { await d.moveBackups(a, b); out.push('ALLOWED'); } catch (e) { out.push(e.message); }
    }
    return out;
  });
  for (const m of messages) expect(m).toContain('Blocked');
  expectBandUntouched(drive);
});

test('a reinstalled app does not send unchanged song PDFs again', async ({ page }) => {
  const drive = await fakeDrive(page);
  await openApp(page);
  const backup = (sig, forget) => page.evaluate(async ([sig, forget]) => {
    if (forget) for (const k of Object.keys(localStorage)) if (k.startsWith('mpt.pdfSigs.')) localStorage.removeItem(k);
    const d = await import('/js/drive.js');
    await d.backupToDrive('{"app":"muz-page-turner","songs":[]}', [{ name: 'Example', sig, bytes: new Uint8Array([1, 2, 3]) }]);
    return d.backupToDrive.lastMade;
  }, [sig, forget]);
  expect(await backup('a'), 'first backup').toBe(1);
  expect(await backup('a', true), 'same song, new install').toBe(0);
  expect(await backup('b', true), 'changed song').toBe(1);
  expect(await backup('b', true), 'unchanged after the change').toBe(0);
  expect(drive.files.filter(f => f.name === 'Example.pdf')).toHaveLength(1);
  expectBandUntouched(drive);
});

test('only songs with a banner, drawing or text box are called “with notes”', async ({ page }) => {
  const drive = await fakeDrive(page);
  await openApp(page);
  const r = await page.evaluate(async () => {
    const { hasNotes } = await import('/js/annot.js'), d = await import('/js/drive.js');
    const songs = [
      { name: 'Plain', banner: { text: ' ' }, ann: { 0: { strokes: [], texts: [] } } },
      { name: 'Banner', banner: { text: 'Capo 2' }, ann: {} },
      { name: 'Drawing', ann: { 1: { strokes: [{ p: [0, 0, 1, 1] }] } } },
      { name: 'Text', ann: { 0: { texts: [{ t: 'x' }] } } },
    ];
    const said = [];
    await d.backupToDrive('{}', songs.map(s => ({ name: s.name, sig: s.name, notes: hasNotes(s), bytes: new Uint8Array([1]) })), m => said.push(m));
    return { said, noted: d.backupToDrive.lastNoted };
  });
  expect(r.said.slice(1).map(m => m.replace(/ \(.*/, ''))).toEqual(['Song PDF: Plain', 'Song PDF with notes: Banner', 'Song PDF with notes: Drawing', 'Song PDF with notes: Text']);
  expect(r.noted).toBe(3);
  expectBandUntouched(drive);
});

test('the backup file name has the time it was saved; a typed name is kept', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 22, 10, 5));   // before the pretend sign-in, so it hasn't expired
  const drive = await fakeDrive(page);
  // The upload finishes three minutes after it starts.
  await page.route(/\/upload\/drive\/v3\/files\?/, async route => { await page.clock.setFixedTime(new Date(2026, 11, 22, 10, 8)); return route.fallback(); });
  await openApp(page);
  const backUp = async typed => {
    await page.locator('#backupBtn').click();
    if (typed) await page.locator('.bk-file').fill(typed);
    await page.getByRole('button', { name: 'Back up now' }).click();
    await page.getByRole('button', { name: 'Back up 0 songs anyway' }).click();   // this test's app is empty, so it asks first
    await expect(page.getByText(/^Backed up 0 songs/).last()).toBeVisible();
  };
  const names = () => drive.files.filter(f => f.name.endsWith('.json')).map(f => f.name);
  await backUp();
  expect(names()).toEqual([expect.stringMatching(/^Muz Page Turner backup 2026-12-22 10\.08 - .+\.json$/)]);
  await backUp('Before the gig');
  await expect.poll(() => names()[1]).toBe('Before the gig.json');
  expectBandUntouched(drive);
});

// ---- What the backup button and its window admit to (v1.69.0) ----
test('an empty app asks before it backs up', async ({ page }) => {
  const drive = await fakeDrive(page);
  await openApp(page);
  const box = page.locator('.modal').last();
  await page.locator('#backupBtn').click();
  await box.getByRole('button', { name: 'Back up now' }).click();
  await expect(box).toContainText('There are no songs to back up');
  await box.getByRole('button', { name: 'Cancel' }).click();
  await page.waitForTimeout(500);
  expect(drive.files.filter(f => f.name.endsWith('.json')), 'nothing was backed up').toEqual([]);

  await page.locator('.tabbar [data-view=settings]').click();
  await page.getByRole('button', { name: 'Save backup file to this iPad' }).click();
  await expect(box).toContainText('There are no songs to back up');
});

test('the backup button says when other devices were not checked', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('mpt.googleClientId', 'pretend.apps.googleusercontent.com'));
  await openApp(page);
  const btn = page.locator('#backupBtn');
  await expect(btn, 'nothing to say with no songs').not.toContainText('Not checked');
  await restore(page, fixture('backup-v1.65.json'));
  await expect(btn).toContainText('Not checked, connect Google');
  await btn.click();
  await expect(page.locator('.bk-others')).toContainText('another device may have backed up newer data');
  await expect(page.locator('.bk-others').getByRole('button', { name: 'Connect Google' })).toBeVisible();
  await page.locator('.modal').getByRole('button', { name: 'Cancel' }).click();
  await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }); dispatchEvent(new Event('offline')); });
  await expect(btn).toContainText('Not checked, no internet');
});

test('once Google Drive was looked at, the backup button stops saying “Not checked”', async ({ page }) => {
  await fakeDrive(page);
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await expect(page.locator('#backupBtn')).not.toContainText('Not checked');
  await page.waitForTimeout(4500);   // the app looks a few seconds after it opens
  await page.locator('#backupBtn').click();
  await expect(page.locator('.bk-others')).toContainText('none found');
});

test('a band sheet goes onto the video song with the same name, and the band’s folder is only read', async ({ page }) => {
  const data = JSON.parse(fixture('backup-v1.65.json')), pdf = Buffer.from(data.songs.find(s => s.id === 'song1').pdf, 'base64');
  const v = data.songs.find(s => s.id === 'video1');
  v.name = 'Example'; v.artist = 'Kept Artist'; v.banner.text = 'Capo 2';
  const drive = await fakeDrive(page, pdf);
  await openApp(page);
  await restore(page, JSON.stringify(data));
  const link = v.youtube, count = data.songs.filter(s => s.kind !== 'runsheet').length;
  await page.getByRole('button', { name: '+ Add songs' }).click();
  await page.locator('.add-tile', { hasText: 'From your band' }).click();
  await page.getByRole('button', { name: 'Add this sheet to your video song' }).click();   // it used to say “In library” and offer nothing
  await expect(page.locator('.toast')).toContainText('now has its sheet');
  await expect(page.locator('.row', { hasText: 'Example.docx' })).toContainText('In library');
  const after = await page.evaluate(async () => { const { db } = await import('/js/db.js'); return { songs: (await db.getAll('songs')).filter(s => s.kind !== 'runsheet'), pdf: !!(await db.get('pdfs', 'video1')) }; });
  expect(after.songs).toHaveLength(count);
  expect(after.songs.find(s => s.id === 'video1')).toMatchObject({ name: 'Example', artist: 'Kept Artist', youtube: link, pageCount: 2, banner: { text: 'Capo 2' } });
  expect(after.pdf).toBe(true);
  expectBandUntouched(drive);
});

test('“Find its sheet in your band’s folder” puts the file you pick on that video song', async ({ page }) => {
  const data = JSON.parse(fixture('backup-v1.65.json')), pdf = Buffer.from(data.songs.find(s => s.id === 'song1').pdf, 'base64');
  data.songs.find(s => s.id === 'video1').name = 'Exam';   // not the file's name
  const drive = await fakeDrive(page, pdf);
  await openApp(page);
  await restore(page, JSON.stringify(data));
  await page.getByRole('button', { name: 'More for Exam', exact: true }).click();
  await page.getByRole('button', { name: 'Find its sheet in your band’s folder' }).click();
  await expect(page.locator('main h1')).toHaveText('Find a sheet for “Exam”');
  await page.getByRole('button', { name: 'Add this sheet to your video song' }).click();
  await expect(page.locator('.toast')).toContainText('“Exam” now has its sheet');
  expectBandUntouched(drive);
});

test('a damaged file from the band’s folder leaves the video song as it was', async ({ page }) => {
  const data = JSON.parse(fixture('backup-v1.65.json'));
  data.songs.find(s => s.id === 'video1').name = 'Example';
  const drive = await fakeDrive(page);   // its “PDF” is not a real one
  await openApp(page);
  await restore(page, JSON.stringify(data));
  await page.getByRole('button', { name: '+ Add songs' }).click();
  await page.locator('.add-tile', { hasText: 'From your band' }).click();
  await page.getByRole('button', { name: 'Add this sheet to your video song' }).click();
  await expect(page.locator('.status-err')).toContainText('Error');
  const s = await page.evaluate(async () => { const { db } = await import('/js/db.js'); return { song: await db.get('songs', 'video1'), pdf: await db.get('pdfs', 'video1') }; });
  expect(s.song.pageCount).toBe(0); expect(s.pdf).toBeFalsy();
  expectBandUntouched(drive);
});

test('a device from before v1.91.0 keeps its songs and picks the band’s folder once', async ({ page }) => {
  const data = JSON.parse(fixture('backup-v1.65.json'));
  const song = data.songs.find(s => s.id === 'song1');
  song.source = { type: 'drive', driveId: 'band-song', name: 'Example.docx' };   // came from the band's folder earlier
  const drive = await fakeDrive(page, undefined, null);
  drive.files.push({ id: 'other', name: 'Holiday', mimeType: FOLDER, parents: ['shared'] },
    { id: 'work', name: 'Muz Page Turner', mimeType: FOLDER, parents: ['root'] }, { id: 'bk', name: 'Backups', mimeType: FOLDER, parents: ['work'] });
  await openApp(page);
  await restore(page, JSON.stringify(data));
  const count = await page.locator('.song-row').count();
  const openBand = async () => { await page.getByRole('button', { name: '+ Add songs' }).click(); await page.locator('.add-tile', { hasText: 'From your band' }).click(); };
  await openBand();
  await page.getByRole('button', { name: 'Choose your band’s folder' }).click();
  const tiles = page.locator('.modal .set-tile b');
  await expect(tiles, 'the app’s own folders are not offered').toHaveText(['Example Band', 'Play Lists', 'Holiday']);
  await page.getByLabel('Search your Google Drive folders').fill('example');
  await expect(tiles).toHaveText(['Example Band']);
  await tiles.first().click();
  await expect(page.locator('main h2')).toContainText('From “Example Band”');
  await expect(page.locator('.row', { hasText: 'Example.docx' }), 'still matched to the song it became').toContainText('In library');
  await page.getByRole('button', { name: '‹ Library' }).click();
  await expect(page.locator('.song-row')).toHaveCount(count);
  await openBand();
  await expect(page.locator('.row', { hasText: 'Example.docx' }), 'asked only once').toBeVisible();
  expectBandUntouched(drive);
});

// ---- The backup window shows at once, and stray taps don't stop it (v1.91.5) ----
// Holds the pretend Drive's answers back until let go.
async function slowDrive(page, pattern) {
  let go; const gate = new Promise(r => go = r);
  await page.route(pattern, async route => { await gate; await route.fallback().catch(() => {}); });
  return go;
}
const isList = u => u.hostname === 'www.googleapis.com' && u.pathname.endsWith('/drive/v3/files') && u.searchParams.get('q')?.includes('backup');
const jsons = drive => drive.files.filter(f => f.name.endsWith('.json'));
async function startSlow(page, pattern) {
  const drive = await fakeDrive(page);
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  const go = await slowDrive(page, pattern);
  await page.locator('#backupBtn').click();
  await page.getByRole('button', { name: 'Back up now', exact: true }).click();
  return { drive, go, win: page.locator('.modal', { hasText: 'Backing up to your Drive' }) };
}

test('the backup window shows straight away, and taps outside it do not stop the backup', async ({ page }) => {
  const { drive, go, win } = await startSlow(page, isList);
  await expect(win, 'shown while Google Drive has not answered yet').toContainText('Checking your Google Drive', { timeout: 1000 });
  for (const [x, y] of [[10, 10], [400, 1170], [810, 600]]) await page.mouse.click(x, y);
  await expect(win).toBeVisible();
  go();
  await expect(page.locator('.toast')).toContainText(/^Backed up \d+ songs/);
  await expect(win).toHaveCount(0);
  expect(jsons(drive)).toHaveLength(1);
  expectBandUntouched(drive);
});

test('Stop asks first, then really stops the backup', async ({ page }) => {
  const { drive, go, win } = await startSlow(page, u => u.pathname.startsWith('/upload/'));
  await expect(win).toContainText('Uploading backup file');
  await win.getByRole('button', { name: 'Stop' }).click();
  await page.getByRole('button', { name: 'Keep backing up' }).click();
  await expect(win).toBeVisible();
  await win.getByRole('button', { name: 'Stop' }).click();
  await page.getByRole('button', { name: 'Stop backup' }).click();
  await expect(page.locator('.toast')).toContainText('Backup stopped before it finished');
  await expect(page.locator('.modal')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('mpt.lastBackup')), 'not marked as backed up').toBeNull();
  expectBandUntouched(drive);
  go();
});

test('stopping during the song PDFs says the data itself is backed up', async ({ page }) => {
  let uploads = 0;
  const { drive, go, win } = await startSlow(page, u => u.pathname.startsWith('/upload/') && u.hostname === 'www.googleapis.com' && jsonsDone());
  function jsonsDone() { return uploads > 0; }
  page.on('requestfinished', r => { if (r.url().includes('/upload/')) uploads++; });
  await expect(win).toContainText('Song PDF');
  await win.getByRole('button', { name: 'Stop' }).click();
  await page.getByRole('button', { name: 'Stop backup' }).click();
  await expect(page.locator('.toast')).toContainText('Your songs, notes and sets are backed up, but not all the song PDFs');
  expect(jsons(drive)).toHaveLength(1);
  expect(await page.evaluate(() => localStorage.getItem('mpt.lastBackup'))).not.toBeNull();
  go();
});

test('a tap outside the “Newer data” question does not cancel the backup', async ({ page }) => {
  const { drive, go, win } = await startSlow(page, isList);
  await expect(win).toBeVisible();
  const folder = drive.files.find(f => f.name === 'Backups').id;
  drive.files.push({ id: 'other', name: 'Muz Page Turner backup other.json', mimeType: 'application/json', parents: [folder], createdTime: new Date(Date.now() + 3600e3).toISOString(), appProperties: { mpt: 'backup', dev: 'another', devName: 'iPhone' } });
  go();
  const ask = page.locator('.modal', { hasText: 'Newer data from iPhone' });
  await expect(ask).toBeVisible();
  await expect(win).toBeHidden();
  await page.mouse.click(10, 10);
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: /^Back up this .* anyway$/ }).click();
  await expect(page.locator('.toast')).toContainText(/^Backed up \d+ songs/);
  expect(jsons(drive)).toHaveLength(2);
  expectBandUntouched(drive);
});

// ---- Leaving the app during a backup, and coming back (v1.91.6) ----
const setScreen = (page, state) => page.evaluate(s => {
  Object.defineProperty(document, 'visibilityState', { get: () => s, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}, state);
// Uploads fail while `cut.on` is true, as they do when iPadOS cuts the app off. `after` uploads get through first.
async function cutOff(page, after) {
  const cut = { on: true, seen: 0, failed: 0 };
  await page.route(u => u.pathname.startsWith('/upload/'), async route => {
    if (route.request().method() === 'OPTIONS' || !cut.on || cut.seen++ < after) return route.fallback();
    if (!cut.failed++) await setScreen(page, 'hidden');
    return route.abort();
  });
  return cut;
}
async function backUpCut(page, after) {
  const drive = await fakeDrive(page);
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  const cut = await cutOff(page, after);
  await page.locator('#backupBtn').click();
  await page.getByRole('button', { name: 'Back up now', exact: true }).click();
  await expect.poll(() => cut.failed).toBe(1);
  return { drive, cut, win: page.locator('.modal', { hasText: 'Backing up to your Drive' }) };
}

for (const [what, after] of [['the backup file', 0], ['the song PDFs', 1]])
  test(`leaving the app while ${what} went up: it tries again on coming back, with one backup file`, async ({ page }) => {
    const { drive, cut, win } = await backUpCut(page, after);
    await expect(win).toContainText('Trying again');
    await page.waitForTimeout(1500);
    expect(cut.failed, 'waits while the app is off the screen').toBe(1);
    cut.on = false;
    await setScreen(page, 'visible');
    await expect(page.locator('.toast')).toContainText(/^Backed up \d+ songs.*[1-9]\d* song PDFs? updated/);
    await expect(win).toHaveCount(0);
    expect(jsons(drive)).toHaveLength(1);
    expect(new Set(drive.files.map(f => f.name)).size, 'nothing sent twice').toBe(drive.files.length);
    expectBandUntouched(drive);
  });

test('coming back with the internet still broken: a few tries, then it says so', async ({ page }) => {
  const { drive, cut, win } = await backUpCut(page, 0);
  await setScreen(page, 'visible');
  await expect(page.locator('.toast')).toContainText('Backup stopped because the app left the screen', { timeout: 15000 });
  await expect(win).toHaveCount(0);
  expect(cut.failed).toBe(4);
  expect(jsons(drive)).toHaveLength(0);
  expect(await page.evaluate(() => localStorage.getItem('mpt.lastBackup'))).toBeNull();
});

test('Stop works while the backup waits to try again', async ({ page }) => {
  const { drive, win } = await backUpCut(page, 0);
  await win.getByRole('button', { name: 'Stop' }).click();
  await page.getByRole('button', { name: 'Stop backup' }).click();
  await expect(page.locator('.toast')).toContainText('Backup stopped before it finished');
  await expect(page.locator('.modal')).toHaveCount(0);
  await setScreen(page, 'visible');
  await page.waitForTimeout(1500);
  expect(jsons(drive)).toHaveLength(0);
});

// v1.92.0: the device can wrongly say it is offline, so the app tries and lets the result decide.
test('newer data is still looked for when the device wrongly says it is offline', async ({ page }) => {
  await fakeDrive(page);
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }));
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await expect(page.locator('#backupBtn')).toContainText('Not checked, no internet');
  await expect(page.locator('#backupBtn')).not.toContainText('Not checked', { timeout: 10000 });
});

test('a look for newer data that failed is tried again by itself', async ({ page }) => {
  await fakeDrive(page);
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  let failed = 0;
  await page.route('https://www.googleapis.com/**', r => { failed++; return r.abort(); });
  await page.clock.install();
  await page.reload();
  await expect(page.locator('main')).toContainText('Song library');
  await page.clock.runFor(3000);
  await expect.poll(() => failed).toBeGreaterThan(0);
  await page.unroute('https://www.googleapis.com/**');
  const asked = page.waitForRequest('https://www.googleapis.com/**');
  await fakeDrive(page);
  await page.waitForTimeout(300);
  await page.clock.runFor(31000);
  await asked;
});

test('the backup button says when the Google sign-in has ended', async ({ page }) => {
  await fakeDrive(page);
  await openApp(page);
  await restore(page, fixture('backup-v1.65.json'));
  await page.waitForTimeout(4500);
  await page.evaluate(() => { localStorage.removeItem('mpt.googleToken'); document.dispatchEvent(new Event('visibilitychange')); });
  await expect(page.locator('#backupBtn')).toContainText('Not checking, connect Google');
  // Connect Google never leaves the app for a page that won't load
  await page.route('https://www.googleapis.com/generate_204', r => r.abort());
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }));
  await page.locator('#backupBtn').click();
  await page.locator('.bk-others').getByRole('button', { name: 'Connect Google' }).click();
  await expect(page.locator('.toast')).toContainText('Could not reach Google');
});

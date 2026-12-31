import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { test, expect, fixture } from './helpers.js';

test.use({ serviceWorkers: 'allow' });
test.skip(({ browserName }) => browserName !== 'chromium', 'Installing app updates can only be tested reliably in Chrome');

// “The bar must wait” is checked at one moment: a check that retries would pass once the page reloads.
const other = 'Newer data from iPhone';

// Serves the app like the real site, and can "release" a new version of it. Each test has its own site.
// mixed: a file the site still hands out in its old form after a release, as GitHub can for up to 10 minutes.
const site = { newVersion: false, slow: 0, missing: '', mixed: '', hold: null, url: '', server: null };
const newApp = body => body.toString().replace(/APP_VERSION = '[^']*'/, "APP_VERSION = '99.0.0'");
const sha = text => createHash('sha256').update(text).digest('hex');
test.beforeEach(async () => {
  Object.assign(site, { newVersion: false, slow: 0, missing: '', mixed: '', hold: null });
  site.server = createServer(async (req, res) => {
    const path = req.url.split('?')[0], from = await fetch('http://127.0.0.1:8099' + path);
    let body = Buffer.from(await from.arrayBuffer());
    if (site.hold && path === '/help/youtube.jpg') await site.hold;
    if (site.newVersion && site.missing && path === site.missing) { res.writeHead(503).end('busy'); return; }
    if (site.newVersion) {
      if (path === '/js/play.js' && site.slow) await new Promise(r => setTimeout(r, site.slow));
      if (path === '/sw.js') body = body + '\n// new version';
      if (path === '/sw-files.js') {
        const app = newApp(Buffer.from(await (await fetch('http://127.0.0.1:8099/js/app.js')).arrayBuffer()));
        body = body + `\nself.APP_FILES_VERSION = 'newversion'; self.APP_FILES_HASHES['./js/app.js'] = '${sha(app)}';`;
      }
      if (path === '/js/app.js' && site.mixed !== path) body = newApp(body);
    }
    res.writeHead(from.status, { 'Content-Type': from.headers.get('content-type') || '' }).end(body);
  });
  await new Promise(r => site.server.listen(0, '127.0.0.1', r));
  site.url = `http://127.0.0.1:${site.server.address().port}/index.html`;
});
test.afterEach(() => { site.server.closeAllConnections(); site.server.close(); });

// The app is installed and connected to a pretend Google Drive, where an iPhone has saved a newer backup.
async function openInstalled(page) {
  await page.addInitScript(() => {
    localStorage.setItem('mpt.googleToken', JSON.stringify({ accessToken: 'pretend', expiresAt: Date.now() + 3600e3 }));
    const realFetch = window.fetch, FOLDER = 'application/vnd.google-apps.folder';
    window.fetch = async (url, o) => {
      const u = new URL(String(url.url || url), location.href);
      if (!u.hostname.endsWith('googleapis.com')) return realFetch(url, o);
      if (u.searchParams.get('alt') === 'media') {
        await new Promise(r => setTimeout(r, 4000));   // a big backup takes a while
        return new Response(JSON.stringify({ app: 'muz-page-turner', format: 1, setlists: [], songs: [{ id: 'v1', name: 'Example From iPhone', pageCount: 0, youtube: 'abcdefghijk', pdf: null }] }));
      }
      const files = (u.searchParams.get('q') || '').includes(FOLDER)
        ? [{ id: 'own', name: 'Muz Page Turner', mimeType: FOLDER, parents: ['root'] }]
        : [{ id: 'b1', name: 'Muz Page Turner backup.json', createdTime: '2026-12-22T00:00:00Z', parents: ['own'], appProperties: { mpt: 'backup', dev: 'other', devName: 'iPhone' } }];
      return new Response(JSON.stringify({ files }));
    };
  });
  const installed = page.waitForEvent('load').then(() => page.waitForEvent('load'));   // reloads itself once
  await page.goto(site.url);
  await installed;
  await expect(page.locator('.sync-bar')).toContainText(other);
}

test('a newer backup never gets in the way of an update, and is offered after it', async ({ page }) => {
  await openInstalled(page);
  Object.assign(site, { newVersion: true, slow: 3000 });
  await page.locator('#updateBtn').click();
  await expect(page.locator('#updateBtn')).toHaveText('Downloading update…');
  expect(await page.locator('.sync-bar').count(), 'the bar must wait').toBe(0);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));   // looks at Drive again mid-update
  await page.waitForTimeout(500);
  expect(await page.locator('.sync-bar').count(), 'the bar must wait').toBe(0);
  await expect(page.getByText('Updated to version 99.0.0')).toBeVisible();
  await expect(page.locator('.sync-bar')).toContainText(other);
});

test('an update found at launch goes before the newer backup', async ({ page }) => {
  await openInstalled(page);
  Object.assign(site, { newVersion: true, slow: 5000 });
  await page.reload();
  await page.waitForTimeout(4000);   // the bar normally shows after 2.5 s
  expect(await page.locator('.sync-bar').count(), 'the bar must wait').toBe(0);
  await expect(page.locator('#updateBtn')).toContainText('99.0.0');
  await expect(page.locator('.sync-bar')).toContainText(other);
});

test('the newer backup is offered again when there is nothing to update', async ({ page }) => {
  await openInstalled(page);
  await page.locator('#updateBtn').click();
  await expect(page.getByText(/^You have the latest version/)).toBeVisible();
  await expect(page.locator('.sync-bar')).toContainText(other);
});

test('an update waits for a restore to finish', async ({ page }) => {
  await openInstalled(page);
  await page.locator('.sync-bar').getByRole('button', { name: 'Get it' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Get it' }).click();
  site.newVersion = true;
  await page.locator('#updateBtn').click();
  await expect(page.getByText('Updated to version 99.0.0')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('Example From iPhone').first()).toBeVisible();
});

test('a slow download is never called “the latest version”', async ({ page }) => {
  await openInstalled(page);
  Object.assign(site, { newVersion: true, slow: 5000 });
  // run the app's own long waits 20 times faster, so 5 s here is like 100 s of downloading
  await page.evaluate(() => { const real = window.setTimeout; window.setTimeout = (f, ms, ...a) => real(f, ms / 20, ...a); });
  await page.locator('#updateBtn').click();
  await page.waitForTimeout(4000);
  await expect(page.locator('#updateBtn')).toHaveText('Downloading update…');
  await expect(page.getByText('Updated to version 99.0.0')).toBeVisible();
});

// v1.69.0: an update that loses even one file used to replace the good version, leaving a blank app offline.
test('an update with a missing file changes nothing, and the app still opens offline', async ({ page, context }) => {
  await openInstalled(page);
  Object.assign(site, { newVersion: true, missing: '/js/play.js' });
  await page.locator('#updateBtn').click();
  await expect(page.locator('.toast')).toContainText('did not finish downloading', { timeout: 15000 });
  await expect(page.locator('#updateBtn')).not.toContainText('99.0.0');
  expect((await page.evaluate(() => caches.keys())).filter(k => k.includes('newversion'))).toEqual([]);
  site.server.closeAllConnections();
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('main')).toContainText('Song library');
  await expect(page.locator('#updateBtn')).not.toContainText('99.0.0');
  await context.setOffline(false);
  site.missing = '';   // the internet is better: trying again works
  await page.locator('#updateBtn').click();
  await expect(page.getByText('Updated to version 99.0.0')).toBeVisible({ timeout: 15000 });
});

test('an update waits until Play is closed', async ({ page }) => {
  await openInstalled(page);
  await page.evaluate(async () => {
    const { addYouTubeSong } = await import('/js/store.js');
    await addYouTubeSong('Example One', 'abcdefghijk'); await addYouTubeSong('Example Two', 'abcdefghijl');
  });
  Object.assign(site, { newVersion: true, slow: 1500 });
  await page.locator('#updateBtn').click();
  await page.locator('#playBtn').click();
  await page.locator('.modal .pick-row', { hasText: 'Whole library' }).click();
  await expect(page.locator('.play')).toBeVisible();
  await page.waitForTimeout(4000);
  await expect(page.locator('.play'), 'the song must stay up').toBeVisible();
  expect(await page.evaluate(() => caches.keys()), 'and its files stay on the device').toHaveLength(2);
  await page.locator('.play-exit').click();
  await expect(page.getByText('Updated to version 99.0.0')).toBeVisible({ timeout: 15000 });
});

for (const what of ['Paste chords', 'Edit Song']) test(`an update waits until ${what} is closed`, async ({ page }) => {
  await openInstalled(page);
  Object.assign(site, { newVersion: true, slow: 1500 });
  if (what === 'Edit Song') {
    await page.evaluate(async t => {
      await (await import('/js/backup.js')).restoreBackup(t);
      await (await import('/js/store.js')).loadAll();
      document.querySelector('.tabbar [data-view=library]').click();
    }, fixture('backup-v1.65.json'));
    await page.locator('#updateBtn').click();
    await page.locator('.song-row', { hasText: 'Example Song One' }).locator('.edit-song-btn').click();
  } else {
    await page.locator('#updateBtn').click();
    await page.evaluate(async () => (await import('/js/paste.js')).pasteChords(() => {}));
    await page.locator('.pc-text').fill('[Am]made up words');
  }
  const open = page.locator(what === 'Edit Song' ? '.ed' : '.pc-modal');
  await page.waitForTimeout(4000);
  await expect(open).toBeVisible();
  await open.getByRole('button', { name: what === 'Edit Song' ? 'Done' : 'Cancel' }).click();
  if (what === 'Paste chords') await page.getByRole('button', { name: 'Drop it' }).click();   // words were typed, so it asks first (v1.70.0)
  await expect(page.getByText('Updated to version 99.0.0')).toBeVisible({ timeout: 15000 });
});

// v1.92.0: a mix of two versions used to be stored, and the app then stayed empty until another release.
test('an update with one old file is refused, and arrives once the site is right', async ({ page }) => {
  await openInstalled(page);
  Object.assign(site, { newVersion: true, mixed: '/js/app.js' });
  await page.locator('#updateBtn').click();
  await expect(page.locator('.toast')).toContainText('did not finish downloading', { timeout: 15000 });
  expect((await page.evaluate(() => caches.keys())).filter(k => k.includes('newversion'))).toEqual([]);
  await page.reload();
  await expect(page.locator('main')).toContainText('Song library');
  site.mixed = '';
  await page.locator('#updateBtn').click();
  await expect(page.getByText('Updated to version 99.0.0')).toBeVisible({ timeout: 15000 });
});

// v1.92.0: a new copy reloads once when its files have arrived, and that cut a big import short.
test('a new copy finishes adding PDFs before it reloads itself', async ({ page }) => {
  let arrived; site.hold = new Promise(r => { arrived = r; });
  await page.goto(site.url);
  await expect(page.locator('main')).not.toBeEmpty();
  const pdf = Buffer.from(await page.evaluate(async () => {
    const { PDFDocument } = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
    const d = await PDFDocument.create(); d.addPage([300, 400]); return [...await d.save()];
  }));
  const picker = page.waitForEvent('filechooser');
  await page.evaluate(() => { [...document.querySelectorAll('button')].find(b => /Add songs?/i.test(b.textContent)).click(); });
  await page.getByRole('button', { name: /PDFs from Files/ }).click();
  await (await picker).setFiles(Array.from({ length: 60 }, (_, i) => ({ name: `Example ${i + 1}.pdf`, mimeType: 'application/pdf', buffer: pdf })));
  const count = () => page.evaluate(() => new Promise(r => { const o = indexedDB.open('muz-page-turner'); o.onsuccess = () => { const q = o.result.transaction('songs').objectStore('songs').count(); q.onsuccess = () => { o.result.close(); r(q.result); }; }; }));
  await expect.poll(count).toBeGreaterThan(2);
  const reloaded = page.waitForEvent('load');
  arrived();
  await reloaded;
  await expect.poll(count).toBe(60);
});

const reloads = page => { let n = 0; page.on('load', () => n++); return () => n; };
// Through the function that every "choose a file" button uses. What was chosen ends up in window.picked.
async function openFileWindow(page) {
  const opened = page.waitForEvent('filechooser');
  await page.evaluate(() => { import('/js/ui.js').then(async ui => { const [f] = await ui.pickFiles('', false); window.picked = f ? f.name : 'nothing'; }); });
  return opened;
}
const workerDone = page => page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 });

test('a new copy does not reload while a file is being chosen', async ({ page }) => {
  let arrived; site.hold = new Promise(r => { arrived = r; });
  await page.goto(site.url);
  await expect(page.locator('main')).not.toBeEmpty();
  const seen = reloads(page), chooser = await openFileWindow(page);
  arrived();
  await workerDone(page);
  await page.waitForTimeout(2500);
  expect(seen(), 'reloads with the file window open').toBe(0);
  await chooser.setFiles({ name: 'Example backup.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await page.waitForFunction(() => window.picked === 'Example backup.json');
  await expect.poll(seen, { timeout: 15000 }).toBe(1);   // the reload was put off, not lost
});

test('Cancel in the file window lets the app update at once', async ({ page }) => {
  let arrived; site.hold = new Promise(r => { arrived = r; });
  await page.goto(site.url);
  await expect(page.locator('main')).not.toBeEmpty();
  const seen = reloads(page);
  await openFileWindow(page);
  arrived();
  await workerDone(page);
  await page.waitForTimeout(1000);
  expect(seen()).toBe(0);
  await page.evaluate(() => document.querySelector('input[type=file]:last-of-type').dispatchEvent(new Event('cancel')));
  await expect.poll(seen, { timeout: 5000 }).toBe(1);
});

test('a new version waits for an open Run Sheet, unless Update is tapped', async ({ page }) => {
  await openInstalled(page);
  await page.evaluate(async () => (await import('/js/runsheet.js')).openRunSheet());
  await expect(page.locator('.rs-win')).toBeVisible();
  const seen = reloads(page);
  site.newVersion = true;
  await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
  await page.waitForFunction(async () => { const r = await navigator.serviceWorker.getRegistration(); return r.waiting || r.active && !r.installing; });
  await page.waitForTimeout(3000);
  expect(seen(), 'reloads with the Run Sheet open').toBe(0);
  await expect(page.locator('.rs-win')).toBeVisible();
  await page.locator('#updateBtn').click();
  await expect(page.getByText('Updated to version 99.0.0')).toBeVisible({ timeout: 15000 });
});

test('an app that can not open says so, and Open again gets it going', async ({ page }) => {
  await page.route('**/js/drive.js', r => r.fulfill({ status: 404, body: 'Not found' }));
  await page.goto(site.url);
  const help = page.locator('#startHelp');
  await expect(help).toContainText('The app didn’t open');
  await expect(help).toContainText('Your songs have not been deleted');
  await page.unroute('**/js/drive.js');
  await help.getByRole('button', { name: 'Open again' }).click();
  await expect(page.locator('main')).toContainText('Song library', { timeout: 20000 });
  await page.waitForTimeout(3500);
  await expect(help).toHaveCount(0);
});

test('Update still works when the iPad wrongly says it is offline', async ({ page }) => {
  await openInstalled(page);
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }));
  site.newVersion = true;
  await page.locator('#updateBtn').click();
  await expect(page.getByText('Updated to version 99.0.0')).toBeVisible({ timeout: 15000 });
});

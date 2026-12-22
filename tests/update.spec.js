import { createServer } from 'node:http';
import { test, expect } from './helpers.js';

test.use({ serviceWorkers: 'allow' });
test.skip(({ browserName }) => browserName !== 'chromium', 'Installing app updates can only be tested reliably in Chrome');

// “The bar must wait” is checked at one moment: a check that retries would pass once the page reloads.
const other = 'Newer data from iPhone';

// Serves the app like the real site, and can "release" a new version of it. Each test has its own site.
const site = { newVersion: false, slow: 0, url: '', server: null };
test.beforeEach(async () => {
  Object.assign(site, { newVersion: false, slow: 0 });
  site.server = createServer(async (req, res) => {
    const path = req.url.split('?')[0], from = await fetch('http://127.0.0.1:8099' + path);
    let body = Buffer.from(await from.arrayBuffer());
    if (site.newVersion) {
      if (path === '/js/play.js' && site.slow) await new Promise(r => setTimeout(r, site.slow));
      if (path === '/sw.js') body = body + '\n// new version';
      if (path === '/sw-files.js') body = body + "\nself.APP_FILES_VERSION = 'newversion';";
      if (path === '/js/app.js') body = body.toString().replace(/APP_VERSION = '[^']*'/, "APP_VERSION = '99.0.0'");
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

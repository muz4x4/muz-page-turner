import { test, expect, openApp, restore, fixture } from './helpers.js';

test.use({ serviceWorkers: 'allow' });

test('the app and its songs open with no internet', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Going offline after install can only be tested reliably in Chrome');
  // The first visit installs the app for offline use, then reloads itself once.
  const reloaded = page.waitForEvent('load').then(() => page.waitForEvent('load'));
  await openApp(page);
  await reloaded;
  await expect(page.locator('.first-open')).toBeVisible();   // the own-risk line outlasts that reload
  await restore(page, fixture('backup-v1.65.json'));
  const missing = await page.evaluate(async () => {
    const scope = {};
    new Function('self', await (await fetch('/sw-files.js')).text())(scope);
    const out = [];
    for (const f of scope.APP_FILES) if (!(await caches.match(new URL(f, location.origin + '/')))) out.push(f);
    return out;
  });
  expect(missing, 'files not saved for offline use').toEqual([]);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Example Song One').first()).toBeVisible();
  await page.evaluate(async () => { (await import('/js/play.js')).startPlay(['song1'], {}); });
  await expect(page.locator('.play canvas').first()).toBeVisible();
});

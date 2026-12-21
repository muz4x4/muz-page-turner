import { test as base, expect } from 'playwright/test';
import { readFileSync } from 'node:fs';

export { expect };
export const fixture = name => readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');

// Every test starts with an empty app, fails on any page error, and can't reach the internet.
// Requests to other sites are blocked and listed in `outside`.
export const test = base.extend({
  outside: async ({}, use) => use([]),
  page: async ({ page, outside }, use) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route(u => u.hostname !== '127.0.0.1', r => { outside.push(r.request().url()); return r.abort(); });
    await use(page);
    expect(errors, 'errors on the page').toEqual([]);
  },
});

export async function openApp(page) {
  await page.goto('/index.html');
  await expect(page.locator('main')).not.toBeEmpty();
}

// Restore a backup file's text through the app's own code, then reload as the app does.
export async function restore(page, text) {
  const result = await page.evaluate(async t => (await import('/js/backup.js')).restoreBackup(t), text);
  await openApp(page);
  return result;
}
export const makeBackup = page => page.evaluate(async () => JSON.parse(await (await import('/js/backup.js')).makeBackup()));

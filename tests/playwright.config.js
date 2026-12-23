import { defineConfig } from 'playwright/test';

// "safari" uses WebKit, the closest thing to iPad Safari that can run on GitHub.
export default defineConfig({
  testDir: '.',
  timeout: 45_000,
  fullyParallel: true,   // lets GitHub split long files between computers; each test starts with its own empty app
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:8099', viewport: { width: 820, height: 1180 }, hasTouch: true,
    serviceWorkers: 'block' },   // its first install reloads the page mid-test; offline.spec.js turns it on
  projects: [
    { name: 'chrome', use: { browserName: 'chromium' } },
    { name: 'safari', use: { browserName: 'webkit' } },
  ],
  webServer: { command: 'node server.mjs', url: 'http://127.0.0.1:8099/index.html', reuseExistingServer: !process.env.CI },
});

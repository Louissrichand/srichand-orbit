/* Playwright — smoke E2E (chromium เท่านั้น เพื่อให้เร็ว) เสิร์ฟ repo แบบไฟล์สถิตด้วย tests/serve.js */
'use strict';

const { defineConfig, devices } = require('@playwright/test');

const PORT = 8252;

module.exports = defineConfig({
  testDir: 'tests/e2e',
  timeout: 60000,
  expect: { timeout: 10000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:' + PORT,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: 'node tests/serve.js ' + PORT,
    url: 'http://localhost:' + PORT + '/',
    reuseExistingServer: !process.env.CI,
    timeout: 20000
  }
});

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright');
const { createServerInstance } = require('../../server');

test('Road Trip recovers with a cached catalog when the host is offline', { timeout: 60000 }, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sundayroom-roadtrip-browser-'));
  const instance = createServerInstance({ dataDir: path.join(root, 'data'), songsDir: path.join(root, 'songs'), guestOrigin: '' });
  await fs.mkdir(path.join(root, 'songs'), { recursive: true });
  t.after(async () => {
    await instance.close();
    await fs.rm(root, { recursive: true, force: true });
  });
  await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${instance.server.address().port}`;
  const browser = await chromium.launch({
    executablePath: process.env.SUNDAYROOM_TEST_CHROMIUM || undefined,
    args: ['--no-proxy-server']
  });

  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(`${origin}/roadtrip.html`, { waitUntil: 'domcontentloaded' });
    await page.locator('#rt-catalog-status').filter({ hasText: 'ONLINE' }).waitFor();
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) await navigator.serviceWorker.ready;
    });
    assert.ok(await page.locator('#rt-song-select option').count() > 0);
    assert.equal(await page.locator('#rt-catalog-retry').isVisible(), false);

    await page.context().setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    assert.equal(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), true);
    await page.locator('#rt-catalog-status').filter({ hasText: 'OFFLINE' }).waitFor();
    assert.match(await page.locator('#rt-catalog-status').textContent(), /cached local catalog/);
    assert.ok(await page.locator('#rt-song-select option').count() > 0);
    assert.equal(await page.locator('#rt-catalog-retry').isVisible(), true);
    await page.context().setOffline(false);

    const freshPage = await browser.newPage();
    freshPage.setDefaultTimeout(8000);
    await freshPage.addInitScript(() => localStorage.clear());
    await freshPage.route('**/api/catalog', (route) => route.abort());
    await freshPage.goto(`${origin}/roadtrip.html`, { waitUntil: 'domcontentloaded' });
    await freshPage.locator('#rt-catalog-status').filter({ hasText: 'OFFLINE' }).waitFor();
    assert.match(await freshPage.locator('#rt-catalog-status').textContent(), /start the Host Stage/);
    assert.equal(await freshPage.locator('#rt-song-select option').count(), 0);
    assert.equal(await freshPage.locator('#rt-catalog-retry').isVisible(), true);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

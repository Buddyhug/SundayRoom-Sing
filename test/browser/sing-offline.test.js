'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright');
const { createServerInstance } = require('../../server');

test('Sing shell reopens offline and shows the server recovery card', { timeout: 60000 }, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sundayroom-sing-offline-browser-'));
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

    await page.goto(`${origin}/sing.html?mode=host`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) await navigator.serviceWorker.ready;
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    assert.equal(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), true);
    await page.context().setOffline(true);
    await page.goto(`${origin}/sing.html?mode=guest&room=ABCD`, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), true);
    await page.locator('#connection-recovery').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#connection-recovery-title').textContent(), 'Karaoke Server is offline');
    assert.match(await page.locator('#connection-recovery-message').textContent(), /Ask the host/);
    assert.deepEqual(errors, []);
    await page.context().setOffline(false);
  } finally {
    await browser.close();
  }
});

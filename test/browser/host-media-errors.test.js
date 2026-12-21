'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright');
const { createServerInstance } = require('../../server');

test('legacy Host Stage reports a local media decode failure and stops transport', { timeout: 60000 }, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sundayroom-media-error-browser-'));
  const songsDir = path.join(root, 'songs');
  await fs.mkdir(songsDir, { recursive: true });
  await fs.writeFile(path.join(songsDir, 'Broken Playback.wav'), Buffer.from('not a wav file'));
  const instance = createServerInstance({ dataDir: path.join(root, 'data'), songsDir, guestOrigin: '' });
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
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(`${origin}/host.html`, { waitUntil: 'domcontentloaded' });
    await page.locator('#stage-room-code').filter({ hasText: /^[A-Z0-9]{4}$/ }).waitFor();
    await page.locator('#btn-rescan-library').click();
    const queueButton = page.locator('#host-library-list [data-lib-queue]');
    await queueButton.waitFor();
    await queueButton.click();
    await page.locator('#stage-song-title').filter({ hasText: 'Broken Playback' }).waitFor();
    await page.locator('.toast').filter({ hasText: 'Playback unavailable: this local audio could not be played by the browser.' }).waitFor();
    assert.equal(await page.locator('#btn-play-pause').textContent(), 'Play (Space)');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('legacy Host Stage publishes authoritative playback updates for a connected stage', { timeout: 60000 }, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sundayroom-playback-update-browser-'));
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
    page.setDefaultTimeout(10000);
    const playbackUpdate = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Host Stage did not publish PLAYBACK_UPDATE')), 20000);
      page.on('websocket', (socket) => {
        socket.on('framesent', (data) => {
          let message;
          try { message = JSON.parse(typeof data === 'string' ? data : data?.payload); } catch { return; }
          if (message.type !== 'PLAYBACK_UPDATE' || !message.isPlaying) return;
          clearTimeout(timeout);
          resolve(message);
        });
      });
    });

    await page.goto(`${origin}/host.html`, { waitUntil: 'domcontentloaded' });
    await page.locator('#stage-room-code').filter({ hasText: /^[A-Z0-9]{4}$/ }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll('#host-catalog-select option').length > 0);
    await page.locator('#host-catalog-select').selectOption({ index: 0 });
    await page.locator('#btn-host-add-song').click();
    await page.locator('#stage-song-title').filter({ hasText: /Don't Stop Believin'/ }).waitFor();
    await page.locator('#btn-play-pause').click();

    const update = await playbackUpdate;
    assert.equal(update.isPlaying, true);
    assert.ok(Number.isFinite(update.positionSec));
    assert.ok(Number.isInteger(update.revision));
  } finally {
    await browser.close();
  }
});

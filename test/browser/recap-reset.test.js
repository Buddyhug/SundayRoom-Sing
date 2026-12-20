'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright');
const WebSocket = require('ws');
const { createServerInstance } = require('../../server');

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return server.address().port;
}

function waitForMessage(socket, predicate) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('message', onMessage);
      reject(new Error('Timed out waiting for WebSocket message'));
    }, 8000);
    function onMessage(data) {
      let message;
      try {
        message = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!predicate(message)) return;
      clearTimeout(timer);
      socket.off('message', onMessage);
      resolve(message);
    }
    socket.on('message', onMessage);
  });
}

test('host recap reset control is signed, visible, and refreshes the setlist', { timeout: 45000 }, async (t) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sundayroom-recap-browser-'));
  const instance = createServerInstance({ dataDir });
  let socket;
  t.after(async () => {
    socket?.close();
    await instance.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  const port = await listen(instance.server);
  socket = new WebSocket(`ws://127.0.0.1:${port}`);
  await new Promise((resolve) => socket.once('open', resolve));
  const sessionP = waitForMessage(socket, (message) => message.type === 'SESSION' && message.role === 'host');
  const createdP = waitForMessage(socket, (message) => message.type === 'ROOM_STATE' && message.room.code === 'BRST');
  socket.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'BRST' }));
  const session = await sessionP;
  await createdP;
  const queuedP = waitForMessage(socket, (message) => message.type === 'ROOM_STATE' && message.room.nowPlaying?.id === 'despacito');
  socket.send(JSON.stringify({ type: 'QUEUE_SONG', songId: 'despacito', singerName: 'Browser Host' }));
  await queuedP;
  const wrapP = waitForMessage(socket, (message) => message.type === 'SONG_WRAPUP');
  socket.send(JSON.stringify({ type: 'SONG_WRAPUP', hype: 86 }));
  await wrapP;
  socket.close();
  socket = null;

  const browser = await chromium.launch({
    executablePath: process.env.SUNDAYROOM_TEST_CHROMIUM || undefined,
    args: ['--no-proxy-server']
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(`http://127.0.0.1:${port}/recap.html?room=BRST`);
    assert.equal(await page.locator('#btn-reset-recap').isVisible(), false);
    await page.evaluate((token) => localStorage.setItem('sundayroom.sing.host.token', token), session.token);
    await page.reload();
    const resetButton = page.getByRole('button', { name: 'Reset Room Recap', exact: true });
    await resetButton.waitFor({ state: 'visible' });
    page.once('dialog', (dialog) => dialog.accept());
    await resetButton.click();
    await page.locator('#stat-songs').filter({ hasText: '0' }).waitFor();
    assert.equal(await page.locator('#setlist-list').textContent(), 'No finished songs recorded in this room yet.');
  } finally {
    await browser.close();
  }
});

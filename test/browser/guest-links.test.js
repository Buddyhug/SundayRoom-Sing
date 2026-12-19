'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright');
const { createServerInstance } = require('../../server');

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '0.0.0.0', resolve);
  });
  return server.address().port;
}

async function setup(t, guestOrigin = '') {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sundayroom-browser-'));
  const instance = createServerInstance({ dataDir, enableHttps: true, guestOrigin });
  t.after(async () => {
    await instance.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });
  const httpPort = await listen(instance.server);
  const httpsPort = await listen(instance.httpsServer);
  const health = await fetch(`http://127.0.0.1:${httpPort}/api/health`).then((response) => response.json());
  return { httpPort, httpsPort, lanIp: health.lanIp };
}

async function withBrowser(run) {
  const browser = await chromium.launch({
    executablePath: process.env.SUNDAYROOM_TEST_CHROMIUM || undefined,
    args: ['--no-proxy-server']
  });
  try {
    await run(browser);
  } finally {
    await browser.close();
  }
}

async function readJoinLink(page, selector, expectedOrigin, expectedPath, mode) {
  const url = new URL(await page.locator(selector).getAttribute('href'));
  assert.equal(url.origin, expectedOrigin);
  assert.equal(url.pathname, expectedPath);
  assert.equal(url.searchParams.get('mode'), mode);
  assert.match(url.searchParams.get('room'), /^[A-Z0-9]{4}$/);
  return url;
}

test('the TV Host advertises the HTTP LAN address and both guests follow Encore across refresh', { timeout: 45000 }, async (t) => {
  const { httpPort, lanIp } = await setup(t);
  const guestOrigin = `http://${lanIp}:${httpPort}`;
  await withBrowser(async (browser) => {
    const host = await browser.newPage();
    const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
    const guest = await browser.newPage(phone);
    const sing = await browser.newPage(phone);
    const pageErrors = [];
    for (const page of [host, guest, sing]) {
      page.setDefaultTimeout(8000);
      page.on('pageerror', (error) => pageErrors.push(error.message));
    }

    await host.goto(`http://localhost:${httpPort}/host.html`);
    await host.locator('#stage-room-code').filter({ hasText: /^[A-Z0-9]{4}$/ }).waitFor();
    await host.waitForFunction((origin) => document.getElementById('btn-open-guest-tab').href.startsWith(origin + '/'), guestOrigin);
    const joinUrl = await readJoinLink(host, '#btn-open-guest-tab', guestOrigin, '/guest.html', null);
    assert.equal(await host.locator('#qr-join-url').textContent(), joinUrl.href);
    const room = joinUrl.searchParams.get('room');
    assert.equal(await host.locator('#stage-room-code').textContent(), room);

    await guest.goto(joinUrl.href);
    await guest.getByLabel('Your Stage Name').fill('QR Guest');
    await guest.getByRole('button', { name: 'Connect to Stage' }).click();
    await guest.locator('#hdr-room-code').filter({ hasText: room }).waitFor();
    await sing.goto(`${guestOrigin}/sing.html?mode=guest&room=${room}`);
    await sing.getByText(`Guest remote · Room ${room}`, { exact: true }).waitFor();
    for (const page of [guest, sing]) assert.equal(await page.getByText('Encore is on', { exact: false }).count(), 0);

    await host.getByRole('button', { name: 'Modes', exact: true }).click();
    await host.getByRole('button', { name: 'Enable Encore' }).click();
    await guest.getByText('Encore is on · Normal', { exact: true }).waitFor();
    await host.getByLabel('Encore difficulty').selectOption('Expert');
    await sing.getByText('Encore is on · Expert', { exact: true }).waitFor();
    await host.getByLabel('Tap-to-play (no microphone)').check();
    for (const page of [guest, sing]) {
      const status = page.getByText('Encore is on · Expert · tap mode', { exact: true });
      await status.waitFor();
      await page.reload();
      await status.waitFor();
    }

    await host.getByRole('button', { name: 'Disable Encore' }).click();
    for (const page of [guest, sing]) await page.getByText('Encore is on', { exact: false }).waitFor({ state: 'hidden' });
    assert.deepEqual(pageErrors, []);
  });
});

test('both Host Stages retain the HTTPS origin and its custom port', { timeout: 30000 }, async (t) => {
  const { httpsPort, lanIp } = await setup(t);
  const origin = `https://${lanIp}:${httpsPort}`;
  await withBrowser(async (browser) => {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const host = await context.newPage();
    await host.goto(`${origin}/host.html`);
    await host.locator('#stage-room-code').filter({ hasText: /^[A-Z0-9]{4}$/ }).waitFor();
    const tvLink = await readJoinLink(host, '#btn-open-guest-tab', origin, '/guest.html', null);
    await host.goto(tvLink.href);
    assert.equal(await host.getByLabel('Room Code').inputValue(), tvLink.searchParams.get('room'));

    await host.goto(`${origin}/sing.html?mode=host`);
    await host.locator('#qrCanvas').waitFor();
    const singLink = await readJoinLink(host, '[data-guest-join-link]', origin, '/sing.html', 'guest');
    await host.goto(singLink.href);
    await host.getByText(`Guest remote · Room ${singLink.searchParams.get('room')}`, { exact: true }).waitFor();
  });
});

test('both Host Stages use the explicit guest-facing origin when configured', { timeout: 30000 }, async (t) => {
  const override = 'http://karaoke.local:3100';
  const { httpsPort } = await setup(t, override);
  await withBrowser(async (browser) => {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const host = await context.newPage();
    for (const [hostPath, selector, guestPath, mode] of [
      ['/host.html', '#btn-open-guest-tab', '/guest.html', null],
      ['/sing.html?mode=host', '[data-guest-join-link]', '/sing.html', 'guest']
    ]) {
      await host.goto(`https://localhost:${httpsPort}${hostPath}`);
      await host.waitForFunction(({ selector, override }) => document.querySelector(selector)?.href.startsWith(override + '/'), { selector, override });
      await readJoinLink(host, selector, override, guestPath, mode);
    }
  });
});

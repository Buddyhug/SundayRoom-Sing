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
    args: ['--no-proxy-server', '--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND']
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
    await host.locator('#btn-mic-monitor').waitFor({ state: 'attached' });
    assert.equal(await host.locator('#btn-mic-monitor').textContent(), 'Mic monitor: OFF');
    await host.waitForFunction((origin) => document.getElementById('btn-open-guest-tab').href.startsWith(origin + '/'), guestOrigin);
    const joinUrl = await readJoinLink(host, '#btn-open-guest-tab', guestOrigin, '/guest.html', null);
    assert.equal(await host.locator('#qr-join-url').textContent(), joinUrl.href);
    const room = joinUrl.searchParams.get('room');
    assert.equal(await host.locator('#stage-room-code').textContent(), room);
    assert.equal(await host.getByRole('button', { name: 'Battle', exact: true }).isVisible(), false);
    await host.getByRole('button', { name: 'Advanced: Off', exact: true }).click();
    await host.getByRole('button', { name: 'Advanced: On', exact: true }).waitFor();
    assert.equal(await host.getByRole('button', { name: 'Battle', exact: true }).isVisible(), true);

    await guest.goto(joinUrl.href);
    await guest.getByLabel('Your Stage Name').fill('QR Guest');
    await guest.getByRole('button', { name: 'Connect to Stage' }).click();
    await guest.locator('#hdr-room-code').filter({ hasText: room }).waitFor();
    await host.getByRole('button', { name: 'Modes', exact: true }).click();
    await host.getByRole('button', { name: 'Start 20s Round', exact: true }).click();
    await guest.locator('#lyric-challenge-panel').waitFor({ state: 'visible' });
    assert.equal(await guest.locator('[data-lyric-choice]').count(), 4);
    await guest.locator('[data-lyric-choice]').first().click();
    await guest.locator('#lyric-challenge-status').filter({ hasText: /Correct!|Not this time|submitted/ }).waitFor();
    const endLyricButton = host.getByRole('button', { name: 'End Round', exact: true });
    await endLyricButton.waitFor({ state: 'visible' });
    await endLyricButton.click();
    await guest.locator('#lyric-challenge-panel').waitFor({ state: 'hidden' });
    await host.getByRole('button', { name: 'Start Trivia', exact: true }).click();
    await guest.locator('#trivia-panel').waitFor({ state: 'visible' });
    assert.equal(await guest.locator('[data-trivia-choice]').count(), 4);
    await guest.locator('[data-trivia-choice]').first().click();
    await guest.locator('#trivia-status').filter({ hasText: /Correct!|Not this time|submitted/ }).waitFor();
    const endTriviaButton = host.getByRole('button', { name: 'End Trivia', exact: true });
    await endTriviaButton.waitFor({ state: 'visible' });
    await endTriviaButton.click();
    await guest.locator('#trivia-panel').waitFor({ state: 'hidden' });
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

test('mobile guests recover from an invalid code and follow requests from search to approval', { timeout: 90000 }, async (t) => {
  const { httpPort } = await setup(t);
  const origin = `http://localhost:${httpPort}`;
  await withBrowser(async (browser) => {
    const host = await browser.newPage();
    const phone = { viewport: { width: 320, height: 750 }, isMobile: true, hasTouch: true };
    const guest = await browser.newPage(phone);
    const legacy = await browser.newPage(phone);
    const errors = [];
    for (const page of [host, guest, legacy]) {
      page.setDefaultTimeout(8000);
      page.on('pageerror', (error) => errors.push(error.message));
    }

    await host.goto(`${origin}/sing.html?mode=host`, { waitUntil: 'domcontentloaded' });
    const room = new URL(await host.getByRole('link', { name: 'open the guest link' }).getAttribute('href')).searchParams.get('room');
    await guest.goto(`${origin}/sing.html?mode=guest&room=ZZZZ`, { waitUntil: 'domcontentloaded' });
    await guest.getByRole('alert').filter({ hasText: 'does not exist' }).waitFor();
    await guest.getByLabel('Room code', { exact: true }).fill(room);
    await guest.getByLabel('Stage name', { exact: true }).fill('Mobile Singer');
    await guest.getByRole('button', { name: 'Join room', exact: true }).click();

    const search = guest.getByRole('searchbox', { name: 'Search songs' });
    await guest.getByText(`Guest remote · Room ${room}`, { exact: true }).waitFor();
    await guest.locator('summary').filter({ hasText: 'Filters' }).click();
    await search.fill('Bohemian');
    await host.getByRole('button', { name: 'Require approval' }).click();
    await guest.getByText('Host approval required', { exact: true }).waitFor();
    assert.equal(await search.inputValue(), 'Bohemian');
    assert.ok(await search.evaluate((input) => input === input.ownerDocument.activeElement));
    assert.ok(await guest.getByLabel('Filter by genre').isVisible());
    await search.press('Enter');

    await guest.getByRole('button', { name: 'Request demo lyric', exact: true }).click();
    const queue = guest.getByRole('button', { name: 'Queue', exact: true });
    await queue.click();
    await guest.getByRole('heading', { name: 'Waiting for host approval' }).waitFor();
    await guest.getByRole('button', { name: 'Cancel', exact: true }).waitFor();
    await host.getByRole('button', { name: 'Approve', exact: true }).click();
    await guest.getByRole('region', { name: 'Now singing' }).getByRole('heading', { name: 'Bohemian Rhapsody' }).waitFor();
    assert.equal(await queue.getAttribute('aria-pressed'), 'true');

    await legacy.goto(`${origin}/guest.html?room=${room}`, { waitUntil: 'domcontentloaded' });
    await legacy.getByLabel('Your Stage Name').fill('TV Guest');
    await legacy.getByRole('button', { name: 'Connect to Stage' }).click();
    await legacy.getByRole('navigation').getByRole('button', { name: 'Queue' }).click();
    await legacy.getByRole('heading', { name: 'Up next' }).waitFor();
    await legacy.getByRole('navigation').getByRole('button', { name: 'Songs' }).click();
    await legacy.getByRole('searchbox', { name: 'Find a song' }).waitFor();
    await legacy.getByRole('button', { name: 'Duet picks', exact: true }).click();
    await legacy.locator('.duet-fit-badge').first().waitFor();
    await guest.getByRole('button', { name: 'Songs', exact: true }).click();
    await guest.locator('summary').filter({ hasText: 'Request options' }).click();
    await guest.getByLabel('Choose a current duet partner').selectOption({ label: 'TV Guest' });
    assert.equal(await guest.locator('#guest-duet-partner').inputValue(), 'TV Guest');
    await legacy.locator('details.guest-request-options summary').click();
    await legacy.getByLabel('Choose a current duet partner').selectOption({ label: 'Mobile Singer' });
    assert.equal(await legacy.getByLabel('Custom duet partner name').inputValue(), 'Mobile Singer');

    for (const page of [guest, legacy]) {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth));
    }
    assert.deepEqual(errors, []);
  });
});

test('legacy Guest Remote shows a saved recovery snapshot and reconnects after a socket drop', { timeout: 45000 }, async (t) => {
  const { httpPort } = await setup(t);
  const origin = `http://localhost:${httpPort}`;
  await withBrowser(async (browser) => {
    const host = await browser.newPage();
    const legacy = await browser.newPage({ viewport: { width: 320, height: 750 }, isMobile: true, hasTouch: true });
    for (const page of [host, legacy]) page.setDefaultTimeout(8000);
    await legacy.addInitScript(() => {
      const NativeWebSocket = window.WebSocket;
      window.__sundaySockets = [];
      window.WebSocket = new Proxy(NativeWebSocket, {
        construct(target, args) {
          const socket = Reflect.construct(target, args);
          window.__sundaySockets.push(socket);
          return socket;
        }
      });
    });

    await host.goto(`${origin}/sing.html?mode=host`);
    const room = new URL(await host.getByRole('link', { name: 'open the guest link' }).getAttribute('href')).searchParams.get('room');
    await legacy.goto(`${origin}/guest.html?room=${room}`);
    await legacy.getByLabel('Your Stage Name').fill('Recovery Singer');
    await legacy.getByRole('button', { name: 'Connect to Stage' }).click();
    await legacy.getByRole('navigation').getByRole('button', { name: 'Queue' }).click();
    await legacy.getByRole('heading', { name: 'Up next' }).waitFor();

    await legacy.evaluate(() => window.__sundaySockets.at(-1).close());
    await legacy.getByRole('heading', { name: 'Karaoke Server is offline' }).waitFor();
    await legacy.getByText(`Saved snapshot · Room ${room}`, { exact: false }).waitFor();
    await legacy.getByRole('button', { name: 'Retry connection', exact: true }).click();
    await legacy.getByRole('navigation').getByRole('button', { name: 'Queue' }).waitFor();
    await legacy.getByRole('heading', { name: 'Karaoke Server is offline' }).waitFor({ state: 'hidden' });
  });
});

test('Gift Night reveals its welcome and opening countdown only after host reveal', { timeout: 45000 }, async (t) => {
  const { httpPort } = await setup(t);
  const origin = `http://localhost:${httpPort}`;
  await withBrowser(async (browser) => {
    const host = await browser.newPage();
    const guest = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    for (const page of [host, guest]) page.setDefaultTimeout(8000);

    await host.goto(`${origin}/sing.html?mode=host`);
    const joinUrl = await host.getByRole('link', { name: 'open the guest link' }).getAttribute('href');
    const room = new URL(joinUrl).searchParams.get('room');
    await guest.goto(`${origin}/sing.html?mode=guest&room=${room}`);
    await guest.getByText(`Guest remote · Room ${room}`, { exact: true }).waitFor();
    assert.equal(await guest.getByText('Tonight is your stage', { exact: false }).count(), 0);

    await host.getByPlaceholder('Guest of honor').fill('Gift Guest');
    await host.getByLabel('Opening countdown').selectOption('15');
    await host.getByPlaceholder('Welcome message').fill('A private welcome for you.');
    await host.getByRole('button', { name: 'Save privately', exact: true }).click();
    await host.locator('[data-gift-panel] .pill', { hasText: 'Private' }).waitFor();
    await host.locator('[data-gift-song] option').first().waitFor({ state: 'attached' });
    await host.getByLabel('Gift song performance mode').selectOption('duet');
    await host.getByLabel('Gift duet partner').fill('Host');
    await host.getByLabel('Gift song dedication').fill('Our first dance.');
    await host.getByRole('button', { name: 'Add song', exact: true }).click();
    await host.getByText('Duet with Host', { exact: false }).waitFor();
    await host.getByText('Our first dance.', { exact: false }).waitFor();
    host.once('dialog', (dialog) => dialog.accept());
    await host.getByRole('button', { name: 'Reveal', exact: true }).click();
    await guest.getByText('Christmas Gift Night', { exact: true }).waitFor();
    await guest.getByText('Tonight is your stage, Gift Guest.', { exact: false }).waitFor();
    await guest.getByText('A private welcome for you.', { exact: true }).waitFor();
    await guest.getByText('Opening in', { exact: false }).waitFor();
    host.once('dialog', (dialog) => dialog.accept());
    await host.getByRole('button', { name: 'Reveal & queue setlist', exact: true }).click();
    await guest.getByText('Our first dance.', { exact: false }).waitFor();
  });
});

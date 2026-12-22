'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright');
const { createServerInstance } = require('../../server');

function silentWav(seconds) {
  const sampleRate = 8000;
  const sampleBytes = sampleRate * seconds * 2;
  const wav = Buffer.alloc(44 + sampleBytes);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(sampleBytes, 40);
  return wav;
}

test('Host Stage preserves live audio across ROOM_STATE updates, toggles Concert View, and supports Guest Crowd interactions', { timeout: 60000 }, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sundayroom-overhaul-ui-'));
  const songsDir = path.join(root, 'songs');
  await fs.mkdir(songsDir, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(songsDir, 'Smooth Track.wav'), silentWav(30)),
    fs.writeFile(path.join(songsDir, 'Smooth Track.lrc'), '[ti:Smooth Track]\n[00:00.00]Opening verse\n[00:08.00]Chorus line\n')
  ]);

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
    const host = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const guest = await browser.newPage({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true });
    const errors = [];
    for (const page of [host, guest]) {
      page.setDefaultTimeout(8000);
      page.on('pageerror', (err) => errors.push(err.message));
    }

    await host.goto(`${origin}/sing.html?mode=host`, { waitUntil: 'domcontentloaded' });
    const room = new URL(await host.getByRole('link', { name: 'open the guest link' }).getAttribute('href')).searchParams.get('room');
    await host.getByRole('button', { name: 'Queue local track', exact: true }).click();
    await host.getByRole('button', { name: 'Play local track' }).click();
    await host.waitForFunction(() => document.getElementById('stageAudio')?.currentTime > 0.2);

    // Stamp the active audio DOM element so we can prove ROOM_STATE updates never recreate it
    const beforeTime = await host.evaluate(() => {
      const el = document.getElementById('stageAudio');
      el.dataset.persistMarker = 'live-audio-node';
      return el.currentTime;
    });

    // Guest joins, sends a Crowd reaction + rhythm hit, and queues another song while host is playing
    await guest.goto(`${origin}/sing.html?mode=guest&room=${room}`, { waitUntil: 'domcontentloaded' });
    await guest.getByText(`Guest remote · Room ${room}`, { exact: true }).waitFor();
    await guest.getByRole('button', { name: 'Crowd', exact: true }).click();
    await guest.getByRole('button', { name: 'Send 🔥 reaction', exact: true }).click();
    await guest.getByRole('button', { name: 'Tambourine' }).click();
    await guest.getByRole('button', { name: 'Songs', exact: true }).click();
    await guest.getByRole('button', { name: 'Request local track', exact: true }).click();

    // Verify Host Stage still has the exact same live audio element and time advanced smoothly
    await host.waitForFunction((prev) => {
      const el = document.getElementById('stageAudio');
      return el && el.dataset.persistMarker === 'live-audio-node' && !el.paused && el.currentTime > prev;
    }, beforeTime);

    // Verify Concert View toggle collapses right rail cleanly
    await host.locator('#btnConcertToggle').click();
    assert.equal(await host.evaluate(() => document.body.classList.contains('concert-mode')), true);
    await host.locator('#btnConcertToggle').click();
    assert.equal(await host.evaluate(() => document.body.classList.contains('concert-mode')), false);

    // Verify zero horizontal overflow on 320px guest viewport
    assert.equal(await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('Synced Theme Switcher (Noche Colombiana & Christmas Cozy) and Encore Pitch Highway work across Host Stage and Guest Remote', { timeout: 60000 }, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sundayroom-theme-encore-'));
  const songsDir = path.join(root, 'songs');
  await fs.mkdir(songsDir, { recursive: true });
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
    const host = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const guest = await browser.newPage({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true });
    const errors = [];
    for (const page of [host, guest]) {
      page.setDefaultTimeout(8000);
      page.on('pageerror', (err) => errors.push(err.message));
    }

    await host.goto(`${origin}/sing.html?mode=host`, { waitUntil: 'domcontentloaded' });
    const room = new URL(await host.getByRole('link', { name: 'open the guest link' }).getAttribute('href')).searchParams.get('room');
    await guest.goto(`${origin}/sing.html?mode=guest&room=${room}`, { waitUntil: 'domcontentloaded' });
    await guest.getByText(`Guest remote · Room ${room}`, { exact: true }).waitFor();

    // 1. Switch theme to Noche Colombiana and verify sync to both Host Stage and Guest Remote
    await host.locator('#stageThemeSelect').selectOption('colombia');
    await host.waitForFunction(() => document.documentElement.getAttribute('data-vibe') === 'colombia');
    await guest.waitForFunction(() => document.documentElement.getAttribute('data-vibe') === 'colombia');
    await guest.locator('.guest-theme', { hasText: 'Noche Colombiana' }).waitFor();

    // 2. Queue a demo track (with real targetHz melody bars + A/B duet parts), enable Encore Pitch Highway + Expert + Tap mode
    await host.getByRole('button', { name: 'Queue demo lyric' }).first().click();
    await host.getByRole('button', { name: 'Start demo lyric clock' }).click();
    await host.locator('[data-action="toggle-encore"]').click();
    await host.locator('#singEncoreLane').waitFor({ state: 'visible' });
    await host.locator('[data-encore-duet-a]').waitFor({ state: 'visible' });
    await host.locator('[data-encore-duet-b]').waitFor({ state: 'visible' });
    await host.locator('[data-encore-difficulty]').selectOption('Expert');
    await host.locator('[data-encore-tap]').check();
    await guest.getByText('Encore is on · Expert · tap mode', { exact: true }).waitFor();

    // 3. Score a note via tap-to-play and verify score + streak increment
    await host.locator('[data-action="encore-tap"]').click();
    await host.waitForFunction(() => Number((document.querySelector('[data-encore-score]')?.textContent || '0').replace(/,/g, '')) > 0);
    await host.waitForFunction(() => (document.querySelector('[data-encore-streak]')?.textContent || '').includes('1 STREAK'));

    // 4. Finish song and enable Christmas Cozy mode: theme switches to christmas and Encore hides respectfully
    await host.getByRole('button', { name: 'End song' }).click();
    await host.getByRole('button', { name: 'Christmas Cozy: Off' }).click();
    await host.waitForFunction(() => document.documentElement.getAttribute('data-vibe') === 'christmas');
    await guest.waitForFunction(() => document.documentElement.getAttribute('data-vibe') === 'christmas');
    await host.locator('#singEncoreLane').waitFor({ state: 'detached' });

    // 5. Open themed Keepsake Recap poster: setlist stays visible in Cozy mode, guest standings stay hidden, and theme switcher works
    await host.goto(`${origin}/recap.html?room=${room}`, { waitUntil: 'domcontentloaded' });
    await host.waitForFunction(() => document.documentElement.getAttribute('data-vibe') === 'christmas');
    await host.locator('#setlist-section').waitFor({ state: 'visible' });
    await host.locator('#guest-stats-section').waitFor({ state: 'hidden' });
    await host.locator('#recap-theme-select').selectOption('colombia');
    await host.waitForFunction(() => document.documentElement.getAttribute('data-vibe') === 'colombia');

    assert.equal(await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('TV Lobby, lyric-line search, Guest Your Turn card, 15s Intermission ring, 5s Queue Peek, and Host Emergency Mute work end-to-end', { timeout: 60000 }, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sundayroom-couchside-ux-'));
  const songsDir = path.join(root, 'songs');
  await fs.mkdir(songsDir, { recursive: true });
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
    const host = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const guest = await browser.newPage({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true });
    const errors = [];
    for (const page of [host, guest]) {
      page.setDefaultTimeout(8000);
      page.on('pageerror', (err) => errors.push(err.message));
    }

    await host.goto(`${origin}/sing.html?mode=host`, { waitUntil: 'domcontentloaded' });
    await host.locator('[data-stage-lobby]').waitFor({ state: 'visible' });
    const room = new URL(await host.getByRole('link', { name: 'open the guest link' }).getAttribute('href')).searchParams.get('room');

    // Guest joins -> appears in TV Lobby live feed
    await guest.goto(`${origin}/sing.html?mode=guest&room=${room}`, { waitUntil: 'domcontentloaded' });
    await guest.getByText(`Guest remote · Room ${room}`, { exact: true }).waitFor();
    await host.locator('[data-lobby-feed]').waitFor({ state: 'visible' });

    // Search by a lyric line ("neon city light" -> Don't Stop Believin')
    await guest.locator('#guest-song-search').fill('neon city light');
    await guest.locator('[data-lyric-match]').first().waitFor({ state: 'visible' });
    await guest.locator('#guest-song-search').fill('');
    await guest.waitForFunction(() => document.querySelectorAll('[data-action="queue"]').length >= 3);

    // Host queues first song, Guest queues second song -> Guest sees "Your Turn" hero card
    await host.getByRole('button', { name: 'Queue demo lyric' }).first().click();
    await guest.getByRole('button', { name: 'Request demo lyric' }).nth(1).click();
    await guest.locator('[data-guest-turn-card]').waitFor({ state: 'visible' });

    // Host peeks at the queue via button/ArrowDown and toggles Emergency Mute
    await host.locator('[data-action="peek-queue"]').click();
    await host.locator('#singQueuePeek').waitFor({ state: 'visible' });
    await host.locator('[data-action="toggle-mute-all"]').click();
    await host.waitForFunction(() => document.querySelector('[data-action="toggle-mute-all"]')?.getAttribute('aria-pressed') === 'true');
    await host.locator('[data-action="toggle-mute-all"]').click();

    // Host ends song 1 -> 15-second TV Intermission countdown ring appears for song 2
    await host.getByRole('button', { name: 'End song' }).click();
    await host.locator('[data-stage-intermission]').waitFor({ state: 'visible' });
    await host.locator('[data-action="intermission-start"]').click();
    await host.locator('[data-stage-intermission]').waitFor({ state: 'detached' });

    assert.equal(await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});



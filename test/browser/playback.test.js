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

test('guests follow the Host Stage WAV clock and lyrics through pause, seek, and refresh', { timeout: 45000 }, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sundayroom-playback-'));
  const songsDir = path.join(root, 'songs');
  await fs.mkdir(songsDir);
  await Promise.all([
    fs.writeFile(path.join(songsDir, 'Fixture.wav'), silentWav(30)),
    fs.writeFile(path.join(songsDir, 'Fixture.lrc'), '[ti:Playback Fixture]\n[00:00.00]First line\n[00:06.00]Second line\n[00:16.00]Third line\n')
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
    const host = await browser.newPage();
    const guest = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const errors = [];
    for (const page of [host, guest]) {
      page.setDefaultTimeout(8000);
      page.on('pageerror', (error) => errors.push(error.message));
    }

    await host.goto(`${origin}/sing.html?mode=host`, { waitUntil: 'domcontentloaded' });
    const link = host.getByRole('link', { name: 'open the guest link' });
    const room = new URL(await link.getAttribute('href')).searchParams.get('room');
    await host.locator('[data-preflight-status]').filter({ hasText: /\d\/5 ready/ }).waitFor();
    await host.getByRole('button', { name: 'Start Christmas Night', exact: true }).click();
    await host.locator('#toast').filter({ hasText: /Finish preflight first/ }).waitFor();
    await guest.goto(`${origin}/sing.html?mode=guest&room=${room}`, { waitUntil: 'domcontentloaded' });
    await guest.getByText(`Guest remote · Room ${room}`, { exact: true }).waitFor();
    await host.getByText('Optional party tools & device diagnostics', { exact: true }).click();
    await host.getByRole('button', { name: 'Party color', exact: true }).click();
    await host.waitForFunction(() => document.documentElement.dataset.lightCue === 'party');
    await guest.waitForFunction(() => document.documentElement.dataset.lightCue === 'party');
    await host.getByRole('button', { name: 'Start Trivia', exact: true }).click();
    const trivia = guest.getByRole('region', { name: 'Party Trivia' });
    await trivia.waitFor({ state: 'visible' });
    assert.equal(await trivia.locator('[data-action="trivia-answer"]').count(), 4);
    await trivia.locator('[data-action="trivia-answer"]').first().click();
    await trivia.locator('[data-trivia-status]').filter({ hasText: /Correct!|Not this time|submitted/ }).waitFor();
    await host.getByRole('button', { name: 'End Trivia', exact: true }).click();
    await trivia.waitFor({ state: 'hidden' });
    await host.getByRole('button', { name: 'Start Music Trivia', exact: true }).click();
    const musicTrivia = guest.getByRole('region', { name: 'Music Trivia' });
    await musicTrivia.waitFor({ state: 'visible' });
    assert.equal(await musicTrivia.locator('[data-action="trivia-answer"]').count(), 4);
    await musicTrivia.locator('[data-action="trivia-answer"]').first().click();
    await musicTrivia.locator('[data-trivia-status]').filter({ hasText: /Correct!|Not this time|submitted/ }).waitFor();
    await host.getByRole('button', { name: 'End Trivia', exact: true }).click();
    await musicTrivia.waitFor({ state: 'hidden' });
    await guest.getByRole('button', { name: 'Request local track', exact: true }).click();
    await host.getByRole('button', { name: 'Start Finish the Lyrics', exact: true }).click();
    const lyricChallenge = guest.getByRole('region', { name: 'Finish the Lyrics' });
    await lyricChallenge.waitFor({ state: 'visible' });
    assert.equal(await lyricChallenge.locator('[data-action="lyric-answer"]').count(), 4);
    await lyricChallenge.locator('[data-action="lyric-answer"]').first().click();
    await lyricChallenge.locator('[data-lyric-status]').filter({ hasText: /Correct!|Not this time|submitted/ }).waitFor();
    await host.getByRole('button', { name: 'End Lyrics Round', exact: true }).click();
    await lyricChallenge.waitFor({ state: 'hidden' });

    await host.getByRole('button', { name: 'Christmas Cozy: Off', exact: true }).click();
    await guest.getByText('Christmas Cozy mode is on', { exact: false }).waitFor();
    await host.getByRole('button', { name: 'Christmas Cozy: On', exact: true }).click();
    await guest.getByText('Christmas Cozy mode is on', { exact: false }).waitFor({ state: 'hidden' });

    const guestStage = guest.getByRole('region', { name: 'Now singing' });
    await guestStage.getByRole('heading', { name: 'Playback Fixture' }).waitFor();
    assert.equal(await guestStage.locator('audio, video, [data-stage-seek]').count(), 0);
    await guestStage.locator('.lyric-line.active').filter({ hasText: 'First line' }).waitFor();

    await host.getByRole('button', { name: 'Play local track' }).click();
    await host.waitForFunction(() => document.getElementById('stageAudio')?.currentTime > 0.1);
    await guestStage.getByText('Host Stage is playing.', { exact: true }).waitFor();
    await guestStage.getByText(/0:\d\d \/ 0:30/).waitFor();

    await host.getByRole('button', { name: 'Pause stage' }).click();
    await guestStage.getByText('Host Stage is paused.', { exact: true }).waitFor();
    await host.getByRole('slider', { name: 'Seek current track' }).fill('10');
    await guestStage.locator('.lyric-line.active').filter({ hasText: 'Second line' }).waitFor();
    await guestStage.getByText('0:10 / 0:30', { exact: true }).waitFor();
    assert.equal(await host.locator('#stageAudio').evaluate((audio) => audio.currentTime), 10);

    await guest.reload({ waitUntil: 'domcontentloaded' });
    await guestStage.getByText('0:10 / 0:30', { exact: true }).waitFor();
    await guestStage.locator('.lyric-line.active').filter({ hasText: 'Second line' }).waitFor();

    await host.getByRole('button', { name: 'Play local track' }).click();
    await guestStage.getByText('Host Stage is playing.', { exact: true }).waitFor();
    await guestStage.getByText('0:11 / 0:30', { exact: true }).waitFor();
    await guest.getByRole('button', { name: 'Request local track', exact: true }).click();
    await host.getByRole('button', { name: 'End song', exact: true }).click();
    const wrapup = guest.getByRole('status', { name: 'Song wrap-up' });
    await wrapup.waitFor();
    await wrapup.getByText('Unscored', { exact: true }).waitFor();
    await wrapup.getByText('Next up:', { exact: false }).waitFor();
    await wrapup.getByRole('heading', { name: 'Playback Fixture', exact: true }).waitFor();
    await wrapup.getByRole('button', { name: 'Dismiss wrap-up', exact: true }).click();
    await wrapup.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

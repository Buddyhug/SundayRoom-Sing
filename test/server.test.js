'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');

const {
  VERSION,
  CATALOG,
  sanitizeText,
  parseLrc,
  buildRoundRobinQueue,
  createServerInstance
} = require('../server');
const {
  MAX_LRC_LINES,
  MAX_LRC_WORDS_PER_LINE,
  probeWavDuration,
  scanLocalLibrary,
  toPublicTrack
} = require('../lib/library');
const { isSafeHttpUrl, isPathInside, isPrivateIp, normalizeDownloadRequest } = require('../lib/downloader');
const encore = require('../lib/encore');

// Load offline QR module in Node context
require('../public/js/qr.js');
const vocalRange = require('../public/js/vocal-range.js');

test('Encore scores measured pitch with difficulty, streak, multiplier, and gold notes', () => {
  let session = encore.createEncoreSession({ difficulty: 'Expert' });
  for (let index = 0; index < 12; index++) {
    const update = encore.applySample(session, { actualHz: 440, targetHz: 440, gold: index === 11 });
    session = update.session;
    if (index === 11) assert.equal(update.result.multiplier, 2);
  }
  const summary = encore.summarizeEncore(session);
  assert.equal(summary.accuracy, 100);
  assert.equal(summary.streak, 12);
  assert.equal(summary.goldHits, 1);
  assert.equal(summary.scoringStatus, 'measured');
  assert.equal(encore.scorePitchSample({ actualHz: 440, targetHz: 440, difficulty: 'Expert' }).hit, true);
  assert.equal(encore.scorePitchSample({ actualHz: 500, targetHz: 440, difficulty: 'Expert' }).hit, false);
});

test('Encore remains opt-in and exposes tap controls without changing the stage contract', () => {
  const hostHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'host.html'), 'utf8');
  const hostScript = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'host.js'), 'utf8');
  assert.match(hostHtml, /id="btn-toggle-encore"/);
  assert.match(hostHtml, /id="encore-tap-mode"/);
  assert.match(hostHtml, /id="encore-note-lane"/);
  assert.match(hostScript, /SundayRoomEncore\.sample/);
  assert.match(hostScript, /event\.code === 'Space'/);
  assert.doesNotMatch(hostScript, /payload\.encore/);
});

test('Encore room settings are host-authorized and persisted with safe defaults', () => {
  const serverSource = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(serverSource, /SET_ENCORE_SETTINGS/);
  assert.match(serverSource, /encore: \{ enabled: false, difficulty: 'Normal', tapMode: false \}/);
  assert.match(serverSource, /const difficulty = \['Easy', 'Normal', 'Expert'\]\.includes\(msg\.difficulty\)/);
  assert.match(serverSource, /HOST_ONLY_COMMANDS = new Set\(\[\s*'START_MEDLEY'[\s\S]*'SET_ENCORE_SETTINGS'/);
});

test('vocal range accepts clear pitch samples and labels the result as observed', () => {
  let range = vocalRange.empty();
  const first = vocalRange.recordSample(range, 220, 0.35);
  range = first.range;
  assert.equal(first.accepted, true);
  assert.equal(range.lowHz, 220);
  assert.equal(range.highHz, 220);
  const quiet = vocalRange.recordSample(range, 110, 0.04);
  assert.equal(quiet.accepted, false);
  const second = vocalRange.recordSample(range, 440, 0.35);
  range = second.range;
  const third = vocalRange.recordSample(range, 330, 0.35);
  range = third.range;
  assert.equal(range.lowHz, 220);
  assert.equal(range.highHz, 440);
  assert.equal(range.sampleCount, 3);
  assert.equal(vocalRange.describe(range).label, 'A3–A4');
  assert.match(vocalRange.describe(range).detail, /clear samples/);
});

test('sanitizeText strips HTML, collapses whitespace, caps length, and masks profanity', () => {
  assert.equal(sanitizeText('<b>Hello</b>   World!'), 'Hello World!');
  assert.equal(sanitizeText('This is damn good shit'), 'This is d*** good s***');
  assert.equal(sanitizeText('abcdefghij', 5), 'abcde');
  assert.equal(sanitizeText(null), '');
});

test('downloader accepts approved media hosts and rejects private or credentialed URLs', () => {
  assert.equal(isSafeHttpUrl('https://www.youtube.com/watch?v=demo'), true);
  assert.equal(isSafeHttpUrl('https://artist.bandcamp.com/track/demo'), true);
  assert.equal(isSafeHttpUrl('http://127.0.0.1:3000/private.mp4'), false);
  assert.equal(isSafeHttpUrl('https://user:pass@www.youtube.com/watch?v=demo'), false);
  assert.equal(isSafeHttpUrl('https://example.com/video.mp4'), false);
  assert.equal(isPrivateIp('10.0.0.4'), true);
  assert.equal(isPrivateIp('169.254.1.10'), true);
  assert.equal(isPrivateIp('::1'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);
  const allowedRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sundayroom-path-test-'));
  const insidePath = path.join(allowedRoot, 'track.mp3');
  const siblingPath = path.join(path.dirname(allowedRoot), `${path.basename(allowedRoot)}-sibling`, 'secrets.txt');
  try {
    assert.equal(isPathInside(allowedRoot, insidePath), true);
    assert.equal(isPathInside(allowedRoot, siblingPath), false);
  } finally {
    fs.rmSync(allowedRoot, { recursive: true, force: true });
  }
});

test('parseLrc parses metadata, duet tags, and sorts timed lines', () => {
  const sample = fs.readFileSync(path.join(__dirname, '..', 'sample-lyrics', 'party-anthem.lrc'), 'utf8');
  const parsed = parseLrc(sample);
  assert.equal(parsed.title, 'Living Room Gold Anthem');
  assert.equal(parsed.artist, 'The Midnight Stage Crew');
  assert.ok(parsed.lines.length >= 10);
  assert.equal(parsed.lines[0].part, 'ALL');
  assert.equal(parsed.lines[1].part, 'A');
  assert.equal(parsed.lines[2].part, 'B');
  for (let i = 1; i < parsed.lines.length; i++) {
    assert.ok(parsed.lines[i].time >= parsed.lines[i - 1].time);
  }
});

test('local library bounds lyric metadata, keeps IDs stable, and rejects symlink escapes', (t) => {
  const songsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-safe-songs-'));
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-outside-songs-'));
  try {
    fs.writeFileSync(path.join(songsDir, 'Artist - Stable Track.wav'), Buffer.alloc(44));
    const wordTags = Array.from({ length: MAX_LRC_WORDS_PER_LINE + 20 }, (_, index) => `<00:01.${String(index % 10)}0>word`).join(' ');
    const lyricLines = [
      `[00:01] ${wordTags}`,
      ...Array.from({ length: MAX_LRC_LINES + 100 }, (_, index) => `[00:${String(index % 60).padStart(2, '0')}] lyric line`)
    ].join('\n');
    fs.writeFileSync(path.join(songsDir, 'Artist - Stable Track.lrc'), lyricLines, 'utf8');

    let linkedPath = null;
    try {
      const outsidePath = path.join(outsideDir, 'Outside.wav');
      fs.writeFileSync(outsidePath, Buffer.alloc(44));
      linkedPath = path.join(songsDir, 'Linked Outside.wav');
      fs.symlinkSync(outsidePath, linkedPath, 'file');
    } catch (error) {
      linkedPath = null;
      if (!['EPERM', 'EACCES', 'UNKNOWN'].includes(error.code)) throw error;
      t.diagnostic(`symlink check skipped: ${error.code}`);
    }

    const firstScan = scanLocalLibrary(songsDir, parseLrc);
    const secondScan = scanLocalLibrary(songsDir, parseLrc);
    assert.equal(firstScan.tracks.length, 1);
    assert.equal(firstScan.tracks[0].id, secondScan.tracks[0].id);
    assert.ok(firstScan.tracks[0].lines.length <= MAX_LRC_LINES);
    const wordLine = firstScan.tracks[0].lines.find((line) => Array.isArray(line.words));
    assert.ok(wordLine);
    assert.ok(wordLine.words.length <= MAX_LRC_WORDS_PER_LINE);
    const internalEntry = firstScan.byId.get(firstScan.tracks[0].id);
    const publicTrack = toPublicTrack(internalEntry);
    assert.equal(Object.prototype.hasOwnProperty.call(publicTrack, 'fullPath'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(publicTrack, 'zipPath'), false);
    const taintedTrack = toPublicTrack({ mediaUrl: 'file:///private/legacy.wav', cdgUrl: '/../../private/legacy.cdg' });
    assert.equal(taintedTrack.mediaUrl, null);
    assert.equal(taintedTrack.cdgUrl, null);
    if (linkedPath) assert.equal(firstScan.tracks.some((track) => track.title.includes('Linked Outside')), false);
  } finally {
    fs.rmSync(songsDir, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  }
});

test('PWA and desktop packaging contracts stay local-first and cross-platform', () => {
  const root = path.join(__dirname, '..');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public', 'manifest.webmanifest'), 'utf8'));
  const appServiceWorker = fs.readFileSync(path.join(root, 'public', 'app-sw.js'), 'utf8');
  const desktopPackage = JSON.parse(fs.readFileSync(path.join(root, 'desktop', 'package.json'), 'utf8'));
  const kioskLauncher = fs.readFileSync(path.join(root, 'desktop', 'start-kiosk.js'), 'utf8');
  assert.equal(manifest.start_url, '/sing.html?mode=guest');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((icon) => icon.src === '/icon.svg'));
  assert.match(appServiceWorker, /CACHE_URLS/);
  assert.match(appServiceWorker, /if \(url\.origin !== self\.location\.origin/);
  assert.doesNotMatch(appServiceWorker, /\/api\//);
  assert.equal(desktopPackage.scripts['start:kiosk'], 'node start-kiosk.js');
  assert.match(kioskLauncher, /KARAOKE_KIOSK: '1'/);
});

test('local library probes valid WAV duration and labels fallback estimates', () => {
  const songsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-duration-songs-'));
  try {
    const verifiedPath = path.join(songsDir, 'Artist - Verified Duration.wav');
    const fallbackPath = path.join(songsDir, 'Artist - Fallback Duration.mp3');
    fs.writeFileSync(verifiedPath, buildTestStereoWav(1, 8000));
    fs.writeFileSync(fallbackPath, Buffer.from('not-a-real-mp3'));

    assert.equal(probeWavDuration(verifiedPath), 1);
    const scanned = scanLocalLibrary(songsDir, parseLrc);
    const verified = scanned.tracks.find((track) => track.title === 'Verified Duration');
    const fallback = scanned.tracks.find((track) => track.title === 'Fallback Duration');
    assert.equal(verified.durationSec, 1);
    assert.equal(verified.durationSource, 'container');
    assert.equal(fallback.durationSec, 180);
    assert.equal(fallback.durationSource, 'default');
  } finally {
    fs.rmSync(songsDir, { recursive: true, force: true });
  }
});

test('buildRoundRobinQueue fairly interleaves multiple singers preserving per-singer order', () => {
  const input = [
    { id: 1, guestId: 'alice', title: 'A1' },
    { id: 2, guestId: 'alice', title: 'A2' },
    { id: 3, guestId: 'alice', title: 'A3' },
    { id: 4, guestId: 'bob', title: 'B1' },
    { id: 5, guestId: 'bob', title: 'B2' },
    { id: 6, guestId: 'carol', title: 'C1' }
  ];
  const sorted = buildRoundRobinQueue(input).map((x) => x.title);
  assert.deepEqual(sorted, ['A1', 'B1', 'C1', 'A2', 'B2', 'A3']);
});

test('built-in catalog has 20 songs including bilingual Spanish & Korean tracks', () => {
  assert.equal(CATALOG.length, 20);
  const despacito = CATALOG.find((s) => s.id === 'despacito');
  const gangnam = CATALOG.find((s) => s.id === 'gangnam-style');
  const labamba = CATALOG.find((s) => s.id === 'la-bamba');
  assert.ok(despacito && despacito.bilingual && despacito.lines[0].phonetic && despacito.lines[0].translation);
  assert.ok(gangnam && gangnam.bilingual && gangnam.lines[0].phonetic && gangnam.lines[0].translation);
  assert.ok(labamba && labamba.bilingual && labamba.lines[0].phonetic && labamba.lines[0].translation);
});

test('offline QR generator builds valid Version 2-6 matrix with finder pattern', () => {
  const { size, matrix } = globalThis.KaraokeQR.encodeQRMatrix('http://192.168.1.234:3000/guest.html?room=GOLD');
  assert.ok(size >= 29 && size <= 41);
  // Top-left finder corners are dark
  assert.equal(matrix[0][0], 1);
  assert.equal(matrix[0][6], 1);
  assert.equal(matrix[6][0], 1);
  assert.equal(matrix[3][3], 1);
});

function waitForMessage(ws, predicate, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);
    function onMsg(raw) {
      const msg = JSON.parse(raw.toString());
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(msg);
      }
    }
    ws.on('message', onMsg);
  });
}

function waitForClose(ws, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('close', onClose);
      reject(new Error('Timed out waiting for WebSocket close'));
    }, timeoutMs);
    function onClose(code, reason) {
      clearTimeout(timer);
      resolve({ code, reason: reason.toString() });
    }
    ws.on('close', onClose);
  });
}

test('Christmas Gift setlist stays private until the host reveals it', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-gift-test-'));
  const inst = createServerInstance({ dataDir: tmpDir });
  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;
  const hostWs = new WebSocket(wsUrl);
  const guestWs = new WebSocket(wsUrl);
  try {
    await Promise.all([
      new Promise((resolve) => hostWs.once('open', resolve)),
      new Promise((resolve) => guestWs.once('open', resolve))
    ]);
    const hostRoomP = waitForMessage(hostWs, (msg) => msg.type === 'ROOM_STATE' && msg.room.code === 'GIFT');
    const hostSessionP = waitForMessage(hostWs, (msg) => msg.type === 'SESSION' && msg.role === 'host');
    hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'GIFT' }));
    const hostSession = await hostSessionP;
    await hostRoomP;
    const guestRoomP = waitForMessage(guestWs, (msg) => msg.type === 'ROOM_STATE' && msg.room.code === 'GIFT');
    guestWs.send(JSON.stringify({ type: 'GUEST_JOIN', code: 'GIFT', guestId: 'gift_guest', name: 'Guest' }));
    const privateBeforeReveal = await guestRoomP;
    assert.equal(privateBeforeReveal.room.gift.revealed, false);
    assert.equal(privateBeforeReveal.room.gift.welcome, '');
    assert.equal(Object.prototype.hasOwnProperty.call(privateBeforeReveal.room.gift, 'secretQueue'), false);

    const setupP = waitForMessage(hostWs, (msg) => msg.type === 'GIFT_STATE' && msg.gift.welcome === 'Tonight is your stage.');
    hostWs.send(JSON.stringify({ type: 'SET_GIFT_MODE', enabled: true, honoreeName: 'Guest', honoreeAvatar: '🌟', welcome: 'Tonight is your stage.', dedication: 'For you.', countdownSec: 5 }));
    await setupP;
    const privateGiftP = waitForMessage(hostWs, (message) => message.type === 'GIFT_STATE' && message.gift.welcome === 'Tonight is your stage.');
    hostWs.send(JSON.stringify({ type: 'SET_GIFT_MODE', enabled: true, honoreeName: 'Guest', honoreeAvatar: '🌟', welcome: 'Tonight is your stage.', dedication: 'For you.', countdownSec: 5 }));
    const privateGift = (await privateGiftP).gift;
    assert.equal(privateGift.honoreeAvatar, '🌟');
    assert.equal(privateGift.countdownSec, 5);
    const giftStateP = waitForMessage(hostWs, (msg) => msg.type === 'GIFT_STATE' && msg.gift.secretQueue?.length === 1);
    hostWs.send(JSON.stringify({ type: 'ADD_GIFT_SONG', songId: 'despacito', mode: 'duet', partnerName: 'Host', dedication: 'Our first dance.' }));
    await giftStateP;
    assert.equal(inst.state.rooms.get('GIFT').gift.secretQueue[0].id, 'despacito');
    assert.equal(inst.state.rooms.get('GIFT').gift.secretQueue[0].mode, 'duet');
    assert.equal(inst.state.rooms.get('GIFT').gift.secretQueue[0].partnerName, 'Host');
    assert.equal(inst.state.rooms.get('GIFT').gift.secretQueue[0].dedication, 'Our first dance.');
    assert.equal(fs.existsSync(path.join(tmpDir, 'rooms.json')), true);
    const unauthorizedRecap = await fetch(`${baseUrl}/api/recap/GIFT`);
    assert.equal(unauthorizedRecap.status, 401);
    const recapHeaders = { headers: { 'X-SundayRoom-Session': hostSession.token } };
    const privateRecap = await (await fetch(`${baseUrl}/api/recap/GIFT`, recapHeaders)).json();
    assert.equal(privateRecap.gift.welcome, '');
    const revealP = waitForMessage(guestWs, (msg) => msg.type === 'ROOM_STATE' && msg.room.gift.revealed === true);
    hostWs.send(JSON.stringify({ type: 'REVEAL_GIFT_QUEUE' }));
    const revealed = await revealP;
    assert.equal(revealed.room.gift.welcome, 'Tonight is your stage.');
    assert.equal(revealed.room.gift.honoreeAvatar, '🌟');
    assert.equal(revealed.room.gift.countdownSec, 5);
    assert.ok(revealed.room.gift.countdownEndsAt > Date.now());
    assert.equal(revealed.room.nowPlaying?.id, 'despacito');
    assert.equal(revealed.room.nowPlaying?.singerAvatar, '🌟');
    assert.equal(revealed.room.nowPlaying?.mode, 'duet');
    assert.equal(revealed.room.nowPlaying?.partnerName, 'Host');
    assert.equal(revealed.room.nowPlaying?.dedication, 'Our first dance.');
    const revealedRecap = await (await fetch(`${baseUrl}/api/recap/GIFT`, recapHeaders)).json();
    assert.equal(revealedRecap.gift.welcome, 'Tonight is your stage.');
    assert.equal(revealedRecap.gift.honoreeAvatar, '🌟');
  } finally {
    await Promise.all([
      new Promise((resolve) => { hostWs.once('close', resolve); hostWs.close(); }),
      new Promise((resolve) => { guestWs.once('close', resolve); guestWs.close(); })
    ]);
    await inst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('downloader normalizes modes and rejects unapproved direct URLs', () => {
  assert.deepEqual(normalizeDownloadRequest({ queryOrUrl: '  holiday karaoke  ', mode: 'video' }), {
    cleanInput: 'holiday karaoke',
    mode: 'video'
  });
  assert.equal(normalizeDownloadRequest({ queryOrUrl: 'https://example.com/song.mp4', mode: 'video' }).statusCode, 400);
  assert.equal(normalizeDownloadRequest({ queryOrUrl: 'https://www.youtube.com/watch?v=demo', mode: 'text' }).statusCode, 400);
  assert.equal(normalizeDownloadRequest({ queryOrUrl: '', mode: 'video' }).statusCode, 400);
});

test('Christmas Gift private setup survives a host restart without leaking its queue', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-gift-restart-test-'));
  const first = createServerInstance({ dataDir: tmpDir });
  let firstHost;
  let firstHostSession;
  try {
    await new Promise((resolve) => first.server.listen(0, '127.0.0.1', resolve));
    const firstPort = first.server.address().port;
    firstHost = new WebSocket(`ws://127.0.0.1:${firstPort}`);
    await new Promise((resolve) => firstHost.once('open', resolve));
    const firstSession = waitForMessage(firstHost, (message) => message.type === 'SESSION' && message.role === 'host');
    const firstGiftState = waitForMessage(firstHost, (message) => message.type === 'GIFT_STATE');
    firstHost.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'GIFT2' }));
    firstHostSession = await firstSession;
    await firstGiftState;
    const queuedGiftState = waitForMessage(firstHost, (message) => message.type === 'GIFT_STATE' && message.gift.secretQueue?.length === 1);
    firstHost.send(JSON.stringify({
      type: 'SET_GIFT_MODE',
      enabled: true,
      honoreeName: 'Restart Guest',
      honoreeAvatar: '💖',
      welcome: 'Your stage survives a restart.',
      dedication: 'Still private.'
    }));
    await waitForMessage(firstHost, (message) => message.type === 'GIFT_STATE' && message.gift.welcome === 'Your stage survives a restart.');
    firstHost.send(JSON.stringify({ type: 'ADD_GIFT_SONG', songId: 'despacito' }));
    await queuedGiftState;
  } finally {
    firstHost?.close();
    await first.close();
  }

  const recovered = createServerInstance({ dataDir: tmpDir });
  let hostWs;
  let guestWs;
  try {
    const recoveredRoom = recovered.state.rooms.get('GIFT2');
    assert.equal(recoveredRoom.gift.enabled, true);
    assert.equal(recoveredRoom.gift.revealed, false);
    assert.equal(recoveredRoom.gift.honoreeName, 'Restart Guest');
    assert.equal(recoveredRoom.gift.secretQueue[0].id, 'despacito');

    await new Promise((resolve) => recovered.server.listen(0, '127.0.0.1', resolve));
    const recoveredPort = recovered.server.address().port;
    hostWs = new WebSocket(`ws://127.0.0.1:${recoveredPort}`);
    guestWs = new WebSocket(`ws://127.0.0.1:${recoveredPort}`);
    await Promise.all([
      new Promise((resolve) => hostWs.once('open', resolve)),
      new Promise((resolve) => guestWs.once('open', resolve))
    ]);
    const privateGiftState = waitForMessage(hostWs, (message) => message.type === 'GIFT_STATE' && message.gift.secretQueue?.length === 1);
    hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'GIFT2', sessionToken: firstHostSession.token }));
    const hostGift = await privateGiftState;
    assert.equal(hostGift.gift.honoreeAvatar, '💖');
    assert.equal(hostGift.gift.secretQueue[0].id, 'despacito');

    const guestRoom = waitForMessage(guestWs, (message) => message.type === 'ROOM_STATE' && message.room.code === 'GIFT2');
    guestWs.send(JSON.stringify({ type: 'GUEST_JOIN', code: 'GIFT2', guestId: 'restart_guest', name: 'Restart Guest' }));
    const publicRoom = await guestRoom;
    assert.equal(publicRoom.room.gift.enabled, true);
    assert.equal(publicRoom.room.gift.revealed, false);
    assert.equal(publicRoom.room.gift.welcome, '');
    assert.equal(Object.prototype.hasOwnProperty.call(publicRoom.room.gift, 'secretQueue'), false);
  } finally {
    hostWs?.close();
    guestWs?.close();
    await recovered.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('End-to-end REST API, WebSocket room lifecycle, cooldowns, and JSON persistence', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-mvp-test-'));
  const inst = createServerInstance({ dataDir: tmpDir, allowUnverifiedScoring: true });

  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;

  try {
    // 1. /api/health
    const healthRes = await fetch(`${baseUrl}/api/health`);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.equal(health.version, VERSION);

    const capabilitiesRes = await fetch(`${baseUrl}/api/capabilities`);
    const capabilities = await capabilitiesRes.json();
    assert.equal(capabilities.version, VERSION);
    assert.equal(capabilities.capabilities.roomSessions, true);
    assert.equal(capabilities.capabilities.cdgPlayback, true);
    assert.equal(capabilities.capabilities.experimentalMediaJobs, false);
    assert.equal(capabilities.capabilities.downloader, false);
    assert.equal(capabilities.capabilities.downloaderAvailable, false);
    assert.equal(capabilities.capabilities.stemSeparation, false);
    assert.equal(capabilities.capabilities.importedTrackPitchShift, true);
    assert.equal(capabilities.capabilities.validatedVocalTwin, false);
    assert.equal(capabilities.capabilities.rawAudioStorage, false);

    // 2. Host creates room
    const hostWs = new WebSocket(wsUrl);
    await new Promise((r) => hostWs.once('open', r));
    const roomCreatedP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE');
    hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'GOLD' }));
    const createdState = await roomCreatedP;
    assert.equal(createdState.room.code, 'GOLD');

    // 3. Guest joins room & receives PROFILE_DATA + ROOM_STATE
    const guestWs = new WebSocket(wsUrl);
    await new Promise((r) => guestWs.once('open', r));
    const profileP = waitForMessage(guestWs, (m) => m.type === 'PROFILE_DATA');
    const guestStateP = waitForMessage(guestWs, (m) => m.type === 'ROOM_STATE');
    guestWs.send(JSON.stringify({ type: 'GUEST_JOIN', code: 'GOLD', guestId: 'g_alice', name: 'Alice' }));
    const profMsg = await profileP;
    const gState = await guestStateP;
    assert.equal(profMsg.profile.guestId, 'g_alice');
    assert.equal(gState.room.guests.g_alice.name, 'Alice');
    assert.equal(gState.room.guests.g_alice.points, 60);

    // 4. Guest saves favorites & queues a song
    const savedP = waitForMessage(guestWs, (m) => m.type === 'PROFILE_DATA');
    guestWs.send(JSON.stringify({ type: 'SAVE_PROFILE', favorites: ['despacito'], preferredTempo: 1.1, preferredKey: 2 }));
    const savedProf = await savedP;
    assert.deepEqual(savedProf.profile.favorites, ['despacito']);

    const queuedP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.nowPlaying?.id === 'despacito');
    guestWs.send(JSON.stringify({ type: 'QUEUE_SONG', songId: 'despacito', mode: 'duet', partnerName: 'Bob', dedication: 'Go Alice!' }));
    const queuedState = await queuedP;
    assert.equal(queuedState.room.nowPlaying.title, 'Despacito');
    assert.equal(queuedState.room.nowPlaying.dedication, 'Go Alice!');

    // 5. Sabotage card succeeds once, then triggers 30s COOLDOWN on immediate retry
    const evP = waitForMessage(hostWs, (m) => m.type === 'CROWD_EVENT' && m.event === 'AIRHORN');
    guestWs.send(JSON.stringify({ type: 'CROWD_EVENT', event: 'AIRHORN' }));
    await evP;

    const cooldownP = waitForMessage(guestWs, (m) => m.type === 'COOLDOWN');
    guestWs.send(JSON.stringify({ type: 'CROWD_EVENT', event: 'MIRROR' }));
    const cd = await cooldownP;
    assert.ok(cd.remainingMs > 0);

    // 5b. Host can disable crowd effects without disabling room playback.
    const crowdOffP = waitForMessage(guestWs, (m) => m.type === 'ROOM_STATE' && m.room.settings.crowdEventsEnabled === false);
    hostWs.send(JSON.stringify({ type: 'TOGGLE_CROWD_EVENTS', enabled: false }));
    await crowdOffP;
    const crowdDisabledP = waitForMessage(guestWs, (m) => m.type === 'ERROR' && /Crowd events are disabled/.test(m.message));
    guestWs.send(JSON.stringify({ type: 'CROWD_EVENT', event: 'FIRE' }));
    await crowdDisabledP;
    const reactionDisabledP = waitForMessage(guestWs, (m) => m.type === 'ERROR' && /Crowd events are disabled/.test(m.message));
    guestWs.send(JSON.stringify({ type: 'REACTION_BURST', emoji: '🔥' }));
    await reactionDisabledP;
    const crowdOnP = waitForMessage(guestWs, (m) => m.type === 'ROOM_STATE' && m.room.settings.crowdEventsEnabled === true);
    hostWs.send(JSON.stringify({ type: 'TOGGLE_CROWD_EVENTS', enabled: true }));
    await crowdOnP;

    // 5c. Cozy mode disables disruptive and competitive actions while preserving room flow.
    const cozyP = waitForMessage(guestWs, (m) => m.type === 'ROOM_STATE' && m.room.settings.cozyMode === true);
    hostWs.send(JSON.stringify({ type: 'TOGGLE_COZY_MODE', enabled: true }));
    const cozyState = await cozyP;
    assert.equal(cozyState.room.vibe, 'christmas');
    assert.equal(cozyState.room.settings.mcStyle, 'toast');
    const cozyErrorP = waitForMessage(guestWs, (m) => m.type === 'ERROR' && /Cozy mode/.test(m.message));
    guestWs.send(JSON.stringify({ type: 'CROWD_EVENT', event: 'AIRHORN' }));
    await cozyErrorP;
    const cozyRoleSwapErrorP = waitForMessage(guestWs, (m) => m.type === 'ERROR' && /Role swapping is disabled in Cozy mode/.test(m.message));
    guestWs.send(JSON.stringify({ type: 'ROLE_SWAP' }));
    await cozyRoleSwapErrorP;
    const cozyChairErrorP = waitForMessage(guestWs, (m) => m.type === 'ERROR' && /Blind Audition is disabled in Cozy mode/.test(m.message));
    guestWs.send(JSON.stringify({ type: 'TURN_CHAIR' }));
    await cozyChairErrorP;
    const cozyBlindStateP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.settings.cozyMode === true && m.room.settings.blindAudition === false);
    hostWs.send(JSON.stringify({ type: 'TOGGLE_BLIND_AUDITION', enabled: true }));
    await cozyBlindStateP;
    const cozyBattleErrorP = waitForMessage(guestWs, (m) => m.type === 'ERROR' && /Battle voting is disabled in Cozy mode/.test(m.message));
    guestWs.send(JSON.stringify({ type: 'BATTLE_VOTE', team: 'A' }));
    await cozyBattleErrorP;
    const cozyRecap = await (await fetch(`${baseUrl}/api/recap/GOLD`)).json();
    assert.equal(cozyRecap.cozyMode, true);
    assert.equal(cozyRecap.guestCount, 1);
    assert.deepEqual(cozyRecap.guestStats, []);
    assert.deepEqual(cozyRecap.superlatives, []);
    const cozyOffP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.settings.cozyMode === false);
    hostWs.send(JSON.stringify({ type: 'TOGGLE_COZY_MODE', enabled: false }));
    await cozyOffP;
    const lightCueP = waitForMessage(guestWs, (m) => m.type === 'ROOM_STATE' && m.room.settings.lightCue === 'party');
    hostWs.send(JSON.stringify({ type: 'SET_LIGHT_CUE', cue: 'party' }));
    const lightCueState = await lightCueP;
    assert.equal(lightCueState.room.settings.lightCue, 'party');
    const invalidLightCueP = waitForMessage(hostWs, (m) => m.type === 'ERROR' && /light cue/i.test(m.message));
    hostWs.send(JSON.stringify({ type: 'SET_LIGHT_CUE', cue: 'laser-grid' }));
    await invalidLightCueP;

    const lyricRoundP = waitForMessage(hostWs, (m) => m.type === 'LYRIC_CHALLENGE_STARTED');
    hostWs.send(JSON.stringify({ type: 'START_LYRIC_CHALLENGE', songId: 'despacito', durationSec: 20 }));
    const lyricRound = await lyricRoundP;
    assert.equal(lyricRound.challenge.choices.length, 4);
    assert.equal(Object.prototype.hasOwnProperty.call(lyricRound.challenge, 'answerIndex'), false);
    const answerIndex = inst.state.rooms.get('GOLD').lyricChallenge.answerIndex;
    const lyricResultP = waitForMessage(guestWs, (m) => m.type === 'LYRIC_CHALLENGE_RESULT');
    guestWs.send(JSON.stringify({
      type: 'SUBMIT_LYRIC_ANSWER',
      roundId: lyricRound.challenge.roundId,
      choiceIndex: answerIndex
    }));
    const lyricResult = await lyricResultP;
    assert.equal(lyricResult.correct, true);
    const lyricEndP = waitForMessage(hostWs, (m) => m.type === 'LYRIC_CHALLENGE_ENDED');
    hostWs.send(JSON.stringify({ type: 'END_LYRIC_CHALLENGE' }));
    const lyricEnd = await lyricEndP;
    assert.ok(lyricEnd.correctChoice);

    const triviaRoundP = waitForMessage(hostWs, (m) => m.type === 'TRIVIA_STARTED');
    hostWs.send(JSON.stringify({ type: 'START_TRIVIA_ROUND', questionIndex: 0, durationSec: 20 }));
    const triviaRound = await triviaRoundP;
    assert.equal(triviaRound.challenge.choices.length, 4);
    assert.equal(Object.prototype.hasOwnProperty.call(triviaRound.challenge, 'answerIndex'), false);
    const triviaAnswerIndex = inst.state.rooms.get('GOLD').triviaChallenge.answerIndex;
    const triviaResultP = waitForMessage(guestWs, (m) => m.type === 'TRIVIA_RESULT');
    guestWs.send(JSON.stringify({
      type: 'SUBMIT_TRIVIA_ANSWER',
      roundId: triviaRound.challenge.roundId,
      choiceIndex: triviaAnswerIndex
    }));
    assert.equal((await triviaResultP).correct, true);
    const duplicateTriviaP = waitForMessage(guestWs, (m) => m.type === 'ERROR' && /already answered/i.test(m.message));
    guestWs.send(JSON.stringify({
      type: 'SUBMIT_TRIVIA_ANSWER',
      roundId: triviaRound.challenge.roundId,
      choiceIndex: triviaAnswerIndex
    }));
    await duplicateTriviaP;
    const triviaEndP = waitForMessage(hostWs, (m) => m.type === 'TRIVIA_ENDED');
    hostWs.send(JSON.stringify({ type: 'END_TRIVIA_ROUND' }));
    assert.ok((await triviaEndP).correctChoice);

    const expiredTriviaStartP = waitForMessage(hostWs, (m) => m.type === 'TRIVIA_STARTED');
    hostWs.send(JSON.stringify({ type: 'START_TRIVIA_ROUND', questionIndex: 1, durationSec: 10 }));
    const expiredTriviaRound = await expiredTriviaStartP;
    inst.state.rooms.get('GOLD').triviaChallenge.endsAt = Date.now() - 1;
    const expiredTriviaP = waitForMessage(guestWs, (m) => m.type === 'ERROR' && /round has ended/i.test(m.message));
    guestWs.send(JSON.stringify({
      type: 'SUBMIT_TRIVIA_ANSWER',
      roundId: expiredTriviaRound.challenge.roundId,
      choiceIndex: 0
    }));
    await expiredTriviaP;
    const expiredTriviaEndP = waitForMessage(hostWs, (m) => m.type === 'TRIVIA_ENDED');
    hostWs.send(JSON.stringify({ type: 'END_TRIVIA_ROUND' }));
    await expiredTriviaEndP;

    const musicTriviaStartP = waitForMessage(hostWs, (m) => m.type === 'TRIVIA_STARTED');
    hostWs.send(JSON.stringify({ type: 'START_TRIVIA_ROUND', category: 'music', questionIndex: 0, durationSec: 20 }));
    const musicTriviaRound = await musicTriviaStartP;
    assert.equal(musicTriviaRound.challenge.category, 'music');
    assert.equal(musicTriviaRound.challenge.roundId.startsWith('music_trivia_'), true);
    assert.equal(Object.prototype.hasOwnProperty.call(musicTriviaRound.challenge, 'answerIndex'), false);
    const musicTriviaAnswerIndex = inst.state.rooms.get('GOLD').triviaChallenge.answerIndex;
    const musicTriviaResultP = waitForMessage(guestWs, (m) => m.type === 'TRIVIA_RESULT');
    guestWs.send(JSON.stringify({
      type: 'SUBMIT_TRIVIA_ANSWER',
      roundId: musicTriviaRound.challenge.roundId,
      choiceIndex: musicTriviaAnswerIndex
    }));
    assert.equal((await musicTriviaResultP).correct, true);
    const musicTriviaEndP = waitForMessage(hostWs, (m) => m.type === 'TRIVIA_ENDED');
    hostWs.send(JSON.stringify({ type: 'END_TRIVIA_ROUND' }));
    assert.ok((await musicTriviaEndP).correctChoice);

    // 6. Mad Libs + Hot Potato + Blind Audition + Wrap-Up
    const madlibP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.madLibs.length === 1);
    guestWs.send(JSON.stringify({ type: 'ADD_MADLIB', target: 'noche', replacement: 'fiesta' }));
    await madlibP;

    const hotP = waitForMessage(guestWs, (m) => m.type === 'HOT_POTATO_ASSIGN');
    hostWs.send(JSON.stringify({ type: 'SPIN_HOT_POTATO' }));
    const hotMsg = await hotP;
    assert.equal(hotMsg.guestId, 'g_alice');

    const wrapP = waitForMessage(hostWs, (m) => m.type === 'SONG_WRAPUP');
    hostWs.send(JSON.stringify({ type: 'SONG_WRAPUP', score: 94, hype: 95, pitchAccuracy: 91, heatmap: [91, null] }));
    const wrapMsg = await wrapP;
    assert.equal(wrapMsg.wrapup.autoEncore, true);
    assert.equal(wrapMsg.wrapup.score, 94);
    assert.equal(wrapMsg.wrapup.dedication, 'Go Alice!');

    const favoriteP = waitForMessage(hostWs, (m) => m.type === 'FAVORITE_MOMENT' && m.queueId === wrapMsg.wrapup.queueId);
    hostWs.send(JSON.stringify({ type: 'MARK_FAVORITE', queueId: wrapMsg.wrapup.queueId, favorite: true }));
    const favoriteMsg = await favoriteP;
    assert.equal(favoriteMsg.favorite, true);
    const guestFavoriteErrorP = waitForMessage(guestWs, (m) => m.type === 'ERROR' && /Only the host stage can perform this action/i.test(m.message));
    guestWs.send(JSON.stringify({ type: 'MARK_FAVORITE', queueId: wrapMsg.wrapup.queueId, favorite: false }));
    await guestFavoriteErrorP;

    // 7. /api/recap/GOLD and /api/battle
    const recapRes = await fetch(`${baseUrl}/api/recap/GOLD`);
    const recap = await recapRes.json();
    assert.equal(recap.code, 'GOLD');
    assert.equal(recap.totalSongs, 1);
    assert.ok(recap.superlatives.length >= 1);
    assert.deepEqual(recap.history[0].heatmap, [91, null]);
    assert.equal(recap.history[0].favoriteMoment, true);
    assert.equal(recap.history[0].dedication, 'Go Alice!');

    const battleRes = await fetch(`${baseUrl}/api/battle`);
    const battle = await battleRes.json();
    assert.equal(battle.leaderboard[0].roomCode, 'GOLD');
    assert.equal(battle.leaderboard[0].totalScore, 94);

    // 8. Verify persistence files written
    assert.ok(fs.existsSync(path.join(tmpDir, 'rooms.json')));
    assert.ok(fs.existsSync(path.join(tmpDir, 'profiles.json')));

    hostWs.close();
    guestWs.close();
  } finally {
    await inst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('optional light cue webhook stays private and does not block local cue state', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-light-webhook-test-'));
  const received = [];
  let failDelivery = false;
  const webhookServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      received.push({ headers: req.headers, body: Buffer.concat(chunks).toString('utf8') });
      res.writeHead(failDelivery ? 503 : 204);
      res.end();
    });
  });
  let inst;
  let hostWs;
  try {
    await new Promise((resolve) => webhookServer.listen(0, '127.0.0.1', resolve));
    const webhookPort = webhookServer.address().port;
    assert.throws(
      () => createServerInstance({ dataDir: tmpDir, lightCueWebhookUrl: 'http://user:pass@127.0.0.1/cue' }),
      /without credentials/
    );
    inst = createServerInstance({
      dataDir: tmpDir,
      lightCueWebhookUrl: `http://127.0.0.1:${webhookPort}/cue`,
      lightCueWebhookToken: 'test-light-token'
    });
    await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
    const port = inst.server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const capabilities = await (await fetch(`${baseUrl}/api/capabilities`)).json();
    assert.equal(capabilities.capabilities.smartHomeLightWebhookConfigured, true);
    assert.doesNotMatch(JSON.stringify(capabilities), /test-light-token/);
    assert.doesNotMatch(JSON.stringify(capabilities), /127\.0\.0\.1:\d+\/cue/);

    hostWs = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise((resolve) => hostWs.once('open', resolve));
    const roomP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE' && message.room.code === 'LITE');
    hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'LITE' }));
    await roomP;
    const deliveryP = waitForMessage(hostWs, (message) => message.type === 'LIGHT_CUE_DELIVERY');
    const cueStateP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE' && message.room.settings.lightCue === 'cozy');
    hostWs.send(JSON.stringify({ type: 'SET_LIGHT_CUE', cue: 'cozy' }));
    const cueState = await cueStateP;
    const delivery = await deliveryP;
    assert.equal(cueState.room.settings.lightCue, 'cozy');
    assert.equal(delivery.configured, true);
    assert.equal(delivery.delivered, true);
    assert.equal(received.length, 1);
    assert.equal(received[0].headers.authorization, 'Bearer test-light-token');
    const payload = JSON.parse(received[0].body);
    assert.deepEqual(payload.source, 'sundayroom');
    assert.equal(payload.cue, 'cozy');
    assert.equal(typeof payload.sentAt, 'string');
    assert.doesNotMatch(received[0].body, /test-light-token/);
    failDelivery = true;
    const failedCueStateP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE' && message.room.settings.lightCue === 'warm');
    const failedDeliveryP = waitForMessage(hostWs, (message) => message.type === 'LIGHT_CUE_DELIVERY' && message.delivered === false);
    hostWs.send(JSON.stringify({ type: 'SET_LIGHT_CUE', cue: 'warm' }));
    await failedCueStateP;
    await failedDeliveryP;
    assert.equal(received.length, 2);
  } finally {
    hostWs?.close();
    if (inst) await inst.close();
    await new Promise((resolve) => webhookServer.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ROOM_STATE strips legacy media paths during broadcasts and stage reconnects', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-room-boundary-test-'));
  const inst = createServerInstance({ dataDir: tmpDir });
  const sockets = [];
  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();
  const wsUrl = `ws://127.0.0.1:${port}`;

  try {
    const hostWs = new WebSocket(wsUrl);
    sockets.push(hostWs);
    await new Promise((resolve) => hostWs.once('open', resolve));
    const createdP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE');
    hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'SAFE' }));
    await createdP;

    const legacyTrack = {
      id: 'lib_legacy',
      title: 'Legacy Track',
      artist: 'Legacy Artist',
      mediaType: 'audio',
      mediaUrl: '/media/lib_legacy',
      lines: [{ time: 1, text: 'Legacy lyric' }],
      queueId: 'q_legacy',
      guestId: 'g_legacy',
      singerName: 'Legacy Singer',
      fullPath: 'C:\\private\\songs\\legacy.wav',
      zipPath: 'C:\\private\\songs\\legacy.zip',
      cdgPath: 'C:\\private\\songs\\legacy.cdg',
      zipAudioEntry: 'legacy.mp3',
      zipCdgEntry: 'legacy.cdg'
    };
    const room = inst.state.rooms.get('SAFE');
    room.queue = [{ ...legacyTrack }];
    room.pendingQueue = [{ ...legacyTrack, queueId: 'q_pending' }];
    room.nowPlaying = { ...legacyTrack };
    room.history = [{ ...legacyTrack, completedAt: new Date().toISOString() }];
    room.lastWrapup = { ...legacyTrack, completedAt: new Date().toISOString() };

    const broadcastP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE' && message.room.vibe === 'neon-sunset');
    hostWs.send(JSON.stringify({ type: 'SET_VIBE', vibe: 'neon-sunset' }));
    const broadcastState = await broadcastP;

    const stageWs = new WebSocket(wsUrl);
    sockets.push(stageWs);
    await new Promise((resolve) => stageWs.once('open', resolve));
    const stageStateP = waitForMessage(stageWs, (message) => message.type === 'ROOM_STATE');
    stageWs.send(JSON.stringify({ type: 'STAGE_JOIN', code: 'SAFE' }));
    const stageState = await stageStateP;

    for (const stateMessage of [broadcastState, stageState]) {
      const entries = [
        ...stateMessage.room.queue,
        ...stateMessage.room.pendingQueue,
        stateMessage.room.nowPlaying,
        ...stateMessage.room.history,
        stateMessage.room.lastWrapup
      ].filter(Boolean);
      for (const entry of entries) {
        for (const field of ['fullPath', 'zipPath', 'cdgPath', 'zipAudioEntry', 'zipCdgEntry']) {
          assert.equal(Object.prototype.hasOwnProperty.call(entry, field), false, `${field} leaked`);
        }
      }
    }

    const recap = await fetch(`http://127.0.0.1:${port}/api/recap/SAFE`).then((response) => response.json());
    for (const entry of [...recap.history, ...recap.guestStats]) {
      assert.equal(Object.prototype.hasOwnProperty.call(entry, 'fullPath'), false);
      assert.equal(Object.prototype.hasOwnProperty.call(entry, 'zipPath'), false);
    }
  } finally {
    for (const socket of sockets) socket.close();
    await inst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Persistence recovers a room from the previous valid backup', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-recovery-test-'));
  const inst = createServerInstance({ dataDir: tmpDir });
  const sockets = [];
  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();
  const wsUrl = `ws://127.0.0.1:${port}`;

  try {
    const hostWs = new WebSocket(wsUrl);
    const guestWs = new WebSocket(wsUrl);
    sockets.push(hostWs, guestWs);
    await Promise.all([
      new Promise((resolve) => hostWs.once('open', resolve)),
      new Promise((resolve) => guestWs.once('open', resolve))
    ]);

    const hostStateP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE');
    hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'RECV' }));
    await hostStateP;
    const encoreStateP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE' && message.room.settings?.encore?.enabled === true);
    hostWs.send(JSON.stringify({ type: 'SET_ENCORE_SETTINGS', enabled: true, difficulty: 'Expert', tapMode: false }));
    await encoreStateP;

    const guestStateP = waitForMessage(guestWs, (message) => message.type === 'ROOM_STATE');
    guestWs.send(JSON.stringify({ type: 'GUEST_JOIN', code: 'RECV', guestId: 'g_recovery', name: 'Recovery' }));
    await guestStateP;
  } finally {
    for (const socket of sockets) socket.close();
    await inst.close();
  }

  try {
    const roomsPath = path.join(tmpDir, 'rooms.json');
    const persisted = JSON.parse(fs.readFileSync(roomsPath, 'utf8'));
    assert.equal(persisted.version, 1);
    assert.ok(persisted.data.RECV);
    assert.ok(fs.existsSync(`${roomsPath}.bak`));
    fs.writeFileSync(roomsPath, '{"truncated":', 'utf8');

    const recovered = createServerInstance({ dataDir: tmpDir });
    try {
      assert.ok(recovered.state.rooms.has('RECV'));
      assert.equal(recovered.state.rooms.get('RECV').code, 'RECV');
      assert.deepEqual(recovered.state.rooms.get('RECV').settings.encore, { enabled: true, difficulty: 'Expert', tapMode: false });
    } finally {
      await recovered.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Favorite moments survive a host restart and remain in the local recap', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-favorite-restart-test-'));
  const first = createServerInstance({ dataDir: tmpDir });
  let hostWs;
  try {
    await new Promise((resolve) => first.server.listen(0, '127.0.0.1', resolve));
    const { port } = first.server.address();
    hostWs = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise((resolve) => hostWs.once('open', resolve));

    const createdP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE' && message.room.code === 'FAVR');
    hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'FAVR' }));
    await createdP;

    const queuedP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE' && message.room.nowPlaying?.id === 'despacito');
    hostWs.send(JSON.stringify({ type: 'QUEUE_SONG', songId: 'despacito', singerName: 'Restart Singer' }));
    await queuedP;

    const wrapP = waitForMessage(hostWs, (message) => message.type === 'SONG_WRAPUP');
    hostWs.send(JSON.stringify({ type: 'SONG_WRAPUP', hype: 88 }));
    const wrap = await wrapP;
    const favoriteP = waitForMessage(hostWs, (message) => message.type === 'FAVORITE_MOMENT');
    hostWs.send(JSON.stringify({ type: 'MARK_FAVORITE', queueId: wrap.wrapup.queueId, favorite: true }));
    await favoriteP;
  } finally {
    hostWs?.close();
    await first.close();
  }

  const recovered = createServerInstance({ dataDir: tmpDir });
  try {
    assert.equal(recovered.state.rooms.get('FAVR').history[0].favoriteMoment, true);
    await new Promise((resolve) => recovered.server.listen(0, '127.0.0.1', resolve));
    const { port } = recovered.server.address();
    const recap = await fetch(`http://127.0.0.1:${port}/api/recap/FAVR`).then((response) => response.json());
    assert.equal(recap.history[0].favoriteMoment, true);
  } finally {
    await recovered.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Host-only recap reset clears room history without stopping the active room', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-recap-reset-test-'));
  const inst = createServerInstance({ dataDir: tmpDir });
  let hostWs;
  try {
    await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
    const { port } = inst.server.address();
    const baseUrl = `http://127.0.0.1:${port}`;
    hostWs = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise((resolve) => hostWs.once('open', resolve));

    const sessionP = waitForMessage(hostWs, (message) => message.type === 'SESSION' && message.role === 'host');
    const createdP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE' && message.room.code === 'RSET');
    hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'RSET' }));
    const session = await sessionP;
    await createdP;

    const queuedP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE' && message.room.nowPlaying?.id === 'despacito');
    hostWs.send(JSON.stringify({ type: 'QUEUE_SONG', songId: 'despacito', singerName: 'Reset Singer', dedication: 'Clear after tonight' }));
    await queuedP;
    const wrapP = waitForMessage(hostWs, (message) => message.type === 'SONG_WRAPUP');
    hostWs.send(JSON.stringify({ type: 'SONG_WRAPUP', hype: 91 }));
    await wrapP;

    const before = await fetch(`${baseUrl}/api/recap/RSET`).then((response) => response.json());
    assert.equal(before.totalSongs, 1);
    assert.equal(before.canReset, false);

    const denied = await fetch(`${baseUrl}/api/recap/RSET/reset`, { method: 'POST' });
    assert.equal(denied.status, 401);

    const resetResponse = await fetch(`${baseUrl}/api/recap/RSET/reset`, {
      method: 'POST',
      headers: { 'X-SundayRoom-Session': session.token }
    });
    assert.equal(resetResponse.status, 200);
    assert.deepEqual(await resetResponse.json(), { code: 'RSET', reset: true });

    const after = await fetch(`${baseUrl}/api/recap/RSET`, {
      headers: { 'X-SundayRoom-Session': session.token }
    }).then((response) => response.json());
    assert.equal(after.canReset, true);
    assert.equal(after.totalSongs, 0);
    assert.deepEqual(after.history, []);
    assert.deepEqual(after.superlatives, []);
    assert.equal(inst.state.rooms.get('RSET').nowPlaying.title, 'Despacito');
  } finally {
    hostWs?.close();
    await inst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('mDNS packet builder encodes karaoke.local Type-A response accurately', () => {
  const { buildMdnsAResponse, parseDnsQuestionName } = require('../lib/mdns');
  const pkt = buildMdnsAResponse('karaoke.local', '192.168.1.234');
  assert.equal(pkt.readUInt16BE(2), 0x8400); // Authoritative response
  assert.equal(pkt.readUInt16BE(6), 1);      // 1 answer
  const parsed = parseDnsQuestionName(pkt, 12);
  assert.equal(parsed.name, 'karaoke.local');
  // Last 4 bytes must equal IPv4 octets
  assert.deepEqual(Array.from(pkt.subarray(pkt.length - 4)), [192, 168, 1, 234]);
});

test('lyrics-utils safely escapes HTML and highlights Mad Libs swaps', () => {
  const lyrics = require('../public/js/lyrics-utils');
  assert.equal(lyrics.formatTime(65), '01:05');
  const html = lyrics.applyMadLibsHtml('Sing in the <script> night', [{ target: 'night', replacement: 'taco' }]);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('<span class="madlib-swap">taco</span>'));
  assert.equal(lyrics.findActiveLyricIndex([{ time: 2 }, { time: 8 }, { time: 15 }], 9), 1);
  const summary = lyrics.summarizeLrc('[ti:Test Song]\n[ar:Test Artist]\n[00:01.00]<00:01.00>Hello world\n[00:04]Second line');
  assert.equal(summary.title, 'Test Song');
  assert.equal(summary.artist, 'Test Artist');
  assert.equal(summary.timedLines, 2);
  assert.equal(summary.enhancedWords, true);
  assert.equal(lyrics.summarizeLrc('plain lyrics').timedLines, 0);
});

test('Sing Stage mounts the shared CD+G renderer and playback clock', () => {
  const singHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'sing.html'), 'utf8');
  const singCss = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'sing.css'), 'utf8');
  const singJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'sing.js'), 'utf8');
  const audioEngineJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'audio-engine.js'), 'utf8');
  const hostHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'host.html'), 'utf8');
  const guestHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'guest.html'), 'utf8');
  const hostJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'host.js'), 'utf8');
  const guestJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'guest.js'), 'utf8');
  const librarySource = fs.readFileSync(path.join(__dirname, '..', 'lib', 'library.js'), 'utf8');
  const downloaderJs = fs.readFileSync(path.join(__dirname, '..', 'lib', 'downloader.js'), 'utf8');
  const protocolDts = fs.readFileSync(path.join(__dirname, '..', 'types', 'protocol.d.ts'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const recapHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'recap.html'), 'utf8');
  const dockerfile = fs.readFileSync(path.join(__dirname, '..', 'Dockerfile'), 'utf8');
  const composeYaml = fs.readFileSync(path.join(__dirname, '..', 'docker-compose.yml'), 'utf8');
  const serverSource = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const firewallScript = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'allow-sundayroom-firewall.ps1'), 'utf8');
  const androidLaunchScript = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'launch-sundayroom-androidtv.ps1'), 'utf8');
  const androidPhoneLaunchScript = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'launch-sundayroom-android.ps1'), 'utf8');
  const androidInstallScript = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'install-sundayroom-androidtv.ps1'), 'utf8');
  const androidAcceptance = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'check-android-acceptance.ps1'), 'utf8');
  const androidTvAcceptance = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'check-androidtv-acceptance.ps1'), 'utf8');
  const androidBuild = fs.readFileSync(path.join(__dirname, '..', 'androidtv', 'app', 'build.gradle.kts'), 'utf8');
  const androidManifest = fs.readFileSync(path.join(__dirname, '..', 'androidtv', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  const androidClient = fs.readFileSync(path.join(__dirname, '..', 'androidtv', 'app', 'src', 'main', 'java', 'com', 'buddyhug', 'sundayroomsing', 'tv', 'RoomStageClient.java'), 'utf8');
  const androidPhoneClient = fs.readFileSync(path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'java', 'com', 'buddyhug', 'sundayroomsing', 'android', 'RoomClient.java'), 'utf8');
  assert.match(singHtml, /\/js\/cdg-player\.js/);
  assert.match(singHtml, /\/js\/audio-engine\.js/);
  assert.match(singHtml, /\/js\/vocal-range\.js/);
  assert.match(singJs, /id="stageCdg"/);
  assert.match(singJs, /stageCdgPlayer\.renderToTime\(position\)/);
  assert.match(singJs, /engine\.loadMediaElement\(audio, mediaUrl\)/);
  assert.match(singJs, /id = 'soundcheckPanel'/);
  assert.match(singJs, /api\/capabilities/);
  assert.match(singJs, /Server capability contract unavailable/);
  assert.match(protocolDts, /export interface CapabilitiesResponse/);
  assert.match(protocolDts, /export type LightCue = 'off' \| 'warm' \| 'party' \| 'spotlight' \| 'cozy'/);
  assert.match(protocolDts, /type: 'SET_LIGHT_CUE'; cue: LightCue/);
  assert.match(protocolDts, /category\?: TriviaCategory/);
  assert.match(protocolDts, /smartHomeLightWebhookConfigured: boolean/);
  assert.match(singJs, /samplePitch\(\)/);
  assert.match(singJs, /data-soundcheck-mic1/);
  assert.match(singJs, /data-soundcheck-mic2/);
  assert.match(singJs, /sampleMic2\(\)/);
  assert.match(hostHtml, /id="btn-ytdlp-cancel"/);
  assert.match(hostHtml, /id="btn-toggle-cozy"/);
  assert.match(hostHtml, /id="preflight-list"/);
  assert.match(hostHtml, /id="btn-start-christmas"/);
  assert.match(hostHtml, /id="btn-toggle-advanced"/);
  assert.match(hostHtml, /data-advanced-control/);
  assert.match(hostHtml, /id="btn-end-keepsake"/);
  assert.match(hostJs, /keepsakeLink/);
  assert.match(hostHtml, /id="gift-secret-queue"/);
  assert.match(hostHtml, /id="btn-reveal-gift-queue"/);
  assert.match(hostHtml, /id="btn-preview-gift"/);
  assert.match(hostHtml, /id="gift-preview"/);
  assert.match(hostHtml, /id="gift-honoree-avatar"/);
  assert.match(hostJs, /Nothing is revealed by preview/);
  assert.match(hostJs, /ADD_GIFT_SONG/);
  assert.match(hostJs, /REVEAL_GIFT_QUEUE/);
  assert.match(hostJs, /Christmas Night started/);
  assert.match(hostJs, /advancedControlsKey/);
  assert.match(hostJs, /setAdvancedControls/);
  assert.match(hostJs, /updatePreflightChecklist/);
  assert.match(hostHtml, /data-vibe="christmas"/);
  assert.match(hostJs, /method: 'DELETE'/);
  assert.match(hostJs, /job\.status === 'cancelled'/);
  assert.match(hostHtml, /id="btn-youtube-search"/);
  assert.match(hostHtml, /Guest imports require host approval/);
  assert.match(hostJs, /api\/downloader\/search\?q=/);
  assert.match(hostHtml, /id="btn-queue-lrc-import"/);
  assert.match(hostHtml, /Choose an authorized \.lrc file to review/);
  assert.match(hostJs, /summarizeLrc/);
  assert.match(hostJs, /durationSourceLabel/);
  assert.match(singJs, /Duration estimated until playback metadata loads/);
  assert.match(librarySource, /probeWavDuration/);
  assert.match(librarySource, /durationSource/);
  assert.match(hostJs, /Nothing is queued yet/);
  assert.match(hostHtml, /Queue Reviewed Lyrics/);
  assert.match(guestJs, /btn-guest-youtube-search/);
  assert.match(guestJs, /waiting for host approval/);
  assert.match(serverSource, /requiresHostApproval/);
  assert.match(serverSource, /room\.settings\.approvalRequired \|\| entry\.requiresHostApproval/);
  assert.match(downloaderJs, /normalizeDownloadRequest/);
  assert.match(downloaderJs, /Direct downloads must use an approved public media host/);
  assert.match(guestJs, /Fair rotation/);
  assert.match(guestJs, /blockedByCozy/);
  assert.match(guestJs, /Christmas Cozy mode keeps the room supportive/);
  assert.match(guestJs, /data-cozy-competitive/);
  assert.match(guestHtml, /id="cozy-mode-banner"/);
  assert.match(guestHtml, /data-cozy-competitive/);
  assert.match(serverSource, /TOGGLE_COZY_MODE/);
  assert.match(serverSource, /Blind Audition is disabled in Cozy mode/);
  assert.match(serverSource, /Battle voting is disabled in Cozy mode/);
  assert.match(serverSource, /unscored-cozy/);
  assert.match(serverSource, /privateGiftState/);
  assert.match(serverSource, /REVEAL_GIFT/);
  assert.match(serverSource, /ADD_GIFT_SONG/);
  assert.match(serverSource, /secretQueue/);
  assert.match(singJs, /data-action="toggle-cozy"/);
  assert.match(singJs, /guest-cozy/);
  assert.match(singJs, /data-action="dismiss-wrapup"/);
  assert.match(singJs, /stage-dedication/);
  assert.match(singJs, /data-next-lyric/);
  assert.match(singJs, /Next: \$\{nextLyricText\}/);
  assert.match(singCss, /\.stage-dedication/);
  assert.match(singCss, /\.stage-next-line/);
  assert.match(singJs, /Crowd hype \/ unscored/);
  assert.match(singJs, /type: 'SONG_WRAPUP'/);
  assert.match(singJs, /Optional party tools &amp; device diagnostics/);
  assert.match(singJs, /Advanced timing &amp; output/);
  assert.match(singJs, /Host-approved imports/);
  assert.match(serverSource, /Enable Gift Mode before planning a private setlist/);
  assert.match(serverSource, /Set up Gift Mode before revealing its setlist/);
  assert.match(serverSource, /honoreeName: room\?\.gift\?\.revealed/);
  assert.match(serverSource, /honoreeAvatar: room\?\.gift\?\.revealed/);
  assert.match(serverSource, /normalizeGiftAvatar/);
  assert.match(serverSource, /normalizeGiftCountdown/);
  assert.match(singJs, /Christmas Gift Night/);
  assert.match(singJs, /giftCountdownTimer/);
  assert.match(singJs, /Opening in/);
  assert.match(singHtml, /id="connection-recovery-snapshot"/);
  assert.match(hostHtml, /id="gift-countdown"/);
  assert.match(hostHtml, /id="gift-song-mode"/);
  assert.match(hostHtml, /id="gift-song-partner"/);
  assert.match(hostHtml, /id="gift-song-dedication"/);
  assert.match(hostJs, /countdownSec: Number/);
  assert.match(hostJs, /mode, partnerName/);
  assert.match(hostJs, /partnerName, dedication/);
  assert.match(guestJs, /gift-welcome-countdown/);
  assert.match(protocolDts, /countdownSec\?: 0 \| 5 \| 10 \| 15/);
  assert.match(protocolDts, /ADD_GIFT_SONG.*partnerName/);
  assert.match(serverSource, /partnerName: mode === 'duet'/);
  assert.match(serverSource, /dedication: sanitizeText\(msg\.dedication/);
  assert.match(singJs, /data-gift-field="honoreeAvatar"/);
  assert.match(singJs, /partyTriviaMarkup/);
  assert.match(singJs, /data-action="start-trivia"/);
  assert.match(singJs, /data-action="trivia-answer"/);
  assert.match(singJs, /TRIVIA_RESULT/);
  assert.match(singJs, /duetFitForSong/);
  assert.match(singJs, /guest-duet-partner-picker/);
  assert.match(singJs, /Invite a singer currently in the room/);
  assert.match(guestHtml, /id="queue-partner-picker"/);
  assert.match(guestJs, /queue-partner-picker/);
  assert.match(singJs, /set-light-cue/);
  assert.match(singJs, /data-light-cue-status/);
  assert.match(singJs, /Local light bridge unavailable; the visual cue remains active/);
  assert.match(serverSource, /VALID_LIGHT_CUES/);
  assert.match(singJs, /duetFitForSong/);
  assert.match(singJs, /set-light-cue/);
  assert.match(serverSource, /VALID_LIGHT_CUES/);
  assert.match(singHtml, /vocal-range\.js/);
  assert.match(singJs, /lyricChallengeMarkup/);
  assert.match(singJs, /data-action="start-lyric"/);
  assert.match(singJs, /data-action="lyric-answer"/);
  assert.match(singJs, /LYRIC_CHALLENGE_RESULT/);
  assert.match(singJs, /sharedGiftPreflightMarkup/);
  assert.match(singJs, /data-preflight-status/);
  assert.match(singJs, /Finish preflight first/);
  assert.match(singJs, /Advanced local media import/);
  assert.match(singJs, /Advanced soundcheck & device diagnostics/);
  assert.match(singHtml, /id="connection-recovery"/);
  assert.match(singHtml, /id="btn-retry-connection"/);
  assert.match(singHtml, /id="connection-recovery-snapshot"/);
  assert.match(singHtml, /Karaoke Server is offline/);
  assert.match(guestHtml, /id="guest-connection-recovery"/);
  assert.match(guestHtml, /id="btn-guest-retry-connection"/);
  assert.match(guestJs, /function scheduleReconnect/);
  assert.match(guestJs, /const maxReconnectAttempts = 5/);
  assert.match(guestJs, /Saved snapshot/);
  assert.match(guestJs, /Karaoke Server is offline or unreachable/);
  assert.match(singJs, /recoveryPanel/);
  assert.match(singJs, /updateRecoverySnapshot/);
  assert.match(singJs, /Saved snapshot/);
  assert.match(singJs, /hostGiftMarkup/);
  assert.match(singJs, /REVEAL_GIFT_QUEUE/);
  assert.match(singJs, /Private preview for/);
  assert.match(singJs, /gift-start/);
  assert.match(singJs, /Christmas Night started/);
  assert.match(singJs, /youtubeSearchMarkup/);
  assert.match(singJs, /downloadModernYouTube/);
  assert.match(singJs, /Downloaded and queued locally/);
  assert.match(singJs, /downloader\/\$\{encodeURIComponent\(data.jobId\)\}/);
  assert.match(singJs, /Downloading locally/);
  assert.match(singJs, /queueFairnessMarkup/);
  assert.match(singJs, /Fair rotation/);
  assert.match(indexHtml, /id="btn-health-retry"/);
  assert.match(indexHtml, /Start node server\.js on the host computer/);
  assert.match(recapHtml, /id="gift-keepsake"/);
  assert.match(recapHtml, /id="gift-keepsake-avatar"/);
  assert.match(recapHtml, /id="btn-export-keepsake"/);
  assert.match(recapHtml, /Gift keepsake exported locally/);
  assert.match(serverSource, /honoreeName: room\.gift\?\.revealed/);
  assert.match(singJs, /devicechange/);
  assert.match(singJs, /let deviceIssue = false/);
  assert.match(singJs, /const deviceIssueMessages = \[\]/);
  assert.match(singJs, /deviceIssueMessages\.join\(' '\)/);
  assert.match(singJs, /else if \(!state\.soundcheck\.active\)/);
  assert.match(singJs, /A selected microphone was disconnected/);
  assert.match(singJs, /The selected output was disconnected/);
  assert.match(singJs, /data-action="measure-latency"/);
  assert.match(singJs, /data-soundcheck-range/);
  assert.match(singJs, /reset-soundcheck-range/);
  assert.match(singJs, /recordHostSoundcheckRange/);
  assert.match(singJs, /baseLatency/);
  assert.match(singJs, /outputLatency/);
  assert.match(androidLaunchScript, /\$launchArguments = @\('-s', \$Serial, 'shell', 'am', 'start', '-n', 'com\.buddyhug\.sundayroomsing\.tv\/.MainActivity'\)/);
  assert.doesNotMatch(androidLaunchScript, /am start @extras -n/);
  assert.match(singJs, /excludes mic hardware, HDMI, Bluetooth, and Sonos buffering/);
  assert.match(singJs, /audio\.playbackRate = state\.stageTempo/);
  assert.match(singJs, /engine\.loadMediaElement\(audio, mediaUrl\)/);
  assert.match(singJs, /compatible local audio and synchronized stems/);
  assert.match(audioEngineJs, /createScriptProcessor/);
  assert.match(audioEngineJs, /_rebuildPitchShiftRouting/);
  assert.match(singJs, /Observed vocal range/);
  assert.match(singJs, /vocalRangeStorageKey/);
  assert.match(singJs, /recordSample\(state\.vocalRange/);
  assert.match(singJs, /No audio is stored or uploaded/);
  assert.match(protocolDts, /vocalRange: VocalRangeSnapshot \| null/);
  assert.match(singJs, /const isHostStage = state\.mode === 'host'/);
  assert.match(singJs, /Audio and media stay on the Host Stage/);
  assert.match(singJs, /if \(state\.mode !== 'host'\) return;/);
  assert.match(singJs, /action === 'toggle-stage' && state\.mode === 'host'/);
  assert.match(audioEngineJs, /mic2Analyser/);
  assert.match(audioEngineJs, /sampleMic2\(\)/);
  assert.match(audioEngineJs, /_syncStemClocks/);
  assert.match(audioEngineJs, /stemSyncToleranceSec/);
  assert.match(audioEngineJs, /Promise\.all\(\[this\.instrumentalStemEl\.play\(\)/);
  assert.match(hostHtml, /btn-cancel-stems/);
  assert.match(hostHtml, /Tempo &amp; Key \/ Built-In Test Beat/);
  assert.match(hostHtml, /Compatible imported audio and synchronized stems use browser pitch shifting/);
  assert.match(hostHtml, /Unscored by design: this build records crowd hype without inventing pitch or vocal-match results\./);
  assert.match(hostHtml, /Speaker \/ HDMI output tested/);
  assert.match(hostHtml, /Gift Mode saved and previewed privately/);
  assert.match(hostHtml, /btn-favorite-moment/);
  assert.match(hostHtml, /wrapup-dedication-card/);
  assert.match(hostJs, /outputPreflightTested === true/);
  assert.match(hostJs, /function getPreflightChecks\(\)/);
  assert.match(hostJs, /Finish preflight first/);
  assert.match(hostJs, /giftState\.enabled === true && giftState\.revealed === false && giftPreviewed/);
  assert.match(hostJs, /if \(beat >= total\)/);
  assert.match(hostJs, /renderGiftQueue\(\);\s*updatePreflightChecklist\(\);/);
  assert.match(hostHtml, /id="wrapup-vocal-score"/);
  assert.match(hostJs, /wrapup\.measuredVocalScore/);
  assert.match(hostJs, /MARK_FAVORITE/);
  assert.match(hostJs, /wrapup\.dedication/);
  assert.match(serverSource, /favoriteMoment/);
  assert.match(serverSource, /api\/recap\/:code\/reset/);
  assert.match(serverSource, /api\/hall-of-fame/);
  assert.match(recapHtml, /Favorite moment/);
  assert.match(recapHtml, /btn-reset-recap/);
  assert.match(hostHtml, /btn-reset-hall-of-fame/);
  assert.match(hostJs, /resetHallOfFame/);
  assert.match(hostHtml, /btn-start-lyric-challenge/);
  assert.match(hostJs, /START_LYRIC_CHALLENGE/);
  assert.match(guestHtml, /lyric-challenge-panel/);
  assert.match(guestJs, /SUBMIT_LYRIC_ANSWER/);
  assert.match(hostHtml, /btn-start-trivia/);
  assert.match(hostJs, /START_TRIVIA_ROUND/);
  assert.match(guestHtml, /trivia-panel/);
  assert.match(guestJs, /SUBMIT_TRIVIA_ANSWER/);
  assert.match(serverSource, /TRIVIA_BANK/);
  assert.match(serverSource, /MUSIC_TRIVIA_BANK/);
  assert.match(guestHtml, /btn-filter-duets/);
  assert.match(guestHtml, /vocal-range\.js/);
  assert.match(guestJs, /describeDuetFit/);
  assert.match(hostHtml, /15s Highlight · Stage \+ Audio/);
  assert.match(hostHtml, /id="btn-highlight-export"/);
  assert.match(hostHtml, /id="btn-highlight-delete"/);
  assert.match(hostHtml, /id="recording-consent"/);
  assert.match(hostHtml, /id="btn-ghost-export"/);
  assert.match(hostHtml, /id="btn-ghost-delete"/);
  assert.match(hostHtml, /No Ghost Duet take is stored/);
  assert.match(hostHtml, /id="btn-toggle-crowd"/);
  assert.match(hostJs, /TOGGLE_CROWD_EVENTS/);
  assert.match(hostHtml, /Nothing is uploaded automatically/);
  assert.match(hostJs, /audio\.setKey\(e\.target\.value\)/);
  assert.match(hostJs, /Auto-DJ unavailable/);
  assert.match(hostJs, /Sync test unavailable/);
  assert.match(hostJs, /Warm-up unavailable/);
  assert.match(hostJs, /Test beat unavailable/);
  assert.match(hostJs, /Playback unavailable/);
  assert.match(hostJs, /Re-enter the room details to reconnect/);
  assert.match(hostJs, /reconnectEnabled = false/);
  assert.match(hostJs, /karaoke_mic1_device/);
  assert.match(hostJs, /karaoke_mic2_device/);
  assert.match(hostJs, /karaoke_output_device/);
  assert.match(hostJs, /localStorage\.getItem\('karaoke_mic_monitor_enabled'\) === 'true'/);
  assert.match(hostHtml, /id="btn-mic-monitor"[^>]*>Mic monitor: OFF/);
  assert.match(hostJs, /karaoke_auto_dj_enabled/);
  assert.match(singJs, /data-soundcheck-status role="status" aria-live="polite"/);
  assert.match(hostJs, /const payload = \{\s*type: 'SONG_WRAPUP',\s*hype/);
  assert.match(hostJs, /payload\.pitchSamplesTotal = pitchSamplesTotal/);
  assert.match(serverSource, /scoringStatus: room\.settings\.cozyMode \? 'unscored-cozy'/);
  assert.match(serverSource, /allowUnverifiedScoring \? 'legacy-unverified' : \(measuredPitch \? 'measured' : 'unscored'\)/);
  assert.match(hostJs, /pitchSamplesTotal > 10/);
  assert.match(hostJs, /No validated match/);
  assert.match(hostJs, /function drawHighlightFrame/);
  assert.match(hostJs, /recordHighlightClip\(highlightCanvas/);
  assert.match(hostJs, /function updateHighlightRecordingStatus/);
  assert.match(hostJs, /function publishPlaybackState/);
  assert.match(hostJs, /type: 'PLAYBACK_UPDATE'/);
  assert.match(hostJs, /msg\.type === 'PLAYBACK_STATE'/);
  assert.match(hostJs, /function reportPlaybackUnavailable/);
  assert.match(hostJs, /bindMediaError\(backingAudio, 'local audio'\)/);
  assert.match(hostJs, /bindMediaError\(stageVideoEl, 'local video'\)/);
  assert.match(hostJs, /highlight-recording-status/);
  assert.match(hostJs, /function requireRecordingConsent/);
  assert.match(hostJs, /updateGhostRecordingStatus/);
  assert.match(hostJs, /microphone audio is not uploaded/);
  assert.match(audioEngineJs, /downloadGhostLayer/);
  assert.match(audioEngineJs, /clearGhostLayer/);
  assert.match(audioEngineJs, /hasGhostLayer/);
  assert.match(hostJs, /Confirm room recording consent/);
  assert.match(hostJs, /Recording Highlight…/);
  assert.match(audioEngineJs, /getHighlightRecordingCapabilities/);
  assert.match(audioEngineJs, /hasHighlightClip/);
  assert.match(audioEngineJs, /downloadHighlightClip/);
  assert.match(audioEngineJs, /clearHighlightClip/);
  assert.match(audioEngineJs, /staticSupported/);
  assert.match(audioEngineJs, /audioMixReady/);
  assert.match(audioEngineJs, /MediaRecorder\.isTypeSupported/);
  assert.match(audioEngineJs, /captureStream\(24\)/);
  assert.match(indexHtml, /pitch not measured/);
  assert.match(recapHtml, /formatScore/);
  assert.match(recapHtml, /pitch not measured/);
  assert.match(recapHtml, /btn-export-recap/);
  assert.match(recapHtml, /cozy-recap-note/);
  assert.match(recapHtml, /Competitive standings, superlatives, and scores are intentionally hidden/);
  assert.match(serverSource, /guestStats: cozyMode \? \[\]/);
  assert.match(serverSource, /guestCount: Object\.keys\(room\.guests/);
  assert.match(recapHtml, /sundayroom-recap-\$\{recapData\.code/);
  assert.match(recapHtml, /formatVocalScore/);
  assert.match(serverSource, /measuredVocalScore: measuredPitch \? pitchAccuracy : null/);
  assert.match(dockerfile, /HEALTHCHECK/);
  assert.match(dockerfile, /ENABLE_MDNS=false/);
  assert.match(composeYaml, /\.\/data:\/app\/data/);
  assert.match(composeYaml, /\.\/songs:\/app\/songs:ro/);
  assert.match(firewallScript, /ValidateRange\(1, 65535\)/);
  assert.match(firewallScript, /-Profile Private/);
  assert.match(firewallScript, /-Direction Inbound/);
  assert.match(androidLaunchScript, /platform-tools\\adb\.exe/);
  assert.match(androidLaunchScript, /com\.buddyhug\.sundayroomsing\.tv\/\.MainActivity/);
  assert.match(androidLaunchScript, /ADB was not found/);
  assert.match(androidLaunchScript, /StartStage/);
  assert.match(androidLaunchScript, /startStage/);
  assert.match(androidInstallScript, /platform-tools\\adb\.exe/);
  assert.match(androidInstallScript, /install -r/);
  assert.match(androidInstallScript, /ApkPath/);
  assert.match(androidAcceptance, /regex\]::Escape\(\$RoomCode\)/);
  assert.match(androidAcceptance, /matchedDevices/);
  assert.match(androidAcceptance, /after 3 UI dump attempts/);
  const androidLanScript = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'check-android-lan.ps1'), 'utf8');
  assert.match(androidLanScript, /Requested Android target/);
  assert.match(androidAcceptance, /Requested Android target\(s\) are not connected/);
  assert.match(androidTvAcceptance, /Requested Android TV target\(s\) are not connected/);
  const androidTvActivity = fs.readFileSync(path.join(__dirname, '..', 'androidtv', 'app', 'src', 'main', 'java', 'com', 'buddyhug', 'sundayroomsing', 'tv', 'MainActivity.java'), 'utf8');
  assert.match(androidTvActivity, /\/api\/capabilities/);
  assert.match(androidTvActivity, /roomSessions/);
  assert.match(androidTvActivity, /cdgPlayback/);
  assert.match(androidTvActivity, /getBooleanExtra\("startStage", false\)/);
  assert.match(androidTvActivity, /if \(shouldStart\) showStage\(\)/);
  const appleRoomClient = fs.readFileSync(path.join(__dirname, '..', 'apple', 'SundayRoomSing', 'RoomClient.swift'), 'utf8');
  assert.match(appleRoomClient, /\/api\/health/);
  assert.match(appleRoomClient, /\/api\/capabilities/);
  assert.match(appleRoomClient, /Required host capabilities unavailable/);
  assert.match(appleRoomClient, /func createHost/);
  assert.match(appleRoomClient, /HOST_CREATE_ROOM/);
  const appleContentView = fs.readFileSync(path.join(__dirname, '..', 'apple', 'SundayRoomSing', 'ContentView.swift'), 'utf8');
  assert.match(appleContentView, /Button\("Host Room"\)/);
  assert.match(appleContentView, /Button\("Queue Demo Song"\)/);
  assert.match(appleRoomClient, /func queueDemoSong/);
  assert.match(appleRoomClient, /QUEUE_SONG/);
  assert.match(appleRoomClient, /Room is no longer available\. Re-enter the room details/);
  assert.match(appleRoomClient, /reconnectEnabled = false/);
  assert.match(appleRoomClient, /DispatchQueue\.main\.async/);
  assert.match(appleRoomClient, /normalizedServer/);
  assert.match(appleRoomClient, /including http:\/\/ or https:\/\//);
  assert.match(appleContentView, /@State private var hostURL = ""/);
  const tvRoomClient = fs.readFileSync(path.join(__dirname, '..', 'tvos', 'SundayRoomSingTV', 'RoomClient.swift'), 'utf8');
  assert.match(tvRoomClient, /\/api\/health/);
  assert.match(tvRoomClient, /\/api\/capabilities/);
  assert.match(tvRoomClient, /func checkReadiness/);
  assert.match(tvRoomClient, /components\.host != nil/);
  assert.match(tvRoomClient, /sundayroom\.tv\.server.*\?\? ""/);
  assert.match(tvRoomClient, /nowPlaying = nil/);
  assert.match(tvRoomClient, /playback = \.empty/);
  assert.match(tvRoomClient, /reconnectAttempt/);
  assert.match(tvRoomClient, /scheduleReconnect/);
  assert.match(tvRoomClient, /retrying in/);
  const tvStageView = fs.readFileSync(path.join(__dirname, '..', 'tvos', 'SundayRoomSingTV', 'StageView.swift'), 'utf8');
  assert.match(tvStageView, /player\.pause\(\)/);
  assert.match(tvStageView, /player\.replaceCurrentItem\(with: nil\)/);
  assert.match(tvStageView, /private var nextLyric[\s\S]*calculatedPosition = client\.playback\.positionSec/);
  assert.match(tvStageView, /private var nextLyric[\s\S]*player\.currentTime\(\)\.seconds/);
  const androidTvStage = fs.readFileSync(path.join(__dirname, '..', 'androidtv', 'app', 'src', 'main', 'java', 'com', 'buddyhug', 'sundayroomsing', 'tv', 'MainActivity.java'), 'utf8');
  assert.match(androidTvStage, /stageClock\.setContentDescription\([\s\S]*syncMediaPlayerClock\(\);/);
  assert.match(androidTvStage, /private void syncMediaPlayerClock\(\)[\s\S]*snapshot\.updatedAt/);
  const nativeContractCheck = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'check-native-contract.mjs'), 'utf8');
  assert.match(nativeContractCheck, /Android phone client/);
  assert.match(nativeContractCheck, /Apple TV client/);
  assert.match(nativeContractCheck, /must not assume localhost/);
  const nativeArtifactCheck = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'check-native-artifacts.mjs'), 'utf8');
  assert.match(nativeArtifactCheck, /Android phone\/tablet/);
  assert.match(nativeArtifactCheck, /Android TV/);
  assert.match(androidLanScript, /physical phone or tablet/);
  assert.match(androidLanScript, /Selected Android targets/);
  assert.match(androidLanScript, /Connect a phone\/tablet with USB debugging enabled/);
  assert.match(androidLanScript, /physical-phone-or-tablet/);
  assert.match(androidLanScript, /emulator-/);
  assert.match(androidTvAcceptance, /uiautomator dump/);
  assert.match(androidTvAcceptance, /uiautomator dump \$path/);
  assert.doesNotMatch(androidTvAcceptance, /uiautomator dump --compressed/);
  assert.match(androidTvActivity, /handler\.postDelayed\(this, 1000\)/);
  assert.match(androidTvActivity, /acceptanceMode/);
  assert.match(androidLaunchScript, /AcceptanceMode/);
  assert.match(androidLaunchScript, /com\.buddyhug\.sundayroomsing\.tv/);
  assert.doesNotMatch(androidLaunchScript, /com\.sundayroom\.app/);
  assert.match(androidLaunchScript, /Multiple Android devices are connected/);
  assert.match(androidInstallScript, /Multiple Android devices are connected/);
  assert.match(serverSource, /removeStemJobFiles\(evictedJob\)/);
  assert.match(serverSource, /Stem worker failed to produce playable stems\.';\s*\n\s*removeStemJobFiles\(job\)/);
  assert.match(androidTvAcceptance, /read-only stage\|Playback live\|Stage connected/);
  assert.match(androidAcceptance, /-join "`n"/);
  const healthScript = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'check-sundayroom-health.mjs'), 'utf8');
  const releasePreflight = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'release-preflight.mjs'), 'utf8');
  const packageSource = fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8');
  const ciWorkflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.match(healthScript, /AbortSignal\.timeout\(8000\)/);
  assert.match(healthScript, /timed out after 8 seconds/);
  assert.match(healthScript, /'\/sing\.html'/);
  assert.match(healthScript, /'\/guest\.html'/);
  assert.match(healthScript, /\/api\/capabilities/);
  assert.match(healthScript, /roomSessions/);
  assert.match(healthScript, /cdgPlayback/);
  assert.match(releasePreflight, /roadmap-checkpoint.mjs/);
  assert.match(releasePreflight, /check-native-contract.mjs/);
  assert.match(releasePreflight, /check-sundayroom-health.mjs/);
  assert.match(releasePreflight, /docker', \['compose', 'config', '--quiet'\]/);
  assert.match(packageSource, /"release:preflight": "node scripts\/release-preflight\.mjs"/);
  assert.match(ciWorkflow, /npm run verify/);
  assert.match(ciWorkflow, /npm run health:check/);
  assert.match(ciWorkflow, /npm run release:preflight -- http:\/\/localhost:3000/);
  assert.match(ciWorkflow, /timeout-minutes: 10/);
  assert.match(ciWorkflow, /actions\/upload-artifact@v4/);
  assert.match(ciWorkflow, /sundayroom-server-log/);
  assert.match(healthScript, /\/api\/capabilities/);
  assert.match(androidBuild, /com\.squareup\.okhttp3:okhttp/);
  assert.match(androidManifest, /android\.software\.leanback/);
  assert.match(androidClient, /STAGE_JOIN/);
  assert.match(androidClient, /PLAYBACK_STATE/);
  assert.match(androidClient, /scheduleReconnect/);
  assert.match(androidClient, /if \(socket != null\) socket\.cancel\(\)/);
  assert.match(androidPhoneClient, /playbackRevision = -1/);
  assert.match(androidClient, /Math\.min\(30000L/);
  assert.match(androidClient, /reconnectScheduled/);
  assert.match(androidPhoneClient, /resumeSaved/);
  assert.match(androidPhoneClient, /putString\("action", requestedAction\)/);
  assert.match(androidPhoneClient, /message\.put\("mode"/);
  assert.match(androidPhoneClient, /message\.put\("partnerName"/);
  assert.match(androidPhoneClient, /message\.put\("dedication"/);
  assert.match(androidClient, /void disconnect\(\)/);
  assert.match(androidClient, /remove\("session"\)/);
  assert.match(androidClient, /refresh stage session/);
  assert.match(androidClient, /if \(socket != null\) socket\.cancel\(\)/);
  assert.match(androidClient, /check the host URL, Windows firewall, and private LAN/);
  assert.match(serverSource, /const HOST_ONLY_COMMANDS = new Set/);
  assert.match(serverSource, /'TOGGLE_CROWD_EVENTS'/);
  assert.match(serverSource, /Crowd events are disabled by the host/);
  assert.match(serverSource, /'ADVANCE_SONG'/);
  assert.match(serverSource, /'PLAYBACK_UPDATE'/);
  assert.match(serverSource, /Only the host stage can perform this action/);
  const androidActivity = fs.readFileSync(path.join(__dirname, '..', 'androidtv', 'app', 'src', 'main', 'java', 'com', 'buddyhug', 'sundayroomsing', 'tv', 'MainActivity.java'), 'utf8');
  assert.match(androidActivity, /onDestroy/);
  assert.match(androidActivity, /onBackPressed/);
  assert.match(androidActivity, /connectionStatus/);
  assert.match(androidActivity, /MediaPlayer/);
  assert.match(androidActivity, /healthClient\.dispatcher\(\)\.cancelAll\(\)/);
  assert.match(androidActivity, /\/media\//);
  assert.match(androidActivity, /onStop/);
  assert.match(androidActivity, /onStart/);
  assert.match(androidActivity, /stageActive/);
  assert.match(androidActivity, /setSelectAllOnFocus\(true\)/);
  assert.match(androidActivity, /setOnFocusChangeListener/);
  assert.match(androidActivity, /field\.selectAll\(\)/);
  assert.match(androidActivity, /CLEAR FIELDS/);
  assert.match(androidActivity, /HOST URL/);
  assert.match(androidActivity, /ROOM CODE/);
  assert.match(androidActivity, /TEST CONNECTION/);
  assert.match(androidActivity, /\/api\/health/);
  assert.match(androidActivity, /Host unreachable: check URL, firewall, and LAN/);
  assert.match(androidActivity, /Enter the host URL, including http:\/\/ or https:\/\//);
  assert.match(androidActivity, /isValidHostUrl/);
  assert.match(androidActivity, /Use a complete URL, such as http:\/\/192\.168\.1\.234:3100/);
  assert.match(androidActivity, /active room\(s\)/);
  assert.match(androidActivity, /room not found/);
  assert.match(androidActivity, /Enter a room code before starting the stage/);
  assert.match(androidActivity, /toUpperCase\(java\.util\.Locale\.US\)/);
  assert.match(androidActivity, /callTimeout\(8, TimeUnit.SECONDS\)/);
  assert.match(androidClient, /preferences\.getString\("server", ""\)/);
  assert.doesNotMatch(androidClient, /10\.0\.2\.2/);
  assert.match(androidClient, /mediaId/);
  assert.match(androidClient, /private long playbackRevision = -1/);
  assert.match(androidClient, /revision < playbackRevision/);
  assert.match(androidClient, /Connected · joining room/);
  assert.match(androidClient, /Connected · read-only stage · room/);
  assert.match(androidClient, /room requires setup/);
  assert.match(androidClient, /reconnectEnabled = false/);
  const androidPhoneActivity = fs.readFileSync(path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'java', 'com', 'buddyhug', 'sundayroomsing', 'android', 'MainActivity.java'), 'utf8');
  assert.match(androidPhoneActivity, /RECONNECT SAVED ROOM/);
  assert.match(androidPhoneActivity, /REQUEST AS DUET/);
  assert.match(androidPhoneActivity, /Optional song dedication/);
  assert.match(androidPhoneActivity, /hostUrl\.setSelectAllOnFocus\(true\)/);
  assert.match(androidPhoneActivity, /getString\("hostUrl", ""\)/);
  assert.match(androidPhoneActivity, /roomCode\.setSelectAllOnFocus\(true\)/);
  assert.match(androidPhoneActivity, /singerName\.setSelectAllOnFocus\(true\)/);
  assert.match(androidPhoneActivity, /getIntent\(\)\.getStringExtra\("hostUrl"\)/);
  assert.match(androidPhoneActivity, /"join"\.equalsIgnoreCase\(launchAction\)/);
  assert.match(androidPhoneLaunchScript, /UseAdbReverse/);
  assert.match(androidPhoneClient, /private boolean connected/);
  assert.match(androidPhoneClient, /socket == null \|\| !connected/);
  assert.match(androidPhoneClient, /Song could not reach the room/);
  assert.match(androidPhoneClient, /pendingQueueTitle/);
  assert.match(androidPhoneClient, /pendingQueueTitle = title/);
  assert.match(androidPhoneClient, /Submitting song to the room/);
  assert.match(androidPhoneClient, /Queued /);
  assert.match(androidPhoneClient, /connected = false;\s*roomReady = false/);
  assert.match(androidPhoneClient, /private boolean roomReady/);
  assert.match(androidPhoneClient, /Room is still connecting/);
  assert.match(androidPhoneClient, /pendingQueueTitle = ""/);
  assert.match(androidPhoneClient, /connected = false;\s*roomReady = false;\s*reconnectEnabled = false/);
  assert.match(androidPhoneClient, /roomReady = false/);
  assert.match(audioEngineJs, /did not provide a video track/);
  assert.match(audioEngineJs, /highlightStopTimer/);
  assert.match(audioEngineJs, /A highlight recording is already in progress/);
  assert.match(audioEngineJs, /durationMs < 1000 \|\| durationMs > 60000/);
  assert.match(audioEngineJs, /onError/);
  assert.match(hostJs, /toast\(err\.message\)/);
  assert.match(audioEngineJs, /videoTracks\.forEach/);
  assert.match(protocolDts, /export type ClientMessage =/);
  assert.match(protocolDts, /type: 'PLAYBACK_UPDATE'/);
  assert.match(protocolDts, /type: 'PHONE_MIC_SIGNAL'/);
  assert.match(protocolDts, /type: 'TOGGLE_CROWD_EVENTS'/);
  assert.doesNotMatch(hostJs, /Math\.floor\(78 \+ Math\.random/);
  assert.doesNotMatch(hostJs, /Math\.floor\(68 \+ Math\.random/);
  assert.match(singJs, /state\.room\?\.playback\?\.isPlaying/);
  assert.match(singJs, /Re-enter the room details to reconnect/);
  assert.match(singJs, /data-action="toggle-crowd"/);
  assert.match(singJs, /TOGGLE_CROWD_EVENTS/);
  assert.match(guestJs, /Crowd effects are disabled by the host/);
  assert.match(guestJs, /\.rhythm-pad, #btn-choir-swell, #btn-guest-roleswap/);
  assert.match(singJs, /localStorage\.removeItem\(`\$\{storageKey\}\$\{state\.mode\}\.token`\)/);
  assert.match(singJs, /audio\.addEventListener\('ended',[\s\S]*send\(\{ type: 'ADVANCE_SONG' \}\)/);
  assert.match(singJs, /state\.playback\.autoStart = true/);
  assert.match(singJs, /data-action="toggle-stage"/);
  assert.match(singJs, /data-stage-seek/);
  assert.match(singJs, /function resetStageMedia/);
  assert.match(singJs, /audio\.removeAttribute\('src'\)/);
  assert.match(singJs, /audio\.currentTime = position/);
  assert.match(singJs, /Microphone permission was denied/);
  assert.match(singJs, /selected microphone is unavailable/);
  assert.match(audioEngineJs, /does not support output-device routing/);
  assert.match(audioEngineJs, /this\.mic1PreGain\.disconnect\(\)/);
  assert.match(audioEngineJs, /this\.mic2Gain\.disconnect\(\)/);
  assert.match(singJs, /data-action=\"queue-setlist\"/);
  assert.match(singJs, /type: 'IMPORT_PLAYLIST'/);
  assert.match(singJs, /data-filter-key=\"language\"/);
  assert.match(singJs, /data-filter-key=\"difficulty\"/);
  assert.match(singJs, /data-filter-key=\"format\"/);
  assert.match(singJs, /Duet-ready/);
  assert.match(singJs, /data-action="clear-filters"/);
  assert.match(singJs, /queueButton\('duet'/);
  assert.match(singJs, /mode: requestMode/);
  assert.match(singJs, /data-action="join-stage"/);
  assert.match(singJs, /event: 'JOIN_STAGE'/);
  assert.match(singJs, /mountGuestDuetPartnerField/);
  assert.match(singJs, /partnerName: requestMode === 'duet'/);
});

test('Host playlist import queues selected catalog entries', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-playlist-test-'));
  const inst = createServerInstance({ dataDir: tmpDir });
  let ws;
  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();

  try {
    ws = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise((resolve) => ws.once('open', resolve));
    const stateP = waitForMessage(ws, (message) => message.type === 'ROOM_STATE');
    ws.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'LIST' }));
    await stateP;

    const importedP = waitForMessage(ws, (message) => message.type === 'ROOM_STATE'
      && message.room.nowPlaying?.id === 'despacito'
      && message.room.queue?.some((song) => song.id === 'gangnam-style'));
    ws.send(JSON.stringify({
      type: 'IMPORT_PLAYLIST',
      songs: [
        { songId: 'despacito', singerName: 'Setlist' },
        { songId: 'gangnam-style', singerName: 'Setlist' }
      ]
    }));
    const imported = await importedP;
    assert.equal(imported.room.nowPlaying.singerName, 'Setlist');
    assert.equal(imported.room.queue.length, 1);
  } finally {
    if (ws && ws.readyState < WebSocket.CLOSING) ws.close();
    await inst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

function buildTestStereoWav(durationSec = 0.25, sampleRate = 16000) {
  const numSamples = Math.floor(durationSec * sampleRate);
  const dataBytes = numSamples * 2 * 2; // stereo 16-bit
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(2, 22); // stereo
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const centerVocal = Math.sin(2 * Math.PI * 440 * t) * 12000;
    const stereoSynth = Math.sin(2 * Math.PI * 220 * t) * 8000;
    const left = Math.max(-32768, Math.min(32767, Math.round(centerVocal + stereoSynth)));
    const right = Math.max(-32768, Math.min(32767, Math.round(centerVocal - stereoSynth)));
    buf.writeInt16LE(left, 44 + i * 4);
    buf.writeInt16LE(right, 44 + i * 4 + 2);
  }
  return buf;
}

test('End-to-end stem separation API splits stereo WAV into playable vocals & instrumental stems', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-stems-test-'));
  const inst = createServerInstance({ dataDir: tmpDir, enableExperimentalFeatures: true });
  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;
  const capabilitiesRes = await fetch(`${baseUrl}/api/capabilities`);
  const capabilities = await capabilitiesRes.json();
  assert.equal(capabilities.capabilities.experimentalMediaJobs, true);
  assert.equal(capabilities.capabilities.downloader, true);
  assert.equal(typeof capabilities.capabilities.downloaderAvailable, 'boolean');
  assert.equal(capabilities.capabilities.stemSeparation, true);
  const authWs = new WebSocket(wsUrl);
  let otherWs;
  await new Promise((resolve) => authWs.once('open', resolve));
  const sessionP = waitForMessage(authWs, (message) => message.type === 'SESSION');
  authWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'STEM' }));
  const hostSession = await sessionP;

  try {
    const deniedDownloadStart = await fetch(`${baseUrl}/api/downloader/fetch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queryOrUrl: 'test', roomCode: 'STEM' })
    });
    assert.equal(deniedDownloadStart.status, 401);

    const deniedDownloadStatus = await fetch(`${baseUrl}/api/downloader/fake-job`);
    assert.equal(deniedDownloadStatus.status, 401);
    const deniedYouTubeSearch = await fetch(`${baseUrl}/api/downloader/search?q=holiday%20song`);
    assert.equal(deniedYouTubeSearch.status, 401);

    const deniedStem = await fetch(`${baseUrl}/api/stems/separate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ libraryId: 'not-authorized' })
    });
    assert.equal(deniedStem.status, 401);

    const deniedStemCancel = await fetch(`${baseUrl}/api/stems/not-a-job`, { method: 'DELETE' });
    assert.equal(deniedStemCancel.status, 401);
    const missingStemCancel = await fetch(`${baseUrl}/api/stems/not-a-job`, {
      method: 'DELETE',
      headers: { 'X-SundayRoom-Session': hostSession.token }
    });
    assert.equal(missingStemCancel.status, 404);
    const deniedDownloadCancel = await fetch(`${baseUrl}/api/downloader/not-a-job`, { method: 'DELETE' });
    assert.equal(deniedDownloadCancel.status, 401);
    const missingDownloadCancel = await fetch(`${baseUrl}/api/downloader/not-a-job`, {
      method: 'DELETE',
      headers: { 'X-SundayRoom-Session': hostSession.token }
    });
    assert.equal(missingDownloadCancel.status, 404);

    const wavBuf = buildTestStereoWav(0.25, 16000);
    const upRes = await fetch(`${baseUrl}/api/stems/separate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/wav',
        'X-Filename': 'test-song.wav',
        'X-SundayRoom-Session': hostSession.token
      },
      body: wavBuf
    });
    assert.equal(upRes.status, 202);
    const { jobId } = await upRes.json();
    assert.ok(jobId);

    let job = null;
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const poll = await fetch(`${baseUrl}/api/stems/${jobId}`, {
        headers: { 'X-SundayRoom-Session': hostSession.token }
      });
      job = await poll.json();
      if (job.status !== 'processing') break;
    }

    assert.equal(job.status, 'ready', `Stem job failed: ${job?.error}`);
    assert.ok(['demucs', 'mid-side-dsp'].includes(job.engine));
    assert.ok(job.vocalsUrl && job.instrumentalUrl);
    assert.equal(Object.prototype.hasOwnProperty.call(job, 'accessToken'), false);
    const readyCancel = await fetch(`${baseUrl}/api/stems/${jobId}`, {
      method: 'DELETE',
      headers: { 'X-SundayRoom-Session': hostSession.token }
    });
    assert.equal(readyCancel.status, 200);
    assert.equal((await readyCancel.json()).status, 'ready');
    const unauthedStemFile = await fetch(`${baseUrl}/stems/${encodeURIComponent(jobId)}/vocals.wav`);
    assert.equal(unauthedStemFile.status, 404);

    otherWs = new WebSocket(wsUrl);
    await new Promise((resolve) => otherWs.once('open', resolve));
    const otherSessionP = waitForMessage(otherWs, (message) => message.type === 'SESSION');
    otherWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'OTHR' }));
    const otherSession = await otherSessionP;
    const crossRoomStatus = await fetch(`${baseUrl}/api/stems/${jobId}`, {
      headers: { 'X-SundayRoom-Session': otherSession.token }
    });
    assert.equal(crossRoomStatus.status, 403);

    const vocRes = await fetch(`${baseUrl}${job.vocalsUrl}`);
    const instRes = await fetch(`${baseUrl}${job.instrumentalUrl}`);
    assert.equal(vocRes.status, 200);
    assert.equal(instRes.status, 200);
    const vocBytes = Buffer.from(await vocRes.arrayBuffer());
    const instBytes = Buffer.from(await instRes.arrayBuffer());
    assert.equal(vocBytes.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(instBytes.subarray(0, 4).toString('ascii'), 'RIFF');
  } finally {
    if (otherWs && otherWs.readyState < WebSocket.CLOSING) otherWs.close();
    authWs.close();
    await inst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Stem cancellation stops an in-progress worker and removes its temporary files', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-stems-cancel-test-'));
  const inst = createServerInstance({
    dataDir: tmpDir,
    enableExperimentalFeatures: true,
    stemWorkerBin: process.execPath,
    stemWorkerScript: path.join(__dirname, 'fixtures', 'slow-stem-worker.js')
  });
  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  await new Promise((resolve) => ws.once('open', resolve));
  const sessionP = waitForMessage(ws, (message) => message.type === 'SESSION' && message.role === 'host');
  ws.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'CANC' }));
  const session = await sessionP;

  try {
    const start = await fetch(`${baseUrl}/api/stems/separate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/wav',
        'X-Filename': 'cancel-me.wav',
        'X-SundayRoom-Session': session.token
      },
      body: buildTestStereoWav(0.25, 16000)
    });
    assert.equal(start.status, 202);
    const { jobId } = await start.json();
    const cancel = await fetch(`${baseUrl}/api/stems/${encodeURIComponent(jobId)}`, {
      method: 'DELETE',
      headers: { 'X-SundayRoom-Session': session.token }
    });
    assert.equal(cancel.status, 200);
    const cancelled = await cancel.json();
    assert.equal(cancelled.status, 'cancelled');
    assert.match(cancelled.error, /cancelled/i);

    let jobDir = path.join(tmpDir, 'stems', jobId);
    for (let attempt = 0; attempt < 20; attempt++) {
      if (!fs.existsSync(jobDir)) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(fs.existsSync(jobDir), false);
  } finally {
    ws.close();
    await inst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Auto-generated self-signed HTTPS server serves /api/health and accepts WSS connections', async () => {
  const https = require('node:https');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-https-test-'));
  const inst = createServerInstance({ dataDir: tmpDir, enableHttps: true });
  assert.ok(inst.httpsServer, 'httpsServer should be created');

  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  await new Promise((resolve) => inst.httpsServer.listen(0, '127.0.0.1', resolve));
  const httpsPort = inst.httpsServer.address().port;

  try {
    const health = await new Promise((resolve, reject) => {
      const req = https.get(
        { hostname: '127.0.0.1', port: httpsPort, path: '/api/health', rejectUnauthorized: false },
        (res) => {
          let body = '';
          res.on('data', (c) => { body += c; });
          res.on('end', () => resolve(JSON.parse(body)));
        }
      );
      req.on('error', reject);
    });
    assert.equal(health.status, 'ok');
    assert.equal(health.httpsPort, httpsPort);

    const wssClient = new WebSocket(`wss://127.0.0.1:${httpsPort}`, { rejectUnauthorized: false });
    await new Promise((r) => wssClient.once('open', r));
    const roomP = waitForMessage(wssClient, (m) => m.type === 'ROOM_STATE');
    wssClient.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'TLSR' }));
    const stateMsg = await roomP;
    assert.equal(stateMsg.room.code, 'TLSR');
    wssClient.close();
  } finally {
    await inst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Local songs/ library scanner pairs .lrc, streams Range requests, queues via WS, and separates stems by libraryId', async () => {
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-lib-data-'));
  const tmpSongs = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-lib-songs-'));

  // Drop a WAV + matching LRC into tmpSongs
  fs.writeFileSync(path.join(tmpSongs, 'Queen - Midnight Test.wav'), buildTestStereoWav(0.25, 16000));
  fs.writeFileSync(path.join(tmpSongs, 'Local - Stage Video.mp4'), Buffer.from('video-fixture'));
  fs.writeFileSync(
    path.join(tmpSongs, 'Queen - Midnight Test.lrc'),
    '[ti:Midnight Test Anthem]\n[ar:Queen Tribute]\n[00:02.00][A] Hello local library!\n[00:06.00][B] Streaming over LAN!\n',
    'utf8'
  );

  const inst = createServerInstance({ dataDir: tmpData, songsDir: tmpSongs, enableExperimentalFeatures: true });
  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;

  try {
    // 1. /api/library returns paired track
    const libRes = await fetch(`${baseUrl}/api/library`);
    const lib = await libRes.json();
    assert.equal(lib.count, 2);
    const track = lib.tracks.find((item) => item.mediaType === 'audio');
    const videoTrack = lib.tracks.find((item) => item.mediaType === 'video');
    assert.equal(track.title, 'Midnight Test Anthem');
    assert.equal(track.artist, 'Queen Tribute');
    assert.equal(track.hasLrc, true);
    assert.equal(track.duetFriendly, true);
    assert.equal(videoTrack.ext, '.mp4');
    assert.equal(videoTrack.mimeType, 'video/mp4');
    assert.equal(videoTrack.mediaUrl, `/media/${videoTrack.id}`);
    assert.equal(Object.prototype.hasOwnProperty.call(track, 'fullPath'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(track, 'zipPath'), false);

    const musicRes = await fetch(`${baseUrl}/api/music/library?q=Midnight`);
    const music = await musicRes.json();
    assert.equal(music.service, 'sundayroom-music');
    assert.equal(music.source, 'host-local');
    assert.equal(music.count, 1);
    assert.ok(music.tracks[0].streamUrl.includes('/api/music/stream/'));
    assert.equal(Object.prototype.hasOwnProperty.call(music, 'songsDir'), false);
    const musicTrackRes = await fetch(`${baseUrl}/api/music/track/${encodeURIComponent(track.id)}`);
    const musicTrack = await musicTrackRes.json();
    assert.equal(musicTrack.track.id, track.id);

    // 2. /media/:id supports HTTP 206 Range requests
    const rangeRes = await fetch(`${baseUrl}${track.mediaUrl}`, {
      headers: { Range: 'bytes=0-43' }
    });
    assert.equal(rangeRes.status, 206);
    const headerChunk = Buffer.from(await rangeRes.arrayBuffer());
    assert.equal(headerChunk.length, 44);
    assert.equal(headerChunk.subarray(0, 4).toString('ascii'), 'RIFF');

    const videoRes = await fetch(`${baseUrl}${videoTrack.mediaUrl}`, {
      headers: { Range: 'bytes=0-5' }
    });
    assert.equal(videoRes.status, 206);
    assert.equal(videoRes.headers.get('content-type'), 'video/mp4');

    // 3. Queue local track via WebSocket libraryId
    const hostWs = new WebSocket(wsUrl);
    await new Promise((r) => hostWs.once('open', r));
    const sessionP = waitForMessage(hostWs, (m) => m.type === 'SESSION');
    const roomP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE');
    hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'LIBS' }));
    const hostSession = await sessionP;
    const initState = await roomP;
    assert.equal(initState.library.length, 2);
    assert.ok(initState.library.some((item) => item.mediaType === 'video'));

    const queuedP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.nowPlaying?.id === track.id);
    hostWs.send(JSON.stringify({ type: 'QUEUE_SONG', libraryId: track.id, singerName: 'DJ' }));
    const qState = await queuedP;
    assert.equal(qState.room.nowPlaying.mediaUrl, track.mediaUrl);
    assert.equal(Object.prototype.hasOwnProperty.call(qState.room.nowPlaying, 'fullPath'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(qState.room.nowPlaying, 'zipPath'), false);

    const measuredP = waitForMessage(hostWs, (m) => m.type === 'PLAYBACK_STATE');
    hostWs.send(JSON.stringify({ type: 'PLAYBACK_UPDATE', revision: qState.room.playback.revision, isPlaying: true, positionSec: 0.1, durationSec: 0.25 }));
    const measured = (await measuredP).playback;
    assert.equal(measured.durationSec, 0.25);
    assert.equal(measured.isPlaying, true);

    const pausedP = waitForMessage(hostWs, (m) => m.type === 'PLAYBACK_STATE');
    hostWs.send(JSON.stringify({ type: 'PLAYBACK_UPDATE', revision: measured.revision, isPlaying: false, positionSec: 1 }));
    const paused = (await pausedP).playback;
    assert.equal(paused.durationSec, 0.25);
    assert.equal(paused.positionSec, 0.25);
    hostWs.close();

    // 4. Separate stems directly from libraryId without re-uploading bytes
    const sepRes = await fetch(`${baseUrl}/api/stems/separate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SundayRoom-Session': hostSession.token
      },
      body: JSON.stringify({ libraryId: track.id })
    });
    assert.equal(sepRes.status, 202);
    const { jobId } = await sepRes.json();

    let job = null;
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 250));
      job = await (await fetch(`${baseUrl}/api/stems/${jobId}`, {
        headers: { 'X-SundayRoom-Session': hostSession.token }
      })).json();
      if (job.status !== 'processing') break;
    }
    assert.equal(job.status, 'ready', `Library stem job failed: ${job?.error}`);
  } finally {
    await inst.close();
    fs.rmSync(tmpData, { recursive: true, force: true });
    fs.rmSync(tmpSongs, { recursive: true, force: true });
  }
});

test('Enhanced LRC word timestamps and renderWordFillHtml sweep words smoothly with Mad Libs', () => {
  const sample = fs.readFileSync(path.join(__dirname, '..', 'sample-lyrics', 'party-anthem.lrc'), 'utf8');
  const parsed = parseLrc(sample);
  assert.ok(Array.isArray(parsed.lines[0].words) && parsed.lines[0].words.length >= 4, 'sample LRC should parse inline word timestamps');

  const lyrics = require('../public/js/lyrics-utils');
  const line = {
    time: 2,
    text: 'Turn up the night',
    words: [
      { time: 2.0, text: 'Turn' },
      { time: 2.5, text: 'up' },
      { time: 3.0, text: 'the' },
      { time: 3.5, text: 'night' }
    ]
  };
  const html = lyrics.renderWordFillHtml(line, 2.75, 4.5, [{ target: 'night', replacement: 'taco' }]);
  assert.ok(html.includes('style="--fill:100%;">Turn</span>'), 'first word should be 100% filled');
  assert.ok(html.includes('style="--fill:50%;">up</span>'), 'second word should be 50% filled');
  assert.ok(html.includes('style="--fill:0%;">the</span>'), 'third word should be 0% filled');
  assert.ok(html.includes('class="k-word madlib-swap"'), 'Mad Libs word swap should be highlighted');
  assert.ok(html.includes('>taco</span>'), 'Mad Libs replacement word should appear');
});

function buildCdgPacket(instruction, dataBytes) {
  const pkt = Buffer.alloc(24, 0);
  pkt[0] = 0x09; // CD+G command
  pkt[1] = instruction & 0x3f;
  for (let i = 0; i < Math.min(16, dataBytes.length); i++) {
    pkt[4 + i] = dataBytes[i];
  }
  return pkt;
}

test('Pure-JS CdgPlayer decodes palette, memory preset, and 6x12 tile blocks', () => {
  const { CdgPlayer } = require('../public/js/cdg-player');
  const player = new CdgPlayer(null);

  // Palette: color 0 = dark navy (0,0,4), color 1 = bright gold (15,12,2)
  const palData = new Array(16).fill(0);
  // Color 0: r=0, g=0, b=4 -> high=0x00, low=0x04
  palData[0] = 0x00; palData[1] = 0x04;
  // Color 1: r=15, g=12, b=2 -> high=(15<<2)|(12>>2)=0x3f, low=((12&3)<<4)|2=0x02
  palData[2] = 0x3f; palData[3] = 0x02;

  const pktPalette = buildCdgPacket(30, palData);
  const pktClear = buildCdgPacket(1, [0, 0]); // clear to color 0
  // Tile block at row=1, col=2, color0=0, color1=1, row0 pixels = 0b111111 (0x3f)
  const tileData = [0, 1, 1, 2, 0x3f, 0x21, 0x3f, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const pktTile = buildCdgPacket(6, tileData);

  const stream = Buffer.concat([pktPalette, pktClear, pktTile]);
  player.load(stream);
  player.renderToTime(0.5); // 150 packets > 3

  // Verify palette RGB conversion for index 1 (r=255, g=204, b=34)
  assert.equal(player.palette[1][0], 255);
  assert.equal(player.palette[1][1], 204);
  assert.equal(player.palette[1][2], 34);
  // Verify pixel at row=1 (y=12), col=2 (x=12) was set to color 1
  assert.equal(player.pixels[12 * 300 + 12], 1);
  // Verify background pixel (0,0) is color 0
  assert.equal(player.pixels[0], 0);
});

function buildStoredZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10); // stored
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    localParts.push(local, data);
    centralParts.push(central);
    offset += local.length + data.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

test('Classic karaoke .zip bundle (WAV+CDG) is scanned and streamed via /media/:id and /cdg/:id', async () => {
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-cdg-data-'));
  const tmpSongs = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-cdg-songs-'));

  const wavBuf = buildTestStereoWav(0.15, 16000);
  const cdgBuf = Buffer.concat([buildCdgPacket(1, [0, 0]), buildCdgPacket(6, [0, 1, 0, 0, 0x3f])]);
  const zipBuf = buildStoredZip([
    { name: 'Classic Artist - Golden CDG.wav', data: wavBuf },
    { name: 'Classic Artist - Golden CDG.cdg', data: cdgBuf }
  ]);
  fs.writeFileSync(path.join(tmpSongs, 'Classic Artist - Golden CDG.zip'), zipBuf);

  const inst = createServerInstance({ dataDir: tmpData, songsDir: tmpSongs });
  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const lib = await (await fetch(`${baseUrl}/api/library`)).json();
    assert.equal(lib.count, 1);
    const track = lib.tracks[0];
    assert.equal(track.hasCdg, true);
    assert.ok(track.cdgUrl);

    const mediaRange = await fetch(`${baseUrl}${track.mediaUrl}`, { headers: { Range: 'bytes=0-15' } });
    assert.equal(mediaRange.status, 206);
    const mediaSlice = Buffer.from(await mediaRange.arrayBuffer());
    assert.equal(mediaSlice.subarray(0, 4).toString('ascii'), 'RIFF');

    const cdgRes = await fetch(`${baseUrl}${track.cdgUrl}`);
    assert.equal(cdgRes.status, 200);
    const cdgOut = Buffer.from(await cdgRes.arrayBuffer());
    assert.equal(cdgOut.length, 48);
    assert.equal(cdgOut[0], 0x09);
  } finally {
    await inst.close();
    fs.rmSync(tmpData, { recursive: true, force: true });
    fs.rmSync(tmpSongs, { recursive: true, force: true });
  }
});

test('Floating reactions, singer avatars, All-Time Hall of Fame, and downloader status work end-to-end', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-hof-test-'));
  const inst = createServerInstance({ dataDir: tmpDir, allowUnverifiedScoring: true });
  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;

  try {
    // Downloader status endpoint responds cleanly
    const dlRes = await fetch(`${baseUrl}/api/downloader/status`);
    assert.equal(dlRes.status, 200);
    const dlStatus = await dlRes.json();
    assert.equal(typeof dlStatus.available, 'boolean');

    const hostWs = new WebSocket(wsUrl);
    await new Promise((r) => hostWs.once('open', r));
    const sessionP = waitForMessage(hostWs, (m) => m.type === 'SESSION' && m.role === 'host');
    const createdP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE');
    hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'FAME' }));
    const hostSession = await sessionP;
    await createdP;

    // Guest joins with custom avatar & badge color
    const guestWs = new WebSocket(wsUrl);
    await new Promise((r) => guestWs.once('open', r));
    const joinedP = waitForMessage(guestWs, (m) => m.type === 'ROOM_STATE');
    guestWs.send(JSON.stringify({
      type: 'GUEST_JOIN',
      code: 'FAME',
      guestId: 'g_rockstar',
      name: 'Nova',
      avatar: '👑',
      badgeColor: 'teal'
    }));
    const joinedState = await joinedP;
    assert.equal(joinedState.room.guests.g_rockstar.avatar, '👑');
    assert.equal(joinedState.room.guests.g_rockstar.badgeColor, 'teal');

    // Floating reaction cannon broadcasts to host & awards +2 pts
    const reactP = waitForMessage(hostWs, (m) => m.type === 'REACTION_BURST' && m.emoji === '🎸');
    guestWs.send(JSON.stringify({ type: 'REACTION_BURST', emoji: '🎸' }));
    const reactMsg = await reactP;
    assert.equal(reactMsg.from, 'Nova');
    assert.equal(reactMsg.avatar, '👑');

    // Queue song & verify singerAvatar propagates, then finish song to record Hall of Fame
    const qP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.nowPlaying?.id === 'september');
    guestWs.send(JSON.stringify({ type: 'QUEUE_SONG', songId: 'september' }));
    const qState = await qP;
    assert.equal(qState.room.nowPlaying.singerAvatar, '👑');

    const wrapP = waitForMessage(hostWs, (m) => m.type === 'SONG_WRAPUP');
    hostWs.send(JSON.stringify({ type: 'SONG_WRAPUP', score: 97, hype: 96, pitchAccuracy: 94 }));
    await wrapP;

    const hof = await (await fetch(`${baseUrl}/api/hall-of-fame`)).json();
    assert.equal(hof.entries.length, 1);
    assert.equal(hof.entries[0].singerName, 'Nova');
    assert.equal(hof.entries[0].singerAvatar, '👑');
    assert.equal(hof.entries[0].score, 97);
    assert.ok(fs.existsSync(path.join(tmpDir, 'hall-of-fame.json')));

    const deniedReset = await fetch(`${baseUrl}/api/hall-of-fame`, { method: 'DELETE' });
    assert.equal(deniedReset.status, 401);
    const reset = await fetch(`${baseUrl}/api/hall-of-fame`, {
      method: 'DELETE',
      headers: { 'X-SundayRoom-Session': hostSession.token }
    });
    assert.equal(reset.status, 200);
    assert.deepEqual(await reset.json(), { reset: true, entries: 0 });
    const clearedHof = await (await fetch(`${baseUrl}/api/hall-of-fame`)).json();
    assert.deepEqual(clearedHof.entries, []);

    hostWs.close();
    guestWs.close();
  } finally {
    await inst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Music Server handoff reuses the signed host session to queue a catalog track', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-music-handoff-test-'));
  const songsDir = path.join(tmpDir, 'songs');
  fs.mkdirSync(songsDir, { recursive: true });
  fs.writeFileSync(path.join(songsDir, 'Test Artist - Music Handoff.wav'), Buffer.alloc(64));
  const inst = createServerInstance({ dataDir: tmpDir, songsDir });
  const sockets = [];
  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();
  const wsUrl = `ws://127.0.0.1:${port}`;

  try {
    const hostWs = new WebSocket(wsUrl);
    sockets.push(hostWs);
    await new Promise((resolve) => hostWs.once('open', resolve));
    const hostSessionP = waitForMessage(hostWs, (message) => message.type === 'SESSION');
    const hostStateP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE');
    hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'MUSIC' }));
    const hostSession = await hostSessionP;
    await hostStateP;
    const musicLibrary = await (await fetch(`http://127.0.0.1:${port}/api/music/library`)).json();
    const track = musicLibrary.tracks[0];
    assert.ok(track?.id);

    const musicWs = new WebSocket(wsUrl);
    sockets.push(musicWs);
    await new Promise((resolve) => musicWs.once('open', resolve));
    const handoffSessionP = waitForMessage(musicWs, (message) => message.type === 'SESSION');
    const handoffStateP = waitForMessage(musicWs, (message) => message.type === 'ROOM_STATE');
    musicWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'MUSIC', sessionToken: hostSession.token }));
    const handoffSession = await handoffSessionP;
    await handoffStateP;
    assert.equal(handoffSession.role, 'host');

    const queuedP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE' && message.room.nowPlaying?.id === track.id);
    musicWs.send(JSON.stringify({ type: 'QUEUE_SONG', libraryId: track.id, singerName: 'Music Server' }));
    const queued = await queuedP;
    assert.equal(queued.room.nowPlaying.singerName, 'Music Server');
    assert.equal(queued.room.nowPlaying.isLocalMedia, true);
  } finally {
    for (const socket of sockets) socket.close();
    await inst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Milestone-one sessions isolate rooms and reject guest privilege escalation', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-auth-test-'));
  const inst = createServerInstance({ dataDir: tmpDir });
  const sockets = [];
  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;

  try {
    const hostWs = new WebSocket(wsUrl);
    sockets.push(hostWs);
    await new Promise((resolve) => hostWs.once('open', resolve));
    const hostSessionP = waitForMessage(hostWs, (m) => m.type === 'SESSION');
    const createdP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE');
    hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'SAFE' }));
    const hostSession = await hostSessionP;
    const created = await createdP;
    assert.equal(created.room.code, 'SAFE');

    const impostorWs = new WebSocket(wsUrl);
    sockets.push(impostorWs);
    await new Promise((resolve) => impostorWs.once('open', resolve));
    const deniedResumeP = waitForMessage(impostorWs, (m) => m.type === 'ERROR');
    impostorWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'SAFE' }));
    assert.match((await deniedResumeP).message, /host session/i);

    const aliceWs = new WebSocket(wsUrl);
    sockets.push(aliceWs);
    await new Promise((resolve) => aliceWs.once('open', resolve));
    const aliceSessionP = waitForMessage(aliceWs, (m) => m.type === 'SESSION');
    const aliceStateP = waitForMessage(aliceWs, (m) => m.type === 'ROOM_STATE');
    aliceWs.send(JSON.stringify({ type: 'GUEST_JOIN', code: 'SAFE', guestId: 'g_alice', name: 'Alice' }));
    const aliceSession = await aliceSessionP;
    await aliceStateP;
    assert.equal(aliceSession.guestId, 'g_alice');

    const guestEncoreErrorP = waitForMessage(aliceWs, (m) => m.type === 'ERROR');
    aliceWs.send(JSON.stringify({ type: 'SET_ENCORE_SETTINGS', enabled: true, difficulty: 'Expert', tapMode: true }));
    assert.match((await guestEncoreErrorP).message, /host/i);

    for (const action of [
      { type: 'ADVANCE_SONG' },
      { type: 'PLAYBACK_UPDATE', revision: 0, isPlaying: true, positionSec: 0 },
      { type: 'SET_VIBE', vibe: 'club' },
      { type: 'SET_LIGHT_CUE', cue: 'party' },
      { type: 'TOGGLE_APPROVAL', enabled: true },
      { type: 'APPROVE_SONG', queueId: 'not-owned' },
      { type: 'REJECT_SONG', queueId: 'not-owned' },
      { type: 'TOGGLE_COZY_MODE', enabled: true },
      { type: 'SET_GIFT_MODE', enabled: true, honoreeName: 'Guest', honoreeAvatar: '🎁', welcome: 'Welcome', dedication: 'Tonight is yours', countdownSec: 0 },
      { type: 'START_TRIVIA_ROUND', durationSec: 20 },
      { type: 'END_TRIVIA_ROUND' }
    ]) {
      const deniedActionP = waitForMessage(aliceWs, (m) => m.type === 'ERROR' && /Only the host stage can perform this action/i.test(m.message));
      aliceWs.send(JSON.stringify(action));
      await deniedActionP;
    }

    const encoreStateP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.settings?.encore?.enabled === true);
    const guestEncoreStateP = waitForMessage(aliceWs, (m) => m.type === 'ROOM_STATE' && m.room.settings?.encore?.enabled === true);
    hostWs.send(JSON.stringify({ type: 'SET_ENCORE_SETTINGS', enabled: true, difficulty: 'Expert', tapMode: true }));
    const encoreState = await encoreStateP;
    const guestEncoreState = await guestEncoreStateP;
    assert.deepEqual(encoreState.room.settings.encore, { enabled: true, difficulty: 'Expert', tapMode: true });
    assert.deepEqual(guestEncoreState.room.settings.encore, encoreState.room.settings.encore);

    const stageWs = new WebSocket(wsUrl);
    sockets.push(stageWs);
    await new Promise((resolve) => stageWs.once('open', resolve));
    const stageSessionP = waitForMessage(stageWs, (m) => m.type === 'SESSION');
    const stageStateP = waitForMessage(stageWs, (m) => m.type === 'ROOM_STATE');
    stageWs.send(JSON.stringify({ type: 'STAGE_JOIN', code: 'SAFE' }));
    const stageSession = await stageSessionP;
    await stageStateP;
    assert.equal(stageSession.role, 'stage');

    const duplicateStageWs = new WebSocket(wsUrl);
    sockets.push(duplicateStageWs);
    await new Promise((resolve) => duplicateStageWs.once('open', resolve));
    const duplicateStageErrorP = waitForMessage(duplicateStageWs, (m) => m.type === 'ERROR');
    duplicateStageWs.send(JSON.stringify({ type: 'STAGE_JOIN', code: 'SAFE' }));
    assert.match((await duplicateStageErrorP).message, /already connected/i);

    const reconnectStageWs = new WebSocket(wsUrl);
    sockets.push(reconnectStageWs);
    await new Promise((resolve) => reconnectStageWs.once('open', resolve));
    const replacedStageCloseP = waitForClose(stageWs);
    const reconnectStageSessionP = waitForMessage(reconnectStageWs, (m) => m.type === 'SESSION');
    const reconnectStageStateP = waitForMessage(reconnectStageWs, (m) => m.type === 'ROOM_STATE');
    reconnectStageWs.send(JSON.stringify({ type: 'STAGE_JOIN', code: 'SAFE', sessionToken: stageSession.token }));
    const reconnectStageSession = await reconnectStageSessionP;
    await reconnectStageStateP;
    const replacedStageClose = await replacedStageCloseP;
    assert.equal(reconnectStageSession.token, stageSession.token);
    assert.equal(replacedStageClose.code, 4001);

    const phoneMicP = waitForMessage(hostWs, (m) => m.type === 'PHONE_MIC_STATE' && m.guestId === 'g_alice');
    aliceWs.send(JSON.stringify({ type: 'PHONE_MIC_UPDATE', active: true, level: 0.42, pitchHz: 440 }));
    const phoneMic = await phoneMicP;
    assert.equal(phoneMic.name, 'Alice');
    assert.equal(phoneMic.pitchHz, 440);

    const signalToHostP = waitForMessage(hostWs, (message) => message.type === 'PHONE_MIC_SIGNAL' && message.guestId === 'g_alice');
    aliceWs.send(JSON.stringify({ type: 'PHONE_MIC_SIGNAL', signal: { kind: 'offer', description: { type: 'offer', sdp: 'v=0' } } }));
    const signalToHost = await signalToHostP;
    assert.equal(signalToHost.signal.kind, 'offer');

    const signalToGuestP = waitForMessage(aliceWs, (message) => message.type === 'PHONE_MIC_SIGNAL' && message.guestId === 'g_alice');
    hostWs.send(JSON.stringify({ type: 'PHONE_MIC_SIGNAL', guestId: 'g_alice', signal: { kind: 'answer', description: { type: 'answer', sdp: 'v=0' } } }));
    const signalToGuest = await signalToGuestP;
    assert.equal(signalToGuest.signal.kind, 'answer');

    const deniedStagePlaybackP = waitForMessage(reconnectStageWs, (m) => m.type === 'ERROR');
    reconnectStageWs.send(JSON.stringify({ type: 'PLAYBACK_UPDATE', revision: 0, isPlaying: true, positionSec: 1 }));
    assert.match((await deniedStagePlaybackP).message, /host stage/i);

    const deniedStageQueueP = waitForMessage(reconnectStageWs, (m) => m.type === 'ERROR');
    reconnectStageWs.send(JSON.stringify({ type: 'QUEUE_SONG', songId: 'despacito' }));
    assert.match((await deniedStageQueueP).message, /host stage/i);

    const spoofWs = new WebSocket(wsUrl);
    sockets.push(spoofWs);
    await new Promise((resolve) => spoofWs.once('open', resolve));
    const spoofSessionP = waitForMessage(spoofWs, (m) => m.type === 'SESSION');
    spoofWs.send(JSON.stringify({ type: 'GUEST_JOIN', code: 'SAFE', guestId: 'g_alice', name: 'Not Alice' }));
    const spoofSession = await spoofSessionP;
    assert.notEqual(spoofSession.guestId, 'g_alice');

    const profileP = waitForMessage(aliceWs, (m) => m.type === 'PROFILE_DATA' && m.profile.displayName === 'Alice Afterglow');
    aliceWs.send(JSON.stringify({
      type: 'SAVE_PROFILE',
      displayName: 'Alice Afterglow',
      avatar: '🌟',
      badgeColor: 'teal',
      preferredKey: 2,
      preferredTempo: 1.15,
      favorites: ['despacito'],
      vocalRange: { lowHz: 130.81, highHz: 523.25, sampleCount: 12 }
    }));
    const profile = await profileP;
    assert.deepEqual(profile.profile.favorites, ['despacito']);
    assert.equal(profile.profile.preferredKey, 2);
    assert.equal(profile.profile.preferredTempo, 1.15);
    assert.equal(profile.profile.vocalRange.lowHz, 130.81);
    assert.equal(profile.profile.vocalRange.highHz, 523.25);
    assert.equal(profile.profile.vocalRange.sampleCount, 12);

    const queuedP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.nowPlaying?.id === 'despacito');
    aliceWs.send(JSON.stringify({ type: 'QUEUE_SONG', songId: 'despacito' }));
    const queued = await queuedP;

    const deniedAdvanceP = waitForMessage(spoofWs, (m) => m.type === 'ERROR');
    spoofWs.send(JSON.stringify({ type: 'ADVANCE_SONG' }));
    assert.match((await deniedAdvanceP).message, /host stage/i);

    const deniedRemoveP = waitForMessage(spoofWs, (m) => m.type === 'ERROR');
    spoofWs.send(JSON.stringify({ type: 'REMOVE_QUEUED_SONG', queueId: queued.room.nowPlaying.queueId }));
    assert.match((await deniedRemoveP).message, /own queued song/i);

    const playbackP = waitForMessage(hostWs, (m) => m.type === 'PLAYBACK_STATE' && m.playback.isPlaying === true);
    const guestPlaybackP = waitForMessage(aliceWs, (m) => m.type === 'PLAYBACK_STATE' && m.playback.isPlaying === true);
    hostWs.send(JSON.stringify({
      type: 'PLAYBACK_UPDATE',
      revision: queued.room.playback.revision,
      isPlaying: true,
      positionSec: 4
    }));
    const playback = await playbackP;
    const guestPlayback = await guestPlaybackP;
    assert.equal(playback.playback.positionSec, 4);
    assert.equal(playback.playback.queueId, queued.room.nowPlaying.queueId);
    assert.equal(guestPlayback.playback.positionSec, 4);
    assert.equal(guestPlayback.playback.revision, playback.playback.revision);

    const pausedGuestP = waitForMessage(aliceWs, (m) => m.type === 'PLAYBACK_STATE' && m.playback.isPlaying === false);
    hostWs.send(JSON.stringify({ type: 'PLAYBACK_UPDATE', revision: playback.playback.revision, isPlaying: false, positionSec: 5 }));
    const paused = await pausedGuestP;
    assert.equal(paused.playback.positionSec, 5);
    assert.equal(paused.playback.revision, playback.playback.revision + 1);

    const stalePlaybackP = waitForMessage(hostWs, (m) => m.type === 'ERROR');
    hostWs.send(JSON.stringify({ type: 'PLAYBACK_UPDATE', revision: playback.playback.revision, isPlaying: true, positionSec: 6 }));
    assert.match((await stalePlaybackP).message, /stale playback revision/i);

    const deniedPlaybackP = waitForMessage(spoofWs, (m) => m.type === 'ERROR');
    spoofWs.send(JSON.stringify({ type: 'PLAYBACK_UPDATE', revision: playback.playback.revision, isPlaying: false, positionSec: 0 }));
    assert.match((await deniedPlaybackP).message, /host stage/i);

    const secondSongP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.queue.some((song) => song.id === 'gangnam-style'));
    hostWs.send(JSON.stringify({ type: 'QUEUE_SONG', songId: 'gangnam-style', singerName: 'Alice' }));
    await secondSongP;
    const guestAdvanceP = waitForMessage(aliceWs, (m) => m.type === 'ROOM_STATE' && m.room.nowPlaying?.id === 'gangnam-style');
    hostWs.send(JSON.stringify({ type: 'ADVANCE_SONG' }));
    const guestAdvanced = await guestAdvanceP;
    assert.equal(guestAdvanced.room.nowPlaying.artist, 'PSY');

    const wrapP = waitForMessage(hostWs, (m) => m.type === 'SONG_WRAPUP');
    hostWs.send(JSON.stringify({ type: 'SONG_WRAPUP', score: 99, pitchAccuracy: 99 }));
    const wrap = await wrapP;
    assert.equal(wrap.wrapup.score, null);
    assert.equal(wrap.wrapup.hype, 55);
    assert.equal(wrap.wrapup.scoringStatus, 'unscored');

    const measuredWrapP = waitForMessage(hostWs, (m) => m.type === 'SONG_WRAPUP' && m.wrapup.scoringStatus === 'measured');
    hostWs.send(JSON.stringify({ type: 'SONG_WRAPUP', pitchAccuracy: 91, pitchSamplesTotal: 24, pitchSamplesHit: 22, heatmap: [91, 90] }));
    const measuredWrap = await measuredWrapP;
    assert.equal(measuredWrap.wrapup.pitchAccuracy, 91);
    assert.equal(measuredWrap.wrapup.pitchSamplesTotal, 24);
    assert.equal(measuredWrap.wrapup.pitchSamplesHit, 22);

    const defaultRecap = await (await fetch(`${baseUrl}/api/recap/SAFE`)).json();
    assert.equal(defaultRecap.history[0].score, null);
    const measuredEntry = defaultRecap.history.find((entry) => entry.scoringStatus === 'measured');
    assert.ok(measuredEntry);
    assert.equal(measuredEntry.pitchAccuracy, 91);
    assert.equal(measuredEntry.measuredVocalScore, 91);
    assert.equal(measuredEntry.pitchSamplesTotal, 24);
    const defaultBattle = await (await fetch(`${baseUrl}/api/battle`)).json();
    assert.equal(defaultBattle.topPerformances.length, 0);

    const hof = await (await fetch(`${baseUrl}/api/hall-of-fame`)).json();
    assert.equal(hof.entries.length, 0);
    assert.equal((await fetch(`${baseUrl}/api/downloader/fetch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ queryOrUrl: 'test' }) })).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/stems/separate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/library/rescan`, { method: 'POST' })).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/library/rescan`, { method: 'POST', headers: { 'X-SundayRoom-Session': hostSession.token } })).status, 200);
  } finally {
    for (const socket of sockets) socket.close();
    await inst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Disabling approvals releases pending songs into the active queue', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-approval-test-'));
  const inst = createServerInstance({ dataDir: tmpDir });
  const sockets = [];
  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();
  const wsUrl = `ws://127.0.0.1:${port}`;

  try {
    const hostWs = new WebSocket(wsUrl);
    const guestWs = new WebSocket(wsUrl);
    sockets.push(hostWs, guestWs);
    await Promise.all([
      new Promise((resolve) => hostWs.once('open', resolve)),
      new Promise((resolve) => guestWs.once('open', resolve))
    ]);

    const hostCreatedP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE');
    hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'APRV' }));
    await hostCreatedP;

    const guestJoinedP = waitForMessage(guestWs, (message) => message.type === 'ROOM_STATE');
    guestWs.send(JSON.stringify({ type: 'GUEST_JOIN', code: 'APRV', guestId: 'g_approval', name: 'Approval Guest' }));
    await guestJoinedP;

    const approvalOnP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE' && message.room.settings.approvalRequired === true);
    hostWs.send(JSON.stringify({ type: 'TOGGLE_APPROVAL', enabled: true }));
    await approvalOnP;

    const pendingP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE' && message.room.pendingQueue.length === 1);
    guestWs.send(JSON.stringify({ type: 'QUEUE_SONG', songId: 'despacito' }));
    const pending = await pendingP;
    assert.equal(pending.room.queue.length, 0);
    assert.equal(pending.room.nowPlaying, null);

    const releasedP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE' && message.room.pendingQueue.length === 0);
    hostWs.send(JSON.stringify({ type: 'TOGGLE_APPROVAL', enabled: false }));
    const released = await releasedP;
    assert.equal(released.room.nowPlaying.id, 'despacito');
    assert.equal(released.room.settings.approvalRequired, false);
  } finally {
    for (const socket of sockets) socket.close();
    await inst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WebSocket message bursts are closed with a policy error', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-ws-limit-test-'));
  const inst = createServerInstance({ dataDir: tmpDir });
  let ws;
  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();

  try {
    ws = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise((resolve) => ws.once('open', resolve));
    const closedP = waitForClose(ws);
    for (let i = 0; i < 125; i++) ws.send(JSON.stringify({ type: 'PING', ts: i }));
    const closed = await closedP;
    assert.equal(closed.code, 1008);
  } finally {
    if (ws && ws.readyState < WebSocket.CLOSING) ws.close();
    await inst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WebSocket rejects unknown and malformed actions before execution', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-ws-schema-test-'));
  const inst = createServerInstance({ dataDir: tmpDir });
  let ws;
  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();

  try {
    ws = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise((resolve) => ws.once('open', resolve));

    const unknownP = waitForMessage(ws, (message) => message.type === 'ERROR');
    ws.send(JSON.stringify({ type: 'NOT_A_REAL_ACTION' }));
    const unknown = await unknownP;
    assert.match(unknown.message, /Unknown message type/);

    const malformedCodeP = waitForMessage(ws, (message) => message.type === 'ERROR');
    ws.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: { nested: true } }));
    const malformedCode = await malformedCodeP;
    assert.match(malformedCode.message, /code must be a string/);

    const unexpectedFieldP = waitForMessage(ws, (message) => message.type === 'ERROR');
    ws.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'SCHE', role: 'host' }));
    const unexpectedField = await unexpectedFieldP;
    assert.match(unexpectedField.message, /Unexpected field for HOST_CREATE_ROOM: role/);

    const sessionP = waitForMessage(ws, (message) => message.type === 'SESSION');
    ws.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'SCHE' }));
    await sessionP;

    const malformedPlaylistP = waitForMessage(ws, (message) => message.type === 'ERROR');
    ws.send(JSON.stringify({ type: 'IMPORT_PLAYLIST', songs: [null] }));
    const malformedPlaylist = await malformedPlaylistP;
    assert.match(malformedPlaylist.message, /Playlist songs/);

    const unexpectedPlaylistFieldP = waitForMessage(ws, (message) => message.type === 'ERROR');
    ws.send(JSON.stringify({ type: 'IMPORT_PLAYLIST', songs: [{ songId: 'despacito', admin: true }] }));
    const unexpectedPlaylistField = await unexpectedPlaylistFieldP;
    assert.match(unexpectedPlaylistField.message, /Unexpected playlist field: admin/);

    const malformedHeatmapP = waitForMessage(ws, (message) => message.type === 'ERROR');
    ws.send(JSON.stringify({ type: 'SONG_WRAPUP', heatmap: [101] }));
    const malformedHeatmap = await malformedHeatmapP;
    assert.match(malformedHeatmap.message, /Heatmap/);

    const malformedVocalRangeP = waitForMessage(ws, (message) => message.type === 'ERROR');
    ws.send(JSON.stringify({ type: 'SAVE_PROFILE', vocalRange: { lowHz: 40, highHz: 440, sampleCount: 3 } }));
    const malformedVocalRange = await malformedVocalRangeP;
    assert.match(malformedVocalRange.message, /Vocal range frequencies/);
  } finally {
    if (ws && ws.readyState < WebSocket.CLOSING) ws.close();
    await inst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Guest presence survives an older reconnect closing', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-presence-test-'));
  const inst = createServerInstance({ dataDir: tmpDir });
  const sockets = [];
  await new Promise((resolve) => inst.server.listen(0, '127.0.0.1', resolve));
  const { port } = inst.server.address();
  const wsUrl = `ws://127.0.0.1:${port}`;

  try {
    const hostWs = new WebSocket(wsUrl);
    const firstGuestWs = new WebSocket(wsUrl);
    sockets.push(hostWs, firstGuestWs);
    await Promise.all([
      new Promise((resolve) => hostWs.once('open', resolve)),
      new Promise((resolve) => firstGuestWs.once('open', resolve))
    ]);

    const hostCreatedP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE');
    hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'PRES' }));
    await hostCreatedP;

    const guestSessionP = waitForMessage(firstGuestWs, (message) => message.type === 'SESSION');
    const guestStateP = waitForMessage(firstGuestWs, (message) => message.type === 'ROOM_STATE');
    firstGuestWs.send(JSON.stringify({ type: 'GUEST_JOIN', code: 'PRES', guestId: 'g_presence', name: 'Presence' }));
    const guestSession = await guestSessionP;
    await guestStateP;

    const replacementWs = new WebSocket(wsUrl);
    sockets.push(replacementWs);
    await new Promise((resolve) => replacementWs.once('open', resolve));
    const replacementStateP = waitForMessage(replacementWs, (message) => message.type === 'ROOM_STATE');
    replacementWs.send(JSON.stringify({
      type: 'GUEST_JOIN',
      code: 'PRES',
      name: 'Presence',
      sessionToken: guestSession.token
    }));
    await replacementStateP;

    const stillOnlineP = waitForMessage(hostWs, (message) => message.type === 'ROOM_STATE' && message.room.guests.g_presence?.online === true);
    firstGuestWs.close();
    const stillOnline = await stillOnlineP;
    assert.equal(stillOnline.room.guests.g_presence.online, true);
  } finally {
    for (const socket of sockets) socket.close();
    await inst.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

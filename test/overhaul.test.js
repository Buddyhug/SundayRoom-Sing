'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const { createServerInstance } = require('../server');
const { scanLocalLibrary } = require('../lib/library');

function waitForMessage(ws, predicate, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);
    function onMsg(raw) {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(msg);
      }
    }
    ws.on('message', onMsg);
  });
}

function buildId3Mp3Fixture({ title, artist, pngBytes }) {
  const frames = [];
  const addTextFrame = (id, text) => {
    const textBuf = Buffer.concat([Buffer.from([0x03]), Buffer.from(text, 'utf8')]);
    const header = Buffer.alloc(10);
    header.write(id, 0, 4, 'ascii');
    header.writeUInt32BE(textBuf.length, 4);
    frames.push(header, textBuf);
  };
  addTextFrame('TIT2', title);
  addTextFrame('TPE1', artist);
  if (pngBytes) {
    const apicPayload = Buffer.concat([
      Buffer.from([0x00]),
      Buffer.from('image/png\0', 'ascii'),
      Buffer.from([0x03]),
      Buffer.from('\0', 'ascii'),
      pngBytes
    ]);
    const header = Buffer.alloc(10);
    header.write('APIC', 0, 4, 'ascii');
    header.writeUInt32BE(apicPayload.length, 4);
    frames.push(header, apicPayload);
  }
  const tagBody = Buffer.concat(frames);
  const size = tagBody.length;
  const id3Header = Buffer.from([
    0x49, 0x44, 0x33, 0x03, 0x00, 0x00,
    (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f
  ]);
  // Valid MPEG-1 Layer III 128kbps 44.1kHz frame header followed by ~32KB payload (~2s at 128kbps)
  const mpegFrame = Buffer.alloc(32000, 0x00);
  mpegFrame[0] = 0xff;
  mpegFrame[1] = 0xfb;
  mpegFrame[2] = 0x90;
  mpegFrame[3] = 0x00;
  return Buffer.concat([id3Header, tagBody, mpegFrame]);
}

function buildFlacFixture({ sampleRate = 44100, totalSamples = 441000, title = 'Flac Ballad', artist = 'Lossless Band' } = {}) {
  // STREAMINFO (34 bytes)
  const streamInfo = Buffer.alloc(34);
  streamInfo[10] = (sampleRate >> 12) & 0xff;
  streamInfo[11] = (sampleRate >> 4) & 0xff;
  streamInfo[12] = ((sampleRate & 0x0f) << 4);
  streamInfo[13] = Math.floor(totalSamples / 4294967296) & 0x0f;
  streamInfo.writeUInt32BE(totalSamples % 4294967296, 14);
  const siHeader = Buffer.from([0x00, 0x00, 0x00, 34]);

  // VORBIS_COMMENT block (last block = 0x80 | 4)
  const vendor = Buffer.from('sundayroom', 'utf8');
  const comments = [Buffer.from(`TITLE=${title}`, 'utf8'), Buffer.from(`ARTIST=${artist}`, 'utf8')];
  const vcParts = [
    Buffer.alloc(4),
    vendor,
    Buffer.alloc(4)
  ];
  vcParts[0].writeUInt32LE(vendor.length, 0);
  vcParts[2].writeUInt32LE(comments.length, 0);
  for (const c of comments) {
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32LE(c.length, 0);
    vcParts.push(lenBuf, c);
  }
  const vcBody = Buffer.concat(vcParts);
  const vcHeader = Buffer.from([0x84, (vcBody.length >> 16) & 0xff, (vcBody.length >> 8) & 0xff, vcBody.length & 0xff]);
  return Buffer.concat([Buffer.from('fLaC', 'ascii'), siHeader, streamInfo, vcHeader, vcBody]);
}

test('ROOM_STATE sends full catalog/library on join and slim room updates on mutations', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sundayroom-slim-ws-'));
  const instance = createServerInstance({ dataDir: path.join(root, 'data'), songsDir: path.join(root, 'songs') });
  let hostWs = null;
  t.after(async () => {
    hostWs?.close();
    await instance.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
  const port = instance.server.address().port;

  hostWs = new WebSocket(`ws://127.0.0.1:${port}`);
  await new Promise((resolve) => hostWs.once('open', resolve));

  const initP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE');
  const sessionP = waitForMessage(hostWs, (m) => m.type === 'SESSION' && m.role === 'host');
  hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'SLIM' }));
  const initState = await initP;
  const session = await sessionP;
  assert.ok(Array.isArray(initState.catalog) && initState.catalog.length === 24);
  assert.ok(Array.isArray(initState.library));

  const vibeP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.vibe === 'club');
  hostWs.send(JSON.stringify({ type: 'SET_VIBE', vibe: 'club' }));
  const slimState = await vibeP;
  assert.equal(slimState.catalog, undefined);
  assert.equal(slimState.library, undefined);

  const rescanP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && Array.isArray(m.library));
  const res = await fetch(`http://127.0.0.1:${port}/api/library/rescan`, {
    method: 'POST',
    headers: { 'X-SundayRoom-Session': session.token }
  });
  assert.equal(res.status, 200);
  const rescanState = await rescanP;
  assert.ok(Array.isArray(rescanState.library));
  assert.equal(rescanState.catalog, undefined);
});

test('local library extracts MP3 ID3/APIC cover art, FLAC container duration, and serves /cover/:id safely', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sundayroom-meta-'));
  const songsDir = path.join(root, 'songs');
  fs.mkdirSync(songsDir, { recursive: true });
  const tinyPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  fs.writeFileSync(
    path.join(songsDir, 'track.mp3'),
    buildId3Mp3Fixture({ title: 'Neon Ballroom', artist: 'Velvet Echo', pngBytes: tinyPng })
  );
  fs.writeFileSync(
    path.join(songsDir, 'ballad.flac'),
    buildFlacFixture({ sampleRate: 44100, totalSamples: 44100 * 12, title: 'Crystal Night', artist: 'HiFi Trio' })
  );

  const scanned = scanLocalLibrary(songsDir);
  const mp3 = scanned.tracks.find((item) => item.ext === '.mp3');
  const flac = scanned.tracks.find((item) => item.ext === '.flac');
  assert.equal(mp3.title, 'Neon Ballroom');
  assert.equal(mp3.artist, 'Velvet Echo');
  assert.equal(mp3.durationSource, 'container');
  assert.equal(mp3.durationSec, 2);
  assert.match(mp3.coverUrl, /^\/cover\/lib_/);
  assert.equal(flac.title, 'Crystal Night');
  assert.equal(flac.artist, 'HiFi Trio');
  assert.equal(flac.durationSource, 'container');
  assert.equal(flac.durationSec, 12);

  const instance = createServerInstance({ dataDir: path.join(root, 'data'), songsDir });
  t.after(async () => {
    await instance.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
  const port = instance.server.address().port;

  const coverRes = await fetch(`http://127.0.0.1:${port}${mp3.coverUrl}`);
  assert.equal(coverRes.status, 200);
  assert.equal(coverRes.headers.get('content-type'), 'image/png');
  assert.equal(coverRes.headers.get('x-content-type-options'), 'nosniff');
  const coverBytes = Buffer.from(await coverRes.arrayBuffer());
  assert.deepEqual(coverBytes, tinyPng);
});

test('AudioWorklet pitch-shift processor and Launch Hub XSS escaping are present', () => {
  const worklet = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'pitch-shift-worklet.js'), 'utf8');
  const audioEngine = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'audio-engine.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(worklet, /registerProcessor\('sundayroom-pitch-shifter'/);
  assert.match(audioEngine, /audioWorklet\.addModule\('\/js\/pitch-shift-worklet\.js'\)/);
  assert.match(audioEngine, /AudioWorkletNode/);
  assert.match(indexHtml, /escapeHtml\(r\.mvpSinger\)/);
  assert.match(indexHtml, /escapeHtml\(e\.singerName\)/);
  assert.match(indexHtml, /escapeHtml\(e\.title\)/);
});

test('SET_VIBE supports Noche Colombiana (colombia) and sing.html loads + caches Encore module', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sundayroom-vibe-'));
  const instance = createServerInstance({ dataDir: path.join(root, 'data'), songsDir: path.join(root, 'songs') });
  let hostWs = null;
  t.after(async () => {
    hostWs?.close();
    await instance.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
  const port = instance.server.address().port;

  hostWs = new WebSocket(`ws://127.0.0.1:${port}`);
  await new Promise((resolve) => hostWs.once('open', resolve));
  const initP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE');
  hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'COL1' }));
  await initP;

  const colombiaP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.vibe === 'colombia');
  hostWs.send(JSON.stringify({ type: 'SET_VIBE', vibe: 'colombia' }));
  const colombiaState = await colombiaP;
  assert.equal(colombiaState.room.vibe, 'colombia');

  const protocolTypes = fs.readFileSync(path.join(__dirname, '..', 'types', 'protocol.d.ts'), 'utf8');
  const singHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'sing.html'), 'utf8');
  const singSw = fs.readFileSync(path.join(__dirname, '..', 'public', 'sing-sw.js'), 'utf8');
  assert.match(protocolTypes, /'colombia'/);
  assert.match(singHtml, /\/js\/encore\.js/);
  assert.match(singSw, /\/js\/encore\.js/);
});

test('MOVE_QUEUE_ITEM, PASS_TURN, HOLD_INTERMISSION, and activityFeed enforce permissions and update room state', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sundayroom-livingroom-'));
  const instance = createServerInstance({ dataDir: path.join(root, 'data'), songsDir: path.join(root, 'songs') });
  let hostWs = null;
  let guestWs = null;
  t.after(async () => {
    guestWs?.close();
    hostWs?.close();
    await instance.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
  const port = instance.server.address().port;

  hostWs = new WebSocket(`ws://127.0.0.1:${port}`);
  await new Promise((resolve) => hostWs.once('open', resolve));
  const initP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE');
  hostWs.send(JSON.stringify({ type: 'HOST_CREATE_ROOM', code: 'LIV1' }));
  const initState = await initP;

  guestWs = new WebSocket(`ws://127.0.0.1:${port}`);
  await new Promise((resolve) => guestWs.once('open', resolve));
  const guestJoinP = waitForMessage(guestWs, (m) => m.type === 'ROOM_STATE' && m.room.code === 'LIV1');
  guestWs.send(JSON.stringify({ type: 'GUEST_JOIN', code: 'LIV1', name: 'Diana' }));
  const joined = await guestJoinP;
  assert.ok(joined.room.activityFeed.some((e) => e.who === 'Diana' && /joined/i.test(e.text)));

  // Queue 3 songs: first goes to nowPlaying, next 2 go to queue
  const s0 = initState.catalog[0].id;
  const s1 = initState.catalog[1].id;
  const s2 = initState.catalog[2].id;
  const npP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && Boolean(m.room.nowPlaying));
  hostWs.send(JSON.stringify({ type: 'QUEUE_SONG', songId: s0, singerName: 'Host' }));
  await npP;
  const q1P = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.queue.length === 1);
  guestWs.send(JSON.stringify({ type: 'QUEUE_SONG', songId: s1, singerName: 'Diana' }));
  await q1P;
  const q2P = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.queue.length === 2);
  hostWs.send(JSON.stringify({ type: 'QUEUE_SONG', songId: s2, singerName: 'Host' }));
  const q2 = await q2P;

  const firstId = q2.room.queue[0].queueId;
  const secondId = q2.room.queue[1].queueId;

  // Guest cannot call host-only MOVE_QUEUE_ITEM
  const denyP = waitForMessage(guestWs, (m) => m.type === 'ERROR' && /only the host/i.test(m.message));
  guestWs.send(JSON.stringify({ type: 'MOVE_QUEUE_ITEM', queueId: secondId, direction: 'up' }));
  await denyP;

  // Host can move second item up to index 0
  const movedP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.queue[0]?.queueId === secondId);
  hostWs.send(JSON.stringify({ type: 'MOVE_QUEUE_ITEM', queueId: secondId, direction: 'up' }));
  await movedP;

  // Move Diana back to index 0, then Diana passes her turn -> moves to end without losing her song
  const moveBackP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.queue[0]?.queueId === firstId);
  hostWs.send(JSON.stringify({ type: 'MOVE_QUEUE_ITEM', queueId: firstId, direction: 'up' }));
  await moveBackP;

  const passP = waitForMessage(hostWs, (m) => m.type === 'ROOM_STATE' && m.room.queue[m.room.queue.length - 1]?.queueId === firstId);
  guestWs.send(JSON.stringify({ type: 'PASS_TURN' }));
  await passP;

  // Guest can request +30s Hold Intermission
  const holdP = waitForMessage(hostWs, (m) => m.type === 'INTERMISSION_HOLD' && m.seconds === 30 && m.from === 'Diana');
  guestWs.send(JSON.stringify({ type: 'HOLD_INTERMISSION', seconds: 30 }));
  await holdP;
});



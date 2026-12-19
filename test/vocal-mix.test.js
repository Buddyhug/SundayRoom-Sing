'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
require('../public/js/vocal-mix');

class Media extends EventTarget {
  constructor(src) {
    super();
    this.src = src;
    this.currentTime = 0;
    this.playbackRate = 1;
    this.readyState = 4;
    this.paused = true;
  }
  async play() { this.paused = false; }
  pause() { this.paused = true; }
  removeAttribute(name) { delete this[name]; }
  load() {}
}

function node() {
  return {
    outputs: [],
    connect(target) { this.outputs.push(target); return target; },
    disconnect() { this.outputs = []; },
    gain: { value: 1, setTargetAtTime(value) { this.value = value; } }
  };
}

function mixer() {
  return new globalThis.StageVocalMix(new Media('song'), {
    createGain: node, createMediaElementSource: node, createIIRFilter: node,
    currentTime: 0, sampleRate: 48000, destination: node()
  });
}

test('Sing Stage keeps the stereo signal at unity and adjusts only the filtered center', () => {
  const mix = mixer();
  const [original, center] = mix.source.outputs;
  assert.equal(center.channelCount, 1);
  assert.equal(center.channelCountMode, 'explicit');
  assert.equal(center.outputs[0], mix.adjustment);
  assert.equal(mix.adjustment.outputs[0], original);
  for (const [level, gain] of [[100, 0], [40, -0.6], [-1, -1], [150, 0.5], [201, 0.5]]) {
    mix.setLevel(level);
    assert.equal(original.gain.value, 1);
    assert.equal(mix.adjustment.gain.value, gain);
  }
  mix.dispose();
  assert.deepEqual(mix.source.outputs, []);
});

test('Sing Stage stem mix follows the clock, keeps backing gain fixed and recovers on error', async (t) => {
  const oldAudio = globalThis.Audio;
  t.after(() => { globalThis.Audio = oldAudio; });
  globalThis.Audio = Media;
  const mix = mixer();
  let failed = false;
  mix.setLevel(0);
  mix.useStems({ instrumentalUrl: 'backing', vocalsUrl: 'vocals' }, () => { failed = true; });
  const { players, output, vocals } = mix.stems;
  assert.equal(vocals.gain.value, 0);
  assert.equal(output.gain.value, 0);
  mix.media.currentTime = 12;
  mix.media.playbackRate = 1.25;
  await mix.media.play();
  await mix.syncStems();
  assert.equal(mix.original.gain.value, 0);
  assert.ok(players.every((p) => !p.paused && p.currentTime === 12 && p.playbackRate === 1.25));
  mix.setLevel(145);
  assert.equal(vocals.gain.value, 1.45);
  assert.equal(output.gain.value, 1);
  mix.media.currentTime = 24;
  mix.media.dispatchEvent(new Event('timeupdate'));
  assert.ok(players.every((p) => p.currentTime === 24));
  mix.media.pause();
  mix.media.dispatchEvent(new Event('pause'));
  assert.ok(players.every((p) => p.paused));
  assert.equal(mix.original.gain.value, 0, 'resuming must not leak the original vocal');
  players[1].onerror();
  assert.equal(failed, true);
  assert.equal(mix.stems, null);
  assert.equal(mix.original.gain.value, 1);
  mix.dispose();
});

test('Sing Stage cancels a stem job if the song changes before the job ID arrives', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method, options.headers['X-SundayRoom-Session']]);
    return Response.json({ jobId: 'stem_1' });
  });
  const mix = mixer();
  const pending = mix.separate('lib_1', 'token', () => {});
  mix.dispose();
  await pending;
  assert.deepEqual(calls, [
    ['/api/stems/separate', 'POST', 'token'],
    ['/api/stems/stem_1', 'DELETE', 'token']
  ]);
});

test('TV Host Stage uses the recorded vocal level for local tracks and separated stems', (t) => {
  require('../public/js/audio-engine');
  const oldAudio = globalThis.Audio;
  t.after(() => { globalThis.Audio = oldAudio; });
  globalThis.Audio = Media;
  const audio = new globalThis.KaraokeAudioEngine();
  audio.ctx = { createGain: node, createMediaElementSource: node, createIIRFilter: node, currentTime: 0, sampleRate: 48000 };
  audio.musicGain = node();
  audio.loadMediaUrl('/media/lib_1');
  const mix = audio.backingMix;
  assert.equal(mix.original.outputs[0], audio.musicGain);
  audio.setVocalAssist(1.25);
  assert.equal(mix.adjustment.gain.value, 0.25);
  audio.loadSeparatedStems('vocals', 'instrumental');
  assert.deepEqual(mix.original.outputs, []);
  assert.equal(audio.vocalsStemGain.gain.value, 1.25);
  audio.setVocalAssist(0);
  assert.equal(audio.vocalsStemGain.gain.value, 0);
  assert.equal(audio.instrumentalStemGain.gain.value, 1);
});

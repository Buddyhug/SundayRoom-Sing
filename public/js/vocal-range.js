'use strict';

(function (global) {
  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const MIN_HZ = 65;
  const MAX_HZ = 1400;

  function empty() {
    return { lowHz: 0, highHz: 0, sampleCount: 0, updatedAt: '' };
  }

  function normalize(value) {
    const result = empty();
    if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
    const lowHz = Number(value.lowHz);
    const highHz = Number(value.highHz);
    const sampleCount = Number(value.sampleCount);
    if (Number.isFinite(lowHz) && Number.isFinite(highHz)
      && lowHz >= MIN_HZ && highHz <= MAX_HZ && lowHz <= highHz) {
      result.lowHz = Number(lowHz.toFixed(2));
      result.highHz = Number(highHz.toFixed(2));
    }
    if (Number.isFinite(sampleCount)) result.sampleCount = Math.max(0, Math.min(10000, Math.round(sampleCount)));
    if (typeof value.updatedAt === 'string' && value.updatedAt.length <= 40) result.updatedAt = value.updatedAt;
    if (!result.lowHz || !result.highHz) result.sampleCount = 0;
    return result;
  }

  function recordSample(value, hz, level = 1) {
    const range = normalize(value);
    const frequency = Number(hz);
    const inputLevel = Number(level);
    if (!Number.isFinite(frequency) || frequency < MIN_HZ || frequency > MAX_HZ
      || !Number.isFinite(inputLevel) || inputLevel < 0.08) {
      return { range, accepted: false, changed: false };
    }
    const wasEmpty = !range.lowHz || !range.highHz;
    const next = {
      ...range,
      lowHz: wasEmpty ? frequency : Math.min(range.lowHz, frequency),
      highHz: wasEmpty ? frequency : Math.max(range.highHz, frequency),
      sampleCount: Math.min(10000, range.sampleCount + 1),
      updatedAt: new Date().toISOString()
    };
    const changed = wasEmpty || next.lowHz !== range.lowHz || next.highHz !== range.highHz;
    next.lowHz = Number(next.lowHz.toFixed(2));
    next.highHz = Number(next.highHz.toFixed(2));
    return { range: next, accepted: true, changed };
  }

  function noteForFrequency(hz) {
    const frequency = Number(hz);
    if (!Number.isFinite(frequency) || frequency < MIN_HZ || frequency > MAX_HZ) return '--';
    const midi = Math.round(69 + 12 * Math.log2(frequency / 440));
    return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
  }

  function describe(value) {
    const range = normalize(value);
    if (!range.sampleCount || !range.lowHz || !range.highHz) {
      return { label: 'Not measured', detail: 'Sing a few clear notes with the phone mic enabled.' };
    }
    if (range.sampleCount < 3) {
      return { label: 'Calibrating', detail: `${range.sampleCount} clear sample${range.sampleCount === 1 ? '' : 's'} · keep singing a few notes.` };
    }
    return {
      label: `${noteForFrequency(range.lowHz)}–${noteForFrequency(range.highHz)}`,
      detail: `${Math.round(range.lowHz)}–${Math.round(range.highHz)} Hz · ${range.sampleCount} clear samples`
    };
  }

  const api = { empty, normalize, recordSample, noteForFrequency, describe };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.KaraokeVocalRange = api;
})(typeof window !== 'undefined' ? window : globalThis);

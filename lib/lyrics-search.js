'use strict';

const crypto = require('node:crypto');

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_LYRIC_BYTES = 32 * 1024;
const LANGUAGES = { en: 'English', es: 'Spanish', fil: 'Filipino' };

// LRCLIB doesn't tag languages. Count distinct common words so a repeated
// chorus or a single borrowed word can't decide the language on its own.
function guessLanguage(text) {
  const words = new Set(text.toLowerCase().match(/\p{L}+/gu));
  const count = (list) => list.split(' ').filter((word) => words.has(word)).length;
  const en = count('the and of for to this that in with on my your you me i we he she it is are am was will all just can do be love when like never have now here');
  const es = count('el la los las de del en con por para una un mi mis tu tus te tú yo se nos que qué es soy eres está como cuando no más amor corazón quiero todo nunca aquí sin esta bien');
  const fil = count('ang mga at sa ng ay ako akong ikaw ka ko mo siya tayo kita aking iyong akin mahal na nang para hindi lang ba kung man sana pag ibig walang puso buhay ito yun pa naman kahit lahat bakit dahil kailan isang');
  const [best, next] = Object.entries({ en, es, fil }).sort((a, b) => b[1] - a[1]);
  if (best[1] >= 3 && best[1] >= next[1] * 1.5) return best[0];
  return '';
}

function cleanMetadata(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'")
    .replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLength);
}

async function fetchLyrics(url, fetchImpl) {
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'SundayRoom Sing/10.0.0' },
    signal: AbortSignal.timeout(8000),
    redirect: 'error'
  });
  if (!response.ok) throw new Error('Lyrics provider unavailable');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_RESPONSE_BYTES) throw new Error('Lyrics response too large');
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!Array.isArray(data)) throw new Error('Invalid lyrics response');
  return data;
}

function createLyricsSearch({ parseLrc, sanitizeText, fetchImpl = globalThis.fetch }) {
  const selections = new Map();
  const active = new Set();

  function prepare(row) {
    if (!row || row.instrumental || typeof row.trackName !== 'string') return null;
    const usable = (text) => typeof text === 'string' && Buffer.byteLength(text) <= MAX_LYRIC_BYTES;
    const lines = usable(row.syncedLyrics) ? parseLrc(row.syncedLyrics).lines : [];
    // Search results contain timing, but no measured pitch reference.
    for (const line of lines) delete line.targetHz;
    const plainLyrics = !lines.length && usable(row.plainLyrics)
      ? row.plainLyrics.split(/\r?\n/).map((line) => sanitizeText(line, 220)).join('\n').trim()
      : '';
    const text = plainLyrics || lines.map((line) => line.text).join('\n');
    if (!text || lines.length > 600 || Buffer.byteLength(JSON.stringify(lines)) > 128 * 1024) return null;
    const detected = guessLanguage(text);
    return {
      title: cleanMetadata(row.trackName, 120),
      artist: cleanMetadata(row.artistName, 80),
      album: cleanMetadata(row.albumName, 100),
      duration: Number.isFinite(row.duration) && row.duration > 0 ? Math.round(row.duration) : 0,
      detected,
      timed: lines.length > 0,
      preview: text.split('\n').filter(Boolean).slice(0, 3).join('\n').slice(0, 240),
      lyrics: { lines, plainLyrics, language: LANGUAGES[detected] || '' }
    };
  }

  async function search(roomCode, trackId, { title, artist, language }) {
    if (active.has(roomCode) || active.size >= 4) return null;
    const url = new URL('https://lrclib.net/api/search');
    url.searchParams.set('track_name', title);
    if (artist) url.searchParams.set('artist_name', artist);
    active.add(roomCode);
    try {
      const rows = await fetchLyrics(url, fetchImpl);
      const seen = new Set();
      const matches = rows.slice(0, 20).map(prepare).filter((item) => {
        if (!item || (language && item.detected && item.detected !== language)) return false;
        const key = JSON.stringify([item.title, item.artist, item.duration, item.lyrics]);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const rank = (item) => Number(item.timed) + (language && item.detected === language ? 2 : 0);
      matches.sort((a, b) => rank(b) - rank(a));
      // Only a server-issued choice for this exact room and track can be saved.
      return matches.slice(0, 10).map(({ lyrics, ...summary }) => {
        const key = crypto.randomBytes(16).toString('hex');
        if (selections.size >= 100) selections.delete(selections.keys().next().value);
        selections.set(key, { roomCode, trackId, lyrics, expires: Date.now() + 10 * 60_000 });
        return { ...summary, key };
      });
    } finally {
      active.delete(roomCode);
    }
  }

  function getSelection(key, roomCode, trackId) {
    const item = selections.get(key);
    if (!item || item.expires <= Date.now() || item.roomCode !== roomCode || item.trackId !== trackId) return null;
    return item.lyrics;
  }

  return { search, getSelection };
}

module.exports = { createLyricsSearch };

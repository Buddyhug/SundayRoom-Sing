'use strict';

const {
  MAX_LRC_BYTES,
  MAX_LRC_LINES,
  MAX_LRC_WORDS_PER_LINE
} = require('./library');

const PROFANITY_LIST = [
  'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'damn', 'crap', 'dick', 'piss', 'cunt', 'slut', 'whore'
];

/**
 * Sanitize user-supplied text: strip HTML tags, control chars, cap length,
 * and mask profanity with asterisks.
 */
function sanitizeText(input, maxLen = 160) {
  if (input === null || input === undefined) return '';
  let text = String(input)
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (text.length > maxLen) {
    text = text.slice(0, maxLen).trim();
  }

  for (const bad of PROFANITY_LIST) {
    const regex = new RegExp(`\\b${bad}\\b`, 'gi');
    text = text.replace(regex, (m) => m[0] + '*'.repeat(Math.max(2, m.length - 1)));
  }

  return text;
}

/**
 * Parse standard .lrc timed lyrics text into structured metadata and timed lines.
 * Supports [ti:...], [ar:...], [mm:ss.xx] or [mm:ss], and optional [A]/[B]/[ALL] duet markers.
 */
function parseLrc(lrcText) {
  const result = {
    title: '',
    artist: '',
    lines: []
  };
  if (!lrcText || typeof lrcText !== 'string') return result;

  const rawLines = lrcText.slice(0, MAX_LRC_BYTES).split(/\r?\n/).slice(0, MAX_LRC_LINES);
  const timeTagRegex = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  const metaRegex = /^\[(ti|ar|al|by):([^\]]*)\]$/i;

  for (const raw of rawLines) {
    if (result.lines.length >= MAX_LRC_LINES) break;
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const metaMatch = trimmed.match(metaRegex);
    if (metaMatch) {
      const key = metaMatch[1].toLowerCase();
      const val = sanitizeText(metaMatch[2], 120);
      if (key === 'ti') result.title = val;
      if (key === 'ar') result.artist = val;
      continue;
    }

    const timestamps = [];
    let match;
    timeTagRegex.lastIndex = 0;
    while ((match = timeTagRegex.exec(trimmed)) !== null && timestamps.length < 8) {
      const mins = parseInt(match[1], 10);
      const secs = parseInt(match[2], 10);
      const fracRaw = match[3] || '0';
      const frac = fracRaw.length === 3
        ? parseInt(fracRaw, 10) / 1000
        : fracRaw.length === 2
          ? parseInt(fracRaw, 10) / 100
          : parseInt(fracRaw, 10) / 10;
      timestamps.push(Number((mins * 60 + secs + frac).toFixed(2)));
    }

    if (timestamps.length === 0) continue;

    let lyricBody = trimmed.replace(timeTagRegex, '').trim();
    let part = 'ALL';
    const partMatch = lyricBody.match(/^\[(A|B|ALL)\]\s*/i);
    if (partMatch) {
      part = partMatch[1].toUpperCase();
      lyricBody = lyricBody.slice(partMatch[0].length).trim();
    }

    // Parse optional Enhanced LRC inline word timestamps: <mm:ss.xx>word
    const wordTagRegex = /<(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?>/g;
    let words = null;
    if (wordTagRegex.test(lyricBody)) {
      wordTagRegex.lastIndex = 0;
      words = [];
      const matches = [];
      let wm;
      while ((wm = wordTagRegex.exec(lyricBody)) !== null && matches.length < MAX_LRC_WORDS_PER_LINE) {
        const mins = parseInt(wm[1], 10);
        const secs = parseInt(wm[2], 10);
        const fracRaw = wm[3] || '0';
        const frac = fracRaw.length === 3
          ? parseInt(fracRaw, 10) / 1000
          : fracRaw.length === 2
            ? parseInt(fracRaw, 10) / 100
            : parseInt(fracRaw, 10) / 10;
        matches.push({
          time: Number((mins * 60 + secs + frac).toFixed(2)),
          index: wm.index,
          end: wm.index + wm[0].length
        });
      }
      for (let i = 0; i < matches.length; i++) {
        const start = matches[i].end;
        const end = i + 1 < matches.length ? matches[i + 1].index : lyricBody.length;
        const wText = sanitizeText(lyricBody.slice(start, end), 80);
        if (wText) words.push({ time: matches[i].time, text: wText });
      }
      lyricBody = lyricBody.replace(wordTagRegex, ' ');
    }

    const cleanLyric = sanitizeText(lyricBody, 220);
    if (!cleanLyric) continue;

    for (const t of timestamps) {
      if (result.lines.length >= MAX_LRC_LINES) break;
      const lineObj = {
        time: t,
        part,
        targetHz: 392 + ((Math.round(t) * 37) % 180),
        text: cleanLyric
      };
      if (words && words.length > 0) lineObj.words = words;
      result.lines.push(lineObj);
    }
  }

  result.lines.sort((a, b) => a.time - b.time);
  return result;
}

/**
 * Fair round-robin queue sorter: groups queued entries by singer (guestId or singerName)
 * preserving first-appearance turn order and interleaving rounds so no single singer
 * monopolizes consecutive stage slots.
 */
function buildRoundRobinQueue(queue) {
  if (!Array.isArray(queue) || queue.length <= 1) {
    return Array.isArray(queue) ? [...queue] : [];
  }

  const buckets = new Map();
  const singerOrder = [];

  for (const item of queue) {
    const key = (item.guestId || item.singerName || 'anonymous').toLowerCase();
    if (!buckets.has(key)) {
      buckets.set(key, []);
      singerOrder.push(key);
    }
    buckets.get(key).push(item);
  }

  const sorted = [];
  let remaining = true;
  while (remaining) {
    remaining = false;
    for (const key of singerOrder) {
      const list = buckets.get(key);
      if (list && list.length > 0) {
        sorted.push(list.shift());
        if (list.length > 0) remaining = true;
      }
    }
  }

  return sorted;
}

function generateRoomCode(existingCodes) {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (let attempt = 0; attempt < 200; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += letters[Math.floor(Math.random() * letters.length)];
    }
    if (!existingCodes.has(code)) return code;
  }
  return 'GOLD';
}

function generateMcLine(style, entry) {
  const singer = entry.singerName || 'The Headliner';
  const title = entry.title || 'that track';
  const parsedScore = Number(entry.score);
  const score = Number.isFinite(parsedScore) ? parsedScore : null;
  const scoreText = score === null ? 'unscored' : `${score}`;
  const hype = Number(entry.hype || 0);

  if (style === 'roast') {
    if (score !== null && score >= 90) {
      return `${singer} actually nailed "${title}" (${score} pts) — who swapped their mic for studio autotune?!`;
    }
    if (score !== null && score >= 75) {
      return `${singer} survived "${title}" with ${score} pts — the neighbors only called twice!`;
    }
    return score === null
      ? `${singer} brought the room to life with "${title}" — crowd energy only, no score recorded.`
      : `${singer} turned "${title}" into experimental jazz (${score} pts). Bold artistic choices were made!`;
  }

  if (style === 'hype') {
    return hype >= 90
      ? `ABSOLUTE ARENA MELTDOWN! ${singer} tore the roof off "${title}" at ${hype}% hype — ENCORE TIME!`
      : `MAKE SOME NOISE FOR ${singer.toUpperCase()}! ${scoreText} on "${title}" and the crowd is ELECTRIC!`;
  }

  // Default: 'toast'
  if (score !== null && score >= 90) {
    return `Raise a glass to ${singer}! Pure gold performance on "${title}" with a towering ${score} points!`;
  }
  return score === null
    ? `Cheers to ${singer} for bringing heart and living-room magic to "${title}" (${hype}% crowd hype)!`
    : `Cheers to ${singer} for bringing heart and living-room magic to "${title}" (${score} pts, ${hype}% hype)!`;
}

function computeSuperlatives(room) {
  const history = room.history || [];
  const guests = Object.values(room.guests || {});
  const superlatives = [];

  if (history.length > 0) {
    const scoredHistory = history.filter((entry) => typeof entry.pitchAccuracy === 'number' && Number.isFinite(entry.pitchAccuracy));
    const bestPitch = [...scoredHistory].sort((a, b) => b.pitchAccuracy - a.pitchAccuracy)[0];
    if (bestPitch) {
      superlatives.push({
        award: 'Pitch Perfectionist',
        winner: bestPitch.singerName,
        detail: `${bestPitch.pitchAccuracy || 0}% pitch accuracy on "${bestPitch.title}"`
      });
    }

    const bestHype = [...history].sort((a, b) => (b.hype || 0) - (a.hype || 0))[0];
    if (bestHype) {
      superlatives.push({
        award: 'Crowd Ignition Award',
        winner: bestHype.singerName,
        detail: `${bestHype.hype || 0}% peak room hype during "${bestHype.title}"`
      });
    }

    const songCounts = {};
    for (const h of history) {
      songCounts[h.singerName] = (songCounts[h.singerName] || 0) + 1;
    }
    const topIronLungs = Object.entries(songCounts).sort((a, b) => b[1] - a[1])[0];
    if (topIronLungs) {
      superlatives.push({
        award: 'Iron Lungs MVP',
        winner: topIronLungs[0],
        detail: `Headlined ${topIronLungs[1]} song${topIronLungs[1] === 1 ? '' : 's'} on stage`
      });
    }
  }

  if (guests.length > 0) {
    const topSaboteur = [...guests].sort((a, b) => (b.sabotagesUsed || 0) - (a.sabotagesUsed || 0))[0];
    if (topSaboteur && (topSaboteur.sabotagesUsed || 0) > 0) {
      superlatives.push({
        award: 'Chaos Architect',
        winner: topSaboteur.name,
        detail: `Dropped ${topSaboteur.sabotagesUsed} sabotage card${topSaboteur.sabotagesUsed === 1 ? '' : 's'}`
      });
    }

    const topPoints = [...guests].sort((a, b) => (b.points || 0) - (a.points || 0))[0];
    if (topPoints) {
      superlatives.push({
        award: 'Party Points Mogul',
        winner: topPoints.name,
        detail: `Banked ${topPoints.points || 0} Party Points`
      });
    }
  }

  return superlatives;
}

module.exports = {
  PROFANITY_LIST,
  buildRoundRobinQueue,
  computeSuperlatives,
  generateMcLine,
  generateRoomCode,
  parseLrc,
  sanitizeText
};

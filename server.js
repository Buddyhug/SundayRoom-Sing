'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const express = require('express');
const { WebSocketServer } = require('ws');
const { startMdnsResponder } = require('./lib/mdns');
const { getOrCreateCert } = require('./lib/self-signed');
const {
  MAX_LRC_BYTES,
  MAX_LRC_LINES,
  MAX_LRC_WORDS_PER_LINE,
  isPathInside,
  scanLocalLibrary,
  toPublicTrack
} = require('./lib/library');
const { extractZipEntry } = require('./lib/zip-read');
const { createDownloadManager } = require('./lib/downloader');
const { createSessionManager } = require('./lib/session-auth');
const { CATALOG } = require('./lib/catalog');
const { PERSISTENCE_VERSION, readPersistedJson, writeJsonAtomically } = require('./lib/persistence');
const {
  buildRoundRobinQueue,
  computeSuperlatives,
  generateMcLine,
  generateRoomCode,
  parseLrc,
  sanitizeText
} = require('./lib/karaoke-utils');
const {
  WS_ACTION_FIELDS,
  WS_MESSAGE_TYPES,
  hasOwn,
  normalizeVocalRangeSnapshot,
  validateWsMessage
} = require('./lib/ws-validation');

const VERSION = '10.0.0';
const COOLDOWN_MS = 30_000;
const MAX_WS_PAYLOAD_BYTES = 128 * 1024;
const MAX_WS_MESSAGES_PER_SECOND = 120;
const MAX_STEM_JOBS = 50;
const MAX_CONCURRENT_STEM_JOBS = 2;
const LIGHT_CUE_WEBHOOK_TIMEOUT_MS = 1500;

const ALLOWED_AVATARS = new Set(['🎤', '🎸', '👑', '🌟', '🔥', '🎧', '🦊', '🚀', '⚡', '🎷']);
const ALLOWED_BADGE_COLORS = new Set(['gold', 'coral', 'teal', 'emerald', 'amber']);
const GIFT_AVATARS = new Set(['🎁', '💖', '🌟', '👑', '🎤', '🌹', '✨']);
const ALLOWED_REACTIONS = new Set(['🔥', '🎤', '👏', '🎸', '💃', '🏆', '⭐', '🎉']);

const SABOTAGE_COSTS = {
  AIRHORN: 20,
  BLACKOUT: 35,
  MIRROR: 30,
  SPEED_UP: 35,
  CHIPMUNK: 35,
  RADIO_EDIT: 25,
  ROLE_SWAP: 25
};

const HYPE_REWARDS = {
  FIRE: 10,
  AIR_GUITAR: 10,
  CHAIR_TURN: 10,
  JOIN_STAGE: 15,
  MADLIB: 10,
  RHYTHM_HIT: 2,
  REACTION_BURST: 2,
  CHOIR_SWELL: 15,
  QUEUE_SONG: 15,
  DEDICATION: 5
};

const TRIVIA_BANK = Object.freeze([
  { question: 'What does BPM measure in a song?', choices: ['Beats per minute', 'Bass pressure modulation', 'Backing playback memory', 'Band pitch meter'], answerIndex: 0 },
  { question: 'Which file format is commonly used for timed karaoke lyrics?', choices: ['LRC', 'PNG', 'CSV', 'EXE'], answerIndex: 0 },
  { question: 'What does CD+G add to compatible audio?', choices: ['Synchronized graphics', 'Cloud accounts', 'Extra microphones', 'Automatic scoring'], answerIndex: 0 },
  { question: 'Which SundayRoom screen owns playback authority?', choices: ['Host Stage', 'Guest Remote', 'Profile screen', 'Recap poster'], answerIndex: 0 },
  { question: 'Which mode is designed to keep a party supportive and unscored?', choices: ['Christmas Cozy', 'Battle', 'Hot Potato', 'Blind Audition'], answerIndex: 0 },
  { question: 'What does a fair round-robin queue protect?', choices: ['Singer rotation', 'Microphone batteries', 'Video resolution', 'Internet bandwidth'], answerIndex: 0 }
]);

const MUSIC_TRIVIA_BANK = Object.freeze([
  { question: 'Which instrument traditionally has 88 keys?', choices: ['Guitar', 'Piano', 'Violin', 'Drums'], answerIndex: 1 },
  { question: 'What does BPM measure in music?', choices: ['Beats per minute', 'Bass pressure modulation', 'Backing playback memory', 'Band pitch meter'], answerIndex: 0 },
  { question: 'What is a group of three or more notes played together called?', choices: ['A rest', 'A cadence', 'A chord', 'A bridge'], answerIndex: 2 },
  { question: 'What is a bridge usually used for in a song?', choices: ['Tuning the microphone', 'Repeating the intro exactly', 'Counting the audience', 'Adding a contrasting section'], answerIndex: 3 },
  { question: 'What is the chorus of a song?', choices: ['A repeated section that often carries the hook', 'The final microphone check', 'A silent pause', 'The album cover'], answerIndex: 0 },
  { question: 'Which instrument commonly has frets and six strings?', choices: ['Trumpet', 'Guitar', 'Flute', 'Cello'], answerIndex: 1 },
  { question: 'What does a cappella mean?', choices: ['Played very loudly', 'Sung in a foreign language', 'Voices without instrumental accompaniment', 'Played only on a piano'], answerIndex: 2 },
  { question: 'What is a duet?', choices: ['A song with no chorus', 'A solo with an echo', 'A four-part harmony', 'A performance by two singers or musicians'], answerIndex: 3 }
]);

const CROWD_EVENTS = new Set([
  'FIRE', 'AIRHORN', 'BLACKOUT', 'MIRROR', 'SPEED_UP', 'CHIPMUNK',
  'JOIN_STAGE', 'RADIO_EDIT', 'MADLIB', 'ROLE_SWAP', 'CHAIR_TURN', 'AIR_GUITAR'
]);

const VALID_VIBES = new Set(['gold', 'club', 'lounge', 'arena', 'retro', 'neon-sunset', 'emerald-vip', 'christmas', 'colombia']);
const VALID_LIGHT_CUES = new Set(['off', 'warm', 'party', 'spotlight', 'cozy']);
const VALID_MC_STYLES = new Set(['toast', 'roast', 'hype']);
const HOST_ONLY_COMMANDS = new Set([
  'START_MEDLEY', 'IMPORT_PLAYLIST', 'ADVANCE_SONG', 'SONG_WRAPUP', 'SET_VIBE', 'SET_LIGHT_CUE',
  'TOGGLE_APPROVAL', 'APPROVE_SONG', 'REJECT_SONG', 'TOGGLE_MC_STYLE',
  'TOGGLE_BLIND_AUDITION', 'SPIN_HOT_POTATO', 'TOGGLE_HOT_POTATO',
  'TOGGLE_ACAPPELLA', 'TOGGLE_SIP', 'TOGGLE_BILINGUAL', 'CLEAR_MADLIBS',
  'TOGGLE_CROWD_EVENTS', 'TOGGLE_COZY_MODE', 'SET_ENCORE_SETTINGS', 'SET_GIFT_MODE', 'REVEAL_GIFT', 'ADD_GIFT_SONG', 'CLEAR_GIFT_QUEUE', 'REVEAL_GIFT_QUEUE', 'CALLOUT_PROMPT', 'PLAYBACK_UPDATE', 'MARK_FAVORITE', 'START_LYRIC_CHALLENGE', 'END_LYRIC_CHALLENGE', 'START_TRIVIA_ROUND', 'END_TRIVIA_ROUND', 'MOVE_QUEUE_ITEM'
]);

function normalizeGiftAvatar(value) {
  return GIFT_AVATARS.has(value) ? value : '🎁';
}

function normalizeGiftCountdown(value) {
  const seconds = Number(value);
  return [0, 5, 10, 15].includes(seconds) ? seconds : 0;
}

function getLanIp() {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

function createLightCueWebhook(options = {}) {
  const configuredUrl = options.lightCueWebhookUrl ?? process.env.SUNDAYROOM_LIGHT_CUE_WEBHOOK_URL;
  if (!configuredUrl || !String(configuredUrl).trim()) return null;
  const url = URL.canParse(configuredUrl) ? new URL(configuredUrl) : null;
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error('SUNDAYROOM_LIGHT_CUE_WEBHOOK_URL must be an HTTP or HTTPS URL without credentials or a fragment.');
  }
  const configuredToken = options.lightCueWebhookToken ?? process.env.SUNDAYROOM_LIGHT_CUE_WEBHOOK_TOKEN;
  const token = configuredToken ? String(configuredToken).trim() : '';
  return {
    configured: true,
    deliver(cue) {
      return new Promise((resolve) => {
        const body = JSON.stringify({ source: 'sundayroom', cue, sentAt: new Date().toISOString() });
        const transport = url.protocol === 'https:' ? https : http;
        const request = transport.request(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(body),
            ...(token ? { authorization: `Bearer ${token}` } : {})
          },
          timeout: LIGHT_CUE_WEBHOOK_TIMEOUT_MS
        }, (response) => {
          response.resume();
          response.on('end', () => resolve({ delivered: response.statusCode >= 200 && response.statusCode < 300 }));
        });
        request.on('timeout', () => request.destroy());
        request.on('error', () => resolve({ delivered: false }));
        request.end(body);
      });
    }
  };
}

function createPlaybackState(nowPlaying = null, revision = 0) {
  return {
    revision: Number.isInteger(revision) && revision >= 0 ? revision : 0,
    trackId: nowPlaying?.id || null,
    queueId: nowPlaying?.queueId || null,
    isPlaying: false,
    positionSec: 0,
    durationSec: Math.max(0, Number(nowPlaying?.durationSec || 0)),
    updatedAt: Date.now()
  };
}

function normalizePlaybackState(room) {
  const currentTrackId = room.nowPlaying?.id || null;
  const currentQueueId = room.nowPlaying?.queueId || null;
  const existing = room.playback;
  if (!existing || existing.trackId !== currentTrackId || existing.queueId !== currentQueueId) {
    room.playback = createPlaybackState(room.nowPlaying, Number(existing?.revision || 0) + 1);
  }
  return room.playback;
}

function createRoomState(code) {
  return {
    code,
    createdAt: new Date().toISOString(),
      vibe: 'gold',
      settings: {
        lightCue: 'off',
      approvalRequired: false,
      mcStyle: 'toast',
      blindAudition: false,
      hotPotato: false,
      acappella: false,
      sipCue: false,
      bilingual: true,
      crowdEventsEnabled: true,
      cozyMode: false,
      encore: { enabled: false, difficulty: 'Normal', tapMode: false }
    },
    gift: {
      enabled: false,
      revealed: false,
      honoreeName: '',
      honoreeAvatar: '🎁',
      welcome: '',
      dedication: '',
      countdownSec: 0,
      countdownEndsAt: 0,
      secretQueue: []
    },
    guests: {},
    queue: [],
    pendingQueue: [],
    nowPlaying: null,
    playback: createPlaybackState(),
    history: [],
    madLibs: [],
    dedications: [],
    skipVotes: [],
    chairsTurned: [],
    choirSwell: 0,
    hype: 50,
    hotPotatoHolder: null,
    battleVotes: { teamA: 0, teamB: 0 },
    bracket: {
      round: 1,
      contenders: [],
      winner: null
    },
    lastCallout: null,
    lastWrapup: null,
    lyricChallenge: null,
    triviaChallenge: null
  };
}

function publicText(value, maxLength, fallback = '') {
  if (value === null || value === undefined) return fallback;
  return String(value).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLength);
}

function publicNumber(value, min = -Infinity, max = Infinity, fallback = null) {
  if (value === null || value === undefined || value === '') return fallback;
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : fallback;
}

function publicQueueItem(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const output = toPublicTrack(item);
  output.queueId = publicText(item.queueId, 80);
  output.guestId = publicText(item.guestId, 64);
  output.singerName = publicText(item.singerName, 64, 'Singer');
  output.singerAvatar = publicText(item.singerAvatar, 16, '🎤');
  output.partnerName = publicText(item.partnerName, 64);
  output.mode = ['single', 'duet', 'multi'].includes(item.mode) ? item.mode : 'single';
  output.dedication = publicText(item.dedication, 240);
  output.mystery = item.mystery === true;
  output.team = item.team ? publicText(item.team, 40) : null;
  output.autoApproved = item.autoApproved === true;
  output.isLocalMedia = item.isLocalMedia === true;
  output.queuedAt = publicText(item.queuedAt, 64);
  return output;
}

function publicGuest(guest) {
  if (!guest || typeof guest !== 'object' || Array.isArray(guest)) return null;
  return {
    guestId: publicText(guest.guestId, 64),
    name: publicText(guest.name, 64, 'Singer'),
    avatar: publicText(guest.avatar, 16, '🎤'),
    badgeColor: publicText(guest.badgeColor, 24, 'gold'),
    points: publicNumber(guest.points, 0, 1000000, 0),
    lastFxAt: publicNumber(guest.lastFxAt, 0, Number.MAX_SAFE_INTEGER),
    sabotagesUsed: publicNumber(guest.sabotagesUsed, 0, 1000000, 0),
    hypeSent: publicNumber(guest.hypeSent, 0, 1000000, 0),
    joinedAt: publicText(guest.joinedAt, 64),
    online: guest.online === true
  };
}

function publicHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const vocalTwin = entry.vocalTwin && typeof entry.vocalTwin === 'object'
    ? {
        name: publicText(entry.vocalTwin.name, 64),
        matchPct: publicNumber(entry.vocalTwin.matchPct, 0, 100, null)
      }
    : null;
  return {
    queueId: publicText(entry.queueId, 80),
    roomCode: publicText(entry.roomCode, 10),
    title: publicText(entry.title, 160),
    artist: publicText(entry.artist, 120),
    singerName: publicText(entry.singerName, 64, 'Singer'),
    singerAvatar: publicText(entry.singerAvatar, 16, '🎤'),
    partnerName: publicText(entry.partnerName, 64),
    dedication: publicText(entry.dedication, 240),
    mode: ['single', 'duet', 'multi'].includes(entry.mode) ? entry.mode : 'single',
    score: entry.score === null || entry.score === undefined ? null : publicNumber(entry.score, 0, 100, null),
    hype: publicNumber(entry.hype, 0, 100, 0),
    pitchAccuracy: entry.pitchAccuracy === null || entry.pitchAccuracy === undefined
      ? null
      : publicNumber(entry.pitchAccuracy, 0, 100, null),
    measuredVocalScore: entry.measuredVocalScore === null || entry.measuredVocalScore === undefined
      ? null
      : publicNumber(entry.measuredVocalScore, 0, 100, null),
    pitchSamplesTotal: publicNumber(entry.pitchSamplesTotal, 0, 100000, 0),
    pitchSamplesHit: publicNumber(entry.pitchSamplesHit, 0, 100000, 0),
    heatmap: Array.isArray(entry.heatmap)
      ? entry.heatmap.slice(0, 16).map((value) => value === null ? null : publicNumber(value, 0, 100, null))
      : [],
    vocalTwin,
    scoringStatus: publicText(entry.scoringStatus, 32),
    autoEncore: entry.autoEncore === true,
    favoriteMoment: entry.favoriteMoment === true,
    completedAt: publicText(entry.completedAt, 64),
    mcLine: publicText(entry.mcLine, 300)
  };
}

function publicBracketEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  if (typeof entry.score !== 'number' || !Number.isFinite(entry.score)) return null;
  return {
    singerName: publicText(entry.singerName, 64, 'Singer'),
    song: publicText(entry.song, 160),
    score: publicNumber(entry.score, 0, 100, 0)
  };
}

function publicRoomState(room) {
  const settings = room?.settings || {};
  const guests = {};
  for (const [guestId, guest] of Object.entries(room?.guests || {}).slice(0, 500)) {
    const output = publicGuest({ ...guest, guestId: guest.guestId || guestId });
    if (output) guests[output.guestId || publicText(guestId, 64)] = output;
  }
  const bracket = room?.bracket || {};
  const publicSeed = (seed) => publicBracketEntry(seed);
  return {
    code: publicText(room?.code, 10),
    createdAt: publicText(room?.createdAt, 64),
    vibe: publicText(room?.vibe, 32, 'gold'),
    gift: {
      enabled: room?.gift?.enabled === true,
      revealed: room?.gift?.revealed === true,
      honoreeName: room?.gift?.revealed ? publicText(room?.gift?.honoreeName, 64) : '',
      honoreeAvatar: room?.gift?.revealed ? normalizeGiftAvatar(room?.gift?.honoreeAvatar) : '',
      welcome: room?.gift?.revealed ? publicText(room?.gift?.welcome, 240) : '',
      dedication: room?.gift?.revealed ? publicText(room?.gift?.dedication, 240) : '',
      countdownSec: room?.gift?.revealed ? normalizeGiftCountdown(room?.gift?.countdownSec) : 0,
      countdownEndsAt: room?.gift?.revealed ? publicNumber(room?.gift?.countdownEndsAt, 0, Number.MAX_SAFE_INTEGER, 0) : 0
    },
    settings: {
      approvalRequired: settings.approvalRequired === true,
      mcStyle: ['toast', 'hype', 'roast'].includes(settings.mcStyle) ? settings.mcStyle : 'toast',
      blindAudition: settings.blindAudition === true,
      hotPotato: settings.hotPotato === true,
      acappella: settings.acappella === true,
      sipCue: settings.sipCue === true,
      bilingual: settings.bilingual !== false,
      crowdEventsEnabled: settings.crowdEventsEnabled !== false,
      cozyMode: settings.cozyMode === true,
      lightCue: VALID_LIGHT_CUES.has(settings.lightCue) ? settings.lightCue : 'off',
      encore: {
        enabled: settings.encore?.enabled === true,
        difficulty: ['Easy', 'Normal', 'Expert'].includes(settings.encore?.difficulty) ? settings.encore.difficulty : 'Normal',
        tapMode: settings.encore?.tapMode === true
      }
    },
    guests,
    queue: (Array.isArray(room?.queue) ? room.queue : []).slice(0, 500).map(publicQueueItem).filter(Boolean),
    pendingQueue: (Array.isArray(room?.pendingQueue) ? room.pendingQueue : []).slice(0, 500).map(publicQueueItem).filter(Boolean),
    nowPlaying: publicQueueItem(room?.nowPlaying),
    playback: {
      revision: publicNumber(room?.playback?.revision, 0, Number.MAX_SAFE_INTEGER, 0),
      trackId: publicText(room?.playback?.trackId, 80),
      queueId: publicText(room?.playback?.queueId, 80),
      isPlaying: room?.playback?.isPlaying === true,
      positionSec: publicNumber(room?.playback?.positionSec, 0, 86400, 0),
      durationSec: publicNumber(room?.playback?.durationSec, 0, 86400, 0),
      updatedAt: publicNumber(room?.playback?.updatedAt, 0, Number.MAX_SAFE_INTEGER, Date.now())
    },
    history: (Array.isArray(room?.history) ? room.history : []).slice(-200).map(publicHistoryEntry).filter(Boolean),
    madLibs: (Array.isArray(room?.madLibs) ? room.madLibs : []).slice(-12).map((item) => ({
      id: publicText(item?.id, 80),
      target: publicText(item?.target, 64),
      replacement: publicText(item?.replacement, 64),
      by: publicText(item?.by, 64)
    })),
    dedications: (Array.isArray(room?.dedications) ? room.dedications : []).slice(0, 12).map((item) => ({
      id: publicText(item?.id, 80),
      from: publicText(item?.from, 64),
      text: publicText(item?.text, 240),
      sentAt: publicText(item?.sentAt, 64)
    })),
    activityFeed: (Array.isArray(room?.activityFeed) ? room.activityFeed : []).slice(-8).map((item) => ({
      id: publicText(item?.id, 40),
      who: publicText(item?.who, 48),
      avatar: publicText(item?.avatar, 16, '🎤'),
      text: publicText(item?.text, 140),
      at: publicNumber(item?.at, 0, Number.MAX_SAFE_INTEGER, Date.now())
    })),
    skipVotes: Array.isArray(room?.skipVotes) ? room.skipVotes.slice(0, 500).map((id) => publicText(id, 64)).filter(Boolean) : [],
    chairsTurned: Array.isArray(room?.chairsTurned) ? room.chairsTurned.slice(0, 500).map((name) => publicText(name, 64)).filter(Boolean) : [],
    choirSwell: publicNumber(room?.choirSwell, 0, 100, 0),
    hype: publicNumber(room?.hype, 0, 100, 50),
    hotPotatoHolder: room?.hotPotatoHolder && typeof room.hotPotatoHolder === 'object'
      ? {
          guestId: publicText(room.hotPotatoHolder.guestId, 64),
          name: publicText(room.hotPotatoHolder.name, 64),
          assignedAt: publicNumber(room.hotPotatoHolder.assignedAt, 0, Number.MAX_SAFE_INTEGER)
        }
      : null,
    battleVotes: {
      teamA: publicNumber(room?.battleVotes?.teamA, 0, 1000000, 0),
      teamB: publicNumber(room?.battleVotes?.teamB, 0, 1000000, 0)
    },
    bracket: {
      round: publicNumber(bracket.round, 1, 100, 1),
      contenders: Array.isArray(bracket.contenders) ? bracket.contenders.slice(0, 4).map(publicBracketEntry).filter(Boolean) : [],
      matchups: Array.isArray(bracket.matchups) ? bracket.matchups.slice(0, 4).map((matchup) => ({
        seedA: publicSeed(matchup?.seedA),
        seedB: publicSeed(matchup?.seedB)
      })) : [],
      winner: publicSeed(bracket.winner)
    },
    lastCallout: room?.lastCallout && typeof room.lastCallout === 'object'
      ? { prompt: publicText(room.lastCallout.prompt, 240), at: publicNumber(room.lastCallout.at, 0, Number.MAX_SAFE_INTEGER) }
      : null,
    lastWrapup: publicHistoryEntry(room?.lastWrapup),
    lyricChallenge: publicLyricChallenge(room?.lyricChallenge),
    triviaChallenge: publicTriviaChallenge(room?.triviaChallenge)
  };
}

function privateGiftState(room) {
  return {
    type: 'GIFT_STATE',
    gift: {
      enabled: room?.gift?.enabled === true,
      revealed: room?.gift?.revealed === true,
      honoreeName: publicText(room?.gift?.honoreeName, 64),
      honoreeAvatar: normalizeGiftAvatar(room?.gift?.honoreeAvatar),
      welcome: publicText(room?.gift?.welcome, 240),
      dedication: publicText(room?.gift?.dedication, 240),
      countdownSec: normalizeGiftCountdown(room?.gift?.countdownSec),
      countdownEndsAt: publicNumber(room?.gift?.countdownEndsAt, 0, Number.MAX_SAFE_INTEGER, 0),
      secretQueue: (Array.isArray(room?.gift?.secretQueue) ? room.gift.secretQueue : []).slice(0, 20).map((song) => ({
        id: publicText(song.id, 80),
        title: publicText(song.title, 160),
        artist: publicText(song.artist, 120),
        partnerName: publicText(song.partnerName, 64),
        mode: ['single', 'duet'].includes(song.mode) ? song.mode : 'single',
        dedication: publicText(song.dedication, 120),
        isLocalMedia: song.isLocalMedia === true
      }))
    }
  };
}

function revealGift(room) {
  room.gift.revealed = true;
  if (!Number.isFinite(Number(room.gift.countdownEndsAt)) || Number(room.gift.countdownEndsAt) <= 0) {
    const countdownSec = normalizeGiftCountdown(room.gift.countdownSec);
    room.gift.countdownEndsAt = countdownSec > 0 ? Date.now() + countdownSec * 1000 : 0;
  }
}

function publicLyricChallenge(challenge) {
  if (!challenge || typeof challenge !== 'object' || Array.isArray(challenge)) return null;
  return {
    roundId: publicText(challenge.roundId, 80),
    sourceTitle: publicText(challenge.sourceTitle, 160),
    prompt: publicText(challenge.prompt, 240),
    choices: Array.isArray(challenge.choices) ? challenge.choices.slice(0, 4).map((choice) => publicText(choice, 240)) : [],
    endsAt: publicNumber(challenge.endsAt, 0, Number.MAX_SAFE_INTEGER),
    answeredCount: challenge.answers && typeof challenge.answers === 'object'
      ? Object.keys(challenge.answers).length
      : 0
  };
}

function publicTriviaChallenge(challenge) {
  if (!challenge || typeof challenge !== 'object' || Array.isArray(challenge)) return null;
  return {
    roundId: publicText(challenge.roundId, 80),
    category: challenge.category === 'music' ? 'music' : 'party',
    question: publicText(challenge.question, 240),
    choices: Array.isArray(challenge.choices) ? challenge.choices.slice(0, 4).map((choice) => publicText(choice, 120)) : [],
    endsAt: publicNumber(challenge.endsAt, 0, Number.MAX_SAFE_INTEGER),
    answeredCount: challenge.answers && typeof challenge.answers === 'object'
      ? Object.keys(challenge.answers).length
      : 0
  };
}

function createServerInstance(options = {}) {
  const configuredGuestOrigin = options.guestOrigin ?? process.env.SUNDAYROOM_GUEST_ORIGIN;
  let guestOrigin = null;
  if (configuredGuestOrigin) {
    const url = URL.canParse(configuredGuestOrigin) ? new URL(configuredGuestOrigin) : null;
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.href !== `${url.origin}/`) {
      throw new Error('SUNDAYROOM_GUEST_ORIGIN must be an HTTP or HTTPS origin, for example http://192.168.1.234:3100');
    }
    guestOrigin = url.origin;
  }
  const dataDir = options.dataDir || path.join(__dirname, 'data');
  const roomsFile = path.join(dataDir, 'rooms.json');
  const profilesFile = path.join(dataDir, 'profiles.json');
  const hofFile = path.join(dataDir, 'hall-of-fame.json');
  const enableExperimentalFeatures = options.enableExperimentalFeatures === true;
  const allowUnverifiedScoring = options.allowUnverifiedScoring === true;
  const lightCueWebhook = createLightCueWebhook(options);
  const sessions = createSessionManager({ dataDir });
  const startedAt = Date.now();

  fs.mkdirSync(dataDir, { recursive: true });

  const state = {
    rooms: new Map(),
    profiles: new Map(),
    hallOfFame: []
  };

  // Load persisted state if present
  try {
    const loaded = readPersistedJson(roomsFile);
    if (loaded) {
      const parsed = loaded.value;
      if (parsed && typeof parsed === 'object') {
        for (const [code, r] of Object.entries(parsed)) {
          normalizePlaybackState(r);
          state.rooms.set(code, r);
        }
      }
      if (loaded.recovered) console.warn('[karaoke-mvp] Recovered rooms.json from backup.');
    }
  } catch (err) {
    console.warn('[karaoke-mvp] Could not load data/rooms.json or its backup:', err.message);
  }

  try {
    const loaded = readPersistedJson(profilesFile);
    if (loaded) {
      const parsed = loaded.value;
      if (parsed && typeof parsed === 'object') {
        for (const [gid, p] of Object.entries(parsed)) {
          state.profiles.set(gid, p && typeof p === 'object' ? { ...p, vocalRange: normalizeVocalRangeSnapshot(p.vocalRange) } : p);
        }
      }
      if (loaded.recovered) console.warn('[karaoke-mvp] Recovered profiles.json from backup.');
    }
  } catch (err) {
    console.warn('[karaoke-mvp] Could not load data/profiles.json or its backup:', err.message);
  }

  try {
    const loaded = readPersistedJson(hofFile);
    if (loaded) {
      const parsed = loaded.value;
      if (Array.isArray(parsed)) state.hallOfFame = parsed;
      if (loaded.recovered) console.warn('[karaoke-mvp] Recovered hall-of-fame.json from backup.');
    }
  } catch (err) {
    console.warn('[karaoke-mvp] Could not load data/hall-of-fame.json or its backup:', err.message);
  }

  function persistRooms() {
    try {
      const obj = {};
      for (const [code, room] of state.rooms.entries()) {
        obj[code] = room;
      }
      writeJsonAtomically(roomsFile, obj);
    } catch (err) {
      console.error('[karaoke-mvp] Failed persisting rooms.json:', err.message);
    }
  }

  const playbackPersistedAt = new Map();

  function persistPlaybackState(code, force = false) {
    const now = Date.now();
    const lastPersisted = playbackPersistedAt.get(code) || 0;
    if (!force && now - lastPersisted < 5000) return;
    persistRooms();
    playbackPersistedAt.set(code, now);
  }

  function persistProfiles() {
    try {
      const obj = {};
      for (const [gid, prof] of state.profiles.entries()) {
        obj[gid] = prof;
      }
      writeJsonAtomically(profilesFile, obj);
    } catch (err) {
      console.error('[karaoke-mvp] Failed persisting profiles.json:', err.message);
    }
  }

  function persistHallOfFame() {
    try {
      writeJsonAtomically(hofFile, state.hallOfFame);
    } catch (err) {
      console.error('[karaoke-mvp] Failed persisting hall-of-fame.json:', err.message);
    }
  }

  function recordHallOfFame(entry) {
    state.hallOfFame.push(entry);
    state.hallOfFame.sort((a, b) => (b.score || 0) - (a.score || 0) || (b.hype || 0) - (a.hype || 0));
    state.hallOfFame = state.hallOfFame.slice(0, 25);
    persistHallOfFame();
  }

  const stemsDir = path.join(dataDir, 'stems');
  fs.mkdirSync(stemsDir, { recursive: true });
  const stemJobs = new Map();

  function safeDisplayFilename(value) {
    const leafName = String(value || 'track.wav').split(/[\\/]/).pop();
    return sanitizeText(leafName, 80) || 'track.wav';
  }

  function publicDownloadJob(job) {
    return {
      jobId: job.jobId,
      mode: job.mode,
      status: job.status,
      progress: job.progress,
      title: sanitizeText(job.title || '', 120),
      roomCode: job.roomCode,
      track: job.track ? toPublicTrack(job.track) : null,
      requiresHostApproval: job.requiresHostApproval === true,
      error: job.status === 'cancelled'
        ? 'The download was cancelled.'
        : job.status === 'error' ? 'The download could not be completed.' : null,
      createdAt: job.createdAt
    };
  }

  function publicStemJob(job) {
    const ready = job.status === 'ready' && job.accessToken;
    return {
      jobId: job.jobId,
      filename: job.filename,
      status: job.status,
      engine: job.engine,
      vocalsUrl: ready ? `/stems/${encodeURIComponent(job.jobId)}/vocals.wav?access=${encodeURIComponent(job.accessToken)}` : null,
      instrumentalUrl: ready ? `/stems/${encodeURIComponent(job.jobId)}/instrumental.wav?access=${encodeURIComponent(job.accessToken)}` : null,
      error: job.status === 'cancelled'
        ? 'The stem job was cancelled.'
        : job.status === 'error' ? 'The stem worker could not complete this job.' : null,
      createdAt: job.createdAt
    };
  }

  function removeStemJobFiles(job) {
    try { fs.rmSync(path.join(stemsDir, job.jobId), { recursive: true, force: true }); } catch {}
  }

  const songsDir = options.songsDir || process.env.SONGS_DIR || path.join(__dirname, 'songs');
  fs.mkdirSync(songsDir, { recursive: true });
  let localLibrary = scanLocalLibrary(songsDir, parseLrc);
  let localLibraryUpdatedAt = Date.now();

  function rescanLibrary() {
    localLibrary = scanLocalLibrary(songsDir, parseLrc);
    localLibraryUpdatedAt = Date.now();
    return localLibrary;
  }

  function getPublicLibraryTracks() {
    return localLibrary.tracks.map(toPublicTrack);
  }

  function resolveSafeLibraryPath(candidatePath) {
    if (!localLibrary.rootPath || typeof candidatePath !== 'string') return null;
    try {
      const realPath = fs.realpathSync(candidatePath);
      if (!isPathInside(localLibrary.rootPath, realPath) || !fs.statSync(realPath).isFile()) return null;
      return realPath;
    } catch {
      return null;
    }
  }

  const downloader = createDownloadManager({
    songsDir,
    onTrackDownloaded: ({ finalPath, roomCode, singerName, autoQueue, requesterRole, requesterGuestId, requiresHostApproval }) => {
      rescanLibrary();
      let matched = null;
      if (finalPath) {
        const normFinal = path.resolve(finalPath);
        for (const item of localLibrary.byId.values()) {
          if (path.resolve(item.fullPath) === normFinal) {
            matched = toPublicTrack(item);
            break;
          }
        }
      }
      if (autoQueue && matched && roomCode && state.rooms.has(roomCode)) {
        const room = state.rooms.get(roomCode);
        enqueueSong(room, {
          queueId: 'q_' + crypto.randomBytes(5).toString('hex'),
          ...matched,
          isLocalMedia: true,
          guestId: requesterGuestId || 'downloader',
          singerName: sanitizeText(singerName || 'Download Request', 32),
          partnerName: '',
          mode: 'single',
          dedication: 'Downloaded via yt-dlp',
          mystery: false,
          autoApproved: requesterRole === 'host',
          requiresHostApproval: requiresHostApproval === true,
          queuedAt: new Date().toISOString()
        });
        persistRooms();
      }
      for (const code of state.rooms.keys()) {
        broadcastRoomState(code, { includeLibrary: true });
      }
      return matched;
    }
  });

  function resolveStemPythonBin() {
    const venvWin = path.join(__dirname, 'stem-worker', '.venv', 'Scripts', 'python.exe');
    const venvUnix = path.join(__dirname, 'stem-worker', '.venv', 'bin', 'python');
    if (fs.existsSync(venvWin)) return venvWin;
    if (fs.existsSync(venvUnix)) return venvUnix;
    return process.platform === 'win32' ? 'python' : 'python3';
  }

  const stemWorkerBin = options.stemWorkerBin || resolveStemPythonBin();
  const stemWorkerScript = options.stemWorkerScript || path.join(__dirname, 'stem-worker', 'separate.py');

  function cancelStemJob(job) {
    if (!job || job.status !== 'processing') return false;
    job.status = 'cancelled';
    job.error = 'The stem job was cancelled.';
    if (job.child && !job.child.killed) {
      try { job.child.kill(); } catch {}
    } else {
      removeStemJobFiles(job);
    }
    return true;
  }

  const app = express();
  app.use(express.json({ limit: '45mb' }));
  app.get('/favicon.ico', (req, res) => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0c0e12"/><circle cx="32" cy="24" r="10" fill="#f5b841"/><rect x="27" y="34" width="10" height="16" rx="4" fill="#f7f5f0"/><rect x="21" y="50" width="22" height="4" rx="2" fill="#2ec4b6"/></svg>';
    res.type('image/svg+xml').send(svg);
  });
  app.get('/stems/:jobId/:fileName', (req, res) => {
    if (!enableExperimentalFeatures) return res.status(404).json({ error: 'Stem separation is disabled in the milestone-one build.' });
    const job = stemJobs.get(req.params.jobId);
    const fileName = req.params.fileName;
    if (!job || job.status !== 'ready' || req.query.access !== job.accessToken || !['vocals.wav', 'instrumental.wav'].includes(fileName)) {
      return res.status(404).json({ error: 'Stem file not found' });
    }
    const filePath = path.join(stemsDir, job.jobId, fileName);
    if (!isPathInside(stemsDir, filePath)) return res.status(404).json({ error: 'Stem file not found' });
    res.sendFile(filePath, (error) => {
      if (error && !res.headersSent) res.status(error.statusCode || 404).json({ error: 'Stem file not found' });
    });
  });
  app.use(express.static(path.join(__dirname, 'public')));

  let activeHttpsPort = null;

  // REST: Health
  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      version: VERSION,
      activeRooms: state.rooms.size,
      uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
      lanIp: getLanIp(),
      guestOrigin,
      hostname: os.hostname(),
      mdnsHost: 'karaoke.local',
      httpsPort: activeHttpsPort,
      localLibraryCount: localLibrary.tracks.length,
      hallOfFameCount: state.hallOfFame.length,
      ytDlpAvailable: downloader.getStatus().available,
      roomCodes: Array.from(state.rooms.keys())
    });
  });

  app.get('/api/capabilities', (req, res) => {
    res.json({
      version: VERSION,
      capabilities: {
        roomSessions: true,
        fairQueue: true,
        hostApproval: true,
        localLibrary: true,
        cdgPlayback: true,
        musicLibrary: true,
        appleTVStage: true,
        experimentalMediaJobs: enableExperimentalFeatures,
        downloader: enableExperimentalFeatures,
        downloaderAvailable: enableExperimentalFeatures && downloader.getStatus().available,
        stemSeparation: enableExperimentalFeatures,
        smartHomeLightWebhookConfigured: lightCueWebhook?.configured === true,
        importedTrackPitchShift: true,
        validatedVocalTwin: false,
        rawAudioStorage: false
      }
    });
  });

  // REST: All-Time Hall of Fame
  app.get('/api/hall-of-fame', (req, res) => {
    res.json({ version: VERSION, entries: state.hallOfFame });
  });

  app.delete('/api/hall-of-fame', (req, res) => {
    const session = sessions.verify(req.get('X-SundayRoom-Session') || '');
    if (!session || session.role !== 'host' || !state.rooms.has(session.roomCode)) {
      return res.status(401).json({ error: 'A valid host session is required to clear the Hall of Fame.' });
    }
    state.hallOfFame = [];
    persistHallOfFame();
    broadcastRoom(session.roomCode, { type: 'HALL_OF_FAME_RESET' });
    res.json({ reset: true, entries: 0 });
  });

  // REST: On-Demand yt-dlp Downloader
  app.get('/api/downloader/status', (req, res) => {
    res.json({ ...downloader.getStatus(), enabled: enableExperimentalFeatures });
  });

  app.get('/api/downloader/search', async (req, res) => {
    if (!enableExperimentalFeatures) {
      return res.status(404).json({ error: 'YouTube search is disabled until host-approved media import is configured.' });
    }
    const session = sessions.verify(req.get('x-sundayroom-session'));
    if (!session || !['host', 'guest'].includes(session.role) || !state.rooms.has(session.roomCode)) {
      return res.status(401).json({ error: 'A valid room session is required for YouTube search.' });
    }
    const out = await downloader.searchYouTube(req.query.q);
    if (out.error) return res.status(out.statusCode || 400).json({ error: out.error });
    res.json({ results: out.results, playback: 'local-download' });
  });

  app.post('/api/downloader/fetch', async (req, res) => {
    if (!enableExperimentalFeatures) {
      return res.status(404).json({ error: 'Downloader is disabled until host-approved media import is configured.' });
    }
    const session = sessions.verify(req.get('x-sundayroom-session'));
    if (!session || !['host', 'guest'].includes(session.role) || !state.rooms.has(session.roomCode)) {
      return res.status(401).json({ error: 'A valid room session is required for downloads.' });
    }
    const { queryOrUrl, mode, roomCode, singerName, autoQueue } = req.body || {};
    const requestedRoomCode = sanitizeText(roomCode || '', 10).toUpperCase();
    if (requestedRoomCode !== session.roomCode) {
      return res.status(403).json({ error: 'Downloads must target the active room session.' });
    }
    const room = state.rooms.get(session.roomCode);
    const guestName = session.role === 'guest' ? room.guests[session.guestId]?.name : null;
    let out;
    try {
      out = await downloader.startDownload({
        queryOrUrl,
        mode,
        roomCode: session.roomCode,
        singerName: sanitizeText(guestName || singerName || 'Guest', 32),
        autoQueue: autoQueue !== false,
        requesterRole: session.role,
        requesterGuestId: session.guestId || ''
      });
    } catch (error) {
      console.error('[karaoke-mvp] Downloader validation failed:', error.message);
      return res.status(502).json({ error: 'The media URL could not be validated.' });
    }
    if (out.error) {
      return res.status(out.statusCode || 400).json({ error: out.error });
    }
    res.status(202).json(publicDownloadJob(out.job));
  });

  app.delete('/api/downloader/:jobId', (req, res) => {
    if (!enableExperimentalFeatures) {
      return res.status(404).json({ error: 'Downloader is disabled until host-approved media import is configured.' });
    }
    const session = sessions.verify(req.get('x-sundayroom-session'));
    if (!session || session.role !== 'host' || !state.rooms.has(session.roomCode)) {
      return res.status(401).json({ error: 'A valid host session is required for download cancellation.' });
    }
    const job = downloader.getJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'Download job not found' });
    if (job.roomCode !== session.roomCode) return res.status(403).json({ error: 'Download job belongs to another room.' });
    res.json(publicDownloadJob(downloader.cancelDownload(req.params.jobId)));
  });

  app.get('/api/downloader/:jobId', (req, res) => {
    if (!enableExperimentalFeatures) {
      return res.status(404).json({ error: 'Downloader is disabled until host-approved media import is configured.' });
    }
    const session = sessions.verify(req.get('x-sundayroom-session'));
    if (!session || !['host', 'guest'].includes(session.role) || !state.rooms.has(session.roomCode)) {
      return res.status(401).json({ error: 'A valid room session is required for download status.' });
    }
    const job = downloader.getJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'Download job not found' });
    if (job.roomCode !== session.roomCode) {
      return res.status(403).json({ error: 'Download job belongs to another room.' });
    }
    if (session.role === 'guest' && job.requesterGuestId !== session.guestId) {
      return res.status(403).json({ error: 'Download job belongs to another guest.' });
    }
    res.json(publicDownloadJob(job));
  });

  // REST: Local Media Library (songs/ folder)
  app.get('/api/library', (req, res) => {
    res.json({
      source: 'host-local',
      updatedAt: localLibraryUpdatedAt,
      count: localLibrary.tracks.length,
      tracks: getPublicLibraryTracks()
    });
  });

  function getMusicLibraryPayload(req) {
    const query = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
    const genre = String(req.query.genre || '').trim().slice(0, 60);
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 500));
    const filtered = localLibrary.tracks.filter((track) => {
      const matchesQuery = !query || [track.title, track.artist, track.genre, track.ext]
        .some((value) => String(value || '').toLowerCase().includes(query));
      const matchesGenre = !genre || track.genre === genre;
      return matchesQuery && matchesGenre;
    });
    return {
      service: 'sundayroom-music',
      version: VERSION,
      source: 'host-local',
      updatedAt: localLibraryUpdatedAt,
      count: Math.min(filtered.length, limit),
      totalCount: localLibrary.tracks.length,
      genres: Array.from(new Set(localLibrary.tracks.map((track) => track.genre).filter(Boolean))).sort(),
      capabilities: {
        rangeStreaming: true,
        lrcLyrics: true,
        cdgGraphics: true,
        browserPreview: true,
        appleTVStage: true
      },
      tracks: filtered.slice(0, limit).map((track) => ({
        ...toPublicTrack(track),
        streamUrl: `/api/music/stream/${encodeURIComponent(track.id)}`
      }))
    };
  }

  app.get('/api/music/library', (req, res) => {
    res.json(getMusicLibraryPayload(req));
  });

  app.get('/api/music/track/:id', (req, res) => {
    const track = localLibrary.tracks.find((item) => item.id === req.params.id);
    if (!track) return res.status(404).json({ error: 'Music track not found' });
    res.json({
      service: 'sundayroom-music',
      track: {
        ...toPublicTrack(track),
        streamUrl: `/api/music/stream/${encodeURIComponent(track.id)}`
      }
    });
  });

  app.post('/api/library/rescan', (req, res) => {
    const session = sessions.verify(req.get('x-sundayroom-session'));
    if (!session || session.role !== 'host' || !state.rooms.has(session.roomCode)) {
      return res.status(401).json({ error: 'A valid host session is required to rescan the library.' });
    }
    rescanLibrary();
    for (const code of state.rooms.keys()) {
      broadcastRoomState(code, { includeLibrary: true });
    }
    res.json({
      source: 'host-local',
      updatedAt: localLibraryUpdatedAt,
      count: localLibrary.tracks.length,
      tracks: getPublicLibraryTracks()
    });
  });

  // Stream local audio/video (or MP3 extracted from a .zip karaoke bundle) with HTTP Range support
  app.get(['/media/:id', '/api/music/stream/:id'], (req, res) => {
    const entry = localLibrary.byId.get(req.params.id);
    const safeMediaPath = entry ? resolveSafeLibraryPath(entry.fullPath) : null;
    if (!entry || !safeMediaPath) {
      return res.status(404).json({ error: 'Local media track not found' });
    }

    if (entry.zipPath && entry.zipAudioEntry) {
      let mediaBuf;
      try {
        mediaBuf = extractZipEntry(safeMediaPath, entry.zipAudioEntry);
      } catch (err) {
        return res.status(500).json({ error: err.message });
      }
      if (!mediaBuf) return res.status(404).json({ error: 'Audio entry missing from ZIP' });
      const total = mediaBuf.length;
      const range = req.headers.range;
      if (range) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? Math.min(parseInt(parts[1], 10), total - 1) : total - 1;
        if (Number.isNaN(start) || start >= total || start > end) {
          return res.status(416).set('Content-Range', `bytes */${total}`).end();
        }
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Content-Type': entry.mimeType
        });
        return res.end(mediaBuf.subarray(start, end + 1));
      }
      res.writeHead(200, {
        'Content-Length': total,
        'Accept-Ranges': 'bytes',
        'Content-Type': entry.mimeType
      });
      return res.end(mediaBuf);
    }

    const stat = fs.statSync(safeMediaPath);
    const total = stat.size;
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? Math.min(parseInt(parts[1], 10), total - 1) : total - 1;
      if (Number.isNaN(start) || start >= total || start > end) {
        return res.status(416).set('Content-Range', `bytes */${total}`).end();
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': entry.mimeType
      });
      fs.createReadStream(safeMediaPath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': total,
        'Accept-Ranges': 'bytes',
        'Content-Type': entry.mimeType
      });
      fs.createReadStream(safeMediaPath).pipe(res);
    }
  });

  // Serve raw .cdg graphics stream (from paired .cdg file or .zip bundle)
  app.get('/cdg/:id', (req, res) => {
    const entry = localLibrary.byId.get(req.params.id);
    if (!entry || !entry.hasCdg) {
      return res.status(404).json({ error: 'CD+G stream not found' });
    }
    const safeMediaPath = resolveSafeLibraryPath(entry.fullPath);
    const safeCdgPath = entry.cdgPath ? resolveSafeLibraryPath(entry.cdgPath) : null;
    if (!safeMediaPath || (entry.zipPath ? false : !safeCdgPath)) {
      return res.status(404).json({ error: 'CD+G stream not found' });
    }
    try {
      const cdgBuf = entry.zipPath && entry.zipCdgEntry
        ? extractZipEntry(safeMediaPath, entry.zipCdgEntry)
        : fs.readFileSync(safeCdgPath);
      if (!cdgBuf) return res.status(404).json({ error: 'CD+G data missing' });
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': cdgBuf.length
      });
      res.end(cdgBuf);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Serve extracted embedded or sidecar album cover art for local library tracks
  app.get('/cover/:id', (req, res) => {
    const entry = localLibrary.byId.get(req.params.id);
    if (!entry || (!entry.embeddedCover && !entry.coverPath)) {
      return res.status(404).json({ error: 'Cover art not found' });
    }
    try {
      if (entry.embeddedCover && Buffer.isBuffer(entry.embeddedCover.data)) {
        res.writeHead(200, {
          'Content-Type': entry.embeddedCover.mimeType,
          'Content-Length': entry.embeddedCover.data.length,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'public, max-age=3600'
        });
        return res.end(entry.embeddedCover.data);
      }
      const safeCoverPath = resolveSafeLibraryPath(entry.coverPath);
      if (!safeCoverPath || !entry.coverMimeType) {
        return res.status(404).json({ error: 'Cover art not found' });
      }
      const imgBuf = fs.readFileSync(safeCoverPath);
      res.writeHead(200, {
        'Content-Type': entry.coverMimeType,
        'Content-Length': imgBuf.length,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=3600'
      });
      res.end(imgBuf);
    } catch {
      res.status(404).json({ error: 'Cover art unavailable' });
    }
  });

  // REST: Audio Stem Separation (Demucs or Mid-Side DSP fallback)
  app.post(
    '/api/stems/separate',
    express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '40mb' }),
    (req, res) => {
      if (!enableExperimentalFeatures) {
        return res.status(404).json({ error: 'Stem separation is disabled in the milestone-one build.' });
      }
      const session = sessions.verify(req.get('x-sundayroom-session'));
      if (!session || session.role !== 'host' || !state.rooms.has(session.roomCode)) {
        return res.status(401).json({ error: 'A valid host session is required for stem separation.' });
      }
      const activeStemJobs = Array.from(stemJobs.values()).filter((job) => job.status === 'processing').length;
      if (activeStemJobs >= MAX_CONCURRENT_STEM_JOBS) {
        return res.status(429).json({ error: 'The host is already handling the maximum number of stem jobs.' });
      }
      const completedStemJobs = Array.from(stemJobs.values())
        .filter((job) => job.status !== 'processing')
        .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
      while (stemJobs.size >= MAX_STEM_JOBS && completedStemJobs.length > 0) {
        const evictedJob = completedStemJobs.shift();
        stemJobs.delete(evictedJob.jobId);
        removeStemJobFiles(evictedJob);
      }
      if (stemJobs.size >= MAX_STEM_JOBS) {
        return res.status(429).json({ error: 'The host has reached the retained stem job limit.' });
      }
      let audioBuffer = null;
      let filename = 'track.wav';
      let existingLocalPath = null;

      if (Buffer.isBuffer(req.body) && req.body.length > 0) {
        audioBuffer = req.body;
        filename = safeDisplayFilename(req.headers['x-filename'] || 'track.wav');
      } else if (req.body && typeof req.body.libraryId === 'string') {
        const entry = localLibrary.byId.get(req.body.libraryId);
        const safeMediaPath = entry ? resolveSafeLibraryPath(entry.fullPath) : null;
        if (!entry || !safeMediaPath) {
          return res.status(404).json({ error: 'Library track not found for stem separation' });
        }
        existingLocalPath = safeMediaPath;
        filename = safeDisplayFilename(path.basename(safeMediaPath));
      } else if (req.body && typeof req.body.audioBase64 === 'string') {
        const cleaned = req.body.audioBase64.replace(/^data:[^;]+;base64,/, '');
        audioBuffer = Buffer.from(cleaned, 'base64');
        filename = safeDisplayFilename(req.body.filename || 'track.wav');
      }

      if (!existingLocalPath && (!audioBuffer || audioBuffer.length < 44)) {
        return res.status(400).json({ error: 'Provide raw audio body, { libraryId }, or { filename, audioBase64 }' });
      }

      const extMatch = filename.match(/\.(wav|mp3|ogg|m4a|flac|mp4|webm)$/i);
      const ext = extMatch ? extMatch[1].toLowerCase() : 'wav';
      const jobId = 'stem_' + crypto.randomBytes(6).toString('hex');
      const jobDir = path.join(stemsDir, jobId);
      fs.mkdirSync(jobDir, { recursive: true });

      const inputPath = existingLocalPath || path.join(jobDir, `input.${ext}`);
      if (!existingLocalPath) {
        fs.writeFileSync(inputPath, audioBuffer);
      }

      const job = {
        jobId,
        roomCode: session.roomCode,
        accessToken: crypto.randomBytes(24).toString('hex'),
        filename,
        status: 'processing',
        engine: null,
        vocalsUrl: null,
        instrumentalUrl: null,
        error: null,
        createdAt: new Date().toISOString(),
        child: null
      };
      stemJobs.set(jobId, job);

      const child = spawn(stemWorkerBin, [stemWorkerScript, inputPath, jobDir], { stdio: ['ignore', 'pipe', 'pipe'] });

      child.stderr.resume();
      job.child = child;
      child.on('error', () => {
        if (job.status === 'cancelled') return;
        job.status = 'error';
        job.error = 'Stem worker could not be started.';
        removeStemJobFiles(job);
      });
      child.on('close', (code) => {
        job.child = null;
        if (!existingLocalPath) {
          try { fs.rmSync(inputPath, { force: true }); } catch {}
        }
        if (job.status === 'cancelled') {
          removeStemJobFiles(job);
          return;
        }
        if (code === 0 && fs.existsSync(path.join(jobDir, 'vocals.wav')) && fs.existsSync(path.join(jobDir, 'instrumental.wav'))) {
          let meta = {};
          try {
            meta = JSON.parse(fs.readFileSync(path.join(jobDir, 'meta.json'), 'utf8'));
          } catch {}
          job.status = 'ready';
          job.engine = meta.engine === 'demucs' ? 'demucs' : 'mid-side-dsp';
          job.vocalsUrl = `/stems/${jobId}/vocals.wav`;
          job.instrumentalUrl = `/stems/${jobId}/instrumental.wav`;
        } else {
          job.status = 'error';
          job.error = 'Stem worker failed to produce playable stems.';
          removeStemJobFiles(job);
        }
      });

      res.status(202).json({ jobId, status: job.status });
    }
  );

  app.delete('/api/stems/:jobId', (req, res) => {
    if (!enableExperimentalFeatures) {
      return res.status(404).json({ error: 'Stem separation is disabled in the milestone-one build.' });
    }
    const session = sessions.verify(req.get('x-sundayroom-session'));
    if (!session || session.role !== 'host' || !state.rooms.has(session.roomCode)) {
      return res.status(401).json({ error: 'A valid host session is required for stem cancellation.' });
    }
    const job = stemJobs.get(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'Stem job not found' });
    if (job.roomCode !== session.roomCode) return res.status(403).json({ error: 'Stem job belongs to another room.' });
    cancelStemJob(job);
    res.json(publicStemJob(job));
  });

  app.get('/api/stems/:jobId', (req, res) => {
    if (!enableExperimentalFeatures) {
      return res.status(404).json({ error: 'Stem separation is disabled in the milestone-one build.' });
    }
    const session = sessions.verify(req.get('x-sundayroom-session'));
    if (!session || session.role !== 'host' || !state.rooms.has(session.roomCode)) {
      return res.status(401).json({ error: 'A valid host session is required for stem status.' });
    }
    const job = stemJobs.get(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'Stem job not found' });
    if (job.roomCode !== session.roomCode) return res.status(403).json({ error: 'Stem job belongs to another room.' });
    res.json(publicStemJob(job));
  });

  // REST: Built-in 20-song catalog + local library summary
  app.get('/api/catalog', (req, res) => {
    res.json({ version: VERSION, songs: CATALOG, library: getPublicLibraryTracks() });
  });

  // REST: Sample .lrc download
  app.get('/api/sample-lrc', (req, res) => {
    const lrcPath = path.join(__dirname, 'sample-lyrics', 'party-anthem.lrc');
    if (!fs.existsSync(lrcPath)) {
      return res.status(404).json({ error: 'Sample LRC not found' });
    }
    res.type('text/plain').send(fs.readFileSync(lrcPath, 'utf8'));
  });

  // REST: Party Recap for a room
  app.get('/api/recap/:code', (req, res) => {
    const code = sanitizeText(req.params.code, 10).toUpperCase();
    const room = state.rooms.get(code);
    if (!room) {
      return res.status(404).json({ error: `Room "${code}" not found` });
    }
    const session = sessions.verify(req.get('X-SundayRoom-Session') || '');
    if (room.gift?.enabled === true) {
      if (!session || !['host', 'guest'].includes(session.role) || session.roomCode !== code) {
        return res.status(401).json({ error: 'A signed room session is required for a Gift Night keepsake.' });
      }
    }
    const history = room.history || [];
    const avgHype = history.length
      ? Math.round(history.reduce((s, h) => s + (h.hype || 0), 0) / history.length)
      : room.hype;
    const cozyMode = room.settings?.cozyMode === true;

    res.json({
      code: publicText(room.code, 10),
      vibe: publicText(room.vibe, 32, 'gold'),
      createdAt: publicText(room.createdAt, 64),
      gift: {
        enabled: room.gift?.enabled === true,
        revealed: room.gift?.revealed === true,
        honoreeName: room.gift?.revealed ? publicText(room.gift.honoreeName, 64) : '',
        honoreeAvatar: room.gift?.revealed ? normalizeGiftAvatar(room.gift.honoreeAvatar) : '',
        welcome: room.gift?.revealed ? publicText(room.gift.welcome, 240) : '',
        dedication: room.gift?.revealed ? publicText(room.gift.dedication, 240) : ''
      },
      totalSongs: history.length,
      averageHype: publicNumber(avgHype, 0, 100, 0),
      history: history.slice(-200).map(publicHistoryEntry).filter(Boolean),
      cozyMode,
      guestCount: Object.keys(room.guests || {}).length,
      guestStats: cozyMode ? [] : Object.values(room.guests || {}).slice(0, 500).map(publicGuest).filter(Boolean),
      superlatives: cozyMode ? [] : computeSuperlatives(room),
      canReset: session?.role === 'host' && session.roomCode === code
    });
  });

  app.post('/api/recap/:code/reset', (req, res) => {
    const code = sanitizeText(req.params.code, 10).toUpperCase();
    const room = state.rooms.get(code);
    if (!room) return res.status(404).json({ error: `Room "${code}" not found` });
    const session = sessions.verify(req.get('X-SundayRoom-Session') || '');
    if (!session || session.role !== 'host' || session.roomCode !== code) {
      return res.status(401).json({ error: 'A valid host session is required to reset this recap.' });
    }

    room.history = [];
    room.dedications = [];
    room.madLibs = [];
    room.bracket = { round: 1, contenders: [], matchups: [], winner: null };
    room.lastWrapup = null;
    room.lastCallout = null;
    room.battleVotes = { teamA: 0, teamB: 0 };
    room.skipVotes = [];
    room.chairsTurned = [];
    room.choirSwell = 0;
    room.hotPotatoHolder = null;
    room.hype = 50;
    for (const guest of Object.values(room.guests || {})) {
      guest.points = 0;
      guest.sabotagesUsed = 0;
      guest.hypeSent = 0;
      guest.lastFxAt = 0;
    }
    persistRooms();
    broadcastRoomState(code);
    broadcastRoom(code, { type: 'RECAP_RESET' });
    res.json({ code, reset: true });
  });

  // REST: Cross-room battle leaderboard sorted by score
  app.get('/api/battle', (req, res) => {
    const entries = [];
    for (const room of state.rooms.values()) {
      const history = room.history || [];
      const scoredHistory = history.filter((entry) => typeof entry.score === 'number' && Number.isFinite(entry.score));
      const totalScore = scoredHistory.reduce((sum, h) => sum + h.score, 0);
      const topScore = scoredHistory.reduce((max, h) => Math.max(max, h.score), 0);
      const bestPerf = [...scoredHistory].sort((a, b) => b.score - a.score)[0] || null;

      entries.push({
        roomCode: publicText(room.code, 10),
        vibe: publicText(room.vibe, 32, 'gold'),
        songsSung: publicNumber(history.length, 0, 1000000, 0),
        totalScore: publicNumber(totalScore, 0, Number.MAX_SAFE_INTEGER, 0),
        topScore: publicNumber(topScore, 0, 100, 0),
        mvpSinger: publicText(bestPerf?.singerName, 64, 'Warming Up'),
        mvpSong: bestPerf ? publicText(bestPerf.title, 160) : null,
        guestCount: Object.keys(room.guests || {}).length,
        battleVotes: {
          teamA: publicNumber(room.battleVotes?.teamA, 0, 1000000, 0),
          teamB: publicNumber(room.battleVotes?.teamB, 0, 1000000, 0)
        }
      });
    }

    entries.sort((a, b) => b.totalScore - a.totalScore || b.topScore - a.topScore);

    // Also include individual top performances across all rooms for 4-player bracket
    const topPerformances = [];
    for (const room of state.rooms.values()) {
      for (const h of room.history || []) {
        if (typeof h.score !== 'number' || !Number.isFinite(h.score)) continue;
        topPerformances.push({
          roomCode: publicText(room.code, 10),
          singerName: publicText(h.singerName, 64, 'Singer'),
          title: publicText(h.title, 160),
          score: publicNumber(h.score, 0, 100, null),
          hype: publicNumber(h.hype, 0, 100, 0)
        });
      }
    }
    topPerformances.sort((a, b) => b.score - a.score);

    res.json({
      version: VERSION,
      leaderboard: entries,
      topPerformances: topPerformances.slice(0, 12)
    });
  });

  const server = http.createServer(app);
  let httpsServer = null;

  if (options.enableHttps) {
    try {
      const certsDir = path.join(dataDir, 'certs');
      const { key, cert } = getOrCreateCert(certsDir, {
        lanIp: getLanIp(),
        hostname: os.hostname()
      });
      httpsServer = https.createServer({ key, cert }, app);
      httpsServer.on('listening', () => {
        const addr = httpsServer.address();
        activeHttpsPort = addr && typeof addr === 'object' ? addr.port : null;
      });
    } catch (err) {
      console.warn('[karaoke-mvp] Could not initialize HTTPS server:', err.message);
      httpsServer = null;
    }
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_WS_PAYLOAD_BYTES });
  const attachUpgrade = (srv) => {
    srv.on('upgrade', (request, socket, head) => {
      const origin = request.headers.origin;
      if (origin) {
        let sameOrigin = false;
        try {
          sameOrigin = new URL(origin).host.toLowerCase() === String(request.headers.host || '').toLowerCase();
        } catch {
          sameOrigin = false;
        }
        if (!sameOrigin) {
          socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    });
  };
  attachUpgrade(server);
  if (httpsServer) attachUpgrade(httpsServer);

  // Track connected sockets by room
  const roomSockets = new Map(); // code -> Set<ws>

  function addSocketToRoom(code, ws) {
    if (!roomSockets.has(code)) {
      roomSockets.set(code, new Set());
    }
    roomSockets.get(code).add(ws);
    ws._roomCode = code;
  }

  function removeSocketFromRoom(ws) {
    if (!ws._roomCode) return;
    const set = roomSockets.get(ws._roomCode);
    if (set) {
      set.delete(ws);
      if (set.size === 0) roomSockets.delete(ws._roomCode);
    }
  }

  function hasConnectedGuest(code, guestId) {
    const set = roomSockets.get(code);
    if (!set) return false;
    return Array.from(set).some((client) => (
      client !== null
      && client.readyState === 1
      && client._role === 'guest'
      && client._guestId === guestId
    ));
  }

  function sendJson(ws, payload) {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(payload));
    }
  }

  function broadcastRoom(code, payload) {
    const set = roomSockets.get(code);
    if (!set) return;
    const data = JSON.stringify(payload);
    for (const client of set) {
      if (client.readyState === 1) {
        client.send(data);
      }
    }
  }

  function broadcastRoomToRole(code, role, payload) {
    const set = roomSockets.get(code);
    if (!set) return;
    const data = JSON.stringify(payload);
    for (const client of set) {
      if (client._role === role && client.readyState === 1) {
        client.send(data);
      }
    }
  }

  function deliverLightCueWebhook(code, cue) {
    if (!lightCueWebhook) return;
    lightCueWebhook.deliver(cue).then(({ delivered }) => {
      broadcastRoom(code, {
        type: 'LIGHT_CUE_DELIVERY',
        configured: true,
        delivered: delivered === true
      });
    });
  }

  function broadcastRoomToGuest(code, guestId, payload) {
    const set = roomSockets.get(code);
    if (!set) return;
    const data = JSON.stringify(payload);
    for (const client of set) {
      if (client._role === 'guest' && client._guestId === guestId && client.readyState === 1) {
        client.send(data);
      }
    }
  }

  function sendFullRoomState(ws, code) {
    const room = state.rooms.get(code);
    if (!room) return;
    normalizePlaybackState(room);
    sendJson(ws, {
      type: 'ROOM_STATE',
      room: publicRoomState(room),
      catalog: CATALOG,
      library: getPublicLibraryTracks()
    });
  }

  function broadcastRoomState(code, options = {}) {
    const room = state.rooms.get(code);
    if (!room) return;
    normalizePlaybackState(room);
    const payload = {
      type: 'ROOM_STATE',
      room: publicRoomState(room)
    };
    if (options.includeCatalog) payload.catalog = CATALOG;
    if (options.includeLibrary) payload.library = getPublicLibraryTracks();
    const set = roomSockets.get(code);
    if (!set) return;
    const data = JSON.stringify(payload);
    for (const client of set) {
      if (client !== options.excludeSocket && client.readyState === 1) {
        client.send(data);
      }
    }
  }

  function getOrCreateProfile(guestId, displayName = 'Guest') {
    if (!state.profiles.has(guestId)) {
      state.profiles.set(guestId, {
        guestId,
        displayName: sanitizeText(displayName, 32) || 'Guest',
        favorites: [],
        preferredTempo: 1.0,
        preferredKey: 0,
        vocalRange: null,
        songsQueued: 0,
        updatedAt: new Date().toISOString()
      });
      persistProfiles();
    }
    let profile = state.profiles.get(guestId);
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
      profile = {
        guestId,
        displayName: sanitizeText(displayName, 32) || 'Guest',
        favorites: [],
        preferredTempo: 1.0,
        preferredKey: 0,
        vocalRange: null,
        songsQueued: 0,
        updatedAt: new Date().toISOString()
      };
      state.profiles.set(guestId, profile);
    }
    profile.vocalRange = normalizeVocalRangeSnapshot(profile.vocalRange);
    return profile;
  }

  function awardPoints(room, guestId, amount) {
    if (!guestId || !room.guests[guestId]) return;
    room.guests[guestId].points = Math.max(0, (room.guests[guestId].points || 0) + amount);
  }

  function buildBracketFromHistory(room) {
    const bySinger = new Map();
    for (const h of room.history) {
      if (typeof h.score !== 'number' || !Number.isFinite(h.score)) continue;
      const prev = bySinger.get(h.singerName);
      if (!prev || h.score > prev.score) {
        bySinger.set(h.singerName, {
          singerName: h.singerName,
          song: h.title,
          score: h.score
        });
      }
    }
    const ranked = Array.from(bySinger.values()).sort((a, b) => b.score - a.score).slice(0, 4);
    room.bracket = {
      round: ranked.length >= 4 ? 2 : 1,
      contenders: ranked,
      matchups: [
        { seedA: ranked[0] || null, seedB: ranked[3] || null },
        { seedA: ranked[1] || null, seedB: ranked[2] || null }
      ],
      winner: ranked[0] || null
    };
  }

  function resolveSongInput(msg) {
    const libId = msg.libraryId || (typeof msg.songId === 'string' && msg.songId.startsWith('lib_') ? msg.songId : null);
    if (libId && localLibrary.byId.has(libId)) {
      return { ...toPublicTrack(localLibrary.byId.get(libId)), isLocalMedia: true };
    }
    if (msg.songId) {
      const found = CATALOG.find((s) => s.id === msg.songId);
      if (found) return { ...found };
    }
    if (msg.lrcText) {
      const parsed = parseLrc(msg.lrcText);
      const title = sanitizeText(msg.title || parsed.title || 'Custom LRC Track', 80);
      const artist = sanitizeText(msg.artist || parsed.artist || 'Custom Import', 60);
      const durationSec = parsed.lines.length
        ? Math.max(30, Math.ceil(parsed.lines[parsed.lines.length - 1].time + 8))
        : 45;
      return {
        id: 'custom-' + crypto.randomBytes(4).toString('hex'),
        title,
        artist,
        genre: 'Custom LRC',
        bpm: 112,
        beatStyle: 'Pop',
        durationSec,
        duetFriendly: parsed.lines.some((l) => l.part === 'A' || l.part === 'B'),
        bilingual: false,
        lines: parsed.lines.length
          ? parsed.lines
          : [{ time: 2, part: 'ALL', targetHz: 392, text: 'Sing your custom track loud and clear!' }]
      };
    }
    const title = sanitizeText(msg.title || 'Freestyle Anthem', 80);
    const artist = sanitizeText(msg.artist || 'Live Singer', 60);
    const rawLyrics = sanitizeText(msg.customLyrics || '', 1200);
    const splitLines = rawLyrics
      ? rawLyrics.split(/[\n|;]+/).map((s) => s.trim()).filter(Boolean)
      : [
          `Welcome to the stage for ${title}!`,
          'Grab the mic and feel the living room groove',
          'Hit the chorus loud and bring the hype to 100%!'
        ];
    const lines = splitLines.map((text, idx) => ({
      time: 2 + idx * 6,
      part: 'ALL',
      targetHz: 350 + (idx % 4) * 45,
      text
    }));
    return {
      id: 'custom-' + crypto.randomBytes(4).toString('hex'),
      title,
      artist,
      genre: 'Custom Request',
      bpm: 115,
      beatStyle: 'Pop',
      durationSec: Math.max(35, lines.length * 6 + 8),
      duetFriendly: false,
      bilingual: false,
      lines
    };
  }

  function enqueueSong(room, entry) {
    if ((room.settings.approvalRequired || entry.requiresHostApproval === true) && !entry.autoApproved) {
      room.pendingQueue.push(entry);
    } else {
      room.queue.push(entry);
      room.queue = buildRoundRobinQueue(room.queue);
    }
    if (!room.nowPlaying && room.queue.length > 0 && !room.settings.approvalRequired) {
      room.nowPlaying = room.queue.shift();
      room.skipVotes = [];
      room.chairsTurned = [];
    }
  }

  wss.on('connection', (ws) => {
    ws._role = null;
    ws._guestId = null;
    ws._roomCode = null;
    ws._sessionToken = null;
    ws._session = null;
    ws._messageWindowStartedAt = Date.now();
    ws._messageCount = 0;

    ws.on('message', (raw) => {
      const now = Date.now();
      if (now - ws._messageWindowStartedAt >= 1000) {
        ws._messageWindowStartedAt = now;
        ws._messageCount = 0;
      }
      ws._messageCount += 1;
      if (ws._messageCount > MAX_WS_MESSAGES_PER_SECOND) {
        sendJson(ws, { type: 'ERROR', message: 'Too many messages; slow down.' });
        ws.close(1008, 'Rate limit exceeded');
        return;
      }

      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return sendJson(ws, { type: 'ERROR', message: 'Invalid JSON payload' });
      }

      if (!msg || typeof msg.type !== 'string') {
        return sendJson(ws, { type: 'ERROR', message: 'Missing message type' });
      }

      const validationError = validateWsMessage(msg);
      if (validationError) {
        return sendJson(ws, { type: 'ERROR', message: validationError });
      }

      // Heartbeat
      if (msg.type === 'PING') {
        return sendJson(ws, { type: 'PONG', ts: msg.ts || Date.now(), serverTime: Date.now() });
      }

      // Host creates or resumes a room
      if (msg.type === 'HOST_CREATE_ROOM') {
        const priorSession = sessions.verify(msg.sessionToken || ws._sessionToken);
        const requested = msg.code ? sanitizeText(msg.code, 8).toUpperCase() : '';
        let code = '';

        if (priorSession) {
          if (priorSession.role !== 'host' || !state.rooms.has(priorSession.roomCode)) {
            return sendJson(ws, { type: 'ERROR', message: 'Host session is not valid for this room.' });
          }
          if (requested && requested !== priorSession.roomCode) {
            return sendJson(ws, { type: 'ERROR', message: 'A host session can only resume its own room.' });
          }
          code = priorSession.roomCode;
        } else {
          code = requested && /^[A-Z0-9]{4,6}$/.test(requested)
            ? requested
            : generateRoomCode(new Set(state.rooms.keys()));
          if (state.rooms.has(code)) {
            return sendJson(ws, { type: 'ERROR', message: 'Room already exists. Resume it with the host session.' });
          }
        }

        if (!state.rooms.has(code)) {
          state.rooms.set(code, createRoomState(code));
          persistRooms();
        }
        removeSocketFromRoom(ws);
        ws._role = 'host';
        ws._guestId = null;
        ws._sessionToken = sessions.issue({ role: 'host', roomCode: code });
        ws._session = sessions.verify(ws._sessionToken);
        addSocketToRoom(code, ws);
        sendJson(ws, { type: 'SESSION', token: ws._sessionToken, role: 'host', roomCode: code });
        sendFullRoomState(ws, code);
        broadcastRoomState(code, { excludeSocket: ws });
        sendJson(ws, privateGiftState(state.rooms.get(code)));
        return;
      }

      // Guest joins or reconnects
      if (msg.type === 'GUEST_JOIN') {
        const code = sanitizeText(msg.code, 10).toUpperCase();
        const room = state.rooms.get(code);
        if (!room) {
          return sendJson(ws, { type: 'ERROR', message: `Room "${code}" does not exist. Check the TV screen.` });
        }

        const priorSession = sessions.verify(msg.sessionToken || ws._sessionToken);
        const sessionGuestId = priorSession && priorSession.role === 'guest' && priorSession.roomCode === code
          ? priorSession.guestId
          : null;
        const requestedGuestId = sanitizeText(msg.guestId, 64);
        const guestId = sessionGuestId
          || (requestedGuestId && !state.profiles.has(requestedGuestId) && !room.guests[requestedGuestId]
            ? requestedGuestId
            : `g_${crypto.randomBytes(6).toString('hex')}`);
        const name = sanitizeText(msg.name || 'Singer', 30) || 'Singer';

        removeSocketFromRoom(ws);
        ws._role = 'guest';
        ws._guestId = guestId;
        ws._sessionToken = sessions.issue({ role: 'guest', roomCode: code, guestId });
        ws._session = sessions.verify(ws._sessionToken);
        addSocketToRoom(code, ws);

        const profile = getOrCreateProfile(guestId, name);
        profile.displayName = name;
        if (!profile.avatar) profile.avatar = '🎤';
        if (!profile.badgeColor) profile.badgeColor = 'gold';
        if (msg.avatar && ALLOWED_AVATARS.has(msg.avatar)) profile.avatar = msg.avatar;
        if (msg.badgeColor && ALLOWED_BADGE_COLORS.has(msg.badgeColor)) profile.badgeColor = msg.badgeColor;

        if (!room.guests[guestId]) {
          room.guests[guestId] = {
            guestId,
            name,
            avatar: profile.avatar,
            badgeColor: profile.badgeColor,
            points: 60, // Starter Party Points so guests can play immediately!
            lastFxAt: 0,
            sabotagesUsed: 0,
            hypeSent: 0,
            joinedAt: new Date().toISOString(),
            online: true
          };
        } else {
          room.guests[guestId].name = name;
          room.guests[guestId].avatar = profile.avatar;
          room.guests[guestId].badgeColor = profile.badgeColor;
          room.guests[guestId].online = true;
        }
        room.activityFeed = Array.isArray(room.activityFeed) ? room.activityFeed : [];
        room.activityFeed.push({
          id: 'act_' + crypto.randomBytes(4).toString('hex'),
          who: name,
          avatar: profile.avatar || '🎤',
          text: 'joined from their phone',
          at: Date.now()
        });
        if (room.activityFeed.length > 8) room.activityFeed = room.activityFeed.slice(-8);

        persistProfiles();
        persistRooms();

        sendJson(ws, { type: 'SESSION', token: ws._sessionToken, role: 'guest', roomCode: code, guestId });
        sendJson(ws, { type: 'PROFILE_DATA', profile });
        sendFullRoomState(ws, code);
        broadcastRoomState(code, { excludeSocket: ws });
        return;
      }

      // Read-only Apple TV / stage display connection. The host remains the
      // only client allowed to mutate playback or room state.
      if (msg.type === 'STAGE_JOIN') {
        const code = sanitizeText(msg.code, 10).toUpperCase();
        const room = state.rooms.get(code);
        if (!room) {
          return sendJson(ws, { type: 'ERROR', message: `Room "${code}" does not exist. Check the TV screen.` });
        }
        const priorSession = sessions.verify(msg.sessionToken || ws._sessionToken);
        if (priorSession && (priorSession.role !== 'stage' || priorSession.roomCode !== code)) {
          return sendJson(ws, { type: 'ERROR', message: 'The stage session is not valid for this room.' });
        }
        const existingStage = Array.from(roomSockets.get(code) || []).find((client) => (
          client !== ws && client._role === 'stage' && client.readyState === 1
        ));
        const requestedStageToken = msg.sessionToken || ws._sessionToken;
        if (existingStage && existingStage._sessionToken !== requestedStageToken) {
          return sendJson(ws, { type: 'ERROR', message: 'A stage display is already connected to this room.' });
        }
        if (existingStage) existingStage.close(4001, 'Stage session replaced');
        removeSocketFromRoom(ws);
        ws._role = 'stage';
        ws._guestId = null;
        ws._roomCode = code;
        ws._sessionToken = priorSession?.role === 'stage'
          ? (msg.sessionToken || ws._sessionToken)
          : sessions.issue({ role: 'stage', roomCode: code });
        ws._session = sessions.verify(ws._sessionToken);
        addSocketToRoom(code, ws);
        sendJson(ws, { type: 'SESSION', token: ws._sessionToken, role: 'stage', roomCode: code });
        sendJson(ws, { type: 'ROOM_STATE', room: publicRoomState(room), catalog: CATALOG, library: getPublicLibraryTracks() });
        return;
      }

      const session = sessions.verify(ws._sessionToken);
      if (!session || session.role !== ws._role || session.roomCode !== ws._roomCode) {
        return sendJson(ws, { type: 'ERROR', message: 'A valid room session is required.' });
      }

      // All remaining commands require a valid room
      const code = ws._roomCode;
      const room = state.rooms.get(code);
      if (!room) {
        return sendJson(ws, { type: 'ERROR', message: 'Not connected to an active room' });
      }

      if (ws._role === 'stage') {
        return sendJson(ws, { type: 'ERROR', message: 'Only the host stage can perform this action.' });
      }

      if (HOST_ONLY_COMMANDS.has(msg.type) && ws._role !== 'host') {
        return sendJson(ws, { type: 'ERROR', message: 'Only the host stage can perform this action.' });
      }

      const guestId = ws._guestId || null;
      const guest = guestId ? room.guests[guestId] : null;

      switch (msg.type) {
        case 'SAVE_PROFILE': {
          if (!guestId) return sendJson(ws, { type: 'ERROR', message: 'Guest ID required to save profile' });
          const profile = getOrCreateProfile(guestId, guest ? guest.name : 'Guest');
          if (Array.isArray(msg.favorites)) {
            profile.favorites = msg.favorites.map((id) => sanitizeText(id, 60)).filter(Boolean).slice(0, 50);
          }
          if (typeof msg.preferredTempo === 'number' && msg.preferredTempo >= 0.7 && msg.preferredTempo <= 1.4) {
            profile.preferredTempo = Number(msg.preferredTempo.toFixed(2));
          }
          if (typeof msg.preferredKey === 'number' && msg.preferredKey >= -6 && msg.preferredKey <= 6) {
            profile.preferredKey = Math.round(msg.preferredKey);
          }
          if (hasOwn(msg, 'vocalRange')) {
            const vocalRange = normalizeVocalRangeSnapshot(msg.vocalRange);
            profile.vocalRange = vocalRange ? { ...vocalRange, updatedAt: new Date().toISOString() } : null;
          }
          if (msg.displayName) {
            profile.displayName = sanitizeText(msg.displayName, 30) || profile.displayName;
            if (guest) guest.name = profile.displayName;
          }
          if (msg.avatar && ALLOWED_AVATARS.has(msg.avatar)) {
            profile.avatar = msg.avatar;
            if (guest) guest.avatar = profile.avatar;
          }
          if (msg.badgeColor && ALLOWED_BADGE_COLORS.has(msg.badgeColor)) {
            profile.badgeColor = msg.badgeColor;
            if (guest) guest.badgeColor = profile.badgeColor;
          }
          profile.updatedAt = new Date().toISOString();
          persistProfiles();
          persistRooms();
          sendJson(ws, { type: 'PROFILE_DATA', profile });
          broadcastRoomState(code);
          break;
        }

        case 'PHONE_MIC_UPDATE': {
          if (!guestId || !guest) return sendJson(ws, { type: 'ERROR', message: 'Guest microphone session required.' });
          const now = Date.now();
          if (ws._lastPhoneMicAt && now - ws._lastPhoneMicAt < 80) return;
          ws._lastPhoneMicAt = now;
          const level = Number(msg.level);
          const pitchHz = Number(msg.pitchHz);
          const active = Boolean(msg.active);
          if (!Number.isFinite(level) || level < 0 || level > 1 || !Number.isFinite(pitchHz) || pitchHz < 0 || pitchHz > 1400) {
            return sendJson(ws, { type: 'ERROR', message: 'Invalid phone microphone sample.' });
          }
          broadcastRoomToRole(code, 'host', {
            type: 'PHONE_MIC_STATE',
            guestId,
            name: guest.name,
            active,
            level: Number(level.toFixed(4)),
            pitchHz: Math.round(pitchHz),
            receivedAt: now
          });
          break;
        }

        case 'PHONE_MIC_SIGNAL': {
          const signal = msg.signal;
          const signalKind = signal && typeof signal === 'object' && !Array.isArray(signal) ? String(signal.kind || '') : '';
          if (!['offer', 'answer', 'candidate', 'stop'].includes(signalKind)) {
            return sendJson(ws, { type: 'ERROR', message: 'Invalid phone microphone signal.' });
          }
          if (JSON.stringify(signal).length > 120000) {
            return sendJson(ws, { type: 'ERROR', message: 'Phone microphone signal is too large.' });
          }
          if (ws._role === 'guest') {
            if (!guestId || !guest) return sendJson(ws, { type: 'ERROR', message: 'Guest microphone session required.' });
            broadcastRoomToRole(code, 'host', { type: 'PHONE_MIC_SIGNAL', guestId, signal });
          } else {
            const targetGuestId = sanitizeText(msg.guestId || '', 64);
            if (!targetGuestId || !room.guests[targetGuestId]) {
              return sendJson(ws, { type: 'ERROR', message: 'A valid guest is required for phone microphone signaling.' });
            }
            broadcastRoomToGuest(code, targetGuestId, { type: 'PHONE_MIC_SIGNAL', guestId: targetGuestId, signal });
          }
          break;
        }

        case 'QUEUE_SONG': {
          const libraryId = msg.libraryId || (typeof msg.songId === 'string' && msg.songId.startsWith('lib_') ? msg.songId : null);
          const catalogSong = typeof msg.songId === 'string' ? CATALOG.find((item) => item.id === msg.songId) : null;
          if (!catalogSong && !(libraryId && localLibrary.byId.has(libraryId))) {
            return sendJson(ws, { type: 'ERROR', message: 'Choose a valid catalog or local-library song.' });
          }
          const song = resolveSongInput(msg);
          const singerName = sanitizeText(msg.singerName || (guest ? guest.name : 'Host'), 32) || 'Singer';
          const partnerName = sanitizeText(msg.partnerName || '', 32);
          const mode = ['single', 'duet', 'multi'].includes(msg.mode) ? msg.mode : 'single';
          const dedication = sanitizeText(msg.dedication || '', 120);

          const entry = {
            queueId: 'q_' + crypto.randomBytes(5).toString('hex'),
            ...song,
            guestId: guestId || 'host',
            singerName,
            singerAvatar: guest ? (guest.avatar || '🎤') : '🎤',
            partnerName,
            mode,
            dedication,
            mystery: false,
            team: msg.team || null,
            autoApproved: ws._role === 'host',
            queuedAt: new Date().toISOString()
          };

          enqueueSong(room, entry);
          awardPoints(room, guestId, HYPE_REWARDS.QUEUE_SONG);
          room.activityFeed = Array.isArray(room.activityFeed) ? room.activityFeed : [];
          room.activityFeed.push({
            id: 'act_' + crypto.randomBytes(4).toString('hex'),
            who: singerName,
            avatar: entry.singerAvatar || '🎤',
            text: `added ${entry.title}`,
            at: Date.now()
          });
          if (room.activityFeed.length > 8) room.activityFeed = room.activityFeed.slice(-8);
          if (guestId && state.profiles.has(guestId)) {
            state.profiles.get(guestId).songsQueued = (state.profiles.get(guestId).songsQueued || 0) + 1;
            persistProfiles();
          }
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'QUEUE_MYSTERY': {
          const picked = CATALOG[Math.floor(Math.random() * CATALOG.length)];
          const singerName = sanitizeText(msg.singerName || (guest ? guest.name : 'Host'), 32) || 'Mystery Singer';
          const entry = {
            queueId: 'q_' + crypto.randomBytes(5).toString('hex'),
            ...picked,
            guestId: guestId || 'host',
            singerName,
            partnerName: '',
            mode: picked.duetFriendly ? 'duet' : 'single',
            dedication: 'Mystery Song Roulette!',
            mystery: true,
            autoApproved: ws._role === 'host',
            queuedAt: new Date().toISOString()
          };
          enqueueSong(room, entry);
          awardPoints(room, guestId, HYPE_REWARDS.QUEUE_SONG + 10);
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'START_MEDLEY': {
          const shuffled = [...CATALOG].sort(() => Math.random() - 0.5).slice(0, 3);
          const teamAName = sanitizeText(msg.teamA || 'Team Gold', 28);
          const teamBName = sanitizeText(msg.teamB || 'Team Neon', 28);

          shuffled.forEach((song, idx) => {
            const team = idx % 2 === 0 ? teamAName : teamBName;
            const medleySong = {
              queueId: 'q_' + crypto.randomBytes(5).toString('hex'),
              ...song,
              title: `[MEDLEY ${idx + 1}/3] ${song.title}`,
              durationSec: 32,
              lines: song.lines.slice(0, 5),
              guestId: `medley_${idx}`,
              singerName: team,
              partnerName: idx === 2 ? `${teamAName} vs ${teamBName}` : '',
              mode: idx === 2 ? 'multi' : 'duet',
              dedication: 'Team vs. Team Medley Mashup!',
              mystery: false,
              team: idx % 2 === 0 ? 'A' : 'B',
              autoApproved: true,
              queuedAt: new Date().toISOString()
            };
            room.queue.push(medleySong);
          });

          if (!room.nowPlaying && room.queue.length > 0) {
            room.nowPlaying = room.queue.shift();
          }
          room.battleVotes = { teamA: 0, teamB: 0 };
          persistRooms();
          broadcastRoom(code, {
            type: 'CALLOUT_PROMPT',
            prompt: `MEDLEY MASHUP STARTED: ${teamAName} vs ${teamBName}!`
          });
          broadcastRoomState(code);
          break;
        }

        case 'IMPORT_PLAYLIST': {
          const items = Array.isArray(msg.songs) ? msg.songs.slice(0, 20) : [];
          for (const item of items) {
            const song = resolveSongInput(item);
            const entry = {
              queueId: 'q_' + crypto.randomBytes(5).toString('hex'),
              ...song,
              guestId: guestId || 'host',
              singerName: sanitizeText(item.singerName || (guest ? guest.name : 'Playlist'), 32),
              partnerName: sanitizeText(item.partnerName || '', 32),
              mode: ['single', 'duet', 'multi'].includes(item.mode) ? item.mode : 'single',
              dedication: sanitizeText(item.dedication || '', 120),
              mystery: false,
              autoApproved: ws._role === 'host',
              queuedAt: new Date().toISOString()
            };
            enqueueSong(room, entry);
          }
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'REMOVE_QUEUED_SONG': {
          const qid = sanitizeText(msg.queueId, 64);
          const queued = [...room.queue, ...room.pendingQueue].find((song) => song.queueId === qid);
          if (ws._role !== 'host' && (!queued || queued.guestId !== guestId)) {
            return sendJson(ws, { type: 'ERROR', message: 'You can only remove your own queued song.' });
          }
          room.queue = room.queue.filter((s) => s.queueId !== qid);
          room.pendingQueue = room.pendingQueue.filter((s) => s.queueId !== qid);
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'MOVE_QUEUE_ITEM': {
          const qid = sanitizeText(msg.queueId, 64);
          const direction = msg.direction === 'down' ? 'down' : 'up';
          const idx = room.queue.findIndex((s) => s.queueId === qid);
          if (idx === -1) break;
          const targetIdx = direction === 'up' ? Math.max(0, idx - 1) : Math.min(room.queue.length - 1, idx + 1);
          if (targetIdx !== idx) {
            const [item] = room.queue.splice(idx, 1);
            room.queue.splice(targetIdx, 0, item);
            room.activityFeed = Array.isArray(room.activityFeed) ? room.activityFeed : [];
            room.activityFeed.push({
              id: 'act_' + crypto.randomBytes(4).toString('hex'),
              who: item.singerName || 'Singer',
              avatar: item.singerAvatar || '🎤',
              text: `moved ${direction} in the rotation`,
              at: Date.now()
            });
            if (room.activityFeed.length > 8) room.activityFeed = room.activityFeed.slice(-8);
            persistRooms();
            broadcastRoomState(code);
          }
          break;
        }

        case 'PASS_TURN': {
          const callerId = guestId || 'host';
          const idx = room.queue.findIndex((s) => s.guestId === callerId);
          if (idx === -1) {
            return sendJson(ws, { type: 'ERROR', message: 'You have no queued song to pass right now.' });
          }
          if (idx < room.queue.length - 1) {
            const [item] = room.queue.splice(idx, 1);
            room.queue.push(item);
            room.activityFeed = Array.isArray(room.activityFeed) ? room.activityFeed : [];
            room.activityFeed.push({
              id: 'act_' + crypto.randomBytes(4).toString('hex'),
              who: item.singerName || (guest ? guest.name : 'Host'),
              avatar: item.singerAvatar || (guest ? guest.avatar : '🎤'),
              text: 'passed this round (kept their song)',
              at: Date.now()
            });
            if (room.activityFeed.length > 8) room.activityFeed = room.activityFeed.slice(-8);
            persistRooms();
            broadcastRoomState(code);
          }
          break;
        }

        case 'HOLD_INTERMISSION': {
          const seconds = Math.max(5, Math.min(60, Number(msg.seconds) || 30));
          const who = guest ? guest.name : 'Host';
          const avatar = guest ? (guest.avatar || '🎤') : '🎤';
          room.activityFeed = Array.isArray(room.activityFeed) ? room.activityFeed : [];
          room.activityFeed.push({
            id: 'act_' + crypto.randomBytes(4).toString('hex'),
            who,
            avatar,
            text: `asked for +${seconds}s before starting`,
            at: Date.now()
          });
          if (room.activityFeed.length > 8) room.activityFeed = room.activityFeed.slice(-8);
          broadcastRoom(code, { type: 'INTERMISSION_HOLD', seconds, from: who });
          broadcastRoomState(code);
          break;
        }

        case 'PLAYBACK_UPDATE': {
          if (!room.nowPlaying) {
            return sendJson(ws, { type: 'ERROR', message: 'There is no song on stage to control.' });
          }
          const playback = normalizePlaybackState(room);
          const requestedRevision = Number(msg.revision);
          if (Number.isInteger(requestedRevision) && requestedRevision !== playback.revision) {
            return sendJson(ws, { type: 'ERROR', message: 'Stale playback revision. Request the latest room state.' });
          }
          const mediaDuration = room.nowPlaying.isLocalMedia && msg.durationSec > 0 ? msg.durationSec : 0;
          const durationSec = mediaDuration || playback.durationSec || Math.max(0, Number(room.nowPlaying.durationSec || 0));
          const requestedPosition = Number(msg.positionSec);
          const positionSec = Number.isFinite(requestedPosition)
            ? Math.max(0, Math.min(durationSec || requestedPosition, requestedPosition))
            : playback.positionSec;
          const isPlaying = Boolean(msg.isPlaying) && (!durationSec || positionSec < durationSec);
          room.playback = {
            ...playback,
            revision: playback.revision + 1,
            trackId: room.nowPlaying.id || null,
            queueId: room.nowPlaying.queueId || null,
            isPlaying,
            positionSec,
            durationSec,
            updatedAt: Date.now()
          };
          persistPlaybackState(code, !isPlaying);
          broadcastRoom(code, { type: 'PLAYBACK_STATE', playback: room.playback });
          break;
        }

        case 'ADVANCE_SONG': {
          if (room.nowPlaying && !msg.skipRecord) {
            const alreadyRecorded = room.history.some((h) => h.queueId === room.nowPlaying.queueId);
            if (!alreadyRecorded) {
              const quickEntry = {
                queueId: room.nowPlaying.queueId,
                title: room.nowPlaying.title,
                artist: room.nowPlaying.artist,
                 singerName: room.nowPlaying.singerName,
                 partnerName: room.nowPlaying.partnerName || '',
                 dedication: room.nowPlaying.dedication || '',
                 mode: room.nowPlaying.mode || 'single',
                score: null,
                hype: Math.round(room.hype),
                pitchAccuracy: null,
                heatmap: [],
                vocalTwin: null,
                scoringStatus: 'unscored',
                favoriteMoment: false,
                completedAt: new Date().toISOString()
              };
              quickEntry.mcLine = generateMcLine(room.settings.mcStyle, quickEntry);
              room.history.push(quickEntry);
              buildBracketFromHistory(room);
            }
          }
          room.nowPlaying = room.queue.length > 0 ? room.queue.shift() : null;
          room.skipVotes = [];
          room.chairsTurned = [];
          room.choirSwell = 0;
          room.hype = 55;
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'SONG_WRAPUP': {
          if (!room.nowPlaying) break;
          const score = !room.settings.cozyMode && allowUnverifiedScoring
            ? Math.max(0, Math.min(100, Math.round(Number(msg.score ?? 84))))
            : null;
          const hype = allowUnverifiedScoring
            ? Math.max(0, Math.min(100, Math.round(Number(msg.hype ?? room.hype ?? 80))))
            : Math.max(0, Math.min(100, Math.round(Number(room.hype ?? 50))));
          const pitchSamplesTotal = Number.isInteger(msg.pitchSamplesTotal) ? msg.pitchSamplesTotal : 0;
          const pitchSamplesHit = Number.isInteger(msg.pitchSamplesHit) ? msg.pitchSamplesHit : 0;
          const measuredPitch = pitchSamplesTotal > 10 && Number.isFinite(msg.pitchAccuracy);
          const pitchAccuracy = !room.settings.cozyMode && (allowUnverifiedScoring || measuredPitch)
            ? Math.max(0, Math.min(100, Math.round(Number(msg.pitchAccuracy ?? 82))))
            : null;
          const heatmap = !room.settings.cozyMode && (allowUnverifiedScoring || measuredPitch) && Array.isArray(msg.heatmap) ? msg.heatmap.slice(0, 16) : [];
          const vocalTwin = !room.settings.cozyMode && allowUnverifiedScoring && msg.vocalTwin && typeof msg.vocalTwin === 'object'
            ? {
                name: sanitizeText(msg.vocalTwin.name || 'Arena Powerhouse', 48),
                matchPct: Math.max(50, Math.min(99, Math.round(Number(msg.vocalTwin.matchPct || 88))))
              }
            : null;

          const wrapup = {
            queueId: room.nowPlaying.queueId,
            roomCode: room.code,
            title: room.nowPlaying.title,
            artist: room.nowPlaying.artist,
            singerName: room.nowPlaying.singerName,
            singerAvatar: room.nowPlaying.singerAvatar || '🎤',
            partnerName: room.nowPlaying.partnerName || '',
            dedication: room.nowPlaying.dedication || '',
            mode: room.nowPlaying.mode || 'single',
            score,
            hype,
            pitchAccuracy,
            measuredVocalScore: measuredPitch ? pitchAccuracy : null,
            pitchSamplesTotal,
            pitchSamplesHit,
            heatmap,
            vocalTwin,
            scoringStatus: room.settings.cozyMode ? 'unscored-cozy' : (allowUnverifiedScoring ? 'legacy-unverified' : (measuredPitch ? 'measured' : 'unscored')),
            autoEncore: hype >= 90,
            favoriteMoment: false,
            completedAt: new Date().toISOString()
          };
          wrapup.mcLine = generateMcLine(room.settings.mcStyle, wrapup);

          // Avoid duplicate entry for same queueId
          room.history = room.history.filter((h) => h.queueId !== wrapup.queueId);
          room.history.push(wrapup);
          room.lastWrapup = wrapup;
          buildBracketFromHistory(room);
          persistRooms();

          if (wrapup.score !== null) {
            recordHallOfFame({
              id: wrapup.queueId,
              roomCode: room.code,
              singerName: wrapup.singerName,
              singerAvatar: wrapup.singerAvatar,
              title: wrapup.title,
              artist: wrapup.artist,
              score: wrapup.score,
              pitchAccuracy: wrapup.pitchAccuracy,
              hype: wrapup.hype,
              completedAt: wrapup.completedAt
            });
          }

          broadcastRoom(code, { type: 'SONG_WRAPUP', wrapup });
          broadcastRoomState(code);
          break;
        }

        case 'MARK_FAVORITE': {
          const queueId = sanitizeText(msg.queueId, 64);
          const entry = room.history.find((item) => item.queueId === queueId);
          if (!entry) {
            return sendJson(ws, { type: 'ERROR', message: 'That performance is not in the room recap.' });
          }
          entry.favoriteMoment = msg.favorite !== false;
          if (room.lastWrapup && room.lastWrapup.queueId === queueId) {
            room.lastWrapup.favoriteMoment = entry.favoriteMoment;
          }
          persistRooms();
          broadcastRoom(code, {
            type: 'FAVORITE_MOMENT',
            queueId,
            favorite: entry.favoriteMoment
          });
          broadcastRoomState(code);
          break;
        }

        case 'START_LYRIC_CHALLENGE': {
          if (room.settings.cozyMode) {
            return sendJson(ws, { type: 'ERROR', message: 'Finish the Lyrics is disabled in Cozy mode.' });
          }
          const requestedSongId = sanitizeText(msg.songId || room.nowPlaying?.id || '', 80);
          const source = CATALOG.find((song) => song.id === requestedSongId) || room.nowPlaying;
          const lines = Array.isArray(source?.lines)
            ? source.lines.filter((line) => line && typeof line.text === 'string' && line.text.trim()).slice(0, 80)
            : [];
          if (!source || lines.length < 3) {
            return sendJson(ws, { type: 'ERROR', message: 'Finish the Lyrics needs a song with at least three lyric lines.' });
          }
          const promptIndex = crypto.randomInt(0, lines.length - 1);
          const answer = sanitizeText(lines[promptIndex + 1].text, 240);
          const distractorPool = CATALOG
            .flatMap((song) => Array.isArray(song.lines) ? song.lines : [])
            .map((line) => sanitizeText(line?.text, 240))
            .filter((text) => text && text !== answer && text !== sanitizeText(lines[promptIndex].text, 240));
          const distractors = [];
          for (const text of distractorPool) {
            if (!distractors.includes(text)) distractors.push(text);
            if (distractors.length >= 3) break;
          }
          if (distractors.length < 3) {
            return sendJson(ws, { type: 'ERROR', message: 'Finish the Lyrics needs more lyric choices.' });
          }
          const choices = [answer, ...distractors];
          for (let index = choices.length - 1; index > 0; index -= 1) {
            const swapIndex = crypto.randomInt(0, index + 1);
            [choices[index], choices[swapIndex]] = [choices[swapIndex], choices[index]];
          }
          const requestedDuration = Number(msg.durationSec);
          const durationSec = Number.isFinite(requestedDuration)
            ? Math.max(10, Math.min(60, requestedDuration))
            : 20;
          room.lyricChallenge = {
            roundId: `lc_${crypto.randomBytes(6).toString('hex')}`,
            sourceTitle: sanitizeText(source.title, 160),
            prompt: `What lyric comes next after “${sanitizeText(lines[promptIndex].text, 160)}”?`,
            choices,
            answerIndex: choices.indexOf(answer),
            endsAt: Date.now() + durationSec * 1000,
            answers: {}
          };
          persistRooms();
          const challenge = publicLyricChallenge(room.lyricChallenge);
          broadcastRoom(code, { type: 'LYRIC_CHALLENGE_STARTED', challenge });
          broadcastRoomState(code);
          break;
        }

        case 'SUBMIT_LYRIC_ANSWER': {
          const challenge = room.lyricChallenge;
          if (!challenge || !publicLyricChallenge(challenge)?.roundId) {
            return sendJson(ws, { type: 'ERROR', message: 'There is no active Finish the Lyrics round.' });
          }
          if (Date.now() >= challenge.endsAt) {
            return sendJson(ws, { type: 'ERROR', message: 'That Finish the Lyrics round has ended.' });
          }
          if (ws._role !== 'guest' || !guestId || !room.guests[guestId]) {
            return sendJson(ws, { type: 'ERROR', message: 'Join as a guest to answer the lyric challenge.' });
          }
          if (msg.roundId !== challenge.roundId) {
            return sendJson(ws, { type: 'ERROR', message: 'That lyric challenge is no longer current.' });
          }
          if (challenge.answers[guestId]) {
            return sendJson(ws, { type: 'ERROR', message: 'You already answered this lyric challenge.' });
          }
          const choiceIndex = Number(msg.choiceIndex);
          if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= challenge.choices.length) {
            return sendJson(ws, { type: 'ERROR', message: 'Choose one of the lyric answers.' });
          }
          const correct = choiceIndex === challenge.answerIndex;
          const points = correct ? 15 : 0;
          challenge.answers[guestId] = { choiceIndex, correct, points, submittedAt: Date.now() };
          room.guests[guestId].points = Math.min(1000000, Number(room.guests[guestId].points || 0) + points);
          persistRooms();
          sendJson(ws, {
            type: 'LYRIC_CHALLENGE_RESULT',
            roundId: challenge.roundId,
            correct,
            points
          });
          broadcastRoom(code, {
            type: 'LYRIC_CHALLENGE_PROGRESS',
            roundId: challenge.roundId,
            answeredCount: Object.keys(challenge.answers).length
          });
          broadcastRoomState(code);
          break;
        }

        case 'END_LYRIC_CHALLENGE': {
          const challenge = room.lyricChallenge;
          if (!challenge) break;
          const results = Object.entries(challenge.answers || {}).map(([id, answerRecord]) => ({
            name: publicText(room.guests[id]?.name, 64, 'Guest'),
            correct: answerRecord.correct === true,
            points: publicNumber(answerRecord.points, 0, 100, 0)
          })).sort((a, b) => Number(b.correct) - Number(a.correct) || b.points - a.points);
          room.lyricChallenge = null;
          persistRooms();
          broadcastRoom(code, {
            type: 'LYRIC_CHALLENGE_ENDED',
            roundId: challenge.roundId,
            correctChoice: publicText(challenge.choices[challenge.answerIndex], 240),
            results
          });
          broadcastRoomState(code);
          break;
        }

        case 'START_TRIVIA_ROUND': {
          if (room.settings.cozyMode) {
            return sendJson(ws, { type: 'ERROR', message: 'Party Trivia is disabled in Cozy mode.' });
          }
          const category = msg.category === 'music' ? 'music' : 'party';
          const bank = category === 'music' ? MUSIC_TRIVIA_BANK : TRIVIA_BANK;
          const requestedIndex = Number.isInteger(msg.questionIndex) ? msg.questionIndex : crypto.randomInt(0, bank.length);
          const question = bank[requestedIndex];
          if (!question) return sendJson(ws, { type: 'ERROR', message: `That ${category === 'music' ? 'music ' : ''}trivia question is not available.` });
          const durationSec = Math.max(10, Math.min(60, Number(msg.durationSec || 20)));
          room.triviaChallenge = {
            roundId: `${category === 'music' ? 'music_trivia' : 'trivia'}_${crypto.randomBytes(6).toString('hex')}`,
            category,
            question: question.question,
            choices: question.choices,
            answerIndex: question.answerIndex,
            endsAt: Date.now() + durationSec * 1000,
            answers: {}
          };
          persistRooms();
          const trivia = publicTriviaChallenge(room.triviaChallenge);
          broadcastRoom(code, { type: 'TRIVIA_STARTED', challenge: trivia });
          broadcastRoomState(code);
          break;
        }

        case 'SUBMIT_TRIVIA_ANSWER': {
          const challenge = room.triviaChallenge;
          const triviaLabel = challenge?.category === 'music' ? 'Music Trivia' : 'Party Trivia';
          if (!challenge || !publicTriviaChallenge(challenge)?.roundId) {
            return sendJson(ws, { type: 'ERROR', message: 'There is no active trivia round.' });
          }
          if (Date.now() >= challenge.endsAt) {
            return sendJson(ws, { type: 'ERROR', message: `That ${triviaLabel} round has ended.` });
          }
          if (ws._role !== 'guest' || !guestId || !room.guests[guestId]) {
            return sendJson(ws, { type: 'ERROR', message: `Join as a guest to answer ${triviaLabel}.` });
          }
          if (msg.roundId !== challenge.roundId) {
            return sendJson(ws, { type: 'ERROR', message: 'That trivia round is no longer current.' });
          }
          if (challenge.answers[guestId]) {
            return sendJson(ws, { type: 'ERROR', message: 'You already answered this trivia round.' });
          }
          const choiceIndex = Number(msg.choiceIndex);
          if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= challenge.choices.length) {
            return sendJson(ws, { type: 'ERROR', message: 'Choose one of the trivia answers.' });
          }
          const correct = choiceIndex === challenge.answerIndex;
          const points = correct ? 10 : 0;
          challenge.answers[guestId] = { choiceIndex, correct, points, submittedAt: Date.now() };
          room.guests[guestId].points = Math.min(1000000, Number(room.guests[guestId].points || 0) + points);
          persistRooms();
          sendJson(ws, { type: 'TRIVIA_RESULT', roundId: challenge.roundId, correct, points });
          broadcastRoom(code, {
            type: 'TRIVIA_PROGRESS',
            roundId: challenge.roundId,
            answeredCount: Object.keys(challenge.answers).length
          });
          broadcastRoomState(code);
          break;
        }

        case 'END_TRIVIA_ROUND': {
          const challenge = room.triviaChallenge;
          if (!challenge) break;
          const results = Object.entries(challenge.answers || {}).map(([id, answerRecord]) => ({
            name: publicText(room.guests[id]?.name, 64, 'Guest'),
            correct: answerRecord.correct === true,
            points: publicNumber(answerRecord.points, 0, 100, 0)
          })).sort((a, b) => Number(b.correct) - Number(a.correct) || b.points - a.points);
          room.triviaChallenge = null;
          persistRooms();
          broadcastRoom(code, {
            type: 'TRIVIA_ENDED',
            roundId: challenge.roundId,
            correctChoice: publicText(challenge.choices[challenge.answerIndex], 120),
            results
          });
          broadcastRoomState(code);
          break;
        }

        case 'REACTION_BURST': {
          if (room.settings.crowdEventsEnabled === false) {
            return sendJson(ws, { type: 'ERROR', message: 'Crowd events are disabled by the host.' });
          }
          const emoji = ALLOWED_REACTIONS.has(msg.emoji) ? msg.emoji : '🔥';
          room.hype = Math.min(100, (room.hype || 50) + 1);
          awardPoints(room, guestId, HYPE_REWARDS.REACTION_BURST);
          broadcastRoom(code, {
            type: 'REACTION_BURST',
            emoji,
            from: sanitizeText(msg.from || (guest ? guest.name : 'Crowd'), 24),
            avatar: guest ? (guest.avatar || '🎤') : '🎤'
          });
          broadcastRoomState(code);
          break;
        }

        case 'SET_VIBE': {
          const vibe = sanitizeText(msg.vibe, 20).toLowerCase();
          if (VALID_VIBES.has(vibe)) {
            room.vibe = vibe;
            persistRooms();
            broadcastRoomState(code);
          }
          break;
        }

        case 'SET_LIGHT_CUE': {
          const cue = sanitizeText(msg.cue, 24).toLowerCase();
          if (!VALID_LIGHT_CUES.has(cue)) {
            return sendJson(ws, { type: 'ERROR', message: 'That local light cue is not available.' });
          }
          room.settings.lightCue = cue;
          persistRooms();
          broadcastRoom(code, { type: 'LIGHT_CUE', cue, hardware: lightCueWebhook ? 'webhook-configured' : 'not-connected' });
          broadcastRoomState(code);
          deliverLightCueWebhook(code, cue);
          break;
        }

        case 'TOGGLE_APPROVAL': {
          const approvalRequired = typeof msg.enabled === 'boolean'
            ? msg.enabled
            : !room.settings.approvalRequired;
          room.settings.approvalRequired = approvalRequired;
          if (!approvalRequired && room.pendingQueue.length > 0) {
            const pending = room.pendingQueue.splice(0);
            for (const entry of pending) entry.autoApproved = true;
            room.queue = buildRoundRobinQueue(room.queue.concat(pending));
            if (!room.nowPlaying) {
              room.nowPlaying = room.queue.shift();
              room.skipVotes = [];
              room.chairsTurned = [];
            }
          }
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'APPROVE_SONG': {
          const qid = sanitizeText(msg.queueId, 64);
          const idx = room.pendingQueue.findIndex((s) => s.queueId === qid);
          if (idx !== -1) {
            const [approved] = room.pendingQueue.splice(idx, 1);
            approved.autoApproved = true;
            room.queue.push(approved);
            room.queue = buildRoundRobinQueue(room.queue);
            if (!room.nowPlaying) {
              room.nowPlaying = room.queue.shift();
            }
            persistRooms();
            broadcastRoomState(code);
          }
          break;
        }

        case 'REJECT_SONG': {
          const qid = sanitizeText(msg.queueId, 64);
          room.pendingQueue = room.pendingQueue.filter((s) => s.queueId !== qid);
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'VOTE_SKIP': {
          const voter = guestId || 'host';
          if (!room.skipVotes.includes(voter)) {
            room.skipVotes.push(voter);
          }
          const activeGuests = Math.max(1, Object.keys(room.guests).length);
          const threshold = Math.max(1, Math.ceil(activeGuests / 2));
          broadcastRoom(code, {
            type: 'CROWD_EVENT',
            event: 'RADIO_EDIT',
            from: guest ? guest.name : 'Host',
            votes: room.skipVotes.length,
            threshold
          });
          if (room.skipVotes.length >= threshold && room.nowPlaying) {
            room.nowPlaying = room.queue.length > 0 ? room.queue.shift() : null;
            room.skipVotes = [];
          }
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'TOGGLE_MC_STYLE': {
          if (room.settings.cozyMode) {
            room.settings.mcStyle = 'toast';
            persistRooms();
            broadcastRoomState(code);
            break;
          }
          const styles = ['toast', 'roast', 'hype'];
          if (msg.style && VALID_MC_STYLES.has(msg.style)) {
            room.settings.mcStyle = msg.style;
          } else {
            const nextIdx = (styles.indexOf(room.settings.mcStyle) + 1) % styles.length;
            room.settings.mcStyle = styles[nextIdx];
          }
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'TOGGLE_BLIND_AUDITION': {
          if (room.settings.cozyMode) {
            room.settings.blindAudition = false;
            room.chairsTurned = [];
            persistRooms();
            broadcastRoomState(code);
            break;
          }
          room.settings.blindAudition = typeof msg.enabled === 'boolean'
            ? msg.enabled
            : !room.settings.blindAudition;
          room.chairsTurned = [];
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'TURN_CHAIR': {
          if (room.settings.cozyMode) return sendJson(ws, { type: 'ERROR', message: 'Blind Audition is disabled in Cozy mode.' });
          const judgeName = sanitizeText(msg.name || (guest ? guest.name : 'Judge'), 32);
          if (!room.chairsTurned.includes(judgeName)) {
            room.chairsTurned.push(judgeName);
            room.hype = Math.min(100, room.hype + 6);
            awardPoints(room, guestId, HYPE_REWARDS.CHAIR_TURN);
          }
          persistRooms();
          broadcastRoom(code, {
            type: 'CROWD_EVENT',
            event: 'CHAIR_TURN',
            from: judgeName,
            chairsTurned: room.chairsTurned
          });
          broadcastRoomState(code);
          break;
        }

        case 'TOGGLE_HOT_POTATO': {
          if (room.settings.cozyMode) {
            room.settings.hotPotato = false;
            room.hotPotatoHolder = null;
            persistRooms();
            broadcastRoomState(code);
            break;
          }
          room.settings.hotPotato = typeof msg.enabled === 'boolean'
            ? msg.enabled
            : !room.settings.hotPotato;
          if (!room.settings.hotPotato) room.hotPotatoHolder = null;
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'SPIN_HOT_POTATO': {
          if (room.settings.cozyMode) return sendJson(ws, { type: 'ERROR', message: 'Pass-the-mic is disabled in Cozy mode.' });
          const guestList = Object.values(room.guests);
          const pool = guestList.length > 0
            ? guestList
            : [{ guestId: 'host', name: 'TV Host' }];
          const chosen = pool[Math.floor(Math.random() * pool.length)];
          room.hotPotatoHolder = {
            guestId: chosen.guestId,
            name: chosen.name,
            assignedAt: Date.now()
          };
          persistRooms();
          broadcastRoom(code, {
            type: 'HOT_POTATO_ASSIGN',
            guestId: chosen.guestId,
            name: chosen.name
          });
          broadcastRoomState(code);
          break;
        }

        case 'TOGGLE_ACAPPELLA': {
          room.settings.acappella = typeof msg.enabled === 'boolean'
            ? msg.enabled
            : !room.settings.acappella;
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'TOGGLE_SIP': {
          room.settings.sipCue = typeof msg.enabled === 'boolean'
            ? msg.enabled
            : !room.settings.sipCue;
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'TOGGLE_BILINGUAL': {
          room.settings.bilingual = typeof msg.enabled === 'boolean'
            ? msg.enabled
            : !room.settings.bilingual;
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'TOGGLE_CROWD_EVENTS': {
          room.settings.crowdEventsEnabled = typeof msg.enabled === 'boolean'
            ? msg.enabled
            : room.settings.crowdEventsEnabled === false;
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'TOGGLE_COZY_MODE': {
          room.settings.cozyMode = typeof msg.enabled === 'boolean'
            ? msg.enabled
            : !room.settings.cozyMode;
          if (room.settings.cozyMode) {
            room.vibe = 'christmas';
            room.settings.mcStyle = 'toast';
            room.settings.blindAudition = false;
            room.settings.hotPotato = false;
            room.hotPotatoHolder = null;
            room.battleVotes = { teamA: 0, teamB: 0 };
          }
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'SET_ENCORE_SETTINGS': {
          const difficulty = ['Easy', 'Normal', 'Expert'].includes(msg.difficulty) ? msg.difficulty : 'Normal';
          room.settings.encore = {
            enabled: msg.enabled === true,
            difficulty,
            tapMode: msg.tapMode === true
          };
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'SET_GIFT_MODE': {
          room.gift = room.gift || { enabled: false, revealed: false, honoreeName: '', honoreeAvatar: '🎁', welcome: '', dedication: '', countdownSec: 0, countdownEndsAt: 0 };
          room.gift.enabled = msg.enabled !== false;
          room.gift.revealed = false;
          room.gift.countdownEndsAt = 0;
          room.gift.honoreeName = sanitizeText(msg.honoreeName || '', 64);
          room.gift.honoreeAvatar = normalizeGiftAvatar(msg.honoreeAvatar);
          room.gift.welcome = sanitizeText(msg.welcome || '', 240);
          room.gift.dedication = sanitizeText(msg.dedication || '', 240);
          room.gift.countdownSec = normalizeGiftCountdown(msg.countdownSec);
          if (room.gift.enabled) {
            room.settings.cozyMode = true;
            room.vibe = 'christmas';
          }
          persistRooms();
          sendJson(ws, privateGiftState(room));
          broadcastRoomState(code);
          break;
        }

        case 'REVEAL_GIFT': {
          room.gift = room.gift || { enabled: false, revealed: false, honoreeName: '', honoreeAvatar: '🎁', welcome: '', dedication: '', countdownSec: 0, countdownEndsAt: 0 };
          if (!room.gift.enabled) return sendJson(ws, { type: 'ERROR', message: 'Set up Gift Mode before revealing it.' });
          revealGift(room);
          persistRooms();
          broadcastRoomState(code);
          sendJson(ws, privateGiftState(room));
          break;
        }

        case 'ADD_GIFT_SONG': {
          room.gift = room.gift || { enabled: false, revealed: false, honoreeName: '', welcome: '', dedication: '', countdownSec: 0, countdownEndsAt: 0, secretQueue: [] };
          if (!room.gift.enabled) return sendJson(ws, { type: 'ERROR', message: 'Enable Gift Mode before planning a private setlist.' });
          room.gift.secretQueue = Array.isArray(room.gift.secretQueue) ? room.gift.secretQueue : [];
          if (room.gift.secretQueue.length >= 20) return sendJson(ws, { type: 'ERROR', message: 'Gift setlist is limited to 20 songs.' });
          const song = resolveSongInput(msg);
          if (!song || !song.id) return sendJson(ws, { type: 'ERROR', message: 'Choose a valid catalog or local-library song.' });
          if (room.gift.secretQueue.some((item) => item.id === song.id)) return sendJson(ws, { type: 'ERROR', message: 'That song is already in the private Gift setlist.' });
          const mode = ['single', 'duet'].includes(msg.mode) ? msg.mode : 'single';
          room.gift.secretQueue.push({
            ...song,
            mode,
            partnerName: mode === 'duet' ? sanitizeText(msg.partnerName || '', 32) : '',
            dedication: sanitizeText(msg.dedication || '', 120)
          });
          persistRooms();
          sendJson(ws, privateGiftState(room));
          break;
        }

        case 'CLEAR_GIFT_QUEUE': {
          room.gift = room.gift || { enabled: false, revealed: false, honoreeName: '', welcome: '', dedication: '', countdownSec: 0, countdownEndsAt: 0, secretQueue: [] };
          room.gift.secretQueue = [];
          persistRooms();
          sendJson(ws, privateGiftState(room));
          break;
        }

        case 'REVEAL_GIFT_QUEUE': {
          room.gift = room.gift || { enabled: false, revealed: false, honoreeName: '', welcome: '', dedication: '', countdownSec: 0, countdownEndsAt: 0, secretQueue: [] };
          if (!room.gift.enabled) return sendJson(ws, { type: 'ERROR', message: 'Set up Gift Mode before revealing its setlist.' });
          const secretSongs = Array.isArray(room.gift.secretQueue) ? room.gift.secretQueue.splice(0, 20) : [];
          const singerName = sanitizeText(room.gift.honoreeName || 'Guest of Honor', 32);
          secretSongs.forEach((song) => enqueueSong(room, {
            queueId: 'q_' + crypto.randomBytes(5).toString('hex'),
            ...song,
            guestId: 'gift-honoree',
            singerName,
             singerAvatar: normalizeGiftAvatar(room.gift.honoreeAvatar),
            partnerName: song.mode === 'duet' ? sanitizeText(song.partnerName || '', 32) : '',
            mode: ['single', 'duet'].includes(song.mode) ? song.mode : 'single',
            dedication: sanitizeText(song.dedication || room.gift.dedication || 'A song chosen especially for you.', 120),
            mystery: false,
            autoApproved: true,
            queuedAt: new Date().toISOString()
          }));
          revealGift(room);
          persistRooms();
          broadcastRoomState(code);
          sendJson(ws, privateGiftState(room));
          break;
        }

        case 'CROWD_EVENT': {
          if (room.settings.crowdEventsEnabled === false) {
            return sendJson(ws, { type: 'ERROR', message: 'Crowd events are disabled by the host.' });
          }
          const eventName = sanitizeText(msg.event, 30).toUpperCase();
          if (room.settings.cozyMode && ['AIRHORN', 'BLACKOUT', 'MIRROR', 'SPEED_UP', 'CHIPMUNK', 'RADIO_EDIT', 'ROLE_SWAP', 'CHAIR_TURN'].includes(eventName)) {
            return sendJson(ws, { type: 'ERROR', message: 'Competitive and disruptive effects are disabled in Cozy mode.' });
          }
          if (!CROWD_EVENTS.has(eventName)) {
            return sendJson(ws, { type: 'ERROR', message: `Unsupported crowd event: ${eventName}` });
          }

          const isSabotage = Object.prototype.hasOwnProperty.call(SABOTAGE_COSTS, eventName);
          if (isSabotage && guest) {
            const now = Date.now();
            const elapsed = now - (guest.lastFxAt || 0);
            if (elapsed < COOLDOWN_MS) {
              return sendJson(ws, {
                type: 'COOLDOWN',
                event: eventName,
                remainingMs: COOLDOWN_MS - elapsed
              });
            }
            const cost = SABOTAGE_COSTS[eventName];
            if ((guest.points || 0) < cost) {
              return sendJson(ws, {
                type: 'ERROR',
                message: `Need ${cost} Party Points for ${eventName} (you have ${guest.points || 0})`
              });
            }
            guest.points -= cost;
            guest.lastFxAt = now;
            guest.sabotagesUsed = (guest.sabotagesUsed || 0) + 1;
          } else if (guest) {
            const reward = HYPE_REWARDS[eventName] || 5;
            guest.points = (guest.points || 0) + reward;
            guest.hypeSent = (guest.hypeSent || 0) + 1;
          }

          if (eventName === 'FIRE' || eventName === 'AIR_GUITAR' || eventName === 'JOIN_STAGE') {
            room.hype = Math.min(100, room.hype + 4);
          }

          if (eventName === 'JOIN_STAGE' && room.nowPlaying && guest) {
            if (!room.nowPlaying.partnerName) {
              room.nowPlaying.partnerName = guest.name;
              room.nowPlaying.mode = 'duet';
            }
          }

          persistRooms();
          broadcastRoom(code, {
            type: 'CROWD_EVENT',
            event: eventName,
            from: sanitizeText(msg.from || (guest ? guest.name : 'Host'), 32),
            payload: msg.payload || null
          });
          broadcastRoomState(code);
          break;
        }

        case 'ROLE_SWAP': {
          if (room.settings.crowdEventsEnabled === false) {
            return sendJson(ws, { type: 'ERROR', message: 'Crowd events are disabled by the host.' });
          }
          if (room.settings.cozyMode) {
            return sendJson(ws, { type: 'ERROR', message: 'Role swapping is disabled in Cozy mode.' });
          }
          if (room.nowPlaying) {
            const prevSinger = room.nowPlaying.singerName;
            const prevPartner = room.nowPlaying.partnerName || 'Crowd Partner';
            room.nowPlaying.singerName = prevPartner;
            room.nowPlaying.partnerName = prevSinger;
          }
          persistRooms();
          broadcastRoom(code, {
            type: 'CROWD_EVENT',
            event: 'ROLE_SWAP',
            from: guest ? guest.name : 'Host'
          });
          broadcastRoomState(code);
          break;
        }

        case 'BATTLE_VOTE': {
          if (room.settings.cozyMode) return sendJson(ws, { type: 'ERROR', message: 'Battle voting is disabled in Cozy mode.' });
          const team = sanitizeText(msg.team, 10).toUpperCase();
          if (team === 'A') room.battleVotes.teamA += 1;
          if (team === 'B') room.battleVotes.teamB += 1;
          awardPoints(room, guestId, 5);
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'RHYTHM_HIT': {
          if (room.settings.crowdEventsEnabled === false) {
            return sendJson(ws, { type: 'ERROR', message: 'Crowd events are disabled by the host.' });
          }
          const instrument = ['tambourine', 'clap', 'cowbell'].includes(msg.instrument)
            ? msg.instrument
            : 'clap';
          room.hype = Math.min(100, room.hype + 1.5);
          awardPoints(room, guestId, HYPE_REWARDS.RHYTHM_HIT);
          broadcastRoom(code, {
            type: 'RHYTHM_HIT',
            instrument,
            from: guest ? guest.name : 'Crowd'
          });
          break;
        }

        case 'CHOIR_SWELL': {
          if (room.settings.crowdEventsEnabled === false) {
            return sendJson(ws, { type: 'ERROR', message: 'Crowd events are disabled by the host.' });
          }
          room.choirSwell = Math.min(100, (room.choirSwell || 0) + 12);
          room.hype = Math.min(100, room.hype + 3);
          awardPoints(room, guestId, HYPE_REWARDS.CHOIR_SWELL);
          broadcastRoom(code, {
            type: 'CHOIR_SWELL',
            level: room.choirSwell,
            from: guest ? guest.name : 'Crowd'
          });
          broadcastRoomState(code);
          break;
        }

        case 'SEND_DEDICATION': {
          const text = sanitizeText(msg.text, 120);
          if (!text) return sendJson(ws, { type: 'ERROR', message: 'Dedication message cannot be empty' });
          const item = {
            id: 'd_' + crypto.randomBytes(4).toString('hex'),
            from: sanitizeText(msg.from || (guest ? guest.name : 'Host'), 32),
            text,
            sentAt: new Date().toISOString()
          };
          room.dedications.unshift(item);
          room.dedications = room.dedications.slice(0, 12);
          awardPoints(room, guestId, HYPE_REWARDS.DEDICATION);
          persistRooms();
          broadcastRoom(code, { type: 'SEND_DEDICATION', dedication: item });
          broadcastRoomState(code);
          break;
        }

        case 'ADD_MADLIB': {
          const target = sanitizeText(msg.target, 32);
          const replacement = sanitizeText(msg.replacement, 32);
          if (!target || !replacement) {
            return sendJson(ws, { type: 'ERROR', message: 'Both target and replacement words are required' });
          }
          room.madLibs.push({
            id: 'm_' + crypto.randomBytes(4).toString('hex'),
            target,
            replacement,
            by: guest ? guest.name : 'Host'
          });
          room.madLibs = room.madLibs.slice(-12);
          awardPoints(room, guestId, HYPE_REWARDS.MADLIB);
          persistRooms();
          broadcastRoom(code, {
            type: 'CROWD_EVENT',
            event: 'MADLIB',
            from: guest ? guest.name : 'Host',
            payload: { target, replacement }
          });
          broadcastRoomState(code);
          break;
        }

        case 'CLEAR_MADLIBS': {
          room.madLibs = [];
          persistRooms();
          broadcastRoomState(code);
          break;
        }

        case 'CALLOUT_PROMPT': {
          const prompt = sanitizeText(msg.prompt, 120);
          if (!prompt) break;
          room.lastCallout = { prompt, at: Date.now() };
          broadcastRoom(code, { type: 'CALLOUT_PROMPT', prompt });
          broadcastRoomState(code);
          break;
        }

        default:
          sendJson(ws, { type: 'ERROR', message: `Unknown message type: ${msg.type}` });
      }
    });

    ws.on('error', () => {});

    ws.on('close', () => {
      const code = ws._roomCode;
      const guestId = ws._guestId;
      removeSocketFromRoom(ws);
      if (code && guestId && !hasConnectedGuest(code, guestId)) {
        const room = state.rooms.get(code);
        if (room && room.guests[guestId]) {
          room.guests[guestId].online = false;
          persistRooms();
          broadcastRoomState(code);
        }
      }
    });
  });

  // Gentle choir swell decay tick
  const decayTimer = setInterval(() => {
    for (const room of state.rooms.values()) {
      if (room.choirSwell > 0) {
        room.choirSwell = Math.max(0, room.choirSwell - 5);
      }
    }
  }, 2000);
  decayTimer.unref();

  const mdns = options.enableMdns ? startMdnsResponder('karaoke.local', getLanIp()) : null;

  return {
    app,
    server,
    httpsServer,
    wss,
    downloader,
    state,
    mdns,
    close: () =>
      new Promise((resolve) => {
        clearInterval(decayTimer);
        if (mdns) mdns.close();
        for (const job of stemJobs.values()) {
          cancelStemJob(job);
        }
        downloader.close();
        const finish = () => {
          if (httpsServer && httpsServer.listening) {
            httpsServer.close(() => resolve());
          } else {
            resolve();
          }
        };
        wss.close(() => server.close(finish));
      })
  };
}

if (require.main === module) {
  const PORT = Number(process.env.PORT || 3000);
  const HTTPS_PORT = Number(process.env.HTTPS_PORT || 3443);
  const enableMdns = process.env.ENABLE_MDNS !== 'false';
  const enableHttps = process.env.ENABLE_HTTPS !== 'false';
  const enableExperimentalFeatures = process.env.ENABLE_EXPERIMENTAL_FEATURES === 'true';
  const { server, httpsServer, downloader } = createServerInstance({ enableMdns, enableHttps, enableExperimentalFeatures });
  const lanIp = getLanIp();

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`\n🎤 karaoke-mvp v${VERSION} Gold Edition listening!`);
    console.log(`   TV Host (This PC, Mic Ready) : http://localhost:${PORT}/host.html`);
    console.log(`   Launch Hub (LAN)             : http://${lanIp}:${PORT}/`);
    console.log(`   mDNS Name                    : http://karaoke.local:${PORT}/`);
    console.log(`   Guest Remote                 : http://${lanIp}:${PORT}/guest.html`);
    console.log(`   Road Trip Mode               : http://${lanIp}:${PORT}/roadtrip.html`);
    console.log(`   Party Recap                  : http://${lanIp}:${PORT}/recap.html?room=CODE`);
    const downloaderStatus = downloader.getStatus();
    console.log(`   YouTube local import         : ${downloaderStatus.available ? 'ready' : 'unavailable'}${enableExperimentalFeatures ? '' : ' (experimental features disabled)'}`);
  });

  if (httpsServer) {
    httpsServer.on('error', (err) => {
      console.warn(`   [HTTPS] Port ${HTTPS_PORT} unavailable (${err.code || err.message}); continuing on HTTP.`);
    });
    httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
      console.log(`   TV Host HTTPS (LAN Mic/Cam)  : https://${lanIp}:${HTTPS_PORT}/host.html\n`);
    });
  }
}

module.exports = {
  VERSION,
  CATALOG,
  COOLDOWN_MS,
  SABOTAGE_COSTS,
  sanitizeText,
  parseLrc,
  buildRoundRobinQueue,
  generateRoomCode,
  generateMcLine,
  computeSuperlatives,
  createServerInstance
};

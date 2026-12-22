'use strict';

const { MAX_LRC_BYTES } = require('./library');
const { sanitizeText } = require('./karaoke-utils');

const WS_MESSAGE_TYPES = new Set([
  'PING', 'HOST_CREATE_ROOM', 'GUEST_JOIN', 'STAGE_JOIN', 'SAVE_PROFILE',
  'PHONE_MIC_UPDATE', 'PHONE_MIC_SIGNAL', 'QUEUE_SONG', 'QUEUE_MYSTERY',
  'START_MEDLEY', 'IMPORT_PLAYLIST', 'REMOVE_QUEUED_SONG', 'PLAYBACK_UPDATE',
  'ADVANCE_SONG', 'SONG_WRAPUP', 'REACTION_BURST', 'SET_VIBE', 'SET_LIGHT_CUE', 'TOGGLE_APPROVAL',
  'APPROVE_SONG', 'REJECT_SONG', 'VOTE_SKIP', 'TOGGLE_MC_STYLE',
  'TOGGLE_BLIND_AUDITION', 'TURN_CHAIR', 'TOGGLE_HOT_POTATO', 'SPIN_HOT_POTATO',
  'TOGGLE_ACAPPELLA', 'TOGGLE_SIP', 'TOGGLE_BILINGUAL', 'TOGGLE_CROWD_EVENTS', 'TOGGLE_COZY_MODE',
  'SET_ENCORE_SETTINGS', 'SET_GIFT_MODE', 'REVEAL_GIFT', 'ADD_GIFT_SONG', 'CLEAR_GIFT_QUEUE',
  'REVEAL_GIFT_QUEUE', 'CROWD_EVENT', 'ROLE_SWAP', 'MARK_FAVORITE', 'START_LYRIC_CHALLENGE',
  'SUBMIT_LYRIC_ANSWER', 'END_LYRIC_CHALLENGE', 'START_TRIVIA_ROUND', 'SUBMIT_TRIVIA_ANSWER',
  'END_TRIVIA_ROUND', 'BATTLE_VOTE', 'RHYTHM_HIT', 'CHOIR_SWELL', 'SEND_DEDICATION', 'ADD_MADLIB',
  'CLEAR_MADLIBS', 'CALLOUT_PROMPT', 'MOVE_QUEUE_ITEM', 'PASS_TURN', 'HOLD_INTERMISSION'
]);

const WS_ACTION_FIELDS = Object.freeze({
  PING: ['ts'],
  HOST_CREATE_ROOM: ['code'],
  GUEST_JOIN: ['code', 'guestId', 'name', 'avatar', 'badgeColor'],
  STAGE_JOIN: ['code'],
  SAVE_PROFILE: ['displayName', 'avatar', 'badgeColor', 'preferredTempo', 'preferredKey', 'favorites', 'vocalRange'],
  PHONE_MIC_UPDATE: ['active', 'level', 'pitchHz'],
  PHONE_MIC_SIGNAL: ['guestId', 'signal'],
  QUEUE_SONG: ['songId', 'libraryId', 'lrcText', 'title', 'artist', 'customLyrics', 'singerName', 'mode', 'partnerName', 'dedication', 'team'],
  QUEUE_MYSTERY: ['singerName'],
  START_MEDLEY: ['teamA', 'teamB'],
  IMPORT_PLAYLIST: ['songs'],
  REMOVE_QUEUED_SONG: ['queueId'],
  MOVE_QUEUE_ITEM: ['queueId', 'direction'],
  PASS_TURN: [],
  HOLD_INTERMISSION: ['seconds'],
  PLAYBACK_UPDATE: ['revision', 'isPlaying', 'positionSec', 'durationSec'],
  MARK_FAVORITE: ['queueId', 'favorite'],
  START_LYRIC_CHALLENGE: ['songId', 'durationSec'],
  SUBMIT_LYRIC_ANSWER: ['roundId', 'choiceIndex'],
  END_LYRIC_CHALLENGE: [],
  START_TRIVIA_ROUND: ['questionIndex', 'durationSec', 'category'],
  SUBMIT_TRIVIA_ANSWER: ['roundId', 'choiceIndex'],
  END_TRIVIA_ROUND: [],
  ADVANCE_SONG: ['skipRecord'],
  SONG_WRAPUP: ['score', 'hype', 'pitchAccuracy', 'pitchSamplesTotal', 'pitchSamplesHit', 'heatmap', 'vocalTwin'],
  REACTION_BURST: ['emoji', 'from'],
  SET_VIBE: ['vibe'],
  SET_LIGHT_CUE: ['cue'],
  TOGGLE_APPROVAL: ['enabled'],
  APPROVE_SONG: ['queueId'],
  REJECT_SONG: ['queueId'],
  VOTE_SKIP: [],
  TOGGLE_MC_STYLE: ['style'],
  TOGGLE_BLIND_AUDITION: ['enabled'],
  TURN_CHAIR: ['name'],
  TOGGLE_HOT_POTATO: ['enabled'],
  SPIN_HOT_POTATO: [],
  TOGGLE_ACAPPELLA: ['enabled'],
  TOGGLE_SIP: ['enabled'],
  TOGGLE_BILINGUAL: ['enabled'],
  TOGGLE_CROWD_EVENTS: ['enabled'],
  TOGGLE_COZY_MODE: ['enabled'],
  SET_ENCORE_SETTINGS: ['enabled', 'difficulty', 'tapMode'],
  SET_GIFT_MODE: ['enabled', 'honoreeName', 'honoreeAvatar', 'welcome', 'dedication', 'countdownSec'],
  REVEAL_GIFT: [],
  ADD_GIFT_SONG: ['songId', 'libraryId', 'partnerName', 'mode', 'dedication'],
  CLEAR_GIFT_QUEUE: [],
  REVEAL_GIFT_QUEUE: [],
  CROWD_EVENT: ['event', 'from', 'payload'],
  ROLE_SWAP: [],
  BATTLE_VOTE: ['team'],
  RHYTHM_HIT: ['instrument'],
  CHOIR_SWELL: [],
  SEND_DEDICATION: ['text', 'from'],
  ADD_MADLIB: ['target', 'replacement'],
  CLEAR_MADLIBS: [],
  CALLOUT_PROMPT: ['prompt']
});

const WS_PLAYLIST_ITEM_FIELDS = new Set([
  'songId', 'libraryId', 'lrcText', 'title', 'artist', 'customLyrics',
  'singerName', 'mode', 'partnerName', 'dedication', 'team'
]);

const WS_STRING_LIMITS = {
  sessionToken: 512,
  code: 10,
  guestId: 64,
  name: 64,
  displayName: 64,
  avatar: 16,
  badgeColor: 24,
  singerName: 64,
  partnerName: 64,
  dedication: 240,
  title: 160,
  artist: 120,
  lrcText: MAX_LRC_BYTES,
  customLyrics: 6000,
  songId: 80,
  libraryId: 80,
  queueId: 80,
  direction: 8,
  roundId: 80,
  team: 40,
  teamA: 40,
  teamB: 40,
  style: 24,
  vibe: 32,
  cue: 24,
  event: 32,
  from: 64,
  instrument: 24,
  emoji: 16,
  mode: 16,
  text: 240,
  target: 64,
  replacement: 64,
  prompt: 240,
  honoreeName: 64,
  welcome: 240
};

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function normalizeVocalRangeSnapshot(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const lowHz = Number(value.lowHz);
  const highHz = Number(value.highHz);
  const sampleCount = Number(value.sampleCount);
  if (!Number.isFinite(lowHz) || !Number.isFinite(highHz) || lowHz < 65 || highHz > 1400 || lowHz > highHz) return null;
  if (!Number.isFinite(sampleCount) || sampleCount < 0 || sampleCount > 10000) return null;
  return {
    lowHz: Number(lowHz.toFixed(2)),
    highHz: Number(highHz.toFixed(2)),
    sampleCount: Math.round(sampleCount),
    ...(typeof value.updatedAt === 'string' ? { updatedAt: sanitizeText(value.updatedAt, 40) } : {})
  };
}

function validateWsMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return 'Message must be a JSON object.';
  if (typeof msg.type !== 'string' || msg.type.length === 0 || msg.type.length > 48) {
    return 'Message type must be a short string.';
  }
  if (!WS_MESSAGE_TYPES.has(msg.type)) return `Unknown message type: ${msg.type}`;

  const allowedFields = new Set(['type', 'sessionToken', ...(WS_ACTION_FIELDS[msg.type] || [])]);
  for (const field of Object.keys(msg)) {
    if (!allowedFields.has(field)) return `Unexpected field for ${msg.type}: ${field}`;
  }

  for (const [field, maxLength] of Object.entries(WS_STRING_LIMITS)) {
    if (hasOwn(msg, field) && (typeof msg[field] !== 'string' || msg[field].length > maxLength)) {
      return `${field} must be a string of at most ${maxLength} characters.`;
    }
  }

  if (hasOwn(msg, 'ts') && typeof msg.ts !== 'string' && !Number.isFinite(msg.ts)) {
    return 'Heartbeat timestamp must be a number or string.';
  }

  const optionalBoolean = (field) => {
    if (hasOwn(msg, field) && typeof msg[field] !== 'boolean') return `${field} must be a boolean.`;
    return null;
  };
  const optionalNumber = (field, min, max, integer = false) => {
    if (!hasOwn(msg, field)) return null;
    if (!Number.isFinite(msg[field]) || (integer && !Number.isInteger(msg[field])) || msg[field] < min || msg[field] > max) {
      return `${field} is outside its allowed range.`;
    }
    return null;
  };

  for (const field of ['autoQueue', 'enabled', 'active', 'isPlaying', 'skipRecord', 'favorite']) {
    const error = optionalBoolean(field);
    if (error) return error;
  }
  for (const [field, min, max, integer] of [
    ['level', 0, 1, false],
    ['pitchHz', 0, 1400, false],
    ['positionSec', 0, 86400, false],
    ['durationSec', 0, 86400, false],
    ['revision', 0, Number.MAX_SAFE_INTEGER, true],
    ['score', 0, 100, true],
    ['hype', 0, 100, true],
    ['pitchAccuracy', 0, 100, true],
    ['pitchSamplesTotal', 0, 100000, true],
    ['pitchSamplesHit', 0, 100000, true],
    ['preferredTempo', 0.7, 1.4, false],
    ['preferredKey', -6, 6, true],
    ['choiceIndex', 0, 3, true],
    ['questionIndex', 0, 99, true],
    ['countdownSec', 0, 30, true],
    ['seconds', 5, 60, true]
  ]) {
    const error = optionalNumber(field, min, max, integer);
    if (error) return error;
  }

  switch (msg.type) {
    case 'PHONE_MIC_SIGNAL': {
      if (!msg.signal || typeof msg.signal !== 'object' || Array.isArray(msg.signal)) return 'Microphone signal must be an object.';
      for (const field of Object.keys(msg.signal)) {
        if (!['kind', 'description', 'candidate'].includes(field)) return `Unexpected microphone signal field: ${field}`;
      }
      const signalKind = typeof msg.signal.kind === 'string' ? msg.signal.kind : '';
      if (!['offer', 'answer', 'candidate', 'stop'].includes(signalKind)) return 'Invalid phone microphone signal.';
      if (hasOwn(msg.signal, 'description')) {
        if (!msg.signal.description || typeof msg.signal.description !== 'object' || Array.isArray(msg.signal.description)) {
          return 'Microphone signal description must be an object.';
        }
        for (const field of Object.keys(msg.signal.description)) {
          if (!['type', 'sdp'].includes(field)) return `Unexpected microphone description field: ${field}`;
        }
        if (hasOwn(msg.signal.description, 'type') && (typeof msg.signal.description.type !== 'string' || msg.signal.description.type.length > 16)) {
          return 'Microphone description type is invalid.';
        }
        if (hasOwn(msg.signal.description, 'sdp') && (typeof msg.signal.description.sdp !== 'string' || msg.signal.description.sdp.length > 50000)) {
          return 'Microphone description SDP is too large.';
        }
      }
      if (hasOwn(msg.signal, 'candidate') && msg.signal.candidate !== null
        && (typeof msg.signal.candidate !== 'object' || Array.isArray(msg.signal.candidate))) {
        return 'Microphone ICE candidate must be an object or null.';
      }
      if (JSON.stringify(msg.signal).length > 120000) return 'Phone microphone signal is too large.';
      break;
    }
    case 'PHONE_MIC_UPDATE':
      if (!hasOwn(msg, 'level') || !hasOwn(msg, 'pitchHz') || !hasOwn(msg, 'active')) return 'Microphone samples require level, pitchHz, and active.';
      break;
    case 'SAVE_PROFILE':
      if (hasOwn(msg, 'favorites')) {
        if (!Array.isArray(msg.favorites) || msg.favorites.length > 50 || msg.favorites.some((id) => typeof id !== 'string' || id.length > 60)) {
          return 'Favorites must contain at most 50 short string IDs.';
        }
      }
      if (hasOwn(msg, 'vocalRange')) {
        if (msg.vocalRange !== null && (typeof msg.vocalRange !== 'object' || Array.isArray(msg.vocalRange))) return 'Vocal range must be an object or null.';
        if (msg.vocalRange) {
          for (const field of Object.keys(msg.vocalRange)) {
            if (!['lowHz', 'highHz', 'sampleCount'].includes(field)) return `Unexpected vocal range field: ${field}`;
          }
          if (!Number.isFinite(msg.vocalRange.lowHz) || !Number.isFinite(msg.vocalRange.highHz)
            || msg.vocalRange.lowHz < 65 || msg.vocalRange.highHz > 1400
            || msg.vocalRange.lowHz > msg.vocalRange.highHz) return 'Vocal range frequencies are invalid.';
          if (!Number.isInteger(msg.vocalRange.sampleCount) || msg.vocalRange.sampleCount < 0 || msg.vocalRange.sampleCount > 10000) return 'Vocal range sample count is invalid.';
        }
      }
      break;
    case 'IMPORT_PLAYLIST':
      if (!Array.isArray(msg.songs) || msg.songs.length > 20 || msg.songs.some((song) => !song || typeof song !== 'object' || Array.isArray(song))) {
        return 'Playlist songs must contain at most 20 JSON objects.';
      }
      for (const song of msg.songs) {
        for (const field of Object.keys(song)) {
          if (!WS_PLAYLIST_ITEM_FIELDS.has(field)) return `Unexpected playlist field: ${field}`;
        }
        for (const [field, maxLength] of Object.entries(WS_STRING_LIMITS)) {
          if (hasOwn(song, field) && (typeof song[field] !== 'string' || song[field].length > maxLength)) {
            return `Playlist ${field} must be a string of at most ${maxLength} characters.`;
          }
        }
        if (hasOwn(song, 'mode') && !['single', 'duet', 'multi'].includes(song.mode)) return 'Playlist mode is invalid.';
      }
      break;
    case 'SONG_WRAPUP':
      if (hasOwn(msg, 'heatmap') && (!Array.isArray(msg.heatmap) || msg.heatmap.length > 16
        || msg.heatmap.some((sample) => sample !== null && (!Number.isFinite(sample) || sample < 0 || sample > 100)))) {
        return 'Heatmap must contain at most 16 samples between 0 and 100.';
      }
      if (Number.isInteger(msg.pitchSamplesHit) && Number.isInteger(msg.pitchSamplesTotal)
        && msg.pitchSamplesHit > msg.pitchSamplesTotal) return 'Pitch hits cannot exceed total pitch samples.';
      if (hasOwn(msg, 'vocalTwin') && msg.vocalTwin !== null && (typeof msg.vocalTwin !== 'object' || Array.isArray(msg.vocalTwin))) return 'Vocal Twin data must be an object.';
      if (msg.vocalTwin && typeof msg.vocalTwin === 'object') {
        for (const field of Object.keys(msg.vocalTwin)) {
          if (!['name', 'matchPct'].includes(field)) return `Unexpected Vocal Twin field: ${field}`;
        }
        if (hasOwn(msg.vocalTwin, 'name') && (typeof msg.vocalTwin.name !== 'string' || msg.vocalTwin.name.length > 64)) return 'Vocal Twin name is invalid.';
        if (hasOwn(msg.vocalTwin, 'matchPct') && (!Number.isFinite(msg.vocalTwin.matchPct) || msg.vocalTwin.matchPct < 0 || msg.vocalTwin.matchPct > 100)) return 'Vocal Twin match percentage is invalid.';
      }
      break;
    case 'CROWD_EVENT':
      if (!hasOwn(msg, 'event') || typeof msg.event !== 'string') return 'Crowd events require an event name.';
      if (hasOwn(msg, 'payload') && msg.payload !== null && (typeof msg.payload !== 'object' || Array.isArray(msg.payload))) return 'Crowd event payload must be an object or null.';
      if (hasOwn(msg, 'payload') && JSON.stringify(msg.payload).length > 16000) return 'Crowd event payload is too large.';
      break;
    case 'QUEUE_SONG':
      if (hasOwn(msg, 'mode') && !['single', 'duet', 'multi'].includes(msg.mode)) return 'Performance mode is invalid.';
      break;
    default:
      break;
  }

  return null;
}

module.exports = {
  WS_ACTION_FIELDS,
  WS_MESSAGE_TYPES,
  WS_PLAYLIST_ITEM_FIELDS,
  WS_STRING_LIMITS,
  hasOwn,
  normalizeVocalRangeSnapshot,
  validateWsMessage
};

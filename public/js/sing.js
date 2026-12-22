'use strict';

(() => {
  const params = new URLSearchParams(window.location.search);
  const initialMode = params.get('mode') === 'guest' ? 'guest' : 'host';
  document.body.classList.toggle('sing-guest', initialMode === 'guest');
  if (initialMode === 'guest') {
    document.title = 'Guest Remote · SundayRoom Sing';
    document.querySelector('.brand').href = '/';
  }
  const storageKey = 'sundayroom.sing.';
  const state = {
    mode: initialMode,
    ws: null,
    connected: false,
    reconnect: true,
    token: localStorage.getItem(`${storageKey}${initialMode}.token`) || '',
    code: params.get('room') || localStorage.getItem(`${storageKey}${initialMode}.code`) || '',
    name: localStorage.getItem(`${storageKey}guest.name`) || '',
    room: null,
    gift: { enabled: false, revealed: false, honoreeName: '', honoreeAvatar: '🎁', welcome: '', dedication: '', countdownSec: 0, countdownEndsAt: 0, secretQueue: [] },
    wrapup: null,
    catalog: [],
    library: [],
    profile: null,
    serverCapabilities: null,
    trivia: { answeredRoundId: '', resultText: '', lastSummary: '' },
    lyricChallenge: { answeredRoundId: '', resultText: '', lastSummary: '' },
    search: '',
    guestSection: 'songs',
    guestSearchDraft: '',
    guestJoinError: '',
    guestOpenDetails: new Set(),
    advancedToolsOpen: false,
    lightCueStatus: '',
    genre: '',
    language: '',
    difficulty: '',
    format: '',
    duetOnly: false,
    dedication: '',
    partnerName: localStorage.getItem(`${storageKey}guest.partner`) || '',
    favoriteOnly: false,
    playback: { startedAt: 0, mediaId: '', queueId: '', demo: false, autoStart: false, lastSyncAt: 0, mediaError: '' },
    phoneMic: { active: false, stream: null, context: null, source: null, analyser: null, timer: null, peer: null, audioEnabled: false },
    vocalRange: loadSavedVocalRange(),
    remoteMic: null,
    stageOutputProfile: localStorage.getItem('karaoke_audio_output_profile') === 'network' ? 'network' : 'direct',
    stageOffsetMs: Number.isFinite(Number(localStorage.getItem('karaoke_lyric_offset_ms'))) ? Math.max(-1500, Math.min(1500, Number(localStorage.getItem('karaoke_lyric_offset_ms')))) : 0,
    stageTempo: Number.isFinite(Number(localStorage.getItem('karaoke_stage_tempo'))) ? Math.max(0.75, Math.min(1.25, Number(localStorage.getItem('karaoke_stage_tempo')))) : 1,
    soundcheck: {
      active: false,
      status: 'Mic monitoring is muted by default.',
      latency: 'Browser latency not measured.',
      micId: localStorage.getItem('karaoke_soundcheck_mic') || '',
      mic2Id: localStorage.getItem('karaoke_soundcheck_mic2') || '',
      outputId: localStorage.getItem('karaoke_soundcheck_output') || '',
      devices: { inputs: [], outputs: [] },
      range1: loadSoundcheckRange(1),
      range2: loadSoundcheckRange(2)
    },
    preflight: { outputTested: false, giftPreviewed: false },
    concertMode: false,
    crowdDedication: '',
    giftDraft: { songId: '', mode: 'single', partnerName: '', dedication: '' },
    encore: {
      queueId: '',
      session: { score: 0, streak: 0, maxStreak: 0, samples: 0, hits: 0, lastPoints: 0, multiplier: 1, difficulty: 'Normal' },
      lastSampleAt: 0,
      trail: [],
      currentHz: 0,
      feedbackText: '',
      feedbackKind: '',
      feedbackUntil: 0,
      tapActiveUntil: 0,
      hitLines: new Set()
    },
    intermission: { active: false, queueId: '', endsAt: 0, totalSec: 15, prevSummary: '' },
    peekUntil: 0,
    hostVolume: 0.85,
    hostGuideVocal: 0.2,
    hostMuted: false
  };

  const screen = document.getElementById('screen');
  const connectionBadge = document.getElementById('connectionBadge');
  const stageThemeSelect = document.getElementById('stageThemeSelect');
  const concertToggleBtn = document.getElementById('btnConcertToggle');
  const toast = document.getElementById('toast');
  const recoveryPanel = document.getElementById('connection-recovery');
  const recoveryMessage = document.getElementById('connection-recovery-message');
  const recoverySnapshot = document.getElementById('connection-recovery-snapshot');
  let toastTimer = null;
  let syncTestContext = null;
  let connectionAttempt = 0;
  let playbackReceivedAt = 0;
  let guestLinkConfig = {};
  const phoneAudioPeers = new Map();
  let stageCdgPlayer = null;
  let stageCdgCanvas = null;
  let stageCdgKey = '';
  let stageCdgBuffer = null;
  let stageCdgBufferKey = '';
  let hostAudioEngine = null;
  let hostSoundcheckTimer = null;
  let soundcheckDevicesLoaded = false;
  let soundcheckDeviceListenerBound = false;
  let triviaExpiryTimer = null;
  let giftCountdownTimer = null;
  let wrapupTimer = null;
  let lastActiveLyricIndex = -1;
  let lastLyricQueueId = '';
  let guestSearchDebounce = null;
  let stageClockRaf = 0;
  const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

  function applyRoomTheme(vibe = 'gold') {
    const normalized = String(vibe || 'gold').trim().toLowerCase() || 'gold';
    document.documentElement.setAttribute('data-vibe', normalized);
    if (stageThemeSelect && Array.from(stageThemeSelect.options).some((opt) => opt.value === normalized)) {
      stageThemeSelect.value = normalized;
    }
  }

  function resetEncoreSession(queueId = '') {
    const difficulty = state.room?.settings?.encore?.difficulty || 'Normal';
    state.encore = {
      queueId,
      session: { score: 0, streak: 0, maxStreak: 0, samples: 0, hits: 0, lastPoints: 0, multiplier: 1, difficulty },
      lastSampleAt: 0,
      trail: [],
      currentHz: 0,
      feedbackText: '',
      feedbackKind: '',
      feedbackUntil: 0,
      tapActiveUntil: 0,
      hitLines: new Set()
    };
  }

  if (stageThemeSelect) {
    stageThemeSelect.classList.toggle('hidden', state.mode !== 'host');
    stageThemeSelect.addEventListener('change', () => {
      if (state.mode !== 'host') return;
      const nextVibe = stageThemeSelect.value || 'gold';
      applyRoomTheme(nextVibe);
      send({ type: 'SET_VIBE', vibe: nextVibe });
      const labels = {
        gold: 'Velvet Concert',
        christmas: 'Christmas Cozy',
        colombia: 'Noche Colombiana',
        club: 'Midnight Club',
        retro: '80s Synthwave',
        'emerald-vip': 'Emerald VIP'
      };
      showToast(`Stage theme switched to ${labels[nextVibe] || nextVibe}.`);
    });
  }

  if (concertToggleBtn) {
    concertToggleBtn.classList.toggle('hidden', state.mode !== 'host');
    concertToggleBtn.addEventListener('click', () => {
      if (state.mode !== 'host') return;
      state.concertMode = !state.concertMode;
      document.body.classList.toggle('concert-mode', state.concertMode);
      concertToggleBtn.setAttribute('aria-pressed', String(state.concertMode));
      concertToggleBtn.textContent = state.concertMode ? 'Exit Concert' : 'Concert View';
      if (state.concertMode) window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    });
  }

  function spawnStageReaction(emoji, who = '') {
    const layer = document.getElementById('singReactionLayer');
    if (!layer || prefersReducedMotion()) return;
    const bubble = document.createElement('div');
    bubble.className = 'floating-reaction';
    bubble.style.left = `${12 + Math.random() * 72}%`;
    bubble.textContent = `${emoji} `;
    if (who) {
      const label = document.createElement('span');
      label.textContent = who;
      bubble.appendChild(label);
    }
    layer.appendChild(bubble);
    window.setTimeout(() => bubble.remove(), 3300);
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
  }

  function normalizeVocalRange(value) {
    return window.KaraokeVocalRange?.normalize ? window.KaraokeVocalRange.normalize(value) : { lowHz: 0, highHz: 0, sampleCount: 0, updatedAt: '' };
  }

  function vocalRangeStorageKey() {
    const guestId = localStorage.getItem(`${storageKey}guest.id`) || 'anonymous';
    return `${storageKey}guest.${guestId}.vocal-range`;
  }

  function soundcheckRangeStorageKey(channel) {
    return `${storageKey}host.soundcheck-range-${channel}`;
  }

  function readStoredVocalRange(key) {
    try {
      return normalizeVocalRange(JSON.parse(localStorage.getItem(key) || 'null'));
    } catch {
      return normalizeVocalRange(null);
    }
  }

  function loadSavedVocalRange() {
    return readStoredVocalRange(vocalRangeStorageKey());
  }

  function loadSoundcheckRange(channel) {
    return readStoredVocalRange(soundcheckRangeStorageKey(channel));
  }

  function persistVocalRange() {
    localStorage.setItem(vocalRangeStorageKey(), JSON.stringify(normalizeVocalRange(state.vocalRange)));
  }

  function persistSoundcheckRange(channel) {
    localStorage.setItem(soundcheckRangeStorageKey(channel), JSON.stringify(normalizeVocalRange(state.soundcheck[`range${channel}`])));
  }

  function describeRangeValue(value) {
    return window.KaraokeVocalRange?.describe
      ? window.KaraokeVocalRange.describe(value)
      : { label: 'Not measured', detail: 'Sing a few clear notes with the phone mic enabled.' };
  }

  function describeVocalRange() {
    return describeRangeValue(state.vocalRange);
  }

  function serverCapabilityMarkup() {
    const capabilities = state.serverCapabilities?.capabilities;
    if (state.serverCapabilities?.unavailable) return '<div class="small-note capability-note">Server capability contract unavailable; local feature gates remain active.</div>';
    if (!capabilities) return '<div class="small-note capability-note">Checking server capabilities…</div>';
    const experimental = capabilities.experimentalMediaJobs
      ? 'Experimental media tools are enabled by the host.'
      : 'Experimental downloads and stem jobs are disabled.';
    const unsupported = !capabilities.importedTrackPitchShift && !capabilities.validatedVocalTwin
      ? 'Imported-track pitch shifting and validated Vocal Twin matching are unavailable.'
      : '';
    return `<div class="small-note capability-note">${escapeHtml(`${experimental} ${unsupported}`.trim())}</div>`;
  }

  function setStatus(label, status = '') {
    connectionBadge.className = `connection ${status}`;
    connectionBadge.innerHTML = `<span class="status-dot"></span><span>${escapeHtml(label)}</span>`;
    const offline = status === 'offline';
    recoveryPanel?.classList.toggle('hidden', !offline);
    updateRecoverySnapshot();
    if (offline && recoveryMessage) {
      recoveryMessage.textContent = state.mode === 'host'
        ? 'Start node server.js on this computer, then retry. Your host room will be recreated or restored from local storage.'
        : 'Ask the host to start SundayRoom on the same network, then retry. Your room code and reconnect details are preserved.';
    }
  }

  function updateRecoverySnapshot() {
    if (!recoverySnapshot) return;
    const roomCode = state.room?.code || state.code;
    const nowPlaying = state.room?.nowPlaying;
    const stage = nowPlaying?.title
      ? `Last stage: ${nowPlaying.title}${nowPlaying.singerName ? ` · ${nowPlaying.singerName}` : ''}`
      : '';
    const details = [roomCode ? `Room ${roomCode}` : '', stage].filter(Boolean);
    recoverySnapshot.textContent = details.length ? `Saved snapshot · ${details.join(' · ')}` : '';
    recoverySnapshot.classList.toggle('hidden', !details.length);
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 3600);
  }

  function saveSession(payload) {
    if (!payload.token) return;
    state.token = payload.token;
    state.code = payload.roomCode || state.code;
    localStorage.setItem(`${storageKey}${state.mode}.token`, state.token);
    localStorage.setItem(`${storageKey}${state.mode}.code`, state.code);
    if (payload.guestId) {
      localStorage.setItem(`${storageKey}guest.id`, payload.guestId);
      const savedRange = loadSavedVocalRange();
      if (state.vocalRange.sampleCount < savedRange.sampleCount) state.vocalRange = savedRange;
    }
  }

  function socketUrl() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}`;
  }

  async function loadServerCapabilities() {
    try {
      const response = await fetch('/api/capabilities');
      if (!response.ok) throw new Error('capabilities unavailable');
      state.serverCapabilities = await response.json();
      render();
    } catch {
      state.serverCapabilities = { unavailable: true };
      render();
    }
  }

  function send(message) {
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
      showToast('Waiting for the room connection.');
      return false;
    }
    const payload = { ...message };
    if (state.token && !payload.sessionToken) payload.sessionToken = state.token;
    state.ws.send(JSON.stringify(payload));
    return true;
  }

  function connect() {
    state.reconnect = true;
    const attempt = ++connectionAttempt;
    if (state.ws) {
      const previousSocket = state.ws;
      state.ws = null;
      previousSocket.close();
    }
    setStatus('Connecting');
    const socket = new WebSocket(socketUrl());
    state.ws = socket;
    socket.addEventListener('open', () => {
      if (state.ws !== socket || attempt !== connectionAttempt) return;
      state.connected = true;
      setStatus(state.mode === 'guest' && !state.room ? 'Ready to join' : 'Connected', 'online');
      if (state.mode === 'host') {
        send({ type: 'HOST_CREATE_ROOM', code: state.code || undefined });
      } else if (state.code) {
        send({
          type: 'GUEST_JOIN',
          code: state.code,
          guestId: localStorage.getItem(`${storageKey}guest.id`) || undefined,
          name: state.name || 'Singer'
        });
      }
    });
    socket.addEventListener('message', (event) => {
      if (state.ws !== socket || attempt !== connectionAttempt) return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.type === 'SESSION') {
        saveSession(message);
        if (state.mode === 'host') render();
      }
      if (message.type === 'PROFILE_DATA') {
        state.profile = message.profile;
        const savedRange = normalizeVocalRange(message.profile?.vocalRange);
        if (state.vocalRange.sampleCount < savedRange.sampleCount) {
          state.vocalRange = savedRange;
          persistVocalRange();
        }
        if (state.mode === 'guest') render();
      }
      if (message.type === 'ROOM_STATE') {
        const previousSong = state.room?.nowPlaying || null;
        const previousQueueId = previousSong?.queueId || '';
        if (message.room.playback?.revision !== state.room?.playback?.revision ||
            message.room.playback?.queueId !== state.room?.playback?.queueId) {
          playbackReceivedAt = performance.now();
        }
        state.room = message.room;
        document.documentElement.setAttribute('data-light-cue', state.room?.settings?.lightCue || 'off');
        applyRoomTheme(state.room?.vibe || 'gold');
        state.encore.session.difficulty = state.room?.settings?.encore?.difficulty || 'Normal';
        state.guestJoinError = '';
        if (state.mode === 'guest') setStatus('Connected', 'online');
        state.catalog = Array.isArray(message.catalog) ? message.catalog : state.catalog;
        state.library = Array.isArray(message.library) ? message.library : state.library;
        const nextQueueId = state.room?.nowPlaying?.queueId || '';
        const shouldAutoStart = state.mode === 'host'
          && state.playback.autoStart
          && Boolean(previousQueueId)
          && previousQueueId !== nextQueueId
          && Boolean(nextQueueId);
        if (previousQueueId !== nextQueueId) {
          resetStageMedia();
          resetEncoreSession(nextQueueId);
          state.playback = { startedAt: 0, mediaId: '', queueId: '', demo: false, autoStart: false, lastSyncAt: 0, mediaError: '' };
          if (shouldAutoStart) {
            const prevHype = Math.round(Number(state.room?.hype || 50));
            const prevSummary = previousSong?.title
              ? `${previousSong.singerName || 'Singer'} just finished ${previousSong.title} · ${prevHype}% hype`
              : '';
            state.intermission = { active: true, queueId: nextQueueId, endsAt: Date.now() + 15000, totalSec: 15, prevSummary };
          } else {
            state.intermission = { active: false, queueId: '', endsAt: 0, totalSec: 15, prevSummary: '' };
          }
        }
        if (state.room?.code) {
          state.code = state.room.code;
          localStorage.setItem(`${storageKey}${state.mode}.code`, state.code);
        }
        render();
      }
      if (message.type === 'INTERMISSION_HOLD' && state.mode === 'host') {
        const extraSec = Math.max(5, Math.min(60, Number(message.seconds) || 30));
        if (state.intermission.active) {
          state.intermission.endsAt += extraSec * 1000;
          state.intermission.totalSec += extraSec;
          updateStageClock();
        }
        showToast(`${message.from || 'Singer'} asked for +${extraSec}s before starting.`);
      }
      if (message.type === 'GIFT_STATE' && state.mode === 'host') {
        state.gift = message.gift || state.gift;
        render();
      }
      if (message.type === 'PLAYBACK_STATE' && state.room) {
        if (message.playback.queueId !== state.room.nowPlaying?.queueId ||
            message.playback.revision < (state.room.playback?.revision ?? 0)) return;
        state.room.playback = message.playback;
        playbackReceivedAt = performance.now();
        if (state.playback.demo && state.playback.queueId === message.playback.queueId) {
          state.playback.startedAt = Date.now() - Number(message.playback.positionSec || 0) * 1000;
        }
        updateStageControls();
        updateStageClock();
      }
      if (message.type === 'LIGHT_CUE_DELIVERY' && state.mode === 'host') {
        state.lightCueStatus = message.delivered === true
          ? 'Local light bridge delivered the cue.'
          : 'Local light bridge unavailable; the visual cue remains active.';
        const status = screen.querySelector('[data-light-cue-status]');
        if (status) status.textContent = state.lightCueStatus;
      }
      if (message.type === 'PHONE_MIC_STATE' && state.mode === 'host') {
        state.remoteMic = message.active ? message : null;
        refreshRemoteMicPanel();
      }
      if (message.type === 'PHONE_MIC_SIGNAL') handlePhoneMicSignal(message);
      if (message.type === 'SONG_WRAPUP') {
        state.wrapup = message.wrapup || null;
        if (wrapupTimer) clearTimeout(wrapupTimer);
        wrapupTimer = window.setTimeout(() => {
          state.wrapup = null;
          render();
        }, 12000);
        render();
        showToast(message.wrapup?.scoringStatus === 'measured' ? 'Song wrapped — measured results are ready.' : 'Song wrapped — crowd hype only.');
      }
      if (message.type === 'LYRIC_CHALLENGE_STARTED') {
        state.lyricChallenge.answeredRoundId = '';
        state.lyricChallenge.resultText = '';
        if (state.room) state.room.lyricChallenge = message.challenge || null;
        render();
        showToast('Finish the Lyrics round started!');
      }
      if (message.type === 'LYRIC_CHALLENGE_PROGRESS' && state.room?.lyricChallenge) {
        state.room.lyricChallenge.answeredCount = message.answeredCount || 0;
        render();
      }
      if (message.type === 'LYRIC_CHALLENGE_RESULT') {
        state.lyricChallenge.answeredRoundId = message.roundId || '';
        state.lyricChallenge.resultText = message.correct
          ? `Correct! +${message.points || 0} Party Points.`
          : 'Not this time — the host will reveal the answer.';
        render();
        showToast(state.lyricChallenge.resultText);
      }
      if (message.type === 'LYRIC_CHALLENGE_ENDED') {
        const resultCount = Array.isArray(message.results) ? message.results.filter((result) => result.correct).length : 0;
        state.lyricChallenge.lastSummary = `Correct answer: ${message.correctChoice || 'revealed on stage'} · ${resultCount} correct`;
        if (state.room) state.room.lyricChallenge = null;
        render();
        showToast(`Finish the Lyrics ended. Correct answer: ${message.correctChoice || 'revealed on stage'}`);
      }
      if (message.type === 'TRIVIA_STARTED') {
        state.trivia.answeredRoundId = '';
        state.trivia.resultText = '';
        if (state.room) state.room.triviaChallenge = message.challenge || null;
        render();
        showToast('Party Trivia started!');
      }
      if (message.type === 'TRIVIA_PROGRESS' && state.room?.triviaChallenge) {
        state.room.triviaChallenge.answeredCount = message.answeredCount || 0;
        render();
      }
      if (message.type === 'TRIVIA_RESULT') {
        state.trivia.answeredRoundId = message.roundId || '';
        state.trivia.resultText = message.correct
          ? `Correct! +${message.points || 0} Party Points.`
          : 'Not this time — the host will reveal the answer.';
        render();
        showToast(state.trivia.resultText);
      }
      if (message.type === 'REACTION_BURST' && state.mode === 'host') {
        spawnStageReaction(message.emoji || '🎉', message.from || '');
      }
      if (message.type === 'CROWD_EVENT' && state.mode === 'host') {
        const iconMap = { FIRE: '🔥', AIR_GUITAR: '🎸', JOIN_STAGE: '🎤', CHAIR_TURN: '🪑', AIRHORN: '📯' };
        spawnStageReaction(iconMap[message.event] || '✨', message.from || '');
      }
      if (message.type === 'RHYTHM_HIT' && state.mode === 'host') {
        const padIcon = { tambourine: '🪘', clap: '👏', cowbell: '🔔' }[message.instrument || message.pad] || '🥁';
        spawnStageReaction(padIcon, message.from || '');
      }
      if (message.type === 'TRIVIA_ENDED') {
        const resultCount = Array.isArray(message.results) ? message.results.filter((result) => result.correct).length : 0;
        state.trivia.lastSummary = `Correct answer: ${message.correctChoice || 'revealed on stage'} · ${resultCount} correct`;
        if (state.room) state.room.triviaChallenge = null;
        render();
        showToast(`Party Trivia ended. Correct answer: ${message.correctChoice || 'revealed on stage'}`);
      }
      if (message.type === 'ERROR') {
        const errorText = message.message || 'The room rejected that action.';
        const normalizedError = errorText.toLowerCase();
        const requiresSetup = normalizedError.includes('does not exist')
          || normalizedError.includes('room not found')
          || (normalizedError.includes('session') && normalizedError.includes('not valid'));
        if (requiresSetup) {
          state.reconnect = false;
          state.connected = false;
          state.token = '';
          localStorage.removeItem(`${storageKey}${state.mode}.token`);
          if (state.mode === 'guest') {
            state.room = null;
            state.guestJoinError = errorText;
            setStatus('Room needed');
            render();
            screen.querySelector('#guest-room-code')?.focus();
            return;
          }
          setStatus('Setup required', 'offline');
          showToast(`${errorText} Re-enter the room details to reconnect.`);
        } else {
          showToast(errorText);
        }
      }
    });
    socket.addEventListener('close', () => {
      if (state.ws !== socket || attempt !== connectionAttempt) return;
      state.ws = null;
      state.connected = false;
      setStatus('Offline', 'offline');
      if (state.reconnect) window.setTimeout(() => { if (!state.connected && state.reconnect) connect(); }, 1800);
    });
    socket.addEventListener('error', () => {
      if (state.ws === socket) setStatus('Connection error', 'offline');
    });
  }

  document.getElementById('btn-retry-connection')?.addEventListener('click', () => {
    state.reconnect = true;
    connect();
  });

  function findLyricMatch(song, rawQuery) {
    const query = String(rawQuery || '').trim().toLowerCase();
    if (!query || query.length < 2) return '';
    const metaMatches = [song.title, song.artist, song.genre, song.language].some((v) => String(v || '').toLowerCase().includes(query));
    if (metaMatches) return '';
    const lines = Array.isArray(song.lines) ? song.lines : [];
    const hit = lines.find((line) => String(line?.text || '').toLowerCase().includes(query));
    return hit ? String(hit.text).trim() : '';
  }

  function songCard(song, actionLabel = 'Request song') {
    const isLibrary = Boolean(song.isLocalMedia || String(song.id || '').startsWith('lib_'));
    const id = escapeHtml(song.id || '');
    const favorite = state.profile?.favorites?.includes(song.id);
    const duetGuidance = state.mode === 'guest' ? duetFitForSong(song) : null;
    const lyricMatch = findLyricMatch(song, state.search);
    const lyricMatchMarkup = lyricMatch ? `<div class="lyric-match-note" data-lyric-match>Lyric match: “${escapeHtml(lyricMatch)}”</div>` : '';
    const format = trackFormat(song);
    const capabilities = [formatLabel(format)];
    if (song.hasLrc || (!isLibrary && Array.isArray(song.lines) && song.lines.length)) capabilities.push('Timed lyrics');
    if (song.duetFriendly) capabilities.push(duetGuidance?.label || 'Duet-ready');
    if (song.bilingual) capabilities.push('Bilingual');
    const capabilityMarkup = capabilities.map((capability) => `<span class="song-capability">${escapeHtml(capability)}</span>`).join('');
    const initials = (song.title || 'Untitled').trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
    const artContent = song.coverUrl
      ? `<img src="${escapeHtml(song.coverUrl)}" alt="" loading="lazy" />`
      : escapeHtml(initials);
    const queueButton = (mode, label, className = 'primary-button', accessibleLabel = label) => `<button type="button" class="${className}" data-action="queue" data-song-id="${id}" data-library="${isLibrary}" data-mode="${mode}" aria-label="${accessibleLabel}">${label}</button>`;
    if (state.mode === 'guest') {
      return `<article class="guest-song">
        <span class="guest-song-art" aria-hidden="true" data-format="${format}">${artContent}</span>
        <div class="guest-song-copy"><h3>${escapeHtml(song.title || 'Untitled')}</h3><p>${escapeHtml(song.artist || 'Local track')}</p>${lyricMatchMarkup}<div class="song-capabilities">${capabilityMarkup}</div>${duetGuidance ? `<div class="small-note duet-guidance" data-duet-guidance title="${escapeHtml(duetGuidance.detail)}">${escapeHtml(duetGuidance.detail)}</div>` : ''}</div>
        <div class="guest-song-actions">
          <button class="guest-star" type="button" data-action="toggle-favorite" data-song-id="${id}" aria-label="${favorite ? 'Remove from favorites' : 'Add to favorites'}" aria-pressed="${Boolean(favorite)}">${favorite ? '★' : '☆'}</button>
          ${queueButton('single', 'Request', 'primary-button', actionLabel)}
          ${song.duetFriendly ? queueButton('duet', 'Duet', 'ghost-button guest-duet', 'Request duet') : ''}
        </div>
      </article>`;
    }
    return `<article class="song-card">
      <div class="song-card-head">
        <span class="song-card-art" aria-hidden="true">${artContent}</span>
        <div>
          <h3>${escapeHtml(song.title || 'Untitled')}</h3>
          <p>${escapeHtml(song.artist || 'Local track')}</p>
        </div>
      </div>
      ${lyricMatchMarkup}
      <div class="song-meta">${isLibrary ? 'Authorized local media' : 'Demo lyric fixture'} · ${escapeHtml(song.language || song.genre || 'Sing')}</div>
      <div class="song-capabilities" aria-label="Track capabilities">${capabilityMarkup}</div>
      ${queueButton('single', actionLabel)}
    </article>`;
  }

  function isLocalTrack(track) {
    return Boolean(track?.isLocalMedia || String(track?.id || '').startsWith('lib_'));
  }

  function isVideoTrack(track) {
    return track?.mediaType === 'video' || /\.(mp4|webm|mkv)$/i.test(String(track?.ext || ''));
  }

  function trackFormat(track) {
    if (!isLocalTrack(track)) return 'demo';
    if (track?.hasCdg || track?.cdgUrl) return 'cdg';
    if (isVideoTrack(track)) return 'video';
    return 'audio';
  }

  function formatLabel(format) {
    return ({ audio: 'Audio', video: 'Video', cdg: 'CD+G', demo: 'Demo' })[format] || format;
  }

  function durationSourceLabel(track) {
    if (track?.durationSource === 'container') return 'Duration detected from file';
    if (track?.durationSource === 'lyrics-estimate') return 'Duration estimated from timed lyrics';
    if (track?.isLocalMedia) return 'Duration estimated until playback metadata loads';
    return '';
  }

  function duetFitForSong(song) {
    if (!song || song.duetFriendly !== true) return null;
    const range = state.vocalRange;
    const targets = Array.isArray(song.lines)
      ? song.lines.filter((line) => ['A', 'B'].includes(line?.part) && Number.isFinite(Number(line.targetHz))).map((line) => Number(line.targetHz))
      : [];
    if (!range || Number(range.sampleCount || 0) < 3 || !Number.isFinite(Number(range.lowHz)) || !Number.isFinite(Number(range.highHz))) {
      return { label: 'Duet-ready', detail: 'A/B parts available; measure a few clear notes for local range guidance.' };
    }
    if (!targets.length) return { label: 'Duet-ready', detail: 'A/B parts available; this track has no local pitch targets.' };
    const inRange = targets.filter((targetHz) => targetHz >= Number(range.lowHz) && targetHz <= Number(range.highHz)).length;
    const fitPercent = Math.round((inRange / targets.length) * 100);
    const label = fitPercent >= 75 ? 'Strong range fit' : fitPercent >= 45 ? 'Good range fit' : 'Stretch range';
    return {
      label,
      detail: `${fitPercent}% of A/B pitch targets fall inside your observed range; guidance only, not a vocal score.`
    };
  }

  function localTrackUrl(track) {
    return `/media/${encodeURIComponent(track.id)}`;
  }

  function filteredSongs(songs) {
    const query = state.search.trim().toLowerCase();
    return songs.filter((song) => {
      const matchesMeta = !query || [song.title, song.artist, song.genre, song.language].some((value) => String(value || '').toLowerCase().includes(query));
      const matchesLyric = Boolean(query && !matchesMeta && findLyricMatch(song, query));
      const matchesQuery = matchesMeta || matchesLyric;
      const matchesGenre = !state.genre || song.genre === state.genre;
      const matchesLanguage = !state.language || song.language === state.language;
      const matchesDifficulty = !state.difficulty || song.difficulty === state.difficulty;
      const matchesFormat = !state.format || trackFormat(song) === state.format;
      const matchesDuet = !state.duetOnly || Boolean(song.duetFriendly);
      const matchesFavorites = !state.favoriteOnly || state.profile?.favorites?.includes(song.id);
      return matchesQuery && matchesGenre && matchesLanguage && matchesDifficulty && matchesFormat && matchesDuet && matchesFavorites;
    });
  }

  function filterOptions(songs, field, emptyLabel) {
    const values = Array.from(new Set(songs.map((song) => song[field]).filter(Boolean))).sort();
    return `<option value="">${escapeHtml(emptyLabel)}</option>${values.map((value) => `<option value="${escapeHtml(value)}" ${state[field] === value ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('')}`;
  }

  function formatOptions(songs) {
    const formats = Array.from(new Set(songs.map((song) => trackFormat(song)))).sort();
    return `<option value="">All formats</option>${formats.map((format) => `<option value="${escapeHtml(format)}" ${state.format === format ? 'selected' : ''}>${escapeHtml(formatLabel(format))}</option>`).join('')}`;
  }

  function hasActiveFilters() {
    return state.search || state.genre || state.language || state.difficulty || state.format || state.duetOnly || state.favoriteOnly;
  }

  function songBrowserControls(includeSetlist = false) {
    const setlistButton = includeSetlist
      ? '<button class="ghost-button" type="button" data-action="queue-setlist">Queue visible setlist · max 8</button>'
      : '';
    const songs = [...state.library, ...state.catalog];
    const clearButton = hasActiveFilters() ? '<button class="ghost-button" type="button" data-action="clear-filters">Clear filters</button>' : '';
    return `<form class="search-row" data-form="search"><input name="query" type="search" placeholder="Search title, artist, or a lyric line" value="${escapeHtml(state.search)}" aria-label="Search songs" /><select name="genre" data-filter-genre data-filter-key="genre" aria-label="Filter by genre">${filterOptions(songs, 'genre', 'All genres')}</select><select name="language" data-filter-key="language" aria-label="Filter by language">${filterOptions(songs, 'language', 'All languages')}</select><select name="difficulty" data-filter-key="difficulty" aria-label="Filter by difficulty">${filterOptions(songs, 'difficulty', 'All difficulties')}</select><select name="format" data-filter-key="format" aria-label="Filter by format">${formatOptions(songs)}</select><label class="filter-toggle"><input name="duetOnly" type="checkbox" data-filter-key="duetOnly" ${state.duetOnly ? 'checked' : ''} /> Duet-ready</label><button class="ghost-button" type="submit">Search</button>${clearButton}${setlistButton}</form>`;
  }

  function browseCatalog(songs) {
    return hasActiveFilters() ? songs : songs.slice(0, 8);
  }

  function songGrid(songs, actionLabel) {
    const visible = filteredSongs(songs);
    if (!visible.length) return '<div class="muted-box">No songs match this view yet. Try another search or clear the favorites filter.</div>';
    return `<div class="${state.mode === 'guest' ? 'guest-song-list' : 'library-grid'}">${visible.map((song) => songCard(song, actionLabel)).join('')}</div>`;
  }

  function profileMarkup() {
    const profile = state.profile || {};
    const vocalRange = describeVocalRange();
    const avatars = ['🎤', '🎸', '👑', '🌟', '🔥', '🎧', '🦊', '🚀', '⚡', '🎷'];
    const badgeColors = ['gold', 'coral', 'teal', 'emerald', 'amber'];
    const keyOptions = Array.from({ length: 13 }, (_, index) => index - 6).map((key) => `<option value="${key}" ${Number(profile.preferredKey || 0) === key ? 'selected' : ''}>${key > 0 ? `+${key}` : key} semitones</option>`).join('');
    return `<form class="form-stack" data-form="profile">
      <div class="profile-preview"><span class="profile-avatar">${escapeHtml(profile.avatar || '🎤')}</span><div><strong>${escapeHtml(profile.displayName || state.name || 'Singer')}</strong><small>${profile.favorites?.length || 0} saved favorites</small></div></div>
      <label class="field-label">Stage name<input name="displayName" maxlength="30" value="${escapeHtml(profile.displayName || state.name || '')}" required /></label>
      <div class="form-row"><label class="field-label">Avatar<select name="avatar">${avatars.map((avatar) => `<option value="${avatar}" ${profile.avatar === avatar ? 'selected' : ''}>${avatar}</option>`).join('')}</select></label><label class="field-label">Badge<select name="badgeColor">${badgeColors.map((color) => `<option value="${color}" ${profile.badgeColor === color ? 'selected' : ''}>${color}</option>`).join('')}</select></label></div>
      <label class="field-label">Preferred key<select name="preferredKey">${keyOptions}</select></label>
      <div class="small-note">The Host Stage applies this key to compatible local audio and synchronized stems when browser pitch processing is available. Video and Guest Remote playback remain unchanged.</div>
      <label class="field-label">Preferred tempo <span class="range-value" data-tempo-value>${Number(profile.preferredTempo || 1).toFixed(2)}×</span><input name="preferredTempo" type="range" min="0.7" max="1.4" step="0.05" value="${Number(profile.preferredTempo || 1)}" data-tempo-range /></label>
      <div class="small-note">Observed vocal range: <strong data-profile-range>${escapeHtml(vocalRange.label)}</strong>. This is a local pitch snapshot, not a medical or full-range classification.</div>
      <button class="primary-button" type="submit">Save singer profile</button>
    </form>`;
  }

  function queueItem(item, pending = false, index = 0) {
    const guestId = localStorage.getItem(`${storageKey}guest.id`);
    const canCancel = state.mode === 'guest' && item.guestId === guestId;
    const moveUpBtn = !pending && index > 0
      ? `<button class="ghost-button" type="button" data-action="move-up" data-queue-id="${escapeHtml(item.queueId)}" aria-label="Move ${escapeHtml(item.title)} up" title="Move up">↑</button>`
      : '';
    const actions = state.mode === 'host'
      ? (pending
        ? `<button class="primary-button" data-action="approve" data-queue-id="${escapeHtml(item.queueId)}">Approve</button><button class="danger-button" data-action="reject" data-queue-id="${escapeHtml(item.queueId)}">Reject</button>`
        : `${moveUpBtn}<button class="ghost-button" data-action="remove" data-queue-id="${escapeHtml(item.queueId)}">Remove</button>`)
      : (canCancel ? `<button class="ghost-button" data-action="remove" data-queue-id="${escapeHtml(item.queueId)}">Cancel</button>` : '');
    const dedication = item.dedication ? ` · “${escapeHtml(item.dedication)}”` : '';
    const performanceMode = item.mode === 'duet' ? ` · Duet${item.partnerName ? ` with ${escapeHtml(item.partnerName)}` : ''}` : item.mode === 'multi' ? ' · Group' : '';
    return `<li class="queue-item"><div><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.singerName || 'Singer')}${performanceMode} · ${pending ? 'Awaiting host approval' : 'Queued'}${dedication}</small></div><div class="item-actions">${actions}</div></li>`;
  }

  function guestTurnCardMarkup(room) {
    if (state.mode !== 'guest') return '';
    const guestId = state.profile?.guestId || localStorage.getItem(`${storageKey}guest.id`);
    const queue = Array.isArray(room?.queue) ? room.queue : [];
    const ownIndex = queue.findIndex((item) => item.guestId === guestId);
    if (ownIndex < 0) return '';
    const ownSong = queue[ownIndex];
    const ordinals = ['Next', '2nd', '3rd'];
    const place = ordinals[ownIndex] || `${ownIndex + 1}th`;
    const waitNote = ownIndex === 0
      ? (room.nowPlaying ? 'after this song' : 'you are up now!')
      : `about ${(ownIndex + 1) * 3} min`;
    return `<section class="guest-turn-card" data-guest-turn-card aria-label="Your turn in rotation">
      <div class="guest-turn-kicker">Your turn</div>
      <div class="guest-turn-row">
        <span class="guest-turn-place">${place}</span>
        <span class="guest-turn-wait">${escapeHtml(waitNote)}</span>
      </div>
      <div class="guest-turn-song">${escapeHtml(ownSong.title)} · ${escapeHtml(ownSong.artist || 'SundayRoom Sing')}</div>
      <div class="guest-turn-actions">
        <button type="button" data-action="hold-intermission">Hold 30s</button>
        <button type="button" data-action="pass-turn" ${ownIndex >= queue.length - 1 ? 'disabled' : ''}>Pass this round</button>
      </div>
    </section>`;
  }

  function queueFairnessMarkup(room) {
    if (state.mode !== 'guest') return '';
    const guestId = state.profile?.guestId || localStorage.getItem(`${storageKey}guest.id`);
    const queue = Array.isArray(room?.queue) ? room.queue : [];
    const pending = Array.isArray(room?.pendingQueue) ? room.pendingQueue : [];
    const ownQueued = queue.findIndex((item) => item.guestId === guestId);
    const ownPending = pending.some((item) => item.guestId === guestId);
    if (ownQueued >= 0) return `<div class="muted-box section-gap"><strong>Fair rotation:</strong> your next song is position ${ownQueued + 1} of ${queue.length} in the approved queue.</div>`;
    if (ownPending) return '<div class="muted-box section-gap"><strong>Fair rotation:</strong> your request is waiting for host approval.</div>';
    return '<div class="small-note section-gap">Fair rotation keeps singers interleaved so one guest does not take every turn.</div>';
  }

  function youtubeSearchMarkup() {
    const available = state.serverCapabilities?.capabilities?.downloaderAvailable;
    const unavailable = available === false;
    const controls = unavailable
      ? '<div class="muted-box section-gap">YouTube import is unavailable because the host downloader is not installed or enabled. Install the approved host tool, restart SundayRoom, then retry.</div>'
      : '<div class="flex gap-xs section-gap"><input data-youtube-query placeholder="Song or artist" aria-label="Search YouTube" /><button class="ghost-button" data-action="youtube-search" type="button">Search</button></div>';
    return `<section class="panel-sm section-gap"><div class="panel-header"><div><div class="eyebrow">Local media import</div><strong>Search YouTube to queue</strong></div><span class="pill">No embedded feed</span></div>${controls}<div class="small-note">Results download to the host library for local playback; no YouTube feed or ad-blocking claim.</div><div data-youtube-status class="small-note section-gap" role="status" aria-live="polite"></div><div data-youtube-results class="section-gap" aria-live="polite"></div></section>`;
  }

  async function searchModernYouTube() {
    const input = screen.querySelector('[data-youtube-query]');
    const results = screen.querySelector('[data-youtube-results]');
    const query = input?.value.trim();
    if (!query || !results) return showToast('Enter a song or artist to search YouTube.');
    results.textContent = 'Searching YouTube…';
    try {
      const response = await fetch(`/api/downloader/search?q=${encodeURIComponent(query)}`, { headers: { 'X-SundayRoom-Session': state.token } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'YouTube search failed');
      results.innerHTML = (data.results || []).map((result) => `<button class="ghost-button" data-action="youtube-download" data-youtube-url="${escapeHtml(result.url)}" type="button" style="display:block;width:100%;text-align:left;margin-top:6px;">${escapeHtml(result.title)} · Download &amp; queue locally</button>`).join('') || '<div class="small-note">No YouTube results found.</div>';
    } catch (error) { results.textContent = error.message; showToast(error.message); }
  }

  async function downloadModernYouTube(url) {
    const status = screen.querySelector('[data-youtube-status]');
    try {
      const response = await fetch('/api/downloader/fetch', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SundayRoom-Session': state.token }, body: JSON.stringify({ queryOrUrl: url, mode: 'video', roomCode: state.room?.code || state.code, singerName: state.mode === 'host' ? 'Host Stage' : 'Guest request', autoQueue: true }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Download failed');
      if (status) status.textContent = 'Download started; checking local queue status…';
      showToast('Download started; checking local queue status.');
      for (let attempt = 0; attempt < 120; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 1200));
        const statusResponse = await fetch(`/api/downloader/${encodeURIComponent(data.jobId)}`, { headers: { 'X-SundayRoom-Session': state.token } });
        const job = await statusResponse.json();
        if (!statusResponse.ok) throw new Error(job.error || 'Download status unavailable');
        if (status) status.textContent = `Downloading locally: ${job.progress || 0}%`;
        if (job.status === 'ready') {
          if (status) status.textContent = `Ready and queued locally: ${job.title || 'song'}`;
          return showToast(`Downloaded and queued locally: ${job.title || 'song'}`);
        }
        if (job.status === 'cancelled' || job.status === 'error') throw new Error(job.error || 'The local download failed.');
      }
      throw new Error('The local download timed out.');
    } catch (error) { if (status) status.textContent = `Download failed: ${error.message}`; showToast(error.message); }
  }

  function roomCodeCard() {
    const code = state.room?.code || state.code;
    if (!code) return `<div class="muted-box">Create a room to reveal the join code and QR.</div>`;
    const joinUrl = escapeHtml(window.SundayRoomGuestLink(code, guestLinkConfig, true));
    return `<div class="room-card"><div><div class="eyebrow">Join this room</div><div class="room-code">${escapeHtml(code)}</div><div class="room-note">Scan the QR or <a data-guest-join-link href="${joinUrl}">open the guest link</a>.</div><div class="stage-controls"><button class="ghost-button" data-action="copy-link">Copy guest link</button><a class="ghost-button" href="/music.html">Music Server</a><button class="ghost-button" data-action="reset-host">New room</button></div></div><div class="qr-wrap"><canvas id="qrCanvas" width="150" height="150" aria-label="Guest join QR code"></canvas></div></div>`;
  }

  function updateGuestJoinLink() {
    const link = document.querySelector('[data-guest-join-link]');
    if (!link) return;
    link.href = window.SundayRoomGuestLink(state.room?.code || state.code, guestLinkConfig, true);
    const canvas = document.getElementById('qrCanvas');
    if (canvas) window.KaraokeQR?.renderQRCode(canvas, link.href, { pixelSize: 150 });
    const lobbyCanvas = document.getElementById('lobbyQrCanvas');
    if (lobbyCanvas) window.KaraokeQR?.renderQRCode(lobbyCanvas, link.href, { pixelSize: 180 });
  }

  function phoneMicMarkup() {
    const active = state.phoneMic.active;
    const audioSupported = Boolean(window.RTCPeerConnection);
    let audioButton = active && audioSupported
      ? `<button class="ghost-button" data-action="toggle-phone-audio">${state.phoneMic.audioEnabled ? 'Stop live mic audio' : 'Send live mic audio to Host Stage'}</button>`
      : `<button class="ghost-button" type="button" disabled>${audioSupported ? 'Enable phone mic first' : 'Live mic audio unavailable'}</button>`;
    if (state.mode === 'guest' && state.room?.nowPlaying?.mode === 'duet' && !state.room?.nowPlaying?.partnerName) {
      audioButton += '<button class="primary-button" data-action="join-stage">Join current duet</button>';
    }
    return `<section class="panel section-gap"><div class="panel-header"><div><div class="eyebrow">Remote mic</div><h2>Use this phone as a mic</h2></div><span class="pill">${active ? 'Live' : 'Off'}</span></div><p class="small-note">The phone sends level and pitch summaries to the host for a pitch meter. Optional live audio is a direct/wired Host Stage feature only; do not monitor it through Sonos or another network speaker.</p><div class="stage-controls"><button class="primary-button" data-action="toggle-phone-mic">${active ? 'Stop phone mic' : 'Enable phone mic'}</button>${audioButton}</div><div class="small-note section-gap" data-phone-mic-status>${active ? (state.phoneMic.audioEnabled ? 'Mic audio is being sent to the host. Keep this page open while singing.' : 'Mic permission granted. Pitch and level summaries are live.') : 'Requires HTTPS or localhost and browser microphone permission.'}</div></section>`;
  }

  function vocalRangeMarkup() {
    const summary = describeVocalRange();
    const canSave = Boolean(state.profile) && state.vocalRange.sampleCount >= 3;
    return `<section class="panel section-gap" id="vocalRangePanel"><div class="panel-header"><div><div class="eyebrow">Singer Lab</div><h2>Observed vocal range</h2></div><span class="pill" data-vocal-range-badge>${state.vocalRange.sampleCount ? `${state.vocalRange.sampleCount} samples` : 'Not measured'}</span></div><div class="range-snapshot"><strong data-vocal-range-summary>${escapeHtml(summary.label)}</strong><span data-vocal-range-detail>${escapeHtml(summary.detail)}</span></div><div class="small-note section-gap">Uses clear phone-mic pitch detections only. No audio is stored or uploaded, and the snapshot is not a medical or full-range classification.</div><div class="stage-controls section-gap"><button class="ghost-button" data-action="reset-vocal-range" type="button">Reset snapshot</button><button class="primary-button" data-action="save-vocal-range" type="button" ${canSave ? '' : 'disabled'}>Save to profile</button></div></section>`;
  }

  function updateVocalRangePanel() {
    const panel = document.getElementById('vocalRangePanel');
    if (!panel) return;
    const summary = describeVocalRange();
    const badge = panel.querySelector('[data-vocal-range-badge]');
    const label = panel.querySelector('[data-vocal-range-summary]');
    const detail = panel.querySelector('[data-vocal-range-detail]');
    const save = panel.querySelector('[data-action="save-vocal-range"]');
    if (badge) badge.textContent = state.vocalRange.sampleCount ? `${state.vocalRange.sampleCount} samples` : 'Not measured';
    if (label) label.textContent = summary.label;
    if (detail) detail.textContent = summary.detail;
    if (save) save.disabled = !state.profile || state.vocalRange.sampleCount < 3;
    const profileRange = screen.querySelector('[data-profile-range]');
    if (profileRange) profileRange.textContent = summary.label;
  }

  function remoteMicAudioId(guestId) {
    return `remoteMicAudio-${String(guestId || '').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  }

  function attachRemoteMicAudio(guestId) {
    const peer = phoneAudioPeers.get(guestId);
    const audio = document.getElementById(remoteMicAudioId(guestId));
    if (!peer || !audio) return;
    if (peer.stream && audio.srcObject !== peer.stream) audio.srcObject = peer.stream;
    audio.muted = !peer.outputEnabled;
    if (peer.outputEnabled) audio.play().catch(() => {});
  }

  function refreshRemoteMicPanel() {
    const panel = document.getElementById('remoteMicPanel');
    if (panel) {
      panel.outerHTML = remoteMicMarkup();
      phoneAudioPeers.forEach((_, guestId) => attachRemoteMicAudio(guestId));
    }
  }

  function remoteMicMarkup() {
    const mic = state.remoteMic;
    const fresh = mic && Date.now() - Number(mic.receivedAt || 0) < 2500;
    if (!fresh) return '<section class="panel section-gap" id="remoteMicPanel"><div class="eyebrow">Remote mic</div><h2 style="margin-top:8px">No phone mic active</h2><div class="small-note section-gap">A guest can enable pitch and level updates from their phone. Playback stays on the host or Apple TV stage.</div></section>';
    const level = Math.min(100, Math.round(Number(mic.level || 0) * 100));
    const pitch = Number(mic.pitchHz || 0);
    const peer = phoneAudioPeers.get(mic.guestId);
    const audioControls = peer
      ? `<div class="stage-controls section-gap"><button class="ghost-button" data-action="toggle-phone-audio" data-guest-id="${escapeHtml(mic.guestId)}">${peer.outputEnabled ? 'Mute phone audio' : 'Enable phone audio'}</button><audio id="${remoteMicAudioId(mic.guestId)}" class="remote-mic-audio" controls playsinline preload="none"></audio></div><div class="small-note">Live audio is direct/wired Host Stage only. Keep it muted when using Sonos/network speakers.</div>`
      : '<div class="small-note section-gap">Pitch and level summaries are live. The guest can optionally send live audio for direct/wired Host Stage output.</div>';
    return `<section class="panel section-gap" id="remoteMicPanel"><div class="panel-header"><div><div class="eyebrow">Remote mic</div><h2>${escapeHtml(mic.name || 'Singer')}</h2></div><span class="pill">Live</span></div><div class="small-note">Phone pitch input · ${pitch ? `${pitch} Hz` : 'Listening for pitch'}</div><div class="phone-mic-meter section-gap"><span style="width:${level}%"></span></div><div class="small-note">Level ${level}% · summaries only</div>${audioControls}</section>`;
  }

  function stageSyncMarkup() {
    const networkPath = state.stageOutputProfile === 'network';
    return `<details class="advanced-stage-tools"><summary>Advanced timing &amp; output</summary><div class="sync-controls"><label class="field-label">Output path<select data-stage-output-profile><option value="direct" ${!networkPath ? 'selected' : ''}>Direct / wired / HDMI</option><option value="network" ${networkPath ? 'selected' : ''}>Sonos / network speaker</option></select></label><label class="field-label">Lyric offset <span class="range-value" data-stage-offset-value>${state.stageOffsetMs >= 0 ? '+' : ''}${state.stageOffsetMs}ms</span><input data-stage-offset type="range" min="-1500" max="1500" step="50" value="${state.stageOffsetMs}" /></label><label class="field-label">Playback speed <span class="range-value" data-stage-tempo-value>${state.stageTempo.toFixed(2)}×</span><input data-stage-tempo type="range" min="0.75" max="1.25" step="0.05" value="${state.stageTempo}" /></label><div class="sync-test-row"><button class="ghost-button" data-action="sync-test" type="button">Play 4-beat sync test</button><span class="small-note" data-sync-test-status>Listen on the actual output, then tune the offset manually.</span></div><div class="small-note">Positive values delay lyrics relative to the room clock. Network speaker buffering is variable, so use the 4-beat test and tune this manually. Keep live mic monitoring local or off on Sonos.</div><div class="small-note">Playback speed preserves pitch for authorized local audio. The saved Host Stage key uses a browser granular pitch stage for compatible audio and stems; video and Guest Remote playback are unchanged.</div></div></details>`;
  }

  function isEncoreActiveOnStage() {
    return state.mode === 'host'
      && state.room?.settings?.encore?.enabled === true
      && state.room?.settings?.cozyMode !== true;
  }

  function hostGiftStageBanner() {
    if (state.mode !== 'host' || !state.gift?.revealed) return '';
    const avatar = escapeHtml(state.gift.honoreeAvatar || '🎁');
    const name = state.gift.honoreeName ? `, ${escapeHtml(state.gift.honoreeName)}` : '';
    const note = state.gift.welcome || 'Tonight is your stage · Christmas Gift Night';
    return `<div class="stage-gift-banner" data-stage-gift-banner role="note"><strong>${avatar} Tonight is your stage${name}!</strong><span>${escapeHtml(note)}</span></div>`;
  }

  function encoreStageMarkup(current) {
    if (!isEncoreActiveOnStage() || !current) return '';
    const encore = state.room?.settings?.encore || {};
    const difficulty = escapeHtml(encore.difficulty || 'Normal');
    const tapMode = encore.tapMode === true;
    const micReady = state.soundcheck.active || Boolean(state.remoteMic && Date.now() - Number(state.remoteMic.receivedAt || 0) < 2500);
    const inputLabel = tapMode ? 'Tap Mode' : (micReady ? (hostAudioEngine?.mic2Active ? 'Dual Mic Live' : 'Mic Live') : 'Mic or Tap off');
    const session = state.encore.session;
    const hasDuetParts = current.mode === 'duet' || (Array.isArray(current.lines) && current.lines.some((line) => line?.part === 'A' || line?.part === 'B'));
    const singerA = escapeHtml(current.singerName || 'Singer A');
    const singerB = escapeHtml(current.partnerName || 'Partner B');
    const duetLegend = hasDuetParts
      ? `<span class="encore-duet-pill part-a" data-encore-duet-a>A · ${singerA}</span><span class="encore-duet-pill part-b" data-encore-duet-b>B · ${singerB}</span><span class="encore-duet-pill part-all">ALL</span>`
      : '';
    const tapButton = tapMode
      ? '<button class="gold-button" type="button" data-action="encore-tap" style="padding:5px 12px;font-size:0.76rem;">Tap Note (T)</button>'
      : '';
    return `<div class="encore-stage-wrap" data-encore-stage data-encore-duet="${hasDuetParts ? 'true' : 'false'}">
      <div class="encore-hud">
        <div class="encore-hud-left">
          <span class="eyebrow">${hasDuetParts ? 'Duet Pitch Highway' : 'Encore Pitch Highway'}</span>
          <span class="pill pill-gold">${difficulty}</span>
          <span class="pill" data-encore-input-badge>${escapeHtml(inputLabel)}</span>
          ${duetLegend}
          ${tapButton}
        </div>
        <span class="encore-feedback-pill" data-encore-feedback aria-live="polite"></span>
        <div class="encore-score-cluster" aria-label="Encore live score">
          <strong class="encore-score-value" data-encore-score>${Number(session.score || 0).toLocaleString()}</strong>
          <span class="encore-mult" data-encore-mult>${Number(session.multiplier || 1)}×</span>
          <span class="encore-streak" data-encore-streak>${Number(session.streak || 0)} STREAK</span>
        </div>
      </div>
      <canvas id="singEncoreLane" class="encore-highway" width="960" height="216" tabindex="0" role="img" aria-label="Encore scrolling vocal pitch highway with inline lyrics"></canvas>
    </div>`;
  }

  function hostEncorePanelMarkup() {
    const cozyMode = state.room?.settings?.cozyMode === true;
    const encore = state.room?.settings?.encore || { enabled: false, difficulty: 'Normal', tapMode: false };
    const enabled = encore.enabled === true;
    const difficulty = encore.difficulty || 'Normal';
    const tapMode = encore.tapMode === true;
    const statusPill = cozyMode ? 'Paused in Cozy' : (enabled ? `${difficulty} · On` : 'Off');
    const micLabel = state.soundcheck.active ? 'Mic listening' : 'Start mic pitch';
    return `<section class="panel section-gap" id="encoreControlPanel" data-encore-panel>
      <div class="panel-header">
        <div><div class="eyebrow">SingStar Pitch Game</div><h2>Encore Pitch Highway</h2></div>
        <span class="pill ${enabled && !cozyMode ? 'pill-gold' : ''}">${escapeHtml(statusPill)}</span>
      </div>
      <p class="small-note">${cozyMode ? 'Christmas Cozy mode keeps scoring paused for supportive play. Turn Cozy off to activate the pitch highway.' : 'Scrolling melody bars, 2× gold bonus notes, and live mic pitch tracking. Scores only record when real mic or tap samples are measured.'}</p>
      <div class="stage-controls">
        <button class="${enabled && !cozyMode ? 'gold-button' : 'primary-button'}" type="button" data-action="toggle-encore" ${cozyMode ? 'disabled' : ''}>${enabled ? 'Disable Encore' : 'Enable Encore'}</button>
        <button class="ghost-button" type="button" data-action="toggle-soundcheck">${micLabel}</button>
      </div>
      <div class="encore-controls-grid">
        <label class="field-label">Difficulty
          <select data-encore-difficulty aria-label="Encore difficulty" ${cozyMode ? 'disabled' : ''}>
            <option value="Easy" ${difficulty === 'Easy' ? 'selected' : ''}>Easy</option>
            <option value="Normal" ${difficulty === 'Normal' ? 'selected' : ''}>Normal</option>
            <option value="Expert" ${difficulty === 'Expert' ? 'selected' : ''}>Expert</option>
          </select>
        </label>
        <label class="filter-toggle" style="align-self:end;min-height:42px;">
          <input type="checkbox" data-encore-tap ${tapMode ? 'checked' : ''} ${cozyMode ? 'disabled' : ''} /> Tap-to-play mode
        </label>
      </div>
    </section>`;
  }

  function lobbyStageMarkup() {
    const guests = Object.values(state.room?.guests || {});
    const feed = Array.isArray(state.room?.activityFeed) ? state.room.activityFeed.slice(-4).reverse() : [];
    const code = state.room?.code || state.code || '';
    const peopleChips = guests.length
      ? `<div class="lobby-people">${guests.slice(0, 10).map((g) => `<span class="lobby-person-chip">${escapeHtml(g.avatar || '🎤')} ${escapeHtml(g.name || 'Singer')}</span>`).join('')}</div>`
      : '';
    const feedRows = feed.length
      ? `<div class="lobby-feed" data-lobby-feed><div class="eyebrow">In the room · Live</div>${feed.map((item) => `<div class="lobby-feed-row"><span>${escapeHtml(item.avatar || '🎤')}</span><span><strong>${escapeHtml(item.who || 'Singer')}</strong> ${escapeHtml(item.text || '')}</span></div>`).join('')}</div>`
      : '';
    const qrPanel = code
      ? `<div class="lobby-qr-box"><canvas id="lobbyQrCanvas" width="180" height="180" aria-label="TV Lobby join QR code"></canvas><div class="lobby-qr-code">${escapeHtml(code)}</div><div class="small-note">Scan to join · no app needed</div></div>`
      : '';
    return `<div class="stage-lobby-grid" data-stage-lobby>
      <div class="stage-idle" style="text-align:left;margin:0;align-items:flex-start;">
        <div class="stage-idle-badge">♪ TV Lobby · Local-first karaoke</div>
        <h2 class="stage-title">Who’s singing tonight?</h2>
        <p class="stage-artist">Scan the QR or pick a song from your library to start the rotation. One authoritative stage, zero cloud lock-in.</p>
        ${peopleChips}
        ${feedRows}
        ${serverCapabilityMarkup()}
      </div>
      ${qrPanel}
    </div>`;
  }

  function intermissionMarkup(current) {
    if (state.mode !== 'host' || !state.intermission.active || !current || state.intermission.queueId !== current.queueId) return '';
    const remainingSec = Math.max(0, Math.ceil((state.intermission.endsAt - Date.now()) / 1000));
    const afterNext = (state.room?.queue || []).slice(0, 3);
    const afterMarkup = afterNext.length
      ? `<div><div class="eyebrow" style="margin-bottom:8px;">After ${escapeHtml(current.singerName || 'this singer')}</div><div class="intermission-after">${afterNext.map((item) => `<div class="intermission-after-card"><strong>${escapeHtml(item.singerName || 'Singer')}</strong><small>${escapeHtml(item.title)}</small></div>`).join('')}</div></div>`
      : '';
    return `<div class="stage-intermission" data-stage-intermission role="dialog" aria-label="Intermission countdown">
      ${state.intermission.prevSummary ? `<div class="intermission-prev"><strong>Just finished:</strong> ${escapeHtml(state.intermission.prevSummary)}</div>` : '<div></div>'}
      <div class="intermission-main">
        <div>
          <div class="eyebrow">Up now</div>
          <div class="intermission-singer">${escapeHtml(current.singerName || 'Singer')}</div>
          <div class="intermission-song"><strong>${escapeHtml(current.title)}</strong> · ${escapeHtml(current.artist || 'SundayRoom Sing')}</div>
        </div>
        <div class="intermission-timer">
          <svg class="intermission-ring" viewBox="0 0 120 120" role="img" aria-label="Intermission countdown">
            <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="8" />
            <circle data-intermission-ring cx="60" cy="60" r="52" fill="none" stroke="#f5b841" stroke-width="8" stroke-linecap="round" stroke-dasharray="326.7" stroke-dashoffset="0" transform="rotate(-90 60 60)" />
            <text data-intermission-left x="60" y="72" text-anchor="middle" fill="#f7f8fc" font-size="38" font-weight="800">${remainingSec}</text>
          </svg>
          <div>
            <strong style="font-size:1.15rem;display:block;">Grab the mic</strong>
            <span class="small-note">Starts on its own. Need longer? Tap Hold +30s.</span>
            <div class="stage-controls" style="margin-top:10px;">
              <button class="gold-button" type="button" data-action="intermission-start">Start Now</button>
              <button class="ghost-button" type="button" data-action="hold-intermission">Hold +30s</button>
              <button class="ghost-button" type="button" data-action="intermission-dismiss">Dismiss</button>
            </div>
          </div>
        </div>
      </div>
      ${afterMarkup}
    </div>`;
  }

  function queuePeekMarkup() {
    if (state.mode !== 'host') return '';
    const queue = (state.room?.queue || []).slice(0, 4);
    const visible = performance.now() < state.peekUntil;
    const rows = queue.length
      ? `<ul class="stage-peek-list">${queue.map((item, idx) => `<li><span><strong>${idx + 1}. ${escapeHtml(item.title)}</strong></span><span class="small-note">${escapeHtml(item.singerName || 'Singer')}</span></li>`).join('')}</ul>`
      : '<div class="small-note section-gap">Queue is clear — scan the QR to add a song.</div>';
    return `<aside class="stage-peek ${visible ? '' : 'hidden'}" id="singQueuePeek" data-queue-peek aria-label="Queue peek">
      <div class="panel-header" style="margin-bottom:0;"><span class="eyebrow">Up next</span><span class="small-note mono" data-peek-left>hides in 5s</span></div>
      ${rows}
    </aside>`;
  }

  function hostMixerMarkup() {
    if (state.mode !== 'host') return '';
    const volPct = Math.round(state.hostVolume * 100);
    const guidePct = Math.round(state.hostGuideVocal * 100);
    return `<div class="host-mixer-bar">
      <label class="field-label">Music volume <span class="range-value" data-host-volume-val>${volPct}%</span><input type="range" min="0" max="100" step="5" value="${volPct}" data-host-volume aria-label="Music volume" /></label>
      <label class="field-label" title="Original singer, quietly — active when vocal/instrumental stems are loaded">Original singer, quietly <span class="range-value" data-host-guide-val>${guidePct}%</span><input type="range" min="0" max="100" step="5" value="${guidePct}" data-host-guide-vocal aria-label="Guide vocal volume" /></label>
      <button class="mute-all-btn ${state.hostMuted ? 'muted' : ''}" type="button" data-action="toggle-mute-all" aria-pressed="${state.hostMuted}">${state.hostMuted ? 'Muted · Tap to restore (M)' : 'Mute everything now (M)'}</button>
    </div>`;
  }

  function currentStage() {
    const current = state.room?.nowPlaying;
    const isHostStage = state.mode === 'host';
    const nextUp = state.room?.queue?.[0];
    const giftBanner = hostGiftStageBanner();
    if (!current) {
      return `${isHostStage ? '<canvas id="stageVisualizer" class="stage-visualizer" width="900" height="120" aria-hidden="true"></canvas><div id="singReactionLayer" class="stage-reactions" aria-hidden="true"></div>' : ''}<div class="stage-content">${giftBanner}${isHostStage ? lobbyStageMarkup() : '<div class="stage-idle"><div class="stage-idle-badge">♪ Stage ready · Local-first karaoke</div><h2 class="stage-title">Every song. Your stage.</h2><p class="stage-artist">Pick a track to start the night.</p></div>'}</div>`;
    }
    const lines = Array.isArray(current.lines) ? current.lines : [];
    const showBilingual = state.room?.settings?.bilingual !== false;
    const lyricMarkup = lines.length ? lines.map((line, index) => {
      const lineStart = Number(line.time) || 0;
      const nextLine = lines[index + 1];
      const lineEnd = nextLine ? Math.max(lineStart + 0.8, Number(nextLine.time)) : undefined;
      const lyricText = window.KaraokeLyrics?.renderWordFillHtml
        ? window.KaraokeLyrics.renderWordFillHtml(line, 0, lineEnd ?? (current.durationSec || lineStart + 5), state.room?.madLibs || [])
        : escapeHtml(line.text);
      const part = line.part && line.part !== 'ALL' ? `<span class="lyric-part">${escapeHtml(line.part)}</span>` : '';
      const phonetic = showBilingual && line.phonetic ? `<span class="lyric-annotation lyric-phonetic">${escapeHtml(line.phonetic)}</span>` : '';
      const translation = showBilingual && line.translation ? `<span class="lyric-annotation lyric-translation">${escapeHtml(line.translation)}</span>` : '';
      return `<div class="lyric-line" data-lyric-index="${index}" data-time="${lineStart}"${lineEnd === undefined ? '' : ` data-line-end="${lineEnd}"`}>${part}<span class="lyric-primary">${lyricText}</span>${phonetic}${translation}</div>`;
    }).join('') : '<div class="muted-box">This track has no synchronized lyrics yet.</div>';
    const isLocal = isLocalTrack(current);
    const isVideo = isVideoTrack(current);
    const isPlaying = Boolean(state.room?.playback?.isPlaying);
    const performanceMode = current.mode === 'duet' ? ` · Duet${current.partnerName ? ` with ${escapeHtml(current.partnerName)}` : ''}` : current.mode === 'multi' ? ' · Group' : '';
    const playbackStatus = stagePlaybackStatus(isPlaying);
    const mediaElement = isHostStage
      ? (isLocal && isVideo
        ? '<video id="stageAudio" class="stage-media" playsinline preload="metadata"></video>'
        : '<audio id="stageAudio" preload="metadata"></audio>')
      : '';
    const stageGraphics = isHostStage && isLocal && current.hasCdg
      ? '<canvas id="stageCdg" class="stage-cdg" width="300" height="216" aria-label="CD+G karaoke graphics"></canvas>'
      : '';
    const durationNote = durationSourceLabel(current);
    const mediaLabel = isHostStage ? (isLocal ? (isVideo ? 'Authorized local video' : 'Authorized local audio') : 'Demo lyric fixture') : 'Host Stage playback';
    const upNextChip = isHostStage && nextUp
      ? `<div class="stage-upnext-chip"><span>Up next:</span> <strong>${escapeHtml(nextUp.title)}</strong> <span>· ${escapeHtml(nextUp.singerName || 'Singer')}</span></div>`
      : '';
    const seekControl = isHostStage && isLocal
      ? `<label class="field-label stage-seek-label">Seek track <input data-stage-seek type="range" min="0" max="${Math.max(1, Number(current.durationSec || 1))}" step="0.1" value="${Math.max(0, Number(state.room?.playback?.positionSec || 0))}" aria-label="Seek current track" /></label>`
      : '';
    const stageControls = isHostStage
      ? `<div class="stage-controls"><button class="gold-button" data-action="toggle-stage">${isPlaying ? 'Pause stage' : (isLocal ? (isVideo ? 'Play local video' : 'Play local track') : 'Start demo lyric clock')}</button><button class="ghost-button" data-action="finish-stage">End song</button><span class="small-note mono" data-playback-time></span><span class="small-note" data-playback-status>${escapeHtml(playbackStatus)}</span></div>${seekControl}${hostMixerMarkup()}${stageSyncMarkup()}`
      : `<div class="stage-controls"><span class="small-note" data-playback-status>${escapeHtml(playbackStatus)}</span><span class="small-note mono" data-playback-time></span></div>`;
    const mediaNote = isHostStage ? 'Guests receive the synchronized room clock.' : 'Audio and media stay on the Host Stage.';
    const dedicationCard = current.dedication ? `<div class="stage-dedication" role="note">“${escapeHtml(current.dedication)}”</div>` : '';
    const encoreLane = encoreStageMarkup(current);
    const whisperBanner = isHostStage && nextUp
      ? `<div class="stage-whisper hidden" data-stage-whisper role="status" aria-live="polite">🎤 <strong>${escapeHtml(nextUp.singerName || 'Next singer')}</strong>, you’re up next — grab the mic!</div>`
      : '';
    const peekHint = isHostStage
      ? '<button class="stage-peek-hint" type="button" data-action="peek-queue">Press ↓ (or click here) to peek at the queue</button>'
      : '';
    const stageLayers = isHostStage
      ? `<canvas id="stageVisualizer" class="stage-visualizer" width="900" height="120" aria-hidden="true"></canvas><div id="singReactionLayer" class="stage-reactions" aria-hidden="true"></div>${queuePeekMarkup()}${intermissionMarkup(current)}`
      : '';
    return `${stageLayers}<div class="stage-content">${giftBanner}<div class="stage-top-meta"><div><div class="eyebrow">Now singing${isHostStage ? ` · ${mediaLabel}` : ''}</div><h2 class="stage-title">${escapeHtml(current.title)}</h2><div class="stage-artist">${escapeHtml(current.artist || 'SundayRoom Sing')} · ${escapeHtml(current.singerName || 'Singer')}${performanceMode}</div>${durationNote ? `<div class="stage-media-note">${durationNote}</div>` : ''}</div>${upNextChip}</div>${dedicationCard}<div class="stage-media-slot" data-stage-media-slot>${stageGraphics}${mediaElement}</div>${encoreLane}<div class="stage-countdown hidden" data-stage-countdown aria-hidden="true"><span data-countdown-label>Get ready</span><span class="countdown-dots"><span class="countdown-dot"></span><span class="countdown-dot"></span><span class="countdown-dot"></span><span class="countdown-dot"></span></span></div><div class="lyrics-viewport" data-lyrics-viewport><div class="lyrics" id="lyrics">${lyricMarkup}</div></div><div class="stage-next-line" data-next-lyric role="status" aria-live="polite">Next: —</div>${whisperBanner}${peekHint}<div class="stage-dock"><div class="progress"><span id="stageProgress"></span></div>${stageControls}<div class="stage-media-note section-gap" style="margin-top:8px;">${mediaNote}</div></div></div>`;
  }

  function wrapupMarkup() {
    const wrapup = state.wrapup;
    if (!wrapup) return '';
    const measured = wrapup.scoringStatus === 'measured' && Number.isFinite(Number(wrapup.score));
    const scoreLabel = measured ? `${Number(wrapup.score)} / 100` : 'Unscored';
    const scoreNote = measured ? 'Measured vocal result' : 'Crowd hype / unscored';
    const current = state.room?.nowPlaying;
    const next = current && current.queueId !== wrapup.queueId ? current : state.room?.queue?.[0];
    const nextMarkup = next
      ? `Next up: <strong>${escapeHtml(next.title || 'Untitled')}</strong> · ${escapeHtml(next.singerName || 'Singer')}`
      : 'Queue is clear — the next singer can choose a song.';
    return `<section class="panel section-gap shared-wrapup" role="status" aria-label="Song wrap-up"><div class="panel-header"><div><div class="eyebrow">Song complete</div><h2>${escapeHtml(wrapup.title || 'Performance')}</h2></div><span class="pill pill-gold">${escapeHtml(wrapup.singerName || 'Singer')}</span></div><p class="small-note">${escapeHtml(wrapup.artist || 'SundayRoom Sing')}${wrapup.partnerName ? ` · duet with ${escapeHtml(wrapup.partnerName)}` : ''}</p><div class="shared-wrapup-grid"><div><strong>${escapeHtml(scoreLabel)}</strong><small>${escapeHtml(scoreNote)}</small></div><div><strong>${Math.round(Number(wrapup.hype || 0))}%</strong><small>Room hype</small></div></div>${wrapup.dedication ? `<div class="muted-box section-gap">“${escapeHtml(wrapup.dedication)}”</div>` : ''}<p class="small-note section-gap">${nextMarkup}</p><button class="ghost-button" type="button" data-action="dismiss-wrapup">Dismiss wrap-up</button></section>`;
  }

  function peopleMarkup() {
    const guests = Object.values(state.room?.guests || {});
    if (!guests.length) return '<div class="queue-empty">No guests joined yet.</div>';
    return `<ul class="people-list">${guests.map((guest) => `<li class="person-item"><div><strong>${escapeHtml(guest.avatar || '🎤')} ${escapeHtml(guest.name)}</strong><small>${guest.online ? 'Online' : 'Away'} · ${Number(guest.points || 0)} points</small></div><span class="pill">${escapeHtml(guest.badgeColor || 'guest')}</span></li>`).join('')}</ul>`;
  }

  function getSharedGiftPreflightChecks() {
    return {
      media: state.library.length > 0,
      mic: state.soundcheck.range1.sampleCount > 0 || state.soundcheck.active,
      output: state.preflight.outputTested === true,
      qr: Boolean(state.room?.code),
      gift: state.gift.enabled === true && state.gift.revealed === false && state.preflight.giftPreviewed === true
    };
  }

  function updateSharedGiftPreflight() {
    const checks = getSharedGiftPreflightChecks();
    const labels = {
      media: 'Authorized local track ready',
      mic: 'Microphone selected and tested',
      output: 'Speaker / HDMI output tested',
      qr: 'Guest QR room link visible',
      gift: 'Gift Mode saved and previewed privately'
    };
    let complete = 0;
    Object.entries(checks).forEach(([key, passed]) => {
      const item = screen.querySelector(`[data-preflight="${key}"]`);
      if (!item) return;
      item.textContent = `${passed ? '✓' : '○'} ${labels[key]}`;
      item.style.color = passed ? 'var(--teal)' : '';
      if (passed) complete += 1;
    });
    const status = screen.querySelector('[data-preflight-status]');
    if (status) {
      status.textContent = `${complete}/${Object.keys(checks).length} ready`;
      status.className = complete === Object.keys(checks).length ? 'pill pill-teal' : 'pill';
    }
  }

  function sharedGiftPreflightMarkup() {
    return `<div class="muted-box section-gap" data-shared-preflight><div class="panel-header"><strong>Christmas Night Preflight</strong><span class="pill" data-preflight-status>0/5 ready</span></div><ul class="small-note" style="list-style:none;padding:0;margin:10px 0 0;"><li data-preflight="media">○ Authorized local track ready</li><li data-preflight="mic">○ Microphone selected and tested</li><li data-preflight="output">○ Speaker / HDMI output tested</li><li data-preflight="qr">○ Guest QR room link visible</li><li data-preflight="gift">○ Gift Mode saved and previewed privately</li></ul></div>`;
  }

  function hostGiftMarkup() {
    const gift = state.gift || {};
    const draft = state.giftDraft || {};
    const queue = Array.isArray(gift.secretQueue) ? gift.secretQueue : [];
    const options = state.catalog.map((song) => `<option value="${escapeHtml(song.id)}" ${draft.songId === song.id ? 'selected' : ''}>${escapeHtml(song.title)} — ${escapeHtml(song.artist)}</option>`).join('');
    const queueMarkup = queue.length ? queue.map((song, index) => `<div class="small-note">${index + 1}. <strong>${escapeHtml(song.title)}</strong> — ${escapeHtml(song.artist || '')}${song.mode === 'duet' ? ` · Duet${song.partnerName ? ` with ${escapeHtml(song.partnerName)}` : ''}` : ''}${song.dedication ? ` · “${escapeHtml(song.dedication)}”` : ''}</div>`).join('') : '<div class="small-note">No private songs planned yet.</div>';
    return `<section class="panel section-gap" data-gift-panel><div class="panel-header"><div><div class="eyebrow">Christmas Gift Night</div><h2>Private Gift setup</h2></div><span class="pill">${gift.revealed ? 'Revealed' : gift.enabled ? 'Private' : 'Off'}</span></div>${sharedGiftPreflightMarkup()}<input class="section-gap" data-gift-field="honoreeName" maxlength="64" placeholder="Guest of honor" value="${escapeHtml(gift.honoreeName || '')}" /><select class="section-gap" data-gift-field="honoreeAvatar" aria-label="Guest-of-honor avatar"><option value="🎁" ${gift.honoreeAvatar === '🎁' ? 'selected' : ''}>🎁 Gift</option><option value="💖" ${gift.honoreeAvatar === '💖' ? 'selected' : ''}>💖 Heart</option><option value="🌟" ${gift.honoreeAvatar === '🌟' ? 'selected' : ''}>🌟 Star</option><option value="👑" ${gift.honoreeAvatar === '👑' ? 'selected' : ''}>👑 Crown</option><option value="🎤" ${gift.honoreeAvatar === '🎤' ? 'selected' : ''}>🎤 Singer</option><option value="🌹" ${gift.honoreeAvatar === '🌹' ? 'selected' : ''}>🌹 Rose</option><option value="✨" ${gift.honoreeAvatar === '✨' ? 'selected' : ''}>✨ Sparkle</option></select><label class="field-label section-gap" for="gift-countdown">Opening countdown<select id="gift-countdown" data-gift-field="countdownSec"><option value="0">No countdown</option><option value="5">5 seconds</option><option value="10">10 seconds</option><option value="15">15 seconds</option></select></label><textarea class="section-gap" data-gift-field="welcome" maxlength="240" rows="2" placeholder="Welcome message">${escapeHtml(gift.welcome || '')}</textarea><textarea class="section-gap" data-gift-field="dedication" maxlength="240" rows="2" placeholder="Opening dedication">${escapeHtml(gift.dedication || '')}</textarea><div class="stage-controls"><button class="gold-button" data-action="gift-start">Start Christmas Night</button><button class="ghost-button" data-action="gift-diana-preset">Diana preset</button><button class="ghost-button" data-action="gift-preview">Preview</button><button class="primary-button" data-action="gift-save">Save privately</button><button class="ghost-button" data-action="gift-reveal">Reveal</button></div><div class="form-stack section-gap"><select data-gift-song>${options}</select><select data-gift-mode aria-label="Gift song performance mode"><option value="single" ${draft.mode !== 'duet' ? 'selected' : ''}>Solo for guest of honor</option><option value="duet" ${draft.mode === 'duet' ? 'selected' : ''}>Sing with me / partner</option></select><input data-gift-partner maxlength="32" placeholder="Duet partner (optional)" aria-label="Gift duet partner" value="${escapeHtml(draft.partnerName || '')}" /><input data-gift-dedication maxlength="120" placeholder="Private memory for this song (optional)" aria-label="Gift song dedication" value="${escapeHtml(draft.dedication || '')}" /><button class="ghost-button" data-action="gift-add">Add song</button></div><div class="muted-box section-gap">${queueMarkup}</div><div class="stage-controls section-gap"><button class="ghost-button" data-action="gift-reveal-queue">Reveal &amp; queue setlist</button><button class="danger-button" data-action="gift-clear">Clear setlist</button><a class="ghost-button" href="/recap.html" data-action="gift-keepsake">Keepsake</a></div></section>`;
  }

  function lyricChallengeMarkup() {
    const challenge = state.room?.lyricChallenge;
    const remainingMs = challenge ? Number(challenge.endsAt || 0) - Date.now() : 0;
    const expired = challenge ? remainingMs <= 0 : false;
    const answered = challenge && state.lyricChallenge.answeredRoundId === challenge.roundId;
    const status = challenge
      ? expired
        ? 'Round expired — waiting for the host to reveal the answer.'
        : answered
          ? state.lyricChallenge.resultText || 'Answer submitted.'
          : state.mode === 'guest' ? 'Choose one answer before the host ends the round.' : `${Math.ceil(remainingMs / 1000)}s remaining · waiting for guests`
      : state.lyricChallenge.lastSummary || (state.mode === 'host' ? 'Off' : '');
    const choices = challenge && state.mode === 'guest'
      ? (challenge.choices || []).map((choice, index) => `<button class="ghost-button" type="button" data-action="lyric-answer" data-choice-index="${index}" ${answered || expired ? 'disabled' : ''} style="display:block;width:100%;text-align:left;margin-top:6px;">${escapeHtml(choice)}</button>`).join('')
      : '';
    if (state.mode === 'guest' && !challenge) return '';
    const controls = state.mode === 'host'
      ? `<div class="stage-controls"><button class="primary-button" data-action="start-lyric">Start Finish the Lyrics</button><button class="danger-button" data-action="end-lyric">End Lyrics Round</button></div>`
      : '';
    const question = challenge ? `<div class="small-note">${escapeHtml(challenge.sourceTitle || 'Current song')}</div><div class="trivia-question section-gap">${escapeHtml(challenge.prompt || 'What lyric comes next?')}</div>${choices}` : '';
    return `<section class="panel section-gap" data-lyric-challenge role="region" aria-labelledby="lyric-challenge-title"><div class="panel-header"><div><div class="eyebrow">Optional party game</div><h2 id="lyric-challenge-title">Finish the Lyrics</h2></div><span class="pill">${challenge ? (expired ? 'Expired' : `${challenge.answeredCount || 0} answered`) : 'Off'}</span></div>${state.mode === 'host' ? '<p class="small-note">Guests choose the next lyric without changing playback. Cozy mode keeps this off.</p>' : ''}${question}<div class="small-note section-gap" data-lyric-status role="status" aria-live="polite">${escapeHtml(status)}</div>${controls}${state.mode === 'host' && state.lyricChallenge.lastSummary ? `<div class="small-note section-gap">${escapeHtml(state.lyricChallenge.lastSummary)}</div>` : ''}</section>`;
  }

  function partyTriviaMarkup() {
    const challenge = state.room?.triviaChallenge;
    const triviaTitle = challenge?.category === 'music' ? 'Music Trivia' : 'Party Trivia';
    const remainingMs = challenge ? Number(challenge.endsAt || 0) - Date.now() : 0;
    const expired = challenge ? remainingMs <= 0 : false;
    const answered = challenge && state.trivia.answeredRoundId === challenge.roundId;
    const status = challenge
      ? expired
        ? 'Round expired — waiting for the host to reveal the answer.'
        : answered
          ? state.trivia.resultText || 'Answer submitted.'
          : state.mode === 'guest' ? 'Choose one answer before the host ends the round.' : `${Math.ceil(remainingMs / 1000)}s remaining · waiting for guests`
      : state.trivia.lastSummary || (state.mode === 'host' ? 'Off' : '');
    const choices = challenge && state.mode === 'guest'
      ? (challenge.choices || []).map((choice, index) => `<button class="ghost-button" type="button" data-action="trivia-answer" data-choice-index="${index}" ${answered || expired ? 'disabled' : ''} style="display:block;width:100%;text-align:left;margin-top:6px;">${escapeHtml(choice)}</button>`).join('')
      : '';
    if (state.mode === 'guest' && !challenge) return '';
    const controls = state.mode === 'host'
      ? `<div class="stage-controls"><button class="primary-button" data-action="start-trivia">Start Trivia</button><button class="primary-button" data-action="start-music-trivia">Start Music Trivia</button><button class="danger-button" data-action="end-trivia">End Trivia</button></div>`
      : '';
    const question = challenge ? `<div class="trivia-question section-gap">${escapeHtml(challenge.question || 'Choose an answer.')}</div>${choices}` : '';
    return `<section class="panel section-gap" data-party-trivia role="region" aria-labelledby="party-trivia-title"><div class="panel-header"><div><div class="eyebrow">Optional party game</div><h2 id="party-trivia-title">${triviaTitle}</h2></div><span class="pill">${challenge ? (expired ? 'Expired' : `${challenge.answeredCount || 0} answered`) : 'Off'}</span></div>${state.mode === 'host' ? '<p class="small-note">One answer per guest. Music Trivia uses a local fact bank. Christmas Cozy mode keeps Trivia off.</p>' : ''}${question}<div class="small-note section-gap" data-trivia-status role="status" aria-live="polite">${escapeHtml(status)}</div>${controls}${state.mode === 'host' && state.trivia.lastSummary ? `<div class="small-note section-gap">${escapeHtml(state.trivia.lastSummary)}</div>` : ''}</section>`;
  }

  function lightCueMarkup() {
    if (state.mode !== 'host') return '';
    const activeCue = state.room?.settings?.lightCue || 'off';
    const cues = [
      ['off', 'Lights off'],
      ['warm', 'Warm room'],
      ['party', 'Party color'],
      ['spotlight', 'Spotlight'],
      ['cozy', 'Cozy glow']
    ];
    const webhookConfigured = state.serverCapabilities?.capabilities?.smartHomeLightWebhookConfigured === true;
    const note = webhookConfigured
      ? 'Visual cues synchronize the Host Stage and Guest Remote. An optional host-configured local webhook is also receiving cue changes; credentials stay server-side.'
      : 'Visual cue only in this build. It synchronizes the Host Stage and Guest Remote; no smart-home hardware or credentials are connected.';
    const deliveryStatus = webhookConfigured ? `<div class="small-note section-gap" data-light-cue-status role="status" aria-live="polite">${escapeHtml(state.lightCueStatus || 'Waiting for bridge delivery.')}</div>` : '';
    return `<section class="panel section-gap" data-light-cue-panel><div class="panel-header"><div><div class="eyebrow">Stage atmosphere</div><h2>Stage light cue</h2></div><span class="pill">${escapeHtml(activeCue)}</span></div><div class="light-cue-note">${escapeHtml(note)}</div>${deliveryStatus}<div class="stage-controls">${cues.map(([cue, label]) => `<button class="${cue === activeCue ? 'primary-button' : 'ghost-button'}" data-action="set-light-cue" data-light-cue="${cue}" type="button">${label}</button>`).join('')}</div></section>`;
  }

  function advancedHostToolsMarkup() {
    const active = Boolean(state.room?.lyricChallenge || state.room?.triviaChallenge || state.remoteMic);
    return `<details class="panel section-gap advanced-host-tools" data-advanced-host-tools ${(active || state.advancedToolsOpen) ? 'open' : ''}><summary class="panel-header">Optional party tools &amp; device diagnostics</summary><div class="advanced-host-tools-body">${lightCueMarkup()}${lyricChallengeMarkup()}${partyTriviaMarkup()}${remoteMicMarkup()}</div></details>`;
  }

  function hostView() {
    const queue = state.room?.queue || [];
    const pending = state.room?.pendingQueue || [];
    const catalog = state.catalog.length ? state.catalog : [];
    const library = state.library.length ? state.library : [];
    return `<div class="page"><div class="layout"><div><section class="panel stage">${currentStage()}</section>${wrapupMarkup()}<section class="panel section-gap host-library-panel"><div class="panel-header"><div><div class="eyebrow">Song Library</div><h2>Browse &amp; queue</h2></div><button class="ghost-button" data-action="rescan">Rescan host media</button></div>${songBrowserControls(true)}<div class="small-note section-gap">Setlist mode adds the first eight filtered songs through the host-only playlist action.</div><div class="section-gap">${library.length ? songGrid(library, 'Queue local track') : '<div class="muted-box">No authorized media found in the host songs folder yet. Add a local track, then rescan. Demo lyric fixtures remain available below for protocol testing.</div>'}</div><div class="section-gap"><div class="eyebrow" style="margin-bottom:10px;">Demo catalog</div>${songGrid(browseCatalog(catalog), 'Queue demo lyric')}</div></section></div><aside><section class="panel">${roomCodeCard()}</section><section class="panel section-gap"><div class="panel-header"><div><div class="eyebrow">Room control</div><h2>Up next</h2></div><span class="pill">${state.room?.settings?.approvalRequired ? 'Approval on' : 'Auto-queue'}</span></div>${queue.length ? `<ul class="queue-list">${queue.map((item, idx) => queueItem(item, false, idx)).join('')}</ul>` : '<div class="queue-empty">The queue is clear.</div>'}<div class="section-gap"><h3>Pending requests</h3>${pending.length ? `<ul class="queue-list section-gap">${pending.map((item, idx) => queueItem(item, true, idx)).join('')}</ul>` : '<div class="queue-empty section-gap">Nothing waiting for approval.</div>'}</div><div class="stage-controls"><button class="ghost-button" data-action="toggle-approval">${state.room?.settings?.approvalRequired ? 'Turn approval off' : 'Require approval'}</button><button class="ghost-button" data-action="toggle-crowd">${state.room?.settings?.crowdEventsEnabled === false ? 'Enable crowd effects' : 'Disable crowd effects'}</button><button class="ghost-button" data-action="toggle-cozy">${state.room?.settings?.cozyMode ? 'Christmas Cozy: On' : 'Christmas Cozy: Off'}</button>${state.room?.nowPlaying ? '<button class="danger-button" data-action="next">Advance stage</button>' : ''}</div></section>${hostEncorePanelMarkup()}${hostGiftMarkup()}${advancedHostToolsMarkup()}<section class="panel section-gap"><div class="panel-header"><div><div class="eyebrow">People</div><h2>In the room</h2></div><span class="pill">${Object.keys(state.room?.guests || {}).length}</span></div>${peopleMarkup()}</section></aside></div></div>`;
  }

  function guestJoinView() {
    return `<div class="guest-join">
      <section class="guest-join-intro">
        <div class="eyebrow">SundayRoom Sing</div>
        <h1>Join the room</h1>
        <p>Enter the code on the Host Stage to request songs, fire crowd reactions, and follow live lyrics.</p>
      </section>
      <form class="panel form-stack guest-join-form" data-form="join">
        <label class="field-label" for="guest-room-code">Room code</label>
        <input id="guest-room-code" class="join-code" name="code" maxlength="6" autocapitalize="characters" autocorrect="off" spellcheck="false" autocomplete="off" placeholder="ABCD" value="${escapeHtml(state.code)}" required />
        <label class="field-label" for="guest-stage-name">Stage name</label>
        <input id="guest-stage-name" name="name" maxlength="30" autocomplete="nickname" placeholder="Your stage name" value="${escapeHtml(state.name)}" required />
        ${state.guestJoinError ? `<p class="guest-join-error" role="alert">${escapeHtml(state.guestJoinError)}</p>` : ''}
        <button class="gold-button" type="submit">Join room</button>
      </form>
      <a class="guest-back" href="/">Back to Launch Hub</a>
    </div>`;
  }

  function guestSongResultsMarkup() {
    const { library, catalog } = state;
    const localMatches = filteredSongs(library);
    const demoMatches = filteredSongs(browseCatalog(catalog));
    return `${localMatches.length ? `<div class="guest-results"><h3>Host library</h3>${songGrid(library, 'Request local track')}</div>` : ''}
      ${demoMatches.length ? `<div class="guest-results"><h3>Demo songs</h3>${songGrid(browseCatalog(catalog), 'Request demo lyric')}</div>` : ''}
      ${!localMatches.length && !demoMatches.length ? '<p class="muted-box section-gap">No songs match. Try a different search or clear your filters.</p>' : ''}`;
  }

  function guestSongBrowser() {
    const { library, catalog, guestOpenDetails } = state;
    const songs = [...library, ...catalog];
    return `<section class="panel guest-browser" aria-labelledby="guest-songs-title">
      <div class="panel-header"><h2 id="guest-songs-title">Find a song</h2><button class="ghost-button" type="button" data-action="favorite-filter" aria-pressed="${state.favoriteOnly}">Favorites</button></div>
      <form class="guest-search" data-form="search">
        <div class="guest-search-row">
          <input id="guest-song-search" name="query" type="search" enterkeyhint="search" placeholder="Title, artist, or a lyric line" value="${escapeHtml(state.guestSearchDraft)}" aria-label="Search songs" />
          <button class="primary-button" type="submit">Search</button>
        </div>
        <div class="quick-chips" role="group" aria-label="Quick song filters">
          <button class="quick-chip" type="button" data-action="quick-format" data-quick-format="audio" aria-pressed="${state.format === 'audio'}">Local Audio</button>
          <button class="quick-chip" type="button" data-action="quick-format" data-quick-format="video" aria-pressed="${state.format === 'video'}">Videos</button>
          <button class="quick-chip" type="button" data-action="quick-duet" aria-pressed="${state.duetOnly}">Duets</button>
        </div>
        <details class="guest-details" data-guest-details="filters" ${guestOpenDetails.has('filters') ? 'open' : ''}>
          <summary>Filters</summary>
          <div class="guest-filters">
            <select name="genre" data-filter-key="genre" aria-label="Filter by genre">${filterOptions(songs, 'genre', 'All genres')}</select>
            <select name="language" data-filter-key="language" aria-label="Filter by language">${filterOptions(songs, 'language', 'All languages')}</select>
            <select name="difficulty" data-filter-key="difficulty" aria-label="Filter by difficulty">${filterOptions(songs, 'difficulty', 'All difficulties')}</select>
            <select name="format" data-filter-key="format" aria-label="Filter by format">${formatOptions(songs)}</select>
            <label class="filter-toggle"><input name="duetOnly" type="checkbox" data-filter-key="duetOnly" ${state.duetOnly ? 'checked' : ''} /> Duet-ready</label>
          </div>
        </details>
        ${hasActiveFilters() ? '<button class="guest-text-button" type="button" data-action="clear-filters">Clear search and filters</button>' : ''}
      </form>
      <details class="guest-details" data-guest-details="options" ${guestOpenDetails.has('options') ? 'open' : ''}>
        <summary>Request options</summary>
        <div class="guest-request-fields"><label class="field-label">Dedication <input id="guest-dedication" data-queue-dedication maxlength="120" value="${escapeHtml(state.dedication)}" placeholder="Optional note for the stage" /></label></div>
      </details>
      <div id="guest-song-results-wrap">${guestSongResultsMarkup()}</div>
      ${state.serverCapabilities?.capabilities?.downloaderAvailable ? `<details class="guest-details" data-guest-details="imports"><summary>Host-approved imports</summary>${youtubeSearchMarkup()}</details>` : ''}
    </section>`;
  }

  function guestQueue(room) {
    const guestId = localStorage.getItem(`${storageKey}guest.id`);
    const queue = room.queue || [];
    const pending = (room.pendingQueue || []).filter((item) => item.guestId === guestId);
    return `<section class="panel guest-queue" aria-labelledby="guest-queue-title">
      <div class="panel-header"><h2 id="guest-queue-title">Up next</h2><span class="pill">${queue.length} queued</span></div>
      ${queueFairnessMarkup(room)}
      ${queue.length ? `<ol class="queue-list">${queue.map((item) => queueItem(item)).join('')}</ol>` : '<div class="queue-empty">The queue is empty.</div>'}
      ${pending.length ? `<h3 class="guest-queue-subtitle">Waiting for host approval</h3><ul class="queue-list">${pending.map((item) => queueItem(item, true)).join('')}</ul>` : ''}
    </section>`;
  }

  function guestCrowdView(room) {
    const reactions = ['🔥', '🎤', '👏', '🎸', '💃', '🏆', '⭐', '🎉'];
    const crowdDisabled = room.settings?.crowdEventsEnabled === false;
    const cozyMode = room.settings?.cozyMode === true;
    return `<div class="crowd-stack">
      <section class="panel" aria-labelledby="guest-reactions-title">
        <div class="panel-header"><div><div class="eyebrow">Live stage</div><h2 id="guest-reactions-title">Reaction cannon</h2></div><span class="pill pill-gold">+2 pts</span></div>
        ${crowdDisabled ? '<div class="muted-box">Crowd effects are paused by the host right now.</div>' : `<div class="reaction-grid">${reactions.map((emoji) => `<button class="reaction-tile" type="button" data-action="send-reaction" data-emoji="${emoji}" aria-label="Send ${emoji} reaction">${emoji}</button>`).join('')}</div>`}
      </section>
      <section class="panel" aria-labelledby="guest-boosters-title">
        <div class="panel-header"><div><div class="eyebrow">Hype the room</div><h2 id="guest-boosters-title">Crowd boosters</h2></div><span class="pill">${cozyMode ? 'Supportive' : 'Free'}</span></div>
        <div class="booster-grid">
          <button class="booster-card" type="button" data-action="crowd-boost" data-event="FIRE" ${crowdDisabled ? 'disabled' : ''}><strong>🔥 Stage Fire</strong><span>+10 pts · Boost hype</span></button>
          <button class="booster-card" type="button" data-action="crowd-boost" data-event="AIR_GUITAR" ${crowdDisabled ? 'disabled' : ''}><strong>🎸 Air Guitar</strong><span>+10 pts · Crowd roar</span></button>
          <button class="booster-card" type="button" data-action="choir-swell" ${crowdDisabled ? 'disabled' : ''}><strong>🎶 Choir Swell</strong><span>+15 pts · Back the singer</span></button>
          <button class="booster-card" type="button" data-action="join-stage" ${crowdDisabled ? 'disabled' : ''}><strong>🎤 Jump In Duet</strong><span>+15 pts · Join on stage</span></button>
        </div>
      </section>
      <section class="panel" aria-labelledby="guest-rhythm-title">
        <div class="panel-header"><div><div class="eyebrow">Crowd band</div><h2 id="guest-rhythm-title">Rhythm pads</h2></div><span class="pill">Tap to beat</span></div>
        <div class="rhythm-grid">
          <button class="rhythm-pad" type="button" data-action="rhythm-hit" data-pad="tambourine" ${crowdDisabled ? 'disabled' : ''}><span class="pad-emoji" aria-hidden="true">🪘</span><span>Tambourine</span></button>
          <button class="rhythm-pad" type="button" data-action="rhythm-hit" data-pad="clap" ${crowdDisabled ? 'disabled' : ''}><span class="pad-emoji" aria-hidden="true">👏</span><span>Clap</span></button>
          <button class="rhythm-pad" type="button" data-action="rhythm-hit" data-pad="cowbell" ${crowdDisabled ? 'disabled' : ''}><span class="pad-emoji" aria-hidden="true">🔔</span><span>Cowbell</span></button>
        </div>
      </section>
      <section class="panel" aria-labelledby="guest-dedicate-title">
        <div class="panel-header"><div><div class="eyebrow">Shoutout</div><h2 id="guest-dedicate-title">Send stage dedication</h2></div><span class="pill pill-gold">+5 pts</span></div>
        <div class="guest-search-row" style="margin-bottom:0;">
          <input id="crowd-dedication-input" type="text" maxlength="110" placeholder="Happy Birthday Sam!" value="${escapeHtml(state.crowdDedication)}" aria-label="Stage dedication message" />
          <button class="gold-button" type="button" data-action="send-dedication">Send</button>
        </div>
      </section>
    </div>`;
  }

  function guestView() {
    const room = state.room;
    if (!room) return guestJoinView();
    const encore = room.settings?.encore;
    const profile = state.profile || {};
    const guestId = localStorage.getItem(`${storageKey}guest.id`);
    const guestRecord = guestId ? room.guests?.[guestId] : null;
    const sections = [['songs', 'Songs'], ['queue', 'Queue'], ['crowd', 'Crowd'], ['profile', 'Profile']];
    const themeChip = room.vibe === 'colombia'
      ? '<span class="guest-theme">🇨🇴 Noche Colombiana</span>'
      : '';
    return `<div class="page guest-page">
      <header class="guest-room-heading">
        <p class="eyebrow">Guest remote · Room ${escapeHtml(room.code)}</p>
        <h1>Pick your song<span>.</span></h1>
        <div class="guest-room-meta">
          <span>${escapeHtml(profile.avatar || '🎤')} ${escapeHtml(profile.displayName || state.name || 'Singer')}</span>
          ${guestRecord ? `<span>${Number(guestRecord.points || 0)} pts</span>` : ''}
          ${themeChip}
          ${room.settings?.approvalRequired ? '<span>Host approval required</span>' : ''}
          ${room.settings?.cozyMode ? '<span class="guest-cozy">🎄 Christmas Cozy mode is on · supportive play</span>' : ''}
          ${encore?.enabled ? `<span class="guest-encore">Encore is on · ${escapeHtml(encore.difficulty || 'Normal')}${encore.tapMode ? ' · tap mode' : ''}</span>` : ''}
        </div>
      </header>
      ${guestTurnCardMarkup(room)}
      ${room.nowPlaying ? `<section class="panel guest-stage" aria-label="Now singing">${currentStage()}</section>` : ''}
      ${wrapupMarkup()}
      <nav class="guest-nav" aria-label="Guest Remote">
        ${sections.map(([id, label]) => `<button type="button" data-action="guest-section" data-section="${id}" aria-pressed="${state.guestSection === id}" aria-controls="guest-workspace">${label}${id === 'queue' && room.queue?.length ? ` <span>${room.queue.length}</span>` : ''}</button>`).join('')}
      </nav>
      <div id="guest-workspace">
        ${state.guestSection === 'songs' ? guestSongBrowser() : ''}
        ${state.guestSection === 'queue' ? guestQueue(room) : ''}
        ${state.guestSection === 'crowd' ? guestCrowdView(room) : ''}
        ${state.guestSection === 'profile' ? `<div class="guest-profile">
          <section class="panel" aria-labelledby="guest-profile-title"><div class="panel-header"><h2 id="guest-profile-title">Singer profile</h2></div>${profileMarkup()}</section>
          ${phoneMicMarkup()}${vocalRangeMarkup()}
          <section class="panel"><div class="panel-header"><h2>In the room</h2></div>${peopleMarkup()}</section>
          <button class="ghost-button" type="button" data-action="leave">Leave room</button>
        </div>` : ''}
      </div>
      ${lyricChallengeMarkup()}
      ${partyTriviaMarkup()}
    </div>`;
  }

  function giftWelcomeMarkup(room) {
    const gift = room?.gift;
    if (!gift?.revealed) return '';
    const title = gift.honoreeName ? `Tonight is your stage, ${escapeHtml(gift.honoreeName)}.` : 'Tonight is your stage.';
    const remaining = Math.max(0, Math.ceil((Number(gift.countdownEndsAt || 0) - Date.now()) / 1000));
    const countdown = remaining > 0 ? `<div class="gift-countdown" data-gift-countdown role="status" aria-live="polite">Opening in ${remaining}…</div>` : '';
    return `<section class="panel section-gap" style="border-color:rgba(245,184,65,.55);background:linear-gradient(135deg,rgba(245,184,65,.18),rgba(52,211,153,.14));"><div class="eyebrow">Christmas Gift Night</div><h2 style="margin-top:8px;">${escapeHtml(gift.honoreeAvatar || '🎁')} ${title}</h2>${countdown}${gift.welcome ? `<p class="section-gap">${escapeHtml(gift.welcome)}</p>` : ''}${gift.dedication ? `<div class="muted-box">${escapeHtml(gift.dedication)}</div>` : ''}<div class="small-note section-gap">Cozy mode is on · supportive room · no scores or sabotage.</div></section>`;
  }

  function scheduleGiftCountdown() {
    if (giftCountdownTimer) {
      clearTimeout(giftCountdownTimer);
      giftCountdownTimer = null;
    }
    if (state.mode !== 'guest' || !state.room?.gift?.revealed) return;
    const remaining = Number(state.room.gift.countdownEndsAt || 0) - Date.now();
    if (remaining > 0) giftCountdownTimer = window.setTimeout(() => render(), Math.min(1000, remaining + 50));
  }

  function scheduleChallengeExpiry() {
    if (triviaExpiryTimer) {
      clearTimeout(triviaExpiryTimer);
      triviaExpiryTimer = null;
    }
    const challenges = [state.room?.triviaChallenge, state.room?.lyricChallenge].filter(Boolean);
    if (!challenges.length) return;
    const nextExpiry = Math.min(...challenges.map((challenge) => Number(challenge.endsAt || 0)));
    const remainingMs = nextExpiry - Date.now();
    if (remainingMs > 0) {
      triviaExpiryTimer = window.setTimeout(() => {
        render();
      }, Math.min(remainingMs + 50, 2147483647));
    }
  }

  function bindDynamicResultActions(container) {
    if (!container) return;
    container.querySelectorAll('[data-action]').forEach((element) => element.addEventListener('click', handleAction));
  }

  function render() {
    const focused = document.activeElement;
    const restoreField = focused && focused.id && screen.contains(focused) && focused.matches('input, select, textarea');
    const caret = restoreField && focused.matches('input[type="text"], input[type="search"], input:not([type]), textarea')
      ? [focused.selectionStart, focused.selectionEnd]
      : null;

    // Preserve active Host Stage media & CD+G elements so ROOM_STATE updates never cause audio glitches or seek jumps
    const currentNowPlaying = state.room?.nowPlaying;
    const currentQueueId = currentNowPlaying?.queueId || '';
    const existingMedia = state.mode === 'host' ? document.getElementById('stageAudio') : null;
    const expectedMediaTag = currentNowPlaying && isLocalTrack(currentNowPlaying) && isVideoTrack(currentNowPlaying) ? 'VIDEO' : 'AUDIO';
    const keepMedia = Boolean(
      existingMedia
      && currentQueueId
      && state.playback.queueId === currentQueueId
      && existingMedia.dataset.bound === 'true'
      && existingMedia.tagName === expectedMediaTag
    );
    const mediaWasPlaying = keepMedia && !existingMedia.paused && !existingMedia.ended;
    const existingCdg = state.mode === 'host' ? document.getElementById('stageCdg') : null;
    const keepCdg = Boolean(
      existingCdg
      && currentQueueId
      && stageCdgCanvas === existingCdg
      && stageCdgKey.startsWith(`${currentQueueId}:`)
    );
    const savedGiftDraft = state.mode === 'host'
      ? Object.fromEntries([...screen.querySelectorAll('[data-gift-field]')].map((field) => [field.dataset.giftField, field.value]))
      : null;

    document.querySelectorAll('[data-mode]').forEach((button) => {
      button.setAttribute('aria-selected', button.dataset.mode === state.mode ? 'true' : 'false');
    });
    if (stageThemeSelect) stageThemeSelect.classList.toggle('hidden', state.mode !== 'host');
    if (concertToggleBtn) concertToggleBtn.classList.toggle('hidden', state.mode !== 'host');

    screen.innerHTML = state.mode === 'host' ? hostView() : guestView();

    if (keepMedia) {
      const placeholder = document.getElementById('stageAudio');
      if (placeholder && placeholder !== existingMedia) {
        placeholder.replaceWith(existingMedia);
        if (mediaWasPlaying && existingMedia.paused) existingMedia.play().catch(() => {});
      }
    }
    if (keepCdg) {
      const cdgPlaceholder = document.getElementById('stageCdg');
      if (cdgPlaceholder && cdgPlaceholder !== existingCdg) {
        cdgPlaceholder.replaceWith(existingCdg);
      }
    }

    if (state.room && state.mode === 'host') {
      const targetColumn = screen.querySelector('.layout aside');
      if (targetColumn) {
        const youtubePanel = document.createElement('div');
        youtubePanel.innerHTML = youtubeSearchMarkup();
        const advancedImport = document.createElement('details');
        advancedImport.className = 'panel section-gap';
        const importSummary = document.createElement('summary');
        importSummary.className = 'panel-header';
        importSummary.textContent = 'Advanced local media import';
        advancedImport.append(importSummary, youtubePanel.firstElementChild);
        targetColumn.appendChild(advancedImport);
      }
    }
    if (state.mode === 'host') {
      screen.querySelector('[data-encore-difficulty]')?.addEventListener('change', (event) => {
        const encore = state.room?.settings?.encore || {};
        send({
          type: 'SET_ENCORE_SETTINGS',
          enabled: encore.enabled === true,
          difficulty: event.currentTarget.value || 'Normal',
          tapMode: encore.tapMode === true
        });
      });
      screen.querySelector('[data-encore-tap]')?.addEventListener('change', (event) => {
        const encore = state.room?.settings?.encore || {};
        send({
          type: 'SET_ENCORE_SETTINGS',
          enabled: encore.enabled === true,
          difficulty: encore.difficulty || 'Normal',
          tapMode: event.currentTarget.checked === true
        });
      });
      const encoreCanvas = document.getElementById('singEncoreLane');
      if (encoreCanvas) {
        encoreCanvas.addEventListener('pointerdown', () => triggerEncoreTap());
        encoreCanvas.addEventListener('keydown', (event) => {
          if (event.code === 'Space' || event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            triggerEncoreTap();
          }
        });
      }
      updateEncoreHud();
      screen.querySelector('[data-host-volume]')?.addEventListener('input', (event) => {
        state.hostVolume = Math.max(0, Math.min(1, Number(event.currentTarget.value || 0) / 100));
        const label = screen.querySelector('[data-host-volume-val]');
        if (label) label.textContent = `${Math.round(state.hostVolume * 100)}%`;
        applyHostAudioMix();
      });
      screen.querySelector('[data-host-guide-vocal]')?.addEventListener('input', (event) => {
        state.hostGuideVocal = Math.max(0, Math.min(1, Number(event.currentTarget.value || 0) / 100));
        const label = screen.querySelector('[data-host-guide-val]');
        if (label) label.textContent = `${Math.round(state.hostGuideVocal * 100)}%`;
        applyHostAudioMix();
      });
      applyHostAudioMix();
      screen.querySelectorAll('[data-gift-field]').forEach((field) => {
        const key = field.dataset.giftField;
        const draftValue = savedGiftDraft && Object.prototype.hasOwnProperty.call(savedGiftDraft, key) ? savedGiftDraft[key] : undefined;
        const serverValue = state.gift?.[key];
        const value = (focused && focused.dataset?.giftField === key && draftValue !== undefined)
          ? draftValue
          : (serverValue === undefined || serverValue === null ? '' : String(serverValue));
        field.value = value;
        ['input', 'change'].forEach((eventName) => field.addEventListener(eventName, () => {
          state.preflight.giftPreviewed = false;
          updateSharedGiftPreflight();
        }));
      });
      screen.querySelector('[data-gift-song]')?.addEventListener('change', (event) => {
        state.giftDraft.songId = event.currentTarget.value;
      });
      screen.querySelector('[data-gift-mode]')?.addEventListener('change', (event) => {
        state.giftDraft.mode = event.currentTarget.value === 'duet' ? 'duet' : 'single';
      });
      screen.querySelector('[data-gift-partner]')?.addEventListener('input', (event) => {
        state.giftDraft.partnerName = event.currentTarget.value.slice(0, 32);
      });
      screen.querySelector('[data-gift-dedication]')?.addEventListener('input', (event) => {
        state.giftDraft.dedication = event.currentTarget.value.slice(0, 120);
      });
      updateSharedGiftPreflight();
    }
    if (state.mode === 'guest' && state.room?.gift?.revealed) {
      const giftContainer = document.createElement('div');
      giftContainer.innerHTML = giftWelcomeMarkup(state.room);
      screen.querySelector('.page')?.prepend(giftContainer.firstElementChild);
    }
    scheduleGiftCountdown();
    mountGuestDuetPartnerField();
    mountHostSoundcheckPanel();
    bindHostSoundcheckControls();
    if (state.mode === 'host' && !soundcheckDevicesLoaded) {
      soundcheckDevicesLoaded = true;
      refreshHostSoundcheckDevices();
    }
    if (state.mode === 'host' && state.room?.code) updateGuestJoinLink();
    screen.querySelectorAll('[data-action]').forEach((element) => element.addEventListener('click', handleAction));
    screen.querySelectorAll('[data-form="join"]').forEach((form) => form.addEventListener('submit', handleJoin));
    screen.querySelectorAll('[data-form="profile"]').forEach((form) => form.addEventListener('submit', handleProfileSave));
    screen.querySelectorAll('[data-form="search"]').forEach((form) => form.addEventListener('submit', handleSearch));
    screen.querySelector('#guest-song-search')?.addEventListener('input', (event) => {
      state.guestSearchDraft = event.target.value;
      clearTimeout(guestSearchDebounce);
      guestSearchDebounce = window.setTimeout(() => {
        state.search = state.guestSearchDraft.trim();
        const wrap = document.getElementById('guest-song-results-wrap');
        if (wrap) {
          wrap.innerHTML = guestSongResultsMarkup();
          bindDynamicResultActions(wrap);
        }
      }, 140);
    });
    screen.querySelector('#crowd-dedication-input')?.addEventListener('input', (event) => {
      state.crowdDedication = event.target.value.slice(0, 110);
    });
    screen.querySelectorAll('[data-guest-details]').forEach((details) => details.addEventListener('toggle', () => {
      if (details.open) state.guestOpenDetails.add(details.dataset.guestDetails);
      else state.guestOpenDetails.delete(details.dataset.guestDetails);
    }));
    screen.querySelector('[data-advanced-host-tools]')?.addEventListener('toggle', (event) => {
      state.advancedToolsOpen = event.currentTarget.open;
    });
    screen.querySelectorAll('[data-queue-dedication]').forEach((input) => input.addEventListener('input', () => {
      state.dedication = input.value.slice(0, 120);
    }));
    screen.querySelectorAll('[data-duet-partner]').forEach((input) => input.addEventListener('input', () => {
      state.partnerName = input.value.slice(0, 32);
      localStorage.setItem(`${storageKey}guest.partner`, state.partnerName);
    }));
    screen.querySelectorAll('[data-filter-key]').forEach((control) => control.addEventListener('change', () => {
      const key = control.dataset.filterKey;
      state[key] = control.type === 'checkbox' ? control.checked : control.value;
      render();
    }));
    scheduleChallengeExpiry();
    screen.querySelectorAll('[data-stage-output-profile]').forEach((select) => select.addEventListener('change', () => {
      state.stageOutputProfile = select.value === 'network' ? 'network' : 'direct';
      localStorage.setItem('karaoke_audio_output_profile', state.stageOutputProfile);
      render();
    }));
    screen.querySelectorAll('[data-stage-offset]').forEach((range) => range.addEventListener('input', () => {
      state.stageOffsetMs = Number(range.value);
      localStorage.setItem('karaoke_lyric_offset_ms', String(state.stageOffsetMs));
      const output = screen.querySelector('[data-stage-offset-value]');
      if (output) output.textContent = `${state.stageOffsetMs >= 0 ? '+' : ''}${state.stageOffsetMs}ms`;
    }));
    screen.querySelectorAll('[data-stage-tempo]').forEach((range) => range.addEventListener('input', () => {
      state.stageTempo = Math.max(0.75, Math.min(1.25, Number(range.value)));
      localStorage.setItem('karaoke_stage_tempo', String(state.stageTempo));
      const output = screen.querySelector('[data-stage-tempo-value]');
      const audio = document.getElementById('stageAudio');
    if (audio) {
      const engine = state.mode === 'host' ? getHostAudioEngine() : null;
      if (engine) engine.setTempo(state.stageTempo);
      else audio.playbackRate = state.stageTempo;
    }
      if (output) output.textContent = `${state.stageTempo.toFixed(2)}×`;
    }));
    screen.querySelectorAll('[data-stage-seek]').forEach((range) => range.addEventListener('input', () => {
      const audio = document.getElementById('stageAudio');
      const position = Math.max(0, Number(range.value || 0));
      if (audio) audio.currentTime = position;
      sendPlaybackUpdate(Boolean(state.room?.playback?.isPlaying), position);
      updateStageClock();
    }));
    screen.querySelectorAll('[data-tempo-range]').forEach((range) => range.addEventListener('input', () => {
      const output = screen.querySelector('[data-tempo-value]');
      if (output) output.textContent = `${Number(range.value).toFixed(2)}×`;
    }));
    bindStageCdg();
    bindStageAudio();
    updateStageClock();
    if (restoreField) {
      const replacement = document.getElementById(focused.id);
      if (replacement?.closest('[data-form="join"]')) replacement.value = focused.value;
      replacement?.focus({ preventScroll: true });
      if (caret && caret[0] != null && typeof replacement?.setSelectionRange === 'function') replacement.setSelectionRange(...caret);
    }
  }

  function mountGuestDuetPartnerField() {
    if (state.mode !== 'guest') return;
    const fields = screen.querySelector('.guest-request-fields');
    if (!fields) return;
    const input = document.createElement('input');
    input.type = 'text';
    input.id = 'guest-duet-partner';
    input.maxLength = 32;
    input.placeholder = 'Leave blank for a crowd partner';
    input.value = state.partnerName;
    input.dataset.duetPartner = 'true';
    const label = document.createElement('label');
    label.className = 'field-label';
    label.textContent = 'Duet partner (optional)';
    label.appendChild(input);

    const myGuestId = state.profile?.guestId || localStorage.getItem(`${storageKey}guest.id`) || '';
    const onlineGuests = Object.values(state.room?.guests || {})
      .filter((guest) => guest?.online === true && guest.guestId && guest.guestId !== myGuestId && guest.name)
      .sort((left, right) => String(left.name).localeCompare(String(right.name)))
      .slice(0, 24);
    if (onlineGuests.length) {
      const pickerLabel = document.createElement('label');
      pickerLabel.className = 'field-label';
      pickerLabel.textContent = 'Invite a singer currently in the room';
      const picker = document.createElement('select');
      picker.id = 'guest-duet-partner-picker';
      picker.setAttribute('aria-label', 'Choose a current duet partner');
      picker.innerHTML = `<option value="">Choose a current singer…</option>${onlineGuests.map((guest) => `<option value="${escapeHtml(guest.name)}" ${guest.name === state.partnerName ? 'selected' : ''}>${escapeHtml(guest.name)}</option>`).join('')}`;
      picker.addEventListener('change', () => {
        if (!picker.value) return;
        input.value = picker.value;
        state.partnerName = picker.value.slice(0, 32);
        localStorage.setItem(`${storageKey}guest.partner`, state.partnerName);
      });
      pickerLabel.appendChild(picker);
      fields.appendChild(pickerLabel);
    }
    fields.appendChild(label);
  }

  function mountHostSoundcheckPanel() {
    if (state.mode !== 'host' || document.getElementById('soundcheckPanel')) return;
    const aside = screen.querySelector('.layout aside');
    if (!aside) return;
    const panel = document.createElement('section');
    panel.className = 'panel section-gap';
    panel.id = 'soundcheckPanel';
    panel.innerHTML = '<div class="panel-header"><div><div class="eyebrow">Soundcheck</div><h2>Host audio</h2></div><span class="pill" data-soundcheck-badge>Muted / idle</span></div><div class="small-note">Measured microphone level and pitch only. Monitoring stays muted to prevent feedback.</div><div class="sync-controls section-gap"><label class="field-label">Mic 1 input<select data-soundcheck-mic1 aria-label="Soundcheck microphone 1"></select></label><label class="field-label">Mic 2 input<select data-soundcheck-mic2 aria-label="Soundcheck microphone 2"></select></label><label class="field-label">Output device<select data-soundcheck-output aria-label="Soundcheck output"></select></label></div><div class="stage-controls"><button class="primary-button" data-action="toggle-soundcheck" type="button">Start mic check</button><button class="ghost-button" data-action="refresh-soundcheck-devices" type="button">Refresh devices</button><button class="ghost-button" data-action="measure-latency" type="button">Measure browser latency</button></div><div class="soundcheck-channels section-gap"><div><div class="small-note">Mic 1 level</div><div class="phone-mic-meter"><span data-soundcheck-level></span></div><div class="small-note" data-soundcheck-pitch>Pitch guide waits for a clear note.</div></div><div><div class="small-note">Mic 2 level</div><div class="phone-mic-meter"><span data-soundcheck-level-2></span></div><div class="small-note" data-soundcheck-pitch-2>Mic 2 is optional.</div></div></div><div class="small-note section-gap" data-soundcheck-latency role="status" aria-live="polite">Browser latency not measured.</div><div class="small-note section-gap" data-soundcheck-status role="status" aria-live="polite">Mic monitoring is muted by default.</div><div class="small-note section-gap">Use direct / wired / HDMI for any deliberate monitoring. Network speakers add variable buffering.</div>';
    const range1 = document.createElement('div');
    range1.className = 'small-note';
    range1.dataset.soundcheckRange = 'true';
    range1.textContent = 'Observed range: Not measured';
    panel.querySelector('[data-soundcheck-pitch]')?.after(range1);
    const range2 = document.createElement('div');
    range2.className = 'small-note';
    range2.dataset.soundcheckRange2 = 'true';
    range2.textContent = 'Observed range: Not measured';
    panel.querySelector('[data-soundcheck-pitch-2]')?.after(range2);
    const resetRangeButton = document.createElement('button');
    resetRangeButton.className = 'ghost-button';
    resetRangeButton.type = 'button';
    resetRangeButton.dataset.action = 'reset-soundcheck-range';
    resetRangeButton.textContent = 'Reset range snapshots';
    panel.querySelector('[data-action="measure-latency"]')?.after(resetRangeButton);
    const advancedSoundcheck = document.createElement('details');
    advancedSoundcheck.className = 'panel section-gap';
    const soundcheckSummary = document.createElement('summary');
    soundcheckSummary.className = 'panel-header';
    soundcheckSummary.textContent = 'Advanced soundcheck & device diagnostics';
    advancedSoundcheck.append(soundcheckSummary, panel);
    aside.appendChild(advancedSoundcheck);
  }

  function getHostAudioEngine() {
    if (!hostAudioEngine && typeof window.KaraokeAudioEngine === 'function') hostAudioEngine = new window.KaraokeAudioEngine();
    return hostAudioEngine;
  }

  function setHostSoundcheckStatus(message) {
    state.soundcheck.status = message;
    const status = document.querySelector('[data-soundcheck-status]');
    if (status) status.textContent = message;
  }

  function updateHostSoundcheckPanel() {
    const panel = document.getElementById('soundcheckPanel');
    if (!panel) return;
    const badge = panel.querySelector('[data-soundcheck-badge]');
    const button = panel.querySelector('[data-action="toggle-soundcheck"]');
    const latency = panel.querySelector('[data-soundcheck-latency]');
    const status = panel.querySelector('[data-soundcheck-status]');
    if (badge) badge.textContent = state.soundcheck.active ? 'Live level · muted' : 'Muted / idle';
    if (button) button.textContent = state.soundcheck.active ? 'Stop mic check' : 'Start mic check';
    if (latency) latency.textContent = state.soundcheck.latency;
    if (status) status.textContent = state.soundcheck.status;
    updateHostSoundcheckRangeLabels();
  }

  function updateHostSoundcheckRangeLabels() {
    const panel = document.getElementById('soundcheckPanel');
    if (!panel) return;
    const range1 = panel.querySelector('[data-soundcheck-range]');
    const range2 = panel.querySelector('[data-soundcheck-range-2]');
    if (range1) range1.textContent = `Observed range: ${describeRangeValue(state.soundcheck.range1).label}`;
    if (range2) range2.textContent = `Observed range: ${describeRangeValue(state.soundcheck.range2).label}`;
  }

  function recordHostSoundcheckRange(channel, pitchHz, level) {
    if (!window.KaraokeVocalRange?.recordSample) return;
    const key = `range${channel}`;
    const result = window.KaraokeVocalRange.recordSample(state.soundcheck[key], pitchHz, level);
    if (!result.accepted) return;
    state.soundcheck[key] = result.range;
    if (result.changed || result.range.sampleCount % 5 === 0) persistSoundcheckRange(channel);
    if (result.changed || result.range.sampleCount % 5 === 0) updateHostSoundcheckRangeLabels();
    if (result.changed) updateSharedGiftPreflight();
  }

  function renderHostSoundcheckOptions() {
    const panel = document.getElementById('soundcheckPanel');
    if (!panel) return;
    const populate = (select, devices, emptyLabel, selectedId, optional = false) => {
      const previous = selectedId || select.value;
      select.replaceChildren();
      if (!devices.length) {
        const option = document.createElement('option');
        option.value = '';
        option.textContent = emptyLabel;
        select.appendChild(option);
        return;
      }
      if (optional) {
        const option = document.createElement('option');
        option.value = '';
        option.textContent = emptyLabel;
        select.appendChild(option);
      }
      devices.forEach((device, index) => {
        const option = document.createElement('option');
        option.value = device.deviceId || '';
        option.textContent = device.label || `${emptyLabel} ${index + 1}`;
        select.appendChild(option);
      });
      if (previous && devices.some((device) => device.deviceId === previous)) select.value = previous;
      else if (optional) select.value = '';
    };
    populate(panel.querySelector('[data-soundcheck-mic1]'), state.soundcheck.devices.inputs, 'No microphone found', state.soundcheck.micId);
    populate(panel.querySelector('[data-soundcheck-mic2]'), state.soundcheck.devices.inputs, 'Mic 2 not selected', state.soundcheck.mic2Id, true);
    populate(panel.querySelector('[data-soundcheck-output]'), state.soundcheck.devices.outputs, 'Browser default output', state.soundcheck.outputId);
  }

  async function refreshHostSoundcheckDevices() {
    const engine = getHostAudioEngine();
    if (!engine) {
      setHostSoundcheckStatus('Soundcheck is unavailable in this browser.');
      return;
    }
    try {
      state.soundcheck.devices = await engine.listAudioDevices();
      soundcheckDevicesLoaded = true;
      const inputIds = new Set(state.soundcheck.devices.inputs.map((device) => device.deviceId));
      const outputIds = new Set(state.soundcheck.devices.outputs.map((device) => device.deviceId));
      const mic1Removed = state.soundcheck.micId && !inputIds.has(state.soundcheck.micId);
      const mic2Removed = state.soundcheck.mic2Id && !inputIds.has(state.soundcheck.mic2Id);
      const outputRemoved = state.soundcheck.outputId && !outputIds.has(state.soundcheck.outputId);
      let deviceIssue = false;
      const deviceIssueMessages = [];
      if (mic1Removed || mic2Removed) {
        deviceIssue = true;
        if (state.soundcheck.active) stopHostSoundcheck(true);
        if (mic1Removed) {
          state.soundcheck.micId = '';
          localStorage.removeItem('karaoke_soundcheck_mic');
        }
        if (mic2Removed) {
          state.soundcheck.mic2Id = '';
          localStorage.removeItem('karaoke_soundcheck_mic2');
        }
        deviceIssueMessages.push('A selected microphone was disconnected. Choose an available input and restart the muted check.');
      }
      if (outputRemoved) {
        deviceIssue = true;
        state.soundcheck.outputId = '';
        localStorage.removeItem('karaoke_soundcheck_output');
        deviceIssueMessages.push('The selected output was disconnected. Browser default output is selected.');
      }
      renderHostSoundcheckOptions();
      if (deviceIssue) setHostSoundcheckStatus(deviceIssueMessages.join(' '));
      else if (!state.soundcheck.active) setHostSoundcheckStatus(state.soundcheck.devices.inputs.length ? 'Choose a mic, then start a muted level check.' : 'No microphone is visible yet. Grant mic access, then refresh devices.');
    } catch (error) {
      setHostSoundcheckStatus(`Device list unavailable: ${error.message}`);
    }
  }

  function measureHostBrowserLatency() {
    const engine = getHostAudioEngine();
    if (!engine) {
      setHostSoundcheckStatus('Soundcheck is unavailable in this browser.');
      return;
    }
    try {
      const context = engine.ensureContext();
      const baseLatency = Number(context.baseLatency || 0);
      const outputLatency = Number(context.outputLatency || 0);
      const estimate = Math.round((baseLatency + outputLatency) * 1000);
      if (!estimate) {
        state.soundcheck.latency = 'Browser did not report a usable latency estimate.';
        setHostSoundcheckStatus('Use the 4-beat sync test and adjust lyric offset manually.');
      } else {
        state.soundcheck.latency = `Browser-reported path: ~${estimate} ms`;
        setHostSoundcheckStatus('Estimate excludes mic hardware, HDMI, Bluetooth, and Sonos buffering. Keep manual offset available.');
      }
      updateHostSoundcheckPanel();
    } catch (error) {
      state.soundcheck.latency = 'Browser latency could not be measured.';
      setHostSoundcheckStatus(`Latency estimate unavailable: ${error.message}`);
      updateHostSoundcheckPanel();
    }
  }

  function updateHostSoundcheckMeter() {
    if (!state.soundcheck.active || !hostAudioEngine) return;
    const panel = document.getElementById('soundcheckPanel');
    if (!panel) {
      hostSoundcheckTimer = window.setTimeout(updateHostSoundcheckMeter, 120);
      return;
    }
    try {
      const sample = hostAudioEngine.samplePitch();
      const sample2 = hostAudioEngine.sampleMic2();
      const level = Math.min(1, Math.max(0, Number(sample.rms || 0) * 5));
      const level2 = Math.min(1, Math.max(0, Number(sample2.rms || 0) * 5));
      const meter = panel.querySelector('[data-soundcheck-level]');
      const meter2 = panel.querySelector('[data-soundcheck-level-2]');
      const pitch = panel.querySelector('[data-soundcheck-pitch]');
      const pitch2 = panel.querySelector('[data-soundcheck-pitch-2]');
      if (meter) meter.style.width = `${Math.round(level * 100)}%`;
      if (meter2) meter2.style.width = `${Math.round(level2 * 100)}%`;
      if (pitch) pitch.textContent = sample.hz ? `${sample.note} · ${Math.round(sample.hz)} Hz · ${Math.round(sample.cents)} cents` : 'Pitch guide waits for a clear note.';
      if (pitch2) pitch2.textContent = hostAudioEngine.mic2Active && sample2.hz ? `${sample2.note} · ${Math.round(sample2.hz)} Hz · ${Math.round(sample2.cents)} cents` : (hostAudioEngine.mic2Active ? 'Pitch guide waits for a clear note.' : 'Mic 2 is optional.');
      recordHostSoundcheckRange(1, sample.hz, level);
      if (hostAudioEngine.mic2Active) recordHostSoundcheckRange(2, sample2.hz, level2);
    } catch {
      setHostSoundcheckStatus('Mic analysis paused; try stopping and starting the check again.');
    }
    hostSoundcheckTimer = window.setTimeout(updateHostSoundcheckMeter, 120);
  }

  function describeMicrophoneError(error) {
    if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
      return 'Microphone permission was denied. Allow microphone access for this page, then try again.';
    }
    if (error?.name === 'NotFoundError' || error?.name === 'OverconstrainedError') {
      return 'The selected microphone is unavailable. Refresh devices and choose another input.';
    }
    if (error?.name === 'NotReadableError' || error?.name === 'AbortError') {
      return 'The microphone is busy or unavailable to the browser. Close other audio apps and try again.';
    }
    return `Microphone unavailable: ${error?.message || 'the browser rejected the request.'}`;
  }

  function stopHostSoundcheck(silent = false) {
    if (hostSoundcheckTimer) window.clearTimeout(hostSoundcheckTimer);
    hostSoundcheckTimer = null;
    if (hostAudioEngine) {
      hostAudioEngine.disableMicrophone();
      hostAudioEngine.disableMic2();
      hostAudioEngine.setMicMuted(true);
    }
    state.soundcheck.active = false;
    if (!silent) setHostSoundcheckStatus('Mic monitoring is muted by default.');
    const meter = document.querySelector('[data-soundcheck-level]');
    const meter2 = document.querySelector('[data-soundcheck-level-2]');
    const pitch = document.querySelector('[data-soundcheck-pitch]');
    const pitch2 = document.querySelector('[data-soundcheck-pitch-2]');
    if (meter) meter.style.width = '0%';
    if (meter2) meter2.style.width = '0%';
    if (pitch) pitch.textContent = 'Pitch guide waits for a clear note.';
    if (pitch2) pitch2.textContent = 'Mic 2 is optional.';
    updateHostSoundcheckPanel();
  }

  async function configureHostMic2() {
    const engine = getHostAudioEngine();
    if (!engine) return false;
    if (!state.soundcheck.mic2Id || state.soundcheck.mic2Id === state.soundcheck.micId) {
      if (engine.mic2Active) engine.disableMic2();
      return false;
    }
    await engine.enableMic2(state.soundcheck.mic2Id);
    engine.setMic2Muted(true);
    return true;
  }

  async function startHostSoundcheck() {
    const engine = getHostAudioEngine();
    if (!engine) {
      setHostSoundcheckStatus('Soundcheck is unavailable in this browser.');
      return;
    }
    try {
      await engine.enableMicrophone(state.soundcheck.micId || null);
      engine.setMicMuted(true);
      const mic2Active = await configureHostMic2();
      state.soundcheck.active = true;
      setHostSoundcheckStatus(`Listening for ${mic2Active ? 'Mic 1 and Mic 2' : 'Mic 1'} level and pitch. Output monitoring is muted.`);
      updateHostSoundcheckPanel();
      updateHostSoundcheckMeter();
    } catch (error) {
      engine.disableMic2();
      engine.disableMicrophone();
      engine.setMicMuted(true);
      state.soundcheck.active = false;
      setHostSoundcheckStatus(describeMicrophoneError(error));
      updateHostSoundcheckPanel();
    }
  }

  function bindHostSoundcheckControls() {
    const panel = document.getElementById('soundcheckPanel');
    if (!panel) return;
    renderHostSoundcheckOptions();
    updateHostSoundcheckPanel();
    if (panel.dataset.bound === 'true') return;
    panel.dataset.bound = 'true';
    if (!soundcheckDeviceListenerBound && navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', () => refreshHostSoundcheckDevices());
      soundcheckDeviceListenerBound = true;
    }
    panel.querySelector('[data-soundcheck-mic1]')?.addEventListener('change', async (event) => {
      state.soundcheck.micId = event.currentTarget.value;
      localStorage.setItem('karaoke_soundcheck_mic', state.soundcheck.micId);
      if (!state.soundcheck.active) return;
      try {
        await getHostAudioEngine().enableMicrophone(state.soundcheck.micId || null);
        getHostAudioEngine().setMicMuted(true);
        const mic2Active = await configureHostMic2();
        setHostSoundcheckStatus(`Microphone changed. ${mic2Active ? 'Mic 1 and Mic 2' : 'Mic 1'} are metered with output monitoring muted.`);
      } catch (error) {
        stopHostSoundcheck(true);
        setHostSoundcheckStatus(describeMicrophoneError(error));
        updateHostSoundcheckPanel();
      }
    });
    panel.querySelector('[data-soundcheck-mic2]')?.addEventListener('change', async (event) => {
      state.soundcheck.mic2Id = event.currentTarget.value;
      localStorage.setItem('karaoke_soundcheck_mic2', state.soundcheck.mic2Id);
      if (!state.soundcheck.active) return;
      try {
        const mic2Active = await configureHostMic2();
        setHostSoundcheckStatus(mic2Active ? 'Mic 2 connected. Both channels are metered with output monitoring muted.' : 'Mic 2 disabled. Mic 1 remains metered with output monitoring muted.');
      } catch (error) {
        setHostSoundcheckStatus(`Mic 2 unavailable: ${error.message}`);
      }
    });
    panel.querySelector('[data-soundcheck-output]')?.addEventListener('change', async (event) => {
      state.soundcheck.outputId = event.currentTarget.value;
      localStorage.setItem('karaoke_soundcheck_output', state.soundcheck.outputId);
      try {
        await getHostAudioEngine().setOutputDevice(state.soundcheck.outputId);
        setHostSoundcheckStatus('Output route saved. Monitoring remains muted for feedback safety.');
      } catch (error) {
        setHostSoundcheckStatus(`Output routing unavailable: ${error.message}`);
        state.soundcheck.outputId = '';
        localStorage.removeItem('karaoke_soundcheck_output');
        event.currentTarget.value = '';
      }
    });
  }

  function bindStageCdg() {
    if (state.mode !== 'host') {
      stageCdgPlayer = null;
      stageCdgCanvas = null;
      stageCdgKey = '';
      return;
    }
    const canvas = document.getElementById('stageCdg');
    const current = state.room?.nowPlaying;
    if (!canvas || !current?.cdgUrl || !isLocalTrack(current) || typeof window.CdgPlayer !== 'function') {
      stageCdgPlayer = null;
      stageCdgCanvas = null;
      stageCdgKey = '';
      return;
    }
    const key = `${current.queueId || current.id}:${current.cdgUrl}`;
    if (stageCdgCanvas === canvas && stageCdgKey === key) return;
    stageCdgCanvas = canvas;
    stageCdgKey = key;
    const player = new window.CdgPlayer(canvas);
    stageCdgPlayer = player;
    const applyBuffer = (buffer) => {
        if (stageCdgPlayer !== player || stageCdgCanvas !== canvas) return;
        player.load(buffer);
        player.renderToTime(Number(state.room?.playback?.positionSec || 0));
        canvas.classList.add('ready');
    };
    if (stageCdgBufferKey === key && stageCdgBuffer) {
      applyBuffer(stageCdgBuffer);
      return;
    }
    fetch(current.cdgUrl, { credentials: 'same-origin' })
      .then((response) => {
        if (!response.ok) throw new Error('CD+G graphics request failed');
        return response.arrayBuffer();
      })
      .then((buffer) => {
        stageCdgBufferKey = key;
        stageCdgBuffer = buffer;
        applyBuffer(buffer);
      })
      .catch(() => {
        if (stageCdgPlayer !== player) return;
        canvas.classList.add('unavailable');
        showToast('CD+G graphics unavailable; audio continues.');
      });
  }

  function bindStageAudio() {
    if (state.mode !== 'host') return;
    const audio = document.getElementById('stageAudio');
    if (!audio || audio.dataset.bound === 'true') return;
    audio.dataset.bound = 'true';
    audio.playbackRate = state.stageTempo;
    audio.addEventListener('loadedmetadata', () => {
      state.playback.mediaError = '';
      updateStageControls();
      updateStageClock();
    });
    audio.addEventListener('error', () => {
      state.playback.mediaError = 'This local track could not be played by the browser.';
      if (state.room?.playback?.isPlaying) sendPlaybackUpdate(false, Number(audio.currentTime || 0));
      updateStageControls();
      showToast(state.playback.mediaError);
    });
    audio.addEventListener('ended', () => {
      sendPlaybackUpdate(false, Number(audio.currentTime || 0));
      state.playback.autoStart = true;
      send({ type: 'ADVANCE_SONG' });
      updateStageControls();
      updateStageClock();
    });
    const current = state.room?.nowPlaying;
    if (current && isLocalTrack(current)) {
      const mediaUrl = localTrackUrl(current);
      const engine = getHostAudioEngine();
      if (audio.getAttribute('src') !== mediaUrl || engine.backingAudioEl !== audio) engine.loadMediaElement(audio, mediaUrl);
      engine.setTempo(state.stageTempo);
      engine.setKey(Number(state.profile?.preferredKey || 0));
      state.playback.mediaId = current.id;
      state.playback.queueId = current.queueId;
      state.playback.demo = false;
      audio.playbackRate = state.stageTempo;
      audio.currentTime = Number(state.room?.playback?.positionSec || 0);
      if (state.room?.playback?.isPlaying) audio.play().catch(() => {});
    }
  }

  function resetStageMedia() {
    const audio = document.getElementById('stageAudio');
    if (state.mode === 'host' && hostAudioEngine) hostAudioEngine.clearBackingTrack();
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    stageCdgPlayer = null;
    stageCdgCanvas = null;
    stageCdgKey = '';
    stageCdgBuffer = null;
    stageCdgBufferKey = '';
  }

  function handleJoin(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    state.code = String(form.get('code') || '').trim().toUpperCase();
    state.name = String(form.get('name') || '').trim() || 'Singer';
    state.guestJoinError = '';
    state.token = '';
    localStorage.setItem(`${storageKey}guest.name`, state.name);
    localStorage.setItem(`${storageKey}guest.code`, state.code);
    render();
    connect();
  }

  function handleProfileSave(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const displayName = String(form.get('displayName') || '').trim() || 'Singer';
    state.name = displayName;
    localStorage.setItem(`${storageKey}guest.name`, state.name);
    send({
      type: 'SAVE_PROFILE',
      displayName,
      avatar: String(form.get('avatar') || '🎤'),
      badgeColor: String(form.get('badgeColor') || 'gold'),
      preferredKey: Number(form.get('preferredKey') || 0),
      preferredTempo: Number(form.get('preferredTempo') || 1),
      favorites: state.profile?.favorites || [],
      ...(state.vocalRange.sampleCount >= 3 ? { vocalRange: state.vocalRange } : {})
    });
    showToast('Singer profile saved.');
  }

  function handleSearch(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    state.search = String(form.get('query') || '').trim();
    if (state.mode === 'guest') state.guestSearchDraft = state.search;
    state.genre = String(form.get('genre') || '').trim();
    state.language = String(form.get('language') || '').trim();
    state.difficulty = String(form.get('difficulty') || '').trim();
    state.format = String(form.get('format') || '').trim();
    state.duetOnly = form.get('duetOnly') === 'on';
    render();
  }

  function stagePosition(current, audio) {
    if (audio && !state.playback.demo && state.playback.queueId === current.queueId) {
      return Number(audio.currentTime || 0);
    }
    if (state.playback.demo && state.playback.queueId === current.queueId) {
      if (!state.room?.playback?.isPlaying) return Number(state.room?.playback?.positionSec || 0);
      return Math.max(0, (Date.now() - state.playback.startedAt) / 1000);
    }
    return Number(state.room?.playback?.positionSec || 0);
  }

  function sendPlaybackUpdate(isPlaying, positionSec) {
    const playback = state.room?.playback;
    const payload = { type: 'PLAYBACK_UPDATE', isPlaying, positionSec };
    if (Number.isInteger(playback?.revision)) payload.revision = playback.revision;
    const duration = document.getElementById('stageAudio')?.duration;
    if (Number.isFinite(duration) && duration > 0 && duration <= 86400) payload.durationSec = duration;
    state.playback.lastSyncAt = Date.now();
    if (send(payload) && state.room?.playback) {
      state.room.playback = {
        ...state.room.playback,
        isPlaying: Boolean(isPlaying),
        positionSec: Number(positionSec || 0),
        revision: Number.isInteger(playback?.revision) ? playback.revision + 1 : playback?.revision
      };
      playbackReceivedAt = performance.now();
    }
  }

  function runSyncTest() {
    const output = document.querySelector('[data-sync-test-status]');
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) {
      if (output) output.textContent = 'Web Audio is unavailable in this browser.';
      return;
    }
    try {
      if (!syncTestContext) syncTestContext = new AudioContext();
    } catch {
      if (output) output.textContent = 'The browser could not start an audio test on this device.';
      return;
    }
    syncTestContext.resume().then(() => {
      const startAt = syncTestContext.currentTime + 0.08;
      for (let beat = 0; beat < 4; beat += 1) {
        const oscillator = syncTestContext.createOscillator();
        const gain = syncTestContext.createGain();
        const beatAt = startAt + beat * 0.5;
        oscillator.type = 'sine';
        oscillator.frequency.value = beat === 0 ? 880 : 660;
        gain.gain.setValueAtTime(0.0001, beatAt);
        gain.gain.exponentialRampToValueAtTime(0.2, beatAt + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, beatAt + 0.2);
        oscillator.connect(gain).connect(syncTestContext.destination);
        oscillator.start(beatAt);
        oscillator.stop(beatAt + 0.22);
      }
      if (output) output.textContent = 'Test playing. Listen on the actual speaker, then adjust Lyric Offset until the beat and screen agree.';
      window.setTimeout(() => {
        if (output) output.textContent = 'Test complete. Repeat after changing the output path or lyric offset.';
        state.preflight.outputTested = true;
        updateSharedGiftPreflight();
      }, 2300);
    }).catch(() => {
      if (output) output.textContent = 'Tap the test again to allow audio playback in this browser.';
    });
  }

  function estimatePhonePitch(samples, sampleRate) {
    let energy = 0;
    for (const sample of samples) energy += sample * sample;
    const rms = Math.sqrt(energy / samples.length);
    if (rms < 0.012) return 0;
    const minLag = Math.max(2, Math.floor(sampleRate / 1000));
    const maxLag = Math.min(samples.length - 2, Math.floor(sampleRate / 65));
    let bestLag = 0;
    let bestCorrelation = 0;
    for (let lag = minLag; lag <= maxLag; lag += 2) {
      let correlation = 0;
      for (let index = 0; index < samples.length - lag; index += 2) {
        correlation += samples[index] * samples[index + lag];
      }
      if (correlation > bestCorrelation) {
        bestCorrelation = correlation;
        bestLag = lag;
      }
    }
    return bestLag ? Math.min(1400, Math.max(0, sampleRate / bestLag)) : 0;
  }

  function sendPhoneMicSignal(signal, guestId = '') {
    const payload = { type: 'PHONE_MIC_SIGNAL', signal };
    if (guestId) payload.guestId = guestId;
    send(payload);
  }

  async function flushPhoneMicCandidates(peer) {
    if (!peer.pc.remoteDescription || !peer.pendingCandidates.length) return;
    const pending = peer.pendingCandidates.splice(0);
    for (const candidate of pending) {
      try { await peer.pc.addIceCandidate(candidate); } catch {}
    }
  }

  function stopPhoneMicAudio(announce = false) {
    const phoneMic = state.phoneMic;
    if (phoneMic.peer && state.ws?.readyState === WebSocket.OPEN) sendPhoneMicSignal({ kind: 'stop' });
    try { phoneMic.peer?.close(); } catch {}
    phoneMic.peer = null;
    phoneMic.audioEnabled = false;
    if (announce) {
      render();
      showToast('Live phone audio stopped.');
    }
  }

  async function startPhoneMicAudio() {
    const phoneMic = state.phoneMic;
    if (!phoneMic.active || !phoneMic.stream) return showToast('Enable the phone mic before sending live audio.');
    if (!window.RTCPeerConnection) return showToast('Live phone audio is unavailable in this browser.');
    if (phoneMic.peer) return;
    try {
      const pc = new RTCPeerConnection({ iceServers: [] });
      const peer = { pc, pendingCandidates: [], stream: null };
      phoneMic.peer = pc;
      phoneMic.audioEnabled = true;
      phoneMic.stream.getTracks().forEach((track) => pc.addTrack(track, phoneMic.stream));
      pc.addEventListener('icecandidate', (event) => {
        if (event.candidate) sendPhoneMicSignal({ kind: 'candidate', candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate });
      });
      pc.addEventListener('connectionstatechange', () => {
        if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) {
          phoneMic.peer = null;
          phoneMic.audioEnabled = false;
          render();
        }
      });
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sendPhoneMicSignal({ kind: 'offer', description: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } });
      render();
      showToast('Live mic audio offer sent to the Host Stage.');
    } catch (error) {
      stopPhoneMicAudio();
      showToast(`Live phone audio unavailable: ${error.message}`);
    }
  }

  async function handleGuestPhoneMicSignal(signal) {
    const peer = state.phoneMic.peer;
    if (!peer || !signal) return;
    if (signal.kind === 'answer' && signal.description) {
      try {
        await peer.setRemoteDescription(signal.description);
        await flushPhoneMicCandidates({ pc: peer, pendingCandidates: state.phoneMic.pendingCandidates || [] });
      } catch (error) {
        showToast(`Host audio connection failed: ${error.message}`);
      }
    }
    if (signal.kind === 'candidate' && signal.candidate) {
      if (peer.remoteDescription) {
        try { await peer.addIceCandidate(signal.candidate); } catch {}
      } else {
        state.phoneMic.pendingCandidates = state.phoneMic.pendingCandidates || [];
        state.phoneMic.pendingCandidates.push(signal.candidate);
      }
    }
  }

  function createHostPhoneAudioPeer(guestId) {
    const pc = new RTCPeerConnection({ iceServers: [] });
    const peer = { pc, pendingCandidates: [], stream: null, outputEnabled: false };
    phoneAudioPeers.set(guestId, peer);
    pc.addEventListener('icecandidate', (event) => {
      if (event.candidate) sendPhoneMicSignal({ kind: 'candidate', candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate }, guestId);
    });
    pc.addEventListener('track', (event) => {
      peer.stream = event.streams?.[0] || new MediaStream([event.track]);
      attachRemoteMicAudio(guestId);
    });
    pc.addEventListener('connectionstatechange', () => {
      if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) {
        try { pc.close(); } catch {}
        phoneAudioPeers.delete(guestId);
        refreshRemoteMicPanel();
      }
    });
    return peer;
  }

  function closeHostPhoneAudioPeer(guestId) {
    const peer = phoneAudioPeers.get(guestId);
    if (!peer) return;
    try { peer.pc.close(); } catch {}
    phoneAudioPeers.delete(guestId);
    refreshRemoteMicPanel();
  }

  async function handleHostPhoneMicSignal(guestId, signal) {
    if (!guestId || !signal) return;
    if (signal.kind === 'stop') {
      closeHostPhoneAudioPeer(guestId);
      return;
    }
    let peer = phoneAudioPeers.get(guestId);
    if (!peer) peer = createHostPhoneAudioPeer(guestId);
    if (signal.kind === 'offer' && signal.description) {
      try {
        await peer.pc.setRemoteDescription(signal.description);
        await flushPhoneMicCandidates(peer);
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        sendPhoneMicSignal({ kind: 'answer', description: { type: peer.pc.localDescription.type, sdp: peer.pc.localDescription.sdp } }, guestId);
        refreshRemoteMicPanel();
      } catch (error) {
        showToast(`Phone audio connection failed: ${error.message}`);
      }
    }
    if (signal.kind === 'candidate' && signal.candidate) {
      if (peer.pc.remoteDescription) {
        try { await peer.pc.addIceCandidate(signal.candidate); } catch {}
      } else {
        peer.pendingCandidates.push(signal.candidate);
      }
    }
  }

  function handlePhoneMicSignal(message) {
    if (state.mode === 'guest') handleGuestPhoneMicSignal(message.signal);
    if (state.mode === 'host') handleHostPhoneMicSignal(message.guestId, message.signal);
  }

  function stopPhoneMic(announce = false) {
    const phoneMic = state.phoneMic;
    stopPhoneMicAudio(false);
    if (phoneMic.timer) clearInterval(phoneMic.timer);
    if (phoneMic.active && state.ws?.readyState === WebSocket.OPEN) {
      send({ type: 'PHONE_MIC_UPDATE', active: false, level: 0, pitchHz: 0 });
    }
    phoneMic.timer = null;
    phoneMic.active = false;
    phoneMic.stream?.getTracks().forEach((track) => track.stop());
    try { phoneMic.source?.disconnect(); } catch {}
    phoneMic.source = null;
    phoneMic.analyser = null;
    if (phoneMic.context) phoneMic.context.close().catch(() => {});
    phoneMic.context = null;
    phoneMic.stream = null;
    if (announce) {
      render();
      showToast('Phone mic stopped.');
    }
  }

  async function startPhoneMic() {
    if (!state.connected) {
      showToast('Join the room before enabling the phone mic.');
      return false;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      showToast('Phone mic requires HTTPS or localhost in this browser.');
      return false;
    }
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) throw new Error('Web Audio is unavailable on this phone.');
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.35;
      const source = context.createMediaStreamSource(stream);
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      state.phoneMic = { active: true, stream, context, source, analyser, timer: null, peer: null, audioEnabled: false, pendingCandidates: [] };
      const sendSample = () => {
        if (!state.phoneMic.active || state.ws?.readyState !== WebSocket.OPEN) return;
        analyser.getFloatTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) energy += sample * sample;
        const level = Math.min(1, Math.sqrt(energy / samples.length) * 5);
        const pitchHz = estimatePhonePitch(samples, context.sampleRate);
        if (window.KaraokeVocalRange?.recordSample) {
          const result = window.KaraokeVocalRange.recordSample(state.vocalRange, pitchHz, level);
          if (result.accepted) {
            state.vocalRange = result.range;
            if (result.changed || result.range.sampleCount % 5 === 0) {
              persistVocalRange();
              updateVocalRangePanel();
            }
          }
        }
        send({ type: 'PHONE_MIC_UPDATE', active: true, level, pitchHz });
      };
      state.phoneMic.timer = window.setInterval(sendSample, 140);
      sendSample();
      render();
      showToast('Phone mic live — pitch and level only.');
      return true;
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      stopPhoneMic();
      showToast(`Phone mic unavailable: ${error.message}`);
      return false;
    }
  }

  function toggleHostPhoneAudio(guestId) {
    const peer = phoneAudioPeers.get(guestId);
    if (!peer) {
      showToast('Waiting for the guest to enable live mic audio.');
      return;
    }
    peer.outputEnabled = !peer.outputEnabled;
    refreshRemoteMicPanel();
    attachRemoteMicAudio(guestId);
    if (peer.outputEnabled) showToast('Phone audio enabled on the Host Stage. Keep Sonos/network output muted.');
  }

  function stagePlaybackStatus(isPlaying) {
    if (state.mode === 'guest') return isPlaying ? 'Host Stage is playing.' : 'Host Stage is paused.';
    return state.playback.mediaError || `${isPlaying ? 'Playback clock live.' : 'Playback paused.'} Scoring is disabled until a real melody reference and measured mic samples are available.`;
  }

  function updateStageControls() {
    const button = document.querySelector('[data-action="toggle-stage"]');
    const status = document.querySelector('[data-playback-status]');
    const current = state.room?.nowPlaying;
    const isPlaying = Boolean(state.room?.playback?.isPlaying);
    if (button) button.textContent = isPlaying
      ? 'Pause stage'
      : (isLocalTrack(current) ? (isVideoTrack(current) ? 'Play local video' : 'Play local track') : 'Start demo lyric clock');
    if (status) status.textContent = stagePlaybackStatus(isPlaying);
  }

  function handleAction(event) {
    const action = event.currentTarget.dataset.action;
    if (action === 'guest-section') {
      state.guestSection = event.currentTarget.dataset.section;
      render();
      screen.querySelector('[data-action="guest-section"][aria-pressed="true"]')?.focus({ preventScroll: true });
      return;
    }
    const songId = event.currentTarget.dataset.songId;
    const library = event.currentTarget.dataset.library === 'true';
    const requestMode = ['single', 'duet'].includes(event.currentTarget.dataset.mode) ? event.currentTarget.dataset.mode : 'single';
    const singerName = state.mode === 'guest' ? (state.name || 'Singer') : 'Host Stage';
    if (action === 'youtube-search') { searchModernYouTube(); return; }
    if (action === 'youtube-download') { downloadModernYouTube(event.currentTarget.dataset.youtubeUrl); return; }
    if (action === 'start-lyric' && state.mode === 'host') {
      state.lyricChallenge.lastSummary = '';
      send({ type: 'START_LYRIC_CHALLENGE', songId: state.room?.nowPlaying?.id || state.catalog[0]?.id || '', durationSec: 20 });
      return;
    }
    if (action === 'end-lyric' && state.mode === 'host') {
      send({ type: 'END_LYRIC_CHALLENGE' });
      return;
    }
    if (action === 'lyric-answer' && state.mode === 'guest') {
      const challenge = state.room?.lyricChallenge;
      const choiceIndex = Number(event.currentTarget.dataset.choiceIndex);
      if (!challenge || Date.now() >= Number(challenge.endsAt || 0) || state.lyricChallenge.answeredRoundId === challenge.roundId) return;
      if (!send({ type: 'SUBMIT_LYRIC_ANSWER', roundId: challenge.roundId, choiceIndex })) {
        showToast('Reconnect to answer Finish the Lyrics.');
        return;
      }
      state.lyricChallenge.answeredRoundId = challenge.roundId;
      state.lyricChallenge.resultText = 'Answer submitted — waiting for the result.';
      render();
      return;
    }
    if (action === 'start-trivia' && state.mode === 'host') {
      state.trivia.lastSummary = '';
      send({ type: 'START_TRIVIA_ROUND', durationSec: 20 });
      return;
    }
    if (action === 'start-music-trivia' && state.mode === 'host') {
      state.trivia.lastSummary = '';
      send({ type: 'START_TRIVIA_ROUND', category: 'music', durationSec: 20 });
      return;
    }
    if (action === 'end-trivia' && state.mode === 'host') {
      send({ type: 'END_TRIVIA_ROUND' });
      return;
    }
    if (action === 'set-light-cue' && state.mode === 'host') {
      send({ type: 'SET_LIGHT_CUE', cue: event.currentTarget.dataset.lightCue || 'off' });
      return;
    }
    if (action === 'trivia-answer' && state.mode === 'guest') {
      const challenge = state.room?.triviaChallenge;
      const choiceIndex = Number(event.currentTarget.dataset.choiceIndex);
      if (!challenge || Date.now() >= Number(challenge.endsAt || 0) || state.trivia.answeredRoundId === challenge.roundId) return;
      if (!send({ type: 'SUBMIT_TRIVIA_ANSWER', roundId: challenge.roundId, choiceIndex })) {
        showToast(`Reconnect to answer ${challenge.category === 'music' ? 'Music Trivia' : 'Party Trivia'}.`);
        return;
      }
      state.trivia.answeredRoundId = challenge.roundId;
      state.trivia.resultText = 'Answer submitted — waiting for the result.';
      render();
      return;
    }
    if (action.startsWith('gift-')) {
      const fields = Object.fromEntries([...screen.querySelectorAll('[data-gift-field]')].map((field) => [field.dataset.giftField, field.value.trim()]));
      if (Object.prototype.hasOwnProperty.call(fields, 'countdownSec')) fields.countdownSec = Number(fields.countdownSec) || 0;
      if (action === 'gift-diana-preset') {
        const preset = { honoreeName: 'Diana', honoreeAvatar: '🌹', countdownSec: '10', welcome: 'Merry Christmas, Di. Tonight is your stage.', dedication: 'For Diana Truelove, with all my love. Sing your heart out, Di.' };
        Object.entries(preset).forEach(([key, value]) => {
          const field = screen.querySelector(`[data-gift-field="${key}"]`);
          if (field) { field.value = value; field.dispatchEvent(new Event('change', { bubbles: true })); }
        });
        showToast('Diana preset filled in. Press Save privately, then add songs.');
        return;
      }
      if (action === 'gift-save') {
        state.preflight.giftPreviewed = false;
        send({ type: 'SET_GIFT_MODE', enabled: true, ...fields });
      }
      if (action === 'gift-start') {
        const checks = getSharedGiftPreflightChecks();
        const missing = Object.entries(checks).filter(([, passed]) => !passed).map(([key]) => ({
          media: 'authorized local track',
          mic: 'microphone test',
          output: 'speaker / HDMI output test',
          qr: 'guest QR link',
          gift: 'private Gift preview'
        }[key]));
        if (missing.length) {
          showToast(`Finish preflight first: ${missing.join(' · ')}`);
          updateSharedGiftPreflight();
          return;
        }
        send({ type: 'SET_GIFT_MODE', enabled: true, ...fields });
        send({ type: 'SET_VIBE', vibe: 'christmas' });
        send({ type: 'TOGGLE_COZY_MODE', enabled: true });
        send({ type: 'TOGGLE_APPROVAL', enabled: true });
        showToast('Christmas Night started: Cozy mode and approval are on.');
      }
      if (action === 'gift-reveal') { if (window.confirm('Reveal Gift Night to guests?')) send({ type: 'REVEAL_GIFT' }); }
      if (action === 'gift-add') { const songId = screen.querySelector('[data-gift-song]')?.value; const mode = screen.querySelector('[data-gift-mode]')?.value === 'duet' ? 'duet' : 'single'; const partnerName = screen.querySelector('[data-gift-partner]')?.value.trim() || ''; const dedication = screen.querySelector('[data-gift-dedication]')?.value.trim() || ''; if (songId) send({ type: 'ADD_GIFT_SONG', songId, mode, partnerName, dedication }); }
      if (action === 'gift-clear') { if (window.confirm('Clear the private Gift setlist?')) send({ type: 'CLEAR_GIFT_QUEUE' }); }
      if (action === 'gift-reveal-queue') { if (window.confirm('Reveal and queue the private Gift setlist?')) send({ type: 'REVEAL_GIFT_QUEUE' }); }
      if (action === 'gift-preview') {
        state.preflight.giftPreviewed = true;
        updateSharedGiftPreflight();
        showToast(`Private preview for ${fields.honoreeAvatar || '🎁'} ${fields.honoreeName || 'Guest of Honor'} — nothing is revealed.`);
      }
      if (action === 'gift-keepsake') event.currentTarget.href = `/recap.html?room=${encodeURIComponent(state.room?.code || state.code)}`;
      return;
    }
    if (action === 'queue') {
      const sent = send(library
        ? { type: 'QUEUE_SONG', libraryId: songId, singerName, mode: requestMode, partnerName: requestMode === 'duet' ? state.partnerName : '', dedication: state.dedication }
        : { type: 'QUEUE_SONG', songId, singerName, mode: requestMode, partnerName: requestMode === 'duet' ? state.partnerName : '', dedication: state.dedication });
      if (state.mode === 'guest' && sent) {
        state.dedication = '';
        const dedication = screen.querySelector('[data-queue-dedication]');
        if (dedication) dedication.value = '';
        showToast('Request sent. Check Queue for its status.');
      }
    }
    if (action === 'queue-setlist') {
      const songs = filteredSongs([...state.library, ...state.catalog]).slice(0, 8);
      if (!songs.length) return showToast('No songs match the current setlist filters.');
      const playlist = songs.map((song) => {
        const local = isLocalTrack(song);
        return {
          ...(local ? { libraryId: song.id } : { songId: song.id }),
          singerName: 'Setlist'
        };
      });
      send({ type: 'IMPORT_PLAYLIST', songs: playlist });
      showToast(`${playlist.length} setlist songs sent to the queue.`);
    }
    if (action === 'join-stage') {
      send({ type: 'CROWD_EVENT', event: 'JOIN_STAGE', from: state.name || 'Singer' });
      showToast('You joined the current duet.');
    }
    if (action === 'send-reaction') {
      const emoji = event.currentTarget.dataset.emoji || '🔥';
      send({ type: 'REACTION_BURST', emoji, from: state.name || 'Guest' });
      showToast(`Sent ${emoji} to the stage!`);
    }
    if (action === 'crowd-boost') {
      const crowdEvent = event.currentTarget.dataset.event || 'FIRE';
      send({ type: 'CROWD_EVENT', event: crowdEvent, from: state.name || 'Guest' });
      showToast('Crowd boost sent to the stage!');
    }
    if (action === 'choir-swell') {
      send({ type: 'CHOIR_SWELL' });
      showToast('Choir swell boosted!');
    }
    if (action === 'rhythm-hit') {
      const instrument = event.currentTarget.dataset.pad || 'clap';
      send({ type: 'RHYTHM_HIT', instrument });
    }
    if (action === 'send-dedication') {
      const text = state.crowdDedication.trim();
      if (!text) return showToast('Enter a dedication message first.');
      send({ type: 'SEND_DEDICATION', text });
      state.crowdDedication = '';
      const input = document.getElementById('crowd-dedication-input');
      if (input) input.value = '';
      showToast('Dedication sent to the stage!');
    }
    if (action === 'quick-format') {
      const targetFormat = event.currentTarget.dataset.quickFormat || '';
      state.format = state.format === targetFormat ? '' : targetFormat;
      render();
    }
    if (action === 'quick-duet') {
      state.duetOnly = !state.duetOnly;
      render();
    }
    if (action === 'toggle-favorite') {
      if (!state.profile) return showToast('Join the room to save favorites.');
      const favorites = new Set(state.profile.favorites || []);
      if (favorites.has(songId)) favorites.delete(songId); else favorites.add(songId);
      state.profile = { ...state.profile, favorites: Array.from(favorites).slice(0, 50) };
      send({ type: 'SAVE_PROFILE', favorites: state.profile.favorites });
      render();
      screen.querySelector(`[data-action="toggle-favorite"][data-song-id="${CSS.escape(songId)}"]`)?.focus({ preventScroll: true });
      showToast(favorites.has(songId) ? 'Added to favorites.' : 'Removed from favorites.');
    }
    if (action === 'favorite-filter') {
      state.favoriteOnly = !state.favoriteOnly;
      render();
      screen.querySelector('[data-action="favorite-filter"]')?.focus({ preventScroll: true });
    }
    if (action === 'clear-filters') {
      state.search = '';
      state.guestSearchDraft = '';
      state.genre = '';
      state.language = '';
      state.difficulty = '';
      state.format = '';
      state.duetOnly = false;
      state.favoriteOnly = false;
      render();
      screen.querySelector('#guest-song-search')?.focus({ preventScroll: true });
    }
    if (action === 'approve') send({ type: 'APPROVE_SONG', queueId: event.currentTarget.dataset.queueId });
    if (action === 'reject') send({ type: 'REJECT_SONG', queueId: event.currentTarget.dataset.queueId });
    if (action === 'remove') send({ type: 'REMOVE_QUEUED_SONG', queueId: event.currentTarget.dataset.queueId });
    if (action === 'move-up' && state.mode === 'host') {
      send({ type: 'MOVE_QUEUE_ITEM', queueId: event.currentTarget.dataset.queueId, direction: 'up' });
    }
    if (action === 'pass-turn') {
      if (send({ type: 'PASS_TURN' })) showToast('Passed this round — your song stays in the queue.');
    }
    if (action === 'hold-intermission') {
      if (send({ type: 'HOLD_INTERMISSION', seconds: 30 })) {
        showToast('Asked for +30 seconds before starting.');
      }
    }
    if (action === 'intermission-start' && state.mode === 'host') {
      state.intermission.active = false;
      render();
      window.setTimeout(() => screen.querySelector('[data-action="toggle-stage"]')?.click(), 0);
      return;
    }
    if (action === 'intermission-dismiss' && state.mode === 'host') {
      state.intermission.active = false;
      render();
      return;
    }
    if (action === 'peek-queue' && state.mode === 'host') {
      triggerQueuePeek();
      return;
    }
    if (action === 'toggle-mute-all' && state.mode === 'host') {
      state.hostMuted = !state.hostMuted;
      applyHostAudioMix();
      const btn = screen.querySelector('[data-action="toggle-mute-all"]');
      if (btn) {
        btn.classList.toggle('muted', state.hostMuted);
        btn.setAttribute('aria-pressed', String(state.hostMuted));
        btn.textContent = state.hostMuted ? 'Muted · Tap to restore (M)' : 'Mute everything now (M)';
      }
      showToast(state.hostMuted ? 'All stage audio muted.' : 'Stage audio restored.');
      return;
    }
    if (action === 'next') send({ type: 'ADVANCE_SONG' });
    if (action === 'toggle-approval') send({ type: 'TOGGLE_APPROVAL', enabled: !state.room?.settings?.approvalRequired });
    if (action === 'toggle-crowd') send({ type: 'TOGGLE_CROWD_EVENTS', enabled: state.room?.settings?.crowdEventsEnabled === false });
    if (action === 'toggle-cozy') send({ type: 'TOGGLE_COZY_MODE', enabled: state.room?.settings?.cozyMode !== true });
    if (action === 'toggle-encore' && state.mode === 'host') {
      if (state.room?.settings?.cozyMode) {
        showToast('Turn Christmas Cozy off first to enable Encore Pitch Highway.');
        return;
      }
      const encore = state.room?.settings?.encore || { enabled: false, difficulty: 'Normal', tapMode: false };
      send({
        type: 'SET_ENCORE_SETTINGS',
        enabled: !encore.enabled,
        difficulty: encore.difficulty || 'Normal',
        tapMode: encore.tapMode === true
      });
    }
    if (action === 'encore-tap' && state.mode === 'host') {
      triggerEncoreTap();
    }
    if (action === 'rescan') fetch('/api/library/rescan', { method: 'POST', headers: { 'X-SundayRoom-Session': state.token } }).then((response) => { if (!response.ok) throw new Error('rescan failed'); return response.json(); }).then(() => showToast('Host library rescanned.')).catch(() => showToast('Library rescan failed.'));
    if (action === 'copy-link') {
      const link = document.querySelector('[data-guest-join-link]')?.href;
      if (link && navigator.clipboard) navigator.clipboard.writeText(link).then(() => showToast('Guest link copied.')).catch(() => showToast(link));
      else if (link) showToast(link);
    }
    if (action === 'reset-host') {
      localStorage.removeItem(`${storageKey}host.token`);
      localStorage.removeItem(`${storageKey}host.code`);
      state.token = '';
      state.code = '';
      state.room = null;
      connect();
    }
    if (action === 'leave') {
      stopPhoneMic();
      state.reconnect = false;
      connectionAttempt += 1;
      if (state.ws) {
        const socket = state.ws;
        state.ws = null;
        socket.close();
      }
      state.token = '';
      state.code = '';
      state.room = null;
      state.guestSection = 'songs';
      localStorage.removeItem(`${storageKey}guest.token`);
      localStorage.removeItem(`${storageKey}guest.code`);
      render();
      showToast('You left the room.');
    }
    if (action === 'toggle-phone-mic') {
      if (state.phoneMic.active) stopPhoneMic(true);
      else startPhoneMic();
    }
    if (action === 'reset-vocal-range') {
      state.vocalRange = normalizeVocalRange(null);
      localStorage.removeItem(vocalRangeStorageKey());
      updateVocalRangePanel();
      showToast('Observed vocal range reset on this device.');
    }
    if (action === 'save-vocal-range') {
      if (!state.profile) return showToast('Join the room before saving a singer profile.');
      if (state.vocalRange.sampleCount < 3) return showToast('Sing a few clear notes before saving the range.');
      send({ type: 'SAVE_PROFILE', vocalRange: state.vocalRange });
      showToast('Observed vocal range saved to your singer profile.');
    }
    if (action === 'toggle-soundcheck' && state.mode === 'host') {
      if (state.soundcheck.active) stopHostSoundcheck();
      else startHostSoundcheck();
    }
    if (action === 'refresh-soundcheck-devices' && state.mode === 'host') {
      refreshHostSoundcheckDevices();
    }
    if (action === 'measure-latency' && state.mode === 'host') measureHostBrowserLatency();
    if (action === 'reset-soundcheck-range' && state.mode === 'host') {
      state.soundcheck.range1 = normalizeVocalRange(null);
      state.soundcheck.range2 = normalizeVocalRange(null);
      localStorage.removeItem(soundcheckRangeStorageKey(1));
      localStorage.removeItem(soundcheckRangeStorageKey(2));
      updateHostSoundcheckRangeLabels();
      showToast('Host soundcheck range snapshots reset.');
    }
    if (action === 'toggle-phone-audio') {
      if (state.mode === 'host') {
        toggleHostPhoneAudio(event.currentTarget.dataset.guestId);
      } else if (state.phoneMic.audioEnabled) {
        stopPhoneMicAudio(true);
      } else if (state.phoneMic.active) {
        startPhoneMicAudio();
      } else {
        startPhoneMic().then((started) => { if (started) startPhoneMicAudio(); });
      }
    }
    if (action === 'sync-test' && state.mode === 'host') runSyncTest();
    if (action === 'toggle-stage' && state.mode === 'host') {
      const current = state.room?.nowPlaying;
      if (!current) return;
      if (state.intermission.active) {
        state.intermission.active = false;
        document.querySelector('[data-stage-intermission]')?.remove();
      }
      const audio = document.getElementById('stageAudio');
      const isLocal = isLocalTrack(current);
      const nextPlaying = !Boolean(state.room?.playback?.isPlaying);
      let position = stagePosition(current, audio);
      if (isLocal && audio) {
        if (state.playback.mediaId !== current.id || state.playback.queueId !== current.queueId) {
          const engine = getHostAudioEngine();
          engine.loadMediaElement(audio, localTrackUrl(current));
          engine.setTempo(state.stageTempo);
          engine.setKey(Number(state.profile?.preferredKey || 0));
          state.playback.mediaId = current.id;
          state.playback.queueId = current.queueId;
          audio.currentTime = Number(state.room?.playback?.positionSec || 0);
        }
        applyHostAudioMix();
        state.playback.demo = false;
        state.playback.mediaError = '';
        if (nextPlaying) {
          const playPromise = audio.play();
          if (playPromise && typeof playPromise.then === 'function') {
            playPromise.then(() => {
              sendPlaybackUpdate(true, Number(audio.currentTime || position));
              updateStageControls();
            }).catch(() => {
              state.playback.mediaError = 'Press Play again if the browser blocked local media.';
              sendPlaybackUpdate(false, Number(audio.currentTime || position));
              updateStageControls();
              showToast(state.playback.mediaError);
            });
            updateStageControls();
            updateStageClock();
            return;
          }
        } else {
          audio.pause();
        }
        position = Number(audio.currentTime || position);
      } else {
        state.playback.startedAt = Date.now() - position * 1000;
        state.playback.mediaId = current.id;
        state.playback.queueId = current.queueId;
        state.playback.demo = true;
      }
      sendPlaybackUpdate(nextPlaying, position);
      updateStageControls();
      updateStageClock();
    }
    if (action === 'finish-stage' && state.mode === 'host') {
      const current = state.room?.nowPlaying;
      if (!current) return;
      const canSendMeasured = !state.room?.settings?.cozyMode
        && state.encore.queueId === current.queueId
        && state.encore.session.samples > 0;
      const wrapupPayload = canSendMeasured
        ? {
            type: 'SONG_WRAPUP',
            pitchSamplesTotal: state.encore.session.samples,
            pitchSamplesHit: state.encore.session.hits,
            pitchAccuracy: Math.round((state.encore.session.hits / state.encore.session.samples) * 100)
          }
        : { type: 'SONG_WRAPUP', pitchSamplesTotal: 0, pitchSamplesHit: 0 };
      if (send(wrapupPayload)) {
        state.playback.autoStart = Boolean(state.room?.queue?.length);
        window.setTimeout(() => send({ type: 'ADVANCE_SONG' }), 100);
      }
    }
    if (action === 'dismiss-wrapup') {
      if (wrapupTimer) clearTimeout(wrapupTimer);
      state.wrapup = null;
      render();
    }
  }

  function applyHostAudioMix() {
    if (state.mode !== 'host') return;
    const effectiveVol = state.hostMuted ? 0 : state.hostVolume;
    const audio = document.getElementById('stageAudio');
    if (audio) {
      audio.muted = state.hostMuted;
      audio.volume = effectiveVol;
    }
    if (hostAudioEngine) {
      if (hostAudioEngine.musicGain && hostAudioEngine.ctx) {
        hostAudioEngine.musicGain.gain.setTargetAtTime(effectiveVol, hostAudioEngine.ctx.currentTime, 0.03);
      }
      if (hostAudioEngine.setVocalAssist) {
        hostAudioEngine.setVocalAssist(state.hostMuted ? 0 : state.hostGuideVocal);
      }
      if (state.hostMuted) {
        hostAudioEngine.setMicMuted?.(true);
        hostAudioEngine.setMic2Muted?.(true);
      }
    }
    document.querySelectorAll('.remote-mic-audio').forEach((el) => {
      if (state.hostMuted) el.muted = true;
    });
  }

  function triggerQueuePeek() {
    if (state.mode !== 'host') return;
    state.peekUntil = performance.now() + 5000;
    const peekEl = document.getElementById('singQueuePeek');
    if (peekEl) peekEl.classList.remove('hidden');
    updateStageClock();
  }

  function getEncoreBars(current) {
    const lines = Array.isArray(current?.lines) ? current.lines : [];
    const bars = [];
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const targetHz = Number(line?.targetHz || 0);
      if (!Number.isFinite(targetHz) || targetHz <= 0) continue;
      const start = Number(line.time) || 0;
      const nextTime = lines[index + 1] ? Number(lines[index + 1].time) : Number(current?.durationSec || start + 4.5);
      const end = Math.max(start + 1.1, Math.min(start + 5.2, nextTime - 0.18));
      const part = ['A', 'B', 'ALL'].includes(line?.part) ? line.part : 'ALL';
      const isGoldLine = index % 4 === 3;
      const timedWords = Array.isArray(line?.words) && line.words.length
        ? line.words.filter((w) => w && String(w.text || '').trim())
        : null;
      if (timedWords) {
        for (let wi = 0; wi < timedWords.length; wi += 1) {
          const w = timedWords[wi];
          const ws = Math.max(start, Number(w.time ?? w.start ?? start));
          const we = timedWords[wi + 1]
            ? Math.max(ws + 0.14, Number(timedWords[wi + 1].time ?? timedWords[wi + 1].start ?? end) - 0.04)
            : Math.max(ws + 0.18, end);
          bars.push({
            index,
            wordIndex: wi,
            key: `${index}:${wi}`,
            word: String(w.text).trim(),
            start: ws,
            end: we,
            targetHz,
            part,
            gold: isGoldLine
          });
        }
        continue;
      }
      const words = String(line?.text || '').trim().split(/\s+/).filter(Boolean);
      if (!words.length) {
        bars.push({ index, wordIndex: 0, key: `${index}:0`, word: '', start, end, targetHz, part, gold: isGoldLine });
        continue;
      }
      const weights = words.map((w) => Math.max(3, w.replace(/[^a-zA-Z0-9]/g, '').length + 1));
      const totalWeight = weights.reduce((sum, w) => sum + w, 0) || 1;
      const totalSpan = Math.max(0.8, end - start);
      let cursor = start;
      for (let wi = 0; wi < words.length; wi += 1) {
        const span = totalSpan * (weights[wi] / totalWeight);
        const ws = cursor;
        const we = wi === words.length - 1 ? end : Math.max(ws + 0.14, cursor + span - 0.045);
        bars.push({
          index,
          wordIndex: wi,
          key: `${index}:${wi}`,
          word: words[wi],
          start: ws,
          end: we,
          targetHz,
          part,
          gold: isGoldLine
        });
        cursor += span;
      }
    }
    return bars;
  }

  function hzToNoteName(hz) {
    if (!Number.isFinite(hz) || hz < 55) return '';
    const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    const midi = Math.round(69 + 12 * Math.log2(hz / 440));
    const octave = Math.floor(midi / 12) - 1;
    return `${names[((midi % 12) + 12) % 12]}${octave}`;
  }

  function pitchToLaneY(hz, height) {
    const minLog = Math.log2(150);
    const maxLog = Math.log2(740);
    const clamped = Math.max(150, Math.min(740, Number(hz) || 330));
    const ratio = (Math.log2(clamped) - minLog) / (maxLog - minLog);
    const padTop = 26;
    const padBottom = 56;
    return height - padBottom - ratio * (height - padTop - padBottom);
  }

  function updateEncoreHud() {
    const scoreEl = document.querySelector('[data-encore-score]');
    const multEl = document.querySelector('[data-encore-mult]');
    const streakEl = document.querySelector('[data-encore-streak]');
    const feedbackEl = document.querySelector('[data-encore-feedback]');
    const inputBadge = document.querySelector('[data-encore-input-badge]');
    const session = state.encore.session;
    if (scoreEl) scoreEl.textContent = Number(session.score || 0).toLocaleString();
    if (multEl) multEl.textContent = `${Number(session.multiplier || 1)}×`;
    if (streakEl) streakEl.textContent = `${Number(session.streak || 0)} STREAK`;
    if (feedbackEl) {
      const visible = Boolean(state.encore.feedbackText) && performance.now() < state.encore.feedbackUntil;
      feedbackEl.textContent = visible ? state.encore.feedbackText : '';
      feedbackEl.className = `encore-feedback-pill${visible ? ` visible ${state.encore.feedbackKind}` : ''}`;
    }
    if (inputBadge) {
      const tapMode = state.room?.settings?.encore?.tapMode === true;
      const micReady = state.soundcheck.active || Boolean(state.remoteMic && Date.now() - Number(state.remoteMic.receivedAt || 0) < 2500);
      inputBadge.textContent = tapMode ? 'Tap Mode' : (micReady ? (hostAudioEngine?.mic2Active ? 'Dual Mic Live' : 'Mic Live') : 'Mic or Tap off');
    }
  }

  function recordEncoreSample(actualHz, activeBar, lyricPosition) {
    if (!window.SundayRoomEncore?.sample || !activeBar) return;
    const prevHits = state.encore.session.hits;
    const nextSession = window.SundayRoomEncore.sample(state.encore.session, actualHz, activeBar.targetHz, activeBar.gold);
    state.encore.session = nextSession;
    const hit = nextSession.hits > prevHits;
    if (hit) {
      state.encore.hitLines.add(activeBar.key || String(activeBar.index));
      const cents = Math.abs(1200 * Math.log2(actualHz / activeBar.targetHz));
      if (cents <= 22) {
        state.encore.feedbackText = activeBar.gold ? 'GOLD PERFECT!' : 'PERFECT';
        state.encore.feedbackKind = 'perfect';
      } else if (cents <= 45) {
        state.encore.feedbackText = 'GREAT';
        state.encore.feedbackKind = 'great';
      } else {
        state.encore.feedbackText = 'GOOD';
        state.encore.feedbackKind = 'good';
      }
      state.encore.feedbackUntil = performance.now() + 950;
    }
    state.encore.trail.push({ t: lyricPosition, hz: actualHz, hit, part: activeBar.part || 'ALL' });
    if (state.encore.trail.length > 90) state.encore.trail.shift();
    updateEncoreHud();
  }

  function triggerEncoreTap() {
    if (!isEncoreActiveOnStage()) return;
    const encore = state.room?.settings?.encore || {};
    if (!encore.tapMode) {
      showToast('Enable Tap-to-play mode or Start mic pitch in the Encore panel to score.');
      return;
    }
    const current = state.room?.nowPlaying;
    if (!current) return;
    const bars = getEncoreBars(current);
    if (!bars.length) return;
    const audio = document.getElementById('stageAudio');
    const pos = Math.max(0, stagePosition(current, audio) - state.stageOffsetMs / 1000);
    const targetBar = bars.find((bar) => pos >= bar.start - 0.65 && pos <= bar.end + 0.35)
      || bars.find((bar) => bar.start >= pos)
      || bars[0];
    if (!targetBar) return;
    state.encore.queueId = current.queueId;
    state.encore.tapActiveUntil = performance.now() + 300;
    state.encore.currentHz = targetBar.targetHz;
    recordEncoreSample(targetBar.targetHz, targetBar, pos);
  }

  function drawEncoreHighway(current, lyricPosition, isPlaying) {
    const canvas = document.getElementById('singEncoreLane');
    if (!canvas || !current) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (state.encore.queueId !== current.queueId) {
      resetEncoreSession(current.queueId);
    }
    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    const bars = getEncoreBars(current);
    const isDuetSong = current.mode === 'duet' || bars.some((bar) => bar.part === 'A' || bar.part === 'B');
    const vibe = state.room?.vibe || 'gold';
    const playheadX = Math.round(width * 0.28);
    const lookBehindSec = 1.4;
    const lookAheadSec = 3.4;
    const pxPerSec = (width - playheadX) / lookAheadSec;

    // 1. Subtle staff pitch rails across the pitch zone
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.065)';
    ctx.lineWidth = 1;
    const laneTop = 20;
    const laneBottom = height - 48;
    for (let rail = 0; rail <= 4; rail += 1) {
      const y = Math.round(laneTop + ((laneBottom - laneTop) / 4) * rail) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    if (!bars.length) {
      ctx.fillStyle = 'rgba(154, 165, 196, 0.8)';
      ctx.font = '600 14px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('No melody pitch map on this local file — Encore scores tracks with melody targets.', width / 2, height / 2 + 5);
      return;
    }

    // 2. Sample real mic (Mic 1 + optional Mic 2 for duets) or tap pitch at ~150ms cadence while playing
    const now = performance.now();
    const activeBar = bars.find((bar) => lyricPosition >= bar.start && lyricPosition <= bar.end) || null;
    const tapActive = state.room?.settings?.encore?.tapMode === true && now <= state.encore.tapActiveUntil;
    let liveHz1 = 0;
    let liveHz2 = 0;
    if (state.soundcheck.active && hostAudioEngine?.samplePitch) {
      const micSample = hostAudioEngine.samplePitch();
      if (Number(micSample?.hz || 0) >= 75 && Number(micSample?.rms || 0) >= 0.01) {
        liveHz1 = Number(micSample.hz);
      }
      if (hostAudioEngine.mic2Active && hostAudioEngine.sampleMic2) {
        const mic2Sample = hostAudioEngine.sampleMic2();
        if (Number(mic2Sample?.hz || 0) >= 75 && Number(mic2Sample?.rms || 0) >= 0.01) {
          liveHz2 = Number(mic2Sample.hz);
        }
      }
    } else if (state.remoteMic && Date.now() - Number(state.remoteMic.receivedAt || 0) < 2500 && Number(state.remoteMic.pitchHz || 0) >= 75) {
      liveHz1 = Number(state.remoteMic.pitchHz);
    } else if (tapActive && activeBar) {
      liveHz1 = activeBar.targetHz;
    }

    // Pick the active scoring pitch (Part B prefers Mic 2 when connected; ALL picks closest singer)
    let scoringHz = liveHz1;
    if (activeBar && liveHz2 > 0) {
      if (activeBar.part === 'B' || liveHz1 <= 0) {
        scoringHz = liveHz2;
      } else if (activeBar.part === 'ALL') {
        const d1 = Math.abs(Math.log2(liveHz1 / activeBar.targetHz));
        const d2 = Math.abs(Math.log2(liveHz2 / activeBar.targetHz));
        scoringHz = d2 < d1 ? liveHz2 : liveHz1;
      }
    }
    state.encore.currentHz = scoringHz;

    if (isPlaying && activeBar && scoringHz > 0 && now - state.encore.lastSampleAt >= 150) {
      state.encore.lastSampleAt = now;
      recordEncoreSample(scoringHz, activeBar, lyricPosition);
    } else if (now >= state.encore.feedbackUntil && state.encore.feedbackText) {
      state.encore.feedbackText = '';
      updateEncoreHud();
    }

    // 3. Draw scrolling word-synced pitch bubbles + inline word labels directly beneath each bubble
    const barHeight = 22;
    let lastLabelRightX = -999;
    let staggerRow = false;
    for (const bar of bars) {
      if (bar.end < lyricPosition - lookBehindSec || bar.start > lyricPosition + lookAheadSec) continue;
      const x1 = playheadX + (bar.start - lyricPosition) * pxPerSec;
      const x2 = playheadX + (bar.end - lyricPosition) * pxPerSec;
      const bw = Math.max(26, x2 - x1);
      const y = pitchToLaneY(bar.targetHz, height) - barHeight / 2;
      const wasHit = state.encore.hitLines.has(bar.key || String(bar.index));
      const isCurrentWord = lyricPosition >= bar.start && lyricPosition <= bar.end;
      const isPastWord = lyricPosition > bar.end;

      // Base upcoming note bubble
      ctx.save();
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x1, y, bw, barHeight, 11);
      else ctx.rect(x1, y, bw, barHeight);
      if (bar.gold) {
        const goldGrad = ctx.createLinearGradient(x1, y, x1 + bw, y);
        goldGrad.addColorStop(0, 'rgba(245, 184, 65, 0.36)');
        goldGrad.addColorStop(1, 'rgba(255, 229, 153, 0.24)');
        ctx.fillStyle = goldGrad;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 224, 125, 0.88)';
        ctx.lineWidth = isCurrentWord ? 2.2 : 1.6;
        ctx.stroke();
      } else if (isDuetSong && bar.part === 'A') {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
        ctx.lineWidth = isCurrentWord ? 2.2 : 1.5;
        ctx.stroke();
      } else if (isDuetSong && bar.part === 'B') {
        ctx.fillStyle = 'rgba(244, 114, 182, 0.24)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(249, 168, 212, 0.85)';
        ctx.lineWidth = isCurrentWord ? 2.2 : 1.5;
        ctx.stroke();
      } else {
        ctx.fillStyle = vibe === 'colombia' ? 'rgba(37, 99, 235, 0.28)' : 'rgba(99, 126, 255, 0.25)';
        ctx.fill();
        ctx.strokeStyle = vibe === 'colombia' ? 'rgba(96, 165, 250, 0.78)' : 'rgba(149, 124, 255, 0.78)';
        ctx.lineWidth = isCurrentWord ? 2.2 : 1.4;
        ctx.stroke();
      }

      // Filled progress portion to the left of playhead
      const progressW = Math.max(0, Math.min(bw, playheadX - x1));
      if (progressW > 2) {
        ctx.save();
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x1, y, progressW, barHeight, 11);
        else ctx.rect(x1, y, progressW, barHeight);
        ctx.clip();
        const fillGrad = ctx.createLinearGradient(x1, y, x1 + bw, y);
        if (bar.gold || (wasHit && (!isDuetSong || bar.part === 'ALL'))) {
          fillGrad.addColorStop(0, '#f5b841');
          fillGrad.addColorStop(1, '#ffe599');
        } else if (isDuetSong && bar.part === 'A') {
          fillGrad.addColorStop(0, '#0284c7');
          fillGrad.addColorStop(1, '#7dd3fc');
        } else if (isDuetSong && bar.part === 'B') {
          fillGrad.addColorStop(0, '#db2777');
          fillGrad.addColorStop(1, '#f9a8d4');
        } else {
          fillGrad.addColorStop(0, '#49a8ff');
          fillGrad.addColorStop(1, '#957cff');
        }
        ctx.fillStyle = fillGrad;
        ctx.fillRect(x1, y, progressW, barHeight);
        ctx.restore();
      }

      if (isDuetSong && bar.wordIndex === 0 && bw >= 34) {
        ctx.fillStyle = bar.part === 'A' ? '#e0f2fe' : (bar.part === 'B' ? '#fce7f3' : '#fef3c7');
        ctx.font = '800 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(bar.part, x1 + 8, y + 14.5);
      }
      if (bar.gold && bar.wordIndex === 0 && bw >= 44) {
        ctx.fillStyle = '#ffe699';
        ctx.font = '800 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText('2×', x1 + bw - 7, y + 14.5);
      }

      // Inline word label paired directly underneath the pitch bubble
      if (bar.word) {
        ctx.font = isCurrentWord
          ? '800 17px Inter, system-ui, sans-serif'
          : (isPastWord ? '700 14px Inter, system-ui, sans-serif' : '650 15px Inter, system-ui, sans-serif');
        ctx.textAlign = 'left';
        const textWidth = ctx.measureText(bar.word).width;
        const labelX = x1 + 2;
        if (labelX < lastLabelRightX + 8) {
          staggerRow = !staggerRow;
        } else {
          staggerRow = false;
        }
        lastLabelRightX = labelX + textWidth;
        const baseLabelY = Math.min(height - 26, y + barHeight + 20);
        const labelY = staggerRow ? Math.min(height - 8, baseLabelY + 17) : baseLabelY;
        if (isCurrentWord) {
          ctx.fillStyle = isDuetSong && bar.part === 'A'
            ? '#e0f2fe'
            : (isDuetSong && bar.part === 'B' ? '#fce7f3' : '#fff7d6');
          ctx.shadowColor = isDuetSong && bar.part === 'A'
            ? 'rgba(56, 189, 248, 0.9)'
            : (isDuetSong && bar.part === 'B' ? 'rgba(244, 114, 182, 0.9)' : 'rgba(245, 184, 65, 0.9)');
          ctx.shadowBlur = 10;
        } else if (isPastWord) {
          ctx.fillStyle = bar.gold
            ? 'rgba(255, 229, 153, 0.78)'
            : (isDuetSong && bar.part === 'A'
              ? 'rgba(125, 211, 252, 0.72)'
              : (isDuetSong && bar.part === 'B' ? 'rgba(249, 168, 212, 0.72)' : 'rgba(245, 184, 65, 0.72)'));
          ctx.shadowBlur = 0;
        } else {
          ctx.fillStyle = bar.gold ? 'rgba(255, 236, 179, 0.9)' : 'rgba(241, 238, 246, 0.86)';
          ctx.shadowBlur = 0;
        }
        ctx.fillText(bar.word, labelX, labelY);
      }
      ctx.restore();
    }

    // 4. Draw vertical glowing playhead
    ctx.save();
    const headGrad = ctx.createLinearGradient(playheadX, 0, playheadX, height);
    headGrad.addColorStop(0, 'rgba(255, 229, 153, 0.1)');
    headGrad.addColorStop(0.5, 'rgba(255, 240, 195, 0.92)');
    headGrad.addColorStop(1, 'rgba(255, 229, 153, 0.1)');
    ctx.strokeStyle = headGrad;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(playheadX, 4);
    ctx.lineTo(playheadX, height - 4);
    ctx.stroke();
    ctx.restore();

    // 5. Draw glowing pitch trail
    const visibleTrail = state.encore.trail.filter((pt) => pt.t >= lyricPosition - lookBehindSec && pt.t <= lyricPosition + 0.1);
    if (visibleTrail.length > 1) {
      ctx.save();
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const lastPart = visibleTrail[visibleTrail.length - 1]?.part;
      ctx.strokeStyle = isDuetSong && lastPart === 'A' ? '#7dd3fc' : (isDuetSong && lastPart === 'B' ? '#f9a8d4' : '#ffd97d');
      ctx.shadowColor = isDuetSong && lastPart === 'A' ? 'rgba(56, 189, 248, 0.85)' : (isDuetSong && lastPart === 'B' ? 'rgba(244, 114, 182, 0.85)' : 'rgba(245, 184, 65, 0.85)');
      ctx.shadowBlur = 12;
      ctx.beginPath();
      visibleTrail.forEach((pt, idx) => {
        const px = playheadX + (pt.t - lyricPosition) * pxPerSec;
        const py = pitchToLaneY(pt.hz, height);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();
    }

    // 6. Draw live singer pitch cursor orb(s) at playhead (Mic 1 + optional Mic 2)
    const drawOrb = (hz, isLiveInput, colors, tag = '') => {
      if (hz <= 0) return;
      const cy = pitchToLaneY(hz, height);
      ctx.save();
      ctx.beginPath();
      ctx.arc(playheadX, cy, isLiveInput ? 11 : 6, 0, Math.PI * 2);
      ctx.fillStyle = isLiveInput ? colors.halo : 'rgba(149, 124, 255, 0.22)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(playheadX, cy, isLiveInput ? 6 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = isLiveInput ? colors.core : 'rgba(196, 210, 255, 0.7)';
      ctx.shadowColor = isLiveInput ? colors.glow : '#957cff';
      ctx.shadowBlur = isLiveInput ? 14 : 6;
      ctx.fill();
      if (isLiveInput) {
        const noteName = hzToNoteName(hz);
        const label = [tag, noteName].filter(Boolean).join(' ');
        if (label) {
          ctx.shadowBlur = 0;
          ctx.fillStyle = colors.text;
          ctx.font = '700 11px "JetBrains Mono", monospace';
          ctx.textAlign = 'left';
          ctx.fillText(label, playheadX + 12, cy + 4);
        }
      }
      ctx.restore();
    };

    const p1Colors = isDuetSong
      ? { halo: 'rgba(56, 189, 248, 0.32)', core: '#e0f2fe', glow: '#38bdf8', text: '#7dd3fc' }
      : { halo: 'rgba(255, 229, 153, 0.28)', core: '#fff4cc', glow: '#f5b841', text: '#ffe599' };
    const p2Colors = { halo: 'rgba(244, 114, 182, 0.32)', core: '#fce7f3', glow: '#f472b6', text: '#f9a8d4' };

    const displayHz1 = liveHz1 || (activeBar && liveHz2 <= 0 ? activeBar.targetHz : 0);
    drawOrb(displayHz1, liveHz1 > 0, p1Colors, isDuetSong && liveHz2 > 0 ? 'A' : '');
    if (liveHz2 > 0) {
      drawOrb(liveHz2, true, p2Colors, 'B');
    }
  }

  function drawStageVisualizer(isPlaying, bpm = 115) {
    const canvas = document.getElementById('stageVisualizer');
    if (!canvas || prefersReducedMotion()) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);
    const barCount = 44;
    const barGap = 6;
    const barWidth = Math.max(4, (width - barGap * (barCount - 1)) / barCount);
    const t = performance.now() / 1000;
    const beatPulse = isPlaying ? 0.55 + 0.45 * Math.pow(Math.abs(Math.sin(t * Math.PI * (bpm / 60))), 2) : 0.16;
    const freqData = hostAudioEngine?.getFrequencyData ? hostAudioEngine.getFrequencyData() : null;
    const vibe = state.room?.vibe || 'gold';
    const palettes = {
      christmas: ['rgba(52, 211, 153, 0.72)', 'rgba(245, 196, 81, 0.82)', 'rgba(255, 229, 153, 0.78)'],
      colombia: ['rgba(252, 209, 22, 0.85)', 'rgba(0, 56, 147, 0.85)', 'rgba(206, 17, 38, 0.85)'],
      club: ['rgba(34, 211, 238, 0.78)', 'rgba(192, 38, 211, 0.78)', 'rgba(99, 102, 241, 0.78)'],
      retro: ['rgba(236, 72, 153, 0.8)', 'rgba(251, 146, 60, 0.8)', 'rgba(56, 189, 248, 0.8)'],
      'emerald-vip': ['rgba(16, 185, 129, 0.78)', 'rgba(110, 231, 183, 0.75)', 'rgba(245, 196, 81, 0.82)'],
      gold: ['rgba(149, 124, 255, 0.72)', 'rgba(73, 168, 255, 0.72)', 'rgba(245, 184, 65, 0.72)']
    };
    const colors = palettes[vibe] || palettes.gold;
    const gradient = ctx.createLinearGradient(0, height, width, 0);
    gradient.addColorStop(0, colors[0]);
    gradient.addColorStop(0.5, colors[1]);
    gradient.addColorStop(1, colors[2]);
    ctx.fillStyle = gradient;
    for (let index = 0; index < barCount; index += 1) {
      let amplitude = 0.08;
      if (freqData && freqData.length > barCount && isPlaying) {
        const bin = Math.floor((index / barCount) * (freqData.length * 0.55));
        amplitude = Math.max(amplitude, (freqData[bin] || 0) / 255);
      }
      if (amplitude <= 0.1 && isPlaying) {
        const wave = Math.sin(t * 3.4 + index * 0.42) * 0.5 + 0.5;
        const arch = Math.sin((index / (barCount - 1)) * Math.PI);
        amplitude = 0.12 + wave * arch * 0.65 * beatPulse;
      }
      const barHeight = Math.max(4, amplitude * (height - 10));
      const x = index * (barWidth + barGap);
      const y = height - barHeight;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x, y, barWidth, barHeight, [4, 4, 0, 0]) : ctx.fillRect(x, y, barWidth, barHeight);
      ctx.fill();
    }
  }

  function updateStageClock() {
    const current = state.room?.nowPlaying;
    const isPlaying = Boolean(state.room?.playback?.isPlaying);
    if (state.mode === 'host') drawStageVisualizer(isPlaying, Number(current?.bpm || 115));
    const progress = document.getElementById('stageProgress');
    if (!current || !progress) return;
    const audio = document.getElementById('stageAudio');
    let position = 0;
    let duration = Number(current.durationSec || 60);
    if (audio && state.playback.mediaId === current.id && state.playback.queueId === current.queueId && !state.playback.demo) {
      position = Number(audio.currentTime || 0);
      if (Number.isFinite(audio.duration) && audio.duration > 0) duration = audio.duration;
    } else if (state.room?.playback?.queueId === current.queueId) {
      position = Number(state.room.playback.positionSec || 0);
      if (isPlaying) {
        position += Math.max(0, (performance.now() - playbackReceivedAt) / 1000);
      }
      duration = Number(state.room.playback.durationSec || duration);
    }
    position = Math.min(position, duration);
    progress.style.width = `${Math.min(100, (position / Math.max(duration, 1)) * 100)}%`;
    const playbackTime = document.querySelector('[data-playback-time]');
    if (playbackTime) {
      const time = `${formatPlaybackTime(position)} / ${formatPlaybackTime(duration)}`;
      if (playbackTime.textContent !== time) playbackTime.textContent = time;
    }
    const seek = document.querySelector('[data-stage-seek]');
    if (seek && document.activeElement !== seek) {
      seek.max = String(Math.max(1, duration));
      seek.value = String(Math.min(duration, position));
    }
    const lyricPosition = Math.max(0, position - (state.mode === 'host' ? state.stageOffsetMs / 1000 : 0));
    if (isEncoreActiveOnStage()) drawEncoreHighway(current, lyricPosition, isPlaying);
    const lyricElements = Array.from(document.querySelectorAll('[data-lyric-index]'));
    const activeLyricIndex = lyricElements.reduce((activeIndex, line, index) => {
      return lyricPosition >= Number(line.dataset.time || 0) ? index : activeIndex;
    }, -1);

    // Pre-verse countdown indicator before the first lyric enters
    const countdownEl = document.querySelector('[data-stage-countdown]');
    if (countdownEl) {
      const firstLineTime = lyricElements.length ? Number(lyricElements[0].dataset.time || 0) : 0;
      const secsToStart = firstLineTime - lyricPosition;
      const showCountdown = isPlaying && activeLyricIndex < 0 && secsToStart > 0.15 && secsToStart <= 4.2;
      countdownEl.classList.toggle('hidden', !showCountdown);
      if (showCountdown) {
        const beatCount = Math.ceil(secsToStart);
        const label = countdownEl.querySelector('[data-countdown-label]');
        if (label) label.textContent = `Vocals in ${beatCount}`;
        const dots = countdownEl.querySelectorAll('.countdown-dot');
        dots.forEach((dot, idx) => dot.classList.toggle('lit', idx < (5 - beatCount)));
      }
    }

    if (lastLyricQueueId !== (current.queueId || '')) {
      lastLyricQueueId = current.queueId || '';
      lastActiveLyricIndex = -1;
    }

    lyricElements.forEach((line, index) => {
      const time = Number(line.dataset.time || 0);
      const nextTime = Number(line.dataset.lineEnd || Math.max(time + 0.8, duration));
      const wasActive = line.classList.contains('active');
      const isActive = index === activeLyricIndex;
      line.classList.toggle('past', activeLyricIndex >= 0 && index < activeLyricIndex);
      line.classList.toggle('active', isActive);
      line.classList.toggle('next', index === activeLyricIndex + 1);
      if ((isActive || wasActive) && current.lines?.[index]) {
        const primary = line.querySelector('.lyric-primary');
        if (primary && window.KaraokeLyrics?.renderWordFillHtml) {
          const nextHtml = window.KaraokeLyrics.renderWordFillHtml(current.lines[index], lyricPosition, nextTime, state.room?.madLibs || []);
          if (primary.innerHTML !== nextHtml) primary.innerHTML = nextHtml;
        }
      }
    });

    if (activeLyricIndex !== lastActiveLyricIndex) {
      lastActiveLyricIndex = activeLyricIndex;
      if (state.mode === 'host' && activeLyricIndex >= 0) {
        const activeEl = lyricElements[activeLyricIndex];
        const viewport = document.querySelector('[data-lyrics-viewport]');
        if (activeEl && viewport) {
          const targetTop = Math.max(0, activeEl.offsetTop - (viewport.clientHeight / 2) + (activeEl.clientHeight / 2));
          viewport.scrollTo({ top: targetTop, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        }
      }
    }

    const nextLyric = lyricElements[activeLyricIndex + 1] || (activeLyricIndex < 0 ? lyricElements[0] : null);
    const nextLyricText = nextLyric?.querySelector('.lyric-primary')?.textContent?.trim() || nextLyric?.textContent?.trim() || '';
    const nextLyricElement = document.querySelector('[data-next-lyric]');
    if (nextLyricElement) nextLyricElement.textContent = nextLyricText ? `Next: ${nextLyricText}` : 'Next: —';

    // Host living-room stage helpers: Up-Next Whisper (final 20s), 5s Queue Peek, and 15s Intermission Countdown Ring
    if (state.mode === 'host') {
      const whisperEl = document.querySelector('[data-stage-whisper]');
      if (whisperEl) {
        const remaining = duration - position;
        const showWhisper = isPlaying && remaining > 0.5 && remaining <= 20;
        whisperEl.classList.toggle('hidden', !showWhisper);
      }
      const peekEl = document.getElementById('singQueuePeek');
      if (peekEl) {
        const peekLeftMs = state.peekUntil - performance.now();
        const showPeek = peekLeftMs > 0;
        peekEl.classList.toggle('hidden', !showPeek);
        if (showPeek) {
          const leftLabel = peekEl.querySelector('[data-peek-left]');
          if (leftLabel) leftLabel.textContent = `hides in ${Math.max(1, Math.ceil(peekLeftMs / 1000))}s`;
        }
      }
      if (state.intermission.active && state.intermission.queueId === current.queueId) {
        const remainingMs = state.intermission.endsAt - Date.now();
        if (remainingMs <= 0) {
          state.intermission.active = false;
          document.querySelector('[data-stage-intermission]')?.remove();
          if (!isPlaying) screen.querySelector('[data-action="toggle-stage"]')?.click();
        } else {
          const leftEl = document.querySelector('[data-intermission-left]');
          const ringEl = document.querySelector('[data-intermission-ring]');
          if (leftEl) leftEl.textContent = String(Math.ceil(remainingMs / 1000));
          if (ringEl) {
            const totalMs = Math.max(1000, Number(state.intermission.totalSec || 15) * 1000);
            const elapsedRatio = Math.max(0, Math.min(1, 1 - remainingMs / totalMs));
            ringEl.setAttribute('stroke-dashoffset', (326.7 * elapsedRatio).toFixed(1));
          }
        }
      }
    }

    if (stageCdgPlayer) stageCdgPlayer.renderToTime(position);
    if (state.mode === 'host' && isPlaying && Date.now() - state.playback.lastSyncAt >= 1000) {
      state.playback.lastSyncAt = Date.now();
      sendPlaybackUpdate(true, position);
    }
  }

  function startStageClockLoop() {
    if (stageClockRaf) return;
    const tick = () => {
      updateStageClock();
      stageClockRaf = window.requestAnimationFrame(tick);
    };
    stageClockRaf = window.requestAnimationFrame(tick);
  }

  function formatPlaybackTime(seconds) {
    const wholeSeconds = Math.floor(seconds);
    return `${Math.floor(wholeSeconds / 60)}:${String(wholeSeconds % 60).padStart(2, '0')}`;
  }

  document.querySelectorAll('[data-mode]').forEach((button) => button.addEventListener('click', () => {
    const mode = button.dataset.mode;
    window.location.href = `/sing.html?mode=${mode}${mode === 'guest' && state.code ? `&room=${encodeURIComponent(state.code)}` : ''}`;
  }));

  document.addEventListener('keydown', (event) => {
    if (state.mode !== 'host') return;
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable) return;
    if (event.key === 'f' || event.key === 'F') {
      event.preventDefault();
      concertToggleBtn?.click();
    } else if (event.key === 'ArrowDown' && state.room?.nowPlaying) {
      event.preventDefault();
      triggerQueuePeek();
    } else if (event.key === 'm' || event.key === 'M') {
      event.preventDefault();
      screen.querySelector('[data-action="toggle-mute-all"]')?.click();
    } else if ((event.key === 't' || event.key === 'T') && isEncoreActiveOnStage() && state.room?.settings?.encore?.tapMode) {
      event.preventDefault();
      triggerEncoreTap();
    } else if (event.code === 'Space' && state.room?.nowPlaying) {
      event.preventDefault();
      screen.querySelector('[data-action="toggle-stage"]')?.click();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state.phoneMic.active) stopPhoneMic();
  });
  window.addEventListener('pagehide', () => stopPhoneMic());
  window.addEventListener('pagehide', () => stopHostSoundcheck(true));
  startStageClockLoop();
  window.setInterval(() => {
    if (document.visibilityState === 'hidden') updateStageClock();
  }, 500);
  loadServerCapabilities();
  if (state.mode === 'host') {
    fetch('/api/health').then((response) => response.json()).then(({ lanIp, guestOrigin }) => {
      guestLinkConfig = { lanIp, guestOrigin };
      updateGuestJoinLink();
    }).catch(() => {});
  }
  render();
  connect();
})();

/**
 * karaoke-mvp v10.0 Gold Edition — TV Host Stage Controller
 */
(function () {
  'use strict';

  const audio = new window.KaraokeAudioEngine();
  let ws = null;
  let roomState = null;
  let giftState = { enabled: false, revealed: false, honoreeName: '', honoreeAvatar: '🎁', welcome: '', dedication: '', countdownSec: 0, countdownEndsAt: 0, secretQueue: [] };
  let catalog = [];
  let localLibrary = [];
  let guestLinkConfig = {};
  let loadedBackingFile = null;
  let activeLocalLibraryId = null;

  // Playback state
  let playing = false;
  let elapsedSec = 0;
  let lastTickTs = 0;
  let lagOffsetMs = 0;
  let audioOutputProfile = localStorage.getItem('karaoke_audio_output_profile') || 'direct';
  let outputPreflightTested = false;
  let giftPreviewed = false;
  const savedAudioDevices = {
    mic1: localStorage.getItem('karaoke_mic1_device') || '',
    mic2: localStorage.getItem('karaoke_mic2_device') || '',
    output: localStorage.getItem('karaoke_output_device') || ''
  };
  let micMonitorEnabled = localStorage.getItem('karaoke_mic_monitor_enabled') === 'true';
  let practiceLoopActive = false;
  let practiceLoopStart = 0;
  let lastSongQueueId = null;
  let lastActiveLineIdx = -2;
  let cdgPlayer = null;
  let cdgLoaded = false;
  let autoDjEnabled = localStorage.getItem('karaoke_auto_dj_enabled') === 'true';
  const advancedControlsKey = 'sundayroom.host.advanced-controls';
  let advancedControlsEnabled = localStorage.getItem(advancedControlsKey) === 'true';
  let sessionToken = localStorage.getItem('sundayroom.sing.host.token') || '';
  let reconnectEnabled = true;
  let encoreSettings = window.SundayRoomEncore?.load() || { enabled: false, difficulty: 'Normal', tapMode: false };
  let encoreSession = { score: 0, streak: 0, maxStreak: 0, samples: 0, hits: 0, lastPoints: 0, multiplier: 1, difficulty: encoreSettings.difficulty };
  let lastEncoreSampleAt = 0;
  const encoreSessionKey = 'sundayroom.encore.active-session';
  function restoreEncoreSession() {
    try {
      const saved = JSON.parse(localStorage.getItem(encoreSessionKey) || 'null');
      if (saved && saved.difficulty === encoreSettings.difficulty) encoreSession = { ...encoreSession, ...saved };
    } catch { }
  }
  function persistEncoreSession() {
    if (encoreSettings.enabled) localStorage.setItem(encoreSessionKey, JSON.stringify(encoreSession));
  }
  restoreEncoreSession();

  // Pitch metrics per song
  let pitchSamplesTotal = 0;
  let pitchSamplesHit = 0;
  let pitchBins = new Array(8).fill(0);
  let pitchBinCounts = new Array(8).fill(0);

  // AR Camera
  let arStream = null;

  // Confetti particles
  let confettiParticles = [];
  let confettiRunning = false;

  // Ghost recording toggle
  let isGhostRecording = false;
  let isHighlightRecording = false;
  let pendingLrcImport = null;
  let lyricChallengeSummary = '';
  let triviaSummary = '';

  // DOM refs
  const els = {
    shell: document.getElementById('host-shell'),
    roomCode: document.getElementById('stage-room-code'),
    qrCodeText: document.getElementById('qr-room-code'),
    qrCanvas: document.getElementById('room-qr-canvas'),
    qrUrl: document.getElementById('qr-join-url'),
    guestCount: document.getElementById('stage-guest-count'),
    wsStatus: document.getElementById('stage-ws-status'),
    vibeSelect: document.getElementById('vibe-select'),
    crowdToggle: document.getElementById('btn-toggle-crowd'),
    recapLink: document.getElementById('btn-open-recap'),
    keepsakeLink: document.getElementById('btn-end-keepsake'),
    guestTabLink: document.getElementById('btn-open-guest-tab'),
    lyricStage: document.getElementById('lyric-stage'),
    arVideo: document.getElementById('ar-video'),
    confettiCanvas: document.getElementById('confetti-canvas'),
    crowdBanner: document.getElementById('crowd-banner'),
    modeBadge: document.getElementById('stage-mode-badge'),
    acappellaBadge: document.getElementById('stage-acappella-badge'),
    hotPotatoBadge: document.getElementById('stage-hotpotato-badge'),
    highNoteBadge: document.getElementById('stage-highnote-badge'),
    songTitle: document.getElementById('stage-song-title'),
    songMeta: document.getElementById('stage-song-meta'),
    timer: document.getElementById('stage-timer'),
    dedication: document.getElementById('dedication-banner'),
    chairsRow: document.getElementById('chairs-row'),
    lyricPart: document.getElementById('lyric-part-tag'),
    lyricActive: document.getElementById('lyric-active'),
    lyricPhonetic: document.getElementById('lyric-phonetic'),
    lyricTranslation: document.getElementById('lyric-translation'),
    lyricNext: document.getElementById('lyric-next'),
    pitchReadout: document.getElementById('pitch-readout'),
    pitchTarget: document.getElementById('pitch-target-readout'),
    pitchAcc: document.getElementById('pitch-acc-readout'),
    pitchTargetZone: document.getElementById('pitch-target-zone'),
    pitchDot: document.getElementById('pitch-singer-dot'),
    hypeValue: document.getElementById('hype-value'),
    hypeFill: document.getElementById('hype-fill'),
    choirValue: document.getElementById('choir-value'),
    choirFill: document.getElementById('choir-fill'),
    playPauseBtn: document.getElementById('btn-play-pause'),
    micBtn: document.getElementById('btn-mic-toggle'),
    catalogSelect: document.getElementById('host-catalog-select'),
    giftSongSelect: document.getElementById('gift-song-select'),
    giftQueueCount: document.getElementById('gift-queue-count'),
    giftSecretQueue: document.getElementById('gift-secret-queue'),
    queueList: document.getElementById('queue-list'),
    queueCount: document.getElementById('queue-count-label'),
    pendingSection: document.getElementById('pending-section'),
    pendingList: document.getElementById('pending-list'),
    madlibsList: document.getElementById('host-madlibs-list'),
    battleTeamA: document.getElementById('battle-team-a'),
    battleTeamB: document.getElementById('battle-team-b'),
    bracketList: document.getElementById('host-bracket-list'),
    crossroomList: document.getElementById('host-crossroom-list'),
    wrapupModal: document.getElementById('wrapup-modal')
  };
  const highlightCanvas = document.createElement('canvas');
  highlightCanvas.width = 1280;
  highlightCanvas.height = 720;

  function toast(msg) {
    const stack = document.getElementById('toast-stack');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  function reportPlaybackUnavailable(label = 'local media') {
    playing = false;
    audio.stopBeat();
    audio.pauseBacking();
    const stageVideoEl = document.getElementById('stage-video');
    if (stageVideoEl) stageVideoEl.pause();
    if (els.playPauseBtn) els.playPauseBtn.textContent = 'Play (Space)';
    publishPlaybackState(false, elapsedSec);
    toast(`Playback unavailable: this ${label} could not be played by the browser.`);
  }

  function bindMediaError(mediaEl, label) {
    if (!mediaEl || mediaEl.dataset.sundayroomErrorBound === 'true') return;
    mediaEl.dataset.sundayroomErrorBound = 'true';
    mediaEl.addEventListener('error', () => reportPlaybackUnavailable(label));
  }

  function requireRecordingConsent() {
    const consent = document.getElementById('recording-consent');
    if (consent?.checked) return true;
    toast('Confirm room recording consent before starting a local recording.');
    consent?.focus();
    return false;
  }

  function updateHighlightRecordingStatus(message = '') {
    const status = document.getElementById('highlight-recording-status');
    const button = document.getElementById('btn-highlight-clip');
    const exportButton = document.getElementById('btn-highlight-export');
    const deleteButton = document.getElementById('btn-highlight-delete');
    if (!status || !button || typeof audio.getHighlightRecordingCapabilities !== 'function') return;
    const hasClip = typeof audio.hasHighlightClip === 'function' && audio.hasHighlightClip();
    if (exportButton) exportButton.disabled = !hasClip;
    if (deleteButton) deleteButton.disabled = !hasClip;
    const capabilities = audio.getHighlightRecordingCapabilities(highlightCanvas);
    if (!capabilities.staticSupported) {
      status.textContent = message || `Highlight recorder unavailable: ${capabilities.reason}${hasClip ? ' A local clip is stored; export or delete it.' : ' No local clip is stored.'}`;
      button.disabled = true;
      button.title = capabilities.reason;
      return;
    }
    button.disabled = false;
    button.title = 'Records the composed stage, lyrics, camera backdrop, and mixed audio locally';
    if (message) {
      status.textContent = message;
    } else if (hasClip) {
      status.textContent = `Highlight recorder ready · ${capabilities.mimeType} · one local clip stored in this browser tab.`;
    } else {
      status.textContent = capabilities.audioMixReady
        ? `Highlight recorder ready · ${capabilities.mimeType} · No local clip is stored.`
        : 'Highlight recorder ready · local audio initializes when recording starts. No local clip is stored.';
    }
  }

  function updateGhostRecordingStatus(message = '') {
    const status = document.getElementById('ghost-recording-status');
    const exportButton = document.getElementById('btn-ghost-export');
    const deleteButton = document.getElementById('btn-ghost-delete');
    const hasTake = typeof audio.hasGhostLayer === 'function' && audio.hasGhostLayer();
    if (exportButton) exportButton.disabled = !hasTake;
    if (deleteButton) deleteButton.disabled = !hasTake;
    if (status) status.textContent = message || (hasTake
      ? 'Ghost Duet take is stored only in this browser tab. Export it or delete it; it is never uploaded automatically.'
      : 'No Ghost Duet take is stored in this browser tab.');
  }

  function renderGiftQueue() {
    if (!els.giftSongSelect) return;
    if (els.giftSongSelect.options.length === 0 && catalog.length > 0) {
      catalog.forEach((song) => {
        const option = document.createElement('option');
        option.value = song.id;
        option.textContent = `${song.title} — ${song.artist}`;
        els.giftSongSelect.appendChild(option);
      });
    }
    const planned = Array.isArray(giftState.secretQueue) ? giftState.secretQueue : [];
    if (els.giftQueueCount) els.giftQueueCount.textContent = `${planned.length} planned`;
    if (els.giftSecretQueue) {
      els.giftSecretQueue.innerHTML = planned.length
        ? planned.map((song, index) => `<div>${index + 1}. <strong>${escapeHtml(song.title)}</strong> <span class="text-muted">— ${escapeHtml(song.artist || 'Unknown artist')}${song.mode === 'duet' ? ` · Duet${song.partnerName ? ` with ${escapeHtml(song.partnerName)}` : ''}` : ''}${song.dedication ? ` · “${escapeHtml(song.dedication)}”` : ''}</span></div>`).join('')
        : 'No songs planned yet.';
    }
  }

  let bannerTimer = null;
  function showCrowdBanner(text) {
    els.crowdBanner.textContent = text;
    els.crowdBanner.classList.remove('hidden');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => els.crowdBanner.classList.add('hidden'), 3200);
  }

  function sendWs(payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function publishPlaybackState(isPlaying = playing, position = elapsedSec) {
    if (!roomState?.nowPlaying) return;
    const video = document.getElementById('stage-video');
    const mediaEl = video && !video.classList.contains('hidden')
      ? video
      : (audio.instrumentalStemEl || audio.backingAudioEl);
    const mediaDuration = Number(mediaEl?.duration);
    const durationSec = Number.isFinite(mediaDuration) && mediaDuration > 0 && mediaDuration <= 86400
      ? mediaDuration
      : Number(roomState.nowPlaying.durationSec || 0);
    const payload = {
      type: 'PLAYBACK_UPDATE',
      isPlaying: Boolean(isPlaying),
      positionSec: Math.max(0, Number(position) || 0),
      durationSec
    };
    if (Number.isInteger(roomState.playback?.revision)) payload.revision = roomState.playback.revision;
    sendWs(payload);
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function applyMadLibs(text) {
    if (!roomState || !roomState.madLibs || roomState.madLibs.length === 0) {
      return escapeHtml(text);
    }
    let html = escapeHtml(text);
    for (const pair of roomState.madLibs) {
      if (!pair.target || !pair.replacement) continue;
      const escapedTarget = pair.target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`\\b${escapedTarget}\\b`, 'gi');
      html = html.replace(regex, `<span class="madlib-swap">${escapeHtml(pair.replacement)}</span>`);
    }
    return html;
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function durationSourceLabel(track) {
    if (track?.durationSource === 'container') return 'Duration detected from file';
    if (track?.durationSource === 'lyrics-estimate') return 'Duration estimated from timed lyrics';
    if (track?.isLocalMedia) return 'Duration estimated until playback metadata loads';
    return '';
  }

  function renderLyricChallenge(challenge) {
    const select = document.getElementById('lyric-challenge-song');
    const status = document.getElementById('lyric-challenge-status');
    const results = document.getElementById('lyric-challenge-results');
    if (select && select.options.length === 0 && catalog.length > 0) {
      catalog.forEach((song) => {
        const option = document.createElement('option');
        option.value = song.id;
        option.textContent = `${song.title} — ${song.artist}`;
        select.appendChild(option);
      });
    }
    if (!status || !results) return;
    if (!challenge) {
      status.textContent = lyricChallengeSummary ? 'Last round' : 'Off';
      results.textContent = lyricChallengeSummary;
      return;
    }
    lyricChallengeSummary = '';
    const remaining = Math.max(0, Math.ceil((Number(challenge.endsAt || 0) - Date.now()) / 1000));
    status.textContent = remaining > 0 ? `Live · ${challenge.answeredCount || 0} answered` : 'Expired';
    results.textContent = `${challenge.sourceTitle || 'Current song'} · ${remaining > 0 ? `${remaining}s remaining` : 'waiting for host to end the round'}`;
  }

  function renderTrivia(challenge) {
    const status = document.getElementById('trivia-status');
    const results = document.getElementById('trivia-results');
    if (!status || !results) return;
    if (!challenge) {
      status.textContent = triviaSummary ? 'Last round' : 'Off';
      results.textContent = triviaSummary;
      return;
    }
    triviaSummary = '';
    const remaining = Math.max(0, Math.ceil((Number(challenge.endsAt || 0) - Date.now()) / 1000));
    status.textContent = remaining > 0 ? `Live · ${challenge.answeredCount || 0} answered` : 'Expired';
    results.textContent = remaining > 0 ? `${remaining}s remaining · waiting for guests` : 'waiting for host to end the round';
  }

  function setAdvancedControls(enabled) {
    advancedControlsEnabled = Boolean(enabled);
    const controls = [
      ...document.querySelectorAll('[data-advanced-control]'),
      document.getElementById('btn-highlight-clip'),
      document.getElementById('recording-consent')?.closest('label'),
      document.getElementById('btn-separate-stems'),
      document.getElementById('btn-cancel-stems'),
      document.getElementById('stem-status-label')
    ].filter(Boolean);
    controls.forEach((control) => control.classList.toggle('hidden', !advancedControlsEnabled));
    const toggle = document.getElementById('btn-toggle-advanced');
    if (toggle) {
      toggle.textContent = advancedControlsEnabled ? 'Advanced: On' : 'Advanced: Off';
      toggle.setAttribute('aria-pressed', String(advancedControlsEnabled));
      toggle.classList.toggle('active-toggle', advancedControlsEnabled);
    }
    if (!advancedControlsEnabled && document.querySelector('.deck-tab.active')?.dataset.tab === 'battle') {
      document.querySelector('.deck-tab[data-tab="queue"]')?.click();
    }
  }

  let serverHttpsPort = 3443;

  function updateQr(code) {
    const joinUrl = window.SundayRoomGuestLink(code, guestLinkConfig);
    els.roomCode.textContent = code;
    els.qrCodeText.textContent = code;
    els.qrUrl.textContent = joinUrl;
    els.recapLink.href = `/recap.html?room=${encodeURIComponent(code)}`;
    if (els.keepsakeLink) els.keepsakeLink.href = `/recap.html?room=${encodeURIComponent(code)}`;
    els.guestTabLink.href = joinUrl;
    window.KaraokeQR.renderQRCode(els.qrCanvas, joinUrl, { pixelSize: 112 });
  }

  document.getElementById('btn-copy-join-url')?.addEventListener('click', () => {
    const url = els.qrUrl.textContent;
    if (!url || url.startsWith('Loading')) return;
    navigator.clipboard?.writeText(url).then(() => toast('Guest join link copied!')).catch(() => toast(url));
  });

  function updateSecureContextBanner() {
    const banner = document.getElementById('secure-context-banner');
    const httpsBtn = document.getElementById('btn-switch-https');
    if (!banner) return;
    if (!window.isSecureContext) {
      banner.classList.remove('hidden');
      if (httpsBtn) {
        const p = serverHttpsPort || 3443;
        httpsBtn.href = `https://${window.location.hostname}:${p}/host.html${window.location.search}`;
        httpsBtn.textContent = `Switch to HTTPS (:${p})`;
      }
    } else {
      banner.classList.add('hidden');
    }
  }
  document.getElementById('btn-dismiss-secure')?.addEventListener('click', () => {
    document.getElementById('secure-context-banner')?.classList.add('hidden');
  });
  updateSecureContextBanner();

  function resetSongMetrics() {
    elapsedSec = 0;
    pitchSamplesTotal = 0;
    pitchSamplesHit = 0;
    pitchBins = new Array(8).fill(0);
    pitchBinCounts = new Array(8).fill(0);
    encoreSession = { score: 0, streak: 0, maxStreak: 0, samples: 0, hits: 0, lastPoints: 0, multiplier: 1, difficulty: encoreSettings.difficulty };
    lastEncoreSampleAt = 0;
    localStorage.removeItem(encoreSessionKey);
    practiceLoopActive = false;
    document.getElementById('btn-practice-loop').classList.remove('active-toggle');
  }

  function renderRoomState() {
    if (!roomState) return;
    if (roomState.settings?.encore && window.SundayRoomEncore) {
      encoreSettings = window.SundayRoomEncore.save({
        ...encoreSettings,
        enabled: roomState.settings.encore.enabled === true,
        difficulty: roomState.settings.encore.difficulty || 'Normal',
        tapMode: roomState.settings.encore.tapMode === true
      });
      renderEncoreControls();
    }
    document.documentElement.setAttribute('data-vibe', roomState.vibe || 'gold');
    els.vibeSelect.value = roomState.vibe || 'gold';
    updateQr(roomState.code);
    updatePreflightChecklist();

    const onlineGuests = Object.values(roomState.guests || {}).filter((g) => g.online !== false).length;
    els.guestCount.textContent = `${onlineGuests} Guest${onlineGuests === 1 ? '' : 's'}`;

    // Mini Night Scoreboard (Top 3 performers from room history)
    const miniBoard = document.getElementById('mini-scoreboard');
    if (miniBoard) {
      const top = [...(roomState.history || [])].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 3);
      if (top.length > 0) {
        miniBoard.innerHTML = top.map((h, i) =>
          `<span class="badge ${i === 0 ? 'badge-gold' : ''}">#${i + 1} ${escapeHtml(h.singerAvatar || '🎤')} ${escapeHtml(h.singerName)} · ${h.score}</span>`
        ).join('');
      } else {
        miniBoard.innerHTML = '';
      }
    }

    // Hype & Choir meters
    const hype = Math.round(roomState.hype || 0);
    const choir = Math.round(roomState.choirSwell || 0);
    els.hypeValue.textContent = `${hype}%`;
    els.hypeFill.style.width = `${hype}%`;
    els.choirValue.textContent = `${choir}%`;
    els.choirFill.style.width = `${choir}%`;

    // Smart Light Sync ambient glow
    const glowIntensity = (0.15 + (hype / 100) * 0.4).toFixed(2);
    els.lyricStage.style.boxShadow = `0 20px 55px rgba(0, 0, 0, 0.55), 0 0 ${24 + Math.round(hype * 0.5)}px rgba(245, 184, 65, ${glowIntensity})`;

    const stageVideoEl = document.getElementById('stage-video');
    const cdgCanvasEl = document.getElementById('cdg-canvas');

    // Now Playing changes
    const np = roomState.nowPlaying;
    if (np && np.queueId !== lastSongQueueId) {
      lastSongQueueId = np.queueId;
      lastActiveLineIdx = -2;
      elapsedSec = Math.max(0, Number(roomState.playback?.positionSec || 0));
      playing = roomState.playback?.isPlaying === true;
      resetSongMetrics();
      audio.stopIntermission();
      audio.crossfadeMusic();

      if (cdgCanvasEl) cdgCanvasEl.classList.add('hidden');
      cdgLoaded = false;

      if (np.mediaUrl && np.mediaType === 'video' && stageVideoEl) {
        audio.stopBeat();
        audio.pauseBacking();
        bindMediaError(stageVideoEl, 'local video');
        stageVideoEl.src = np.mediaUrl;
        stageVideoEl.currentTime = 0;
        stageVideoEl.classList.remove('hidden');
        activeLocalLibraryId = null;
        if (playing) stageVideoEl.play().catch(() => {});
      } else {
        if (stageVideoEl) {
          stageVideoEl.pause();
          stageVideoEl.removeAttribute('src');
          stageVideoEl.classList.add('hidden');
        }
        if (np.mediaUrl && np.mediaType === 'audio') {
          const backingAudio = audio.loadMediaUrl(np.mediaUrl);
          bindMediaError(backingAudio, 'local audio');
          activeLocalLibraryId = np.id;
          loadedBackingFile = null;
          stemBtn.disabled = false;
          stemStatus.textContent = 'Library track ready';
          if (audio.beatEnabled) {
            audio.beatEnabled = false;
            document.getElementById('btn-beat-toggle').classList.remove('active-toggle');
            document.getElementById('btn-beat-toggle').textContent = 'Test Beat: OFF';
          }
          if (np.hasCdg && np.cdgUrl && cdgCanvasEl && window.CdgPlayer) {
            if (!cdgPlayer) cdgPlayer = new window.CdgPlayer(cdgCanvasEl);
            fetch(np.cdgUrl).then((r) => r.arrayBuffer()).then((buf) => {
              cdgPlayer.load(buf);
              cdgLoaded = true;
              cdgCanvasEl.classList.remove('hidden');
              cdgPlayer.renderToTime(0);
            }).catch(() => {});
          }
          if (playing) audio.playBacking();
        } else {
          activeLocalLibraryId = null;
          if (playing) {
            try {
              audio.startBeat(np.bpm || 115);
            } catch (error) {
              playing = false;
              els.playPauseBtn.textContent = 'Play (Space)';
              toast(`Playback unavailable: ${error.message}`);
            }
          }
        }
      }
    } else if (!np) {
      lastSongQueueId = null;
      lastActiveLineIdx = -2;
      activeLocalLibraryId = null;
      cdgLoaded = false;
      playing = false;
      audio.stopBeat();
      audio.pauseBacking();
      if (autoDjEnabled) {
        try {
          audio.startIntermission();
        } catch (error) {
          autoDjEnabled = false;
          localStorage.setItem('karaoke_auto_dj_enabled', 'false');
          setToggleBtn('btn-autodj-toggle', false, 'Auto-DJ Lounge');
          toast(`Auto-DJ unavailable: ${error.message}`);
        }
      }
      if (stageVideoEl) {
        stageVideoEl.pause();
        stageVideoEl.classList.add('hidden');
      }
      if (cdgCanvasEl) cdgCanvasEl.classList.add('hidden');
      els.playPauseBtn.textContent = 'Play (Space)';
      const prog = document.getElementById('song-progress-fill');
      if (prog) prog.style.width = '0%';
    }

    if (np) {
      els.modeBadge.textContent = np.mystery
        ? 'MYSTERY ROULETTE'
        : np.hasCdg
          ? 'CD+G KARAOKE'
          : np.isLocalMedia
            ? `LOCAL ${(np.mediaType || 'audio').toUpperCase()}`
            : `${(np.mode || 'single').toUpperCase()} MODE`;
      els.songTitle.textContent = `${np.title} — ${np.artist}`;
      const singerLine = np.partnerName
        ? `Singers: ${np.singerAvatar || '🎤'} ${np.singerName} (A) & ${np.partnerName} (B)`
        : `Singer: ${np.singerAvatar || '🎤'} ${np.singerName}`;
      const durationNote = durationSourceLabel(np);
      els.songMeta.textContent = `${singerLine} · ${np.bpm || 115} BPM · ${np.genre || 'Karaoke'}${durationNote ? ` · ${durationNote}` : ''}`;
      if (np.dedication) {
        els.dedication.textContent = `Dedication: "${np.dedication}"`;
        els.dedication.classList.remove('hidden');
      } else if (roomState.dedications && roomState.dedications[0]) {
        const d = roomState.dedications[0];
        els.dedication.textContent = `Shout-out from ${d.from}: "${d.text}"`;
        els.dedication.classList.remove('hidden');
      } else {
        els.dedication.classList.add('hidden');
      }
    } else {
      els.modeBadge.textContent = autoDjEnabled ? 'AUTO-DJ INTERMISSION' : 'WAITING FOR SONG';
      els.songTitle.textContent = autoDjEnabled ? 'Intermission Lounge · Scan QR to Queue!' : 'Queue a Song to Start the Show';
      els.songMeta.textContent = 'Scan the QR code on the right or add a track from the studio deck.';
      els.lyricActive.textContent = 'Scan the QR code on your phone to join the stage!';
      els.lyricNext.textContent = '20 built-in songs · Local MP3/MP4/CD+G · Pitch Guide · Party Sabotage';
      els.lyricPhonetic.classList.add('hidden');
      els.lyricTranslation.classList.add('hidden');
    }

    // Blind audition chairs
    if (roomState.settings.blindAudition) {
      els.chairsRow.classList.remove('hidden');
      const turned = roomState.chairsTurned || [];
      els.chairsRow.querySelectorAll('.judge-chair').forEach((el, idx) => {
        if (turned[idx]) {
          el.classList.add('turned');
          el.textContent = `TURNED: ${turned[idx]}`;
        } else {
          el.classList.remove('turned');
          el.textContent = `Chair ${idx + 1} · Listening`;
        }
      });
    } else {
      els.chairsRow.classList.add('hidden');
    }

    // Hot Potato badge
    if (roomState.settings.hotPotato && roomState.hotPotatoHolder) {
      els.hotPotatoBadge.classList.remove('hidden');
      els.hotPotatoBadge.textContent = `MIC HOLDER: ${roomState.hotPotatoHolder.name}`;
    } else {
      els.hotPotatoBadge.classList.add('hidden');
    }

    // Mode toggle button states
    setToggleBtn('btn-toggle-approval', roomState.settings.approvalRequired, 'Queue Approval');
    setToggleBtn('btn-toggle-blind', roomState.settings.blindAudition, 'Blind Audition');
    setToggleBtn('btn-toggle-hotpotato', roomState.settings.hotPotato, 'Hot Potato');
    setToggleBtn('btn-toggle-acappella', roomState.settings.acappella, 'A Cappella Drop');
    setToggleBtn('btn-toggle-bilingual', roomState.settings.bilingual, 'Bilingual Lyrics');
    setToggleBtn('btn-toggle-sip', roomState.settings.sipCue, 'Party Sip Cues');
    if (els.crowdToggle) els.crowdToggle.textContent = `Crowd: ${roomState.settings.crowdEventsEnabled === false ? 'Off' : 'On'}`;
    const cozyMode = roomState.settings.cozyMode === true;
    const mcButton = document.getElementById('btn-toggle-mc');
    if (mcButton) {
      mcButton.disabled = cozyMode;
      mcButton.textContent = cozyMode ? 'MC: TOAST (Cozy)' : `MC: ${roomState.settings.mcStyle.toUpperCase()}`;
      mcButton.title = cozyMode ? 'Roast and competitive MC styles are disabled in Cozy mode.' : '';
    }
    document.querySelectorAll('[data-cozy-competitive]').forEach((control) => {
      if (control.id === 'btn-toggle-mc') return;
      control.disabled = cozyMode;
      control.title = cozyMode ? 'Competitive and disruptive controls are disabled in Cozy mode.' : '';
      control.setAttribute('aria-disabled', String(cozyMode));
    });
    const battleTab = document.querySelector('.deck-tab[data-tab="battle"]');
    if (battleTab && cozyMode && battleTab.classList.contains('active')) {
      document.querySelector('.deck-tab[data-tab="queue"]')?.click();
    }
    const cozyButton = document.getElementById('btn-toggle-cozy');
    const cozyBadge = document.getElementById('cozy-mode-badge');
    if (cozyButton) {
      cozyButton.classList.toggle('active-toggle', roomState.settings.cozyMode === true);
      cozyButton.textContent = roomState.settings.cozyMode ? 'Christmas Cozy: ON' : 'Christmas Cozy: Off';
    }
    cozyBadge?.classList.toggle('hidden', roomState.settings.cozyMode !== true);
    const autoDjButton = document.getElementById('btn-autodj-toggle');
    if (autoDjButton) {
      autoDjButton.classList.toggle('active-toggle', autoDjEnabled);
      autoDjButton.textContent = autoDjEnabled ? 'Auto-DJ: ON' : 'Auto-DJ Lounge';
    }

    // Populate catalog dropdown once
    if (els.catalogSelect.options.length === 0 && catalog.length > 0) {
      catalog.forEach((song) => {
        const opt = document.createElement('option');
        opt.value = song.id;
        opt.textContent = `${song.title} — ${song.artist}`;
        els.catalogSelect.appendChild(opt);
      });
    }
    renderGiftQueue();
    renderLyricChallenge(roomState.lyricChallenge);
    renderTrivia(roomState.triviaChallenge);

    // Pending approvals
    if (roomState.pendingQueue && roomState.pendingQueue.length > 0) {
      els.pendingSection.classList.remove('hidden');
      els.pendingList.innerHTML = roomState.pendingQueue.map((item) => `
        <div class="queue-item">
          <div>
            <strong>${escapeHtml(item.title)}</strong>
            <div class="text-xs text-muted">${escapeHtml(item.singerName)}</div>
          </div>
          <div class="flex gap-xs">
            <button class="btn btn-sm btn-teal" data-approve="${item.queueId}">OK</button>
            <button class="btn btn-sm btn-coral" data-reject="${item.queueId}">No</button>
          </div>
        </div>
      `).join('');
    } else {
      els.pendingSection.classList.add('hidden');
    }

    // Main queue
    els.queueCount.textContent = `${roomState.queue.length} waiting`;
    if (roomState.queue.length === 0) {
      els.queueList.innerHTML = '<div class="text-xs text-dim mt-sm">Queue is empty. Add songs or let guests scan the QR code!</div>';
    } else {
      els.queueList.innerHTML = roomState.queue.map((item, i) => `
        <div class="queue-item">
          <div style="min-width:0;">
            <div><span class="mono text-xs" style="color:var(--gold);">#${i + 1}</span> <strong>${item.mystery ? '??? Mystery Track' : escapeHtml(item.title)}</strong></div>
            <div class="text-xs text-muted">${escapeHtml(item.singerAvatar || '🎤')} ${escapeHtml(item.singerName)}${item.partnerName ? ` &amp; ${escapeHtml(item.partnerName)}` : ''} · ${(item.mode || 'single').toUpperCase()}</div>
          </div>
          <button class="btn btn-sm btn-ghost" data-remove="${item.queueId}" title="Remove">&times;</button>
        </div>
      `).join('');
    }

    // Mad Libs list
    if (roomState.madLibs && roomState.madLibs.length > 0) {
      els.madlibsList.innerHTML = roomState.madLibs.map((m) =>
        `<span class="badge badge-gold" style="margin:2px;">${escapeHtml(m.target)} &rarr; ${escapeHtml(m.replacement)}</span>`
      ).join('');
    } else {
      els.madlibsList.textContent = 'None active yet. Guests can submit swaps from their phones.';
    }

    // Battle votes & 4-player bracket
    els.battleTeamA.textContent = roomState.battleVotes?.teamA || 0;
    els.battleTeamB.textContent = roomState.battleVotes?.teamB || 0;
    const contenders = roomState.bracket?.contenders || [];
    if (contenders.length > 0) {
      els.bracketList.innerHTML = contenders.map((c, idx) => `
        <div class="queue-item">
          <span><strong>#${idx + 1} ${escapeHtml(c.singerName)}</strong> <span class="text-dim">(${escapeHtml(c.song)})</span></span>
          <span class="mono badge badge-gold">${c.score} pts</span>
        </div>
      `).join('');
    } else {
      els.bracketList.textContent = 'Complete performances to seed the 4-player bracket.';
    }
  }

  const PREFLIGHT_LABELS = Object.freeze({
    media: 'Authorized local track ready',
    mic: 'Microphone selected and tested',
    output: 'Speaker / HDMI output tested',
    qr: 'Guest QR room link visible',
    gift: 'Gift Mode saved and previewed privately'
  });

  function getPreflightChecks() {
    return {
      media: localLibrary.length > 0,
      mic: audio.micActive === true,
      output: outputPreflightTested === true,
      qr: Boolean(roomState?.code),
      gift: giftState.enabled === true && giftState.revealed === false && giftPreviewed
    };
  }

  function updatePreflightChecklist() {
    const checks = getPreflightChecks();
    let complete = 0;
    Object.entries(checks).forEach(([key, passed]) => {
      const item = document.querySelector(`[data-preflight="${key}"]`);
      if (!item) return;
      item.textContent = `${passed ? '✓' : '○'} ${PREFLIGHT_LABELS[key]}`;
      item.style.color = passed ? 'var(--teal)' : '';
      if (passed) complete += 1;
    });
    const status = document.getElementById('preflight-status');
    if (status) {
      status.textContent = `${complete}/${Object.keys(checks).length} ready`;
      status.className = complete === Object.keys(checks).length ? 'badge badge-teal' : 'badge';
    }
  }

  function setToggleBtn(id, active, label) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.toggle('active-toggle', !!active);
    if (label) el.textContent = `${label}${active ? ' ✓' : ''}`;
  }

  function updateMicMonitorButton() {
    const button = document.getElementById('btn-mic-monitor');
    if (!button) return;
    const forcedOff = audioOutputProfile === 'network';
    button.textContent = forcedOff ? 'Mic monitor: OFF (network safe)' : `Mic monitor: ${micMonitorEnabled ? 'ON' : 'OFF'}`;
    button.classList.toggle('active-toggle', !forcedOff && micMonitorEnabled);
  }

  function applyAudioOutputProfile(showToastMessage = false) {
    const select = document.getElementById('audio-output-profile');
    const note = document.getElementById('audio-output-profile-note');
    if (select) select.value = audioOutputProfile;
    const networkPath = audioOutputProfile === 'network';
    if (note) {
      note.textContent = networkPath
        ? 'Network speaker path. Mic monitoring is muted to avoid a delayed echo; use the phone pitch meter or a local headset for live feedback.'
        : 'Low-latency path. Keep the mic monitor on only when you can hear yourself locally without echo.';
    }
    if (audio.micActive) audio.setMicMuted(networkPath || !micMonitorEnabled);
    updateMicMonitorButton();
    if (showToastMessage) toast(networkPath ? 'Sonos/network path selected — mic monitor muted.' : 'Direct/wired path selected.');
  }

  function loadAudioTimingSettings() {
    const savedOffset = Number(localStorage.getItem('karaoke_lyric_offset_ms'));
    if (Number.isFinite(savedOffset)) lagOffsetMs = Math.max(-1500, Math.min(1500, Math.round(savedOffset / 50) * 50));
    const slider = document.getElementById('lag-offset-slider');
    const label = document.getElementById('lag-offset-label');
    if (slider) slider.value = lagOffsetMs;
    if (label) label.textContent = `${lagOffsetMs >= 0 ? '+' : ''}${lagOffsetMs}ms`;
    applyAudioOutputProfile();
  }

  // Lyric & Pitch Animation Loop
  function tickStage(ts) {
    if (!lastTickTs) lastTickTs = ts;
    const dtSec = Math.min(0.15, (ts - lastTickTs) / 1000);
    lastTickTs = ts;

    const np = roomState && roomState.nowPlaying;
    if (np) {
      const stageVideoEl = document.getElementById('stage-video');
      const mediaEl = (stageVideoEl && !stageVideoEl.classList.contains('hidden'))
        ? stageVideoEl
        : (audio.instrumentalStemEl || audio.backingAudioEl);
      const duration = (mediaEl && Number.isFinite(mediaEl.duration) && mediaEl.duration > 5)
        ? mediaEl.duration
        : (np.durationSec || 60);

      if (playing) {
        if (mediaEl && !mediaEl.paused && Number.isFinite(mediaEl.currentTime)) {
          elapsedSec = mediaEl.currentTime;
        } else {
          elapsedSec += dtSec * audio.tempo * audio.sabotageSpeedMul;
        }
        if (practiceLoopActive && elapsedSec >= practiceLoopStart + 6) {
          elapsedSec = practiceLoopStart;
          if (mediaEl) mediaEl.currentTime = practiceLoopStart;
        }
        if (elapsedSec >= duration) {
          playing = false;
          audio.stopBeat();
          audio.pauseBacking();
          if (stageVideoEl) stageVideoEl.pause();
          els.playPauseBtn.textContent = 'Play (Space)';
          publishPlaybackState(false, duration);
          triggerSongWrapup();
        }
      }

      if (cdgLoaded && cdgPlayer) {
        cdgPlayer.renderToTime(elapsedSec);
      }

      // A Cappella final-chorus drop (final 25% of song)
      const inFinalChorus = roomState.settings.acappella && elapsedSec >= duration * 0.75;
      audio.acappellaMute = inFinalChorus;
      els.acappellaBadge.classList.toggle('hidden', !inFinalChorus);

      els.timer.textContent = `${formatTime(elapsedSec)} / ${formatTime(duration)}`;
      const progFill = document.getElementById('song-progress-fill');
      if (progFill) {
        progFill.style.width = `${Math.min(100, Math.max(0, (elapsedSec / duration) * 100))}%`;
      }

      // Synced 3-line lyric stack + word-by-word gold karaoke fill
      const effectiveTime = Math.max(0, elapsedSec - lagOffsetMs / 1000);
      const lines = np.lines || [];
      let activeIdx = -1;
      for (let i = 0; i < lines.length; i++) {
        if (effectiveTime >= lines[i].time) activeIdx = i;
      }

      const prevLine = activeIdx > 0 ? lines[activeIdx - 1] : null;
      const activeLine = activeIdx >= 0 ? lines[activeIdx] : null;
      const nextLine = lines[activeIdx + 1] || null;
      const prevEl = document.getElementById('lyric-prev');
      const sweepEl = document.getElementById('lyric-sweep-fill');

      if (prevEl) prevEl.textContent = prevLine ? prevLine.text : '';

      if (activeLine) {
        const part = activeLine.part || 'ALL';
        els.lyricPart.className = `lyric-part-tag part-${part}`;
        els.lyricPart.textContent = part === 'A'
          ? `SINGER A · ${np.singerName}`
          : part === 'B'
            ? `SINGER B · ${np.partnerName || 'Partner'}`
            : 'ALL SINGERS';
        const lineStart = activeLine.time;
        const lineEnd = nextLine ? nextLine.time : duration;
        const nextHtml = window.KaraokeLyrics
          ? window.KaraokeLyrics.renderWordFillHtml(activeLine, effectiveTime, lineEnd, roomState.madLibs)
          : applyMadLibs(activeLine.text);
        if (els.lyricActive.innerHTML !== nextHtml) {
          els.lyricActive.innerHTML = nextHtml;
        }
        if (activeIdx !== lastActiveLineIdx) {
          lastActiveLineIdx = activeIdx;
          els.lyricActive.classList.remove('pop');
          void els.lyricActive.offsetWidth;
          els.lyricActive.classList.add('pop');
        }

        if (sweepEl) {
          const pct = Math.min(100, Math.max(0, ((effectiveTime - lineStart) / Math.max(0.5, lineEnd - lineStart)) * 100));
          sweepEl.style.width = `${pct}%`;
        }

        if (roomState.settings.bilingual && (activeLine.phonetic || activeLine.translation)) {
          els.lyricPhonetic.textContent = activeLine.phonetic || '';
          els.lyricPhonetic.classList.toggle('hidden', !activeLine.phonetic);
          els.lyricTranslation.textContent = activeLine.translation || '';
          els.lyricTranslation.classList.toggle('hidden', !activeLine.translation);
        } else {
          els.lyricPhonetic.classList.add('hidden');
          els.lyricTranslation.classList.add('hidden');
        }
      } else if (lines[0]) {
        lastActiveLineIdx = -1;
        els.lyricPart.className = 'lyric-part-tag part-ALL';
        els.lyricPart.textContent = 'GET READY';
        els.lyricActive.textContent = 'Intro — Grab the mic!';
        if (sweepEl) sweepEl.style.width = '0%';
        els.lyricPhonetic.classList.add('hidden');
        els.lyricTranslation.classList.add('hidden');
      }

      els.lyricNext.textContent = nextLine ? `Next: ${nextLine.text}` : 'Final chorus — bring it home!';

      // Pitch Guide & Live Pitch Detection with in-tune lock glow
      const targetHz = activeLine?.targetHz || 392;
      els.pitchTarget.textContent = `${Math.round(targetHz)} Hz`;
      const targetPct = Math.max(8, Math.min(80, ((targetHz - 150) / 550) * 100));
      els.pitchTargetZone.style.left = `${targetPct}%`;

      const pitch = audio.samplePitch();
      els.highNoteBadge.classList.toggle('hidden', !pitch.highNoteGuardTriggered);

      if (pitch.hz > 0) {
        els.pitchReadout.textContent = `${pitch.note} (${Math.round(pitch.hz)} Hz)`;
        const dotPct = Math.max(4, Math.min(96, ((pitch.hz - 150) / 550) * 100));
        els.pitchDot.style.left = `${dotPct}%`;
        els.pitchDot.style.opacity = '1';

        const ratio = Math.abs(Math.log2(pitch.hz / targetHz));
        const hit = ratio < 0.22;
        els.pitchTargetZone.classList.toggle('locked', hit);
        if (encoreSettings.enabled && !encoreSettings.tapMode && window.SundayRoomEncore && playing && activeLine && (Date.now() - lastEncoreSampleAt >= 150)) {
          lastEncoreSampleAt = Date.now();
          encoreSession = window.SundayRoomEncore.sample(encoreSession, pitch.hz, targetHz, Boolean(activeLine?.gold || activeLine?.goldNote || activeLine?.doublePoints));
          persistEncoreSession();
          const encoreLive = document.getElementById('encore-live-score');
          if (encoreLive) encoreLive.textContent = `Encore ${encoreSession.score} · x${encoreSession.multiplier} · ${encoreSession.streak} streak`;
          const liveStatus = document.getElementById('encore-live-status');
          if (liveStatus) liveStatus.textContent = `Encore score ${encoreSession.score}, ${encoreSession.streak} streak, ${encoreSession.multiplier} times multiplier.`;
        }
        const lane = document.getElementById('encore-note-lane');
        if (lane && encoreSettings.enabled) {
          const ctx = lane.getContext('2d');
          const width = lane.width;
          const height = lane.height;
          ctx.clearRect(0, 0, width, height);
          ctx.fillStyle = 'rgba(18, 28, 58, .9)';
          ctx.fillRect(0, 0, width, height);
          ctx.strokeStyle = 'rgba(78, 205, 196, .22)';
          for (let row = 1; row < 4; row++) { ctx.beginPath(); ctx.moveTo(0, row * height / 4); ctx.lineTo(width, row * height / 4); ctx.stroke(); }
          const upcoming = (roomState?.nowPlaying?.lines || [])
            .filter((line) => Number.isFinite(line.time) && line.time >= elapsedSec)
            .slice(0, 5);
          upcoming.forEach((line, index) => {
            const noteHz = line.targetHz || targetHz;
            const noteY = Math.max(12, Math.min(height - 12, height - ((noteHz - 150) / 550) * height));
            const noteX = width * (.58 + index * .08);
            const goldNote = Boolean(line.gold || line.goldNote || line.doublePoints);
            ctx.fillStyle = goldNote
              ? (index === 0 ? '#ffd166' : 'rgba(255, 209, 102, .55)')
              : (index === 0 ? 'rgba(231, 184, 92, .95)' : 'rgba(231, 184, 92, .42)');
            ctx.fillRect(noteX, noteY - 5, width * .06, 10);
            if (goldNote) { ctx.fillStyle = '#fff3bf'; ctx.font = 'bold 10px sans-serif'; ctx.fillText('2×', noteX + 4, noteY - 9); }
          });
          const singerY = Math.max(12, Math.min(height - 12, height - ((pitch.hz - 150) / 550) * height));
          ctx.fillStyle = hit ? '#4ecdc4' : '#ff6b6b';
          ctx.beginPath(); ctx.arc(width * .58, singerY, 8, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#eef2ff'; ctx.font = 'bold 14px sans-serif'; ctx.fillText(`NEXT NOTE ${Math.round(targetHz)} Hz`, 14, 22);
          if (activeLine?.time != null) {
            const timingDelta = elapsedSec - activeLine.time;
            const timingLabel = Math.abs(timingDelta) < 0.75 ? 'ON TIME' : timingDelta < 0 ? 'EARLY' : 'LATE';
            ctx.fillStyle = timingLabel === 'ON TIME' ? '#4ecdc4' : '#ffd166';
            ctx.font = 'bold 13px sans-serif';
            ctx.fillText(timingLabel, width - 110, 22);
          }
          if (encoreSession.streak >= 3) {
            ctx.fillStyle = '#4ecdc4'; ctx.font = 'bold 16px sans-serif'; ctx.fillText(`${encoreSession.streak} STREAK  ·  x${encoreSession.multiplier}`, 14, height - 15);
          }
        }

        if (playing) {
          pitchSamplesTotal++;
          if (hit) pitchSamplesHit++;
          const binIdx = Math.min(7, Math.floor((elapsedSec / duration) * 8));
          pitchBinCounts[binIdx]++;
          pitchBins[binIdx] += hit ? 100 : Math.max(35, Math.round(100 - ratio * 150));
          els.pitchAcc.textContent = `${Math.round((pitchSamplesHit / pitchSamplesTotal) * 100)}%`;
        }
      } else {
        els.pitchDot.style.opacity = '0.35';
        els.pitchTargetZone.classList.remove('locked');
      }
    }

    drawStageVisualizer(ts);
    drawHighlightFrame(ts);
    requestAnimationFrame(tickStage);
  }

  function drawStageVisualizer(ts) {
    const canvas = document.getElementById('stage-visualizer');
    if (!canvas) return;
    const w = canvas.offsetWidth || 800;
    const h = canvas.offsetHeight || 110;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    const bars = 48;
    const gap = 4;
    const barW = Math.max(3, (w - gap * (bars + 1)) / bars);
    const freq = audio.getFrequencyData();
    let hasEnergy = false;
    if (freq) {
      for (let i = 0; i < freq.length; i++) {
        if (freq[i] > 6) { hasEnergy = true; break; }
      }
    }

    const bpm = roomState?.nowPlaying?.bpm || 112;
    const phase = (ts / 1000) * (bpm / 60) * Math.PI;
    const styles = getComputedStyle(document.documentElement);
    const goldColor = styles.getPropertyValue('--gold').trim() || '#f5b841';
    const tealColor = styles.getPropertyValue('--teal').trim() || '#2ec4b6';

    for (let i = 0; i < bars; i++) {
      const mirrorIdx = Math.abs(i - bars / 2) / (bars / 2);
      let norm;
      if (hasEnergy && freq) {
        const bin = Math.min(freq.length - 1, Math.floor(mirrorIdx * (freq.length * 0.72)));
        norm = Math.max(0.06, freq[bin] / 255);
      } else {
        const wave = Math.sin(phase + i * 0.34) * 0.5 + 0.5;
        const envelope = 1 - mirrorIdx * 0.6;
        norm = playing ? (0.14 + wave * 0.45 * envelope) : (0.05 + wave * 0.1 * envelope);
      }
      const bh = Math.max(4, norm * (h - 10));
      const x = gap + i * (barW + gap);
      const y = h - bh;

      const grad = ctx.createLinearGradient(x, h, x, y);
      grad.addColorStop(0, tealColor);
      grad.addColorStop(1, goldColor);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x, y, barW, bh, [3, 3, 0, 0]) : ctx.fillRect(x, y, barW, bh);
      ctx.fill();
    }
  }

  function drawVideoFrame(context, video, x, y, width, height, contain = false) {
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return false;
    const scale = contain
      ? Math.min(width / video.videoWidth, height / video.videoHeight)
      : Math.max(width / video.videoWidth, height / video.videoHeight);
    const drawWidth = video.videoWidth * scale;
    const drawHeight = video.videoHeight * scale;
    const drawX = x + (width - drawWidth) / 2;
    const drawY = y + (height - drawHeight) / 2;
    try {
      context.drawImage(video, drawX, drawY, drawWidth, drawHeight);
      return true;
    } catch {
      return false;
    }
  }

  function drawHighlightText(context, text, x, y, maxWidth, font, color, align = 'center') {
    const content = String(text || '').trim();
    if (!content) return;
    context.font = font;
    context.fillStyle = color;
    context.textAlign = align;
    context.textBaseline = 'middle';
    if (context.measureText(content).width <= maxWidth) {
      context.fillText(content, x, y);
      return;
    }
    let shortened = content;
    while (shortened.length > 1 && context.measureText(`${shortened}…`).width > maxWidth) {
      shortened = shortened.slice(0, -1);
    }
    context.fillText(`${shortened}…`, x, y);
  }

  function drawHighlightFrame() {
    if (!audio.highlightRecorder || audio.highlightRecorder.state === 'inactive') return;
    const context = highlightCanvas.getContext('2d');
    const width = highlightCanvas.width;
    const height = highlightCanvas.height;
    const background = context.createLinearGradient(0, 0, 0, height);
    background.addColorStop(0, '#090c14');
    background.addColorStop(0.6, '#121827');
    background.addColorStop(1, '#06080d');
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);

    const stageVideo = document.getElementById('stage-video');
    const arActive = els.arVideo?.classList.contains('active');
    if (arActive) {
      context.save();
      context.globalAlpha = 0.32;
      drawVideoFrame(context, els.arVideo, 0, 0, width, height);
      context.restore();
    }
    if (stageVideo && !stageVideo.classList.contains('hidden')) {
      drawVideoFrame(context, stageVideo, 0, 0, width, height, true);
    }

    const cdgCanvas = document.getElementById('cdg-canvas');
    if (cdgCanvas && !cdgCanvas.classList.contains('hidden')) {
      context.save();
      context.globalAlpha = 0.92;
      context.drawImage(cdgCanvas, 72, 92, 1136, 420);
      context.restore();
    }

    context.fillStyle = 'rgba(7, 10, 17, 0.74)';
    context.fillRect(34, 28, width - 68, 78);
    drawHighlightText(context, roomState?.nowPlaying?.title || 'SundayRoom Sing', 64, 56, 760, '800 32px Outfit, sans-serif', '#f7f5f0', 'left');
    drawHighlightText(context, roomState?.nowPlaying?.artist || 'Local-first karaoke', 64, 86, 760, '500 18px Inter, sans-serif', '#a1a7b5', 'left');
    drawHighlightText(context, roomState?.nowPlaying?.singerName ? `Performed by ${roomState.nowPlaying.singerName}` : '', width - 64, 70, 360, '600 18px Inter, sans-serif', '#f5b841', 'right');

    context.fillStyle = 'rgba(7, 10, 17, 0.84)';
    context.fillRect(76, 492, width - 152, 90);
    drawHighlightText(context, els.lyricPart?.textContent, width / 2, 514, 980, '700 15px monospace', '#2ec4b6');
    drawHighlightText(context, els.lyricActive?.textContent, width / 2, 550, 1060, '800 34px Outfit, sans-serif', '#f7f5f0');

    const visualizer = document.getElementById('stage-visualizer');
    if (visualizer) {
      context.save();
      context.globalAlpha = 0.84;
      context.drawImage(visualizer, 0, 600, width, 110);
      context.restore();
    }

    const duration = Number(roomState?.nowPlaying?.durationSec || 0);
    const progress = duration > 0 ? Math.max(0, Math.min(1, elapsedSec / duration)) : 0;
    context.fillStyle = 'rgba(255, 255, 255, 0.14)';
    context.fillRect(72, 685, width - 144, 6);
    context.fillStyle = '#2ec4b6';
    context.fillRect(72, 685, (width - 144) * progress, 6);

    if (els.crowdBanner && !els.crowdBanner.classList.contains('hidden')) {
      context.fillStyle = 'rgba(18, 22, 31, 0.94)';
      context.fillRect(320, 122, 640, 48);
      drawHighlightText(context, els.crowdBanner.textContent, width / 2, 146, 590, '700 18px Outfit, sans-serif', '#ffd166');
    }
    if (els.confettiCanvas) context.drawImage(els.confettiCanvas, 0, 0, width, height);
  }

  function triggerSongWrapup() {
    if (!roomState || !roomState.nowPlaying) return;
    const hype = Math.round(roomState.hype || 75);
    const payload = {
      type: 'SONG_WRAPUP',
      hype
    };
    if (pitchSamplesTotal > 10) {
      payload.pitchAccuracy = Math.round((pitchSamplesHit / pitchSamplesTotal) * 100);
      payload.pitchSamplesTotal = pitchSamplesTotal;
      payload.pitchSamplesHit = pitchSamplesHit;
      payload.heatmap = pitchBins.map((sum, idx) =>
        pitchBinCounts[idx] > 0 ? Math.round(sum / pitchBinCounts[idx]) : null
      );
    }
    sendWs(payload);
  }

  let latestWrapup = null;
  function updateFavoriteMomentButton(favorite) {
    const button = document.getElementById('btn-favorite-moment');
    if (!button) return;
    button.textContent = favorite ? '★ Favorite Moment' : '☆ Mark Favorite Moment';
    button.classList.toggle('active-toggle', favorite);
    button.setAttribute('aria-pressed', String(favorite));
  }

  function showWrapupModal(wrapup) {
    latestWrapup = wrapup;
    updateFavoriteMomentButton(wrapup.favoriteMoment === true);
    document.getElementById('wrapup-title').textContent = `${wrapup.title} — ${wrapup.artist}`;
    document.getElementById('wrapup-singer').textContent =
      `Performed by ${wrapup.singerName}${wrapup.partnerName ? ` & ${wrapup.partnerName}` : ''}`;
    const hasScore = Number.isFinite(wrapup.score);
    const hasPitch = Number.isFinite(wrapup.pitchAccuracy);
    const hasMeasuredVocalScore = Number.isFinite(wrapup.measuredVocalScore);
    document.getElementById('wrapup-score').textContent = hasScore ? wrapup.score : 'Unscored';
    document.getElementById('wrapup-pitch').textContent = hasPitch ? `${wrapup.pitchAccuracy}%` : '—';
    document.getElementById('wrapup-vocal-score').textContent = hasMeasuredVocalScore ? `${wrapup.measuredVocalScore}` : '—';
    document.getElementById('wrapup-hype').textContent = `${wrapup.hype}%`;
    const encoreResult = document.getElementById('wrapup-encore-result');
    if (encoreResult) {
      if (encoreSettings.enabled && encoreSession.samples) {
        const bestKey = `sundayroom.encore.best.${wrapup.title || 'song'}`;
        const previous = Number(localStorage.getItem(bestKey) || 0);
        const best = Math.max(previous, encoreSession.score);
        localStorage.setItem(bestKey, String(best));
        const accuracy = encoreSession.samples ? Math.round((encoreSession.hits / encoreSession.samples) * 100) : 0;
        encoreResult.textContent = `${encoreSession.score} pts · ${accuracy}% · ${encoreSession.maxStreak} streak${best > previous ? ' · NEW BEST' : ''}`;
      } else encoreResult.textContent = 'Off';
    }
    document.getElementById('wrapup-twin-name').textContent = wrapup.vocalTwin?.name || 'Not measured';
    document.getElementById('wrapup-twin-pct').textContent = wrapup.vocalTwin?.matchPct
      ? `${wrapup.vocalTwin.matchPct}% vocal match`
      : 'No validated match';
    const scoringNote = document.getElementById('wrapup-scoring-note');
    if (scoringNote) {
      scoringNote.textContent = wrapup.scoringStatus === 'legacy-unverified'
        ? 'Legacy test scoring is enabled; these metrics are not suitable for competition.'
        : wrapup.scoringStatus === 'measured'
          ? 'Measured vocal score is derived from sufficient local pitch samples; stage score remains unscored.'
          : 'Unscored by design: this build records crowd hype without inventing pitch or vocal-match results.';
    }
    document.getElementById('wrapup-mc-line').textContent = wrapup.mcLine || '';
    const dedicationCard = document.getElementById('wrapup-dedication-card');
    const dedicationText = document.getElementById('wrapup-dedication');
    if (dedicationCard && dedicationText) {
      dedicationText.textContent = wrapup.dedication ? `“${wrapup.dedication}”` : '';
      dedicationCard.classList.toggle('hidden', !wrapup.dedication);
    }

    const encoreBadge = document.getElementById('wrapup-encore-badge');
    if (wrapup.autoEncore) {
      encoreBadge.textContent = '90%+ HYPE AUTO-ENCORE UNLOCKED!';
      launchConfetti();
      audio.playSfx('encore');
    } else {
      encoreBadge.textContent = 'PERFORMANCE WRAP-UP';
    }

    const heatEl = document.getElementById('wrapup-heatmap');
    const heatmapValues = (wrapup.heatmap || []).filter((val) => Number.isFinite(val));
    heatEl.innerHTML = heatmapValues.length
      ? heatmapValues.map((val) =>
        `<div class="heatmap-bar" style="height:${Math.max(12, Math.min(100, val))}%;" title="${val}%"></div>`
      ).join('')
      : '<span class="text-xs text-muted">No validated pitch samples</span>';

    els.wrapupModal.classList.remove('hidden');
  }

  function downloadSingleCoverPng() {
    if (!latestWrapup) return;
    const c = document.createElement('canvas');
    c.width = 900;
    c.height = 900;
    const ctx = c.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 900, 900);
    grad.addColorStop(0, '#0f1218');
    grad.addColorStop(0.55, '#1d222e');
    grad.addColorStop(1, '#31230f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 900, 900);

    // Gold border frame
    ctx.strokeStyle = '#f5b841';
    ctx.lineWidth = 10;
    ctx.strokeRect(38, 38, 824, 824);

    // Vinyl disc accent
    ctx.beginPath();
    ctx.arc(450, 390, 195, 0, Math.PI * 2);
    ctx.fillStyle = '#090b0f';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(245, 184, 65, 0.55)';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(450, 390, 72, 0, Math.PI * 2);
    ctx.fillStyle = '#f5b841';
    ctx.fill();

    ctx.fillStyle = '#101218';
    ctx.font = 'bold 42px Outfit, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(Number.isFinite(latestWrapup.score) ? `${latestWrapup.score}` : 'UNSCORED', 450, 405);

    ctx.fillStyle = '#f5b841';
    ctx.font = '700 24px monospace';
    ctx.fillText(`KARAOKE-MVP v10.0 GOLD · ROOM #${roomState?.code || 'GOLD'}`, 450, 108);

    ctx.fillStyle = '#f7f5f0';
    ctx.font = '800 50px Outfit, sans-serif';
    ctx.fillText(latestWrapup.title.slice(0, 26), 450, 670);

    ctx.fillStyle = '#2ec4b6';
    ctx.font = '600 32px Inter, sans-serif';
    ctx.fillText(`Performed by ${latestWrapup.singerName}`, 450, 730);

    ctx.fillStyle = '#a1a7b5';
    ctx.font = '500 22px monospace';
    const pitchText = Number.isFinite(latestWrapup.pitchAccuracy) ? `${latestWrapup.pitchAccuracy}%` : 'not measured';
    ctx.fillText(`Pitch ${pitchText}  ·  Peak Hype ${latestWrapup.hype}%`, 450, 795);

    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `single-cover-${latestWrapup.singerName.toLowerCase().replace(/\W+/g, '-')}.png`;
    a.click();
    toast('Downloaded Single Cover Art PNG!');
  }

  function launchConfetti() {
    const canvas = els.confettiCanvas;
    canvas.width = canvas.offsetWidth || 900;
    canvas.height = canvas.offsetHeight || 500;
    const ctx = canvas.getContext('2d');
    const colors = ['#f5b841', '#ffd166', '#2ec4b6', '#f25f5c', '#f7f5f0'];
    confettiParticles = Array.from({ length: 110 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * 200,
      vx: (Math.random() - 0.5) * 3.5,
      vy: 2.5 + Math.random() * 4.2,
      size: 6 + Math.random() * 7,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * Math.PI * 2
    }));
    if (confettiRunning) return;
    confettiRunning = true;
    const step = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = false;
      for (const p of confettiParticles) {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += 0.1;
        if (p.y < canvas.height + 20) alive = true;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
        ctx.restore();
      }
      if (alive) requestAnimationFrame(step);
      else confettiRunning = false;
    };
    requestAnimationFrame(step);
  }

  function handleCrowdEvent(msg) {
    const ev = msg.event;
    const from = msg.from || 'Crowd';
    audio.playSfx(ev);

    const labels = {
      FIRE: `${from} lit the stage on FIRE!`,
      AIRHORN: `${from} blasted the AIRHORN!`,
      BLACKOUT: `${from} triggered BLACKOUT (5s)!`,
      MIRROR: `${from} MIRRORED the lyrics (8s)!`,
      SPEED_UP: `${from} hit SPEED UP (1.25x)!`,
      CHIPMUNK: `${from} triggered CHIPMUNK MODE!`,
      JOIN_STAGE: `${from} JUMPED IN ON STAGE!`,
      RADIO_EDIT: `${from} voted RADIO EDIT SKIP (${msg.votes || 1}/${msg.threshold || 1})`,
      MADLIB: `${from} swapped "${msg.payload?.target}" -> "${msg.payload?.replacement}"!`,
      ROLE_SWAP: `${from} triggered ROLE-SWAP ROULETTE!`,
      CHAIR_TURN: `${from} TURNED THEIR CHAIR!`,
      AIR_GUITAR: `${from} is shredding AIR GUITAR!`
    };
    showCrowdBanner(labels[ev] || `${from}: ${ev}`);

    if (ev === 'BLACKOUT') {
      els.lyricStage.classList.add('fx-blackout');
      setTimeout(() => els.lyricStage.classList.remove('fx-blackout'), 5000);
    } else if (ev === 'MIRROR') {
      els.lyricStage.classList.add('fx-mirror');
      setTimeout(() => els.lyricStage.classList.remove('fx-mirror'), 8000);
    } else if (ev === 'SPEED_UP' || ev === 'CHIPMUNK') {
      audio.triggerSabotageAudio(ev);
    } else if (ev === 'FIRE') {
      if ((roomState?.hype || 0) >= 90) launchConfetti();
    }
  }

  // WebSocket Connection
  function connectWs() {
    reconnectEnabled = true;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${window.location.host}`);

    ws.addEventListener('open', () => {
      els.wsStatus.textContent = 'Live';
      els.wsStatus.className = 'badge badge-teal';
      const savedCode = new URLSearchParams(window.location.search).get('room')
        || sessionStorage.getItem('karaoke_host_room')
        || '';
      sendWs({ type: 'HOST_CREATE_ROOM', code: savedCode, sessionToken });
    });

    ws.addEventListener('message', (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }

      if (msg.type === 'SESSION') {
        sessionToken = msg.token || sessionToken;
        if (sessionToken) localStorage.setItem('sundayroom.sing.host.token', sessionToken);
      } else if (msg.type === 'ROOM_STATE') {
        roomState = msg.room;
        if (Array.isArray(msg.catalog)) catalog = msg.catalog;
        if (Array.isArray(msg.library)) {
          localLibrary = msg.library;
          renderLocalLibrary();
        }
        sessionStorage.setItem('karaoke_host_room', roomState.code);
        renderRoomState();
      } else if (msg.type === 'PLAYBACK_STATE' && roomState?.nowPlaying?.queueId === msg.playback?.queueId) {
        if (Number(msg.playback.revision) <= Number(roomState.playback?.revision || 0)) return;
        roomState.playback = msg.playback;
        elapsedSec = Math.max(0, Number(msg.playback.positionSec || 0));
        playing = msg.playback.isPlaying === true;
        els.playPauseBtn.textContent = playing ? 'Pause (Space)' : 'Play (Space)';
        if (!playing) {
          audio.stopBeat();
          audio.pauseBacking();
          document.getElementById('stage-video')?.pause();
        }
      } else if (msg.type === 'GIFT_STATE') {
        giftState = msg.gift || giftState;
        const fields = {
         'gift-honoree-name': giftState.honoreeName || '',
         'gift-honoree-avatar': giftState.honoreeAvatar || '🎁',
         'gift-welcome': giftState.welcome || '',
          'gift-dedication': giftState.dedication || '',
          'gift-countdown': giftState.countdownSec || 0
        };
        Object.entries(fields).forEach(([id, value]) => {
          const field = document.getElementById(id);
          if (field && document.activeElement !== field) field.value = value;
        });
        const status = document.getElementById('gift-mode-status');
         if (status) status.textContent = giftState.revealed ? 'Revealed' : giftState.enabled ? 'Private setup' : 'Off';
         renderGiftQueue();
         updatePreflightChecklist();
      } else if (msg.type === 'CROWD_EVENT') {
        handleCrowdEvent(msg);
      } else if (msg.type === 'REACTION_BURST') {
        spawnFloatingReaction(msg.emoji, msg.from);
      } else if (msg.type === 'RHYTHM_HIT') {
        audio.playSfx(msg.instrument);
      } else if (msg.type === 'CHOIR_SWELL') {
        showCrowdBanner(`CHOIR SWELL ${msg.level}% (${msg.from})`);
      } else if (msg.type === 'SEND_DEDICATION') {
        showCrowdBanner(`Dedication from ${msg.dedication.from}: "${msg.dedication.text}"`);
      } else if (msg.type === 'CALLOUT_PROMPT') {
        showCrowdBanner(msg.prompt);
      } else if (msg.type === 'HOT_POTATO_ASSIGN') {
        audio.playSfx('CHAIR_TURN');
        showCrowdBanner(`PASS THE MIC -> ${msg.name.toUpperCase()}!`);
      } else if (msg.type === 'SONG_WRAPUP') {
        showWrapupModal(msg.wrapup);
        refreshHallOfFame();
      } else if (msg.type === 'LYRIC_CHALLENGE_STARTED') {
        lyricChallengeSummary = '';
        renderLyricChallenge(msg.challenge);
        showCrowdBanner('FINISH THE LYRICS ROUND STARTED');
      } else if (msg.type === 'LYRIC_CHALLENGE_PROGRESS') {
        if (roomState?.lyricChallenge) {
          roomState.lyricChallenge.answeredCount = msg.answeredCount || 0;
          renderLyricChallenge(roomState.lyricChallenge);
        }
      } else if (msg.type === 'LYRIC_CHALLENGE_ENDED') {
        const resultCount = Array.isArray(msg.results) ? msg.results.filter((result) => result.correct).length : 0;
        lyricChallengeSummary = `Correct answer: ${msg.correctChoice || 'revealed on stage'} · ${resultCount} correct`;
        renderLyricChallenge(null);
        showCrowdBanner(`LYRIC ANSWER: ${msg.correctChoice || 'revealed'}`);
      } else if (msg.type === 'TRIVIA_STARTED') {
        triviaSummary = '';
        renderTrivia(msg.challenge);
        showCrowdBanner(msg.challenge?.category === 'music' ? 'MUSIC TRIVIA STARTED' : 'PARTY TRIVIA STARTED');
      } else if (msg.type === 'TRIVIA_PROGRESS') {
        if (roomState?.triviaChallenge) {
          roomState.triviaChallenge.answeredCount = msg.answeredCount || 0;
          renderTrivia(roomState.triviaChallenge);
        }
      } else if (msg.type === 'TRIVIA_ENDED') {
        const resultCount = Array.isArray(msg.results) ? msg.results.filter((result) => result.correct).length : 0;
        triviaSummary = `Correct answer: ${msg.correctChoice || 'revealed on stage'} · ${resultCount} correct`;
        renderTrivia(null);
        showCrowdBanner(`TRIVIA ANSWER: ${msg.correctChoice || 'revealed'}`);
      } else if (msg.type === 'FAVORITE_MOMENT') {
        if (latestWrapup?.queueId === msg.queueId) {
          latestWrapup.favoriteMoment = msg.favorite === true;
          updateFavoriteMomentButton(latestWrapup.favoriteMoment);
          toast(latestWrapup.favoriteMoment ? 'Saved as a favorite moment.' : 'Favorite moment removed.');
        }
      } else if (msg.type === 'ERROR') {
        const errorText = msg.message || 'The room rejected that action.';
        const normalizedError = errorText.toLowerCase();
        if (normalizedError.includes('does not exist')
          || normalizedError.includes('room not found')
          || (normalizedError.includes('session') && normalizedError.includes('not valid'))) {
          reconnectEnabled = false;
          sessionToken = '';
          localStorage.removeItem('sundayroom.sing.host.token');
          toast(`${errorText} Re-enter the room details to reconnect.`);
        } else {
          toast(errorText);
        }
      }
    });

    ws.addEventListener('close', () => {
      els.wsStatus.textContent = 'Reconnecting...';
      els.wsStatus.className = 'badge badge-coral';
      if (reconnectEnabled) setTimeout(connectWs, 2000);
    });
  }

  function spawnFloatingReaction(emoji, from) {
    const layer = document.getElementById('reaction-layer');
    if (!layer) return;
    const bubble = document.createElement('div');
    bubble.className = 'reaction-bubble';
    bubble.style.left = `${10 + Math.random() * 76}%`;
    bubble.innerHTML = `${escapeHtml(emoji || '🔥')}${from ? `<span class="reaction-from">${escapeHtml(from)}</span>` : ''}`;
    layer.appendChild(bubble);
    setTimeout(() => bubble.remove(), 3300);
  }

  function renderLocalLibrary() {
    const countEl = document.getElementById('local-lib-count');
    const listEl = document.getElementById('host-library-list');
    if (countEl) countEl.textContent = String(localLibrary.length);
    updatePreflightChecklist();
    if (!listEl) return;
    if (localLibrary.length === 0) {
      listEl.innerHTML = 'Drop MP3, WAV, MP4, CD+G (.cdg/.zip), or paired .lrc files into <code>songs/</code> and click Rescan.';
      return;
    }
    listEl.innerHTML = localLibrary.map((t) => `
      <div class="queue-item" style="padding:7px 9px;">
        <div style="min-width:0;">
          <strong>${escapeHtml(t.title)}</strong>
          <div class="text-xs text-muted">${escapeHtml(t.artist)} · ${t.mediaType.toUpperCase()}${t.hasCdg ? ' + CD+G' : ''}${t.hasLrc ? ' + LRC' : ''}</div>
        </div>
        <button class="btn btn-sm btn-gold" data-lib-queue="${t.id}">Add</button>
      </div>
    `).join('');
  }

  async function refreshHallOfFame() {
    const hofList = document.getElementById('host-hof-list');
    if (!hofList) return;
    try {
      const res = await fetch('/api/hall-of-fame');
      const data = await res.json();
      const entries = data.entries || [];
      if (entries.length === 0) {
        hofList.textContent = 'Complete performances to enter the Hall of Fame.';
        return;
      }
      hofList.innerHTML = entries.slice(0, 6).map((e, i) => `
        <div class="queue-item">
          <span style="min-width:0;"><strong>#${i + 1} ${escapeHtml(e.singerAvatar || '🎤')} ${escapeHtml(e.singerName)}</strong> <span class="text-dim">(${escapeHtml(e.title)})</span></span>
          <span class="mono badge badge-teal">${e.score} pts</span>
        </div>
      `).join('');
    } catch {}
  }

  async function resetHallOfFame() {
    if (!sessionToken) return toast('Reconnect the Host Stage before clearing Hall of Fame records.');
    if (!confirm('Clear all-time Hall of Fame records for this SundayRoom server? This cannot be undone.')) return;
    try {
      const response = await fetch('/api/hall-of-fame', {
        method: 'DELETE',
        headers: { 'X-SundayRoom-Session': sessionToken }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Hall of Fame reset failed');
      toast('All-time Hall of Fame cleared.');
      refreshHallOfFame();
      refreshCrossRoomBattle();
    } catch (err) {
      toast(err.message);
    }
  }

  async function refreshCrossRoomBattle() {
    refreshHallOfFame();
    try {
      const res = await fetch('/api/battle');
      const data = await res.json();
      if (!data.leaderboard || data.leaderboard.length === 0) {
        els.crossroomList.textContent = 'No rooms scored yet.';
        return;
      }
      els.crossroomList.innerHTML = data.leaderboard.slice(0, 6).map((r, i) => `
        <div class="queue-item">
          <span><strong class="mono">#${i + 1} ${r.roomCode}</strong> · ${escapeHtml(r.mvpSinger)}</span>
          <span class="mono badge badge-gold">${r.totalScore} pts</span>
        </div>
      `).join('');
    } catch {}
  }

  // Wire up UI controls
  document.querySelectorAll('.deck-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.deck-tab').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.deck-pane').forEach((p) => p.classList.add('hidden'));
      btn.classList.add('active');
      document.getElementById(`pane-${btn.dataset.tab}`).classList.remove('hidden');
      if (btn.dataset.tab === 'battle') refreshCrossRoomBattle();
      if (btn.dataset.tab === 'audio') refreshAudioDeviceLists();
    });
  });
  document.getElementById('btn-toggle-advanced')?.addEventListener('click', () => {
    const next = !advancedControlsEnabled;
    localStorage.setItem(advancedControlsKey, String(next));
    setAdvancedControls(next);
  });
  setAdvancedControls(advancedControlsEnabled);

  function togglePlayPause() {
    if (!roomState || !roomState.nowPlaying) {
      toast('Add a song to the queue first!');
      return;
    }
    audio.ensureContext();
    playing = !playing;
    els.playPauseBtn.textContent = playing ? 'Pause (Space)' : 'Play (Space)';
    const stageVideoEl = document.getElementById('stage-video');
    const isVideoPlaying = stageVideoEl && !stageVideoEl.classList.contains('hidden');
    if (playing) {
      audio.stopIntermission();
      if (isVideoPlaying) {
        stageVideoEl.playbackRate = audio.tempo;
        stageVideoEl.play().catch(() => {});
      } else {
        try {
          audio.startBeat(roomState.nowPlaying.bpm || 115);
          audio.playBacking();
        } catch (error) {
          playing = false;
          els.playPauseBtn.textContent = 'Play (Space)';
          toast(`Playback unavailable: ${error.message}`);
        }
      }
    } else {
      audio.stopBeat();
      audio.pauseBacking();
      if (isVideoPlaying) stageVideoEl.pause();
    }
    publishPlaybackState(playing, elapsedSec);
  }

  els.playPauseBtn.addEventListener('click', togglePlayPause);
  document.getElementById('btn-replay-5').addEventListener('click', () => {
    elapsedSec = Math.max(0, elapsedSec - 5);
    audio.seekBackingDelta(-5);
    const stageVideoEl = document.getElementById('stage-video');
    if (stageVideoEl && !stageVideoEl.classList.contains('hidden')) {
      stageVideoEl.currentTime = Math.max(0, stageVideoEl.currentTime - 5);
    }
    if (cdgLoaded && cdgPlayer) cdgPlayer.renderToTime(elapsedSec);
    toast('Rewound 5 seconds');
  });
  document.getElementById('btn-practice-loop').addEventListener('click', (e) => {
    practiceLoopActive = !practiceLoopActive;
    practiceLoopStart = elapsedSec;
    e.currentTarget.classList.toggle('active-toggle', practiceLoopActive);
    toast(practiceLoopActive ? `Looping 6s from ${formatTime(practiceLoopStart)}` : 'Practice loop off');
  });
  document.getElementById('btn-next-song').addEventListener('click', () => {
    sendWs({ type: 'ADVANCE_SONG' });
  });
  document.getElementById('btn-wrapup-now').addEventListener('click', () => {
    playing = false;
    audio.stopBeat();
    audio.pauseBacking();
    els.playPauseBtn.textContent = 'Play (Space)';
    triggerSongWrapup();
  });

  // Mic & Audio DSP bindings
  async function toggleMic() {
    if (!audio.micActive) {
      try {
        const mic1Id = document.getElementById('mic1-device-select')?.value || '';
        await audio.enableMicrophone(mic1Id);
        audio.setMicMuted(audioOutputProfile === 'network' || !micMonitorEnabled);
        els.micBtn.textContent = 'Mic Live (M)';
        els.micBtn.className = 'btn btn-sm btn-teal';
        refreshAudioDeviceLists();
        updatePreflightChecklist();
        toast('Microphone monitoring enabled');
      } catch (err) {
        toast(`Mic unavailable: ${err.message}`);
      }
    } else {
      audio.setMicMuted(!audio.micMuted);
      els.micBtn.textContent = audio.micMuted ? 'Mic Muted (M)' : 'Mic Live (M)';
      els.micBtn.className = audio.micMuted ? 'btn btn-sm btn-coral' : 'btn btn-sm btn-teal';
      updatePreflightChecklist();
    }
  }
  els.micBtn.addEventListener('click', toggleMic);

  // Dual-Mic Mixer, Device Pickers, Auto-DJ Lounge, and 4-Beat Sync Test
  async function refreshAudioDeviceLists() {
    const mic1Sel = document.getElementById('mic1-device-select');
    const mic2Sel = document.getElementById('mic2-device-select');
    const outSel = document.getElementById('output-device-select');
    if (!mic1Sel || !mic2Sel || !outSel) return;
    const { inputs, outputs } = await audio.listAudioDevices();
    const cur1 = mic1Sel.value || savedAudioDevices.mic1;
    const cur2 = mic2Sel.value || savedAudioDevices.mic2;
    const curOut = outSel.value || savedAudioDevices.output;
    mic1Sel.innerHTML = '<option value="">Default Microphone</option>' + inputs.map((d, i) =>
      `<option value="${escapeHtml(d.deviceId)}">${escapeHtml(d.label || `Microphone ${i + 1}`)}</option>`
    ).join('');
    mic2Sel.innerHTML = '<option value="">Select 2nd Mic...</option>' + inputs.map((d, i) =>
      `<option value="${escapeHtml(d.deviceId)}">${escapeHtml(d.label || `Microphone ${i + 1}`)}</option>`
    ).join('');
    outSel.innerHTML = '<option value="">System Default Output</option>' + outputs.map((d, i) =>
      `<option value="${escapeHtml(d.deviceId)}">${escapeHtml(d.label || `Speaker Output ${i + 1}`)}</option>`
    ).join('');
    if (cur1 && [...mic1Sel.options].some((option) => option.value === cur1)) mic1Sel.value = cur1;
    if (cur2 && [...mic2Sel.options].some((option) => option.value === cur2)) mic2Sel.value = cur2;
    if (curOut && [...outSel.options].some((option) => option.value === curOut)) outSel.value = curOut;
  }

  document.getElementById('btn-refresh-devices')?.addEventListener('click', async () => {
    await refreshAudioDeviceLists();
    toast('Refreshed audio input & speaker devices');
  });

  document.getElementById('mic1-device-select')?.addEventListener('change', async (e) => {
    savedAudioDevices.mic1 = e.target.value;
    localStorage.setItem('karaoke_mic1_device', e.target.value);
    if (!audio.micActive) return;
    try {
      await audio.enableMicrophone(e.target.value);
      toast('Switched Mic 1 input device');
    } catch (err) {
      toast(`Mic 1 switch failed: ${err.message}`);
    }
  });

  document.getElementById('btn-mic2-toggle')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (!audio.mic2Active) {
      try {
        const mic2Id = document.getElementById('mic2-device-select')?.value || '';
        savedAudioDevices.mic2 = mic2Id;
        localStorage.setItem('karaoke_mic2_device', mic2Id);
        await audio.enableMic2(mic2Id);
        btn.textContent = 'Mic 2 ON';
        btn.classList.add('active-toggle');
        toast('Dual-Mic 2 duet channel enabled!');
      } catch (err) {
        toast(`Mic 2 unavailable: ${err.message}`);
      }
    } else {
      audio.disableMic2();
      btn.textContent = 'Mic 2';
      btn.classList.remove('active-toggle');
      toast('Mic 2 disconnected');
    }
  });

  document.getElementById('mic2-vol-slider')?.addEventListener('input', (e) => {
    audio.setMic2Volume(e.target.value);
    const lbl = document.getElementById('mic2-vol-label');
    if (lbl) lbl.textContent = `${Math.round(e.target.value * 100)}%`;
  });

  document.getElementById('output-device-select')?.addEventListener('change', async (e) => {
    outputPreflightTested = false;
    updatePreflightChecklist();
    savedAudioDevices.output = e.target.value;
    localStorage.setItem('karaoke_output_device', e.target.value);
    try {
      const ok = await audio.setOutputDevice(e.target.value);
      toast(ok ? 'Switched speaker / TV audio output!' : 'Output routing requires Chrome/Edge desktop');
    } catch (err) {
      toast(`Output switch failed: ${err.message}`);
    }
  });

  document.getElementById('audio-output-profile')?.addEventListener('change', (e) => {
    outputPreflightTested = false;
    audioOutputProfile = e.target.value === 'network' ? 'network' : 'direct';
    localStorage.setItem('karaoke_audio_output_profile', audioOutputProfile);
    applyAudioOutputProfile(true);
  });

  document.getElementById('btn-mic-monitor')?.addEventListener('click', () => {
    if (audioOutputProfile === 'network') {
      toast('Mic monitoring stays off on network speakers to prevent delayed echo. Use a local headset for monitoring.');
      return;
    }
    micMonitorEnabled = !micMonitorEnabled;
    localStorage.setItem('karaoke_mic_monitor_enabled', String(micMonitorEnabled));
    if (audio.micActive) audio.setMicMuted(!micMonitorEnabled);
    updateMicMonitorButton();
  });

  document.getElementById('btn-autodj-toggle')?.addEventListener('click', (e) => {
    autoDjEnabled = !autoDjEnabled;
    localStorage.setItem('karaoke_auto_dj_enabled', String(autoDjEnabled));
    e.currentTarget.classList.toggle('active-toggle', autoDjEnabled);
    e.currentTarget.textContent = autoDjEnabled ? 'Auto-DJ: ON' : 'Auto-DJ Lounge';
    if (autoDjEnabled && (!roomState || !roomState.nowPlaying)) {
      try {
        audio.startIntermission();
        toast('Auto-DJ Lounge music playing between songs!');
      } catch (error) {
        autoDjEnabled = false;
        localStorage.setItem('karaoke_auto_dj_enabled', 'false');
        e.currentTarget.classList.remove('active-toggle');
        e.currentTarget.textContent = 'Auto-DJ Lounge';
        toast(`Auto-DJ unavailable: ${error.message}`);
      }
    } else if (!autoDjEnabled) {
      audio.stopIntermission();
      toast('Auto-DJ Lounge off');
    } else {
      toast('Auto-DJ armed — will play softly when stage is idle');
    }
    renderRoomState();
  });

  document.getElementById('btn-sync-beeps')?.addEventListener('click', () => {
    try {
      audio.playSyncTestBeeps((beat, total) => {
        if (beat >= total) {
          outputPreflightTested = true;
          updatePreflightChecklist();
        }
        showCrowdBanner(beat < total ? `SYNC TEST BEAT ${beat} / ${total}` : 'SYNC HIT! Adjust Lyric Offset until the stage and singer agree.');
      });
    } catch (error) {
      toast(`Sync test unavailable: ${error.message}`);
    }
  });

  document.getElementById('voice-fx-select').addEventListener('change', (e) => {
    try {
      audio.ensureContext();
      audio.setVoiceFx(e.target.value);
      toast(`Voice FX: ${e.target.value}`);
    } catch (error) {
      toast(`Voice FX unavailable: ${error.message}`);
    }
  });
  document.getElementById('mic-vol-slider').addEventListener('input', (e) => {
    audio.setMonitorVolume(e.target.value);
    document.getElementById('mic-vol-label').textContent = `${Math.round(e.target.value * 100)}%`;
  });
  document.getElementById('btn-feedback-guard').addEventListener('click', (e) => {
    audio.setFeedbackGuard(!audio.feedbackGuard);
    e.currentTarget.classList.toggle('active-toggle', audio.feedbackGuard);
  });
  document.getElementById('btn-highnote-safety').addEventListener('click', (e) => {
    audio.highNoteSafety = !audio.highNoteSafety;
    e.currentTarget.classList.toggle('active-toggle', audio.highNoteSafety);
  });
  document.getElementById('btn-auto-duck').addEventListener('click', (e) => {
    audio.autoDucking = !audio.autoDucking;
    e.currentTarget.classList.toggle('active-toggle', audio.autoDucking);
  });
  document.getElementById('btn-beat-toggle').addEventListener('click', (e) => {
    audio.beatEnabled = !audio.beatEnabled;
    e.currentTarget.classList.toggle('active-toggle', audio.beatEnabled);
    e.currentTarget.textContent = `Test Beat: ${audio.beatEnabled ? 'ON' : 'OFF'}`;
    try {
      if (audio.beatEnabled && playing) audio.startBeat(roomState?.nowPlaying?.bpm || 115);
      else audio.stopBeat();
    } catch (error) {
      audio.beatEnabled = false;
      e.currentTarget.classList.remove('active-toggle');
      e.currentTarget.textContent = 'Test Beat: OFF';
      toast(`Test beat unavailable: ${error.message}`);
    }
  });
  document.getElementById('beat-style-select').addEventListener('change', (e) => {
    audio.beatStyle = e.target.value;
    if (playing && audio.beatEnabled) {
      try {
        audio.startBeat(roomState?.nowPlaying?.bpm || 115, e.target.value);
      } catch (error) {
        audio.beatEnabled = false;
        document.getElementById('btn-beat-toggle').classList.remove('active-toggle');
        document.getElementById('btn-beat-toggle').textContent = 'Test Beat: OFF';
        toast(`Test beat unavailable: ${error.message}`);
      }
    }
  });
  document.getElementById('tempo-slider').addEventListener('input', (e) => {
    audio.setTempo(e.target.value);
    document.getElementById('tempo-label').textContent = `${Number(e.target.value).toFixed(2)}x`;
  });
  document.getElementById('key-slider').addEventListener('input', (e) => {
    const applied = audio.setKey(e.target.value);
    document.getElementById('key-label').textContent = `${e.target.value > 0 ? '+' : ''}${e.target.value} st`;
    const note = document.getElementById('key-shift-note');
    if (note) note.textContent = applied
      ? 'Compatible imported audio and synchronized stems use browser pitch shifting; video remains unchanged.'
      : 'Imported-track key shifting is unavailable in this browser; the built-in test beat remains key-shiftable.';
  });
  document.getElementById('vocal-assist-slider').addEventListener('input', (e) => {
    audio.setVocalAssist(Number(e.target.value) / 100);
    document.getElementById('vocal-assist-label').textContent = `${e.target.value}%`;
  });

  // Lag calibration
  const lagSlider = document.getElementById('lag-offset-slider');
  const lagLabel = document.getElementById('lag-offset-label');
  lagSlider.addEventListener('input', () => {
    lagOffsetMs = Number(lagSlider.value);
    localStorage.setItem('karaoke_lyric_offset_ms', String(lagOffsetMs));
    lagLabel.textContent = `${lagOffsetMs >= 0 ? '+' : ''}${lagOffsetMs}ms`;
  });
  document.getElementById('btn-autocalibrate').addEventListener('click', () => {
    if (audioOutputProfile === 'network') {
      toast('Sonos buffering is not measurable from the browser. Play the 4-beat test, then adjust Lyric Offset until the stage and singer agree.');
      return;
    }
    const measured = Math.min(400, Math.max(0, Math.round(((audio.ctx?.baseLatency || 0.02) + (audio.ctx?.outputLatency || 0)) * 1000 / 25) * 25));
    lagOffsetMs = measured;
    lagSlider.value = measured;
    localStorage.setItem('karaoke_lyric_offset_ms', String(measured));
    lagLabel.textContent = `${measured >= 0 ? '+' : ''}${measured}ms`;
    toast(`Measured local output latency: +${measured}ms lyric offset`);
  });

  // Warm-up, Ghost Duet, Highlight Clip, AR Camera
  document.getElementById('btn-warmup').addEventListener('click', () => {
    try {
      audio.playWarmupScale((step, done) => {
        showCrowdBanner(done ? 'Warm-Up Complete — Ready to Sing!' : `Vocal Warm-Up: Sing ${step.note} (${Math.round(step.hz)} Hz)`);
      });
    } catch (error) {
      toast(`Warm-up unavailable: ${error.message}`);
    }
  });

  document.getElementById('btn-ghost-rec').addEventListener('click', (e) => {
    if (!isGhostRecording) {
      if (!requireRecordingConsent()) return;
      try {
        audio.startGhostRecording();
        isGhostRecording = true;
        e.currentTarget.textContent = 'Stop Ghost Rec';
        e.currentTarget.classList.add('btn-coral');
        updateGhostRecordingStatus('Recording Ghost Duet locally… microphone audio is not uploaded.');
        toast('Recording Ghost Duet vocal take...');
      } catch (err) {
        toast(err.message);
      }
    } else {
      audio.stopGhostRecording();
      isGhostRecording = false;
      e.currentTarget.textContent = 'Rec Ghost Layer';
      e.currentTarget.classList.remove('btn-coral');
      updateGhostRecordingStatus('Finalizing local Ghost Duet take…');
      window.setTimeout(() => updateGhostRecordingStatus(), 250);
      toast('Ghost Duet layer saved locally.');
    }
  });
  document.getElementById('btn-ghost-play').addEventListener('click', () => {
    if (!audio.playGhostLayer()) toast('Record a Ghost Duet vocal take first!');
    else toast('Playing Ghost Duet layer');
  });
  document.getElementById('btn-ghost-export').addEventListener('click', () => {
    if (!audio.downloadGhostLayer()) toast('Record a Ghost Duet vocal take first!');
    else toast('Exported the local Ghost Duet .webm take.');
  });
  document.getElementById('btn-ghost-delete').addEventListener('click', () => {
    if (!audio.hasGhostLayer?.()) return;
    if (!confirm('Delete this local Ghost Duet take from this browser tab?')) return;
    audio.clearGhostLayer();
    updateGhostRecordingStatus('Ghost Duet take deleted from this browser tab.');
  });

  document.getElementById('btn-highlight-clip').addEventListener('click', () => {
    const button = document.getElementById('btn-highlight-clip');
    if (isHighlightRecording || !requireRecordingConsent()) return;
    isHighlightRecording = true;
    button.disabled = true;
    button.textContent = 'Recording Highlight…';
    updateHighlightRecordingStatus('Recording a 15-second highlight locally… Nothing is uploaded automatically.');
    try {
      toast('Recording 15s composed Highlight Clip (.webm)...');
      audio.recordHighlightClip(highlightCanvas, 15000, (clip) => {
        isHighlightRecording = false;
        button.disabled = false;
        button.textContent = '15s Highlight · Stage + Audio';
        updateHighlightRecordingStatus(`Highlight stored locally in this browser tab · ${Math.round(clip.size / 1024)} KB. Export or delete it when ready.`);
        toast('Highlight stored locally. Export it when ready.');
      }, (err) => {
        isHighlightRecording = false;
        button.disabled = false;
        button.textContent = '15s Highlight · Stage + Audio';
        updateHighlightRecordingStatus(`Highlight recording failed: ${err.message}`);
        toast(err.message);
      });
    } catch (err) {
      isHighlightRecording = false;
      button.disabled = false;
      button.textContent = '15s Highlight · Stage + Audio';
      updateHighlightRecordingStatus(`Highlight recording failed: ${err.message}`);
      toast(err.message);
    }
  });
  document.getElementById('btn-highlight-export').addEventListener('click', () => {
    if (!audio.downloadHighlightClip?.()) toast('Record a highlight first!');
    else toast('Exported the local Highlight .webm clip.');
  });
  document.getElementById('btn-highlight-delete').addEventListener('click', () => {
    if (!audio.hasHighlightClip?.()) return;
    if (!confirm('Delete this local Highlight clip from this browser tab?')) return;
    audio.clearHighlightClip();
    updateHighlightRecordingStatus('Local Highlight clip deleted from this browser tab.');
  });

  document.getElementById('ar-mode-select').addEventListener('change', async (e) => {
    const mode = e.target.value;
    els.arVideo.className = 'ar-video';
    if (mode === 'off') {
      if (arStream) {
        arStream.getTracks().forEach((t) => t.stop());
        arStream = null;
      }
      els.arVideo.srcObject = null;
      return;
    }
    try {
      if (!arStream) {
        arStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        els.arVideo.srcObject = arStream;
      }
      els.arVideo.classList.add('active', `ar-${mode}`);
      toast(`AR Backdrop: ${mode.toUpperCase()}`);
    } catch {
      e.target.value = 'off';
      toast('Webcam unavailable for AR Camera Backdrop');
    }
  });

  const encoreButton = document.getElementById('btn-toggle-encore');
  const encoreStatus = document.getElementById('encore-status');
  const encoreDifficulty = document.getElementById('encore-difficulty');
  const encoreTapMode = document.getElementById('encore-tap-mode');
  function renderEncoreControls() {
    if (!encoreButton) return;
    encoreButton.textContent = encoreSettings.enabled ? 'Disable Encore' : 'Enable Encore';
    encoreStatus.textContent = encoreSettings.enabled ? `Encore · ${encoreSettings.difficulty}` : 'Traditional';
    encoreStatus.classList.toggle('badge-gold', encoreSettings.enabled);
    encoreDifficulty.value = encoreSettings.difficulty;
    encoreTapMode.checked = encoreSettings.tapMode;
    document.getElementById('encore-live-score')?.classList.toggle('hidden', !encoreSettings.enabled);
    document.getElementById('encore-note-lane')?.classList.toggle('hidden', !encoreSettings.enabled);
  }
  encoreButton?.addEventListener('click', () => {
    encoreSettings = window.SundayRoomEncore.save({ ...encoreSettings, enabled: !encoreSettings.enabled });
    sendWs({ type: 'SET_ENCORE_SETTINGS', ...encoreSettings });
    renderEncoreControls();
    toast(encoreSettings.enabled ? `Encore enabled · ${encoreSettings.difficulty}` : 'Traditional karaoke restored');
  });
  encoreDifficulty?.addEventListener('change', (event) => {
    encoreSettings = window.SundayRoomEncore.save({ ...encoreSettings, difficulty: event.target.value });
    sendWs({ type: 'SET_ENCORE_SETTINGS', ...encoreSettings });
    encoreSession = { score: 0, streak: 0, maxStreak: 0, samples: 0, hits: 0, lastPoints: 0, multiplier: 1, difficulty: encoreSettings.difficulty };
    renderEncoreControls();
  });
  encoreTapMode?.addEventListener('change', (event) => {
    encoreSettings = window.SundayRoomEncore.save({ ...encoreSettings, tapMode: event.target.checked });
    sendWs({ type: 'SET_ENCORE_SETTINGS', ...encoreSettings });
    renderEncoreControls();
    toast(event.target.checked ? 'Encore tap-to-play enabled' : 'Encore microphone scoring enabled');
  });
  renderEncoreControls();
  document.getElementById('encore-note-lane')?.addEventListener('click', () => {
    if (!encoreSettings.enabled || !encoreSettings.tapMode || !playing || !window.SundayRoomEncore) return;
    const activeLine = roomState?.nowPlaying?.lines?.[lastActiveLineIdx];
    if (!activeLine) return;
    const targetHz = activeLine?.targetHz || 392;
    encoreSession = window.SundayRoomEncore.sample(encoreSession, targetHz, targetHz, Boolean(activeLine?.gold || activeLine?.goldNote || activeLine?.doublePoints));
    persistEncoreSession();
    const live = document.getElementById('encore-live-score');
    if (live) live.textContent = `Encore ${encoreSession.score} · x${encoreSession.multiplier} · ${encoreSession.streak} streak`;
    const liveStatus = document.getElementById('encore-live-status');
    if (liveStatus) liveStatus.textContent = `Encore score ${encoreSession.score}, ${encoreSession.streak} streak, ${encoreSession.multiplier} times multiplier.`;
  });
  document.addEventListener('keydown', (event) => {
    if (event.code === 'Space' && encoreSettings.enabled && encoreSettings.tapMode && document.activeElement?.tagName !== 'INPUT') {
      event.preventDefault();
      document.getElementById('encore-note-lane')?.click();
    }
  });

  // Queue & File Import actions
  document.getElementById('btn-host-add-song').addEventListener('click', () => {
    const songId = els.catalogSelect.value;
    if (!songId) return;
    sendWs({ type: 'QUEUE_SONG', songId, singerName: 'TV Stage' });
  });
  document.getElementById('btn-mystery-roulette').addEventListener('click', () => {
    sendWs({ type: 'QUEUE_MYSTERY', singerName: 'Mystery Challenger' });
  });
  document.getElementById('btn-start-medley').addEventListener('click', () => {
    sendWs({ type: 'START_MEDLEY', teamA: 'Team Gold', teamB: 'Team Teal' });
  });
  document.getElementById('btn-load-sample-lrc').addEventListener('click', async () => {
    try {
      const res = await fetch('/api/sample-lrc');
      const lrcText = await res.text();
      sendWs({ type: 'QUEUE_SONG', lrcText, singerName: 'Sample LRC', mode: 'duet', partnerName: 'Crowd' });
      toast('Imported sample-lyrics/party-anthem.lrc (word-by-word karaoke)!');
    } catch {
      toast('Could not load sample LRC');
    }
  });

  document.getElementById('btn-queue-lrc-import').addEventListener('click', () => {
    if (!pendingLrcImport) return;
    sendWs({
      type: 'QUEUE_SONG',
      lrcText: pendingLrcImport.text,
      title: pendingLrcImport.title,
      artist: pendingLrcImport.summary.artist,
      singerName: 'LRC Import'
    });
    const status = document.getElementById('lrc-import-status');
    const preview = document.getElementById('lrc-import-preview');
    const button = document.getElementById('btn-queue-lrc-import');
    if (status) status.textContent = `Queued reviewed lyrics: ${pendingLrcImport.title}`;
    if (preview) preview.classList.add('hidden');
    if (button) button.disabled = true;
    pendingLrcImport = null;
  });

  document.getElementById('lrc-file-input').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    pendingLrcImport = null;
    const status = document.getElementById('lrc-import-status');
    const preview = document.getElementById('lrc-import-preview');
    const button = document.getElementById('btn-queue-lrc-import');
    if (button) button.disabled = true;
    if (preview) {
      preview.classList.add('hidden');
      preview.textContent = '';
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const summary = window.KaraokeLyrics?.summarizeLrc?.(text);
      if (!summary || summary.timedLines === 0) {
        if (status) status.textContent = 'No timed lyric lines found. Choose an authorized .lrc file with [mm:ss] timestamps.';
        return;
      }
      const title = (summary.title || file.name.replace(/\.(lrc|txt)$/i, '')).slice(0, 80);
      pendingLrcImport = { text, title, summary };
      if (status) status.textContent = `Review ready: ${summary.timedLines} timed lines${summary.enhancedWords ? ' · enhanced word timing detected' : ''}. Nothing is queued yet.`;
      if (preview) {
        preview.textContent = [
          `${title}${summary.artist ? ` — ${summary.artist}` : ''}`,
          ...summary.sampleLines.map((line, index) => `${index + 1}. ${line}`),
          'Confirm the title and lyric samples before queueing.'
        ].join('\n');
        preview.style.whiteSpace = 'pre-wrap';
        preview.classList.remove('hidden');
      }
      if (button) button.disabled = false;
    };
    reader.onerror = () => {
      if (status) status.textContent = 'The lyric file could not be read. Try another local .lrc file.';
    };
    reader.readAsText(file);
  });

  // On-Demand yt-dlp Downloader
  function renderYouTubeResults(container, results, inputEl) {
    if (!container) return;
    container.innerHTML = results.length ? results.map((result) => `
      <button type="button" class="btn btn-sm btn-ghost" data-youtube-url="${encodeURIComponent(result.url)}" style="display:block;width:100%;text-align:left;margin-top:4px;">${escapeHtml(result.title)}${result.uploader ? ` · ${escapeHtml(result.uploader)}` : ''}</button>`).join('') : '<div class="text-xs text-dim">No YouTube results found.</div>';
    container.querySelectorAll('[data-youtube-url]').forEach((button) => button.addEventListener('click', () => {
      inputEl.value = decodeURIComponent(button.dataset.youtubeUrl || '');
      container.innerHTML = '<div class="text-xs text-dim">Selected result. Press Get to download and queue it.</div>';
      inputEl.focus();
    }));
  }

  document.getElementById('btn-youtube-search')?.addEventListener('click', async () => {
    const inputEl = document.getElementById('ytdlp-input');
    const container = document.getElementById('youtube-search-results');
    const query = (inputEl?.value || '').trim();
    if (!query) return toast('Enter a song or artist to search YouTube');
    container.textContent = 'Searching YouTube…';
    try {
      const res = await fetch(`/api/downloader/search?q=${encodeURIComponent(query)}`, { headers: { 'X-SundayRoom-Session': sessionToken } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'YouTube search failed');
      renderYouTubeResults(container, data.results || [], inputEl);
    } catch (error) {
      container.textContent = error.message;
      toast(error.message);
    }
  });

  async function checkYtDlpStatus() {
    const badge = document.getElementById('ytdlp-status-badge');
    if (!badge) return;
    try {
      const res = await fetch('/api/downloader/status');
      const data = await res.json();
      if (data.available) {
        badge.textContent = 'Ready';
        badge.className = 'badge badge-teal';
      } else {
        badge.textContent = 'Install yt-dlp';
        badge.className = 'badge';
      }
    } catch {}
  }

  document.getElementById('btn-ytdlp-fetch')?.addEventListener('click', async () => {
    const inputEl = document.getElementById('ytdlp-input');
    const progEl = document.getElementById('ytdlp-progress-label');
    const btn = document.getElementById('btn-ytdlp-fetch');
    const cancelBtn = document.getElementById('btn-ytdlp-cancel');
    const queryOrUrl = (inputEl?.value || '').trim();
    if (!queryOrUrl) return toast('Enter a karaoke search or video URL');

    btn.disabled = true;
    let activeJobId = '';
    if (cancelBtn) cancelBtn.classList.remove('hidden');
    const cancelDownload = async () => {
      if (!activeJobId) return;
      cancelBtn.disabled = true;
      try {
        await fetch(`/api/downloader/${encodeURIComponent(activeJobId)}`, {
          method: 'DELETE',
          headers: { 'X-SundayRoom-Session': sessionToken }
        });
      } catch {}
    };
    cancelBtn?.addEventListener('click', cancelDownload, { once: true });
    if (progEl) progEl.textContent = 'Starting yt-dlp download...';
    try {
      const res = await fetch('/api/downloader/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SundayRoom-Session': sessionToken },
        body: JSON.stringify({
          queryOrUrl,
          mode: 'video',
          roomCode: roomState?.code || '',
          singerName: 'TV Stage',
          autoQueue: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Download failed');
      const jobId = data.jobId;
      activeJobId = jobId;
      for (let i = 0; i < 120; i++) {
        await new Promise((r) => setTimeout(r, 1200));
        const stRes = await fetch(`/api/downloader/${encodeURIComponent(jobId)}`, { headers: { 'X-SundayRoom-Session': sessionToken } });
        const job = await stRes.json();
        if (progEl) progEl.textContent = `Downloading: ${job.progress || 0}%`;
        if (job.status === 'ready') {
          if (progEl) progEl.textContent = `Added to songs/ & queued: ${job.title}`;
          if (inputEl) inputEl.value = '';
          toast(`Downloaded & queued: ${job.title}`);
          btn.disabled = false;
          if (cancelBtn) {
            cancelBtn.classList.add('hidden');
            cancelBtn.disabled = false;
          }
          return;
        }
        if (job.status === 'cancelled') throw new Error(job.error || 'Download cancelled');
        if (job.status === 'error') throw new Error(job.error || 'yt-dlp failed');
      }
      throw new Error('Download timed out');
    } catch (err) {
      if (progEl) progEl.textContent = err.message;
      toast(err.message);
      btn.disabled = false;
      if (cancelBtn) {
        cancelBtn.classList.add('hidden');
        cancelBtn.disabled = false;
      }
    }
  });

  const stemBtn = document.getElementById('btn-separate-stems');
  const stemCancelBtn = document.getElementById('btn-cancel-stems');
  const stemStatus = document.getElementById('stem-status-label');
  let activeStemJobId = '';
  let stemCancelRequested = false;

  function setStemCancelVisible(visible) {
    if (!stemCancelBtn) return;
    stemCancelBtn.classList.toggle('hidden', !visible);
    stemCancelBtn.disabled = !visible;
  }

  // TV Lyric Font Size slider (persisted across reloads)
  const lyricScaleSlider = document.getElementById('lyric-scale-slider');
  const lyricScaleLabel = document.getElementById('lyric-scale-label');
  const savedScale = localStorage.getItem('karaoke_lyric_scale');
  if (savedScale && lyricScaleSlider) {
    lyricScaleSlider.value = savedScale;
    document.documentElement.style.setProperty('--lyric-scale', savedScale);
    if (lyricScaleLabel) lyricScaleLabel.textContent = `${Math.round(Number(savedScale) * 100)}%`;
  }
  lyricScaleSlider?.addEventListener('input', (e) => {
    const val = e.target.value;
    document.documentElement.style.setProperty('--lyric-scale', val);
    localStorage.setItem('karaoke_lyric_scale', val);
    if (lyricScaleLabel) lyricScaleLabel.textContent = `${Math.round(Number(val) * 100)}%`;
  });

  // Local songs/ library rescan & quick add
  document.getElementById('btn-rescan-library')?.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/library/rescan', { method: 'POST', headers: { 'X-SundayRoom-Session': sessionToken } });
      const data = await res.json();
      localLibrary = data.tracks || [];
      renderLocalLibrary();
      toast(`Scanned songs/: found ${localLibrary.length} track${localLibrary.length === 1 ? '' : 's'}`);
    } catch {
      toast('Could not rescan local songs/ folder');
    }
  });
  document.getElementById('host-library-list')?.addEventListener('click', (e) => {
    const libId = e.target.getAttribute('data-lib-queue');
    if (libId) sendWs({ type: 'QUEUE_SONG', libraryId: libId, singerName: 'TV Stage' });
  });

  document.getElementById('audio-file-input').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    loadedBackingFile = file;
    activeLocalLibraryId = null;
    const backingAudio = audio.loadBackingTrack(file);
    bindMediaError(backingAudio, 'imported audio');
    stemBtn.disabled = false;
    stemStatus.textContent = 'Ready to separate';
    toast(`Loaded backing track: ${file.name}`);
  });

  stemBtn.addEventListener('click', async () => {
    if (!loadedBackingFile && !activeLocalLibraryId) return;
    stemBtn.disabled = true;
    setStemCancelVisible(false);
    stemCancelRequested = false;
    stemStatus.textContent = 'Separating stems...';
    try {
      const res = loadedBackingFile
        ? await fetch('/api/stems/separate', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'X-Filename': loadedBackingFile.name,
              'X-SundayRoom-Session': sessionToken
            },
            body: loadedBackingFile
          })
        : await fetch('/api/stems/separate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-SundayRoom-Session': sessionToken },
            body: JSON.stringify({ libraryId: activeLocalLibraryId })
          });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Upload failed');
      }
      const { jobId } = await res.json();
      activeStemJobId = jobId;
      setStemCancelVisible(true);

      // Poll stem job status
      for (let attempt = 0; attempt < 90; attempt++) {
        await new Promise((r) => setTimeout(r, 1000));
        const stRes = await fetch(`/api/stems/${encodeURIComponent(jobId)}`, { headers: { 'X-SundayRoom-Session': sessionToken } });
        const job = await stRes.json();
        if (job.status === 'ready') {
          audio.loadSeparatedStems(job.vocalsUrl, job.instrumentalUrl);
          audio.beatEnabled = false;
          document.getElementById('btn-beat-toggle').classList.remove('active-toggle');
          document.getElementById('btn-beat-toggle').textContent = 'Test Beat: OFF';
          stemStatus.textContent = `Stems live (${job.engine})`;
          toast(`Separated vocals + instrumental via ${job.engine}! Use Vocal Assist slider.`);
          stemBtn.disabled = false;
          return;
        }
        if (job.status === 'cancelled') {
          stemStatus.textContent = 'Separation cancelled';
          return;
        }
        if (job.status === 'error') {
          throw new Error(job.error || 'Stem worker failed');
        }
      }
      throw new Error('Stem separation timed out');
    } catch (err) {
      stemStatus.textContent = stemCancelRequested ? 'Separation cancelled' : 'Separation failed';
      if (!stemCancelRequested) toast(`Stem error: ${err.message}`);
    } finally {
      activeStemJobId = '';
      stemCancelRequested = false;
      setStemCancelVisible(false);
      stemBtn.disabled = false;
    }
  });

  stemCancelBtn?.addEventListener('click', async () => {
    if (!activeStemJobId) return;
    stemCancelRequested = true;
    stemCancelBtn.disabled = true;
    stemStatus.textContent = 'Cancelling stem job...';
    try {
      const res = await fetch(`/api/stems/${encodeURIComponent(activeStemJobId)}`, {
        method: 'DELETE',
        headers: { 'X-SundayRoom-Session': sessionToken }
      });
      if (!res.ok) throw new Error('Cancellation failed');
    } catch (err) {
      stemCancelRequested = false;
      stemCancelBtn.disabled = false;
      stemStatus.textContent = err.message;
    }
  });

  // Queue approval & removal delegation
  els.pendingList.addEventListener('click', (e) => {
    const approveId = e.target.getAttribute('data-approve');
    const rejectId = e.target.getAttribute('data-reject');
    if (approveId) sendWs({ type: 'APPROVE_SONG', queueId: approveId });
    if (rejectId) sendWs({ type: 'REJECT_SONG', queueId: rejectId });
  });
  els.queueList.addEventListener('click', (e) => {
    const remId = e.target.getAttribute('data-remove');
    if (remId) sendWs({ type: 'REMOVE_QUEUED_SONG', queueId: remId });
  });

  // Vibe & Modes bindings
  els.vibeSelect.addEventListener('change', (e) => sendWs({ type: 'SET_VIBE', vibe: e.target.value }));
  document.getElementById('btn-toggle-approval').addEventListener('click', () => sendWs({ type: 'TOGGLE_APPROVAL' }));
  document.getElementById('btn-toggle-mc').addEventListener('click', () => sendWs({ type: 'TOGGLE_MC_STYLE' }));
  document.getElementById('btn-toggle-blind').addEventListener('click', () => sendWs({ type: 'TOGGLE_BLIND_AUDITION' }));
  document.getElementById('btn-toggle-hotpotato').addEventListener('click', () => sendWs({ type: 'TOGGLE_HOT_POTATO' }));
  document.getElementById('btn-toggle-acappella').addEventListener('click', () => sendWs({ type: 'TOGGLE_ACAPPELLA' }));
  document.getElementById('btn-toggle-bilingual').addEventListener('click', () => sendWs({ type: 'TOGGLE_BILINGUAL' }));
  document.getElementById('btn-toggle-sip').addEventListener('click', () => sendWs({ type: 'TOGGLE_SIP' }));
  document.getElementById('btn-toggle-cozy').addEventListener('click', () => sendWs({ type: 'TOGGLE_COZY_MODE' }));
  document.getElementById('btn-save-gift').addEventListener('click', () => {
    giftPreviewed = false;
    sendWs({
      type: 'SET_GIFT_MODE',
      enabled: true,
       honoreeName: document.getElementById('gift-honoree-name').value.trim(),
      honoreeAvatar: document.getElementById('gift-honoree-avatar').value,
      welcome: document.getElementById('gift-welcome').value.trim(),
      dedication: document.getElementById('gift-dedication').value.trim(),
      countdownSec: Number(document.getElementById('gift-countdown').value) || 0
    });
    toast('Gift setup saved privately.');
  });
  document.getElementById('btn-reveal-gift').addEventListener('click', () => {
    if (confirm('Reveal the Christmas welcome and dedication to every guest?')) sendWs({ type: 'REVEAL_GIFT' });
  });
  document.getElementById('btn-preview-gift').addEventListener('click', () => {
    const preview = document.getElementById('gift-preview');
    if (!preview) return;
    const name = document.getElementById('gift-honoree-name').value.trim() || 'Guest of Honor';
    const welcome = document.getElementById('gift-welcome').value.trim() || 'Tonight is your stage.';
    const dedication = document.getElementById('gift-dedication').value.trim() || 'A song chosen especially for you.';
    const planned = Array.isArray(giftState.secretQueue) ? giftState.secretQueue : [];
     const avatar = document.getElementById('gift-honoree-avatar')?.value || '🎁';
     preview.innerHTML = `<strong>${escapeHtml(avatar)} Private preview for ${escapeHtml(name)}</strong><div class="mt-sm">${escapeHtml(welcome)}</div><div class="text-xs text-muted mt-sm">${escapeHtml(dedication)}</div><div class="text-xs text-dim mt-sm">${planned.length ? `${planned.length} private song${planned.length === 1 ? '' : 's'} planned.` : 'No private songs planned yet.'} Nothing is revealed by preview.</div>`;
    preview.classList.remove('hidden');
    giftPreviewed = true;
    updatePreflightChecklist();
  });
  ['gift-honoree-name', 'gift-welcome', 'gift-dedication', 'gift-countdown'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', () => {
      giftPreviewed = false;
      updatePreflightChecklist();
    });
  });
  document.getElementById('gift-honoree-avatar')?.addEventListener('change', () => {
    giftPreviewed = false;
    updatePreflightChecklist();
  });
  document.getElementById('btn-add-gift-song').addEventListener('click', () => {
    const songId = els.giftSongSelect?.value;
    const mode = document.getElementById('gift-song-mode')?.value === 'duet' ? 'duet' : 'single';
    const partnerName = document.getElementById('gift-song-partner')?.value.trim() || '';
    const dedication = document.getElementById('gift-song-dedication')?.value.trim() || '';
    if (songId) sendWs({ type: 'ADD_GIFT_SONG', songId, mode, partnerName, dedication });
  });
  document.getElementById('btn-clear-gift-queue').addEventListener('click', () => {
    if (confirm('Clear the private Our Songs setlist?')) sendWs({ type: 'CLEAR_GIFT_QUEUE' });
  });
  document.getElementById('btn-reveal-gift-queue').addEventListener('click', () => {
    if (confirm('Reveal and queue the private Our Songs setlist for guests?')) sendWs({ type: 'REVEAL_GIFT_QUEUE' });
  });
  document.getElementById('btn-start-christmas').addEventListener('click', () => {
    const checks = getPreflightChecks();
    const missing = Object.keys(checks).filter((key) => !checks[key]).map((key) => PREFLIGHT_LABELS[key]);
    if (missing.length > 0) {
      toast(`Finish preflight first: ${missing.join(' · ')}`);
      updatePreflightChecklist();
      return;
    }
    sendWs({ type: 'SET_VIBE', vibe: 'christmas' });
    sendWs({ type: 'TOGGLE_COZY_MODE', enabled: true });
    sendWs({ type: 'TOGGLE_APPROVAL', enabled: true });
    toast('Christmas Night started: Cozy mode and request approval are on.');
  });
  document.getElementById('btn-toggle-crowd')?.addEventListener('click', () => sendWs({ type: 'TOGGLE_CROWD_EVENTS' }));
  document.getElementById('btn-role-swap').addEventListener('click', () => sendWs({ type: 'ROLE_SWAP' }));
  document.getElementById('btn-spin-hotpotato').addEventListener('click', () => sendWs({ type: 'SPIN_HOT_POTATO' }));
  document.getElementById('btn-clear-madlibs').addEventListener('click', () => sendWs({ type: 'CLEAR_MADLIBS' }));
  document.getElementById('btn-send-callout').addEventListener('click', () => {
    const inp = document.getElementById('callout-input');
    if (inp.value.trim()) {
      sendWs({ type: 'CALLOUT_PROMPT', prompt: inp.value.trim() });
      inp.value = '';
    }
  });
  document.getElementById('btn-refresh-battle').addEventListener('click', refreshCrossRoomBattle);
  document.getElementById('btn-reset-hall-of-fame').addEventListener('click', resetHallOfFame);
  document.getElementById('btn-start-lyric-challenge').addEventListener('click', () => {
    const songId = document.getElementById('lyric-challenge-song')?.value || roomState?.nowPlaying?.id || '';
    lyricChallengeSummary = '';
    sendWs({ type: 'START_LYRIC_CHALLENGE', songId, durationSec: 20 });
  });
  document.getElementById('btn-end-lyric-challenge').addEventListener('click', () => {
    sendWs({ type: 'END_LYRIC_CHALLENGE' });
  });
  document.getElementById('btn-start-trivia').addEventListener('click', () => {
    triviaSummary = '';
    sendWs({ type: 'START_TRIVIA_ROUND', durationSec: 20 });
  });
  document.getElementById('btn-start-music-trivia')?.addEventListener('click', () => {
    triviaSummary = '';
    sendWs({ type: 'START_TRIVIA_ROUND', category: 'music', durationSec: 20 });
  });
  document.getElementById('btn-end-trivia').addEventListener('click', () => {
    sendWs({ type: 'END_TRIVIA_ROUND' });
  });

  // Concert Fullscreen & Wrap-Up Modal controls
  function toggleConcertMode() {
    els.shell.classList.toggle('concert-mode');
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (els.shell.classList.contains('concert-mode')) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }
  document.getElementById('btn-concert-mode').addEventListener('click', toggleConcertMode);

  document.getElementById('btn-close-wrapup').addEventListener('click', () => els.wrapupModal.classList.add('hidden'));
  document.getElementById('btn-download-cover').addEventListener('click', downloadSingleCoverPng);
  document.getElementById('btn-favorite-moment').addEventListener('click', () => {
    if (!latestWrapup?.queueId) return;
    sendWs({
      type: 'MARK_FAVORITE',
      queueId: latestWrapup.queueId,
      favorite: latestWrapup.favoriteMoment !== true
    });
  });
  document.getElementById('btn-wrapup-next').addEventListener('click', () => {
    els.wrapupModal.classList.add('hidden');
    sendWs({ type: 'ADVANCE_SONG', skipRecord: true });
  });

  // Keyboard shortcuts: F, Space, N, M
  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (e.code === 'Space') {
      e.preventDefault();
      togglePlayPause();
    } else if (e.key.toLowerCase() === 'f') {
      toggleConcertMode();
    } else if (e.key.toLowerCase() === 'n') {
      sendWs({ type: 'ADVANCE_SONG' });
    } else if (e.key.toLowerCase() === 'm') {
      toggleMic();
    }
  });

  // Bootstrap LAN IP + HTTPS port + yt-dlp status + Hall of Fame + WS + render loop
  loadAudioTimingSettings();
  updateHighlightRecordingStatus();
  fetch('/api/health').then((r) => r.json()).then((d) => {
    guestLinkConfig = { lanIp: d.lanIp, guestOrigin: d.guestOrigin };
    if (d.httpsPort) serverHttpsPort = d.httpsPort;
    updateSecureContextBanner();
    if (roomState) updateQr(roomState.code);
  }).catch(() => {});

  checkYtDlpStatus();
  refreshHallOfFame();
  connectWs();
  requestAnimationFrame(tickStage);
})();

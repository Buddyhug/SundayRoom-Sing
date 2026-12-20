/**
 * karaoke-mvp v10.0 Gold Edition — Mobile Guest Remote Controller
 */
(function () {
  'use strict';

  let ws = null;
  let roomState = null;
  let catalog = [];
  let localLibrary = [];
  let favoritesOnly = false;
  let localOnly = false;
  let duetOnly = false;
  let cooldownUntil = 0;
  let sessionToken = localStorage.getItem('sundayroom.sing.guest.token') || '';
  let activeLyricChallenge = null;
  let lyricChallengeAnsweredRoundId = '';
  let lyricChallengeResultText = '';
  let activeTrivia = null;
  let triviaAnsweredRoundId = '';
  let triviaResultText = '';
  let triviaExpiryTimer = null;
  let giftCountdownTimer = null;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  const maxReconnectAttempts = 5;

  let guestId = localStorage.getItem('karaoke_guest_id');
  if (!guestId) {
    guestId = 'g_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    localStorage.setItem('karaoke_guest_id', guestId);
  }

  let profile = {
    guestId,
    displayName: localStorage.getItem('karaoke_guest_name') || '',
    avatar: localStorage.getItem('karaoke_guest_avatar') || '🎤',
    badgeColor: localStorage.getItem('karaoke_guest_color') || 'gold',
    favorites: [],
    preferredTempo: 1.0,
    preferredKey: 0,
    vocalRange: null
  };

  let currentCode = new URLSearchParams(window.location.search).get('room')
    || localStorage.getItem('karaoke_last_room')
    || '';

  // Local mini Web Audio click feedback for rhythm pads
  let padCtx = null;
  function localPadClick(inst) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!padCtx) padCtx = new AC();
      if (padCtx.state === 'suspended') padCtx.resume();
      const osc = padCtx.createOscillator();
      const g = padCtx.createGain();
      osc.frequency.value = inst === 'cowbell' ? 560 : inst === 'tambourine' ? 1400 : 320;
      g.gain.setValueAtTime(0.1, padCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, padCtx.currentTime + 0.08);
      osc.connect(g);
      g.connect(padCtx.destination);
      osc.start();
      osc.stop(padCtx.currentTime + 0.09);
    } catch {}
    if (navigator.vibrate) navigator.vibrate(25);
  }

  const els = {
    joinScreen: document.getElementById('join-screen'),
    remoteScreen: document.getElementById('remote-screen'),
    codeInput: document.getElementById('join-code-input'),
    nameInput: document.getElementById('join-name-input'),
    joinError: document.getElementById('join-error'),
    recoveryPanel: document.getElementById('guest-connection-recovery'),
    recoveryMessage: document.getElementById('guest-connection-recovery-message'),
    recoverySnapshot: document.getElementById('guest-connection-recovery-snapshot'),
    retryConnection: document.getElementById('btn-guest-retry-connection'),
    hdrCode: document.getElementById('hdr-room-code'),
    hdrName: document.getElementById('hdr-guest-name'),
    hdrNowPlaying: document.getElementById('hdr-now-playing'),
    hdrEncoreStatus: document.getElementById('hdr-encore-status'),
    hdrPoints: document.getElementById('hdr-points'),
    cozyBanner: document.getElementById('cozy-mode-banner'),
    giftWelcomeCard: document.getElementById('gift-welcome-card'),
    giftWelcomeTitle: document.getElementById('gift-welcome-title'),
    giftWelcomeMessage: document.getElementById('gift-welcome-message'),
    giftWelcomeDedication: document.getElementById('gift-welcome-dedication'),
    giftWelcomeCountdown: document.getElementById('gift-welcome-countdown'),
    catalogSearch: document.getElementById('catalog-search'),
    catalogList: document.getElementById('catalog-list'),
    queueList: document.getElementById('guest-queue-list'),
    queueCount: document.getElementById('guest-queue-count'),
    cooldownBadge: document.getElementById('cooldown-badge'),
    turnChairBtn: document.getElementById('btn-turn-chair'),
    hotPotatoOverlay: document.getElementById('hotpotato-overlay'),
    lyricChallengePanel: document.getElementById('lyric-challenge-panel'),
    lyricChallengeCount: document.getElementById('lyric-challenge-count'),
    lyricChallengeSource: document.getElementById('lyric-challenge-source'),
    lyricChallengePrompt: document.getElementById('lyric-challenge-prompt'),
    lyricChallengeChoices: document.getElementById('lyric-challenge-choices'),
    lyricChallengeStatus: document.getElementById('lyric-challenge-status'),
    triviaPanel: document.getElementById('trivia-panel'),
    triviaTitle: document.getElementById('trivia-title'),
    triviaCount: document.getElementById('trivia-count'),
    triviaQuestion: document.getElementById('trivia-question'),
    triviaChoices: document.getElementById('trivia-choices'),
    triviaStatus: document.getElementById('trivia-status')
  };

  els.codeInput.value = currentCode.toUpperCase();
  els.nameInput.value = profile.displayName;
  document.getElementById('prof-guest-id').textContent = guestId;

  function toast(msg) {
    const stack = document.getElementById('toast-stack');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function sendWs(payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  function updateRecoverySnapshot() {
    if (!els.recoverySnapshot) return;
    const code = currentCode || roomState?.code || '';
    const nowPlaying = roomState?.nowPlaying;
    const stage = nowPlaying?.title
      ? `Last stage: ${nowPlaying.title}${nowPlaying.singerName ? ` · ${nowPlaying.singerName}` : ''}`
      : '';
    const details = [code ? `Room ${code}` : '', stage].filter(Boolean);
    els.recoverySnapshot.textContent = details.length ? `Saved snapshot · ${details.join(' · ')}` : '';
    els.recoverySnapshot.classList.toggle('hidden', !details.length);
  }

  function showRecovery(message = '') {
    if (!els.recoveryPanel) return;
    els.recoveryMessage.textContent = message || 'Ask the host to start SundayRoom on the same network, then retry.';
    updateRecoverySnapshot();
    els.recoveryPanel.classList.remove('hidden');
  }

  function hideRecovery() {
    els.recoveryPanel?.classList.add('hidden');
  }

  function scheduleReconnect() {
    if (reconnectTimer || reconnectAttempts >= maxReconnectAttempts || !currentCode || !profile.displayName) return;
    reconnectAttempts += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectAndJoin(currentCode, profile.displayName);
    }, 2500);
  }

  function describeDuetFit(song) {
    if (!song || song.duetFriendly !== true) return null;
    const range = profile.vocalRange;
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

  function renderCatalog() {
    const q = (els.catalogSearch.value || '').trim().toLowerCase();
    const favSet = new Set(profile.favorites || []);
    const combined = [
      ...localLibrary.map((t) => ({ ...t, isLocal: true })),
      ...catalog
    ];
    const filtered = combined.filter((s) => {
      if (localOnly && !s.isLocal) return false;
      if (favoritesOnly && !favSet.has(s.id)) return false;
      if (duetOnly && s.duetFriendly !== true) return false;
      if (!q) return true;
      return `${s.title} ${s.artist} ${s.genre} ${s.language || ''}`.toLowerCase().includes(q);
    });

    if (filtered.length === 0) {
      els.catalogList.innerHTML = localOnly
        ? '<div class="text-sm text-dim mt-sm">No local PC tracks yet. Drop MP3/MP4/CD+G files into the PC\'s songs/ folder!</div>'
        : '<div class="text-sm text-dim mt-sm">No songs match your search.</div>';
      return;
    }

    const tones = ['', 'teal', 'coral'];
    els.catalogList.innerHTML = filtered.map((s, idx) => {
      const isFav = favSet.has(s.id);
      const initials = (s.title || 'KM').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
      const tone = s.bilingual ? 'teal' : tones[idx % tones.length];
      const duetFit = describeDuetFit(s);
      return `
        <div class="song-row">
          <div class="flex items-center gap-sm" style="min-width:0;flex:1;">
            <div class="song-monogram ${tone}">${escapeHtml(initials)}</div>
            <div style="min-width:0;">
              <div>
                <strong>${escapeHtml(s.title)}</strong>
                ${s.isLocal ? `<span class="badge badge-gold" style="margin-left:4px;">${s.hasCdg ? 'CD+G' : `LOCAL ${(s.mediaType || 'AUDIO').toUpperCase()}`}</span>` : ''}
                ${s.bilingual ? `<span class="badge badge-teal" style="margin-left:4px;">${escapeHtml(s.language || 'Bilingual')}</span>` : ''}
                ${duetFit ? `<span class="badge badge-teal duet-fit-badge" title="${escapeHtml(duetFit.detail)}" style="margin-left:4px;">${escapeHtml(duetFit.label)}</span>` : ''}
              </div>
              <div class="text-xs text-muted">${escapeHtml(s.artist)} · ${escapeHtml(s.genre)}${s.isLocal ? (s.hasLrc ? ' · Synced LRC' : '') : ` · ${s.bpm} BPM`}</div>
            </div>
          </div>
          <div class="flex gap-xs items-center">
            <button class="btn btn-sm ${isFav ? 'active-toggle' : ''}" data-fav="${s.id}" aria-label="${isFav ? 'Remove from favorites' : 'Add to favorites'}" aria-pressed="${isFav}">${isFav ? '★' : '☆'}</button>
            <button class="btn btn-sm btn-gold" data-queue="${s.id}">Request</button>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderRoom() {
    if (!roomState) return;
    document.documentElement.setAttribute('data-vibe', roomState.vibe || 'gold');
    els.hdrCode.textContent = roomState.code;
    const me = roomState.guests?.[guestId];
    const myAvatar = me?.avatar || profile.avatar || '🎤';
    els.hdrName.textContent = `${myAvatar} ${me ? me.name : profile.displayName || 'Guest'}`;
    els.hdrPoints.textContent = `${me ? me.points : 0} pts`;
    const encore = roomState.settings?.encore;
    const encoreStatus = encore?.enabled ? `Encore is on · ${encore.difficulty || 'Normal'}${encore.tapMode ? ' · tap mode' : ''}` : '';
    if (els.hdrEncoreStatus.textContent !== encoreStatus) els.hdrEncoreStatus.textContent = encoreStatus;

    if (roomState.nowPlaying) {
      els.hdrNowPlaying.textContent = `Now: ${roomState.nowPlaying.title} (${roomState.nowPlaying.singerAvatar || '🎤'} ${roomState.nowPlaying.singerName})`;
    } else {
      els.hdrNowPlaying.textContent = 'Stage open — queue the next song!';
    }

    const partnerPicker = document.getElementById('queue-partner-picker');
    const partnerInput = document.getElementById('queue-partner-input');
    if (partnerPicker && partnerInput) {
      const currentPartner = partnerInput.value.trim();
      const onlineGuests = Object.values(roomState.guests || {})
        .filter((guest) => guest?.online === true && guest.guestId && guest.guestId !== guestId && guest.name)
        .sort((left, right) => String(left.name).localeCompare(String(right.name)))
        .slice(0, 24);
      partnerPicker.innerHTML = `<option value="">Choose a singer currently in the room…</option>${onlineGuests.map((guest) => `<option value="${escapeHtml(guest.name)}">${escapeHtml(guest.name)}</option>`).join('')}`;
      partnerPicker.value = onlineGuests.some((guest) => guest.name === currentPartner) ? currentPartner : '';
    }

    // Blind Audition chair button visibility
    const cozyMode = roomState.settings?.cozyMode === true;
    els.cozyBanner?.classList.toggle('hidden', !cozyMode);
    if (giftCountdownTimer) {
      clearTimeout(giftCountdownTimer);
      giftCountdownTimer = null;
    }
    const gift = roomState.gift;
    if (gift?.revealed && els.giftWelcomeCard) {
      els.giftWelcomeCard.classList.remove('hidden');
      els.giftWelcomeTitle.textContent = `${gift.honoreeAvatar || '🎁'} Tonight is your stage${gift.honoreeName ? `, ${gift.honoreeName}` : ''}.`;
      els.giftWelcomeMessage.textContent = gift.welcome || '';
      els.giftWelcomeDedication.textContent = gift.dedication || '';
      const remaining = Math.max(0, Math.ceil((Number(gift.countdownEndsAt || 0) - Date.now()) / 1000));
      els.giftWelcomeCountdown.classList.toggle('hidden', remaining <= 0);
      els.giftWelcomeCountdown.textContent = remaining > 0 ? `Opening in ${remaining}…` : '';
      if (remaining > 0) giftCountdownTimer = setTimeout(() => renderRoom(), Math.min(1000, remaining * 1000));
    } else {
      els.giftWelcomeCard?.classList.add('hidden');
    }
    els.turnChairBtn.classList.toggle('hidden', !roomState.settings?.blindAudition || cozyMode);
    renderLyricChallenge(roomState.lyricChallenge);
    renderTrivia(roomState.triviaChallenge);

    const crowdEnabled = roomState.settings?.crowdEventsEnabled !== false;
    document.querySelectorAll('.fx-card[data-event], #reaction-cannon .reaction-btn, .rhythm-pad, #btn-choir-swell, #btn-guest-roleswap, [data-cozy-competitive]').forEach((button) => {
      const blockedByCozy = cozyMode && (button.classList.contains('sabotage') || button.id === 'btn-guest-roleswap' || button.hasAttribute('data-cozy-competitive'));
      button.disabled = !crowdEnabled || blockedByCozy;
      button.title = blockedByCozy
        ? 'Christmas Cozy mode keeps the room supportive.'
        : crowdEnabled ? '' : 'Crowd effects are disabled by the host.';
      button.setAttribute('aria-disabled', (!crowdEnabled || blockedByCozy) ? 'true' : 'false');
    });

    // Queue list
    const q = roomState.queue || [];
    const pending = roomState.pendingQueue || [];
    els.queueCount.textContent = `${q.length} queued${pending.length ? ` · ${pending.length} pending` : ''}`;

    const rows = [
      ...q.map((item, i) => `
        <div class="song-row">
          <div>
            <span class="mono text-xs" style="color:var(--gold);">#${i + 1}</span>
            <strong>${item.mystery ? '??? Mystery Track' : escapeHtml(item.title)}</strong>
            <div class="text-xs text-muted">${escapeHtml(item.singerAvatar || '🎤')} ${escapeHtml(item.singerName)}${item.partnerName ? ` &amp; ${escapeHtml(item.partnerName)}` : ''}</div>
          </div>
          <span class="badge">${(item.mode || 'single').toUpperCase()}</span>
        </div>
      `),
      ...pending.map((item) => `
        <div class="song-row" style="border-color:rgba(242,95,92,0.35);">
          <div>
            <strong>${escapeHtml(item.title)}</strong>
            <div class="text-xs text-muted">${escapeHtml(item.singerAvatar || '🎤')} ${escapeHtml(item.singerName)}</div>
          </div>
          <span class="badge badge-coral">Pending</span>
        </div>
      `)
    ];
    const ownPosition = q.findIndex((item) => item.guestId === guestId);
    const ownPending = pending.some((item) => item.guestId === guestId);
    const fairness = ownPosition >= 0
      ? `<div class="panel-sm" style="border-color:rgba(78,205,196,0.35);margin-bottom:8px;"><strong>Fair rotation:</strong> your next song is #${ownPosition + 1} of ${q.length}.</div>`
      : ownPending
        ? '<div class="panel-sm" style="border-color:rgba(242,95,92,0.35);margin-bottom:8px;"><strong>Fair rotation:</strong> your request is waiting for host approval.</div>'
        : '<div class="text-xs text-dim" style="margin-bottom:8px;">Fair rotation keeps singers interleaved.</div>';
    els.queueList.innerHTML = fairness + (rows.length ? rows.join('') : '<div class="text-xs text-dim">Queue is empty.</div>');
    renderCatalog();
  }

  function renderLyricChallenge(challenge) {
    if (!els.lyricChallengePanel || !els.lyricChallengeChoices) return;
    activeLyricChallenge = challenge || null;
    if (!challenge) {
      els.lyricChallengePanel.classList.add('hidden');
      return;
    }
    els.lyricChallengePanel.classList.remove('hidden');
    els.lyricChallengeSource.textContent = challenge.sourceTitle ? `From ${challenge.sourceTitle}` : 'Party round';
    els.lyricChallengePrompt.textContent = challenge.prompt || 'Choose the next lyric.';
    els.lyricChallengeCount.textContent = `${challenge.answeredCount || 0} answered`;
    const answered = lyricChallengeAnsweredRoundId === challenge.roundId;
    els.lyricChallengeStatus.textContent = answered
      ? lyricChallengeResultText || 'Answer submitted.'
      : 'Choose one answer before the host ends the round.';
    els.lyricChallengeChoices.innerHTML = (challenge.choices || []).map((choice, index) => `
      <button type="button" class="btn btn-sm" data-lyric-choice="${index}" ${answered ? 'disabled' : ''} style="display:block;width:100%;text-align:left;margin-top:6px;">${escapeHtml(choice)}</button>
    `).join('');
  }

  function renderTrivia(challenge) {
    if (!els.triviaPanel || !els.triviaChoices) return;
    if (triviaExpiryTimer) {
      clearTimeout(triviaExpiryTimer);
      triviaExpiryTimer = null;
    }
    activeTrivia = challenge || null;
    if (!challenge) {
      els.triviaPanel.classList.add('hidden');
      return;
    }
    els.triviaPanel.classList.remove('hidden');
    if (els.triviaTitle) els.triviaTitle.textContent = challenge.category === 'music' ? 'Music Trivia' : 'Party Trivia';
    els.triviaQuestion.textContent = challenge.question || 'Choose an answer.';
    els.triviaCount.textContent = `${challenge.answeredCount || 0} answered`;
    const answered = triviaAnsweredRoundId === challenge.roundId;
    const remainingMs = Number(challenge.endsAt || 0) - Date.now();
    const expired = remainingMs <= 0;
    els.triviaStatus.textContent = expired
      ? 'Round expired — waiting for the host to reveal the answer.'
      : answered
        ? triviaResultText || 'Answer submitted.'
        : 'Choose one answer before the host ends the round.';
    els.triviaChoices.innerHTML = (challenge.choices || []).map((choice, index) => `
      <button type="button" class="btn btn-sm" data-trivia-choice="${index}" ${answered || expired ? 'disabled' : ''} style="display:block;width:100%;text-align:left;margin-top:6px;">${escapeHtml(choice)}</button>
    `).join('');
    if (!expired) {
      triviaExpiryTimer = setTimeout(() => {
        if (activeTrivia?.roundId === challenge.roundId) renderTrivia(activeTrivia);
      }, Math.min(remainingMs + 50, 2147483647));
    }
  }

  function renderProfileForm() {
    document.getElementById('prof-name').value = profile.displayName || '';
    document.getElementById('prof-tempo').value = profile.preferredTempo || 1.0;
    document.getElementById('prof-tempo-val').textContent = `${Number(profile.preferredTempo || 1).toFixed(2)}x`;
    document.getElementById('prof-key').value = profile.preferredKey || 0;
    document.getElementById('prof-key-val').textContent = `${(profile.preferredKey || 0) > 0 ? '+' : ''}${profile.preferredKey || 0} st`;
    document.getElementById('prof-fav-count').textContent = (profile.favorites || []).length;
    const vocalRange = document.getElementById('prof-vocal-range');
    if (vocalRange) {
      const description = window.KaraokeVocalRange?.describe(profile.vocalRange);
      vocalRange.textContent = description ? `${description.label} · ${description.detail}` : 'Not measured';
    }

    const curAvatar = profile.avatar || '🎤';
    document.querySelectorAll('#avatar-picker .avatar-chip').forEach((btn) => {
      btn.classList.toggle('selected', btn.dataset.avatar === curAvatar);
    });
    const curColor = profile.badgeColor || 'gold';
    document.querySelectorAll('#badge-color-picker .color-chip').forEach((btn) => {
      btn.classList.toggle('selected', btn.dataset.color === curColor);
    });
  }

  function connectAndJoin(code, name) {
    const cleanCode = code.trim().toUpperCase();
    const cleanName = name.trim() || 'Guest Singer';
    if (!cleanCode) {
      els.joinError.textContent = 'Enter a 4-letter room code first.';
      els.joinError.classList.remove('hidden');
      return;
    }

    els.joinError.classList.add('hidden');
    currentCode = cleanCode;
    profile.displayName = cleanName;
    localStorage.setItem('karaoke_last_room', cleanCode);
    localStorage.setItem('karaoke_guest_name', cleanName);

    if (ws) {
      try { ws.close(); } catch {}
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${proto}//${window.location.host}`);
    ws = socket;

    socket.addEventListener('open', () => {
      if (ws !== socket) return;
      sendWs({
        type: 'GUEST_JOIN',
        code: cleanCode,
        guestId,
        name: cleanName,
        sessionToken,
        avatar: profile.avatar || '🎤',
        badgeColor: profile.badgeColor || 'gold'
      });
    });

    socket.addEventListener('message', (event) => {
      if (ws !== socket) return;
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }

      if (msg.type === 'SESSION') {
        sessionToken = msg.token || sessionToken;
        if (sessionToken) localStorage.setItem('sundayroom.sing.guest.token', sessionToken);
      } else if (msg.type === 'ROOM_STATE') {
        const joining = !els.joinScreen.classList.contains('hidden');
        roomState = msg.room;
        if (Array.isArray(msg.catalog)) catalog = msg.catalog;
        if (Array.isArray(msg.library)) localLibrary = msg.library;
        reconnectAttempts = 0;
        hideRecovery();
        els.joinScreen.classList.add('hidden');
        els.remoteScreen.classList.remove('hidden');
        renderRoom();
        if (joining) els.remoteScreen.querySelector('.guest-header').focus();
      } else if (msg.type === 'LYRIC_CHALLENGE_STARTED') {
        lyricChallengeAnsweredRoundId = '';
        lyricChallengeResultText = '';
        renderLyricChallenge(msg.challenge);
        toast('Finish the Lyrics round started!');
      } else if (msg.type === 'LYRIC_CHALLENGE_RESULT') {
        lyricChallengeAnsweredRoundId = msg.roundId || '';
        lyricChallengeResultText = msg.correct
          ? `Correct! +${msg.points || 0} Party Points.`
          : 'Not this time — the host will reveal the answer.';
        renderLyricChallenge(activeLyricChallenge);
        toast(lyricChallengeResultText);
      } else if (msg.type === 'LYRIC_CHALLENGE_ENDED') {
        activeLyricChallenge = null;
        renderLyricChallenge(null);
        toast(`Finish the Lyrics ended. Correct answer: ${msg.correctChoice || 'revealed on stage'}`);
      } else if (msg.type === 'TRIVIA_STARTED') {
        triviaAnsweredRoundId = '';
        triviaResultText = '';
        renderTrivia(msg.challenge);
        toast(`${msg.challenge?.category === 'music' ? 'Music Trivia' : 'Party Trivia'} started!`);
      } else if (msg.type === 'TRIVIA_RESULT') {
        triviaAnsweredRoundId = msg.roundId || '';
        triviaResultText = msg.correct
          ? `Correct! +${msg.points || 0} Party Points.`
          : 'Not this time — the host will reveal the answer.';
        renderTrivia(activeTrivia);
        toast(triviaResultText);
      } else if (msg.type === 'TRIVIA_ENDED') {
        activeTrivia = null;
        renderTrivia(null);
        toast(`Trivia ended. Correct answer: ${msg.correctChoice || 'revealed on stage'}`);
      } else if (msg.type === 'PROFILE_DATA' && msg.profile) {
        profile = { ...profile, ...msg.profile };
        renderProfileForm();
        renderCatalog();
        if (roomState) renderRoom();
      } else if (msg.type === 'COOLDOWN') {
        cooldownUntil = Date.now() + (msg.remainingMs || 30000);
        toast(`FX Cooldown: wait ${Math.ceil((msg.remainingMs || 1000) / 1000)}s`);
      } else if (msg.type === 'HOT_POTATO_ASSIGN') {
        if (msg.guestId === guestId) {
          els.hotPotatoOverlay.classList.remove('hidden');
          if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400]);
        } else {
          toast(`Hot Potato Mic -> ${msg.name}!`);
        }
      } else if (msg.type === 'CALLOUT_PROMPT') {
        toast(`STAGE: ${msg.prompt}`);
      } else if (msg.type === 'ERROR') {
        if (els.remoteScreen.classList.contains('hidden')) {
          els.joinError.textContent = msg.message;
          els.joinError.classList.remove('hidden');
        } else {
          toast(msg.message);
        }
      }
    });

    socket.addEventListener('error', () => {
      if (ws !== socket) return;
      if (!els.remoteScreen.classList.contains('hidden') || roomState) {
        showRecovery('The connection to SundayRoom was interrupted. Keep the host server running, then retry.');
      }
    });

    socket.addEventListener('close', () => {
      if (ws !== socket) return;
      if (!els.remoteScreen.classList.contains('hidden') || roomState) {
        showRecovery();
        scheduleReconnect();
        if (reconnectAttempts >= maxReconnectAttempts) {
          showRecovery('SundayRoom is still offline. Keep the host server running and use Retry connection when it is ready.');
        }
      } else {
        els.joinError.textContent = 'Karaoke Server is offline or unreachable. Check the host computer and try again.';
        els.joinError.classList.remove('hidden');
      }
    });
  }

  // Cooldown badge ticker
  setInterval(() => {
    const rem = Math.max(0, cooldownUntil - Date.now());
    if (rem > 0) {
      els.cooldownBadge.textContent = `${Math.ceil(rem / 1000)}s wait`;
    } else {
      els.cooldownBadge.textContent = 'Ready';
    }
  }, 500);

  // Join button
  document.getElementById('join-room-form').addEventListener('submit', (event) => {
    event.preventDefault();
    connectAndJoin(els.codeInput.value, els.nameInput.value);
  });

  els.retryConnection?.addEventListener('click', () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    reconnectAttempts = 0;
    connectAndJoin(currentCode, profile.displayName);
  });

  // Bottom navigation
  const navButtons = document.querySelectorAll('.nav-btn');
  navButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      navButtons.forEach((button) => {
        const active = button === btn;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
        document.getElementById(`tab-${button.dataset.tab}`).classList.toggle('hidden', !active);
      });
      window.scrollTo(0, 0);
    });
  });

  // Catalog search & actions
  els.catalogSearch.addEventListener('input', renderCatalog);
  document.getElementById('btn-filter-local')?.addEventListener('click', (e) => {
    localOnly = !localOnly;
    e.currentTarget.classList.toggle('active-toggle', localOnly);
    e.currentTarget.setAttribute('aria-pressed', String(localOnly));
    renderCatalog();
  });
  document.getElementById('btn-filter-duets')?.addEventListener('click', (e) => {
    duetOnly = !duetOnly;
    e.currentTarget.classList.toggle('active-toggle', duetOnly);
    e.currentTarget.setAttribute('aria-pressed', String(duetOnly));
    renderCatalog();
  });
  document.getElementById('btn-filter-favs').addEventListener('click', (e) => {
    favoritesOnly = !favoritesOnly;
    e.currentTarget.classList.toggle('active-toggle', favoritesOnly);
    e.currentTarget.setAttribute('aria-pressed', String(favoritesOnly));
    renderCatalog();
  });

  els.catalogList.addEventListener('click', (e) => {
    const favId = e.target.getAttribute('data-fav');
    if (favId) {
      const set = new Set(profile.favorites || []);
      if (set.has(favId)) set.delete(favId);
      else set.add(favId);
      profile.favorites = Array.from(set);
      sendWs({ type: 'SAVE_PROFILE', favorites: profile.favorites });
      renderCatalog();
      return;
    }

    const songId = e.target.getAttribute('data-queue');
    if (songId) {
      const sent = sendWs({
        type: 'QUEUE_SONG',
        songId,
        mode: document.getElementById('queue-mode-select').value,
        partnerName: document.getElementById('queue-partner-input').value.trim(),
        dedication: document.getElementById('queue-dedication-input').value.trim()
      });
      if (sent) document.getElementById('queue-dedication-input').value = '';
      toast(sent ? 'Request sent. Check Queue for its status.' : 'Wait for the room connection, then try again.');
    }
  });

  document.getElementById('btn-guest-mystery').addEventListener('click', () => {
    sendWs({ type: 'QUEUE_MYSTERY' });
    toast('Mystery Roulette queued (+25 pts)!');
  });

  document.getElementById('btn-toggle-custom').addEventListener('click', () => {
    document.getElementById('custom-song-box').classList.toggle('hidden');
  });

  // Guest yt-dlp Song Downloader
  document.getElementById('btn-guest-youtube-search')?.addEventListener('click', async () => {
    const inputEl = document.getElementById('guest-ytdlp-input');
    const container = document.getElementById('guest-youtube-search-results');
    const query = (inputEl?.value || '').trim();
    if (!query) return toast('Enter a song or artist to search YouTube');
    container.textContent = 'Searching YouTube…';
    try {
      const res = await fetch(`/api/downloader/search?q=${encodeURIComponent(query)}`, { headers: { 'X-SundayRoom-Session': sessionToken } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'YouTube search failed');
      container.innerHTML = (data.results || []).length ? data.results.map((result) => `
        <button type="button" class="btn btn-sm btn-ghost" data-youtube-url="${encodeURIComponent(result.url)}" style="display:block;width:100%;text-align:left;margin-top:4px;">${escapeHtml(result.title)}${result.uploader ? ` · ${escapeHtml(result.uploader)}` : ''}</button>`).join('') : '<div class="text-xs text-dim">No YouTube results found.</div>';
      container.querySelectorAll('[data-youtube-url]').forEach((button) => button.addEventListener('click', () => {
        inputEl.value = decodeURIComponent(button.dataset.youtubeUrl || '');
        container.innerHTML = '<div class="text-xs text-dim">Selected result. Press Get to request it.</div>';
        inputEl.focus();
      }));
    } catch (error) {
      container.textContent = error.message;
      toast(error.message);
    }
  });

  async function checkGuestYtDlp() {
    const badge = document.getElementById('guest-ytdlp-badge');
    if (!badge) return;
    try {
      const res = await fetch('/api/downloader/status');
      const data = await res.json();
      badge.textContent = data.available ? 'Ready' : 'Not Installed';
      badge.className = data.available ? 'badge badge-teal' : 'badge';
    } catch {}
  }
  document.getElementById('btn-toggle-ytdlp')?.addEventListener('click', () => {
    const box = document.getElementById('guest-ytdlp-box');
    box?.classList.toggle('hidden');
    if (box && !box.classList.contains('hidden')) checkGuestYtDlp();
  });
  document.getElementById('btn-guest-ytdlp-fetch')?.addEventListener('click', async () => {
    const inp = document.getElementById('guest-ytdlp-input');
    const st = document.getElementById('guest-ytdlp-status');
    const btn = document.getElementById('btn-guest-ytdlp-fetch');
    const queryOrUrl = (inp?.value || '').trim();
    if (!queryOrUrl) return toast('Enter a karaoke search or URL');

    btn.disabled = true;
    if (st) st.textContent = 'Starting PC download...';
    try {
      const res = await fetch('/api/downloader/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SundayRoom-Session': sessionToken },
        body: JSON.stringify({
          queryOrUrl,
          mode: 'video',
          roomCode: roomState?.code || currentCode,
          singerName: profile.displayName || 'Guest',
          autoQueue: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Download failed');
      for (let i = 0; i < 120; i++) {
        await new Promise((r) => setTimeout(r, 1200));
        const jr = await fetch(`/api/downloader/${encodeURIComponent(data.jobId)}`, { headers: { 'X-SundayRoom-Session': sessionToken } });
        const job = await jr.json();
        if (st) st.textContent = `Downloading on PC: ${job.progress || 0}%`;
        if (job.status === 'ready') {
          if (st) st.textContent = job.requiresHostApproval
            ? `Downloaded locally; waiting for host approval: ${job.title}`
            : `Queued onto TV stage: ${job.title}`;
          if (inp) inp.value = '';
          toast(job.requiresHostApproval ? `Downloaded locally; host approval is still required: ${job.title}` : `Downloaded & queued: ${job.title}`);
          btn.disabled = false;
          return;
        }
        if (job.status === 'error') throw new Error(job.error || 'Download failed');
      }
      throw new Error('Download timed out');
    } catch (err) {
      if (st) st.textContent = err.message;
      toast(err.message);
      btn.disabled = false;
    }
  });

  document.getElementById('btn-submit-custom').addEventListener('click', () => {
    const title = document.getElementById('custom-title').value.trim();
    const artist = document.getElementById('custom-artist').value.trim();
    const raw = document.getElementById('custom-lyrics').value.trim();
    if (!title) return toast('Enter a song title');
    const isLrc = /\[\d{1,2}:\d{2}/.test(raw);
    sendWs({
      type: 'QUEUE_SONG',
      title,
      artist,
      lrcText: isLrc ? raw : undefined,
      customLyrics: isLrc ? undefined : raw
    });
    document.getElementById('custom-song-box').classList.add('hidden');
    toast('Custom song queued!');
  });

  // Floating Reaction Cannon
  document.querySelectorAll('#reaction-cannon .reaction-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const emoji = btn.dataset.reaction;
      sendWs({ type: 'REACTION_BURST', emoji });
      if (navigator.vibrate) navigator.vibrate(15);
      toast(`Launched ${emoji} onto TV Stage (+2 pts)!`);
    });
  });

  // FX & Sabotage buttons
  document.querySelectorAll('.fx-card[data-event]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ev = btn.dataset.event;
      sendWs({ type: 'CROWD_EVENT', event: ev });
      if (btn.classList.contains('sabotage')) {
        cooldownUntil = Date.now() + 30000;
      }
      toast(`Sent ${ev}!`);
    });
  });

  document.getElementById('btn-choir-swell').addEventListener('click', () => {
    sendWs({ type: 'CHOIR_SWELL' });
    toast('Choir Swell boosted (+15 pts)!');
  });
  document.getElementById('btn-turn-chair').addEventListener('click', () => {
    sendWs({ type: 'TURN_CHAIR' });
    toast('You turned your chair!');
  });
  document.getElementById('btn-guest-roleswap').addEventListener('click', () => {
    sendWs({ type: 'ROLE_SWAP' });
    toast('Role-Swap triggered!');
  });
  document.getElementById('btn-vote-skip').addEventListener('click', () => {
    sendWs({ type: 'VOTE_SKIP' });
    toast('Voted Radio Edit Skip');
  });

  // Rhythm Pads, Mad Libs, Dedications, Battle Votes
  document.querySelectorAll('.rhythm-pad').forEach((pad) => {
    pad.addEventListener('click', () => {
      const inst = pad.dataset.pad;
      localPadClick(inst);
      sendWs({ type: 'RHYTHM_HIT', instrument: inst });
    });
  });

  document.getElementById('btn-send-madlib').addEventListener('click', () => {
    const target = document.getElementById('madlib-target').value.trim();
    const replacement = document.getElementById('madlib-replace').value.trim();
    if (!target || !replacement) return toast('Enter both target & replacement words');
    sendWs({ type: 'ADD_MADLIB', target, replacement });
    document.getElementById('madlib-target').value = '';
    document.getElementById('madlib-replace').value = '';
    toast(`Swapped "${target}" -> "${replacement}" (+10 pts)!`);
  });

  document.getElementById('btn-send-dedication').addEventListener('click', () => {
    const text = document.getElementById('dedication-input').value.trim();
    if (!text) return;
    sendWs({ type: 'SEND_DEDICATION', text });
    document.getElementById('dedication-input').value = '';
    toast('Dedication sent to TV Stage (+5 pts)!');
  });

  document.getElementById('btn-vote-a').addEventListener('click', () => {
    sendWs({ type: 'BATTLE_VOTE', team: 'A' });
    toast('Voted for Team A (+5 pts)!');
  });
  document.getElementById('btn-vote-b').addEventListener('click', () => {
    sendWs({ type: 'BATTLE_VOTE', team: 'B' });
    toast('Voted for Team B (+5 pts)!');
  });

  document.getElementById('queue-partner-picker')?.addEventListener('change', (event) => {
    const input = document.getElementById('queue-partner-input');
    if (input && event.currentTarget.value) input.value = event.currentTarget.value;
  });

  els.lyricChallengeChoices?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-lyric-choice]');
    if (!button || !activeLyricChallenge || lyricChallengeAnsweredRoundId === activeLyricChallenge.roundId) return;
    const choiceIndex = Number(button.dataset.lyricChoice);
    if (!sendWs({ type: 'SUBMIT_LYRIC_ANSWER', roundId: activeLyricChallenge.roundId, choiceIndex })) {
      return toast('Reconnect to answer the lyric challenge.');
    }
    lyricChallengeAnsweredRoundId = activeLyricChallenge.roundId;
    lyricChallengeResultText = 'Answer submitted — waiting for the result.';
    renderLyricChallenge(activeLyricChallenge);
  });

  els.triviaChoices?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-trivia-choice]');
    if (!button || !activeTrivia || triviaAnsweredRoundId === activeTrivia.roundId) return;
    const choiceIndex = Number(button.dataset.triviaChoice);
    if (!sendWs({ type: 'SUBMIT_TRIVIA_ANSWER', roundId: activeTrivia.roundId, choiceIndex })) {
      return toast('Reconnect to answer Party Trivia.');
    }
    triviaAnsweredRoundId = activeTrivia.roundId;
    triviaResultText = 'Answer submitted — waiting for the result.';
    renderTrivia(activeTrivia);
  });

  // Profile tab — Avatar & Badge Color pickers + Tempo/Key
  document.querySelectorAll('#avatar-picker .avatar-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      profile.avatar = btn.dataset.avatar;
      localStorage.setItem('karaoke_guest_avatar', profile.avatar);
      renderProfileForm();
    });
  });
  document.querySelectorAll('#badge-color-picker .color-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      profile.badgeColor = btn.dataset.color;
      localStorage.setItem('karaoke_guest_color', profile.badgeColor);
      renderProfileForm();
    });
  });

  document.getElementById('prof-tempo').addEventListener('input', (e) => {
    document.getElementById('prof-tempo-val').textContent = `${Number(e.target.value).toFixed(2)}x`;
  });
  document.getElementById('prof-key').addEventListener('input', (e) => {
    document.getElementById('prof-key-val').textContent = `${e.target.value > 0 ? '+' : ''}${e.target.value} st`;
  });
  document.getElementById('btn-save-profile').addEventListener('click', () => {
    const displayName = document.getElementById('prof-name').value.trim() || profile.displayName;
    const preferredTempo = Number(document.getElementById('prof-tempo').value);
    const preferredKey = Number(document.getElementById('prof-key').value);
    localStorage.setItem('karaoke_guest_name', displayName);
    localStorage.setItem('karaoke_guest_avatar', profile.avatar || '🎤');
    localStorage.setItem('karaoke_guest_color', profile.badgeColor || 'gold');
    sendWs({
      type: 'SAVE_PROFILE',
      displayName,
      avatar: profile.avatar || '🎤',
      badgeColor: profile.badgeColor || 'gold',
      preferredTempo,
      preferredKey,
      favorites: profile.favorites
    });
    toast('Profile & avatar saved!');
  });

  document.getElementById('btn-leave-room').addEventListener('click', () => {
    if (ws) ws.close();
    els.remoteScreen.classList.add('hidden');
    els.joinScreen.classList.remove('hidden');
  });

  document.getElementById('btn-dismiss-hotpotato').addEventListener('click', () => {
    els.hotPotatoOverlay.classList.add('hidden');
  });

  renderProfileForm();

  // Auto-reconnect if ?room= is present and we already have a name
  if (new URLSearchParams(window.location.search).get('room') && profile.displayName) {
    connectAndJoin(currentCode, profile.displayName);
  }
})();

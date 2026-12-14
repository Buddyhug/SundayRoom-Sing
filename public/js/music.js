'use strict';

(() => {
  const storageKey = 'sundayroom.sing.';
  const state = {
    tracks: [],
    genres: [],
    query: '',
    genre: '',
    handoff: { ws: null, connected: false, role: '', code: '', pendingTrack: null }
  };
  const grid = document.getElementById('musicGrid');
  const summary = document.getElementById('musicSummary');
  const status = document.getElementById('musicServerStatus');
  const capabilities = document.getElementById('musicCapabilities');
  const preview = document.getElementById('musicPreview');
  const handoffTitle = document.getElementById('musicHandoffTitle');
  const handoffPill = document.getElementById('musicHandoffPill');
  const handoffStatus = document.getElementById('musicHandoffStatus');
  const connectRoomButton = document.getElementById('musicConnectRoom');
  const guestLink = document.getElementById('musicGuestLink');
  const toast = document.getElementById('toast');
  let toastTimer = null;

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 3000);
  }

  function getHandoffSession() {
    const requestedRole = new URLSearchParams(window.location.search).get('role');
    const host = {
      role: 'host',
      token: localStorage.getItem(`${storageKey}host.token`) || '',
      code: localStorage.getItem(`${storageKey}host.code`) || ''
    };
    const guest = {
      role: 'guest',
      token: localStorage.getItem(`${storageKey}guest.token`) || '',
      code: localStorage.getItem(`${storageKey}guest.code`) || '',
      guestId: localStorage.getItem(`${storageKey}guest.id`) || '',
      name: localStorage.getItem(`${storageKey}guest.name`) || 'Singer'
    };
    const ordered = requestedRole === 'guest' ? [guest, host] : [host, guest];
    return ordered.find((session) => session.token && session.code) || null;
  }

  function updateHandoffUi(message) {
    const session = getHandoffSession();
    const connected = state.handoff.connected;
    const roleLabel = state.handoff.role === 'guest' ? 'Guest Remote' : 'Host Stage';
    const code = state.handoff.code || session?.code || '';
    handoffPill.textContent = connected ? `Room ${code}` : (session ? 'Ready to connect' : 'Not connected');
    handoffPill.className = `pill${connected ? ' active' : ''}`;
    handoffTitle.textContent = connected ? `Queue into Room ${code}` : 'Queue from the music server';
    handoffStatus.textContent = message || (session
      ? `Found a ${session.role === 'guest' ? 'Guest Remote' : 'Host Stage'} session for Room ${session.code}. Connect to queue tracks here.`
      : 'Open Host Stage or Guest Remote first, then connect this page to queue tracks without leaving the library.');
    connectRoomButton.textContent = connected ? `Connected as ${roleLabel}` : (session ? 'Connect current room' : 'Open a room first');
    connectRoomButton.disabled = connected || !session;
    const guestCode = session?.code || '';
    guestLink.href = guestCode ? `/sing.html?mode=guest&room=${encodeURIComponent(guestCode)}` : '/sing.html?mode=guest';
  }

  function handoffSocketUrl() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}`;
  }

  function sendQueuedTrack(track) {
    const socket = state.handoff.ws;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      state.handoff.pendingTrack = track;
      showToast('The room connection is still starting.');
      return;
    }
    const session = getHandoffSession();
    if (!session) {
      state.handoff.pendingTrack = null;
      updateHandoffUi();
      showToast('Open Host Stage or Guest Remote before queuing a track.');
      return;
    }
    socket.send(JSON.stringify({
      type: 'QUEUE_SONG',
      libraryId: track.id,
      singerName: session.role === 'guest' ? session.name : 'Music Server'
    }));
    state.handoff.pendingTrack = null;
    showToast(`${track.title} sent to ${state.handoff.role === 'guest' ? 'the room queue' : 'Host Stage'}.`);
  }

  function connectCurrentRoom() {
    const session = getHandoffSession();
    if (!session || state.handoff.connected) return;
    state.handoff.pendingTrack = state.handoff.pendingTrack || null;
    state.handoff.role = session.role;
    state.handoff.code = session.code;
    updateHandoffUi('Connecting to the signed room session…');
    const socket = new WebSocket(handoffSocketUrl());
    state.handoff.ws = socket;
    socket.addEventListener('open', () => {
      const payload = session.role === 'host'
        ? { type: 'HOST_CREATE_ROOM', code: session.code }
        : { type: 'GUEST_JOIN', code: session.code, guestId: session.guestId, name: session.name };
      socket.send(JSON.stringify({ ...payload, sessionToken: session.token }));
    });
    socket.addEventListener('message', (event) => {
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.type === 'SESSION') {
        state.handoff.connected = true;
        state.handoff.role = message.role || state.handoff.role;
        state.handoff.code = message.roomCode || state.handoff.code;
        if (message.token && state.handoff.role === 'host') localStorage.setItem(`${storageKey}host.token`, message.token);
        if (message.token && state.handoff.role === 'guest') localStorage.setItem(`${storageKey}guest.token`, message.token);
        updateHandoffUi(`Connected as ${state.handoff.role === 'guest' ? 'Guest Remote' : 'Host Stage'} for Room ${state.handoff.code}.`);
        if (state.handoff.pendingTrack) sendQueuedTrack(state.handoff.pendingTrack);
      }
      if (message.type === 'ERROR') {
        state.handoff.pendingTrack = null;
        state.handoff.connected = false;
        updateHandoffUi(message.message || 'The room rejected this connection.');
        showToast(message.message || 'The room rejected this connection.');
        socket.close();
      }
      if (message.type === 'ROOM_STATE' && message.room?.code) {
        state.handoff.code = message.room.code;
        updateHandoffUi();
      }
    });
    socket.addEventListener('close', () => {
      state.handoff.connected = false;
      state.handoff.ws = null;
      updateHandoffUi('Room connection closed. Reconnect when the stage is ready.');
    });
    socket.addEventListener('error', () => updateHandoffUi('Could not reach the room WebSocket. Check the server and LAN connection.'));
  }

  function queueTrack(track) {
    const session = getHandoffSession();
    if (!session) {
      showToast('Open Host Stage or Guest Remote before queuing a track.');
      return;
    }
    state.handoff.pendingTrack = track;
    if (!state.handoff.connected) connectCurrentRoom();
    else sendQueuedTrack(track);
  }

  function renderGenreOptions() {
    const select = document.getElementById('musicGenre');
    select.innerHTML = `<option value="">All genres</option>${state.genres.map((genre) => `<option value="${escapeHtml(genre)}" ${state.genre === genre ? 'selected' : ''}>${escapeHtml(genre)}</option>`).join('')}`;
  }

  function renderTracks() {
    summary.textContent = `${state.tracks.length} track${state.tracks.length === 1 ? '' : 's'} available from the host music server.`;
    if (!state.tracks.length) {
      grid.innerHTML = '<div class="muted-box">No tracks match this search. Add authorized files to the host songs folder and refresh.</div>';
      return;
    }
    const queueLabel = state.handoff.connected && state.handoff.role === 'guest' ? 'Request in room' : 'Queue on stage';
    grid.innerHTML = state.tracks.map((track) => `<article class="music-card"><h2>${escapeHtml(track.title || 'Untitled')}</h2><p>${escapeHtml(track.artist || 'Local Artist')}</p><div class="music-meta">${escapeHtml(track.genre || 'Local Audio')} · ${escapeHtml(track.ext || '')}${track.hasLrc ? ' · Lyrics' : ''}${track.hasCdg ? ' · CD+G' : ''}</div><div class="stage-controls"><button class="primary-button" data-action="preview" data-track-id="${escapeHtml(track.id)}">Preview</button><button class="ghost-button" data-action="queue" data-track-id="${escapeHtml(track.id)}">${queueLabel}</button><button class="ghost-button" data-action="copy" data-stream-url="${escapeHtml(track.streamUrl)}">Copy URL</button></div></article>`).join('');
    grid.querySelectorAll('[data-action="preview"]').forEach((button) => button.addEventListener('click', () => {
      const track = state.tracks.find((item) => item.id === button.dataset.trackId);
      if (!track) return;
      preview.src = track.streamUrl;
      preview.play().catch(() => showToast('Press play on the preview bar to start audio.'));
      summary.textContent = `Previewing ${track.title} · ${track.artist}`;
    }));
    grid.querySelectorAll('[data-action="queue"]').forEach((button) => button.addEventListener('click', () => {
      const track = state.tracks.find((item) => item.id === button.dataset.trackId);
      if (track) queueTrack(track);
    }));
    grid.querySelectorAll('[data-action="copy"]').forEach((button) => button.addEventListener('click', () => {
      const url = new URL(button.dataset.streamUrl, window.location.origin).href;
      navigator.clipboard?.writeText(url).then(() => showToast('Stream URL copied.')).catch(() => showToast(url));
    }));
  }

  async function loadLibrary() {
    status.textContent = 'Loading music library…';
    const params = new URLSearchParams();
    if (state.query) params.set('q', state.query);
    if (state.genre) params.set('genre', state.genre);
    try {
      const response = await fetch(`/api/music/library?${params.toString()}`);
      if (!response.ok) throw new Error('Music server unavailable');
      const payload = await response.json();
      state.tracks = Array.isArray(payload.tracks) ? payload.tracks : [];
      state.genres = Array.isArray(payload.genres) ? payload.genres : [];
      status.textContent = `Music server online · ${payload.totalCount || 0} host tracks`;
      capabilities.textContent = `Range streaming · browser preview · LRC/CD+G metadata · Apple TV stage handoff`;
      renderGenreOptions();
      renderTracks();
    } catch (error) {
      status.textContent = 'Music server offline';
      capabilities.textContent = error.message;
      grid.innerHTML = '<div class="muted-box">The host music server could not be reached. Check that the SundayRoom server is running.</div>';
    }
  }

  document.getElementById('musicSearchForm').addEventListener('submit', (event) => {
    event.preventDefault();
    state.query = document.getElementById('musicSearch').value.trim();
    state.genre = document.getElementById('musicGenre').value;
    loadLibrary();
  });
  document.getElementById('musicGenre').addEventListener('change', (event) => {
    state.genre = event.target.value;
    loadLibrary();
  });
  document.getElementById('musicRefresh').addEventListener('click', loadLibrary);
  connectRoomButton.addEventListener('click', connectCurrentRoom);
  window.addEventListener('storage', () => {
    if (!state.handoff.connected) {
      updateHandoffUi();
      renderTracks();
    }
  });
  updateHandoffUi();
  loadLibrary();
})();

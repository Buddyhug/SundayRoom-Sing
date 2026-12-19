'use strict';

// The dialog lives outside the room view so a queue update won't discard
// an edited query or associate a search with the next song on stage.
window.openLyricsSearch = function openLyricsSearch(track, token, showToast) {
  const dialog = document.createElement('dialog');
  dialog.className = 'lyrics-search panel';
  dialog.setAttribute('aria-labelledby', 'lyricsSearchHeading');
  dialog.innerHTML = `
    <div class="panel-header">
      <div>
        <div class="eyebrow">LRCLIB</div>
        <h2 id="lyricsSearchHeading">Find lyrics</h2>
      </div>
      <button type="button" class="ghost-button" data-close>Close</button>
    </div>
    <form class="form-stack">
      <div class="lyrics-fields">
        <label class="field-label">Song title<input type="text" name="title" required maxlength="120" autofocus /></label>
        <label class="field-label">Artist (optional)<input type="text" name="artist" maxlength="80" /></label>
        <label class="field-label">Lyrics language
          <select name="language">
            <option value="">All languages</option>
            <option value="en">English</option>
            <option value="es">Spanish · Español</option>
            <option value="fil">Filipino · Tagalog</option>
          </select>
        </label>
      </div>
      <div class="small-note">Search sends the title and artist to LRCLIB. Check the preview and duration before saving lyrics to this room.</div>
      <div class="form-row">
        <button type="submit" class="primary-button">Search lyrics</button>
        <button type="button" class="danger-button" data-remove hidden>Remove saved lyrics</button>
      </div>
    </form>
    <p class="small-note" role="status"></p>
    <div class="form-stack" data-results></div>
  `;
  document.body.append(dialog);
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  const form = dialog.querySelector('form');
  const status = dialog.querySelector('[role="status"]');
  const results = dialog.querySelector('[data-results]');
  const removeButton = dialog.querySelector('[data-remove]');
  const endpoint = '/api/library/' + encodeURIComponent(track.id) + '/lyrics';
  const controller = new AbortController();
  const { signal } = controller;
  const labels = { en: 'English', es: 'Spanish', fil: 'Filipino' };

  form.elements.title.value = track.title;
  form.elements.artist.value = ['Local Library', 'Local Artist'].includes(track.artist) ? '' : track.artist;
  form.elements.language.value = Object.keys(labels).find((key) => labels[key] === track.language) || '';
  removeButton.hidden = !track.lyricsSource;
  status.textContent = '';
  results.replaceChildren();

  async function request(method, data) {
    const searching = method === 'POST';
    const controls = dialog.querySelectorAll('form input, form select, form button, [data-results] button');
    controls.forEach((control) => { control.disabled = true; });
    if (searching) results.replaceChildren();
    status.textContent = searching ? 'Searching LRCLIB…' : 'Updating lyrics…';
    try {
      const response = await fetch(endpoint + (searching ? '/search' : ''), {
        method, signal: searching ? signal : undefined,
        headers: { 'Content-Type': 'application/json', 'X-SundayRoom-Session': token },
        body: data && JSON.stringify(data)
      });
      if (!response.ok) {
        status.textContent = (await response.json()).error || 'Try again in a moment.';
        return;
      }
      if (searching) {
        const matches = (await response.json()).results;
        if (signal.aborted) return;
        status.textContent = matches.length
          ? 'Language is estimated from the lyrics. Mixed or uncertain matches are labeled for review.'
          : 'No matches. Try shortening the title, leaving out the artist or choosing all languages.';
        matches.forEach(renderMatch);
      } else {
        if (dialog.open) dialog.close();
        showToast(method === 'DELETE' ? 'Removed lyrics from this room.' : 'Lyrics saved for ' + track.title + ' in this room.');
      }
    } catch {
      if (!signal.aborted) status.textContent = 'Could not connect to the host. Please retry.';
    } finally {
      controls.forEach((control) => { control.disabled = false; });
    }
  }

  function renderMatch(match) {
    const card = document.createElement('article');
    card.className = 'lyrics-match';
    const heading = document.createElement('strong');
    heading.textContent = [match.title, match.artist].filter(Boolean).join(' · ');
    const detail = document.createElement('div');
    detail.className = 'small-note';
    detail.textContent = [
      match.timed ? 'Synced' : 'Plain text',
      labels[match.detected] || 'Language uncertain',
      match.duration ? window.KaraokeLyrics.formatTime(match.duration) : '',
      match.album
    ].filter(Boolean).join(' · ');
    const preview = document.createElement('p');
    preview.textContent = match.preview;
    const button = document.createElement('button');
    button.className = 'ghost-button';
    button.textContent = 'Use lyrics';
    button.addEventListener('click', () => request('PUT', { key: match.key }), { signal });
    card.append(heading, detail, preview, button);
    results.append(card);
  }

  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close(), { signal });
  dialog.addEventListener('close', () => {
    controller.abort();
    dialog.remove();
  }, { once: true });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    request('POST', Object.fromEntries(new FormData(form)));
  }, { signal });
  form.addEventListener('input', () => {
    results.replaceChildren();
    status.textContent = '';
  }, { signal });
  removeButton.addEventListener('click', () => request('DELETE'), { signal });
  dialog.showModal();
  dialog.scrollTop = 0;
};

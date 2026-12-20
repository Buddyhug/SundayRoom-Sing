/**
 * Shared lyric rendering, word-by-word karaoke fill, Mad Libs substitution, and time-formatting helpers.
 * Usable in both browser views and Node.js unit tests.
 */
(function (global) {
  'use strict';

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function applyMadLibToWord(wordText, madLibs = []) {
    if (!Array.isArray(madLibs) || madLibs.length === 0) {
      return { text: wordText, swapped: false };
    }
    let out = wordText;
    let swapped = false;
    for (const pair of madLibs) {
      if (!pair || !pair.target || !pair.replacement) continue;
      const escapedTarget = String(pair.target).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`\\b${escapedTarget}\\b`, 'gi');
      if (regex.test(out)) {
        out = out.replace(regex, String(pair.replacement));
        swapped = true;
      }
    }
    return { text: out, swapped };
  }

  function applyMadLibsHtml(text, madLibs = []) {
    let html = escapeHtml(text);
    if (!Array.isArray(madLibs) || madLibs.length === 0) return html;
    for (const pair of madLibs) {
      if (!pair || !pair.target || !pair.replacement) continue;
      const escapedTarget = String(pair.target).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`\\b${escapedTarget}\\b`, 'gi');
      html = html.replace(regex, `<span class="madlib-swap">${escapeHtml(pair.replacement)}</span>`);
    }
    return html;
  }

  /**
   * Builds word-by-word karaoke sweep HTML using either Enhanced LRC `line.words`
   * timestamps or smooth character-weighted auto-interpolation across the line.
   */
  function renderWordFillHtml(line, currentSec, lineEndSec, madLibs = []) {
    if (!line || !line.text) return '';
    const lineStart = Number(line.time || 0);
    const lineEnd = Math.max(lineStart + 0.8, Number(lineEndSec || (lineStart + 5)));
    let wordEntries = [];

    if (Array.isArray(line.words) && line.words.length > 0) {
      wordEntries = line.words.map((w, idx) => {
        const wStart = Number(w.time ?? lineStart);
        const wEnd = idx + 1 < line.words.length
          ? Math.max(wStart + 0.12, Number(line.words[idx + 1].time))
          : lineEnd;
        return { text: w.text, start: wStart, end: wEnd };
      });
    } else {
      const tokens = String(line.text).trim().split(/\s+/).filter(Boolean);
      const weights = tokens.map((t) => Math.max(2, t.length));
      const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
      // Finish sweep slightly before the next line begins (88% of interval) so phrasing feels crisp
      const span = (lineEnd - lineStart) * 0.88;
      let cursor = lineStart;
      wordEntries = tokens.map((tok, i) => {
        const dur = (weights[i] / totalWeight) * span;
        const entry = { text: tok, start: cursor, end: cursor + Math.max(0.1, dur) };
        cursor += dur;
        return entry;
      });
    }

    return wordEntries.map((w) => {
      const { text, swapped } = applyMadLibToWord(w.text, madLibs);
      let pct = 0;
      if (currentSec >= w.end) pct = 100;
      else if (currentSec > w.start) {
        pct = Math.round(((currentSec - w.start) / Math.max(0.08, w.end - w.start)) * 100);
      }
      const cls = swapped ? 'k-word madlib-swap' : 'k-word';
      return `<span class="${cls}" style="--fill:${pct}%;">${escapeHtml(text)}</span>`;
    }).join(' ');
  }

  function findActiveLyricIndex(lines, currentSec) {
    if (!Array.isArray(lines) || lines.length === 0) return -1;
    let activeIdx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (currentSec >= lines[i].time) activeIdx = i;
    }
    return activeIdx;
  }

  function summarizeLrc(lrcText) {
    const source = String(lrcText || '').slice(0, 262144);
    const summary = { title: '', artist: '', timedLines: 0, sampleLines: [], enhancedWords: false };
    const timeTagRegex = /\[\d{1,3}:\d{2}(?:\.\d{1,3})?\]/g;
    const wordTagRegex = /<\d{1,3}:\d{2}(?:\.\d{1,3})?>/g;
    for (const rawLine of source.split(/\r?\n/).slice(0, 4000)) {
      const line = rawLine.trim();
      if (!line) continue;
      const titleMatch = line.match(/^\[ti:([^\]]*)\]$/i);
      const artistMatch = line.match(/^\[ar:([^\]]*)\]$/i);
      if (titleMatch) summary.title = titleMatch[1].trim().slice(0, 120);
      if (artistMatch) summary.artist = artistMatch[1].trim().slice(0, 120);
      const tags = line.match(timeTagRegex);
      if (!tags) continue;
      const text = line.replace(timeTagRegex, '').replace(wordTagRegex, '').replace(/^\[[A-Z]+\]\s*/i, '').trim();
      if (!text) continue;
      summary.timedLines += 1;
      if (summary.sampleLines.length < 5) summary.sampleLines.push(text.slice(0, 160));
      if (wordTagRegex.test(line)) summary.enhancedWords = true;
      wordTagRegex.lastIndex = 0;
    }
    return summary;
  }

  const api = {
    escapeHtml,
    formatTime,
    applyMadLibsHtml,
    renderWordFillHtml,
    findActiveLyricIndex,
    summarizeLrc
  };
  global.KaraokeLyrics = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

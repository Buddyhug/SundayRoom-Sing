'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const { spawn, spawnSync } = require('child_process');

const SAFE_MEDIA_HOST_SUFFIXES = [
  'youtube.com',
  'youtu.be',
  'soundcloud.com',
  'vimeo.com',
  'dailymotion.com',
  'twitch.tv',
  'archive.org',
  'bandcamp.com'
];
const MAX_RETAINED_JOBS = 100;
const DOWNLOAD_TIMEOUT_MS = 20 * 60 * 1000;
const SEARCH_TIMEOUT_MS = 15 * 1000;
const DETECTION_TIMEOUT_MS = 750;
let cachedYtDlpStatus = null;

function detectYtDlp() {
  const candidates = process.platform === 'win32'
    ? ['yt-dlp.exe', 'yt-dlp', path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'yt-dlp.exe')]
    : ['yt-dlp'];
  for (const bin of candidates) {
    try {
      const res = spawnSync(bin, ['--version'], { timeout: DETECTION_TIMEOUT_MS, encoding: 'utf8' });
      if (res.status === 0 && res.stdout) {
        return { available: true, binary: bin, version: res.stdout.trim() };
      }
    } catch {}
  }
  return { available: false, binary: null, version: null };
}

function isSafeHttpUrl(str) {
  try {
    const u = new URL(str);
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) return false;
    if (u.port && !((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443'))) return false;
    const hostname = u.hostname.toLowerCase().replace(/\.$/, '');
    return SAFE_MEDIA_HOST_SUFFIXES.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`));
  } catch {
    return false;
  }
}

function isPathInside(rootPath, candidatePath) {
  const root = path.resolve(rootPath);
  const candidate = path.resolve(candidatePath);
  const relative = path.relative(root, candidate);
  return Boolean(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function isPrivateIp(address) {
  const normalized = String(address || '').toLowerCase().split('%')[0];
  if (net.isIPv4(normalized)) {
    const octets = normalized.split('.').map(Number);
    const [first, second] = octets;
    return first === 0
      || first === 10
      || first === 127
      || (first === 100 && second >= 64 && second <= 127)
      || (first === 169 && second === 254)
      || (first === 172 && second >= 16 && second <= 31)
      || (first === 192 && (second === 0 || second === 168))
      || (first === 198 && (second === 18 || second === 19 || second === 51))
      || (first === 203 && second === 0)
      || first >= 224;
  }
  if (!net.isIPv6(normalized)) return true;
  if (normalized.startsWith('::ffff:')) return isPrivateIp(normalized.slice(7));
  return normalized === '::'
    || normalized === '::1'
    || normalized.startsWith('fc')
    || normalized.startsWith('fd')
    || /^fe[89a-f]/.test(normalized)
    || normalized.startsWith('2001:db8:')
    || normalized.startsWith('ff');
}

function normalizeDownloadRequest({ queryOrUrl, mode = 'video' } = {}) {
  const cleanInput = String(queryOrUrl || '').trim().slice(0, 260);
  if (!cleanInput) return { error: 'Enter a karaoke song search or video URL.', statusCode: 400 };
  if (!['audio', 'video'].includes(mode)) return { error: 'Download mode must be audio or video.', statusCode: 400 };
  if (/^https?:\/\//i.test(cleanInput) && !isSafeHttpUrl(cleanInput)) {
    return { error: 'Direct downloads must use an approved public media host.', statusCode: 400 };
  }
  return { cleanInput, mode };
}

async function validateRemoteUrl(startUrl) {
  let currentUrl = startUrl;
  for (let redirectCount = 0; redirectCount <= 4; redirectCount += 1) {
    if (!isSafeHttpUrl(currentUrl)) {
      return { ok: false, error: 'Direct downloads must use an approved public media host.' };
    }

    const parsedUrl = new URL(currentUrl);
    let addresses;
    try {
      addresses = await dns.lookup(parsedUrl.hostname, { all: true, verbatim: true });
    } catch {
      return { ok: false, error: 'The media host could not be resolved safely.' };
    }
    if (!addresses.length || addresses.some((entry) => isPrivateIp(entry.address))) {
      return { ok: false, error: 'The media host resolves to a private or reserved network address.' };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    let response;
    try {
      response = await fetch(currentUrl, {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'SundayRoom-Sing/1.0 URL validator' }
      });
    } catch (error) {
      return { ok: false, error: error.name === 'AbortError' ? 'The media URL validation timed out.' : 'The media URL could not be validated safely.' };
    } finally {
      clearTimeout(timeout);
    }

    const location = response.headers.get('location');
    if (!location || response.status < 300 || response.status >= 400) return { ok: true, url: currentUrl };
    if (redirectCount === 4) return { ok: false, error: 'The media URL redirected too many times.' };
    try {
      currentUrl = new URL(location, currentUrl).toString();
    } catch {
      return { ok: false, error: 'The media URL returned an invalid redirect.' };
    }
  }
  return { ok: false, error: 'The media URL could not be validated safely.' };
}

/**
 * Starts an async yt-dlp download into `songsDir` from either a URL or search phrase.
 */
function createDownloadManager({ songsDir, onTrackDownloaded }) {
  const jobs = new Map();
  const maxConcurrentDownloads = 2;
  if (!cachedYtDlpStatus) cachedYtDlpStatus = detectYtDlp();
  const detectedStatus = cachedYtDlpStatus;

  async function searchYouTube(query) {
    const info = detectedStatus;
    if (!info.available) {
      return {
        error: 'yt-dlp is not installed on the server PC. Install it before searching YouTube.',
        statusCode: 503
      };
    }
    const cleanQuery = String(query || '').trim().slice(0, 160);
    if (!cleanQuery) return { error: 'Enter a song or artist to search for.', statusCode: 400 };
    if (isSafeHttpUrl(cleanQuery) || /^https?:\/\//i.test(cleanQuery)) {
      return { error: 'Search uses song or artist text. Paste a YouTube URL into the download field instead.', statusCode: 400 };
    }
    const args = [
      '--flat-playlist', '--dump-single-json', '--no-warnings', '--skip-download',
      '--playlist-end', '5', `ytsearch5:${cleanQuery}`
    ];
    return await new Promise((resolve) => {
      const child = spawn(info.binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      const timeout = setTimeout(() => {
        child.kill();
        resolve({ error: 'YouTube search timed out. Try a shorter search.', statusCode: 504 });
      }, SEARCH_TIMEOUT_MS);
      child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
      child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
      child.on('error', () => {
        clearTimeout(timeout);
        resolve({ error: 'YouTube search could not start on the server PC.', statusCode: 503 });
      });
      child.on('close', (code) => {
        clearTimeout(timeout);
        if (code !== 0) return resolve({ error: 'YouTube search failed. Try again or use a local track.', statusCode: 502 });
        try {
          const payload = JSON.parse(stdout);
          const entries = Array.isArray(payload.entries) ? payload.entries : [];
          const results = entries.map((entry) => ({
            id: String(entry.id || '').slice(0, 64),
            title: String(entry.title || 'Untitled').slice(0, 160),
            uploader: String(entry.uploader || entry.channel || '').slice(0, 100),
            durationSec: Number.isFinite(Number(entry.duration)) ? Math.max(0, Number(entry.duration)) : null,
            url: String(entry.webpage_url || (entry.id ? `https://www.youtube.com/watch?v=${entry.id}` : '')).slice(0, 300)
          })).filter((entry) => entry.id && /^https:\/\/(www\.)?youtube\.com\/watch\?v=/.test(entry.url));
          resolve({ results });
        } catch {
          resolve({ error: stderr.trim() ? 'YouTube search returned no usable results.' : 'YouTube search returned an invalid response.', statusCode: 502 });
        }
      });
    });
  }

  async function startDownload({
    queryOrUrl,
    mode = 'video',
    roomCode = '',
    singerName = 'Guest',
    autoQueue = true,
    requesterRole = '',
    requesterGuestId = ''
  }) {
    const info = detectedStatus;
    if (!info.available) {
      return {
        error: 'yt-dlp is not installed on the server PC. Double-click install-ytdlp.bat to enable on-demand song downloads.',
        statusCode: 503
      };
    }

    const activeDownloads = Array.from(jobs.values()).filter((job) => job.status === 'downloading').length;
    if (activeDownloads >= maxConcurrentDownloads) {
      return { error: 'The host is already handling the maximum number of downloads.', statusCode: 429 };
    }

    const normalized = normalizeDownloadRequest({ queryOrUrl, mode });
    if (normalized.error) return normalized;
    const { cleanInput } = normalized;

    let target = `ytsearch1:${cleanInput}`;
    if (isSafeHttpUrl(cleanInput)) {
      const validation = await validateRemoteUrl(cleanInput);
      if (!validation.ok) return { error: validation.error, statusCode: 400 };
      target = validation.url;
    }
    const jobId = 'dl_' + crypto.randomBytes(6).toString('hex');
    const job = {
      jobId,
      query: cleanInput,
      mode: mode === 'audio' ? 'audio' : 'video',
      status: 'downloading',
      progress: 0,
      title: cleanInput,
      roomCode,
      requesterRole,
      requesterGuestId,
      requiresHostApproval: requesterRole !== 'host',
      track: null,
      error: null,
      createdAt: new Date().toISOString(),
      child: null
    };
    jobs.set(jobId, job);

    fs.mkdirSync(songsDir, { recursive: true });
    const outTemplate = path.join(songsDir, '%(title).90s.%(ext)s');
    const args = [
      '--no-playlist',
      '--max-filesize', '120M',
      '--restrict-filenames',
      '--newline',
      '-o', outTemplate
    ];

    if (job.mode === 'audio') {
      args.push('-x', '--audio-format', 'mp3', '--audio-quality', '192K');
    } else {
      args.push('-f', 'best[ext=mp4][height<=720]/best[ext=webm][height<=720]/best');
    }
    args.push('--print', 'after_move:filepath', target);

    const child = spawn(info.binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    job.child = child;
    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => {
      if (job.status !== 'downloading') return;
      job.status = 'error';
      job.error = 'Download timed out after 20 minutes.';
      child.kill();
    }, DOWNLOAD_TIMEOUT_MS);

    child.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      stdout += text;
      const pctMatch = text.match(/(\d+(?:\.\d+)?)%/);
      if (pctMatch) {
        job.progress = Math.min(99, Math.round(parseFloat(pctMatch[1])));
      }
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', (err) => {
      clearTimeout(timeout);
      job.child = null;
      if (job.status === 'cancelled') return;
      job.status = 'error';
      job.error = err.message;
    });

    child.on('close', (code) => {
      clearTimeout(timeout);
      job.child = null;
      if (job.status === 'error' || job.status === 'cancelled') return;
      if (code !== 0) {
        job.status = 'error';
        job.error = stderr.trim().split('\n').slice(-2).join(' ') || `yt-dlp exited with code ${code}`;
        return;
      }

      const lines = stdout.trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const finalPath = lines[lines.length - 1] || '';
      if (!finalPath || !isPathInside(songsDir, finalPath) || !fs.existsSync(finalPath) || !fs.statSync(finalPath).isFile()) {
        job.status = 'error';
        job.error = 'Downloaded file could not be verified inside the songs directory.';
        return;
      }
      job.progress = 100;
      job.status = 'ready';

      if (typeof onTrackDownloaded === 'function') {
        let track;
        try {
          track = onTrackDownloaded({
            finalPath,
            roomCode,
            singerName,
            autoQueue,
            requesterRole,
            requesterGuestId,
            requiresHostApproval: job.requiresHostApproval
          });
        } catch {
          job.status = 'error';
          job.error = 'Downloaded file could not be added to the local music library.';
          return;
        }
        if (!track) {
          job.status = 'error';
          job.error = 'Downloaded file was not found in the refreshed music library.';
          return;
        }
        job.track = track;
        job.title = track.title;
      }

      const completed = Array.from(jobs.values())
        .filter((entry) => entry.status !== 'downloading')
        .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
      while (jobs.size > MAX_RETAINED_JOBS && completed.length) {
        jobs.delete(completed.shift().jobId);
      }
    });

    return { job, statusCode: 202 };
  }

  return {
    getStatus: () => detectedStatus,
    searchYouTube,
    getJob: (jobId) => jobs.get(jobId) || null,
    startDownload,
    cancelDownload: (jobId) => {
      const job = jobs.get(jobId);
      if (!job) return null;
      if (job.status === 'downloading') {
        job.status = 'cancelled';
        job.error = 'The download was cancelled.';
        if (job.child && !job.child.killed) job.child.kill();
      }
      return job;
    },
    close: () => {
      for (const job of jobs.values()) {
        if (job.status !== 'downloading') continue;
        job.status = 'cancelled';
        job.error = 'The download was cancelled because the server stopped.';
        if (job.child && !job.child.killed) job.child.kill();
      }
    }
  };
}

module.exports = {
  detectYtDlp,
  isSafeHttpUrl,
  isPathInside,
  isPrivateIp,
  normalizeDownloadRequest,
  validateRemoteUrl,
  createDownloadManager
};

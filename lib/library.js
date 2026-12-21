'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { listZipEntries } = require('./zip-read');
const { ALLOWED_COVER_MIMES, MAX_COVER_BYTES, probeMediaMetadata } = require('./media-meta');

const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.flac']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mkv']);
const COVER_MIME_MAP = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp'
};

const MIME_MAP = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska'
};

const MAX_LIBRARY_TRACKS = 5000;
const MAX_LRC_BYTES = 512 * 1024;
const MAX_LRC_LINES = 2500;
const MAX_LRC_WORDS_PER_LINE = 80;
const PUBLIC_TRACK_FIELDS = [
  'id', 'title', 'artist', 'genre', 'mediaType', 'mediaUrl', 'cdgUrl', 'coverUrl', 'hasCdg',
  'hasLrc', 'ext', 'mimeType', 'sizeBytes', 'bpm', 'beatStyle', 'durationSec',
  'durationSource', 'duetFriendly', 'bilingual', 'language', 'difficulty', 'lines'
];

function makeMediaId(relPath) {
  const stablePath = String(relPath).replace(/\\/g, '/').replace(/^\.\/+/, '');
  return 'lib_' + crypto.createHash('sha1').update(stablePath).digest('hex').slice(0, 12);
}

function isPathInside(rootPath, candidatePath) {
  const relative = path.relative(path.resolve(rootPath), path.resolve(candidatePath));
  return relative === '' || (
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function safeRealPath(candidatePath, rootPath) {
  try {
    const realPath = fs.realpathSync(candidatePath);
    return isPathInside(rootPath, realPath) ? realPath : null;
  } catch {
    return null;
  }
}

function findSidecarCover(dir, baseNoExt, rootPath) {
  const candidates = [
    `${baseNoExt}.jpg`, `${baseNoExt}.jpeg`, `${baseNoExt}.png`, `${baseNoExt}.webp`,
    'cover.jpg', 'cover.png', 'folder.jpg'
  ];
  for (const name of candidates) {
    const safePath = safeRealPath(path.join(dir, name), rootPath);
    if (!safePath) continue;
    try {
      const st = fs.statSync(safePath);
      const mimeType = COVER_MIME_MAP[path.extname(name).toLowerCase()];
      if (st.isFile() && st.size > 0 && st.size <= MAX_COVER_BYTES && ALLOWED_COVER_MIMES.has(mimeType)) {
        return { coverPath: safePath, coverMimeType: mimeType };
      }
    } catch {}
  }
  return null;
}

function boundedText(value, maxLength) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLength);
}

function clonePublicLine(line) {
  if (!line || typeof line !== 'object') return null;
  const output = {
    time: Number.isFinite(Number(line.time)) ? Number(line.time) : 0,
    part: boundedText(line.part || 'ALL', 4).toUpperCase() || 'ALL',
    text: boundedText(line.text, 220)
  };
  if (Number.isFinite(Number(line.targetHz))) output.targetHz = Number(line.targetHz);
  if (line.phonetic) output.phonetic = boundedText(line.phonetic, 220);
  if (line.translation) output.translation = boundedText(line.translation, 220);
  if (Array.isArray(line.words)) {
    output.words = line.words.slice(0, MAX_LRC_WORDS_PER_LINE).map((word) => ({
      time: Number.isFinite(Number(word?.time)) ? Number(word.time) : 0,
      text: boundedText(word?.text, 80)
    })).filter((word) => word.text);
  }
  return output;
}

function toPublicTrack(track) {
  const output = {};
  for (const field of PUBLIC_TRACK_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(track || {}, field)) continue;
    if (field === 'lines') {
      output.lines = Array.isArray(track.lines)
        ? track.lines.slice(0, MAX_LRC_LINES).map(clonePublicLine).filter(Boolean)
        : [];
    } else if (field === 'mediaUrl' || field === 'cdgUrl' || field === 'coverUrl') {
      const prefix = field === 'mediaUrl' ? 'media' : field === 'cdgUrl' ? 'cdg' : 'cover';
      output[field] = typeof track[field] === 'string' && new RegExp(`^/${prefix}/[A-Za-z0-9_-]{1,80}$`).test(track[field])
        ? track[field]
        : null;
    } else {
      output[field] = track[field];
    }
  }
  return output;
}

/**
 * Parses filenames like "Journey - Don't Stop Believin'.mp3" into { artist, title }.
 */
function parseFilenameMeta(baseName) {
  const cleaned = boundedText(baseName, 180).replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const dashIdx = cleaned.indexOf(' - ');
  if (dashIdx > 0) {
    return {
      artist: boundedText(cleaned.slice(0, dashIdx), 80) || 'Local Artist',
      title: boundedText(cleaned.slice(dashIdx + 3), 120) || cleaned
    };
  }
  return {
    artist: 'Local Library',
    title: boundedText(cleaned, 120) || 'Untitled Track'
  };
}

function probeWavDuration(filePath, fileSize = null) {
  try {
    const statSize = fileSize !== null && fileSize !== undefined && Number.isFinite(Number(fileSize))
      ? Number(fileSize)
      : fs.statSync(filePath).size;
    const readLength = Math.min(Math.max(64 * 1024, 12), statSize);
    if (readLength < 44) return null;
    const buffer = Buffer.alloc(readLength);
    const fd = fs.openSync(filePath, 'r');
    try {
      const bytesRead = fs.readSync(fd, buffer, 0, readLength, 0);
      if (bytesRead < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') return null;
      let byteRate = 0;
      let dataBytes = 0;
      let offset = 12;
      while (offset + 8 <= bytesRead) {
        const chunkId = buffer.toString('ascii', offset, offset + 4);
        const chunkSize = buffer.readUInt32LE(offset + 4);
        const chunkDataStart = offset + 8;
        if (chunkId === 'fmt ' && chunkSize >= 16 && chunkDataStart + 16 <= bytesRead) {
          byteRate = buffer.readUInt32LE(chunkDataStart + 8);
        }
        if (chunkId === 'data') {
          const availableBytes = Math.max(0, statSize - chunkDataStart);
          dataBytes = Math.min(chunkSize, availableBytes);
          break;
        }
        const nextOffset = chunkDataStart + chunkSize + (chunkSize % 2);
        if (nextOffset <= offset || nextOffset > statSize) break;
        offset = nextOffset;
      }
      if (!byteRate || !dataBytes) return null;
      const durationSec = dataBytes / byteRate;
      return durationSec >= 1 && durationSec <= 86400 ? Number(durationSec.toFixed(2)) : null;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

/**
 * Recursively scans a local songs folder for audio/video files, matching .lrc files,
 * paired .cdg graphics files, and classic karaoke .zip (MP3 + CDG) bundles.
 */
function scanLocalLibrary(songsDir, parseLrcFn) {
  const tracks = [];
  const byId = new Map();

  if (!songsDir || !fs.existsSync(songsDir)) {
    return { tracks, byId, rootPath: null };
  }

  let rootPath;
  try {
    rootPath = fs.realpathSync(songsDir);
  } catch {
    return { tracks, byId, rootPath: null };
  }

  function walk(dir, depth = 0) {
    if (depth > 4 || tracks.length >= MAX_LIBRARY_TRACKS) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue;
      const fullPath = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(fullPath, depth + 1);
        continue;
      }

      const safeFullPath = safeRealPath(fullPath, rootPath);
      if (!safeFullPath) continue;
      let fileStat;
      try {
        fileStat = fs.statSync(safeFullPath);
      } catch {
        continue;
      }
      if (!fileStat.isFile()) continue;

      const ext = path.extname(ent.name).toLowerCase();
      const relPath = path.relative(rootPath, safeFullPath).replace(/\\/g, '/');
      const baseNoExt = ent.name.slice(0, -ext.length);

      // Classic Karaoke .zip bundle (MP3/WAV + CDG inside)
      if (ext === '.zip') {
        try {
          const zEntries = listZipEntries(fullPath);
          const audioEnt = zEntries.find((e) => AUDIO_EXTS.has(path.extname(e.name).toLowerCase()));
          const cdgEnt = zEntries.find((e) => path.extname(e.name).toLowerCase() === '.cdg');
          if (audioEnt && cdgEnt) {
            const id = makeMediaId(relPath);
            const parsedName = parseFilenameMeta(baseNoExt);
            const aExt = path.extname(audioEnt.name).toLowerCase();
            let sizeBytes = 0;
            sizeBytes = fileStat.size;

            const item = {
              id,
              title: parsedName.title,
              artist: parsedName.artist,
              genre: 'CD+G Karaoke',
              mediaType: 'audio',
              mediaUrl: `/media/${id}`,
              cdgUrl: `/cdg/${id}`,
              hasCdg: true,
              hasLrc: false,
              ext: aExt,
              mimeType: MIME_MAP[aExt] || 'audio/mpeg',
              sizeBytes,
              bpm: 115,
              beatStyle: 'Pop',
              durationSec: 210,
              durationSource: 'default',
              duetFriendly: false,
              bilingual: false,
              lines: [{ time: 2, part: 'ALL', targetHz: 392, text: `Playing CD+G Karaoke: ${parsedName.title}` }]
            };
            tracks.push(item);
            byId.set(id, {
              ...item,
              fullPath: safeFullPath,
              zipPath: safeFullPath,
              zipAudioEntry: audioEnt.name,
              zipCdgEntry: cdgEnt.name
            });
          }
        } catch {}
        continue;
      }

      const isAudio = AUDIO_EXTS.has(ext);
      const isVideo = VIDEO_EXTS.has(ext);
      if (!isAudio && !isVideo) continue;

      const id = makeMediaId(relPath);
      const parsedName = parseFilenameMeta(baseNoExt);

      // Check for matching .lrc file alongside the media file
      const lrcPath = path.join(dir, `${baseNoExt}.lrc`);
      let lrcMeta = { title: '', artist: '', lines: [] };
      let hasLrc = false;
      const safeLrcPath = safeRealPath(lrcPath, rootPath);
      if (safeLrcPath && typeof parseLrcFn === 'function') {
        try {
          const lrcStat = fs.statSync(safeLrcPath);
          if (lrcStat.isFile() && lrcStat.size <= MAX_LRC_BYTES) {
            lrcMeta = parseLrcFn(fs.readFileSync(safeLrcPath, 'utf8'));
          }
          hasLrc = lrcMeta.lines.length > 0;
        } catch {}
      }

      // Check for matching .cdg file alongside audio file
      const cdgPath = path.join(dir, `${baseNoExt}.cdg`);
      const safeCdgPath = isAudio ? safeRealPath(cdgPath, rootPath) : null;
      const hasCdg = Boolean(safeCdgPath);

      const sizeBytes = fileStat.size;
      const probed = ext === '.wav'
        ? { title: '', artist: '', genre: '', durationSec: probeWavDuration(safeFullPath, sizeBytes), cover: null }
        : probeMediaMetadata(safeFullPath, ext, sizeBytes);
      const sidecarCover = !probed.cover ? findSidecarCover(dir, baseNoExt, rootPath) : null;
      const hasCover = Boolean(probed.cover || sidecarCover);

      const title = lrcMeta.title || probed.title || parsedName.title;
      const artist = lrcMeta.artist || probed.artist || parsedName.artist;
      const containerDurationSec = probed.durationSec;
      const lyricDurationSec = hasLrc
        ? Math.max(45, Math.ceil(lrcMeta.lines[lrcMeta.lines.length - 1].time + 10))
        : null;
      const durationSec = containerDurationSec || lyricDurationSec || 180;
      const durationSource = containerDurationSec ? 'container' : lyricDurationSec ? 'lyrics-estimate' : 'default';

      const item = {
        id,
        title,
        artist,
        genre: hasCdg ? 'CD+G Karaoke' : (probed.genre || (isVideo ? 'Local Video' : 'Local Audio')),
        mediaType: isVideo ? 'video' : 'audio',
        mediaUrl: `/media/${id}`,
        cdgUrl: hasCdg ? `/cdg/${id}` : null,
        coverUrl: hasCover ? `/cover/${id}` : null,
        hasCdg,
        ext,
        mimeType: MIME_MAP[ext] || 'application/octet-stream',
        sizeBytes,
        hasLrc,
        bpm: 115,
        beatStyle: 'Pop',
        durationSec,
        durationSource,
        duetFriendly: lrcMeta.lines.some((l) => l.part === 'A' || l.part === 'B'),
        bilingual: false,
        lines: hasLrc
          ? lrcMeta.lines
          : [{ time: 2, part: 'ALL', targetHz: 392, text: `Playing local ${hasCdg ? 'CD+G karaoke' : isVideo ? 'karaoke video' : 'audio track'}: ${title}` }]
      };

      tracks.push(item);
      byId.set(id, {
        ...item,
        fullPath: safeFullPath,
        cdgPath: hasCdg ? safeCdgPath : null,
        embeddedCover: probed.cover || null,
        coverPath: sidecarCover ? sidecarCover.coverPath : null,
        coverMimeType: sidecarCover ? sidecarCover.coverMimeType : null
      });
    }
  }

  walk(songsDir, 0);
  tracks.sort((a, b) => a.title.localeCompare(b.title));
  return { tracks, byId, rootPath };
}

module.exports = {
  AUDIO_EXTS,
  VIDEO_EXTS,
  MIME_MAP,
  MAX_LIBRARY_TRACKS,
  MAX_LRC_BYTES,
  MAX_LRC_LINES,
  MAX_LRC_WORDS_PER_LINE,
  isPathInside,
  parseFilenameMeta,
  probeWavDuration,
  scanLocalLibrary,
  toPublicTrack
};

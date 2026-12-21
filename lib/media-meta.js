'use strict';

const fs = require('fs');

const MAX_PROBE_BYTES = 512 * 1024;
const MAX_COVER_BYTES = 2 * 1024 * 1024;
const ALLOWED_COVER_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const MPEG1_L3_BITRATES = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0
];
const MPEG1_SAMPLE_RATES = [44100, 48000, 32000, 0];

function cleanMetaString(value, maxLen = 120) {
  return String(value || '')
    .replace(/\u0000/g, '')
    .replace(/[\u0001-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function readSyncsafeInt(buf, offset) {
  return (
    ((buf[offset] & 0x7f) << 21)
    | ((buf[offset + 1] & 0x7f) << 14)
    | ((buf[offset + 2] & 0x7f) << 7)
    | (buf[offset + 3] & 0x7f)
  );
}

function decodeId3Text(frameData) {
  if (!frameData || frameData.length < 2) return '';
  const encoding = frameData[0];
  const payload = frameData.subarray(1);
  if (encoding === 0) return cleanMetaString(payload.toString('latin1'));
  if (encoding === 3) return cleanMetaString(payload.toString('utf8'));
  if (encoding === 1 || encoding === 2) {
    // Handle UTF-16 BOM or UTF-16BE
    if (encoding === 1 && payload.length >= 2 && payload[0] === 0xff && payload[1] === 0xfe) {
      return cleanMetaString(payload.subarray(2).toString('utf16le'));
    }
    const start = encoding === 1 && payload.length >= 2 && payload[0] === 0xfe && payload[1] === 0xff ? 2 : 0;
    const swapped = Buffer.alloc(Math.max(0, payload.length - start));
    for (let i = 0; i + 1 < swapped.length; i += 2) {
      swapped[i] = payload[start + i + 1];
      swapped[i + 1] = payload[start + i];
    }
    return cleanMetaString(swapped.toString('utf16le'));
  }
  return cleanMetaString(payload.toString('utf8'));
}

function normalizeCoverMime(rawMime) {
  const mime = String(rawMime || '').trim().toLowerCase();
  if (mime === 'image/jpg' || mime === 'jpg' || mime === 'jpeg') return 'image/jpeg';
  if (mime === 'png') return 'image/png';
  if (mime === 'webp') return 'image/webp';
  return ALLOWED_COVER_MIMES.has(mime) ? mime : null;
}

function parseApicFrame(frameData) {
  if (!frameData || frameData.length < 16) return null;
  const encoding = frameData[0];
  const mimeEnd = frameData.indexOf(0, 1);
  if (mimeEnd < 2 || mimeEnd > 64) return null;
  const mimeType = normalizeCoverMime(frameData.toString('ascii', 1, mimeEnd));
  if (!mimeType) return null;
  const picTypeOffset = mimeEnd + 1;
  if (picTypeOffset + 1 >= frameData.length) return null;
  let descEnd = picTypeOffset + 1;
  if (encoding === 1 || encoding === 2) {
    while (descEnd + 1 < frameData.length) {
      if (frameData[descEnd] === 0 && frameData[descEnd + 1] === 0) {
        descEnd += 2;
        break;
      }
      descEnd += 2;
    }
  } else {
    const zero = frameData.indexOf(0, descEnd);
    if (zero < 0) return null;
    descEnd = zero + 1;
  }
  const imageBytes = frameData.subarray(descEnd);
  if (!imageBytes.length || imageBytes.length > MAX_COVER_BYTES) return null;
  return { mimeType, data: Buffer.from(imageBytes) };
}

function probeMp3Metadata(filePath, fileSize) {
  const result = { title: '', artist: '', genre: '', durationSec: null, cover: null };
  try {
    const probeLen = Math.min(fileSize, MAX_PROBE_BYTES);
    if (probeLen < 16) return result;
    const fd = fs.openSync(filePath, 'r');
    try {
      const head = Buffer.alloc(Math.min(fileSize, 10));
      if (fs.readSync(fd, head, 0, head.length, 0) < 10) return result;
      let audioStart = 0;

      if (head.toString('ascii', 0, 3) === 'ID3') {
        const major = head[3];
        const tagSize = readSyncsafeInt(head, 6);
        audioStart = Math.min(fileSize, 10 + tagSize);
        const tagReadLen = Math.min(tagSize, MAX_COVER_BYTES + 65536);
        if (major >= 3 && major <= 4 && tagReadLen > 10) {
          const tagBuf = Buffer.alloc(tagReadLen);
          const readBytes = fs.readSync(fd, tagBuf, 0, tagReadLen, 10);
          let pos = 0;
          while (pos + 10 <= readBytes) {
            const frameId = tagBuf.toString('ascii', pos, pos + 4);
            if (!/^[A-Z0-9]{4}$/.test(frameId)) break;
            const frameSize = major === 4
              ? readSyncsafeInt(tagBuf, pos + 4)
              : tagBuf.readUInt32BE(pos + 4);
            if (frameSize <= 0 || pos + 10 + frameSize > readBytes) break;
            const frameData = tagBuf.subarray(pos + 10, pos + 10 + frameSize);
            if (frameId === 'TIT2' && !result.title) result.title = decodeId3Text(frameData);
            else if (frameId === 'TPE1' && !result.artist) result.artist = decodeId3Text(frameData);
            else if (frameId === 'TCON' && !result.genre) result.genre = decodeId3Text(frameData);
            else if (frameId === 'APIC' && !result.cover) result.cover = parseApicFrame(frameData);
            pos += 10 + frameSize;
          }
        }
      }

      // Scan for first MPEG-1 Layer III sync frame to estimate CBR duration
      const scanLen = Math.min(4096, Math.max(0, fileSize - audioStart));
      if (scanLen >= 4) {
        const frameBuf = Buffer.alloc(scanLen);
        const got = fs.readSync(fd, frameBuf, 0, scanLen, audioStart);
        for (let i = 0; i + 4 <= got; i++) {
          if (frameBuf[i] === 0xff && (frameBuf[i + 1] & 0xe0) === 0xe0) {
            const versionBits = (frameBuf[i + 1] >> 3) & 0x03;
            const layerBits = (frameBuf[i + 1] >> 1) & 0x03;
            const bitrateIdx = (frameBuf[i + 2] >> 4) & 0x0f;
            const sampleRateIdx = (frameBuf[i + 2] >> 2) & 0x03;
            if (versionBits === 3 && layerBits === 1) {
              const bitrateKbps = MPEG1_L3_BITRATES[bitrateIdx];
              const sampleRate = MPEG1_SAMPLE_RATES[sampleRateIdx];
              if (bitrateKbps > 0 && sampleRate > 0) {
                const audioBytes = Math.max(0, fileSize - (audioStart + i));
                const sec = (audioBytes * 8) / (bitrateKbps * 1000);
                if (sec >= 1 && sec <= 86400) result.durationSec = Number(sec.toFixed(2));
                break;
              }
            }
          }
        }
      }
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return result;
  }
  return result;
}

function probeFlacMetadata(filePath, fileSize) {
  const result = { title: '', artist: '', genre: '', durationSec: null, cover: null };
  try {
    const readLen = Math.min(fileSize, MAX_COVER_BYTES + 65536);
    if (readLen < 42) return result;
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(readLen);
      const bytesRead = fs.readSync(fd, buf, 0, readLen, 0);
      if (bytesRead < 42 || buf.toString('ascii', 0, 4) !== 'fLaC') return result;
      let offset = 4;
      while (offset + 4 <= bytesRead) {
        const header = buf[offset];
        const isLast = (header & 0x80) !== 0;
        const blockType = header & 0x7f;
        const blockLen = (buf[offset + 1] << 16) | (buf[offset + 2] << 8) | buf[offset + 3];
        const blockStart = offset + 4;
        if (blockStart + blockLen > bytesRead) break;

        if (blockType === 0 && blockLen >= 34) {
          // STREAMINFO: sampleRate (20 bits) & totalSamples (36 bits)
          const b10 = buf[blockStart + 10];
          const b11 = buf[blockStart + 11];
          const b12 = buf[blockStart + 12];
          const b13 = buf[blockStart + 13];
          const sampleRate = (b10 << 12) | (b11 << 4) | (b12 >> 4);
          const totalHigh = b13 & 0x0f;
          const totalLow = buf.readUInt32BE(blockStart + 14);
          const totalSamples = totalHigh * 4294967296 + totalLow;
          if (sampleRate > 0 && totalSamples > 0) {
            const sec = totalSamples / sampleRate;
            if (sec >= 1 && sec <= 86400) result.durationSec = Number(sec.toFixed(2));
          }
        } else if (blockType === 4 && blockLen >= 8) {
          // VORBIS_COMMENT
          let pos = blockStart;
          const vendorLen = buf.readUInt32LE(pos);
          pos += 4 + vendorLen;
          if (pos + 4 <= blockStart + blockLen) {
            const count = Math.min(64, buf.readUInt32LE(pos));
            pos += 4;
            for (let i = 0; i < count && pos + 4 <= blockStart + blockLen; i++) {
              const len = buf.readUInt32LE(pos);
              pos += 4;
              if (pos + len > blockStart + blockLen) break;
              const entry = buf.toString('utf8', pos, pos + len);
              pos += len;
              const eq = entry.indexOf('=');
              if (eq > 0) {
                const key = entry.slice(0, eq).toUpperCase();
                const val = cleanMetaString(entry.slice(eq + 1));
                if (key === 'TITLE' && !result.title) result.title = val;
                else if (key === 'ARTIST' && !result.artist) result.artist = val;
                else if (key === 'GENRE' && !result.genre) result.genre = val;
              }
            }
          }
        } else if (blockType === 6 && !result.cover && blockLen >= 32) {
          // PICTURE block
          let pos = blockStart + 4; // skip picture type
          const mimeLen = buf.readUInt32BE(pos);
          pos += 4;
          if (pos + mimeLen + 4 <= blockStart + blockLen) {
            const mimeType = normalizeCoverMime(buf.toString('ascii', pos, pos + mimeLen));
            pos += mimeLen;
            const descLen = buf.readUInt32BE(pos);
            pos += 4 + descLen + 16; // skip desc + width/height/depth/colors
            if (mimeType && pos + 4 <= blockStart + blockLen) {
              const dataLen = buf.readUInt32BE(pos);
              pos += 4;
              if (dataLen > 0 && dataLen <= MAX_COVER_BYTES && pos + dataLen <= blockStart + blockLen) {
                result.cover = { mimeType, data: Buffer.from(buf.subarray(pos, pos + dataLen)) };
              }
            }
          }
        }

        offset = blockStart + blockLen;
        if (isLast) break;
      }
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return result;
  }
  return result;
}

function probeMp4Duration(filePath, fileSize) {
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const scanRange = (start, end, depth = 0) => {
        if (depth > 3) return null;
        let offset = start;
        const header = Buffer.alloc(16);
        while (offset + 8 <= end) {
          if (fs.readSync(fd, header, 0, 8, offset) < 8) break;
          let size = header.readUInt32BE(0);
          const type = header.toString('ascii', 4, 8);
          let headerLen = 8;
          if (size === 1 && offset + 16 <= end) {
            if (fs.readSync(fd, header, 8, 8, offset + 8) < 8) break;
            size = Number(header.readBigUInt64BE(8));
            headerLen = 16;
          } else if (size === 0) {
            size = end - offset;
          }
          if (size < headerLen || offset + size > end) break;
          if (type === 'moov') {
            const found = scanRange(offset + headerLen, offset + size, depth + 1);
            if (found !== null) return found;
          } else if (type === 'mvhd') {
            const mvhdLen = Math.min(36, size - headerLen);
            if (mvhdLen >= 20) {
              const mvhd = Buffer.alloc(mvhdLen);
              fs.readSync(fd, mvhd, 0, mvhdLen, offset + headerLen);
              const version = mvhd[0];
              let timescale = 0;
              let duration = 0;
              if (version === 0 && mvhdLen >= 20) {
                timescale = mvhd.readUInt32BE(12);
                duration = mvhd.readUInt32BE(16);
              } else if (version === 1 && mvhdLen >= 32) {
                timescale = mvhd.readUInt32BE(20);
                duration = Number(mvhd.readBigUInt64BE(24));
              }
              if (timescale > 0 && duration > 0) {
                const sec = duration / timescale;
                if (sec >= 1 && sec <= 86400) return Number(sec.toFixed(2));
              }
            }
          }
          offset += size;
        }
        return null;
      };
      return scanRange(0, fileSize, 0);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

function probeMediaMetadata(filePath, ext, fileSize) {
  const lower = String(ext || '').toLowerCase();
  if (lower === '.mp3') return probeMp3Metadata(filePath, fileSize);
  if (lower === '.flac') return probeFlacMetadata(filePath, fileSize);
  if (lower === '.mp4' || lower === '.m4a') {
    return { title: '', artist: '', genre: '', durationSec: probeMp4Duration(filePath, fileSize), cover: null };
  }
  return { title: '', artist: '', genre: '', durationSec: null, cover: null };
}

module.exports = {
  ALLOWED_COVER_MIMES,
  MAX_COVER_BYTES,
  probeFlacMetadata,
  probeMediaMetadata,
  probeMp3Metadata,
  probeMp4Duration
};

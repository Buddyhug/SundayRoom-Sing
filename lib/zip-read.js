'use strict';

const fs = require('fs');
const zlib = require('zlib');

const MAX_ZIP_BYTES = 250 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 2048;
const MAX_ZIP_ENTRY_BYTES = 200 * 1024 * 1024;

/**
 * Lightweight zero-dependency ZIP reader (supports Stored method 0 & Deflate method 8)
 * designed for classic karaoke .zip bundles containing .mp3 + .cdg pairs.
 */
function listZipEntries(zipPath) {
  let stat;
  try {
    stat = fs.statSync(zipPath);
  } catch {
    return [];
  }
  if (!stat.isFile() || stat.size > MAX_ZIP_BYTES) return [];
  const buf = fs.readFileSync(zipPath);
  // Locate End of Central Directory record (signature 0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return [];

  const totalEntries = Math.min(buf.readUInt16LE(eocdOffset + 10), MAX_ZIP_ENTRIES);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if (cdOffset >= buf.length) return [];
  const entries = [];
  let pos = cdOffset;

  for (let idx = 0; idx < totalEntries && pos + 46 <= buf.length; idx++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const compression = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const uncompressedSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    if (pos + 46 + nameLen + extraLen + commentLen > buf.length) break;
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');

    entries.push({
      name,
      compression,
      compressedSize,
      uncompressedSize,
      localHeaderOffset
    });
    pos += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

function extractZipEntry(zipPath, targetName) {
  const stat = fs.statSync(zipPath);
  if (!stat.isFile() || stat.size > MAX_ZIP_BYTES) throw new Error('ZIP archive exceeds the configured safety limit.');
  const buf = fs.readFileSync(zipPath);
  const entries = listZipEntries(zipPath);
  const entry = entries.find((e) => e.name === targetName);
  if (!entry) return null;
  if (entry.uncompressedSize > MAX_ZIP_ENTRY_BYTES || entry.compressedSize > buf.length) {
    throw new Error('ZIP entry exceeds the configured safety limit.');
  }

  const lh = entry.localHeaderOffset;
  if (lh + 30 > buf.length || buf.readUInt32LE(lh) !== 0x04034b50) return null;
  const nameLen = buf.readUInt16LE(lh + 26);
  const extraLen = buf.readUInt16LE(lh + 28);
  const dataStart = lh + 30 + nameLen + extraLen;
  if (dataStart < 0 || dataStart > buf.length || dataStart + entry.compressedSize > buf.length) return null;
  const compressed = buf.subarray(dataStart, dataStart + entry.compressedSize);

  if (entry.compression === 0) return Buffer.from(compressed);
  if (entry.compression === 8) return zlib.inflateRawSync(compressed, { maxOutputLength: MAX_ZIP_ENTRY_BYTES });
  throw new Error(`Unsupported ZIP compression method: ${entry.compression}`);
}

module.exports = {
  MAX_ZIP_BYTES,
  MAX_ZIP_ENTRIES,
  MAX_ZIP_ENTRY_BYTES,
  listZipEntries,
  extractZipEntry
};

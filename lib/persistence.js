'use strict';

const fs = require('fs');
const crypto = require('crypto');

const PERSISTENCE_VERSION = 1;

function readPersistedJson(filePath) {
  const candidates = [filePath, `${filePath}.bak`];
  let lastError = null;
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    if (!fs.existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      const isEnvelope = parsed && typeof parsed === 'object'
        && Number.isInteger(parsed.version)
        && Object.prototype.hasOwnProperty.call(parsed, 'data');
      if (isEnvelope && parsed.version !== PERSISTENCE_VERSION) {
        lastError = new Error(`Unsupported persistence version ${parsed.version}`);
        continue;
      }
      return {
        value: isEnvelope ? parsed.data : parsed,
        recovered: index > 0,
        version: isEnvelope ? parsed.version : 0
      };
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError) throw lastError;
  return null;
}

function writeJsonAtomically(filePath, value) {
  const tempPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const backupPath = `${filePath}.bak`;
  const content = JSON.stringify({
    version: PERSISTENCE_VERSION,
    updatedAt: new Date().toISOString(),
    data: value
  }, null, 2);
  try {
    fs.writeFileSync(tempPath, content, { encoding: 'utf8', mode: 0o600 });
    if (fs.existsSync(filePath)) fs.copyFileSync(filePath, backupPath);
    fs.renameSync(tempPath, filePath);
  } catch (err) {
    try { fs.rmSync(tempPath, { force: true }); } catch {}
    throw err;
  }
}

module.exports = {
  PERSISTENCE_VERSION,
  readPersistedJson,
  writeJsonAtomically
};

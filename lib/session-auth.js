'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function encode(value) {
  return Buffer.from(value).toString('base64url');
}

function decode(value) {
  return Buffer.from(value, 'base64url').toString('utf8');
}

function loadSecret(secretFile) {
  fs.mkdirSync(path.dirname(secretFile), { recursive: true });
  if (fs.existsSync(secretFile)) {
    const secret = fs.readFileSync(secretFile);
    if (secret.length >= 32) return secret;
  }
  const secret = crypto.randomBytes(32);
  fs.writeFileSync(secretFile, secret, { mode: 0o600 });
  return secret;
}

function createSessionManager({ dataDir, ttlMs = 30 * 24 * 60 * 60 * 1000 } = {}) {
  const secret = loadSecret(path.join(dataDir, 'session-secret'));

  function sign(encodedPayload) {
    return crypto.createHmac('sha256', secret).update(encodedPayload).digest('base64url');
  }

  function issue(payload) {
    const body = {
      ...payload,
      sessionId: crypto.randomBytes(12).toString('hex'),
      issuedAt: Date.now(),
      expiresAt: Date.now() + ttlMs
    };
    const encodedPayload = encode(JSON.stringify(body));
    return `${encodedPayload}.${sign(encodedPayload)}`;
  }

  function verify(token) {
    if (typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    const expected = sign(parts[0]);
    const supplied = Buffer.from(parts[1]);
    const expectedBuffer = Buffer.from(expected);
    if (supplied.length !== expectedBuffer.length || !crypto.timingSafeEqual(supplied, expectedBuffer)) return null;
    try {
      const payload = JSON.parse(decode(parts[0]));
      if (!payload || typeof payload !== 'object' || payload.expiresAt <= Date.now()) return null;
      return payload;
    } catch {
      return null;
    }
  }

  return { issue, verify };
}

module.exports = { createSessionManager };

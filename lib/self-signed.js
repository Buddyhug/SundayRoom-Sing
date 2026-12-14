'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Minimal ASN.1 DER encoding helpers for X.509v3 self-signed TLS certificates
function derLength(len) {
  if (len < 128) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag, content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.concat(content);
  return Buffer.concat([Buffer.from([tag]), derLength(buf.length), buf]);
}

function derSeq(items) { return derTag(0x30, items); }
function derSet(items) { return derTag(0x31, items); }

function derInt(bufOrNum) {
  let buf;
  if (typeof bufOrNum === 'number') {
    const hex = bufOrNum.toString(16);
    buf = Buffer.from(hex.length % 2 ? '0' + hex : hex, 'hex');
  } else {
    buf = Buffer.from(bufOrNum);
  }
  // Strip leading zeros while keeping positive sign bit
  let i = 0;
  while (i < buf.length - 1 && buf[i] === 0 && (buf[i + 1] & 0x80) === 0) i++;
  buf = buf.subarray(i);
  if (buf[0] & 0x80) buf = Buffer.concat([Buffer.from([0x00]), buf]);
  return derTag(0x02, buf);
}

function derBitString(buf) {
  return derTag(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
}

function derOctetString(buf) {
  return derTag(0x04, buf);
}

function derNull() {
  return Buffer.from([0x05, 0x00]);
}

function derOid(oidStr) {
  const parts = oidStr.split('.').map(Number);
  const out = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let val = parts[i];
    const enc = [val & 0x7f];
    val >>= 7;
    while (val > 0) {
      enc.unshift((val & 0x7f) | 0x80);
      val >>= 7;
    }
    out.push(...enc);
  }
  return derTag(0x06, Buffer.from(out));
}

function derUtf8(str) {
  return derTag(0x0c, Buffer.from(str, 'utf8'));
}

function derUtcTime(date) {
  const pad = (n) => String(n).padStart(2, '0');
  const yy = pad(date.getUTCFullYear() % 100);
  const str = `${yy}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  return derTag(0x17, Buffer.from(str, 'ascii'));
}

function buildName(cn) {
  return derSeq([
    derSet([derSeq([derOid('2.5.4.3'), derUtf8(cn)])]),
    derSet([derSeq([derOid('2.5.4.10'), derUtf8('karaoke-mvp Gold Edition')])])
  ]);
}

function buildSanExtension(dnsNames = [], ipv4List = []) {
  const entries = [];
  for (const dns of dnsNames) {
    if (!dns) continue;
    entries.push(derTag(0x82, Buffer.from(dns, 'ascii'))); // dNSName [2]
  }
  for (const ip of ipv4List) {
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) continue;
    const octets = ip.split('.').map((n) => parseInt(n, 10) & 0xff);
    entries.push(derTag(0x87, Buffer.from(octets))); // iPAddress [7]
  }
  const sanVal = derSeq(entries);
  // subjectAltName OID 2.5.29.17
  return derSeq([derOid('2.5.29.17'), derOctetString(sanVal)]);
}

function derToPem(derBuf, label) {
  const b64 = derBuf.toString('base64');
  const lines = b64.match(/.{1,64}/g) || [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

/**
 * Generates a self-signed RSA-2048 X.509v3 TLS certificate valid for 3 years
 * covering localhost, 127.0.0.1, karaoke.local, and the host's LAN IPv4 address.
 * Zero external tools (no openssl needed — works natively on Windows, macOS, Linux).
 */
function generateSelfSignedCert({ lanIp = '', hostname = '' } = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });

  const sha256WithRsaAlg = derSeq([derOid('1.2.840.113549.1.1.11'), derNull()]);
  const serial = crypto.randomBytes(12);
  serial[0] &= 0x7f;
  if (serial[0] === 0) serial[0] = 1;

  const now = new Date(Date.now() - 60_000);
  const later = new Date(Date.now() + 3 * 365 * 24 * 60 * 60 * 1000);

  const dnsNames = Array.from(new Set(['localhost', 'karaoke.local', hostname].filter(Boolean)));
  const ips = Array.from(new Set(['127.0.0.1', lanIp].filter((x) => /^\d+\.\d+\.\d+\.\d+$/.test(x || ''))));

  // BasicConstraints (CA=false) + SubjectAltName
  const basicConstraints = derSeq([derOid('2.5.29.19'), derOctetString(derSeq([]))]);
  const sanExt = buildSanExtension(dnsNames, ips);
  const extensions = derTag(0xa3, derSeq([basicConstraints, sanExt]));

  const tbsCertificate = derSeq([
    derTag(0xa0, derInt(2)), // v3
    derInt(serial),
    sha256WithRsaAlg,
    buildName('karaoke.local'),
    derSeq([derUtcTime(now), derUtcTime(later)]),
    buildName('karaoke.local'),
    publicKey, // already a DER SubjectPublicKeyInfo SEQUENCE
    extensions
  ]);

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(tbsCertificate);
  const signature = signer.sign(privateKey);

  const certDer = derSeq([
    tbsCertificate,
    sha256WithRsaAlg,
    derBitString(signature)
  ]);

  return {
    key: privateKey,
    cert: derToPem(certDer, 'CERTIFICATE')
  };
}

function getOrCreateCert(certDir, opts = {}) {
  fs.mkdirSync(certDir, { recursive: true });
  const keyPath = path.join(certDir, 'server.key');
  const certPath = path.join(certDir, 'server.crt');

  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    return {
      key: fs.readFileSync(keyPath, 'utf8'),
      cert: fs.readFileSync(certPath, 'utf8'),
      keyPath,
      certPath
    };
  }

  const generated = generateSelfSignedCert(opts);
  fs.writeFileSync(keyPath, generated.key, 'utf8');
  fs.writeFileSync(certPath, generated.cert, 'utf8');
  return { ...generated, keyPath, certPath };
}

module.exports = {
  generateSelfSignedCert,
  getOrCreateCert
};

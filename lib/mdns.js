'use strict';

const dgram = require('dgram');

const MDNS_ADDR = '224.0.0.251';
const MDNS_PORT = 5353;

function encodeDnsName(name) {
  const parts = name.replace(/\.$/, '').split('.');
  const chunks = [];
  for (const part of parts) {
    const buf = Buffer.from(part, 'utf8');
    chunks.push(Buffer.from([buf.length]), buf);
  }
  chunks.push(Buffer.from([0]));
  return Buffer.concat(chunks);
}

function parseDnsQuestionName(msg, offset = 12) {
  const labels = [];
  let pos = offset;
  let guard = 0;
  while (pos < msg.length && guard++ < 64) {
    const len = msg[pos];
    if (len === 0) return { name: labels.join('.').toLowerCase(), nextOffset: pos + 1 };
    if ((len & 0xc0) === 0xc0) return { name: labels.join('.').toLowerCase(), nextOffset: pos + 2 };
    pos += 1;
    if (pos + len > msg.length) break;
    labels.push(msg.subarray(pos, pos + len).toString('utf8'));
    pos += len;
  }
  return { name: '', nextOffset: pos };
}

/**
 * Builds an RFC 6762 mDNS Type-A response packet mapping `<hostname>` (e.g. karaoke.local)
 * to the host's IPv4 address.
 */
function buildMdnsAResponse(hostname, ipv4, ttlSec = 120) {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(0, 0);      // Transaction ID = 0 for mDNS
  header.writeUInt16BE(0x8400, 2); // QR=1 (Response), AA=1 (Authoritative)
  header.writeUInt16BE(0, 4);      // QDCOUNT
  header.writeUInt16BE(1, 6);      // ANCOUNT = 1
  header.writeUInt16BE(0, 8);      // NSCOUNT
  header.writeUInt16BE(0, 10);     // ARCOUNT

  const nameBuf = encodeDnsName(hostname);
  const meta = Buffer.alloc(10);
  meta.writeUInt16BE(1, 0);        // TYPE = A
  meta.writeUInt16BE(0x8001, 2);   // CLASS = IN + cache-flush bit
  meta.writeUInt32BE(ttlSec, 4);   // TTL
  meta.writeUInt16BE(4, 8);        // RDLENGTH = 4 bytes

  const octets = ipv4.split('.').map((n) => Math.max(0, Math.min(255, parseInt(n, 10) || 0)));
  const rdata = Buffer.from(octets.length === 4 ? octets : [127, 0, 0, 1]);

  return Buffer.concat([header, nameBuf, meta, rdata]);
}

/**
 * Starts a lightweight, zero-dependency mDNS responder so phones and TVs on the LAN
 * can reach `http://karaoke.local:3000/` without typing an IP address.
 * Fails silently if the host OS/sandbox blocks UDP 5353 multicast.
 */
function startMdnsResponder(hostname = 'karaoke.local', ipv4 = '127.0.0.1') {
  const target = hostname.toLowerCase();
  if (!ipv4 || ipv4 === 'localhost' || !/^\d+\.\d+\.\d+\.\d+$/.test(ipv4)) {
    return { active: false, hostname: target, close: () => {} };
  }

  let socket;
  let active = false;
  try {
    socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

    socket.on('error', () => {
      active = false;
    });

    socket.on('message', (msg) => {
      if (msg.length < 16) return;
      const flags = msg.readUInt16BE(2);
      const isQuery = (flags & 0x8000) === 0;
      const qdcount = msg.readUInt16BE(4);
      if (!isQuery || qdcount === 0) return;

      const { name } = parseDnsQuestionName(msg, 12);
      if (name === target) {
        const resp = buildMdnsAResponse(target, ipv4);
        socket.send(resp, 0, resp.length, MDNS_PORT, MDNS_ADDR, () => {});
      }
    });

    socket.bind(MDNS_PORT, () => {
      try {
        socket.addMembership(MDNS_ADDR);
        socket.setMulticastTTL(255);
        active = true;
        // Proactive announcement on startup
        const announce = buildMdnsAResponse(target, ipv4);
        socket.send(announce, 0, announce.length, MDNS_PORT, MDNS_ADDR, () => {});
      } catch {
        active = false;
      }
    });
  } catch {
    return { active: false, hostname: target, close: () => {} };
  }

  return {
    get active() { return active; },
    hostname: target,
    close: () => {
      try { socket.close(); } catch {}
    }
  };
}

module.exports = {
  encodeDnsName,
  parseDnsQuestionName,
  buildMdnsAResponse,
  startMdnsResponder
};

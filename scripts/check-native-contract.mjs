import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checks = [
  ['Android phone client', 'android/app/src/main/java/com/buddyhug/sundayroomsing/android/MainActivity.java', ['/api/health', '/api/capabilities', 'roomSessions']],
  ['Android TV client', 'androidtv/app/src/main/java/com/buddyhug/sundayroomsing/tv/MainActivity.java', ['/api/health', '/api/capabilities', 'cdgPlayback']],
  ['Apple phone client', 'apple/SundayRoomSing/RoomClient.swift', ['/api/health', '/api/capabilities', 'GUEST_JOIN', 'HOST_CREATE_ROOM']],
  ['Apple TV client', 'tvos/SundayRoomSingTV/RoomClient.swift', ['/api/health', '/api/capabilities', 'STAGE_JOIN']]
];

for (const [label, relativePath, requiredTokens] of checks) {
  const filePath = path.join(root, relativePath);
  const source = fs.readFileSync(filePath, 'utf8');
  if (/localhost|10\.0\.2\.2/i.test(source)) throw new Error(`${label} must not assume localhost or an emulator-only host on a physical device.`);
  const missing = requiredTokens.filter((token) => !source.includes(token));
  if (missing.length) throw new Error(`${label} is missing contract token(s): ${missing.join(', ')}`);
  console.log(`${label}: shared readiness/session contract present.`);
}

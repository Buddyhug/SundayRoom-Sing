import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifacts = [
  ['Android phone/tablet', path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')],
  ['Android TV', path.join(root, 'androidtv', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')]
];

for (const [label, artifact] of artifacts) {
  const stat = fs.statSync(artifact, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size < 1024) {
    throw new Error(`${label} debug APK is missing or unexpectedly small: ${artifact}`);
  }
  console.log(`${label} debug APK ready (${stat.size} bytes): ${artifact}`);
}

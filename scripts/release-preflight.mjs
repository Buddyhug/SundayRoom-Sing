import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const baseUrl = process.argv[2] || 'http://localhost:3000';
const expectedRoom = process.argv[3] || '';
const scriptRoot = path.dirname(fileURLToPath(import.meta.url));

const checks = [
  ['roadmap checkpoint', ['roadmap-checkpoint.mjs']],
  ['native protocol contracts', ['check-native-contract.mjs']],
  ['server health', ['check-sundayroom-health.mjs', baseUrl, expectedRoom].filter(Boolean)]
];

for (const [label, args] of checks) {
  console.log(`\n=== ${label} ===`);
  const result = spawnSync(process.execPath, args.map((arg, index) => index === 0 ? path.join(scriptRoot, arg) : arg), { stdio: 'inherit', shell: false });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

console.log('\n=== Docker Compose configuration ===');
const dockerCheck = spawnSync('docker', ['compose', 'config', '--quiet'], { stdio: 'inherit', shell: false });
if (dockerCheck.error) throw dockerCheck.error;
if (dockerCheck.status !== 0) process.exit(dockerCheck.status || 1);

console.log('\nRelease preflight passed.');

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');

test('roadmap checkpoint output keeps hierarchical labels and final target', () => {
  const script = path.join(__dirname, '..', 'scripts', 'roadmap-checkpoint.mjs');
  const output = execFileSync(process.execPath, [script], { encoding: 'utf8' });

  assert.match(output, /Current: \d+(?:\.\d+)+/);
  assert.match(output, /Completed gate: \d+(?:\.\d+)+/);
  assert.match(output, /Next acceptance: \d+(?:\.\d+)+/);
  assert.match(output, /8\.0\.0/);
});

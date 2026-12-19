'use strict';

const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const { promisify } = require('node:util');

const run = promisify(execFile);
const script = path.join(__dirname, '..', 'scripts', 'check-sundayroom-health.mjs');

test('health check rejects an unrelated listener on the supplied port', async (t) => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<h1>Another service</h1>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}`;

  await assert.rejects(run(process.execPath, [script, url]), (error) => {
    assert.equal(error.code, 1);
    assert.ok(error.stderr.includes(`${url}/api/health should return application/json`));
    return true;
  });
});

test('health check rejects empty karaoke pages even when APIs look healthy', async (t) => {
  const server = http.createServer((req, res) => {
    if (req.url === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ status: 'ok', version: '10.0.0', roomCodes: [] }));
    }
    if (req.url === '/api/capabilities') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ version: '10.0.0', capabilities: { roomSessions: true, cdgPlayback: true } }));
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}`;

  await assert.rejects(run(process.execPath, [script, url]), (error) => {
    assert.equal(error.code, 1);
    assert.ok(error.stderr.includes('did not contain the expected application marker'));
    return true;
  });
});

'use strict';

const { spawn } = require('node:child_process');
const electron = require('electron');

const child = spawn(electron, ['.'], {
  cwd: __dirname,
  env: { ...process.env, KARAOKE_KIOSK: '1' },
  stdio: 'inherit',
  windowsHide: false
});

child.on('error', (error) => {
  console.error(`Unable to start Electron kiosk: ${error.message}`);
  process.exitCode = 1;
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exitCode = code ?? 1;
});

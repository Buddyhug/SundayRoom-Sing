'use strict';

const path = require('path');
const { app, BrowserWindow, globalShortcut } = require('electron');
const { createServerInstance } = require('../server');

const PORT = Number(process.env.PORT || 3000);
const KIOSK_MODE = process.env.KARAOKE_KIOSK === '1';

let mainWindow = null;
let karaokeServer = null;

async function bootEmbeddedServer() {
  karaokeServer = createServerInstance({
    dataDir: path.join(app.getPath('userData'), 'data'),
    enableMdns: true
  });
  await new Promise((resolve) => karaokeServer.server.listen(PORT, '0.0.0.0', resolve));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    backgroundColor: '#0c0e12',
    fullscreen: KIOSK_MODE,
    kiosk: KIOSK_MODE,
    autoHideMenuBar: true,
    title: 'karaoke-mvp v10.0 Gold Edition — TV Host Stage',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  // Grant microphone & camera permissions automatically for local stage DSP / AR backdrop
  mainWindow.webContents.session.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(['media', 'fullscreen', 'clipboard-sanitized-write'].includes(permission));
  });

  mainWindow.loadURL(`http://127.0.0.1:${PORT}/host.html`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  await bootEmbeddedServer();
  createWindow();

  globalShortcut.register('F11', () => {
    if (mainWindow) mainWindow.setFullScreen(!mainWindow.isFullScreen());
  });
  globalShortcut.register('Escape', () => {
    if (mainWindow && mainWindow.isFullScreen()) mainWindow.setFullScreen(false);
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', async () => {
  globalShortcut.unregisterAll();
  if (karaokeServer) {
    await karaokeServer.close();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

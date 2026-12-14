'use strict';

const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('KaraokeDesktop', {
  isDesktopApp: true,
  platform: process.platform
});

# Electron Native Desktop / TV Kiosk App (`desktop/`)

Launches the embedded `karaoke-mvp` server (with `karaoke.local` mDNS discovery) and opens the TV Host Stage directly in a native desktop window — auto-granting mic/camera permissions for live DSP and AR Camera Backdrop.

## Run Locally on Windows / macOS / Linux

```bash
cd desktop
npm install
npm start          # Standard desktop window (press F11 for fullscreen)
npm run start:kiosk # Launch directly in TV fullscreen kiosk mode (Windows and macOS)
```

## Build a Windows Installer (`.exe`)

```bash
cd desktop
npm run dist:win
```

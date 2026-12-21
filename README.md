# SundayRoom Sing

A local-first, zero-install living-room karaoke suite built with Node.js, Express, and WebSockets. The milestone-one surface is the new `sing.html` Host Stage and Guest Remote; the original donor pages remain available for comparison but are not the active product shell.

## Quick Start

```bash
npm install
npm start
```

Or on Windows LANs, double-click **`start-karaoke.bat`** or run **`start-karaoke.ps1`** (auto-detects your local IPv4 address and prints all URLs).

## Roadmap Progress Labels

Progress updates use hierarchical numeric labels so each milestone can be tracked without losing nested roadmap detail. For example, `1.7.4` means Milestone 1, subtask 7, checkpoint 4, while `1.7.1.2.1` can identify a deeper implementation step; completed checkpoints remain in the log and the active label identifies the next acceptance gate.

Every repository verification and Android TV build must print the active checkpoint first. Run `npm run roadmap:checkpoint` directly to display it without starting a build; update `scripts/roadmap-checkpoint.mjs` whenever a gate changes.

- **Current:** `3.0.7` — Two emulator Android clients pass room and `Bohemian Rhapsody` playback acceptance through the ADB-reverse LAN harness.
- **Completed:** `1.1.0` server/session baseline, `1.2.0` host/guest room isolation, `1.3.0` queue and playback contracts, `1.4.0` local media and lyric surface, `1.5.0` signed native-TV stage sessions.
- **Completed:** `1.6.0` Android TV/Shield read-only stage validated against live `KVCV`, including remote focus, connection test, signed stage join, room state, lyrics, and connected status.
- **Completed:** `1.7.1` reconnect, authorized playback, and guest-permission checks pass together across two phones and the browser host.
- **Completed:** `2.0.0` local host playback advances the queue when a track ends, with autoplay fallback behavior covered by regression tests.
- **Completed:** `2.0.1` host seeking updates the authoritative playback clock while keeping lyrics and CD+G synchronized.
- **Completed:** `3.0.1` microphone permissions and unsupported output routing report truthful, recoverable device states.
- **Completed:** `3.0.2` soundcheck persistence, disconnected-device recovery, Android setup replacement behavior, and playback failure recovery.
- **Completed:** `3.0.3` Android LAN acceptance passes on two independent phone emulators with shared room and playback state.
- **Completed:** `3.0.4` native queue readiness and room-error handling pass after live two-device Android acceptance.
- **Completed:** `3.0.5` native queue confirmation follows server room state and passes live two-device Android acceptance.
- **Completed:** `3.0.6` browser, legacy Host, Android phone, and Android TV stale-room/session recovery implementation.
- **Completed:** `3.0.7` legacy Host Stage publishes revisioned authoritative playback updates for connected stages, including play, pause, media failure, and song-end transitions.
- **Next:** `3.0.8` physical LAN and Shield/hardware acceptance for the sound/device-readiness batch.
- **Remaining milestones:** `2` complete karaoke playback, `3` sound and AI, `4` party and arcade, `5` recap/recording/road trip, `6` packaging/deployment, `7` original SundayRoom vision, `8.0.0` release hardening and final acceptance.

### Native App Expansion Track

After `8.0.0`, the roadmap continues with independent native clients. Each app gets its own project, release pipeline, signed-session integration, offline/error states, accessibility pass, and physical-device acceptance; native clients must remain compatible with the shared SundayRoom protocol rather than creating separate room state.

- **`9.0.0` Android:** phone host/guest app with QR join, queue control, lyrics, playback clock, reconnect handling, microphone permissions, and Android release packaging.
- **`10.0.0` Android TV:** dedicated TV stage app with remote navigation, LAN setup, authorized local playback, lyrics/CD+G rendering, and Shield/Android TV acceptance.
- **`11.0.0` Apple:** iPhone/iPad host/guest app with QR join, queue control, lyrics, reconnect handling, microphone permissions, and App Store/TestFlight packaging.
- **`12.0.0` Apple TV:** dedicated tvOS stage app with Siri Remote navigation, LAN setup, authorized local playback, lyrics/CD+G rendering, and Apple TV acceptance.
- **Native quality gate:** every client must pass room isolation, signed-session authorization, reconnect, playback-clock synchronization, media permission, and accessibility checks before its release label advances.

### Optional Encore Mode

Encore is an opt-in Host Stage mode layered on top of traditional karaoke. It provides Easy, Normal, and Expert pitch tolerances, a live pitch lane, streaks up to 4×, optional gold-note double points, tap-to-play with Spacebar, and local per-song personal bests. Microphone scoring is sampled at a controlled cadence and only runs while a lyric note is active. Encore results are local UI feedback; the server's existing honest/unscored rules remain unchanged.

### Entry URLs
- **Launch Hub:** `http://<LAN-IP>:3000/`
- **Sing Host Stage:** `http://<LAN-IP>:3000/sing.html?mode=host`
- **Sing Guest Remote:** `http://<LAN-IP>:3000/sing.html?mode=guest&room=<CODE>`
- **Music Server:** `http://<LAN-IP>:3000/music.html`
- **TV Host Stage:** `http://<LAN-IP>:3000/host.html`
- **Guest Remote:** `http://<LAN-IP>:3000/guest.html`
- **Road Trip Mode:** `http://<LAN-IP>:3000/roadtrip.html`
- **Party Recap:** `http://<LAN-IP>:3000/recap.html?room=<CODE>`

The Host Stage QR and guest links use the protocol and port in the browser address. When the host page is on localhost, they use the server's reported LAN address. For a different guest-facing address or port, set `SUNDAYROOM_GUEST_ORIGIN` to that full origin before starting Node or Docker Compose. For example, set `$env:SUNDAYROOM_GUEST_ORIGIN = 'http://192.168.1.234:3100'` in PowerShell if the host uses self-signed HTTPS and guests on the private LAN use HTTP on port `3100`.

To connect a local lighting bridge, optionally set `SUNDAYROOM_LIGHT_CUE_WEBHOOK_URL` to an absolute `http://` or `https://` endpoint and `SUNDAYROOM_LIGHT_CUE_WEBHOOK_TOKEN` to its bearer token before starting the server. SundayRoom sends only `{ source, cue, sentAt }` with a short timeout; it does not follow redirects, persist the URL/token, or include either value in room state or capabilities. For Docker Compose, provide the same variables in the environment used by `docker compose up`.

## Key Features
- **Milestone-one Sing surface (`public/sing.html`):** Midnight/violet stage UI, signed host and guest sessions, QR join, room-scoped WebSocket actions, fair queueing, host approval, bounded host setlists, guest dedications, local-library rescan, language/difficulty/duet/format filters with capability badges, guest duet requests, Host Stage-only audio/video/CD+G playback with guest clock-and-lyrics view, enhanced word-fill and bilingual lyrics, saved singer profiles/favorites, revisioned playback state, phone pitch/level summaries, observed local vocal-range snapshots with optional profile persistence, optional peer-to-peer phone mic audio for direct/wired Host Stage output, an active four-beat sync test, a host-only muted-by-default dual-microphone soundcheck with device selection, independent level/pitch feedback, local Mic 1/Mic 2 observed range snapshots, a browser-reported latency estimate, truthful local-media tempo plus compatible-audio key shifting, and explicit demo-fixture versus authorized-media labels.
- **Safety defaults:** Downloader and stem routes are disabled unless the server is created with `enableExperimentalFeatures: true`. When enabled, media jobs require a signed room session, stay room-scoped, stem files use job-scoped access URLs, stem separation is host-only, and in-progress stem cancellation terminates the worker and removes temporary files; guest downloads follow the room approval setting. `/api/capabilities` exposes browser-compatible imported-track key shifting while keeping validated Vocal Twin matching and raw-audio storage unavailable. WebSocket actions are allowlisted with action-specific top-level fields, bounded nested playlist/signaling data, bounded profile vocal-range snapshots, and bounded measured metrics. Client-submitted performance scores and hype are recorded as `unscored` and use server room state by default; `allowUnverifiedScoring: true` is explicitly limited to legacy tests. Ghost vocal takes and composed highlights require an explicit per-page room-consent checkbox, show an active recording state, and remain local browser artifacts until the host explicitly exports or deletes them; neither feature persists beyond the browser tab or uploads automatically. The Host Stage reports whether the browser has `MediaRecorder`, canvas capture, a compatible WebM MIME type, and the mixed audio destination before claiming a highlight is ready. The 15-second highlight is a local composited canvas recording of the stage/media/lyrics/camera/visualizer layers plus the mixed audio output; vocal-range calibration stores only measured bounds, never raw audio.
- **TV Host Stage (`public/host.html`):** Offline-scannable QR room join, **word-by-word gold karaoke lyric fill** (Enhanced `.lrc` `<mm:ss.xx>` + auto-word sweep), **Dual-Mic Duet Mixer** with Audio Input & HDMI/Speaker Output device pickers, **4-Beat A/V Sync Calibration Test**, direct-versus-network output profiles, saved lyric offset calibration, network-safe mic monitoring that starts muted until the host explicitly enables it, **Auto-DJ Intermission Lounge Music**, **Floating Crowd Reaction Cannon** overlay, Web Audio mic monitoring with 7 Voice FX presets (*Clean*, *Stadium*, *Megaphone*, *Robot*, *50s Vinyl*, *80s Arena*, *2000s Radio*), 3.1kHz Acoustic Feedback Guard, High-Note Safety Net (>440Hz), Ambient Auto-Ducking, built-in Test Beats (*Pop*, *Lo-Fi*, *80s Synth*), browser pitch-preserving tempo and compatible-audio key shifting, 10s Vocal Warm-Up Scale, live autocorrelation pitch guide bar, synchronized vocal/instrumental stem clocks, Ghost Duet vocal recorder, composed 15s local Highlight `.webm` recorder with stage/media/lyrics/camera/visualizer and mixed audio, AR Camera Backdrop (*Neon*, *VHS*, *Spotlight*), `.lrc` importer, cancellable bounded stem jobs, measured-only pitch wrap-up fields, explicit unscored fallback, MC Roast/Toast, and downloadable PNG Single Cover Art. Validated Vocal Twin matching remains unavailable.
- **Christmas Cozy Mode:** The host can opt a room into a warm Christmas presentation with supportive MC copy, no battle voting, no sabotage/disruptive crowd effects, no blind audition or pass-the-mic controls, and explicitly unscored wrap-ups. It is off by default; ordinary queueing, dedications, reactions, local playback, and reconnect persistence remain available.
- **Local stage light cues:** Host-only `Lights off`, `Warm room`, `Party color`, `Spotlight`, and `Cozy glow` cues synchronize the active Sing Stage and Guest Remote as visual ambience. By default this is an honest local cue bridge only. An optional host-configured HTTP webhook can receive the same cue events without exposing its URL or bearer token to guests or persisted room state; failed delivery never interrupts local playback.
- **Zero-Install Guest Remote (`public/guest.html`):** Mobile-first remote with persistent `guestId` reconnects, **Singer Avatars & Badge Colors**, searchable 20-song catalog + local PC library, transparent **Duet picks** based on A/B parts and the singer's locally observed range, an online-room duet partner picker with custom-name fallback, **Floating Reaction Cannon**, **On-Demand `yt-dlp` Song Downloader**, favorites & tempo/key profile persistence, Party Points economy, 30s cooldown sabotage cards, Phone Rhythm Pads (*Tambourine*, *Clap*, *Cowbell*), Crowd Choir Swell, live Mad Libs word swapping, Blind Audition *Turn Chair*, and Hot Potato haptics.
- **Guest recovery:** The legacy mobile remote shows a friendly offline card after a live socket drop, preserves the room code and last known song locally on the page, retries automatically for a bounded number of attempts, and offers an explicit Retry connection control. It does not create a second playback authority or claim the host is online while disconnected.
- **Playback failure recovery:** Legacy Host Stage audio, imported backing audio, and local video decode errors stop the local transport and show a clear `Playback unavailable` message instead of failing silently; browser coverage exercises a malformed authorized audio file.
- **Legacy playback authority:** The original `public/host.html` Host Stage now publishes `PLAYBACK_UPDATE` messages whenever transport changes, a track fails, or a song wraps up, and applies newer `PLAYBACK_STATE` snapshots from the server. Connected read-only stages therefore follow the host clock instead of remaining stuck on a stale paused snapshot.
- **Sing launch recovery:** `public/sing.html` caches only its static HTML/CSS/JavaScript shell after a successful visit. If the host process is temporarily offline, the route can reopen and show `Karaoke Server is offline` / `Start the host server` guidance with Retry; API responses, WebSocket state, authorized media, and provider URLs are never cached.
- **Installable local shell:** `public/manifest.webmanifest` and `public/app-sw.js` provide a responsive standalone PWA entry for the phone/guest flow. The root service worker caches only static shell assets and explicitly excludes API responses, WebSocket state, authorized media, and provider URLs; it does not turn the app into a cloud or offline-room authority.
- **Road Trip recovery:** `public/roadtrip.html` registers a narrowly scoped service worker for the passenger shell and caches only an allowlisted copy of the built-in catalog after a successful host connection. If the host is temporarily offline, the passenger view reopens from cached HTML/assets, labels the cached catalog honestly, keeps the singalong list usable, and provides a Retry control; first-run offline visitors get clear Host Stage guidance instead of a blank page. API responses, authorized media URLs, and provider URLs are not persisted in the Road Trip cache.
- **Downloader safety:** YouTube search never embeds a feed or player, and no feed ads are used. Direct download inputs must use an approved public provider, invalid modes and unapproved HTTP URLs are rejected before `yt-dlp` starts, guest-imported media is marked as requiring host approval even when ordinary queue approval is off, and the Guest Remote reports the local-download-versus-awaiting-approval state honestly.
- **Manual lyric review:** Host `.lrc` imports are summarized locally before queueing with bounded title/artist/timed-line/sample-line review. Files without timed `[mm:ss]` lines are rejected in the UI, and no automatic lyric alignment or scoring claim is made.
- **Fair Sync & Persistence (`server.js`):** 4-letter room codes, fair round-robin queueing, optional host queue approval, profanity filter, measured-only competitive recap/brackets, local Party Trivia and Music Trivia with server-only answer keys, and versioned atomic JSON persistence with backup recovery (`data/rooms.json`, `data/profiles.json`, `data/hall-of-fame.json`).
- **Native TV starters (`tvos/`, `androidtv/`):** Native Apple TV and Android TV read-only stage scaffolds using signed stage sessions, WebSocket room state, and revisioned playback updates. They follow the Host Stage over the LAN clock instead of creating a second room or writing playback; the server allows one active Apple TV stage per room with signed-token reconnect handoff. The Android TV starter supports bounded playback of authorized local media IDs, a setup-screen `/api/health` connection test, LAN troubleshooting, and explicit loading/enabled/unavailable media states alongside room metadata and lyrics; both native targets require platform-specific build and hardware validation, while the browser app remains the supported path.
- **Music Server (`public/music.html`):** Central host-PC library browser with title/artist/genre filtering, browser previews, stable stream URLs, HTTP Range support, LRC/CD+G metadata, Apple TV handoff, and signed-session queue handoff into the active Host Stage or Guest Remote. For native Sonos Music Library browsing, share `songs/` over SMBv2/v3 and add that network path in the Sonos app; the HTTP page is for SundayRoom and Apple TV clients.

## Setting Up Your Windows PC as a Dedicated Karaoke Server

## Running with Docker

Docker Desktop can run SundayRoom with persistent room/profile data and a read-only host songs folder:

```powershell
docker compose up --build -d
```

Open `http://localhost:3000/` for the local HTTP page. HTTPS is also exposed at `https://localhost:3443/` for browser microphone and camera permissions; the self-signed certificate may require a one-time browser trust exception. Keep authorized media in `songs/`; it is mounted read-only into the container. Runtime state stays in `data/` and is not committed to Git. Stop the container with `docker compose down`.

Docker keeps experimental media imports disabled by default. To opt in explicitly, set both `$env:ENABLE_EXPERIMENTAL_FEATURES = 'true'` and `$env:INSTALL_YTDLP = 'true'` before `docker compose up --build -d`; the opt-in image build installs FFmpeg and `yt-dlp`. Keep both variables unset for the smaller default image.

Check a Docker host before connecting a TV with `npm run health:check -- http://localhost:3000 TV01`.

To enable the opt-in local YouTube import tools, start the server with `ENABLE_EXPERIMENTAL_FEATURES=true`, run `.\start-karaoke.ps1 -EnableExperimentalFeatures`, run `start-karaoke.bat -EnableExperimentalFeatures`, or configure auto-start with `.\setup-windows-server.ps1 -AutoStart -EnableExperimentalFeatures`; startup prints whether the host downloader is ready. Imports remain room-scoped local downloads, not an embedded YouTube feed or ad blocker.

Build the Android TV debug APK from the repository root with `npm run androidtv:build`.

Run the focused roadmap checks with `npm run test:milestone1` and `npm run test:milestone2`; both commands print the active hierarchical checkpoint before testing. Labels may use as many numeric dot-separated levels as the implementation needs. Milestone 2's focused suite covers the Sing stage, local media, Enhanced LRC, and CD+G paths.

Run `npx playwright install chromium` once, then `npm run test:browser` to check guest links over HTTP and HTTPS, Encore updates, and refresh recovery. The suite also uses a generated WAV and timed lyrics to verify that the Sing Guest Remote follows the Host Stage through playback, pause, and seek. The tests start their own servers and use temporary room data.

Build both native debug artifacts and verify their expected output paths with `npm run native:build`. This confirms compilation and packaging only; device, LAN, signing, and hardware acceptance remain separate gates.

Run `npm run native:contract` in any environment to verify that Android, Android TV, Apple, and tvOS clients retain the shared health, capability, session, and stage protocol entry points. CI runs this check even when platform SDKs are unavailable.

Run `npm run release:preflight -- http://localhost:3000` before a handoff to check the active roadmap checkpoint, native protocol contracts, live server and Docker Compose configuration. Use the URL printed by the SundayRoom server and add the active room code as a second argument. If another service uses port `3000`, start SundayRoom on a free port (for example, `$env:PORT = '3100'; npm start` in PowerShell) and run `npm run release:preflight -- http://localhost:3100 ROOM_CODE` in a second terminal. For Docker, use the published host port.

After joining two Android clients to the same room, verify their live state with `npm run android:acceptance -- -RoomCode DSTA -SongTitle "Bohemian Rhapsody"`. Pass `-Serial emulator-5554,emulator-5556` when other Android devices, such as a Shield, are connected. In PowerShell, replace placeholder values before running the command; do not type angle-bracket placeholders such as `<phone-serial>` because `<` is PowerShell syntax, not a placeholder marker.

For the physical LAN gate, use variables so the command remains copy-safe:

```powershell
$phoneSerial = 'YOUR_PHONE_SERIAL'
$shieldSerial = 'YOUR_SHIELD_SERIAL'
npm run android:lan-check -- http://192.168.1.234:3100 KVCV -Serial "$phoneSerial,$shieldSerial"
npm run android:acceptance -- -RoomCode KVCV -Serial "$phoneSerial,$shieldSerial"
```

For an Android TV stage target, verify the visible room and playback state with `npm run androidtv:acceptance -- -RoomCode DSTA -SongTitle "Bohemian Rhapsody" -Serial emulator-5556`. The TV verifier is read-only and does not send queue or playback commands.

The `3.0.8` physical LAN gate requires a physical Android phone or tablet and a separate Shield/Android TV stage. See the [physical LAN checklist](androidtv/VALIDATION-CHECKLIST.md#308-physical-lan-and-shield-acceptance) for the host preflight, on-device checks, and evidence to record.

To turn a Windows PC into an always-ready home LAN karaoke server:

1. Double-click **`setup-windows-server.bat`** (or run `powershell -ExecutionPolicy Bypass -File setup-windows-server.ps1`).
2. Approve the Administrator prompt so it can:
   - Verify Node.js LTS & install dependencies (`npm install`).
   - Add a **Windows Defender Firewall** inbound allow rule for **TCP port `3000`** (and `3443`) on your **Private** home Wi-Fi profile (so phones and TVs can connect).
   - Optionally register a **Windows Scheduled Task** (`karaoke-mvp-server`) to start `server.js` automatically whenever you log in and auto-restart if it ever exits.
3. Access the server from any TV or phone on the same Wi-Fi using either:
   - `http://<LAN-IP>:3000/` (e.g. `http://192.168.1.234:3000/`)
   - `http://karaoke.local:3000/` or `http://<PC-NAME>:3000/` (works even if your router changes the PC's IP)
4. **Recommended PC tips:**
   - Make sure your Wi-Fi network profile in Windows Settings is set to **Private** (not Public), otherwise Windows Firewall blocks LAN traffic.
   - Set a **DHCP IP reservation** for this PC in your router settings if you want the IP address to stay fixed.
   - In Windows Power settings, set **Sleep -> Never** while plugged in during parties.
5. **To uninstall** the firewall rule and auto-start task anytime:
   ```powershell
   powershell -ExecutionPolicy Bypass -File setup-windows-server.ps1 -Uninstall
   ```

## Advanced Modules (Included)

- **Local duration truthfulness:** Valid WAV tracks use bounded container-derived duration metadata when available. Tracks using timed-lyric estimates or the safe default are labeled as estimates until browser playback metadata becomes authoritative; this does not claim codec support for formats the browser cannot play. Host Stage now reports local audio, imported-audio, and video decode failures as recoverable playback-unavailable states instead of silently swallowing media errors.

- **Local Media Library & Classic Karaoke CD+G (`songs/` + `lib/library.js` + `public/js/cdg-player.js`):** Drop `.mp3`, `.wav`, `.ogg`, `.m4a`, `.flac`, `.mp4`, `.webm`, paired **`.mp3` + `.cdg`**, or classic **`.zip` (MP3+CDG)** karaoke bundles (plus optional `.lrc` Enhanced or standard lyrics) into `songs/` (or set `SONGS_DIR=D:\MySongs`) and click **Rescan**. Track IDs are stable within the library, symlink escapes are rejected, LRC metadata is bounded, public payloads omit filesystem paths, and ZIP parsing has size limits. Classic CD+G graphics decode natively on an HTML5 `<canvas>` with zero plugins. For Sonos native library browsing, share that folder from Windows using SMBv2/v3, then add a path such as `\\PC-NAME\SundayRoomSongs` in the Sonos app.
- **On-Demand Song Downloader (`lib/downloader.js` + `install-ytdlp.bat`):** Double-click **`install-ytdlp.bat`** on Windows to install `yt-dlp` via `winget`, then use an authenticated Host Stage or Guest Remote session to request a karaoke search or an approved media-host URL. Direct URLs are restricted to known public media hosts, DNS-checked, redirect-checked, room-scoped, limited to two concurrent jobs, verified inside `songs/`, and guest requests respect host approval before entering the stage queue.
- **YouTube search and advertising boundary:** The Host Stage and Guest Remote can search YouTube through the signed, room-scoped `yt-dlp` search route and request a result for local download/queueing. SundayRoom does not embed a YouTube feed or player, so it does not claim to block YouTube ads; after an authorized local download, playback is served from the host’s `songs/` library instead of a YouTube feed. Media rights and the source provider’s terms still apply.
- **All-Time Hall of Fame & Persistent Singer Avatars (`data/hall-of-fame.json`):** Every finished performance records into a persistent cross-night Hall of Fame shown on the Launch Hub and Host Battle tab, complete with each guest's chosen stage avatar and badge color.
- **20-Song Built-In Catalog:** Includes bilingual Spanish (*Despacito*, *La Bamba*) and Korean (*Gangnam Style*) tracks with phonetics & English translations.
- **Real Audio Stem Separation (`stem-worker/separate.py` + `install-ai-stems.bat`):** Works out-of-the-box with built-in bass-preserving Mid-Side DSP, or double-click **`install-ai-stems.bat`** on Windows to install FFmpeg + Meta's neural **Demucs** (`htdemucs`) into an isolated `.venv` that `server.js` detects automatically.
- **Built-In Local HTTPS (`:3443`) & `karaoke.local` mDNS (`lib/self-signed.js`, `lib/mdns.js`):** Auto-generates a zero-dependency local TLS cert so remote TVs/laptops can unlock Mic & Camera at `https://<LAN-IP>:3443/host.html`, while guest QR codes stay on frictionless `http://<LAN-IP>:3000/guest.html`.
- **Native Desktop / TV Kiosk App (`desktop/`):** Run `cd desktop && npm install && npm run start:kiosk` for a Windows/macOS-safe native fullscreen Electron TV app with an embedded server and auto-granted mic/camera permissions. The launcher sets kiosk mode through Node rather than relying on Unix-only environment assignment syntax.
- **TypeScript Protocol Contracts (`types/protocol.d.ts`)** and **One-Click GitHub Push (`push-to-github.bat`)**.

## Tests

```bash
npm test
```

Run the regression suite and validate the Docker configuration together with `npm run verify`.

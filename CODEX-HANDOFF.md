# SundayRoom Sing — Codex Handoff

## Repository

- GitHub: https://github.com/Buddyhug/SundayRoom-Sing
- Branch: `main` (latest feature: `feat/encore-inline-word-bubbles`)
- Latest overhaul: Unified Velvet Concert Hall UI overhaul, synced live Theme Switcher (Velvet Concert, Christmas Cozy, Noche Colombiana, Midnight Club, 80s Synthwave, Emerald VIP), 60fps SingStar-style Encore Pitch Highway with per-word pitch bubbles + inline synced lyrics rendered directly beneath each scrolling note bubble, 2-player Duet Part A/B/ALL lanes & dual-mic orbs on `/sing.html`, themed printable Keepsake Recap poster (`public/recap.html`), Couchside-inspired living-room UX (TV Lobby with live activity feed & big QR, 15-second SVG Intermission countdown ring with Hold +30s, final-20s "You're up next" whisper, `↓` 5-second Queue Peek, Guest "Your Turn" hero card with Hold 30s & Pass this round, search-by-lyric-line, Host queue `↑ Move Up`, and Host Music Volume / Guide Vocal / Emergency Mute `M`), zero-glitch persistent stage media, 60fps lyrics/visualizer, Guest Crowd tab, slim WS broadcasts, modularized server helpers, `AudioWorklet` pitch shifter, and MP3/FLAC/MP4 metadata + `/cover/:id` cover-art extraction.

## Current State

The local-first karaoke app now shares a unified **Velvet Concert Hall** visual language across the Launch Hub (`public/index.html`), Cinema Host Stage & Guest Remote (`public/sing.html`, `public/css/sing.css`, `public/js/sing.js`), themed Keepsake Recap poster (`public/recap.html` with Christmas Cozy & Noche Colombiana print-ready poster frames, poster theme switcher, XSS escaping, and Cozy-safe setlist preservation), and shared tokens (`public/css/stage.css`). The Host Stage is stage-first above the fold with Concert View (`F` / `Space` shortcuts), a **live synced Theme Switcher** (`#stageThemeSelect` syncing `SET_VIBE` across Host Stage and Guest Remote with **Velvet Concert**, **Christmas Cozy** with candlelight string-light bokeh + revealed Gift Night banner, **Noche Colombiana** with Cartagena twilight sapphire & tricolor accents, **Midnight Club**, **80s Synthwave**, and **Emerald VIP** plus vibe-adaptive visualizer palettes), a **60fps SingStar-style Encore Pitch Highway** (`#singEncoreLane` with scrolling per-word melody bubbles and synced inline words rendered directly beneath each bubble with active-word glow and collision avoidance, color-coded 2-player Duet Part A/B/ALL lanes with Mic 1 & Mic 2 live pitch orbs, 2× gold bonus notes, `PERFECT`/`GREAT`/`GOOD` HUD, tap-to-play support, and respectful Cozy-mode gating), 60fps `requestAnimationFrame` word-fill lyrics with auto-centering and pre-verse countdown cues, an ambient audio-reactive visualizer, floating crowd reaction bubbles, and persistent live `<audio>`/`<video>` + CD+G elements across `ROOM_STATE` updates (fixing mid-song audio glitches and stale-revision seek races). The Guest Remote adds a thumb-first fixed mobile bottom tab bar, instant debounced search with quick filter chips, and an interactive **Crowd** tab (Reaction Cannon, Crowd Boosters, Rhythm Pads, Stage Dedication).

On the backend and audio layers, `broadcastRoomState` now sends full catalog/library only on join or library rescan and slim room snapshots on routine mutations; `server.js` has been decomposed into `lib/catalog.js`, `lib/persistence.js`, `lib/karaoke-utils.js`, `lib/ws-validation.js`, and `lib/media-meta.js`; local library scanning extracts real MP3 (ID3v2/APIC), FLAC (STREAMINFO/Vorbis/PICTURE), MP4/M4A (`mvhd`), and safe sidecar album art served via `GET /cover/:id`; and `public/js/audio-engine.js` prefers an off-main-thread `AudioWorkletNode` (`public/js/pitch-shift-worklet.js`) with automatic `ScriptProcessorNode` fallback. Launch Hub HTML rendering is now fully escaped against XSS.

The launch and guest surfaces now expose an installable PWA manifest and a root-scoped static-shell service worker. It caches only allowlisted HTML/CSS/JavaScript/icon assets for a standalone phone/guest shell, never API responses, WebSocket state, authorized media, or provider URLs. The Electron kiosk package now uses a Node launcher that sets `KARAOKE_KIOSK` cross-platform instead of a Unix-only `KARAOKE_KIOSK=1 electron .` command.

The active `/sing.html` route now keeps Host Stage as the only playback authority, shows Cozy status on Guest Remote, emits a wrap-up when the host ends a song, labels unverified results as `Unscored` / `Crowd hype`, preserves dedications, and presents a dismissible next-singer handoff card.

The legacy `public/host.html` Host Stage now publishes revisioned `PLAYBACK_UPDATE` messages when the host plays, pauses, encounters a local media failure, or reaches song end, and applies newer `PLAYBACK_STATE` snapshots from the server. Connected read-only stages can follow the authoritative host clock instead of remaining on a stale paused snapshot.

The shared stage now includes a high-contrast, clock-driven `Next:` lyric line below the active lyric block on both Host Stage and Guest Remote, while the existing active/past lyric highlighting remains unchanged.

The Host Stage now reports highlight recording capability before the user opts in: browser `MediaRecorder`, `MediaStream`, canvas capture, compatible WebM MIME type, and the mixed Web Audio destination are checked separately. The 15-second `.webm` clip is retained only as a tab-local object URL after recording; the host explicitly exports or deletes it, and it is explicitly described as a composited canvas of the visible stage layers rather than an automatic upload or cross-device recording.

Downloader safety now rejects unapproved direct HTTP inputs and invalid modes before spawning `yt-dlp`. Guest-imported media carries a private `requiresHostApproval` flag through the job callback and remains in the host’s pending queue even when ordinary queue approval is disabled; the Guest Remote reports “downloaded locally; waiting for host approval” instead of claiming the song is already on stage. Search remains local-download-only with no embedded YouTube player or feed ads.

Host `.lrc` imports now require a local manual review before queueing. The browser performs a bounded summary of authorized lyric text, shows title/artist, timed-line count, enhanced-word timing presence, and sample lines, rejects files with no timed timestamps, and queues only after the host presses `Queue Reviewed Lyrics`; this is review-only and does not claim automatic alignment.

The authorization regression now exercises guest attempts against playback, advance, vibe/light controls, queue approval/rejection, Cozy, Gift Mode, Encore, and trivia controls. The shared `HOST_ONLY_COMMANDS` gate remains the single server-side role check, and the test confirms every attempted mutation returns the host-only error before execution.

Ghost Duet now has an explicit in-tab retention lifecycle: recording status says the microphone take is local and not uploaded, the host can export a `.webm` take, and the host can confirm deletion to revoke the object URL and clear the in-memory chunks. There is no server persistence or automatic sharing.

Local media duration truthfulness now has a bounded WAV container probe. Valid WAV tracks carry `durationSource: container`; tracks derived from timed LRC lines carry `lyrics-estimate`; unsupported or unprobed formats carry `default`. Host Stage and the shared stage label those sources while the browser's loaded media metadata remains the runtime playback-clock authority.

Host Stage media failures now have a single recoverable path: library audio, imported backing audio, and local video elements report `Playback unavailable` and return the transport to a stopped state rather than failing silently. This is browser decode/error handling; it does not claim that every listed container is supported by every browser.

The legacy Host Stage browser regression now queues a malformed authorized `.wav`, observes the browser decode error, verifies the honest `Playback unavailable` toast, and confirms the transport remains at `Play (Space)`.

The primary Sing route and Road Trip Mode now have local-first shell recovery. Narrowly scoped service workers cache only the static Sing or Road Trip HTML/CSS/JavaScript shell; Road Trip separately caches an allowlisted copy of built-in song metadata and lyric fields. They never persist API responses, WebSocket state, authorized media, or provider URLs. A temporary host outage reopens the relevant shell and shows honest offline guidance with Retry instead of a blank or generic error page.

Stem separation cancellation now has one cleanup path for HTTP cancellation and server shutdown. An in-progress worker is marked cancelled, terminated when present, and its temporary job directory is removed; a deterministic regression covers the in-progress case rather than only cancelling an already-ready job.

Compatible local audio now has a truthful Host Stage key/tempo path. The browser preserves tempo pitch, routes the Host Stage audio element and synchronized stems through a bounded granular pitch stage for saved semitone preferences, leaves video and Guest Remote playback unchanged, and reports an explicit unavailable fallback when the browser lacks `ScriptProcessor`.

The Android TV stage now reports `LOCAL MEDIA · loading`, `LOCAL MEDIA · TV playback enabled`, or `MEDIA UNAVAILABLE · Host Stage continues` instead of leaving a failed authorized track labeled playable. A failed media ID is not retried on every playback snapshot; the read-only stage waits for a different room track while keeping the browser Host Stage authoritative.

The tvOS StageView now mirrors that truthful media hierarchy with AVPlayer failure observation. It labels authorized media while loading, marks decode failures as `MEDIA UNAVAILABLE · Host Stage continues`, pauses the local player, and never creates a second playback authority. Windows can run the static native contract check but cannot compile tvOS without Xcode on macOS.

Android and Apple phone clients now gate queue, YouTube search, and local import actions on a confirmed `ROOM_STATE`. A live socket that is still connecting or reconnecting returns local guidance instead of sending premature room requests; the shared signed-session and host-approval flow remains unchanged.

The Android phone/tablet client’s native request form now supports optional duet mode, partner name, and per-song dedication fields. These are sent through the existing signed `QUEUE_SONG` contract; single-song requests remain the default.

The server also rejects direct `ROLE_SWAP` requests while Christmas Cozy mode is active, matching the legacy Guest Remote UI and preventing stale or untrusted clients from bypassing the safety setting.

Cozy mode now also rejects stale-client `TURN_CHAIR` requests, forces Blind Audition off when a host tries to re-enable it, and rejects Battle Vote requests. Legacy Host and Guest controls are disabled with explanatory labels while Cozy is active; supportive reactions and dedications remain available.

Cozy recap output now preserves the private local setlist and memories while omitting public guest standings and superlatives. The recap still reports the guest count and shows a clear supportive-only notice; normal non-Cozy recap ranking behavior is unchanged.

Gift Night now supports a bounded `0`, `5`, `10`, or `15` second “Tonight is your stage” opening countdown. The countdown starts only when the host reveals the gift, remains private before reveal, and is rendered on both shared and legacy Guest Remote routes. Each private planned song can also be marked solo or duet with a named host/partner and can carry its own short dedication/memory; the plan stays private until reveal and then carries into the authoritative queue, shared Sing stage card, legacy Host banner, and local recap.

Android acceptance documentation now uses PowerShell variables for device serials and explicitly warns not to paste angle-bracket placeholders, preventing the parser error caused by commands such as `<phone-serial>`.

## Music Trivia Completed

- Host Stage and shared `/sing.html` expose separate `Start Trivia` and `Start Music Trivia` controls.
- Music Trivia uses a distinct local fact bank with varied answer positions; the correct answer remains server-only until the host ends the round.
- Guest Remote labels the active round dynamically, preserves one-answer-per-guest scoring, and remains blocked by Christmas Cozy mode.
- The category is included in the public challenge payload without exposing `answerIndex`; the integration suite covers start, answer, end, and answer-hiding behavior.

## Duet Picks Completed

- Guest Remote adds a `Duet picks` filter for catalog tracks with explicit A/B lyric parts.
- Each duet-ready track shows `Duet-ready`, `Strong range fit`, `Good range fit`, or `Stretch range` guidance when the guest has at least three locally observed vocal-range samples.
- The fit is derived in the browser from public pitch targets and the saved observed range; it never claims scoring, Vocal Twin matching, or a validated vocal assessment.
- The active `/sing.html` Guest Remote now shows the same guidance on duet-ready song cards, while Host Stage cards remain unchanged.

## Duet Partner Picker Completed

- Both Guest Remote surfaces now list currently online room singers as optional duet partners.
- The shared `/sing.html` picker lives inside the existing Request options disclosure; the legacy `/guest.html` picker lives beside the existing custom partner field.
- Custom names remain supported, and both surfaces continue sending the existing bounded `partnerName` field without introducing automatic assignment or scoring claims.

## Runtime Protocol Contract Sync Completed

- `types/protocol.d.ts` now covers the runtime light-cue enum and `SET_LIGHT_CUE`, Music Trivia category, Gift/duet fields, `RoomSettings.lightCue`, health metadata, and the safe `smartHomeLightWebhookConfigured` capability flag.
- Static regression assertions prevent future native clients from silently drifting from the live WebSocket and capability contracts.

## Light Bridge Delivery Status Completed

- Host Stage now reports whether the optional light webhook delivered the cue or failed while leaving the synchronized visual cue active.
- Guests still receive only the room cue state and never see the webhook URL, token, or adapter diagnostics.

## Local Light Cue Bridge Completed

- Host-only shared Sing controls provide `off`, `warm`, `party`, `spotlight`, and `cozy` cues.
- Cue state is bounded, persisted with the room, broadcast to guests, and rendered as synchronized local stage ambience.
- The UI explicitly labels this as a visual/local bridge when no adapter is configured; no smart-home hardware is claimed.
- Optional local bridge adapter: set `SUNDAYROOM_LIGHT_CUE_WEBHOOK_URL` and, if required, `SUNDAYROOM_LIGHT_CUE_WEBHOOK_TOKEN` before starting Node or Docker. The host sends only `{ source, cue, sentAt }` over a short-timeout HTTP POST, does not follow redirects, and never persists or exposes the URL/token. Failed delivery does not interrupt local playback; `/api/capabilities` exposes only the boolean `smartHomeLightWebhookConfigured`.

## Android Session Resume Completed

- Android phone/tablet clients persist the selected room role alongside the signed session token.
- `RECONNECT SAVED ROOM` resumes the last host or guest session after the app is relaunched.
- Switching rooms or switching between host and guest clears the stale token before reconnecting.
- The existing in-process reconnect backoff remains unchanged; this adds explicit relaunch recovery.

## Recovery Snapshot Completed

- The offline recovery screen now shows the saved room code and last known singer/title when available.
- The snapshot is derived from local room state only; it does not add cloud storage or expose provider credentials.
- Retry and launch-screen actions remain available while the snapshot keeps the host/guest context visible.

The legacy `public/guest.html` remote now has the same recovery polish for live socket drops: it shows a friendly offline card, retains the room/last-song snapshot in page state, schedules up to five automatic reconnect attempts, and exposes an explicit Retry connection button. It still has no playback controls.

Host microphone monitoring now defaults to OFF on a fresh browser and the initial button label also says `Mic monitor: OFF`. A saved explicit `true` preference can enable it on a later visit; network-speaker mode still forces monitoring off to avoid delayed echo.

## Encore Mode Completed

- Opt-in Host Stage mode; traditional karaoke remains the default.
- Easy, Normal, and Expert pitch tolerances.
- Live pitch lane with current and upcoming notes.
- Microphone scoring sampled at 150ms and limited to active lyric notes.
- Streaks, up to 4x multiplier, gold-note 2x scoring, and tap-to-play via click/Spacebar.
- Local per-song personal bests and wrap-up summary.
- Keyboard focus, screen-reader status, and reduced-motion support.
- Host-authorized room settings synchronized to Guest Remote.
- Settings survive reconnect and persistence backup recovery.

## Road Trip Offline Recovery Completed

- `public/roadtrip.html` reports online, loading, and offline catalog states in a live status region.
- `public/roadtrip-sw.js` caches only the Road Trip HTML/CSS/audio-engine shell and is scoped to the Road Trip path.
- Cached catalog metadata keeps the passenger singalong selector and lyric fixtures usable during a temporary host outage.
- A first-run offline state provides explicit `Start the Host Stage, then retry` guidance and a visible Retry control.
- The catalog and service-worker cache allowlists exclude API responses, `mediaUrl`, `cdgUrl`, other authorized-media fields, and provider URLs.

## Sing Shell Offline Recovery Completed

- `public/sing-sw.js` caches only the primary Sing HTML/CSS/JavaScript shell and is scoped to `/sing.html`.
- The existing `Karaoke Server is offline` recovery card remains the visible offline state and keeps Retry available.
- API responses, WebSocket state, authorized media URLs, and provider URLs are excluded from the shell cache.

## Android TV Media Recovery Completed

- Android TV updates its media status as the authorized track prepares, becomes playable, or fails to decode.
- A failed track releases the local player, shows `MEDIA UNAVAILABLE · Host Stage continues`, and does not create a second playback authority.
- Repeated room clock snapshots do not endlessly retry the same failed media ID; a new track can prepare normally.

## tvOS Media Recovery Completed

- Apple TV now distinguishes local media loading, ready playback, and AVPlayer decode failure in the stage view.
- `AVPlayerItemFailedToPlayToEndTime` and failed item status pause the local player and show `MEDIA UNAVAILABLE · Host Stage continues`.
- The tvOS target remains read-only and requires Xcode/Apple TV hardware validation before release claims.

## Native Phone Room-Ready Guard Completed

- Android and Apple clients track whether the authoritative room snapshot has arrived.
- Queue, YouTube search, and local import refuse premature actions with clear join/connection guidance.
- Disconnects and room errors clear the ready state before reconnect attempts.

## Verification

`npm test` passes `43/43` server tests and Docker Compose validation. Browser coverage passes all `12/12` tests with the repository's serial `--test-concurrency=1` runner, including the malformed local-media decode recovery, legacy Host `PLAYBACK_UPDATE` publication, both offline shell recoveries, first-run offline guidance, legacy Guest Remote socket-drop recovery, the shared and legacy online duet partner picker flow, and Gift Night reveal/countdown. `npm run native:contract` passes all seven native client contract checks, including Apple TV media recovery. `npm run android:build` and `npm run androidtv:build` both pass; `node scripts/check-native-artifacts.mjs` validates both APKs, including the Android request form. `npm run release:preflight -- http://localhost:3100` passes against the current SundayRoom process.

Roadmap checkpoint currently reports:

- Current: `3.0.7`
- Completed gate: `3.0.6`
- Next acceptance: `3.0.8` physical LAN and Shield/hardware acceptance
- Remaining milestones: `2, 3, 4, 5, 6, 7, 8.0.0`

## Known Blocker

Physical phone/tablet LAN acceptance still needs a real phone or tablet. The current Android TV debug APK was installed and launched on the physical Shield against `http://192.168.1.234:3100`; it rendered the joined room, title, lyrics, connected status, and read-only stage metadata, but the separate playback acceptance was not completed because another foreground app reclaimed the Shield. Do not claim the full hardware gate until the Shield can remain on SundayRoom and a physical phone/tablet joins the same room. Release preflight must target the actual SundayRoom server process; port `3000` may be occupied by another local service.

## Recommended Next Work

1. Use the SundayRoom URL printed by the server; on this workspace the active process is `http://localhost:3100` while another service occupies `3000`.
2. Run physical Android LAN acceptance when a phone/tablet is available; do not substitute an emulator for the real-device gate.
3. When the Shield is available, keep SundayRoom in the foreground and exercise room join, local track playback, pause/resume/seek, lyrics, reconnect, and the new host playback clock publication.
4. Exercise the wrap-up card, Cozy toggle, Gift preflight, Finish the Lyrics, Party Trivia, and Music Trivia on the actual Shield/TV setup.
5. Then continue larger roadmap work toward `3.0.8` and beyond without claiming hardware acceptance until exercised.

## Useful Commands

```powershell
cd "C:\Users\dtrue\Documents\Codex\2026-12-13\http-localhost-3000-host-html"
npm test
npm run roadmap:checkpoint
npm run release:preflight -- http://localhost:3100
npm run androidtv:acceptance -- -RoomCode KVCV -Serial 1320323000803
```

## Operating Instructions For The New Session

Continue autonomously through the roadmap in large chunks. Make safe incremental changes, test each checkpoint, commit and push completed work, and only stop when blocked or the task is complete. Do not claim physical-device acceptance until the actual device has been exercised.

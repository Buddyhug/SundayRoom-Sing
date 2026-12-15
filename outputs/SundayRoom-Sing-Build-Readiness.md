# SundayRoom Sing — Build Readiness Review

## Outcome

The master plan is a strong product and risk handoff. It correctly prioritizes a local-first milestone 1, preserves the donor as a rollback baseline, calls out authorization and media-rights concerns, and refuses to treat synthetic scores or unverified audio behavior as production features.

The approved Sing visual prototype named by the plan is not available in the searched inputs. The visible `SundayRoom-Full.html` is titled Fantasy TV and is not a safe substitute, so the first build pass uses the plan’s midnight/violet Sing direction and keeps the interface deliberately limited to the milestone-one contract.

The initial build is now staged in the current workspace. It preserves the donor backend shape, adds a signed session boundary, and exposes a new `sing.html` Host Stage plus Guest Remote without copying the donor’s gold page shell.

## Evidence reviewed

- Master plan: `C:\Users\dtrue\Downloads\SundayRoom-Sing-Master-Plan-v2.md`
- Donor source: `C:\Users\dtrue\Downloads\karaoke-mvp-v10.0\karaoke-mvp`
- Donor archive: `C:\Users\dtrue\Downloads\karaoke-mvp-v10.0 (2).zip`
- Candidate UI file: `C:\Users\dtrue\Downloads\SundayRoom-Full.html` — Fantasy TV, not Sing
- Current build workspace: `C:\Users\dtrue\Documents\Codex\2026-12-13\http-localhost-3000-host-html`

The original donor baseline snapshot was 13 passing and 2 failing because that environment resolved `python` to the Microsoft Store alias. The current workspace no longer has that failure: the full suite passes 28 tests, including stem separation, server, WebSocket, persistence, QR, lyric, CD+G, library, HTTPS, reactions, Hall of Fame, and downloader status.

After the first build pass, the targeted lifecycle and authorization tests pass, the local static/WebSocket smoke passes, and the full suite is 14 passing and 2 failing for the same Python-only reason. The second UI pass also adds a tested profile/favorites round-trip. The third pass adds a revisioned playback clock, throttled playback persistence, shared library search/genre filters, and an uncompiled native tvOS starter for Mac/Xcode validation. The latest pass adds explicit direct-versus-network output profiles, saved lyric-offset calibration, network-safe mic monitoring, a host-side four-beat sync test, a read-only stage session for Apple TV, phone level/pitch telemetry, and opt-in peer-to-peer phone mic audio without server relay or storage.

The latest hardening passes add WebSocket payload, same-origin, burst, and action-schema limits; drains pending requests when host approval is disabled; makes guest presence reconnect-safe; protects experimental downloader and stem endpoints with signed room sessions; binds stem jobs to rooms, caps concurrency/retention, cleans temporary uploads, and protects generated files with job-scoped access URLs; limits concurrent downloads; verifies downloaded files inside `songs/`; restricts direct downloader URLs to approved public media hosts; forwards sessions from the legacy Host and Guest pages; adds stable library IDs, symlink-safe roots, bounded LRC/ZIP metadata, explicit public-track allowlists, internal media-route validation, path-free room and recap serializers for persisted queue data, and synchronized protocol types; and updates the README. The Sing Stage now mounts the shared CD+G canvas decoder alongside authorized audio/video tracks, keeps graphics synchronized to the playback clock, exposes a host-only eight-song filtered setlist builder through the bounded playlist action, and includes a muted-by-default dual-microphone host soundcheck with independent input selection, RMS/pitch metering, local observed Mic 1/Mic 2 range snapshots, and a browser-reported latency estimate that does not pretend to measure HDMI/Bluetooth/Sonos delay, plus local-media playback-speed control without claiming imported-track pitch shifting. Experimental Host Studio stem jobs now have authenticated cancellation and worker cleanup, while the Audio Engine periodically corrects vocal/instrumental clock drift within a bounded tolerance during playback. The legacy Host Studio now labels key shift as synth-only so imported tracks and stems are not presented as pitch-shift capable, its wrap-up flow records peak hype while showing unscored unless validated metrics are available, and its highlight recorder now produces a local composed stage/video/lyrics/camera/visualizer clip with capability-checked WebM encoding; Ghost and Highlight recording now require explicit per-page room consent and show an active recording state. The Guest Remote now adds a per-singer observed vocal-range snapshot from clear phone-mic pitch detections, and Home/Party Recap label missing pitch and score measurements as not measured or unscored instead of zero. The current suite passes 28 tests, and in-process smoke checks confirm the Sing page, CD+G renderer, and health endpoint serve correctly.

## Implemented first pass

- The latest Sing browser pass adds language, difficulty, duet, and format filters, honest media capability badges, clear-filters recovery, guest duet requests with optional partner names, and a direct join-stage handoff using the existing room protocol.
- The Guest Remote Singer Lab now builds an observed vocal-range snapshot from clear phone-mic pitch detections, keeps it local until explicitly saved, and persists only bounded low/high frequency values plus sample count; it does not store audio or claim a medical/full-range classification.
- The Host Stage soundcheck now builds separate observed Mic 1/Mic 2 vocal-range snapshots from clear local pitch detections, keeps them on the host device, and exposes an explicit reset; it does not store audio or upload the snapshots.
- The server now exposes `/api/capabilities` as a truthful feature contract. It reports milestone-one capabilities, experimental downloader/stem gates, and explicit false values for imported-track pitch shifting, validated Vocal Twin matching, and raw-audio storage; the Sing client loads the contract at startup and shows the host/guest an honest capability summary with a graceful fallback when an older server cannot provide it.
- Docker deployment support now provides a production Node image and Compose service with persistent `data/`, read-only `songs/`, HTTP/HTTPS ports, disabled container mDNS, and a health check. The image build, Compose configuration, live container `/api/health` smoke test, JavaScript syntax checks, and 28-test suite all pass on Windows Docker Desktop.
- Android TV tooling is now scaffolded in `androidtv/` with a Java/OkHttp read-only stage client, signed `STAGE_JOIN` reconnect handling, room/playback state parsing, lyric display, bounded local `MediaPlayer` playback for authorized media IDs, setup-screen health diagnostics with bounded timeouts, and emulator/physical-TV setup notes. The Gradle `assembleDebug` build succeeds with the installed SDK, and the debug APK installs and launches the explicit `MainActivity` on a connected ADB device. Windows Private-network and Docker port guidance is documented; a live room playback and LAN media session remains the final hardware validation item.

- `lib/session-auth.js` issues persistent, signed room-scoped host and guest sessions.
- `server.js` requires a host session to resume a room or rescan media, rejects guest privilege escalation, validates every WebSocket action against an allowlist and field limits, makes downloader/stem routes opt-in, writes JSON atomically, and records client-submitted scoring as `unscored` by default.
- `public/sing.html`, `public/css/sing.css`, and `public/js/sing.js` provide the new Host Stage/Guest Remote, QR join, queue/approval controls, host setlist building, local media browsing, audio/video/CD+G playback, demo lyric clock, enhanced word-fill lyrics, duet-part labels, optional phonetic/translation annotations, saved singer profiles, favorites, search, and accessible reduced-motion styling.
- `server.js` and `types/protocol.d.ts` expose a revisioned `playback` snapshot with host-only `PLAYBACK_UPDATE` writes, stale-revision rejection, and reconnect-safe room snapshots.
- Playback snapshots are persisted at most every five seconds while playing and immediately when paused, avoiding a full JSON rewrite on every clock tick.
- Host Stage and Guest Remote share title/artist/genre search; filtered searches expand across the full built-in catalog.
- Host Studio distinguishes direct/wired output from Sonos/network output, persists lyric offset calibration, and mutes mic monitoring on the network profile to avoid delayed echo.
- `STAGE_JOIN` provides a read-only room session for a separate Apple TV stage; the Host Stage remains the only playback writer, and duplicate stage displays are rejected unless a signed stage token is reconnecting.
- Guest Remote can send bounded phone mic level/pitch summaries to the host and can optionally negotiate peer-to-peer live mic audio to the Host Stage. Raw phone audio is not sent through or stored by the server; the feature is explicitly limited to direct/wired host output and should remain muted for Sonos/network speakers.
- Guest Remote includes an observed vocal-range calibration panel with reset and explicit profile-save actions. The browser keeps the snapshot on-device by default, and the server accepts only bounded measured range metadata when the singer chooses to save it.
- `test/server.test.js` adds host impersonation, guest ID spoofing, queue tampering, profile persistence, playback revision/permission checks, read-only stage-session enforcement, unscored wrap-up, disabled-route, and protected-rescan coverage.
- Recap and battle summaries now exclude unscored performances from competitive brackets and top-score lists, while preserving null heatmap bins instead of presenting missing measurements as zero.
- `tvos/` contains the native SwiftUI read-only stage starter and Mac/Xcode handoff notes; it is not compiled in this Windows workspace.
- `lib/library.js`, `lib/zip-read.js`, and `README.md` now document and enforce stable media IDs, safe library roots, bounded metadata/archive parsing, and path-free public media responses.

## Improvements to make before the next milestone

1. **Lock the real inputs.** Provide the approved Sing prototype or explicitly confirm a replacement. Record the selected donor archive and prototype hashes in the build log. Keep the original files untouched.
2. **Define a sanitized integration copy.** Build from a clean copy of the donor without `node_modules`, runtime JSON data, generated stems, or self-signed keys. Keep a reproducible dependency install and a separate local data directory.
3. **Make milestone 1 narrower and testable.** The first vertical slice should include one host stage, two guest browser sessions, secure room creation/join/reconnect, QR join, local authorized media, fair queue plus approval, standard LRC, and restart persistence. Downloader, stem jobs, recording, sabotage, games, Hall of Fame, competitive scoring, and public sharing stay disabled.
4. **Replace identity-by-client-input.** Mint room-scoped signed sessions. Treat room codes as discovery only; do not trust client-supplied guest IDs, host claims, queue ownership, scores, or destructive commands. WebSocket action allowlisting now rejects unknown top-level fields and validates nested playlist, WebRTC signaling, heatmap, Vocal Twin, and crowd payload shapes; `types/protocol.d.ts` mirrors the accepted `ClientMessage` union for new clients.
5. **Specify the playback contract before wiring screens.** Add a stage-scoped playback state with stable track ID, revision, play/pause state, media position, duration, update timestamp, and reconnect snapshot. Make stage commands idempotent and reject stale revisions.
6. **Harden persistence and media boundaries.** Versioned atomic writes with recovery backups now protect persisted state. Stable track IDs, safe library-root checks, bounded LRC/ZIP metadata, explicit public-track allowlists, room-bound stem jobs, and protected stem URLs are implemented. Signed room sessions, approved public media hosts, DNS/redirect checks, exact post-download track verification, and job limits now protect experimental media routes; broader network isolation remains a future enhancement before exposing downloader imports beyond a trusted LAN.
7. **Remove invented performance data.** A performance without measured pitch/melody samples is `unscored` or crowd-hype-only. Do not write fabricated pitch accuracy, heatmaps, Vocal Twin matches, or default competitive scores into history.
8. **Add negative-path acceptance tests.** Core coverage now includes host impersonation, guest ID spoofing, room isolation, queue tampering, stale playback commands, reconnect identity, duplicate wrap-up, malformed media IDs, truncated persistence recovery, malformed WebSocket actions, symlink-safe library scanning, and cross-room stem-job denial. Continue expanding client-level keyboard/mobile and artifact lifecycle checks.

## Proposed build sequence

### Gate 0 — Repository and baseline

- Place a clean donor copy in the integration workspace and create a new integration branch/repository state.
- Install from the lockfile and preserve the baseline result: 13 passing, 2 Python-dependent failures.
- Add a build manifest with selected input paths, hashes, Node version, and optional Python/FFmpeg capability flags.

### Gate 1 — Secure vertical slice

- Add session issuance, host pairing, room-scoped authorization, action validation, rate limits, and room isolation.
- Keep the donor event names behind an adapter so existing clients remain understandable while the protocol gains revisions and capabilities.
- Wire local library scan, exact media IDs, one real authorized track, standard LRC playback, queue fairness, approval, QR join, reconnect, and atomic JSON persistence.
- Connect the supplied Sing UI only after the correct visual source is available; keep unsupported controls visibly disabled rather than simulated.

### Gate 2 — Verification

- Run the unit and integration suite with temporary data directories.
- Add two guest sessions against one host and exercise request, approval, reorder, playback, reconnect, and restart.
- Verify keyboard/remote focus, mobile layout, reduced motion, no console errors, and graceful unavailable states.
- Keep stems, downloader, recording, scoring, and party effects feature-flagged off until their own acceptance tests pass.

## Ready-to-build decision

The donor is usable as the backend starting point, and the secure milestone-one vertical slice is staged with profile/favorites, revisioned playback, shared library discovery, explicit network-speaker compensation, a host-side four-beat sync test, phone mic telemetry, a read-only Apple TV stage contract, and a dedicated host-PC Music Server at `/music.html`. The Host Stage remains the only browser media authority; Guest Remote views receive the synchronized room clock and lyrics without creating duplicate audio/video/CD+G playback or exposing transport controls. Default wrap-ups now take hype from authoritative server room state rather than trusting a client-provided value, while legacy unverified scoring remains an explicit test-only option. The Music Server can reuse the signed Host Stage or Guest Remote session to queue authorized tracks without leaving the library. Sonos buffering remains variable and must be calibrated manually; the network profile intentionally does not claim that browser APIs can measure it. Sonos native library browsing is a separate SMBv2/v3 share setup, while SundayRoom and Apple TV use the HTTP range-stream contract. The next hardware decision is to validate the tvOS starter on a Mac/Apple TV and test phone mic pitch updates over HTTPS. The current browser app can be run locally with `npm start` and opened at `/sing.html?mode=host`.

# SundayRoom Sing — Codex Handoff

## Repository

- GitHub: https://github.com/Buddyhug/SundayRoom-Sing
- Branch: `main`
- Working tree: clean at handoff
- Latest commit: `d701556` (`Verify Guest Remote Encore sync`)

## Current State

The local-first karaoke app includes a Host Stage, Guest Remote, Android phone and Android TV clients, Apple client scaffolds, local media playback, synchronized lyrics, QR joining, signed room sessions, queue approval, Christmas Gift Mode, honest unscored behavior, and optional Encore gameplay.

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

## Verification

`npm test` passes `33/33` tests.

Roadmap checkpoint currently reports:

- Current: `3.0.7`
- Completed gate: `3.0.6`
- Next acceptance: `3.0.8` physical LAN and Shield/hardware acceptance
- Remaining milestones: `2, 3, 4, 5, 6, 7, 8.0.0`

## Known Blocker

Physical phone/tablet LAN acceptance still needs a real phone or tablet. Shield/Android TV acceptance has passed previously. Release preflight must target the actual SundayRoom server process; port `3000` was occupied by another local service during the last attempt.

## Recommended Next Work

1. Run `npm test` and `npm run roadmap:checkpoint`.
2. Exercise Guest Remote Encore status in a browser room.
3. Resolve the local server process/port used by `release:preflight`.
4. Run physical Android LAN acceptance when a phone/tablet is available.
5. Then continue larger roadmap work toward `3.0.8` and beyond.

## Useful Commands

```powershell
cd "C:\Users\dtrue\Documents\Codex\2026-12-13\http-localhost-3000-host-html"
npm test
npm run roadmap:checkpoint
npm run release:preflight -- http://localhost:3000
npm run androidtv:acceptance -- -RoomCode KVCV -Serial 1320323000803
```

## Operating Instructions For The New Session

Continue autonomously through the roadmap in large chunks. Make safe incremental changes, test each checkpoint, commit and push completed work, and only stop when blocked or the task is complete. Do not claim physical-device acceptance until the actual device has been exercised.

## Codex project setup

Open a trusted checkout in a new Codex session. The project default in
`.codex/config.toml` is GPT-6.3 Astra Medium. Explicit client selections may
override it. Check the active model with `/status` in the CLI.

Keep `AGENTS.md` and the hidden `.codex/` directory in future source archives.
The lead assigns work using the six roles in `.codex/agents/`. These are
instructions for supported clients. They do not enforce Git or CI checks.

To check delegation without editing the project, try this prompt.

> Use the tester subagent to list existing Guest Remote Encore tests and the
> reviewer subagent to identify gaps independently. Report their findings
> together. Do not edit files or advance hardware acceptance.

Use `/subagents` in the CLI to inspect the resulting threads.

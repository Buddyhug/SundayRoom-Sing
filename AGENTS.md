# SundayRoom Sing development

The lead owns architecture, integration and final verification. Read CODEX-HANDOFF.md for context and run `npm run roadmap:checkpoint` for current labels. Work within the user's requested scope. Preserve unrelated edits.

## Delegation

Only the lead delegates. Handle trivial edits directly. For larger tasks, define acceptance criteria and assign subagents from `.codex/agents/` as follows.

- Delegate focused implementation to `developer` and regression tests to `tester`. Run them in parallel only when their file ownership and runtime resources are separate.
- Use `integrator` for changes spanning server and client contracts. Give each file one writer. Pass the agreed interface to all contributors before edits.
- For ambiguous failures or after two unsuccessful fixes, ask `architect` to investigate with the reproduction and prior results.
- Use `documentation` for handoff updates once verification evidence is available.
- For significant changes, ask a fresh `reviewer` to inspect the integrated diff independently. Resolve blocking findings and repeat affected checks before sign-off.

Give each agent the goal, permitted paths, constraints and expected evidence. Subagents must return changes, checks and remaining risks to the lead without committing, pushing or delegating further. If a role is unavailable, continue locally and disclose any missing independent review. Only the lead handles authorized Git publication.

## Verification

Run `npm ci` in a fresh checkout and `npm test` before committing. Run `npm run native:contract` for protocol changes. Preserve host authorization, reconnect behavior and traditional karaoke as the default.

For release work, use `npm run release:preflight -- <base-url> [room-code]` against the actual running SundayRoom instance. Check the listening port before starting a server. Leave unrelated services alone.

Keep physical acceptance pending until the relevant real device has been exercised. Record the device, build and observed result separately from browser, simulator and automated checks.

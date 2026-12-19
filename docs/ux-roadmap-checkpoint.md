# UX roadmap checkpoint

## Completed in this branch

- Guest My Turn card for the current song, approved queue position, and pending requests.
- Demo fixtures hidden until requested; capability labels explain audio and lyric availability.
- Party Ready checklist using existing soundcheck and speaker-test controls, with no automatic hardware-pass claim.
- Accent-insensitive song search for titles, artists, genres and languages in the Sing host and guest pages.

## Playback continuity investigation

The Sing host rebuilds the screen on room updates. `render()` replaces the current `#stageAudio` element and `bindStageAudio()` recreates the source and resumes from the room playback clock. A room update while music is playing can therefore interrupt playback or restart it from an older position. This is a code-path risk, not a measured duration or physical-device result.

An experimental attempt to retain and move the same media element across screen renders was rolled back: browser playback tests then exposed a pause/seek synchronization failure. Do not treat that experiment as a completed fix. A follow-up should preserve a single media element without interrupting playback, reconcile server playback revisions, and test concurrent room updates, pause, seek, guest reconnect and track advance. Verify the actual output path before and after the change.

## Physical acceptance gate 3.0.8

This checkpoint still requires a real host computer, microphone and speaker path, Android phone and Shield on the private LAN. Follow `androidtv/VALIDATION-CHECKLIST.md`: connect and reconnect the clients; play authorized media with timed lyrics; exercise mic checks and actual speaker output; test transport, queue and recovery. Record the device, output path and observed results. Emulator/browser results do not complete the physical gate.

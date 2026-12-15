# Native App Roadmap

The native clients are independent applications backed by the same SundayRoom HTTP and WebSocket contracts. The browser Host Stage remains the playback authority until a platform explicitly passes its writer and hardware acceptance gates.

## Shared contract

- Discover the server with a configured LAN URL; never assume `localhost` on a phone or TV.
- Use `/api/health` and `/api/capabilities` before joining a room.
- Create or reconnect signed sessions through the existing room/session flow.
- Persist only bounded identifiers and session metadata needed for reconnect; never persist raw microphone audio.
- Treat `ROOM_STATE` and revisioned `PLAYBACK_STATE` as authoritative.
- Reject stale revisions locally and resynchronize from the next room snapshot.
- Render explicit offline, reconnecting, unauthorized, unsupported-media, and permission states.
- Keep queue and playback writes limited to the authorized host surface.

## App tracks

### `9.0.0` Android

1. Shared protocol client and signed session storage.
2. Host/guest room flow, QR join, queue, lyrics, and reconnect.
3. Microphone permission flow with local-only level and pitch summaries.
4. Android device matrix, release signing, and Play/TestFlight-equivalent distribution checks.

### `10.0.0` Android TV

1. Harden the existing read-only stage starter.
2. Add remote-first setup, focus order, playback recovery, and authorized media range streaming.
3. Validate Shield plus one Android TV emulator/device.
4. Add signed release APK and installation/rollback instructions.

### `11.0.0` Apple

1. SwiftUI phone/tablet host and guest flows.
2. QR join, queue, lyrics, reconnect, microphone permissions, and local summaries.
3. iPhone/iPad device matrix, privacy strings, signing, and TestFlight checks.

### `12.0.0` Apple TV

1. Harden the existing tvOS read-only stage starter.
2. Add Siri Remote focus, playback recovery, authorized media, and local-network onboarding.
3. Validate Apple TV hardware, signing, and release packaging.

## Native acceptance gate

Each app advances only after room isolation, signed-session authorization, reconnect, playback-clock synchronization, media permissions, accessibility, and clean offline recovery pass on the target hardware. Native clients may not silently create a second room authority.

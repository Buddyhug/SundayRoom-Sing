# SundayRoom Sing tvOS starter

This folder is the native Apple TV Stage starting point. It is intentionally separate from the browser Host Stage and Guest Remote:

- `SundayRoomSingTV/RoomClient.swift` connects to the existing room WebSocket as a read-only stage client and consumes `ROOM_STATE` plus revisioned `PLAYBACK_STATE` messages.
- `SundayRoomSingTV/StageView.swift` provides a Siri Remote-friendly stage shell and uses `AVPlayer` for authorized local media.
- The stage labels authorized media as `LOCAL MEDIA · loading`, `LOCAL MEDIA · TV playback enabled`, or `MEDIA UNAVAILABLE · Host Stage continues` when the Apple TV player cannot decode a track; it never becomes a second playback authority.
- `SundayRoomSingTV/SundayRoomSingTVApp.swift` is the SwiftUI app entry point.

## Local setup

1. On a Mac with Xcode, create a new **tvOS App** target named `SundayRoomSingTV`.
2. Add the three Swift files in `SundayRoomSingTV/` to that target.
3. Set the host URL to `http://<host-lan-ip>:3000` during development. The current server prints its LAN IP on startup.
4. Keep Apple TV and the host on the same private network.
5. Add a local-network usage description to the target's `Info.plist`:

```xml
<key>NSLocalNetworkUsageDescription</key>
<string>SundayRoom Sing connects to your local karaoke host.</string>
```

The current server exposes a simple `karaoke.local` mDNS hostname but not a Bonjour service record, so the first native pass uses the printed LAN IP or `karaoke.local`. Bonjour service discovery can be added after the native stage is validated.

## Protocol contract

The Apple TV sends `STAGE_JOIN` with the room code and receives a signed, read-only stage session. It does not create a second room or write playback. The browser Host Stage remains the playback authority. The room snapshot now includes:

```json
{
  "revision": 2,
  "trackId": "despacito",
  "queueId": "q_123",
  "isPlaying": true,
  "positionSec": 12.4,
  "durationSec": 64,
  "updatedAt": 1797170000000
}
```

Playback writes use `PLAYBACK_UPDATE` with the last received `revision`. The server accepts host updates, increments the revision, broadcasts `PLAYBACK_STATE`, and rejects stale revisions or guest/stage updates. The TV extrapolates from `positionSec` and `updatedAt`, then seeks its local player when drift exceeds a small tolerance.

## Current limitation

This starter is not compiled in the Windows workspace because Xcode/tvOS SDKs are macOS-only. Validate it on a Mac/Apple TV before treating the native target as production-ready. The browser app remains the supported host/guest experience until that hardware pass is complete.

# SundayRoom Sing Apple

This is the independent Apple phone/tablet track (`11.0.0`). The tvOS stage remains a separate read-only target under `tvos/`; the Apple phone app owns host and guest controls while the browser Host Stage remains playback authority during the first native release.

## Initial scope

- SwiftUI host and guest flows using the shared HTTP/WebSocket room contract.
- LAN health and capability checks before joining.
- QR/room-code join, signed session persistence, room-scoped reconnect, and stale-revision protection.
- Queue, lyrics, room state, playback clock, and explicit offline/reconnecting states.
- Room catalog search/queue requests plus authenticated YouTube search, host-side local import, and progress reporting.
- Queue, YouTube search, and local import actions wait for a confirmed `ROOM_STATE`; a socket that is still connecting cannot send premature room requests.
- Microphone permission only when local level or pitch feedback is enabled; no raw-audio persistence.
- VoiceOver labels, Dynamic Type layout, privacy strings, signing, and TestFlight acceptance.

## Shared native rules

- Do not create a second playback authority or silently create a second room.
- Treat `ROOM_STATE` and revisioned `PLAYBACK_STATE` as authoritative.
- Keep host-only writes behind the signed host role.
- Use HTTPS outside the trusted private LAN.

The YouTube controls are an approved local-media import helper, not an embedded feed or ad blocker. They require a valid signed room session and the host PC's configured `yt-dlp` importer.

## Build gate

Xcode and the Apple SDK are required to compile and run this target. On macOS, add the shared protocol client and SwiftUI screens to a signed iOS/iPadOS app target, then validate against the same private-LAN host used by Android. The existing tvOS files in `tvos/SundayRoomSingTV/` provide the read-only stage contract and are not reused as the phone UI.

The initial protocol client is in `apple/SundayRoomSing/RoomClient.swift`, with a SwiftUI starter in `ContentView.swift` and `SundayRoomSingApp.swift`. The protocol client is deliberately UI-independent so the same signed-session and reconnect behavior can be covered by SwiftUI host and guest screens.

# SundayRoom Sing Android

This is the independent Android phone/tablet track (`9.0.0`). It is intentionally separate from `androidtv/`; the phone app may host or join rooms, while the TV app remains a read-only stage.

## Initial scope

- Configure a SundayRoom LAN URL and validate `/api/health` and `/api/capabilities`.
- Create or reconnect a signed host/guest session with persistent bounded identifiers.
- Join rooms by QR code or room code.
- Show queue, current song, lyrics, connection state, and reconnect state.
- Keep host-only queue/playback writes behind the host role.
- Request microphone permission only when the user enables local level or pitch feedback.
- Never persist raw microphone audio.

## Implemented in the current slice

- Standalone Gradle project and debug APK build.
- Host and guest room entry, signed session persistence, room-scoped token reset, reconnect backoff, and explicit disconnect.
- Live room/playback summaries, demo-song queue action, health/capabilities readiness check, accessibility labels, and LAN HTTP development support.
- Room catalog search by title or artist, real catalog queue requests with optional duet partner and dedication fields, authenticated YouTube search, host-side local import/queue, and signed download progress polling.
- Queue, YouTube search, and local import actions wait for a confirmed `ROOM_STATE`; a socket that is still connecting cannot send premature room requests.
- PowerShell install and launch helpers for USB or Wi-Fi ADB targets.

## Build sequence

1. Create an independent Android Studio project with application ID `com.buddyhug.sundayroomsing.android`.
2. Extract the shared WebSocket message models from the server contract.
3. Add bounded reconnect and revision-aware playback state handling.
4. Add phone host and guest screens with accessibility labels and offline states.
5. Build on the installed Android SDK, then validate on two Android phones before advancing the LAN gate.

The browser Host Stage remains playback authority until the phone host flow passes authorization, reconnect, and two-device acceptance tests.

From the repository root, build the debug APK with `npm run android:build`. The APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.

Install it on a connected phone with `./scripts/install-sundayroom-android.ps1` or select a target with `-Serial 192.168.1.120:5555`.

Launch the installed app with `./scripts/launch-sundayroom-android.ps1` or provide the same `-Serial` target.

For repeatable emulator acceptance, prefill and optionally start a session without manual text entry:

```powershell
./scripts/launch-sundayroom-android.ps1 -Serial emulator-5554 -UseAdbReverse -HostUrl http://127.0.0.1:3100 -RoomCode DSTA -SingerName Tester -Action join
```

Use `-Action host` to create/resume the host room, or omit it to leave the setup screen idle. The helper only targets the serial passed to it; do not pass a Shield serial during phone acceptance.
`-UseAdbReverse` is for local emulators only; physical phones should use the Windows LAN URL and firewall rule instead.

When more than one Android target is connected, pass `-Serial` to both commands. The helpers list the connected serials in their error message instead of choosing a target silently.

The Shield is a TV-stage target, not a second phone for LAN acceptance. Keep the IPTV/TV app in the foreground while validating the independent phone app on a separate Android phone or tablet.

YouTube search is an approved-media import helper, not an embedded YouTube feed or ad blocker. The host PC must have the configured `yt-dlp` tool and experimental media import enabled; downloads are stored locally and queued through the room session.

The development manifest permits cleartext HTTP for private-LAN URLs such as `http://192.168.1.234:3100`. Enter the current Windows LAN address in the phone setup field; fresh installs intentionally do not assume a stale address. Use HTTPS for any deployment outside the trusted home network.

Before the two-device gate, replace the serial variables and run the following from the repository root in PowerShell:

```powershell
$phoneSerial = 'YOUR_PHONE_SERIAL'
$shieldSerial = 'YOUR_SHIELD_SERIAL'
./scripts/check-android-lan.ps1 -BaseUrl http://192.168.1.234:3100 -RoomCode KVCV -Serial "$phoneSerial,$shieldSerial"
```

Do not type `<phone-serial>` or `<shield-serial>` literally; PowerShell treats angle brackets as syntax. The two selected ADB targets must be a physical phone or tablet and a physical Shield or Android TV. Use the [physical LAN checklist](../androidtv/VALIDATION-CHECKLIST.md#308-physical-lan-and-shield-acceptance) to exercise the devices.

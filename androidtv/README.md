# SundayRoom Sing Android TV stage

This is a native Android TV read-only stage scaffold that follows the existing Apple TV stage contract. It joins a room with `STAGE_JOIN`, stores the signed stage token locally, consumes `ROOM_STATE` and `PLAYBACK_STATE`, and never sends playback or queue writes.

## Open and run

1. Open the `androidtv/` folder in Android Studio, or run `gradlew.bat assembleDebug` from that folder.
2. Allow Gradle to resolve the Android Gradle Plugin and OkHttp dependency.
3. Install or select Android API 37. The current Windows SDK has API 37 and Build Tools 36.0.0.
4. Run the `app` configuration on an Android TV emulator or a physical Android TV device.
5. Enter the host URL and room code. Use `http://10.0.2.2:3100` from the Android emulator or the Windows host LAN IP from a physical TV.

Use **CLEAR FIELDS** if the TV keyboard appends text instead of replacing a saved value.

**TEST CONNECTION** checks `/api/health` before stage join and reports the host's active room count, HTTP response errors, or an unreachable LAN host.

For a physical Shield, enter the Windows computer's Wi-Fi/LAN address and published SundayRoom port, for example `http://192.168.1.234:3100`. Do not use `localhost` or emulator-only `10.0.2.2`. If the stage stays on reconnect, set the Windows Wi-Fi network to **Private**, allow inbound TCP on the published port through Windows Defender Firewall, and verify the Wi-Fi network does not isolate wireless clients. Docker Desktop must publish the port with `-p 3100:3000`.

From an elevated PowerShell prompt, the repository helper creates the narrow Private-profile rule: `./scripts/allow-sundayroom-firewall.ps1 -Port 3100`.

The Windows workspace has verified `assembleDebug`, installed the resulting APK with ADB, and launched `MainActivity` on a connected device. A live room and authorized media session are still required to validate WebSocket playback and LAN range streaming.

When another SundayRoom build is installed on the same TV, launch this app explicitly rather than selecting a generic launcher tile. On this Windows setup, use `& "C:\\Users\\dtrue\\AppData\\Local\\Android\\Sdk\\platform-tools\\adb.exe" -s 1320323000803 shell am start -n com.buddyhug.sundayroomsing.tv/.MainActivity`.
The repository helper wraps that command: `./scripts/launch-sundayroom-androidtv.ps1` or `./scripts/launch-sundayroom-androidtv.ps1 -Serial 192.168.1.114:5555`. The helper stops the legacy `com.sundayroom.app` package first so an older SundayRoom build cannot reclaim the foreground.

For repeatable room setup, pass the host and room directly: `./scripts/launch-sundayroom-androidtv.ps1 -Serial 1320323000803 -HostUrl http://192.168.1.234:3100 -RoomCode TV01`. The values prefill the setup screen; the stage still requires a live host room and accepted LAN connection. Add `-StartStage` to enter the read-only stage automatically after prefill, or add `-AcceptanceMode` to pause the local display clock during UI acceptance inspection.

After `npm run androidtv:build`, install the debug APK with `./scripts/install-sundayroom-androidtv.ps1` or select another target with `-Serial 192.168.1.114:5555`.

The local-development manifest permits cleartext HTTP. Use the HTTPS host URL for microphone/camera-capable browser clients and for a trusted native deployment; do not expose the local server outside the private LAN.

## Current scope

- Displays room, title, artist, lyric lines, playback position, and connection state.
- Reconnects automatically after LAN or server interruptions with bounded exponential backoff, capped at 30 seconds.
- Cancels its socket and retry callbacks when the Android activity is destroyed.
- Disconnects and releases media when the activity stops, then reconnects from the saved room when the TV resumes.
- Follows the Host Stage clock and labels itself read-only.
- Uses the same signed stage-session reconnect behavior as the Apple TV starter.
- Plays authorized local media IDs through Android `MediaPlayer`, while demo lyric fixtures remain metadata-only. The Host Stage remains the only playback writer.
- Shows an explicit `LOCAL MEDIA · loading`, `LOCAL MEDIA · TV playback enabled`, or `MEDIA UNAVAILABLE · Host Stage continues` state when Android TV media preparation changes; a decode failure does not create a second playback authority.
- LAN HTTP range streaming and TV audio output still require an end-to-end session on the private network; the APK build, installation, launch, and read-only stage screen are validated.
- The checked-in Gradle wrapper downloads Gradle 9.9.4 on first use; Android SDK licenses and network access are still required.

## Windows build note

The project uses Android Gradle Plugin `9.5.3`, which recognizes the installed Android SDK extension packages named `android-37.0` and `android-37.1`. If a command-line build stops while resolving Kotlin or Android Gradle artifacts, open the project in Android Studio or allow the wrapper network access once so those dependencies can be cached. This is an environment/toolchain issue, not a signed stage protocol failure.

The Windows workspace has the Android SDK installed, but Gradle and `adb` are not on PATH. Android Studio can supply the project sync and device tooling.

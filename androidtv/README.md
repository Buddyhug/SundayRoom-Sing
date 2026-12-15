# SundayRoom Sing Android TV stage

This is a native Android TV read-only stage scaffold that follows the existing Apple TV stage contract. It joins a room with `STAGE_JOIN`, stores the signed stage token locally, consumes `ROOM_STATE` and `PLAYBACK_STATE`, and never sends playback or queue writes.

## Open and run

1. Open the `androidtv/` folder in Android Studio, or run `gradlew.bat assembleDebug` from that folder.
2. Allow Gradle to resolve the Android Gradle Plugin and OkHttp dependency.
3. Install or select Android API 37. The current Windows SDK has API 37 and Build Tools 36.0.0.
4. Run the `app` configuration on an Android TV emulator or a physical Android TV device.
5. Enter the host URL and room code. Use `http://10.0.2.2:3000` from the Android emulator or the Windows host LAN IP from a physical TV.

The local-development manifest permits cleartext HTTP. Use the HTTPS host URL for microphone/camera-capable browser clients and for a trusted native deployment; do not expose the local server outside the private LAN.

## Current scope

- Displays room, title, artist, lyric lines, playback position, and connection state.
- Reconnects automatically after LAN or server interruptions with bounded exponential backoff, capped at 30 seconds.
- Cancels its socket and retry callbacks when the Android activity is destroyed.
- Disconnects and releases media when the activity stops, then reconnects from the saved room when the TV resumes.
- Follows the Host Stage clock and labels itself read-only.
- Uses the same signed stage-session reconnect behavior as the Apple TV starter.
- Plays authorized local media IDs through Android `MediaPlayer`, while demo lyric fixtures remain metadata-only. The Host Stage remains the only playback writer.
- Native playback still requires Android Studio/device validation, especially for LAN HTTP range streaming and TV audio output.
- The checked-in Gradle wrapper downloads Gradle 8.11.1 on first use; Android SDK licenses and network access are still required.

## Windows build note

The current workspace has Android SDK extension packages named `android-37.0` and `android-37.1`. Android Gradle Plugin 8.9.2 expects the legacy `android-37` package name, so `assembleDebug` may stop at SDK resolution until Android Studio installs a compatible base API 37 platform or the project is upgraded to an AGP release that supports the installed extension package layout. This is an environment/toolchain issue, not a signed stage protocol failure.

The Windows workspace has the Android SDK installed, but Gradle and `adb` are not on PATH. Android Studio can supply the project sync and device tooling.

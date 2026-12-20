# Android TV validation checklist

Use this checklist only when the Shield is available for SundayRoom Sing. It avoids changing the active SundayRoom app during normal development.

## Before launch

- Confirm the host is running and `npm run health:check -- http://192.168.1.234:3100 TV01` passes.
- Confirm Windows Wi-Fi is **Private** and TCP `3100` is allowed on the Private profile.
- Confirm the Shield and host are on the same LAN.
- Confirm the current foreground app is not another SundayRoom build.

## Launch and connect

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" -s 1320323000803 shell am start -n com.buddyhug.sundayroomsing.tv/.MainActivity
```

- Enter `http://192.168.1.234:3100` and room `TV01`.
- Press **TEST CONNECTION** and confirm host version, active room count, and room found status.
- Confirm the stage joins without creating a second room.

## Playback checks

- Queue an authorized local audio or video track from the Host Stage.
- Confirm title, artist, lyrics, and playback position appear on the Shield.
- Confirm pause, resume, seek, and next-song updates follow the Host Stage.
- Confirm the Shield does not send queue, playback, or host-control writes.
- Stop or background the app, reopen it, and confirm signed stage reconnect works.

## Record results

- Device serial:
- APK version:
- Host URL:
- Room code:
- Media fixture:
- Result:
- Notes or logs:

## Milestone 1.7.0 LAN acceptance

Run this after the Shield stage is connected. Use two separate phone browser sessions, not two tabs sharing one guest identity.

- [ ] Host Stage shows the active room code and QR/join link.
- [ ] Phone A joins and appears in the host guest count.
- [ ] Phone B joins with a different identity and both names remain visible after refresh.
- [ ] Each phone can request an authorized local track; host approval and queue order are preserved.
- [ ] The host starts playback and the Shield title, lyrics, and clock update.
- [ ] Guest sessions reconnect after a phone refresh without gaining host controls.
- [ ] A guest cannot advance playback, delete another singer's queue item, or create a duplicate stage.
- [ ] Stop/restart the server, reconnect the host, and confirm persisted room/profile data remains available.

**Acceptance result:** `PASS` only when every item above is verified on the private LAN.

## 3.0.8 physical LAN and Shield acceptance

Use the current build on a physical Android phone or tablet and the Shield. Connect the devices and host to the same private LAN. Use the host LAN address directly on the devices.

1. On the Host Stage, open a room and note the LAN URL and room code. From the repository root in PowerShell, set `$phoneSerial = 'YOUR_PHONE_SERIAL'` and `$shieldSerial = 'YOUR_SHIELD_SERIAL'`, then run `./scripts/check-android-lan.ps1 -BaseUrl http://192.168.1.234:3100 -RoomCode KVCV -Serial "$phoneSerial,$shieldSerial"` with the actual address, room and serials. Replace both values first; do not type angle-bracket placeholders because PowerShell treats `<` as syntax. If Android SDK is installed elsewhere, add `-AdbPath C:\Android\Sdk\platform-tools\adb.exe`. The command checks that both required ADB device types are selected and reaches the server from the host PC.
2. On the phone or tablet, enter that LAN URL and room in the native Android client. Join as a guest, request an authorized local track, and verify host approval and queue order. Reopen the app and verify that it resumes the same guest session.
3. On the Shield, follow the connection and playback checks above using the same room and track. Confirm audible playback, clock and lyric updates after pause, resume and seek, and control with the physical remote.
4. On the Host Stage, use the intended microphone and audio output. Confirm that granting microphone permission produces input feedback, and that the state recovers when the input device is unplugged and reconnected.
5. Record the tested revision, app versions, device models, host URL, room, media fixture, and result for each check. Mark the gate passed after the on-device checks pass.

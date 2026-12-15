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

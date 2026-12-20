param(
  [string]$RoomCode = 'KVCV',
  [string]$SongTitle = '',
  [string[]]$Serial = @(),
  [string]$AdbPath = ''
)

$ErrorActionPreference = 'Stop'
$Serial = @($Serial | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Select-Object -Unique)
$adb = if ($AdbPath) { $AdbPath } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe' }
if (-not (Test-Path -LiteralPath $adb)) {
  throw "ADB was not found at $adb. Install Android platform-tools or pass -AdbPath C:\path\to\adb.exe."
}
$adb = (Resolve-Path -LiteralPath $adb).Path

if ($Serial.Count -eq 0) {
  $Serial = @(& $adb devices | Select-Object -Skip 1 | Where-Object { $_ -match '^\S+\s+device\s*$' } | ForEach-Object { ($_ -split '\s+')[0] })
} else {
  $connected = @(& $adb devices | Select-Object -Skip 1 | Where-Object { $_ -match '^\S+\s+device\s*$' } | ForEach-Object { ($_ -split '\s+')[0] })
  $missing = @($Serial | Where-Object { $connected -notcontains $_ })
  if ($missing.Count -gt 0) {
    throw "Requested Android target(s) are not connected: $($missing -join ', ')."
  }
}
if ($Serial.Count -lt 2) {
  throw "Android acceptance needs at least two connected devices. Found $($Serial.Count)."
}

$matchedDevices = 0
function Get-WindowXml([string]$device, [string]$path) {
  for ($attempt = 1; $attempt -le 3; $attempt++) {
    & $adb -s $device shell rm -f $path *> $null
    & $adb -s $device shell uiautomator dump $path *> $null
    if ($LASTEXITCODE -eq 0) {
      $xml = (& $adb -s $device shell cat $path) -join "`n"
      if ($xml) { return $xml }
    }
    Start-Sleep -Milliseconds 500
  }
  throw "Could not inspect Android device $device after 3 UI dump attempts."
}
foreach ($device in $Serial) {
  $xml = Get-WindowXml $device '/sdcard/sundayroom-window.xml'
  if ($xml -notmatch ("Room\s+" + [regex]::Escape($RoomCode))) {
    throw "Device $device is not joined to room $RoomCode. Launch the Android app with scripts/launch-sundayroom-android.ps1 -Serial $device -RoomCode $RoomCode -Action join, then rerun this check."
  }
  if ($SongTitle -and $xml -notmatch [regex]::Escape($SongTitle)) {
    throw "Device $device does not show playback state for '$SongTitle'."
  }
  $matchedDevices++
  Write-Output "Android $device accepted room $RoomCode$(if ($SongTitle) { " with '$SongTitle'" })."
}

Write-Output "Android acceptance passed on $matchedDevices devices."

param(
  [string]$RoomCode = 'KVCV',
  [string]$SongTitle = '',
  [string[]]$Serial = @()
)

$ErrorActionPreference = 'Stop'
$Serial = @($Serial | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
if (-not (Test-Path -LiteralPath $adb)) {
  throw "ADB was not found at $adb. Install Android platform-tools first."
}

if ($Serial.Count -eq 0) {
  $Serial = @(& $adb devices | Select-Object -Skip 1 | Where-Object { $_ -match '^\S+\s+device\s*$' } | ForEach-Object { ($_ -split '\s+')[0] })
}
if ($Serial.Count -lt 2) {
  throw "Android acceptance needs at least two connected devices. Found $($Serial.Count)."
}

$matchedDevices = 0
foreach ($device in $Serial) {
  & $adb -s $device shell uiautomator dump /sdcard/sundayroom-window.xml *> $null
  if ($LASTEXITCODE -ne 0) { throw "Could not inspect Android device $device." }
  $xml = (& $adb -s $device shell cat /sdcard/sundayroom-window.xml) -join "`n"
  if ($xml -notmatch ("Room\s+" + [regex]::Escape($RoomCode))) {
    throw "Device $device is not joined to room $RoomCode."
  }
  if ($SongTitle -and $xml -notmatch [regex]::Escape($SongTitle)) {
    throw "Device $device does not show playback state for '$SongTitle'."
  }
  $matchedDevices++
  Write-Output "Android $device accepted room $RoomCode$(if ($SongTitle) { " with '$SongTitle'" })."
}

Write-Output "Android acceptance passed on $matchedDevices devices."

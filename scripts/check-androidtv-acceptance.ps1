param(
  [string]$RoomCode = 'DSTA',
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
if ($Serial.Count -lt 1) {
  throw 'Android TV acceptance needs at least one connected TV target.'
}

$matchedDevices = 0
foreach ($device in $Serial) {
  & $adb -s $device shell uiautomator dump /sdcard/sundayroom-tv-window.xml *> $null
  if ($LASTEXITCODE -ne 0) { throw "Could not inspect Android TV device $device." }
  $xml = (& $adb -s $device shell cat /sdcard/sundayroom-tv-window.xml) -join "`n"
  if ($xml -notmatch ("Room\s+" + [regex]::Escape($RoomCode))) {
    throw "TV $device is not showing room $RoomCode."
  }
  if ($SongTitle -and $xml -notmatch [regex]::Escape($SongTitle)) {
    throw "TV $device does not show playback title '$SongTitle'."
  }
  if ($xml -notmatch 'read-only stage|Playback live|Stage connected') {
    throw "TV $device does not show a connected stage state."
  }
  $matchedDevices++
  Write-Output "Android TV $device accepted room $RoomCode$(if ($SongTitle) { " with '$SongTitle'" })."
}
Write-Output "Android TV acceptance passed on $matchedDevices device(s)."

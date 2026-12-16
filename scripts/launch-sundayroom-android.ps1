param(
  [string]$Serial = '',
  [string]$HostUrl = '',
  [string]$RoomCode = '',
  [string]$SingerName = '',
  [switch]$UseAdbReverse,
  [ValidateSet('none', 'join', 'host')]
  [string]$Action = 'none'
)

$ErrorActionPreference = 'Stop'
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
if (-not (Test-Path -LiteralPath $adb)) {
  throw "ADB was not found at $adb. Install Android platform-tools first."
}

if (-not $Serial) {
  $connectedDevices = @(& $adb devices | Select-Object -Skip 1 | Where-Object { $_ -match '^\S+\s+device\s*$' } | ForEach-Object { ($_ -split '\s+')[0] })
  if ($connectedDevices.Count -eq 0) {
    throw "No Android device is connected. Connect a device or pass -Serial."
  }
  if ($connectedDevices.Count -gt 1) {
    throw "Multiple Android devices are connected ($($connectedDevices -join ', ')). Pass -Serial to choose one."
  }
  $Serial = $connectedDevices[0]
}

if ($UseAdbReverse) {
  & $adb -s $Serial reverse tcp:3100 tcp:3100
  if ($LASTEXITCODE -ne 0) {
    throw "Could not configure ADB reverse port 3100 on $Serial."
  }
}

$arguments = @()
$arguments += @('-s', $Serial)
$arguments += @('shell', 'am', 'force-stop', 'com.buddyhug.sundayroomsing.android')
& $adb @arguments
if ($LASTEXITCODE -ne 0) {
  throw "Could not reset SundayRoom Sing Android on the target."
}
$arguments = @('-s', $Serial)
$arguments += @('shell', 'am', 'start', '-n', 'com.buddyhug.sundayroomsing.android/.MainActivity')
if ($HostUrl) { $arguments += @('--es', 'hostUrl', $HostUrl) }
if ($RoomCode) { $arguments += @('--es', 'roomCode', $RoomCode) }
if ($SingerName) { $arguments += @('--es', 'singerName', $SingerName) }
if ($Action -ne 'none') { $arguments += @('--es', 'action', $Action) }
& $adb @arguments
if ($LASTEXITCODE -ne 0) {
  throw "Could not launch SundayRoom Sing Android on the target."
}
Write-Output "Launched SundayRoom Sing Android."

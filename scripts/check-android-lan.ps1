param(
  [string]$BaseUrl = '',
  [string]$RoomCode = '',
  [string[]]$Serial = @(),
  [string]$AdbPath = ''
)

$ErrorActionPreference = 'Stop'
$uri = $null
if (-not [Uri]::TryCreate($BaseUrl, [UriKind]::Absolute, [ref]$uri) -or
    $uri.Scheme -notin @('http', 'https') -or -not $uri.Host -or $uri.IsLoopback -or
    $uri.Host -in @('0.0.0.0', '[::]', 'localhost.')) {
  throw 'Pass the SundayRoom host LAN URL and port as -BaseUrl, for example http://192.168.1.234:3100.'
}
if ([string]::IsNullOrWhiteSpace($RoomCode)) {
  throw 'Pass the active SundayRoom room code as -RoomCode.'
}

$Serial = @($Serial | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Select-Object -Unique)
if ($Serial.Count -ne 2) {
  throw 'Select two distinct devices with -Serial PHONE_SERIAL,SHIELD_SERIAL.'
}

$adb = if ($AdbPath) { $AdbPath } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe' }
if (-not (Test-Path -LiteralPath $adb)) {
  throw "ADB was not found at $adb. Install Android platform-tools or pass -AdbPath C:\path\to\adb.exe."
}
$adb = (Resolve-Path -LiteralPath $adb).Path

$inventory = & $adb devices -l
if ($LASTEXITCODE -ne 0) { throw 'ADB could not list connected devices.' }
$connected = @($inventory | ForEach-Object {
  if ($_ -match '^(\S+)\s+device(?:\s|$)') { $Matches[1] }
})
$missing = @($Serial | Where-Object { $connected -cnotcontains $_ })
if ($missing.Count -gt 0) {
  throw "Requested Android target(s) are not connected and authorized: $($missing -join ', ')."
}

function Get-TargetKind([string]$device) {
  if ($device -match '^emulator-') { return 'emulator' }

  $properties = & $adb -s $device shell getprop
  if ($LASTEXITCODE -ne 0) { return 'unidentified' }
  if ($properties -match '^\[ro\.(kernel|boot)\.qemu\]: \[1\]' -or
      $properties -match '^\[ro\.hardware\]: \[(goldfish|ranchu|cutf[^\]]*)\]') { return 'emulator' }
  if (-not ($properties -match '^\[ro\.product\.model\]: \[[^\]]+\]')) { return 'unidentified' }

  $features = & $adb -s $device shell pm list features
  if ($LASTEXITCODE -ne 0) { return 'unidentified' }
  if ($features -match '^feature:android\.(software\.leanback(?:_only)?|hardware\.type\.television)\s*$' -or
      $properties -match '^\[ro\.product\.(model|device)\]: \[[^\]]*(SHIELD|mdarcy)') {
    return 'physical-shield-or-tv'
  }
  if ($features -match '^feature:android\.hardware\.type\.(watch|automotive|embedded|pc|vr)\s*$') {
    return 'other-android'
  }
  if ($features -match '^feature:android\.hardware\.touchscreen\s*$') { return 'physical-phone-or-tablet' }
  return 'unidentified'
}

$targets = @($Serial | ForEach-Object {
  [pscustomobject]@{ Serial = $_; Kind = Get-TargetKind $_ }
})
Write-Output 'Selected Android targets:'
foreach ($target in $targets) {
  Write-Output "  $($target.Serial) [$($target.Kind)]"
}

Write-Output "Using ADB: $adb"

if ($targets.Kind -notcontains 'physical-phone-or-tablet') {
  throw 'LAN acceptance needs a separate physical phone or tablet. Connect a phone/tablet with USB debugging enabled, accept its RSA prompt, then rerun with -Serial PHONE_SERIAL,SHIELD_SERIAL.'
}
if ($targets.Kind -notcontains 'physical-shield-or-tv') {
  throw 'LAN acceptance needs a physical Shield or Android TV. Connect the TV target with ADB enabled, then rerun with -Serial PHONE_SERIAL,SHIELD_SERIAL.'
}

& node (Join-Path $PSScriptRoot 'check-sundayroom-health.mjs') $BaseUrl $RoomCode
if ($LASTEXITCODE -ne 0) { throw 'SundayRoom server health check failed.' }
Write-Output 'Android targets and host-side health checks are ready. Complete the on-device LAN and playback checks to record acceptance.'

param(
  [string]$BaseUrl = 'http://localhost:3100',
  [string]$RoomCode = 'KVCV',
  [string[]]$Serial = @()
)

$ErrorActionPreference = 'Stop'
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
if (-not (Test-Path -LiteralPath $adb)) {
  throw "ADB was not found at $adb. Install Android platform-tools first."
}

$Serial = @($Serial | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
$allDevices = @(& $adb devices -l | Select-Object -Skip 1 | Where-Object { $_ -match '^\S+\s+device\s+' })
$devices = if ($Serial.Count -gt 0) {
  @($allDevices | Where-Object { $serialValue = ($_ -split '\s+')[0]; $Serial -contains $serialValue })
} else {
  $allDevices
}
if ($Serial.Count -gt 0 -and $devices.Count -ne $Serial.Count) {
  $found = @($devices | ForEach-Object { ($_ -split '\s+')[0] })
  $missing = @($Serial | Where-Object { $found -notcontains $_ })
  throw "Requested Android target(s) are not connected: $($missing -join ', ')."
}
if ($devices.Count -lt 2) {
  throw "LAN acceptance needs at least two selected Android devices. Found $($devices.Count)."
}

$physicalTargets = @($devices | Where-Object {
  $serialValue = ($_ -split '\s+')[0]
  $modelValue = if ($_ -match 'model:(\S+)') { $Matches[1] } else { '' }
  $serialValue -notmatch '^emulator-' -and $modelValue -notmatch 'SHIELD|mdarcy'
})
if ($physicalTargets.Count -lt 1) {
  $labels = @($devices | ForEach-Object {
    $parts = $_ -split '\s+'
    $modelValue = if ($_ -match 'model:(\S+)') { $Matches[1] } else { 'unknown-model' }
    "$($parts[0]) ($modelValue)"
  })
  throw "LAN acceptance needs a separate physical phone or tablet; emulator-only and Shield-only selections are not sufficient. Selected: $($labels -join ', '). Connect a phone/tablet with USB debugging enabled, accept its RSA prompt, then rerun with -Serial <phone-serial>,<shield-serial>."
}

Write-Output "Selected Android targets:"
foreach ($device in $devices) {
  $parts = $device -split '\s+'
  $serialValue = $parts[0]
  $modelValue = if ($device -match 'model:(\S+)') { $Matches[1] } else { 'unknown-model' }
  $kind = if ($physicalTargets -contains $device) { 'physical-phone-or-tablet' } elseif ($modelValue -match 'SHIELD|mdarcy') { 'shield-or-tv' } elseif ($serialValue -match '^emulator-') { 'emulator' } else { 'physical-device' }
  Write-Output "  $serialValue ($modelValue) [$kind]"
}

& node (Join-Path $PSScriptRoot 'check-sundayroom-health.mjs') $BaseUrl $RoomCode
Write-Output "Android LAN acceptance prerequisites are ready."

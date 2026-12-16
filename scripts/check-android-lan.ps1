param(
  [string]$BaseUrl = 'http://localhost:3100',
  [string]$RoomCode = 'KVCV'
)

$ErrorActionPreference = 'Stop'
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
if (-not (Test-Path -LiteralPath $adb)) {
  throw "ADB was not found at $adb. Install Android platform-tools first."
}

$devices = @(& $adb devices -l | Select-Object -Skip 1 | Where-Object { $_ -match '^\S+\s+device\s+' })
if ($devices.Count -lt 2) {
  throw "LAN acceptance needs at least two connected Android devices. Found $($devices.Count)."
}

$models = @($devices | ForEach-Object {
  if ($_ -match 'model:(\S+)') { $Matches[1] }
})
$nonShieldCount = @($models | Where-Object { $_ -notmatch 'SHIELD|mdarcy' }).Count
if ($nonShieldCount -lt 1) {
  throw "LAN acceptance needs a separate phone or tablet; connected targets are Shield devices only."
}

& node (Join-Path $PSScriptRoot 'check-sundayroom-health.mjs') $BaseUrl $RoomCode
Write-Output "Android LAN acceptance prerequisites are ready."

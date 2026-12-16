param(
  [string]$Serial = '',
  [string]$ApkPath = ''
)

$ErrorActionPreference = 'Stop'
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
if (-not (Test-Path -LiteralPath $adb)) {
  throw "ADB was not found at $adb. Install Android platform-tools first."
}

if (-not $ApkPath) {
  $ApkPath = Join-Path $PSScriptRoot '..\android\app\build\outputs\apk\debug\app-debug.apk'
}
$ApkPath = (Resolve-Path -LiteralPath $ApkPath).Path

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

$arguments = @()
$arguments += @('-s', $Serial)
$arguments += @('install', '-r', $ApkPath)
& $adb @arguments
if ($LASTEXITCODE -ne 0) {
  throw "Android phone APK installation failed."
}
Write-Output "Installed SundayRoom Sing Android APK."

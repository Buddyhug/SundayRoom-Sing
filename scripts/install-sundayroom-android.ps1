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

$arguments = @()
if ($Serial) { $arguments += @('-s', $Serial) }
$arguments += @('install', '-r', $ApkPath)
& $adb @arguments
if ($LASTEXITCODE -ne 0) {
  throw "Android phone APK installation failed."
}
Write-Output "Installed SundayRoom Sing Android APK."

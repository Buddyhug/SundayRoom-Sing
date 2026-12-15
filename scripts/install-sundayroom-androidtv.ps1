param(
  [string]$Serial = '1320323000803',
  [string]$ApkPath = ''
)

$ErrorActionPreference = 'Stop'
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
if (-not (Test-Path -LiteralPath $adb)) {
  throw "ADB was not found at $adb. Install Android platform-tools first."
}

if (-not $ApkPath) {
  $ApkPath = Join-Path $PSScriptRoot '..\androidtv\app\build\outputs\apk\debug\app-debug.apk'
}
$ApkPath = (Resolve-Path -LiteralPath $ApkPath).Path

& $adb -s $Serial install -r $ApkPath
if ($LASTEXITCODE -ne 0) {
  throw "APK installation failed for Android TV target $Serial."
}
Write-Output "Installed SundayRoom Sing Android TV APK on $Serial."

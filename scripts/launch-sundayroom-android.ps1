param(
  [string]$Serial = ''
)

$ErrorActionPreference = 'Stop'
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
if (-not (Test-Path -LiteralPath $adb)) {
  throw "ADB was not found at $adb. Install Android platform-tools first."
}

$arguments = @()
if ($Serial) { $arguments += @('-s', $Serial) }
$arguments += @('shell', 'am', 'start', '-n', 'com.buddyhug.sundayroomsing.android/.MainActivity')
& $adb @arguments
if ($LASTEXITCODE -ne 0) {
  throw "Could not launch SundayRoom Sing Android on the target."
}
Write-Output "Launched SundayRoom Sing Android."

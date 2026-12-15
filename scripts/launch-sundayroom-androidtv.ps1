param(
    [string]$Serial = "1320323000803"
)

$adb = Join-Path $env:LOCALAPPDATA "Android\Sdk\platform-tools\adb.exe"
if (-not (Test-Path -LiteralPath $adb)) {
    throw "ADB was not found at $adb"
}

& $adb -s $Serial shell am force-stop "com.sundayroom.app"
if ($LASTEXITCODE -ne 0) {
    throw "Could not stop the legacy SundayRoom package on $Serial"
}

& $adb -s $Serial shell am start -n "com.buddyhug.sundayroomsing.tv/.MainActivity"
if ($LASTEXITCODE -ne 0) {
    throw "Could not launch SundayRoom Sing on $Serial"
}

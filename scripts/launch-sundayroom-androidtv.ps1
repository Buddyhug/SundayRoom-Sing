param(
    [string]$Serial = "",
    [string]$HostUrl = "",
    [string]$RoomCode = "",
    [switch]$AcceptanceMode
)

$adb = Join-Path $env:LOCALAPPDATA "Android\Sdk\platform-tools\adb.exe"
if (-not (Test-Path -LiteralPath $adb)) {
    throw "ADB was not found at $adb"
}

if (-not $Serial) {
    $connectedDevices = @(& $adb devices | Select-Object -Skip 1 | Where-Object { $_ -match '^\S+\s+device\s*$' } | ForEach-Object { ($_ -split '\s+')[0] })
    if ($connectedDevices.Count -eq 0) { throw "No Android TV device is connected. Connect a device or pass -Serial." }
    if ($connectedDevices.Count -gt 1) { throw "Multiple Android devices are connected ($($connectedDevices -join ', ')). Pass -Serial to choose one." }
    $Serial = $connectedDevices[0]
}

& $adb -s $Serial shell am force-stop "com.buddyhug.sundayroomsing.tv"
if ($LASTEXITCODE -ne 0) {
    throw "Could not stop SundayRoom Sing Android TV on $Serial"
}

$extras = @()
if ($HostUrl) { $extras += @('--es', 'hostUrl', $HostUrl) }
if ($RoomCode) { $extras += @('--es', 'roomCode', $RoomCode) }
if ($AcceptanceMode) { $extras += @('--ez', 'acceptanceMode', 'true') }
& $adb -s $Serial shell am start @extras -n "com.buddyhug.sundayroomsing.tv/.MainActivity"
if ($LASTEXITCODE -ne 0) {
    throw "Could not launch SundayRoom Sing on $Serial"
}

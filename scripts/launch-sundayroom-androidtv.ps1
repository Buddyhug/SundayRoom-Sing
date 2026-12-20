param(
    [string]$Serial = "",
    [string]$HostUrl = "",
    [string]$RoomCode = "",
    [switch]$AcceptanceMode,
    [switch]$StartStage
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

$launchArguments = @('-s', $Serial, 'shell', 'am', 'start', '-n', 'com.buddyhug.sundayroomsing.tv/.MainActivity')
if ($HostUrl) { $launchArguments += @('--es', 'hostUrl', $HostUrl) }
if ($RoomCode) { $launchArguments += @('--es', 'roomCode', $RoomCode) }
if ($AcceptanceMode) { $launchArguments += @('--ez', 'acceptanceMode', 'true') }
if ($StartStage) { $launchArguments += @('--ez', 'startStage', 'true') }
& $adb @launchArguments
if ($LASTEXITCODE -ne 0) {
    throw "Could not launch SundayRoom Sing on $Serial"
}

param(
    [switch]$EnableExperimentalFeatures
)

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "========================================================" -ForegroundColor Yellow
Write-Host "  karaoke-mvp v10.0 Gold Edition - PowerShell Launcher" -ForegroundColor Yellow
Write-Host "========================================================" -ForegroundColor Yellow
Write-Host ""

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error "Node.js is not installed or not on PATH. Please install Node.js LTS."
    exit 1
}

$machinePath = [Environment]::GetEnvironmentVariable('Path', 'Machine')
$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if ($machinePath -or $userPath) {
    $env:Path = @($machinePath, $userPath) -join [IO.Path]::PathSeparator
}

if (-not (Test-Path "node_modules")) {
    Write-Host "[SETUP] Installing npm dependencies..." -ForegroundColor Cyan
    npm install
}

$port = if ($env:PORT) { $env:PORT } else { "3000" }
$httpsPort = if ($env:HTTPS_PORT) { $env:HTTPS_PORT } else { "3443" }
if ($EnableExperimentalFeatures) {
    $env:ENABLE_EXPERIMENTAL_FEATURES = "true"
    Write-Host "  Experimental media imports : enabled (host-approved local downloads)" -ForegroundColor Magenta
}

$lanIp = "localhost"
try {
    $ipObj = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object {
            $_.IPAddress -notlike "127.*" -and
            $_.IPAddress -notlike "169.254.*" -and
            $_.PrefixOrigin -ne "WellKnown"
        } |
        Select-Object -First 1
    if ($ipObj) {
        $lanIp = $ipObj.IPAddress
    }
} catch {
    $lanIp = "localhost"
}

Write-Host "  TV Host (This PC, Mic) : http://localhost:${port}/host.html" -ForegroundColor Yellow
Write-Host "  TV Host HTTPS (LAN)    : https://${lanIp}:${httpsPort}/host.html" -ForegroundColor Yellow
Write-Host "  Launch Hub             : http://${lanIp}:${port}/" -ForegroundColor Green
Write-Host "  Guest Remote           : http://${lanIp}:${port}/guest.html" -ForegroundColor Green
Write-Host "  Road Trip              : http://${lanIp}:${port}/roadtrip.html" -ForegroundColor Green
Write-Host "  Recap                  : http://${lanIp}:${port}/recap.html?room=CODE" -ForegroundColor Green
Write-Host ""
Write-Host "Starting karaoke-mvp server... Press Ctrl+C to stop." -ForegroundColor Gray
Write-Host ""

node server.js

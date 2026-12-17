<#
.SYNOPSIS
  Turns this Windows PC into a dedicated LAN server for karaoke-mvp v10.0 Gold Edition.
.DESCRIPTION
  - Verifies Node.js is installed
  - Runs npm install if needed
  - Opens TCP port 3000 (or custom -Port) in Windows Defender Firewall (Private network profile only)
  - Optionally registers a Windows Scheduled Task so the server starts automatically on login
  - Prints LAN IP and PC Hostname URLs for TVs and guest phones
.EXAMPLE
  .\setup-windows-server.ps1
  .\setup-windows-server.ps1 -Port 3000 -AutoStart
  .\setup-windows-server.ps1 -Port 3000 -AutoStart -EnableExperimentalFeatures
  .\setup-windows-server.ps1 -Uninstall
#>

param(
    [int]$Port = 3000,
    [int]$HttpsPort = 3443,
    [switch]$AutoStart,
    [switch]$EnableExperimentalFeatures,
    [switch]$Uninstall
)

$ErrorActionPreference = "Stop"
$RuleName = "karaoke-mvp Server (TCP $Port)"
$HttpsRuleName = "karaoke-mvp Server HTTPS (TCP $HttpsPort)"
$TaskName = "karaoke-mvp-server"
$ProjectDir = Split-Path -Parent $MyInvocation.MyCommand.Path

function Test-IsAdmin {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-IsAdmin)) {
    Write-Host "[INFO] Requesting Administrator permission for Firewall & Scheduled Task setup..." -ForegroundColor Yellow
    $argList = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$($MyInvocation.MyCommand.Path)`"", "-Port", "$Port", "-HttpsPort", "$HttpsPort")
    if ($AutoStart) { $argList += "-AutoStart" }
    if ($EnableExperimentalFeatures) { $argList += "-EnableExperimentalFeatures" }
    if ($Uninstall) { $argList += "-Uninstall" }
    Start-Process powershell.exe -Verb RunAs -ArgumentList $argList
    exit 0
}

Write-Host ""
Write-Host "============================================================" -ForegroundColor Yellow
Write-Host "  karaoke-mvp v10.0 Gold Edition - Windows PC Server Setup" -ForegroundColor Yellow
Write-Host "============================================================" -ForegroundColor Yellow
Write-Host ""

if ($Uninstall) {
    Write-Host "[UNINSTALL] Removing scheduled task and firewall rules..." -ForegroundColor Cyan
    if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
        Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Host "  Removed Scheduled Task: $TaskName" -ForegroundColor Green
    } else {
        Write-Host "  Scheduled Task not found (already removed)." -ForegroundColor Gray
    }

    foreach ($rName in @($RuleName, $HttpsRuleName)) {
        if (Get-NetFirewallRule -DisplayName $rName -ErrorAction SilentlyContinue) {
            Remove-NetFirewallRule -DisplayName $rName
            Write-Host "  Removed Firewall Rule: $rName" -ForegroundColor Green
        }
    }
    Write-Host "`nUninstall complete." -ForegroundColor Green
    Read-Host "Press Enter to close"
    exit 0
}

# 1. Verify Node.js
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    Write-Host "[ERROR] Node.js is not installed on this PC." -ForegroundColor Red
    Write-Host "Install Node.js LTS via winget or https://nodejs.org/:" -ForegroundColor Yellow
    Write-Host "  winget install OpenJS.NodeJS.LTS" -ForegroundColor White
    Read-Host "Press Enter to exit"
    exit 1
}
$nodeExe = $nodeCmd.Source
Write-Host "[1/4] Node.js found: $(& $nodeExe -v) ($nodeExe)" -ForegroundColor Green

# 2. Install npm dependencies
Set-Location $ProjectDir
if (-not (Test-Path (Join-Path $ProjectDir "node_modules"))) {
    Write-Host "[2/4] Installing npm dependencies..." -ForegroundColor Cyan
    npm install
} else {
    Write-Host "[2/4] Dependencies already installed." -ForegroundColor Green
}

# 3. Configure Windows Defender Firewall (Private Wi-Fi / LAN only — HTTP + HTTPS)
Write-Host "[3/4] Configuring Windows Defender Firewall (TCP $Port & $HttpsPort on Private networks)..." -ForegroundColor Cyan
foreach ($pair in @(@{ Name = $RuleName; P = $Port }, @{ Name = $HttpsRuleName; P = $HttpsPort })) {
    if (Get-NetFirewallRule -DisplayName $pair.Name -ErrorAction SilentlyContinue) {
        Remove-NetFirewallRule -DisplayName $pair.Name
    }
    New-NetFirewallRule `
        -DisplayName $pair.Name `
        -Direction Inbound `
        -Action Allow `
        -Protocol TCP `
        -LocalPort $pair.P `
        -Profile Private | Out-Null
    Write-Host "  Firewall rule active: $($pair.Name)" -ForegroundColor Green
}

# 4. Optional Auto-Start on Login via Scheduled Task
if (-not $AutoStart) {
    $ans = Read-Host "`nEnable auto-start so this PC runs karaoke-mvp automatically when you sign in? (Y/N)"
    if ($ans -match "^[Yy]") {
        $AutoStart = $true
    }
}

if ($AutoStart) {
    Write-Host "[4/4] Registering auto-start Scheduled Task ($TaskName)..." -ForegroundColor Cyan
    if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
        Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    }

    $experimentalEnv = if ($EnableExperimentalFeatures) { "set ENABLE_EXPERIMENTAL_FEATURES=true && " } else { "" }
    $action = New-ScheduledTaskAction `
        -Execute "cmd.exe" `
        -Argument "/c set PORT=$Port && set HTTPS_PORT=$HttpsPort && $experimentalEnv`"$nodeExe`" `"$ProjectDir\server.js`"" `
        -WorkingDirectory $ProjectDir

    $trigger = New-ScheduledTaskTrigger -AtLogOn
    $settings = New-ScheduledTaskSettingsSet `
        -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries `
        -RestartCount 3 `
        -RestartInterval (New-TimeSpan -Minutes 1) `
        -ExecutionTimeLimit (New-TimeSpan -Days 365)

    Register-ScheduledTask `
        -TaskName $TaskName `
        -Action $action `
        -Trigger $trigger `
        -Settings $settings `
        -Description "Runs karaoke-mvp v10.0 Gold Edition local LAN karaoke server" | Out-Null

    Start-ScheduledTask -TaskName $TaskName
    Write-Host "  Scheduled Task registered and started!" -ForegroundColor Green
} else {
    Write-Host "[4/4] Skipped auto-start. Run start-karaoke.bat whenever you want to host." -ForegroundColor Gray
}

# Print LAN connection info
$lanIp = "localhost"
$ipObj = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object {
        $_.IPAddress -notlike "127.*" -and
        $_.IPAddress -notlike "169.254.*" -and
        $_.PrefixOrigin -ne "WellKnown"
    } |
    Select-Object -First 1
if ($ipObj) { $lanIp = $ipObj.IPAddress }
$hostName = $env:COMPUTERNAME

Write-Host ""
Write-Host "============================================================" -ForegroundColor Green
Write-Host "  This PC is ready as your Karaoke Server!" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
Write-Host "  TV Stage (This PC, Mic Ready) : http://localhost:${Port}/host.html" -ForegroundColor Yellow
Write-Host "  TV Stage HTTPS (LAN Mic/Cam)  : https://${lanIp}:${HttpsPort}/host.html" -ForegroundColor Yellow
Write-Host "  Guest Remote (Phones)         : http://${lanIp}:${Port}/guest.html" -ForegroundColor Cyan
Write-Host "  Launch Hub (LAN / Hostname)   : http://${lanIp}:${Port}/  or  http://${hostName}:${Port}/" -ForegroundColor White
Write-Host ""
Write-Host "Tip: To undo firewall & auto-start later, run:" -ForegroundColor Gray
Write-Host "  powershell -ExecutionPolicy Bypass -File setup-windows-server.ps1 -Uninstall" -ForegroundColor Gray
Write-Host ""

Read-Host "Press Enter to close"

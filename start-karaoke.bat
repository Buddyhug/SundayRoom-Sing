@echo off
setlocal enabledelayedexpansion

title karaoke-mvp v10.0 Gold Edition

echo.
echo ========================================================
echo   karaoke-mvp v10.0 Gold Edition - LAN Launcher
echo ========================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js was not found on PATH. Please install Node.js LTS.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo [SETUP] Installing dependencies...
    call npm install
    if !errorlevel! neq 0 (
        echo [ERROR] npm install failed.
        pause
        exit /b 1
    )
)

set "LAN_IP=localhost"
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /R /C:"IPv4 Address"') do (
    for /f "tokens=* delims= " %%b in ("%%a") do (
        if "!LAN_IP!"=="localhost" (
            if not "%%b"=="127.0.0.1" set "LAN_IP=%%b"
        )
    )
)

if "%PORT%"=="" set "PORT=3000"
if "%HTTPS_PORT%"=="" set "HTTPS_PORT=3443"
if /I "%~1"=="-EnableExperimentalFeatures" set "ENABLE_EXPERIMENTAL_FEATURES=true"

if /I "%ENABLE_EXPERIMENTAL_FEATURES%"=="true" echo   Experimental media imports : enabled (host-approved local downloads)

echo   TV Host (This PC, Mic) : http://localhost:%PORT%/host.html
echo   TV Host HTTPS (LAN)    : https://%LAN_IP%:%HTTPS_PORT%/host.html
echo   Launch Hub             : http://%LAN_IP%:%PORT%/
echo   Guest Remote           : http://%LAN_IP%:%PORT%/guest.html
echo   Road Trip              : http://%LAN_IP%:%PORT%/roadtrip.html
echo   Recap                  : http://%LAN_IP%:%PORT%/recap.html?room=CODE
echo.
echo Starting karaoke-mvp server... Press Ctrl+C to stop.
echo.

node server.js
endlocal

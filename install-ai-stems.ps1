<#
.SYNOPSIS
  One-click Windows Studio AI Vocals installer for karaoke-mvp v10.0 Gold Edition.
.DESCRIPTION
  Installs FFmpeg (via winget if missing) and sets up an isolated Python virtual environment
  under stem-worker\.venv with Meta's Demucs neural vocal separation model.
  server.js detects stem-worker\.venv automatically — no PATH or config edits required.
#>

$ErrorActionPreference = "Stop"
$ProjectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$WorkerDir = Join-Path $ProjectDir "stem-worker"
$VenvDir = Join-Path $WorkerDir ".venv"

Write-Host ""
Write-Host "==============================================================" -ForegroundColor Yellow
Write-Host "  karaoke-mvp v10.0 - Studio AI Vocals Installer (FFmpeg+Demucs)" -ForegroundColor Yellow
Write-Host "==============================================================" -ForegroundColor Yellow
Write-Host ""

# 1. Check / Install FFmpeg
if (Get-Command ffmpeg -ErrorAction SilentlyContinue) {
    Write-Host "[1/3] FFmpeg already installed." -ForegroundColor Green
} else {
    Write-Host "[1/3] FFmpeg not found. Attempting install via winget..." -ForegroundColor Cyan
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements
        Write-Host "  FFmpeg installed! (You may need to reopen your terminal so PATH updates.)" -ForegroundColor Green
    } else {
        Write-Host "  winget not found. Install FFmpeg manually from https://www.gyan.dev/ffmpeg/builds/" -ForegroundColor Yellow
    }
}

# 2. Check Python 3, while rejecting the Windows Store execution alias.
$pythonCandidates = @()
$pythonCommand = Get-Command python -ErrorAction SilentlyContinue
$pyCommand = Get-Command py -ErrorAction SilentlyContinue
if ($pythonCommand) { $pythonCandidates += $pythonCommand.Source }
if ($pyCommand) { $pythonCandidates += $pyCommand.Source }

$pythonPath = $null
foreach ($candidate in ($pythonCandidates | Select-Object -Unique)) {
    try {
        $versionOutput = (& $candidate --version 2>&1 | Out-String).Trim()
        if ($LASTEXITCODE -eq 0 -and $versionOutput -match '^Python 3(?:\.|$)') {
            $pythonPath = $candidate
            break
        }
    } catch {
        # Keep checking the next launcher candidate.
    }
}

if (-not $pythonPath) {
    Write-Host "[ERROR] A working Python 3 installation was not found." -ForegroundColor Red
    Write-Host "The current 'python.exe' is likely the Microsoft Store alias." -ForegroundColor Yellow
    Write-Host "Install Python 3.11+ with: winget install Python.Python.3.11" -ForegroundColor White
    Write-Host "During setup, enable 'Add python.exe to PATH', then reopen this installer." -ForegroundColor White
    Write-Host "If the alias still wins, disable python.exe/python3.exe under App execution aliases." -ForegroundColor White
    Read-Host "Press Enter to close"
    exit 1
}
Write-Host "[2/3] Python found: $pythonPath" -ForegroundColor Green

# 3. Create isolated venv & install Demucs
Write-Host "[3/3] Creating stem-worker\.venv and installing Demucs (this downloads ~1-2 GB of PyTorch/Demucs once)..." -ForegroundColor Cyan
if (-not (Test-Path $VenvDir)) {
    & $pythonPath -m venv $VenvDir
}

$venvPy = Join-Path $VenvDir "Scripts\python.exe"
$venvPip = Join-Path $VenvDir "Scripts\pip.exe"

& $venvPy -m pip install --upgrade pip
& $venvPip install -r (Join-Path $WorkerDir "requirements.txt")

Write-Host ""
Write-Host "==============================================================" -ForegroundColor Green
Write-Host "  Studio AI Vocal Separation (Demucs) is READY!" -ForegroundColor Green
Write-Host "==============================================================" -ForegroundColor Green
Write-Host "  Restart karaoke-mvp and click 'Separate Stems (AI/DSP)' on any MP3/WAV." -ForegroundColor White
Write-Host "  server.js automatically uses stem-worker\.venv\Scripts\python.exe!" -ForegroundColor Cyan
Write-Host ""
Read-Host "Press Enter to close"

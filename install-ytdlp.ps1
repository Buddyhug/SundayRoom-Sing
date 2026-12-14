<#
.SYNOPSIS
  Installs yt-dlp and FFmpeg on Windows so karaoke-mvp can download & cache
  karaoke videos/tracks directly into songs/ from Host or Guest phones.
#>
$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "==============================================================" -ForegroundColor Yellow
Write-Host "  karaoke-mvp v10.0 - On-Demand Song Downloader Setup (yt-dlp)" -ForegroundColor Yellow
Write-Host "==============================================================" -ForegroundColor Yellow
Write-Host ""

if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] winget was not found. Download yt-dlp manually from:" -ForegroundColor Red
    Write-Host "  https://github.com/yt-dlp/yt-dlp/releases" -ForegroundColor White
    Read-Host "Press Enter to close"
    exit 1
}

Write-Host "[1/2] Installing yt-dlp..." -ForegroundColor Cyan
winget install --id yt-dlp.yt-dlp -e --accept-source-agreements --accept-package-agreements

Write-Host "[2/2] Installing FFmpeg..." -ForegroundColor Cyan
winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements

Write-Host ""
Write-Host "Done! Restart karaoke-mvp (start-karaoke.bat) and you can search/download" -ForegroundColor Green
Write-Host "karaoke songs straight into your local songs/ library from any phone." -ForegroundColor Green
Write-Host ""
Read-Host "Press Enter to close"

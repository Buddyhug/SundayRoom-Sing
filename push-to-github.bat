@echo off
setlocal
title karaoke-mvp - Push to GitHub

echo.
echo ========================================================
echo   karaoke-mvp v10.0 Gold Edition - GitHub Push Helper
echo ========================================================
echo.

where git >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] git is not installed on PATH. Install Git from https://git-scm.com/
    pause
    exit /b 1
)

if not exist ".git" (
    git init -b main
)

git add .
git commit -m "karaoke-mvp v10.0 Gold Edition" 2>nul

where gh >nul 2>nul
if %errorlevel% equ 0 (
    echo [INFO] Creating/pushing private repo Buddyhug/karaoke-mvp via GitHub CLI...
    gh repo create Buddyhug/karaoke-mvp --private --source=. --remote=origin --push
) else (
    echo [INFO] GitHub CLI (gh) not found. Create an empty repo on GitHub, then run:
    echo   git remote add origin https://github.com/Buddyhug/karaoke-mvp.git
    echo   git push -u origin main
)

echo.
pause
endlocal

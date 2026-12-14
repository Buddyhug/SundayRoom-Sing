@echo off
title karaoke-mvp v10.0 - Windows PC Server Setup
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-windows-server.ps1" %*

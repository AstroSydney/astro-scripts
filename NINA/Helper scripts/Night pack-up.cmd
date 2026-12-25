@echo off
rem Night pack-up 1.0.0 by AstroSydney, https://astrosydney.com.au (MIT License)
title Night pack-up
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0program\NightPackUp.ps1" %*
set result=%errorlevel%
if "%~1"=="" pause
exit /b %result%

@echo off
rem Hours tracker 1.0.0 by AstroSydney, https://astrosydney.com.au (MIT License)
title Hours tracker
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0program\HoursTracker.ps1" %*
set result=%errorlevel%
if "%~1"=="" pause
exit /b %result%

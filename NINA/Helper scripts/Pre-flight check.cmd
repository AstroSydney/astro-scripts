@echo off
rem Pre-flight check 1.0.0 by AstroSydney, https://astrosydney.com.au (MIT License)
title Pre-flight check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0program\PreFlightCheck.ps1" %*
set result=%errorlevel%
if "%~1"=="" pause
exit /b %result%

@echo off
rem Morning report 1.0.0 by AstroSydney, https://astrosydney.com.au (MIT License)
title Morning report
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0program\MorningReport.ps1" %*
set result=%errorlevel%
if "%~1"=="" pause
exit /b %result%

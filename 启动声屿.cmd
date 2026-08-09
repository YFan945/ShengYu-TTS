@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto no_node
node "%~dp0scripts\launcher.mjs"
if errorlevel 1 pause
exit /b %errorlevel%

:no_node
echo Node.js 20 or newer is required.
pause
exit /b 1

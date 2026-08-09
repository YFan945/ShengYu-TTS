@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto no_node
node "%~dp0scripts\stop-launcher.mjs"
if errorlevel 1 pause
exit /b %errorlevel%

:no_node
echo Node.js is required to read the launcher record.
pause
exit /b 1

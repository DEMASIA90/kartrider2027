@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Node.js 20 or newer is required. Install it from https://nodejs.org/en/download
 echo ^(AI race only: open public\index.html through any static web server, see README^)
 pause
 exit /b 1
)
set PORT=8787
echo Open http://localhost:8787 in Chrome or Edge.
echo Keep this window open while playing. Press Ctrl+C to stop.
start "" /min cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8787"
node server.mjs
pause

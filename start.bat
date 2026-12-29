@echo off
rem Optional Windows launcher - equivalent to "npm start".
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js was not found. Install Node.js 22.5+ from https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing dependencies...
  call npm install --no-audit --no-fund || (pause & exit /b 1)
)

if "%PORT%"=="" set "PORT=3000"
if not defined NO_BROWSER start "" "http://localhost:%PORT%"
node --no-warnings server.js
pause

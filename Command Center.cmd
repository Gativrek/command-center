@echo off
rem Double-click launcher. Starts the server and opens the dashboard.
rem Close this window to stop the server.

cd /d "%~dp0"
title Command Center

rem Give the server a moment to bind before the browser asks for the page.
start "" /b cmd /c "timeout /t 1 /nobreak >nul & start """" http://localhost:3000"

node server.js

rem If node exits immediately, the window would vanish before you could read why.
if errorlevel 1 (
  echo.
  echo Server stopped with an error. Is port 3000 already in use?
  pause
)

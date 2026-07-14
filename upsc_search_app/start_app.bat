@echo off
title UPSC Search App Launcher

echo =========================================
echo Starting UPSC Search App...
echo =========================================

echo.
echo [1/2] Starting Backend API...
start "UPSC Backend API" cmd /k "cd /d "%~dp0" && py api.py"

echo [2/2] Starting Frontend...
start "UPSC Frontend" cmd /k "cd /d "%~dp0frontend" && npm run dev"

echo.
echo Both servers have been launched in separate windows!
echo You can close this launcher window now.
echo.
pause

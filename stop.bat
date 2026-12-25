@echo off
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":5000" ^| findstr "LISTENING"') do (
  taskkill /f /pid %%a >nul 2>&1
)
echo 8image server stopped.
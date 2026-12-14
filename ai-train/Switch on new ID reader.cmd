@echo off
setlocal
chcp 65001 >nul
set "PYTHONUTF8=1"
title Switch on the new ID reader
set "D=%LOCALAPPDATA%\Programs\Ledger Desk Server\ai-train"
echo.
echo   Switching AI Check-in to the trained ID reader...
if exist "%D%\.venv\Scripts\python.exe" (
  "%D%\.venv\Scripts\python.exe" "%D%\use_newest.py" id %1
) else (
  py -3.11 "%D%\use_newest.py" id %1
)
echo.
pause

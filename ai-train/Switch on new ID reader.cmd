@echo off
setlocal
chcp 65001 >nul
set "PYTHONUTF8=1"
title Switch on the new ID reader
set "D=%LOCALAPPDATA%\Programs\Ledger Desk Server\ai-train"
set "PY=%D%\.venv\Scripts\python.exe"
if not exist "%PY%" set "PY=py -3.11"
echo.
echo   Switching AI Check-in to the trained ID reader...
%PY% "%D%\use_newest.py" id %1
echo.
pause

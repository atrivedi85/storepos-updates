@echo off
setlocal
chcp 65001 >nul
set "PYTHONUTF8=1"
title Compare AI models
set "D=%LOCALAPPDATA%\Programs\Ledger Desk Server\ai-train"
echo.
echo   Comparing other AI models with the ones in use. Nothing is switched. Leave this window open.
echo.
if exist "%D%\.venv\Scripts\python.exe" (
  "%D%\.venv\Scripts\python.exe" "%D%\compare_models.py" %*
) else (
  py -3.11 "%D%\compare_models.py" %*
)
echo.
pause

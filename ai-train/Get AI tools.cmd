@echo off
setlocal enableextensions
chcp 65001 >nul
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"
title Get the AI packing tools
set "D=%LOCALAPPDATA%\Programs\Ledger Desk Server\ai-train"
echo.
echo   Get the AI packing tools
echo   ------------------------
echo   Downloads the free "llama.cpp" tools (about 100 MB, once). "Train AI.cmd" needs them to pack the newly trained AI for Ollama.
echo   Needs the internet. Nothing else on this PC is changed.
echo.
if not exist "%D%\.venv\Scripts\python.exe" (
  echo   The training tools are not installed yet. Double-click "Train AI.cmd" once first, then come back here.
  goto :end
)
"%D%\.venv\Scripts\python.exe" "%D%\get_llamacpp.py" >> "%D%\setup.log" 2>&1
set "RC=%errorlevel%"
powershell -NoProfile -Command "Get-Content -Tail 14 -LiteralPath '%D%\setup.log'"
echo.
if "%RC%"=="0" ( echo   Done. You can start "Train AI.cmd" now. ) else ( echo   It did not finish. The last lines of "%D%\setup.log" say why. )

:end
echo.
pause
endlocal

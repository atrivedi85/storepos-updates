@echo off
setlocal enableextensions
chcp 65001 >nul
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"
title Get the speech AI
set "D=%LOCALAPPDATA%\Programs\Ledger Desk Server\ai-train"
echo.
echo   Get the speech AI
echo   -----------------
echo   Lets your AI PC turn voice into text (voice notes, the microphone button, call recordings).
echo   Downloads about 1.6 GB once. Needs the internet. Your trained AI and Ollama are not changed.
echo   The audio is never kept: it is turned into text and thrown away.
echo.
if not exist "%D%\.venv\Scripts\python.exe" (
  echo   The training tools are not installed yet. Double-click "Train AI.cmd" once first, then come back here.
  goto :end
)
if /i not "%~dp0"=="%D%\" (
  robocopy "%~dp0." "%D%" get_speech.py /NFL /NDL /NJH /NJS /NP >nul
)
"%D%\.venv\Scripts\python.exe" "%D%\get_speech.py" >> "%D%\setup.log" 2>&1
set "RC=%errorlevel%"
powershell -NoProfile -Command "Get-Content -Tail 14 -LiteralPath '%D%\setup.log'"
echo.
if "%RC%"=="0" ( echo   Done. Speech is ready. If the website does not offer it yet, wait two minutes. ) else ( echo   It did not finish. The last lines above say why. )

:end
echo.
pause
endlocal

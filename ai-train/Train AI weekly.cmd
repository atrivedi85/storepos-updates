@echo off
setlocal enableextensions
chcp 65001 >nul
title Train my AI every week
set "D=%LOCALAPPDATA%\Programs\Ledger Desk Server\ai-train"
echo.
echo   Train my AI every week
echo   ----------------------
echo   1 = turn ON: every Sunday at 3:00 AM this PC trains its AI by itself.
echo   2 = turn OFF.
echo.
choice /c 12 /n /m "  Press 1 or 2: "
if errorlevel 2 goto off

if /i not "%~dp0"=="%D%\" (
  if not exist "%D%" mkdir "%D%"
  robocopy "%~dp0." "%D%" /E /XD .venv data out __pycache__ /XF train.log /NFL /NDL /NJH /NJS /NP >nul
)
schtasks /Create /TN "Trivedi AI weekly training" /TR "\"%D%\Train AI.cmd\" /auto" /SC WEEKLY /D SUN /ST 03:00 /RL LIMITED /F
if errorlevel 1 ( echo. & echo   Could not turn it on. Try again with a right-click and "Run as administrator". & goto :end )
echo.
echo   Done. Every Sunday at 3:00 AM it will train, if this PC is on, you are signed in to Windows and it is not asleep.
echo   Tip: Windows Settings ^> System ^> Power: set "Sleep" to Never for the night.
echo   Run "Train AI.cmd" yourself first (the first run installs things).
goto :end

:off
schtasks /Delete /TN "Trivedi AI weekly training" /F >nul 2>nul
echo.
echo   Weekly training is OFF.

:end
echo.
pause
endlocal

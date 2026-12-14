@echo off
setlocal enableextensions
chcp 65001 >nul
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"
title Train my AI
set "D=%LOCALAPPDATA%\Programs\Ledger Desk Server\ai-train"
set "AUTO="
if /i "%~1"=="/auto" set "AUTO=1"
set "ONLY="
if /i "%~1"=="/hotel" set "ONLY=--skills hotel --fresh hotel"
echo.
echo   Train my AI
echo   -----------
echo   Your AI PC teaches itself to be better at bookkeeping, "Ask Hotel Desk" and reading IDs.
echo   It uses only your own books (kept on this PC), anonymous made-up examples and made-up ID pictures. No guest data.
echo   It can take several hours. While it runs, the website's AI answers "busy". It only switches to a new model if the exam proves it is better.
echo.

rem --- 1. make sure the program files are in the right folder (this file may have been double-clicked from somewhere else)
if /i not "%~dp0"=="%D%\" (
  if not exist "%D%" mkdir "%D%"
  robocopy "%~dp0." "%D%" /E /XD .venv data out __pycache__ /XF train.log /NFL /NDL /NJH /NJS /NP >nul
  if errorlevel 8 ( echo   Could not copy the files to "%D%". & goto :end )
)

rem --- 2. Python (the official launcher "py")
set "PYV="
py -3.11 --version >nul 2>nul && set "PYV=-3.11"
if not defined PYV ( py -3.12 --version >nul 2>nul && set "PYV=-3.12" )
if not exist "%D%\.venv\Scripts\python.exe" if not defined PYV (
  echo   Python is not installed on this PC.
  echo   Please install "Python 3.11" from python.org/downloads ^(Windows installer 64-bit^).
  echo   On the first screen tick "Use admin privileges" and "Add python.exe to PATH" and keep the "py launcher" ticked. Then double-click this file again.
  goto :end
)
if not exist "%D%\.venv\Scripts\python.exe" (
  echo   Making a private Python folder ^(first time only^)...
  py %PYV% -m venv "%D%\.venv"
  if errorlevel 1 ( echo   Could not make the private Python folder. & goto :end )
)
set "PY=%D%\.venv\Scripts\python.exe"

rem --- 3. the training tools (first time, or when the graphics-card version of PyTorch is missing)
"%PY%" -c "import torch,unsloth,sys;sys.exit(0 if torch.cuda.is_available() else 1)" >nul 2>nul
if errorlevel 1 (
  echo   Installing the training tools ^(first time only, several minutes, needs the internet^)...
  "%PY%" "%D%\install_deps.py"
  if errorlevel 1 ( echo. & echo   The installation did not finish. Read the message above, fix it, and double-click this file again. & goto :end )
)

rem --- 4. fetch, make practice material, train, exam, report
if defined AUTO ( "%PY%" "%D%\run_all.py" --auto ) else ( "%PY%" "%D%\run_all.py" %ONLY% )
set "RC=%errorlevel%"
echo.
if "%RC%"=="0" ( echo   Finished. The report above says what changed. It is also saved in "%D%\out\report.txt". ) else ( echo   It did not finish. Details are in "%D%\train.log". )

:end
echo.
if not defined AUTO pause
endlocal

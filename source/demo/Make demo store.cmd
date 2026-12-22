@echo off
setlocal
title Make demo store
echo.
echo  This makes a MADE-UP store called "Sample Corner Shop" for showing and testing.
echo  It is kept apart from any real store. If this computer already has a store, it stops.
echo.
set "EXE=%LOCALAPPDATA%\Programs\store-pos\Store POS.exe"
if not exist "%EXE%" set "EXE=%LOCALAPPDATA%\Programs\Store POS\Store POS.exe"
if not exist "%EXE%" set "EXE=%ProgramFiles%\Store POS\Store POS.exe"
if not exist "%EXE%" goto noapp
if not exist "%~dp0make-demo-store.js" goto nofile
pause
set "ELECTRON_RUN_AS_NODE=1"
set "OUT=%TEMP%\storepos-demo-message.txt"
"%EXE%" "%~dp0make-demo-store.js" > "%OUT%" 2>&1
echo.
type "%OUT%"
del "%OUT%" >nul 2>&1
goto end
:noapp
echo  Store POS is not installed for this Windows user.
echo  Install it first from trivedipos.com/download, then double-click this again.
goto end
:nofile
echo  The file make-demo-store.js is missing. Keep it in the same folder as this one.
echo  If you opened this from inside a zip file, unzip it first.
:end
echo.
pause

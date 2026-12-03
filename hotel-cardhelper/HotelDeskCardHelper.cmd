@echo off
rem Starts the Hotel Desk Card Helper from the program files (needs Node.js 18 or newer: https://nodejs.org).
rem Easier: download HotelDeskCardHelper.exe from Hotel Desk (Setup, Card Terminal) and double-click it. No Node.js needed.
title Hotel Desk Card Helper
cd /d "%~dp0"
node helper.js
echo.
echo The Card Helper stopped. Press any key to close this window.
pause >nul

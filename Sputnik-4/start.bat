@echo off
title PurGeoCom Launcher
rem pushd (в отличие от cd /d) корректно работает с UNC-путями \\сервер\папка —
rem автоматически подключает временную букву диска и делает её текущей папкой.
pushd "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js is not installed!
    echo Download from: https://nodejs.org
    pause
    exit /b 1
)

echo Checking dependencies...
call npm install
if errorlevel 1 (
    echo.
    echo [ERROR] npm install failed!
    pause
    exit /b 1
)
echo.

:MENU
cls
echo.
echo  ==========================================
echo    PurGeoCom  -  Server Management
echo  ==========================================
echo.

set "SV=STOPPED"
for /f "tokens=*" %%i in ('netstat -an 2^>nul ^| findstr "0.0.0.0:3000"') do set "SV=RUNNING"
if "%SV%"=="RUNNING" (
    echo    Server:  [ RUNNING ]  http://localhost:3000
) else (
    echo    Server:  [ STOPPED ]
)

echo.
echo    ----------------------------------------
echo    1.  Start server
echo    2.  Open in browser
echo    3.  Reinstall dependencies
echo    4.  Exit
echo    5.  Admin password status
echo    6.  Reset admin password
echo    7.  Self-test
echo    ----------------------------------------
echo.
set choice=
set /p choice=   Action (1-7):

if "%choice%"=="1" goto START
if "%choice%"=="2" goto BROWSER
if "%choice%"=="3" goto INSTALL
if "%choice%"=="4" goto QUIT
if "%choice%"=="5" goto SHOWPASS
if "%choice%"=="6" goto RESETPASS
if "%choice%"=="7" goto SELFTEST
goto MENU

:SHOWPASS
node admin-pass.js
pause
goto MENU

:RESETPASS
node admin-pass.js reset
pause
goto MENU

:START
set "SV2=STOPPED"
for /f "tokens=*" %%i in ('netstat -an 2^>nul ^| findstr "0.0.0.0:3000"') do set "SV2=RUNNING"
if "%SV2%"=="RUNNING" (
    echo.
    echo    Server is already running!
    timeout /t 2 /nobreak >nul
    goto MENU
)
echo.
echo    Starting server...
rem Без /d: новое окно наследует текущую папку (подключённый pushd-диск),
rem поэтому запуск работает и с сетевого UNC-пути.
rem server-loop.bat сам перезапускает node при падении (сбой сети и т.п.).
start "PurGeoCom Server" cmd /k server-loop.bat
timeout /t 2 /nobreak >nul
start "" http://localhost:3000
goto MENU

:SELFTEST
echo.
echo    Running self-tests on a temporary database (survey.db is not touched)...
echo.
call node tests\run.js
echo.
pause
goto MENU

:BROWSER
start "" http://localhost:3000
goto MENU

:INSTALL
echo.
echo    Reinstalling dependencies...
if exist node_modules rmdir /s /q node_modules
call npm install
echo.
echo    Done!
pause
goto MENU

:QUIT
popd
exit /b 0

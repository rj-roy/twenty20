@echo off
rem Launch 20-20-20 on Windows: start the local server, then open the app.
setlocal
cd /d "%~dp0"

set PORT=8080
where py >nul 2>nul
if %errorlevel%==0 (set PY=py) else (set PY=python)

rem Open the browser a moment after the server starts.
start "" cmd /c "timeout /t 2 >nul & start http://localhost:%PORT%/"

%PY% serve.py --port %PORT%

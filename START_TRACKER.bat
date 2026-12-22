@echo off
cd /d "%~dp0"
where py >nul 2>&1
if errorlevel 1 (
  echo Python 3.10 or newer is required. Install it from python.org first.
  pause
  exit /b 1
)
if not exist ".venv\Scripts\python.exe" (
  py -3 -m venv .venv
  if errorlevel 1 goto failed
)
".venv\Scripts\python.exe" -c "import fastapi, uvicorn" >nul 2>&1
if errorlevel 1 (
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt
  if errorlevel 1 goto failed
)
".venv\Scripts\python.exe" -c "import server,sys; sys.exit(0 if server.configured() else 1)" >nul 2>&1
if errorlevel 1 (
  ".venv\Scripts\python.exe" server.py init-code
  if errorlevel 1 goto failed
  echo.
  echo Save your access code privately before proceeding.
  pause
)
echo.
echo Open http://127.0.0.1:8765 in your browser after the server starts.
".venv\Scripts\python.exe" server.py serve
pause
exit /b
:failed
echo Setup did not complete. Review the message above.
pause
exit /b 1

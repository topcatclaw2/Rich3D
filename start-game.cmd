@echo off
cd /d "%~dp0"
echo City Tycoon 3D - starting local network server on port 5173
if not exist "node_modules\vite\bin\vite.js" (
  echo Installing project dependencies...
  call npm.cmd ci --cache "%TEMP%\city-tycoon-npm-cache" --no-audit --no-fund
  if errorlevel 1 goto :dependency_failed
  if not exist "node_modules\vite\bin\vite.js" goto :dependency_failed
)
call npm.cmd run lan
pause
exit /b %errorlevel%

:dependency_failed
echo Dependency installation failed. Please check your npm cache permissions and network settings.
pause
exit /b 1

@echo off
setlocal
cd /d "%~dp0"

if not exist "dist\index.html" (
  call npm run build
)

start "" "%~dp0node_modules\electron\dist\electron.exe" .
exit /b 0

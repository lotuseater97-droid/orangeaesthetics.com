@echo off
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js 22.13 or later is required. See SETUP.md.
  pause
  exit /b 1
)
node "%~dp0setup-local.mjs"
set "OA_SETUP_EXIT=%errorlevel%"
pause
exit /b %OA_SETUP_EXIT%

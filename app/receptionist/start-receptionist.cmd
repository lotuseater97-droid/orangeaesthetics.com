@echo off
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js 22.13 or later is required. See SETUP.md.
  exit /b 1
)
node "%~dp0launch.mjs" %*
exit /b %errorlevel%

@echo off
setlocal
cd /d "%~dp0"
if /i "%~1"=="--check" (
 node launch.mjs --check
 exit /b %errorlevel%
)
if not exist ".venv\Scripts\python.exe" (
 echo Run Setup.cmd first.
 if /i not "%~1"=="--smoke" pause
 exit /b 1
)
set "OA_LAB_PYTHON=%~dp0.venv\Scripts\python.exe"
node launch.mjs %*
set "rc=%errorlevel%"
if not "%rc%"=="0" if /i not "%~1"=="--smoke" pause
exit /b %rc%

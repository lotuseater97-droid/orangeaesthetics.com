@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 22 or later from nodejs.org, then rerun Setup.cmd.& goto :fail)
node launch.mjs --check || goto :fail
if not exist ".venv\Scripts\python.exe" (
 py -3.11 -m venv .venv
 if errorlevel 1 (
  echo Install Python 3.11 from python.org with the Windows py launcher, then rerun Setup.cmd.
  goto :fail
 )
)
".venv\Scripts\python.exe" -c "import sys; assert sys.version_info[:2]==(3,11)" || goto :fail
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check "numpy==2.2.6" "onnxruntime==1.21.0" || goto :fail
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check --index-url https://download.pytorch.org/whl/cpu "torch==2.5.1+cpu" || goto :fail
echo Setup complete. Double-click Run.cmd.
if /i not "%~1"=="--ci" pause
exit /b 0
:fail
echo Setup did not complete. No clinic systems were contacted.
if /i not "%~1"=="--ci" pause
exit /b 1

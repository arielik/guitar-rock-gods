@echo off
rem Starts Guitar Rock Gods and opens the browser. Close it with Ctrl+C.
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe call setup.bat || exit /b 1
.venv\Scripts\python.exe run.py %*

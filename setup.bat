@echo off
rem Installs what the lessons need. Safe to run again.
cd /d "%~dp0"
set "UV=uv"
where uv >nul 2>nul && goto found
set "UV=%USERPROFILE%\.local\bin\uv.exe"
if exist "%UV%" goto found
echo Instalando uv, que trae Python... / Installing uv, which brings Python...
powershell -ExecutionPolicy ByPass -NoProfile -Command "irm https://astral.sh/uv/install.ps1 | iex"
if exist "%UV%" goto found
echo No pude instalar uv. Fijate si hay internet. / Could not install uv. Check the internet.
exit /b 1
:found
"%UV%" sync --frozen --no-dev
if errorlevel 1 (
  echo Algo fallo al instalar. / Something failed while installing.
  exit /b 1
)
echo Listo. Para jugar: start.bat / Done. To play: start.bat

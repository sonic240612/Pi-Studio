@echo off
rem Pi Studio quick test launcher - builds then starts the app with a working model preset.
cd /d "%~dp0"
call npm run build
if errorlevel 1 (
  echo [pi-studio] build failed
  exit /b 1
)
cd apps\desktop
set PI_GUI_MODEL=amperite-tailscale/Qwen4-35B-A3B-Heretic-v3
call npx electron .
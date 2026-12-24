@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo.
echo  正在安装依赖（需要联网，约几分钟）...
echo.
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo.
  echo  安装失败，请检查网络后重试。
  pause
  exit /b 1
)
echo.
echo  安装完成，现在可以双击 start.cmd 启动了。
pause

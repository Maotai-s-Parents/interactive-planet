@echo off
setlocal
chcp 65001 >nul
set "planetFile=%~dp0星球预览.html"
if not exist "%planetFile%" (
  echo 请把本启动器和「星球预览.html」放在同一文件夹。
  pause
  exit /b 1
)
for %%B in (
  "%ProgramFiles%\Google\Chrome\Application\chrome.exe"
  "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
  "%LocalAppData%\Google\Chrome\Application\chrome.exe"
  "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
  "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
  "%LocalAppData%\Microsoft\Edge\Application\msedge.exe"
) do if exist "%%~B" (
  start "" "%%~B" --force-high-performance-gpu "%planetFile%"
  exit /b
)
echo 未找到标准安装位置的 Chrome 或 Edge。请参照同目录的「独显启动说明.md」，用自己的浏览器打开预览。
pause
exit /b 1

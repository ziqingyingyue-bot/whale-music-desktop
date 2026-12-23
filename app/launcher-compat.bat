@echo off
chcp 936 >nul
rem 兼容启动：某些机器上 Chromium 沙箱会崩溃（0x80000003），加 --no-sandbox 可绕过
start "" "%~dp0WhaleMusic.exe" --no-sandbox %*
/* 打包「轻量版」：不依赖 Electron，用自带的 node.exe 起本地服务 + Edge 应用窗口 */
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const NODE_EXE = 'C:\\Users\\user\\AppData\\Local\\Programs\\nodejs\\node-v26.13.0-win-x64\\node.exe';
const DIST = path.join(ROOT, '..', 'dist-lite');
const OUT = path.join(DIST, '鲸鱼音乐-轻量版');
const APP = path.join(OUT, 'app');

const SKIP = new Set(['.npm-cache', 'node_modules', 'data', 'mintest', 'tools', 'runtime', 'runtime45', 'shots', 'launcher', 'dist', 'dist-lite', 'electron-v31.7.7-win32-x64.zip', 'main.js', 'preload.js', 'package.json', 'build-dist.js', 'build-lite.js', 'getelectron.js', 'electron-version.txt', '.build-sealed', 'build', 'protect', 'build-lite-sealed.js', 'build-sea.js', 'package-lock.json']);

function copyDir(src, dst, filter) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    if (filter && !filter(name)) continue;
    const s = path.join(src, name);
    const d = path.join(dst, name);
    const st = fs.statSync(s);
    if (st.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

console.log('1/4 复制 node.exe');
fs.copyFileSync(NODE_EXE, path.join(OUT, 'node.exe'));

console.log('2/4 复制应用代码');
copyDir(ROOT, APP, (n) => !SKIP.has(n) && !/^electron-.*\.zip$/.test(n) && !n.endsWith('.log'));

console.log('3/4 写启动器');

const vbs = `Option Explicit
' 鲸鱼音乐 · 轻量版启动器
' 做的事情：后台起本地服务 → 用 Edge/Chrome 的应用窗口打开界面
Dim fso, sh, base, portFile, nodeExe, port, i, found

Set fso = CreateObject("Scripting.FileSystemObject")
Set sh  = CreateObject("WScript.Shell")

base = fso.GetParentFolderName(WScript.ScriptFullName)
portFile = base & "\\port.txt"
nodeExe = base & "\\node.exe"

' 已经在跑就直接开窗口
port = ReadPort(portFile)
If port <> "" Then
  If IsAlive(port) Then
    OpenWindow port
    WScript.Quit 0
  End If
End If

If Not fso.FileExists(nodeExe) Then
  MsgBox "缺少 node.exe。" & vbCrLf & vbCrLf & "请重新解压整个文件夹，不要只复制其中几个文件。", 16, "鲸鱼音乐"
  WScript.Quit 1
End If

On Error Resume Next
Err.Clear
sh.CurrentDirectory = base
sh.Run """" & nodeExe & """ """ & base & "\\app\\server.js"" --port=17800 --portfile=""" & portFile & """ --idle-exit=3600", 0, False
If Err.Number <> 0 Then
  MsgBox "无法启动本地服务：" & Err.Description, 16, "鲸鱼音乐"
  WScript.Quit 1
End If
Err.Clear
On Error GoTo 0

' 等服务就绪（最多 30 秒）
For i = 1 To 150
  WScript.Sleep 200
  port = ReadPort(portFile)
  If port <> "" Then
    If IsAlive(port) Then Exit For
  End If
Next

If port = "" Then port = "17800"
If Not IsAlive(port) Then
  MsgBox "本地服务没能起来。" & vbCrLf & vbCrLf & "请双击同目录的「诊断.bat」，把窗口内容发给我。", 16, "鲸鱼音乐"
  WScript.Quit 1
End If

OpenWindow port
WScript.Quit 0

Function ReadPort(p)
  Dim f, s
  ReadPort = ""
  On Error Resume Next
  If Not fso.FileExists(p) Then Exit Function
  Set f = fso.OpenTextFile(p, 1)
  s = f.ReadAll
  f.Close
  s = Replace(s, vbCr, "")
  s = Replace(s, vbLf, "")
  s = Trim(s)
  If IsNumeric(s) Then ReadPort = s
  Err.Clear
End Function

Function IsAlive(p)
  Dim http
  IsAlive = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.XMLHTTP")
  http.Open "GET", "http://127.0.0.1:" & p & "/api/health", False
  http.Send
  If Err.Number = 0 Then
    If http.Status = 200 Then IsAlive = True
  End If
  Err.Clear
End Function

Function ProfileDir()
  Dim root, sub1
  root = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%")
  sub1 = root & "\\whale-music-desktop"
  On Error Resume Next
  If Not fso.FolderExists(sub1) Then fso.CreateFolder sub1
  ProfileDir = sub1 & "\\browser"
  If Not fso.FolderExists(ProfileDir) Then fso.CreateFolder ProfileDir
  Err.Clear
End Function

Sub OpenWindow(p)
  Dim url, cand, c
  url = "http://127.0.0.1:" & p & "/"
  found = ""
  cand = Array( _
    sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\\Microsoft\\Edge\\Application\\msedge.exe", _
    sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\\Microsoft\\Edge\\Application\\msedge.exe", _
    sh.ExpandEnvironmentStrings("%LocalAppData%") & "\\Microsoft\\Edge\\Application\\msedge.exe", _
    sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\\Google\\Chrome\\Application\\chrome.exe", _
    sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\\Google\\Chrome\\Application\\chrome.exe")
  For Each c In cand
    If fso.FileExists(c) Then
      found = c
      Exit For
    End If
  Next
  If found <> "" Then
    sh.Run """" & found & """ --app=" & url & " --start-maximized --user-data-dir=""" & ProfileDir() & """ --no-first-run --no-default-browser-check --disable-features=msEdgeSidebarV2,msEdgeSidebar,msEdgeWorkspaces,msEdgeDiscover,msEdgeCollections,msEdgeShoppingAssistant --disable-sync --no-service-autorun", 1, False
  Else
    sh.Run url, 1, False
  End If
End Sub
`;
fs.writeFileSync(path.join(OUT, '启动鲸鱼音乐.vbs'), '\ufeff' + vbs.replace(/\n/g, '\r\n'), 'utf16le');

const diag = `@echo off
chcp 65001 >nul
title 鲸鱼音乐 · 诊断
cd /d "%~dp0"
echo ================ 鲸鱼音乐 轻量版诊断 ================
echo.
echo [1] 目录
echo     %CD%
echo.
echo [2] 必需文件
if exist "node.exe" (echo     node.exe         OK) else (echo     node.exe         缺失!)
if exist "app\\server.js" (echo     app\\server.js     OK) else (echo     app\\server.js     缺失!)
if exist "app\\renderer\\index.html" (echo     app\\renderer      OK) else (echo     app\\renderer      缺失!)
echo.
echo [3] node 版本
node.exe -v
echo.
echo [4] 浏览器
if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" echo     Edge (x86)  OK
if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" echo     Edge (x64)  OK
echo.
echo [5] 启动服务（前台运行，看看有没有报错；按 Ctrl+C 结束）
echo --------------------------------------------------
node.exe "app\\server.js" --port=17800
echo --------------------------------------------------
echo 服务已退出，错误码 %ERRORLEVEL%
pause
`;
fs.writeFileSync(path.join(OUT, '诊断.bat'), '\ufeff' + diag.replace(/\n/g, '\r\n'), 'utf8');

const bat = `@echo off
chcp 65001 >nul
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\\鲸鱼音乐.lnk');" ^
  "$s.TargetPath='%~dp0启动鲸鱼音乐.vbs';" ^
  "$s.WorkingDirectory='%~dp0';" ^
  "$s.IconLocation='%~dp0app\\assets\\icon.ico';" ^
  "$s.Description='鲸鱼音乐 · 轻量版';" ^
  "$s.Save();"
echo 已在桌面创建「鲸鱼音乐」快捷方式。
pause
`;
fs.writeFileSync(path.join(OUT, '创建桌面快捷方式.bat'), '\ufeff' + bat.replace(/\n/g, '\r\n'), 'utf8');

const readme = `鲸鱼音乐 · 轻量版 2.1.0
=====================================

这一版不使用 Electron：自带 node.exe 跑本地服务，
再用系统里的 Edge（或 Chrome）以「应用窗口」方式打开界面，
外观与完整版一致，只是窗口标题栏由浏览器提供。

【怎么用】
  双击「启动鲸鱼音乐.vbs」。
  想放到桌面：双击「创建桌面快捷方式.bat」。

【打不开怎么办】
  双击「诊断.bat」，它会检查文件是否齐全、node 能否运行、
  并前台启动服务把报错打印出来。把窗口内容发出来即可定位。

【会员】
  首次运行有 14 天完整体验期；到期后无损音质、影院包围、7.1.4 空间音效需要激活码。
  在「我的 → 会员」里粘贴激活码即可，普通播放/收藏/歌单永久免费。
  会员还能邀请好友：生成邀请码给朋友，他用完给你回执，凭回执可再领一个月。

【注意】
  · 需要系统里有 Microsoft Edge（Windows 10/11 自带）。
  · 服务在后台运行，闲置 1 小时后自动退出；再次双击会复用已有服务。
`;
fs.writeFileSync(path.join(OUT, '使用说明.txt'), readme, 'utf8');

const size = (p) => {
  let t = 0;
  for (const n of fs.readdirSync(p)) {
    const s = path.join(p, n);
    const st = fs.statSync(s);
    t += st.isDirectory() ? size(s) : st.size;
  }
  return t;
};
console.log('完成 →', OUT, (size(OUT) / 1048576).toFixed(1) + 'MB');









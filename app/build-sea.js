'use strict';
/**
 * SEA 单文件构建
 *
 * 把整个 app 打成一个 exe：源码不再以 .js 文件落地，而是以
 * blob 形式嵌在 exe 的资源表里（sea-prep.blob），由 node 的 SEA
 * 机制在启动时加载。
 *
 * 流程：
 *   1. 组装 build/sea-app —— app 目录，核心文件先混淆
 *   2. 生成 sea-config.json，声明 main 与要内嵌的资源
 *   3. node --experimental-sea-config 产出 sea-prep.blob
 *   4. 复制 node.exe → 后处理好的产物，用 postject 写入 blob
 *
 * 用法：
 *   node build-sea.js              # 混淆 + SEA
 *   node build-sea.js --no-obfuscate   # 只做 SEA，源码不混淆
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = __dirname;
const BUILD = path.join(ROOT, 'build');
const SEA_APP = path.join(BUILD, 'sea-app');
const DIST_SEA = path.join(ROOT, '..', 'dist-sea');
const OUT_DIR = path.join(DIST_SEA, '鲸鱼音乐-单文件版');

const NODE_EXE = process.execPath;
const SKIP = new Set([
  '.npm-cache', 'node_modules', 'data', 'mintest', 'tools', 'runtime', 'dist', 'dist-lite', 'dist-sea',
  'build', 'protect', 'shots', 'launcher', 'main.js', 'preload.js', 'package.json',
  'build-dist.js', 'build-lite.js', 'build-sea.js', 'package-lock.json',
  'electron-v31.7.7-win32-x64.zip',
]);

const OB_TARGETS = ['server.js', 'license.js', 'lxsource.js', 'invite-key.js'];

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

function walk(dir, base = dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full, base, out);
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

const rmrf = (p) => fs.rmSync(p, { recursive: true, force: true });

/* ---------------- 1. 组装 ---------------- */
console.log('1/5 组装应用目录');
rmrf(SEA_APP);
copyDir(ROOT, SEA_APP, (n) => !SKIP.has(n) && !n.endsWith('.log') && !/^electron-.*\.zip$/.test(n));

/* ---------------- 2. 混淆 ---------------- */
const doObf = process.argv.includes('--no-obfuscate') ? false : true;
console.log('2/5 ' + (doObf ? '混淆核心源码' : '跳过混淆'));
if (doObf) {
  const { obfuscateFile } = require('./protect/obfuscate');
  for (const rel of OB_TARGETS) {
    const src = path.join(SEA_APP, rel);
    if (!fs.existsSync(src)) continue;
    const r = obfuscateFile(src, src);
    console.log('  ✓ ' + rel.padEnd(15) + r.before + ' → ' + r.after + ' 字节');
  }
}

/* ---------------- 3. 生成 sea-config ---------------- */
console.log('3/5 生成 sea-config.json');
const assets = {};
for (const rel of walk(SEA_APP)) {
  // 入口本身由 main 字段引用，不进 assets（SEA 会把它当脚本读）
  if (rel === 'server.js') continue;
  // sea-config 里的 asset 路径是相对 cwd（= BUILD）解析的
  assets[rel] = path.relative(BUILD, path.join(SEA_APP, rel)).split(path.sep).join('/');
}
const seaConfig = {
  main: path.join(SEA_APP, 'server.js'),
  output: path.join(BUILD, 'sea-prep.blob'),
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false,
  assets,
};
const cfgPath = path.join(BUILD, 'sea-config.json');
fs.writeFileSync(cfgPath, JSON.stringify(seaConfig, null, 2), 'utf8');
console.log('  内嵌资源 ' + Object.keys(assets).length + ' 个');

/* ---------------- 4. 生成 blob ---------------- */
console.log('4/5 生成 sea-prep.blob');
rmrf(seaConfig.output);
execFileSync(NODE_EXE, ['--experimental-sea-config', cfgPath], {
  stdio: 'inherit',
  cwd: BUILD,
});
if (!fs.existsSync(seaConfig.output)) {
  console.error('blob 未生成');
  process.exit(1);
}
const blobSize = fs.statSync(seaConfig.output).size;
console.log('  blob ' + (blobSize / 1048576).toFixed(1) + ' MB');

/* ---------------- 5. 写入 ---------------- */
console.log('5/5 生成单文件 exe');
rmrf(OUT_DIR);
fs.mkdirSync(OUT_DIR, { recursive: true });
const exePath = path.join(OUT_DIR, '鲸鱼音乐.exe');
fs.copyFileSync(NODE_EXE, exePath);

const postjectBin = path.join(ROOT, 'node_modules', 'postject', 'dist', 'cli.js');
const argv = [
  postjectBin,
  exePath,
  'NODE_SEA_BLOB',
  seaConfig.output,
  '--sentinel-fuse',
  'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
];
if (process.platform === 'darwin') argv.push('--macho-segment-name', 'NODE_SEA');
execFileSync(NODE_EXE, argv, { stdio: 'inherit' });

/* ---------------- 启动器与说明 ---------------- */
const vbs = `Option Explicit
' 鲸鱼音乐 · 单文件版启动器
' 后台起本地服务 → 用 Edge/Chrome 应用窗口打开界面
Dim fso, sh, base, portFile, exe, port, i

Set fso = CreateObject("Scripting.FileSystemObject")
Set sh  = CreateObject("WScript.Shell")

base = fso.GetParentFolderName(WScript.ScriptFullName)
portFile = base & "\\port.txt"
exe = base & "\\鲸鱼音乐.exe"

port = ReadPort(portFile)
If port <> "" Then
  If IsAlive(port) Then
    OpenWindow port
    WScript.Quit 0
  End If
End If

If Not fso.FileExists(exe) Then
  MsgBox "缺少 鲸鱼音乐.exe。" & vbCrLf & vbCrLf & "请重新解压整个文件夹。", 16, "鲸鱼音乐"
  WScript.Quit 1
End If

On Error Resume Next
Err.Clear
sh.CurrentDirectory = base
sh.Run """" & exe & """ --port=17800 --portfile=""" & portFile & """ --idle-exit=3600", 0, False
If Err.Number <> 0 Then
  MsgBox "无法启动：" & Err.Description, 16, "鲸鱼音乐"
  WScript.Quit 1
End If
Err.Clear
On Error GoTo 0

For i = 1 To 150
  WScript.Sleep 200
  port = ReadPort(portFile)
  If port <> "" Then
    If IsAlive(port) Then Exit For
  End If
Next

If port = "" Then port = "17800"
If Not IsAlive(port) Then
  MsgBox "服务没能起来。" & vbCrLf & vbCrLf & "请双击「诊断.bat」看具体报错。", 16, "鲸鱼音乐"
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
  Dim url, cand, c, found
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
    sh.Run """" & found & """ --app=" & url & " --start-maximized --user-data-dir=""" & ProfileDir() & """ --no-first-run --no-default-browser-check --disable-sync --no-service-autorun", 1, False
  Else
    sh.Run url, 1, False
  End If
End Sub
`;
fs.writeFileSync(path.join(OUT_DIR, '启动鲸鱼音乐.vbs'), '\ufeff' + vbs.replace(/\n/g, '\r\n'), 'utf16le');

const diag = `@echo off
chcp 65001 >nul
title 鲸鱼音乐 · 单文件版诊断
cd /d "%~dp0"
echo ================ 鲸鱼音乐 单文件版诊断 ================
echo.
echo [1] 目录
echo     %CD%
echo.
echo [2] 必需文件
if exist "鲸鱼音乐.exe" (echo     鲸鱼音乐.exe    OK) else (echo     鲸鱼音乐.exe    缺失!)
echo.
echo [3] 直接前台启动（看报错；按 Ctrl+C 结束）
echo --------------------------------------------------
"鲸鱼音乐.exe" --port=17800
echo --------------------------------------------------
echo 退出码 %ERRORLEVEL%
pause
`;
fs.writeFileSync(path.join(OUT_DIR, '诊断.bat'), '\ufeff' + diag.replace(/\n/g, '\r\n'), 'utf8');

const readme = `鲸鱼音乐 · 单文件版 2.1.0
=====================================

整个程序打成一个 exe：逻辑代码与界面资源都嵌在
「鲸鱼音乐.exe」内部，目录里看不到 .js 源码文件。

【怎么用】
  双击「启动鲸鱼音乐.vbs」。
  想放到桌面：双击「创建桌面快捷方式.bat」。

【和完整版的区别】
  · 完整版：Electron 外壳，体积大，源码以文件形式存在
  · 单文件版：Node SEA，体积小，源码不落地
  · 界面、功能、音源完全一致

【打不开怎么办】
  双击「诊断.bat」，它会前台启动并把报错打印出来。

【注意】
  · 需要系统里有 Microsoft Edge（Windows 10/11 自带）。
  · 首次启动会比之后慢 1~2 秒（要把内嵌的界面资源解出来）。
  · 服务闲置 1 小时后自动退出；再次双击会复用已有服务。
`;
fs.writeFileSync(path.join(OUT_DIR, '使用说明.txt'), readme, 'utf8');

const bat = `@echo off
chcp 65001 >nul
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\\鲸鱼音乐.lnk');" ^
  "$s.TargetPath='%~dp0启动鲸鱼音乐.vbs';" ^
  "$s.WorkingDirectory='%~dp0';" ^
  "$s.IconLocation='%~dp0鲸鱼音乐.exe,0';" ^
  "$s.Description='鲸鱼音乐 · 单文件版';" ^
  "$s.Save();"
echo 已在桌面创建「鲸鱼音乐」快捷方式。
pause
`;
fs.writeFileSync(path.join(OUT_DIR, '创建桌面快捷方式.bat'), '\ufeff' + bat.replace(/\n/g, '\r\n'), 'utf8');

const exeSize = fs.statSync(exePath).size;
console.log('\n完成 → ' + OUT_DIR);
console.log('  鲸鱼音乐.exe  ' + (exeSize / 1048576).toFixed(1) + ' MB（内含 ' + Object.keys(assets).length + ' 个资源）');

'use strict';
/*
 * 打包「加固版」：代码混淆后编进单个 exe（Node SEA）。
 *
 *   node build-lite-sealed.js
 *
 * 产物：dist-lite\鲸鱼音乐-加固版\
 *
 * 结构说明：
 *   server.js 用内嵌模块加载器（seaRequire）取 lxsource / license / download / invite-key，
 *   所以不做 esbuild 打包，而是把这几个模块**分别混淆后作为资源内嵌**，
 *   运行时从内嵌资源表取出来执行。目录里不会再有任何 .js。
 *
 * 依赖（devDependencies）：javascript-obfuscator / postject
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const JavaScriptObfuscator = require('javascript-obfuscator');

const ROOT = __dirname;
const DIST = path.join(ROOT, '..', 'dist-lite');
const OUT = path.join(DIST, '鲸鱼音乐-加固版');
const TMP = path.join(ROOT, '.build-sealed');

// 生成 blob 与写入必须用同一个 node（字节码/资源格式与 V8 版本绑定）
const NODE_EXE =
  process.env.WHALE_NODE ||
  'C:\\Users\\user\\AppData\\Local\\Programs\\nodejs\\node-v26.13.0-win-x64\\node.exe';

const POSTJECT_CLI = path.join(ROOT, 'node_modules', 'postject', 'dist', 'cli.js');
const SENTINEL = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

/** 会被 server.js 用 seaRequire 加载的本地模块 */
const LOCAL_MODULES = ['lxsource.js', 'license.js', 'download.js', 'invite-key.js'];

/** 渲染层要混淆的文件；hls.min.js 第三方、pitch-worklet 跑在 AudioWorklet，都不动 */
const RENDERER_JS = ['js/app.js', 'js/views.js', 'js/audio.js', 'js/api.js'];

/** 混淆配置：C 重度 */
const OBFUSCATOR = {
  compact: true,
  stringArray: true,
  stringArrayThreshold: 0.9,
  stringArrayEncoding: ['base64'],
  stringArrayRotate: true,
  stringArrayShuffle: true,
  identifierNamesGenerator: 'hexadecimal',
  selfDefending: true,
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.3,
  deadCodeInjection: true,
  deadCodeInjectionThreshold: 0.2,
};

const mb = (n) => (n / 1024 / 1024).toFixed(1) + 'MB';
const kb = (n) => (n / 1024).toFixed(1) + 'KB';

function walk(dir, base = dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, acc);
    else acc.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return acc;
}

function dirSize(p) {
  let total = 0;
  for (const e of fs.readdirSync(p, { withFileTypes: true })) {
    const f = path.join(p, e.name);
    total += e.isDirectory() ? dirSize(f) : fs.statSync(f).size;
  }
  return total;
}

function obfuscateFile(src, dst) {
  const code = fs.readFileSync(src, 'utf8');
  const sealed = JavaScriptObfuscator.obfuscate(code, OBFUSCATOR).getObfuscatedCode();
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, sealed, 'utf8');
  return sealed.length;
}

(function main() {
  if (!fs.existsSync(NODE_EXE)) {
    console.error('找不到 node.exe：' + NODE_EXE + '\n可用环境变量 WHALE_NODE 指定');
    process.exit(1);
  }
  if (!fs.existsSync(POSTJECT_CLI)) {
    console.error('缺少 postject，请先执行：npm i -D javascript-obfuscator postject');
    process.exit(1);
  }

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(TMP, { recursive: true });

  /* ---------- 1) 混淆后端主文件 ---------- */
  let t = Date.now();
  const mainPath = path.join(TMP, 'server.js');
  const mainSize = obfuscateFile(path.join(ROOT, 'server.js'), mainPath);
  console.log('1/6 混淆 server.js   ' + (Date.now() - t) + 'ms  ' + kb(mainSize));

  /* ---------- 2) 混淆本地模块（作为内嵌资源） ---------- */
  t = Date.now();
  const modDir = path.join(TMP, 'modules');
  let modTotal = 0;
  for (const name of LOCAL_MODULES) {
    const src = path.join(ROOT, name);
    if (!fs.existsSync(src)) continue;
    modTotal += obfuscateFile(src, path.join(modDir, name));
  }
  console.log('2/6 混淆本地模块     ' + (Date.now() - t) + 'ms  ' + LOCAL_MODULES.length + ' 个 ' + kb(modTotal));

  /* ---------- 3) 混淆渲染层 ---------- */
  t = Date.now();
  const obDir = path.join(TMP, 'renderer');
  let obCount = 0;
  for (const rel of walk(path.join(ROOT, 'renderer'))) {
    const src = path.join(ROOT, 'renderer', rel);
    const dst = path.join(obDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    if (RENDERER_JS.includes(rel)) {
      obfuscateFile(src, dst);
      obCount += 1;
    } else {
      fs.copyFileSync(src, dst);
    }
  }
  console.log('3/6 混淆渲染层       ' + (Date.now() - t) + 'ms  ' + obCount + ' 个 js');

  /* ---------- 4) 生成 blob ---------- */
  const assets = {};
  for (const name of LOCAL_MODULES) {
    const p = path.join(modDir, name);
    if (fs.existsSync(p)) assets[name] = p; // 键就是文件名，和 seaRequire 对应
  }
  for (const rel of walk(obDir)) assets['renderer/' + rel] = path.join(obDir, rel);
  for (const rel of walk(path.join(ROOT, 'assets'))) assets['assets/' + rel] = path.join(ROOT, 'assets', rel);
  // 音源脚本也内嵌：目录里不再明文摆 15 个 js（脚本本身已是混淆过的第三方代码，不再二次混淆）
  let srcCount = 0;
  for (const rel of walk(path.join(ROOT, 'sources'))) {
    if (!rel.toLowerCase().endsWith('.js')) continue;
    assets['sources/' + rel] = path.join(ROOT, 'sources', rel);
    srcCount += 1;
  }

  const seaCfg = {
    main: mainPath,
    output: path.join(TMP, 'sea-prep.blob'),
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
    useCodeCache: false,
    assets,
  };
  const cfgPath = path.join(TMP, 'sea-config.json');
  fs.writeFileSync(cfgPath, JSON.stringify(seaCfg, null, 2), 'utf8');

  t = Date.now();
  execFileSync(NODE_EXE, ['--experimental-sea-config', cfgPath], { stdio: ['ignore', 'ignore', 'inherit'] });
  const blobSize = fs.statSync(seaCfg.output).size;
  console.log('4/6 生成 blob        ' + (Date.now() - t) + 'ms  ' + kb(blobSize) + '（内嵌 ' + Object.keys(assets).length + ' 个文件，其中音源脚本 ' + srcCount + ' 个）');

  /* ---------- 5) 写入 ---------- */
  t = Date.now();
  const exePath = path.join(OUT, '鲸鱼音乐.exe');
  fs.copyFileSync(NODE_EXE, exePath);
  execFileSync(NODE_EXE, [POSTJECT_CLI, exePath, 'NODE_SEA_BLOB', seaCfg.output, '--sentinel-fuse', SENTINEL, '--overwrite'], {
    stdio: ['ignore', 'ignore', 'ignore'],
  });
  console.log('5/6 写入 exe         ' + (Date.now() - t) + 'ms  ' + mb(fs.statSync(exePath).size));

  /* ---------- 6) 桌宠 / 音源脚本 / 启动器 / 说明 ---------- */
  t = Date.now();
  fs.mkdirSync(path.join(OUT, 'pet'), { recursive: true });
  for (const f of fs.readdirSync(path.join(ROOT, 'pet'))) {
    fs.copyFileSync(path.join(ROOT, 'pet', f), path.join(OUT, 'pet', f));
  }
  fs.mkdirSync(path.join(OUT, 'assets'), { recursive: true });
  for (const f of ['whale_pet.png', 'whale_avatar.jpg', 'icon.ico']) {
    const s = path.join(ROOT, 'assets', f);
    if (fs.existsSync(s)) fs.copyFileSync(s, path.join(OUT, 'assets', f));
  }
  // 音源脚本已内嵌，这里只留一个空目录给用户自己加脚本
  fs.mkdirSync(path.join(OUT, 'sources'), { recursive: true });
  fs.writeFileSync(
    path.join(OUT, 'sources', '放这里.txt'),
    [
      '内置音源脚本已经打进 鲸鱼音乐.exe，不会出现在这个目录里。',
      '',
      '想加自己的洛雪音源脚本，直接把它们（.js）放进这个目录即可，',
      '启动后会自动加载，优先级与内置的一致。',
      '',
    ].join('\r\n'),
    'utf8'
  );

  const vbs = [
    'Option Explicit',
    "' 鲸鱼音乐 · 加固版启动器",
    'Dim fso, sh, base, portFile, exePath, port, i',
    '',
    'Set fso = CreateObject("Scripting.FileSystemObject")',
    'Set sh  = CreateObject("WScript.Shell")',
    '',
    'base = fso.GetParentFolderName(WScript.ScriptFullName)',
    'portFile = base & "\\port.txt"',
    'exePath = base & "\\鲸鱼音乐.exe"',
    '',
    'If Not fso.FileExists(exePath) Then',
    '  MsgBox "缺少 鲸鱼音乐.exe。" & vbCrLf & vbCrLf & "请重新解压整个文件夹。", 16, "鲸鱼音乐"',
    '  WScript.Quit 1',
    'End If',
    '',
    'port = ReadPort(portFile)',
    'If port <> "" Then',
    '  If IsAlive(port) Then',
    '    OpenWindow port',
    '    WScript.Quit 0',
    '  End If',
    'End If',
    '',
    "' 必须经 cmd /c start：直接 sh.Run 走 ShellExecute，未签名 exe 会被拦（0x800704C7）",
    'sh.CurrentDirectory = base',
    'sh.Run "cmd /c start """" """ & exePath & """ --port=17800 --portfile=""" & portFile & """ --idle-exit=3600", 0, False',
    '',
    'For i = 1 To 150',
    '  WScript.Sleep 200',
    '  port = ReadPort(portFile)',
    '  If port <> "" Then Exit For',
    'Next',
    '',
    'If port = "" Then',
    '  MsgBox "本地服务启动超时。" & vbCrLf & "可以手动运行 鲸鱼音乐.exe 看提示。", 16, "鲸鱼音乐"',
    '  WScript.Quit 1',
    'End If',
    '',
    'OpenWindow port',
    '',
    'Function ReadPort(p)',
    '  Dim f, t',
    '  ReadPort = ""',
    '  If Not fso.FileExists(p) Then Exit Function',
    '  On Error Resume Next',
    '  Set f = fso.OpenTextFile(p, 1)',
    '  If Err.Number <> 0 Then Err.Clear : Exit Function',
    '  t = Trim(f.ReadLine)',
    '  f.Close',
    '  On Error GoTo 0',
    '  If IsNumeric(t) Then ReadPort = t',
    'End Function',
    '',
    'Function IsAlive(p)',
    '  Dim x',
    '  IsAlive = False',
    '  On Error Resume Next',
    '  Set x = CreateObject("MSXML2.XMLHTTP")',
    '  x.open "GET", "http://127.0.0.1:" & p & "/api/health", False',
    '  x.send',
    '  If Err.Number = 0 Then IsAlive = (x.status = 200)',
    '  Err.Clear',
    '  On Error GoTo 0',
    'End Function',
    '',
    'Sub OpenWindow(p)',
    '  Dim url, edge, args',
    '  url = "http://127.0.0.1:" & p & "/"',
    '  edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"',
    '  If Not fso.FileExists(edge) Then edge = "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"',
    '  If fso.FileExists(edge) Then',
    '    Dim prof',
    '    prof = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\\WhaleMusic\\edge-profile"',
    '    args = "--app=" & url & " --window-size=1380,880 --user-data-dir=""" & prof & """"',
    '    sh.Run """" & edge & """ " & args, 1, False',
    '    Exit Sub',
    '  End If',
    '  sh.Run url, 1, False',
    'End Sub',
    '',
  ].join('\r\n');

  // 必须是 UTF-16LE + BOM，否则中文文件名被按 ANSI 解析成乱码
  fs.writeFileSync(
    path.join(OUT, '启动鲸鱼音乐.vbs'),
    Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(vbs, 'utf16le')])
  );

  // 桌面快捷方式：指向 VBS（图标用解出来的 assets/icon.ico）
  const shortcutBat = [
    '@echo off',
    'chcp 65001 >nul',
    'cd /d "%~dp0"',
    'powershell -NoProfile -ExecutionPolicy Bypass -Command ^',
    '  "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath(\'Desktop\')+\'\\鲸鱼音乐.lnk\');" ^',
    '  "$s.TargetPath=\'%~dp0启动鲸鱼音乐.vbs\';" ^',
    '  "$s.WorkingDirectory=\'%~dp0\';" ^',
    '  "$s.IconLocation=\'%~dp0assets\\icon.ico\';" ^',
    '  "$s.Description=\'鲸鱼音乐 · 加固版\';" ^',
    '  "$s.Save();"',
    'echo 已在桌面创建「鲸鱼音乐」快捷方式。',
    'pause',
  ].join('\r\n');
  fs.writeFileSync(path.join(OUT, '创建桌面快捷方式.bat'), '\ufeff' + shortcutBat, 'utf8');

  const readme = [
    '鲸鱼音乐 · 加固版（轻量版）2.1.0',
    '=====================================',
    '',
    '双击「启动鲸鱼音乐.vbs」即可使用。',
    '',
    '与普通轻量版的区别：',
    '  · 代码已混淆并编进 鲸鱼音乐.exe，目录里没有可读的 js',
    '  · 界面文件也在 exe 内部，不再有 renderer 目录',
    '',
    '仍然在磁盘上的：',
    '  · sources\\  洛雪音源脚本（第三方，可自由增删）',
    '  · pet\\      桌宠脚本（PowerShell 需要真实文件）',
    '  · assets\\   桌宠图片',
    '',
    '数据位置不变：%LOCALAPPDATA%\\WhaleMusic\\data',
    '',
    '【注意】',
    '  · 首次运行 Windows 可能提示「未知发布者」，这是因为没有代码签名，不是病毒。',
    '  · 需要系统里有 Microsoft Edge（Windows 10/11 自带）。',
    '',
  ].join('\r\n');
  fs.writeFileSync(path.join(OUT, '使用说明.txt'), readme, 'utf8');

  fs.rmSync(TMP, { recursive: true, force: true });
  console.log('6/6 组装完成         ' + (Date.now() - t) + 'ms');

  console.log('\n完成 → ' + OUT + '  ' + mb(dirSize(OUT)));
})();

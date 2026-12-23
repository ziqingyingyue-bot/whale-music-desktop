/* 打包：把 Electron 运行时 + 应用代码组装成可直接运行的「鲸鱼音乐」目录 */
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const RUNTIME = path.join(ROOT, 'runtime');
const DIST = path.join(ROOT, '..', 'dist');
const APP_DIR = path.join(DIST, '鲸鱼音乐');
const RES = path.join(APP_DIR, 'resources', 'app');

const SKIP = new Set(['.npm-cache', 'node_modules', 'data', 'mintest', 'tools', 'runtime', 'dist', 'electron-v31.7.7-win32-x64.zip', 'shots', 'head.js', 'dl.js', 'probe.js', 'probe2.js', 'probe3.js', 'probe4.js', 'probe5.js', 'probe6.js', 'testapi.js', 'build-dist.js', 'build-sea.js', 'build', 'protect', 'package-lock.json', '.build-sealed', 'build-lite-sealed.js', 'build-lite.js']);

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

function rmrf(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

console.log('1/4 清理 dist');
rmrf(APP_DIR);
fs.mkdirSync(APP_DIR, { recursive: true });

console.log('2/4 复制 Electron 运行时');
for (const name of fs.readdirSync(RUNTIME)) {
  const s = path.join(RUNTIME, name);
  const st = fs.statSync(s);
  if (st.isDirectory()) {
    if (name === 'resources') continue;
    copyDir(s, path.join(APP_DIR, name));
  } else if (name === 'electron.exe') {
    fs.copyFileSync(s, path.join(APP_DIR, 'WhaleMusic.exe'));
  } else {
    fs.copyFileSync(s, path.join(APP_DIR, name));
  }
}
// resources 只需要 app 与 icudtl 等，不要 default_app.asar
fs.mkdirSync(path.join(APP_DIR, 'resources'), { recursive: true });

console.log('3/5 复制应用代码');
copyDir(ROOT, RES, (n) => !SKIP.has(n));

// 混淆：把核心逻辑过一遍 javascript-obfuscator。
// 用 NO_OBFUSCATE=1 可以跳过（排查问题的时候用，混淆后的日志栈很难读）。
console.log('4/5 混淆核心源码');
const OB_TARGETS = ['server.js', 'license.js', 'lxsource.js', 'invite-key.js'];
if (process.env.NO_OBFUSCATE === '1') {
  console.log('  NO_OBFUSCATE=1，跳过混淆（产物为明文源码）');
} else {
  const { obfuscateFile } = require('./protect/obfuscate');
  for (const rel of OB_TARGETS) {
    const src = path.join(ROOT, rel);
    if (!fs.existsSync(src)) {
      console.log('  - ' + rel + ' 不存在，跳过');
      continue;
    }
    try {
      const r = obfuscateFile(src, path.join(RES, rel));
      console.log('  ✓ ' + rel.padEnd(15) + r.before + ' → ' + r.after + ' 字节');
    } catch (e) {
      console.error('  ✗ ' + rel + ' 混淆失败：' + e.message);
      process.exit(1);
    }
  }
}

// 渲染层也混淆（之前只混淆了后端，界面 JS 是明文，从 asar 里能直接读出来）
const RENDERER_OB = ["js/app.js", "js/views.js", "js/audio.js", "js/api.js"];
if (process.env.NO_OBFUSCATE !== "1") {
  const { obfuscateFile } = require("./protect/obfuscate");
  for (const rel of RENDERER_OB) {
    const src = path.join(ROOT, "renderer", rel);
    if (!fs.existsSync(src)) continue;
    try {
      const r = obfuscateFile(src, path.join(RES, "renderer", rel));
      console.log("  ✓ " + rel.padEnd(15) + r.before + " → " + r.after + " 字节");
    } catch (e) {
      console.error("  ✗ " + rel + " 混淆失败：" + e.message);
      process.exit(1);
    }
  }
}

// asar 打包 + Electron fuses（禁 RunAsNode / NODE_OPTIONS / --inspect，只从 asar 加载）
// 用同步子进程调用，保证在下面写启动说明之前完成
const { execFileSync } = require('child_process');
try {
  execFileSync(process.execPath, [path.join(ROOT, "protect", "seal-desktop.js"), APP_DIR, RES], { stdio: "inherit" });
} catch (e) {
  console.error("  ✗ asar/fuses 失败，构建中止");
  process.exit(1);
}

console.log('5/5 写启动说明');
const readme = `鲸鱼音乐 · 桌面版 2.1.0
=====================================

由 Android 应用 com.whale.music 1.5 移植而来。

【怎么用】
  双击 WhaleMusic.exe 即可启动。
  想放到桌面：双击「创建桌面快捷方式.bat」。

  ★ 如果双击没反应（进程一闪就没了）：
    请改双击「启动鲸鱼音乐（兼容模式）.bat」，它带 --no-sandbox，
    可避开某些机器上 Chromium 沙箱初始化失败（0x80000003）。
    或者把整个文件夹移到非桌面位置（如 C:\\Program Files），也能正常启动。

【功能】
  · 发现 / 搜索 / 我的，和手机版一致的三栏结构
  · 网易云音乐搜索、歌单、榜单、歌词、评论
  · 播放地址自动解析：网易云优先，不可播时自动切到腾讯音源
  · 播放模式：顺序 / 列表循环 / 单曲循环 / 随机
  · 音质：标准 / 高清 / 无损（按音源能力生效）
  · 音乐增强：标准 / 影院包围 / 7.1.4 空间音效（12 声道虚拟）
  · 歌词页、播放列表抽屉、右键加歌单、导入歌单、夜间模式
  · 收藏、自建歌单、最近播放、听歌统计（存在本机）

【快捷键】
  Ctrl + K   聚焦搜索
  Space      播放 / 暂停
  Ctrl + ←/→ 上一首 / 下一首
  Esc        关闭弹层、歌词页或播放列表

【数据位置】
  %APPDATA%\\whale-music-desktop\\data\\library.json

【说明】
  本程序只做播放器与界面，音乐版权归各平台与版权方所有。
  部分歌曲受版权限制无法播放，会自动跳过，可点「音源」更换来源。
`;
fs.writeFileSync(path.join(APP_DIR, '使用说明.txt'), readme, 'utf8');

// 兼容启动器：某些机器上 Chromium 沙箱会崩（0x80000003），用这个 bat 兼容启动
const compatBat = [
  '@echo off',
  'chcp 936 >nul',
  'rem bypass chromium sandbox crash (0x80000003)',
  'start "" "%~dp0WhaleMusic.exe" --no-sandbox',
].join('\r\n');
fs.writeFileSync(path.join(APP_DIR, '启动鲸鱼音乐（兼容模式）.bat'), compatBat, 'binary');

const bat = `@echo off
chcp 65001 >nul
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\\鲸鱼音乐.lnk');" ^
  "$s.TargetPath='%~dp0WhaleMusic.exe';$s.Arguments='--no-sandbox';" ^
  "$s.WorkingDirectory='%~dp0';" ^
  "$s.IconLocation='%~dp0resources\\app.asar.unpacked\\assets\\icon.ico';" ^
  "$s.Description='鲸鱼音乐 · 桌面版';" ^
  "$s.Save();"
echo 已在桌面创建「鲸鱼音乐」快捷方式。
pause
`;
fs.writeFileSync(path.join(APP_DIR, '创建桌面快捷方式.bat'), bat.replace(/\n/g, '\r\n'), 'utf8');

const size = (p) => {
  let t = 0;
  for (const n of fs.readdirSync(p)) {
    const s = path.join(p, n);
    const st = fs.statSync(s);
    t += st.isDirectory() ? size(s) : st.size;
  }
  return t;
};
console.log('完成 →', APP_DIR, (size(APP_DIR) / 1048576).toFixed(1) + 'MB');





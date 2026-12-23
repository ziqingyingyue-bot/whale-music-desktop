'use strict';
// 从 asar 解出并检查 server.js 加载时是否抛错
const fs = require('fs');
const path = require('path');
const asar = require('E:\\项目归档\\01 鲸鱼音乐桌面移植版\\源码\\app\\node_modules\\@electron\\asar');

const asarPath = 'E:\\项目归档\\01 鲸鱼音乐桌面移植版\\源码\\dist\\鲸鱼音乐\\resources\\app.asar';
const out = 'E:\\项目归档\\01 鲸鱼音乐桌面移植版\\源码\\.check-extract';
fs.rmSync(out, { recursive: true, force: true });
asar.extractAll(asarPath, out);
console.log('解出:', fs.readdirSync(out).join(', '));

// 用 vm 试加载 server 模块（不真的起服务：mock http.listen）
process.env.WHALE_DATA_DIR = path.join(out, '.data');
try {
  const { execFileSync } = require('child_process');
  const nodeExe = 'C:\\Users\\user\\AppData\\Local\\Programs\\nodejs\\node-v26.13.0-win-x64\\node.exe';
  const t = execFileSync(nodeExe, ['-e', `
    process.env.PORT='0';
    process.env.WHALE_TEST='1';
    try { require(${JSON.stringify(path.join(out, 'server.js'))}); console.log('server.js loaded OK'); setTimeout(()=>process.exit(0), 1500); }
    catch(e){ console.log('LOAD ERROR:', e && e.stack ? e.stack.split('\\n').slice(0,5).join('\\n') : e); process.exit(1); }
  `], { cwd: out, timeout: 15000, encoding: 'utf8' });
  console.log(t);
} catch (e) {
  console.log('直接加载失败:', (e.stdout || ''), (e.stderr || '').slice(0, 500));
}

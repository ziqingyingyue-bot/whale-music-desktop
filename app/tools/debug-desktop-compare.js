'use strict';
// 对比：旧归档桌面版和新构建桌面版，谁能起来
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const targets = [
  ['旧归档', 'E:\\项目归档\\01 鲸鱼音乐桌面移植版\\发行包\\桌面版\\鲸鱼音乐\\WhaleMusic.exe'],
  ['新构建', 'E:\\项目归档\\01 鲸鱼音乐桌面移植版\\源码\\dist\\鲸鱼音乐\\WhaleMusic.exe'],
];

(async () => {
  for (const [label, exe] of targets) {
    if (!fs.existsSync(exe)) { console.log(label, '不存在'); continue; }
    const dir = path.dirname(exe);
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    env.WHALE_LOG = 'E:\\项目归档\\01 鲸鱼音乐桌面移植版\\源码\\.electron-' + label + '.log';
    try { fs.unlinkSync(env.WHALE_LOG); } catch {}
    const r = spawn(exe, ['--no-sandbox'], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let err = '';
    r.stderr.on('data', (d) => { err += d.toString(); });
    const code = await new Promise((res) => {
      const t = setTimeout(() => res('still-running'), 8000);
      r.on('exit', (c) => { clearTimeout(t); res(c); });
    });
    console.log(label, '→', code, '| stderr:', err.slice(0, 200));
    console.log('  log:', fs.existsSync(env.WHALE_LOG) ? fs.readFileSync(env.WHALE_LOG, 'utf8').slice(0, 400) : '(无)');
    if (code === 'still-running') { try { spawn('taskkill', ['/PID', String(r.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} }
  }
})();

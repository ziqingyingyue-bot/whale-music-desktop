'use strict';
// 调试桌面版启动
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const dir = 'E:\\项目归档\\01 鲸鱼音乐桌面移植版\\源码\\dist\\鲸鱼音乐';
const exe = path.join(dir, 'WhaleMusic.exe');
const CDP = 9339;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  console.log('exe exists:', fs.existsSync(exe));
  console.log('resources:', fs.readdirSync(path.join(dir, 'resources')).join(', '));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(exe, ['--no-sandbox', '--remote-debugging-port=' + CDP], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = '', err = '';
  child.stdout.on('data', (d) => { out += d.toString(); });
  child.stderr.on('data', (d) => { err += d.toString(); });
  child.on('exit', (c, s) => console.log('exit code=' + c + ' signal=' + s));

  let ver = null;
  for (let i = 0; i < 30 && !ver; i++) {
    await sleep(500);
    try { const r = await fetch('http://127.0.0.1:' + CDP + '/json/version', { signal: AbortSignal.timeout(800) }); if (r.ok) ver = await r.json(); } catch {}
  }
  console.log('version:', ver ? ver.Browser : 'null');
  if (ver) {
    const list = await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json();
    console.log('targets:', list.map((x) => x.type + ' ' + x.url).join(' | '));
  }
  console.log('stdout:', out.slice(0, 300));
  console.log('stderr:', err.slice(0, 500));
  try { spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
  setTimeout(() => process.exit(0), 500);
})();

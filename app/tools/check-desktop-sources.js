'use strict';
// 桌面版：确认音源脚本已混淆 且 仍能初始化
const path = require('path');
const { spawn } = require('child_process');
const asar = require('@electron/asar');

const APP_DIR = 'C:\\Users\\user\\Desktop\\whale-music-port\\dist\\鲸鱼音乐';
const EXE = path.join(APP_DIR, 'WhaleMusic.exe');
const ASAR = path.join(APP_DIR, 'resources', 'app.asar');
const CDP = 9337;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const guard = setTimeout(() => {
  console.log('⏱ 超时');
  try { spawn('taskkill', ['/IM', 'WhaleMusic.exe', '/F'], { stdio: 'ignore' }); } catch {}
  process.exit(1);
}, 90000);

async function jget(url, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(1200) });
      if (r.ok) return await r.json();
    } catch {}
    await sleep(400);
  }
  return null;
}

(async () => {
  /* 1) asar 里的脚本头部 */
  const list = asar.listPackage(ASAR).filter((f) => f.includes('sources') && f.toLowerCase().endsWith('.js'));
  console.log('asar 内音源脚本: ' + list.length + ' 个');
  let obf = 0;
  for (const f of list.slice(0, 3)) {
    const rel = f.replace(/^[\\/]/, '');
    try {
      const buf = asar.extractFile(ASAR, rel);
      const head = buf.toString('utf8').slice(0, 60);
      const isObf = head.includes('_0x');
      if (isObf) obf += 1;
      console.log('  ' + (isObf ? '✅' : '❌') + ' ' + rel.padEnd(38) + JSON.stringify(head.slice(0, 40)));
    } catch (e) {
      console.log('  ? ' + rel + ' 读取失败: ' + e.message.slice(0, 40));
    }
  }

  /* 2) 启动并查音源初始化数量 */
  const child = spawn(EXE, ['--no-sandbox', '--remote-debugging-port=' + CDP], { cwd: APP_DIR, stdio: 'ignore', windowsHide: true });
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    const l = await jget('http://127.0.0.1:' + CDP + '/json/list', 3);
    page = (l || []).find((x) => x.type === 'page' && /127\.0\.0\.1:\d+/.test(x.url)) || null;
    if (!page) await sleep(500);
  }
  if (!page) { console.log('❌ 没页面'); process.exit(1); }

  const port = (page.url.match(/:(\d+)\//) || [])[1];
  const src = await (await fetch('http://127.0.0.1:' + port + '/api/sources', { signal: AbortSignal.timeout(40000) })).json().catch(() => null);
  console.log('\n音源脚本初始化: ' + (src ? src.ready + '/' + src.total : '取不到'));
  if (src && src.list) {
    const failed = src.list.filter((x) => !x.ok).slice(0, 3);
    failed.forEach((x) => console.log('  ✗ ' + x.name + ' → ' + String(x.error || '').slice(0, 60)));
  }

  clearTimeout(guard);
  try { spawn('taskkill', ['/IM', 'WhaleMusic.exe', '/F'], { stdio: 'ignore' }); } catch {}
  setTimeout(() => process.exit(0), 500);
})();

'use strict';
// 用 spawn 起 Electron，抓内嵌服务返回的静态资源大小
const path = require('path');
const { spawn } = require('child_process');

const APP_DIR = 'C:\\Users\\user\\Desktop\\whale-music-port\\dist\\鲸鱼音乐';
const EXE = path.join(APP_DIR, 'WhaleMusic.exe');
const CDP = 9336;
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
  const child = spawn(EXE, ['--no-sandbox', '--remote-debugging-port=' + CDP], { cwd: APP_DIR, stdio: 'ignore', windowsHide: true });
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    const list = await jget('http://127.0.0.1:' + CDP + '/json/list', 3);
    page = (list || []).find((x) => x.type === 'page' && /127\.0\.0\.1:\d+/.test(x.url)) || null;
    if (!page) await sleep(500);
  }
  if (!page) { console.log('❌ 没找到页面'); process.exit(1); }

  const port = (page.url.match(/:(\d+)\//) || [])[1];
  console.log('页面:', page.url, '端口:', port);

  for (const p of ['/', '/css/app.css', '/js/app.js', '/js/views.js', '/assets/whale_avatar.jpg']) {
    try {
      const r = await fetch('http://127.0.0.1:' + port + p, { signal: AbortSignal.timeout(8000) });
      const buf = Buffer.from(await r.arrayBuffer());
      console.log(
        (buf.length > 0 ? '✅' : '❌') + ' ' + p.padEnd(24) + r.status + '  ' + buf.length + ' 字节  ' +
        (buf.length ? JSON.stringify(buf.slice(0, 40).toString('utf8')) : '（空）')
      );
    } catch (e) {
      console.log('❌ ' + p.padEnd(24) + 'ERR ' + e.message.slice(0, 60));
    }
  }

  clearTimeout(guard);
  try { spawn('taskkill', ['/IM', 'WhaleMusic.exe', '/F'], { stdio: 'ignore' }); } catch {}
  setTimeout(() => process.exit(0), 500);
})();

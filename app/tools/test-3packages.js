'use strict';
// 三个包各自跑起来，检查 health / 音源数量 / 页面
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = 'E:\\项目归档\\01 鲸鱼音乐桌面移植版\\源码';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const ok = (n, p, e) => { results.push(p); console.log((p ? '✅ ' : '❌ ') + n + (e ? '  → ' + e : '')); };

async function jget(url, tries = 40, gap = 400) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (r.ok) return await r.json();
    } catch {}
    await sleep(gap);
  }
  return null;
}

function kill(pid) {
  try { spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
}

async function testSealed() {
  console.log('\n=== 加固版 ===');
  const dir = path.join(ROOT, 'dist-lite', '鲸鱼音乐-加固版');
  const port = 17701;
  const dataDir = path.join(ROOT, '.testdata-sealed');
  fs.rmSync(dataDir, { recursive: true, force: true });
  const child = spawn(path.join(dir, '鲸鱼音乐.exe'), ['--port=' + port], {
    cwd: dir, env: { ...process.env, WHALE_DATA_DIR: dataDir }, stdio: 'ignore', windowsHide: true,
  });
  const health = await jget('http://127.0.0.1:' + port + '/api/health', 60);
  ok('加固版启动', !!health && health.ok === true, JSON.stringify(health));
  if (health) {
    const src = await jget('http://127.0.0.1:' + port + '/api/sources', 30, 1000);
    ok('加固版音源加载', !!src && src.ready >= 12, src ? src.ready + '/' + src.total : '');
    const page = await fetch('http://127.0.0.1:' + port + '/', { signal: AbortSignal.timeout(5000) }).catch(() => null);
    if (page) { const t = await page.text(); ok('加固版首页', t.includes('鲸鱼音乐'), page.status + ' ' + t.length); }
  }
  kill(child.pid);
  await sleep(600);
}

async function testLite() {
  console.log('\n=== 轻量版 ===');
  const dir = path.join(ROOT, 'dist-lite', '鲸鱼音乐-轻量版');
  const port = 17702;
  const dataDir = path.join(ROOT, '.testdata-lite');
  fs.rmSync(dataDir, { recursive: true, force: true });
  const child = spawn(path.join(dir, 'node.exe'), [path.join(dir, 'app', 'server.js'), '--port=' + port], {
    cwd: dir, env: { ...process.env, WHALE_DATA_DIR: dataDir }, stdio: 'ignore', windowsHide: true,
  });
  const health = await jget('http://127.0.0.1:' + port + '/api/health', 60);
  ok('轻量版启动', !!health && health.ok === true, JSON.stringify(health));
  if (health) {
    const src = await jget('http://127.0.0.1:' + port + '/api/sources', 30, 1000);
    ok('轻量版音源加载', !!src && src.ready >= 12, src ? src.ready + '/' + src.total : '');
  }
  kill(child.pid);
  await sleep(600);
}

async function testDesktop() {
  console.log('\n=== 桌面版 ===');
  const dir = path.join(ROOT, 'dist', '鲸鱼音乐');
  const CDP = 9338;
  const dataDir = path.join(ROOT, '.testdata-desktop');
  fs.rmSync(dataDir, { recursive: true, force: true });
  const child = spawn(path.join(dir, 'WhaleMusic.exe'), ['--no-sandbox', '--remote-debugging-port=' + CDP], {
    cwd: dir, env: { ...process.env, WHALE_DATA_DIR: dataDir }, stdio: 'ignore', windowsHide: true,
  });
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    const list = await jget('http://127.0.0.1:' + CDP + '/json/list', 3, 400);
    page = (list || []).find((x) => x.type === 'page' && /127\.0\.0\.1:\d+/.test(x.url)) || null;
    if (!page) await sleep(500);
  }
  ok('桌面版启动', !!page, page ? page.url : '没找到页面');
  if (page) {
    const port = (page.url.match(/:(\d+)\//) || [])[1];
    const health = await jget('http://127.0.0.1:' + port + '/api/health', 20);
    ok('桌面版服务', !!health && health.ok === true, JSON.stringify(health));
    const src = await jget('http://127.0.0.1:' + port + '/api/sources', 30, 1000);
    ok('桌面版音源加载', !!src && src.ready >= 12, src ? src.ready + '/' + src.total : '');
  }
  kill(child.pid);
  await sleep(800);
}

(async () => {
  await testSealed();
  await testLite();
  await testDesktop();
  // 清理测试数据
  for (const d of ['.testdata-sealed', '.testdata-lite', '.testdata-desktop']) {
    try { fs.rmSync(path.join(ROOT, d), { recursive: true, force: true }); } catch {}
  }
  const bad = results.filter((x) => !x).length;
  console.log('\n' + (bad ? '❌ ' + bad + ' 项未通过' : '✅ 全部通过') + '（共 ' + results.length + ' 项）');
  process.exit(0);
})();

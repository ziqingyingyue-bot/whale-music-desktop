'use strict';
/* 正常流程回归：建歌单 → 重启 → 读回，确认 BOM 改动没有副作用 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const APP = path.join(__dirname, '..');
const DIR = path.join(process.env.TEMP, 'whale-normal-test');
const PORT = 17661;

function start() {
  return spawn(process.execPath, ['server.js'], {
    cwd: APP,
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, PORT: String(PORT), WHALE_DATA_DIR: DIR },
  });
}
async function waitUp() {
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 400));
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/api/library`, { signal: AbortSignal.timeout(2500) });
      if (r.ok) return await r.json();
    } catch {}
  }
  return null;
}
function killTree(child) {
  return new Promise((res) => {
    try { spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }).on('exit', () => res()); }
    catch { res(); }
  });
}
async function post(p, body) {
  const r = await fetch(`http://127.0.0.1:${PORT}${p}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(8000),
  });
  return r.json();
}

(async () => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });

  /* 第一轮：起服务，建歌单 */
  let child = start();
  let lib = await waitUp();
  if (!lib) { console.log('服务未启动'); process.exit(1); }

  const created = await post('/api/playlist/create', { name: '回归测试歌单' });
  const pid = created && (created.id || (created.playlist && created.playlist.id));
  console.log('建歌单:', created && created.ok !== false ? '✓' : '✗', 'id=' + pid);

  await post('/api/playlist/add', { id: pid, song: { id: '186016', name: '晴天', artist: '周杰伦' } });
  await post('/api/recent', { song: { id: '186016', name: '晴天', artist: '周杰伦' } });
  await killTree(child);
  await new Promise((r) => setTimeout(r, 1500));

  /* 检查磁盘文件没有 BOM */
  const file = path.join(DIR, 'library.json');
  const buf = fs.readFileSync(file);
  const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  console.log('磁盘文件带 BOM:', hasBom, hasBom ? '⚠' : '✓ 无 BOM');

  /* 第二轮：重启后读回 */
  child = start();
  lib = await waitUp();
  await killTree(child);
  await new Promise((r) => setTimeout(r, 1200));

  const names = (lib.playlists || []).map((p) => p.name);
  const songs = (lib.playlists || []).reduce((n, p) => n + (p.songs || []).length, 0);
  const recent = (lib.recent || []).length;
  const ok = names.includes('回归测试歌单') && songs >= 1 && recent >= 1;
  console.log('重启后读回:', ok ? '✅' : '❌', '| 歌单:', JSON.stringify(names), '| 歌曲数:', songs, '| 最近:', recent);

  fs.rmSync(DIR, { recursive: true, force: true });
  process.exit(ok && !hasBom ? 0 : 1);
})();

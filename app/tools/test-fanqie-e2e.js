'use strict';
/* 端到端：导入番茄歌单 → 读回 → 抽 3 首用现有音源解析 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 17631;
const CDP = 9985;
const EDGE = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const edge = spawn(
    EDGE,
    ['--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(process.env.TEMP, 'cdp-fq2-' + Date.now()),
      '--no-first-run', '--headless=new', '--window-size=1300,900', 'http://127.0.0.1:' + PORT + '/'],
    { stdio: 'ignore', detached: true }
  );
  edge.unref();

  let wsUrl = null;
  for (let i = 0; i < 40 && !wsUrl; i++) {
    await sleep(500);
    try {
      const list = await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json();
      const page = list.find((t) => t.type === 'page' && t.url.includes(String(PORT)));
      if (page) wsUrl = page.webSocketDebuggerUrl;
    } catch {}
  }
  if (!wsUrl) { console.log('CDP 未就绪'); process.exit(1); }

  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let seq = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push(String((d.exception && d.exception.description) || d.text || '').split('\n')[0]);
    }
  });
  const send = (method, params) =>
    new Promise((res) => { const i = ++seq; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr, awaitPromise) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: !!awaitPromise });
    if (r.result && r.result.exceptionDetails) {
      return 'EXC:' + ((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text || '');
    }
    const v = r.result && r.result.result && r.result.result.value;
    return v === undefined ? '(undefined)' : v;
  };

  await send('Runtime.enable');
  await sleep(6500);
  await send('Runtime.evaluate', { expression: 'var s=document.querySelector("#splash"); if(s) s.remove();' });

  console.log('=== 1) 分享页解析 ===');
  console.log(
    ' ',
    await ev(`(async () => {
      const r = await api.shareResolve('https://music.douyin.com/qishui/share/playlist?playlist_id=7096700219496368135');
      return JSON.stringify({ ok: r.ok, kind: r.kind, name: r.name, n: (r.songs||[]).length });
    })()`, true)
  );

  console.log('\n=== 2) 建成歌单 ===');
  console.log(
    ' ',
    await ev(`(async () => {
      const url = 'https://music.douyin.com/qishui/share/playlist?playlist_id=7096700219496368135';
      const r = await api.shareResolve(url);
      if (!r.ok) return 'API 失败: ' + r.error;
      const h = (s) => { let v = 0; for (let i = 0; i < s.length; i++) v = (v * 31 + s.charCodeAt(i)) | 0; return Math.abs(v).toString(36); };
      const songs = r.songs.map(x => ({ id: 'fq_' + h(x.name + '|' + x.artist), name: x.name, artist: x.artist || '未知歌手', pic: '', duration: 0, source: 'fanqie' }));
      const pl = await api.createPlaylist('[测试] ' + r.name);
      const added = await api.addToPlaylist(pl.id, songs);
      window.__testPid = pl.id;
      return JSON.stringify({ 歌单: pl.name, 曲目: songs.length, 写入: added && added.added });
    })()`, true)
  );

  console.log('\n=== 3) 读回歌单 ===');
  console.log(
    ' ',
    await ev(`(async () => {
      const lib = await api.library();
      const pl = (lib.playlists || []).find(p => p.name.startsWith('[测试]'));
      return pl ? JSON.stringify({ 名称: pl.name, 曲目: pl.songs.length, 前三: pl.songs.slice(0,3).map(s => s.name + '/' + s.artist) }) : '没找到';
    })()`, true)
  );

  console.log('\n=== 4) 抽查可播 ===');
  console.log(
    ' ',
    await ev(`(async () => {
      const lib = await api.library();
      const pl = (lib.playlists || []).find(p => p.name.startsWith('[测试]'));
      if (!pl || !pl.songs.length) return '无曲目';
      const out = [];
      for (const s of pl.songs.slice(0, 3)) {
        try {
          const r = await api.resolve(s, 'auto', 'standard');
          out.push(s.name + ' → ' + (r.ok ? '✓ ' + r.source : '✗ ' + (r.error || '失败')));
        } catch (e) { out.push(s.name + ' → ✗ ' + e.message); }
      }
      return out.join(' | ');
    })()`, true)
  );

  /* 清理测试歌单 */
  await ev(`(async () => {
    const lib = await api.library();
    for (const p of (lib.playlists || []).filter(x => x.name.startsWith('[测试]'))) {
      await api.deletePlaylist(p.id).catch(() => {});
    }
    return 'cleaned';
  })()`, true).catch(() => {});

  console.log('\n未捕获异常:', errors.length ? errors.slice(0, 5) : '（无）');
  ws.close();
  try { process.kill(edge.pid); } catch {}
  setTimeout(() => process.exit(0), 300);
})();

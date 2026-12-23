'use strict';
// 验证：预取接口 + 封面回填 + 前端预取触发
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 17631;
const CDP = 9916;
const EDGE = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const ok = (n, p, e) => { results.push(p); console.log((p ? '✅' : '❌') + ' ' + n + (e ? '  → ' + e : '')); };

const get = async (p, t = 60000) => (await fetch('http://127.0.0.1:' + PORT + p, { signal: AbortSignal.timeout(t) })).json();
const post = async (p, b, t = 120000) =>
  (await fetch('http://127.0.0.1:' + PORT + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}), signal: AbortSignal.timeout(t) })).json();

(async () => {
  /* ---------- 1) 预取接口 ---------- */
  const s = await get('/api/search?kw=' + encodeURIComponent('孤勇者') + '&limit=3');
  const songs = (s.songs || []).slice(0, 3).map((x) => ({ id: String(x.id), name: x.name, artist: x.artist }));
  const pf = await post('/api/resolve/prefetch', { songs, quality: 'standard' });
  ok('预取接口可用', pf.ok === true && typeof pf.warmed === 'number', '预热 ' + pf.warmed + '/' + songs.length + ' 首');

  // 二次解析应当命中缓存（快）
  const t1 = Date.now();
  await get('/api/resolve?id=' + songs[0].id + '&source=auto');
  const ms = Date.now() - t1;
  ok('预取后解析走缓存（<300ms）', ms < 300, ms + 'ms');

  // 空数组不报错
  const empty = await post('/api/resolve/prefetch', { songs: [] });
  ok('空列表安全', empty.ok === true && empty.warmed === 0, JSON.stringify(empty));

  /* ---------- 2) 封面回填 ---------- */
  // 造一个缺封面的歌单
  const pl = await post('/api/playlist/create', { name: '[测试] 封面回填' });
  const pid = pl.id || (pl.playlist && pl.playlist.id);
  await post('/api/playlist/add', {
    id: pid,
    songs: [
      { id: '1901371647', name: '孤勇者', artist: '陈奕迅', pic: '' },
      { id: 'kg_B3A52A7A958BF0AED0EBFBA2E9A818B7', name: '晴天', artist: '周杰伦', pic: '' },
    ],
  });
  const bf = await post('/api/library/covers/backfill', { limit: 20 });
  ok('封面回填写入', bf.ok === true && bf.filled >= 1, '扫描 ' + bf.scanned + ' 首，补了 ' + bf.filled + ' 首');

  const lib = await get('/api/library');
  const testPl = (lib.playlists || []).find((x) => x.id === pid);
  const withPic = testPl ? testPl.songs.filter((x) => x.pic).length : 0;
  ok('歌单里确实写进了封面', withPic >= 1, withPic + '/' + (testPl ? testPl.songs.length : 0) + ' 有封面');

  // 清理
  await post('/api/playlist/delete', { id: pid }).catch(() => {});

  /* ---------- 3) 页面：切歌触发预取 ---------- */
  const edge = spawn(
    EDGE,
    ['--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(process.env.TEMP, 'cdp-bat-' + Date.now()),
      '--no-first-run', '--headless=new', '--window-size=1200,900', 'http://127.0.0.1:' + PORT + '/'],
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
    if (r.result && r.result.exceptionDetails) return 'EXC:' + ((r.result.exceptionDetails.exception || {}).description || '');
    return r.result && r.result.result ? r.result.result.value : undefined;
  };

  await send('Runtime.enable');
  await sleep(6500);
  await send('Runtime.evaluate', { expression: 'var s=document.querySelector("#splash"); if(s) s.remove();' });

  const has = await ev(`JSON.stringify({ pf: typeof window.prefetchNext, bf: typeof window.backfillCoversOnce })`);
  ok('前端预取/回填函数已暴露', String(has).includes('"pf":"function"') && String(has).includes('"bf":"function"'), has);

  // 播一首并观察是否触发预取（拦截 fetch 计数）
  const fired = await ev(`(async () => {
    let n = 0;
    const orig = window.fetch;
    window.fetch = function(u, o) { if (String(u).indexOf('/api/resolve/prefetch') >= 0) n++; return orig.apply(this, arguments); };
    const s = await (await fetch('/api/search?kw=' + encodeURIComponent('晴天') + '&limit=5')).json();
    window.playSongs(s.songs.slice(0, 5), 0);
    await new Promise(r => setTimeout(r, 3000));
    window.fetch = orig;
    return n;
  })()`, true);
  ok('切歌后自动预取', Number(fired) >= 1, '调用预取 ' + fired + ' 次');

  ok('无未捕获异常', errors.length === 0, errors.slice(0, 2).join(' | '));

  ws.close();
  try { process.kill(edge.pid); } catch {}
  const bad = results.filter((x) => !x).length;
  console.log('\n' + (bad ? '❌ ' + bad + ' 项未通过' : '✅ 全部通过') + '（共 ' + results.length + ' 项）');
  setTimeout(() => process.exit(0), 300);
})();

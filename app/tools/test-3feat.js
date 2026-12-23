'use strict';
// 三项功能验证：下载记录 / 酷狗封面 / 长按选段（页面内）
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 17631;
const CDP = 9925;
const EDGE = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const ok = (n, p, e) => { results.push(p); console.log((p ? '✅' : '❌') + ' ' + n + (e ? '  → ' + e : '')); };

const get = async (p, t = 60000) => (await fetch('http://127.0.0.1:' + PORT + p, { signal: AbortSignal.timeout(t) })).json();
const post = async (p, b) =>
  (await fetch('http://127.0.0.1:' + PORT + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}), signal: AbortSignal.timeout(60000) })).json();

(async () => {
  /* ---------- 1) 下载记录接口 ---------- */
  let h = await get('/api/download/history');
  ok('下载记录接口可用', h.ok === true && Array.isArray(h.list), '共 ' + (h.list || []).length + ' 条');

  // 下载一首免费曲，验证自动入记录
  const s = await get('/api/search?kw=' + encodeURIComponent('孤勇者') + '&limit=1');
  const song = (s.songs || [])[0];
  if (song) {
    const d = await post('/api/download', { song, quality: 'standard' });
    if (d.ok) {
      h = await get('/api/download/history');
      const hit = (h.list || []).find((x) => String(x.key) === String(song.id));
      ok('下载后自动记录', !!hit, hit ? ('文件存在=' + hit.exists + ' 大小=' + Math.round((hit.size || 0) / 1024 / 1024) + 'MB') : '未找到');
    } else {
      ok('下载后自动记录', false, '下载失败：' + (d.error || ''));
    }
  }

  // 删除一条
  if (h.list && h.list.length) {
    const key = h.list[0].key;
    const r = await post('/api/download/history/remove', { keys: [key] });
    h = await get('/api/download/history');
    ok('删除记录', r.ok === true && !(h.list || []).some((x) => String(x.key) === String(key)), '剩 ' + (h.list || []).length + ' 条');
  }

  // 清空
  const c = await post('/api/download/history/clear', {});
  h = await get('/api/download/history');
  ok('清空记录', c.ok === true && (h.list || []).length === 0, '剩 ' + (h.list || []).length + ' 条');

  /* ---------- 2) 酷狗封面 ---------- */
  const cover = await fetch('http://127.0.0.1:' + PORT + '/api/kugou/cover?hash=B3A52A7A958BF0AED0EBFBA2E9A818B7&size=300', { signal: AbortSignal.timeout(30000) });
  const buf = Buffer.from(await covParse(cover));
  ok('酷狗封面接口', cover.status === 200 && /image/.test(cover.headers.get('content-type') || ''), (buf.length / 1024).toFixed(0) + 'KB ' + (cover.headers.get('content-type') || ''));

  const badCover = await fetch('http://127.0.0.1:' + PORT + '/api/kugou/cover?hash=deadbeef', { signal: AbortSignal.timeout(30000) });
  ok('取不到时返回占位图', badCover.status === 200 && /svg/.test(badCover.headers.get('content-type') || ''), badCover.headers.get('content-type') || '');

  /* ---------- 3) 页面：选段复制 + 记录弹层 ---------- */
  const edge = spawn(
    EDGE,
    ['--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(process.env.TEMP, 'cdp-3f-' + Date.now()),
      '--no-first-run', '--headless=new', '--window-size=1300,950', 'http://127.0.0.1:' + PORT + '/'],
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

  // 导航到搜索结果，模拟长按 + 拖动选段
  await ev(`window.navigate({ view: 'search', kw: '晴天' })`);
  await sleep(3000);
  const rows = await ev(`document.querySelectorAll('.song-row').length`);
  ok('搜索结果有歌曲行', Number(rows) > 0, rows + ' 行');

  if (Number(rows) > 0) {
    const lp = await ev(`(async () => {
      const row = document.querySelector('.song-row');
      const r = row.getBoundingClientRect();
      const x = r.left + 60, y = r.top + r.height / 2;
      row.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, bubbles: true, button: 0 }));
      await new Promise(r2 => setTimeout(r2, 750));           // 等长按触发
      const cls = row.classList.contains('selecting');
      row.dispatchEvent(new PointerEvent('pointermove', { clientX: x + 90, clientY: y, bubbles: true }));
      await new Promise(r2 => setTimeout(r2, 100));
      const sel = String(window.getSelection());
      row.dispatchEvent(new PointerEvent('pointerup', { clientX: x + 90, clientY: y, bubbles: true }));
      await new Promise(r2 => setTimeout(r2, 500));
      return JSON.stringify({ selecting: cls, selectionText: sel.slice(0, 30), len: sel.length });
    })()`, true);
    ok('长按进入选段模式', String(lp).includes('"selecting":true'), String(lp));
  }

  // 下载记录弹层
  await ev('window.closeModal && window.closeModal()');
  await sleep(300);
  const hist = await ev(`(async () => {
    await window.showDownloadHistory();
    await new Promise(r => setTimeout(r, 900));
    return JSON.stringify({
      has: !!document.querySelector('.dlr-list'),
      empty: (document.querySelector('.dlr-list') || {}).textContent.indexOf('还没有下载记录') >= 0
    });
  })()`, true);
  ok('下载记录弹层可打开', String(hist).includes('"has":true'), String(hist));

  await ev(`(() => { const b = document.querySelector('#modal .modal-body'); if (b) b.scrollTop = 0; })()`);
  await sleep(300);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  if (shot.result && shot.result.data) {
    const out = path.join(__dirname, '..', '..', 'shots', 'download-history.png');
    fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
    console.log('截图:', out);
  }

  ok('无未捕获异常', errors.length === 0, errors.slice(0, 2).join(' | '));

  ws.close();
  try { process.kill(edge.pid); } catch {}
  const bad = results.filter((x) => !x).length;
  console.log('\n' + (bad ? '❌ ' + bad + ' 项未通过' : '✅ 全部通过') + '（共 ' + results.length + ' 项）');
  setTimeout(() => process.exit(0), 300);
})();

async function covParse(res) {
  return await res.arrayBuffer();
}

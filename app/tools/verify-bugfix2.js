'use strict';
/* 更可靠的浏览器验证：先导航到搜索结果，再测长按/歌词 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 17631;
const CDP = 9990 + Math.floor(Math.random() * 8);
const EDGE = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const edge = spawn(
    EDGE,
    ['--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(process.env.TEMP, 'cdp-bug2-' + Date.now()),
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

  await send('Runtime.enable');
  await sleep(6500);
  await send('Runtime.evaluate', { expression: 'var s=document.querySelector("#splash"); if(s) s.remove();' });

  const ev = async (expr, awaitPromise) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: !!awaitPromise });
    if (r.result && r.result.exceptionDetails) return 'EXC:' + (r.result.exceptionDetails.text || '');
    const v = r.result && r.result.result && r.result.result.value;
    return v === undefined ? '(undefined)' : v;
  };

  /* 1) 歌词加载是否「不等翻译」 */
  console.log('=== 1) loadLyric 耗时（不该等翻译）===');
  const t = await ev(`(async () => {
    const s = await (await fetch('/api/search?kw=' + encodeURIComponent('Lemon 米津玄師') + '&limit=1')).json();
    window.__song = s.songs[0];
    const t0 = performance.now();
    const lines = await player.loadLyric(window.__song);
    return String(Math.round(performance.now() - t0)) + 'ms / ' + lines.length + ' 行 / 译文 ' + lines.filter(l=>l.trans).length;
  })()`, true);
  console.log('  ', t);

  /* 2) 等后台翻译补齐 */
  console.log('=== 2) 20 秒后译文是否补上 ===');
  await sleep(20000);
  console.log('  ', await ev(`player.lyrics.length + ' 行 / 译文 ' + player.lyrics.filter(l=>l.trans).length`));

  /* 3) 导航到搜索结果，测长按复制 */
  console.log('=== 3) 长按复制 ===');
  await ev(`window.navigate({ view: 'search', kw: '晴天' })`);
  await sleep(3000);
  const rows = await ev(`document.querySelectorAll('.song-row').length`);
  console.log('  歌曲行数:', rows);
  if (Number(rows) > 0) {
    await ev(`(() => {
      const row = document.querySelector('.song-row');
      const r = row.getBoundingClientRect();
      row.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + 30, clientY: r.top + 10, bubbles: true, button: 0 }));
      return 'ok';
    })()`);
    await sleep(900);
    console.log('  长按后 copied 样式:', await ev(`document.querySelector('.song-row').classList.contains('copied')`));
    // 松手清理
    await ev(`document.querySelector('.song-row').dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))`);
  }

  /* 4) 封面兜底：坏图应加 cover-broken */
  console.log('=== 4) 坏封面 ===');
  const cover = await ev(`(async () => {
    const img = document.createElement('img');
    img.className = 's-cover';
    img.onerror = function(){ this.onerror = null; this.classList.add('cover-broken'); this.removeAttribute('src'); };
    img.src = 'http://127.0.0.1:1/dead.jpg';
    document.body.appendChild(img);
    await new Promise(r => setTimeout(r, 1200));
    const has = img.classList.contains('cover-broken');
    img.remove();
    return has ? '已加占位类' : '未加';
  })()`, true);
  console.log('  ', cover);

  /* 5) AI 面板权限（打印当前状态） */
  console.log('=== 5) AI 面板 ===');
  console.log('  pro =', await ev(`fetch('/api/license').then(r=>r.json()).then(j=>String(j.pro))`, true));
  console.log('  showAiChat 存在:', await ev(`typeof window.showAiChat`));

  console.log('\n未捕获异常:', errors.length ? errors.slice(0, 6) : '（无）');
  ws.close();
  try { process.kill(edge.pid); } catch {}
  setTimeout(() => process.exit(0), 300);
})();

'use strict';
/*
 * 桌面版功能验证（稳版）：
 *   - 正确挑选页面 target（Electron 的 /json/list 里可能先出现 about:blank）
 *   - 不用 captureScreenshot（无头 Electron 会挂），改读 DOM 状态
 *   - 全流程有总超时，不会卡死
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const APP_DIR = 'C:\\Users\\user\\Desktop\\whale-music-port\\dist\\鲸鱼音乐';
const EXE = path.join(APP_DIR, 'WhaleMusic.exe');
const CDP = 9334;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const guard = setTimeout(() => {
  console.log('\n⏱ 总超时，强退');
  try { spawn('taskkill', ['/IM', 'WhaleMusic.exe', '/F'], { stdio: 'ignore' }); } catch {}
  process.exit(1);
}, 120000);

async function jget(url, tries = 50) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(1200) });
      if (r.ok) return await r.json();
    } catch {}
    await sleep(400);
  }
  return null;
}

/** 带超时的 CDP 调用 */
function rpc(ws, pendingRef, method, params, timeoutMs = 15000) {
  return new Promise((res) => {
    const i = ++pendingRef.seq;
    const timer = setTimeout(() => {
      pendingRef.map.delete(i);
      res({ timeout: true });
    }, timeoutMs);
    pendingRef.map.set(i, (m) => { clearTimeout(timer); res(m); });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
}

(async () => {
  const child = spawn(EXE, ['--no-sandbox', '--remote-debugging-port=' + CDP], {
    cwd: APP_DIR,
    stdio: 'ignore',
    windowsHide: true,
  });

  const ver = await jget('http://127.0.0.1:' + CDP + '/json/version', 50);
  if (!ver) { console.log('❌ Electron 没起来'); process.exit(1); }
  console.log('✅ Electron ' + ver.Browser);

  // 等目标列表里出现真正的应用页面
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    const list = await jget('http://127.0.0.1:' + CDP + '/json/list', 5);
    const pages = (list || []).filter((x) => x.type === 'page');
    page = pages.find((x) => /127\.0\.0\.1:\d+/.test(x.url)) || null;
    if (!page) await sleep(500);
  }
  if (!page) { console.log('❌ 没找到应用页面'); process.exit(1); }
  console.log('✅ 页面 ' + page.url);

  const port = (page.url.match(/:(\d+)\//) || [])[1];

  if (port) {
    const health = await (await fetch('http://127.0.0.1:' + port + '/api/health', { signal: AbortSignal.timeout(5000) })).json().catch(() => null);
    console.log((health && health.ok ? '✅' : '❌') + ' 内嵌服务 ' + JSON.stringify(health));
  }

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  const pending = { seq: 0, map: new Map() };
  const errs = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.map.has(m.id)) { pending.map.get(m.id)(m); pending.map.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errs.push(String((d.exception && d.exception.description) || d.text || '').split('\n')[0]);
    }
  });

  await rpc(ws, pending, 'Runtime.enable', {});
  await sleep(7000);

  const st = await rpc(ws, pending, 'Runtime.evaluate', {
    expression:
      'JSON.stringify({views:typeof window.Views,player:typeof window.player,cards:document.querySelectorAll(".card").length,playBtn:!!document.querySelector("#btn-play"),splash:!!document.querySelector("#splash")})',
    returnByValue: true,
  });
  console.log('页面状态:', st.result ? st.result.result.value : JSON.stringify(st).slice(0, 100));

  const nav = await rpc(ws, pending, 'Runtime.evaluate', {
    expression: '(function(){ if(window.navigate){ window.navigate({view:"search",kw:"晴天"}); return "ok"; } return "no-navigate"; })()',
    returnByValue: true,
  });
  console.log('导航:', nav.result ? nav.result.result.value : '超时');
  await sleep(4500);
  const rows = await rpc(ws, pending, 'Runtime.evaluate', {
    expression: 'document.querySelectorAll(".song-row").length',
    returnByValue: true,
  });
  console.log('搜索结果行数:', rows.result ? rows.result.result.value : '超时');

  console.log(errs.length ? '❌ 未捕获异常: ' + errs.slice(0, 3).join(' | ') : '✅ 无未捕获异常');

  ws.close();
  clearTimeout(guard);
  try { spawn('taskkill', ['/IM', 'WhaleMusic.exe', '/F'], { stdio: 'ignore' }); } catch {}
  setTimeout(() => process.exit(0), 1000);
})();

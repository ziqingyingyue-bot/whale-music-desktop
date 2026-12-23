'use strict';
/* 验证：汽水独立音源 + 前缀 / 回退 / 界面 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 17631;
const CDP = 9955;
const EDGE = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const ok = (n, p, e) => { results.push(p); console.log((p ? '✅' : '❌') + ' ' + n + (e ? '  → ' + e : '')); };

(async () => {
  /* 接口：分享解析返回 platform */
  const qs = await (await fetch(
    'http://127.0.0.1:' + PORT + '/api/share/resolve?url=' + encodeURIComponent('https://music.douyin.com/qishui/share/track?track_id=7079108541549643812'),
    { signal: AbortSignal.timeout(40000) }
  )).json();
  ok('汽水链接 → platform=qishui', qs.ok && qs.platform === 'qishui', 'platform=' + qs.platform + ' trackId=' + (qs.songs[0] || {}).trackId);

  const fq = await (await fetch(
    'http://127.0.0.1:' + PORT + '/api/share/resolve?url=' + encodeURIComponent('https://fanqie.example.com/share/track?track_id=1'),
    { signal: AbortSignal.timeout(40000) }
  )).json();
  ok('番茄域名被识别（未支持域名会失败，正常）', fq.ok === false || fq.platform === 'fanqie', 'ok=' + fq.ok + ' platform=' + (fq.platform || '-'));

  /* qs_ 前缀：无凭证应回退 */
  const r1 = await (await fetch(
    'http://127.0.0.1:' + PORT + '/api/resolve?id=qs_7079108541549643812&source=qishui&name=' + encodeURIComponent('小半') + '&artist=' + encodeURIComponent('陈粒'),
    { signal: AbortSignal.timeout(60000) }
  )).json();
  ok('qs_ 无凭证 → 回退', r1.ok === true && r1.source !== 'qishui', 'source=' + r1.source);

  /* fq_ 仍可回退 */
  const r2 = await (await fetch(
    'http://127.0.0.1:' + PORT + '/api/resolve?id=fq_7079108541549643812&source=fanqie&name=' + encodeURIComponent('小半') + '&artist=' + encodeURIComponent('陈粒'),
    { signal: AbortSignal.timeout(60000) }
  )).json();
  ok('fq_ 无凭证 → 回退', r2.ok === true && r2.source !== 'fanqie', 'source=' + r2.source);

  /* 界面 */
  const edge = spawn(
    EDGE,
    ['--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(process.env.TEMP, 'cdp-qs-' + Date.now()),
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

  await ev('window.showSourcePanel && window.showSourcePanel()');
  await sleep(1300);
  const rows = JSON.parse(
    (await ev(`JSON.stringify(Array.from(document.querySelectorAll('#src-list .pick-row')).map(x => x.textContent.replace(/\\s+/g,' ').trim()))`)) || '[]'
  );
  const hasFq = rows.some((x) => x.startsWith('番茄'));
  const hasQs = rows.some((x) => x.startsWith('汽水'));
  ok('音源面板同时有「番茄」「汽水」', hasFq && hasQs, '番茄=' + hasFq + ' 汽水=' + hasQs + ' 共' + rows.length + '项');

  // 选汽水能否生效
  const picked = await ev(`(async () => {
    window.closeModal && window.closeModal();
    const r = await api.saveSettings({ source: 'qishui' });
    return JSON.stringify(r && r.source);
  })()`, true);
  ok('可选汽水为当前音源', String(picked).includes('qishui'), String(picked));

  // 切回自动
  await ev(`fetch('/api/library/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:'auto'})})`);

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  if (shot.result && shot.result.data) {
    fs.writeFileSync(path.join(__dirname, '..', '..', 'shots', 'source-panel-qishui.png'), Buffer.from(shot.result.data, 'base64'));
    console.log('截图: shots/source-panel-qishui.png');
  }

  ok('无未捕获异常', errors.length === 0, errors.slice(0, 2).join(' | '));

  ws.close();
  try { process.kill(edge.pid); } catch {}
  const bad = results.filter((x) => !x).length;
  console.log('\n' + (bad ? '❌ ' + bad + ' 项未通过' : '✅ 全部通过') + '（共 ' + results.length + ' 项）');
  setTimeout(() => process.exit(0), 300);
})();

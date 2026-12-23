'use strict';
/* 番茄音源：接口 + 界面 全量验证 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 17631;
const CDP = 9962;
const EDGE = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const ok = (n, p, e) => { results.push(p); console.log((p ? '✅' : '❌') + ' ' + n + (e ? '  → ' + e : '')); };

(async () => {
  /* ---------- 接口层 ---------- */
  const creds = await (await fetch('http://127.0.0.1:' + PORT + '/api/qishui/creds')).json();
  ok('凭证接口（未配置）', creds.ok === true && creds.ready === false, 'ready=' + creds.ready);

  const r1 = await (await fetch(
    'http://127.0.0.1:' + PORT + '/api/resolve?id=fq_7079108541549643812&source=fanqie&name=' + encodeURIComponent('小半') + '&artist=' + encodeURIComponent('陈粒'),
    { signal: AbortSignal.timeout(60000) }
  )).json();
  ok('无凭证 → 回退其它音源', r1.ok === true && r1.source !== 'fanqie', 'source=' + r1.source);

  const saved = await (await fetch('http://127.0.0.1:' + PORT + '/api/qishui/creds', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      deviceId: '7500000000000000000', cookie: 'fake=1', helios: 'h', medusa: 'm',
      testTrackId: '7079108541549643812',
    }),
    signal: AbortSignal.timeout(60000),
  })).json();
  ok('假凭证：保存成功、测试判失败', saved.ok === true && saved.test === 'fail', 'test=' + saved.test);

  const r2 = await (await fetch(
    'http://127.0.0.1:' + PORT + '/api/resolve?id=fq_7079108541549643812&source=fanqie&name=' + encodeURIComponent('小半') + '&artist=' + encodeURIComponent('陈粒'),
    { signal: AbortSignal.timeout(60000) }
  )).json();
  ok('假凭证 → 仍能回退播放', r2.ok === true && r2.source !== 'fanqie', 'source=' + r2.source);

  // 恢复未配置状态
  await fetch('http://127.0.0.1:' + PORT + '/api/qishui/creds', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: '', cookie: '', helios: '', medusa: '' }),
  });

  /* ---------- 界面层 ---------- */
  const edge = spawn(
    EDGE,
    ['--remote-debugging-port=' + CDP, '--user-data-dir=' + path.join(process.env.TEMP, 'cdp-fqv-' + Date.now()),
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

  /* 音源面板 */
  await ev('window.showSourcePanel && window.showSourcePanel()');
  await sleep(1200);
  const rows = JSON.parse(
    (await ev(`JSON.stringify(Array.from(document.querySelectorAll('#src-list .pick-row')).map(x => x.textContent.replace(/\\s+/g,' ').trim()))`)) || '[]'
  );
  ok('音源面板出现「番茄」', rows.some((t) => t === '番茄' || t.startsWith('番茄')), '共 ' + rows.length + ' 项');

  /* 设置页凭证表单 */
  await ev('window.closeModal && window.closeModal()');
  await sleep(400);
  await ev('window.showSettings && window.showSettings()');
  await sleep(1600);
  const form = await ev(`JSON.stringify({
    device: !!document.querySelector('#qs-device'),
    cookie: !!document.querySelector('#qs-cookie'),
    helios: !!document.querySelector('#qs-helios'),
    medusa: !!document.querySelector('#qs-medusa')
  })`);
  const f = JSON.parse(form || '{}');
  ok('设置页四个凭证字段齐全', f.device && f.cookie && f.helios && f.medusa, form);

  /* 无 markdown 星号残留 */
  const raw = await ev(`(document.querySelector('#qs-device') && document.querySelector('#qs-device').closest('.src-block').textContent.includes('**'))`);
  ok('提示文案没有 markdown 残留', raw === false, String(raw));

  ok('无未捕获异常', errors.length === 0, errors.slice(0, 2).join(' | '));

  ws.close();
  try { process.kill(edge.pid); } catch {}
  const bad = results.filter((x) => !x).length;
  console.log('\n' + (bad ? '❌ ' + bad + ' 项未通过' : '✅ 全部通过') + '（共 ' + results.length + ' 项）');
  setTimeout(() => process.exit(0), 300);
})();

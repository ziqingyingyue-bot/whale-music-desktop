'use strict';
/* 打开音源选择面板并截图，确认 VIP 优选带「会员」标记 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const PORT = process.env.PORT || 17631;
const EDGE = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => fs.existsSync(p));

const CDP_PORT = 9300 + Math.floor(Math.random() * 400);
const profile = path.join(process.env.TEMP, 'cdp-src-' + Date.now());

(async () => {
  if (!EDGE) { console.error('找不到 Edge'); process.exit(1); }

  const edge = spawn(
    EDGE,
    [
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1400,900',
      '--headless=new',
      `http://127.0.0.1:${PORT}/`,
    ],
    { stdio: 'ignore', detached: true }
  );
  edge.unref();

  // 等 CDP 起来
  let wsUrl = null;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && t.url.includes(String(PORT)));
      if (page && page.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch {}
  }
  if (!wsUrl) { console.error('CDP 未就绪'); process.exit(1); }

  // Node 26 自带 WebSocket，直接用全局对象
  let ws;
  try { ws = new WebSocket(wsUrl); } catch (e) { console.error('无法连接 CDP:', e.message); process.exit(1); }

  const send = (() => {
    let id = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    });
    return (method, params) =>
      new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  })();

  await new Promise((r) => ws.addEventListener('open', r));
  await send('Runtime.enable');
  await new Promise((r) => setTimeout(r, 2500));

  // 打开音源面板
  const out = await send('Runtime.evaluate', {
    expression: `(function(){
      if (window.showSourcePanel) { window.showSourcePanel(); return 'ok'; }
      var b = document.querySelector('#btn-source');
      if (b) { b.click(); return 'clicked'; }
      return 'notfound';
    })()`,
    returnByValue: true,
  });
  console.log('打开面板:', out.result && out.result.result && out.result.result.value);
  await new Promise((r) => setTimeout(r, 1200));

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const data = shot.result && shot.result.data;
  if (data) {
    const file = path.join(__dirname, '..', '..', 'shots', 'vip-panel.png');
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    console.log('截图:', file);
  }

  // 顺便读出面板里的行，确认会员标记
  const rows = await send('Runtime.evaluate', {
    expression: `Array.from(document.querySelectorAll('#src-list .pick-row')).slice(0,4).map(function(r){ return r.textContent.replace(/\\s+/g,' ').trim(); })`,
    returnByValue: true,
  });
  console.log('前 4 行:', JSON.stringify(rows.result && rows.result.result && rows.result.result.value));

  ws.close();
  try { process.kill(edge.pid); } catch {}
  setTimeout(() => process.exit(0), 500);
})();

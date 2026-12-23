/* 验证导入歌单：链接模式（网易云）+ 文本模式 + 平台识别提示 */
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const httpJSON = (u) => new Promise((res, rej) => {
  http.get(u, (r) => { let b = ''; r.on('data', (d) => (b += d)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
});

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url); this.id = 0; this.p = new Map(); this.errs = [];
    this.ready = new Promise((r) => (this.ws.onopen = () => r()));
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.p.has(m.id)) { const { r, j } = this.p.get(m.id); this.p.delete(m.id); m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result); }
      else if (m.method === 'Runtime.exceptionThrown') this.errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    };
  }
  send(method, params = {}) { const id = ++this.id; return new Promise((r, j) => { this.p.set(id, { r, j }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500));
    return r.result.value;
  }
}

(async () => {
  const BASE = 'http://127.0.0.1:17631';
  const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ['--headless=new','--disable-gpu','--no-sandbox','--autoplay-policy=no-user-gesture-required',
     '--remote-debugging-port=9385', `--user-data-dir=${path.join(process.env.TEMP, 'edge-imp')}`, 'about:blank'],
    { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { await httpJSON('http://127.0.0.1:9385/json/version'); break; } catch { await sleep(300); } }
  const list = await httpJSON('http://127.0.0.1:9385/json/list');
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: BASE + '?nosplash=1' });
  await sleep(10000);

  const out = {};

  // 打开导入弹层
  await c.eval(`document.getElementById('btn-import').click()`);
  await sleep(800);
  out.tabs = await c.eval(`[...document.querySelectorAll('.imp-tab')].map(t => t.textContent.trim())`);

  // 1) 其他平台链接 → 应提示不支持
  await c.eval(`(() => { document.getElementById('imp-url').value = 'https://y.qq.com/n/ryqq/playlist/7011264344'; document.getElementById('imp-ok').click(); return true; })()`);
  await sleep(800);
  out.qqHint = await c.eval(`(document.getElementById('toast') || {}).textContent || ''`);

  // 2) 网易云链接 → 真导入
  await c.eval(`(() => { document.getElementById('imp-url').value = 'https://music.163.com/playlist?id=3778678'; document.getElementById('imp-ok').click(); return true; })()`);
  for (let i = 0; i < 20; i++) {
    await sleep(1000);
    const done = await c.eval(`document.getElementById('modal-root').hidden`);
    if (done) break;
  }
  out.linkImport = await c.eval(`(() => {
    const pls = [...document.querySelectorAll('.side-pl')].map(x => x.textContent.trim());
    return { playlists: pls.slice(0, 3), view: document.querySelector('.page-head h1, .page h1') ? document.querySelector('.page-head h1, .page h1').textContent.trim() : '' };
  })()`);

  // 3) 文本导入
  await c.eval(`document.getElementById('btn-import').click()`);
  await sleep(600);
  await c.eval(`(() => { document.querySelector('.imp-tab[data-mode="text"]').click(); return true; })()`);
  await sleep(300);
  await c.eval(`(() => {
    document.getElementById('imp-name').value = '文本测试单';
    document.getElementById('imp-text').value = '01. 海屿你 - 马也_Crabbit\\n起风了 - 买辣椒也用券\\n《晴天》- 周杰伦\\n\\n海屿你 - 马也_Crabbit';
    document.getElementById('imp-ok').click();
    return true;
  })()`);
  for (let i = 0; i < 15; i++) {
    await sleep(800);
    const done = await c.eval(`document.getElementById('modal-root').hidden`);
    if (done) break;
  }
  out.textImport = await c.eval(`(() => {
    const rows = document.querySelectorAll('.song-row').length;
    const names = [...document.querySelectorAll('.song-row .song-name, .song-row .nm')].slice(0, 5).map(x => x.textContent.trim());
    return { rows, names };
  })()`);

  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\E1-import.png', Buffer.from(shot.data, 'base64'));

  console.log(JSON.stringify(out, null, 2));
  console.log('异常:', JSON.stringify(c.errs.slice(0, 3)));
  edge.kill();
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });

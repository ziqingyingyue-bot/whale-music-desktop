/* 验证下载：右键 → 下载这首歌 → 面板进度 */
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const httpJSON = (u) =>
  new Promise((res, rej) => {
    http
      .get(u, (r) => {
        let b = '';
        r.on('data', (d) => (b += d));
        r.on('end', () => {
          try {
            res(JSON.parse(b));
          } catch (e) {
            rej(e);
          }
        });
      })
      .on('error', rej);
  });

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.p = new Map();
    this.errs = [];
    this.ready = new Promise((r) => (this.ws.onopen = () => r()));
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.p.has(m.id)) {
        const { r, j } = this.p.get(m.id);
        this.p.delete(m.id);
        m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result);
      } else if (m.method === 'Runtime.exceptionThrown') {
        this.errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((r, j) => {
      this.p.set(id, { r, j });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600));
    return r.result.value;
  }
}

(async () => {
  const edge = spawn(
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--remote-debugging-port=9370',
      `--user-data-dir=${path.join(process.env.TEMP, 'edge-dl')}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  for (let i = 0; i < 60; i++) {
    try {
      await httpJSON('http://127.0.0.1:9370/json/version');
      break;
    } catch {
      await sleep(300);
    }
  }
  const list = await httpJSON('http://127.0.0.1:9370/json/list');
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: 'http://127.0.0.1:17631/?nosplash=1' });
  await sleep(9000);

  const out = {};

  await c.eval(`doSearch('晴天')`);
  await sleep(4500);

  // 右键第一行
  await c.eval(`(() => {
    const row = document.querySelector('.song-row');
    const r = row.getBoundingClientRect();
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.left + 60, clientY: r.top + 20 }));
    return true;
  })()`);
  await sleep(600);
  out.menuHasDownload = await c.eval(
    `[...document.querySelectorAll('#ctx-menu .ctx-item')].some(b => b.textContent.includes('下载'))`
  );

  // 点「下载这首歌」
  await c.eval(`(() => {
    const btn = [...document.querySelectorAll('#ctx-menu .ctx-item')].find(b => b.textContent.includes('下载'));
    if (btn) btn.click();
    return !!btn;
  })()`);
  await sleep(1500);
  out.panel = await c.eval(`(() => {
    const p = document.getElementById('dl-panel');
    return {
      visible: !p.hidden,
      title: document.getElementById('dl-title').textContent,
      meta: document.getElementById('dl-meta').textContent,
      items: document.querySelectorAll('.dl-item').length
    };
  })()`);

  // 等下载完
  for (let i = 0; i < 20; i++) {
    await sleep(1000);
    const running = await c.eval(`document.getElementById('dl-title').textContent.includes('正在下载')`);
    if (!running) break;
  }
  out.final = await c.eval(`(() => ({
    title: document.getElementById('dl-title').textContent,
    meta: document.getElementById('dl-meta').textContent,
    fill: document.getElementById('dl-fill').style.width,
    firstItem: (document.querySelector('.dl-item .st') || {}).textContent || ''
  }))()`);

  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\B1-download.png', Buffer.from(shot.data, 'base64'));

  console.log(JSON.stringify(out, null, 2));
  console.log('页面异常:', JSON.stringify(c.errs.slice(0, 3)));

  edge.kill();
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});

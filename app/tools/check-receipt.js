/* 验证：回执能在会员页找回 */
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
    this.ready = new Promise((r) => (this.ws.onopen = () => r()));
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.p.has(m.id)) {
        const { r, j } = this.p.get(m.id);
        this.p.delete(m.id);
        m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result);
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
      '--remote-debugging-port=9361',
      `--user-data-dir=${path.join(process.env.TEMP, 'edge-rcpt')}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  for (let i = 0; i < 60; i++) {
    try {
      await httpJSON('http://127.0.0.1:9361/json/version');
      break;
    } catch {
      await sleep(300);
    }
  }
  const list = await httpJSON('http://127.0.0.1:9361/json/list');
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: 'http://127.0.0.1:17631/?nosplash=1' });
  await sleep(9000);

  await c.eval(`document.querySelector('.nav-item[data-view="mine"]').click()`);
  await sleep(1200);
  await c.eval(`document.getElementById('member-open').click()`);
  await sleep(1000);

  const out = await c.eval(`(() => {
    const pre = document.querySelector('#inv-out pre.receipt');
    return {
      quota: document.getElementById('inv-quota').textContent,
      hasReceipt: !!pre,
      receiptHead: pre ? pre.textContent.split('\\n').slice(0, 3).join(' / ') : ''
    };
  })()`);
  console.log(JSON.stringify(out, null, 2));

  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\99-receipt.png', Buffer.from(shot.data, 'base64'));

  edge.kill();
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});

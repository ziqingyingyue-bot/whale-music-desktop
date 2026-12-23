/* 验证关于页：新邮箱、支付宝收款码、文字可选中复制 */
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
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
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
      '--remote-debugging-port=9353',
      `--user-data-dir=${path.join(process.env.TEMP, 'edge-about')}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  for (let i = 0; i < 60; i++) {
    try {
      await httpJSON('http://127.0.0.1:9353/json/version');
      break;
    } catch {
      await sleep(300);
    }
  }
  const list = await httpJSON('http://127.0.0.1:9353/json/list');
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 940,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await c.send('Page.navigate', { url: (process.env.APP_URL || 'http://127.0.0.1:17631/') + '?nosplash=1' });
  await sleep(9000);

  await c.eval("document.getElementById('btn-about').click()");
  await sleep(1200);

  const info = await c.eval(`(() => {
    const body = document.querySelector('.about-body');
    const thanks = body.querySelector('.about-thanks');
    const modal = document.querySelector('.modal');
    const tRect = thanks ? thanks.getBoundingClientRect() : null;
    const mRect = modal.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    const qr = body.querySelector('.qr-box img');
    const rows = [...body.querySelectorAll('.copy-row')].map((r) => r.querySelector('.copy-val').textContent);
    return {
      email: rows.find((t) => t.includes('@')),
      rows,
      qrSrc: qr.getAttribute('src'),
      qrLoaded: qr.complete && qr.naturalWidth > 0,
      qrSize: qr.naturalWidth + 'x' + qr.naturalHeight,
      selectable: getComputedStyle(body.querySelector('.about-text')).userSelect,
      copyable: getComputedStyle(body.querySelector('.copy-val')).userSelect,
      thanksText: thanks ? thanks.textContent.trim() : null,
      thanksVisible: tRect ? tRect.bottom <= mRect.bottom - 4 : false,
      thanksTop: tRect ? Math.round(tRect.top) : null,
      modalBottom: Math.round(mRect.bottom),
      bodyScrollable: bodyRect.height < body.scrollHeight
    };
  })()`);
  console.log(JSON.stringify(info, null, 2));

  // 模拟点击复制
  const copied = await c.eval(`(async () => {
    const row = document.querySelector('.copy-row[data-copy="contact@example.com"]');
    row.click();
    await new Promise(r => setTimeout(r, 400));
    try { return await navigator.clipboard.readText(); } catch (e) { return 'clipboard-denied:' + e.message; }
  })()`);
  console.log('点击后剪贴板:', copied);

  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(
    'C:\\Users\\user\\Desktop\\whale-music-port\\shots\\91-about-new.png',
    Buffer.from(shot.data, 'base64')
  );
  edge.kill();
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});



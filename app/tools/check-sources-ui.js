/* 检查设置里的音源脚本列表与音源切换按钮 */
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
  async shot(file) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  }
}

(async () => {
  const edge = spawn(
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--remote-debugging-port=9351',
      `--user-data-dir=${path.join(process.env.TEMP, 'edge-srcui')}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  for (let i = 0; i < 60; i++) {
    try {
      await httpJSON('http://127.0.0.1:9351/json/version');
      break;
    } catch {
      await sleep(300);
    }
  }
  const list = await httpJSON('http://127.0.0.1:9351/json/list');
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
  await c.send('Page.navigate', { url: 'http://127.0.0.1:17631/?nosplash=1' });
  await sleep(10000);

  console.log('音源按钮提示:', await c.eval("document.getElementById('btn-source').title"));

  // 点开设置
  await c.eval("document.getElementById('btn-settings').click()");
  await sleep(1500);
  const info = await c.eval(`(() => {
    const items = [...document.querySelectorAll('.src-item')];
    return {
      count: items.length,
      ready: items.filter((i) => !i.classList.contains('bad')).length,
      first: items.slice(0, 3).map((i) => i.querySelector('.src-name').textContent),
      toggles: document.querySelectorAll('.src-toggle').length
    };
  })()`);
  console.log('设置里的脚本:', JSON.stringify(info));
  await c.shot(path.join('C:\\Users\\user\\Desktop\\whale-music-port\\shots', '90-settings-sources.png'));

  // 关闭设置，切换音源按钮看是否出现脚本名
  await c.eval('closeModal()');
  const names = [];
  for (let i = 0; i < 6; i++) {
    await c.eval("document.getElementById('btn-source').click()");
    await sleep(200);
    names.push(await c.eval("document.getElementById('btn-source').textContent"));
  }
  console.log('音源按钮循环:', names.join(' → '));

  edge.kill();
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});

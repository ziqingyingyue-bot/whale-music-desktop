/* 验证图片放大：点击收款码 → 放大层出现 → 点图片切换倍率 → Esc/点空白关闭 */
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
      '--remote-debugging-port=9354',
      `--user-data-dir=${path.join(process.env.TEMP, 'edge-viewer')}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  for (let i = 0; i < 60; i++) {
    try {
      await httpJSON('http://127.0.0.1:9354/json/version');
      break;
    } catch {
      await sleep(300);
    }
  }
  const list = await httpJSON('http://127.0.0.1:9354/json/list');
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

  const out = {};

  await c.eval("document.getElementById('btn-about').click()");
  await sleep(1200);

  // 点收款码
  await c.eval("document.querySelector('.qr-box img.zoomable').click()");
  await sleep(800);
  out.afterClick = await c.eval(`(() => {
    const v = document.getElementById('viewer');
    const img = document.getElementById('viewer-img');
    const r = img.getBoundingClientRect();
    return {
      visible: !v.hidden,
      src: img.getAttribute('src'),
      loaded: img.complete && img.naturalWidth > 0,
      displayW: Math.round(r.width),
      displayH: Math.round(r.height),
      scale: img.style.transform,
      tip: document.getElementById('viewer-tip').textContent
    };
  })()`);

  // 放大态截图（1x 适配屏幕）
  {
    const s1 = await c.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\95-viewer-1x.png', Buffer.from(s1.data, 'base64'));
  }

  // 点图片 → 2 倍
  await c.eval("document.getElementById('viewer-img').click()");
  await sleep(400);
  out.afterZoomClick = await c.eval(`(() => {
    const img = document.getElementById('viewer-img');
    return { scale: img.style.transform, tip: document.getElementById('viewer-tip').textContent };
  })()`);

  // 截图（放大态）
  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(
    'C:\\Users\\user\\Desktop\\whale-music-port\\shots\\94-viewer.png',
    Buffer.from(shot.data, 'base64')
  );

  // Esc 关闭
  await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(500);
  out.afterEsc = await c.eval(`({ viewerHidden: document.getElementById('viewer').hidden, modalOpen: !document.getElementById('modal-root').hidden })`);

  // 再开一次，点空白关闭
  await c.eval("document.querySelector('.qr-box img.zoomable').click()");
  await sleep(500);
  await c.eval("document.getElementById('viewer').click()");
  await sleep(400);
  out.afterBackdropClick = await c.eval(`document.getElementById('viewer').hidden`);

  // 头像也能放大
  await c.eval("document.querySelector('.about-hero img.zoomable').click()");
  await sleep(600);
  out.avatar = await c.eval(`({
    visible: !document.getElementById('viewer').hidden,
    src: document.getElementById('viewer-img').getAttribute('src')
  })`);

  console.log(JSON.stringify(out, null, 2));
  edge.kill();
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});


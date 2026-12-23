/* 验证本地歌单「全部下载」按钮 + 默认下载目录 */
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
  const BASE = process.env.APP_URL || 'http://127.0.0.1:17631';

  // 建一个只有 1 首歌的本地歌单
  const pl = await (await fetch(BASE + '/api/playlist/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '下载测试单' }),
  })).json();
  await fetch(BASE + '/api/playlist/add', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: pl.id,
      songs: [{ id: '1973665667', name: '海屿你', artist: '马也_Crabbit', album: '海屿你' }],
    }),
  });

  const edge = spawn(
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--remote-debugging-port=9371',
      `--user-data-dir=${path.join(process.env.TEMP, 'edge-dl2')}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  for (let i = 0; i < 60; i++) {
    try {
      await httpJSON('http://127.0.0.1:9371/json/version');
      break;
    } catch {
      await sleep(300);
    }
  }
  const list = await httpJSON('http://127.0.0.1:9371/json/list');
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: BASE + '?nosplash=1' });
  await sleep(9000);

  const out = {};

  // 打开本地歌单
  await c.eval(`(() => {
    const li = document.querySelector('.side-pl');
    if (li) li.click();
    return !!li;
  })()`);
  await sleep(2000);
  out.onLocalPlaylist = await c.eval(
    `!!document.getElementById('lpl-download')`
  );

  // 点全部下载
  await c.eval(`document.getElementById('lpl-download').click()`);
  await sleep(1500);
  out.panel = await c.eval(`(() => ({
    visible: !document.getElementById('dl-panel').hidden,
    title: document.getElementById('dl-title').textContent
  }))()`);

  for (let i = 0; i < 25; i++) {
    await sleep(1000);
    const running = await c.eval(`document.getElementById('dl-title').textContent.includes('正在下载')`);
    if (!running) break;
  }
  out.final = await c.eval(`(() => ({
    title: document.getElementById('dl-title').textContent,
    meta: document.getElementById('dl-meta').textContent
  }))()`);

  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\B2-download-playlist.png', Buffer.from(shot.data, 'base64'));

  console.log(JSON.stringify(out, null, 2));
  console.log('异常:', JSON.stringify(c.errs.slice(0, 3)));
  edge.kill();
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});

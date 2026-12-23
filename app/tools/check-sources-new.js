/* 验证酷狗/酷我：音源下拉 + 实际播放 */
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
  const BASE = 'http://127.0.0.1:17631';
  const edge = spawn(
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--autoplay-policy=no-user-gesture-required',
      '--remote-debugging-port=9376',
      `--user-data-dir=${path.join(process.env.TEMP, 'edge-src2')}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  for (let i = 0; i < 60; i++) {
    try {
      await httpJSON('http://127.0.0.1:9376/json/version');
      break;
    } catch {
      await sleep(300);
    }
  }
  const list = await httpJSON('http://127.0.0.1:9376/json/list');
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: BASE + '?nosplash=1' });
  await sleep(9000);

  const out = {};

  // 音源下拉循环一遍，看有哪些
  out.sources = await c.eval(`(() => {
    const seen = new Set();
    for (let i = 0; i < 12; i++) {
      const t = document.getElementById('btn-source').textContent.trim();
      seen.add(t);
      document.getElementById('btn-source').click();
    }
    return [...seen];
  })()`);

  // 切到酷狗
  await c.eval(`(async () => {
    await fetch('/api/settings', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ source: 'kugou' }) });
    location.reload();
    return true;
  })()`);
  await sleep(9000);

  // 搜歌并播放
  await c.eval(`doSearch('海屿你')`);
  await sleep(4500);
  await c.eval(`(() => { const row = document.querySelector('.song-row'); if (row) row.click(); return !!row; })()`);
  await sleep(7000);

  out.play = await c.eval(`(() => {
    const a = document.querySelector('audio');
    return {
      src: a && a.src ? a.src.slice(0, 40) : '',
      readyState: a ? a.readyState : -1,
      currentTime: a ? Math.round(a.currentTime * 10) / 10 : -1,
      paused: a ? a.paused : true,
      badge: document.getElementById('btn-source').textContent.trim()
    };
  })()`);

  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\C1-sources.png', Buffer.from(shot.data, 'base64'));

  console.log(JSON.stringify(out, null, 2));
  console.log('异常:', JSON.stringify(c.errs.slice(0, 3)));
  edge.kill();
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});

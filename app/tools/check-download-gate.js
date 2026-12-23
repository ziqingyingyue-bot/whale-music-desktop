/* 验证下载的会员门槛：免费态拦截、会员态可用 */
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

async function openPage(port, udd) {
  const edge = spawn(
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${path.join(process.env.TEMP, udd)}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  for (let i = 0; i < 60; i++) {
    try {
      await httpJSON(`http://127.0.0.1:${port}/json/version`);
      break;
    } catch {
      await sleep(300);
    }
  }
  const list = await httpJSON(`http://127.0.0.1:${port}/json/list`);
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: 'http://127.0.0.1:17631/?nosplash=1' });
  await sleep(9000);
  return { c, edge };
}

(async () => {
  const BASE = 'http://127.0.0.1:17631';
  const out = {};

  /* ---------- 免费态 ---------- */
  const { c, edge } = await openPage(9373, 'edge-dlfree');

  await c.eval(`doSearch('晴天')`);
  await sleep(4500);
  await c.eval(`(() => {
    const row = document.querySelector('.song-row');
    const r = row.getBoundingClientRect();
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.left + 60, clientY: r.top + 20 }));
    return true;
  })()`);
  await sleep(600);
  out.menuLabel = await c.eval(
    `([...document.querySelectorAll('#ctx-menu .ctx-item')].find(b => b.textContent.includes('下载')) || {}).textContent || ''`
  );

  await c.eval(`(() => {
    const btn = [...document.querySelectorAll('#ctx-menu .ctx-item')].find(b => b.textContent.includes('下载'));
    if (btn) btn.click();
    return true;
  })()`);
  await sleep(1200);

  out.free = await c.eval(`(() => ({
    paywallOpen: !document.getElementById('modal-root').hidden,
    modalTitle: (document.querySelector('.member-hero h2') || {}).textContent || '',
    dlPanelHidden: document.getElementById('dl-panel').hidden,
    perkHasDownload: [...document.querySelectorAll('.perk-list li')].some(li => li.textContent.includes('下载'))
  }))()`);

  // 服务端也拦
  out.serverFree = await c.eval(`(async () => {
    const r = await fetch('/api/download', { method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ song: { id:'2668397359', name:'x', artist:'y' } }) });
    return await r.json();
  })()`);

  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\B3-download-gate.png', Buffer.from(shot.data, 'base64'));
  edge.kill();

  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});

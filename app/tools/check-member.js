/* 验证会员：免费态限制、激活流程、激活后解锁 */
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
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1200));
    return r.result.value;
  }
}

(async () => {
  const CODE = process.env.LICENSE_CODE || '';
  const edge = spawn(
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--remote-debugging-port=9356',
      `--user-data-dir=${path.join(process.env.TEMP, 'edge-member')}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  for (let i = 0; i < 60; i++) {
    try {
      await httpJSON('http://127.0.0.1:9356/json/version');
      break;
    } catch {
      await sleep(300);
    }
  }
  const list = await httpJSON('http://127.0.0.1:9356/json/list');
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

  // 免费态：我的页面会员条
  await c.eval("document.querySelector('.nav-item[data-view=\"mine\"]').click()");
  await sleep(1500);
  out.strip = await c.eval(`(() => {
    const s = document.getElementById('member-strip');
    if (!s) return null;
    return {
      tag: s.querySelector('.member-tag').textContent,
      sub: s.querySelector('.member-sub').textContent,
      btn: s.querySelector('#member-open').textContent
    };
  })()`);

  // 点开会员弹层，看特权锁定情况
  await c.eval("document.getElementById('member-open').click()");
  await sleep(1000);
  out.modal = await c.eval(`(() => {
    const list = [...document.querySelectorAll('.perk-list li')];
    return {
      title: document.querySelector('.member-hero h2').textContent,
      locked: list.filter(li => li.querySelector('.lock')).length,
      perks: list.map(li => li.textContent.trim().slice(0, 20)),
      hasActInput: !!document.getElementById('act-code'),
      buyQr: !!document.querySelector('.buy-box img')
    };
  })()`);
  const shot1 = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\96-member-free.png', Buffer.from(shot1.data, 'base64'));

  // 未激活时切无损 → 应该被拦下并再次弹出会员
  await c.eval('closeModal()');
  await sleep(400);
  await c.eval("document.getElementById('btn-quality').click()"); // standard → higher
  await sleep(300);
  await c.eval("document.getElementById('btn-quality').click()"); // higher → lossless（应被拦截）
  await sleep(900);
  out.gate = await c.eval(`(() => ({
    qualityLabel: document.getElementById('btn-quality').textContent,
    playerQuality: window.player.quality,
    modalOpen: !document.getElementById('modal-root').hidden,
    modalTitle: document.querySelector('.member-hero h2') ? document.querySelector('.member-hero h2').textContent : ''
  }))()`);

  // 激活
  if (CODE) {
    await c.eval(`document.getElementById('act-code').value = ${JSON.stringify(CODE)}`);
    await c.eval("document.getElementById('act-ok').click()");
    await sleep(2000);
    out.activate = await c.eval(`(() => ({
      tip: document.getElementById('act-tip').textContent.trim(),
      tipClass: document.getElementById('act-tip').className
    }))()`);
    await c.eval('closeModal()');
    await sleep(800);
    out.after = await c.eval(`(() => {
      const s = document.getElementById('member-strip');
      return s ? { tag: s.querySelector('.member-tag').textContent, sub: s.querySelector('.member-sub').textContent } : null;
    })()`);
    // 激活后切无损应成功
    await c.eval("document.getElementById('btn-quality').click()");
    await sleep(600);
    out.qualityAfterPro = await c.eval(`({ label: document.getElementById('btn-quality').textContent, q: window.player.quality })`);
    // 服务器端状态
    out.server = await c.eval(`(async () => await (await fetch('/api/license')).json())()`);
  }

  console.log(JSON.stringify(out, null, 2));
  edge.kill();
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});


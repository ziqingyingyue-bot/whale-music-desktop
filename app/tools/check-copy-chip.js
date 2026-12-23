/* 验证：会员页 QQ 号/群号可点击复制（用真实鼠标事件拿用户激活） */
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
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result.value;
  }
}

(async () => {
  const BASE = 'http://127.0.0.1:17631';
  const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ['--headless=new','--disable-gpu','--no-sandbox','--autoplay-policy=no-user-gesture-required',
     '--remote-debugging-port=9391', `--user-data-dir=${path.join(process.env.TEMP, 'edge-copy2')}`, 'about:blank'],
    { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { await httpJSON('http://127.0.0.1:9391/json/version'); break; } catch { await sleep(300); } }
  const list = await httpJSON('http://127.0.0.1:9391/json/list');
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: BASE + '?nosplash=1' });
  await sleep(10000);

  const out = {};

  await c.eval(`document.querySelector('.nav-item[data-view="mine"]').click()`);
  await sleep(1000);
  await c.eval(`document.getElementById('member-open').click()`);
  await sleep(1000);

  out.chips = await c.eval(`[...document.querySelectorAll('#modal [data-copy-chip]')].map(el => ({
    text: el.textContent.trim(),
    cursor: getComputedStyle(el).cursor,
    underline: getComputedStyle(el).borderBottomStyle
  }))`);

  const clickChip = async (idx) => {
    const box = await c.eval(`(() => {
      const el = document.querySelectorAll('#modal [data-copy-chip]')[${idx}];
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!box) return false;
    await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
    await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    return true;
  };

  // 第 0 个通常排在邮箱之前？按内容判断顺序
  const order = await c.eval(`[...document.querySelectorAll('#modal [data-copy-chip]')].map(e => e.getAttribute('data-copy-chip'))`);
  const emailIdx = order.findIndex((s) => String(s).includes('@'));
  const groupIdx = order.findIndex((s) => /^\\d+$/.test(String(s)));

  // 只点群号
  await sleep(900);
  out.afterEmail = {
    toast: await c.eval(`[...document.querySelectorAll('#toast-wrap .toast')].map(t=>t.textContent).join(' | ')`),
    clipboard: await c.eval(`navigator.clipboard.readText().catch(() => '(读不到)')`),
  };

  await clickChip(groupIdx);
  await sleep(700);
  out.afterGroup = {
    toast: await c.eval(`[...document.querySelectorAll('#toast-wrap .toast')].map(t=>t.textContent).join(' | ')`),
    clipboard: await c.eval(`navigator.clipboard.readText().catch(() => '(读不到)')`),
  };

  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\F1-copy.png', Buffer.from(shot.data, 'base64'));

  console.log(JSON.stringify(out, null, 2));
  console.log('异常:', JSON.stringify(c.errs.slice(0, 3)));
  edge.kill();
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });

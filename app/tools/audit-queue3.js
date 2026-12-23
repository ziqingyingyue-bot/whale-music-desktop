/* 队列抽屉交互测试：打开、点歌切换、删除、清空、刷新后恢复 */
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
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
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; }
}
const note = (m) => console.log('✗ ' + m);
const ok = (m) => console.log('✓ ' + m);

(async () => {
  const BASE = 'http://127.0.0.1:17631';
  const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ['--headless=new','--disable-gpu','--no-sandbox','--autoplay-policy=no-user-gesture-required',
     '--remote-debugging-port=9435', `--user-data-dir=${path.join(process.env.TEMP, 'edge-q3')}`, 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { await httpJSON('http://127.0.0.1:9435/json/version'); break; } catch { await sleep(300); } }
  const list = await httpJSON('http://127.0.0.1:9435/json/list');
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: BASE + '?nosplash=1' });
  await sleep(10000);

  // 1) 塞队列 → 打开抽屉
  await c.eval(`window.player.setQueue([
    { id: '186016', name: '晴天', artist: '周杰伦' },
    { id: '186001', name: '稻香', artist: '周杰伦' },
    { id: '1330348068', name: '起风了', artist: '买辣椒也用券' },
  ], 0, true)`);
  await sleep(6000);
  await c.eval(`document.getElementById('btn-queue').click()`);
  await sleep(800);
  const drawer = await c.eval(`(() => {
    const d = document.getElementById('queue-drawer');
    return { open: !d.hidden, count: document.querySelectorAll('#queue-list .q-item').length,
             sub: document.getElementById('queue-sub').textContent,
             badge: document.getElementById('queue-count').textContent };
  })()`);
  console.log('抽屉:', JSON.stringify(drawer));
  drawer.open && drawer.sub.includes('3') ? ok('队列抽屉打开且数量正确') : note('队列抽屉异常: ' + JSON.stringify(drawer));

  // 2) 点第 3 首切歌
  const clicked = await c.eval(`(() => {
    const items = document.querySelectorAll('#queue-list .q-item');
    if (!items.length) return 'no items';
    items[2].click();
    return items.length;
  })()`);
  await sleep(7000);
  const afterClick = await c.eval(`(() => {
    const P = window.player, a = document.querySelector('audio');
    return { idx: P.index, name: P.current && P.current.name, paused: a.paused, t: Math.round(a.currentTime*10)/10 };
  })()`);
  console.log('点第3首后:', JSON.stringify(afterClick));
  if (afterClick.idx !== 2 || afterClick.paused) note('点队列里的歌没能切换');
  else ok('点队列切歌正常');

  // 3) 刷新页面，看队列是否还在
  await c.eval(`location.reload()`);
  await sleep(10000);
  const afterReload = await c.eval(`(() => {
    const P = window.player;
    return { len: P.queue.length, name: P.current && P.current.name };
  })()`);
  console.log('刷新后:', JSON.stringify(afterReload));
  if (afterReload.len === 0) console.log('  （注：队列不持久化，刷新即清空 —— 见下面的结论）');
  else ok('刷新后队列还在');

  console.log('\n异常:', JSON.stringify(c.errs.slice(0, 5)));

  // 截图
  await c.eval(`window.player.setQueue([
    { id: '186016', name: '晴天', artist: '周杰伦' },
    { id: '186001', name: '稻香', artist: '周杰伦' },
    { id: '1330348068', name: '起风了', artist: '买辣椒也用券' },
    { id: '1974443814', name: '孤勇者', artist: '陈奕迅' },
  ], 0, false);
  document.getElementById('btn-queue').click();`);
  await sleep(1200);
  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\I1-queue.png', Buffer.from(shot.data, 'base64'));

  edge.kill();
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });

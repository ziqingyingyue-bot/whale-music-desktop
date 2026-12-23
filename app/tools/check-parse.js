/* 文本解析规则验证（直接调用页面里的 parseTextSongs） */
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const httpJSON = (u) => new Promise((res, rej) => {
  http.get(u, (r) => { let b = ''; r.on('data', (d) => (b += d)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
});
class CDP {
  constructor(url) {
    this.ws = new WebSocket(url); this.id = 0; this.p = new Map();
    this.ready = new Promise((r) => (this.ws.onopen = () => r()));
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && this.p.has(m.id)) { const { r, j } = this.p.get(m.id); this.p.delete(m.id); m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result); } };
  }
  send(method, params = {}) { const id = ++this.id; return new Promise((r, j) => { this.p.set(id, { r, j }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; }
}
(async () => {
  const BASE = 'http://127.0.0.1:17631';
  const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port=9405',
     `--user-data-dir=${path.join(process.env.TEMP, 'edge-parse2')}`, 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { await httpJSON('http://127.0.0.1:9405/json/version'); break; } catch { await sleep(300); } }
  const list = await httpJSON('http://127.0.0.1:9405/json/list');
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Page.navigate', { url: BASE + '?nosplash=1' });
  await sleep(9000);

  const cases = [
    '01. 海屿你 - 马也_Crabbit',
    '海屿你-马也_Crabbit',
    '《晴天》- 周杰伦',
    '起风了',
    '7-11便利店',
    'A-Lin',
    '孤勇者 - 陈奕迅 - 额外字段',
    '   ',
    '夜曲-周杰伦',
    'Shape of You - Ed Sheeran',
  ];
  const out = await c.eval(`(() => {
    const lines = ${JSON.stringify(cases)};
    return lines.map(l => {
      const r = window.parseTextSongs(l);
      return { input: l, count: r.length, songs: r.map(s => s.name + ' / ' + (s.artist || '-')) };
    });
  })()`);
  for (const r of out) console.log(JSON.stringify(r));
  edge.kill();
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });

/* 直接核对导入结果：服务端 library + 页面侧栏 */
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
const ok = (m) => console.log('✓ ' + m);
const bad = (m) => console.log('✗ ' + m);

(async () => {
  const B = 'http://127.0.0.1:17631';
  // 清空已有歌单
  const lib0 = await (await fetch(B + '/api/library')).json();
  for (const p of lib0.playlists || []) {
    await fetch(B + '/api/playlist/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: p.id }) });
  }

  const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port=9469',
     `--user-data-dir=${path.join(process.env.TEMP, 'edge-li2')}`, 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { await httpJSON('http://127.0.0.1:9469/json/version'); break; } catch { await sleep(300); } }
  const list = await httpJSON('http://127.0.0.1:9469/json/list');
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: B + '?nosplash=1' });
  await sleep(10000);

  const doImport = async (url) => {
    await c.eval(`(() => { document.querySelectorAll('[data-close]').forEach(b=>b.click()); return true; })()`);
    await sleep(300);
    await c.eval(`document.getElementById('btn-import').click()`);
    await sleep(600);
    await c.eval(`document.getElementById('imp-url').value = ${JSON.stringify(url)}; document.getElementById('imp-ok').click(); true`);
    let toast = '';
    for (let i = 0; i < 40; i++) {
      await sleep(500);
      toast = await c.eval(`[...document.querySelectorAll('#toast-wrap .toast')].map(t=>t.textContent).join(' | ')`);
      if (/已导入|失败|需要登录|检查/.test(toast)) break;
    }
    const lib = await (await fetch(B + '/api/library')).json();
    return { toast, playlists: (lib.playlists || []).map((p) => p.name + ':' + p.songs.length) };
  };

  const kg = await doImport('https://www.kugou.com/yy/special/single/2368029.html');
  console.log('酷狗:', JSON.stringify(kg));
  kg.playlists.some((p) => /:30$/.test(p)) ? ok('酷狗歌单 30 首入库') : bad('酷狗导入失败');

  const ne = await doImport('https://music.163.com/playlist?id=3778678');
  console.log('网易云:', JSON.stringify(ne));
  ne.playlists.some((p) => p.startsWith('热歌榜')) ? ok('网易云歌单入库') : bad('网易云导入失败');

  const qq = await doImport('https://y.qq.com/n/ryqq/playlist/7011264344');
  console.log('QQ:', JSON.stringify(qq));
  /需要登录/.test(qq.toast) ? ok('QQ 提示准确') : bad('QQ 提示不对');

  const kuwo = await doImport('https://www.kuwo.cn/playlist_detail/3170369961');
  console.log('酷我:', JSON.stringify(kuwo));

  const migu = await doImport('https://music.migu.cn/v3/music/playlist/1074064652');
  console.log('咪咕:', JSON.stringify(migu));

  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\K1-import.png', Buffer.from(shot.data, 'base64'));
  console.log('异常:', JSON.stringify(c.errs.slice(0, 3)));
  edge.kill();
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });

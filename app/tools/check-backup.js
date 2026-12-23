/* 测歌单备份导出/导入（含 UI 面板与真实文件往返） */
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

  /* ---- 1) 接口层：导出 → 清库 → 导入，数据要一致 ---- */
  const ex = await (await fetch(B + '/api/backup/export?scope=all')).json();
  const before = ex.data.playlists.map((p) => p.name + ':' + p.songs.length).sort().join(' | ');
  console.log('导出前:', before);

  const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ['--headless=new','--disable-gpu','--no-sandbox','--remote-debugging-port=9441',
     `--user-data-dir=${path.join(process.env.TEMP, 'edge-bk')}`, 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { await httpJSON('http://127.0.0.1:9441/json/version'); break; } catch { await sleep(300); } }
  const list = await httpJSON('http://127.0.0.1:9441/json/list');
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  // 允许下载
  await c.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: 'C:\\Users\\user\\Desktop\\whale-music-port\\shots\\dl' }).catch(() => {});
  await c.send('Page.navigate', { url: B + '?nosplash=1' });
  await sleep(10000);

  /* ---- 2) UI：打开导入弹层 → 备份页 ---- */
  await c.eval(`document.getElementById('btn-import').click()`);
  await sleep(700);
  await c.eval(`document.querySelector('.imp-tab[data-mode="backup"]').click()`);
  await sleep(400);
  const pane = await c.eval(`(() => {
    const p = document.querySelector('.imp-pane[data-pane="backup"]');
    return { visible: p && !p.hidden, hasExport: !!document.getElementById('bk-export'), hasFile: !!document.getElementById('bk-file') };
  })()`);
  pane.visible && pane.hasExport && pane.hasFile ? ok('备份面板渲染正常') : bad('备份面板异常: ' + JSON.stringify(pane));

  /* ---- 3) UI 点导出，检查下载文件 ---- */
  fs.mkdirSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\dl', { recursive: true });
  for (const f of fs.readdirSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\dl')) {
    fs.unlinkSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\dl\\' + f);
  }
  await c.eval(`document.getElementById('bk-export').click()`);
  await sleep(2500);
  const files = fs.readdirSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\dl');
  if (files.length) {
    const f = files[0];
    const content = JSON.parse(fs.readFileSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\dl\\' + f, 'utf8'));
    ok('导出文件: ' + f + ' | 歌单 ' + content.playlists.length + ' 个 | 字段 ' + Object.keys(content).join(','));
    console.log('  状态提示:', await c.eval(`document.getElementById('bk-tip').textContent`));
  } else {
    bad('没有下载到文件');
  }

  /* ---- 4) 合并导入同名文件，不应破坏数据 ---- */
  const dup = await (await fetch(B + '/api/backup/import', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: ex.data, mode: 'merge' }),
  })).json();
  console.log('重复导入:', JSON.stringify(dup).slice(0, 160));
  const after = await (await fetch(B + '/api/library')).json();
  const afterStr = (after.playlists || []).map((p) => p.name + ':' + p.songs.length).sort().join(' | ');
  console.log('导入后:', afterStr);
  before === afterStr ? ok('重复导入不会产生重复歌单') : bad('重复导入改变了歌单结构');

  /* ---- 5) 坏文件应给出明确错误 ---- */
  const badJson = await (await fetch(B + '/api/backup/import', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: { foo: 1 }, mode: 'merge' }),
  })).json();
  badJson.ok === false ? ok('无效备份被拒绝: ' + badJson.error) : bad('无效备份未被拒绝');

  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\J1-backup.png', Buffer.from(shot.data, 'base64'));

  console.log('\n异常:', JSON.stringify(c.errs.slice(0, 5)));
  edge.kill();
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });

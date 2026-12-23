/* 桌宠端到端：开桌宠 → 播放 → 状态同步 → 点击指令 → 关闭 */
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
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) return { __err: r.exceptionDetails.exception?.description }; return r.result.value; }
}
const ok = (m) => console.log('✓ ' + m);
const bad = (m) => console.log('✗ ' + m);

const B = process.argv[2] || 'http://127.0.0.1:17631';

(async () => {
  const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ['--headless=new','--disable-gpu','--no-sandbox','--autoplay-policy=no-user-gesture-required','--remote-debugging-port=9531',
     `--user-data-dir=${path.join(process.env.TEMP, 'edge-pet-' + Date.now())}`, 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { await httpJSON('http://127.0.0.1:9531/json/version'); break; } catch { await sleep(300); } }
  const list = await httpJSON('http://127.0.0.1:9531/json/list');
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Page.navigate', { url: B + '?nosplash=1' });
  await sleep(10000);

  /* ---- 1) 按钮存在 ---- */
  const hasBtn = await c.eval(`!!document.getElementById('btn-pet')`);
  hasBtn ? ok('播放条有桌宠按钮') : bad('没有桌宠按钮');

  /* ---- 2) 播一首，看状态是否上报 ---- */
  await c.eval(`window.player.setQueue([{id:'186016',name:'晴天',artist:'周杰伦'}],0,true)`);
  await sleep(9000);
  const st1 = await (await fetch(B + '/api/now')).json();
  console.log('上报状态:', JSON.stringify({ title: st1.title, artist: st1.artist, paused: st1.paused, lyric: (st1.lyric || '').slice(0, 12) }));
  st1.title === '晴天' ? ok('播放状态已上报（' + st1.title + '）') : bad('状态没上报');
  !st1.paused ? ok('暂停状态正确（播放中）') : bad('暂停状态不对');

  /* ---- 3) 启动桌宠 ---- */
  const start = await (await fetch(B + '/api/pet/start', { method: 'POST' })).json();
  start.ok ? ok('桌宠启动请求成功') : bad('启动失败: ' + start.error);
  await sleep(3000);
  const pst = await (await fetch(B + '/api/pet/status')).json();
  pst.running ? ok('桌宠进程运行中') : bad('桌宠进程没起来');

  /* ---- 4) 桌宠的「单击暂停」指令 ---- */
  await fetch(B + '/api/now/command', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cmd: 'toggle' }),
  });
  await sleep(2500);
  const pausedNow = await c.eval(`document.querySelector('audio').paused`);
  pausedNow ? ok('桌宠单击指令生效（已暂停）') : bad('指令没执行');

  // 再点一次恢复播放
  await fetch(B + '/api/now/command', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cmd: 'toggle' }),
  });
  await sleep(2500);
  const playingNow = await c.eval(`!document.querySelector('audio').paused`);
  playingNow ? ok('再次点击恢复播放') : bad('恢复失败');

  /* ---- 5) 截图看桌宠真实显示 ---- */
  const shotScript = path.join('C:\\Users\\user\\Desktop\\whale-music-port', 'tools', 'pet-shot.ps1');
  fs.writeFileSync(shotScript, [
    'Add-Type -AssemblyName System.Drawing',
    'Add-Type -AssemblyName System.Windows.Forms',
    '$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds',
    '$bmp = New-Object System.Drawing.Bitmap($b.Width, $b.Height)',
    '$g = [System.Drawing.Graphics]::FromImage($bmp)',
    '$g.CopyFromScreen(0,0,0,0,$bmp.Size)',
    '$out = "C:\\Users\\user\\Desktop\\whale-music-port\\shots\\pet-live.png"',
    '$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)',
    '$g.Dispose(); $bmp.Dispose()',
    'Write-Output "OK"',
  ].join('\r\n'), 'ascii');
  const { execFileSync } = require('child_process');
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', shotScript], { encoding: 'utf8' });
  ok('已截图 shots/pet-live.png');

  /* ---- 6) 关闭桌宠 ---- */
  const stop = await (await fetch(B + '/api/pet/stop', { method: 'POST' })).json();
  await sleep(1500);
  const pst2 = await (await fetch(B + '/api/pet/status')).json();
  !pst2.running ? ok('桌宠已关闭') : bad('关闭失败');

  console.log('异常:', JSON.stringify(c.errs.slice(0, 3)));
  edge.kill();
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });

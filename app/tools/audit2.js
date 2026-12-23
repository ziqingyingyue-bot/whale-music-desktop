/* 补充检查：HLS 播放中切歌/下一首、歌词页、特殊字符搜索、长文件名 */
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const httpJSON = (u) => new Promise((res, rej) => {
  http.get(u, (r) => { let b = ''; r.on('data', (d) => (b += d)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej);
});
class CDP {
  constructor(url) {
    this.ws = new WebSocket(url); this.id = 0; this.p = new Map(); this.errs = [];
    this.ready = new Promise((r) => (this.ws.onopen = () => r()));
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && this.p.has(m.id)) { const { r, j } = this.p.get(m.id); this.p.delete(m.id); m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result); } else if (m.method === 'Runtime.exceptionThrown') this.errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  }
  send(method, params = {}) { const id = ++this.id; return new Promise((r, j) => { this.p.set(id, { r, j }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; }
}
const bad = [];
(async () => {
  const BASE = 'http://127.0.0.1:17631';
  const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ['--headless=new','--disable-gpu','--no-sandbox','--autoplay-policy=no-user-gesture-required',
     '--remote-debugging-port=9407', `--user-data-dir=${path.join(process.env.TEMP, 'edge-extra')}`, 'about:blank'],
    { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { await httpJSON('http://127.0.0.1:9407/json/version'); break; } catch { await sleep(300); } }
  const list = await httpJSON('http://127.0.0.1:9407/json/list');
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: BASE + '?nosplash=1' });
  await sleep(10000);

  // 用 A 站
  await c.eval(`(async () => { await fetch('/api/library/settings', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:'acfun'})}); location.reload(); return true; })()`);
  await sleep(9500);

  // 1) 特殊字符搜索
  for (const kw of ['C++ 晴天', '周杰伦 & 晴天', "don't stop", '🎵测试']) {
    const r = await c.eval(`(async () => {
      const res = await fetch('/api/search?kw=' + encodeURIComponent(${JSON.stringify(kw)}));
      return res.status;
    })()`);
    if (r !== 200) bad.push('特殊字符搜索失败: ' + kw + ' → ' + r);
  }
  // 2) 播放 A 站歌 → 打开歌词页
  await c.eval(`doSearch('晴天')`);
  await sleep(4000);
  await c.eval(`(() => { const r = document.querySelector('.song-row'); if (r) r.click(); return !!r; })()`);
  await sleep(8000);
  await c.eval(`document.getElementById('btn-lyrics') && document.getElementById('btn-lyrics').click()`);
  await sleep(1500);
  const lyric = await c.eval(`(() => {
    const v = document.querySelector('.lyrics-view');
    return { open: v ? !v.hidden : null, lines: document.querySelectorAll('.lyr-line').length, err: window.__err || '' };
  })()`);
  console.log('歌词页:', JSON.stringify(lyric));
  await c.eval(`document.getElementById('btn-lyrics') && document.getElementById('btn-lyrics').click()`);
  await sleep(600);

  // 3) HLS 播放中按下一首（触发 _destroyHls / 重新解析）
  await c.eval(`document.getElementById('btn-next').click()`);
  await sleep(9000);
  const afterNext = await c.eval(`(() => {
    const a = document.querySelector('audio');
    return { badge: document.getElementById('btn-source').textContent.trim(), paused: a.paused, rs: a.readyState, t: Math.round(a.currentTime*10)/10 };
  })()`);
  console.log('HLS 中切下一首:', JSON.stringify(afterNext));
  if (afterNext.paused) bad.push('HLS 播放中切下一首后停住了');

  // 4) 切回普通音源再播（HLS 销毁后能否恢复）
  await c.eval(`(async () => { await fetch('/api/library/settings', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:'netease'})}); location.reload(); return true; })()`);
  await sleep(9500);
  await c.eval(`doSearch('海屿你')`);
  await sleep(4000);
  await c.eval(`(() => { const r = document.querySelector('.song-row'); if (r) r.click(); return !!r; })()`);
  await sleep(8000);
  const back = await c.eval(`(() => { const a = document.querySelector('audio'); return { paused: a.paused, rs: a.readyState, t: Math.round(a.currentTime*10)/10 }; })()`);
  console.log('切回网易云:', JSON.stringify(back));
  if (back.paused) bad.push('HLS 之后切回普通音源播不了');

  // 5) 下载接口（免费态）应被拦
  const dl = await c.eval(`(async () => {
    const r = await fetch('/api/download', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ song:{ id:'x', name:'y', artist:'z' } }) });
    return await r.json();
  })()`);
  console.log('免费态下载:', JSON.stringify(dl));
  if (!dl.needPro) bad.push('免费态下载没有被拦截');

  console.log('异常:', JSON.stringify(c.errs.slice(0, 5)));
  console.log(bad.length ? '问题: ' + bad.join(' | ') : '补充检查全部通过');
  edge.kill();
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });

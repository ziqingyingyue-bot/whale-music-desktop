/* 综合体检：HLS 切换、同名门槛、导入边界、弹层、接口烟测 */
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
    this.ws = new WebSocket(url); this.id = 0; this.p = new Map();
    this.errs = []; this.consoleErrs = [];
    this.ready = new Promise((r) => (this.ws.onopen = () => r()));
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.p.has(m.id)) { const { r, j } = this.p.get(m.id); this.p.delete(m.id); m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result); }
      else if (m.method === 'Runtime.exceptionThrown') this.errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') this.consoleErrs.push((m.params.args || []).map(a => a.value || a.description || '').join(' ').slice(0, 160));
    };
  }
  send(method, params = {}) { const id = ++this.id; return new Promise((r, j) => { this.p.set(id, { r, j }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
    return r.result.value;
  }
}

const issues = [];
const note = (level, msg) => { issues.push(level + ' | ' + msg); console.log((level === 'BUG' ? '✗ ' : '· ') + msg); };

(async () => {
  const BASE = 'http://127.0.0.1:17631';

  /* ---------- 1) 接口烟测 ---------- */
  const apis = [
    '/api/health', '/api/library', '/api/license', '/api/sources', '/api/download/dir',
    '/api/personalized', '/api/toplist?id=3778678', '/api/search?kw=' + encodeURIComponent('晴天'),
    '/api/playlist?id=3778678', '/api/comments?id=2668397359', '/api/lyric?id=2668397359',
  ];
  for (const u of apis) {
    try {
      const r = await fetch(BASE + u);
      if (r.status !== 200) note('BUG', '接口 ' + u + ' 返回 ' + r.status);
      const ct = r.headers.get('content-type') || '';
      if (!/json/.test(ct)) note('BUG', '接口 ' + u + ' 不是 JSON: ' + ct);
    } catch (e) {
      note('BUG', '接口 ' + u + ' 请求失败: ' + e.message);
    }
  }
  console.log('接口烟测完成');

  /* ---------- 2) 解析：同名门槛 & 多源 ---------- */
  const cases = [
    ['真歌', '海屿你', '马也_Crabbit', true],
    ['假歌', 'zzz不存在的歌zzz', 'zzz', false],
    ['Live 版', '晴天 (Live)', '周杰伦', true],
  ];
  for (const [label, n, a, expectOk] of cases) {
    const r = await (await fetch(BASE + '/api/resolve?id=chk' + Math.random().toString(36).slice(2, 8) +
      '&source=auto&quality=standard&name=' + encodeURIComponent(n) + '&artist=' + encodeURIComponent(a))).json();
    if (!!r.ok !== expectOk) note('BUG', label + ' 解析结果异常：期望 ' + expectOk + ' 实际 ' + r.ok);
  }
  console.log('同名门槛检查完成');

  /* ---------- 3) 浏览器端 ---------- */
  const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ['--headless=new', '--disable-gpu', '--no-sandbox', '--autoplay-policy=no-user-gesture-required',
      '--remote-debugging-port=9401', `--user-data-dir=${path.join(process.env.TEMP, 'edge-audit')}`, 'about:blank'],
    { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { await httpJSON('http://127.0.0.1:9401/json/version'); break; } catch { await sleep(300); } }
  const list = await httpJSON('http://127.0.0.1:9401/json/list');
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: BASE + '?nosplash=1' });
  await sleep(10000);

  // 3.1 弹层全开一遍
  const modals = [
    ['设置', `document.getElementById('btn-settings').click()`],
    ['关于', `document.getElementById('btn-about').click()`],
    ['导入', `document.getElementById('btn-import').click()`],
    ['会员', `document.getElementById('member-open') && document.getElementById('member-open').click()`],
  ];
  for (const [name, act] of modals) {
    await c.eval(`document.querySelectorAll('[data-close]').forEach(b => b.click())`);
    await sleep(300);
    await c.eval(act);
    await sleep(900);
    const opened = await c.eval(`!document.getElementById('modal-root').hidden`);
    if (!opened && name !== '会员') note('BUG', name + ' 弹层没打开');
    await c.eval(`document.querySelectorAll('[data-close]').forEach(b => b.click())`);
    await sleep(300);
  }
  console.log('弹层检查完成');

  // 3.2 HLS ↔ 普通音源来回切
  const setSource = async (src) => {
    await c.eval(`(async () => {
      await fetch('/api/library/settings', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ source: '${src}' }) });
      location.reload();
      return true;
    })()`);
    await sleep(9500);
  };
  const playFirst = async () => {
    await c.eval(`doSearch('晴天')`);
    await sleep(4500);
    await c.eval(`(() => { const r = document.querySelector('.song-row'); if (r) r.click(); return !!r; })()`);
    await sleep(9000);
    return c.eval(`(() => {
      const a = document.querySelector('audio');
      return { rs: a.readyState, t: Math.round(a.currentTime*10)/10, paused: a.paused,
               badge: document.getElementById('btn-source').textContent.trim(),
               toasts: [...document.querySelectorAll('#toast-wrap .toast')].map(t => t.textContent).join(' | ') };
    })()`);
  };

  await setSource('acfun');
  const acfun1 = await playFirst();
  if (acfun1.rs < 2 || acfun1.paused) note('BUG', 'A站 HLS 第一次没播起来: ' + JSON.stringify(acfun1));
  if (/播放失败/.test(acfun1.toasts)) note('BUG', 'A站 出现误报的播放失败提示: ' + acfun1.toasts);

  await setSource('netease');
  const ne = await playFirst();
  if (ne.paused) note('BUG', '切回网易云后没播起来: ' + JSON.stringify(ne));

  await setSource('acfun');
  const acfun2 = await playFirst();
  if (acfun2.rs < 2 || acfun2.paused) note('BUG', 'A站 HLS 第二次没播起来（可能是 HLS 实例未重建）: ' + JSON.stringify(acfun2));

  // 3.2b HLS 不可用时的兜底（模拟浏览器不支持 MSE）
  await c.eval(`window.__savedHls = window.Hls; window.Hls = undefined;`);
  await c.eval(`(() => { document.querySelectorAll('#toast-wrap .toast').forEach(t => t.remove()); return true; })()`);
  // 换一首没在播的（否则点同一行只是暂停/恢复，不会触发解析）
  await c.eval(`doSearch('稻香')`);
  await sleep(4000);
  // 必须点一首「不是正在播的」歌，否则点击只是切暂停，不会触发解析
  await c.eval(`(() => {
    const rows = [...document.querySelectorAll('.song-row')];
    const curId = String((window.player && window.player.current && window.player.current.id) || '');
    const row = rows.find((r) => r.dataset.id && String(r.dataset.id) !== curId) || rows[1] || rows[0];
    if (row) row.click();
    return !!row;
  })()`);
  let noHls = { paused: true, rs: 0, toasts: '' };
  let sawToast = false;
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    const t = await c.eval(`[...document.querySelectorAll('#toast-wrap .toast')].map(t => t.textContent).join(' | ')`);
    if (/不支持/.test(t)) { sawToast = true; break; }
  }
  noHls = await c.eval(`(() => { const a = document.querySelector('audio'); return { paused: a.paused, rs: a.readyState }; })()`);
  if (!sawToast) note('BUG', 'HLS 不可用时没有给出提示');
  if (noHls.rs >= 2 && !noHls.paused) note('BUG', 'HLS 不可用时竟然还在播放（可能是上一首的 src）');
  await c.eval(`window.Hls = window.__savedHls;`);

  // 3.3 文本导入边界
  await c.eval(`document.getElementById('btn-import').click()`);
  await sleep(700);
  await c.eval(`document.querySelector('.imp-tab[data-mode="text"]').click()`);
  await sleep(300);
  const built = await c.eval(`(() => {
    document.getElementById('imp-name').value = '边界测试';
    document.getElementById('imp-text').value = [
      '', '   ', '01. 海屿你 - 马也_Crabbit', '海屿你 - 马也_Crabbit',
      '起风了', '《晴天》- 周杰伦', '孤勇者 - 陈奕迅 - 额外字段', '没有分隔符的歌名'
    ].join('\\n');
    document.getElementById('imp-ok').click();
    return true;
  })()`);
  await sleep(2500);
  const imp = await (await fetch(BASE + '/api/library')).json();
  const pl = (imp.playlists || []).find((x) => x.name === '边界测试');
  if (!pl) note('BUG', '文本导入没生成歌单');
  else {
    console.log('文本导入结果:', pl.songs.length, '首:', pl.songs.map((s) => s.name + '/' + (s.artist || '-')).join(' | '));
    const names = pl.songs.map((s) => s.name);
    if (new Set(names).size !== names.length) note('BUG', '文本导入有重名未去重');
  }

  console.log('\n异常（未捕获）:', JSON.stringify(c.errs.slice(0, 5)));
  console.log('控制台 error:', JSON.stringify(c.consoleErrs.slice(0, 5)));

  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('C:\\Users\\user\\Desktop\\whale-music-port\\shots\\H1-audit.png', Buffer.from(shot.data, 'base64'));

  console.log('\n=== 结论 ===');
  if (!issues.length) console.log('没发现明显 bug');
  else issues.forEach((i) => console.log(i));

  edge.kill();
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });

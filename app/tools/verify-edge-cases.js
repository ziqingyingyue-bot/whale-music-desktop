/* 收尾验证：搜索竞态、队列删除当前曲、外域头像 */
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9347;
const APP = 'http://127.0.0.1:17631/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function httpJSON(u) {
  return new Promise((res, rej) => {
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
}

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.p = new Map();
    this.exceptions = [];
    this.ready = new Promise((r) => (this.ws.onopen = () => r()));
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.p.has(m.id)) {
        const { r, j } = this.p.get(m.id);
        this.p.delete(m.id);
        m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result);
      } else if (m.method === 'Runtime.exceptionThrown') {
        this.exceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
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
  async eval(e) {
    const r = await this.send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
    return r.result.value;
  }
}

(async () => {
  const edge = spawn(
    EDGE,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--autoplay-policy=no-user-gesture-required',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${path.join(process.env.TEMP, 'edge-final')}`,
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  for (let i = 0; i < 60; i++) {
    try {
      await httpJSON(`http://127.0.0.1:${PORT}/json/version`);
      break;
    } catch {
      await sleep(300);
    }
  }
  const list = await httpJSON(`http://127.0.0.1:${PORT}/json/list`);
  const c = new CDP(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Page.navigate', { url: APP + '?nosplash=1' });
  await sleep(6500);
  const out = {};

  // 1) 搜索竞态：先搜一个慢的、再立刻搜另一个，界面应停在最后一个
  await c.eval(`doSearch('周杰伦'); setTimeout(() => doSearch('林俊杰'), 120)`);
  await sleep(7000);
  out.searchRace = {
    header: await c.eval(`document.querySelector('.section-head h2')?.textContent`),
    sub: await c.eval(`document.querySelector('.section-head .sub')?.textContent`),
    firstArtist: await c.eval(`document.querySelector('.song-row .s-artist')?.textContent`),
  };

  // 2) 队列里删掉当前播放的曲目
  await c.eval(`document.querySelector('.song-row').click()`);
  await sleep(6000);
  const beforeTitle = await c.eval(`document.getElementById('pl-title').textContent`);
  await c.eval(`document.getElementById('btn-queue').click()`);
  await sleep(800);
  await c.eval(`document.querySelector('.q-item.active .q-del').click()`);
  await sleep(5000);
  out.removeCurrent = {
    beforeTitle,
    afterTitle: await c.eval(`document.getElementById('pl-title').textContent`),
    playing: await c.eval(`!document.getElementById('audio').paused`),
    queueLen: await c.eval(`player.queue.length`),
  };
  await c.eval(`document.getElementById('btn-queue').click()`);

  // 3) 外域头像：img 的 src 应该是原始 URL 而不是 /api/img
  out.externalAvatar = await c.eval(`(() => {
    const u = api.img('https://avatars.githubusercontent.com/u/1?v=4', 200);
    return { proxied: u.startsWith('/api/img'), resolved: u };
  })()`);

  // 4) 静音→取消静音应恢复可听音量
  await c.eval(`player.setVolume(0)`);
  await sleep(300);
  const mutedAtZero = await c.eval(`({v: player.volume, m: player.muted})`);
  const afterUnmute = await c.eval(`(() => { player.toggleMute(); return {v: player.volume, m: player.muted}; })()`);
  out.volume = { mutedAtZero, afterUnmute };

  out.exceptions = c.exceptions.slice(0, 5);
  console.log(JSON.stringify(out, null, 2));
  c.ws.close();
  edge.kill();
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});

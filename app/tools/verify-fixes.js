/* 修复验证：错误提示、心形同步、唱片旋转、占位封面、大 body */
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const fs = require('fs');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9345;
const APP = 'http://127.0.0.1:17631/';
const OUT = 'C:\\Users\\user\\Desktop\\whale-music-port\\shots';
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
  async shot(n) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, n + '.png'), Buffer.from(r.data, 'base64'));
  }
}

(async () => {
  const out = {};
  const edge = spawn(
    EDGE,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--autoplay-policy=no-user-gesture-required',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${path.join(process.env.TEMP, 'edge-verify')}`,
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

  // 播放
  await c.eval(`doSearch('晴天')`);
  await sleep(4000);
  await c.eval(`document.querySelector('.song-row').click()`);
  await sleep(5000);
  out.playing = await c.eval(`!document.getElementById('audio').paused`);

  // 1) 伪造音频错误，看提示与自动跳歌
  const titleBefore = await c.eval(`document.getElementById('pl-title').textContent`);
  c.exceptions = [];
  await c.eval(`(() => {
    const a = document.getElementById('audio');
    a.src = '/api/stream?u=https%3A%2F%2Fm701.music.126.net%2Fno-such-file.mp3';
    a.play().catch(() => {});
  })()`);
  await sleep(5000);
  out.errorHandled = {
    titleBefore,
    titleAfter: await c.eval(`document.getElementById('pl-title').textContent`),
    toast: await c.eval(`Array.from(document.querySelectorAll('.toast')).map(t=>t.textContent).join(' | ')`),
    exceptions: c.exceptions.slice(0, 3),
  };

  // 2) 唱片旋转
  await c.eval(`document.getElementById('btn-lyric').click()`);
  await sleep(1500);
  out.disc = {
    anim: await c.eval(`getComputedStyle(document.getElementById('lyr-disc')).animationName`),
    state: await c.eval(`getComputedStyle(document.getElementById('lyr-disc')).animationPlayState`),
  };
  await c.shot('50-lyrics-spin');
  await c.eval(`document.getElementById('lyr-close').click()`);

  // 3) 心形同步：收藏当前歌 → 再收藏另一首 → 当前心形应保持
  await c.eval(`if (!document.getElementById('pl-like').classList.contains('on')) document.getElementById('pl-like').click()`);
  await sleep(1500);
  const heartOn = await c.eval(`document.getElementById('pl-like').classList.contains('on')`);
  await c.eval(`document.querySelectorAll('.song-row')[2].querySelector('.s-act[data-act="like"]').click()`);
  await sleep(1500);
  out.heart = {
    afterFavorite: heartOn,
    afterOtherSong: await c.eval(`document.getElementById('pl-like').classList.contains('on')`),
    actualCurrentFav: await c.eval(`(async () => {
      const l = await (await fetch('/api/library')).json();
      return l.favorites.some(f => String(f.id) === String(player.current.id));
    })()`),
  };

  // 4) 无封面占位
  out.placeholder = await c.eval(`(() => {
    // 构造一个没有 pic 的歌曲行
    const box = document.getElementById('search-list');
    if (!box) return null;
    box.insertAdjacentHTML('beforeend', '<div class="song-row" data-index="999"><div class="s-main"><span class="s-cover cover-empty"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/></svg></span><div class="s-text"><div class="s-title">无封面测试</div></div></div></div>');
    const el = box.querySelector('.s-cover.cover-empty');
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height) };
  })()`);

  // 5) 大 body 不再重置连接
  out.bigBody = await c.eval(`(async () => {
    try {
      const r = await fetch('/api/library/settings', {method:'POST', headers:{'Content-Type':'application/json'}, body:'x'.repeat(5e6)});
      return r.status;
    } catch (e) { return 'ERR:' + e.message; }
  })()`);
  out.healthAfter = await c.eval(`(async () => (await (await fetch('/api/health')).json()).ok)()`);

  out.exceptions = c.exceptions.slice(0, 5);
  console.log(JSON.stringify(out, null, 2));
  c.ws.close();
  edge.kill();
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});

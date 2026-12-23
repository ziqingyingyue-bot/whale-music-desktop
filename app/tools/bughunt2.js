/* 并发/稳定性探针：音频流中断、快速切歌、停止后重播、顺序播放末尾 */
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9341;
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

/* --- 服务端：反复中断 /api/stream，看进程是否仍存活 --- */
async function abuseStreams() {
  const base = 'http://127.0.0.1:17631';
  const r = await fetch(base + '/api/resolve?id=1973665667&name=x&artist=y');
  const j = await r.json();
  if (!j.ok) return { skip: 'resolve failed' };
  const url = base + j.stream;
  let aborted = 0;
  for (let i = 0; i < 12; i++) {
    const ac = new AbortController();
    const p = fetch(url, { headers: { Range: `bytes=${i * 100000}-` }, signal: ac.signal }).catch(() => {});
    await sleep(60);
    ac.abort();
    await p;
    aborted++;
  }
  await sleep(400);
  const alive = await fetch(base + '/api/health').then((x) => x.json()).catch(() => null);
  return { aborted, alive: !!alive?.ok };
}

(async () => {
  const out = {};
  out.streamAbuse = await abuseStreams();

  const edge = spawn(
    EDGE,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--autoplay-policy=no-user-gesture-required',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${path.join(process.env.TEMP, 'edge-bughunt2')}`,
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

  // 搜索结果 → 播放
  await c.eval(`doSearch('海屿你')`);
  await sleep(4000);
  await c.eval(`document.querySelector('.song-row').click()`);
  await sleep(5000);
  out.base = {
    title: await c.eval(`document.getElementById('pl-title').textContent`),
    playing: await c.eval(`!document.getElementById('audio').paused`),
  };

  // 快速连点下一首 5 次
  c.exceptions = [];
  await c.eval(`for (let i=0;i<5;i++) document.getElementById('btn-next').click()`);
  await sleep(7000);
  out.rapidNext = {
    title: await c.eval(`document.getElementById('pl-title').textContent`),
    playing: await c.eval(`!document.getElementById('audio').paused`),
    loading: await c.eval(`window.player.loading`),
    index: await c.eval(`window.player.index`),
    exceptions: c.exceptions.slice(0, 3),
  };

  // 停止后重播
  await c.eval(`window.player.stop()`);
  await sleep(800);
  out.afterStop = { playing: await c.eval(`!document.getElementById('audio').paused`) };
  await c.eval(`document.getElementById('btn-play').click()`);
  await sleep(4000);
  out.afterStop.playingAgain = await c.eval(`!document.getElementById('audio').paused`);
  out.afterStop.title = await c.eval(`document.getElementById('pl-title').textContent`);

  // 顺序播放：跳到最后一首再按下一首
  await c.eval(`window.player.setMode('order')`);
  await c.eval(`player.playAt(player.queue.length - 1)`);
  await sleep(5000);
  const lastTitle = await c.eval(`document.getElementById('pl-title').textContent`);
  await c.eval(`document.getElementById('btn-next').click()`);
  await sleep(3000);
  out.orderWrap = {
    lastTitle,
    afterTitle: await c.eval(`document.getElementById('pl-title').textContent`),
    index: await c.eval(`window.player.index`),
    total: await c.eval(`window.player.queue.length`),
    playing: await c.eval(`!document.getElementById('audio').paused`),
  };

  // 收藏非当前歌曲时，当前歌曲的心形状态是否被误改
  await c.eval(`player.playAt(0)`);
  await sleep(4500);
  await c.eval(`document.getElementById('pl-like').click()`); // 收藏当前歌
  await sleep(1200);
  const likeAfterFav = await c.eval(`document.getElementById('pl-like').classList.contains('on')`);
  await c.eval(`document.querySelectorAll('.song-row')[2].querySelector('.s-act[data-act="like"]').click()`); // 收藏/取消另一首
  await sleep(1500);
  out.likeState = {
    currentLiked: likeAfterFav,
    currentHeartAfterOther: await c.eval(`document.getElementById('pl-like').classList.contains('on')`),
    actualCurrentFav: await c.eval(`(async () => {
      const l = await (await fetch('/api/library')).json();
      return l.favorites.some(f => String(f.id) === String(player.current.id));
    })()`),
  };

  console.log(JSON.stringify(out, null, 2));
  c.ws.close();
  edge.kill();
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});

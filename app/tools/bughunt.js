/* bug 复现探针：音频错误处理、音效初始化、评论弹层竞态 */
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9340;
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
    this.consoleErrors = [];
    this.ready = new Promise((r) => (this.ws.onopen = () => r()));
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.p.has(m.id)) {
        const { r, j } = this.p.get(m.id);
        this.p.delete(m.id);
        m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result);
      } else if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        this.exceptions.push(d.exception?.description || d.text);
      } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        this.consoleErrors.push(m.params.args.map((a) => a.value || a.description).join(' '));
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
    const r = await this.send('Runtime.evaluate', {
      expression: e,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result.value;
  }
  clear() {
    this.exceptions = [];
    this.consoleErrors = [];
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
      `--user-data-dir=${path.join(process.env.TEMP, 'edge-bughunt')}`,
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

  /* ---------- 1) 音效预设：先选 7.1.4，播放后是否真的生效 ---------- */
  await c.eval(`document.getElementById('btn-enhance').click(); document.getElementById('btn-enhance').click(); document.getElementById('btn-enhance').click()`);
  await sleep(400);
  out.enhanceBeforePlay = await c.eval(`document.getElementById('btn-enhance').textContent`);
  await c.eval(`doSearch('海屿你')`);
  await sleep(4500);
  await c.eval(`document.querySelector('.song-row').click()`);
  await sleep(6000);
  out.enhanceGraph = await c.eval(`(() => {
    const p = window.player;
    if (!p.nodes) return { hasGraph: false };
    return {
      hasGraph: true,
      dry: +p.nodes.dry.gain.value.toFixed(3),
      wet: +p.nodes.wet.gain.value.toFixed(3),
      speakerGains: p.nodes.speakers.map(s => +s.node.gain.value.toFixed(3)),
      activeSpeakers: p.nodes.speakers.filter(s => s.node.gain.value > 0.001).length,
      preset: p.enhance,
      audioVolume: p.audio.volume,
    };
  })()`);

  /* ---------- 2) 音量：设为 0.3 后播放，实际音量是多少 ---------- */
  await c.eval(`window.player.setVolume(0.3)`);
  await sleep(300);
  out.volumeState = await c.eval(`({
    volume: window.player.volume,
    muted: window.player.muted,
    audioVolume: window.player.audio.volume,
    masterGain: window.player.nodes ? +window.player.nodes.master.gain.value.toFixed(3) : null
  })`);

  /* ---------- 3) 音频加载失败：是否触发未定义方法 ---------- */
  c.clear();
  await c.eval(`(() => {
    const a = document.getElementById('audio');
    a.src = '/api/stream?u=http%3A%2F%2F127.0.0.1%3A1%2Fnope.mp3';
    a.play().catch(() => {});
    return true;
  })()`);
  await sleep(3500);
  out.audioError = {
    exceptions: c.exceptions.slice(0, 3),
    consoleErrors: c.consoleErrors.slice(0, 3),
  };

  /* ---------- 4) 评论弹层：点了立刻关，异步回调是否报错 ---------- */
  c.clear();
  await c.eval(`(async () => {
    doSearch('晴天');
    await new Promise(r => setTimeout(r, 2500));
    const btn = document.querySelector('.song-row .s-act[data-act="comment"]');
    if (btn) btn.click();
    closeModal();
    return true;
  })()`);
  await sleep(4000);
  out.commentRace = {
    exceptions: c.exceptions.slice(0, 3),
    consoleErrors: c.consoleErrors.slice(0, 3),
  };

  /* ---------- 5) lists 注册表是否无限增长 ---------- */
  out.listsBefore = await c.eval(`window.Views.getList && (() => { try { return Object.keys(window).length } catch { return -1 } })()`);
  out.lists = await c.eval(`(() => {
    // views.js 里的 lists 是闭包私有，这里通过重复渲染间接观测
    return document.querySelectorAll('.song-row').length;
  })()`);

  console.log(JSON.stringify(out, null, 2));
  c.ws.close();
  edge.kill();
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});

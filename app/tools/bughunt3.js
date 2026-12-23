/* 交互细节探针：空格键、歌词高亮重置、小窗口布局 */
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const fs = require('fs');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9342;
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
  async key(type, code, key) {
    return this.send('Input.dispatchKeyEvent', { type, code, key, windowsVirtualKeyCode: key === ' ' ? 32 : 0 });
  }
  async shot(name) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64'));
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
      `--user-data-dir=${path.join(process.env.TEMP, 'edge-bughunt3')}`,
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

  // 播放第一首
  await c.eval(`doSearch('晴天')`);
  await sleep(4000);
  await c.eval(`document.querySelector('.song-row').click()`);
  await sleep(5000);
  const playingBefore = await c.eval(`!document.getElementById('audio').paused`);

  // 焦点在播放按钮上按空格
  await c.eval(`document.getElementById('btn-play').focus()`);
  await c.key('keyDown', 'Space', ' ');
  await c.key('keyUp', 'Space', ' ');
  await sleep(1200);
  out.spaceWithFocus = {
    playingBefore,
    playingAfter: await c.eval(`!document.getElementById('audio').paused`),
    activeEl: await c.eval(`document.activeElement.id`),
  };

  // 歌词高亮重置：两首歌切换后看第一行是否高亮
  out.lyricReset = await c.eval(`(async () => {
    const box = document.getElementById('lyr-lines');
    // 播放第二首，观察高亮索引
    const before = { idx: undefined };
    document.getElementById('btn-next').click();
    await new Promise(r => setTimeout(r, 6000));
    const lines = box.querySelectorAll('.lyr-line');
    return {
      lines: lines.length,
      activeCountAtStart: box.querySelectorAll('.lyr-line.active').length,
      activeIndex: Array.from(lines).findIndex(l => l.classList.contains('active')),
      cur: document.getElementById('audio').currentTime,
      lyrIdx: undefined
    };
  })()`);

  // 小窗口布局
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 640, deviceScaleFactor: 1, mobile: false });
  await sleep(1500);
  await c.shot('40-small-window');
  out.smallWindow = {
    scrollW: await c.eval(`document.documentElement.scrollWidth`),
    innerW: await c.eval(`window.innerWidth`),
    overflowX: await c.eval(`document.documentElement.scrollWidth > window.innerWidth + 1`),
  };

  // 极窄窗口
  await c.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 620, deviceScaleFactor: 1, mobile: false });
  await sleep(1200);
  await c.shot('41-narrow');
  out.narrow = { scrollW: await c.eval(`document.documentElement.scrollWidth`), innerW: await c.eval(`window.innerWidth`) };

  // 弹层滚动
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(500);
  await c.eval(`document.querySelector('#main .song-row')?.click()`);
  await c.eval(`document.querySelector('.song-row .s-act[data-act="comment"]')?.click()`);
  await sleep(3500);
  out.modalScroll = await c.eval(`(() => {
    const b = document.getElementById('cmt-body');
    if (!b) return null;
    b.scrollTop = 400;
    return { scrollTop: b.scrollTop, canScroll: b.scrollHeight > b.clientHeight };
  })()`);
  await c.shot('42-comments-scroll');
  await c.eval(`closeModal()`);

  out.exceptions = c.exceptions.slice(0, 5);
  console.log(JSON.stringify(out, null, 2));
  c.ws.close();
  edge.kill();
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});

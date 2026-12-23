/* 用 Chrome DevTools Protocol 驱动 Edge，做界面验证与截图 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.CDP_PORT || 9333);
const OUT = process.env.OUT_DIR || path.join(process.cwd(), 'shots');
const APP = process.env.APP_URL || 'http://127.0.0.1:17631/';
const PROFILE = path.join(process.env.TEMP || '.', 'edge-cdp-profile');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function httpJSON(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let b = '';
        res.on('data', (d) => (b += d));
        res.on('end', () => {
          try {
            resolve(JSON.parse(b));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on('error', reject);
  });
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((res, rej) => {
      this.ws.onopen = () => res();
      this.ws.onerror = (e) => rej(e);
    });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr, awaitPromise = true) {
    const r = await this.send('Runtime.evaluate', {
      expression: expr,
      awaitPromise,
      returnByValue: true,
    });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result.value;
  }
  async shot(file) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  }
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const edge = spawn(
    EDGE,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      '--autoplay-policy=no-user-gesture-required',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${PROFILE}`,
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore', detached: false }
  );

  let ver = null;
  for (let i = 0; i < 60; i++) {
    try {
      ver = await httpJSON(`http://127.0.0.1:${PORT}/json/version`);
      break;
    } catch {
      await sleep(300);
    }
  }
  if (!ver) throw new Error('CDP 未就绪');

  const targets = await httpJSON(`http://127.0.0.1:${PORT}/json/list`);
  const page = targets.find((t) => t.type === 'page');
  if (!page) throw new Error('没有页面目标');

  const cdp = new CDP(page.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const scenario = process.argv[2] || 'all';

  async function go(url, wait = 4000) {
    await cdp.send('Page.navigate', { url });
    await sleep(wait);
  }

  const results = [];

  if (scenario === 'all' || scenario === 'main') {
    await go(APP + '?nosplash=1', 7000);
    await cdp.shot(path.join(OUT, '10-discover.png'));

    // 搜索
    await cdp.eval(`doSearch('周杰伦')`);
    await sleep(5000);
    await cdp.shot(path.join(OUT, '11-search.png'));
    results.push({ step: 'search', rows: await cdp.eval(`document.querySelectorAll('.song-row').length`) });

    // 播放搜索结果第一首
    await cdp.eval(`document.querySelector('.song-row')?.click()`);
    await sleep(6000);
    results.push({
      step: 'play',
      title: await cdp.eval(`document.getElementById('pl-title').textContent`),
      artist: await cdp.eval(`document.getElementById('pl-artist').textContent`),
      playing: await cdp.eval(`!document.getElementById('audio').paused`),
      time: await cdp.eval(`document.getElementById('audio').currentTime`),
      dur: await cdp.eval(`document.getElementById('audio').duration`),
      err: await cdp.eval(`document.getElementById('audio').error?.code ?? null`),
    });
    await cdp.shot(path.join(OUT, '12-playing.png'));

    // 播放列表抽屉
    await cdp.eval(`document.getElementById('btn-queue').click()`);
    await sleep(800);
    await cdp.shot(path.join(OUT, '13-queue.png'));
    await cdp.eval(`document.getElementById('btn-queue').click()`);

    // 歌词
    await cdp.eval(`document.getElementById('btn-lyric').click()`);
    await sleep(2500);
    results.push({ step: 'lyrics', lines: await cdp.eval(`document.querySelectorAll('.lyr-line').length`) });
    await cdp.shot(path.join(OUT, '14-lyrics.png'));
    await cdp.eval(`document.getElementById('lyr-close').click()`);

    // 音效切换
    await cdp.eval(`document.getElementById('btn-enhance').click()`);
    await sleep(1200);
    results.push({ step: 'enhance', label: await cdp.eval(`document.getElementById('btn-enhance').textContent`) });

    // 我的
    await cdp.eval(`document.querySelector('[data-view="mine"]').click()`);
    await sleep(2500);
    await cdp.shot(path.join(OUT, '15-mine.png'));

    // 新建歌单弹窗
    await cdp.eval(`document.getElementById('btn-new-playlist').click()`);
    await sleep(700);
    await cdp.shot(path.join(OUT, '16-newplaylist.png'));
    await cdp.eval(`closeModal()`);

    // 设置
    await cdp.eval(`document.getElementById('btn-settings').click()`);
    await sleep(700);
    await cdp.shot(path.join(OUT, '17-settings.png'));
    await cdp.eval(`closeModal()`);

    // 关于
    await cdp.eval(`document.getElementById('btn-about').click()`);
    await sleep(700);
    await cdp.shot(path.join(OUT, '18-about.png'));
    await cdp.eval(`closeModal()`);

    // 夜间模式
    await cdp.eval(`document.querySelector('[data-view="discover"]').click()`);
    await sleep(2500);
    await cdp.eval(`document.getElementById('btn-theme').click()`);
    await sleep(1500);
    await cdp.shot(path.join(OUT, '19-dark.png'));

    results.push({
      step: 'console-errors',
      errors: cdp.events
        .filter((e) => e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')
        .map((e) => e.params.args.map((a) => a.value || a.description).join(' '))
        .slice(0, 10),
    });
  }

  console.log(JSON.stringify(results, null, 2));
  cdp.close();
  try {
    edge.kill();
  } catch {}
  process.exit(0);
}

main().catch((e) => {
  console.error('DRIVER_FAIL', e.message);
  process.exit(1);
});

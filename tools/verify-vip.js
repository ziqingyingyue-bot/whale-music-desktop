'use strict';
/**
 * 本地起一个个位端口的服务跑真实回归（不起 Electron、不开窗口）。
 * 用法：node tools\verify-vip.js
 */
const path = require('path');
const os = require('os');

process.env.WHALE_STABLE_DIR = path.join(os.tmpdir(), 'whale-verify');
const server = require('../app/server.js');

const BASE = 'http://127.0.0.1:';

async function j(u) {
  const r = await fetch(u);
  return r.json();
}

(async () => {
  const started = await server.start(0);
  const port = typeof started === 'object' ? started.port : started;
  const b = BASE + port;

  // 清掉旧解析缓存，否则测的是上一轮的结论
  try {
    require('fs').rmSync(path.join(os.tmpdir(), 'whale-verify', 'resolve-cache.json'), { force: true });
  } catch {}

  const health = await j(b + '/api/health');
  console.log('health', JSON.stringify(health));

  // 找几首必付费的曲目 id（晴天 / 演员 / 孤勇者）
  const ids = ['3440441479', '32507038', '1901371647'];

  for (const id of ids) {
    const t0 = Date.now();
    const r = await j(b + `/api/resolve?id=${id}&source=auto&quality=standard`);
    const ms = Date.now() - t0;
    let bytes = 0;
    if (r.ok && r.stream) {
      const sr = await fetch(b + r.stream, { headers: { Range: 'bytes=0-1' } });
      const cr = sr.headers.get('content-range') || '';
      bytes = Number(cr.split('/')[1] || 0);
      try { await sr.body?.cancel(); } catch {}
    }
    console.log(
      `id=${id} ${ms}ms ok=${r.ok} source=${r.source} trial=${r.trial} pickedBy=${r.pickedBy} bytes=${bytes} stream=${(r.stream || '').slice(0, 60)}`
    );
  }

  // 免费曲目：不应该被新逻辑影响
  const free = await j(b + '/api/resolve?id=33894312&source=auto&quality=standard');
  console.log('free song:', JSON.stringify(free).slice(0, 200));

  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});

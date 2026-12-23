'use strict';
/* 测新音源「酷狗·极速」：与普通酷狗对比成功率与耗时 */
const BASE = 'http://127.0.0.1:17631';

async function get(p, t) {
  return (await fetch(BASE + p, { signal: AbortSignal.timeout(t || 45000) })).json();
}

const SONGS = [
  ['晴天', '周杰伦'],
  ['起风了', '买辣椒也用券'],
  ['罗刹海市', '刀郎'],
  ['孤勇者', '陈奕迅'],
  ['漠河舞厅', '柳爽'],
  ['雾雨一夜', 'MISFITS文咏曜'],
];

(async () => {
  for (const [name, artist] of SONGS) {
    const out = {};
    for (const src of ['kgt', 'kugou']) {
      const t0 = Date.now();
      const r = await get(
        '/api/resolve?id=probe&source=' + src +
          '&name=' + encodeURIComponent(name) + '&artist=' + encodeURIComponent(artist)
      );
      out[src] = { ok: r.ok, ms: Date.now() - t0, meta: r.meta || {}, error: r.error };
    }
    const fmt = (o) =>
      o.ok ? '✓ ' + String(o.meta.quality || '') + ' ' + o.ms + 'ms' : '✗ ' + (o.error || '无源') + ' ' + o.ms + 'ms';
    console.log(name.padEnd(10), '| 酷狗·极速:', fmt(out.kgt).padEnd(22), '| 酷狗:', fmt(out.kugou));
  }
})();

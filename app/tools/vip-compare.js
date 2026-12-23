'use strict';
/* 对比 auto / vip 在各曲目上的完整度与耗时 */
const BASE = 'http://127.0.0.1:17631';

async function get(p, t) {
  const r = await fetch(BASE + p, { signal: AbortSignal.timeout(t || 45000) });
  return r.json();
}
async function sizeOf(stream) {
  if (!stream) return 0;
  try {
    const res = await fetch(BASE + stream, { headers: { Range: 'bytes=0-1' }, signal: AbortSignal.timeout(20000) });
    const m = (res.headers.get('content-range') || '').match(/\/(\d+)/);
    if (m) return Number(m[1]);
    const l = res.headers.get('content-length');
    return l ? Number(l) : 0;
  } catch {
    return 0;
  }
}

const CASES = [
  '罗刹海市 刀郎',
  '晴天 周杰伦',
  '孤勇者 陈奕迅',
  '起风了 买辣椒也用券',
  '漠河舞厅 柳爽',
];

(async () => {
  for (const kw of CASES) {
    const s = await get('/api/search?kw=' + encodeURIComponent(kw) + '&limit=1');
    const song = (s.songs || [])[0];
    if (!song) { console.log(kw, '→ 无搜索结果'); continue; }
    const dur = Math.round((song.duration || 0) / 1000);
    console.log('\n=== ' + song.name + ' - ' + song.artist + ' (' + dur + 's) ===');

    for (const mode of ['auto', 'vip']) {
      const t0 = Date.now();
      const r = await get('/api/resolve?id=' + song.id + '&source=' + mode + '&quality=standard');
      const ms = Date.now() - t0;
      if (!r.ok) { console.log('  ' + mode.padEnd(5), '✗ 失败', ms + 'ms'); continue; }
      const b = await sizeOf(r.stream);
      const pct = dur ? Math.round((b / (dur * 16000)) * 100) : 0;
      console.log(
        '  ' + mode.padEnd(5),
        String(r.source).padEnd(9),
        (b / 1048576).toFixed(2) + 'MB',
        pct + '%',
        ms + 'ms',
        r.trial ? '[试听]' : '',
        r.pickedBy ? '[by ' + r.pickedBy + ']' : ''
      );
    }
  }
})();

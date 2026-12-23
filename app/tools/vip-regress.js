'use strict';
/* VIP 音源回归：多首曲目看是否拿到原唱、完整度与耗时 */
const BASE = 'http://127.0.0.1:17631';

async function get(p, t) {
  const r = await fetch(BASE + p, { signal: AbortSignal.timeout(t || 60000) });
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
  '漠河舞厅 柳爽',
  '孤勇者 陈奕迅',
  '罗刹海市 刀郎',
  '晴天 周杰伦',
  '起风了 买辣椒也用券',
  '夜曲 周杰伦',
  '兰亭序 周杰伦',
];

(async () => {
  let bad = 0;
  for (const kw of CASES) {
    const s = await get('/api/search?kw=' + encodeURIComponent(kw) + '&limit=1');
    const song = (s.songs || [])[0];
    if (!song) { console.log(kw, '→ 无结果'); continue; }
    const dur = Math.round((song.duration || 0) / 1000);

    for (const mode of ['vip', 'auto']) {
      const t0 = Date.now();
      const r = await get('/api/resolve?id=' + song.id + '&source=' + mode, 60000);
      const ms = Date.now() - t0;
      if (!r.ok) {
        console.log(song.name.padEnd(14), mode.padEnd(5), '✗ 失败', ms + 'ms');
        if (mode === 'vip') bad++;
        continue;
      }
      const b = await sizeOf(r.stream);
      const pct = dur ? Math.round((b / (dur * 16000)) * 100) : 0;
      const meta = r.meta || {};
      const artistOk = meta.artist ? meta.artist.includes(song.artist.split(' / ')[0]) ||
        song.artist.includes(meta.artist) : null;
      // 完整度要按码率判断：320kbps 的曲天然是 128k 基准的 2.5 倍，不能当「过长」
      const kbps = Math.round((pct / 100) * 128);
      const flag = pct >= 90 ? '完整' : '⚠ 偏短';
      if (mode === 'vip' && pct < 90) bad++;
      console.log(
        song.name.padEnd(14),
        mode.padEnd(5),
        String(r.source).padEnd(8),
        (b / 1048576).toFixed(2) + 'MB',
        String(pct + '%').padEnd(5),
        flag, kbps + 'k',
        '|', String(meta.artist || '?').padEnd(10),
        artistOk === false ? '歌手不符!' : '',
        ms + 'ms'
      );
    }
    console.log('');
  }
  console.log(bad === 0 ? '✅ VIP 音源全部达标' : `⚠ ${bad} 项未达标`);
})();

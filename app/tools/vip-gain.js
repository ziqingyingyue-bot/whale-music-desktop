'use strict';
/* VIP 相对自动的净收益：找「自动拿不全、VIP 能拿全」的曲目 */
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

const KWS = [
  '七里香 周杰伦',
  '默 那英',
  '模特 李荣浩',
  '光年之外 邓紫棋',
  '江南 林俊杰',
  '年轮 张碧晨',
  '成都 赵雷',
  '告白气球 周杰伦',
];

(async () => {
  let win = 0;
  let lose = 0;
  let tie = 0;
  for (const kw of KWS) {
    const s = await get('/api/search?kw=' + encodeURIComponent(kw) + '&limit=1');
    const song = (s.songs || [])[0];
    if (!song) continue;
    const dur = Math.round((song.duration || 0) / 1000);

    const out = {};
    for (const mode of ['auto', 'vip']) {
      const r = await get('/api/resolve?id=' + song.id + '&source=' + mode);
      if (!r.ok) { out[mode] = { ok: false }; continue; }
      const b = await sizeOf(r.stream);
      out[mode] = { ok: true, source: r.source, bytes: b, pct: dur ? Math.round((b / (dur * 16000)) * 100) : 0 };
    }

    const a = out.auto;
    const v = out.vip;
    let verdict = '';
    if (!a.ok && v.ok) { verdict = 'VIP 独占'; win++; }
    else if (a.ok && !v.ok) { verdict = '⚠ 自动更好'; lose++; }
    else if (a.ok && v.ok) {
      const diff = v.pct - a.pct;
      if (diff >= 20) { verdict = 'VIP 更完整 (+' + diff + '%)'; win++; }
      else { verdict = '持平'; tie++; }
    } else { verdict = '两边都无'; }

    console.log(
      song.name.padEnd(12),
      'auto=' + (a.ok ? String(a.source).padEnd(7) + String(a.pct + '%').padEnd(5) : '失败   '),
      'vip=' + (v.ok ? String(v.source).padEnd(7) + String(v.pct + '%').padEnd(5) : '失败   '),
      '→', verdict
    );
  }
  console.log('\nVIP 胜: ' + win + ' | 持平: ' + tie + ' | VIP 更差: ' + lose);
})();

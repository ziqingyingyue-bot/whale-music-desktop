'use strict';
/* 最终回归：四平台导入 + 每平台抽查 3 首可播性（用 auto，模拟真实点击） */
const BASE = 'http://127.0.0.1:17631';

async function get(p, t) {
  return (await fetch(BASE + p, { signal: AbortSignal.timeout(t || 45000) })).json();
}

const CASES = [
  { label: '网易云', pf: 'netease', id: '2884035' },
  { label: 'QQ', pf: 'qq', id: '8678598037' },
  { label: 'QQ(大歌单)', pf: 'qq', id: '7011264340' },
  { label: '酷狗', pf: 'kugou', id: '9126490' },
  { label: '酷我', pf: 'kuwo', id: '3170369961' },
];

(async () => {
  let allOk = true;
  for (const c of CASES) {
    let pl;
    if (c.pf === 'netease') {
      const r = await get('/api/playlist?id=' + c.id);
      pl = r && r.name ? r : null;
    } else {
      const r = await get('/api/playlist/remote?from=' + c.pf + '&id=' + c.id);
      pl = r.ok ? r.playlist : null;
    }
    if (!pl) {
      console.log(c.label.padEnd(12), '✗ 导入失败');
      allOk = false;
      continue;
    }

    let ok = 0;
    let wrong = 0;
    const sample = pl.songs.slice(0, 3);
    for (const s of sample) {
      const rr = await get(
        '/api/resolve?id=' + encodeURIComponent(s.id) +
          '&source=auto&name=' + encodeURIComponent(s.name) +
          '&artist=' + encodeURIComponent(s.artist)
      );
      if (rr.ok) {
        ok++;
        const meta = rr.meta || {};
        // 歌手核对：导入的 artist 与解析出的 artist 至少有一个共同名字
        if (s.artist && meta.artist) {
          const a = s.artist.split(/\s*[\/&、,]\s*/).filter(Boolean);
          const hit = a.some((n) => String(meta.artist).includes(n) || n.includes(String(meta.artist)));
          if (!hit) wrong++;
        }
      }
    }
    const good = ok === sample.length && wrong === 0;
    if (!good) allOk = false;
    console.log(
      c.label.padEnd(12),
      good ? '✅' : '⚠ ',
      `${pl.songs.length} 首 | 抽查可播 ${ok}/${sample.length}` + (wrong ? ` | 歌手不符 ${wrong}` : '') + ` | ${pl.name}`
    );
  }
  console.log('\n' + (allOk ? '✅ 四个平台全部通过' : '⚠ 有项目未通过'));
})();

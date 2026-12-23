'use strict';
// 验证 gdstudio 兜底：能单独走通，且不影响正常解析
const BASE = 'http://127.0.0.1:17631';
const get = async (p, t = 60000) => (await fetch(BASE + p, { signal: AbortSignal.timeout(t) })).json();

const results = [];
const ok = (n, p, e) => { results.push(p); console.log((p ? '✅' : '❌') + ' ' + n + (e ? '  → ' + e : '')); };

(async () => {
  // 1) 单独走 gdstudio（prefer=gds）
  const free = ['1901371647', '2063487880', '1330348068'];
  let hit = 0;
  for (const id of free) {
    const r = await get('/api/resolve?id=' + id + '&source=gds');
    if (r.ok) hit++;
    console.log('   ' + id + ' → ' + (r.ok ? '✅ ' + String(r.url).slice(0, 50) : '空'));
  }
  ok('gdstudio 单独可取免费曲', hit >= 2, hit + '/' + free.length + ' 命中');

  // 2) 正常解析不受影响
  const s = await get('/api/search?kw=' + encodeURIComponent('孤勇者') + '&limit=1');
  const song = (s.songs || [])[0];
  const r2 = await get('/api/resolve?id=' + song.id + '&source=auto');
  ok('auto 解析正常', r2.ok === true, 'source=' + r2.source + ' via=' + ((r2.meta && r2.meta.via) || '-'));

  // 3) VIP 曲不应被误判为可播
  const vip = await get('/api/resolve?id=186016&source=gds');
  ok('VIP 曲仍拿不到（符合预期）', vip.ok === false, 'ok=' + vip.ok);

  const bad = results.filter((x) => !x).length;
  console.log('\n' + (bad ? '❌ ' + bad + ' 项未通过' : '✅ 全部通过') + '（共 ' + results.length + ' 项）');
})();

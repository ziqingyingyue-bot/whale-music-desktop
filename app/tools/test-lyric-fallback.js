'use strict';
// 验证歌词兜底：kg_ / qq_ / 网易云冷门曲
const BASE = 'http://127.0.0.1:17631';
const get = async (p, t = 40000) => {
  const r = await fetch(BASE + p, { signal: AbortSignal.timeout(t) });
  return r.json();
};

const results = [];
const ok = (n, p, e) => { results.push(p); console.log((p ? '✅' : '❌') + ' ' + n + (e ? '  → ' + e : '')); };

(async () => {
  // 1) 酷狗：拿一个真实 hash 的歌词
  const s = await get('/api/search?kw=' + encodeURIComponent('晴天') + '&limit=1');
  const song = (s.songs || [])[0];
  console.log('网易云样本:', song && song.name, song && song.id);

  // 酷狗 hash 从我们自己的搜索里拿不到，这里直接用工装样本
  const kgHash = 'B3A52A7A958BF0AED0EBFBA2E9A818B7';
  let r = await get('/api/lyric?id=' + encodeURIComponent('kg_' + kgHash));
  ok('酷狗歌词兜底', !!r.lrc && r.lrc.length > 100, '来源=' + r.from + ' 长度=' + (r.lrc || '').length);

  // 2) QQ：mid
  const mid = '0039MnYb0qxYhV';
  r = await get('/api/lyric?id=' + encodeURIComponent('qq_' + mid));
  ok('QQ 歌词兜底', !!r.lrc && r.lrc.length > 100, '来源=' + r.from + ' 长度=' + (r.lrc || '').length);

  // 3) 网易云正常曲（不应走兜底）
  r = await get('/api/lyric?id=186016');
  ok('网易云正常路径不变', !!r.lrc && r.from === 'netease', '来源=' + r.from + ' 长度=' + (r.lrc || '').length);

  // 4) 冷门/不存在 id → 走 gdstudio，结果为可能为空但不报错
  r = await get('/api/lyric?id=999999999999');
  ok('不存在的 id 不炸', typeof r.lrc === 'string', '来源=' + r.from + ' 长度=' + (r.lrc || '').length);

  const bad = results.filter((x) => !x).length;
  console.log('\n' + (bad ? '❌ ' + bad + ' 项未通过' : '✅ 全部通过') + '（共 ' + results.length + ' 项）');
})();

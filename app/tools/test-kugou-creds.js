'use strict';
// 酷狗账号凭证：匿名不受影响 + 假账号不炸 + Cookie 自动解析
const BASE = 'http://127.0.0.1:17631';
const get = async (p, t = 40000) => (await fetch(BASE + p, { signal: AbortSignal.timeout(t) })).json();
const post = async (p, b) =>
  (await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b), signal: AbortSignal.timeout(30000) })).json();

const results = [];
const ok = (n, p, e) => { results.push(p); console.log((p ? '✅' : '❌') + ' ' + n + (e ? '  → ' + e : '')); };

(async () => {
  // 清空
  await post('/api/kugou/creds', { cookie: '', userid: '', token: '' });

  let c = await get('/api/kugou/creds');
  ok('默认未配置', c.ok === true && c.ready === false, JSON.stringify(c).slice(0, 70));

  // 匿名取流（kgt 音源走 trackercdn）
  const s = await get('/api/search?kw=' + encodeURIComponent('晴天') + '&limit=1');
  const song = (s.songs || [])[0];
  let r = await get('/api/resolve?id=' + song.id + '&source=kgt');
  ok('匿名仍可正常取流', r.ok === true, 'source=' + r.source + ' 音质=' + (r.quality || '-'));

  // 粘整段 Cookie，应自动抠出 userid/token
  c = await post('/api/kugou/creds', { cookie: 'kg_mid=abc; userid=123456789; token=deadbeef; KuGoo=xyz' });
  ok('Cookie 自动解析 userid', c.userid === '123456789', 'userid=' + c.userid);
  ok('Cookie 自动解析 token', c.hasToken === true, 'hasToken=' + c.hasToken);
  ok('配置完成标记 ready', c.ready === true, 'ready=' + c.ready);

  // 假账号取流：不应崩，最差是拿不到
  r = await get('/api/resolve?id=' + song.id + '&source=kgt');
  ok('假账号不崩（要么成功要么明确失败）', typeof r.ok === 'boolean', 'ok=' + r.ok + ' source=' + (r.source || '-'));

  // 清空恢复
  await post('/api/kugou/creds', { cookie: '', userid: '', token: '' });
  c = await get('/api/kugou/creds');
  ok('清除后回到匿名', c.ready === false, JSON.stringify({ ready: c.ready, userid: c.userid }));

  const bad = results.filter((x) => !x).length;
  console.log('\n' + (bad ? '❌ ' + bad + ' 项未通过' : '✅ 全部通过') + '（共 ' + results.length + ' 项）');
})();

'use strict';
/* 接口冒烟：逐个打一遍 GET 接口，看有没有 5xx / 异常 */
const BASE = 'http://127.0.0.1:17631';

const GETS = [
  ['/api/health', ''],
  ['/api/search?kw=' + encodeURIComponent('周杰伦') + '&limit=2', ''],
  ['/api/song?ids=186016', ''],
  ['/api/lyric?id=186016', ''],
  ['/api/comments?id=186016&limit=2', ''],
  ['/api/playlist?id=2884035', ''],
  ['/api/toplist?id=3778678', ''],
  ['/api/personalized?limit=2', ''],
  ['/api/sources', ''],
  ['/api/library', ''],
  ['/api/license', ''],
  ['/api/recent', ''],
  ['/api/stats', ''],
  ['/api/download/dir', ''],
  ['/api/pet/status', ''],
  ['/api/ai/config', ''],
  ['/api/now', ''],
  ['/api/now/command', ''],
  ['/api/img?u=' + encodeURIComponent('https://p1.music.126.net/x.jpg'), ''],
  ['/api/playlist/remote?from=qq&id=8678598037', ''],
  ['/api/lyric/trans?id=536622304&force=1&lang=ja', '慢接口'],
];

(async () => {
  let bad = 0;
  for (const [p, note] of GETS) {
    const t0 = Date.now();
    try {
      const r = await fetch(BASE + p, { signal: AbortSignal.timeout(90000) });
      const ms = Date.now() - t0;
      const ct = r.headers.get('content-type') || '';
      let extra = '';
      if (/json/.test(ct)) {
        const j = await r.json();
        const keys = Object.keys(j || {}).slice(0, 5).join(',');
        extra = 'keys=' + keys;
        if (j && j.error) extra += ' error=' + j.error;
      } else {
        extra = 'ct=' + ct.split(';')[0];
      }
      const badStatus = r.status >= 500 || r.status === 404;
      if (badStatus) bad++;
      console.log((badStatus ? '❌ ' : '✅ ') + String(r.status).padEnd(4) + ms.toString().padStart(6) + 'ms  ' + p.split('?')[0].padEnd(24) + extra);
    } catch (e) {
      bad++;
      console.log('❌ ERR        ' + p.split('?')[0].padEnd(24) + String(e.message).slice(0, 50));
    }
  }

  /* POST 接口 */
  console.log('\n--- POST ---');
  const POSTS = [
    ['/api/favorites/toggle', { song: { id: '186016', name: '晴天', artist: '周杰伦' } }],
    ['/api/stats', { played: 1, seconds: 10 }],
    ['/api/library/settings', { quality: 'higher' }],
    ['/api/ai/config', {}],
  ];
  for (const [p, body] of POSTS) {
    try {
      const r = await fetch(BASE + p, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
      const j = await r.json();
      const badStatus = r.status >= 500;
      if (badStatus) bad++;
      console.log((badStatus ? '❌ ' : '✅ ') + String(r.status).padEnd(4) + p.padEnd(26) + JSON.stringify(j).slice(0, 80));
    } catch (e) {
      bad++;
      console.log('❌ ERR  ' + p.padEnd(26) + String(e.message).slice(0, 50));
    }
  }

  console.log('\n' + (bad ? '❌ ' + bad + ' 个接口异常' : '✅ 接口全部正常'));
})();

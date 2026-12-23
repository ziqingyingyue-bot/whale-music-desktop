'use strict';
/* 六项新功能回归测试 */
const BASE = 'http://127.0.0.1:17631';
const fs = require('fs');
const path = require('path');

const results = [];
const ok = (name, pass, extra) => {
  results.push({ name, pass, extra: extra || '' });
  console.log((pass ? '✅' : '❌') + ' ' + name + (extra ? '  → ' + extra : ''));
};

async function get(p, t) {
  const r = await fetch(BASE + p, { signal: AbortSignal.timeout(t || 40000) });
  return r.json();
}
async function post(p, body) {
  const r = await fetch(BASE + p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(40000),
  });
  return r.json();
}

(async () => {
  /* 1. 解析缓存：第二次应明显更快 */
  {
    const s = await get('/api/search?kw=' + encodeURIComponent('夜曲 周杰伦') + '&limit=1');
    const song = (s.songs || [])[0];
    const id = String(Date.now());
    const t1 = Date.now();
    const r1 = await get('/api/resolve?id=' + song.id + '&source=auto');
    const d1 = Date.now() - t1;
    const t2 = Date.now();
    const r2 = await get('/api/resolve?id=' + song.id + '&source=auto');
    const d2 = Date.now() - t2;
    ok('解析加速（第二次更快）', r1.ok && r2.ok && d2 < Math.max(80, d1 * 0.6), d1 + 'ms → ' + d2 + 'ms');
    const cacheFile = path.join(process.env.LOCALAPPDATA, 'WhaleMusic', 'data', 'resolve-cache.json');
    ok('解析缓存已落盘', fs.existsSync(cacheFile), cacheFile);
  }

  /* 2. 数据目录在系统目录，不在程序目录 */
  {
    const lib = await get('/api/library');
    const stable = path.join(process.env.LOCALAPPDATA, 'WhaleMusic', 'data', 'library.json');
    ok('用户数据在系统目录', fs.existsSync(stable), stable);
    ok('library 接口可读', !!lib && typeof lib === 'object');
  }

  /* 3. 封面占位：故意给一个不存在的图片地址 */
  {
    const bad = await fetch(
      BASE + '/api/img?u=' + encodeURIComponent('https://music.163.com/this-image-does-not-exist-12345.jpg'),
      { signal: AbortSignal.timeout(20000) }
    );
    const ct = bad.headers.get('content-type') || '';
    const body = await bad.text();
    ok('坏封面返回占位图', bad.status === 200 && /svg/i.test(ct) && body.includes('<svg'), 'status=' + bad.status + ' ct=' + ct);
  }

  /* 4. 歌词翻译 */
  {
    const s = await get('/api/search?kw=' + encodeURIComponent('Lemon 米津玄師') + '&limit=1');
    const song = (s.songs || [])[0];
    const t0 = Date.now();
    const r = await get('/api/lyric/trans?id=' + song.id + '&force=1&lang=ja', 120000);
    const ms = Date.now() - t0;
    const lines = (r.lines || []).filter(Boolean);
    ok('歌词翻译可用', r.ok && lines.length > 5, lines.length + ' 行 / ' + ms + 'ms');
  }

  /* 5. 长按复制：纯前端，这里只验证按钮/接口不冲突（检查 copyText 存在） */
  {
    const appjs = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'app.js'), 'utf8');
    ok('长按复制已实现', appjs.includes('pointerdown') && appjs.includes('copyText(text)'));
  }

  /* 6. AI 陪伴 */
  {
    const cfg = await get('/api/ai/config');
    ok('AI 配置接口可用', cfg.ok === true, 'hasKey=' + cfg.hasKey);
    const chat = await post('/api/ai/chat', { messages: [{ role: 'user', content: 'hi' }] });
    ok('未配 Key 时明确报错', chat.ok === false && chat.error === 'NO_AI_KEY', chat.error || '');
    const petCmd = await post('/api/now/command', { cmd: 'aiChat' });
    const got = await get('/api/now/command');
    ok('桌宠 aiChat 指令放行', got.cmd === 'aiChat', 'cmd=' + (got.cmd || '无'));
  }

  const bad = results.filter((r) => !r.pass);
  console.log('\n' + (bad.length ? '❌ ' + bad.length + ' 项未通过' : '✅ 全部通过') + '（共 ' + results.length + ' 项）');
})();

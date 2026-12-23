'use strict';
/* 在 www.qishui.com 同源上找 luna 接口，并从 JS bundle 里挖 API base */
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

(async () => {
  /* 1) 同源接口 */
  console.log('=== 同源 /luna/* ===');
  for (const p of ['/luna/home/1', '/luna/search?keyword=%E6%99%B4%E5%A4%A9', '/luna/']) {
    try {
      const r = await fetch('https://www.qishui.com' + p, {
        headers: { 'User-Agent': UA, Accept: 'application/json', Referer: 'https://www.qishui.com/' },
        signal: AbortSignal.timeout(10000),
      });
      const t = await r.text();
      console.log(p.padEnd(34), r.status, '|', t.replace(/\s+/g, ' ').slice(0, 100));
    } catch (e) {
      console.log(p.padEnd(34), 'ERR', String(e.message).slice(0, 50));
    }
  }

  /* 2) 抓首页 HTML，找 JS bundle 与接口域名线索 */
  console.log('\n=== 首页资源 ===');
  const r = await fetch('https://www.qishui.com', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
  const html = await r.text();
  const scripts = [...new Set([...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]))];
  console.log('脚本数:', scripts.length);
  scripts.slice(0, 6).forEach((s) => console.log('  ', s));

  /* 3) 从脚本里找接口路径 */
  for (const s of scripts.slice(0, 3)) {
    const url = s.startsWith('http') ? s : 'https://www.qishui.com' + s;
    try {
      const jr = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
      const js = await jr.text();
      const paths = [...new Set([...js.matchAll(/["'`](\/luna\/[a-zA-Z0-9_\/\-.]+)["'`]/g)].map((m) => m[1]))].slice(0, 25);
      console.log('\nJS:', url.slice(0, 80), 'len=' + js.length);
      if (paths.length) console.log('  接口路径:', paths.join('\n    '));
      const hosts = [...new Set([...js.matchAll(/https?:\/\/[a-z0-9.\-]*(?:qishui|luna|douyin|bytedance)[a-z0-9.\-]*/gi)].map((m) => m[0]))].slice(0, 12);
      if (hosts.length) console.log('  域名:', hosts.join(', '));
    } catch (e) {
      console.log('JS 抓取失败:', String(e.message).slice(0, 50));
    }
  }
})();

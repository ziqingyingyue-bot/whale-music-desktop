'use strict';
// 测 DEAD_HOSTS 里这些域名现在到底通不通
const hosts = [
  'raw.githubusercontent.com',
  'tg.beiji.qzz.io',
  'music-api2.cenguigui.cn',
  'flower.tempmusics.tk',
  'music.ikun0014.top',
];
(async () => {
  for (const h of hosts) {
    const t0 = Date.now();
    try {
      const r = await fetch('https://' + h + '/', { signal: AbortSignal.timeout(8000), redirect: 'follow' });
      console.log('✅ ' + h.padEnd(30) + r.status + '  ' + (Date.now() - t0) + 'ms');
    } catch (e) {
      console.log('❌ ' + h.padEnd(30) + 'ERR ' + String(e.cause && e.cause.code || e.message).slice(0, 50) + '  ' + (Date.now() - t0) + 'ms');
    }
  }
})();

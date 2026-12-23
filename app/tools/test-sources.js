/* 测试：加载所有音源脚本，打印支持的平台/音质，并试着解析一首歌 */
process.on('unhandledRejection', (e) => console.log('[未捕获]', e && e.message));
process.on('uncaughtException', (e) => console.log('[异常]', e && e.message));
const { SourceManager } = require('../lxsource');
const path = require('path');

(async () => {
  const dir = path.join(__dirname, '..', 'sources');
  const mgr = new SourceManager(dir);
  const t0 = Date.now();
  await mgr.loadAll();
  console.log(`加载完成，用时 ${Date.now() - t0}ms\n`);

  for (const s of mgr.status()) {
    const plats = Object.keys(s.platforms);
    const detail = plats
      .map((p) => `${p}(${(s.platforms[p].qualitys || []).join('/')})`)
      .join('  ');
    console.log(`${s.inited ? '✔' : '✘'} ${s.name}`);
    if (s.inited) console.log('   ', detail);
    else console.log('    失败:', s.error, s.logs.map((l) => l.text).join(' | ').slice(0, 150));
  }

  // 用《晴天》试探各平台的解析
  const song = {
    songmid: '186016',
    id: '186016',
    name: '晴天',
    singer: '周杰伦',
    albumName: '叶惠美',
    albumId: '18875',
    interval: '04:29',
    source: 'wy',
    img: '',
  };

  console.log('\n=== 尝试解析《晴天》 ===');
  for (const q of ['128k', '320k', 'flac']) {
    const r = await mgr.resolve('wy', song, q);
    if (r.url) {
      console.log(`wy ${q} → ${r.script} | ${r.quality} | ${r.url.slice(0, 90)}...`);
      break;
    } else {
      console.log(`wy ${q} → 失败`, JSON.stringify(r.tried).slice(0, 200));
    }
  }
  process.exit(0);
})();


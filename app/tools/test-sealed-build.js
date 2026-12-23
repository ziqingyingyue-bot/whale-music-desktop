'use strict';
// 验证构建产物：目录无 js、VBS 能起服务、页面正常、混淆生效
const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');

const DIR = 'C:\\Users\\user\\Desktop\\whale-music-port\\dist-lite\\鲸鱼音乐-加固版';
const PORTFILE = path.join(DIR, 'port.txt');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const ok = (n, p, e) => { results.push(p); console.log((p ? '✅' : '❌') + ' ' + n + (e ? '  → ' + e : '')); };

(async () => {
  /* 1) 目录检查 */
  const files = fs.readdirSync(DIR);
  ok('目录里没有 .js', !files.some((f) => f.endsWith('.js')), files.join(', '));
  ok('有 鲸鱼音乐.exe', files.includes('鲸鱼音乐.exe'), (fs.statSync(path.join(DIR, '鲸鱼音乐.exe')).size / 1048576).toFixed(1) + 'MB');

  const vbs = path.join(DIR, '启动鲸鱼音乐.vbs');
  const head = fs.readFileSync(vbs).slice(0, 2);
  ok('VBS 是 UTF-16LE', head[0] === 0xff && head[1] === 0xfe);

  /* 2) 起服务（走 cmd start，和 VBS 一样） */
  try { if (fs.existsSync(PORTFILE)) fs.unlinkSync(PORTFILE); } catch {}
  execFileSync('cmd.exe', ['/c', 'start', '', path.join(DIR, '鲸鱼音乐.exe'), '--port=17821', '--portfile=' + PORTFILE, '--idle-exit=60'], {
    cwd: DIR,
    stdio: 'ignore',
  });

  let port = '';
  for (let i = 0; i < 80; i++) {
    await sleep(200);
    try {
      port = String(fs.readFileSync(PORTFILE, 'utf8')).trim();
      if (port) break;
    } catch {}
  }
  ok('服务启动并写 port.txt', !!port, 'port=' + port);

  if (port) {
    const health = await (await fetch('http://127.0.0.1:' + port + '/api/health', { signal: AbortSignal.timeout(5000) })).json().catch(() => null);
    ok('health', !!health && health.ok === true, JSON.stringify(health));

    const page = await fetch('http://127.0.0.1:' + port + '/', { signal: AbortSignal.timeout(5000) });
    const html = await page.text();
    ok('首页来自内嵌资源', page.ok && html.includes('鲸鱼音乐'), page.status + ' ' + html.length + ' 字节');

    const jsRes = await fetch('http://127.0.0.1:' + port + '/js/app.js', { signal: AbortSignal.timeout(5000) });
    const jsText = await jsRes.text();
    ok('渲染层已混淆', jsRes.ok && jsText.includes('_0x') && !jsText.includes('长按歌曲行'), jsText.length + ' 字节');

    const src = await (await fetch('http://127.0.0.1:' + port + '/api/sources', { signal: AbortSignal.timeout(30000) })).json().catch(() => null);
    ok('音源脚本加载', !!src && src.ready > 0, src ? src.ready + '/' + src.total : '');

    const pet = await (await fetch('http://127.0.0.1:' + port + '/api/pet/status', { signal: AbortSignal.timeout(5000) })).json().catch(() => null);
    ok('桌宠接口', !!pet && pet.ok === true, JSON.stringify(pet));
  }

  /* 3) 清理 */
  try {
    spawn('taskkill', ['/IM', '鲸鱼音乐.exe', '/F'], { stdio: 'ignore' });
  } catch {}
  await sleep(800);
  try { if (fs.existsSync(PORTFILE)) fs.unlinkSync(PORTFILE); } catch {}

  const bad = results.filter((x) => !x).length;
  console.log('\n' + (bad ? '❌ ' + bad + ' 项未通过' : '✅ 全部通过') + '（共 ' + results.length + ' 项）');
})();

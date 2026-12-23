'use strict';
/* 验证 AI 会员闸门：免费用户被拦、会员放行 */
const BASE = 'http://127.0.0.1:17631';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const results = [];
const ok = (n, p, e) => { results.push(p); console.log((p ? '✅' : '❌') + ' ' + n + (e ? '  → ' + e : '')); };

async function get(port, p, t) {
  return (await fetch('http://127.0.0.1:' + port + p, { signal: AbortSignal.timeout(t || 30000) })).json();
}
async function post(port, p, body) {
  return (
    await fetch('http://127.0.0.1:' + port + p, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(30000),
    })
  ).json();
}

const APP = path.join(__dirname, '..');
function startServer(port, dataDir) {
  return spawn(process.execPath, ['server.js'], {
    cwd: APP,
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, PORT: String(port), WHALE_DATA_DIR: dataDir },
  });
}
async function waitUp(port) {
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 400));
    try {
      const r = await fetch('http://127.0.0.1:' + port + '/api/health', { signal: AbortSignal.timeout(2000) });
      if (r.ok) return true;
    } catch {}
  }
  return false;
}
function killTree(child) {
  return new Promise((res) => {
    try { spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }).on('exit', () => res()); }
    catch { res(); }
  });
}

(async () => {
  /* ---- 免费用户（体验已过期）---- */
  const freeDir = path.join(process.env.TEMP, 'whale-free-ai');
  fs.rmSync(freeDir, { recursive: true, force: true });
  fs.mkdirSync(freeDir, { recursive: true });
  fs.writeFileSync(
    path.join(freeDir, 'library.json'),
    JSON.stringify({
      playlists: [], favorites: [], recent: [],
      settings: { quality: 'standard', source: 'auto', enhance: 'off', volume: 0.8, theme: 'light' },
      stats: { plays: 0, seconds: 0 },
      license: { plan: 'free', exp: '', code: '', trialStart: Date.now() - 40 * 86400000, activatedAt: 0 },
      profile: { nickname: '免费用户', bio: '', avatar: '' },
    }, null, 2),
    'utf8'
  );

  let child = startServer(17661, freeDir);
  if (!(await waitUp(17661))) { console.log('免费实例未启动'); process.exit(1); }

  const lic = await get(17661, '/api/license');
  ok('免费用户状态', lic.pro === false, 'plan=' + lic.plan);

  const chat = await post(17661, '/api/ai/chat', { messages: [{ role: 'user', content: 'hi' }] });
  ok('免费用户聊天被拦', chat.ok === false && chat.error === 'AI_REQUIRES_PRO', chat.error || 'ok=' + chat.ok);

  const saveCfg = await post(17661, '/api/ai/config', { key: 'sk-test-free' });
  ok('免费用户不能保存 Key', saveCfg.ok === false && saveCfg.error === 'AI_REQUIRES_PRO', saveCfg.error || '');

  const cfgRead = await get(17661, '/api/ai/config');
  ok('配置读取带 pro 字段', cfgRead.pro === false, 'pro=' + cfgRead.pro);

  /* 免费用户的歌词翻译仍走免费通道（不应被 AI 闸门拦死） */
  const s = await get(17661, '/api/search?kw=' + encodeURIComponent('Lemon 米津玄師') + '&limit=1', 20000);
  const song = (s.songs || [])[0];
  if (song) {
    const tr = await get(17661, '/api/lyric/trans?id=' + song.id + '&force=1&lang=ja', 120000);
    const n = (tr.lines || []).filter(Boolean).length;
    ok('免费用户仍可翻译（免费通道）', tr.ok === true && n > 3, n + ' 行');
  }

  await killTree(child);
  await new Promise((r) => setTimeout(r, 1500));

  /* ---- 会员 ----
     trialStart = 今天 → 体验会员（pro=true） */
  const proDir = path.join(process.env.TEMP, 'whale-pro-ai');
  fs.rmSync(proDir, { recursive: true, force: true });
  fs.mkdirSync(proDir, { recursive: true });
  fs.writeFileSync(
    path.join(proDir, 'library.json'),
    JSON.stringify({
      playlists: [], favorites: [], recent: [],
      settings: { quality: 'standard', source: 'auto', enhance: 'off', volume: 0.8, theme: 'light' },
      stats: { plays: 0, seconds: 0 },
      license: { plan: 'free', exp: '', code: '', trialStart: Date.now(), activatedAt: 0 },
      profile: { nickname: '会员用户', bio: '', avatar: '' },
    }, null, 2),
    'utf8'
  );

  child = startServer(17662, proDir);
  if (!(await waitUp(17662))) { console.log('会员实例未启动'); process.exit(1); }

  const lic2 = await get(17662, '/api/license');
  ok('会员状态', lic2.pro === true, 'plan=' + lic2.plan);

  const chat2 = await post(17662, '/api/ai/chat', { messages: [{ role: 'user', content: 'hi' }] });
  ok('会员可通过闸门（未配 Key → NO_AI_KEY）', chat2.ok === false && chat2.error === 'NO_AI_KEY', chat2.error || '');

  const save2 = await post(17662, '/api/ai/config', { key: 'sk-test-pro' });
  ok('会员可保存 Key', save2.ok === true, 'hasKey=' + (save2.hasKey || false));

  const cfg2 = await get(17662, '/api/ai/config');
  ok('Key 只回掩码', cfg2.hasKey === true && !String(cfg2.keyMask).includes('test'), 'mask=' + cfg2.keyMask);

  await killTree(child);
  fs.rmSync(freeDir, { recursive: true, force: true });
  fs.rmSync(proDir, { recursive: true, force: true });

  const bad = results.filter((x) => !x).length;
  console.log('\n' + (bad ? '❌ ' + bad + ' 项未通过' : '✅ 全部通过') + '（共 ' + results.length + ' 项）');
})();

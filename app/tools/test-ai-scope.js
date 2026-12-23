'use strict';
/*
 * 按修正后的语义验证：
 *   免费用户 → 可保存 Key、可翻译；聊天被拦
 *   会员     → 聊天放行
 */
const BASE = 17664;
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
const startServer = (port, dir) =>
  spawn(process.execPath, ['server.js'], {
    cwd: APP, stdio: 'ignore', windowsHide: true,
    env: { ...process.env, PORT: String(port), WHALE_DATA_DIR: dir },
  });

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
const killTree = (child) =>
  new Promise((res) => {
    try { spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }).on('exit', () => res()); }
    catch { res(); }
  });

function writeLib(dir, expired) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'library.json'),
    JSON.stringify({
      playlists: [], favorites: [], recent: [],
      settings: { quality: 'standard', source: 'auto', enhance: 'off', volume: 0.8, theme: 'light' },
      stats: { plays: 0, seconds: 0 },
      license: {
        plan: 'free', exp: '', code: '',
        trialStart: Date.now() - (expired ? 40 : 0) * 86400000,
        activatedAt: 0,
      },
      profile: { nickname: expired ? '免费用户' : '会员用户', bio: '', avatar: '' },
    }, null, 2),
    'utf8'
  );
}

(async () => {
  /* ---------- 免费用户 ---------- */
  const freeDir = path.join(process.env.TEMP, 'whale-ai-free2');
  writeLib(freeDir, true);
  let child = startServer(BASE, freeDir);
  if (!(await waitUp(BASE))) { console.log('免费实例未启动'); process.exit(1); }

  const lic = await get(BASE, '/api/license');
  ok('免费用户', lic.pro === false, 'plan=' + lic.plan);

  const save = await post(BASE, '/api/ai/config', { key: 'sk-free-test-1234' });
  ok('免费用户可保存 Key（翻译要用）', save.ok === true, 'hasKey=' + (save.hasKey || false));

  const cfg = await get(BASE, '/api/ai/config');
  ok('Key 只回掩码', cfg.hasKey === true && !String(cfg.keyMask).includes('free-test'), 'mask=' + cfg.keyMask);

  const chat = await post(BASE, '/api/ai/chat', { messages: [{ role: 'user', content: 'hi' }] });
  ok('免费用户聊天被拦（AI 陪伴=会员）', chat.ok === false && chat.error === 'AI_REQUIRES_PRO', chat.error || '');

  // 翻译：有 Key 时会尝试 AI（这里 Key 是假的 → 会退回免费通道或失败，不应因会员被拦）
  const s = await get(BASE, '/api/search?kw=' + encodeURIComponent('Lemon 米津玄師') + '&limit=1', 20000);
  const song = (s.songs || [])[0];
  if (song) {
    const tr = await get(BASE, '/api/lyric/trans?id=' + song.id + '&force=1&lang=ja', 150000);
    const n = (tr.lines || []).filter(Boolean).length;
    const blockedByPro = tr.error === 'AI_REQUIRES_PRO';
    ok('免费用户翻译不被会员拦', !blockedByPro, blockedByPro ? '被拦了' : n + ' 行');
  }

  await killTree(child);
  await new Promise((r) => setTimeout(r, 1500));

  /* ---------- 会员 ---------- */
  const proDir = path.join(process.env.TEMP, 'whale-ai-pro2');
  writeLib(proDir, false);
  child = startServer(BASE + 1, proDir);
  if (!(await waitUp(BASE + 1))) { console.log('会员实例未启动'); process.exit(1); }

  const lic2 = await get(BASE + 1, '/api/license');
  ok('会员', lic2.pro === true, 'plan=' + lic2.plan);

  const chat2 = await post(BASE + 1, '/api/ai/chat', { messages: [{ role: 'user', content: 'hi' }] });
  ok('会员聊天放行（未配 Key → NO_AI_KEY）', chat2.ok === false && chat2.error === 'NO_AI_KEY', chat2.error || '');

  await killTree(child);
  fs.rmSync(freeDir, { recursive: true, force: true });
  fs.rmSync(proDir, { recursive: true, force: true });

  const bad = results.filter((x) => !x).length;
  console.log('\n' + (bad ? '❌ ' + bad + ' 项未通过' : '✅ 全部通过') + '（共 ' + results.length + ' 项）');
})();

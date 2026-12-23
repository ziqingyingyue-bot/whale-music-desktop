'use strict';
// 验证桌面版：包结构 + fuses 状态 + RunAsNode 是否真的被禁
const fs = require('fs');
const path = require('path');

const APP_DIR = 'C:\\Users\\user\\Desktop\\whale-music-port\\dist\\鲸鱼音乐';
const RES = path.join(APP_DIR, 'resources');
const EXE = path.join(APP_DIR, 'WhaleMusic.exe');

const results = [];
const ok = (n, p, e) => { results.push(p); console.log((p ? '✅' : '❌') + ' ' + n + (e ? '  → ' + e : '')); };

(async () => {
  /* 1) 包结构 */
  ok('resources/app.asar 存在', fs.existsSync(path.join(RES, 'app.asar')),
    fs.existsSync(path.join(RES, 'app.asar')) ? (fs.statSync(path.join(RES, 'app.asar')).size / 1048576).toFixed(1) + 'MB' : '');
  ok('resources/app 目录已删除', !fs.existsSync(path.join(RES, 'app')));
  const unpacked = path.join(RES, 'app.asar.unpacked');
  ok('app.asar.unpacked/{assets,pet} 存在',
    fs.existsSync(path.join(unpacked, 'assets')) && fs.existsSync(path.join(unpacked, 'pet')),
    fs.existsSync(unpacked) ? fs.readdirSync(unpacked).join(', ') : '');
  ok('pet.ps1 在解包目录里', fs.existsSync(path.join(unpacked, 'pet', 'pet.ps1')));
  ok('桌宠图片在解包目录里', fs.existsSync(path.join(unpacked, 'assets', 'whale_pet.png')));

  /* 2) asar 内容抽查 */
  const asar = require('@electron/asar');
  const list = asar.listPackage(path.join(RES, 'app.asar'));
  ok('asar 里有 server.js', list.some((f) => f.endsWith('\\server.js') || f.endsWith('/server.js')), list.length + ' 个条目');
  ok('asar 里有 renderer', list.some((f) => f.includes('renderer')));

  /* 3) fuses 状态 */
  const { getCurrentFuseWire, FuseV1Options, FuseState } = require('@electron/fuses');
  const wire = await getCurrentFuseWire(EXE);
  const name = (k) => (FuseState[wire[k]] || String(wire[k]));
  const f = (k) => name(FuseV1Options[k]);
  console.log('\n当前 fuses:');
  for (const k of ['RunAsNode', 'EnableNodeOptionsEnvironmentVariable', 'EnableNodeCliInspectArguments', 'OnlyLoadAppFromAsar', 'EnableEmbeddedAsarIntegrityValidation']) {
    console.log('  ' + k.padEnd(40) + (FuseState[wire[FuseV1Options[k]]] || wire[FuseV1Options[k]]));
  }
  ok('RunAsNode 已禁用', f('RunAsNode') === 'DISABLE', f('RunAsNode'));
  ok('NODE_OPTIONS 已禁用', f('EnableNodeOptionsEnvironmentVariable') === 'DISABLE', f('EnableNodeOptionsEnvironmentVariable'));
  ok('--inspect 已禁用', f('EnableNodeCliInspectArguments') === 'DISABLE', f('EnableNodeCliInspectArguments'));
  ok('OnlyLoadAppFromAsar 已开启', f('OnlyLoadAppFromAsar') === 'ENABLE', f('OnlyLoadAppFromAsar'));

  const bad = results.filter((x) => !x).length;
  console.log('\n' + (bad ? '❌ ' + bad + ' 项未通过' : '✅ 全部通过') + '（共 ' + results.length + ' 项）');
})();

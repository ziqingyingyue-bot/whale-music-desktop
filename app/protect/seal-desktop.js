'use strict';
/*
 * CLI 包装：给 build-dist.js 用同步方式调用 asar + fuses。
 *   node protect/seal-desktop.js <appDir> <resourcesAppDir>
 */
const path = require('path');
const { hardenDesktop } = require('./desktop');

const appDir = process.argv[2];
const resDir = process.argv[3];

if (!appDir || !resDir) {
  console.error('用法: node protect/seal-desktop.js <appDir> <resourcesAppDir>');
  process.exit(1);
}

hardenDesktop({
  appDir,
  resDir,
  exeName: 'WhaleMusic.exe',
  fuses: process.env.SKIP_FUSES !== '1',
  log: (m) => console.log(m),
})
  .then(() => process.exit(0))
  .catch((e) => {
    console.error('  ✗ asar/fuses 失败：' + (e && e.message));
    process.exit(1);
  });

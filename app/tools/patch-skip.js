'use strict';
// 给 build-lite.js 和 build-dist.js 的 SKIP 补上构建产物/保护目录，避免被打进包
const fs = require('fs');
const path = require('path');
const app = process.argv[2];

function patch(file, extra) {
  let s = fs.readFileSync(file, 'utf8');
  if (s.includes('.build-sealed')) return console.log('· ' + path.basename(file) + ' 已有');
  // 在 SKIP 数组的第一个元素前插入
  const m = s.match(/const SKIP = new Set\(\[([\s\S]*?)\]\);/);
  if (!m) return console.log('✗ ' + path.basename(file) + ' 找不到 SKIP');
  const list = m[1].split(',').map((x) => x.trim()).filter(Boolean);
  const merged = [...new Set([...list, ...extra.map((e) => "'" + e + "'")])].join(', ');
  s = s.replace(m[0], 'const SKIP = new Set([' + merged + ']);');
  fs.writeFileSync(file, s, 'utf8');
  console.log('✓ ' + path.basename(file) + ' SKIP 已补');
}

patch(path.join(app, 'build-lite.js'), ['.build-sealed', 'build', 'protect', 'build-lite-sealed.js', 'build-sea.js', 'package-lock.json']);
patch(path.join(app, 'build-dist.js'), ['.build-sealed', 'build-lite-sealed.js', 'build-lite.js', 'package.json']);

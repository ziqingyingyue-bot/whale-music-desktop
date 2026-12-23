'use strict';
/* 抽查文件清单里的说明字段是否正常 */
const fs = require('fs');
const path = require('path');
const lines = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', '文件清单.md'), 'utf8').split(/\r?\n/);

const want = ['server.js', 'main.js', 'app.js', 'audio.js', 'pet.ps1', 'lxsource.js', 'license.js', 'app.css', 'views.js', 'api.js'];
let shown = 0;
for (const l of lines) {
  const m = l.match(/^\| `([^`]+)` \| ([^|]+) \|(.*)\|$/);
  if (!m) continue;
  if (!want.includes(m[1])) continue;
  console.log(m[1].padEnd(16) + m[2].trim().padEnd(11) + (m[3].trim() || '（无说明）'));
  if (++shown >= 12) break;
}

console.log('\n--- 目录汇总 ---');
const start = lines.findIndex((l) => l.includes('## 一、按目录汇总'));
console.log(lines.slice(start, start + 22).join('\n'));

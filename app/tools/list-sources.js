'use strict';
// 从生成好的清单里提取「源码类」文件列表（紧凑打印）
const fs = require('fs');
const path = require('path');
const doc = path.join(__dirname, '..', '..', 'docs', '文件清单.md');
const lines = fs.readFileSync(doc, 'utf8').split(/\r?\n/);

let cur = '';
const groups = new Map();
let inSource = false;

for (const l of lines) {
  if (l.startsWith('## 二、')) { inSource = true; continue; }
  if (l.startsWith('## 三、')) break;
  if (!inSource) continue;

  const m = l.match(/^### `(.+?)`（(\d+) 个）/);
  if (m) { cur = m[1]; groups.set(cur, []); continue; }
  const f = l.match(/^\| `([^`]+)` \|/);
  if (f && cur) groups.get(cur).push(f[1]);
}

console.log('源码类文件共 ' + [...groups.values()].reduce((s, a) => s + a.length, 0) + ' 个\n');
for (const [g, files] of groups) {
  if (!files.length) continue;
  console.log('■ ' + g + '  (' + files.length + ')');
  console.log('  ' + files.join('  '));
  console.log('');
}

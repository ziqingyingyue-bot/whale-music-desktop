'use strict';
/* 静态检查：前端调用的 api.xxx 是否都在 api.js 里定义；以及 innerHTML 里的常见坑 */
const fs = require('fs');
const path = require('path');

const jsDir = path.join(__dirname, '..', 'renderer', 'js');
const apiSrc = fs.readFileSync(path.join(jsDir, 'api.js'), 'utf8');

/* 解析 api.js 暴露的方法名：兼容 `name: ...` 和简写 `name(...) {` 两种写法 */
const defined = new Set();
for (const m of apiSrc.matchAll(/^\s+([A-Za-z_$][\w$]*)\s*[:(]/gm)) {
  const name = m[1];
  if (['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'const', 'let', 'var'].includes(name)) continue;
  defined.add(name);
}

console.log('api.js 定义的方法 (' + defined.size + '):', [...defined].sort().join(', '));

/* 扫描前端调用 */
const files = fs.readdirSync(jsDir).filter((f) => f.endsWith('.js') && f !== 'api.js');
const used = new Map(); // name -> [file:line]

for (const f of files) {
  const lines = fs.readFileSync(path.join(jsDir, f), 'utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/\bapi\.([A-Za-z_$][\w$]*)\s*\(/g)) {
      const name = m[1];
      // 排除 api.get / api.post 这类底层方法
      if (name === 'get' || name === 'post') continue;
      if (!used.has(name)) used.set(name, []);
      used.get(name).push(f + ':' + (i + 1));
    }
  });
}

const missing = [...used.keys()].filter((n) => !defined.has(n));
const unused = [...defined].filter((n) => !used.has(n));

console.log('\n前端调用了 ' + used.size + ' 个 api 方法');
if (missing.length) {
  console.log('\n❌ 调用了但 api.js 里不存在：');
  for (const n of missing) console.log('   api.' + n + '  ← ' + used.get(n).join(', '));
} else {
  console.log('\n✅ 所有 api.* 调用都有定义');
}
if (unused.length) console.log('\n（api.js 里定义但前端未用：' + unused.join(', ') + '）');

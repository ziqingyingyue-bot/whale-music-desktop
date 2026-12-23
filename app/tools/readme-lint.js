'use strict';
/* README 结构体检：重复标题 / 表格列数 / 代码块闭合 */
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '..', '..', 'README.md');
const lines = fs.readFileSync(file, 'utf8').split('\n');

const problems = [];

/* 1) 重复标题 */
const h3 = lines.filter((l) => /^### /.test(l)).map((l) => l.trim());
const dupH3 = h3.filter((t, i) => h3.indexOf(t) !== i);
if (dupH3.length) problems.push('重复的三级标题：' + [...new Set(dupH3)].join(' / '));

/* 2) 表格列数一致性 */
let inTable = false;
let cols = 0;
lines.forEach((l, i) => {
  const t = l.trim();
  if (t.startsWith('|')) {
    const c = t.split('|').length - 2;
    if (!inTable) { inTable = true; cols = c; }
    else if (c !== cols) problems.push(`第 ${i + 1} 行表格列数不一致（${c} vs ${cols}）：${t.slice(0, 50)}`);
  } else {
    inTable = false;
  }
});

/* 3) 代码块闭合 */
const fences = lines.filter((l) => l.trim().startsWith('```')).length;
if (fences % 2 !== 0) problems.push('代码块没有成对闭合（``` 数量为奇数：' + fences + '）');

/* 4) 空标题 / 连续空行过多 */
lines.forEach((l, i) => {
  if (/^#{2,4}\s*$/.test(l)) problems.push(`第 ${i + 1} 行是空标题`);
});

/* 5) 列表符号不规范（- 后缺空格） */
lines.forEach((l, i) => {
  const t5 = l.replace(/\r$/, "");
  if (/^-\S/.test(t5) && !/^-{3,}$/.test(t5)) problems.push(`第 ${i + 1} 行列表缺空格：${t5.slice(0, 30)}`);
});

console.log('行数:', lines.length);
console.log('标题统计: h1=' + lines.filter((l) => /^# /.test(l)).length +
  ' h2=' + lines.filter((l) => /^## /.test(l)).length +
  ' h3=' + h3.length +
  ' h4=' + lines.filter((l) => /^#### /.test(l)).length);
console.log('代码块围栏数:', fences);
console.log(problems.length ? '\n发现问题:\n' + problems.join('\n') : '\n未发现结构问题');

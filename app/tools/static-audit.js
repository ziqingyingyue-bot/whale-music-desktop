'use strict';
/* 静态体检：重复函数定义、可疑 console 输出、可能的 null 解引用模式 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const files = ['server.js', 'license.js', 'lxsource.js', 'download.js'];
const rendererFiles = fs.readdirSync(path.join(ROOT, 'renderer', 'js')).filter((f) => f.endsWith('.js'));

const problems = [];
const notes = [];

/* 1) 重复的顶层函数定义 */
for (const f of files) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const names = new Map();
  for (const m of src.matchAll(/^(?:async )?function ([A-Za-z_$][\w$]*)\s*\(/gm)) {
    names.set(m[1], (names.get(m[1]) || 0) + 1);
  }
  const dup = [...names].filter(([, n]) => n > 1);
  if (dup.length) problems.push(f + ' 重复函数定义: ' + dup.map(([n, c]) => n + '×' + c).join(', '));
}

/* 2) 疑似调试输出（会把 key/敏感信息打出来） */
for (const f of [...files, ...rendererFiles.map((x) => 'renderer/js/' + x)]) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  src.split(/\r?\n/).forEach((line, i) => {
    if (!/console\.(log|debug)\(/.test(line)) return;
    if (/(key|token|authorization|secret)/i.test(line) && !/whale|鲸鱼/i.test(line)) {
      problems.push(f + ':' + (i + 1) + ' 可能打印敏感信息: ' + line.trim().slice(0, 80));
    }
  });
}

/* 3) 明显的 null 解引用：xxx.yyy 且 xxx 来自可能返回 null 的调用 */
const risky = [
  [/\(await ([a-zA-Z]+)\([^)]*\)\)\.([a-zA-Z]+)/g, 'await 结果直接取属性'],
];
for (const f of files) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  for (const [re, label] of risky) {
    for (const m of src.matchAll(re)) {
      notes.push(f + ' ' + label + ': ' + m[0].slice(0, 60));
    }
  }
}

/* 4) 前端 document.querySelector('#x') 后立刻 .prop 调用，未判空 */
for (const f of rendererFiles) {
  const src = fs.readFileSync(path.join(ROOT, 'renderer', 'js', f), 'utf8');
  src.split(/\r?\n/).forEach((line, i) => {
    if (/document\.querySelector\([^)]*\)\.[a-zA-Z]/.test(line)) {
      notes.push('renderer/js/' + f + ':' + (i + 1) + ' querySelector 直接取属性');
    }
  });
}

console.log('=== 问题 ===');
console.log(problems.length ? problems.join('\n') : '（无）');
console.log('\n=== 提示（不一定错）===');
console.log(notes.length ? [...new Set(notes)].slice(0, 15).join('\n') : '（无）');

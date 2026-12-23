'use strict';
/**
 * 文档一致性检查
 *
 *   node app/tools/doc-check.js
 *
 * 校验三件事：
 *   1. server.js 里的每个 /api 接口，README 的接口清单里必须有
 *   2. README 里写的接口，代码里必须真的存在（防止文档写了已删的接口）
 *   3. 版本号在三处保持一致：package.json / README 标题 / server.js 的 health 返回
 *
 * 退出码：0 全部通过，1 有问题。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const APP = path.join(ROOT, 'app');
const readme = path.join(ROOT, 'README.md');
const server = path.join(APP, 'server.js');
const pkg = path.join(APP, 'package.json');

const problems = [];
const warns = [];

/* ---------- 1. 代码里的接口 ---------- */
const serverSrc = fs.readFileSync(server, 'utf8');
const codeRoutes = new Set(
  [...serverSrc.matchAll(/case '(\/api\/[A-Za-z0-9_/-]+)'/g)].map((m) => m[1])
);

/* ---------- 2. README 里的接口 ---------- */
const doc = fs.readFileSync(readme, 'utf8');
const docRoutes = new Set([...doc.matchAll(/`(\/api\/[A-Za-z0-9_/-]+)/g)].map((m) => m[1]));

/* 接口清单章节（## 十七）里的名字才算"已文档化"，
   其它章节提到接口不算，避免"顺带提一句"就蒙混过关 */
const ch17Start = doc.indexOf('## 十七、本地接口清单');
const ch17End = doc.indexOf('## 十八、', ch17Start);
const ch17 = ch17Start > -1 ? doc.slice(ch17Start, ch17End > -1 ? ch17End : undefined) : '';
const listedRoutes = new Set([...ch17.matchAll(/`(\/api\/[A-Za-z0-9_/-]+)/g)].map((m) => m[1]));

/* ---------- 3. 比对 ---------- */
const missingInDoc = [...codeRoutes].filter((r) => !listedRoutes.has(r)).sort();
const staleInDoc = [...listedRoutes].filter((r) => !codeRoutes.has(r)).sort();

if (missingInDoc.length) {
  problems.push('代码里有、接口清单没写：\n  ' + missingInDoc.join('\n  '));
}
if (staleInDoc.length) {
  // 文档写了但代码没有：可能代码改名/删除，属于硬问题
  problems.push('接口清单写了、代码里没有：\n  ' + staleInDoc.join('\n  '));
}

/* ---------- 4. 版本一致性 ---------- */
let pkgVer = '';
try {
  // 去掉可能的 BOM，否则 JSON.parse 会失败
  pkgVer = JSON.parse(fs.readFileSync(pkg, 'utf8').replace(/^\uFEFF/, '')).version || '';
} catch {}
const readmeVer = (doc.match(/^# .*v(\d+\.\d+\.\d+)/m) || [])[1] || '';
const healthVer = (serverSrc.match(/app: 'whale-music-desktop',\s*version: '([\d.]+)'/) || [])[1] || '';

const versions = [
  ['package.json', pkgVer],
  ['README 标题', readmeVer],
  ['server.js health', healthVer],
].filter(([, v]) => v);

const uniq = new Set(versions.map(([, v]) => v));
if (uniq.size > 1) {
  problems.push('版本号不一致：\n  ' + versions.map(([k, v]) => `${k} = ${v}`).join('\n  '));
}

/* ---------- 5. 反向检查：README 提到的接口是否都存在 ---------- */
const ghost = [...docRoutes].filter((r) => !codeRoutes.has(r)).sort();
if (ghost.length) {
  warns.push('README 提到但代码里没有的接口（可能是旧写法）：\n  ' + ghost.join('\n  '));
}

/* ---------- 输出 ---------- */
console.log('代码接口数量:', codeRoutes.size);
console.log('清单记录数量:', listedRoutes.size);
console.log('版本:', versions.map(([k, v]) => `${k}=${v}`).join(' | '));

if (warns.length) {
  console.log('\n⚠ 提醒:\n' + warns.join('\n'));
}
if (problems.length) {
  console.log('\n✗ 发现问题:\n' + problems.join('\n\n'));
  process.exit(1);
}
console.log('\n✓ 文档与代码一致');

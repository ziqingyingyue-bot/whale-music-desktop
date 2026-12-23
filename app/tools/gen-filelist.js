'use strict';
/* 生成完整文件清单：docs/文件清单.md */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'docs', '文件清单.md');

/** 递归收集文件 */
function walk(dir, rel = '') {
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) out.push(...walk(full, r));
    else {
      let size = 0;
      try { size = fs.statSync(full).size; } catch {}
      out.push({ rel: r, size });
    }
  }
  return out;
}

const all = walk(ROOT);
const kb = (n) => (n < 1024 ? n + ' B' : n < 1024 * 1024 ? (n / 1024).toFixed(1) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB');

/* 分组：取路径前两段作为分组键 */
function groupOf(rel) {
  const parts = rel.split('/');
  if (parts.length === 1) return '(根目录)';
  const ART = ['dist', 'dist-lite', 'extracted', 'shots'];
  if (ART.includes(parts[0])) {
    // 产物：按二级目录归并；二级本身就是文件则归到一级
    const second = parts[1] || '';
    const looksLikeFile = /\.[a-z0-9]{1,5}$/i.test(second);
    return looksLikeFile ? parts[0] + '/' : parts[0] + '/' + second + '/';
  }
  if (parts[0] === 'app' && parts[1] === 'runtime') return 'app/runtime（内置 node.exe）';
  if (parts[0] === 'app' && parts[1] === '.npm-cache') return 'app/.npm-cache（打包用缓存）';
  return parts[0] + '/' + (parts[1] && parts.length > 2 ? parts[1] : '');
}

const groups = new Map();
for (const f of all) {
  const g = groupOf(f.rel);
  if (!groups.has(g)) groups.set(g, []);
  groups.get(g).push(f);
}

/* 分类：这些目录视为「产物」，正文列清单时折叠处理 */
const ARTIFACT_PREFIX = ['dist/', 'dist-lite/', 'extracted/', 'shots/', 'app/runtime', 'app/.npm-cache'];

const isArtifact = (rel) =>
  ARTIFACT_PREFIX.some((p) => rel.startsWith(p) || rel === p) ||
  /(^|\/)shots\//.test(rel) ||
  /(^|\/)screenshots\//.test(rel);

const srcFiles = all.filter((f) => !isArtifact(f.rel));
const artFiles = all.filter((f) => isArtifact(f.rel));

const lines = [];
lines.push('# 鲸鱼音乐 · 文件清单');
lines.push('');
lines.push('> 生成时间：' + new Date().toLocaleString('zh-CN', { hour12: false }) + '　　版本 v2.1.0');
lines.push('> 项目根目录：`' + ROOT + '`');
lines.push('');
lines.push('共 **' + all.length + '** 个文件，**' + kb(all.reduce((s, f) => s + f.size, 0)) + '**。');
lines.push('其中源码/文档/脚本 **' + srcFiles.length + '** 个，构建产物与截图 **' + artFiles.length + '** 个。');
lines.push('');

/* ---------- 关键文件 ---------- */
const KEY_FILES = [
  ['app/server.js', '后端全部逻辑：23 个音源解析器、歌单导入、会员校验、歌词翻译、AI 代理、桌宠接口'],
  ['app/renderer/js/app.js', '前端主逻辑：路由、视图、设置、桌宠、AI 面板、长按复制'],
  ['app/renderer/js/audio.js', '播放器：解码、音效、变速变调、歌词同步、HLS'],
  ['app/renderer/js/api.js', '前端接口层：所有 /api 调用的封装'],
  ['app/renderer/js/views.js', '视图渲染：发现页、歌单、歌曲列表、卡片'],
  ['app/renderer/css/app.css', '全部样式：日间/夜间、播放器、弹窗、封面占位'],
  ['app/pet/pet.ps1', '桌宠：WPF 无边框窗口、拖动吸附、右键菜单、泡泡'],
  ['app/main.js', 'Electron 主进程：窗口、单实例锁、内置服务启动'],
  ['app/lxsource.js', '洛雪音源脚本沙箱：加载、初始化、调用'],
  ['app/license.js', '会员授权：RSA 验签、邀请码、试用期'],
  ['app/build-lite.js', '打包：轻量版（node.exe + Edge 应用窗口）'],
  ['app/build-dist.js', '打包：Electron 桌面版'],
  ['README.md', '完整技术文档，23 章'],
  ['docs/功能列表.md', '一页纸功能清单，13 个板块'],
  ['docs/桌面版打不开-排查记录.md', 'Electron 启动失败的排查过程与结论'],
];

lines.push('## 〇、先看这些');
lines.push('');
lines.push('| 文件 | 作用 |');
lines.push('| --- | --- |');
for (const [p, d] of KEY_FILES) {
  const exists = fs.existsSync(path.join(ROOT, p));
  lines.push('| `' + p + '`' + (exists ? '' : '（缺失）') + ' | ' + d + ' |');
}
lines.push('');

/* ---------- 汇总表 ---------- */
lines.push('## 一、按目录汇总');
lines.push('');
lines.push('| 目录 | 文件数 | 大小 |');
lines.push('| --- | --- | --- |');

const sortedGroups = [...groups.entries()].sort((a, b) => {
  const sa = a[1].reduce((s, f) => s + f.size, 0);
  const sb = b[1].reduce((s, f) => s + f.size, 0);
  return sb - sa;
});
for (const [g, files] of sortedGroups) {
  const size = files.reduce((s, f) => s + f.size, 0);
  lines.push('| `' + g + '` | ' + files.length + ' | ' + kb(size) + ' |');
}
lines.push('');

/* ---------- 源码清单（重点部分） ---------- */
lines.push('## 二、源码 / 文档 / 脚本（可读文件）');
lines.push('');

/** 从文件头提取一句说明 */
function summaryOf(abs) {
  const REL = path.relative(ROOT, abs).split(path.sep).join('/');
  // 少数文件头没有注释，人工补一句
  const OVERRIDE = {
    'app/main.js': 'Electron 主进程：窗口、单实例锁、内置服务启动',
    'app/server.js': '后端全部逻辑：音源解析、歌单导入、会员、歌词、AI、桌宠接口',
    'app/package.json': 'Electron 应用清单',
    'app/preload.js': '渲染进程预加载脚本',
    'app/invite-key.js': '邀请码密钥',
    'README.md': '完整技术文档（23 章）',
  };
  if (OVERRIDE[REL]) return OVERRIDE[REL];

  // 只读文本类文件（exe/png/zip 这类读进来会污染输出）
  const TEXT_EXT = ['.js', '.ts', '.json', '.md', '.css', '.html', '.ps1', '.bat', '.cmd', '.cs', '.txt', '.yml', '.yaml', '.sh', '.xml', '.svg'];
  const ext = path.extname(abs).toLowerCase();
  if (!TEXT_EXT.includes(ext)) return '';

  try {
    const st = fs.statSync(abs);
    if (st.size > 400 * 1024) return '';
    const head = fs.readFileSync(abs, 'utf8').split(/\r?\n/).slice(0, 40);

    const meaningful = (s) => {
      const c = String(s || "")
        .replace(/^\s*\*+\s?/, "")
        .replace(/\*\/\s*$/, "")
        .trim();
      if (!c) return "";
      if (/^[=\-_*#~·\s]+$/.test(c)) return "";
      if (/^(eslint|@ts|prettier|coding:|@format|-->)/i.test(c)) return "";
      if (c.length < 2) return "";
      if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/.test(c)) return "";
      return c;
    };

    for (let i = 0; i < head.length; i++) {
      const line = head[i].trim();
      if (/^<!DOCTYPE/i.test(line)) return 'HTML 页面';

      // 多行块注释
      if (/^\/\*/.test(line)) {
        const inline = line.replace(/^\/\*+/, "").replace(/\*\/$/, "").trim();
        if (inline && !/^[=\-_*#~·\s]+$/.test(inline)) {
          const m = meaningful(inline);
          if (m) return m.slice(0, 46);
        }
        for (let k = i + 1; k < head.length; k++) {
          const m = meaningful(head[k]);
          if (m) return m.slice(0, 46);
          if (head[k].includes("*/")) break;
        }
        continue;
      }

      if (/^(\/\/|#|;|<!--)/.test(line)) {
        const m = meaningful(line.replace(/^(\/\/|#|;|<!--)/, ""));
        if (m) return m.slice(0, 46);
      }
    }
  } catch {}
  return '';
}
const srcGroups = new Map();
for (const f of srcFiles) {
  const g = groupOf(f.rel);
  if (!srcGroups.has(g)) srcGroups.set(g, []);
  srcGroups.get(g).push(f);
}

const orderedKeys = [...srcGroups.keys()].sort((a, b) => {
  const rank = (k) =>
    k === '(根目录)' ? 0 : k.startsWith('app/') && !k.includes('runtime') && !k.includes('npm-cache') ? 1 : k.startsWith('docs') ? 2 : k.startsWith('tools') ? 3 : k.startsWith('seller') ? 5 : 4;
  const d = rank(a) - rank(b);
  return d !== 0 ? d : a.localeCompare(b);
});

for (const key of orderedKeys) {
  const files = srcGroups.get(key).sort((a, b) => a.rel.localeCompare(b.rel));
  lines.push('### `' + key + '`（' + files.length + ' 个）');
  lines.push('');
  lines.push('| 文件 | 大小 | 说明 |');
  lines.push('| --- | --- | --- |');
  for (const f of files) {
    const abs = path.join(ROOT, f.rel);
    const name = f.rel.split('/').pop();
    const desc = summaryOf(abs);
    lines.push('| `' + name + '` | ' + kb(f.size) + ' | ' + (desc || '') + ' |');
  }
  lines.push('');
}

/* ---------- 产物 ---------- */
lines.push('## 三、构建产物与截图（不常看）');
lines.push('');
lines.push('| 目录 | 文件数 | 大小 | 说明 |');
lines.push('| --- | --- | --- | --- |');

const artGroups = new Map();
for (const f of artFiles) {
  const g = groupOf(f.rel);
  if (!artGroups.has(g)) artGroups.set(g, []);
  artGroups.get(g).push(f);
}
const ART_DESC = {
  'dist/': 'Electron 桌面版产物（含 electron 运行时）',
  'dist-lite/': '轻量版产物（含 node.exe）',
  'extracted/': 'APK 解包出来的 Android 资源（参考用）',
  'shots/': '开发过程截图',
  'app/runtime': '轻量版内置 node.exe',
  'app/.npm-cache': '打包时用到的 npm 缓存',
};
for (const [g, files] of [...artGroups.entries()].sort()) {
  const size = files.reduce((s, f) => s + f.size, 0);
  const key = Object.keys(ART_DESC).find((k) => g.startsWith(k.replace(/\/$/, '')));
  lines.push('| `' + g + '` | ' + files.length + ' | ' + kb(size) + ' | ' + (key ? ART_DESC[key] : '') + ' |');
}
lines.push('');

/* ---------- 完整路径列表 ---------- */
lines.push('## 四、完整路径列表');
lines.push('');
lines.push('<details>');
lines.push('<summary>展开全部 ' + all.length + ' 个文件的相对路径（含大小）</summary>');
lines.push('');
lines.push('```');
for (const f of all.sort((a, b) => a.rel.localeCompare(b.rel))) {
  lines.push(f.rel.padEnd(72) + kb(f.size).padStart(9));
}
lines.push('```');
lines.push('');
lines.push('</details>');
lines.push('');
lines.push('---');
lines.push('');
lines.push('> 说明：`app/server.js` 是主体（后端全部逻辑），`app/renderer/js/` 是前端三件套，');
lines.push('> `app/tools/` 是开发期脚本，`docs/` 是文档，`seller/` 是发卡工具（不随软件分发）。');

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, lines.join('\n'), 'utf8');

console.log('已生成:', OUT);
console.log('文件数:', all.length, '| 源码类:', srcFiles.length, '| 产物类:', artFiles.length);
console.log('文档大小:', kb(fs.statSync(OUT).size));

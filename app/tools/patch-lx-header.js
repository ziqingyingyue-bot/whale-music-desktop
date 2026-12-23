'use strict';
// 给 lxsource 补上脚本头解析 + rawScript，修 V3.0/2.0 的防盗校验失败
const fs = require('fs');
const path = require('path');
const file = process.argv[2];
let s = fs.readFileSync(file, 'utf8');
const log = [];

/* 1) 解析脚本头（@name / @description / @version / @author / @homepage） */
const anchor = 'class LxSource {';
const parser = [
  '/**',
  ' * 解析音源脚本头部的元信息（LX Music 的约定：开头的块注释里写 @name / @description / @version 等）。',
  ' * 有些脚本会用 name + description 做校验（改了名字就拒绝运行），所以必须从脚本自己声明的头部取值。',
  ' */',
  'function parseScriptHeader(code) {',
  "  const text = String(code || '').replace(/^\\uFEFF/, '');",
  '  const m = text.match(/^\\s*\\/\\*[!*]?([\\s\\S]*?)\\*\\//);',
  '  if (!m) return {};',
  '  const info = {};',
  '  for (const line of m[1].split(/\\r?\\n/)) {',
  "    const t = line.replace(/^\\s*\\*+\\s?/, '').trim();",
  '    const mm = t.match(/^@(\\w+)\\s+(.*)$/);',
  '    if (!mm) continue;',
  '    const key = mm[1].toLowerCase();',
  '    if (info[key] === undefined) info[key] = mm[2].trim();',
  '  }',
  '  return info;',
  '}',
  '',
  anchor,
].join('\n');

if (s.includes('function parseScriptHeader')) { log.push('· 已有 parseScriptHeader'); }
else if (s.includes(anchor)) { s = s.replace(anchor, parser); log.push('✓ 加入 parseScriptHeader'); }
else log.push('✗ 找不到 class LxSource');

/* 2) 构造函数里加字段 */
const oldCtor = `    this.inited = false;
    this.initError = null;`;
const newCtor = `    this.inited = false;
    this.initError = null;
    this.scriptInfo = {};   // 脚本头部声明的元信息
    this.rawScript = '';    // 脚本原文（LX 的 currentScriptInfo.rawScript）`;
if (s.includes(oldCtor) && !s.includes('this.scriptInfo')) {
  s = s.replace(oldCtor, newCtor);
  log.push('✓ 构造函数加字段');
} else log.push('· 构造函数已改或锚点未匹配');

/* 3) currentScriptInfo 用脚本头 + rawScript */
const oldInfo = `currentScriptInfo: { name: self.name, description: '', version: '' },`;
const newInfo = `currentScriptInfo: {
          name: self.scriptInfo.name || self.name,
          description: self.scriptInfo.description || '',
          version: self.scriptInfo.version || '',
          author: self.scriptInfo.author || '',
          homepage: self.scriptInfo.homepage || '',
          rawScript: self.rawScript || '',
        },`;
if (s.includes(oldInfo)) { s = s.replace(oldInfo, newInfo); log.push('✓ currentScriptInfo 带 rawScript'); }
else log.push('✗ currentScriptInfo 锚点未匹配');

/* 4) load() 里读完 code 后设置 scriptInfo / rawScript */
const oldCodeSet = `    const ctx = vm.createContext(this._sandbox());`;
const newCodeSet = `    this.rawScript = code;
    this.scriptInfo = parseScriptHeader(code);
    const ctx = vm.createContext(this._sandbox());`;
if (s.includes(oldCodeSet) && !s.includes('this.rawScript = code')) {
  s = s.replace(oldCodeSet, newCodeSet);
  log.push('✓ load() 设置 scriptInfo / rawScript');
} else log.push('✗ load() 锚点未匹配');

fs.writeFileSync(file, s, 'utf8');
console.log(log.join('\n'));

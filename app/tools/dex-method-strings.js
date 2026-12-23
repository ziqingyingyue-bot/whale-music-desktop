'use strict';
// 打印指定方法的全部字符串常量（看接口与映射关系）
const fs = require('fs');
const path = require('path');
const { parseDex } = require('./dex-xref');

const dir = process.argv[2] || 'C:\\Users\\user\\Desktop\\apk-new-1125';
const methodFilter = process.argv[3] || 'metingServerOf';
const clsFilter = process.argv[4] || '';

const files = fs.readdirSync(dir).filter((f) => /^classes\d*\.dex$/.test(f));

for (const f of files) {
  let parsed;
  try {
    parsed = parseDex(fs.readFileSync(path.join(dir, f)));
  } catch (e) {
    continue;
  }
  const recs = parsed.codeRefs.filter(
    (r) => r.name.includes(methodFilter) && (!clsFilter || r.cls.includes(clsFilter))
  );
  if (!recs.length) continue;

  console.log('\n===== ' + f + ' =====');
  for (const rec of recs) {
    const texts = [...new Set(rec.strings.map((s) => s.text))].filter((t) => t && t.length > 1);
    console.log('\n■ ' + rec.cls.replace(/\//g, '.') + '.' + rec.name + '()  —— ' + texts.length + ' 个常量');
    for (const t of texts) {
      const tag = /^https?:\/\//.test(t) ? '[URL] ' : /^[\x20-\x7e]+$/.test(t) ? '[ASCII] ' : '[中文] ';
      console.log('   ' + tag + t.slice(0, 160));
    }
  }
}

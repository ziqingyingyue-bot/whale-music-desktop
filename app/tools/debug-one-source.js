'use strict';
// 单独加载一个音源脚本，打印它的日志与最终结果
const path = require('path');
const { SourceManager } = require(process.argv[2]);
const file = process.argv[3];

(async () => {
  const appDir = path.dirname(process.argv[2]);
  const sm = new SourceManager(path.join(appDir, 'sources'));
  const all = await sm.loadAll();
  const hit = all.find((s) => s.name === file || s.file.endsWith(file));
  if (!hit) {
    console.log('没找到:', file);
    console.log('可用:', all.map((s) => s.name).join(' | '));
    return;
  }
  console.log('name:', hit.name, '| inited:', hit.inited, '| error:', hit.initError);
  console.log('logs:');
  (hit.logs || []).forEach((l) => console.log('  [' + l.level + '] ' + l.text));
})();

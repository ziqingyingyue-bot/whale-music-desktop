'use strict';
// 检查新 asar 的头与文件内容是否完好
import * as asar from 'file:///E:/项目归档/01%20鲸鱼音乐桌面移植版/源码/app/node_modules/@electron/asar/lib/asar.js';

const p = 'E:\\项目归档\\01 鲸鱼音乐桌面移植版\\源码\\dist\\鲸鱼音乐\\resources\\app.asar';
const header = asar.getRawHeader(p);
const json = JSON.parse(header.headerString);
const top = Object.keys(json.files);
console.log('顶层条目:', top.join(', '));
const mainBuf = asar.extractFile(p, 'main.js');
console.log('main.js 大小:', mainBuf.length, 'sources/main.js 大小:', (await import('node:fs')).default.statSync('E:\\项目归档\\01 鲸鱼音乐桌面移植版\\源码\\app\\main.js').size);
const src = Buffer.from(mainBuf).toString('utf8');
console.log('main.js 开头:', JSON.stringify(src.slice(0, 60)));
// 找所有 sources 文件大小
const srcDir = json.files.sources.files;
for (const [k, v] of Object.entries(srcDir)) console.log('  ' + k.padEnd(44), v.size ?? ('dir:' + Object.keys(v.files || {}).length));

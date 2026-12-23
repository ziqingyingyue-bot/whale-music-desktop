'use strict';
/*
 * 为 SEA 铺路：
 *   1) 检测是否运行在 SEA 里，ROOT 改成 exe 所在目录
 *   2) 增加 readResource()：SEA 下从内嵌资源取，普通构建从磁盘读
 *   3) serveFile 在 SEA 下从内存发 renderer/assets
 */
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '..', 'server.js');
let s = fs.readFileSync(file, 'utf8');
const log = [];

/* ---------- 1) ROOT + SEA 检测 ---------- */
const oldHead = `const ROOT = __dirname;
const RENDERER = path.join(ROOT, 'renderer');
const ASSETS = path.join(ROOT, 'assets');`;

const newHead = `/**
 * 是否运行在 SEA（单文件可执行）里。
 * SEA 下没有源码目录，资源从内嵌资源表取，ROOT 指向 exe 所在目录。
 */
let SEA = null;
try {
  SEA = require('node:sea');
  if (SEA && typeof SEA.isSea === 'function' && !SEA.isSea()) SEA = null;
} catch {
  SEA = null;
}
const IS_SEA = !!SEA;

const ROOT = IS_SEA ? path.dirname(process.execPath) : __dirname;
const RENDERER = path.join(ROOT, 'renderer');
const ASSETS = path.join(ROOT, 'assets');

/** 内嵌资源前缀：SEA 里用 "renderer/index.html" 这种相对键 */
function seaAsset(rel) {
  if (!IS_SEA) return null;
  try {
    const buf = SEA.getAsset(rel);
    return buf ? Buffer.from(buf) : null;
  } catch {
    return null;
  }
}

/**
 * 读一个随程序分发的资源（渲染层文件、图片、桌宠脚本等）。
 * SEA：先查内嵌资源表；普通构建：读磁盘。
 */
function readResource(rel) {
  const embedded = seaAsset(rel);
  if (embedded) return embedded;
  return fs.readFileSync(path.join(ROOT, rel));
}`;

if (s.includes(oldHead)) { s = s.replace(oldHead, newHead); log.push('✓ ROOT + 资源层'); }
else log.push('✗ 头部锚点未匹配');

/* ---------- 2) serveFile 支持内存资源 ---------- */
const oldServe = `function serveFile(res, filePath, req) {
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not Found');
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-store',
    };
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}`;

const newServe = `function serveFile(res, filePath, req) {
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';

  // SEA：渲染层与图片都在内嵌资源里，直接从内存发
  if (IS_SEA) {
    const rel = path.relative(ROOT, filePath).split(path.sep).join('/');
    const buf = seaAsset(rel);
    if (buf) {
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': buf.length,
        'Cache-Control': 'no-store',
      });
      if (req.method === 'HEAD') return res.end();
      return res.end(buf);
    }
  }

  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not Found');
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': st.size,
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}`;

if (s.includes(oldServe)) { s = s.replace(oldServe, newServe); log.push('✓ serveFile 支持内嵌资源'); }
else log.push('✗ serveFile 锚点未匹配');

fs.writeFileSync(file, s, 'utf8');
console.log(log.join('\n'));

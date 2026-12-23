'use strict';
/**
 * 源码混淆
 *
 * 把 server.js 这类核心逻辑过一遍 javascript-obfuscator：
 *   - 剥注释 + 压掉多余空白（compact）
 *   - 字符串提进字符串数组，Base64 编码 + 运行时还原
 *   - 控制流平坦化（switch 调度器）
 *   - 标识符重命名（保留 Node 需要的 exports/require 语义）
 *
 * 不做 `selfDefending` / `debugProtection`：那两条在 Electron 与 SEA 下
 * 都可能把进程拖慢甚至卡死，收益也挡不住决心要破的人。
 */
const fs = require('fs');
const path = require('path');

let JavaScriptObfuscator = null;
function loadObfuscator() {
  if (JavaScriptObfuscator) return JavaScriptObfuscator;
  try {
    JavaScriptObfuscator = require('javascript-obfuscator');
  } catch (e) {
    throw new Error('缺少 javascript-obfuscator，请先执行：npm install --no-save javascript-obfuscator');
  }
  return JavaScriptObfuscator;
}

/** 默认只混淆这几处；音源脚本是第三方的不动，renderer 需要可读性也不动 */
const DEFAULT_TARGETS = ['server.js', 'license.js', 'lxsource.js', 'invite-key.js'];

function optionsFor(name) {
  const base = {
    compact: true,
    comments: false,

    // 字符串
    stringArray: true,
    stringArrayThreshold: 0.75,
    stringArrayEncoding: ['base64'],
    stringArrayRotate: true,
    stringArrayShuffle: true,
    stringArrayIndexShift: true,
    stringArrayWrappersCount: 2,
    stringArrayWrappersType: 'variable',
    stringArrayWrappersChainedCalls: true,
    splitStrings: true,
    splitStringsChunkLength: 12,

    // 标识符
    identifierNamesGenerator: 'hexadecimal',
    renameGlobals: false,
    renameProperties: false,

    // 控制流
    controlFlowFlattening: true,
    controlFlowFlatteningThreshold: 0.6,
    deadCodeInjection: true,
    deadCodeInjectionThreshold: 0.25,

    // 其它
    numbersToExpressions: true,
    simplify: true,
    transformObjectKeys: false,
    unicodeEscapeSequence: false,

    // 明确关掉：会拖慢启动、且在打包环境里容易误伤
    selfDefending: false,
    debugProtection: false,
    disableConsoleOutput: false,

    target: 'node',
    seed: 0, // 每次构建都不同，避免固定指纹
  };

  // 入口文件体积大，控制流平坦化降到 0.5，否则启动明显变慢
  if (name === 'server.js') {
    return { ...base, controlFlowFlatteningThreshold: 0.5, deadCodeInjectionThreshold: 0.15 };
  }
  // 渲染层（界面）：字符串全部进字符串数组，避免音效名、提示文案等中文残留明文
  if (name === 'app.js' || name === 'views.js' || name === 'audio.js' || name === 'api.js') {
    return { ...base, stringArrayThreshold: 1 };
  }
  // 密钥文件很小，也不需要降低可读性以外的花样
  if (name === 'invite-key.js') {
    return { ...base, controlFlowFlattening: false, deadCodeInjection: false, stringArrayThreshold: 1 };
  }
  return base;
}

/**
 * 混淆单个文件。
 * @param {string} srcPath 源文件
 * @param {string} outPath 输出文件
 * @returns {{name:string, before:number, after:number}}
 */
function obfuscateFile(srcPath, outPath) {
  const o = loadObfuscator();
  const code = fs.readFileSync(srcPath, 'utf8');
  const name = path.basename(srcPath);

  const result = o.obfuscate(code, optionsFor(name));
  const out = result.getObfuscatedCode();

  // 保险：混淆后必须还是合法 JS
  try {
    new (require('vm').Script)(out, { filename: outPath });
  } catch (e) {
    throw new Error(`混淆后语法不合法（${name}）：${e.message}`);
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, out, 'utf8');

  return { name, before: Buffer.byteLength(code), after: Buffer.byteLength(out) };
}

/**
 * 把一个目录里的目标文件混淆后写到另一个目录（保持相对结构）。
 * @param {string} srcDir 源目录
 * @param {string} outDir 输出目录
 * @param {string[]} targets 目标文件名（相对 srcDir）
 */
function obfuscateInto(srcDir, outDir, targets = DEFAULT_TARGETS) {
  const report = [];
  for (const rel of targets) {
    const src = path.join(srcDir, rel);
    if (!fs.existsSync(src)) {
      report.push({ name: rel, skipped: true });
      continue;
    }
    report.push(obfuscateFile(src, path.join(outDir, rel)));
  }
  return report;
}

module.exports = { obfuscateFile, obfuscateInto, DEFAULT_TARGETS, optionsFor };

// 直接运行：node protect/obfuscate.js  → 混淆到 build/obf/
if (require.main === module) {
  const ROOT = path.join(__dirname, '..');
  const out = path.join(ROOT, 'build', 'obf');
  fs.rmSync(out, { recursive: true, force: true });
  const rep = obfuscateInto(ROOT, out);
  for (const r of rep) {
    if (r.skipped) {
      console.log(`- ${r.name} 跳过（不存在）`);
    } else {
      const pct = ((r.after / r.before) * 100).toFixed(0);
      console.log(`✓ ${r.name.padEnd(16)} ${r.before} → ${r.after} 字节 (${pct}%)`);
    }
  }
  console.log('\n输出目录：' + out);
}

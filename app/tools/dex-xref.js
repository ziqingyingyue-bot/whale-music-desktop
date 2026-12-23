'use strict';
/*
 * 极简 DEX 解析器（纯 Node，无依赖）
 * 目标：建立「字符串 → 引用它的类/方法」的交叉索引，
 *      并在命中时输出该方法的全部字符串常量（接口地址通常就在里面）。
 *
 * 只实现解析所需的最小子集：
 *   header / string_ids / type_ids / proto_ids / field_ids / method_ids / class_defs
 *   class_data_item / code_item / const-string(0x1a) / const-string/jumbo(0x1b)
 */
const fs = require('fs');
const path = require('path');

class Reader {
  constructor(buf, pos = 0) { this.b = buf; this.p = pos; }
  u8() { return this.b[this.p++]; }
  u16() { const v = this.b.readUInt16LE(this.p); this.p += 2; return v; }
  u32() { const v = this.b.readUInt32LE(this.p); this.p += 4; return v; }
  uleb() {
    let r = 0, s = 0, byte;
    do { byte = this.b[this.p++]; r |= (byte & 0x7f) << s; s += 7; } while (byte & 0x80);
    return r >>> 0;
  }
  skip(n) { this.p += n; }
}

/** 读 string_data_item（MUTF-8） */
function readString(buf, off) {
  const r = new Reader(buf, off);
  r.uleb(); // utf16 长度，忽略
  let out = '';
  const bytes = [];
  while (r.p < buf.length) {
    const b = buf[r.p++];
    if (b === 0) break;
    bytes.push(b);
  }
  // MUTF-8 → JS 字符串（代理对按 utf16 处理）
  let i = 0;
  const units = [];
  while (i < bytes.length) {
    const a = bytes[i];
    if (a < 0x80) { units.push(a); i += 1; }
    else if ((a & 0xe0) === 0xc0) { units.push(((a & 0x1f) << 6) | (bytes[i + 1] & 0x3f)); i += 2; }
    else if ((a & 0xf0) === 0xe0) {
      units.push(((a & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f)); i += 3;
    } else { i += 1; }
  }
  // 每两个 utf16 单元拼成字符（避免 fromCharCode 超长参数）
  for (let k = 0; k < units.length; k += 4096) {
    out += String.fromCharCode.apply(null, units.slice(k, k + 4096));
  }
  return out;
}

function parseDex(buf) {
  const h = new Reader(buf, 0);
  h.skip(0x38);
  const stringIdsSize = h.u32(), stringIdsOff = h.u32();
  const typeIdsSize = h.u32(), typeIdsOff = h.u32();
  const protoIdsSize = h.u32(), protoIdsOff = h.u32();
  const fieldIdsSize = h.u32(), fieldIdsOff = h.u32();
  const methodIdsSize = h.u32(), methodIdsOff = h.u32();
  const classDefsSize = h.u32(), classDefsOff = h.u32();

  // 字符串
  const strings = new Array(stringIdsSize);
  for (let i = 0; i < stringIdsSize; i++) {
    strings[i] = readString(buf, buf.readUInt32LE(stringIdsOff + i * 4));
  }
  // 类型
  const types = new Array(typeIdsSize);
  for (let i = 0; i < typeIdsSize; i++) {
    types[i] = strings[buf.readUInt32LE(typeIdsOff + i * 4)];
  }
  // 方法
  const methods = new Array(methodIdsSize);
  for (let i = 0; i < methodIdsSize; i++) {
    const off = methodIdsOff + i * 8;
    const classIdx = buf.readUInt16LE(off);
    const nameIdx = buf.readUInt32LE(off + 4);
    methods[i] = { cls: types[classIdx], name: strings[nameIdx] };
  }

  // class_def → class_data → methods → code_item
  /** @type {{cls:string, name:string, strings:{idx:number,at:number}[], file:string}[]} */
  const codeRefs = [];
  const stringRefIndex = new Map(); // stringIdx -> [{cls,name}]

  for (let c = 0; c < classDefsSize; c++) {
    const off = classDefsOff + c * 32;
    const classIdx = buf.readUInt32LE(off);
    const classDataOff = buf.readUInt32LE(off + 24);
    const clsName = types[classIdx];
    if (!classDataOff) continue;

    const r = new Reader(buf, classDataOff);
    const staticFields = r.uleb(), instanceFields = r.uleb();
    const directMethods = r.uleb(), virtualMethods = r.uleb();
    for (let i = 0; i < staticFields; i++) { r.uleb(); r.uleb(); }
    for (let i = 0; i < instanceFields; i++) { r.uleb(); r.uleb(); }

    for (const count of [directMethods, virtualMethods]) {
      let methodIdx = 0;
      for (let i = 0; i < count; i++) {
        methodIdx += r.uleb();
        r.uleb(); // access_flags
        const codeOff = r.uleb();
        if (!codeOff) continue;
        const mi = methods[methodIdx] || { cls: clsName, name: '?' };

        // code_item
        const registersSize = buf.readUInt16LE(codeOff);
        const insSize = buf.readUInt16LE(codeOff + 2);
        const outsSize = buf.readUInt16LE(codeOff + 4);
        const triesSize = buf.readUInt16LE(codeOff + 6);
        const insnsSize = buf.readUInt32LE(codeOff + 12);
        let p = codeOff + 16;
        const end = p + insnsSize * 2;
        const used = [];
        while (p + 1 < end) {
          const unit = buf.readUInt16LE(p);
          const op = unit & 0xff;
          if (op === 0x1a) { // const-string vAA, string@BBBB
            used.push(buf.readUInt16LE(p + 2));
            p += 4; continue;
          }
          if (op === 0x1b) { // const-string/jumbo
            used.push(buf.readUInt32LE(p + 2));
            p += 6; continue;
          }
          // 跳过 payload 头（packed-switch / sparse-switch / array-data）
          if (unit === 0x0100) { const n = buf.readUInt16LE(p + 2); p += 4 + n * 4; continue; }
          if (unit === 0x0200) { const n = buf.readUInt16LE(p + 2); p += 4 + n * 8; continue; }
          if (unit === 0x0300) { const w = buf.readUInt16LE(p + 2); const n = buf.readUInt32LE(p + 4); p += 8 + n * w * 2; continue; }
          p += 2;
        }
        if (!used.length) continue;
        const rec = {
          cls: clsName,
          name: mi.name,
          strings: used.map((idx) => ({ idx, text: strings[idx] })),
        };
        codeRefs.push(rec);
        for (const idx of used) {
          if (!stringRefIndex.has(idx)) stringRefIndex.set(idx, []);
          stringRefIndex.get(idx).push({ cls: clsName, name: mi.name });
        }
      }
    }
  }

  return { strings, types, methods, codeRefs, stringRefIndex };
}

module.exports = { parseDex, readString };

/* ---------------- 命令行用法 ---------------- */
if (require.main === module) {
  const dir = process.argv[2] || 'C:\\Users\\user\\Desktop\\apk-new-1125';
  const needle = process.argv[3] || 'bodian';
  const files = fs.readdirSync(dir).filter((f) => /^classes\d*\.dex$/.test(f));

  console.log('扫描 ' + files.length + ' 个 dex，查找字符串: ' + needle + '\n');

  for (const f of files) {
    const buf = fs.readFileSync(path.join(dir, f));
    let parsed;
    try { parsed = parseDex(buf); } catch (e) { console.log(f + ' 解析失败: ' + e.message); continue; }

    const hits = [];
    for (let i = 0; i < parsed.strings.length; i++) {
      if (parsed.strings[i] === needle) hits.push(i);
    }
    if (!hits.length) continue;

    console.log('=== ' + f + ' 命中 ' + hits.length + ' 个字符串 ===');
    for (const idx of hits) {
      const refs = parsed.stringRefIndex.get(idx) || [];
      console.log('  string#' + idx + ' 被 ' + refs.length + ' 处引用');
      for (const r of refs) {
        const rec = parsed.codeRefs.find((x) => x.cls === r.cls && x.name === r.name);
        const texts = rec ? [...new Set(rec.strings.map((s) => s.text))].filter((t) => t && t.length > 3) : [];
        console.log('    → ' + r.cls.replace(/\//g, '.') + '.' + r.name + '()');
        const urls = texts.filter((t) => /^https?:\/\//.test(t) || /^\/[a-z]/i.test(t));
        if (urls.length) console.log('       接口:', urls.slice(0, 10).join(' | '));
        const others = texts.filter((t) => !urls.includes(t) && /[\u4e00-\u9fff]/.test(t)).slice(0, 6);
        if (others.length) console.log('       文案:', others.join(' / '));
      }
    }
    console.log('');
  }
}

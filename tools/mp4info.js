/* 简易 MP4 结构解析：看时长、轨道、编码与标签 */
const fs = require('fs');

const file = process.argv[2];
const buf = fs.readFileSync(file);

const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'udta', 'meta', 'ilst', 'edts', 'dinf']);

function readBoxes(start, end, depth, out) {
  let p = start;
  while (p + 8 <= end) {
    let size = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    let header = 8;
    if (size === 1) {
      size = Number(buf.readBigUInt64BE(p + 8));
      header = 16;
    } else if (size === 0) {
      size = end - p;
    }
    if (size < 8 || p + size > end) break;
    out.push({ type, offset: p, size, depth, dataStart: p + header, dataEnd: p + size });
    if (CONTAINERS.has(type)) {
      if (type === 'meta') readBoxes(p + header + 4, p + size, depth + 1, out);
      else readBoxes(p + header, p + size, depth + 1, out);
    }
    p += size;
  }
}

const boxes = [];
readBoxes(0, buf.length, 0, boxes);

const find = (t) => boxes.filter((b) => b.type === t);
const mvhd = find('mvhd')[0];
let duration = 0;
let timescale = 0;
if (mvhd) {
  const v = buf[mvhd.dataStart];
  if (v === 0) {
    timescale = buf.readUInt32BE(mvhd.dataStart + 12);
    duration = buf.readUInt32BE(mvhd.dataStart + 16);
  } else {
    timescale = buf.readUInt32BE(mvhd.dataStart + 20);
    duration = Number(buf.readBigUInt64BE(mvhd.dataStart + 24));
  }
}

console.log('=== 文件 ===');
console.log('大小:', (buf.length / 1048576).toFixed(2), 'MB');
console.log('时长:', (duration / timescale).toFixed(1), '秒  =', Math.floor(duration / timescale / 60) + '分' + Math.round((duration / timescale) % 60) + '秒');

console.log('\n=== 轨道 ===');
const traks = find('trak');
traks.forEach((t, i) => {
  const inner = [];
  readBoxes(t.dataStart, t.dataEnd, 0, inner);
  const hdlr = inner.find((b) => b.type === 'hdlr');
  let kind = '?';
  if (hdlr) {
    const h = buf.toString('latin1', hdlr.dataStart + 8, hdlr.dataStart + 12);
    kind = h === 'vide' ? '视频' : h === 'soun' ? '音频' : h === 'text' ? '字幕' : h;
  }
  const mdhd = inner.find((b) => b.type === 'mdhd');
  let ts = 0, dur = 0;
  if (mdhd) {
    const v = buf[mdhd.dataStart];
    if (v === 0) { ts = buf.readUInt32BE(mdhd.dataStart + 12); dur = buf.readUInt32BE(mdhd.dataStart + 16); }
    else { ts = buf.readUInt32BE(mdhd.dataStart + 20); dur = Number(buf.readBigUInt64BE(mdhd.dataStart + 24)); }
  }
  const stsd = inner.find((b) => b.type === 'stsd');
  let codec = '';
  let w = 0, h = 0;
  if (stsd) {
    const entry = stsd.dataStart + 8;
    codec = buf.toString('latin1', entry + 4, entry + 8);
    if (kind === '视频') {
      w = buf.readUInt16BE(entry + 8 + 24);
      h = buf.readUInt16BE(entry + 8 + 26);
    } else {
      // AudioSampleEntry: channels / sampleRate
      const ch = buf.readUInt16BE(entry + 8 + 16);
      const sr = buf.readUInt32BE(entry + 8 + 24) >> 16;
      codec += ` ${ch}ch ${sr}Hz`;
    }
  }
  console.log(`#${i + 1} ${kind}  编码=${codec}  时长=${(dur / ts).toFixed(1)}s ${w ? '  ' + w + 'x' + h : ''}`);
});

console.log('\n=== 标签 ===');
const ilst = find('ilst')[0];
if (ilst) {
  let p = ilst.dataStart;
  const names = { '©nam': '标题', '©ART': '艺术家', '©alb': '专辑', '©cmt': '备注', '©day': '日期', 'aART': '专辑艺术家', '©too': '编码工具', 'desc': '描述', '©gen': '流派' };
  while (p + 8 <= ilst.dataEnd) {
    const size = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    if (size < 8) break;
    const dstart = p + 8;
    if (dstart + 16 <= ilst.dataEnd) {
      const dsize = buf.readUInt32BE(dstart);
      const txt = buf.toString('utf8', dstart + 16, Math.min(dstart + dsize, ilst.dataEnd));
      console.log((names[type] || type) + ':', txt.replace(/\u0000/g, '').slice(0, 120));
    }
    p += size;
  }
} else {
  console.log('(无 iTunes 标签)');
}

const mdats = find('mdat');
console.log('\n=== 媒体数据 ===');
mdats.forEach((m) => console.log('mdat @', m.offset, '大小', (m.size / 1048576).toFixed(2), 'MB'));

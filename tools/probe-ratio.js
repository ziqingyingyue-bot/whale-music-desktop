'use strict';
/** 试听/完整判定用「字节/秒下限」而不是按 128k 估 */
function old(bytes, dur) { return bytes / (dur * 16000); }
function neu(bytes, dur) { return bytes / (dur * 4000); } // 32kbps 下限
const cases = [
  ['晴天 128k 完整', Math.round(270 * 16000), 271],
  ['演员 320k 完整', Math.round(261 * 16000), 261],
  ['晴天 试听 90s@128k', Math.round(90 * 16000), 271],
  ['腾讯试听 82s@128k', Math.round(82 * 16000), 261],
  ['酷我 22s 片段@128k', Math.round(22 * 16000), 261],
  ['网易云 112s 版@320k', Math.round(112 * 40000), 112],
];
for (const [k, b, d] of cases) {
  console.log(k.padEnd(22), 'old=' + old(b, d).toFixed(2), 'new=' + neu(b, d).toFixed(2),
    '| old判trial=' + (old(b, d) < 0.85), 'new判trial=' + (neu(b, d) < 0.85));
}

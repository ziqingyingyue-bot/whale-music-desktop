'use strict';
/** 估一下一条 mp3 地址的真实时长（按 MPEG 帧头累计，忽略 ID3） */
async function dur(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Range: 'bytes=0-400000' } });
  const buf = Buffer.from(await r.arrayBuffer());
  const ct = r.headers.get('content-type');
  const cr = r.headers.get('content-range') || '';
  const total = Number(cr.split('/')[1] || r.headers.get('content-length') || 0);

  const BR = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0],
               2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0] };
  const SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

  for (let i = 0; i + 4 < buf.length; i++) {
    if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0) continue;
    const vb = (buf[i + 1] >> 3) & 3;
    const lb = (buf[i + 1] >> 1) & 3;
    if (vb === 1 || lb !== 1) continue;
    const brIdx = (buf[i + 2] >> 4) & 0xf;
    const srIdx = (buf[i + 2] >> 2) & 3;
    const br = (vb === 3 ? BR[1] : BR[2])[brIdx];
    const sr = SR[vb === 3 ? 3 : vb === 2 ? 2 : 0][srIdx];
    if (!br || !sr) continue;
    const kbps = br;
    return { kbps, sr, offset: i, bytes: total, seconds: total ? Math.round((total * 8) / (kbps * 1000)) : 0, ct };
  }
  return { err: 'no frame', bytes: total, head: buf.slice(0, 16).toString('hex'), ct };
}

(async () => {
  const list = process.argv.slice(2);
  for (const u of list) {
    console.log(u.slice(0, 70), JSON.stringify(await dur(u)));
  }
})();

'use strict';
// 验证：走 gdstudio 兜底拿到的地址，经过 /api/stream 代理是否真能出声
const BASE = 'http://127.0.0.1:17631';

(async () => {
  // 找一个 gdstudio 能出的免费曲
  const ids = ['2063487880', '1330348068', '1901371647'];
  for (const id of ids) {
    const r = await (await fetch(BASE + '/api/resolve?id=' + id + '&source=gds', { signal: AbortSignal.timeout(60000) })).json();
    if (!r.ok || !r.stream) {
      console.log(id + ' → 无 stream，跳过');
      continue;
    }
    // 通过代理取前 64KB
    const a = await fetch(BASE + r.stream, { headers: { Range: 'bytes=0-65535' }, signal: AbortSignal.timeout(30000) });
    const buf = Buffer.from(await a.arrayBuffer());
    const magic = buf.slice(0, 4).toString('latin1');
    const isAudio = magic.startsWith('ID3') || buf[0] === 0xff || magic.includes('ftyp');
    console.log(
      id + ' → 代理 ' + a.status + ' 取到 ' + (buf.length / 1024).toFixed(0) + 'KB 头=' + magic.replace(/[^\x20-\x7e]/g, '.') +
      (isAudio ? ' ✅ 可播' : ' ⚠ 非音频') + '  via=' + ((r.meta && r.meta.via) || '-')
    );
    if (isAudio) { console.log('\n✅ 兜底链路完整可用'); return; }
  }
  console.log('\n⚠ 样本都没命中（gdstudio 有频率限制，稍后重试）');
})();

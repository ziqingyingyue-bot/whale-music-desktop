'use strict';
const ids = [3440441479, 32507038, 1901371647, 3359847162, 2063487880, 1430319727, 2668397359, 3443412579];
const H = { 'User-Agent': 'Mozilla/5.0', Referer: 'https://music.163.com/', Cookie: 'os=pc; appver=8.10.86' };
(async () => {
  for (const id of ids) {
    const c = JSON.stringify([{ id, v: 0 }]);
    const u = 'https://music.163.com/api/v3/song/detail?ids=' + encodeURIComponent('[' + id + ']') + '&c=' + encodeURIComponent(c);
    const r = await fetch(u, { headers: H });
    const o = await r.json();
    const p = (o.privileges || [])[0] || {};
    const s = (o.songs || [])[0] || {};
    console.log(
      `${id} fee=${p.fee} payed=${p.payed} st=${p.st} pl=${p.pl} dl=${p.dl} fl=${p.fl} maxbr=${p.maxbr} toast=${p.toast} dur=${Math.round((s.dt || 0) / 1000)}s  <<${s.name || '?'} - ${((s.ar || []).map((a) => a.name).join(','))}>>`
    );
  }
})();

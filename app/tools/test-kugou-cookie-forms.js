'use strict';
// 验证 Cookie 解析覆盖 t= / KugooID= 等写法
const BASE = 'http://127.0.0.1:17631';
const post = async (b) =>
  (await fetch(BASE + '/api/kugou/creds', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b), signal: AbortSignal.timeout(20000) })).json();

(async () => {
  const cases = [
    ['标准写法', 'userid=111; token=aaa'],
    ['token 用 t=', 'userid=222; t=bbb'],
    ['userid 用 KugooID=', 'KugooID=333; token=ccc'],
    ['userid 用 user_id=', 'user_id=444; t=ddd'],
    ['混合带引号/编码', 'kg_mid=x; userid=555; t=%45%46%47'],
  ];
  let bad = 0;
  for (const [label, cookie] of cases) {
    const r = await post({ cookie });
    const okUser = !!r.userid;
    const okTok = r.hasToken === true;
    if (!okUser || !okTok) bad++;
    console.log((okUser && okTok ? '✅ ' : '❌ ') + label.padEnd(20) + 'userid=' + String(r.userid).padEnd(8) + ' token=' + okTok);
  }
  await post({ cookie: '', userid: '', token: '' });
  console.log('\n' + (bad ? '❌ ' + bad + ' 种写法没识别' : '✅ 全部写法都能识别'));
})();

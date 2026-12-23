const B = process.argv[2] || 'http://127.0.0.1:18070';
(async () => {
  const c = await (await fetch(B + '/api/playlist/create', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '打包验证' }),
  })).json();
  await fetch(B + '/api/playlist/add', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: c.id, songs: [{ id: '186016', name: '晴天', artist: '周杰伦' }] }),
  });
  const ex = await (await fetch(B + '/api/backup/export?scope=playlists')).json();
  console.log('导出:', ex.ok, '| 歌单', ex.data.playlists.length, '| 首曲', ex.data.playlists[0].songs[0].name);

  const im = await (await fetch(B + '/api/backup/import', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: ex.data, mode: 'merge' }),
  })).json();
  console.log('导入:', im.ok, '| 合并', im.merged, '| 新增曲', im.addedSongs);

  const js = await (await fetch(B + '/js/app.js')).text();
  const hasTab = js.indexOf('data-mode="backup"') > -1;
  const hasBtn = js.indexOf('bk-export') > -1;
  console.log('前端备份标签:', hasTab, '| 导出按钮:', hasBtn);
})();

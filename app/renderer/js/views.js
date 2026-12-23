/* 鲸鱼音乐 · 页面视图 */
(function () {
  'use strict';

  const { fmtDur, fmtCount, fmtSec, esc, icons } = window.util;

  const lists = new Map();
  const MAX_LISTS = 24;

  // 视图切换令牌：异步请求回来时如果已经换了页面，就不要往新页面里写旧内容
  let renderToken = 0;
  function invalidate() {
    renderToken += 1;
    return renderToken;
  }

  function registerList(songs) {
    const key = 'l' + Math.random().toString(36).slice(2, 10);
    lists.set(key, songs || []);
    // 每渲染一次就注册一份，限制上限防止长时间使用后越攒越多
    while (lists.size > MAX_LISTS) {
      const oldest = lists.keys().next().value;
      lists.delete(oldest);
    }
    return key;
  }

  /** 没有封面时不要输出 <img src="">（空 src 会再请求一次页面本身），改用同尺寸占位块 */
  function coverImg(pic, size, cls, extra = '') {
    if (!pic) {
      return cls ? `<span class="${cls} cover-empty">${icons.disc}</span>` : '';
    }
    // 加载失败时直接换成「无封面」占位块，别留一块空白
    const onerr = "this.onerror=null;this.classList.add('cover-broken');this.removeAttribute('src');";
    return `<img ${cls ? `class="${cls}" ` : ''}src="${esc(api.img(pic, size))}" loading="lazy" alt="" onerror="${onerr}" ${extra}/>`;
  }
  /**
   * 统一取封面地址：
   *   有 pic 就用代理；没有且是酷狗曲目（kg_ 前缀）就按 hash 问 /api/kugou/cover。
   * 这样酷狗导入的曲目也能显示专辑封面，而不是一片空白。
   */
  function coverUrl(song, size) {
    const pic = song && song.pic;
    if (pic) return api.img(pic, size);
    const id = String((song && song.id) || '');
    if (id.startsWith('kg_')) {
      return '/api/kugou/cover?size=' + (size || 300) + '&hash=' + encodeURIComponent(id.slice(3));
    }
    return '';
  }

  /** coverImg 的歌曲版本：用它自己的封面，没有就用酷狗兜底 */
  function coverImgOf(song, size, cls, extra) {
    const url = coverUrl(song, size);
    if (!url) return cls ? `<span class="${cls} cover-empty">${icons.disc}</span>` : '';
    const onerr = "this.onerror=null;this.classList.add('cover-broken');this.removeAttribute('src');";
    return `<img ${cls ? `class="${cls}" ` : ''}src="${esc(url)}" loading="lazy" alt="" onerror="${onerr}" ${extra || ''}/>`;
  }

  function getList(key) {
    return lists.get(key) || [];
  }

  const cover = (s) =>
    s.pic
      ? coverImg(s.pic, 200)
      : `<span class="ph">${icons.disc}</span>`;

  function cardHTML(item, opts = {}) {
    const listKey = opts.listKey;
    const count = item.playCount
      ? `<span class="card-count">${icons.headphone}${esc(fmtCount(item.playCount))}</span>`
      : '';
    const sub = opts.sub ? `<div class="card-sub">${esc(opts.sub)}</div>` : '';
    return `
      <div class="card" data-list="${listKey ? esc(listKey) : ''}" data-pid="${esc(item.id)}" data-kind="${esc(
      opts.kind || 'playlist'
    )}">
        <div class="card-art">
          ${item.cover ? `<img src="${esc(api.img(item.cover, 320))}" loading="lazy" alt="" onerror="this.onerror=null;this.classList.add('cover-broken');this.removeAttribute('src');"/>` : `<span class="ph">${icons.disc}</span>`}
          ${count}
          <button class="card-play" title="播放">${icons.play}</button>
        </div>
        <div class="card-name">${esc(item.name || '未命名')}</div>
        ${sub}
      </div>`;
  }

  function sectionHTML(title, sub, body, moreAttr = '') {
    return `
      <section class="section">
        <div class="section-head">
          <h2>${esc(title)}</h2>
          ${sub ? `<span class="sub">${esc(sub)}</span>` : ''}
          ${moreAttr ? `<button class="more" ${moreAttr}>查看全部</button>` : ''}
        </div>
        ${body}
      </section>`;
  }

  function skeletonGrid(n = 6) {
    return `<div class="grid">${Array.from({ length: n })
      .map(() => `<div class="card"><div class="skeleton sk-card"></div></div>`)
      .join('')}</div>`;
  }

  /* ------------------------------- 歌曲列表 ------------------------------- */

  function songListHTML(songs, opts = {}) {
    const listKey = registerList(songs);
    const favSet = opts.favSet || new Set();
    const playingId = opts.playingId ? String(opts.playingId) : '';
    const rows = songs
      .map((s, i) => {
        const isPlaying = String(s.id) === playingId;
        const liked = favSet.has(String(s.id));
        return `
        <div class="song-row${isPlaying ? ' playing' : ''}" data-list="${listKey}" data-index="${i}" data-id="${esc(
          s.id
        )}">
          <div class="s-idx">
            <span class="num">${String(i + 1).padStart(2, '0')}</span>
            <span class="play-ic">${icons.play}</span>
            <span class="eq"><i></i><i></i><i></i></span>
          </div>
          <div class="s-main">
            ${coverImgOf(s, 120, 's-cover')}
            <div class="s-text">
              <div class="s-title-row">
                <span class="s-title">${esc(s.name)}</span>
                ${s.fee ? '<span class="s-q">VIP</span>' : ''}
              </div>
              <div class="s-artist">${esc(s.artist || '未知歌手')}</div>
            </div>
          </div>
          <div class="s-album">${esc(s.album || '')}</div>
          <div class="s-time">${s.duration ? fmtDur(s.duration) : (s.interval || '--:--')}</div>
          <div class="s-acts">
            <button class="s-act${liked ? ' on' : ''}" data-act="like" title="收藏">${
          liked ? icons.heartFill : icons.heart
        }</button>
            <button class="s-act" data-act="add" title="加入歌单">${icons.plus}</button>
            <button class="s-act" data-act="comment" title="评论">${icons.comment}</button>
            ${
              opts.removable
                ? `<button class="s-act" data-act="remove" title="移出">${icons.trash}</button>`
                : ''
            }
          </div>
        </div>`;
      })
      .join('');

    return { listKey, html: `<div class="song-list"><div class="song-head"><span>#</span><span>歌曲</span><span>专辑</span><span>时长</span><span></span></div>${rows}</div>` };
  }

  function emptyHTML(text, hint, icon) {
    return `<div class="empty">${icon || icons.whale}<p>${esc(text)}</p>${hint ? `<p class="hint">${esc(hint)}</p>` : ''}</div>`;
  }

  /* -------------------------------- 发现页 -------------------------------- */

  async function discover(main, state) {
    main.innerHTML = `
      <div class="page">
        <div class="hero">
          <div class="hero-bg"></div>
          <div class="hero-veil"></div>
          <div class="hero-inner">
            <span class="hero-badge">鲸鱼音乐 · 桌面版</span>
            <h1>愿你在鲸鱼的海里</h1>
            <p>找到喜欢的那首歌。全网音源自动切换，7.1.4 虚拟音道，把深海的声音放进耳机里。</p>
            <div class="hero-acts">
              <button class="btn-primary" id="hero-play">${icons.play}<span>每日推荐</span></button>
              <button class="btn-ghost" id="hero-charts">看看排行榜</button>
            </div>
          </div>
        </div>
        <div id="d-charts">${sectionHTML('排行榜', '每天更新的海面浮标', skeletonGrid(4))}</div>
        <div id="d-reco">${sectionHTML('推荐歌单', '为你捞起的贝壳', skeletonGrid(6))}</div>
        <div id="d-genre">${sectionHTML('曲风歌单', '按心情挑一片海域', skeletonGrid(6))}</div>
      </div>`;

    main.querySelector('#hero-charts')?.addEventListener('click', () => {
      document.getElementById('d-charts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    main.querySelector('#hero-play')?.addEventListener('click', () => window.startDaily());

    loadCharts(main, state);
    loadReco(main, state);
    loadGenres(main, state);
  }

  async function loadCharts(main, state) {
    const box = main.querySelector('#d-charts');
    if (!box) return;
    try {
      const { list } = await api.toplist();
      const pick = list.slice(0, 6);
      const body = `<div class="grid">${pick
        .map((c) =>
          cardHTML(
            { id: c.id, name: c.name, cover: c.cover },
            { kind: 'playlist', sub: c.updateFrequency || '官方榜单' }
          )
        )
        .join('')}</div>`;
      box.innerHTML = sectionHTML('排行榜', '每天更新的海面浮标', body);
    } catch {
      box.innerHTML = sectionHTML('排行榜', '每天更新的海面浮标', emptyHTML('排行榜暂时没有回音'));
    }
  }

  async function loadReco(main, state) {
    const box = main.querySelector('#d-reco');
    if (!box) return;
    try {
      const { list } = await api.personalized(12);
      const body = `<div class="grid">${list
        .map((p) => cardHTML(p, { kind: 'playlist', sub: p.copywriter || '推荐歌单' }))
        .join('')}</div>`;
      box.innerHTML = sectionHTML('推荐歌单', '为你捞起的贝壳', body);
    } catch {
      box.innerHTML = sectionHTML('推荐歌单', '为你捞起的贝壳', emptyHTML('推荐歌单加载失败或为空'));
    }
  }

  const GENRES = [
    { name: '华语流行', kw: '华语流行', cover: 'https://p2.music.126.net/6y-UleORITEDbvrOLV0Q8A==/5639395138885805.jpg' },
    { name: '民谣精选', kw: '民谣', cover: 'https://p1.music.126.net/2n8S1Fv9bLwS5lQ2d5Yg_Q==/109951166361015605.jpg' },
    { name: '轻音乐', kw: '轻音乐 纯音乐', cover: 'https://p1.music.126.net/_xv-7u4e6zbd2KjHRzxsSg==/109951168623776488.jpg' },
    { name: '欧美流行', kw: '欧美流行', cover: 'https://p4.music.126.net/VuoTv6hFhqZFsXKx4BLb_g==/109951165812452953.jpg' },
    { name: '抖音热歌', kw: '抖音热歌', cover: 'https://p2.music.126.net/2n8S1Fv9bLwS5lQ2d5Yg_Q==/109951166361015605.jpg' },
    { name: '经典老歌', kw: '经典老歌', cover: 'https://p3.music.126.net/-NVLOT5vt9I91LRiZV1TCQ==/109951170413587092.jpg' },
  ];

  function loadGenres(main, state) {
    const box = main.querySelector('#d-genre');
    if (!box) return;
    const body = `<div class="grid">${GENRES.map((g, i) =>
      cardHTML({ id: 'genre-' + i, name: g.name, cover: g.cover }, { kind: 'genre', sub: '点击搜索' })
    ).join('')}</div>`;
    box.innerHTML = sectionHTML('曲风歌单', '按心情挑一片海域', body);
  }

  /* -------------------------------- 搜索页 -------------------------------- */

  function searchLanding(main, state) {
    const hist = state.searchHistory;
    main.innerHTML = `
      <div class="page">
        ${sectionHTML(
          '搜索',
          '输入歌名或歌手开始搜索',
          `<div class="empty">${icons.search}<p>搜歌曲、歌手</p><p class="hint">试试「晴天」「周杰伦」「民谣」</p></div>`
        )}
        ${
          hist.length
            ? sectionHTML(
                '搜索历史',
                '',
                `<div class="tabs" style="flex-wrap:wrap">${hist
                  .map((h) => `<button class="tab" data-hist="${esc(h)}">${esc(h)}</button>`)
                  .join('')}</div>
                 <button class="btn" id="clear-hist" style="margin-top:4px">清空历史</button>`
              )
            : ''
        }
      </div>`;
    main.querySelectorAll('[data-hist]').forEach((b) =>
      b.addEventListener('click', () => window.doSearch(b.dataset.hist))
    );
    main.querySelector('#clear-hist')?.addEventListener('click', () => {
      state.searchHistory = [];
      localStorage.setItem('whale.history', '[]');
      searchLanding(main, state);
    });
  }

  async function search(main, state, kw) {
    const token = renderToken;
    main.innerHTML = `<div class="page"><div class="section-head"><h2>「${esc(kw)}」</h2><span class="sub">搜索中…</span></div>
      ${Array.from({ length: 6 }).map(() => '<div class="skeleton sk-row"></div>').join('')}</div>`;
    try {
      const d = await api.search(kw);
      if (token !== renderToken) return; // 已经切到别的页面/又搜了别的词
      if (!d.songs || !d.songs.length) {
        main.innerHTML = `<div class="page">${sectionHTML('搜索结果', '「' + kw + '」', emptyHTML('没有找到相关歌曲', '换个关键词试试，或者去「发现」逛逛'))}</div>`;
        return;
      }
      const favSet = new Set(state.library.favorites.map((x) => String(x.id)));
      const { html, listKey } = songListHTML(d.songs, { favSet, playingId: state.player.current?.id });
      state.lastSearchSongs = d.songs;
      main.innerHTML = `<div class="page">
        <div class="section-head">
          <h2>搜索结果</h2><span class="sub">「${esc(kw)}」· 共 ${d.total} 首</span>
          <button class="more" id="search-play-all">全部播放</button>
        </div>
        <div id="search-list" data-list="${listKey}">${html}</div>
      </div>`;
      main.querySelector('#search-play-all')?.addEventListener('click', () =>
        window.playSongs(getList(listKey), 0)
      );
    } catch (e) {
      main.innerHTML = `<div class="page">${sectionHTML('搜索结果', '', emptyHTML('搜索失败: ' + (e.message || '网络错误')))}</div>`;
    }
  }

  /* ------------------------------- 歌单详情 ------------------------------- */

  async function playlist(main, state, id, backLabel) {
    const token = renderToken;
    main.innerHTML = `<div class="page"><div class="detail"><div class="skeleton" style="width:172px;height:172px"></div>
      <div class="detail-meta" style="flex:1"><div class="skeleton" style="height:26px;width:50%"></div>
      <div class="skeleton" style="height:14px;width:30%;margin-top:10px"></div></div></div>
      ${Array.from({ length: 8 }).map(() => '<div class="skeleton sk-row"></div>').join('')}</div>`;
    try {
      const p = await api.playlist(id);
      if (token !== renderToken) return; // 页面已经切走，别再覆盖
      const favSet = new Set(state.library.favorites.map((x) => String(x.id)));
      const { html, listKey } = songListHTML(p.songs, {
        favSet,
        playingId: state.player.current?.id,
      });
      main.innerHTML = `
        <div class="page">
          <div class="detail">
            ${p.cover ? `<img class="detail-cover" src="${esc(api.img(p.cover, 400))}" alt="" onerror="this.style.visibility='hidden'"/>` : `<div class="detail-cover cover-empty">${icons.disc}</div>`}
            <div class="detail-meta">
              <h1>${esc(p.name)}</h1>
              <div class="detail-creator">
                ${p.creatorAvatar ? `<img src="${esc(api.img(p.creatorAvatar, 60))}" alt=""/>` : ''}
                <span>${esc(p.creator)}</span>
                ${p.playCount ? `<span>· ${esc(fmtCount(p.playCount))} 次播放</span>` : ''}
                <span>· ${p.trackCount || p.songs.length} 首</span>
              </div>
              ${p.desc ? `<div class="detail-desc">${esc(p.desc)}</div>` : ''}
              <div class="detail-acts">
                <button class="btn primary" id="pl-play-all">${'全部播放'}</button>
                <button class="btn" id="pl-download-all">全部下载</button>
                <button class="btn" id="pl-import-to">收藏这个歌单</button>
              </div>
            </div>
          </div>
          <div id="pl-songs" data-list="${listKey}">${html}</div>
        </div>`;
      main.querySelector('#pl-play-all')?.addEventListener('click', () =>
        window.playSongs(getList(listKey), 0)
      );
      main.querySelector('#pl-download-all')?.addEventListener('click', () =>
        window.downloadSongs(getList(listKey), p.name)
      );
      main.querySelector('#pl-import-to')?.addEventListener('click', () =>
        window.importToLocal(p, getList(listKey))
      );
    } catch (e) {
      main.innerHTML = `<div class="page">${emptyHTML('歌单加载失败或为空', e.message || '')}</div>`;
    }
  }

  /* --------------------------------- 我的 --------------------------------- */

  async function mine(main, state) {
    const lib = state.library;
    const p = lib.profile;
    const tab = state.mineTab || 'fav';
    const favSet = new Set(lib.favorites.map((x) => String(x.id)));

    const favCount = lib.favorites.length;
    const plCount = lib.playlists.length;
    const hours = Math.floor((lib.stats.seconds || 0) / 3600);
    const mins = Math.floor(((lib.stats.seconds || 0) % 3600) / 60);

    let body = '';
    if (tab === 'fav') {
      body = favCount
        ? songListHTML(lib.favorites, { favSet, playingId: state.player.current?.id }).html
        : emptyHTML('还没有收藏歌曲', '在播放器或歌曲列表点一下爱心，就存进这片海了');
    } else if (tab === 'pl') {
      body = plCount
        ? `<div class="grid">${lib.playlists
            .map((pl) =>
              cardHTML(
                { id: pl.id, name: pl.name, cover: pl.cover || pl.songs[0]?.pic || '' },
                { kind: 'local', sub: `${pl.songs.length} 首` }
              )
            )
            .join('')}</div>`
        : `<div class="empty">${icons.plus}<p>还没有自建歌单，点右上角「+ 新建」创建</p></div>`;
    } else {
      body = lib.recent?.length
        ? '<div class="list-bar">' +
          '<button class="btn primary" id="recent-play-all">播放全部</button>' +
          '<button class="btn" id="recent-clear">清空记录</button>' +
          '<span class="list-bar-sub">共 ' + lib.recent.length + ' 首</span>' +
          '</div>' +
          songListHTML(lib.recent, { favSet, playingId: state.player.current?.id }).html
        : emptyHTML('还没有听歌记录', '随便听一首，这里就会留下痕迹');
    }

    main.innerHTML = `
      <div class="page">
        <div class="profile">
          <div class="avatar-wrap" id="avatar-wrap">
            <img class="avatar" src="${p.avatar ? esc(api.img(p.avatar, 200)) : '/assets/whale_avatar.jpg'}" alt=""/>
            <div class="avatar-edit">${icons.plus}</div>
          </div>
          <div class="profile-info">
            <h1>${esc(p.nickname || '鲸鱼音乐用户')}</h1>
            <div class="profile-bio">${esc(p.bio || '点击右侧「编辑我的资料」，写一句留给这片海的话。')}</div>
            <div class="profile-stats">
              <div class="stat"><b>${favCount}</b><span>我的收藏</span></div>
              <div class="stat"><b>${plCount}</b><span>自建歌单</span></div>
              <div class="stat"><b>${lib.stats.played || 0}</b><span>累计听歌</span></div>
              <div class="stat"><b>${hours ? hours + 'h' : mins + 'm'}</b><span>听歌时长</span></div>
            </div>
          </div>
          <div style="margin-left:auto;display:flex;gap:8px;z-index:2">
            <button class="btn" id="edit-profile">编辑我的资料</button>
            <button class="btn primary" id="new-pl">+ 新建</button>
          </div>
        </div>
        ${window.memberStripHTML ? window.memberStripHTML() : ""}
        <div class="tabs">
          <button class="tab${tab === 'fav' ? ' active' : ''}" data-tab="fav">我的收藏 (${favCount})</button>
          <button class="tab${tab === 'pl' ? ' active' : ''}" data-tab="pl">我的歌单 (${plCount})</button>
          <button class="tab${tab === 'recent' ? ' active' : ''}" data-tab="recent">最近播放</button>
        </div>
        <div id="mine-body">${body}</div>
      </div>`;

    const playAllBtn = main.querySelector('#recent-play-all');
    if (playAllBtn) {
      playAllBtn.onclick = () => window.playSongs && window.playSongs(lib.recent, 0);
    }
    const clearBtn = main.querySelector('#recent-clear');
    if (clearBtn) {
      clearBtn.onclick = async () => {
        if (!confirm('确定清空最近播放记录？')) return;
        await api.clearRecent();
        state.library.recent = [];
        window.navigate({ view: 'mine', tab: 'recent' });
      };
    }

    main.querySelectorAll('[data-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        state.mineTab = b.dataset.tab;
        mine(main, state);
      })
    );
    main.querySelector('#edit-profile')?.addEventListener('click', () => window.editProfile());
    main.querySelector('#new-pl')?.addEventListener('click', () => window.newPlaylist());
    main.querySelector('#avatar-wrap')?.addEventListener('click', () => window.editProfile());
  }

  /* ------------------------------ 本地歌单详情 ------------------------------ */

  function localPlaylist(main, state, id) {
    const pl = state.library.playlists.find((x) => x.id === id);
    if (!pl) {
      main.innerHTML = `<div class="page">${emptyHTML('歌单还是空的')}</div>`;
      return;
    }
    const favSet = new Set(state.library.favorites.map((x) => String(x.id)));
    if (!pl.songs.length) {
      main.innerHTML = `<div class="page">
        <div class="detail">
          <div class="detail-cover" style="display:grid;place-items:center;background:var(--blue-050);color:var(--blue-400)">${icons.disc}</div>
          <div class="detail-meta"><h1>${esc(pl.name)}</h1>
          <div class="detail-creator"><span>自建歌单 · 0 首</span></div>
          <div class="detail-acts"><button class="btn danger" id="del-pl">删除歌单</button></div></div>
        </div>
        ${emptyHTML('歌单还是空的', '在搜索结果里右键歌曲即可加入歌单')}
      </div>`;
      main.querySelector('#del-pl')?.addEventListener('click', () => window.deletePlaylist(pl.id));
      return;
    }
    const { html, listKey } = songListHTML(pl.songs, {
      favSet,
      playingId: state.player.current?.id,
      removable: true,
    });
    main.innerHTML = `<div class="page">
      <div class="detail">
        <img class="detail-cover" src="${esc(api.img(pl.cover || pl.songs[0]?.pic, 400))}" alt=""/>
        <div class="detail-meta">
          <h1>${esc(pl.name)}</h1>
          <div class="detail-creator"><span>自建歌单 · ${pl.songs.length} 首</span></div>
          <div class="detail-acts">
            <button class="btn primary" id="lpl-play">全部播放</button>
            <button class="btn" id="lpl-download">全部下载</button>
            <button class="btn" id="lpl-rename">重命名</button>
            <button class="btn danger" id="lpl-del">删除歌单</button>
          </div>
        </div>
      </div>
      <div id="lpl-songs" data-list="${listKey}" data-plid="${esc(pl.id)}">${html}</div>
    </div>`;
    main.querySelector('#lpl-play')?.addEventListener('click', () => window.playSongs(getList(listKey), 0));
    main.querySelector('#lpl-download')?.addEventListener('click', () =>
      window.downloadSongs(getList(listKey), pl.name)
    );
    main.querySelector('#lpl-rename')?.addEventListener('click', () => window.renamePlaylist(pl.id));
    main.querySelector('#lpl-del')?.addEventListener('click', () => window.deletePlaylist(pl.id));
  }

  window.Views = {
    invalidate,
    discover,
    search,
    searchLanding,
    playlist,
    localPlaylist,
    mine,
    getList,
    registerList,
    songListHTML,
    cardHTML,
    coverUrl,
    coverImgOf,
    emptyHTML,
    GENRES,
  };
})();









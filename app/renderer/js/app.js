/* 鲸鱼音乐 · 主程序 */
(function () {
  'use strict';

  const { fmtDur, fmtSec, esc, icons } = window.util;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const state = {
    library: null,
    route: { view: 'discover' },
    historyStack: [],
    histPos: -1,
    searchHistory: [],
    mineTab: 'fav',
    queueOpen: false,
    lyricOpen: false,
    lyricTimer: 0,
  };

  let player = null;

  /* -------------------------------- 基础 UI -------------------------------- */

  /** 写剪贴板：优先 clipboard API，失败退回 execCommand（某些环境禁用时会用到） */
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
  window.copyText = copyText;

  /* 可复制小标签：点一下把内容放进剪贴板（会员页的 QQ 号/群号/邮箱） */
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-copy-chip]');
    if (!el) return;
    const text = el.getAttribute('data-copy-chip') || '';
    if (!text) return;
    const ok = await copyText(text);
    toast(ok ? '已复制：' + text : '复制失败，请手动选择：' + text);
  });

  function toast(msg, ms = 2200) {
    const wrap = $('#toast-wrap');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 320);
    }, ms);
  }
  window.toast = toast;

  function showModal(html, cls = '') {
    const root = $('#modal-root');
    $('#modal').className = 'modal ' + cls;
    $('#modal').innerHTML = html;
    root.hidden = false;
  }
  function closeModal() {
    $('#modal-root').hidden = true;
    $('#modal').innerHTML = '';
  }
  window.closeModal = closeModal;

  function hideCtx() {
    $('#ctx-menu').hidden = true;
  }

  function showCtx(x, y, items) {
    const menu = $('#ctx-menu');
    menu.innerHTML = items
      .map(
        (it, i) =>
          `<button class="ctx-item${it.danger ? ' danger' : ''}" data-i="${i}">${
            it.icon || ''
          }<span>${esc(it.label)}</span></button>`
      )
      .join('');
    menu.hidden = false;
    const w = menu.offsetWidth || 180;
    const h = menu.offsetHeight || items.length * 34 + 12;
    menu.style.left = Math.min(x, window.innerWidth - w - 10) + 'px';
    menu.style.top = Math.min(y, window.innerHeight - h - 10) + 'px';
    menu.onclick = (e) => {
      const b = e.target.closest('.ctx-item');
      if (!b) return;
      const it = items[Number(b.dataset.i)];
      hideCtx();
      it.onClick && it.onClick();
    };
  }

  /* -------------------------------- 主题 -------------------------------- */

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    $('#btn-theme').title = theme === 'dark' ? '日间模式' : '夜间模式';
  }

  function toggleTheme() {
    const next = state.library.settings.theme === 'dark' ? 'light' : 'dark';
    state.library.settings.theme = next;
    applyTheme(next);
    api.saveSettings({ theme: next }).catch(() => {});
  }

  /* -------------------------------- 路由 -------------------------------- */

  function routeKey(r) {
    if (r.view === 'search') return 'search:' + (r.kw || '');
    if (r.view === 'playlist') return 'playlist:' + r.id;
    if (r.view === 'local') return 'local:' + r.id;
    return r.view;
  }

  async function navigate(route, push = true) {
    const prev = state.route;
    state.route = route;
    Views.invalidate(); // 让上一页还没回来的异步请求作废

    if (push) {
      state.historyStack = state.historyStack.slice(0, state.histPos + 1);
      if (routeKey(route) !== routeKey(prev)) state.historyStack.push(route);
      state.histPos = state.historyStack.length - 1;
    }
    updateNavButtons();

    $$('.nav-item').forEach((b) => {
      const v = b.dataset.view;
      const active =
        v === route.view ||
        (v === 'search' && route.view === 'search') ||
        (v === 'mine' && (route.view === 'mine' || route.view === 'local'));
      b.classList.toggle('active', active);
    });
    $$('.side-pl').forEach((el) =>
      el.classList.toggle('active', route.view === 'local' && el.dataset.pid === route.id)
    );

    const main = $('#main');
    main.scrollTop = 0;

    if (route.view === 'discover') return Views.discover(main, state);
    if (route.view === 'search')
      return route.kw ? Views.search(main, state, route.kw) : Views.searchLanding(main, state);
    if (route.view === 'playlist') return Views.playlist(main, state, route.id);
    if (route.view === 'local') return Views.localPlaylist(main, state, route.id);
    if (route.view === 'mine') {
      // 最近播放是随播放实时写入的，进页面前先同步一次，避免看到旧数据
      api
        .library()
        .then((lib) => {
          state.library = lib;
          if (state.route.view === 'mine') Views.mine(main, state);
        })
        .catch(() => {});
      return Views.mine(main, state);
    }
  }

  function updateNavButtons() {
    $('#nav-back').disabled = state.histPos <= 0;
    $('#nav-fwd').disabled = state.histPos >= state.historyStack.length - 1;
  }

  function goBack() {
    if (state.histPos <= 0) return;
    state.histPos -= 1;
    navigate(state.historyStack[state.histPos], false);
  }
  function goFwd() {
    if (state.histPos >= state.historyStack.length - 1) return;
    state.histPos += 1;
    navigate(state.historyStack[state.histPos], false);
  }

  /* ------------------------------- 侧边栏 ------------------------------- */

  function renderSidebar() {
    const box = $('#side-playlists');
    const pls = state.library.playlists;
    if (!pls.length) {
      box.innerHTML = `<li class="side-empty">还没有歌单，<br/>先去「我的」新建一个</li>`;
      return;
    }
    box.innerHTML = pls
      .map(
        (p) => `<li class="side-pl" data-pid="${esc(p.id)}">
          <span class="dot"></span><span>${esc(p.name)}</span><span class="cnt">${p.songs.length}</span>
        </li>`
      )
      .join('');
  }

  /* -------------------------------- 播放 -------------------------------- */

  function playSongs(songs, index = 0) {
    if (!songs || !songs.length) return toast('播放列表为空');
    player.setQueue(songs, index, true);
  }
  window.navigate = navigate;
  window.playSongs = playSongs;

  /* 预取下一首：切歌时少等一次解析（后端会把结果写进当天缓存） */
  let prefetchTimer = 0;
  let prefetching = false;
  function prefetchNext() {
    if (prefetching) return;
    clearTimeout(prefetchTimer);
    prefetchTimer = setTimeout(async () => {
      if (prefetching) return;
      const queue = player.queue || [];
      const idx = player.index;
      if (!queue.length || typeof idx !== 'number') return;
      const next = [];
      for (let i = 1; i <= 2; i++) {
        const s = queue[(idx + i) % queue.length];
        if (s && s.id) next.push({ id: String(s.id), name: s.name, artist: s.artist, pic: s.pic, duration: s.duration });
      }
      if (!next.length) return;
      prefetching = true;
      try {
        await api.prefetch(next, player.quality, player.source);
      } catch {}
      prefetching = false;
    }, 1500);
  }
  window.prefetchNext = prefetchNext;

  /* 封面回填：启动后空闲时补一次，库里有缺封面的才真正动 */
  let backfilled = false;
  async function backfillCoversOnce() {
    if (backfilled) return;
    backfilled = true;
    try {
      const r = await api.backfillCovers(60);
      if (r && r.filled) {
        state.library = await api.library();
        renderSidebar();
      }
    } catch {}
  }
  window.backfillCoversOnce = backfillCoversOnce;

  function updatePlayBar(song) {
    const coverEl = $('#pl-cover');
    const titleEl = $('#pl-title');
    const artistEl = $('#pl-artist');
    if (!song) {
      titleEl.textContent = '暂无播放曲目';
      artistEl.textContent = '点击下方播放键开始播放';
      coverEl.classList.remove('loaded');
      coverEl.removeAttribute('src');
      $('#lyr-title').textContent = '暂无播放曲目';
      $('#lyr-artist').textContent = '点击下方播放键开始播放';
      $('#lyr-cover').removeAttribute('src');
      $('#lyr-bg').style.backgroundImage = '';
      $('#lyr-lines').innerHTML = '<p class="lyr-empty">暂无歌词</p>';
      return;
    }
    titleEl.textContent = song.name || '未知歌曲';
    artistEl.textContent = song.artist || '未知歌手';
    if (song.pic) {
      const u = Views.coverUrl(song, 300);
      // 封面加载失败 → 换成占位块，避免播放器左边一块空白
      coverEl.onerror = () => {
        coverEl.onerror = null;
        coverEl.removeAttribute('src');
        coverEl.classList.add('cover-broken');
      };
      coverEl.src = u;
      coverEl.classList.add('loaded');
      const lyrCover = $('#lyr-cover');
      lyrCover.onerror = () => {
        lyrCover.onerror = null;
        lyrCover.removeAttribute('src');
        lyrCover.classList.add('cover-broken');
      };
      lyrCover.src = Views.coverUrl(song, 700);
      $('#lyr-bg').style.backgroundImage = `url("${api.img(song.pic, 500)}")`;
    } else {
      coverEl.classList.remove('loaded');
      $('#lyr-cover').removeAttribute('src');
      $('#lyr-bg').style.backgroundImage = '';
    }
    $('#lyr-title').textContent = song.name || '未知歌曲';
    $('#lyr-artist').textContent = song.artist || '未知歌手';
    $('#t-cur').textContent = '00:00';
    $('#t-dur').textContent = song.duration ? fmtDur(song.duration) : '00:00';
    $('#seek-fill').style.width = '0%';
    $('#seek-dot').style.left = '0%';

    const liked = state.library.favorites.some((x) => String(x.id) === String(song.id));
    $('#pl-like').classList.toggle('on', liked);

    document.querySelectorAll('.song-row').forEach((row) => {
      row.classList.toggle('playing', String(row.dataset.id) === String(song.id));
    });

    prefetchNext(); // 顺手把下一首的地址预热好
    state.lyricIdx = -2; // 换歌后强制重新计算高亮，避免沿用上一首的索引
    loadLyrics(song);
    updateMediaSession(song);
  }

  async function loadLyrics(song) {
    const box = $('#lyr-lines');
    box.innerHTML = '<p class="lyr-empty">加载中…</p>';
    const lines = await player.loadLyric(song);
    if (state.player.current !== song && player.current !== song) return;
    if (!lines.length) {
      box.innerHTML = '<p class="lyr-empty">暂无歌词</p>';
      return;
    }
    renderLyricLines(lines);
  }

  /** 把歌词数组渲染进歌词页（翻译晚到时也会重绘） */
  function renderLyricLines(lines) {
    const box = $('#lyr-lines');
    if (!box) return;
    if (!lines.length) {
      box.innerHTML = '<p class="lyr-empty">暂无歌词</p>';
      return;
    }
    box.innerHTML = lines
      .map(
        (l, i) =>
          `<p class="lyr-line" data-i="${i}" data-t="${l.t}">${esc(l.text)}${
            l.trans ? `<br/><span style="font-size:12px;opacity:.65">${esc(l.trans)}</span>` : ''
          }</p>`
      )
      .join('');
    state.lyricIdx = -2; // 强制重新计算高亮
  }

  /** 翻译在后台到达后刷新歌词页 */
  function onLyricsUpdated(lines, song) {
    if (!player.current || String(player.current.id) !== String(song.id)) return;
    renderLyricLines(lines);
  }
  function syncLyrics(cur) {
    if (!player.lyrics.length) return;
    const idx = player.lyricIndex(cur);
    const box = $('#lyr-lines');
    const nodes = box.children;
    if (idx === state.lyricIdx) return;
    state.lyricIdx = idx;
    for (let i = 0; i < nodes.length; i++) {
      const on = i === idx;
      nodes[i].classList.toggle('active', on);
      if (on && state.lyricOpen) {
        const el = nodes[i];
        const target = el.offsetTop - $('#lyr-scroll').clientHeight / 2 + el.offsetHeight / 2;
        $('#lyr-scroll').scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
      }
    }
  }

  function updateMediaSession(song) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.name || '',
        artist: song.artist || '',
        album: song.album || '鲸鱼音乐',
        artwork: song.pic
          ? [{ src: api.img(song.pic, 400), sizes: '400x400', type: 'image/jpeg' }]
          : [],
      });
    } catch {}
  }

  function updateTime(cur, dur) {
    const pct = dur ? Math.min(100, (cur / dur) * 100) : 0;
    $('#seek-fill').style.width = pct + '%';
    $('#seek-dot').style.left = pct + '%';
    $('#t-cur').textContent = fmtSec(cur);
    if (dur) $('#t-dur').textContent = fmtSec(dur);
    $('#lyr-cur').textContent = fmtSec(cur);
    if (dur) $('#lyr-dur').textContent = fmtSec(dur);
    $('#lyr-fill').style.width = pct + '%';
    syncLyrics(cur);
  }

  function setPlayingUI(playing, loading) {
    $('#player').classList.toggle('is-playing', playing);
    $('#lyrics-view').classList.toggle('playing', playing);
    if (loading && !playing) $('#pl-artist').dataset.loading = '1';
    else delete $('#pl-artist').dataset.loading;
  }

  /* 拖动排序的状态 */
  let dragFrom = -1;

  function bindQueueDrag(box) {
    let dragEl = null;
    box.querySelectorAll('.q-item').forEach((el) => {
      el.draggable = true;
      el.addEventListener('dragstart', (e) => {
        dragFrom = Number(el.dataset.i);
        dragEl = el;
        el.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        try {
          e.dataTransfer.setData('text/plain', String(dragFrom));
        } catch {}
      });
      el.addEventListener('dragend', () => {
        el.classList.remove('dragging');
        box.querySelectorAll('.q-item').forEach((x) => x.classList.remove('drop-target'));
        dragEl = null;
      });
      el.addEventListener('dragover', (e) => {
        if (dragFrom < 0) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        box.querySelectorAll('.q-item').forEach((x) => x.classList.remove('drop-target'));
        el.classList.add('drop-target');
      });
      el.addEventListener('drop', (e) => {
        e.preventDefault();
        if (dragFrom < 0) return;
        const to = Number(el.dataset.i);
        box.querySelectorAll('.q-item').forEach((x) => x.classList.remove('drop-target'));
        if (player.move(dragFrom, to)) {
          dragFrom = -1;
          renderQueue();
          toast('已调整播放顺序');
        }
        dragFrom = -1;
      });
    });
  }

  function renderQueue() {
    const box = $('#queue-list');
    const q = player.queue;
    $('#queue-sub').textContent = `共 ${q.length} 首`;
    const badge = $('#queue-count');
    badge.hidden = !q.length;
    badge.textContent = q.length > 99 ? '99+' : q.length;
    if (!q.length) {
      box.innerHTML = `<div class="empty">${icons.disc}<p>播放列表为空</p></div>`;
      return;
    }
    box.innerHTML = q
      .map(
        (s, i) => `<div class="q-item${i === player.index ? ' active' : ''}" data-i="${i}">
        <span class="q-idx">${i + 1}</span>
        ${s.pic ? `<img src="${esc(api.img(s.pic, 100))}" alt="" onerror="this.style.visibility='hidden'"/>` : `<span class="q-ph">${icons.disc}</span>`}
        <div class="q-text"><div class="q-title">${esc(s.name)}</div><div class="q-artist">${esc(s.artist || '')}</div></div>
        <button class="q-del" data-del="${i}" title="移出">${icons.close}</button>
      </div>`
      )
      .join('');
    bindQueueDrag(box);
  }

  /* ------------------------------ 图片放大 ------------------------------ */
  const viewerState = { scale: 1, x: 0, y: 0, dragging: false, sx: 0, sy: 0, ox: 0, oy: 0, moved: 0 };

  function applyViewer() {
    const img = $('#viewer-img');
    img.style.transform =
      'translate(' + viewerState.x + 'px,' + viewerState.y + 'px) scale(' + viewerState.scale + ')';
    const zoomed = viewerState.scale > 1.01;
    img.style.cursor = zoomed ? 'grab' : 'zoom-in';
    $('#viewer-tip').textContent = zoomed
      ? '拖动可平移 · 滚轮缩放 · 点空白处关闭'
      : '点击放大 · 滚轮缩放 · 点空白处关闭';
  }

  function resetViewer(keepSrc) {
    viewerState.scale = 1;
    viewerState.x = 0;
    viewerState.y = 0;
    viewerState.moved = 0;
    const img = $('#viewer-img');
    if (!keepSrc) img.removeAttribute('src');
    applyViewer();
  }

  function openViewer(src, alt) {
    if (!src) return;
    const box = $('#viewer');
    const img = $('#viewer-img');
    img.src = src;
    img.alt = alt || '';
    resetViewer(true);
    box.hidden = false;
  }

  function closeViewer() {
    const box = $('#viewer');
    if (box.hidden) return;
    box.hidden = true;
    resetViewer(false);
  }
  window.openViewer = openViewer;

  function bindViewer() {
    const box = $('#viewer');
    const img = $('#viewer-img');

    // 拖动平移
    img.addEventListener('pointerdown', (e) => {
      if (viewerState.scale <= 1.01) return;
      viewerState.dragging = true;
      viewerState.moved = 0;
      viewerState.sx = e.clientX;
      viewerState.sy = e.clientY;
      viewerState.ox = viewerState.x;
      viewerState.oy = viewerState.y;
      img.style.cursor = 'grabbing';
      img.setPointerCapture(e.pointerId);
    });
    img.addEventListener('pointermove', (e) => {
      if (!viewerState.dragging) return;
      const dx = e.clientX - viewerState.sx;
      const dy = e.clientY - viewerState.sy;
      viewerState.moved = Math.max(viewerState.moved, Math.abs(dx) + Math.abs(dy));
      viewerState.x = viewerState.ox + dx;
      viewerState.y = viewerState.oy + dy;
      applyViewer();
    });
    const endDrag = () => {
      if (!viewerState.dragging) return;
      viewerState.dragging = false;
      img.style.cursor = viewerState.scale > 1.01 ? 'grab' : 'zoom-in';
    };
    img.addEventListener('pointerup', endDrag);
    img.addEventListener('pointercancel', endDrag);

    // 点图片：在 1x / 2x 间切换（拖动过就不算点击）
    img.addEventListener('click', () => {
      if (viewerState.moved > 6) {
        viewerState.moved = 0;
        return;
      }
      viewerState.scale = viewerState.scale > 1.01 ? 1 : 2;
      viewerState.x = 0;
      viewerState.y = 0;
      applyViewer();
    });

    // 点空白关闭
    box.addEventListener('click', (e) => {
      if (e.target === img) return;
      closeViewer();
    });

    // 滚轮缩放（以鼠标位置为中心，简单起见只缩放）
    box.addEventListener(
      'wheel',
      (e) => {
        if (box.hidden) return;
        e.preventDefault();
        viewerState.scale = Math.min(4, Math.max(1, viewerState.scale * (e.deltaY < 0 ? 1.15 : 0.87)));
        if (viewerState.scale <= 1.01) {
          viewerState.x = 0;
          viewerState.y = 0;
        }
        applyViewer();
      },
      { passive: false }
    );
  }
  /* -------------------------------- 收藏 -------------------------------- */

  async function toggleFav(song) {
    if (!song) return;
    let r;
    try {
      r = await api.toggleFavorite(song);
    } catch (e) {
      return toast('操作失败：' + (e.message || '网络错误'));
    }
    if (!r.ok) return toast('操作失败');
    if (r.on) state.library.favorites.unshift({ ...song, id: String(song.id) });
    else state.library.favorites = state.library.favorites.filter((x) => String(x.id) !== String(song.id));
    toast(r.on ? '已收藏' : '取消收藏');
    // 播放器心形只跟“当前播放的歌”走，别被别的歌带跑
    const curLiked = state.library.favorites.some((x) => String(x.id) === String(player.current?.id));
    $('#pl-like').classList.toggle('on', curLiked);
    document.querySelectorAll(`.song-row[data-id="${CSS.escape(String(song.id))}"] .s-act[data-act="like"]`).forEach((b) => {
      b.classList.toggle('on', r.on);
      b.innerHTML = r.on ? icons.heartFill : icons.heart;
    });
    if (state.route.view === 'mine') Views.mine($('#main'), state);
  }

  /* -------------------------------- 弹层 -------------------------------- */

  function newPlaylist() {
    showModal(`
      <div class="modal-head"><h3>新建歌单</h3><button class="mini-btn" data-close>${icons.close}</button></div>
      <div class="modal-body">
        <div class="field"><label>歌单名称</label>
          <input class="input" id="np-name" maxlength="40" placeholder="给这片海起个名字" value="我的歌单" />
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn" data-close>取消</button>
        <button class="btn primary" id="np-ok">创建</button>
      </div>`);
    const input = $('#np-name');
    input.focus();
    input.select();
    const ok = async () => {
      const name = input.value.trim() || '新建歌单';
      const pl = await api.createPlaylist(name);
      state.library.playlists.unshift(pl);
      renderSidebar();
      closeModal();
      toast('已创建「' + pl.name + '」');
      if (state.route.view === 'mine') Views.mine($('#main'), state);
    };
    $('#np-ok').onclick = ok;
    input.onkeydown = (e) => e.key === 'Enter' && ok();
  }
  window.newPlaylist = newPlaylist;

  function renamePlaylist(id) {
    const pl = state.library.playlists.find((x) => x.id === id);
    if (!pl) return;
    showModal(`
      <div class="modal-head"><h3>重命名歌单</h3><button class="mini-btn" data-close>${icons.close}</button></div>
      <div class="modal-body"><div class="field"><label>歌单名称</label>
        <input class="input" id="rn-name" maxlength="40" value="${esc(pl.name)}"/></div></div>
      <div class="modal-foot"><button class="btn" data-close>取消</button>
      <button class="btn primary" id="rn-ok">保存</button></div>`);
    const input = $('#rn-name');
    input.focus();
    $('#rn-ok').onclick = async () => {
      const name = input.value.trim();
      if (!name) return;
      await api.renamePlaylist(id, name);
      pl.name = name;
      renderSidebar();
      closeModal();
      navigate(state.route, false);
    };
  }
  window.renamePlaylist = renamePlaylist;

  function deletePlaylist(id) {
    const pl = state.library.playlists.find((x) => x.id === id);
    showModal(`
      <div class="modal-head"><h3>删除歌单</h3><button class="mini-btn" data-close>${icons.close}</button></div>
      <div class="modal-body"><p style="font-size:13.5px;line-height:1.8;color:var(--ink-2)">
        确定要删除「${esc(pl?.name || '')}」吗？歌单里的歌不会从收藏里消失。</p></div>
      <div class="modal-foot"><button class="btn" data-close>取消</button>
      <button class="btn danger" id="dp-ok">删除</button></div>`);
    $('#dp-ok').onclick = async () => {
      await api.deletePlaylist(id);
      state.library.playlists = state.library.playlists.filter((x) => x.id !== id);
      renderSidebar();
      closeModal();
      toast('删除歌单');
      navigate({ view: 'mine' });
    };
  }
  window.deletePlaylist = deletePlaylist;

  function addToPlaylist(song) {
    if (!song) return;
    const pls = state.library.playlists;
    showModal(
      `
      <div class="modal-head"><h3>加入歌单</h3><button class="mini-btn" data-close>${icons.close}</button></div>
      <div class="modal-body">
        <div class="pl-pick" id="atp-new">
          <div class="cov">${icons.plus}</div>
          <div><div class="nm">新建歌单</div><div class="ct">先建一个，再放进来</div></div>
          <span class="plus">+</span>
        </div>
        ${pls
          .map(
            (p) => `<div class="pl-pick" data-pid="${esc(p.id)}">
              <div class="cov">${
                p.cover || p.songs[0]?.pic
                  ? `<img src="${esc(api.img(p.cover || p.songs[0].pic, 100))}" alt=""/>`
                  : icons.disc
              }</div>
              <div><div class="nm">${esc(p.name)}</div><div class="ct">${p.songs.length} 首</div></div>
              <span class="plus">›</span></div>`
          )
          .join('')}
        ${pls.length ? '' : '<div class="side-empty">还没有自建歌单</div>'}
      </div>`
    );
    $('#atp-new').onclick = () => {
      closeModal();
      newPlaylist();
    };
    $$('#modal .pl-pick[data-pid]').forEach((el) => {
      el.onclick = async () => {
        const r = await api.addToPlaylist(el.dataset.pid, [song]);
        const pl = state.library.playlists.find((x) => x.id === el.dataset.pid);
        if (pl && r.ok) {
          if (!pl.songs.some((x) => String(x.id) === String(song.id))) pl.songs.push(song);
          if (!pl.cover && song.pic) pl.cover = song.pic;
        }
        renderSidebar();
        closeModal();
        toast(r.added ? '已加入歌单' : '这首歌已经在歌单里了');
      };
    });
  }
  window.addToPlaylist = addToPlaylist;

  function editProfile() {
    const p = state.library.profile;
    showModal(`
      <div class="modal-head"><h3>编辑我的资料</h3><button class="mini-btn" data-close>${icons.close}</button></div>
      <div class="modal-body">
        <div class="field"><label>昵称</label>
          <input class="input" id="ep-nick" maxlength="20" value="${esc(p.nickname || '')}" placeholder="鲸鱼音乐用户"/></div>
        <div class="field"><label>个人简介</label>
          <textarea class="input" id="ep-bio" maxlength="120" placeholder="请填写个人简介">${esc(p.bio || '')}</textarea></div>
        <div class="field"><label>头像地址（可留空使用鲸鱼头像）</label>
          <input class="input" id="ep-avatar" value="${esc(p.avatar || '')}" placeholder="https://..."/></div>
      </div>
      <div class="modal-foot"><button class="btn" data-close>取消</button>
      <button class="btn primary" id="ep-ok">保存</button></div>`);
    $('#ep-ok').onclick = async () => {
      const np = {
        nickname: $('#ep-nick').value.trim() || '鲸鱼音乐用户',
        bio: $('#ep-bio').value.trim(),
        avatar: $('#ep-avatar').value.trim(),
      };
      await api.saveProfile(np);
      state.library.profile = { ...state.library.profile, ...np };
      closeModal();
      toast('已保存');
      if (state.route.view === 'mine') Views.mine($('#main'), state);
    };
  }
  window.editProfile = editProfile;

  async function showComments(song) {
    showModal(
      `
      <div class="modal-head"><h3>评论 · ${esc(song.name)}</h3><button class="mini-btn" data-close>${icons.close}</button></div>
      <div class="modal-body" id="cmt-body"><div class="empty">${icons.comment}<p>加载中…</p></div></div>`,
      'wide'
    );
    // 弹层可能在请求回来之前就被关掉，每次写入前都要确认节点还在
    const body = () => $('#cmt-body');
    try {
      const d = await api.comments(song.id, 20, 0);
      if (!body()) return;
      const item = (c) => `
        <div class="cmt">
          <img src="${esc(api.img(c.avatar, 80))}" alt="" onerror="this.style.visibility='hidden'"/>
          <div class="cmt-body">
            <div class="cmt-top"><span class="cmt-user">${esc(c.user)}</span><span class="cmt-time">${esc(
        window.util.timeAgo(c.time)
      )}</span></div>
            <div class="cmt-text">${esc(c.content)}</div>
            ${c.replied ? `<div class="cmt-reply"><b>${esc(c.replied.user)}：</b>${esc(c.replied.content)}</div>` : ''}
            <div class="cmt-like">♡ ${c.liked || 0}</div>
          </div>
        </div>`;
      const hot = d.hot?.length
        ? `<div class="section-head" style="margin:10px 0 4px"><h2 style="font-size:14px">精彩评论</h2></div>${d.hot
            .map(item)
            .join('')}`
        : '';
      const list = d.list?.length
        ? `<div class="section-head" style="margin:16px 0 4px"><h2 style="font-size:14px">最新评论 ${
            d.total ? '(' + window.util.fmtCount(d.total) + ')' : ''
          }</h2></div>${d.list.map(item).join('')}`
        : '';
      const el = body();
      if (el) el.innerHTML = hot + list || `<div class="empty">${icons.comment}<p>这首歌还没有人评论</p></div>`;
    } catch {
      const el = $('#cmt-body');
      if (el) el.innerHTML = `<div class="empty">${icons.comment}<p>暂无评论</p></div>`;
    }
  }

  /* -------------------------------- 下载 -------------------------------- */
  let dlTimer = 0;

  function renderDlJob(job, dir) {
    const panel = $('#dl-panel');
    panel.hidden = false;
    const pct = job.total ? Math.round(((job.done + job.failed) / job.total) * 100) : 0;
    $('#dl-fill').style.width = pct + '%';
    $('#dl-title').textContent = job.running
      ? '正在下载 ' + (job.done + job.failed + 1) + '/' + job.total
      : job.failed
      ? '下载结束（' + job.failed + ' 首失败）'
      : '下载完成';
    $('#dl-meta').textContent =
      '成功 ' + job.done + ' / 共 ' + job.total + (job.failed ? '，失败 ' + job.failed : '') + ' · 保存到 ' + dir;
    const items = job.items
      .map(
        (it) =>
          '<div class="dl-item ' + it.status + '"><span class="dot"></span><span class="nm">' +
          esc(it.artist ? it.artist + ' - ' + it.name : it.name) +
          '</span><span class="st">' +
          (it.status === 'done'
            ? Math.round(it.size / 1024) + 'KB'
            : it.status === 'failed'
            ? '失败'
            : it.status === 'downloading'
            ? '下载中'
            : '等待') +
          '</span></div>'
      )
      .join('');
    $('#dl-list').innerHTML = items;
  }

  async function pollDlJob(id, dir) {
    clearTimeout(dlTimer);
    try {
      const r = await api.downloadJob(id);
      if (!r.ok) return;
      renderDlJob(r.job, dir);
      if (r.job.running) {
        dlTimer = setTimeout(() => pollDlJob(id, dir), 1200);
      } else {
        const j = r.job;
        toast('下载完成：' + j.done + ' 首成功' + (j.failed ? '，' + j.failed + ' 首失败' : ''));
      }
    } catch {
      dlTimer = setTimeout(() => pollDlJob(id, dir), 2500);
    }
  }

  async function downloadSongs(songs, label) {
    const list = (songs || []).filter((s) => s && s.id);
    if (!list.length) return toast('没有可下载的歌曲');
    // 下载是会员功能：没开通就直接引导，不去请求服务端
    if (!licInfo().pro) return ensurePro('下载歌曲');
    toast('开始下载 ' + list.length + ' 首' + (label ? '：' + label : ''));
    let r;
    try {
      r = await api.downloadBatch(list, player.quality);
    } catch (e) {
      return toast('下载失败：' + (e.message || '网络错误'));
    }
    if (!r.ok) {
      if (r.needPro) return ensurePro('下载歌曲');
      return toast('下载失败：' + (r.error || '未知错误'));
    }
    renderDlJob(r.job, r.dir);
    pollDlJob(r.job.id, r.dir);
  }
  window.downloadSongs = downloadSongs;

  /** 下载记录弹层：列出历史、定位文件、删除、清空 */
  async function showDownloadHistory() {
    let data = { ok: true, list: [] };
    try {
      data = await api.downloadHistory();
    } catch {}
    const list = (data && data.list) || [];

    const rows = list.length
      ? list
          .map((r) => {
            const t = new Date(r.timeMs || Date.now());
            const p = (n) => String(n).padStart(2, '0');
            const when = t.getFullYear() + '-' + p(t.getMonth() + 1) + '-' + p(t.getDate()) + ' ' + p(t.getHours()) + ':' + p(t.getMinutes());
            const size = r.size ? (r.size / 1024 / 1024).toFixed(1) + ' MB' : '';
            return `<div class="dlr-row" data-key="${esc(r.key)}">
              <div class="dlr-main">
                <div class="dlr-title">${esc(r.title || '未命名')}</div>
                <div class="dlr-sub">${esc(r.artist || '')}${r.artist && size ? ' · ' : ''}${esc(size)} · ${esc(when)}</div>
                <div class="dlr-path">${esc(r.filePath || '')}</div>
              </div>
              <div class="dlr-state ${r.exists ? 'ok' : 'miss'}">${r.exists ? '在' : '文件已丢失'}</div>
              <button class="mini-btn dlr-del" title="删除这条记录">${icons.trash}</button>
            </div>`;
          })
          .join('')
      : '<p class="lyr-empty">还没有下载记录</p>';

    const missing = list.filter((r) => !r.exists).length;

    showModal(`
      <div class="modal-head"><h3>下载记录 ${list.length ? '(' + list.length + ')' : ''}</h3><button class="mini-btn" data-close>${icons.close}</button></div>
      <div class="modal-body">
        ${missing ? '<div class="src-hint" style="margin:0 0 10px">有 ' + missing + ' 个文件已不在原位置（移动或删除了），记录仍在。</div>' : ''}
        <div class="dlr-list">${rows}</div>
      </div>
      <div class="modal-foot">
        <button class="btn small" id="dlr-clear">清空记录</button>
        <button class="btn small" id="dlr-reveal">打开下载文件夹</button>
        <button class="btn primary" data-close>完成</button>
      </div>`);

    const box = $('#modal .dlr-list');
    if (box) {
      box.onclick = async (e) => {
        const del = e.target.closest('.dlr-del');
        if (!del) return;
        const rowEl = del.closest('.dlr-row');
        const key = rowEl && rowEl.dataset.key;
        if (!key) return;
        await api.downloadHistoryRemove([key]).catch(() => {});
        rowEl.remove();
        toast('已删除记录');
      };
    }
    const clearBtn = $('#dlr-clear');
    if (clearBtn)
      clearBtn.onclick = async () => {
        await api.downloadHistoryClear().catch(() => {});
        const b = $('#modal .dlr-list');
        if (b) b.innerHTML = '<p class="lyr-empty">还没有下载记录</p>';
        toast('已清空下载记录');
      };
    const revBtn = $('#dlr-reveal');
    if (revBtn)
      revBtn.onclick = async () => {
        await api.revealDownloads().catch(() => {});
      };
  }
  window.showDownloadHistory = showDownloadHistory;

  function bindDownload() {
    $('#dl-close').onclick = () => {
      clearTimeout(dlTimer);
      $('#dl-panel').hidden = true;
    };
    const hb = $('#dl-history');
    if (hb) hb.onclick = () => showDownloadHistory();
    $('#dl-reveal').onclick = async () => {
      try {
        const r = await api.revealDownloads();
        if (!r.ok) toast('打不开文件夹：' + (r.error || ''));
      } catch {
        toast('打不开文件夹');
      }
    };
  }
  /* -------------------------------- 会员 -------------------------------- */

  const CROWN = '<svg viewBox="0 0 24 24"><path d="M3.5 8.5l4.2 3.1L12 5.2l4.3 6.4 4.2-3.1-1.6 9.4H5.1z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M5.1 17.5h13.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  const TICK = '<svg class="tick" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 6.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const LOCK = '<svg class="lock" viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8.5 10.5V8a3.5 3.5 0 017 0v2.5" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>';

  function licInfo() {
    return state.license || { plan: 'free', label: '免费版', pro: false, daysLeft: 0, exp: '' };
  }

  /** 会员特权校验：没通过就引导开通 */
  function ensurePro(feature) {
    if (licInfo().pro) return true;
    toast('「' + feature + '」是会员功能');
    showMembership(feature);
    return false;
  }
  window.ensurePro = ensurePro;

  function membershipButtonText() {
    const lic = licInfo();
    if (lic.plan === 'free') return '开通会员';
    if (lic.plan === 'trial') return '体验中 · 剩余 ' + lic.daysLeft + ' 天';
    return '会员至 ' + lic.exp;
  }

  async function reloadLicense() {
    try {
      state.license = await api.license();
    } catch {}
    const strip = document.getElementById('member-strip');
    if (strip) strip.replaceWith(buildMemberStrip());
    // 会员到期后，正在用的会员音效要退回免费档，不能"白用"
    if (player && PRO_ENHANCE.has(player.enhance) && !licInfo().pro) {
      applyEnhance('standard', { silent: true });
      toast('会员已到期，音效已切回「标准」');
    }
    // 音源同理：vip 是会员功能
    if (player && PRO_SOURCE.has(player.source) && !licInfo().pro) {
      player.setSource('auto');
      $('#btn-source').textContent = '自动';
      api.saveSettings({ source: 'auto' }).catch(() => {});
      toast('会员已到期，音源已切回「自动」');
    }
  }

  function showMembership(feature) {
    const lic = licInfo();
    const isPro = lic.pro;
    const statusText = isPro
      ? lic.plan === 'trial'
        ? '体验会员 · 剩余 ' + lic.daysLeft + ' 天'
        : lic.lifetime
        ? '永久会员 · 永久有效'
        : '正式会员 · 有效期至 ' + lic.exp
      : '免费版 · 无损音质、空间音效、VIP 音源与 AI 陪伴未解锁（歌词翻译不受限）';

    const perks = [
      ['无损音质（FLAC）', isPro],
      ['下载歌曲到本地', isPro],
      ['柏林之声（高解析 · 开阔声场）', isPro],
      ['曼哈顿音效（暖厚低频 · 夜色环绕）', isPro],
      ['影院包围音效', isPro],
      ['7.1.4 空间音效（12 声道）', isPro],
      ['7.1.4 空洞环绕（大厅混响）', isPro],
      ['3D 环绕声（声场绕头旋转）', isPro],
      ['VIP 优选音源（自动挑最完整的一条）', isPro],
      ['AI 陪伴（桌宠聊天）', isPro],
      ['标准 / 高清音质、收藏、歌单', true],
      ['网易云 / 腾讯 / 酷狗 / 酷我 / 咪咕 / 千千 / 5sing / Audius / B站 / A站 / 番茄 / 汽水 / 洛雪音源脚本（lx-music-source、六音、野花、极客会、Huibq 等）', true],
    ];

    showModal(
      `
      <div class="modal-head"><h3>会员</h3><button class="mini-btn" data-close>${icons.close}</button></div>
      <div class="modal-body">
        <div class="member-hero">
          <div class="crown">${CROWN}</div>
          <h2>${isPro ? '鲸鱼音乐会员' : '解锁全部功能'}</h2>
          <p>${esc(statusText)}</p>
        </div>
        <ul class="perk-list">
          ${perks
            .map(
              ([name, on]) =>
                `<li>${on ? TICK : LOCK}<span class="${on ? '' : 'free-only'}">${esc(name)}</span>${
                  on ? '' : '<span style="margin-left:auto;font-size:11px;color:var(--muted)">会员</span>'
                }</li>`
            )
            .join('')}
        </ul>

        <div class="buy-box">
          <div class="price-title">开源示例</div>
          <p style="font-size:12px;color:var(--muted);line-height:1.7">本仓库不包含收款方式与联系方式，请自行替换为你自己的购买流程。</p>
        </div>

        <div class="act-box">
          <div class="opt-label">激活码 / 邀请码</div>
          <div class="act-row">
            <input class="input" id="act-code" placeholder="粘贴以 WHALE- 开头的激活码或邀请码" spellcheck="false" />
            <button class="btn primary" id="act-ok">激活</button>
          </div>
          <div class="act-tip" id="act-tip">
            正式激活码与朋友给的邀请码都粘在这里：邀请码可获得 30 天会员。<br/><span style="opacity:.75">激活码在获取后 5 分钟内有效，超时需要重新获取。</span>
          </div>
        </div>

        <div class="invite-box">
          <div class="invite-head">
            <span class="opt-label">邀请好友</span>
            <span class="invite-quota" id="inv-quota"></span>
          </div>
          <div class="invite-text">
            朋友用你的邀请码激活可以白拿 <b>30 天</b>会员；激活后他会得到一段<b>邀请回执</b>，
            把回执粘贴到下面「提交回执领奖励」，客户端校验通过后你的会员直接 +30 天。
          </div>
          <div class="invite-actions">
            <button class="btn" id="inv-gen">生成邀请码</button>
            <button class="btn" id="inv-receipt">提交回执领奖励</button>
          </div>
          <div class="invite-out" id="inv-out" hidden></div>
          <div class="invite-sent" id="inv-sent" hidden></div>
        </div>


          </div>
        </div>
      </div>
      <div class="modal-foot"><button class="btn" data-close>关闭</button></div>`,
      'wide'
    );

    $$('#modal .zoomable').forEach((img) => {
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        openViewer(img.getAttribute('src'), img.alt);
      });
    });

    const input = $('#act-code');
    if (input) {
      input.focus();
      input.addEventListener('input', () => {
        $('#act-tip').className = 'act-tip';
        $('#act-tip').textContent = '激活码绑定本机，可重复输入同一校验；到期后需要续费获取新码。';
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') doActivate();
      });
    }
    $('#act-ok').onclick = doActivate;

    renderIssuedInvites();

    // 之前用邀请码激活过：回执随时可找回
    if (state.license && state.license.receipt) {
      const box = $('#inv-out');
      box.hidden = false;
      box.innerHTML =
        '<div class="receipt-title">我的邀请回执</div>' +
        '<pre class="receipt">' + esc(state.license.receipt) + '</pre>' +
        '<button class="btn" id="inv-copy">复制回执</button>';
      $('#inv-copy').onclick = async () => {
        try {
          await navigator.clipboard.writeText(state.license.receipt);
          toast('回执已复制');
        } catch {
          toast('请手动选中上面的文字复制');
        }
      };
    }

    // 邀请好友：生成邀请码
    const invInfo = (state.license && state.license.invite) || { used: 0, max: 5, left: 5 };
    const quota = $('#inv-quota');
    if (quota) {
      quota.textContent = isPro
        ? '剩余额度 ' + invInfo.left + '/' + invInfo.max + ' 张'
        : '会员专属';
    }
    $('#inv-gen').onclick = async () => {
      if (!isPro) {
        toast('只有会员可以邀请好友');
        return;
      }
      const btn = $('#inv-gen');
      btn.disabled = true;
      btn.textContent = '生成中…';
      let res;
      try {
        res = await api.makeInvite();
      } catch (e) {
        res = { ok: false, error: e.message || '网络错误' };
      }
      btn.disabled = false;
      btn.textContent = '生成邀请码';
      const box = $('#inv-out');
      box.hidden = false;
      if (!res.ok) {
        box.innerHTML = '<div class="act-tip act-err">' + esc(res.error || '生成失败') + '</div>';
        return;
      }
      if (state.license && state.license.invite) state.license.invite.left = res.left;
      if (quota) quota.textContent = '剩余额度 ' + res.left + '/' + invInfo.max + ' 张';
      state.license.issued = (state.license.issued || []).concat([{ sn: res.sn, at: Date.now(), usedBy: null }]);
      renderIssuedInvites();
      box.innerHTML =
        '<div class="receipt-title">邀请码（发给朋友，他填进上面的框即可得 ' +
        res.days +
        ' 天）</div>' +
        '<pre class="receipt">' + esc(res.code) + '</pre>' +
        '<div class="invite-tip">邀请码 90 天内有效（到 ' + esc(res.until) + '），一张只能给一个人用。</div>' +
        '<button class="btn" id="inv-copy">复制邀请码</button>';
      $('#inv-copy').onclick = async () => {
        try {
          await navigator.clipboard.writeText(res.code);
          toast('邀请码已复制');
        } catch {
          toast('请手动选中上面的文字复制');
        }
      };
    };

    // 邀请好友：提交回执领奖励（客户端直接完成，不用找站长）
    $('#inv-receipt').onclick = () => {
      const box = $('#inv-out');
      box.hidden = false;
      box.innerHTML =
        '<div class="receipt-title">提交回执，直接领 30 天</div>' +
        '<div class="invite-text">朋友用你的邀请码激活后，会得到一段<b>邀请回执</b>。把整段文字粘贴到下面，点「领取奖励」：' +
        '本机会校验回执凭证，并核对该邀请码确实是你发出的、奖励还没领过，通过后会员当场 +30 天。</div>' +
        '<textarea class="input receipt-input" id="inv-receipt-input" placeholder="粘贴朋友发来的整段回执…" spellcheck="false"></textarea>' +
        '<button class="btn primary" id="inv-claim">领取奖励</button>' +
        '<div class="act-tip" id="inv-claim-tip"></div>';
      $('#inv-claim').onclick = async () => {
        const txt = ($('#inv-receipt-input').value || '').trim();
        const tip = $('#inv-claim-tip');
        const btn = $('#inv-claim');
        if (!txt) {
          tip.className = 'act-tip act-err';
          tip.textContent = '请先把朋友发来的整段回执粘贴进来';
          return;
        }
        btn.disabled = true;
        btn.textContent = '校验中…';
        let r;
        try {
          r = await api.submitReceipt(txt);
        } catch (e) {
          r = { ok: false, error: e.message || '网络错误' };
        }
        btn.disabled = false;
        btn.textContent = '领取奖励';
        if (!r.ok) {
          tip.className = 'act-tip act-err';
          tip.textContent = '领取失败：' + (r.error || '未知错误');
          return;
        }
        state.license = r.license;
        tip.className = 'act-tip act-ok';
        tip.textContent = '领取成功：会员 +' + r.days + ' 天，有效期至 ' + r.exp;
        toast('奖励已到账，有效期至 ' + r.exp);
        updateMemberStrip();
        if (state.route.view === 'mine') Views.mine($('#main'), state);
      };
    };

    async function doActivate() {
      const code = ($('#act-code').value || '').trim();
      const tip = $('#act-tip');
      if (!code) {
        tip.className = 'act-tip act-err';
        tip.textContent = '请先粘贴激活码';
        return;
      }
      const btn = $('#act-ok');
      btn.disabled = true;
      btn.textContent = '校验中…';
      let r;
      try {
        r = await api.activate(code);
      } catch (e) {
        r = { ok: false, error: e.message || '网络错误' };
      }
      btn.disabled = false;
      btn.textContent = '激活';
      if (!r.ok) {
        tip.className = 'act-tip act-err';
        tip.textContent = '激活失败：' + (r.errorText || r.error || '未知错误');
        return;
      }
      state.license = r.license;
      tip.className = 'act-tip act-ok';
      tip.innerHTML =
        (r.kind === 'invite' ? '邀请码兑换成功，' : '激活成功，') +
        '有效期至 ' + esc(r.license.exp) + '（剩 ' + r.license.daysLeft + ' 天）';
      toast('会员已激活，有效期至 ' + r.license.exp);

      // 用邀请码激活：给用户一段回执，让他转给邀请人
      if (r.kind === 'invite' && r.invite && r.invite.receipt) {
        const box = $('#inv-out');
        if (box) {
          box.hidden = false;
          box.innerHTML =
            '<div class="receipt-title">邀请回执（发给邀请人，他在客户端粘贴即可领 30 天）</div>' +
            '<pre class="receipt">' + esc(r.invite.receipt) + '</pre>' +
            '<button class="btn" id="receipt-copy">复制回执</button>';
          $('#receipt-copy').onclick = async () => {
            try {
              await navigator.clipboard.writeText(r.invite.receipt);
              toast('回执已复制');
            } catch {
              toast('请手动选中上面的文字复制');
            }
          };
        }
      }

      updateMemberStrip();
      if (state.route.view === 'mine') Views.mine($('#main'), state);
      setTimeout(() => {
        if (!$('#modal-root').hidden && $('#modal-head-title')) return;
      }, 0);
    }
  }
  window.showMembership = showMembership;

  /** 会员页里展示「我发出的邀请码」 */
  function renderIssuedInvites() {
    const box = $('#inv-sent');
    if (!box) return;
    const list = (state.license && state.license.issued) || [];
    if (!list.length) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const rows = list
      .slice()
      .reverse()
      .map((x) => {
        const used = x.usedBy;
        const tag = x.rewarded
          ? '<span class="inv-tag used">已领奖励</span>'
          : used
          ? '<span class="inv-tag used">已被兑换</span>'
          : '<span class="inv-tag free">未使用</span>';
        const d = new Date(x.at || Date.now());
        const p = (n) => String(n).padStart(2, '0');
        const when = p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
        return (
          '<div class="inv-row"><span class="inv-sn">' + esc(x.sn) + '</span>' +
          '<span class="inv-when">' + when + '</span>' + tag + '</div>'
        );
      })
      .join('');
    box.innerHTML = '<div class="inv-sent-title">我发出的邀请码</div>' + rows;
  }

  /** 会员条：我的页面顶部的会员状态条 */
  function memberStripHTML() {
    const lic = licInfo();
    const kind = lic.plan === 'free' ? 'free' : lic.plan === 'trial' ? 'trial' : 'pro';
    const sub =
      lic.plan === 'free'
        ? '升级会员可解锁无损音质与 7.1.4 空间/空洞环绕'
        : lic.plan === 'trial'
        ? '体验期剩余 ' + lic.daysLeft + ' 天，到期后可输入激活码继续使用'
        : lic.lifetime
        ? '永久会员，无需续费'
        : '有效期至 ' + esc(lic.exp) + '（剩 ' + lic.daysLeft + ' 天）';
    return `<div class="member-strip" id="member-strip">
      <span class="member-tag ${kind}">${esc(lic.label)}</span>
      <span class="member-sub">${sub}</span>
      <button class="btn ${lic.plan === 'free' ? 'primary' : ''}" id="member-open">${
      lic.plan === 'free' ? '开通会员' : '查看权益'
    }</button>
    </div>`;
  }
  window.memberStripHTML = memberStripHTML;

  function buildMemberStrip() {
    const el = document.createElement('div');
    el.innerHTML = memberStripHTML();
    return el.firstElementChild;
  }

  function updateMemberStrip() {
    const old = document.getElementById('member-strip');
    if (old) old.outerHTML = memberStripHTML();
  }
  window.buildMemberStrip = buildMemberStrip;
  /* ------------------------------- 设置/关于 ------------------------------- */

  const QUALITY = [
    { id: 'standard', name: '标准' },
    { id: 'higher', name: '高清' },
    { id: 'lossless', name: '无损' },
  ];
  let SOURCES = [
    { id: 'auto', name: '自动' },
    { id: 'vip', name: 'VIP 优选' },
    { id: 'netease', name: '网易云' },
    { id: 'tencent', name: '腾讯' },
    { id: 'kugou', name: '酷狗' },
    { id: 'kgt', name: '酷狗·极速' },
    { id: 'fanqie', name: '番茄' },
    { id: 'qishui', name: '汽水' },
    { id: 'kuwo', name: '酷我' },
    { id: 'migu', name: '咪咕' },
    { id: 'qianqian', name: '千千' },
    { id: '5sing', name: '5sing' },
    { id: 'audius', name: 'Audius' },
    { id: 'acfun', name: 'A站' },
    { id: 'bilibili', name: 'B站' },
  ];
  let sourceInfo = null;

  /** 音源脚本在界面上的显示名：起个认得出来的名字，不再截成一样的「lx--sou…」 */
  const SCRIPT_DISPLAY = {
    'filenamefish-music音源': 'filenamefish',
    'FreeListen 1.1.2(原小熊猫)': 'FreeListen（小熊猫）',
    'Huibq_lxmusic源': 'Huibq 音源',
    'IKUN音源': 'IKUN 音源',
    'lx-music-source V3.0': 'lx-music-source V3.0',
    'lx-music-source(2)': 'lx-music-source (2)',
    'lx-music-source2.0': 'lx-music-source 2.0',
    '[独家音源] v4.0': '独家音源 v4.0',
    '云端音源 v2.1.0': '云端音源 v2.1.0',
    '其他源': '其他源',
    '小熊猫音源1.1.2': '小熊猫音源 1.1.2',
    '微信公众号：极客会 内部源1': '极客会 · 内部源 1',
    '微信公众号：极客会 内部源2': '极客会 · 内部源 2',
    '微信公众号：极客会 内部源3': '极客会 · 内部源 3',
    '星空音源': '星空音源',
    '聚合API接口': '聚合 API 接口',
    '六音v1.1.0': '六音 v1.1.0',
    '野花音源': '野花音源',
    '野花音源（强大）': '野花音源（强大）',
    '野草音源': '野草音源',
    'grass音源': 'grass 音源',
    '念心音源-V1.0.1': '念心音源 V1.0.1',
  };
  function scriptDisplayName(full) {
    return SCRIPT_DISPLAY[full] || String(full || '').replace(/\.js$/i, '');
  }
  const PLATFORM_LABEL = { wy: '网易云', tx: 'QQ音乐', kw: '酷我', kg: '酷狗', mg: '咪咕', local: '本地' };
  function scriptHint(s) {
    const names = Object.keys(s.platforms || {}).map((k) => PLATFORM_LABEL[k] || k);
    return '洛雪音源脚本' + (names.length ? ' · 支持 ' + names.join(' / ') : '');
  }
  /** 已加载、且用户没有停用的脚本 */
  function loadedScripts() {
    return ((sourceInfo && sourceInfo.list) || []).filter((s) => s.ok && s.enabled !== false);
  }

  /** 拉取洛雪音源脚本清单，把可用且已启用的脚本加进「音源」切换列表 */
  async function loadSources() {
    try {
      sourceInfo = await api.sources();
    } catch {
      if (!sourceInfo) return;
    }
    const scripts = loadedScripts();
    SOURCES = [
      { id: 'auto', name: '自动' },
      { id: 'vip', name: 'VIP 优选' },
      { id: 'netease', name: '网易云' },
      { id: 'tencent', name: '腾讯' },
      { id: 'kugou', name: '酷狗' },
      { id: 'kgt', name: '酷狗·极速' },
      { id: 'fanqie', name: '番茄' },
      { id: 'qishui', name: '汽水' },
      { id: 'kuwo', name: '酷我' },
      { id: 'migu', name: '咪咕' },
      { id: 'qianqian', name: '千千' },
      { id: '5sing', name: '5sing' },
      { id: 'audius', name: 'Audius' },
      { id: 'acfun', name: 'A站' },
      { id: 'bilibili', name: 'B站' },
      ...scripts.map((s) => ({
        id: s.name,
        name: scriptDisplayName(s.name),
        full: s.name,
        script: true,
        hint: scriptHint(s),
      })),
    ];
    const btn = document.getElementById('btn-source');
    if (btn) btn.title = '切换音源（已加载 ' + scripts.length + ' 个脚本）';
  }
  /** 需要会员的音效档位 */
  const PRO_ENHANCE = new Set(['cinema', 'spatial', 'hollow', 'orbit', 'burmester', 'manhattan']);

  /** 需要会员的音源（VIP 优选会并行问所有音源再挑最完整的，算增值功能） */
  const PRO_SOURCE = new Set(['vip']);

  const ENHANCE_NAME = (id) => {
    if (id === 'burmester') return '柏林之声';
    if (id === 'manhattan') return '曼哈顿音效';
    if (id === 'cinema') return '影院包围';
    if (id === 'spatial') return '7.1.4 空间音效';
    if (id === 'hollow') return '7.1.4 空洞环绕';
    if (id === 'orbit') return '3D 环绕声';
    return '音频增强';
  };

  /**
   * 切换音效的唯一入口：
   *  - 会员档位先校验，未开通则弹会员页并返回 false
   *  - 通过后写 player、写设置、刷新按钮
   */
  function applyEnhance(id, opts = {}) {
    const target = ENHANCE.some((x) => x.id === id) ? id : 'off';
    if (PRO_ENHANCE.has(target) && !licInfo().pro) {
      if (!opts.silent) ensurePro(ENHANCE_NAME(target));
      return false;
    }
    player.setEnhance(target);
    if (state.library) {
      state.library.settings = state.library.settings || {};
      state.library.settings.enhance = target;
    }
    if (!opts.noSave) api.saveSettings({ enhance: target }).catch(() => {});
    refreshEnhanceChip();
    return true;
  }
  window.applyEnhance = applyEnhance;

  /** 把当前音效名称同步到播放条按钮上 */
  function refreshEnhanceChip() {
    const btn = $('#btn-enhance');
    if (!btn) return;
    const id = (player && player.enhance) || 'off';
    const item = ENHANCE.find((x) => x.id === id);
    btn.textContent = id === 'off' ? '音效' : item ? item.name : '音效';
    btn.classList.toggle('on', id !== 'off');
  }
  window.refreshEnhanceChip = refreshEnhanceChip;

  const ENHANCE = [
    { id: 'off', name: '关闭' },
    { id: 'standard', name: '标准' },
    { id: 'burmester', name: '柏林之声' },
    { id: 'manhattan', name: '曼哈顿音效' },
    { id: 'cinema', name: '影院包围' },
    { id: 'spatial', name: '7.1.4 空间音效' },
    { id: 'orbit', name: '3D 环绕声' },
    { id: 'hollow', name: '7.1.4 空洞环绕' },
  ];

  function seg(id, items, cur) {
    return `<div class="seg" data-seg="${id}">${items
      .map((i) => `<button data-v="${i.id}" class="${i.id === cur ? 'on' : ''}">${esc(i.name)}</button>`)
      .join('')}</div>`;
  }

  /** 设置里的「音源脚本」区块 */
  function sourcesBlockHTML() {
    if (!sourceInfo) {
      return `<div class="src-block"><div class="src-title">音源脚本</div>
        <div class="src-hint">还没读到脚本清单，可能仍在加载。</div></div>`;
    }
    const list = sourceInfo.list || [];
    const ready = list.filter((s) => s.ok).length;
    const items = list
      .map((s) => {
        const plats = Object.keys(s.platforms || {})
          .map((k) => (s.platforms[k].name || k).slice(0, 6))
          .join(' / ');
        const qs = new Set();
        Object.values(s.platforms || {}).forEach((p) => (p.qualitys || []).forEach((q) => qs.add(q)));
        return `<div class="src-item${s.ok ? '' : ' bad'}">
          <span class="src-dot"></span>
          <div class="src-main">
            <div class="src-name">${esc(s.name)}</div>
            <div class="src-meta">${
              s.ok ? esc(plats || '（无平台）') + (qs.size ? ' · ' + esc([...qs].join('/')) : '') : esc(s.error || '初始化失败')
            }</div>
          </div>
          <button class="mini-btn src-toggle${s.enabled ? ' on' : ''}" data-src="${esc(s.name)}" ${
          s.ok ? '' : 'disabled'
        }>${s.enabled ? '已启用' : '启用'}</button>
        </div>`;
      })
      .join('');
    return `<div class="src-block">
      <div class="src-title">洛雪音源脚本 <span class="sub">已加载 ${ready} / ${list.length}</span></div>
      <div class="src-hint">内置音源：<b>网易云 · 腾讯（官方+vkeys备用） · 酷狗 · 酷狗·极速 · 酷我 · 咪咕 · 千千 · 5sing · Audius · B站 · A站 · 番茄 · 汽水</b>，不需要脚本也能用。<br/>
        下面是洛雪自定义源脚本（加固版/桌面版已内嵌进程序，轻量版放在 sources 目录），含 lx-music-source、六音、野花、极客会、Huibq、聚合API 等；<b>已加载并启用的会出现在「音源」选择面板里，可以直接单独选用</b>，不选时「自动」也会把它们作为补充尝试。</div>
      <div class="src-list">${items || '<div class="src-hint">sources 目录里没有脚本</div>'}</div>
    </div>`;
  }

  function bindSourceToggles() {
    $$('#modal [data-src]').forEach((b) => {
      b.onclick = async () => {
        const name = b.dataset.src;
        const on = !b.classList.contains('on');
        b.classList.toggle('on', on);
        b.textContent = on ? '已启用' : '启用';
        await api.toggleSource(name, on).catch(() => {});
        if (sourceInfo) {
          const it = sourceInfo.list.find((x) => x.name === name);
          if (it) it.enabled = on;
        }
        // 正在用的脚本被停用 → 切回自动
        if (!on && player && player.source === name) {
          player.setSource('auto');
          if (state.library && state.library.settings) state.library.settings.source = 'auto';
          const chip = $('#btn-source');
          if (chip) chip.textContent = '自动';
          api.saveSettings({ source: 'auto' }).catch(() => {});
        }
        // 立即刷新「音源」选择列表（停用的脚本从列表移除，启用的加回来）
        await loadSources();
      };
    });
  }
  /* ------------------------------ 酷狗账号 ------------------------------ */

  let kgInfo = { ready: false, userid: '', hasToken: false, hasCookie: false };

  async function loadKugou() {
    try { kgInfo = await api.kugouCreds(); } catch {}
    return kgInfo;
  }

  /** 设置页里的「酷狗账号」区块 */
  function kugouBlockHTML() {
    return `
      <div class="src-block">
        <div class="src-title">酷狗账号<span class="sub">可选</span></div>
        <div class="src-hint">
          粘一次酷狗网页版的 Cookie，之后取流会带上你的账号，
          能拿到账号权限内的音质（没买会员也能拿到免费档里最好的一档）。<br/>
          不填也能用，只是走匿名通道。
        </div>
        <div class="ai-form">
          <label class="ai-row"><span>Cookie</span>
            <input id="kg-cookie" type="password" value="" placeholder="${kgInfo.hasCookie ? '已保存' : '整段粘贴，会自动识别 userid / token'}"/>
          </label>
          <div class="ai-actions">
            <button class="btn small primary" id="kg-save">保存</button>
            <button class="btn small" id="kg-clear">清除</button>
          </div>
          <div class="ai-hint" style="margin-left:0">${
            kgInfo.ready ? '✅ 已绑定 userid ' + esc(kgInfo.userid) : '未配置 —— 走匿名通道'
          }</div>
        </div>
      </div>`;
  }

  function bindKugouBlock() {
    const el = $('#kg-cookie');
    if (!el) return;
    $('#kg-save').onclick = async () => {
      const v = el.value.trim();
      if (!v) return toast('先粘 Cookie');
      toast('保存中…');
      const r = await api.kugouSave({ cookie: v });
      if (!r || !r.ok) return toast('保存失败');
      kgInfo = await loadKugou();
      if (r.ready) toast('已绑定酷狗账号');
      else toast('已保存，但没识别到 userid/token');
      el.value = '';
    };
    $('#kg-clear').onclick = async () => {
      await api.kugouSave({ cookie: '', userid: '', token: '' });
      kgInfo = await loadKugou();
      toast('已清除酷狗账号');
    };
  }

  /* ------------------------------ 番茄 / 汽水 ------------------------------ */

  let qishuiInfo = { ready: false, deviceId: '', hasCookie: false, hasHelios: false, hasMedusa: false, cookieMask: '' };

  async function loadQishui() {
    try { qishuiInfo = await api.qishuiCreds(); } catch {}
    return qishuiInfo;
  }

  /** 设置页里的「番茄 / 汽水」凭证区块 */
  function qishuiBlockHTML() {
    return `
      <div class="src-block">
        <div class="src-title">番茄 / 汽水音乐<span class="sub">可选</span></div>
        <div class="src-hint">
          番茄没有公开接口，要拿它的<b>官方音频</b>必须填一次凭证（从汽水音乐电脑版请求记录得到，
          填完能用到过期为止）。<br/>
          不填也能用：番茄分享链接会解析出歌名歌手，交给其它音源播放。
        </div>
        <div class="ai-form">
          <label class="ai-row"><span>device_id</span>
            <input id="qs-device" type="text" value="${esc(qishuiInfo.deviceId || '')}" placeholder="请求 URL 里的 device_id / fp"/>
          </label>
          <label class="ai-row"><span>Cookie</span>
            <input id="qs-cookie" type="password" value="" placeholder="${qishuiInfo.hasCookie ? '已保存：' + esc(qishuiInfo.cookieMask) : '请求头 Cookie 整段'}"/>
          </label>
          <label class="ai-row"><span>x-helios</span>
            <input id="qs-helios" type="password" value="" placeholder="${qishuiInfo.hasHelios ? '已保存' : '请求头 x-helios'}"/>
          </label>
          <label class="ai-row"><span>x-medusa</span>
            <input id="qs-medusa" type="password" value="" placeholder="${qishuiInfo.hasMedusa ? '已保存' : '请求头 x-medusa'}"/>
          </label>
          <div class="ai-actions">
            <button class="btn small primary" id="qs-save">保存并测试</button>
            <button class="btn small" id="qs-clear">清除</button>
          </div>
          <div class="ai-hint" style="margin-left:0">${qishuiInfo.ready ? '✅ 凭证已配置' : '未配置 —— 番茄曲目会用其它音源播放'}</div>
        </div>
      </div>`;
  }

  function bindQishuiBlock() {
    const dev = $('#qs-device');
    if (!dev) return;
    $('#qs-save').onclick = async () => {
      const body = { deviceId: dev.value.trim() };
      const ck = $('#qs-cookie').value.trim();
      const hl = $('#qs-helios').value.trim();
      const md = $('#qs-medusa').value.trim();
      if (ck) body.cookie = ck;
      if (hl) body.helios = hl;
      if (md) body.medusa = md;
      // 顺便用当前正在播的番茄曲目测一下
      const cur = player.current;
      if (cur && String(cur.id).startsWith('fq_')) body.testTrackId = String(cur.id).slice(3);
      toast('保存中…');
      const r = await api.qishuiSave(body);
      if (!r || !r.ok) return toast('保存失败');
      qishuiInfo = await loadQishui();
      if (r.test === 'ok') toast('凭证有效，番茄音源可用');
      else if (r.test === 'fail') toast('已保存，但测试失败（凭证可能过期）');
      else toast(r.ready ? '已保存' : '已保存，但还缺字段');
    };
    $('#qs-clear').onclick = async () => {
      await api.qishuiSave({ deviceId: '', cookie: '', helios: '', medusa: '' });
      qishuiInfo = await loadQishui();
      toast('已清除');
    };
  }

  /* ------------------------------- AI 陪伴 ------------------------------- */

  let aiCfg = { hasKey: false, base: 'https://api.deepseek.com/v1', model: 'deepseek-chat', enabled: false, keyMask: '' };

  async function loadAiConfig() {
    try {
      aiCfg = await api.aiConfig();
    } catch {}
    return aiCfg;
  }

  /** 设置页里的「AI 陪伴」区块 */
  function aiBlockHTML() {
    const pro = licInfo().pro;
    return `
      <div class="src-block">
        <div class="src-title">AI 接口（外语歌词翻译 / 桌宠聊天）<span class="sub">可选</span></div>
        <div class="src-hint">
          填入任意 OpenAI 兼容接口的 API Key 即可启用。不填也能用：外语歌词会走免费翻译通道。
          ${pro ? '' : '<br/><b>桌宠聊天</b>为会员功能；歌词翻译所有用户可用。'}
        </div>
        <div class="ai-form">
          <label class="ai-row"><span>API Key</span>
            <input id="ai-key" type="password" placeholder="sk-..." value="" autocomplete="off"/>
          </label>
          <div class="ai-hint" id="ai-key-hint">${aiCfg.hasKey ? '已保存：' + esc(aiCfg.keyMask) : '未配置'}</div>
          <label class="ai-row"><span>接口地址</span>
            <input id="ai-base" type="text" value="${esc(aiCfg.base)}" placeholder="https://api.deepseek.com/v1"/>
          </label>
          <label class="ai-row"><span>模型</span>
            <input id="ai-model" type="text" value="${esc(aiCfg.model)}" placeholder="deepseek-chat"/>
          </label>
          <div class="ai-actions">
            <button class="btn small primary" id="ai-save">保存</button>
            <button class="btn small" id="ai-clear">清除 Key</button>
            <button class="btn small" id="ai-test">测试</button>
          </div>
        </div>
      </div>`;
  }

  function bindAiBlock() {
    const keyEl = $('#ai-key');
    const baseEl = $('#ai-base');
    const modelEl = $('#ai-model');
    if (!keyEl) return;

    const save = async () => {
      const body = { base: baseEl.value.trim() || 'https://api.deepseek.com/v1', model: modelEl.value.trim() || 'deepseek-chat' };
      if (keyEl.value.trim()) body.key = keyEl.value.trim();
      const r = await api.aiSaveConfig(body);
      if (r && r.ok) {
        aiCfg = Object.assign(aiCfg, r);
        keyEl.value = '';
        $('#ai-key-hint').textContent = aiCfg.hasKey ? '已保存' : '未配置';
        toast('已保存');
      } else toast('保存失败');
    };

    $('#ai-save').onclick = save;
    $('#ai-clear').onclick = async () => {
      const r = await api.aiSaveConfig({ key: '' });
      if (r && r.ok) {
        aiCfg.hasKey = false;
        $('#ai-key-hint').textContent = '未配置';
        toast('已清除');
      }
    };
    $('#ai-test').onclick = async () => {
      toast('测试中…');
      try {
        if (keyEl.value.trim()) await api.aiSaveConfig({ key: keyEl.value.trim() });
        const r = await api.aiChat([{ role: 'user', content: '用一句话打个招呼' }]);
        toast(r && r.ok ? '连通正常：' + String(r.reply).slice(0, 20) : '失败：' + ((r && r.error) || '未知'));
      } catch (e) {
        toast('失败：' + (e.message || e));
      }
    };
  }

  /* ======================= AI 陪伴浮窗（QQ 私聊风格） ======================= */
  let aiFloatReady = false;
  let aiFloatBusy = false;
  let aiFloatHistory = []; // { role:'user'|'assistant', content, at }
  let aiFloatLastTs = 0;
  let aiFloatPos = null;
  let aiFloatLoaded = false;
  /** 是否运行在独立聊天窗口（?ai=1）：只渲染聊天浮窗铺满窗口 */
  const AI_POPUP_MODE = new URLSearchParams(location.search).get('ai') === '1';

  /** 把对话存进 library.settings.aiChatLog（最多 60 条），重开程序也能接着聊 */
  function aiFloatPersist() {
    const log = aiFloatHistory.slice(-60).map((m) => ({ role: m.role, content: m.content, at: m.at }));
    if (state.library && state.library.settings) state.library.settings.aiChatLog = log;
    api.saveSettings({ aiChatLog: log }).catch(() => {});
  }
  function aiFloatLoadHistory() {
    if (aiFloatLoaded) return;
    aiFloatLoaded = true;
    try {
      const saved = state.library && state.library.settings && state.library.settings.aiChatLog;
      if (Array.isArray(saved)) {
        aiFloatHistory = saved
          .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
          .map((m) => ({ role: m.role, content: m.content, at: Number(m.at) || Date.now() }))
          .slice(-60);
      }
    } catch {}
  }

  const AI_EMOJIS = ['😀','😁','😂','🤣','😊','😍','🥰','😘','😎','🤔','😅','😢','😭','😡','👍','👏','🙏','💪','❤️','🎵','🎧','🐳','✨','🌙','🌸','🍀','☕','🎂','🎁','🐾','⭐','💤'];

  function aiFloatClock(ts) {
    const d = new Date(ts || Date.now());
    const p = (n) => String(n).padStart(2, '0');
    return p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function aiFloatScroll() { const b = $('#ai-chat'); if (b) b.scrollTop = b.scrollHeight; }

  /** 往浮窗里追加一条消息；返回气泡元素 */
  function aiFloatAppend(role, text, opts, ts) {
    const box = $('#ai-chat');
    if (!box) return null;
    opts = opts || {};
    const at = ts || Date.now();
    if (!aiFloatLastTs || at - aiFloatLastTs > 4 * 60 * 1000) {
      const t = document.createElement('div');
      t.className = 'ai-time';
      t.textContent = aiFloatClock(at);
      box.appendChild(t);
    }
    aiFloatLastTs = at;
    const row = document.createElement('div');
    row.className = 'ai-row ' + (role === 'user' ? 'me' : 'bot');
    const av = document.createElement('div');
    av.className = 'ai-row-av' + (role === 'user' ? ' me' : '');
    if (role === 'user') av.textContent = '我';
    else { const img = document.createElement('img'); img.src = '/assets/whale_avatar.jpg'; img.alt = '鲸鱼'; av.appendChild(img); }
    const bubble = document.createElement('div');
    bubble.className = 'ai-bubble' + (opts.pending ? ' pending' : '') + (opts.error ? ' err' : '');
    if (opts.pending) {
      bubble.appendChild(document.createTextNode(text));
      const dots = document.createElement('span');
      dots.className = 'ai-typing-dots';
      for (let k = 0; k < 3; k++) { const i = document.createElement('i'); i.textContent = '.'; dots.appendChild(i); }
      bubble.appendChild(dots);
    } else {
      bubble.textContent = text;
    }
    row.appendChild(av); row.appendChild(bubble);
    box.appendChild(row);
    aiFloatScroll();
    return bubble;
  }

  function aiFloatRenderHistory() {
    const box = $('#ai-chat');
    if (!box) return;
    box.innerHTML = '';
    aiFloatLastTs = 0;
    if (!aiFloatHistory.length) {
      aiFloatAppend('assistant', '在的～我是鲸鱼 🐳 今天想聊点什么？');
      return;
    }
    aiFloatHistory.forEach((m) => aiFloatAppend(m.role === 'user' ? 'user' : 'assistant', m.content, null, m.at));
  }

  async function aiFloatSend() {
    if (aiFloatBusy) return;
    const input = $('#ai-chat-text');
    const btn = $('#ai-chat-send');
    const ep = $('#ai-float-emoji-panel');
    const status = $('#ai-float-status');
    const text = (input.value || '').trim();
    if (!text) { input.focus(); return; }
    input.value = '';
    input.style.height = '';
    if (ep) ep.hidden = true;
    const now = Date.now();
    aiFloatHistory.push({ role: 'user', content: text, at: now });
    aiFloatPersist();
    aiFloatAppend('user', text, null, now);
    aiFloatBusy = true;
    if (btn) btn.disabled = true;
    const idleStatus = '在线 · 随时可以聊';
    if (status) { status.textContent = '对方正在输入…'; status.classList.add('busy'); }
    const pending = aiFloatAppend('assistant', '正在输入…', { pending: true });
    const payload = aiFloatHistory.slice(-8).map((m) => ({ role: m.role, content: m.content }));
    try {
      const r = await api.aiChat(payload);
      if (r && r.ok) {
        const full = String(r.reply || '');
        pending.classList.remove('pending');
        aiFloatHistory.push({ role: 'assistant', content: full, at: Date.now() });
        aiFloatPersist();
        try { petSay(full, 12000); } catch (e) {}
        if (document.body.contains(pending)) {
          // 打字机：像真人说话一样一个字一个字冒出来
          let shown = 0;
          const step = Math.max(1, Math.ceil(full.length / 60));
          pending.textContent = '';
          const tick = () => {
            if (!document.body.contains(pending)) return;
            shown = Math.min(full.length, shown + step);
            pending.textContent = full.slice(0, shown);
            aiFloatScroll();
            if (shown < full.length) setTimeout(tick, 16);
          };
          tick();
        }
      } else {
        pending.classList.remove('pending');
        pending.classList.add('err');
        pending.textContent = r && r.error === 'AI_REQUIRES_PRO'
          ? 'AI 陪伴是会员功能（会员页可开通）'
          : r && r.error === 'NO_AI_KEY'
          ? '还没配置 API Key（设置 → AI 陪伴里填）'
          : '回复失败：' + ((r && r.error) || '未知');
      }
    } catch (e) {
      pending.classList.remove('pending');
      pending.classList.add('err');
      pending.textContent = '网络错误：' + (e.message || e);
    }
    aiFloatBusy = false;
    if (btn) btn.disabled = false;
    if (status) { status.textContent = idleStatus; status.classList.remove('busy'); }
    // 等回复期间窗口被重新打开/重绘过：按历史重画一遍
    if (pending && !document.body.contains(pending)) aiFloatRenderHistory();
    else aiFloatScroll();
    const el = $('#ai-float');
    if (el && !el.hidden && !el.classList.contains('min')) input.focus();
  }

  /** 浮窗挪到 aiFloatPos，并限制在应用窗口内 */
  function aiFloatPlace() {
    const el = $('#ai-float');
    if (!el || !aiFloatPos) return;
    const w = el.offsetWidth || 440, h = el.offsetHeight || 590;
    const maxL = Math.max(0, window.innerWidth - w), maxT = Math.max(0, window.innerHeight - h);
    aiFloatPos.left = Math.min(Math.max(0, aiFloatPos.left), maxL);
    aiFloatPos.top = Math.min(Math.max(0, aiFloatPos.top), maxT);
    el.style.left = aiFloatPos.left + 'px';
    el.style.top = aiFloatPos.top + 'px';
  }

  function initAiFloat() {
    if (aiFloatReady) return;
    aiFloatReady = true;
    const el = $('#ai-float');
    const input = $('#ai-chat-text');

    /* 表情面板 */
    const ep = $('#ai-float-emoji-panel');
    ep.innerHTML = AI_EMOJIS.map((e) => '<button type="button">' + e + '</button>').join('');
    ep.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const s = input.selectionStart == null ? input.value.length : input.selectionStart;
      const e2 = input.selectionEnd == null ? s : input.selectionEnd;
      input.value = input.value.slice(0, s) + b.textContent + input.value.slice(e2);
      const pos = s + b.textContent.length;
      input.focus();
      input.setSelectionRange(pos, pos);
      input.dispatchEvent(new Event('input'));
    });
    $('#ai-float-emoji').onclick = () => { ep.hidden = !ep.hidden; if (!ep.hidden) input.focus(); };

    /* 输入框：回车发送，Shift+Enter 换行，自动长高 */
    input.addEventListener('input', () => {
      input.style.height = 'auto';
      input.style.height = Math.min(120, Math.max(64, input.scrollHeight)) + 'px';
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        aiFloatSend();
      }
    });
    $('#ai-chat-send').onclick = () => aiFloatSend();

    /* 最小化 / 关闭 / 清空 */
    $('#ai-float-min').onclick = () => {
      el.classList.toggle('min');
      const btn = $('#ai-float-min');
      btn.title = el.classList.contains('min') ? '还原' : '最小化';
      if (!el.classList.contains('min')) { aiFloatPlace(); const inp = $('#ai-chat-text'); if (inp) inp.focus(); }
    };
    $('#ai-float-close').onclick = () => {
      if (AI_POPUP_MODE) { try { window.close(); } catch (e) {} return; }
      el.hidden = true;
      ep.hidden = true;
    };
    $('#ai-float-clear').onclick = () => {
      if (!aiFloatHistory.length) return;
      aiFloatHistory = [];
      aiFloatPersist();
      aiFloatRenderHistory();
      aiFloatScroll();
      toast('聊天记录已清空');
    };

    /* 拖动标题栏移动浮窗 */
    const head = $('#ai-float-drag');
    head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      const r = el.getBoundingClientRect();
      const sx = e.clientX, sy = e.clientY, ol = r.left, ot = r.top;
      const move = (ev) => { aiFloatPos = { left: ol + ev.clientX - sx, top: ot + ev.clientY - sy }; aiFloatPlace(); };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });

    /* 拖动右下角调整大小 */
    const sz = $('#ai-float-size');
    sz.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const sx = e.clientX, sy = e.clientY, ow = r.width, oh = r.height;
      const move = (ev) => {
        const w = Math.min(Math.max(340, ow + ev.clientX - sx), Math.max(340, Math.min(720, window.innerWidth - 16)));
        const h = Math.min(Math.max(380, oh + ev.clientY - sy), Math.max(380, Math.min(860, window.innerHeight - 16)));
        el.style.width = w + 'px';
        el.style.height = h + 'px';
        aiFloatPlace();
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });

    window.addEventListener('resize', () => {
      if (!el.hidden && !el.classList.contains('min')) aiFloatPlace();
    });
  }

  /** 桌内/聊天窗口内浮窗显示（QQ 私聊风格） */
  function aiFloatOpenInPage() {
    initAiFloat();
    aiFloatLoadHistory();
    const el = $('#ai-float');
    const minBtn = $('#ai-float-min');
    if (el.hidden) {
      el.hidden = false;
      el.classList.remove('min');
      if (minBtn) minBtn.title = '最小化';
      if (!AI_POPUP_MODE) {
        if (!aiFloatPos) {
          const w = el.offsetWidth || 440, h = el.offsetHeight || 590;
          aiFloatPos = {
            left: Math.max(12, window.innerWidth - w - 48),
            top: Math.max(12, window.innerHeight - h - 140),
          };
        }
        aiFloatPlace();
      }
      aiFloatRenderHistory();
      const modelEl = $('#ai-float-model');
      if (modelEl) modelEl.textContent = (aiCfg && aiCfg.model) ? aiCfg.model : '';
      setTimeout(() => { const inp = $('#ai-chat-text'); if (inp) inp.focus(); }, 60);
    } else {
      // 已经开着：从最小化还原并聚焦输入框
      el.classList.remove('min');
      if (minBtn) minBtn.title = '最小化';
      if (!AI_POPUP_MODE) aiFloatPlace();
      const inp = $('#ai-chat-text');
      if (inp) inp.focus();
    }
  }

  /**
   * 打开 AI 陪伴聊天：
   *  - 桌面版：真正的独立置顶聊天窗口（Electron BrowserWindow），主窗口最小化也能弹出来
   *  - 轻量版/加固版（Edge 应用窗口）：新开独立浏览器小窗（window.open）；被拦截或已在聊天窗口内则用页内浮窗
   */
  function showAiChat() {
    if (!ensurePro('AI 陪伴（桌宠聊天）')) return;
    if (AI_POPUP_MODE) { aiFloatOpenInPage(); return; }
    if (window.whale && typeof window.whale.openAiChat === 'function') {
      try {
        window.whale.openAiChat().then((r) => { if (!r || !r.ok) aiFloatOpenInPage(); }).catch(() => aiFloatOpenInPage());
        return;
      } catch (e) {}
    }
    try {
      const w = window.open(
        location.pathname + '?ai=1',
        'whaleAiChat',
        'width=460,height=660,resizable=yes,scrollbars=no,menubar=no,toolbar=no,location=no,status=no'
      );
      if (w) { try { w.focus(); } catch (e) {} return; }
    } catch (e) {}
    aiFloatOpenInPage();
  }
  window.showAiChat = showAiChat;
  window.loadAiConfig = loadAiConfig;

  function showSettings() {
    loadQishui().catch(() => {});
    loadKugou().catch(() => {});
    const s = state.library.settings;
    showModal(`
      <div class="modal-head"><h3>设置</h3><button class="mini-btn" data-close>${icons.close}</button></div>
      <div class="modal-body">
        <div class="opt-row"><div><div class="opt-label">音质</div>
          <div class="opt-desc">提示：无损音质需要更好网络，播放更耗流量</div></div>
          ${seg('quality', QUALITY, s.quality)}</div>
        <div class="opt-row"><div><div class="opt-label">音源</div>
          <div class="opt-desc">曲库不同，找不到的歌换个源试试</div></div>
          ${seg('source', SOURCES, s.source)}</div>
        <div class="opt-row"><div><div class="opt-label">音乐增强</div>
          <div class="opt-desc">7.1.4 虚拟音道 · 12 声道空间化</div></div>
          ${seg('enhance', ENHANCE, s.enhance)}</div>
        <div class="opt-row"><div><div class="opt-label">夜间模式</div>
          <div class="opt-desc">深海的另一种颜色</div></div>
          ${seg('theme', [{ id: 'light', name: '日间' }, { id: 'dark', name: '夜间' }], s.theme)}</div>
        ${aiBlockHTML()}
        ${qishuiBlockHTML()}
        ${kugouBlockHTML()}
        ${sourcesBlockHTML()}
      </div>
      <div class="modal-foot"><button class="btn primary" data-close>完成</button></div>`);

    bindAiBlock();
    bindQishuiBlock();
    bindKugouBlock();

    bindSourceToggles();
    $$('#modal [data-seg]').forEach((box) => {
      box.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        const key = box.dataset.seg;
        const val = b.dataset.v;
        // 会员特权先校验，不通过就不改按钮状态
        if (key === 'quality' && val === 'lossless' && !ensurePro('无损音质')) {
          $$('button', box).forEach((x) => x.classList.toggle('on', x.dataset.v === player.quality));
          return;
        }
        if (key === 'enhance' && PRO_ENHANCE.has(val) && !ensurePro(ENHANCE_NAME(val))) {
          $$('button', box).forEach((x) => x.classList.toggle('on', x.dataset.v === player.enhance));
          return;
        }
        $$('button', box).forEach((x) => x.classList.toggle('on', x === b));
        if (key === 'quality') {
          player.quality = val;
          state.library.settings.quality = val;
          api.saveSettings({ quality: val }).catch(() => {});
          $('#btn-quality').textContent = QUALITY.find((q) => q.id === val).name;
        } else if (key === 'source') {
          player.setSource(val);
          state.library.settings.source = val;
          api.saveSettings({ source: val }).catch(() => {});
          $('#btn-source').textContent = SOURCES.find((q) => q.id === val).name;
        } else if (key === 'enhance') {
          applyEnhance(val);
        } else if (key === 'theme') {
          state.library.settings.theme = val;
          applyTheme(val);
          api.saveSettings({ theme: val }).catch(() => {});
        }
      };
    });
  }
  window.showSettings = showSettings;

  function showAbout() {
    const allScripts = (sourceInfo && sourceInfo.list) || [];
    const okScripts = allScripts.filter((s) => s.ok);
    const okNames = okScripts.map((s) => scriptDisplayName(s.name)).join(' / ');
    const aboutSources =
      '网易云 / 腾讯 / 酷狗 / 酷狗·极速 / 酷我 / 咪咕 / 千千 / 5sing / Audius / B站 / A站 / 番茄 / 汽水 / 洛雪音源脚本' +
      (allScripts.length ? '（内置 ' + allScripts.length + ' 个，已加载 ' + okScripts.length + ' 个）' + (okNames ? '：' + okNames : '') : '');
    showModal(
      `
      <div class="modal-head"><h3>关于</h3><button class="mini-btn" data-close>${icons.close}</button></div>
      <div class="modal-body about-body">
        <div class="about-hero">
          <img src="/assets/whale_avatar.jpg" class="zoomable" alt="鲸鱼音乐"/>
          <h2>鲸鱼音乐</h2>
          <p>桌面版 v2.1.0 · 移植自 Android 1.5</p>
        </div>
        <p class="about-text">愿你在鲸鱼的海里，找到喜欢的那首歌。<br/>
        它还很笨，但每次更新都在变好一点。</p>
        <div class="copy-row" data-copy="${esc(aboutSources)}">
          <span class="opt-label">音源</span>
          <span class="opt-desc copy-val">网易云 · 腾讯 · 酷狗 · 酷狗·极速 · 酷我 · 咪咕 · 千千<br/>5sing · Audius · B站 · A站 · 番茄 · 汽水<br/>洛雪音源脚本 ${allScripts.length} 个（已加载 ${okScripts.length} 个）${okNames ? '：' + esc(okNames) : ''}</span>
          <button class="mini-btn copy-btn" title="复制全部音源">复制</button>
        </div>
        <div class="qr-box">
          <span>开源示例 · 不提供收款码</span>
        </div>
      </div>
      <div class="modal-foot"><button class="btn primary" data-close>好的</button></div>`,
      'wide'
    );

    // 图片点一下放大
    $$('#modal .zoomable').forEach((img) => {
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        openViewer(img.getAttribute('src'), img.alt);
      });
    });

    // 联系方式可以点一下直接复制
    $$('#modal [data-copy]').forEach((row) => {
      row.addEventListener('click', async () => {
        const text = row.dataset.copy;
        try {
          await navigator.clipboard.writeText(text);
          toast('已复制：' + text);
        } catch {
          // 剪贴板不可用时选中文字，方便手动复制
          const r = document.createRange();
          r.selectNodeContents(row.querySelector('.copy-val') || row);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(r);
          toast('请按 Ctrl+C 复制');
        }
      });
    });
  }

  /* 各平台链接识别：只把能解析的交给后端，其余给出明确提示 */
  function detectPlatform(raw) {
    const t = String(raw || '');
    if (/music\.163\.com|163cn\.tv|y\.music\.163\.com/i.test(t)) return 'netease';
    if (/y\.qq\.com|qq\.com\/n\/ryqq|i\.y\.qq\.com|c6\.y\.qq\.com/i.test(t)) return 'qq';
    if (/kugou\.com|kglink\.kugou\.com/i.test(t)) return 'kugou';
    if (/kuwo\.cn/i.test(t)) return 'kuwo';
    if (/migu\.cn|music\.migu/i.test(t)) return 'migu';
    if (/bilibili\.com|b23\.tv/i.test(t)) return 'bilibili';
    if (/qishui\.com|music\.douyin\.com\/qishui/i.test(t)) return 'qishui';
    if (/fanqie/i.test(t)) return 'fanqie';
    if (/kugou\.com/i.test(t)) return 'kugou';
    if (/^\d{3,}$/.test(t.trim())) return 'netease'; // 纯数字按网易云歌单 id 处理
    return '';
  }

  const PLATFORM_NAME = {
    netease: '网易云',
    qq: 'QQ音乐',
    kugou: '酷狗',
    kuwo: '酷我',
    migu: '咪咕',
    bilibili: 'B站',
    fanqie: '番茄',
    qishui: '汽水',
  };

  /** 把一段文本解析成歌曲数组：支持「歌名 - 歌手」「01. 歌名 - 歌手」「歌名」 */
  function parseTextSongs(text) {
    const lines = String(text || '')
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
    const out = [];
    const seen = new Set();
    for (let line of lines) {
      line = line
        .replace(/^\d+[.、)．\s]+/, '')
        .replace(/[《》]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!line) continue;
      let name = line;
      let artist = '';
      // 常见分隔符： - / – / — / ｜ / | / 	 /  /
      // 先按「两侧有空格的横线」切；没有空格时也认（歌名≥2 字、歌手≤16 字），
      // 避免把「7-11便利店」这类歌名误切
      const m =
        line.match(/^(.+?)\s+[-–—|｜]\s+(.+)$/) ||
        (() => {
          const g = line.match(/^(.{2,}?)\s*[-–—]\s*(.{1,16})$/);
          return g ? g : null;
        })() ||
        line.match(/^(.+?)\s*\t\s*(.+)$/) ||
        line.match(/^(.+?)\s*\/\s*(.+)$/);
      if (m) {
        name = m[1].trim();
        artist = m[2].trim();
      } else {
        const p = line.match(/^(.+?)\s*[（(]([^）)]+)[）)]\s*$/);
        if (p && /歌手|演唱|原唱/.test(p[1]) === false) {
          // 形如「歌名（歌手）」也认
          name = p[1].trim();
          artist = p[2].replace(/原唱|演唱|歌手/g, '').trim();
        }
      }
      if (!name) continue;
      const key = (name + '|' + artist).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        id: 'txt_' + Math.abs(hashStr(key)).toString(36),
        name,
        artist,
        album: '',
        pic: '',
      });
    }
    return out;
  }

  window.parseTextSongs = parseTextSongs; // 方便自测/排查解析规则

  function hashStr(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) {
      h = (h << 5) - h + str.charCodeAt(i);
      h |= 0;
    }
    return h;
  }

  function showImport() {
    showModal(`
      <div class="modal-head"><h3>导入歌单</h3><button class="mini-btn" data-close>${icons.close}</button></div>
      <div class="modal-body">
        <div class="imp-tabs">
          <button class="imp-tab active" data-mode="link">链接导入</button>
          <button class="imp-tab" data-mode="text">文本导入</button>
          <button class="imp-tab" data-mode="backup">备份 / 恢复</button>
        </div>

        <div class="imp-pane" data-pane="link">
          <div class="opt-desc" style="line-height:2;margin-bottom:10px">
            支持<b>网易云</b> / <b>酷狗</b> / <b>QQ</b> / <b>酷我</b> 歌单链接（粘贴分享文案也行）。<br/>
            <b>番茄 / 汽水音乐</b>：直接粘分享链接，粘单曲链接会直接播放，<br/>
            粘歌单链接会把整张歌单建成你的歌单（曲目按歌名歌手从其它音源播放）。<br/>
            <span style="opacity:.7">咪咕的公开接口已关闭，请用「文本导入」。</span>
          </div>
          <div class="field"><label>歌单链接</label>
            <input class="input" id="imp-url" placeholder="https://music.163.com/playlist?id=3778678 或番茄分享链接"/>
          </div>
        </div>

        <div class="imp-pane" data-pane="backup" hidden>
          <div class="opt-desc" style="line-height:2;margin-bottom:12px">
            把<b>全部歌单</b>导出成一个文件备份，换电脑或重装时再导入回来。<br/>
            <span style="opacity:.7">文件名带日期，可以放网盘留档。</span>
          </div>
          <div class="backup-acts">
            <button class="btn primary" id="bk-export">导出全部歌单</button>
            <button class="btn" id="bk-export-all">连同收藏/最近播放一起导出</button>
          </div>
          <div class="imp-sep"></div>
          <div class="opt-desc" style="line-height:2;margin-bottom:10px">
            导入备份文件：同名歌单会<b>合并歌曲</b>（不重复），不同名的直接新建。
          </div>
          <div class="backup-acts">
            <button class="btn" id="bk-import">选择备份文件导入</button>
            <input type="file" id="bk-file" accept=".json,application/json" hidden />
          </div>
          <div class="act-tip" id="bk-tip"></div>
        </div>

        <div class="imp-pane" data-pane="text" hidden>
          <div class="opt-desc" style="line-height:2;margin-bottom:10px">
            一行一首，格式 <b>歌名 - 歌手</b>（只写歌名也行）。<br/>
            从任何平台复制过来的歌曲列表都可以，导入后按名字自动找音源。
          </div>
          <div class="field"><label>歌单名字（可留空）</label>
            <input class="input" id="imp-name" placeholder="例如：我的网易云歌单"/>
          </div>
          <div class="field"><label>歌曲列表</label>
            <textarea class="input imp-textarea" id="imp-text" placeholder="晴天 - 周杰伦&#10;起风了 - 买辣椒也用券&#10;海屿你"></textarea>
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn" id="imp-paste">粘贴</button>
        <button class="btn primary" id="imp-ok">导入</button>
      </div>`);

    let mode = 'link';
    const panes = document.querySelectorAll('.imp-pane');
    const tabs = document.querySelectorAll('.imp-tab');
    tabs.forEach((tab) => {
      tab.onclick = () => {
        mode = tab.dataset.mode;
        tabs.forEach((t) => t.classList.toggle('active', t === tab));
        panes.forEach((p) => (p.hidden = p.dataset.pane !== mode));
        const focusEl = mode === 'link' ? $('#imp-url') : mode === 'text' ? $('#imp-text') : null;
        if (focusEl) focusEl.focus();
        // 备份页不需要「粘贴/导入」，直接隐藏，避免误点
        const foot = document.querySelector('#modal .modal-foot');
        if (foot) foot.style.display = mode === 'backup' ? 'none' : '';
      };
    });
    $('#imp-url').focus();
    {
      const foot0 = document.querySelector('#modal .modal-foot');
      if (foot0) foot0.style.display = '';
    }

    /* ---------- 备份 / 恢复 ---------- */
    function downloadJSON(data, filename) {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(url);
        a.remove();
      }, 500);
    }

    function stamp() {
      const d = new Date();
      const p = (n) => String(n).padStart(2, '0');
      return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
    }

    async function doExport(scope) {
      const tip = $('#bk-tip');
      tip.className = 'act-tip';
      tip.textContent = '正在导出…';
      try {
        const r = await api.backupExport(scope);
        if (!r.ok) throw new Error('导出失败');
        const n = r.data.playlists.length;
        if (!n) {
          tip.className = 'act-tip act-err';
          tip.textContent = '还没有歌单可以导出';
          return;
        }
        downloadJSON(r.data, '鲸鱼音乐-歌单备份-' + stamp() + '.json');
        const songs = r.data.playlists.reduce((a, p) => a + p.songs.length, 0);
        tip.className = 'act-tip act-ok';
        tip.textContent = '已导出 ' + n + ' 个歌单、' + songs + ' 首歌' + (scope === 'all' ? '（含收藏与最近播放）' : '');
      } catch (e) {
        tip.className = 'act-tip act-err';
        tip.textContent = '导出失败：' + (e.message || '未知错误');
      }
    }

    $('#bk-export').onclick = () => doExport('playlists');
    $('#bk-export-all').onclick = () => doExport('all');

    $('#bk-import').onclick = () => $('#bk-file').click();
    $('#bk-file').onchange = async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const tip = $('#bk-tip');
      tip.className = 'act-tip';
      tip.textContent = '正在读取 ' + f.name + ' …';
      try {
        const text = await f.text();
        let data = null;
        try {
          data = JSON.parse(text);
        } catch {
          throw new Error('不是有效的 JSON 文件');
        }
        if (data && data.app !== 'whale-music-desktop' && !data.playlists) {
          throw new Error('这不是鲸鱼音乐导出的歌单文件');
        }
        tip.textContent = '正在导入…';
        const r = await api.backupImport(data, 'merge');
        if (!r.ok) throw new Error(r.error || '导入失败');
        tip.className = 'act-tip act-ok';
        tip.textContent =
          '导入完成：新建 ' + r.created + ' 个、合并 ' + r.merged + ' 个，共新增 ' + r.addedSongs + ' 首（当前共 ' + r.total + ' 个歌单）';
        // 刷新侧栏
        try {
          const lib = await api.library();
          state.library.playlists = lib.playlists || [];
          renderSidebar();
        } catch {}
      } catch (err) {
        tip.className = 'act-tip act-err';
        tip.textContent = '导入失败：' + (err.message || '未知错误');
      } finally {
        e.target.value = ''; // 允许再次选同一个文件
      }
    };

    $('#imp-paste').onclick = async () => {
      try {
        const t = await navigator.clipboard.readText();
        const target = mode === 'link' ? $('#imp-url') : $('#imp-text');
        target.value = t.trim();
        if (mode === 'link') {
          const pf = detectPlatform(t);
          if (pf && pf !== 'netease' && pf !== 'fanqie' && pf !== 'qishui') {
            toast(PLATFORM_NAME[pf] + ' 歌单需要登录才能读，请改用「文本导入」');
          }
        }
      } catch {
        toast('无法读取剪贴板，请手动粘贴');
      }
    };

    async function doTextImport() {
      const songs = parseTextSongs($('#imp-text').value);
      if (!songs.length) return toast('没解析到歌曲，检查一下格式：歌名 - 歌手');
      const d = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const defName = '文本导入 ' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
      const name = ($('#imp-name').value || '').trim() || defName;
      toast('导入中…');
      try {
        const pl = await api.createPlaylist(name);
        const r = await api.addToPlaylist(pl.id, songs);
        pl.songs = songs.slice(0, r.added ?? songs.length);
        state.library.playlists.unshift(pl);
        renderSidebar();
        closeModal();
        toast('已导入 ' + pl.songs.length + ' 首');
        navigate({ view: 'local', id: pl.id });
      } catch (e) {
        toast('导入失败：' + (e.message || '网络错误'));
      }
    }

    async function doLinkImport() {
      const raw = ($('#imp-url').value || '').trim();
      if (!raw) return toast('先粘贴歌单链接');
      const pf = detectPlatform(raw);
      if (!pf) return toast('没认出是哪个平台的链接');

      /* 各平台取歌单 ID 的方式不同 */
      let id = '';
      if (pf === 'netease') {
        const m = raw.match(/(?:id=|playlist\/)(\d{3,})/) || raw.match(/^(\d{3,})$/);
        id = m ? m[1] : '';
      } else if (pf === 'kugou') {
        const m = raw.match(/special\/single\/(\d+)/) || raw.match(/specialid=(\d+)/) || raw.match(/^(\d{4,})$/);
        id = m ? m[1] : '';
      } else if (pf === 'qq') {
        // https://y.qq.com/n/ryqq/playlist/8678598037  或  ?id=8678598037
        const m = raw.match(/playlist\/(\d{4,})/) || raw.match(/[?&]id=(\d{4,})/) || raw.match(/disstid=(\d{4,})/) ||
          raw.match(/^(\d{4,})$/);
        id = m ? m[1] : '';
      } else if (pf === 'kuwo') {
        // https://www.kuwo.cn/playlist_detail/3170369961
        const m = raw.match(/playlist_detail\/(\d+)/) || raw.match(/[?&]pid=(\d+)/) || raw.match(/playlist\/(\d+)/) ||
          raw.match(/^(\d{4,})$/);
        id = m ? m[1] : '';
      }
      // 番茄 / 汽水：没有公开接口，但分享页是服务端渲染的，能拿到歌名歌手
      if (pf === 'fanqie' || pf === 'qishui') {
        toast('解析' + (PLATFORM_NAME[pf] || '') + '分享页…');
        let r;
        try {
          r = await api.shareResolve(raw);
        } catch (e) {
          return toast('解析失败：' + (e.message || e));
        }
        if (!r.ok) {
          return toast(
            r.error === 'EMPTY_PLAYLIST' ? '这个分享页里没读到曲目'
            : r.error === 'NO_META' ? '没从分享页读到歌名'
            : '解析失败（' + (r.error || '未知') + '）'
          );
        }
        const songs = (r.songs || []).map((x) => ({
          // 前缀区分来源：汽水 qs_ / 番茄 fq_。有 track_id 就能直取官方音频。
          id: (pf === 'qishui' ? 'qs_' : 'fq_') + (x.trackId || Math.abs(hashStr((x.name || '') + '|' + (x.artist || ''))).toString(36)),
          name: x.name,
          artist: x.artist || '未知歌手',
          pic: '',
          duration: 0,
          source: pf,
        }));
        if (!songs.length) return toast('没解析到曲目');

        // 单曲：直接播
        if (r.kind === 'track' && songs.length === 1) {
          $('#imp-url').value = '';
          return playSongs(songs, 0);
        }

        // 歌单：建成一个本地歌单（与文本导入同样的流程）
        const pl = await api.createPlaylist(r.name || '番茄歌单');
        const added = await api.addToPlaylist(pl.id, songs);
        pl.songs = songs.slice(0, (added && added.added) ?? songs.length);
        state.library.playlists.unshift(pl);
        renderSidebar();
        closeModal();
        toast('已导入 ' + pl.songs.length + ' 首到「' + (r.name || '番茄歌单') + '」');
        return navigate({ view: 'local', id: pl.id });
      }
      if (!id) {
        // 咪咕的公开接口统一返回「路由请求不支持」，只能走文本导入
        if (!['netease', 'kugou', 'qq', 'kuwo'].includes(pf)) {
          return toast(PLATFORM_NAME[pf] + ' 歌单需要登录，请用「文本导入」粘歌单列表');
        }
        return toast('没解析到歌单 ID，检查一下链接');
      }

      toast('导入中…');
      try {
        let p;
        if (pf === 'netease') {
          p = await api.playlist(id);
        } else {
          // 酷狗 / QQ / 酷我 都走统一的远端导入接口
          const r = await api.remotePlaylist(pf, id);
          if (!r.ok) {
            throw new Error(
              r.error === 'NO_SONGS'
                ? '这个' + PLATFORM_NAME[pf] + '歌单没有公开曲目'
                : '读取失败（' + (r.error || '未知错误') + '）'
            );
          }
          p = r.playlist;
        }

        const pl = await api.createPlaylist(p.name);
        const r2 = await api.addToPlaylist(pl.id, p.songs);
        pl.songs = p.songs.slice(0, r2.added ?? p.songs.length);
        pl.cover = p.cover;
        state.library.playlists.unshift(pl);
        renderSidebar();
        closeModal();
        toast('已导入 ' + pl.songs.length + ' 首');
        navigate({ view: 'local', id: pl.id });
      } catch (e) {
        toast('导入失败：' + (e.message || '网络错误'));
      }
    }

    $('#imp-ok').onclick = () => {
      if (mode === 'link') return doLinkImport();
      if (mode === 'text') return doTextImport();
      return undefined;
    };
  }

  async function importToLocal(p, songs) {
    const pl = await api.createPlaylist(p.name);
    const r = await api.addToPlaylist(pl.id, songs);
    pl.songs = songs.slice(0, r.added ?? songs.length);
    pl.cover = p.cover;
    state.library.playlists.unshift(pl);
    renderSidebar();
    toast('已收藏这个歌单');
    navigate({ view: 'local', id: pl.id });
  }
  window.importToLocal = importToLocal;

  /* --------------------------------- 搜索 --------------------------------- */

  /* ---------------------------- 搜索历史下拉 ---------------------------- */

  function renderSearchHistory() {
    const box = $('#search-hist');
    if (!box) return;
    let list = [];
    try {
      list = JSON.parse(localStorage.getItem('whale.history') || '[]');
    } catch {}
    if (!Array.isArray(list)) list = [];
    state.searchHistory = list;
    if (!list.length) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    box.innerHTML =
      '<div class="sh-head"><span>最近搜索</span><button class="sh-clear" id="sh-clear">清空</button></div>' +
      list
        .map((kw) => '<button class="sh-item" data-kw="' + esc(kw) + '">' + icons.search + '<span>' + esc(kw) + '</span></button>')
        .join('');
    $('#sh-clear').onclick = (e) => {
      e.stopPropagation();
      state.searchHistory = [];
      try {
        localStorage.removeItem('whale.history');
      } catch {}
      box.hidden = true;
      toast('已清空搜索历史');
    };
  }

  function bindSearchHistory() {
    const inp = $('#search-input');
    const box = $('#search-hist');
    if (!inp || !box) return;

    const maybeShow = () => {
      if (!inp.value.trim()) renderSearchHistory();
    };
    inp.addEventListener('focus', maybeShow);
    // 已经聚焦时再点一下（focus 不会重复触发）
    inp.addEventListener('click', maybeShow);

    inp.addEventListener('input', () => {
      if (!inp.value.trim()) renderSearchHistory();
      else box.hidden = true;
    });

    // 用 mousedown 抢在 blur 之前，否则点不到
    box.addEventListener('mousedown', (e) => {
      const it = e.target.closest('.sh-item');
      if (it) {
        e.preventDefault();
        box.hidden = true;
        doSearch(it.dataset.kw);
        return;
      }
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.tb-search')) box.hidden = true;
    });

    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') box.hidden = true;
    });
  }

  function doSearch(kw) {
    kw = (kw || '').trim();
    if (!kw) return;
    state.searchHistory = [kw, ...state.searchHistory.filter((x) => x !== kw)].slice(0, 10);
    localStorage.setItem('whale.history', JSON.stringify(state.searchHistory));
    $('#search-input').value = kw;
    navigate({ view: 'search', kw });
  }
  window.doSearch = doSearch;

  /* ------------------------------ 倍速 / 变调 ------------------------------ */

  const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

  /** 更新播放条上的按钮文字 */
  function paintRateChip() {
    const btn = $('#btn-rate');
    if (!btn) return;
    const sp = player.speed || 1;
    const pt = player.pitch || 0;
    let txt = sp.toFixed(2).replace(/\.?0+$/, '') + '×';
    if (Math.abs(pt) > 0.01) txt += ' ' + (pt > 0 ? '+' : '') + pt + '♯';
    btn.textContent = txt;
    btn.classList.toggle('on', Math.abs(sp - 1) > 0.01 || Math.abs(pt) > 0.01);
  }

  /** 应用并记住设置 */
  function applyRate(speed, pitch) {
    if (typeof speed === 'number') player.setSpeed(speed);
    if (typeof pitch === 'number') player.setPitch(pitch);
    paintRateChip();
    api.saveSettings({ speed: player.speed, pitch: player.pitch }).catch(() => {});
  }

  window.applyRate = applyRate;

  function showRatePanel() {
    const sp = player.speed || 1;
    const pt = player.pitch || 0;
    const clean = (v) => String(v).replace(/\.?0+$/, '');

    const speedBtns = SPEEDS.map(
      (v) =>
        '<button class="rate-chip' + (Math.abs(v - sp) < 0.01 ? ' active' : '') + '" data-sp="' + v + '">' +
        clean(v) + '×</button>'
    ).join('');

    const pitchBtns = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6]
      .map(
        (v) =>
          '<button class="rate-chip' + (v === Math.round(pt) ? ' active' : '') + '" data-pt="' + v + '">' +
          (v > 0 ? '+' + v : v) + '</button>'
      )
      .join('');

    showModal(
      '<div class="modal-head"><h3>倍速 / 变调</h3><button class="mini-btn" data-close>' + icons.close + '</button></div>' +
        '<div class="modal-body">' +
        '<div class="rate-sec"><div class="rate-label">播放速度<span class="rate-val" id="rate-sp-val">' +
        clean(sp) + '×</span></div>' +
        '<div class="rate-row" id="rate-sp">' + speedBtns + '</div></div>' +
        '<div class="rate-sec"><div class="rate-label">变调（半音）<span class="rate-val" id="rate-pt-val">' +
        (pt > 0 ? '+' + pt : pt) + '</span></div>' +
        '<div class="rate-row" id="rate-pt">' + pitchBtns + '</div>' +
        '<div class="rate-tip">倍速只改速度、不改音高；变调只改音高、不改速度，两者可以叠加。<br/>' +
        '变调是实时移调，幅度越大越容易听出金属感，建议控制在 ±2 以内。</div></div>' +
        '</div>' +
        '<div class="modal-foot"><button class="btn primary" data-close>完成</button></div>'
    );

    $('#rate-sp').onclick = (e) => {
      const b = e.target.closest('[data-sp]');
      if (!b) return;
      applyRate(Number(b.dataset.sp), undefined);
      $$('#rate-sp .rate-chip').forEach((x) => x.classList.toggle('active', x === b));
      $('#rate-sp-val').textContent = clean(player.speed) + '×';
      toast('播放速度 ' + clean(player.speed) + '×');
    };

    $('#rate-pt').onclick = (e) => {
      const b = e.target.closest('[data-pt]');
      if (!b) return;
      const v = Number(b.dataset.pt);
      applyRate(undefined, v);
      $$('#rate-pt .rate-chip').forEach((x) => x.classList.toggle('active', x === b));
      $('#rate-pt-val').textContent = v > 0 ? '+' + v : v;
      toast(v === 0 ? '已恢复原调' : '变调 ' + (v > 0 ? '+' : '') + v + ' 半音');
    };
  }

  window.showRatePanel = showRatePanel;

  /* ------------------------- 音源 / 音效 直接选择 ------------------------- */

  const SOURCE_HINT = {
    auto: '按速度依次尝试，哪家先成功用哪家',
    vip: '并行问全部音源，取最完整的一条（推荐）',
    netease: '官方接口，最稳',
    tencent: '官方接口 + vkeys 备用',
    kugou: '网页版接口',
    kgt: '只取免费曲，最快；VIP 曲会自动交给其它音源',
    fanqie: '番茄分享链接；填了汽水凭证可直取官方音频',
    qishui: '汽水分享链接；填了凭证可直取官方音频',
    kuwo: '免费接口，VIP 曲常给完整版',
    migu: '移动端接口',
    qianqian: '原百度音乐',
    '5sing': '原创 / 翻唱',
    audius: '独立音乐人',
    acfun: 'HLS 流',
    bilibili: 'HLS 流，MV 也能放',
  };

  const ENHANCE_HINT = {
    off: '不加任何处理',
    standard: '轻度混响，日常听',
    burmester: '高解析 · 声场开阔 · 人声通透',
    manhattan: '暖厚低频 · 环绕现场 · 夜色氛围',
    cinema: '8 声道包围感',
    spatial: '12 声道 HRTF 虚拟定位',
    orbit: '声场绕着头部旋转',
    hollow: '长混响 + 中频挖空',
  };

  function optRowHTML({ id, name, hint, active, badge, locked }) {
    return (
      '<button class="pick-row' + (active ? ' active' : '') + '" data-opt="' + esc(id) + '">' +
      '<span class="pick-mark">' + (active ? '✓' : '') + '</span>' +
      '<span class="pick-text"><span class="pick-name">' + esc(name) +
      (locked ? '<span class="pick-badge">会员</span>' : '') +
      '</span><span class="pick-hint">' + esc(hint || '') + '</span></span>' +
      '</button>'
    );
  }

  /** 音源选择面板（每次打开都刷新脚本列表：后加载完的脚本也能马上选） */
  async function showSourcePanel() {
    await loadSources();
    const rows = SOURCES.map((x) =>
      optRowHTML({
        id: x.id,
        name: x.name,
        hint: SOURCE_HINT[x.id] || x.hint || (x.script ? '洛雪音源脚本' : ''),
        active: player.source === x.id,
        locked: PRO_SOURCE.has(x.id) && !licInfo().pro,
      })
    ).join('');

    showModal(
      '<div class="modal-head"><h3>选择音源</h3><button class="mini-btn" data-close>' + icons.close + '</button></div>' +
        '<div class="modal-body"><div class="pick-list" id="src-list">' + rows + '</div>' +
        '<div class="pick-note">找不到歌时可以换一家试试；「自动」会按顺序全部试一遍。</div></div>'
    );

    $('#src-list').onclick = (e) => {
      const b = e.target.closest('[data-opt]');
      if (!b) return;
      const id = b.dataset.opt;
      // 「VIP 优选」需要会员
      if (PRO_SOURCE.has(id) && !licInfo().pro) {
        toast('「VIP 优选」是会员功能');
        closeModal();
        showMembership('VIP 优选音源');
        return;
      }
      player.setSource(id);
      state.library.settings.source = id;
      $('#btn-source').textContent = SOURCES.find((x) => x.id === id)?.name || '自动';
      api.saveSettings({ source: id }).catch(() => {});
      $$('#src-list .pick-row').forEach((r) => {
        const on = r === b;
        r.classList.toggle('active', on);
        const mark = r.querySelector('.pick-mark');
        if (mark) mark.textContent = on ? '✓' : '';
      });
      toast('音源：' + ($('#btn-source').textContent || ''));
      closeModal();
      renderSidebar();
    };
  }
  window.showSourcePanel = showSourcePanel;

  /** 音效选择面板 */
  function showEnhancePanel() {
    const rows = ENHANCE.map((x) =>
      optRowHTML({
        id: x.id,
        name: x.name,
        hint: ENHANCE_HINT[x.id] || '',
        active: (player.enhance || 'off') === x.id,
        locked: PRO_ENHANCE.has(x.id),
      })
    ).join('');

    showModal(
      '<div class="modal-head"><h3>音效</h3><button class="mini-btn" data-close>' + icons.close + '</button></div>' +
        '<div class="modal-body"><div class="pick-list" id="enh-list">' + rows + '</div>' +
        '<div class="pick-note">带「会员」的档位需要开通会员；耳机下环绕效果最明显。</div></div>'
    );

    $('#enh-list').onclick = (e) => {
      const b = e.target.closest('[data-opt]');
      if (!b) return;
      const id = b.dataset.opt;
      if (!applyEnhance(id)) return;
      $$('#enh-list .pick-row').forEach((r) => {
        const on = r === b;
        r.classList.toggle('active', on);
        const mark = r.querySelector('.pick-mark');
        if (mark) mark.textContent = on ? '✓' : '';
      });
      toast(id === 'off' ? '音效已关闭' : '音效：' + ENHANCE_NAME(id));
      closeModal();
    };
  }
  window.showEnhancePanel = showEnhancePanel;

  /* --------------------- 桌宠下发的循环切换（音源/音质） --------------------- */

  /** 桌宠点「音源」：按列表循环，并同步界面与设置 */
  function cycleSource(dir) {
    const pro = licInfo().pro;
    // 非会员在循环里跳过 vip，免得切到用不了的音源
    const ids = SOURCES.filter((x) => pro || !PRO_SOURCE.has(x.id)).map((x) => x.id);
    if (!ids.length) return;
    const cur = ids.indexOf(player.source);
    const next = ids[(((cur < 0 ? 0 : cur) + (dir || 1)) % ids.length + ids.length) % ids.length];
    player.setSource(next);
    if (state.library) {
      state.library.settings = state.library.settings || {};
      state.library.settings.source = next;
    }
    const chip = $('#btn-source');
    if (chip) chip.textContent = (SOURCES.find((x) => x.id === next) || {}).name || next;
    api.saveSettings({ source: next }).catch(() => {});
    renderSidebar();
    toast('音源：' + (($('#btn-source') || {}).textContent || next));
  }

  /** 桌宠点「音质」：标准 → 高清 → 无损 循环（无损要会员） */
  function cycleQuality() {
    const order = ['standard', 'higher', 'lossless'];
    const cur = order.indexOf(player.quality);
    let next = order[((cur < 0 ? 0 : cur) + 1) % order.length];
    if (next === 'lossless' && !(state.license && state.license.pro)) {
      next = 'standard';
      toast('无损音质需要会员，已跳过');
    }
    player.quality = next;
    if (state.library) {
      state.library.settings = state.library.settings || {};
      state.library.settings.quality = next;
    }
    const chip = $('#btn-quality');
    if (chip) chip.textContent = (QUALITY.find((x) => x.id === next) || {}).name || next;
    api.saveSettings({ quality: next }).catch(() => {});
    toast('音质：' + ((QUALITY.find((x) => x.id === next) || {}).name || next));
  }

  /* -------------------------------- 桌宠 -------------------------------- */

  let petTimer = 0;
  let petBusy = false;
  /** AI 回复的播报窗口：这段时间内上报 AI 文案，不让状态刷新把它冲掉 */
  let aiSay = null; // { text, until }

  /** 把当前播放状态推给本地服务，桌宠再从服务里取 */
  function startPetReporter() {
    if (petTimer) return;
    petTimer = setInterval(async () => {
      if (petBusy) return;
      petBusy = true;
      try {
        const cur = player.current;
        const a = player.audio;
        const line = player.lyrics && player.lyrics[player.lyricIndex(a.currentTime || 0)];
        await fetch('/api/now', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(aiSay && Date.now() < aiSay.until ? {
            // AI 刚说完话：这个窗口内先显示它，别被歌曲状态顶掉
            title: '鲸鱼',
            artist: '',
            paused: true,
            lyric: aiSay.text,
          } : {
            title: cur ? cur.name : '',
            artist: cur ? cur.artist : '',
            paused: a.paused,
            lyric: line ? line.text : '',
            source: (SOURCES.find((x) => x.id === player.source) || {}).name || player.source || '',
            quality: (QUALITY.find((x) => x.id === player.quality) || {}).name || '',
            time: a.currentTime || 0,
            duration: a.duration || 0,
          }),
        });
        // 同时取桌宠下发的指令
        const r = await (await fetch('/api/now/command')).json();
        if (r && r.cmd) {
          if (r.cmd === 'toggle') player.toggle();
          else if (r.cmd === 'next') player.next(false);
          else if (r.cmd === 'prev') player.prev();
          else if (r.cmd === 'cycleSource') cycleSource(1);
          else if (r.cmd === 'cycleQuality') cycleQuality();
          else if (r.cmd === 'mute') player.toggleMute();
        else if (r.cmd === 'aiChat') showAiChat();
          else if (r.cmd === 'show') {
            try {
              window.focus();
            } catch {}
          }
        }
      } catch {
      } finally {
        petBusy = false;
      }
    }, 700);
  }

  /** 让桌宠泡泡显示一段 AI 回复（窗口期内不被播放状态覆盖） */
  function petSay(text, ms) {
    const t = String(text || '').trim();
    if (!t) return;
    aiSay = { text: t.slice(0, 280), until: Date.now() + (ms || 12000) };
    // 立即推一次，不用等下一个 700ms 周期
    fetch('/api/now', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '鲸鱼', artist: '', paused: true, lyric: aiSay.text }),
    }).catch(() => {});
  }
  window.petSay = petSay;

  /** 开 / 关桌宠 */
  async function togglePet() {
    const btn = $('#btn-pet');
    try {
      const st = await (await fetch('/api/pet/status')).json();
      if (st.running) {
        await fetch('/api/pet/stop', { method: 'POST' });
        btn && btn.classList.remove('on');
        toast('桌宠已关闭');
        return;
      }
      const r = await (await fetch('/api/pet/start', { method: 'POST' })).json();
      if (r.ok) {
        btn && btn.classList.add('on');
        toast('桌宠已出现，可以拖动它');
      } else {
        toast('桌宠启动失败：' + (r.error || '未知错误'));
      }
    } catch {
      toast('桌宠启动失败');
    }
  }
  window.togglePet = togglePet;

  /* ------------------------------ 定时关闭 ------------------------------ */

  const sleepTimer = {
    until: 0,
    timer: 0,
    endOfTrack: false,

    get active() {
      return this.until > 0 || this.endOfTrack;
    },

    start(minutes) {
      this.clear();
      this.until = Date.now() + minutes * 60e3;
      this.endOfTrack = false;
      try {
        localStorage.setItem('whale.sleep', JSON.stringify({ until: this.until }));
      } catch {}
      this.tick();
      this.timer = setInterval(() => this.tick(), 1000);
    },

    afterCurrent() {
      this.clear();
      this.endOfTrack = true;
      this.paint();
      toast('播完当前这首歌就停');
    },

    clear() {
      if (this.timer) clearInterval(this.timer);
      this.timer = 0;
      this.until = 0;
      this.endOfTrack = false;
      try {
        localStorage.removeItem('whale.sleep');
      } catch {}
      this.paint();
    },

    tick() {
      if (!this.until) return;
      const left = this.until - Date.now();
      if (left <= 0) {
        this.clear();
        if (player) player.pause();
        toast('定时关闭：时间到，已暂停播放');
        return;
      }
      this.paint(left);
    },

    paint(leftMs) {
      const b = $('#sleep-badge');
      const btn = $('#btn-sleep');
      if (!b || !btn) return;
      const on = this.active;
      btn.classList.toggle('on', on);
      if (!on) {
        b.hidden = true;
        btn.title = '定时关闭';
        return;
      }
      b.hidden = false;
      if (this.endOfTrack) {
        b.textContent = '曲';
        btn.title = '播完当前这首歌后暂停';
        return;
      }
      const left = leftMs != null ? leftMs : Math.max(0, this.until - Date.now());
      const m = Math.floor(left / 60e3);
      const s = Math.floor((left % 60e3) / 1000);
      b.textContent = m >= 1 ? m + '分' : s + '秒';
      btn.title = '定时关闭：还剩 ' + m + ' 分 ' + s + ' 秒（点击修改）';
    },

    restore() {
      try {
        const raw = localStorage.getItem('whale.sleep');
        if (!raw) return;
        const d = JSON.parse(raw);
        if (d && d.until > Date.now()) {
          this.until = d.until;
          this.timer = setInterval(() => this.tick(), 1000);
          this.tick();
        } else {
          localStorage.removeItem('whale.sleep');
        }
      } catch {}
    },
  };
  window.sleepTimer = sleepTimer;

  /** 点定时按钮弹出选项 */
  function openSleepMenu(anchorEl) {
    const r = anchorEl.getBoundingClientRect();
    const items = [
      { label: '15 分钟后暂停', onClick: () => { sleepTimer.start(15); toast('定时关闭：15 分钟后暂停'); } },
      { label: '30 分钟后暂停', onClick: () => { sleepTimer.start(30); toast('定时关闭：30 分钟后暂停'); } },
      { label: '60 分钟后暂停', onClick: () => { sleepTimer.start(60); toast('定时关闭：60 分钟后暂停'); } },
      { label: '播完当前这首歌', onClick: () => sleepTimer.afterCurrent() },
      { label: '自定义分钟数…', onClick: () => askSleepMinutes() },
    ];
    if (sleepTimer.active) {
      items.push({ label: '取消定时', danger: true, onClick: () => { sleepTimer.clear(); toast('已取消定时关闭'); } });
    }
    showCtx(r.left, r.top - items.length * 36 - 14, items);
  }

  /** 自定义分钟数 */
  function askSleepMinutes() {
    showModal(
      '<div class="modal-head"><h3>定时关闭</h3><button class="mini-btn" data-close>' + icons.close + '</button></div>' +
        '<div class="modal-body">' +
        '<div class="opt-desc" style="margin-bottom:10px">输入多少分钟后暂停播放（1~600）。</div>' +
        '<input class="input" id="sleep-min" type="number" min="1" max="600" value="45" />' +
        '</div>' +
        '<div class="modal-foot"><button class="btn" data-close>取消</button>' +
        '<button class="btn primary" id="sleep-ok">确定</button></div>'
    );
    $('#sleep-ok').onclick = () => {
      const v = Number($('#sleep-min').value);
      if (!(v > 0 && v <= 600)) {
        toast('请输入 1~600 之间的数字');
        return;
      }
      closeModal();
      sleepTimer.start(v);
      toast('定时关闭：' + v + ' 分钟后暂停');
    };
  }

  /* ------------------------------ 事件绑定 ------------------------------ */

  function bindEvents() {
    $('#nav-back').onclick = goBack;
    $('#nav-fwd').onclick = goFwd;
    $('#btn-theme').onclick = toggleTheme;
    $('#btn-settings').onclick = showSettings;
    $('#btn-about').onclick = showAbout;
    $('#btn-import').onclick = showImport;
    // 侧边栏「AI 陪伴」按钮：打开和鲸鱼的聊天面板（会员功能；免费用户会被引导到会员页）
    if ($('#btn-ai')) $('#btn-ai').onclick = () => showAiChat();
    // 侧边栏「音源」按钮：打开音源选择面板（窄窗口下播放条的音源 chip 也会保留，双入口）
    if ($('#btn-source-side')) $('#btn-source-side').onclick = () => showSourcePanel();
    $('#btn-new-playlist').onclick = newPlaylist;

    $('#search-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doSearch(e.target.value);
      if (e.key === 'Escape') e.target.blur();
    });

    $$('.nav-item').forEach((b) => {
      b.onclick = () => {
        const v = b.dataset.view;
        if (v === 'search') {
          navigate({ view: 'search' });
          setTimeout(() => $('#search-input').focus(), 60);
        } else navigate({ view: v });
      };
    });

    $('#side-playlists').addEventListener('click', (e) => {
      const li = e.target.closest('.side-pl');
      if (!li) return;
      navigate({ view: 'local', id: li.dataset.pid });
    });

    // 主区域事件委托
    /**
     * 长按歌曲行 0.6 秒进入「选段模式」：
     *   - 按住不动 → 松手复制整行（歌名 - 歌手）
     *   - 按住后拖动 → 按拖过的范围选中文字，松手复制选中片段
     * 用 caretRangeFromPoint 拿到按下/移动位置对应的文字位置，
     * 这样能像原生一样自由选段，而不是只会复制整行。
     */
    (() => {
      let timer = null;
      let startX = 0;
      let startY = 0;
      let armed = null;      // 已进入选段模式的行
      let selRow = null;
      let fullText = "";
      const main = $("#main");

      const clearTimer = () => { if (timer) { clearTimeout(timer); timer = null; } };
      const endMode = () => {
        if (selRow) selRow.classList.remove("selecting");
        selRow = null;
        document.body.classList.remove("lp-selecting");
      };

      /** 取坐标处的文字插入点 */
      const caretAt = (x, y) => {
        try {
          if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y);
          if (document.caretPositionFromPoint) {
            const p = document.caretPositionFromPoint(x, y);
            if (!p) return null;
            const r = document.createRange();
            r.setStart(p.offsetNode, p.offset);
            r.collapse(true);
            return r;
          }
        } catch {}
        return null;
      };

      main.addEventListener("pointerdown", (e) => {
        armed = null;
        const row = e.target.closest(".song-row");
        if (!row || e.target.closest(".s-act")) return;
        if (e.button !== 0) return;
        startX = e.clientX;
        startY = e.clientY;
        clearTimer();
        timer = setTimeout(() => {
          const list = Views.getList(row.dataset.list);
          const song = list[Number(row.dataset.index)];
          if (!song) return;
          fullText = (song.name || "") + (song.artist ? " - " + song.artist : "");
          armed = row;
          selRow = row;
          row.classList.add("selecting");
          document.body.classList.add("lp-selecting");
          // 把光标放到按下的位置，准备拖选
          const r = caretAt(startX, startY);
          const sel = window.getSelection();
          if (r && sel) {
            sel.removeAllRanges();
            sel.addRange(r);
          }
          toast("拖动可选中片段，松手复制");
        }, 600);
      });

      main.addEventListener("pointermove", (e) => {
        if (selRow) {
          // 选段模式：按移动位置扩展选区
          const r = caretAt(e.clientX, e.clientY);
          const sel = window.getSelection();
          if (r && sel && sel.rangeCount) {
            try {
              const base = sel.getRangeAt(0);
              sel.setBaseAndExtent(base.startContainer, base.startOffset, r.startContainer, r.startOffset);
            } catch {}
          }
          return;
        }
        if (!timer) return;
        if (Math.abs(e.clientX - startX) > 8 || Math.abs(e.clientY - startY) > 8) clearTimer();
      });

      main.addEventListener("pointerup", async () => {
        clearTimer();
        if (!selRow) return;
        const sel = window.getSelection();
        let picked = sel ? String(sel.toString()) : "";
        picked = picked.replace(/\s+/g, " ").trim();
        const row = selRow;
        endMode();
        if (!picked || picked.length < 1) picked = fullText; // 没拖动 → 复制整行
        const ok = await copyText(picked);
        toast(ok ? "已复制：" + (picked.length > 28 ? picked.slice(0, 28) + "…" : picked) : "复制失败");
        row.classList.add("copied");
        setTimeout(() => row.classList.remove("copied"), 700);
        setTimeout(() => { if (armed === row) armed = null; }, 1500);
      });

      main.addEventListener("pointercancel", () => { clearTimer(); endMode(); });

      // 选段模式下抑制这次点击（避免顺带播放）
      main.addEventListener(
        "click",
        (e) => {
          if (armed && e.target.closest(".song-row") === armed) {
            e.stopPropagation();
            e.preventDefault();
            armed = null;
          }
        },
        true
      );
    })();

    $('#main').addEventListener('click', async (e) => {
      const songRow = e.target.closest('.song-row');
      if (songRow) {
        const act = e.target.closest('.s-act');
        const list = Views.getList(songRow.dataset.list);
        const idx = Number(songRow.dataset.index);
        const song = list[idx];
        if (act) {
          e.stopPropagation();
          const kind = act.dataset.act;
          if (kind === 'like') return toggleFav(song);
          if (kind === 'add') return addToPlaylist(song);
          if (kind === 'comment') return showComments(song);
          if (kind === 'remove') {
            const plId = songRow.closest('[data-plid]')?.dataset.plid;
            if (!plId) return;
            await api.removeFromPlaylist(plId, song.id);
            const pl = state.library.playlists.find((x) => x.id === plId);
            if (pl) pl.songs = pl.songs.filter((x) => String(x.id) !== String(song.id));
            renderSidebar();
            Views.localPlaylist($('#main'), state, plId);
            return toast('已移出');
          }
          return;
        }
        // 点歌曲行为：如果是当前正在播的同一首，则暂停/继续；否则播放
        if (player.current && String(player.current.id) === String(song.id)) return player.toggle();
        return playSongs(list, idx);
      }

      const card = e.target.closest('.card');
      if (card) {
        const kind = card.dataset.kind;
        const id = card.dataset.pid;
        if (kind === 'playlist') navigate({ view: 'playlist', id });
        else if (kind === 'local') navigate({ view: 'local', id });
        else if (kind === 'genre') {
          const g = Views.GENRES[Number(String(id).replace('genre-', ''))];
          if (g) doSearch(g.kw);
        }
      }
    });

    // 右键菜单
    $('#main').addEventListener('contextmenu', (e) => {
      const row = e.target.closest('.song-row');
      if (!row) return;
      e.preventDefault();
      const list = Views.getList(row.dataset.list);
      const song = list[Number(row.dataset.index)];
      if (!song) return;
      const liked = state.library.favorites.some((x) => String(x.id) === String(song.id));
      const items = [
        { label: '播放', icon: icons.play, onClick: () => playSongs(list, Number(row.dataset.index)) },
        {
          label: liked ? '取消收藏' : '收藏',
          icon: liked ? icons.heartFill : icons.heart,
          onClick: () => toggleFav(song),
        },
        { label: '加入歌单', icon: icons.plus, onClick: () => addToPlaylist(song) },
        {
          label: licInfo().pro ? '下载这首歌' : '下载这首歌（会员）',
          icon: icons.download,
          onClick: () => downloadSongs([song]),
        },
        { label: '查看评论', icon: icons.comment, onClick: () => showComments(song) },
      ];
      const plId = row.closest('[data-plid]')?.dataset.plid;
      if (plId) {
        items.push({
          label: '从歌单移出',
          icon: icons.trash,
          danger: true,
          onClick: async () => {
            await api.removeFromPlaylist(plId, song.id);
            const pl = state.library.playlists.find((x) => x.id === plId);
            if (pl) pl.songs = pl.songs.filter((x) => String(x.id) !== String(song.id));
            renderSidebar();
            Views.localPlaylist($('#main'), state, plId);
            toast('已移出');
          },
        });
      }
      showCtx(e.clientX, e.clientY, items);
    });

    document.addEventListener('click', (e) => {
      if (e.target.closest('#member-open')) {
        showMembership();
      }
      if (!e.target.closest('#ctx-menu')) hideCtx();
    });
    window.addEventListener('blur', hideCtx);

    // 播放器控制
    $('#btn-play').onclick = () => player.toggle();
    $('#btn-prev').onclick = () => player.prev();
    $('#btn-next').onclick = () => player.next(false);
    $('#btn-mode').onclick = () => {
      const m = player.cycleMode();
      const info = Player.MODES.find((x) => x.id === m);
      toast(info.name);
      renderModeIcon();
    };
    $('#pl-like').onclick = () => toggleFav(player.current);
    $('#btn-lyric').onclick = toggleLyrics;
    $('#lyr-close').onclick = toggleLyrics;
    $('#lyr-play').onclick = () => player.toggle();
    $('#lyr-prev').onclick = () => player.prev();
    $('#lyr-next').onclick = () => player.next(false);
    $('#lyr-seek').addEventListener('pointerdown', (e) => {
      if (!player.duration) return;
      const r = e.currentTarget.getBoundingClientRect();
      player.seek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * player.duration);
    });
    $('#btn-queue').onclick = toggleQueue;
    $('#btn-rate').onclick = () => showRatePanel();

    $('#btn-pet').onclick = () => togglePet();
    startPetReporter();
    fetch('/api/pet/status')
      .then((r) => r.json())
      .then((st) => {
        const b = $('#btn-pet');
        if (b) b.classList.toggle('on', !!st.running);
      })
      .catch(() => {});

    $('#btn-sleep').onclick = (e) => {
      // 阻止冒泡：否则 document 上的「点空白关菜单」会立刻把它关掉
      e.stopPropagation();
      openSleepMenu(e.currentTarget);
    };
    sleepTimer.restore();

    // 恢复上次的音效：会员档位如果已过期，退回「标准」
    {
      const st1 = (state.library && state.library.settings) || {};
      const want = st1.enhance || 'off';
      if (want !== 'off') {
        if (PRO_ENHANCE.has(want) && !licInfo().pro) {
          applyEnhance('standard', { silent: true });
        } else {
          applyEnhance(want, { noSave: true });
        }
      }
    }

    // 恢复上次的倍速/变调（这里的设置来自 state.library.settings）
    {
      const st0 = (state.library && state.library.settings) || {};
      player.setSpeed(typeof st0.speed === 'number' ? st0.speed : 1);
      player.pitch = typeof st0.pitch === 'number' ? st0.pitch : 0;
      try {
        player.audio.playbackRate = player.speed;
      } catch {}
      paintRateChip();
      // worklet 是异步加载的，加载完再套用变调
      setTimeout(() => player.setPitch(player.pitch || 0), 800);
    }
    bindSearchHistory();
    $('#queue-close').onclick = toggleQueue;
    $('#queue-clear').onclick = () => {
      player.clear();
      toast('已清空播放列表');
    };
    $('#queue-list').addEventListener('click', (e) => {
      const del = e.target.closest('.q-del');
      if (del) {
        player.removeAt(Number(del.dataset.del));
        return;
      }
      const item = e.target.closest('.q-item');
      if (item) player.playAt(Number(item.dataset.i));
    });

    // 进度条
    const seek = $('#seek');
    let seeking = false;
    const seekTo = (clientX) => {
      const r = seek.getBoundingClientRect();
      const pct = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
      if (player.duration) player.seek(pct * player.duration);
    };
    seek.addEventListener('pointerdown', (e) => {
      if (!player.duration) return;
      seeking = true;
      seek.setPointerCapture(e.pointerId);
      seekTo(e.clientX);
    });
    seek.addEventListener('pointermove', (e) => seeking && seekTo(e.clientX));
    seek.addEventListener('pointerup', (e) => {
      seeking = false;
      try {
        seek.releasePointerCapture(e.pointerId);
      } catch {}
    });

    // 音量
    const volBar = $('#vol-bar');
    let volDrag = false;
    const setVol = (clientX) => {
      const r = volBar.getBoundingClientRect();
      const v = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
      const nv = player.setVolume(v);
      $('#vol-fill').style.width = nv * 100 + '%';
    };
    volBar.addEventListener('pointerdown', (e) => {
      volDrag = true;
      volBar.setPointerCapture(e.pointerId);
      setVol(e.clientX);
    });
    volBar.addEventListener('pointermove', (e) => volDrag && setVol(e.clientX));
    volBar.addEventListener('pointerup', () => (volDrag = false));
    $('#btn-vol').onclick = () => {
      const muted = player.toggleMute();
      $('#vol-fill').style.width = (muted ? 0 : player.volume * 100) + '%';
    };

    // 歌词行点击跳转
    $('#lyr-lines').addEventListener('click', (e) => {
      const line = e.target.closest('.lyr-line');
      if (!line) return;
      player.seek(Number(line.dataset.t));
    });

    // 窗口按钮
    if (window.whale) {
      $('#win-min').onclick = () => window.whale.minimize();
      $('#win-max').onclick = () => window.whale.maximize();
      $('#win-close').onclick = () => window.whale.close();
      $('#win-ctrls').style.display = 'flex';
    } else {
      $('#win-ctrls').style.display = 'none';
    }

    // 弹层关闭
    $('#modal-mask').onclick = closeModal;
    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) closeModal();
    });

    // 快捷键
    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        $('#search-input').focus();
        $('#search-input').select();
        return;
      }
      if (typing) return;
      if (e.code === 'Space') {
        e.preventDefault();
        player.toggle();
      } else if (e.key === 'ArrowRight' && e.ctrlKey) {
        player.next(false);
      } else if (e.key === 'ArrowLeft' && e.ctrlKey) {
        player.prev();
      } else if (e.key === 'Escape') {
        if (!$('#viewer').hidden) closeViewer();
        else if (!$('#modal-root').hidden) closeModal();
        else if (state.lyricOpen) toggleLyrics();
        else if (state.queueOpen) toggleQueue();
      }
    });
  }

  function renderModeIcon() {
    const mode = player.mode;
    const el = $('#btn-mode');
    const svgs = {
      order: '<path d="M4 7h11l-2.5-2.5M20 17H9l2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
      loop: '<path d="M4 10a5 5 0 015-5h6l-2-2m6 11a5 5 0 01-5 5H8l2 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
      single:
        '<path d="M4 10a5 5 0 015-5h6l-2-2m6 11a5 5 0 01-5 5H8l2 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.5 12.5l1.5-1v4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
      shuffle:
        '<path d="M4 7h4l8 10h4M4 17h4l8-10h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M17 4.5L20 7l-3 2.5M17 14.5l3 2.5-3 2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    };
    el.innerHTML = `<svg viewBox="0 0 24 24">${svgs[mode] || svgs.order}</svg>`;
    el.title = Player.MODES.find((m) => m.id === mode).name;
  }

  function toggleQueue() {
    state.queueOpen = !state.queueOpen;
    $('#queue-drawer').hidden = !state.queueOpen;
    if (state.queueOpen) renderQueue();
  }

  async function toggleLyrics() {
    state.lyricOpen = !state.lyricOpen;
    $('#lyrics-view').hidden = !state.lyricOpen;
    if (state.lyricOpen) {
      state.lyricIdx = -2;
      syncLyrics(player.audio.currentTime || 0);
    }
  }

  /* -------------------------------- 启动 -------------------------------- */

  async function boot() {
    state.searchHistory = JSON.parse(localStorage.getItem('whale.history') || '[]');
    state.library = await api.library();

    if (!window.whale) document.documentElement.classList.add('in-browser');
    try {
      state.license = await api.license();
    } catch {
      state.license = null;
    }

    const s = state.library.settings;
    applyTheme(s.theme || 'light');

    // 独立聊天窗口（?ai=1）：只渲染聊天浮窗，跳过音乐主界面的启动流程
    if (AI_POPUP_MODE) {
      document.title = '和鲸鱼聊天';
      document.documentElement.classList.add('ai-popup');
      try { await loadAiConfig(); } catch {}
      aiFloatOpenInPage();
      return;
    }

    $('#btn-quality').textContent = QUALITY.find((q) => q.id === s.quality)?.name || '标准';
    $('#btn-source').textContent = SOURCES.find((q) => q.id === s.source)?.name || '自动';

    const audio = $('#audio');
    player = new Player(audio, {
      onTrack: (song) => updatePlayBar(song),
      onTime: (cur, dur) => updateTime(cur, dur),
      onState: (p, l) => setPlayingUI(p, l),
      onEnhance: () => {
        if (typeof refreshEnhanceChip === 'function') refreshEnhanceChip();
      },
      onQueue: () => renderQueue(),
      onToast: toast,
      onLyricsUpdated: (lines, song) => onLyricsUpdated(lines, song),
      onVolume: (v) => {
        $('#vol-fill').style.width = v * 100 + '%';
      },
    });
    state.player = player;
    window.player = player; // 便于调试/自动化验证

    player.setMode('order');
    player.setSource(s.source || 'auto');
    player.quality = s.quality || 'standard';
    if (player.quality === 'lossless' && !(state.license && state.license.pro)) {
      player.quality = 'higher';
      state.library.settings.quality = 'higher';
      api.saveSettings({ quality: 'higher' }).catch(() => {});
      setTimeout(() => toast('无损音质需要会员，已切回高清'), 1600);
    }
    player.setVolume(typeof s.volume === 'number' ? s.volume : 0.8);
    $('#vol-fill').style.width = player.volume * 100 + '%';
    renderModeIcon();

    // 音效按钮点击切换
    $('#btn-enhance').onclick = () => showEnhancePanel();
    $('#btn-quality').onclick = () => {
      const nextQ = { standard: 'higher', higher: 'lossless', lossless: 'standard' }[player.quality || 'standard'];
      if (nextQ === 'lossless' && !ensurePro('无损音质')) return;
      player.quality = nextQ;
      state.library.settings.quality = player.quality;
      $('#btn-quality').textContent = QUALITY.find((q) => q.id === player.quality).name;
      api.saveSettings({ quality: player.quality }).catch(() => {});
      toast('音质：' + $('#btn-quality').textContent);
    };
    $('#btn-source').onclick = () => showSourcePanel();

    renderSidebar();
    bindEvents();
    bindViewer();
    bindDownload();
    if (player.restoreQueue()) renderQueue();
    await loadSources();
    await navigate({ view: 'discover' });
    await applyDebugParams();
    setTimeout(() => { backfillCoversOnce(); }, 6000);

    // 媒体键
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.setActionHandler('play', () => player.toggle());
        navigator.mediaSession.setActionHandler('pause', () => player.toggle());
        navigator.mediaSession.setActionHandler('previoustrack', () => player.prev());
        navigator.mediaSession.setActionHandler('nexttrack', () => player.next(false));
        navigator.mediaSession.setActionHandler('seekto', (d) => {
          if (d.seekTime != null) player.seek(d.seekTime);
        });
      } catch {}
    }

    // 退出前保存进度
    window.addEventListener('beforeunload', () => {
      const sec = player.audio.currentTime || 0;
      if (sec > 5) api.addStats({ seconds: sec }).catch(() => {});
    });

    // 收起启动页
    const splash = $('#splash');
    $('#app').hidden = false;
    if (new URLSearchParams(location.search).has('nosplash')) {
      splash.remove();
    } else {
      setTimeout(() => {
        splash.classList.add('hide');
        setTimeout(() => splash.remove(), 700);
      }, 520);
    }
  }

  /* 开发/截图辅助：通过 URL 参数直达某个界面（对普通使用无影响） */
  async function applyDebugParams() {
    const qp = new URLSearchParams(location.search);
    if (qp.has('theme')) applyTheme(qp.get('theme'));
    if (qp.has('tab')) state.mineTab = qp.get('tab');
    const route = qp.get('route');
    if (route === 'search') {
      if (qp.get('kw')) doSearch(qp.get('kw'));
      else navigate({ view: 'search' });
    } else if (route === 'mine') navigate({ view: 'mine' });
    else if (route === 'playlist') navigate({ view: 'playlist', id: qp.get('id') });
    else if (route === 'local') navigate({ view: 'local', id: qp.get('id') });

    if (qp.has('play')) {
      const pid = qp.get('id') || '3778678';
      try {
        const p = await api.playlist(pid);
        if (qp.get('idx')) player.setQueue(p.songs, Number(qp.get('idx')), true);
        else playSongs(p.songs, 0);
      } catch {}
    }
    const panel = qp.get('panel');
    if (panel === 'queue') toggleQueue();
    else if (panel === 'lyrics') toggleLyrics();
    else if (panel === 'settings') showSettings();
    else if (panel === 'about') showAbout();
    else if (panel === 'import') showImport();
    else if (panel === 'newpl') newPlaylist();
  }

  window.startDaily = async function () {    try {
      const { list } = await api.personalized(1);
      if (!list.length) return toast('暂时没有推荐');
      const p = await api.playlist(list[0].id);
      if (!p.songs.length) return toast('这个歌单还没有歌');
      playSongs(p.songs, 0);
      toast('每日推荐 · ' + p.name);
    } catch {
      toast('推荐加载失败，稍后再试');
    }
  };

  document.addEventListener('DOMContentLoaded', () => {
    boot().catch((e) => {
      console.error(e);
      const splash = $('#splash');
      if (splash) {
        splash.querySelector('.splash-tip').textContent = '启动失败：' + (e.message || e);
      }
    });
  });
})();






































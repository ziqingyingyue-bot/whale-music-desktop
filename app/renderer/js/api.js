/* 鲸鱼音乐 · 客户端接口层与通用工具 */
(function () {
  'use strict';

  const api = {
    async get(path, params) {
      const u = new URL(path, location.origin);
      if (params) for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v);
      const r = await fetch(u, { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    },
    async post(path, body) {
      const r = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    },
    img(url, size) {
      if (!url) return '';
      let u = url.replace(/^http:/, 'https:');
      // 用户自定义头像等外域图片直接交给浏览器加载，避免被本地图片代理的域名白名单挡住
      if (!/^https?:\/\//.test(u)) return '';
      if (!/music\.126\.net|music\.163\.com|qqmusic\.qq\.com|y\.qq\.com|kugou\.com|kgimg\.com/.test(u)) {
        return u;
      }
      if (size && /music\.126\.net/.test(u)) u += (u.includes('?') ? '&' : '?') + 'param=' + size + 'y' + size;
      return '/api/img?u=' + encodeURIComponent(u);
    },
    search: (kw) => api.get('/api/search', { kw }),
    playlist: (id) => api.get('/api/playlist', { id }),
    remotePlaylist: (from, id) => api.get('/api/playlist/remote', { from, id }),
  // 番茄 / 汽水分享链接解析（只取歌名歌手，再交给现有音源播放）
  shareResolve: (url) => api.get('/api/share/resolve', { url }),
  qishuiCreds: () => api.get('/api/qishui/creds'),
  qishuiSave: (c) => api.post('/api/qishui/creds', c),
  kugouCreds: () => api.get('/api/kugou/creds'),
  kugouSave: (c) => api.post('/api/kugou/creds', c),
  downloadHistory: () => api.get('/api/download/history'),
  prefetch: (songs, quality, source) => api.post('/api/resolve/prefetch', { songs, quality, source }),
  backfillCovers: (limit) => api.post('/api/library/covers/backfill', { limit }),
  downloadHistoryRemove: (keys) => api.post('/api/download/history/remove', { keys }),
  downloadHistoryClear: () => api.post('/api/download/history/clear', {}),
  lyricTrans: (id, lang) => api.get('/api/lyric/trans', { id, lang: lang || '', force: 1 }),
  // 桌宠状态上报（AI 回复也靠它显示在泡泡里）
  now: (state) => api.post('/api/now', state),
  aiConfig: () => api.get('/api/ai/config'),
  aiSaveConfig: (cfg) => api.post('/api/ai/config', cfg),
  aiChat: (messages, system) => api.post('/api/ai/chat', { messages, system }),
    backupExport: (scope) => api.get('/api/backup/export', { scope }),
    backupImport: (data, mode) => api.post('/api/backup/import', { data, mode }),
    toplist: () => api.get('/api/toplist'),
    personalized: (limit) => api.get('/api/personalized', { limit: limit || 12 }),
    lyric: (id) => api.get('/api/lyric', { id }),
    comments: (id, limit, offset) => api.get('/api/comments', { id, limit, offset }),
    resolve: (song, source, quality) =>
      api.get('/api/resolve', {
        id: song.id,
        name: song.name || '',
        artist: song.artist || '',
        source: source || 'auto',
        quality: quality || 'standard',
      }),
    sources: () => api.get('/api/sources'),
    download: (song, quality) => api.post('/api/download', { song, quality }),
    downloadBatch: (songs, quality) => api.post('/api/download/batch', { songs, quality }),
    downloadJob: (id) => api.get('/api/download/job', { id }),
    downloadDir: () => api.get('/api/download/dir'),
    revealDownloads: () => api.post('/api/download/reveal', {}),
    toggleSource: (name, enabled) => api.post('/api/sources/toggle', { name, enabled }),
    library: () => api.get('/api/library'),
    license: () => api.get('/api/license'),
    activate: (code) => api.post('/api/license/activate', { code }),
    makeInvite: () => api.post('/api/license/invite', {}),
    // 邀请人提交朋友发来的回执：客户端自己验签 + 对照本机邀请码 → 直接 +30 天
    submitReceipt: (text) => api.post('/api/license/receipt', { text: text || '' }),
    saveProfile: (p) => api.post('/api/library/profile', p),
    saveSettings: (s) => api.post('/api/library/settings', s),
    createPlaylist: (name) => api.post('/api/playlist/create', { name }),
    deletePlaylist: (id) => api.post('/api/playlist/delete', { id }),
    renamePlaylist: (id, name) => api.post('/api/playlist/rename', { id, name }),
    addToPlaylist: (id, songs) => api.post('/api/playlist/add', { id, songs }),
    removeFromPlaylist: (id, songId) => api.post('/api/playlist/remove', { id, songId }),
    toggleFavorite: (song) => api.post('/api/favorites/toggle', { song }),
    addRecent: (song) => api.post('/api/recent', { song }),
    clearRecent: () => api.post('/api/recent/clear', {}),
    addStats: (data) => api.post('/api/stats', data),
  };

  /* ------------------------------ 工具函数 ------------------------------ */

  function pad(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function fmtDur(ms) {
    if (!ms || ms < 0) return '00:00';
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
  }

  function fmtSec(sec) {
    return fmtDur(sec * 1000);
  }

  function fmtCount(n) {
    n = Number(n) || 0;
    if (n >= 1e8) return (n / 1e8).toFixed(1).replace(/\.0$/, '') + '亿';
    if (n >= 1e4) return (n / 1e4).toFixed(1).replace(/\.0$/, '') + '万';
    return String(n);
  }

  function timeAgo(ms) {
    if (!ms) return '';
    const d = Date.now() - Number(ms);
    const min = Math.floor(d / 60000);
    if (min < 1) return '刚刚';
    if (min < 60) return min + '分钟前';
    const h = Math.floor(min / 60);
    if (h < 24) return h + '小时前';
    const day = Math.floor(h / 24);
    if (day < 30) return day + '天前';
    const dt = new Date(Number(ms));
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  }

  const esc = (s) =>
    String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  function debounce(fn, wait) {
    let t;
    return function (...a) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, a), wait);
    };
  }

  /* --------------------------------- 图标 -------------------------------- */

  const icons = {
    play: '<svg viewBox="0 0 24 24"><path d="M8 5.5l11 6.5-11 6.5z" fill="currentColor"/></svg>',
    pause:
      '<svg viewBox="0 0 24 24"><path d="M8.5 5.5v13M15.5 5.5v13" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
    heart:
      '<svg viewBox="0 0 24 24"><path d="M12 20s-7.5-4.6-7.5-9.4A4.1 4.1 0 0112 7a4.1 4.1 0 017.5 3.6C19.5 15.4 12 20 12 20z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    heartFill:
      '<svg viewBox="0 0 24 24"><path d="M12 20s-7.5-4.6-7.5-9.4A4.1 4.1 0 0112 7a4.1 4.1 0 017.5 3.6C19.5 15.4 12 20 12 20z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    comment:
      '<svg viewBox="0 0 24 24"><path d="M4.5 5.5h15v10h-8l-4.5 3.5v-3.5h-2.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    trash:
      '<svg viewBox="0 0 24 24"><path d="M5 7h14M9.5 7V4.8h5V7M7 7l1 12h8l1-12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close:
      '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    headphone:
      '<svg viewBox="0 0 24 24"><path d="M4.5 15v-3a7.5 7.5 0 0115 0v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="3.2" y="14" width="4" height="6" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="16.8" y="14" width="4" height="6" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
    disc:
      '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="2.4" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
    download:
      '<svg viewBox="0 0 24 24"><path d="M12 4v10m0 0l-4-4m4 4l4-4M5 18.5h14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    cloud:
      '<svg viewBox="0 0 24 24"><path d="M7.5 17.5a3.5 3.5 0 01-.4-7 5 5 0 019.6-1.2A4 4 0 0117 17.5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    search:
      '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M16 16l4.5 4.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
    whale:
      '<svg viewBox="0 0 64 64"><path d="M12 34c0-8.6 7.4-15.5 16.5-15.5 7.2 0 12.4 3.6 14.8 8.7L56 20c2.6 5.6 2.6 13 0 18.6l-12.7-7.2c-2.4 5.1-7.6 8.7-14.8 8.7C19.4 40.1 12 41 12 34z" fill="currentColor"/><circle cx="21" cy="29" r="2.8" fill="#fff"/><circle cx="33" cy="14" r="2.1" fill="currentColor" opacity=".55"/><circle cx="40" cy="9" r="1.6" fill="currentColor" opacity=".35"/><circle cx="24" cy="31" r="2.6" fill="currentColor"/></svg>',
    sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  };

  window.api = api;
  window.util = { fmtDur, fmtSec, fmtCount, timeAgo, esc, debounce, icons };
})();







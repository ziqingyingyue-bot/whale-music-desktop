'use strict';
/**
 * 鲸鱼音乐 · 桌面版 —— 本地服务
 * 复刻 Android 端 com.whale.music 1.5 的功能：网易云元数据 + 多音源播放。
 * 只用 Node 内置模块，Electron 与纯 node 都能跑。
 */
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const vmMod = require('vm');

/**
 * 是否运行在 SEA（单文件可执行）里。
 * SEA 下没有源码目录，资源从内嵌资源表取，ROOT 指向 exe 所在目录。
 */
let SEA = null;
try {
  SEA = require('node:sea');
  if (SEA && typeof SEA.isSea === "function" && !SEA.isSea()) SEA = null;
} catch {
  SEA = null;
}
const IS_SEA = !!SEA;

/**
 * SEA 下没有源码目录，`require('./lxsource')` 会去磁盘找文件而失败。
 * 这里做一个极小的内嵌模块加载器：把资源表里的 .js 取出来，
 * 在包裹过的 CommonJS 环境里执行，并缓存结果。
 * 非 SEA 环境直接走原生 require。
 */
const _seaModules = new Map();
function seaRequire(rel) {
  const key = String(rel).replace(/^\.\//, '').replace(/\.js$/, '');
  if (_seaModules.has(key)) return _seaModules.get(key).exports;

  let buf = null;
  try {
    buf = SEA.getAsset(key + '.js');
  } catch {
    buf = null;
  }
  if (!buf) throw new Error('内嵌模块不存在: ' + key);

  const mod = { exports: {} };
  _seaModules.set(key, mod);
  const src = Buffer.from(buf).toString('utf8');
  const wrap = vmMod.runInThisContext(
    '(function (exports, require, module, __filename, __dirname) {' + src + '\n})',
    { filename: key + '.js' }
  );
  wrap(
    mod.exports,
    (id) => (String(id).startsWith('.') ? seaRequire(id) : require(id)),
    mod,
    key + '.js',
    IS_SEA ? path.dirname(process.execPath) : '.'
  );
  return mod.exports;
}

/** 统一的本地模块入口：SEA 走内嵌资源，普通构建走原生 require */
const localRequire = IS_SEA ? seaRequire : require;

const { SourceManager } = localRequire('./lxsource');
const license = localRequire('./license');
const dl = localRequire('./download');

const ROOT = IS_SEA ? path.dirname(process.execPath) : __dirname;
const RENDERER = path.join(ROOT, 'renderer');
const ASSETS = path.join(ROOT, 'assets');

/** 读内嵌资源；不在 SEA 里返回 null */
function seaAsset(rel) {
  if (!IS_SEA) return null;
  try {
    const buf = SEA.getAsset(rel);
    return buf ? Buffer.from(buf) : null;
  } catch {
    return null;
  }
}

/**
 * 读一个随程序分发的资源（渲染层文件、图片、桌宠脚本等）。
 * SEA：先查内嵌资源表；普通构建：读磁盘。
 */
function readResource(rel) {
  const embedded = seaAsset(rel);
  if (embedded) return embedded;
  return fs.readFileSync(path.join(ROOT, rel));
}
/**
 * 用户数据目录。
 *
 * 以前默认放 app\data —— 用户删掉程序文件夹，歌单/收藏/会员就全没了。
 * 现在默认放系统目录（%LOCALAPPDATA%\WhaleMusic\data），删程序不影响数据；
 * 旧的 app\data 首次启动会自动迁移过来。Electron 主进程仍可用 WHALE_DATA_DIR 覆盖。
 */
function defaultDataDir() {
  if (process.env.WHALE_DATA_DIR) return process.env.WHALE_DATA_DIR;
  const base = process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'WhaleMusic')
    : path.join(os.homedir(), '.whale-music');
  return path.join(base, 'data');
}

let _dataDir = null;
const dataDir = () => {
  if (_dataDir) return _dataDir;
  _dataDir = defaultDataDir();

  // 首次运行：把旧的 app\data 搬过来（不覆盖已有文件）
  const legacy = path.join(ROOT, 'data');
  try {
    if (path.resolve(legacy) !== path.resolve(_dataDir) && fs.existsSync(legacy)) {
      fs.mkdirSync(_dataDir, { recursive: true });
      for (const name of fs.readdirSync(legacy)) {
        const from = path.join(legacy, name);
        const to = path.join(_dataDir, name);
        if (fs.statSync(from).isDirectory()) continue;
        if (fs.existsSync(to)) continue;
        fs.copyFileSync(from, to);
      }
      console.log('[鲸鱼音乐] 已把旧数据迁移到 ' + _dataDir);
    }
  } catch (e) {
    console.warn('[鲸鱼音乐] 旧数据迁移失败：', e.message);
  }
  try {
    fs.mkdirSync(_dataDir, { recursive: true });
  } catch {}
  return _dataDir;
};
const dataFile = () => path.join(dataDir(), 'library.json');

/**
 * 读一个本地 JSON 文件，自动兼容 BOM。
 *
 * 用户用记事本 / PowerShell / Word 改过 library.json 后，文件头常带 UTF-8 BOM，
 * 而 JSON.parse 遇到 BOM 会直接抛错 —— 上层 catch 一吞，就变成「数据全没了」。
 * 这里统一剥掉再解析，避免用户手改一次就丢歌单。
 */
/** 读文本文件，按字节头识别并去掉 BOM / 兼容 UTF-16 */
function readTextFile(filePath) {
  const buf = fs.readFileSync(filePath);

  // UTF-8 BOM：EF BB BF
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.slice(3).toString('utf8');
  }
  // UTF-16 LE BOM：FF FE
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.slice(2).toString('utf16le');
  }
  // UTF-16 BE BOM：FE FF（Node 没有 utf16be，交换字节再按 LE 解）
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const body = buf.slice(2);
    const swapped = Buffer.alloc(body.length - (body.length % 2));
    for (let i = 0; i + 1 < body.length; i += 2) {
      swapped[i] = body[i + 1];
      swapped[i + 1] = body[i];
    }
    return swapped.toString('utf16le');
  }
  return buf.toString('utf8');
}

function readJsonFile(filePath) {
  return JSON.parse(readTextFile(filePath));
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const NE = 'https://music.163.com';
const NE_HEADERS = {
  'User-Agent': UA,
  Referer: NE + '/',
  Cookie: 'os=pc; appver=8.10.86; NMTID=00O',
  Accept: 'application/json, text/plain, */*',
};

// 音源脚本是第三方代码，任何漏网的异步错误都不能把服务带崩
process.on('unhandledRejection', (e) => {
  console.warn('[鲸鱼音乐] 未处理的异步错误：', (e && e.message) || e);
});

/* ---------------- 下载任务 ---------------- */
const downloadJobs = new Map();

function newJob(songs) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const job = {
    id,
    total: songs.length,
    done: 0,
    failed: 0,
    running: true,
    startedAt: Date.now(),
    dir: dl.downloadDir(),
    items: songs.map((s) => ({
      id: String(s.id),
      name: s.name,
      artist: s.artist || '',
      status: 'wait',
      file: '',
      size: 0,
      error: '',
    })),
  };
  downloadJobs.set(id, job);
  // 只保留最近 20 个任务
  if (downloadJobs.size > 20) downloadJobs.delete(downloadJobs.keys().next().value);
  return job;
}

/* ------------------------------------------------------- 下载记录 */

const DL_REC_FILE = () => path.join(dataDir(), 'download_records.json');
const DL_REC_MAX = 500;

function loadDownloadRecords() {
  try {
    const arr = JSON.parse(readTextFile(DL_REC_FILE()));
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveDownloadRecords(list) {
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.writeFileSync(DL_REC_FILE(), JSON.stringify(list.slice(0, DL_REC_MAX)), 'utf8');
  } catch {}
}

/** 记一条下载：按 key 去重，新的放最前 */
function addDownloadRecord(song, file, extra) {
  if (!file) return;
  try {
    const key = String((song && song.id) || file);
    const list = loadDownloadRecords().filter((x) => x && x.key !== key);
    list.unshift({
      key,
      title: String((song && song.name) || ''),
      artist: String((song && song.artist) || ''),
      coverUrl: String((song && song.pic) || ''),
      filePath: String(file),
      timeMs: Date.now(),
      source: (extra && extra.source) || '',
      size: (extra && extra.size) || 0,
    });
    saveDownloadRecords(list);
  } catch {}
}

async function runJob(job, songs, quality) {
  for (let i = 0; i < songs.length; i++) {
    const item = job.items[i];
    item.status = 'downloading';
    try {
      const r = await dl.downloadOne(songs[i], quality, (s, q) => resolveSong(s, 'auto', q));
      item.status = 'done';
      item.file = r.file;
      item.size = r.size;
      item.source = r.source;
      addDownloadRecord(songs[i], r.file, r);
      job.done += 1;
    } catch (e) {
      item.status = 'failed';
      item.error = String((e && e.message) || e);
      job.failed += 1;
    }
  }
  job.running = false;
  job.finishedAt = Date.now();
}

/* ---------------- 音源脚本（洛雪自定义源） ---------------- */
// SEA 单文件版没有 sources 目录，改为从内嵌资源表枚举；普通构建走磁盘
const seaSourceAssets = IS_SEA
  ? Object.assign(
      () => SEA.getAssetKeys().filter((k) => k.startsWith('sources/')),
      { get: (k) => SEA.getAsset(k) }
    )
  : null;
const sources = new SourceManager(path.join(ROOT, 'sources'), seaSourceAssets);
let sourcesReady = null;
function initSources() {
  if (!sourcesReady) {
    sourcesReady = sources
      .loadAll()
      .then(() => {
        const st = sources.status();
        const ok = st.filter((s) => s.inited).length;
        console.log('[鲸鱼音乐] 音源脚本：' + ok + '/' + st.length + ' 可用');
      })
      .catch(() => {});
  }
  return sourcesReady;
}

/** 把本地歌曲对象转成洛雪音源需要的 musicInfo（按网易云平台传） */
function toMusicInfo(song) {
  const sec = Math.round((song.duration || 0) / 1000);
  const mm = String(Math.floor(sec / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  return {
    songmid: String(song.id),
    id: String(song.id),
    name: song.name || '',
    singer: song.artist || '',
    albumName: song.album || '',
    albumId: '',
    interval: mm + ':' + ss,
    img: song.pic || '',
    source: 'wy',
    hash: '',
    strMediaMid: '',
    copyrightId: '',
  };
}

const QUALITY_TO_LX = { standard: '128k', higher: '320k', lossless: 'flac' };

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/* ------------------------------------------------------------------ utils */

function send(res, code, body, headers = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  res.writeHead(code, {
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(buf);
}

function sendJSON(res, obj, code = 200) {
  send(res, code, JSON.stringify(obj), {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  });
}

async function jget(url, headers = {}, timeout = 15000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, ...headers },
    signal: AbortSignal.timeout(timeout),
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('bad json from ' + url.slice(0, 80));
  }
}

async function jpost(url, body, headers = {}, timeout = 15000) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'User-Agent': UA, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('bad json from ' + url.slice(0, 60));
  }
}

const ne = (p) => jget(NE + p, NE_HEADERS);

/* ------------------------------------------------------------- normalizers */

function neSong(t) {
  if (!t) return null;
  const ar = t.ar || t.artists || [];
  const al = t.al || t.album || {};
  return {
    id: String(t.id),
    name: t.name || '未知歌曲',
    artist: ar.map((a) => a.name).filter(Boolean).join(' / ') || '未知歌手',
    album: al.name || '',
    pic: al.picUrl || t.picUrl || '',
    duration: t.dt || t.duration || 0,
    fee: t.fee ?? 0,
    source: 'netease',
  };
}

/* ------------------------------------------------------------------ cache */

const cache = new Map();
let lastSweep = 0;
function sweepCache(now) {
  if (now - lastSweep < 60e3) return;
  lastSweep = now;
  for (const [k, v] of cache) if (v.exp <= now) cache.delete(k);
}
function cached(key, ttl, fn) {
  const now = Date.now();
  sweepCache(now);
  const hit = cache.get(key);
  if (hit && hit.exp > now) return hit.p;
  const p = fn().catch((e) => {
    cache.delete(key);
    throw e;
  });
  cache.set(key, { p, exp: now + ttl });
  return p;
}

/* ------------------------------------------------------- audio url resolve */

/**
 * 网易云外链：免费曲目会 302 到 p*.music.126.net 的真实 mp3。
 * 版权/付费曲目会 302 到 /404，直接判为不可播。
 */
async function neteaseStreamUrl(id) {
  const url = `https://music.163.com/song/media/outer/url?id=${id}.mp3`;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Referer: NE + '/', Range: 'bytes=0-1023' },
      redirect: 'follow',
      signal: AbortSignal.timeout(12000),
    });
    const finalUrl = res.url || '';
    const ct = res.headers.get('content-type') || '';
    try {
      await res.body?.cancel();
    } catch {}
    if (!res.ok || finalUrl.includes('/404')) return null;
    if (!/audio|octet-stream|mpeg/i.test(ct) && !/\.(mp3|flac|m4a|aac)/i.test(finalUrl)) return null;
    return finalUrl;
  } catch {
    return null;
  }
}

/**
 * gdstudio 兜底：按网易云 id 换一条地址。
 * 实测免费曲能拿到真实音频（ID3），VIP/付费曲返回空，所以只在直连失败时用。
 */
async function neteaseGdFallback(id) {
  const sid = String(id || "");
  if (!/^\d+$/.test(sid)) return null;
  for (const br of ["320", "128"]) {
    try {
      const r = await fetch(
        "https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=" + encodeURIComponent(sid) + "&br=" + br,
        { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) }
      );
      const j = await r.json();
      if (j && j.url) return { url: j.url, quality: br === "320" ? "320k" : "128k" };
    } catch {}
  }
  return null;
}

/** 腾讯官方接口：musicu.fcg 搜索 → CgiGetVkey 取地址，不需要登录 */
async function qqOfficialResolve(name, artist) {
  const searchBody = {
    comm: { ct: '19', cv: '1859', uin: '0' },
    req: {
      method: 'DoSearchForQQMusicDesktop',
      module: 'music.search.SearchCgiService',
      param: { num_per_page: 10, page_num: 1, query: (name + ' ' + (artist || '')).trim(), search_type: 0 },
    },
  };
  const s = await jpost('https://u.y.qq.com/cgi-bin/musicu.fcg', searchBody, { Referer: 'https://y.qq.com/' }, 12000);
  const list =
    (s && s.req && s.req.data && s.req.data.body && s.req.data.body.song && s.req.data.body.song.list) || [];
  if (!list.length) return null;

  const want = String(name || '').toLowerCase().replace(/\s+/g, '');
  // 排序：歌手吻合最重要，其次同名、免费；付费曲的 vkey 常为空，所以多试几条
  const wantArtist = kNorm(artist);
  const rank = (x) => {
    const same = String(x.name || '').toLowerCase().replace(/\s+/g, '') === want ? 10 : 0;
    const free = x.pay && x.pay.pay_play ? 0 : 5;
    const sa = kNorm((x.singer || []).map((y) => y.name).join(''));
    // 歌手完全吻合 +30，包含关系 +18，完全不沾边 -25（翻唱通常在这里被压下去）
    let art = 0;
    if (wantArtist && sa) {
      if (sa === wantArtist) art = 30;
      else if (sa.includes(wantArtist) || wantArtist.includes(sa)) art = 18;
      else art = -25;
    }
    const bad = FS_BADWORDS.test(String(x.name || '')) ? -40 : 0;
    return art + same + free + bad;
  };
  const cands = list
    .slice()
    .filter((x) => x && x.mid && nameMatches(name, x.name))
    .sort((a, b) => rank(b) - rank(a))
    .filter((x) => rank(x) > -10) // 歌手对不上且名字也不完全一致的直接丢掉
    .slice(0, 3);

  for (const pick of cands) {
    try {
      const vkeyBody = {
        req_0: {
          module: 'vkey.GetVkeyServer',
          method: 'CgiGetVkey',
          param: { guid: '10000', songmid: [pick.mid], songtype: [0], uin: '0', loginflag: 1, platform: '20' },
        },
        comm: { uin: '0', format: 'json', ct: 24, cv: 0 },
      };
      const v = await jpost('https://u.y.qq.com/cgi-bin/musicu.fcg', vkeyBody, { Referer: 'https://y.qq.com/' }, 12000);
      const info = v && v.req_0 && v.req_0.data && v.req_0.data.midurlinfo && v.req_0.data.midurlinfo[0];
      const purl = info && info.purl;
      if (!purl) continue;
      const retArtist = kNorm((pick.singer || []).map((y) => y.name).join(''));
      if (wantArtist && retArtist && !retArtist.includes(wantArtist) && !wantArtist.includes(retArtist)) {
        continue; // 拿到的不是原唱，换下一条候选
      }
      const sip = (v.req_0.data.sip && v.req_0.data.sip[0]) || 'http://ws.stream.qqmusic.qq.com/';
      return {
        url: /^https?:/.test(purl) ? purl : sip + purl,
        source: 'tencent',
        quality: /M800/.test(purl) ? '320k' : /M500/.test(purl) ? '128k' : '',
        name: pick.name,
        artist: (pick.singer || []).map((y) => y.name).join('、'),
        cover:
          pick.album && pick.album.mid
            ? 'https://y.gtimg.cn/music/photo_new/T002R300x300M000' + pick.album.mid + '.jpg'
            : '',
        mid: pick.mid,
        api: 'qq-official',
      };
    } catch {}
  }
  return null;
}

/**
 * 腾讯备用通道：第三方聚合 api.vkeys.cn
 * 官方接口挂了、或卖家设了 WHALE_TENCENT=vkeys 时走这里。
 * 这个聚合站对部分 mid 会返回 503，所以多试几条候选。
 */
async function vkeysResolve(name, artist) {
  const dbg = process.env.WHALE_DEBUG === '1';
  const q = encodeURIComponent(`${name} ${artist || ''}`.trim());
  const s = await jget(`https://api.vkeys.cn/v2/music/tencent?word=${q}`, {}, 12000);
  const list = Array.isArray(s && s.data) ? s.data : [];
  if (dbg) console.log('[vkeys] search code=' + (s && s.code) + ' list=' + list.length);
  if (!list.length) return null;

  const want = String(name || '').toLowerCase().replace(/\s+/g, '');
  const wantArtist = kNorm(artist);
  // 歌手是否吻合：结果里的 singer 含目标歌手（或反之）
  const artistHit = (x) => {
    const sa = kNorm(x.singer || x.artist || '');
    if (!wantArtist || !sa) return 0;
    if (sa.includes(wantArtist) || wantArtist.includes(sa)) return 2;
    return 0;
  };
  const cands = list
    .slice()
    .filter((x) => x && x.mid && nameMatches(name, x.song))
    .map((x) => ({
      x,
      score:
        (String(x.song || '').toLowerCase().replace(/\s+/g, '') === want ? 4 : 0) +
        artistHit(x) +
        // 标题里带「伴奏/Cover/remix」等直接扣分
        (FS_BADWORDS.test(String(x.song || '')) ? -6 : 0),
    }))
    .filter((it) => it.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((it) => it.x)
    .slice(0, 3);

  for (const pick of cands) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const d = await jget(
          `https://api.vkeys.cn/v2/music/tencent?mid=${encodeURIComponent(pick.mid)}`,
          {},
          10000
        );
        const o = d && d.data;
        if (dbg) {
          console.log(
            '[vkeys] detail code=' + (d && d.code) + ' mid=' + pick.mid + ' hasUrl=' + !!(o && o.url) + ' try=' + attempt
          );
        }
        if (o && o.url) {
          // 二次保险：返回结果里的歌手与目标明显不符就跳过（常见于翻唱顶替）
          const retArtist = kNorm(o.singer || o.artist || pick.singer || '');
          if (wantArtist && retArtist && !retArtist.includes(wantArtist) && !wantArtist.includes(retArtist)) {
            if (dbg) console.log('[vkeys] skip artist mismatch: ' + (o.singer || o.artist) + ' != ' + artist);
            continue;
          }
          return {
            url: o.url,
            quality: o.quality || '',
            kbps: o.kbps || '',
            size: o.size || '',
            name: o.song || pick.song,
            artist: o.singer || pick.singer,
            cover: o.cover || '',
            pay: o.pay,
            source: 'tencent',
            api: 'vkeys',
          };
        }
      } catch (e) {
        if (dbg) console.log('[vkeys] detail ERR mid=' + pick.mid + ' ' + (e.message || e));
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  return null;
}

/**
 * 腾讯音源：官方接口优先，失败自动退到 vkeys。
 * 想强制用备用通道：启动前设 WHALE_TENCENT=vkeys
 */
async function tencentResolve(name, artist) {
  const forceBackup = String(process.env.WHALE_TENCENT || '').toLowerCase() === 'vkeys';
  const dbg = process.env.WHALE_DEBUG === '1';
  if (!forceBackup) {
    try {
      const official = await qqOfficialResolve(name, artist);
      if (dbg) console.log('[tencent] ' + name + ' official=' + (official ? official.api : 'null'));
      if (official) return official;
    } catch {}
  }
  let backup = null;
  let err = '';
  try {
    backup = await vkeysResolve(name, artist);
  } catch (e) {
    err = String(e.message || e);
  }
  if (dbg) console.log('[tencent] ' + name + ' forceBackup=' + forceBackup + ' backup=' + (backup ? backup.api : 'null ' + err));
  return backup || null;
}

/* ------------------------------------------------- B 站音频 */

let biliCookie = { v: '', exp: 0 };
async function biliCookieStr() {
  if (biliCookie.v && biliCookie.exp > Date.now()) return biliCookie.v;
  try {
    const r = await fetch('https://www.bilibili.com/', {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(12000),
    });
    const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
    const v = sc.map((x) => x.split(';')[0]).join('; ');
    biliCookie = { v, exp: Date.now() + 3600e3 };
    return v;
  } catch {
    return '';
  }
}

const BILI_H = (cookie) => ({
  'User-Agent': UA,
  Referer: 'https://www.bilibili.com/',
  Cookie: cookie || '',
});

/** B 站：搜视频（MV/翻唱/无损版）→ 取 cid → 取音频流 */
async function bilibiliResolve(name, artist) {
  const cookie = await biliCookieStr();
  const kw = encodeURIComponent(`${name} ${artist || ''}`.trim());
  const s = await jget(
    'https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=' + kw + '&page=1',
    BILI_H(cookie),
    12000
  );
  const list = (s && s.data && s.data.result) || [];
  if (!list.length) return null;

  const wantName = kNorm(name);
  const score = (v) => {
    const t = kNorm(String(v.title || '').replace(/<[^>]*>/g, ''));
    let n = 0;
    if (t.includes(wantName)) n += 10;
    if (artist && t.includes(kNorm(artist).slice(0, 2))) n += 5;
    if (/无损|官方|原版|高音质|hi-?res/i.test(v.title || '')) n += 2;
    if (/翻唱|cover|钢琴|伴奏|remix|dj/i.test(v.title || '')) n -= 1;
    return n;
  };
  const cands = list
    .filter((x) => nameMatches(name, String(x.title || '').replace(/<[^>]*>/g, '').replace(/^【[^】]*】/, '')))
    .sort((a, b) => score(b) - score(a) || (b.play || 0) - (a.play || 0));
  if (!cands.length) return null;
  const v = cands[0];
  if (!v || !v.bvid) return null;

  const view = await jget('https://api.bilibili.com/x/web-interface/view?bvid=' + v.bvid, BILI_H(cookie), 12000);
  const cid = view && view.data && view.data.cid;
  if (!cid) return null;

  const pu = await jget(
    'https://api.bilibili.com/x/player/playurl?bvid=' + v.bvid + '&cid=' + cid + '&fnval=16&fourk=1',
    BILI_H(cookie),
    12000
  );
  const dash = pu && pu.data && pu.data.dash;
  let url = '';
  let br = 0;
  if (dash && Array.isArray(dash.audio) && dash.audio.length) {
    // 挑码率最高的一条
    const best = dash.audio.slice().sort((a, b) => (b.bandwidth || 0) - (a.bandwidth || 0))[0];
    url = best.baseUrl || (best.backupUrl && best.backupUrl[0]) || '';
    br = best.bandwidth || 0;
  }
  if (!url && pu && pu.data && Array.isArray(pu.data.durl) && pu.data.durl.length) {
    url = pu.data.durl[0].url;
  }
  if (!url) return null;

  return {
    url,
    source: 'bilibili',
    quality: br > 300000 ? '高码率' : '',
    kbps: br ? Math.round(br / 1000) : '',
    name: kClean(v.title).replace(/^【[^】]*】/, '').trim(),
    artist: kClean(v.author || ''),
    cover: String(v.pic || '').replace(/^\/\//, 'https://'),
    bvid: v.bvid,
  };
}
/* ------------------------------------------------- 5sing（原创/翻唱） */

/**
 * 5sing 的接口需要签名，签名算法（整理自 inf_sign + 页面实测）：
 *   signature = md5(SECRET + 按 key 排序的 "k=v" 直接相连 + SECRET)
 * SECRET 是页面内置常量；参数里带 clienttime 做时效，mid/uuid 随便给一个 32 位 hex 即可。
 */
const FS_SECRET = process.env.WHALE_5SING_SECRET || '';

function fiveSingSign(params) {
  if (!FS_SECRET) return '';
  const kv = Object.keys(params)
    .sort()
    .map((k) => k + '=' + params[k])
    .join('');
  return crypto.createHash('md5').update(FS_SECRET + kv + FS_SECRET, 'utf8').digest('hex');
}

async function fiveSingResolve(name, artist) {
  if (!FS_SECRET) return null;
  const q = encodeURIComponent(`${name} ${artist || ''}`.trim());
  const s = await jget(
    'http://search.5sing.kugou.com/home/json?keyword=' + q + '&sort=1&page=1&filter=0&type=0',
    { Referer: 'http://5sing.kugou.com/' },
    12000
  );
  const list = (s && s.list) || [];
  if (!list.length) return null;

  const same = list.filter((x) => {
    const title = String(x.songName || '').replace(/<[^>]*>/g, '');
    if (!nameMatches(name, title)) return false;
    // 5sing 搜索结果里混着大量伴奏/伴奏调式版本，必须排掉，否则会顶掉原唱
    if (x.typeEname === 'bz' || x.typeName === '伴奏') return false;
    if (FS_BADWORDS.test(title)) return false;
    return true;
  });
  if (!same.length) return null;
  // 有 originSinger 且与原唱吻合的优先
  const artistHit = (x) => (String(x.originSinger || '').includes(String(artist || '')) ? 1 : 0);
  same.sort((a, b) => artistHit(b) - artistHit(a));
  const pick = same[0];
  if (!pick.songId) return null;

  const mid = crypto.randomBytes(16).toString('hex');
  const params = {
    appid: '2918',
    clientver: '1000',
    mid,
    uuid: mid,
    dfid: '-',
    songid: String(pick.songId),
    songtype: pick.typeEname || 'fc',
    version: '6.6.72',
    clienttime: String(Date.now()),
  };
  const signature = fiveSingSign(params);
  const qs = Object.keys(params).map((k) => k + '=' + encodeURIComponent(params[k])).join('&');
  const url = 'https://5sservice.kugou.com/song/getsongurl?' + qs + '&signature=' + signature;

  const d = await jget(url, { Referer: 'http://5sing.kugou.com/' }, 12000);
  if (!d || d.code !== 0) return null;
  const data = d.data || {};

  // 依次挑最高音质
  for (const [key, qlab] of [
    ['squrl', 'SQ'],
    ['hqurl', 'HQ'],
    ['lqurl', 'LQ'],
  ]) {
    const u = data[key];
    if (typeof u === 'string' && /^https?:\/\//.test(u)) {
      return {
        url: u,
        source: '5sing',
        quality: qlab + (data[key.replace('url', 'ext')] ? '/' + data[key.replace('url', 'ext')] : ''),
        name: kClean(String(pick.songName || '').replace(/<[^>]*>/g, '')),
        artist: String(pick.singer || ''),
        size: data[key.replace('url', 'size')] || '',
        songId: pick.songId,
        type: pick.typeName || '',
      };
    }
  }
  return null;
}

/* ------------------------------------------------- A 站（HLS） */

/** A 站：搜索 → 视频页内嵌 window.pageInfo → ksPlayJson 里的 m3u8 */
async function acfunResolve(name, artist) {
  const q = encodeURIComponent(`${name} ${artist || ''}`.trim());
  const s = await jget(
    'https://www.acfun.cn/rest/pc-direct/search/video?keyword=' + q + '&pCursor=1&type=0&pageSize=10',
    { Referer: 'https://www.acfun.cn/' },
    12000
  );
  const list = (s && s.videoList) || [];
  if (!list.length) return null;

  const cands = list
    .filter((v) => nameMatches(name, String(v.title || v.emTitle || '').replace(/<[^>]*>/g, '')))
    .slice(0, 3);
  if (!cands.length) return null;

  for (const v of cands) {
    const acId = v.acId || v.id;
    if (!acId) continue;
    try {
      const r = await fetch('https://www.acfun.cn/v/ac' + acId, {
        headers: { 'User-Agent': UA, Referer: 'https://www.acfun.cn/' },
        signal: AbortSignal.timeout(15000),
      });
      const html = await r.text();
      const marker = 'window.pageInfo = window.videoInfo = ';
      const at = html.indexOf(marker);
      if (at < 0) continue;
      const from = at + marker.length;
      let depth = 0;
      let end = -1;
      for (let i = from; i < html.length; i++) {
        const ch = html[i];
        if (ch === '{') depth += 1;
        else if (ch === '}') {
          depth -= 1;
          if (depth === 0) {
            end = i + 1;
            break;
          }
        }
      }
      if (end < 0) continue;
      const info = JSON.parse(html.slice(from, end));
      const ks = info && info.currentVideoInfo && info.currentVideoInfo.ksPlayJson;
      if (!ks) continue;
      const parsed = typeof ks === 'string' ? JSON.parse(ks) : ks;
      const sets = (parsed && parsed.adaptationSet) || [];
      let m3u8 = '';
      for (const set of sets) {
        const reps = set.representation || [];
        for (const rep of reps) {
          const u = rep.url || (rep.backupUrl && rep.backupUrl[0]);
          if (u && /\.m3u8/.test(u)) {
            m3u8 = u;
            break;
          }
        }
        if (m3u8) break;
      }
      if (!m3u8) continue;

      return {
        url: m3u8,
        source: 'acfun',
        hls: true,
        quality: 'HLS',
        name: kClean(info.title || v.title || name),
        artist: (info.user && info.user.name) || '',
        cover: info.coverUrl || '',
        acId,
        duration: Math.round((info.durationMillis || 0) / 1000),
      };
    } catch {}
  }
  return null;
}

/* ---- HLS 代理：把 m3u8 里的分片地址改写成也走本地，避免跨域 ---- */
function hlsWrap(absUrl) {
  return '/api/hls?u=' + encodeURIComponent(absUrl);
}

function rewriteM3u8(text, baseUrl) {
  return text
    .split('\n')
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith('#')) {
        // 处理 #EXT-X-KEY / #EXT-X-MAP 里的 URI
        return line.replace(/URI="([^"]+)"/g, (m, u) => {
          try {
            return 'URI="' + hlsWrap(new URL(u, baseUrl).href) + '"';
          } catch {
            return m;
          }
        });
      }
      try {
        return hlsWrap(new URL(t, baseUrl).href);
      } catch {
        return line;
      }
    })
    .join('\n');
}

/* ------------------------------------------------- Audius（独立音乐） */

/**
 * Audius：去中心化音乐平台，API 开放无需 key。
 * /v1/tracks/{id}/stream 会 302 到内容节点，返回整曲 mp3。
 * 部分曲目被作者下架（404），探针不过就当作不可播，让解析链继续。
 */
async function audiusResolve(name, artist) {
  const q = encodeURIComponent(`${name} ${artist || ''}`.trim());
  const s = await jget(
    'https://api.audius.co/v1/tracks/search?query=' + q + '&app_name=WHALE&limit=10',
    {},
    12000
  );
  const list = (s && s.data) || [];
  if (!list.length) return null;

  const want = kNorm(name);
  const wantArtist = kNorm(artist);
  const score = (t) => {
    const title = kNorm(t.title);
    let n = 0;
    if (title === want) n += 10;
    else if (title.includes(want)) n += 6;
    const u = kNorm(t.user && t.user.name);
    if (wantArtist && u && (u.includes(wantArtist.slice(0, 2)) || wantArtist.includes(u.slice(0, 2)))) n += 5;
    if (t.is_streamable === false) n -= 20;
    return n;
  };
  const cands = list
    .slice()
    .filter((t) => t && t.id && t.is_streamable !== false && nameMatches(name, t.title))
    .sort((a, b) => score(b) - score(a) || (b.play_count || 0) - (a.play_count || 0))
    .slice(0, 3);
  if (!cands.length) return null;

  for (const t of cands) {
    const stream = 'https://api.audius.co/v1/tracks/' + t.id + '/stream?app_name=WHALE';
    try {
      const probe = await fetch(stream, {
        headers: { 'User-Agent': UA, Range: 'bytes=0-1023' },
        signal: AbortSignal.timeout(12000),
      });
      const ct = probe.headers.get('content-type') || '';
      if (!/audio|octet-stream/i.test(ct)) {
        try {
          await probe.arrayBuffer();
        } catch {}
        continue;
      }
      try {
        await probe.body?.cancel();
      } catch {}
      const art = t.artwork || {};
      return {
        url: stream,
        source: 'audius',
        quality: '',
        name: t.title || name,
        artist: (t.user && t.user.name) || '',
        cover: art['480x480'] || art['150x150'] || '',
        duration: t.duration || 0,
        id: t.id,
      };
    } catch {}
  }
  return null;
}

/* ------------------------------------------------- 咪咕音乐 */

/**
 * 咪咕：搜索走 pd.musicapp.migu.cn（不经 WAF），播放地址走 listenSong.do。
 * resourceType=2 + 正确的 contentId 会直接返回 MP3 字节流；
 * VIP 曲（vipType=1）返回 {"code":"200002","info":"PE参数格式错误"}，按不可播处理。
 */
async function miguResolve(name, artist) {
  const MUA =
    'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
  const q = encodeURIComponent(`${name} ${artist || ''}`.trim());
  const switchJson = encodeURIComponent('{"song":1,"album":0,"singer":0,"tag":0}');
  const s = await jget(
    'https://pd.musicapp.migu.cn/MIGUM2.0/v1.0/content/search_all.do?text=' +
      q +
      '&pageNo=1&pageSize=10&searchSwitch=' +
      switchJson,
    { 'User-Agent': MUA, Referer: 'https://music.migu.cn/' },
    12000
  );
  const list = (s && s.songResultData && s.songResultData.result) || [];
  if (!list.length) return null;

  const want = kNorm(name);
  const wantArtist = kNorm(artist);
  const singer = (x) => kNorm((x.singers || []).map((y) => y.name).join(''));
  const same = list.filter((x) => nameMatches(name, x.name));
  const pick =
    same.find((x) => kNorm(x.name) === want && wantArtist && singer(x).includes(wantArtist.slice(0, 2))) ||
    same.find((x) => kNorm(x.name) === want) ||
    same[0];
  if (!pick || !pick.contentId) return null;
  if (pick.vipType === 1 || pick.vipType === '1') return null; // VIP 曲直接跳过

  const url =
    'https://app.c.nf.migu.cn/MIGUM2.0/v1.0/content/sub/listenSong.do?resourceType=2&toneFlag=HQ' +
    '&netType=00&ua=Android_migu&version=5.0.1&channel=0&userId=15548614588710179085069' +
    '&contentId=' + encodeURIComponent(pick.contentId) +
    '&copyrightId=' + encodeURIComponent(pick.copyrightId || '');

  // 试探一下：只有真的返回音频才交给播放器，否则让解析链继续往下走
  try {
    const probe = await fetch(url, {
      headers: { 'User-Agent': MUA, Referer: 'https://music.migu.cn/', Range: 'bytes=0-1023' },
      signal: AbortSignal.timeout(12000),
    });
    const ct = probe.headers.get('content-type') || '';
    if (!/audio|octet-stream/i.test(ct)) {
      try {
        await probe.arrayBuffer();
      } catch {}
      return null;
    }
    try {
      await probe.body?.cancel();
    } catch {}
  } catch {
    return null;
  }

  const img = (pick.imgItems && pick.imgItems[0] && (pick.imgItems[0].img || pick.imgItems[0].imgUrl)) || '';
  return {
    url,
    source: 'migu',
    quality: 'HQ',
    name: kClean(pick.name),
    artist: (pick.singers || []).map((y) => y.name).join('、'),
    cover: img,
    contentId: pick.contentId,
  };
}

/**
 * 酷狗歌单：歌单页 HTML 里内嵌了曲目 JSON（HTML 转义过），直接解析。
 *
 * 定位数组不能简单用 `lastIndexOf('[')`——曲目对象前面还有 qualitymap 之类的
 * 嵌套对象/数组，会定位到内层去。正确做法是从 `"songname"` 往前做括号配对，
 * 第一个「未闭合的 [」才是包含所有曲目的那个数组。
 *
 * 另外曲目哈希字段是大写 `HASH`（兼容老写法 Hash/hash）。
 */
async function kugouPlaylist(id) {
  const r = await fetch('https://www.kugou.com/yy/special/single/' + encodeURIComponent(id) + '.html', {
    headers: { 'User-Agent': UA, Referer: 'https://www.kugou.com/' },
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) return null;

  const un = (await r.text())
    .replace(/&#34;/g, '"')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'");

  const at = un.indexOf('"songname"');
  if (at < 0) return null;

  // 往前找：包含 songname 的最内层「未闭合」数组
  let depth = 0;
  let start = -1;
  for (let i = at; i >= 0; i--) {
    const ch = un[i];
    if (ch === ']') depth++;
    else if (ch === '[') {
      if (depth === 0) { start = i; break; }
      depth--;
    }
  }
  if (start < 0) return null;

  // 往后配对到数组结束
  depth = 0;
  let end = -1;
  for (let i = start; i < un.length; i++) {
    const ch = un[i];
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) { end = i + 1; break; }
    }
  }
  if (end < 0) return null;

  let arr;
  try {
    arr = JSON.parse(un.slice(start, end));
  } catch {
    return null;
  }
  if (!Array.isArray(arr) || !arr.length) return null;

  const songs = arr
    .filter((x) => x && (x.HASH || x.Hash || x.hash) && (x.songname || x.SongName))
    .map((x) => {
      const hash = String(x.HASH || x.Hash || x.hash);
      return {
        id: 'kg_' + hash,
        name: String(x.songname || x.SongName).trim(),
        artist: String(x.singername || x.SingerName || '').trim(),
        album: String(x.album_name || x.AlbumName || '').trim(),
        duration: Number(x.timelength || x.duration || 0),
        hash,
        src: 'kugou',
      };
    });
  if (!songs.length) return null;

  const nm =
    un.match(/"specialname"\s*:\s*"([^"]+)"/) ||
    un.match(/"special_name"\s*:\s*"([^"]+)"/) ||
    (await Promise.resolve(null));

  let title = nm ? nm[1] : '';
  if (!title) {
    const t = un.match(/<title>([^<]*)<\/title>/);
    if (t) title = String(t[1]).replace(/_精选集.*$/, '').trim();
  }

  return {
    name: title || '酷狗歌单 ' + id,
    cover: songs[0] && songs[0].pic ? songs[0].pic : '',
    from: 'kugou',
    songs,
  };
}

/**
 * 已知 songmid 时直接取地址（比按歌名搜索准得多）。
 * 先走官方 CgiGetVkey，失败再退到 vkeys。
 */
async function qqResolveByMid(mid, name, artist) {
  try {
    const vkeyBody = {
      req_0: {
        module: 'vkey.GetVkeyServer',
        method: 'CgiGetVkey',
        param: { guid: '10000', songmid: [mid], songtype: [0], uin: '0', loginflag: 1, platform: '20' },
      },
      comm: { uin: '0', format: 'json', ct: 24, cv: 0 },
    };
    const v = await jpost('https://u.y.qq.com/cgi-bin/musicu.fcg', vkeyBody, { Referer: 'https://y.qq.com/' }, 12000);
    const info = v && v.req_0 && v.req_0.data && v.req_0.data.midurlinfo && v.req_0.data.midurlinfo[0];
    const purl = info && info.purl;
    if (purl) {
      const sip = (v.req_0.data.sip && v.req_0.data.sip[0]) || 'http://ws.stream.qqmusic.qq.com/';
      return {
        url: /^https?:/.test(purl) ? purl : sip + purl,
        source: 'tencent',
        quality: /M800/.test(purl) ? '320k' : /M500/.test(purl) ? '128k' : '',
        name: name || '',
        artist: artist || '',
        mid,
        api: 'qq-mid',
      };
    }
  } catch {}

  try {
    const d = await jget('https://api.vkeys.cn/v2/music/tencent?mid=' + encodeURIComponent(mid), {}, 12000);
    const o = d && d.data;
    if (o && o.url) {
      return {
        url: o.url,
        source: 'tencent',
        quality: o.quality || '',
        kbps: o.kbps || '',
        name: o.song || name || '',
        artist: o.singer || artist || '',
        mid,
        api: 'vkeys-mid',
      };
    }
  } catch {}
  return null;
}

/** 已知 rid 时直接取播放地址 */
async function kuwoResolveByRid(rid, name, artist) {
  try {
    const u = 'https://antiserver.kuwo.cn/anti.s?type=convert_url&format=mp3&response=url&rid=MUSIC_' + rid;
    const t = await (await fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) })).text();
    const url = t.trim();
    if (/^https?:\/\//.test(url)) {
      return { url, source: 'kuwo', quality: '128k', name: name || '', artist: artist || '', rid };
    }
  } catch {}
  return null;
}

/**
 * 酷狗 trackercdn 取地址。
 *
 * key 的算法：md5(原始大小写 hash + 'kgcloudv2') —— 注意不能转小写，
 * 转小写会返回 "Bad key"。status=1 表示拿到地址；status=2 表示需要付费/会员。
 */
/** 酷狗账号凭证（存 library.kugou），没有就返回空 */
function kugouCreds() {
  const lib = loadLibrary();
  const k = lib.kugou || {};
  return {
    userid: String(k.userid || '').trim(),
    token: String(k.token || '').trim(),
    cookie: String(k.cookie || '').trim(),
  };
}

/** 按多个候选键从 Cookie 里取值（与 1.6 的 pickCookie 一致） */
function pickCookie(cookie, names) {
  const c = String(cookie || '');
  for (const n of names) {
    const m = c.match(new RegExp('(?:^|;\\s*)' + n + '=([^;]+)', 'i'));
    if (m && m[1]) {
      try {
        return decodeURIComponent(m[1]).trim();
      } catch {
        return m[1].trim();
      }
    }
  }
  return '';
}

/**
 * 解析酷狗 Cookie。
 * userid 可能是 userid / KugooID / user_id；token 可能是 t / token
 * （网页版的 token 常放在 t= 里，只认 token= 会漏）。
 */
function parseKugouCookie(cookie) {
  const userid = pickCookie(cookie, ['userid', 'KugooID', 'user_id', 'kugouid']);
  const token = pickCookie(cookie, ['t', 'token']);
  return { userid, token };
}

/**
 * 酷狗网页版第二通道：yy/index.php?r=play/getdata
 * 参数与 1.6 一致：hash + dfid=- + mid(24 位 hex) + platid=4 [+ userid]
 * 没 Cookie 时官方会返回空，所以只在带了账号信息时尝试。
 */
async function kugouYyGetData(hash, kc) {
  if (!hash) return '';
  const mid = crypto.createHash('md5').update(String(Date.now()), 'utf8').digest('hex').slice(0, 24);
  let u =
    'https://www.kugou.com/yy/index.php?r=play/getdata&hash=' + encodeURIComponent(hash) +
    '&dfid=-&mid=' + mid + '&platid=4' + (kc && kc.userid ? '&userid=' + encodeURIComponent(kc.userid) : '');
  try {
    const headers = { 'User-Agent': UA, Referer: 'https://www.kugou.com/' };
    if (kc && kc.cookie) headers.Cookie = kc.cookie;
    const r = await fetch(u, { headers, signal: AbortSignal.timeout(12000) });
    const j = await r.json();
    const play = j && j.data && j.data.play_url;
    return typeof play === 'string' ? play : '';
  } catch {
    return '';
  }
}

/**
 * 酷狗封面：先按 hash 问 getSongInfo 的 album_img，失败再按 albumid 问 album/info。
 * 两个返回值里都带 {size} 占位，替换成 480 即可用。
 */
/**
 * 给一首歌找封面：
 *   kg_<hash> → 酷狗 album_img；纯数字 → 网易云 song/detail 的 album.picUrl
 * 拿不到就返回空串（不改动原值）。
 */
async function findCoverForSong(song) {
  const id = String((song && song.id) || '');
  if (song && song.pic) return song.pic;
  if (id.startsWith('kg_')) {
    const u = await kugouCover(id.slice(3)).catch(() => '');
    if (u) return u;
  }
  if (/^\d+$/.test(id)) {
    try {
      const d = await ne('/api/song/detail?ids=[' + id + ']');
      const sn = (d && d.songs && d.songs[0]) || null;
      const pic = sn && sn.album && sn.album.picUrl;
      if (pic) return pic;
    } catch {}
  }
  return '';
}

/** 遍历库里所有曲目，补缺封面。返回 {total, filled} */
async function backfillCovers(limit) {
  const lib = loadLibrary();
  const lists = [
    ...(lib.favorites || []),
    ...(lib.recent || []),
    ...(lib.playlists || []).flatMap((p) => p.songs || []),
  ];
  let filled = 0;
  let scanned = 0;
  const max = Math.max(1, Math.min(Number(limit) || 60, 200));
  for (const song of lists) {
    if (!song || song.pic) continue;
    if (scanned >= max) break;
    scanned += 1;
    const pic = await findCoverForSong(song).catch(() => '');
    if (pic) {
      song.pic = pic;
      filled += 1;
    }
  }
  if (filled) saveLibrary();
  return { total: lists.length, scanned, filled };
}

async function kugouCover(hash, albumId) {
  const fix = (u) => String(u || '').replace('{size}', '480').replace(/^http:\/\//, 'https://');
  if (hash) {
    try {
      const r = await fetch('http://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=' + encodeURIComponent(hash), {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(10000),
      });
      const j = await r.json();
      const u = fix(j && (j.album_img || j.imgUrl));
      if (/^https?:/.test(u)) return u;
    } catch {}
  }
  if (albumId) {
    try {
      const r = await fetch('http://mobilecdn.kugou.com/api/v3/album/info?albumid=' + encodeURIComponent(albumId), {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(10000),
      });
      const j = await r.json();
      const u = fix(j && j.data && j.data.imgurl);
      if (/^https?:/.test(u)) return u;
    } catch {}
  }
  return '';
}

async function kugouTracker(hash, br) {
  if (!hash) return null;
  const key = crypto.createHash('md5').update(String(hash) + 'kgcloudv2', 'utf8').digest('hex');
  // 有账号就带上 userid/token/vip=1，能取到账号权限内的音质；没有就照旧匿名
  const kc = kugouCreds();
  let accountQs = '';
  const headers = { 'User-Agent': UA, Referer: 'https://www.kugou.com/' };
  if (kc.userid) accountQs += '&userid=' + encodeURIComponent(kc.userid);
  if (kc.token) accountQs += '&token=' + encodeURIComponent(kc.token);
  if (kc.userid || kc.token) accountQs += '&vip=1';
  if (kc.cookie) headers.Cookie = kc.cookie;

  const u =
    'https://trackercdn.kugou.com/i/v2/?key=' + key +
    '&hash=' + encodeURIComponent(hash) +
    '&br=' + (br || '128') +
    '&appid=1005&pid=2&cmd=25&behavior=play' + accountQs;
  try {
    const r = await fetch(u, { headers, signal: AbortSignal.timeout(12000) });
    const j = await r.json();
    // url 可能是数组，也可能是单个字符串
    const u1 = j && (Array.isArray(j.url) ? j.url[0] : typeof j.url === 'string' ? j.url : '');
    if (j && j.status === 1 && u1) {
      return { url: u1, quality: br === 'flac' ? 'flac' : br === 'hq' ? '320k' : '128k', paid: false };
    }
    // 第二通道：网页版 getdata（没账号 Cookie 时官方返回空，所以只在有账号时试）
    if (kc.userid || kc.cookie) {
      const second = await kugouYyGetData(hash, kc).catch(() => '');
      if (second) return { url: second, quality: '128k', paid: false, via: 'yy' };
    }
    // status=2：需要付费/会员
    return { paid: true, status: j && j.status };
  } catch {
    return null;
  }
}

/**
 * 音源「酷狗·极速」（id: kgt）。
 *
 * 和普通「酷狗」的区别：这个只走 trackercdn 一条通道，不碰 m.kugou
 * ——那边经常返回「您操作太频繁了」，而且慢。这里搜一次 + 取一次地址就完事，
 * 适合放在音源列表里单独选。
 */
async function kugouTrackerResolve(name, artist) {
  const q = encodeURIComponent(`${name} ${artist || ''}`.trim());

  let list = [];
  try {
    const s = await jget(
      'https://songsearch.kugou.com/song_search_v2?keyword=' + q +
        '&page=1&pagesize=10&platform=WebFilter&tag=em&filter=2&iscorrection=1&privilege_filter=0',
      { Referer: 'https://www.kugou.com/' },
      12000
    );
    list = (s && s.data && s.data.lists) || [];
  } catch {}
  if (!list.length) return null;

  // 只挑「免费」的条目：Privilege=10 是会员曲，trackercdn 一律 status=2，
  // 提前过滤能省掉一次无用请求，也能在存在多个版本时优先选免费的那条。
  const isFree = (x) => {
    const p = Number(x.Privilege);
    const hq = Number(x.HQPrivilege);
    if (Number.isFinite(p) && p === 10 && !(Number.isFinite(hq) && hq === 0)) return false;
    return true;
  };

  const freeList = list.filter(isFree);

  /**
   * 选曲：免费的前提下，原版优先。
   * 「晴天 (Live)」「起风了 (网友改编)」这类变体虽然免费能播，
   * 但用户点的是原唱，能选到原版就别给变体。
   */
  const VARIANTS = /(live|现场|改编|翻唱|cover|remix|dj|伴奏|片段|铃声|钢琴|吉他|纯音乐|童声|女声|男声)/i;
  const scoreOf = (x) => {
    const title = String(x.SongName || '').replace(/<[^>]*>/g, '').trim();
    const singer = String(x.SingerName || '').replace(/<[^>]*>/g, '').trim();
    const t = kNorm(title);
    const want = kNorm(name);
    const art = kNorm(artist);
    let sc = 0;
    if (t === want) sc += 40;
    else if (t.startsWith(want)) sc += 20;
    if (art && kNorm(singer).includes(art)) sc += 30;
    if (VARIANTS.test(title)) sc -= 25;
    if (t.length - want.length > 4) sc -= 10;
    return sc;
  };
  const ranked = freeList
    .filter((x) => nameMatches(name, String(x.SongName || '').replace(/<[^>]*>/g, '')))
    .map((x) => ({ x, sc: scoreOf(x) }))
    .sort((a, b) => b.sc - a.sc);

  const pick = ranked.length && ranked[0].sc > -10 ? ranked[0].x : null;
  // 同名同歌手全是会员曲 → 明确告诉上层是付费，不要静默失败
  if (!pick) {
    const anyPick = pickBest(list, name, artist, (x) => x.SongName, (x) => x.SingerName);
    return anyPick ? { paid: true } : null;
  }

  const tiers = [
    [pick.SQFileHash, 'flac', 'flac'],
    [pick.HQFileHash, 'hq', '320k'],
    [pick.FileHash, '128', '128k'],
  ].filter(([h]) => h);

  let sawPaid = false;
  for (const [hash, br, label] of tiers) {
    const t = await kugouTracker(hash, br);
    if (t && t.url) {
      return {
        url: t.url,
        source: 'kugou',
        quality: label,
        name: kClean(pick.SongName),
        artist: kClean(pick.SingerName),
        hash,
        api: 'tracker',
      };
    }
    if (t && t.paid) sawPaid = true;
  }
  // 全部档位都要会员 → 标记付费，交给上层给明确提示
  if (sawPaid) return { paid: true };
  return null;
}

/* ------------------------------------------------- 酷我歌单 */

/**
 * 酷我公开歌单。
 *
 * 关键在 `vipver=1`：不带这个参数，pl.svc 只回 2 首（total 却写着 33）；
 * 带上之后才是完整列表。rn 用 50 就够——100/1000 反而会被截断成 2 首。
 */
async function kuwoPlaylist(pid) {
  const url =
    'http://nplserver.kuwo.cn/pl.svc?op=getlistinfo' +
    '&pid=' + encodeURIComponent(pid) +
    '&pn=0&rn=50&encode=utf8&keyset=pl2012&identity=kuwo&pcmp4=1&vipver=1';

  const r = await fetch(url, {
    headers: { 'User-Agent': UA, Referer: 'https://www.kuwo.cn/' },
    signal: AbortSignal.timeout(15000),
  });
  const j = await r.json();
  const list = j.musiclist || [];
  if (!list.length) return null;

  const songs = list
    .filter((x) => x && (x.id || x.musicrid) && x.name)
    .map((x) => ({
      // 存 rid，播放时走酷我单曲接口
      id: 'kw_' + String(x.id || x.musicrid).replace('MUSIC_', ''),
      name: String(x.name).trim(),
      artist: String(x.artist || '').trim(),
      album: String(x.album || '').trim(),
      duration: Number(x.duration || 0) * 1000,
      rid: String(x.id || x.musicrid).replace('MUSIC_', ''),
      src: 'kuwo',
    }));

  return {
    name: String(j.title || '酷我歌单 ' + pid).trim(),
    cover: j.pic || (songs[0] && songs[0].pic) || '',
    from: 'kuwo',
    songs,
  };
}

/* ------------------------------------------------- QQ 音乐歌单 */

/**
 * QQ 音乐公开歌单（无需登录）。
 *
 * 用的还是老 qzone 通道 fcg_ucc_getcdinfo_byids_cp：
 * 新版 musicu 的 uniform_get_Dissinfo 虽然也返回 200，但不带 songlist；
 * 这个老接口反而把 30~80 首曲目连同 songmid / 时长 / 专辑一起给全了。
 */
async function qqPlaylist(disstid) {
  const url =
    'https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg' +
    '?type=1&json=1&utf8=1&onlysong=0' +
    '&disstid=' + encodeURIComponent(disstid) +
    '&format=json&g_tk=5381&loginUin=0&hostUin=0&platform=yqq&needNewCode=0';

  const r = await fetch(url, {
    headers: { 'User-Agent': UA, Referer: 'https://y.qq.com/' },
    signal: AbortSignal.timeout(15000),
  });
  const text = await r.text();
  // 偶尔会被 JSONP 包一层，取首尾大括号之间的内容
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return null;

  let j;
  try {
    j = JSON.parse(text.slice(a, b + 1));
  } catch {
    return null;
  }
  if (j.code !== 0) return null;

  const cd = (j.cdlist || [])[0];
  if (!cd) return null;

  const songs = (cd.songlist || [])
    .filter((x) => x && x.songmid && x.songname)
    .map((x) => ({
      // 用 qq_ 前缀存 mid：解析时能直接走腾讯通道，不用再搜一遍
      id: 'qq_' + x.songmid,
      name: String(x.songname).trim(),
      artist: (x.singer || []).map((y) => y.name).filter(Boolean).join(' / '),
      album: String(x.albumname || '').trim(),
      duration: Number(x.interval || 0) * 1000,
      pic: x.albummid ? 'https://y.gtimg.cn/music/photo_new/T002R300x300M000' + x.albummid + '.jpg' : '',
      mid: x.songmid,
      src: 'qq',
    }));

  return {
    name: String(cd.dissname || 'QQ 歌单 ' + disstid).trim(),
    cover: cd.logo || (songs[0] && songs[0].pic) || '',
    from: 'qq',
    songs,
  };
}

/* ------------------------------------------------- 千千音乐（原百度音乐） */

/**
 * 千千的接口签名（整理自 bdad668.js）：
 *   params 里加 timestamp（秒）→ 按 key 排序拼 "k=v&k=v" → 末尾接 SECRET → md5
 *   appid 固定 16073360，域名 api-qianqian.91q.com
 * 免费曲的 tracklink 会返回 data.path（直链 mp3）；VIP 曲没有 path。
 */
const QQ_SECRET = process.env.WHALE_QIANQIAN_SECRET || '';
const QQ_APPID = '16073360';
const QQ_BASE = 'https://api-qianqian.91q.com/v1';

function qianqianCall(pathName, params) {
  if (!QQ_SECRET) return null;
  const ts = Math.floor(Date.now() / 1000);
  const p = Object.assign({}, params, { appid: QQ_APPID, timestamp: ts });
  const kv = Object.keys(p)
    .sort()
    .map((k) => k + '=' + p[k])
    .join('&');
  const sign = crypto.createHash('md5').update(kv + QQ_SECRET, 'utf8').digest('hex');
  const qs =
    Object.keys(p)
      .map((k) => k + '=' + encodeURIComponent(p[k]))
      .join('&') + '&sign=' + sign;
  return jget(
    QQ_BASE + pathName + '?' + qs,
    {
      from: 'web',
      requestid: ts + '_' + Math.random().toString(36).slice(2, 9),
      'device-id': crypto.createHash('md5').update(UA, 'utf8').digest('hex'),
      Origin: 'http://music.taihe.com',
      Referer: 'http://music.taihe.com/',
    },
    12000
  );
}

async function qianqianResolve(name, artist) {
  const s = await qianqianCall('/search', {
    word: `${name} ${artist || ''}`.trim(),
    pageNo: '1',
    pageSize: '10',
  });
  const list = (s && s.data && s.data.typeTrack) || [];
  if (!list.length) return null;

  const same = list.filter((x) => nameMatches(name, x.title));
  if (!same.length) return null;
  // 优先挑非 VIP 的
  const pick = same.find((x) => !x.isVip && x.pay_model !== 3) || same[0];
  if (!pick || !pick.TSID) return null;

  const d = await qianqianCall('/song/tracklink', { TSID: pick.TSID, rate: '320' });
  const data = (d && d.data) || {};
  const url = data.path;
  if (typeof url !== 'string' || !/^https?:\/\//.test(url)) return null;

  return {
    url,
    source: '千千',
    quality: (data.rate || '') + (data.format ? '/' + data.format : ''),
    name: data.title || pick.title || name,
    artist: (data.artist || []).map((a) => a.name).join('、') || '',
    cover: data.pic || '',
    size: data.size || '',
    tsid: pick.TSID,
  };
}

/* ------------------------------------------------- 酷狗 / 酷我 解析 */

/** 去掉搜索结果里的 <em> 高亮标签和 &nbsp; */
function kClean(s) {
  return String(s || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .trim();
}

function kNorm(s) {
  return kClean(s).toLowerCase().replace(/[\s\-_()（）[\]【】,，.。'’!！?？]/g, '');
}

/**
 * 这些字样出现在标题里，说明不是原唱曲目（伴奏/升调/卡点等）。
 * 5sing、vkeys、pickBest 都靠它排除歪曲目。
 */
const FS_BADWORDS = /(伴奏|纯音乐|伴唱|升调|降调|卡点|DJ版|铃声|片段|鬼畜|remix|instrumental|karaoke|和声|消音)/i;

/**
 * 歌名是否够像：完全一致，或一方包含另一方且长度不至于差太远。
 * 各音源用它过滤候选，避免「找不到就放第一条」导致放错歌。
 */
function nameMatches(wantRaw, candRaw) {
  const w = kNorm(wantRaw);
  const c = kNorm(candRaw);
  if (!w || !c) return false;
  if (c === w) return true;
  if (w.length >= 2 && c.includes(w)) return true;
  if (c.length >= 2 && w.includes(c) && c.length / w.length >= 0.6) return true;
  return false;
}

/** 酷狗：msearchcdn 搜索（快）→ m.kugou 取播放地址；拿不到再退到 songsearch */
async function kugouResolve(name, artist) {
  const q = encodeURIComponent(`${name} ${artist}`.trim());
  const wantName = kNorm(name);
  const wantArtist = kNorm(artist);

  let pick = null;
  let tries = [];

  // 首选移动端搜索：一次 500ms 左右
  try {
    const m = await jget(
      'http://msearchcdn.kugou.com/api/v3/search/song?keyword=' + q + '&page=1&pagesize=10&showtype=1',
      { Referer: 'https://m.kugou.com/' },
      10000
    );
    const info = (m && m.data && m.data.info) || [];
    if (info.length) {
      const same = info.filter((x) => nameMatches(name, x.songname));
      pick =
        same.find((x) => kNorm(x.songname) === wantName && wantArtist && kNorm(x.singername || x.filename).includes(wantArtist.slice(0, 2))) ||
        same.find((x) => kNorm(x.songname) === wantName) ||
        same[0];
      tries = [
        [pick.sqhash, 'flac'],
        [pick['320hash'], '320k'],
        [pick.hash, '128k'],
      ].filter(([h]) => h);
      pick = {
        SongName: pick.songname,
        SingerName: pick.singername || String(pick.filename || '').split(' - ')[0],
        _meta: pick,
      };
    }
  } catch {}

  // 兜底：网页版搜索（慢，但字段更全）
  if (!pick) {
    try {
      const s = await jget(
        'https://songsearch.kugou.com/song_search_v2?keyword=' + q +
          '&page=1&pagesize=10&platform=WebFilter&tag=em&filter=2&iscorrection=1&privilege_filter=0',
        { Referer: 'https://www.kugou.com/' },
        12000
      );
      const list = (s && s.data && s.data.lists) || [];
      if (list.length) {
        pick = pickBest(
          list,
          name,
          artist,
          (x) => x.SongName,
          (x) => x.SingerName
        );
        if (!pick) return null;
        tries = [
          [pick.SQFileHash, 'flac'],
          [pick.HQFileHash, '320k'],
          [pick.FileHash, '128k'],
        ].filter(([h]) => h);
      }
    } catch {}
  }
  if (!pick) return null;

  for (const [hash, quality] of tries) {
    try {
      const j = await jget('https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=' + hash, {
        Referer: 'https://m.kugou.com/',
      });
      // m.kugou 取不到就用 trackercdn 再试一次（很多歌只有这条通道给地址）
      if (!(j && typeof j.url === 'string' && /^https?:\/\//.test(j.url))) {
        const tr = await kugouTracker(hash, quality === 'flac' ? 'flac' : quality === '320k' ? 'hq' : '128');
        if (tr && tr.url) {
          return {
            url: tr.url,
            source: 'kugou',
            quality: tr.quality,
            name: kClean(pick.SongName),
            artist: kClean(pick.SingerName),
            hash,
            api: 'tracker',
          };
        }
      }
      if (j && typeof j.url === 'string' && /^https?:\/\//.test(j.url)) {
        return {
          url: j.url,
          source: 'kugou',
          quality,
          kbps: j.bitRate || '',
          name: kClean(j.songName || pick.SongName),
          artist: kClean(j.singerName || pick.SingerName),
          cover: String(j.imgUrl || '').replace('{size}', '400'),
          hash,
        };
      }
    } catch {}
  }
  return null;
}

/** 酷我：search.kuwo.cn 搜索 → antiserver 取地址（flac 常被拒，mp3 稳定） */
async function kuwoResolve(name, artist) {
  const q = encodeURIComponent(`${name} ${artist}`.trim());
  const r = await fetch(
    'http://search.kuwo.cn/r.s?all=' + q +
      '&ft=music&itemset=web_2013&client=kt&pn=0&rn=10&rformat=json&encoding=utf8',
    { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) }
  );
  const text = await r.text();
  // 这个接口返回的是单引号伪 JSON，先尝试整体转换，失败再按字段抓
  let items = [];
  try {
    const j = JSON.parse(text.replace(/'/g, '"'));
    items = j.abslist || [];
  } catch {
    const blocks = text.split(/\{'AARTIST'/).slice(1);
    for (const b of blocks) {
      const g = (k) => (b.match(new RegExp("'" + k + "':'([^']*)'")) || [])[1] || '';
      items.push({ SONGNAME: g('SONGNAME'), ARTIST: g('ARTIST'), DC_TARGETID: g('DC_TARGETID') });
    }
  }
  if (!items.length) return null;

  const pick = pickBest(
    items,
    name,
    artist,
    (x) => x.SONGNAME,
    (x) => x.ARTIST
  );
  if (!pick) return null;

  const rid = pick.DC_TARGETID || pick.MUSICRID && String(pick.MUSICRID).replace('MUSIC_', '');
  if (!rid) return null;

  const u =
    'https://antiserver.kuwo.cn/anti.s?type=convert_url&format=mp3&response=url&rid=MUSIC_' + rid;
  const t2 = await (await fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) })).text();
  const url = t2.trim();
  if (!/^https?:\/\//.test(url)) return null;
  return {
    url,
    source: 'kuwo',
    quality: '128k',
    name: kClean(pick.SONGNAME),
    artist: kClean(pick.ARTIST),
    rid,
  };
}
/**
 * 从搜索结果里挑最可能是「这首歌、这个歌手」的那条。
 *
 * 以前的写法是「歌手对不上就退回第一条」，结果翻唱（福妖/阿荞/迷宫蝴蝶…）
 * 会顶掉原唱。现在改成打分制：歌手对不上直接淘汰，除非歌名完全一致且
 * 一个别的候选都没有。
 */
function pickBest(list, name, artist, titleOf, artistOf, extraBad) {
  const wantName = kNorm(name);
  const wantArtist = kNorm(artist);
  const scored = [];

  for (const x of list) {
    const title = titleOf(x);
    if (!nameMatches(name, title)) continue;

    const tn = kNorm(title);
    const an = kNorm(artistOf(x) || '');
    const sameName = tn === wantName;
    const bad = FS_BADWORDS.test(String(title)) || (extraBad ? extraBad(x) : false);

    let art = 0;
    if (wantArtist && an) {
      if (an === wantArtist) art = 40;
      else if (an.includes(wantArtist) || wantArtist.includes(an)) art = 28;
      else if (an.slice(0, 2) === wantArtist.slice(0, 2) && wantArtist.length <= 3) art = 10;
      else art = -60; // 歌手完全不沾边：翻唱，直接判死
    }

    const score = (sameName ? 20 : 0) + art + (bad ? -100 : 0);
    scored.push({ x, score, sameName, art });
  }

  if (!scored.length) return null;
  scored.sort((a, b) => b.score - a.score);

  const top = scored[0];
  // 歌手能判断且明显不符时，只有在「歌名完全一致且没有更好选择」时才兜底
  if (top.art <= -60 && !top.sameName) return null;
  return top.x;
}

/** 探一个音频地址的总字节数（Range: bytes=0-0 取 Content-Range），失败返回 0 */
async function audioBytes(url) {
  if (!url) return 0;
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': UA, Referer: 'https://music.163.com/', Range: 'bytes=0-0' },
      signal: AbortSignal.timeout(8000),
    });
    const cr = r.headers.get('content-range');
    let total = 0;
    if (cr) {
      const n = Number(String(cr).split('/')[1]);
      if (Number.isFinite(n) && n > 0) total = n;
    }
    if (!total) {
      const n = Number(r.headers.get('content-length') || 0);
      if (Number.isFinite(n)) total = n;
    }
    try {
      await r.body?.cancel();
    } catch {}
    return total;
  } catch {
    return 0;
  }
}

/** 只取地址、不写 out —— 给 VIP 择优用 */
async function miguTry(song) {
  try {
    const r = await miguResolve(song.name, song.artist);
    return r ? Object.assign({}, r, { source: 'migu' }) : null;
  } catch {
    return null;
  }
}
async function fiveSingTry(song) {
  try {
    const r = await fiveSingResolve(song.name, song.artist);
    return r ? Object.assign({}, r, { source: '5sing' }) : null;
  } catch {
    return null;
  }
}
async function kuwoTry(song) {
  try {
    const r = await kuwoResolve(song.name, song.artist);
    return r ? Object.assign({}, r, { source: 'kuwo' }) : null;
  } catch {
    return null;
  }
}
async function kugouTry(song) {
  try {
    const r = await kugouResolve(song.name, song.artist);
    return r ? Object.assign({}, r, { source: 'kugou' }) : null;
  } catch {
    return null;
  }
}
async function audiusTry(song) {
  try {
    const r = await audiusResolve(song.name, song.artist);
    return r ? Object.assign({}, r, { source: 'audius' }) : null;
  } catch {
    return null;
  }
}
async function qianqianTry(song) {
  try {
    const r = await qianqianResolve(song.name, song.artist);
    return r ? Object.assign({}, r, { source: '千千' }) : null;
  } catch {
    return null;
  }
}
async function tencentTry(song) {
  try {
    const r = await tencentResolve(song.name, song.artist);
    return r ? Object.assign({}, r, { source: 'tencent' }) : null;
  } catch {
    return null;
  }
}

/* ---------------------------------------------- 付费/VIP 曲目：判定与强解 */

/**
 * 网易云 privilege 位：付费曲的 pl/dl/fl 都是 0，免费曲 pl=320000。
 * fee 只说明「收费模式」（8=需付费/需会员，1=VIP），不说明有没有免费的替代版本，
 * 所以判定一律看 privilege，不看 fee。
 */
async function neteasePrivilege(id) {
  const c = JSON.stringify([{ id: Number(id) || id, v: 0 }]);
  const u =
    NE + '/api/v3/song/detail?ids=' +
    encodeURIComponent('[' + id + ']') + '&c=' + encodeURIComponent(c);
  const d = await jget(u, NE_HEADERS, 10000);
  const p = d && d.privileges && d.privileges[0];
  if (!p) return null;
  return {
    // pl=0 → 播不了；st=-200 → 无版权/已下架
    playable: Number(p.pl) > 0 && Number(p.st) !== -200,
    pl: p.pl,
    dl: p.dl,
    st: p.st,
    fee: p.fee,
    maxbr: p.maxbr,
  };
}

/**
 * 字节数 → 完整度（相对标称时长，按 128kbps 估）。
 * 注意：这个值是「相对 128k 的倍数」，不是长度比例。
 * 320k 完整曲天然是 2.5，所以它**不能**用来判断「是不是试听片段」。
 */
function completeness(bytes, durationSec) {
  if (!bytes || !durationSec) return 0;
  return bytes / (durationSec * 16000);
}

/** 码率下限判定：一条曲目最短也得有 32kbps，低于这个就是被截了的片段 */
const FLOOR_BYTES_PER_SEC = 4000;

/**
 * 这条地址是不是「试听片段」。
 *
 * 以前是用 bytes/(duration×16000) < 0.6 判断的，问题是 128kbps 的完整曲
 * 算出来只有 0.64，稍微短一点就误判成试听；而 flac 的完整曲又大得离谱。
 * 现在换成「字节/秒 < 32kbps 就算片段」——它跟码率无关，只看时长够不够。
 */
function looksTrial(bytes, durationSec) {
  if (!bytes || !durationSec) return false;
  return bytes / durationSec < FLOOR_BYTES_PER_SEC;
}

/**
 * VIP 强解：并发问全平台，按「真实字节数」排序，返回最完整的一条。
 *
 * 与 resolveVipBest 的差别：
 *  - 不看「谁先成功」，只看字节数最大的那条；
 *  - 网易云付费曲改为**直接跳过**（外链必定 404，白等 12 秒）；
 *  - 腾讯付费曲的 purl 为空，只在拿到真实地址后才计入；
 *  - 酷我给它免费版 mp3，只有 128~192k，排在完整版之后。
 */
async function resolveAnyFull(song, quality) {
  const probes = [
    ['kuwo', kuwoTry],
    ['migu', miguTry],
    ['5sing', fiveSingTry],
    ['kugou', kugouTry],
    ['qianqian', qianqianTry],
    ['tencent', tencentTry],
  ];
  const withTimeout = (fn, ms) =>
    Promise.race([
      fn(song).catch(() => null),
      new Promise((r) => setTimeout(() => r(null), ms)),
    ]);

  const neP = (async () => {
    const priv = await neteasePrivilege(song.id).catch(() => null);
    if (priv && !priv.playable && priv.st === -200) return null;
    const u = await neteaseStreamUrl(song.id);
    return u ? { url: u, source: 'netease' } : null;
  })();

  const got = await Promise.all(probes.map(([, fn]) => withTimeout(fn, 8000)));
  const ne = await neP.catch(() => null);
  const pool = [];
  if (ne) pool.push(ne);
  got.forEach((r, i) => {
    if (r && r.url) pool.push(Object.assign({}, r, { source: r.source || probes[i][0] }));
  });
  if (!pool.length) return null;

  const sizes = await Promise.all(pool.map((c) => audioBytes(c.url).catch(() => 0)));
  const ranked = pool
    .map((c, i) => ({ c, bytes: sizes[i] || Number(c.size) || 0 }))
    .filter((x) => x.bytes > 0)
    .sort((a, b) => b.bytes - a.bytes);
  if (!ranked.length) return null;

  const best = ranked[0];
  return {
    ok: true,
    source: best.c.source,
    url: best.c.url,
    meta: best.c,
    pickedBy: 'fullest',
    bytes: best.bytes,
    ratio: completeness(best.bytes, song.duration),
    trial: looksTrial(best.bytes, song.duration),
    candidates: ranked.map((x) => x.c.source + ':' + Math.round(x.bytes / 1024) + 'KB'),
  };
}

/* ---------------------------------------------------- 桌宠（浮窗） */

// 桌宠进程句柄与最近一次播放状态（内存即可，重启就没了）
let currentPort = 0; // 实际监听端口，桌宠要用它连回来
const pet = { proc: null, startedAt: 0 };
const nowState = {
  title: '',
  artist: '',
  paused: true,
  lyric: '',
  source: '',
  quality: '',
  time: 0,
  duration: 0,
  at: 0,
};
let pendingCmd = null;

/** 桌宠的状态目录（与 pet.ps1 约定一致） */
function petStateDir() {
  const base =
    process.env.WHALE_STABLE_DIR ||
    (process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'WhaleMusic')
      : path.join(os.homedir(), '.whale-music'));
  try {
    fs.mkdirSync(base, { recursive: true });
  } catch {}
  return base;
}

/**
 * 桌宠是否在运行：看它每秒写一次的心跳文件。
 * 比枚举进程可靠得多（进程命令行匹配会被"含同样字符串的 shell"误伤）。
 */
function petRunning() {
  try {
    const hb = path.join(petStateDir(), 'pet.hb');
    const st = fs.statSync(hb);
    return Date.now() - st.mtimeMs < 4000;
  } catch {
    return false;
  }
}

function petPid() {
  try {
    const p = path.join(petStateDir(), 'pet.pid');
    const n = Number(readTextFile(p).trim());
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function clearPetState() {
  for (const f of ['pet.hb', 'pet.pid']) {
    try {
      fs.unlinkSync(path.join(petStateDir(), f));
    } catch {}
  }
}

function petScriptPath() {
  const p = path.join(ROOT, 'pet', 'pet.ps1');
  // 桌面版把 app 打进了 asar；PowerShell 读不了 asar 里的文件，
  // 所以打包时把 pet/ 和 assets/ 解到 app.asar.unpacked，这里做一次映射。
  if (p.includes('app.asar' + path.sep)) {
    return p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
  }
  return p;
}

function startPet() {
  if (petRunning()) return { ok: true, already: true };
  const script = petScriptPath();
  if (!fs.existsSync(script)) return { ok: false, error: 'PET_SCRIPT_MISSING' };
  try {
    const { spawn } = require('child_process');
    // 用 cmd start + 数组传参：
    //  - 直接 spawn powershell 会因拿不到控制台而立刻退出
    //  - 拼字符串又会在「中文 + 空格」路径上出错，所以两种都不要
    pet.proc = spawn(
      'cmd.exe',
      [
        '/c',
        'start',
        '',
        'powershell',
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-WindowStyle',
        'Hidden',
        '-File',
        script,
        '-Port',
        String(currentPort),
      ],
      { detached: true, stdio: 'ignore', windowsHide: true }
    );
    pet.proc.unref();
    pet.startedAt = Date.now();
    return { ok: true, pid: pet.proc.pid || 0 };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

function stopPet() {
  const pid = petPid();
  if (pid) {
    try {
      process.kill(pid);
    } catch {}
  }
  clearPetState();
  pet.proc = null;
  return { ok: true };
}

/* ---------------------------------------------------- 可信网络时间 */

let trustedTime = { ms: 0, at: 0 };

/** 把毫秒格式化成「N 分钟 / N 小时」，用于提示文案 */
function fmtWindow(ms) {
  if (ms >= 3600e3) {
    const h = ms / 3600e3;
    // 超过 10 小时就直接取整，避免「30.0 小时」这种别扭写法
    const v = h >= 10 ? Math.round(h) : Math.round(h * 10) / 10;
    return v + '小时';
  }
  return Math.max(1, Math.round(ms / 60e3)) + '分钟';
}

/**
 * 码的有效窗口：默认都是 5 分钟（签发后必须马上兑换，超时作废）。
 *  - 正式码：WHALE_CODE_TTL_MIN 可放宽
 *  - 邀请码：WHALE_INVITE_TTL_MIN 可单独放宽，不设则跟随正式码
 */
function codeTtlFor(payload) {
  const isInvite = payload && payload.type === 'invite';
  const envInv = Number(process.env.WHALE_INVITE_TTL_MIN);
  const envPro = Number(process.env.WHALE_CODE_TTL_MIN);
  const base = envPro > 0 ? envPro * 60e3 : license.CODE_TTL_MS; // 默认 5 分钟
  if (isInvite) {
    if (envInv > 0) return envInv * 60e3;
    return base;
  }
  return base;
}

/** 拿网络时间（淘宝授时），失败再退 HTTP Date 头；都失败就用本机时间 */
async function nowTrusted() {
  if (trustedTime.ms && Date.now() - trustedTime.at < 5 * 60e3) {
    // 缓存 5 分钟内直接推算
    return trustedTime.ms + (Date.now() - trustedTime.at);
  }
  const sources = [
    async () => {
      const j = await jget('https://acs.m.taobao.com/gw/mtop.common.getTimestamp/', {}, 5000);
      const t = Number(j && j.data && j.data.t);
      return Number.isFinite(t) && t > 0 ? t : 0;
    },
    async () => {
      const r = await fetch('https://music.163.com/', { signal: AbortSignal.timeout(5000) });
      const d = r.headers.get('date');
      const t = d ? Date.parse(d) : 0;
      return Number.isFinite(t) && t > 0 ? t : 0;
    },
  ];
  for (const fn of sources) {
    try {
      const t = await fn();
      if (t) {
        trustedTime = { ms: t, at: Date.now() };
        return t;
      }
    } catch {}
  }
  return Date.now();
}

const resolveCacheMap = new Map();      // 内存缓存
const resolveCacheFile = () => path.join(dataDir(), 'resolve-cache.json');
const verifiedAt = new Map();            // url -> 最近一次校验通过的时间

let diskCacheLoaded = false;
let diskCacheSaveTimer = null;

/** 今天的日期串（本机时区），用于「同一天」判断 */
function todayKey() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

/** 载入当天落盘的解析结果（昨天的直接丢弃） */
function loadDiskResolveCache() {
  if (diskCacheLoaded) return;
  diskCacheLoaded = true;
  try {
    const obj = JSON.parse(readTextFile(resolveCacheFile()));
    const today = todayKey();
    let n = 0;
    for (const [k, v] of Object.entries(obj || {})) {
      if (!v || v.day !== today || !v.value || !v.value.ok) continue;
      resolveCacheMap.set(k, { value: v.value, exp: Date.now() + 6 * 3600e3, day: today, url: v.url || '' });
      n++;
    }
    if (n) console.log('[鲸鱼音乐] 载入当日解析缓存 ' + n + ' 条');
  } catch {}
}

function scheduleDiskSave() {
  if (diskCacheSaveTimer) return;
  diskCacheSaveTimer = setTimeout(() => {
    diskCacheSaveTimer = null;
    saveDiskResolveCache();
  }, 3000);
  if (diskCacheSaveTimer.unref) diskCacheSaveTimer.unref();
}

function saveDiskResolveCache() {
  try {
    const today = todayKey();
    const out = {};
    for (const [k, v] of resolveCacheMap) {
      if (!v || v.day !== today || !v.value || !v.value.ok) continue;
      out[k] = { day: today, url: v.url || (v.value && v.value.url) || '', value: v.value };
    }
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.writeFileSync(resolveCacheFile(), JSON.stringify(out), 'utf8');
  } catch {}
}

function getCachedResolve(key) {
  loadDiskResolveCache();
  const hit = resolveCacheMap.get(key);
  if (!hit) return null;
  if (hit.day && hit.day !== todayKey()) {
    resolveCacheMap.delete(key);
    return null;
  }
  if (!hit.day && hit.exp < Date.now()) {
    resolveCacheMap.delete(key);
    return null;
  }
  return hit.value || null;
}

/** 校验缓存里的 URL 还能不能用（Range 0-0），结果缓存 10 分钟 */
async function cachedUrlAlive(url) {
  if (!url) return false;
  const last = verifiedAt.get(url);
  if (last && Date.now() - last < 10 * 60e3) return true;
  const n = await audioBytes(url).catch(() => 0);
  if (n > 0) {
    verifiedAt.set(url, Date.now());
    return true;
  }
  return false;
}

function setCachedResolve(key, value, ttl) {
  const ok = !!(value && value.ok);
  resolveCacheMap.set(key, {
    value,
    exp: Date.now() + ttl,
    day: ok ? todayKey() : '',
    url: (value && value.url) || '',
  });
  if (resolveCacheMap.size > 800) resolveCacheMap.delete(resolveCacheMap.keys().next().value);
  if (ok) scheduleDiskSave();
}

process.on('exit', () => {
  try {
    saveDiskResolveCache();
  } catch {}
});

/**
 * 起一首歌的解析前先看缓存：
 *  - 命中且 URL 还有效 → 直接返回（当天不用再解析）
 *  - 命中但 URL 已失效（签名过期等）→ 丢掉缓存，走正常解析
 */
async function tryCachedResolve(cacheKey) {
  const cached = getCachedResolve(cacheKey);
  if (!cached || !cached.ok || !cached.url) return null;
  const alive = await cachedUrlAlive(cached.url).catch(() => false);
  if (alive) return cached;
  resolveCacheMap.delete(cacheKey);
  return null;
}

/** 通过洛雪音源脚本解析（platform=wy）。only 指定脚本名时只用那一个 */
async function resolveViaSources(song, quality, only) {
  try {
    await Promise.race([initSources(), new Promise((r) => setTimeout(r, 6000))]);
  } catch {}
  const info = toMusicInfo(song);
  const want = QUALITY_TO_LX[quality] || '128k';
  const list = only
    ? sources.list.filter((s) => s.name === only && s.inited)
    : sources.candidates('wy').slice(0, 2);
  const deadline = Date.now() + (only ? 20000 : 12000);
  for (const s of list) {
    if (Date.now() > deadline) break;
    const cap = s.sources && s.sources.wy;
    if (!cap) continue;
    const qs = cap.qualitys || [];
    const use = !qs.length || qs.includes(want) ? want : qs[qs.length - 1];
    try {
      const data = await s.call('wy', 'musicUrl', { type: use, musicInfo: info }, 8000);
      if (typeof data === 'string' && /^https?:\/\//.test(data)) {
        s.failCount = 0;
        s.lastUsed = Date.now();
        return { url: data, script: s.name, quality: use };
      }
    } catch {
      s.failCount += 1;
    }
  }
  return null;
}


/**
 * VIP 音源：并行问所有音源，按「真实字节数 / 标称时长」算完整度，取最完整的那条。
 *
 * 普通「自动」是串行、谁先成功用谁，遇到腾讯只给 60 秒试听就吃亏。
 * 这里反过来：全部并发问一遍（总预算 20 秒），再比谁给的完整。
 */
async function resolveVipBest(song, quality) {
  const out = { id: song.id, ok: false, source: null, url: null, tried: ['vip'] };
  const probes = [
    { key: 'kuwo', fn: kuwoTry },
    { key: 'migu', fn: miguTry },
    { key: 'kugou', fn: kugouTry },
    { key: 'tencent', fn: tencentTry },
    { key: '5sing', fn: fiveSingTry },
    { key: 'qianqian', fn: qianqianTry },
    { key: 'audius', fn: audiusTry },
  ];

  // 每个音源单独限时，慢的直接放弃——不能让酷狗这种 40 秒的拖垮整条链
  const withTimeout = (p, ms) =>
    Promise.race([
      p.fn(song).catch(() => null),
      new Promise((r) => setTimeout(() => r(null), ms)),
    ]);

  // 网易云直连也并进来（多数情况下它就是最完整的）。
  // 付费曲的外链必定 302 到 /404，先用 privilege 判一下，省掉白等的那段超时。
  const neP = (async () => {
    const priv = await neteasePrivilege(song.id).catch(() => null);
    if (priv && !priv.playable) return null;
    const u = await neteaseStreamUrl(song.id);
    return u ? { url: u, source: 'netease' } : null;
  })();

  const results = await Promise.all(probes.map((p) => withTimeout(p, 8000)));
  const ne = await neP.catch(() => null);

  const all = [];
  if (ne) all.push(ne);
  results.forEach((r, i) => {
    if (r && r.url) all.push(Object.assign({}, r, { source: r.source || probes[i].key }));
  });
  if (!all.length) return out;

  // 完整度 = 字节 / (时长 × 16000)（≈128kbps）
  const expect = song.duration > 0 ? song.duration * 16000 : 0;
  // 一律实测：音源自报的 size 可能是源文件大小（千千就报过 836s 的 size 给 334s 的曲），
  // 用它算完整度会把真正完整的版本挤掉。实测失败时才退回声明值。
  const sizes = await Promise.all(
    all.map(async (c) => {
      const real = await audioBytes(c.url).catch(() => 0);
      if (real > 0) return real;
      const declared = Number(c.size);
      return Number.isFinite(declared) && declared > 0 ? declared : 0;
    })
  );

  const ranked = all
    .map((c, i) => ({ c, bytes: sizes[i] }))
    .filter((x) => x.bytes > 0)
    .map((x) => {
      const ratio = expect > 0 ? x.bytes / expect : 1;
      // 远超标称时长（换算后超过 1.6 倍）的多半是串烧/错歌，压下去
      const sane = ratio > 1.6 ? 0.5 : 1;
      return Object.assign({}, x, { ratio, score: ratio * sane });
    })
    .sort((a, b) => b.score - a.score);

  if (!ranked.length) return out;

  const best = ranked[0];
  out.ok = true;
  out.source = best.c.source;
  out.url = best.c.url;
  out.meta = best.c;
  out.pickedBy = 'vip';
  out.trial = best.ratio < 0.85;
  out.candidates = ranked.map(
    (x) => x.c.source + ':' + Math.round(x.bytes / 1024) + 'KB/' + Math.round(x.ratio * 100) + '%'
  );
  return out;
}

/** 统一解析：网易云直连 → 腾讯 → 洛雪音源脚本 */
async function resolveSong(song, prefer = 'auto', quality = 'standard') {
  // 网易云 privilege 是付费曲判定的依据：
  //   playable=false 说明这首歌在网易云只有付费/会员版本（外链必 404），
  //   那就直接切「全平台比字节数」的强解路径，别在网易云上白等。
  const priv = await neteasePrivilege(song.id).catch(() => null);
  const paidOnly = !!(priv && !priv.playable);
  // 付费曲走强解时，缓存键必须和普通路径分开，否则会互相污染
  const cacheKey = song.id + '|' + prefer + '|' + quality + (paidOnly ? '|paid' : '');
  // 当天已解析过、且地址仍然有效 → 直接用，不再走一遍解析
  const cached = await tryCachedResolve(cacheKey);
  if (cached) return cached;

  const out = { id: song.id, ok: false, source: null, url: null, tried: [], paidOnly };
  const finish = () => {
    // 成功留久一点，失败只留短时间，避免反复重试拖慢
    setCachedResolve(cacheKey, out, out.ok ? 10 * 60e3 : 2 * 60e3);
    return out;
  };
  const tryNE = async () => {
    // 付费曲的外链一定是 /404，不发这个请求
    if (paidOnly) return false;
    let u = await neteaseStreamUrl(song.id);
    let via = 'netease';
    // 直连拿不到（版权 / 风控 / id 被隐藏）→ 用 gdstudio 换一条
    if (!u) {
      const g = await neteaseGdFallback(song.id).catch(() => null);
      if (g && g.url) {
        u = g.url;
        via = 'gdstudio';
      }
    }
    out.tried.push(via === 'gdstudio' ? 'gdstudio' : 'netease');
    if (u) {
      if (out.ok) return false; // 并发竞速：已有结果就不覆盖
      out.ok = true;
      out.source = 'netease';
      out.url = u;
      out.meta = { via };
      return true;
    }
    return false;
  };
  const tryTC = async () => {
    out.tried.push('tencent');
    // 从 QQ 歌单导入的曲目 id 形如 qq_<songmid>，直接按 mid 取地址，
    // 避免按名字重搜串到翻唱（导入的 song 对象里没有 mid 字段，只能从 id 取）
    const qqMid = song.mid || (String(song.id || '').startsWith('qq_') ? String(song.id).slice(3) : '');
    const r = qqMid
      ? (await qqResolveByMid(qqMid, song.name, song.artist)) || (await tencentResolve(song.name, song.artist))
      : await tencentResolve(song.name, song.artist);
    if (r) {
      if (out.ok) return false; // 并发竞速：已有结果就不覆盖
      out.ok = true;
      out.source = 'tencent';
      out.url = r.url;
      out.meta = r;
      return true;
    }
    return false;
  };
  const tryKG = async () => {
    out.tried.push('kugou');
    const r = await kugouResolve(song.name, song.artist);
    if (r) {
      out.ok = true;
      out.source = 'kugou';
      out.url = r.url;
      out.meta = r;
      return true;
    }
    return false;
  };
  const tryKW = async () => {
    out.tried.push('kuwo');
    // 从酷我歌单导入的曲目带 rid，直接取地址，不用再搜
    const kwRid = song.rid || (String(song.id || '').startsWith('kw_') ? String(song.id).slice(3) : '');
    const r = kwRid
      ? (await kuwoResolveByRid(kwRid, song.name, song.artist)) || (await kuwoResolve(song.name, song.artist))
      : await kuwoResolve(song.name, song.artist);
    if (r) {
      out.ok = true;
      out.source = 'kuwo';
      out.url = r.url;
      out.meta = r;
      return true;
    }
    return false;
  };
  // 汽水和番茄共用一套取流逻辑，只是音源名不同
  const tryQISHUI = async () => {
    out.tried.push('qishui');
    const r = await fanqieResolve(song);
    if (r && r.url) {
      out.ok = true;
      out.source = 'qishui';
      out.url = r.url;
      out.meta = r;
      return true;
    }
    return false;
  };
  const tryFANQIE = async () => {
    out.tried.push('fanqie');
    const r = await fanqieResolve(song);
    if (r && r.url) {
      out.ok = true;
      out.source = 'fanqie';
      out.url = r.url;
      out.meta = r;
      return true;
    }
    return false;
  };
  const tryKGT = async () => {
    out.tried.push('kgt');
    const r = await kugouTrackerResolve(song.name, song.artist);
    if (r && r.url) {
      out.ok = true;
      out.source = 'kugou';
      out.url = r.url;
      out.meta = r;
      return true;
    }
    return false;
  };
  const tryBILI = async () => {
    out.tried.push('bilibili');
    const r = await bilibiliResolve(song.name, song.artist);
    if (r) {
      out.ok = true;
      out.source = 'bilibili';
      out.url = r.url;
      out.meta = r;
      return true;
    }
    return false;
  };
  const tryMIGU = async () => {
    out.tried.push('migu');
    const r = await miguResolve(song.name, song.artist);
    if (r) {
      out.ok = true;
      out.source = 'migu';
      out.url = r.url;
      out.meta = r;
      return true;
    }
    return false;
  };
  const tryAUDIUS = async () => {
    out.tried.push('audius');
    const r = await audiusResolve(song.name, song.artist);
    if (r) {
      out.ok = true;
      out.source = 'audius';
      out.url = r.url;
      out.meta = r;
      return true;
    }
    return false;
  };
  const tryACFUN = async () => {
    out.tried.push('acfun');
    const r = await acfunResolve(song.name, song.artist);
    if (r) {
      out.ok = true;
      out.source = 'acfun';
      out.url = r.url;
      out.hls = true;
      out.meta = r;
      return true;
    }
    return false;
  };
  const try5SING = async () => {
    out.tried.push('5sing');
    const r = await fiveSingResolve(song.name, song.artist);
    if (r) {
      out.ok = true;
      out.source = '5sing';
      out.url = r.url;
      out.meta = r;
      return true;
    }
    return false;
  };
  const tryQIANQIAN = async () => {
    out.tried.push('qianqian');
    const r = await qianqianResolve(song.name, song.artist);
    if (r) {
      out.ok = true;
      out.source = '千千';
      out.url = r.url;
      out.meta = r;
      return true;
    }
    return false;
  };
  const tryLX = async (only) => {
    out.tried.push(only || 'scripts');
    const r = await resolveViaSources(song, quality, only);
    if (r) {
      out.ok = true;
      out.source = 'lx';
      out.script = r.script;
      out.quality = r.quality;
      out.url = r.url;
      return true;
    }
    return false;
  };
  /** 把一条「最完整」结果合并进 out */
  const adopt = (best, tag) => {
    out.ok = true;
    out.source = best.source;
    out.url = best.url;
    out.meta = best.meta;
    out.pickedBy = tag;
    out.trial = !!best.trial;
    out.candidates = best.candidates;
    if (Number.isFinite(best.ratio)) out.ratio = best.ratio;
    if (Number.isFinite(best.bytes)) out.bytes = best.bytes;
  };

  try {
    if (prefer === 'vip') {
      // VIP 音源：单独走「全并行 + 完整度择优」
      const best = await resolveVipBest(song, quality);
      if (best.ok) {
        adopt(best, 'vip');
        return finish();
      }
      // 全都拿不到，退回普通自动
      if (!(await tryNE())) await tryTC();
    } else if (prefer === 'gds') {
      // 仅用于测试：只走 gdstudio
      const g = await neteaseGdFallback(song.id).catch(() => null);
      if (g && g.url) {
        out.ok = true;
        out.source = 'gdstudio';
        out.url = g.url;
        return finish();
      }
    } else if (prefer === 'netease') {
      if (!(await tryNE())) await tryTC();
    } else if (prefer === 'kugou') {
      if (!(await tryKG())) if (!(await tryNE())) await tryTC();
    } else if (prefer === 'qishui') {
      if (!(await tryQISHUI())) if (!(await tryNE())) await tryTC();
    } else if (prefer === 'fanqie') {
      if (!(await tryFANQIE())) if (!(await tryNE())) await tryTC();
    } else if (prefer === 'kgt') {
      if (!(await tryKGT())) if (!(await tryNE())) await tryTC();
    } else if (prefer === 'kuwo') {
      if (!(await tryKW())) if (!(await tryNE())) await tryTC();
    } else if (prefer === 'acfun') {
      if (!(await tryACFUN())) if (!(await tryNE())) await tryTC();
    } else if (prefer === 'qianqian') {
      if (!(await tryQIANQIAN())) if (!(await tryNE())) await tryTC();
    } else if (prefer === '5sing') {
      if (!(await try5SING())) if (!(await tryNE())) await tryTC();
    } else if (prefer === 'audius') {
      if (!(await tryAUDIUS())) if (!(await tryNE())) await tryTC();
    } else if (prefer === 'migu') {
      if (!(await tryMIGU())) if (!(await tryNE())) await tryTC();
    } else if (prefer === 'bilibili') {
      if (!(await tryBILI())) if (!(await tryNE())) await tryTC();
    } else if (prefer && prefer !== 'auto') {
      // 指定了某个音源脚本，就只用它
      if (!(await tryLX(prefer))) await tryNE();
    } else {
      // 自动：先把能播的找到，再检查是不是「试听片段」

      // 付费曲（网易云只有会员版）：直接走「全平台并发比字节数」，
      // 串行的 auto 链在付费曲上要么拿到腾讯的 60 秒试听，要么直接失败。
      if (paidOnly) {
        const best = await resolveAnyFull(song, quality);
        if (best && best.ok) {
          adopt(best, 'fullest');
          return finish();
        }
      }

      const deadline = Date.now() + 15000;
      const left = () => Date.now() < deadline;

      /**
       * 加速：网易云和腾讯这两家覆盖最广，先**并发**问，谁先返回用谁。
       * 串行时最坏要等网易云超时（~1s）才轮到腾讯，并发能省掉这段等待。
       */
      const raceFirst = async () => {
        const job = (fn, tag) =>
          (async () => {
            try {
              const ok = await fn();
              return ok ? tag : null;
            } catch {
              return null;
            }
          })();
        return Promise.race([
          job(tryNE, 'ne'),
          job(tryTC, 'tc'),
          new Promise((r) => setTimeout(() => r(null), 4000)), // 兜底：4 秒内没人成功就往下走
        ]);
      };

      // 番茄(fq_) / 汽水(qs_) 分享来的曲目，优先走官方地址
      const _sid = String(song.id || '');
      if (!out.ok && (_sid.startsWith('fq_') || _sid.startsWith('qs_'))) {
        if (!(await tryFANQIE())) await tryQISHUI();
      }

      await raceFirst();

      if (!out.ok && left())
        if (!(await tryKG()) && left())
          if (!(await tryKW()) && left())
            if (!(await tryMIGU()) && left())
              if (!(await try5SING()) && left())
                if (!(await tryQIANQIAN()) && left())
                  if (!(await tryAUDIUS()) && left()) await tryBILI();

      // 腾讯等平台对 VIP 曲常常只给 60~90 秒试听，长度明显短于标称时长。
      // 这种情况下再问几家，按真实字节数挑最长的那条。
      if (out.ok && song.duration > 0) {
        const got = await audioBytes(out.url);
        if (got > 0 && looksTrial(got, song.duration)) {
          const cands = [{ url: out.url, source: out.source, bytes: got, meta: out.meta }];
          // 候选池尽量全，谁完整用谁的
          const more = await Promise.all([
            kuwoTry(song),
            fiveSingTry(song),
            miguTry(song),
            kugouTry(song),
            audiusTry(song),
            qianqianTry(song),
            tencentTry(song),
          ]);
          const sizes = await Promise.all(
            more.map((c) => (c && c.url ? audioBytes(c.url) : Promise.resolve(0)))
          );
          more.forEach((c, i) => {
            if (c && c.url && sizes[i] > 0) cands.push(Object.assign({}, c, { bytes: sizes[i] }));
          });
          let best = cands[0];
          for (const c of cands) if (c.bytes > best.bytes) best = c;
          if (best.bytes > got) {
            out.source = best.source;
            out.url = best.url;
            out.meta = best.meta || best;
            out.pickedBy = 'longest';
          }
          out.trial = looksTrial(best.bytes, song.duration);
          out.candidates = cands.map((c) => c.source + ':' + Math.round(c.bytes / 1024) + 'KB');
        }
      }
    }
  } catch (e) {
    out.error = String(e.message || e);
  }
  if (!out.ok && out.tried.length) out.tried = out.tried.filter(Boolean);
  return finish();
}

/* --------------------------------------------------------------- playlist */

const songCache = new Map(); // id -> song，供 resolve 时复用

const SONG_CACHE_MAX = 4000;
function rememberSongs(songs) {
  for (const s of songs) if (s && s.id) songCache.set(String(s.id), s);
  // 长时间使用后别无限增长
  while (songCache.size > SONG_CACHE_MAX) {
    songCache.delete(songCache.keys().next().value);
  }
}

/* ------------------------------------------------------------------ store */

const DEFAULT_LIBRARY = {
  profile: { nickname: '鲸鱼音乐用户', bio: '', avatar: '' },
  favorites: [],
  playlists: [],
  recent: [],
  settings: {
    theme: 'light',
    quality: 'standard',
    source: 'auto',
    enhance: 'off',
    volume: 0.8,
    vinyl: true,
  },
  stats: { played: 0, seconds: 0 },
  // 会员授权：plan/exp/code 由激活码写入，trialStart 是体验期起点
  license: { plan: 'free', exp: '', code: '', trialStart: 0, activatedAt: 0 },
  invites: [],
  usedCodes: [],
  deviceId: '',
};

let library = null;

function loadLibrary() {
  if (library) return library;
  try {
    const d = readJsonFile(dataFile());
    library = {
      ...structuredClone(DEFAULT_LIBRARY),
      ...d,
      profile: { ...DEFAULT_LIBRARY.profile, ...(d.profile || {}) },
      settings: { ...DEFAULT_LIBRARY.settings, ...(d.settings || {}) },
      stats: { ...DEFAULT_LIBRARY.stats, ...(d.stats || {}) },
      license: { ...DEFAULT_LIBRARY.license, ...(d.license || {}) },
    };
    // 迁移：旧版本收藏可能是 id 字符串
    library.favorites = (library.favorites || []).filter((x) => x && typeof x === 'object');
  } catch {
    library = structuredClone(DEFAULT_LIBRARY);
  }
  ensureDeviceId(library);
  // 首次运行（或从旧版本升级）：从这一刻开始给体验期
  if (!library.license.trialStart) {
    library.license.trialStart = Date.now();
    try {
      saveLibrary();
    } catch {}
  }
  return library;
}

function saveLibrary() {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(dataFile(), JSON.stringify(library, null, 2), 'utf8');
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/* ---------------- 会员：设备号 / 日期 / 回执 ---------------- */

function addDays(dayStr, n) {
  const d = new Date(dayStr + 'T00:00:00');
  d.setDate(d.getDate() + n);
  const p = (x) => String(x).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

/* --------------------------------- 设备指纹 --------------------------------- */

/**
 * 稳定的设备标识：读 Windows 的 MachineGuid（重装软件不变），
 * 失败则退回 hostname + CPU 型号哈希。
 * 结果缓存在「数据目录之外」，清空应用数据也不会变。
 */
function stableDir() {
  const base =
    process.env.WHALE_STABLE_DIR ||
    (process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'WhaleMusic')
      : path.join(os.homedir(), '.whale-music'));
  try {
    fs.mkdirSync(base, { recursive: true });
  } catch {}
  return base;
}

function machineId() {
  const cacheFile = path.join(stableDir(), 'machine-id.txt');
  try {
    const cached = readTextFile(cacheFile).trim();
    if (cached) return cached;
  } catch {}

  let raw = '';
  try {
    const out = require('child_process').execFileSync(
      'reg',
      ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
      { encoding: 'utf8', timeout: 4000, windowsHide: true }
    );
    const m = String(out).match(/MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]{8,})/);
    if (m) raw = m[1];
  } catch {}

  if (!raw) {
    try {
      raw = os.hostname() + '|' + ((os.cpus()[0] || {}).model || '') + '|' + os.arch();
    } catch {
      raw = 'unknown-' + Date.now();
    }
  }

  const id = crypto.createHash('sha256').update(String(raw), 'utf8').digest('hex').slice(0, 12).toUpperCase();
  try {
    fs.writeFileSync(cacheFile, id, 'utf8');
  } catch {}
  return id;
}

/** 已用激活码账本：存在数据目录之外，清空应用数据 / 重装都还在 */
function loadLedger() {
  const f = path.join(stableDir(), 'used-codes.json');
  try {
    const d = readJsonFile(f);
    if (d && Array.isArray(d.codes)) return d;
  } catch {}
  return { machineId: machineId(), codes: [] };
}

function saveLedger(ledger) {
  const f = path.join(stableDir(), 'used-codes.json');
  try {
    if (ledger.codes.length > 500) ledger.codes = ledger.codes.slice(-500);
    fs.writeFileSync(f, JSON.stringify(ledger, null, 2), 'utf8');
  } catch {}
}

/** 这台设备有没有用过这个码 */
function machineUsedCode(fp, sn) {
  const led = loadLedger();
  return led.codes.some((x) => x.fp === fp || (sn && x.sn === sn));
}

function rememberCode(fp, sn, kind) {
  const led = loadLedger();
  led.machineId = machineId();
  led.codes.push({ fp, sn: sn || '', kind: kind || '', at: Date.now() });
  saveLedger(led);
}

function ensureDeviceId(lib) {
  // 硬件级标识：重装应用也不变
  if (!lib.machineId) lib.machineId = machineId();
  if (!lib.deviceId) {
    lib.deviceId = require('crypto').randomBytes(4).toString('hex').toUpperCase();
    try {
      saveLibrary();
    } catch {}
  }
  return lib.deviceId;
}

/** 新人兑邀请码后生成的回执：带一张邀请私钥签的回执凭证，邀请人客户端验签后直接领 30 天 */
function buildReceipt(payload, lib, st) {
  const d = new Date();
  const p2 = (x) => String(x).padStart(2, '0');
  const when =
    d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) +
    ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  const token = license.signReceipt({
    sn: payload.sn || '',
    days: payload.days || 30,
    inviter: payload.name || '',
    dev: lib.machineId || lib.deviceId || '',
  });
  return [
    '【鲸鱼音乐 · 邀请回执】',
    '邀请码流水号：' + (payload.sn || ''),
    '邀请人备注：' + (payload.name || '未填写'),
    '新用户设备号：' + (lib.deviceId || ''),
    '兑换天数：' + (payload.days || 30) + ' 天',
    '激活时间：' + when,
    '当前有效期至：' + (st.exp || ''),
    '回执凭证：' + token,
    '（把整段发给邀请人，邀请人在客户端会员页粘贴，校验通过后直接到账 30 天）',
  ].join('\n');
}
/* --------------------------------------------------------------- api routes */

/** 搜索接口只给 picId、不给图床地址，用歌曲详情把封面补齐 */
async function fillSongPics(songs) {
  const missing = songs.filter((s) => !s.pic).map((s) => s.id);
  if (!missing.length) return songs;
  for (let i = 0; i < missing.length; i += 40) {
    const chunk = missing.slice(i, i + 40);
    try {
      const d = await ne(`/api/song/detail/?ids=[${chunk.join(',')}]`);
      const map = new Map((d?.songs || []).map((t) => [String(t.id), neSong(t)]));
      for (const s of songs) {
        const full = map.get(String(s.id));
        if (!full) continue;
        if (!s.pic) s.pic = full.pic;
        if (!s.album) s.album = full.album;
        if (!s.duration) s.duration = full.duration;
        if (s.fee == null) s.fee = full.fee;
      }
    } catch {
      /* 补图失败不影响播放 */
    }
  }
  return songs;
}

async function apiSearch(q, limit = 40) {
  const d = await ne(`/api/search/get?s=${encodeURIComponent(q)}&type=1&limit=${limit}&offset=0`);
  const songs = (d?.result?.songs || []).map(neSong).filter(Boolean);
  await fillSongPics(songs);
  rememberSongs(songs);
  return { songs, total: d?.result?.songCount || songs.length };
}

async function apiPlaylist(id) {
  const d = await ne(`/api/playlist/detail?id=${encodeURIComponent(id)}`);
  const p = d?.result || d?.playlist;
  if (!p) throw new Error('歌单加载失败或为空');
  const songs = (p.tracks || []).map(neSong).filter(Boolean);
  await fillSongPics(songs);
  rememberSongs(songs);
  return {
    id: String(p.id),
    name: p.name || '歌单',
    cover: p.coverImgUrl || p.picUrl || '',
    desc: p.description || p.copywriter || '',
    creator: p.creator?.nickname || '网易云音乐',
    creatorAvatar: p.creator?.avatarUrl || '',
    playCount: p.playCount || 0,
    trackCount: p.trackCount || songs.length,
    updateTime: p.updateTime || 0,
    songs,
  };
}

async function apiToplist() {
  const d = await ne(`/api/toplist`);
  const list = (d?.list || []).map((x) => ({
    id: String(x.id),
    name: x.name,
    cover: x.coverImgUrl || '',
    updateFrequency: x.updateFrequency || '',
  }));
  return { list: list.length ? list : FALLBACK_CHARTS };
}

const FALLBACK_CHARTS = [
  { id: '3778678', name: '云音乐热歌榜', cover: '', updateFrequency: '每周更新' },
  { id: '3779629', name: '云音乐新歌榜', cover: '', updateFrequency: '每周更新' },
  { id: '19723756', name: '飙升榜', cover: '', updateFrequency: '每天更新' },
  { id: '2884035', name: '原创榜', cover: '', updateFrequency: '每周更新' },
];

async function apiPersonalized(limit = 12) {
  const d = await ne(`/api/personalized/playlist?limit=${limit}`);
  return {
    list: (d?.result || []).map((x) => ({
      id: String(x.id),
      name: x.name,
      cover: x.picUrl || x.coverImgUrl || '',
      playCount: x.playCount || 0,
      copywriter: x.copywriter || '',
    })),
  };
}

async function apiSongDetail(ids) {
  let d = null;
  // 偶尔网络抖动会拿到空结果，重试一次再放弃，避免把「空」缓存 60 秒
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      d = await ne(`/api/song/detail/?ids=[${ids.map(encodeURIComponent).join(',')}]`);
      if (d && Array.isArray(d.songs) && d.songs.length) break;
    } catch {
      if (attempt === 1) throw new Error('song detail failed');
    }
  }
  const songs = ((d && d.songs) || []).map(neSong).filter(Boolean);
  rememberSongs(songs);
  return { songs };
}

/* ---------------- 歌词兜底（酷狗 / QQ / gdstudio） ---------------- */

/** 酷狗歌词：先搜候选，再下 base64 的 LRC */
async function kugouLyricByHash(hash) {
  if (!hash) return '';
  try {
    const a = await fetch('http://krcs.kugou.com/search?ver=1&man=yes&client=mobi&hash=' + encodeURIComponent(hash), {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(12000),
    });
    const aj = await a.json();
    const cand = (aj && aj.candidates) || [];
    if (!cand.length) return '';
    const c = cand[0];
    const b = await fetch(
      'http://lyrics.kugou.com/download?ver=1&client=pc&id=' + c.id + '&accesskey=' + encodeURIComponent(c.accesskey) + '&fmt=lrc&charset=utf8',
      { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(12000) }
    );
    const bj = await b.json();
    if (!bj || !bj.content) return '';
    return Buffer.from(bj.content, 'base64').toString('utf8') || '';
  } catch {
    return '';
  }
}

/** QQ 歌词：按 songmid 取 */
async function qqLyricByMid(mid) {
  if (!mid) return '';
  try {
    const r = await fetch(
      'https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=' + encodeURIComponent(mid) + '&format=json&nobase64=1',
      { headers: { 'User-Agent': UA, Referer: 'https://y.qq.com/' }, signal: AbortSignal.timeout(12000) }
    );
    const j = await r.json();
    return String((j && j.lyric) || '').replace(/&#(\d+);/g, (_, d) => String.fromCharCode(d));
  } catch {
    return '';
  }
}

/** gdstudio 兜底：按网易云 id 取 */
async function gdstudioLyric(id) {
  if (!id) return '';
  try {
    const r = await fetch(
      'https://music-api.gdstudio.xyz/api.php?types=lyric&source=netease&id=' + encodeURIComponent(id),
      { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(12000) }
    );
    const j = await r.json();
    return String((j && j.lyric) || '');
  } catch {
    return '';
  }
}

/**
 * 按曲目 id 找歌词：先网易云，空的再按前缀走对应平台。
 * kg_<hash> → 酷狗；qq_<mid> → QQ；其它当网易云 id 试 gdstudio。
 */
async function lyricFallback(id) {
  const sid = String(id || '');
  if (sid.startsWith('kg_')) return await kugouLyricByHash(sid.slice(3));
  if (sid.startsWith('qq_')) return await qqLyricByMid(sid.slice(3));
  if (/^\d+$/.test(sid)) return await gdstudioLyric(sid);
  return '';
}

async function apiLyric(id) {
  const d = await ne(`/api/song/lyric?id=${encodeURIComponent(id)}&lv=-1&kv=-1&tv=-1`);
  let lrc = d?.lrc?.lyric || '';
  let fallbackFrom = '';
  // 网易云没歌词（QQ / 酷狗导入的曲目、冷门曲）→ 按来源平台兜底
  if (!lrc.trim()) {
    const f = await lyricFallback(id).catch(() => '');
    if (f && f.trim()) {
      lrc = f;
      fallbackFrom = String(id).startsWith('kg_') ? 'kugou' : String(id).startsWith('qq_') ? 'qq' : 'gdstudio';
    }
  }
  return {
    lrc,
    tlyric: d?.tlyric?.lyric || '',
    klyric: d?.klyric?.lyric || '',
    from: fallbackFrom || 'netease',
  };
}

/* ------------------------------------------------- 歌词翻译 / AI 陪聊 */

/** 语言识别：只对「非中文」的歌词做翻译 */
function detectLyricLang(text) {
  const t = String(text || '');
  if (/[\uAC00-\uD7AF\u1100-\u11FF]/.test(t)) return 'ko'; // 韩文
  if (/[\u0400-\u04FF]/.test(t)) return 'ru'; // 俄文
  if (/[\u3040-\u30FF]/.test(t)) return 'ja'; // 日文假名
  const han = (t.match(/[\u4E00-\u9FFF]/g) || []).length;
  const latin = (t.match(/[A-Za-z]/g) || []).length;
  // 汉字占比低、拉丁字母占主导 → 英文
  if (latin > 0 && latin > han * 2) return 'en';
  return ''; // 中文或判断不出
}

const LANG_NAME = { en: '英文', ja: '日文', ko: '韩文', ru: '俄文' };

/** AI 配置（存在 library 里，只在本机） */
function aiConfig() {
  const lib = loadLibrary();
  const ai = lib.ai || {};
  return {
    key: String(ai.key || '').trim(),
    base: String(ai.base || 'https://api.deepseek.com/v1').trim().replace(/\/+$/, ''),
    model: String(ai.model || 'deepseek-chat').trim(),
    enabled: !!ai.enabled,
  };
}

/** 调 OpenAI 兼容的 chat/completions */
async function aiChat(messages, opts = {}) {
  // 注意：这里不校验会员——歌词翻译也要走这条路。
  // 「AI 陪伴」的会员限制放在 /api/ai/chat 路由上。
  const cfg = aiConfig();
  if (!cfg.key) throw new Error('NO_AI_KEY');
  const url = cfg.base + '/chat/completions';
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + cfg.key,
    },
    body: JSON.stringify({
      model: cfg.model,
      messages,
      temperature: opts.temperature ?? 0.8,
      max_tokens: opts.maxTokens ?? 400,
      stream: false,
    }),
    signal: AbortSignal.timeout(opts.timeout ?? 45000),
  });
  const text = await r.text();
  if (!r.ok) {
    let msg = text.slice(0, 200);
    try {
      const j = JSON.parse(text);
      msg = (j.error && (j.error.message || j.error)) || msg;
    } catch {}
    throw new Error('AI_HTTP_' + r.status + ': ' + msg);
  }
  const j = JSON.parse(text);
  const out = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
  if (!out) throw new Error('AI_EMPTY');
  return String(out).trim();
}

/** MyMemory 兜底翻译（免费、无需 Key，有每日额度） */
async function myMemoryTranslate(text, from, to = 'zh-CN') {
  const pair = (from || 'en') + '|' + to;
  const u = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text.slice(0, 480)) + '&langpair=' + encodeURIComponent(pair);
  const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
  const j = await r.json();
  const out = j && j.responseData && j.responseData.translatedText;
  if (!out || /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(out)) return '';
  return String(out);
}

/**
 * 翻译整段歌词，返回与输入等长的数组（对不齐的行留空，避免时间轴错位）。
 *
 * 有 AI Key 时一次请求翻完；没有就退回 MyMemory。
 * MyMemory 逐行翻太慢（40 行要 30 秒以上，必然超时），所以按 ~420 字符分块，
 * 块内用换行连接，翻完再按换行切回来。
 */
async function translateLyricLines(lines, lang) {
  const cfg = aiConfig();

  if (cfg.key) {
    try {
      const joined = lines.join('\n');
      const prompt =
        '把下面这段' + (LANG_NAME[lang] || '') + '歌词逐行翻译成简体中文。' +
        '要求：只输出译文，行数必须与原文完全一致，不要编号、不要解释、不要合并或拆分句子。\n\n' + joined;
      const out = await aiChat(
        [
          { role: 'system', content: '你是歌词翻译助手，输出严格逐行对应。' },
          { role: 'user', content: prompt },
        ],
        { temperature: 0.3, maxTokens: 2000, timeout: 60000 }
      );
      const arr = out.split(/\r?\n/).map((x) => x.trim());
      if (arr.length === lines.length) return arr;
    } catch {
      // AI 失败就继续走 MyMemory
    }
  }

  // ---- MyMemory 分块翻译 ----
  const out = new Array(lines.length).fill('');
  const deadline = Date.now() + 25000;

  // 把行打包成若干块，每块字符数 ≤ 420
  const chunks = [];
  let cur = [];
  let curLen = 0;
  for (let i = 0; i < lines.length; i++) {
    const add = lines[i].length + 1;
    if (curLen + add > 420 && cur.length) {
      chunks.push(cur);
      cur = [];
      curLen = 0;
    }
    cur.push(i);
    curLen += add;
  }
  if (cur.length) chunks.push(cur);

  for (const chunk of chunks) {
    if (Date.now() > deadline) break;
    const text = chunk.map((i) => lines[i] || ' ').join('\n');
    let translated = '';
    try {
      translated = await myMemoryTranslate(text, lang);
    } catch {
      translated = '';
    }
    if (!translated) continue;
    const parts = translated.split(/\r?\n/);
    // 行数对不上：宁可这一块不翻，也不要错位
    if (parts.length !== chunk.length) continue;
    chunk.forEach((idx, k) => {
      out[idx] = String(parts[k] || '').trim();
    });
  }
  return out;
}

/* ------------------------------------------------- 番茄 / 汽水分享链接 */

/**
 * 汽水/番茄分享页解析。
 *
 * 为什么只做链接解析、不做音源：
 *   它的搜索接口和播放地址都在 App 侧，需要 X-Gorgon/X-Helios 一类签名，
 *   音频还是 spade_a 加密的（要 AES-CTR 解密）。这些随时会变，硬接进来必然常年失效。
 *   而分享页是 SSR 的，稳定、无签名，能拿到歌名歌手 —— 拿这些去现有音源播放，
 *   用户要的效果（把番茄的歌听上）是一样的。
 */
// 汽水：qishui.com / music.douyin.com/qishui；番茄：带 fanqie 的域名
const QISHUI_HOST = /(qishui\.com|music\.douyin\.com\/qishui)/i;
const FANQIE_HOST = /fanqie/i;

/** 判断分享链接属于哪个平台：'qishui' | 'fanqie' | '' */
function sharePlatformOf(raw) {
  const t = String(raw || '');
  if (QISHUI_HOST.test(t)) return 'qishui';
  if (FANQIE_HOST.test(t)) return 'fanqie';
  return '';
}

function isFanqieLink(raw) {
  return !!sharePlatformOf(raw);
}

/** 解码 HTML 实体（页面里的 &#x27; 之类） */
function decodeEntities(str) {
  return String(str || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}

/** 从页面里挑出「歌名 - 歌手」信息 */
function parseFanqieTrack(html) {
  const og = decodeEntities(
    (html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/) || [])[1] || ''
  );
  // 有的页面用 og:description，有的只有 name="description"
  const desc = decodeEntities(
    (html.match(/<meta[^>]+(?:property|name)="(?:og:)?description"[^>]+content="([^"]*)"/) || [])[1] || ''
  );
  // og:title 形如 《小半》@汽水音乐
  let name = (og.match(/《(.+?)》/) || [])[1] || og.replace(/@汽水音乐.*$/, '').trim();
  let artist = '';
  // desc 形如 「汽水音乐为您提供陈粒小半歌曲、小半下载…」
  const m = desc.match(/为您提供(.+?)歌曲/);
  if (m && name) {
    const blob = m[1];
    const idx = blob.lastIndexOf(name);
    if (idx > 0) artist = blob.slice(0, idx).trim();
    else if (blob && !blob.includes(name)) artist = blob.replace(name, '').trim();
  }
  return { name: name || '', artist };
}

/** 歌单分享页：一堆 <p>歌名</p> + <p>歌手 • 专辑</p> */
function parseFanqiePlaylist(html) {
  const listName =
    ((html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/) || [])[1] || '').replace(/@汽水音乐.*$/, '').trim() ||
    '番茄歌单';

  // 把 <p> 文本按顺序取出来，再两两配对
  const ps = [...html.matchAll(/<p[^>]*>([^<]{1,80})<\/p>/g)].map((m) => m[1].trim()).filter(Boolean);
  const songs = [];
  const seen = new Set();
  for (let i = 0; i < ps.length; i++) {
    const cur = ps[i];
    const next = ps[i + 1] || '';
    // 下一行是「歌手 • 专辑」这种格式时，当前行才是歌名
    if (!/[•·]/.test(next)) continue;
    const artist = decodeEntities(next.split(/[•·]/)[0]).trim();
    const name = decodeEntities(cur).replace(/^\d+[.、\s]+/, '').trim();
    if (!name || name.length > 60) continue;
    const key = (name + '|' + artist).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    songs.push({ name, artist });
    i++; // 跳过已用作歌手信息的那行
  }
  return { name: listName, songs };
}

/** 主入口：解析一个番茄/汽水分享链接 */
async function fanqieShare(raw) {
  let url = String(raw || '').trim();
  if (!/^https?:/i.test(url)) url = 'https://' + url;
  const headers = {
    'User-Agent':
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1',
    Accept: 'text/html,application/xhtml+xml',
  };

  let r = await fetch(url, { headers, signal: AbortSignal.timeout(20000), redirect: 'follow' });
  let html = await r.text();
  const finalUrl = r.url || url;

  // 短链可能先跳到店铺页/下载页，再跳一次到分享页
  if (html.length < 3000 || !/og:title/.test(html)) {
    const m = html.match(/https?:\/\/[^"'\s]*(?:qishui|douyin)[^"'\s]*/i);
    if (m) {
      try {
        const r2 = await fetch(m[0], { headers, signal: AbortSignal.timeout(20000), redirect: 'follow' });
        html = await r2.text();
      } catch {}
    }
  }

  const isPlaylist = /playlist_id|\/playlist/i.test(finalUrl) || /歌单/.test(html.slice(0, 4000));
  if (isPlaylist) {
    const pl = parseFanqiePlaylist(html);
    const platform = sharePlatformOf(finalUrl) || sharePlatformOf(url) || 'fanqie';
    if (pl.songs.length) return { ok: true, kind: 'playlist', platform, name: pl.name, songs: pl.songs };
    const one = parseFanqieTrack(html);
    if (one.name) return { ok: true, kind: 'track', songs: [one], name: one.name };
    return { ok: false, error: 'EMPTY_PLAYLIST' };
  }

  const t = parseFanqieTrack(html);
  if (!t.name) return { ok: false, error: 'NO_META' };
  // 记下 track_id，配了凭证时就能直接拿汽水的官方音频
  const tid = (finalUrl.match(/track_id=(\d+)/) || [])[1] || '';
  if (tid) t.trackId = tid;
  const platform = sharePlatformOf(finalUrl) || sharePlatformOf(url) || 'fanqie';
  return { ok: true, kind: 'track', platform, name: t.name, songs: [t] };
}

/* ------------------------------------------------- 番茄 / 汽水音源 */

const FANQIE_UA = 'LunaPC/3.4.0(388267242)';

/** 读用户填的汽水凭证（存 library.qishui） */
function qishuiCreds() {
  const lib = loadLibrary();
  const q = lib.qishui || {};
  return {
    deviceId: String(q.deviceId || '').trim(),
    cookie: String(q.cookie || '').trim(),
    helios: String(q.helios || '').trim(),
    medusa: String(q.medusa || '').trim(),
  };
}

function qishuiReady() {
  const c = qishuiCreds();
  return !!(c.deviceId && c.cookie && c.helios && c.medusa);
}

/**
 * 按 track_id 取汽水的真实音频地址。
 *
 * 两步：先拿 url_player_info，再取 PlayInfoList 里的 MainPlayUrl。
 * 没配凭证或凭证过期时，track_v2 会返回 200 + 空响应 —— 这里直接判定失败。
 */
async function qishuiTrackAudio(trackId) {
  const c = qishuiCreds();
  if (!c.deviceId || !c.cookie || !c.helios || !c.medusa) {
    const e = new Error('FANQIE_NO_CREDS');
    throw e;
  }

  const query = {
    aid: '386088',
    app_name: 'luna_pc',
    region: 'cn',
    geo_region: 'cn',
    os_region: 'cn',
    sim_region: '',
    device_id: c.deviceId,
    cdid: '',
    iid: '3717874987061322',
    version_name: '3.4.0',
    version_code: '30040000',
    channel: 'ug',
    build_mode: 'master',
    network_carrier: '',
    ac: 'wifi',
    tz_name: 'Asia/Shanghai',
    resolution: '',
    device_platform: 'windows',
    device_type: 'Windows',
    os_version: 'Windows 11 Pro',
    fp: c.deviceId,
  };

  const url = 'https://api.qishui.com/luna/pc/track_v2?' + new URLSearchParams(query).toString();
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      'User-Agent': FANQIE_UA,
      'Content-Type': 'application/json; charset=utf-8',
      'x-helios': c.helios,
      'x-medusa': c.medusa,
      Cookie: c.cookie,
    },
    body: JSON.stringify({
      media_type: 'track',
      queue_type: 'favorite_track_playlist',
      scene_name: 'undefined',
      track_id: String(trackId),
    }),
    signal: AbortSignal.timeout(15000),
  });

  const text = await r.text();
  if (!text) return null; // 签名/凭证不通过时就是空响应
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    return null;
  }

  const info = j && j.track_player && j.track_player.url_player_info;
  if (!info) return null;

  const pr = await fetch(info, { headers: { 'User-Agent': FANQIE_UA }, signal: AbortSignal.timeout(15000) });
  const ptext = await pr.text();
  if (!ptext) return null;
  let pj;
  try {
    pj = JSON.parse(ptext);
  } catch {
    return null;
  }

  const list = pj && pj.Result && pj.Result.Data && pj.Result.Data.PlayInfoList;
  if (!Array.isArray(list) || !list.length) return null;
  const audio = list[0];
  const audioUrl = audio.MainPlayUrl || audio.BackupPlayUrl;
  if (!audioUrl) return null;

  const track = j.track || {};
  const cover = (() => {
    const img = track.album && track.album.url_cover;
    const base = img && img.urls && img.urls.find(Boolean);
    if (!base) return '';
    if (!img.uri) return base;
    return base + (base.endsWith('/') ? '' : '/') + img.uri + '~' + img.template_prefix + '-crop-center:720:720.jpg';
  })();

  return {
    url: audioUrl,
    name: track.name || '',
    artist: ((track.artists || [])[0] || {}).name || '',
    album: (track.album || {}).name || '',
    cover,
    playAuth: audio.PlayAuth || '',
    playAuthId: audio.PlayAuthID || '',
  };
}

/**
 * 解析链里的一环：fq_（番茄）/ qs_（汽水）前缀才走这里。
 * 两者的曲库和接口是同一套，区别只在用户是从哪个 App 分享过来的。
 */
async function fanqieResolve(song) {
  const id = String((song && song.id) || '');
  const isFq = id.startsWith('fq_');
  const isQs = id.startsWith('qs_');
  if (!isFq && !isQs) return null;
  const trackId = id.slice(3);
  if (!/^\d{6,}$/.test(trackId)) return null;
  if (!qishuiReady()) return null;
  try {
    const r = await qishuiTrackAudio(trackId);
    if (!r || !r.url) return null;
    return r;
  } catch {
    return null;
  }
}

async function apiComments(id, limit = 20, offset = 0) {
  const d = await ne(
    `/api/v1/resource/comments/R_SO_4_${encodeURIComponent(id)}?limit=${limit}&offset=${offset}`
  );
  const shape = (c) => ({
    id: c.commentId,
    user: c.user?.nickname || '匿名用户',
    avatar: c.user?.avatarUrl || '',
    content: c.content || '',
    time: c.time || 0,
    liked: c.likedCount || 0,
    replied: c.beReplied?.[0]
      ? { user: c.beReplied[0].user?.nickname || '', content: c.beReplied[0].content || '' }
      : null,
  });
  return {
    hot: (d?.hotComments || []).map(shape),
    list: (d?.comments || []).map(shape),
    total: d?.total || 0,
    more: d?.more || false,
  };
}

/* ------------------------------------------------------------------ server */

function serveFile(res, filePath, req) {
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || "application/octet-stream";

  // SEA：渲染层与图片都在内嵌资源里，直接从内存发
  if (IS_SEA) {
    const rel = path.relative(ROOT, filePath).split(path.sep).join("/");
    const buf = seaAsset(rel);
    if (buf) {
      res.writeHead(200, { "Content-Type": type, "Content-Length": buf.length, "Cache-Control": "no-store" });
      if (req.method === "HEAD") return res.end();
      return res.end(buf);
    }
  }

  // 桌面版把 app 打进了 asar：asar 上的 stat/createReadStream 会让响应挂住，
  // 这里整读后一次写出（文件都不大，渲染层最大 400KB）
  if (filePath.includes("app.asar" + path.sep)) {
    try {
      const buf = fs.readFileSync(filePath);
      res.writeHead(200, { "Content-Type": type, "Content-Length": buf.length, "Cache-Control": "no-store" });
      if (req.method === "HEAD") return res.end();
      return res.end(buf);
    } catch {
      return send(res, 404, "Not Found");
    }
  }

  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, "Not Found");
    res.writeHead(200, {
      "Content-Type": type,
      "Content-Length": st.size,
      "Cache-Control": "no-store",
    });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}

function safeJoin(base, target) {
  const p = path.normalize(path.join(base, target));
  const root = base.endsWith(path.sep) ? base : base + path.sep;
  // 用分隔符兜底，避免 "renderer-xxx" 这种兄弟目录被 startsWith 误判
  if (p !== base && !p.startsWith(root)) return null;
  return p;
}

/** 只允许代理这些音源域名，避免本地服务被当成任意 URL 的代理 */const MEDIA_HOSTS = [
  'music.126.net',
  'music.163.com',
  '126.net',
  'qqmusic.qq.com',
  'qq.com',
  'y.qq.com',
  'kugou.com',
  'kgimg.com',
  'kuwo.cn',
  'kwcdn.kuwo.cn',
  'bilivideo.com',
  'bilivideo.cn',
  'bilibili.com',
  'hdslb.com',
  'migu.cn',
  'migu.com',
  'audius.co',
  'dmhmusic.com',
  '91q.com',
  'taihe.com',
  'acfun.cn',
  'acfun.com',
];

/* 音源脚本给出的地址可能不在白名单域名里，解析成功时临时放行 */
const resolvedUrls = new Map();
function markResolved(url) {
  if (!url) return;
  resolvedUrls.set(url, Date.now() + 30 * 60e3);
  if (resolvedUrls.size > 500) {
    const now = Date.now();
    for (const [k, v] of resolvedUrls) if (v < now || resolvedUrls.size > 500) resolvedUrls.delete(k);
  }
}
function isResolved(url) {
  const exp = resolvedUrls.get(url);
  return !!exp && exp > Date.now();
}

function isAllowedMedia(raw) {
  try {
    const u = new URL(raw);
    if (!/^https?:$/.test(u.protocol)) return false;
    // 禁止指向本机/内网，防止被当作跳板
    if (/^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|\[?::1)/i.test(u.hostname)) return false;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(u.hostname)) return false;
    return MEDIA_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith('.' + h));
  } catch {
    return false;
  }
}

/** 音频代理：带 Range 支持 + CORS，便于 Web Audio 做 7.1.4 虚拟音道 */
async function proxyAudio(req, res, target) {
  const range = req.headers.range;
  // B 站 CDN 校验 Referer，其它音源用网易云即可
  const refHost = (() => {
    try {
      return new URL(target).hostname;
    } catch {
      return '';
    }
  })();
  const isBili = /bilivideo|bilibili|hdslb/i.test(refHost);
  const isMigu = /migu\.(cn|com)$/i.test(refHost);
  const referer = isBili ? 'https://www.bilibili.com/' : isMigu ? 'https://music.migu.cn/' : NE + '/';
  const agent = isMigu
    ? 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
    : UA;
  const headers = { 'User-Agent': agent, Referer: referer };
  if (range) headers.Range = range;
  let upstream;
  try {
    upstream = await fetch(target, { headers, signal: AbortSignal.timeout(20000) });
  } catch (e) {
    return send(res, 502, 'upstream error: ' + e.message);
  }
  if (res.writableEnded || res.destroyed) {
    try {
      await upstream.body?.cancel();
    } catch {}
    return;
  }
  // 客户端 seek/关窗会直接断开连接，这里必须吞掉写入错误，否则会变成未捕获异常
  res.on('error', () => {});
  const outHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  };
  for (const k of ['content-type', 'content-length', 'content-range']) {
    const v = upstream.headers.get(k);
    if (v) outHeaders[k] = v;
  }
  if (!outHeaders['content-type']) outHeaders['content-type'] = 'audio/mpeg';
  res.writeHead(upstream.status, outHeaders);
  try {
    const reader = upstream.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (res.destroyed || res.writableEnded) {
        try {
          await reader.cancel();
        } catch {}
        break;
      }
      if (!res.write(Buffer.from(value))) {
        await new Promise((r) => {
          res.once('drain', r);
          res.once('close', r);
        });
      }
    }
  } catch {
    /* 客户端 seek 会中断连接，忽略 */
  }
  if (!res.writableEnded && !res.destroyed) res.end();
}

/** 封面拿不到时返回的占位图（内联 SVG，不额外发请求） */
const COVER_PLACEHOLDER =
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300">' +
  '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
  '<stop offset="0" stop-color="#e8f0ff"/><stop offset="1" stop-color="#cddcff"/></linearGradient></defs>' +
  '<rect width="300" height="300" fill="url(#g)"/>' +
  '<g fill="none" stroke="#8aa6dd" stroke-width="6" opacity="0.85">' +
  '<circle cx="150" cy="150" r="52"/><circle cx="150" cy="150" r="14"/>' +
  '</g><text x="150" y="238" font-size="18" fill="#8aa6dd" text-anchor="middle" font-family="sans-serif">鲸鱼音乐</text>' +
  '</svg>';

function sendPlaceholderImage(res) {
  const buf = Buffer.from(COVER_PLACEHOLDER, 'utf8');
  res.writeHead(200, {
    'Content-Type': 'image/svg+xml; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'public, max-age=600',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(buf);
}

async function proxyImage(req, res, target, size) {
  const headers = { 'User-Agent': UA, Referer: 'https://music.163.com/' };
  try {
    const up = await fetch(target, { headers, signal: AbortSignal.timeout(15000) });
    if (!up.ok) return sendPlaceholderImage(res);
    const ctype = up.headers.get('content-type') || '';
    // 有些源会用 200 返回 HTML 错误页，别当图片发出去
    if (ctype && !/^image\//i.test(ctype)) return sendPlaceholderImage(res);
    const buf = Buffer.from(await up.arrayBuffer());
    if (!buf.length) return sendPlaceholderImage(res);
    res.writeHead(200, {
      'Content-Type': ctype || 'image/jpeg',
      'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=86400',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(buf);
  } catch {
    sendPlaceholderImage(res);
  }
}

async function handleApi(req, res, u) {
  const p = u.pathname;
  const q = (k, d = '') => u.searchParams.get(k) ?? d;

  try {
    switch (p) {
      case '/api/health':
        return sendJSON(res, { ok: true, app: 'whale-music-desktop', version: '2.1.0' });

      case '/api/search': {
        const kw = q('kw').trim();
        if (!kw) return sendJSON(res, { songs: [], total: 0 });
        return sendJSON(res, await cached('s:' + kw, 5 * 60e3, () => apiSearch(kw)));
      }

      case '/api/playlist':
        return sendJSON(res, await cached('p:' + q('id'), 5 * 60e3, () => apiPlaylist(q('id'))));

      case '/api/toplist':
        return sendJSON(res, await cached('top', 30 * 60e3, () => apiToplist()));

      case '/api/personalized':
        return sendJSON(
          res,
          await cached('pers', 30 * 60e3, () => apiPersonalized(Number(q('limit', '12'))))
        );

      case '/api/song':
        return sendJSON(res, await apiSongDetail(q('ids').split(',').filter(Boolean)));

      case '/api/lyric':
        return sendJSON(res, await cached('l:' + q('id'), 60 * 60e3, () => apiLyric(q('id'))));

      case '/api/lyric/trans': {
        const id = q('id');
        const lang = q('lang') || '';
        const force = q('force') === '1';
        const d = await cached('l:' + id, 60 * 60e3, () => apiLyric(id));
        if (d.tlyric && !force) {
          return sendJSON(res, { ok: true, source: 'netease', lines: [] });
        }
        const rows = String(d.lrc || '')
          .split(/\r?\n/)
          .map((x) => (x.match(/\[(\d+:\d+(?:[.:]\d+)?)\]\s*(.*)$/) || [, '', ''])[2].trim())
          .filter((x) => x);
        const guess = lang || detectLyricLang(rows.join(' '));
        if (!guess) return sendJSON(res, { ok: false, error: 'NOT_FOREIGN' });
        const key = 'tr:' + id + ':' + guess;
        const lines = await cached(key, 7 * 24 * 3600e3, async () => {
          try {
            return await translateLyricLines(rows, guess);
          } catch (e) {
            return { error: String(e.message || e) };
          }
        });
        if (lines && lines.error) return sendJSON(res, { ok: false, error: lines.error });
        return sendJSON(res, { ok: true, lang: guess, langName: LANG_NAME[guess] || '', lines });
      }

      case '/api/kugou/creds': {
        if (req.method === 'POST') {
          const body = await readJSON(req);
          const lib = loadLibrary();
          lib.kugou = lib.kugou || {};
          if (typeof body.cookie === 'string') {
            lib.kugou.cookie = body.cookie.trim();
            // 粘整段 Cookie 时自动抠出 userid/token，省得用户手填
            const parsed = parseKugouCookie(lib.kugou.cookie);
            if (parsed.userid) lib.kugou.userid = parsed.userid;
            if (parsed.token) lib.kugou.token = parsed.token;
          }
          if (typeof body.userid === 'string') lib.kugou.userid = body.userid.trim();
          if (typeof body.token === 'string') lib.kugou.token = body.token.trim();
          saveLibrary();
          const c = kugouCreds();
          return sendJSON(res, {
            ok: true,
            ready: !!(c.userid && c.token),
            userid: c.userid,
            hasToken: !!c.token,
            hasCookie: !!c.cookie,
          });
        }
        const c = kugouCreds();
        return sendJSON(res, {
          ok: true,
          ready: !!(c.userid && c.token),
          userid: c.userid,
          hasToken: !!c.token,
          hasCookie: !!c.cookie,
        });
      }

      case '/api/qishui/creds': {
        if (req.method === 'POST') {
          const body = await readJSON(req);
          const lib = loadLibrary();
          lib.qishui = lib.qishui || {};
          for (const k of ['deviceId', 'cookie', 'helios', 'medusa']) {
            if (typeof body[k] === 'string') lib.qishui[k] = body[k].trim();
          }
          saveLibrary();
          // 存完立刻试一次，让用户知道凭证是否有效
          let test = 'skipped';
          const tid = String(body.testTrackId || '').trim();
          if (tid && qishuiReady()) {
            try {
              const r = await qishuiTrackAudio(tid);
              test = r && r.url ? 'ok' : 'fail';
            } catch {
              test = 'fail';
            }
          }
          return sendJSON(res, { ok: true, ready: qishuiReady(), test });
        }
        const c = qishuiCreds();
        return sendJSON(res, {
          ok: true,
          ready: qishuiReady(),
          deviceId: c.deviceId,
          hasCookie: !!c.cookie,
          hasHelios: !!c.helios,
          hasMedusa: !!c.medusa,
          cookieMask: c.cookie ? c.cookie.slice(0, 6) + '****' + c.cookie.slice(-4) : '',
        });
      }

      case '/api/share/resolve': {
        const url = q('url');
        if (!url) return sendJSON(res, { ok: false, error: 'NO_URL' });
        if (!isFanqieLink(url)) return sendJSON(res, { ok: false, error: 'UNSUPPORTED_HOST' });
        try {
          const out = await fanqieShare(url);
          return sendJSON(res, out);
        } catch (e) {
          return sendJSON(res, { ok: false, error: 'PARSE_FAILED: ' + String(e.message || e).slice(0, 80) });
        }
      }

      case '/api/ai/config': {
        if (req.method === 'POST') {
          const body = await readJSON(req);
          const lib = loadLibrary();
          lib.ai = lib.ai || {};
          // 只接受白名单字段，避免前端误传把配置写坏
          if (typeof body.key === 'string') lib.ai.key = body.key.trim();
          if (typeof body.base === 'string') lib.ai.base = body.base.trim();
          if (typeof body.model === 'string') lib.ai.model = body.model.trim();
          if (typeof body.enabled === 'boolean') lib.ai.enabled = body.enabled;
          saveLibrary();
          const cfg = aiConfig();
          return sendJSON(res, { ok: true, hasKey: !!cfg.key, base: cfg.base, model: cfg.model, enabled: cfg.enabled });
        }
        const cfg = aiConfig();
        // 不回传明文 Key，只告诉前端「有没有配」
        return sendJSON(res, {
          ok: true,
          pro: license.status(loadLibrary().license).pro,
          hasKey: !!cfg.key,
          keyMask: cfg.key ? cfg.key.slice(0, 4) + '****' + cfg.key.slice(-4) : '',
          base: cfg.base,
          model: cfg.model,
          enabled: cfg.enabled,
        });
      }

      case '/api/ai/chat': {
        if (req.method !== 'POST') return sendJSON(res, { ok: false, error: 'POST_ONLY' });
        if (!license.status(loadLibrary().license).pro) {
          return sendJSON(res, { ok: false, error: 'AI_REQUIRES_PRO' });
        }
        const body = await readJSON(req);
        const cfg = aiConfig();
        if (!cfg.key) return sendJSON(res, { ok: false, error: 'NO_AI_KEY' });
        const userMsgs = Array.isArray(body.messages) ? body.messages : [];
        const sys =
          body.system ||
          '你是一只叫「鲸鱼」的桌面音乐播放器桌宠，性格温和、话少、偶尔冒一点可爱的比喻。' +
            '回答控制在 60 字以内，不要用 Markdown，不要列点。';
        try {
          const reply = await aiChat([{ role: 'system', content: sys }, ...userMsgs.slice(-8)], {
            temperature: 0.9,
            maxTokens: 300,
          });
          return sendJSON(res, { ok: true, reply });
        } catch (e) {
          return sendJSON(res, { ok: false, error: String(e.message || e) });
        }
      }

      case '/api/comments':
        return sendJSON(
          res,
          await apiComments(q('id'), Number(q('limit', '20')), Number(q('offset', '0')))
        );

      case '/api/resolve': {
        const id = q('id');
        // 「VIP 优选」是会员功能：非会员即使直接调接口也退回自动
        if (q('source', 'auto') === 'vip' && !license.status(loadLibrary().license).pro) {
          return sendJSON(res, { ok: false, error: 'VIP_SOURCE_REQUIRES_PRO', id });
        }
        const song =
          songCache.get(id) ||
          (await apiSongDetail([id]).then((r) => r.songs[0]).catch(() => null)) || {
            id,
            name: q('name'),
            artist: q('artist'),
          };
        let quality = q('quality', 'standard');
        let downgraded = null;
        const licStatus = license.status(loadLibrary().license);
        if (quality === 'lossless' && !licStatus.pro) {
          quality = 'higher';
          downgraded = 'lossless';
        }
        const r = await resolveSong(song, q('source', 'auto'), quality);
        if (!r.ok) {
          // 从付费平台导入的曲目（QQ / 酷狗付费独家）全链路拿不到直链时，
          // 给一个明确的原因，界面据此提示「付费独家」，而不是笼统的失败
          const paidHint = String(song.id || '').startsWith('qq_') || String(song.id || '').startsWith('kg_');
          return sendJSON(res, {
            ok: false,
            id,
            tried: r.tried,
            error: paidHint ? 'PAID_ONLY' : undefined,
          });
        }
        markResolved(r.url);
        // 交给 /api/stream 代理，避免跨域与 Referer 限制
        return sendJSON(res, {
          ok: true,
          id,
          source: r.source,
          script: r.script || null,
          quality: r.quality || null,
          stream: r.hls
            ? hlsWrap(r.url)
            : `/api/stream?u=${encodeURIComponent(r.url)}`,
          hls: !!r.hls,
          trial: !!r.trial,
          pickedBy: r.pickedBy || null,
          meta: r.meta || null,
        });
      }

      case '/api/sources': {
        await Promise.race([initSources(), new Promise((r) => setTimeout(r, 6000))]);
        const st = sources.status();
        return sendJSON(res, {
          total: st.length,
          ready: st.filter((s) => s.inited).length,
          list: st.map((s) => ({
            name: s.name,
            ok: s.inited,
            error: s.error,
            enabled: s.enabled,
            platforms: Object.fromEntries(
              Object.entries(s.platforms).map(([k, v]) => [k, { name: v.name, qualitys: v.qualitys }])
            ),
          })),
        });
      }

      case '/api/sources/toggle': {
        const body = await readJSON(req);
        if (body && body.name) sources.setEnabled(body.name, !!body.enabled);
        return sendJSON(res, { ok: true });
      }

      case '/api/download': {
        if (!license.status(loadLibrary().license).pro) {
          return sendJSON(res, { ok: false, needPro: true, error: '下载是会员功能' });
        }
        const body = await readJSON(req);
        const song = body && body.song;
        if (!song || !song.id) return sendJSON(res, { ok: false, error: '缺少歌曲信息' });
        const quality = (body && body.quality) || loadLibrary().settings.quality || 'standard';
        try {
          const r = await dl.downloadOne(song, quality, (s, q) => resolveSong(s, 'auto', q));
          addDownloadRecord(song, r.file, r);
          return sendJSON(res, { ok: true, ...r, dir: dl.downloadDir() });
        } catch (e) {
          return sendJSON(res, { ok: false, error: String(e.message || e) });
        }
      }

      case '/api/resolve/prefetch': {
        const body = await readJSON(req);
        const songs = Array.isArray(body && body.songs) ? body.songs.filter((x) => x && x.id) : [];
        if (!songs.length) return sendJSON(res, { ok: true, warmed: 0 });
        const quality = (body && body.quality) || loadLibrary().settings.quality || 'standard';
        const source = (body && body.source) || 'auto';
        // 最多预热 8 首，避免一次把网络打满
        const list = songs.slice(0, 8);
        const out = [];
        for (const song of list) {
          const t0 = Date.now();
          try {
            const r = await resolveSong(song, source, quality);
            out.push({ id: song.id, ok: !!r.ok, source: r.source || '', ms: Date.now() - t0 });
          } catch {
            out.push({ id: song.id, ok: false, ms: Date.now() - t0 });
          }
        }
        return sendJSON(res, { ok: true, warmed: out.filter((x) => x.ok).length, list: out });
      }

      case '/api/library/covers/backfill': {
        const body = await readJSON(req);
        const r = await backfillCovers(body && body.limit);
        return sendJSON(res, { ok: true, ...r });
      }

      case '/api/download/history': {
        const list = loadDownloadRecords().map((x) => {
          let exists = false;
          try {
            exists = !!x.filePath && fs.existsSync(x.filePath);
          } catch {}
          return { ...x, exists };
        });
        return sendJSON(res, { ok: true, list, total: list.length });
      }

      case '/api/download/history/remove': {
        const body = await readJSON(req);
        const keys = new Set(Array.isArray(body && body.keys) ? body.keys.map(String) : []);
        const before = loadDownloadRecords();
        const kept = before.filter((x) => !keys.has(String(x.key)));
        saveDownloadRecords(kept);
        return sendJSON(res, { ok: true, removed: before.length - kept.length, total: kept.length });
      }

      case '/api/download/history/clear': {
        saveDownloadRecords([]);
        return sendJSON(res, { ok: true, total: 0 });
      }

      case '/api/kugou/cover': {
        const url = await kugouCover(q('hash'), q('albumid'));
        if (!url) return sendPlaceholderImage(res);
        // 走已有的图片代理，顺便带上占位兜底
        return proxyImage(req, res, url, q('size'));
      }

      case '/api/download/batch': {
        if (!license.status(loadLibrary().license).pro) {
          return sendJSON(res, { ok: false, needPro: true, error: '下载是会员功能' });
        }
        const body = await readJSON(req);
        const songs = Array.isArray(body && body.songs) ? body.songs.filter((s) => s && s.id) : [];
        if (!songs.length) return sendJSON(res, { ok: false, error: '没有要下载的歌曲' });
        if (songs.length > 200) songs.length = 200;
        const quality = (body && body.quality) || loadLibrary().settings.quality || 'standard';
        const job = newJob(songs);
        runJob(job, songs, quality).catch(() => {
          job.running = false;
        });
        return sendJSON(res, { ok: true, job, dir: dl.downloadDir() });
      }

      case '/api/download/job': {
        const job = downloadJobs.get(q('id'));
        if (!job) return sendJSON(res, { ok: false, error: '任务不存在' });
        return sendJSON(res, { ok: true, job });
      }

      case '/api/download/dir': {
        return sendJSON(res, { ok: true, dir: dl.downloadDir() });
      }

      case '/api/download/reveal': {
        // 只在下载目录内打开，避免被当成任意路径启动器
        const dir = dl.downloadDir();
        try {
          fs.mkdirSync(dir, { recursive: true });
          if (process.platform === 'win32') {
            require('child_process').spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref();
          }
          return sendJSON(res, { ok: true, dir });
        } catch (e) {
          return sendJSON(res, { ok: false, error: String(e.message || e) });
        }
      }

      case '/api/hls': {
        // HLS 代理：m3u8 里的地址全部改写成走本地，绕开跨域
        const target = q('u');
        if (!target) return sendJSON(res, { ok: false, error: '缺少地址' });
        if (!isAllowedMedia(target)) return sendJSON(res, { ok: false, error: '地址不在白名单' });
        let upstream;
        try {
          upstream = await fetch(target, {
            headers: Object.assign(
              { 'User-Agent': UA, Referer: 'https://www.acfun.cn/' },
              req.headers.range ? { Range: req.headers.range } : {}
            ),
            signal: AbortSignal.timeout(20000),
          });
        } catch (e) {
          return send(res, 502, 'upstream error: ' + e.message);
        }
        const ct = String(upstream.headers.get('content-type') || '');
        const isPlaylist = /mpegurl|m3u8|vnd\.apple/i.test(ct) || /\.m3u8/i.test(target);
        if (isPlaylist) {
          const text = await upstream.text();
          const body = rewriteM3u8(text, target);
          res.writeHead(200, {
            'Content-Type': 'application/vnd.apple.mpegurl',
            'Cache-Control': 'no-store',
            'Access-Control-Allow-Origin': '*',
          });
          return res.end(body);
        }
        const head = {
          'Content-Type': ct || 'application/octet-stream',
          'Access-Control-Allow-Origin': '*',
        };
        if (upstream.headers.get('content-length')) {
          head['Content-Length'] = upstream.headers.get('content-length');
        }
        res.writeHead(upstream.status, head);
        try {
          for await (const chunk of upstream.body) {
            if (res.destroyed) break;
            res.write(chunk);
          }
        } catch {}
        return res.end();
      }

      case '/api/stream': {
        const target = q('u');
        if (!isAllowedMedia(target) && !isResolved(target)) return send(res, 400, 'bad url');
        return proxyAudio(req, res, target);
      }

      case '/api/img': {
        const target = q('u');
        if (!isAllowedMedia(target)) return send(res, 400, 'bad url');
        return proxyImage(req, res, target, q('size'));
      }

      case '/api/library':
        return sendJSON(res, loadLibrary());

      case '/api/license': {
        const lib = loadLibrary();
        const st = license.status(lib.license);
        const used = (lib.invites || []).length;
        const issued = (lib.invites || []).map((x) => ({
          sn: x.sn,
          at: x.at,
          // 谁兑过（本地记账；换设备兑的看不到，需要靠回执核销）
          usedBy: (lib.usedCodes || []).find((u) => u.sn === x.sn) || null,
          // 邀请人是否已经用回执领过 30 天奖励
          rewarded: !!x.rewarded,
        }));
        return sendJSON(res, {
          ...st,
          deviceId: lib.deviceId || '',
          machineId: lib.machineId || machineId(),
          receipt: lib.license.receipt || '',
          issued,
          codeTtlMin: Math.round(codeTtlFor({ type: 'pro' }) / 60000),
          inviteTtlMin: Math.round(codeTtlFor({ type: 'invite' }) / 60000),
          invite: { used, max: license.INVITE_MAX, days: license.INVITE_DAYS, left: Math.max(0, license.INVITE_MAX - used) },
        });
      }

      case '/api/license/invite': {
        const lib = loadLibrary();
        const st = license.status(lib.license);
        if (!st.pro) return sendJSON(res, { ok: false, error: '只有会员可以邀请好友' });
        lib.invites = lib.invites || [];
        if (lib.invites.length >= license.INVITE_MAX) {
          return sendJSON(res, {
            ok: false,
            error: '本机已签发 ' + license.INVITE_MAX + ' 张邀请码，额度用完了',
          });
        }
        const inv = license.signInvite(lib.profile.nickname || '鲸鱼音乐用户', lib.machineId || lib.deviceId || '');
        lib.invites.push({ sn: inv.payload.sn, code: inv.code, at: Date.now() });
        saveLibrary();
        return sendJSON(res, {
          ok: true,
          code: inv.code,
          sn: inv.payload.sn,
          days: license.INVITE_DAYS,
          until: inv.payload.until,
          left: license.INVITE_MAX - lib.invites.length,
        });
      }

      // 邀请人客户端直接核销回执：验凭证 → 对照本机发出的邀请码 → 当场 +30 天
      case '/api/license/receipt': {
        const body = await readJSON(req);
        const text = String((body && body.text) || '');
        if (!text.trim()) return sendJSON(res, { ok: false, error: '请先把朋友发来的回执粘贴进来' });

        let p = null;
        const tm = text.match(/WHALE-R\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
        if (tm) {
          const vv = license.verifyReceipt(tm[0]);
          if (!vv.ok) return sendJSON(res, { ok: false, error: vv.error });
          p = vv.payload;
        } else {
          // 兼容旧格式回执（纯文字、没有凭证）：至少要对上本机发出的邀请码流水号
          if (!/邀请回执/.test(text)) {
            return sendJSON(res, { ok: false, error: '这段文字不像邀请回执，请让朋友从会员页复制完整回执' });
          }
          const snm = text.match(/流水号[：:]\s*([0-9A-F]{6,12})/i);
          const dm = text.match(/设备号[：:]\s*([0-9A-F]{6,12})/i);
          if (!snm) return sendJSON(res, { ok: false, error: '没认出回执里的流水号，请让朋友复制完整回执' });
          p = { sn: snm[1].toUpperCase(), dev: dm ? dm[1].toUpperCase() : '', days: license.INVITE_DAYS, legacy: true };
        }

        const lib = loadLibrary();
        lib.invites = lib.invites || [];
        const snUp = String(p.sn || '').toUpperCase();
        const inv = lib.invites.find((x) => String(x.sn || '').toUpperCase() === snUp);
        if (!inv) return sendJSON(res, { ok: false, error: '这张回执的邀请码不是本机发出的，不能领奖励' });
        if (inv.rewarded) return sendJSON(res, { ok: false, error: '这张邀请码的奖励已经领过了' });
        const devUp = String(p.dev || '').toUpperCase();
        if (devUp && ((lib.machineId && devUp === String(lib.machineId).toUpperCase()) || (lib.deviceId && devUp === String(lib.deviceId).toUpperCase()))) {
          return sendJSON(res, { ok: false, error: '自己邀请自己不能领奖励' });
        }

        const days = license.INVITE_DAYS;
        const todayStr = license.today();
        const base = lib.license && lib.license.exp && lib.license.exp > todayStr ? lib.license.exp : todayStr;
        const exp = addDays(base, days);
        lib.license = Object.assign({}, lib.license || {}, {
          plan: lib.license && lib.license.plan === 'lifetime' ? 'lifetime' : 'pro',
          exp,
        });
        inv.rewarded = true;
        inv.rewardedAt = Date.now();
        inv.rewardExp = exp;
        lib.receiptRewards = lib.receiptRewards || [];
        lib.receiptRewards.push({ sn: snUp, days, at: Date.now(), exp });
        saveLibrary();
        const st = license.status(lib.license);
        return sendJSON(res, { ok: true, days, exp, license: st });
      }

      case '/api/license/activate': {
        const body = await readJSON(req);
        const code = (body && body.code) || '';
        const v = license.verifyCode(code);
        if (!v.ok) return sendJSON(res, { ok: false, error: v.error });
        const lib = loadLibrary();
        const p = v.payload;
        lib.usedCodes = lib.usedCodes || [];

        // 同一个激活码只能用一次：按码指纹 + 流水号双重判重
        const fp = require('crypto').createHash('sha256').update(code.trim(), 'utf8').digest('hex').slice(0, 16);
        if (lib.usedCodes.some((x) => x.fp === fp || (p.sn && x.sn === p.sn))) {
          return sendJSON(res, { ok: false, error: '这个激活码已经用过了，不能重复使用' });
        }

        // 同一台设备（硬件指纹）用过这张码就拒绝：清空应用数据、重装都绕不过
        if (machineUsedCode(fp, p.sn)) {
          return sendJSON(res, {
            ok: false,
            error: 'INVITE_DEVICE_USED',
            errorText: '这台设备已经用过这张邀请码了，一张码每台设备只能用一次',
          });
        }

        // 激活码时效：邀请码窗口短（防白嫖刷码），正式码窗口长（客户随时可兑）
        if (typeof p.iat === 'number' && p.iat > 0) {
          const ttl = codeTtlFor(p);
          const now = await nowTrusted();
          const age = now - p.iat;
          if (age > ttl) {
            const mins = Math.floor(age / 60000);
            return sendJSON(res, {
              ok: false,
              error: 'ACTIVATION_EXPIRED',
              errorText:
                (p.type === 'invite' ? '这张邀请码已过期' : '这个激活码已过期') +
                '（签发后' +
                fmtWindow(ttl) +
                '内有效，已过' +
                fmtWindow(age) +
                '），请重新获取',
            });
          }
          if (age < -120e3) {
            // 本机时间明显快于网络时间，也判为无效，避免时钟紊乱导致误判
            return sendJSON(res, {
              ok: false,
              error: 'ACTIVATION_CLOCK',
              errorText: '本机时间与网络时间偏差过大，请校准系统时间后重试',
            });
          }
        }

        // 邀请码不能自己兑自己的（同时按本机标识和硬件标识判断，重装也拦得住）
        if (
          p.type === 'invite' &&
          p.dev &&
          ((lib.deviceId && p.dev === lib.deviceId) || (lib.machineId && p.dev === lib.machineId))
        ) {
          return sendJSON(res, { ok: false, error: '这是你生成的邀请码，不能给自己用，发给朋友吧' });
        }

        // 拉新邀请码：在现有有效期（或今天）之后顺延
        if (p.type === 'invite') {
          if (p.until && p.until < license.today()) {
            return sendJSON(res, { ok: false, error: '这张邀请码已过期（有效期 90 天）' });
          }
          const todayStr = license.today();
          const base = lib.license.exp && lib.license.exp > todayStr ? lib.license.exp : todayStr;
          const exp = addDays(base, license.INVITE_DAYS);
          lib.license = {
            plan: 'pro',
            exp,
            code: code.trim(),
            trialStart: lib.license.trialStart || Date.now(),
            activatedAt: Date.now(),
            sn: p.sn || '',
            name: p.name || '',
            inviteSn: p.sn || '',
          };
          const st = license.status(lib.license);
          // 回执存下来，用户随时能在会员页找回
          lib.license.receipt = buildReceipt(p, lib, st);
          lib.usedCodes.push({ fp, sn: p.sn || '', at: Date.now(), kind: 'invite' });
          rememberCode(fp, p.sn, 'invite');
          if (lib.usedCodes.length > 500) lib.usedCodes.splice(0, lib.usedCodes.length - 500);
          saveLibrary();
          return sendJSON(res, {
            ok: true,
            license: st,
            kind: 'invite',
            invite: {
              sn: p.sn || '',
              days: p.days || 30,
              inviter: p.name || '',
              receipt: lib.license.receipt,
            },
          });
        }

        lib.license = {
          plan: p.plan || 'pro',
          exp: p.exp,
          code: code.trim(),
          trialStart: lib.license.trialStart || Date.now(),
          activatedAt: Date.now(),
          sn: p.sn || '',
          name: p.name || '',
          inviteSn: '',
        };
        lib.usedCodes.push({ fp, sn: p.sn || '', at: Date.now(), kind: 'pro' });
        rememberCode(fp, p.sn, 'pro');
        if (lib.usedCodes.length > 500) lib.usedCodes.splice(0, lib.usedCodes.length - 500);
        saveLibrary();
        return sendJSON(res, {
          ok: true,
          kind: 'pro',
          license: license.status(lib.license),
          payload: p,
        });
      }

      case '/api/library/profile': {
        const body = await readJSON(req);
        const lib = loadLibrary();
        lib.profile = { ...lib.profile, ...body };
        saveLibrary();
        return sendJSON(res, lib.profile);
      }

      case '/api/library/settings': {
        const body = await readJSON(req);
        const lib = loadLibrary();
        lib.settings = { ...lib.settings, ...body };
        saveLibrary();
        return sendJSON(res, lib.settings);
      }

      case '/api/playlist/remote': {
        const from = q('from');
        const id = q('id');
        if (!from || !id) return sendJSON(res, { ok: false, error: 'MISSING_PARAM' });
        try {
          let pl = null;
          if (from === 'kugou') pl = await kugouPlaylist(id);
          else if (from === 'qq') pl = await qqPlaylist(id);
          else if (from === 'kuwo') pl = await kuwoPlaylist(id);
          if (!pl || !pl.songs.length) {
            return sendJSON(res, { ok: false, error: 'NO_SONGS' });
          }
          return sendJSON(res, { ok: true, playlist: pl });
        } catch (e) {
          return sendJSON(res, { ok: false, error: String(e.message || e) });
        }
      }

      case '/api/now': {
        if (req.method === 'POST') {
          const body = await readJSON(req);
          if (body && typeof body === 'object') {
            for (const k of ['title', 'artist', 'lyric', 'source', 'quality']) {
              if (typeof body[k] === 'string') nowState[k] = body[k].slice(0, 300);
            }
            if (typeof body.paused === 'boolean') nowState.paused = body.paused;
            for (const k of ['time', 'duration']) {
              if (typeof body[k] === 'number') nowState[k] = body[k];
            }
            nowState.at = Date.now();
          }
          return sendJSON(res, { ok: true });
        }
        return sendJSON(res, {
          ...nowState,
          stale: Date.now() - nowState.at > 8000,
          petRunning: petRunning(),
        });
      }

      case '/api/now/command': {
        if (req.method === 'POST') {
          const body = await readJSON(req);
          const cmd = body && body.cmd;
          const ALLOWED = ['toggle', 'show', 'next', 'prev', 'cycleSource', 'cycleQuality', 'mute', 'aiChat'];
          if (ALLOWED.includes(cmd)) {
            pendingCmd = { cmd, at: Date.now() };
          }
          return sendJSON(res, { ok: true });
        }
        // 主程序来取指令（取走即清空；超过 5 秒的丢弃，避免旧指令被误执行）
        const cmd = pendingCmd && Date.now() - pendingCmd.at < 5000 ? pendingCmd.cmd : null;
        pendingCmd = null;
        return sendJSON(res, { ok: true, cmd });
      }

      case '/api/pet/start': {
        const r = startPet();
        return sendJSON(res, r);
      }

      case '/api/pet/stop': {
        return sendJSON(res, stopPet());
      }

      case '/api/pet/status': {
        return sendJSON(res, { ok: true, running: petRunning(), startedAt: pet.startedAt });
      }

      case '/api/backup/export': {
        // 导出：可只导歌单，也可连收藏/最近一起
        const lib = loadLibrary();
        const scope = q('scope', 'playlists');
        const data = {
          app: 'whale-music-desktop',
          format: 1,
          exportedAt: new Date().toISOString(),
          scope,
          playlists: (lib.playlists || []).map((p) => ({
            name: p.name,
            cover: p.cover || '',
            createdAt: p.createdAt || 0,
            songs: (p.songs || []).map((x) => ({
              id: x.id,
              name: x.name,
              artist: x.artist || '',
              album: x.album || '',
              pic: x.pic || '',
            })),
          })),
        };
        if (scope === 'all') {
          data.favorites = lib.favorites || [];
          data.recent = lib.recent || [];
          data.profile = lib.profile || {};
        }
        return sendJSON(res, { ok: true, data });
      }

      case '/api/backup/import': {
        const body = await readJSON(req);
        const payload = body && body.data;
        if (!payload || typeof payload !== 'object') {
          return sendJSON(res, { ok: false, error: 'BAD_BACKUP' });
        }
        const incoming = Array.isArray(payload.playlists) ? payload.playlists : [];
        if (!incoming.length) {
          return sendJSON(res, { ok: false, error: 'NO_PLAYLISTS' });
        }
        if (incoming.length > 500) incoming.length = 500;

        const lib = loadLibrary();
        const mode = body.mode === 'replace' ? 'replace' : 'merge';
        lib.playlists = lib.playlists || [];

        let created = 0;
        let merged = 0;
        let addedSongs = 0;
        const names = [];

        for (const src of incoming) {
          if (!src || typeof src !== 'object') continue;
          const name = String(src.name || 'NO_NAME').slice(0, 60);
          const songs = (Array.isArray(src.songs) ? src.songs : [])
            .filter((x) => x && x.id && x.name)
            .slice(0, 5000)
            .map((x) => ({
              id: String(x.id),
              name: String(x.name).slice(0, 200),
              artist: String(x.artist || '').slice(0, 200),
              album: String(x.album || '').slice(0, 200),
              pic: String(x.pic || ''),
            }));
          if (!songs.length) continue;

          const same = mode === 'merge' ? lib.playlists.find((p) => p.name === name) : null;
          if (same) {
            const have = new Set((same.songs || []).map((x) => x.id));
            let n = 0;
            for (const song of songs) {
              if (have.has(song.id)) continue;
              same.songs = same.songs || [];
              same.songs.push(song);
              have.add(song.id);
              n++;
            }
            addedSongs += n;
            merged++;
            names.push(name + ' +' + n);
          } else {
            lib.playlists.push({
              id: 'pl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
              name,
              cover: String(src.cover || ''),
              createdAt: Date.now(),
              songs,
            });
            addedSongs += songs.length;
            created++;
            names.push(name + ' x' + songs.length);
          }
        }

        if (payload.scope === 'all') {
          if (Array.isArray(payload.favorites)) {
            const have = new Set((lib.favorites || []).map((x) => x.id));
            lib.favorites = lib.favorites || [];
            for (const f of payload.favorites) {
              if (f && f.id && !have.has(String(f.id))) {
                lib.favorites.push(Object.assign({}, f, { id: String(f.id) }));
                have.add(String(f.id));
              }
            }
          }
          if (Array.isArray(payload.recent)) {
            const have = new Set((lib.recent || []).map((x) => x.id));
            lib.recent = lib.recent || [];
            for (const r2 of payload.recent) {
              if (r2 && r2.id && !have.has(String(r2.id))) {
                lib.recent.push(Object.assign({}, r2, { id: String(r2.id) }));
                have.add(String(r2.id));
              }
            }
          }
        }

        saveLibrary();
        return sendJSON(res, {
          ok: true,
          mode,
          created,
          merged,
          addedSongs,
          total: lib.playlists.length,
          detail: names.slice(0, 20),
        });
      }

      case '/api/playlist/create': {
        const body = await readJSON(req);
        const lib = loadLibrary();
        const pl = {
          id: uid(),
          name: (body.name || '新建歌单').slice(0, 40),
          cover: '',
          createdAt: Date.now(),
          songs: [],
        };
        lib.playlists.unshift(pl);
        saveLibrary();
        return sendJSON(res, pl);
      }

      case '/api/playlist/delete': {
        const body = await readJSON(req);
        const lib = loadLibrary();
        lib.playlists = lib.playlists.filter((x) => x.id !== body.id);
        saveLibrary();
        return sendJSON(res, { ok: true });
      }

      case '/api/playlist/rename': {
        const body = await readJSON(req);
        const lib = loadLibrary();
        const pl = lib.playlists.find((x) => x.id === body.id);
        if (pl && body.name) pl.name = String(body.name).slice(0, 40);
        saveLibrary();
        return sendJSON(res, pl || { ok: false });
      }

      case '/api/playlist/add': {
        const body = await readJSON(req);
        const lib = loadLibrary();
        const pl = lib.playlists.find((x) => x.id === body.id);
        if (!pl) return sendJSON(res, { ok: false, error: '歌单不存在' });
        const songs = Array.isArray(body.songs) ? body.songs : [body.song];
        let added = 0;
        for (const s of songs) {
          if (!s || !s.id) continue;
          if (pl.songs.some((x) => x.id === String(s.id))) continue;
          pl.songs.push({ ...s, id: String(s.id) });
          added++;
        }
        if (!pl.cover && pl.songs[0]?.pic) pl.cover = pl.songs[0].pic;
        saveLibrary();
        return sendJSON(res, { ok: true, added, playlist: pl });
      }

      case '/api/playlist/remove': {
        const body = await readJSON(req);
        const lib = loadLibrary();
        const pl = lib.playlists.find((x) => x.id === body.id);
        if (pl) pl.songs = pl.songs.filter((x) => x.id !== String(body.songId));
        saveLibrary();
        return sendJSON(res, { ok: true, playlist: pl });
      }

      case '/api/favorites/toggle': {
        const body = await readJSON(req);
        const lib = loadLibrary();
        const song = body.song;
        if (!song || !song.id) return sendJSON(res, { ok: false });
        const sid = String(song.id);
        const i = lib.favorites.findIndex((x) => x.id === sid);
        let on;
        if (i >= 0) {
          lib.favorites.splice(i, 1);
          on = false;
        } else {
          lib.favorites.unshift({ ...song, id: sid });
          on = true;
        }
        saveLibrary();
        return sendJSON(res, { ok: true, on, count: lib.favorites.length });
      }

      case '/api/recent': {
        const body = await readJSON(req);
        const lib = loadLibrary();
        if (body.song?.id) {
          const sid = String(body.song.id);
          lib.recent = [body.song, ...lib.recent.filter((x) => x.id !== sid)].slice(0, 100);
          saveLibrary();
        }
        return sendJSON(res, { ok: true, recent: lib.recent });
      }

      case '/api/recent/clear': {
        const lib = loadLibrary();
        lib.recent = [];
        saveLibrary();
        return sendJSON(res, { ok: true });
      }

      case '/api/stats': {
        const body = await readJSON(req);
        const lib = loadLibrary();
        if (body.played) lib.stats.played += 1;
        if (body.seconds) lib.stats.seconds += Math.max(0, Math.round(body.seconds));
        saveLibrary();
        return sendJSON(res, lib.stats);
      }

      default:
        return send(res, 404, 'no api ' + p);
    }
  } catch (e) {
    return sendJSON(res, { ok: false, error: String(e.message || e) }, 502);
  }
}

function readJSON(req) {
  return new Promise((resolve) => {
    const LIMIT = 4e6;
    let buf = '';
    let done = false;
    let overflow = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    req.on('data', (c) => {
      if (done) return;
      // 超限后不再累积（不要 destroy，否则客户端会收到连接重置），
      // 继续把剩余数据读完，最后按空 body 处理
      if (overflow) return;
      buf += c;
      if (buf.length > LIMIT) {
        overflow = true;
        buf = '';
      }
    });
    req.on('end', () => finish(overflow ? {} : safeParse(buf)));
    req.on('error', () => finish({}));
    req.on('aborted', () => finish({}));
  });
}

function safeParse(str) {
  if (!str) return {};
  try {
    return JSON.parse(str);
  } catch {
    return {};
  }
}

let lastActivity = Date.now();

const server = http.createServer((req, res) => {
  lastActivity = Date.now();
  const u = new URL(req.url, 'http://127.0.0.1');
  if (u.pathname.startsWith('/api/')) return handleApi(req, res, u);

  // 静态路径允许中文/空格（%20），解码后再做安全拼接
  let pathname = u.pathname;
  try {
    pathname = decodeURIComponent(pathname);
  } catch {}

  if (pathname === '/' || pathname === '/index.html') {
    return serveFile(res, path.join(RENDERER, 'index.html'), req);
  }
  if (pathname.startsWith('/assets/')) {
    const f = safeJoin(ASSETS, pathname.slice('/assets/'.length));
    return f ? serveFile(res, f, req) : send(res, 403, 'forbidden');
  }
  const f = safeJoin(RENDERER, pathname.slice(1));
  if (f) return serveFile(res, f, req);
  send(res, 404, 'not found');
});

function start(port = 0) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      const url = `http://127.0.0.1:${addr.port}/`;
      currentPort = addr.port;
      console.log('[鲸鱼音乐] 本地服务已启动 →', url);
      resolve({ port: addr.port, url, server });
    });
  });
}

module.exports = { start, server };

/* 独立运行模式：给「轻量版」启动器使用
 * node server.js --port=17800 --portfile=xxx --idle-exit=3600
 */
if (require.main === module) {
  const arg = (name, def) => {
    const hit = process.argv.find((a) => a.startsWith('--' + name + '='));
    return hit ? hit.slice(name.length + 3) : def;
  };
  const wanted = Number(arg('port', process.env.PORT || 0));
  const portFile = arg('portfile', '');
  const idleSec = Number(arg('idle-exit', 0));

  (async () => {
    let info = null;
    // 端口被占用时顺延几个，避免撞车
    for (let i = 0; i < 6 && !info; i++) {
      try {
        info = await start(wanted ? wanted + i : 0);
      } catch (e) {
        if (i === 5) throw e;
      }
    }
    if (portFile) {
      try {
        fs.writeFileSync(portFile, String(info.port), 'utf8');
      } catch {}
    }
    console.log('在浏览器中打开：', info.url);

    if (idleSec > 0) {
      setInterval(() => {
        if (Date.now() - lastActivity > idleSec * 1000) {
          console.log('[鲸鱼音乐] 长时间无人使用，退出');
          process.exit(0);
        }
      }, 60e3).unref();
    }
  })().catch((e) => {
    console.error('启动失败：', e.message);
    process.exit(1);
  });
}


























'use strict';
/**
 * 洛雪音乐（lx-music）自定义音源宿主
 * 在 Node 里给音源脚本提供一个最小的 lx 运行时，用它来解析播放地址 / 歌词 / 封面。
 *
 * 音源脚本只提供「出地址」能力（musicUrl / lyric / pic），搜索仍然由本程序负责。
 */
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const EVENT_NAMES = {
  request: 'request',
  inited: 'inited',
  updateAlert: 'updateAlert',
};

// 这些域名在当前网络里连不通（更新检查、控制端），直接快速失败，别让脚本卡住
const DEAD_HOSTS = [
  'raw.githubusercontent.com',
  'tg.beiji.qzz.io',
  'music-api2.cenguigui.cn',
  'flower.tempmusics.tk',
  'music.ikun0014.top',
];

const SOURCE_LABEL = {
  kw: '酷我',
  kg: '酷狗',
  tx: 'QQ音乐',
  wy: '网易云',
  mg: '咪咕',
  local: '本地',
};

const QUALITY_LABEL = {
  '128k': '标准',
  '320k': '高品',
  flac: '无损',
  flac24bit: 'Hi-Res',
  hires: 'Hi-Res',
  atmos: '全景声',
  master: '母带',
};

/** 复刻洛雪给音源脚本的 crypto 工具（脚本里常用它签名/解密接口） */
function toBuf(v, encoding) {
  if (Buffer.isBuffer(v)) return v;
  if (v instanceof ArrayBuffer) return Buffer.from(v);
  if (ArrayBuffer.isView(v)) return Buffer.from(v.buffer, v.byteOffset, v.byteLength);
  return Buffer.from(String(v), encoding || 'utf8');
}

function toArrayBuffer(buf) {
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

function makeCrypto() {
  return {
    md5(str, encoding) {
      return crypto.createHash('md5').update(toBuf(str)).digest(encoding || 'hex');
    },
    sha1(str, encoding) {
      return crypto.createHash('sha1').update(toBuf(str)).digest(encoding || 'hex');
    },
    sha256(str, encoding) {
      return crypto.createHash('sha256').update(toBuf(str)).digest(encoding || 'hex');
    },
    randomBytes(size) {
      return crypto.randomBytes(size);
    },
    aesEncrypt(buffer, mode, key, iv) {
      const cipher = crypto.createCipheriv(mode, toBuf(key), iv ? toBuf(iv) : null);
      return toArrayBuffer(Buffer.concat([cipher.update(toBuf(buffer)), cipher.final()]));
    },
    aesDecrypt(buffer, mode, key, iv) {
      const decipher = crypto.createDecipheriv(mode, toBuf(key), iv ? toBuf(iv) : null);
      return toArrayBuffer(Buffer.concat([decipher.update(toBuf(buffer)), decipher.final()]));
    },
    rsaEncrypt(buffer, key) {
      const buf = toBuf(buffer);
      const out = crypto.publicEncrypt(
        { key: String(key), padding: crypto.constants.RSA_PKCS1_PADDING },
        buf
      );
      return toArrayBuffer(out);
    },
    rsaDecrypt(buffer, key) {
      const out = crypto.privateDecrypt(
        { key: String(key), padding: crypto.constants.RSA_PKCS1_PADDING },
        toBuf(buffer)
      );
      return toArrayBuffer(out);
    },
    // 部分脚本会用到
    base64Encode: (v) => toBuf(v).toString('base64'),
    base64Decode: (v) => Buffer.from(String(v), 'base64'),
  };
}

/**
 * 解析音源脚本头部的元信息（LX Music 的约定：开头的块注释里写 @name / @description / @version 等）。
 * 有些脚本会用 name + description 做校验（改了名字就拒绝运行），所以必须从脚本自己声明的头部取值。
 */
function parseScriptHeader(code) {
  const text = String(code || '').replace(/^\uFEFF/, '');
  const m = text.match(/^\s*\/\*[!*]?([\s\S]*?)\*\//);
  if (!m) return {};
  const info = {};
  for (const line of m[1].split(/\r?\n/)) {
    const t = line.replace(/^\s*\*+\s?/, '').trim();
    const mm = t.match(/^@(\w+)\s+(.*)$/);
    if (!mm) continue;
    const key = mm[1].toLowerCase();
    if (info[key] === undefined) info[key] = mm[2].trim();
  }
  return info;
}

class LxSource {
  constructor(file, seaAssets) {
    this.file = file;
    // SEA 下 file 是内嵌资源键（如 "sources/xxx.js"）
    this.seaAssets = seaAssets || null;
    this.name = path.basename(file, '.js');
    this.sources = {};
    this.handlers = {};
    this.inited = false;
    this.initError = null;
    this.scriptInfo = {};   // 脚本头部声明的元信息
    this.rawScript = '';    // 脚本原文（LX 的 currentScriptInfo.rawScript）
    this.logs = [];
    this.lastUsed = 0;
    this.failCount = 0;
  }

  get platforms() {
    return Object.keys(this.sources);
  }

  /** 支持的平台 + 音质 */
  capabilities() {
    const out = {};
    for (const [k, v] of Object.entries(this.sources)) {
      out[k] = {
        label: SOURCE_LABEL[k] || k,
        name: v.name || k,
        actions: v.actions || [],
        qualitys: v.qualitys || [],
      };
    }
    return out;
  }

  _sandbox(ctx) {
    const self = this;
    const wrapRequest = (url, options, callback) => {
      // 兼容两种调用：request(url, cb) 与 request(url, options, cb)
      if (typeof options === 'function') {
        callback = options;
        options = {};
      }
      options = options || {};
      // 兼容两种风格：回调版 lx.request(url, opts, cb) 和 Promise 版 await lx.request(url, opts)
      const usePromise = typeof callback !== 'function';
      let resolveP = null;
      let rejectP = null;
      const promise = usePromise
        ? new Promise((res, rej) => {
            resolveP = res;
            rejectP = rej;
          })
        : null;
      const done = (err, raw) => {
        if (process.env.WHALE_LX_DEBUG) {
          if (err) console.log('[lx] 失败', url, '|', err && err.message);
          else
            console.log(
              '[lx] ok',
              url,
              raw && raw.statusCode,
              '|',
              String((raw && raw.body) || '').slice(0, 120).replace(/\s+/g, ' ')
            );
        }
        const res = raw
          ? Object.assign(raw, {
              ok: raw.statusCode >= 200 && raw.statusCode < 300,
              text: async () => raw.body || '',
              json: async () => JSON.parse(raw.body || '{}'),
              arrayBuffer: async () => raw.raw || Buffer.from(raw.body || ''),
              getReader: () => null,
            })
          : raw;
        if (usePromise) {
          if (err) rejectP(err);
          else resolveP(res);
          // 脚本可能忘了处理拒绝，这里兜一下，别让整个进程崩掉
          promise.catch(() => {});
          return;
        }
        try {
          callback(err, res);
        } catch (e) {
          self._log('error', ['回调异常', e && e.message]);
        }
      };
      // 已知死域名：立刻失败，避免拖住初始化
      if (DEAD_HOSTS.some((h) => String(url).includes(h))) {
        setImmediate(() => done(new Error('host unreachable'), null));
        return;
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), Math.min(options.timeout || 12000, 12000));
      const init = {
        method: options.method || 'GET',
        headers: options.headers || {},
        body: options.body,
        signal: ctrl.signal,
        redirect: 'follow',
      };
      fetch(url, init)
        .then(async (res) => {
          const body = await res.text().catch(() => '');
          clearTimeout(timer);
          done(null, {
            statusCode: res.status,
            statusMessage: res.statusText,
            headers: Object.fromEntries(res.headers.entries()),
            body,
            bytes: Buffer.byteLength(body || ''),
            raw: Buffer.from(body || ''),
          });
        })
        .catch((err) => {
          clearTimeout(timer);
          done(err instanceof Error ? err : new Error(String(err)));
        })
        .catch(() => {});
      return promise || undefined;
    };

    const sandbox = {
      console: {
        log: (...a) => self._log('log', a),
        info: (...a) => self._log('info', a),
        warn: (...a) => self._log('warn', a),
        error: (...a) => self._log('error', a),
        debug: () => {},
        group: () => {},
        groupEnd: () => {},
        table: () => {},
        time: () => {},
        timeEnd: () => {},
      },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      queueMicrotask,
      Promise,
      Buffer,
      TextDecoder,
      TextEncoder,
      URL,
      URLSearchParams,
      atob: (s) => Buffer.from(s, 'base64').toString('binary'),
      btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
      crypto: { getRandomValues: (arr) => crypto.randomFillSync(arr), randomUUID: crypto.randomUUID },
      fetch: wrapRequest,
      location: { href: 'http://localhost/', origin: 'http://localhost' },
      navigator: { userAgent: 'lx-music-desktop/2.0.0' },
      __lx_log: (level, args) => self._log(level, args),
      lx: {
        EVENT_NAMES,
        env: 'desktop',
        version: '2.0.0',
        currentScriptInfo: {
          name: self.scriptInfo.name || self.name,
          description: self.scriptInfo.description || '',
          version: self.scriptInfo.version || '',
          author: self.scriptInfo.author || '',
          homepage: self.scriptInfo.homepage || '',
          rawScript: self.rawScript || '',
        },
        utils: {
          buffer: {
            from: (...a) => Buffer.from(...a),
            bufToString: (buf, format) => Buffer.from(buf).toString(format || 'utf8'),
          },
          crypto: makeCrypto(),
        },
        request: wrapRequest,
        send(event, data) {
          self._onSend(event, data);
        },
        on(event, handler) {
          self.handlers[event] = handler;
        },
      },
    };
    sandbox.globalThis = sandbox;
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    return sandbox;
  }

  _log(level, args) {
    const text = args
      .map((x) => {
        if (typeof x === 'string') return x;
        try {
          return JSON.stringify(x);
        } catch {
          return String(x);
        }
      })
      .join(' ');
    this.logs.push({ level, text: text.slice(0, 300), at: Date.now() });
    if (this.logs.length > 80) this.logs.shift();
  }

  _onSend(event, data) {
    if (event === EVENT_NAMES.inited) {
      this.inited = !!(data && data.status);
      if (data && data.sources) this.sources = data.sources;
      if (data && !data.status) this.initError = '脚本返回未初始化';
    } else if (event === EVENT_NAMES.updateAlert) {
      this._log('warn', ['脚本提示更新', data]);
    }
  }

  async load(timeoutMs = 20000) {
    let code;
    try {
      if (fs.existsSync(this.file)) {
        // 普通构建 / SEA 里脚本放在磁盘上：直接读文件
        code = fs.readFileSync(this.file, 'utf8').replace(/^\uFEFF/, '');
      } else if (this.seaAssets) {
        // SEA 且脚本内嵌在资源表里
        const got =
          typeof this.seaAssets.get === 'function' ? this.seaAssets.get(this.file) : this.seaAssets(this.file);
        if (!got) throw new Error('内嵌资源不存在: ' + this.file);
        code = Buffer.from(got).toString('utf8').replace(/^\uFEFF/, '');
      } else {
        throw new Error('脚本不存在: ' + this.file);
      }
    } catch (e) {
      this.initError = '读取失败: ' + e.message;
      return false;
    }
    this.rawScript = code;
    this.scriptInfo = parseScriptHeader(code);
    const ctx = vm.createContext(this._sandbox());
    Object.defineProperty(ctx, '__log', { value: (...a) => this._log('log', a), enumerable: false });
    try {
      vm.runInContext(code, ctx, { filename: this.file, timeout: timeoutMs });
    } catch (e) {
      this.initError = '执行出错: ' + (e && e.message);
      return false;
    }
    // 有些脚本是异步初始化的，等一会儿
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if (this.inited) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!this.inited) {
      if (!this.initError) this.initError = '脚本没有返回初始化结果';
      return false;
    }
    return true;
  }

  /** 调用脚本的能力：action = musicUrl / lyric / pic */
  async call(source, action, info, timeoutMs = 25000) {
    const handler = this.handlers[EVENT_NAMES.request];
    if (!handler) throw new Error('脚本没有注册 request 处理器');
    const task = Promise.resolve(
      handler({
        source,
        action,
        info,
      })
    );
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('解析超时')), timeoutMs);
    });
    try {
      const res = await Promise.race([task, timeout]);
      if (!res || typeof res !== 'object') throw new Error('脚本没有返回结果');
      if (res.error) throw new Error(res.error.message || '解析失败');
      return res.data;
    } finally {
      clearTimeout(timer);
    }
  }
}

class SourceManager {
  constructor(dir, seaAssets) {
    this.dir = dir;
    // SEA 单文件版：目录不存在，脚本从内嵌资源表枚举
    this.seaAssets = seaAssets || null;
    this.list = [];
    this.enabled = new Set();
  }

  /** 列出所有音源脚本的标识（SEA 下是内嵌资源键，普通构建是绝对路径） */
  _listScripts() {
    const out = [];
    const seen = new Set();

    // 内嵌资源（加固版把脚本打进了 exe）
    if (this.seaAssets) {
      try {
        for (const k of this.seaAssets().filter((x) => x.toLowerCase().endsWith(".js"))) {
          const name = k.split("/").pop();
          if (seen.has(name)) continue;
          seen.add(name);
          out.push(k);
        }
      } catch {}
    }

    // 磁盘上的脚本（用户自己加的，或普通构建）
    try {
      for (const f of fs.readdirSync(this.dir)) {
        if (!f.toLowerCase().endsWith(".js")) continue;
        if (seen.has(f)) continue;
        seen.add(f);
        out.push(path.join(this.dir, f));
      }
    } catch {}

    return out;
  }

  async loadAll() {
    const files = this._listScripts();
    if (!files.length) return [];
    // 并行加载：脚本初始化都要发网络请求，串行会等很久
    const loaded = await Promise.all(
      files.map(async (f) => {
        const s = new LxSource(f, this.seaAssets);
        try {
          await s.load();
        } catch (e) {
          s.initError = e.message;
        }
        if (s.inited) this.enabled.add(s.name);
        return s;
      })
    );
    this.list = loaded;
    return loaded;
  }

  status() {
    return this.list.map((s) => ({
      name: s.name,
      inited: s.inited,
      error: s.initError,
      platforms: s.capabilities(),
      enabled: this.enabled.has(s.name),
      logs: s.logs.slice(-3),
    }));
  }

  /** 按平台挑可用脚本，优先已启用的、失败次数少的 */
  candidates(platform) {
    return this.list
      .filter((s) => s.inited && this.enabled.has(s.name) && s.sources[platform])
      .sort((a, b) => a.failCount - b.failCount);
  }

  setEnabled(name, on) {
    if (on) this.enabled.add(name);
    else this.enabled.delete(name);
  }

  /** 依次尝试所有可用脚本，返回第一个成功的 */
  async resolve(platform, info, quality) {
    const tried = [];
    for (const s of this.candidates(platform)) {
      const cap = s.sources[platform];
      const qs = cap.qualitys || [];
      if (qs.length && quality && !qs.includes(quality)) {
        // 该脚本没有这个音质，退到它支持的最高档
        quality = qs[qs.length - 1];
      }
      try {
        const data = await s.call(platform, 'musicUrl', { type: quality || qs[0], musicInfo: info });
        if (typeof data === 'string' && /^https?:\/\//.test(data)) {
          s.failCount = 0;
          s.lastUsed = Date.now();
          return { url: data, script: s.name, quality: quality || qs[0] };
        }
        tried.push({ script: s.name, error: '返回空地址' });
        s.failCount += 1;
      } catch (e) {
        tried.push({ script: s.name, error: e.message });
        s.failCount += 1;
      }
    }
    return { url: null, tried };
  }

  async lyric(platform, info) {
    for (const s of this.candidates(platform)) {
      if (!(s.sources[platform].actions || []).includes('lyric')) continue;
      try {
        const data = await s.call(platform, 'lyric', { musicInfo: info });
        if (data && data.lyric) return { lyric: data.lyric, tlyric: data.tlyric || '', script: s.name };
      } catch {}
    }
    return null;
  }
}

module.exports = { LxSource, SourceManager, EVENT_NAMES, SOURCE_LABEL, QUALITY_LABEL };









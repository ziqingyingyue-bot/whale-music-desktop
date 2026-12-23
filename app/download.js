'use strict';
/**
 * 下载模块：把解析到的音频流写到本地磁盘。
 * 由服务端直接写文件（不经过浏览器），避免大文件占内存、也不会因为关窗口中断。
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

/** 默认存到 音乐\鲸鱼音乐 */
function downloadDir() {
  if (process.env.WHALE_DOWNLOAD_DIR) return process.env.WHALE_DOWNLOAD_DIR;
  const base = process.env.WHALE_DATA_DIR ? path.dirname(process.env.WHALE_DATA_DIR) : rootDir();
  return path.join(os.homedir(), 'Music', '鲸鱼音乐');
}

function rootDir() {
  return __dirname;
}

/** 去掉文件名里的非法字符，并限制长度 */
function safeName(s, max = 80) {
  return (
    String(s || '')
      .replace(/[\\/:*?"<>|\r\n\t]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[.\s]+|[.\s]+$/g, '')
      .slice(0, max) || '未命名'
  );
}

function guessExt(contentType, url) {
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('flac')) return '.flac';
  if (ct.includes('mp4') || ct.includes('m4a') || ct.includes('aac')) return '.m4a';
  if (ct.includes('ogg')) return '.ogg';
  if (ct.includes('wav')) return '.wav';
  if (ct.includes('mpeg') || ct.includes('mp3')) return '.mp3';
  const m = String(url || '').match(/\.(mp3|flac|m4a|aac|ogg|wav)(\?|$)/i);
  return m ? '.' + m[1].toLowerCase() : '.mp3';
}

/** 同名文件自动加 (2)(3)… */
function uniquePath(dir, base, ext) {
  let p = path.join(dir, base + ext);
  let i = 2;
  while (fs.existsSync(p)) {
    p = path.join(dir, base + ' (' + i + ')' + ext);
    i += 1;
  }
  return p;
}

/**
 * 下载一首歌
 * @param {{id,name,artist}} song
 * @param {string} quality standard|higher|lossless
 * @param {(song, quality) => Promise<{ok,url,source,script}>} resolve
 */
async function downloadOne(song, quality, resolve) {
  const dir = downloadDir();
  fs.mkdirSync(dir, { recursive: true });

  const r = await resolve(song, quality);
  if (!r || !r.ok || !r.url) {
    throw new Error('这首歌没有可用的下载音源');
  }
  // HLS 音源（A 站）是分片流，没做合并，直接说清楚而不是存个文本文件
  if (r.hls || /\.m3u8(\?|$)/i.test(r.url)) {
    throw new Error('这个音源是 HLS 流，暂不支持下载');
  }

  const headers = { 'User-Agent': UA, Referer: 'https://music.163.com/' };
  const res = await fetch(r.url, { headers, redirect: 'follow', signal: AbortSignal.timeout(60000) });
  if (!res.ok || !res.body) throw new Error('下载失败：HTTP ' + res.status);

  const ext = guessExt(res.headers.get('content-type'), r.url);
  const base = safeName(song.artist) + ' - ' + safeName(song.name);
  const file = uniquePath(dir, base, ext);

  const tmp = file + '.part';
  await new Promise((resolveP, rejectP) => {
    const out = fs.createWriteStream(tmp);
    const reader = res.body.getReader();
    const pump = async () => {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!out.write(Buffer.from(value))) {
            await new Promise((r2) => out.once('drain', r2));
          }
        }
        out.end(() => resolveP());
      } catch (e) {
        rejection(e);
      }
    };
    const rejection = (e) => {
      try {
        out.destroy();
      } catch {}
      try {
        fs.unlinkSync(tmp);
      } catch {}
      rejectP(e);
    };
    out.on('error', rejection);
    pump();
  });

  // 太小的文件基本是错误页
  const size = fs.statSync(tmp).size;
  if (size < 20 * 1024) {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    throw new Error('下载内容异常（只有 ' + Math.round(size / 1024) + 'KB）');
  }
  fs.renameSync(tmp, file);
  return { file, size, source: r.source, script: r.script || null, quality: r.quality || quality };
}

module.exports = { downloadOne, downloadDir, safeName, guessExt };

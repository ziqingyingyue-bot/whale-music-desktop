'use strict';
/* 桌宠控制：上报音源/音质，并支持桌宠下发切歌与切换指令 */
const fs = require('fs');
const path = require('path');

/* ---------- 服务端：放宽指令白名单 ---------- */
const svFile = path.join(__dirname, '..', 'server.js');
let sv = fs.readFileSync(svFile, 'utf8');

const oldCmd = `          if (cmd === 'toggle' || cmd === 'show' || cmd === 'next' || cmd === 'prev') {
            pendingCmd = { cmd, at: Date.now() };
          }`;
const newCmd = `          const ALLOWED = ['toggle', 'show', 'next', 'prev', 'cycleSource', 'cycleQuality', 'mute'];
          if (ALLOWED.includes(cmd)) {
            pendingCmd = { cmd, at: Date.now() };
          }`;
if (!sv.includes(oldCmd)) { console.error('指令白名单锚点未找到'); process.exit(1); }
sv = sv.replace(oldCmd, newCmd);

/* 状态字段里增加 source / quality / volume */
const oldState = `            for (const k of ['title', 'artist', 'lyric']) {
              if (typeof body[k] === 'string') nowState[k] = body[k].slice(0, 300);
            }`;
const newState = `            for (const k of ['title', 'artist', 'lyric', 'source', 'quality']) {
              if (typeof body[k] === 'string') nowState[k] = body[k].slice(0, 300);
            }`;
if (!sv.includes(oldState)) { console.error('状态字段锚点未找到'); process.exit(1); }
sv = sv.replace(oldState, newState);

const oldDefault = `const nowState = { title: '', artist: '', paused: true, lyric: '', time: 0, duration: 0, at: 0 };`;
const newDefault = `const nowState = {
  title: '',
  artist: '',
  paused: true,
  lyric: '',
  source: '',
  quality: '',
  time: 0,
  duration: 0,
  at: 0,
};`;
if (sv.includes(oldDefault)) sv = sv.replace(oldDefault, newDefault);

fs.writeFileSync(svFile, sv, 'utf8');
console.log('server.js: 指令与状态字段已扩展');

/* ---------- 前端：上报 + 执行新指令 ---------- */
const appFile = path.join(__dirname, '..', 'renderer', 'js', 'app.js');
let s = fs.readFileSync(appFile, 'utf8');

/* 1) 上报音源/音质 */
const oldReport = `            time: a.currentTime || 0,
            duration: a.duration || 0,`;
const newReport = `            source: (SOURCES.find((x) => x.id === player.source) || {}).name || player.source || '',
            quality: (QUALITY.find((x) => x.id === player.quality) || {}).name || '',
            time: a.currentTime || 0,
            duration: a.duration || 0,`;
if (!s.includes(oldReport)) { console.error('上报锚点未找到'); process.exit(1); }
s = s.replace(oldReport, newReport);

/* 2) 新增循环切换函数（放在桌宠逻辑之前） */
const anchor = `  /* -------------------------------- 桌宠 -------------------------------- */`;
const helpers = `  /* --------------------- 桌宠下发的循环切换（音源/音质） --------------------- */

  /** 桌宠点「音源」：按列表循环，并同步界面与设置 */
  function cycleSource(dir) {
    const ids = SOURCES.map((x) => x.id);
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

${anchor}`;
if (!s.includes(anchor)) { console.error('桌宠段落锚点未找到'); process.exit(1); }
s = s.replace(anchor, helpers);

/* 3) 执行新指令 */
const oldExec = `          if (r.cmd === 'toggle') player.toggle();
          else if (r.cmd === 'next') player.next(false);
          else if (r.cmd === 'prev') player.prev();`;
const newExec = `          if (r.cmd === 'toggle') player.toggle();
          else if (r.cmd === 'next') player.next(false);
          else if (r.cmd === 'prev') player.prev();
          else if (r.cmd === 'cycleSource') cycleSource(1);
          else if (r.cmd === 'cycleQuality') cycleQuality();
          else if (r.cmd === 'mute') player.toggleMute();`;
if (!s.includes(oldExec)) { console.error('指令执行锚点未找到'); process.exit(1); }
s = s.replace(oldExec, newExec);

fs.writeFileSync(appFile, s, 'utf8');
console.log('app.js: 指令执行与上报已扩展');

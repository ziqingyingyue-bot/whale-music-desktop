/* 鲸鱼音乐 · 播放引擎
 * 支持：顺序 / 列表循环 / 单曲循环 / 随机
 * 音效：标准 / 影院包围 / 7.1.4 空间音效（Web Audio 虚拟音道）
 */
(function () {
  'use strict';

  const MODES = [
    { id: 'order', name: '顺序播放', icon: 'order' },
    { id: 'loop', name: '列表循环', icon: 'loop' },
    { id: 'single', name: '单曲循环', icon: 'single' },
    { id: 'shuffle', name: '随机播放', icon: 'shuffle' },
  ];

  /* 7.1.4 虚拟声道布局（角度°、仰角°、距离 m） */
  const SPEAKERS = [
    { id: 'FL', label: '前置左', az: -30, el: 0, dist: 2.2, g: 0.30 },
    { id: 'FR', label: '前置右', az: 30, el: 0, dist: 2.2, g: 0.30 },
    { id: 'C', label: '中置', az: 0, el: 0, dist: 2.0, g: 0.26 },
    { id: 'SW', label: '低音', az: 0, el: -20, dist: 2.0, g: 0.16, lowpass: 120 },
    { id: 'SL', label: '环绕左', az: -110, el: 0, dist: 2.4, g: 0.26 },
    { id: 'SR', label: '环绕右', az: 110, el: 0, dist: 2.4, g: 0.26 },
    { id: 'RL', label: '后置左', az: -150, el: 0, dist: 2.6, g: 0.22 },
    { id: 'RR', label: '后置右', az: 150, el: 0, dist: 2.6, g: 0.22 },
    { id: 'Tfl', label: '顶置前置左', az: -35, el: 48, dist: 2.4, g: 0.18 },
    { id: 'Tfr', label: '顶置前置右', az: 35, el: 48, dist: 2.4, g: 0.18 },
    { id: 'Tsl', label: '顶置环绕左', az: -115, el: 52, dist: 2.6, g: 0.16 },
    { id: 'Tsr', label: '顶置环绕右', az: 115, el: 52, dist: 2.6, g: 0.16 },
  ];

  const ENHANCE_PRESETS = {
    off: { name: '关闭', dry: 1, wet: 0, speakers: 0, hall: 0, mid: 0, air: 0, height: 1 },
    standard: { name: '标准', dry: 0.92, wet: 0.06, speakers: 2, hall: 0, mid: 0, air: 0, height: 1 },
    cinema: { name: '影院包围', dry: 0.74, wet: 0.3, speakers: 8, hall: 0, mid: 0, air: 0, height: 1 },
    spatial: { name: '7.1.4 空间音效', dry: 0.5, wet: 0.18, speakers: 12, hall: 0, mid: 0, air: 0, height: 1 },
    // 3D 环绕：8 只音箱整体绕头旋转，同时上下轻微起伏
    orbit: {
      name: '3D 环绕声',
      dry: 0.58,
      wet: 0.14,
      hall: 0.08,
      speakers: 8,
      mid: 0,
      air: 1.5,
      height: 1.1,
      orbit: true,
    },
    // 空洞环绕：12 声道全开 + 长混响尾 + 中频凹陷 + 高频空气感 + 顶置强化
    hollow: {
      name: '7.1.4 空洞环绕',
      dry: 0.46,
      wet: 0.18,
      hall: 0.5,
      speakers: 12,
      mid: -8.5,
      air: 6.5,
      height: 1.95,
    },
    // 柏林之声：高解析、声场开阔、人声通透；低频紧致、高频丝滑，少染色的监听风格
    burmester: {
      name: '柏林之声',
      dry: 0.86,
      wet: 0.1,
      hall: 0.035,
      speakers: 6,
      pick: ['FL', 'FR', 'C', 'SW', 'SL', 'SR'],
      mid: -0.8,
      pres: 2.0,
      air: 3.2,
      low: 1.8,
      height: 1.08,
    },
    // 曼哈顿音效：暖厚低频 + 宽阔环绕 + 夜色大厅，像坐在爵士现场的前排
    manhattan: {
      name: '曼哈顿音效',
      dry: 0.76,
      wet: 0.18,
      hall: 0.16,
      speakers: 8,
      pick: ['FL', 'FR', 'C', 'SW', 'SL', 'SR', 'RL', 'RR'],
      mid: 0.6,
      pres: 1.0,
      air: -0.6,
      low: 3.2,
      height: 1.0,
    },
  };

  function makeImpulse(ctx, seconds, decay) {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * (i < rate * 0.01 ? 0 : 1);
      }
    }
    return buf;
  }

  function parseLrc(text) {
    if (!text) return [];
    const out = [];
    const lines = text.split('\n');
    const re = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
    for (const line of lines) {
      const times = [];
      let m;
      re.lastIndex = 0;
      while ((m = re.exec(line))) {
        const min = Number(m[1]);
        const sec = Number(m[2]);
        const frac = m[3] ? Number(m[3].padEnd(3, '0').slice(0, 3)) / 1000 : 0;
        times.push(min * 60 + sec + frac);
      }
      if (!times.length) continue;
      const content = line.replace(re, '').trim();
      if (!content) continue;
      for (const t of times) out.push({ t, text: content });
    }
    out.sort((a, b) => a.t - b.t);
    return out;
  }

  /** 把翻译歌词按时间戳并入主歌词 */
  function mergeTranslation(lines, trans) {
    if (!trans || !trans.length) return lines;
    const map = new Map();
    for (const l of trans) map.set(Math.round(l.t * 100), l.text);
    for (const l of lines) {
      const key = Math.round(l.t * 100);
      if (map.has(key)) l.trans = map.get(key);
    }
    return lines;
  }

  class Player {
    constructor(audio, callbacks) {
      this.audio = audio;
      this.h = callbacks || {};
      this.queue = [];
      this.index = -1;
      this.mode = 'order';
      this.source = 'auto';
      this.enhance = 'off';
      this.volume = 0.8;
      this.muted = false;
      this.loading = false;
      this.failed = new Set();
      this.streak = 0;
      this.speed = 1; // 播放倍速
      this.pitch = 0; // 变调半音数
      this.token = 0;
      this.lyrics = [];
      this.ctx = null;
      this.nodes = null;
      this._raf = 0;
      this._playedFlag = false;
      this._stopping = false;

      audio.addEventListener('ended', () => {
      // 定时关闭选了「播完当前这首」：放完就停，不自动下一首
      if (window.sleepTimer && window.sleepTimer.endOfTrack) {
        window.sleepTimer.clear();
        this.pause();
        if (this.h.onToast) this.h.onToast('定时关闭：当前歌曲已播完，已暂停');
        return;
      }
      this.next(true);
    });
      audio.addEventListener('error', () => this._onError());
      audio.addEventListener('playing', () => {
        this.loading = false;
        this.streak = 0;
        this._emitState();
        this._tickLoop();
        if (!this._playedFlag && this.current) {
          this._playedFlag = true;
          api.addStats({ played: 1 }).catch(() => {});
          api.addRecent(this.current).catch(() => {});
        }
      });
      audio.addEventListener('pause', () => {
        this._emitState();
        cancelAnimationFrame(this._raf);
      });
      audio.addEventListener('waiting', () => {
        this.loading = true;
        this._emitState();
      });
      audio.addEventListener('canplay', () => {
        this.loading = false;
        this._emitState();
      });
      audio.addEventListener('loadedmetadata', () => this._emitTime());
      audio.addEventListener('timeupdate', () => this._emitTime());
    }

    /* ------------------------------- 状态 ------------------------------- */

    get current() {
      return this.queue[this.index] || null;
    }

    get playing() {
      return !this.audio.paused && !this.audio.ended && !!this.audio.src;
    }

    get duration() {
      return Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
    }

    _emitState() {
      this.h.onState && this.h.onState(this.playing, this.loading);
    }

    _emitTime() {
      this.h.onTime && this.h.onTime(this.audio.currentTime || 0, this.duration);
    }

    _tickLoop() {
      cancelAnimationFrame(this._raf);
      const step = () => {
        this._emitTime();
        if (!this.audio.paused) this._raf = requestAnimationFrame(step);
      };
      this._raf = requestAnimationFrame(step);
    }

    /* ------------------------------- 队列 ------------------------------- */

    /** 存一份队列，刷新/重开程序后能接上 */
    _saveQueue() {
      try {
        const data = {
          songs: this.queue.slice(0, 300),
          index: this.index,
          mode: this.mode,
        };
        localStorage.setItem('whale.queue', JSON.stringify(data));
      } catch {}
    }

    /** 启动时恢复队列（不自动播放，等用户点） */
    restoreQueue() {
      try {
        const raw = localStorage.getItem('whale.queue');
        if (!raw) return false;
        const d = JSON.parse(raw);
        if (!d || !Array.isArray(d.songs) || !d.songs.length) return false;
        this.queue = d.songs.filter((s) => s && s.id).map((s) => ({ ...s, id: String(s.id) }));
        this.mode = d.mode || this.mode;
        this.index = Math.max(0, Math.min(Number(d.index) || 0, this.queue.length - 1));
        this.h.onQueue && this.h.onQueue(this.queue, this.index);
        this.h.onTrack && this.h.onTrack(this.current);
        return true;
      } catch {
        return false;
      }
    }

    setQueue(songs, startIndex = 0, autoplay = true) {
      const list = (songs || []).filter((s) => s && s.id);
      this.queue = list.map((s) => ({ ...s, id: String(s.id) }));
      this.failed.clear();
      this.streak = 0;
      this._saveQueue();
      this.h.onQueue && this.h.onQueue(this.queue, this.index);
      if (!this.queue.length) {
        this.stop();
        return;
      }
      const i = Math.max(0, Math.min(startIndex, this.queue.length - 1));
      if (autoplay) this.playAt(i);
      else {
        this.index = i;
        this.h.onTrack && this.h.onTrack(this.current);
      }
    }

    append(songs) {
      const add = (songs || []).filter((s) => s && s.id && !this.queue.some((q) => q.id === String(s.id)));
      this.queue.push(...add.map((s) => ({ ...s, id: String(s.id) })));
      this._saveQueue();
      this.h.onQueue && this.h.onQueue(this.queue, this.index);
      return add.length;
    }

    /* -------------------------- 倍速 / 变调 -------------------------- */

    /** 加载变调 worklet（失败就只用直通，不影响正常播放） */
    async _ensureShifter() {
      if (this._shifterNode || this._shifterFailed) return;
      if (!this.ctx || !this.ctx.audioWorklet) {
        this._shifterFailed = true;
        return;
      }
      try {
        await this.ctx.audioWorklet.addModule('/js/pitch-worklet.js');
        const node = new AudioWorkletNode(this.ctx, 'pitch-shifter', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          // 构造时就带上比例，避免端口消息晚于音频线程
          processorOptions: { ratio: Math.pow(2, (this.pitch || 0) / 12) },
        });
        this.shifterIn.connect(node).connect(this.shifterWet);
        this._shifterNode = node;
        // 挂上后立刻按当前设置生效
        this.setPitch(this.pitch || 0);
      } catch (e) {
        this._shifterFailed = true;
        console.warn('[鲸鱼音乐] 变调模块加载失败：', e && e.message);
      }
    }

    /**
     * 倍速：0.5 ~ 2.0。preservesPitch 让浏览器做时间伸缩，
     * 所以变速时音高不变，和下面的变调互不干扰。
     */
    setSpeed(rate) {
      const v = Math.max(0.5, Math.min(2, Number(rate) || 1));
      this.speed = v;
      try {
        this.audio.preservesPitch = true;
        this.audio.mozPreservesPitch = true;
        this.audio.webkitPreservesPitch = true;
      } catch {}
      try {
        this.audio.playbackRate = v;
      } catch {}
      this.h.onSpeed && this.h.onSpeed(v);
    }

    /** 变调：-6 ~ +6 半音，0 表示直通 */
    setPitch(semitones) {
      const st = Math.max(-6, Math.min(6, Number(semitones) || 0));
      this.pitch = st;
      if (!this._shifterNode) {
        // worklet 还没好（或不可用）：保持直通
        if (this.shifterBypass) this.shifterBypass.gain.value = 1;
        if (this.shifterWet) this.shifterWet.gain.value = 0;
        this.h.onPitch && this.h.onPitch(st);
        return;
      }
      const active = Math.abs(st) > 0.01;
      // 切换瞬间淡一下，避免爆音
      const t = this.ctx.currentTime;
      const g = active ? 1 : 0;
      try {
        this.shifterBypass.gain.setTargetAtTime(1 - g, t, 0.02);
        this.shifterWet.gain.setTargetAtTime(g, t, 0.02);
        this._shifterNode.port.postMessage({ ratio: Math.pow(2, st / 12) });
      } catch {}
      this.h.onPitch && this.h.onPitch(st);
    }

    /** 拖动排序：把 from 移到 to（当前播放的那首会跟着换位置） */
    move(from, to) {
      const n = this.queue.length;
      if (from === to || from < 0 || to < 0 || from >= n || to >= n) return false;
      const [item] = this.queue.splice(from, 1);
      this.queue.splice(to, 0, item);
      if (this.index === from) this.index = to;
      else if (from < this.index && to >= this.index) this.index -= 1;
      else if (from > this.index && to <= this.index) this.index += 1;
      this._saveQueue();
      this.h.onQueue && this.h.onQueue(this.queue, this.index);
      return true;
    }

    removeAt(i) {
      if (i < 0 || i >= this.queue.length) return;
      const wasCurrent = i === this.index;
      this.queue.splice(i, 1);
      if (i < this.index) this.index -= 1;
      else if (wasCurrent) this.index = Math.min(this.index, this.queue.length - 1);
      this.h.onQueue && this.h.onQueue(this.queue, this.index);
      this._saveQueue();
      if (!this.queue.length) this.stop();
      else if (wasCurrent) this.playAt(this.index);
    }

    clear() {
      this.stop();
      this.queue = [];
      this.index = -1;
      this._saveQueue();
      this.h.onQueue && this.h.onQueue([], -1);
      this.h.onTrack && this.h.onTrack(null);
    }

    /* ------------------------------- 播放 ------------------------------- */

    async playAt(i) {
      if (!this.queue.length) return;
      this.index = (i + this.queue.length) % this.queue.length;
      const song = this.current;
      this.loading = true;
      this._playedFlag = false;
      this.h.onTrack && this.h.onTrack(song);
      this._emitState();

      const token = ++this.token;
      let res;
      try {
        res = await api.resolve(song, this.source, this.quality || 'standard');
      } catch (e) {
        res = { ok: false };
      }
      if (token !== this.token) return; // 已被更晚的请求取代

      if (!res || !res.ok) {
        this.loading = false;
        this._emitState();
        // 付费独家：QQ / 酷狗的会员限定曲，各平台都拿不到直链
        const paid = res && res.error === 'PAID_ONLY';
        const msg = paid
          ? '这首是付费独家（QQ / 酷狗会员限定），暂时没有可用音源'
          : this.queue.length > 1
          ? '这首歌暂不可播放，已跳过（可换个音源试试）'
          : '曲库不同，找不到的歌换个源试试';
        this.h.onToast && this.h.onToast(msg);
        if (paid) {
          // 付费曲不必连续重试，直接停下让用户决定
          this.streak = 0;
          return;
        }
        if (this.queue.length > 1) {
          this.streak += 1;
          if (this.streak < this.queue.length) {
            setTimeout(() => this.next(true), 700);
          } else {
            this.streak = 0;
            this.h.onToast && this.h.onToast('这一区的海底没有回音了，换个歌单试试');
          }
        }
        return;
      }

      if (res.downgraded === 'lossless') {
        this.h.onToast && this.h.onToast('无损音质需要会员，本次以高清播放');
      }
      // VIP 曲目各平台只给试听片段时，明确告诉用户，别让人以为歌坏了
      if (res.trial) {
        this.h.onToast && this.h.onToast('VIP 曲目：各平台只提供试听片段');
      }
      this.playingSource = res.source;
      this._stopping = false;
      if (res.hls) {
        // A 站等 HLS 音源：交给 hls.js 喂给同一个 audio 元素，
        // Web Audio（7.1.4）那条链路完全不用改
        if (!this._playHls(res.stream)) {
          // 播不了新歌就把上一首停掉，否则界面显示新歌、耳朵里还是旧歌
          try {
            this.audio.pause();
          } catch {}
          this.loading = false;
          this._emitState();
          this.h.onResolved && this.h.onResolved(res, song);
          return;
        }
      } else {
        this._destroyHls();
        this.audio.src = res.stream;
      }
      this._ensureGraph();
      // 有音频图时音量交给 master 增益，否则直接用元素音量兜底
      this.audio.volume = this.nodes ? 1 : this.muted ? 0 : this.volume;
      try {
        await this.ctx?.resume();
        await this.audio.play();
      } catch (e) {
        this.loading = false;
        this._emitState();
        this.h.onToast && this.h.onToast('播放失败：' + (e.message || '未知错误'));
      }
      this.h.onResolved && this.h.onResolved(res, song);
    }

    /** HLS：用 hls.js 接到同一个 audio 元素上 */
    _playHls(src) {
      const Hls = window.Hls;
      if (!Hls || !Hls.isSupported()) {
        this.h.onToast && this.h.onToast('这个音源是 HLS 流，当前浏览器不支持');
        this.loading = false;
        this._emitState();
        return false; // 告诉调用方别再往下走，否则会用上一首的 src 继续播
      }
      if (!this._hls) {
        this._hls = new Hls({ enableWorker: true, lowLatencyMode: false });
        this._hls.attachMedia(this.audio);
        this._hls.on(Hls.Events.ERROR, (evt, data) => {
          if (data && data.fatal) {
            this.h.onToast && this.h.onToast('A站音源播放失败，已跳过');
            try {
              this._hls.destroy();
            } catch {}
            this._hls = null;
            this._onError();
          }
        });
      }
      this._hls.loadSource(src);
      return true;
    }

    /** 切回普通音源时销毁 HLS，避免它还占着同一个 audio 元素 */
    _destroyHls() {
      if (this._hls) {
        try {
          this._hls.destroy();
        } catch {}
        this._hls = null;
      }
    }

    /** 解码/网络/格式错误统一处理：提示 + 自动跳下一首 */
    _onError() {
      if (this._stopping || !this.audio.getAttribute('src')) return;
      this.loading = false;
      this._emitState();
      const code = this.audio.error && this.audio.error.code;
      const reason = { 1: '播放被中止', 2: '网络错误', 3: '解码失败', 4: '格式不支持' }[code] || '播放出错';
      if (this.queue.length > 1) {
        this.h.onToast && this.h.onToast(reason + '，已切到下一首');
        this.streak += 1;
        if (this.streak < this.queue.length) {
          const idx = this.index;
          setTimeout(() => {
            if (this.index === idx && this.audio.error) this.next(true);
          }, 600);
        } else {
          this.streak = 0;
          this.h.onToast && this.h.onToast('这一区的海底没有回音了，换个歌单试试');
        }
      } else {
        this.h.onToast && this.h.onToast(reason + '，这首歌暂时播放不了');
      }
    }

    async toggle() {
      if (!this.queue.length) return;
      if (!this.audio.src) return this.playAt(this.index >= 0 ? this.index : 0);
      if (this.audio.paused) {
        try {
          await this.ctx?.resume();
          await this.audio.play();
        } catch {}
      } else {
        this.audio.pause();
      }
    }

    /** 暂停（不改变当前曲目与进度）；定时关闭、曲末暂停会用到 */
    pause() {
      try {
        this.audio.pause();
      } catch {}
      this._emitState();
    }

    stop() {
      this._stopping = true; // 主动停止时不要触发错误跳过逻辑
      this.token += 1; // 作废正在进行的解析请求
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
      this.loading = false;
      this._emitState();
    }

    next(auto = false) {
      if (!this.queue.length) return;
      if (auto) {
        if (this.mode === 'single') return this.playAt(this.index);
        if (this.mode === 'order' && this.index >= this.queue.length - 1) {
          this.stop();
          this.h.onToast && this.h.onToast('顺序播放已到最后一首');
          return;
        }
      }
      if (this.mode === 'shuffle' && this.queue.length > 1) {
        let n = this.index;
        while (n === this.index) n = Math.floor(Math.random() * this.queue.length);
        return this.playAt(n);
      }
      return this.playAt(this.index + 1);
    }

    prev() {
      if (!this.queue.length) return;
      if (this.audio.currentTime > 4) {
        this.audio.currentTime = 0;
        return;
      }
      if (this.mode === 'shuffle' && this.queue.length > 1) {
        let n = this.index;
        while (n === this.index) n = Math.floor(Math.random() * this.queue.length);
        return this.playAt(n);
      }
      this.playAt(this.index - 1);
    }

    seek(sec) {
      if (!Number.isFinite(sec)) return;
      const d = this.duration;
      this.audio.currentTime = Math.max(0, Math.min(sec, d ? d - 0.2 : sec));
      this._emitTime();
    }

    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, v));
      this.muted = this.volume === 0;
      this._applyVolume();
      return this.volume;
    }

    toggleMute() {
      this.muted = !this.muted;
      // 音量本来就在 0 时，取消静音要恢复一个能听见的音量
      if (!this.muted && this.volume === 0) this.volume = 0.6;
      this._applyVolume();
      return this.muted;
    }

    _applyVolume() {
      const v = this.muted ? 0 : this.volume;
      if (this.nodes) {
        const t = this.ctx.currentTime;
        this.nodes.master.gain.setTargetAtTime(v, t, 0.02);
      } else {
        this.audio.volume = v;
      }
      this.h.onVolume && this.h.onVolume(v);
    }

    setMode(m) {
      this.mode = m;
      this.h.onMode && this.h.onMode(m);
    }

    cycleMode() {
      const i = MODES.findIndex((x) => x.id === this.mode);
      this.setMode(MODES[(i + 1) % MODES.length].id);
      return this.mode;
    }

    setSource(s) {
      this.source = s;
      this.failed.clear();
    }

    setEnhance(mode) {
      this.enhance = mode;
      this._ensureGraph();
      this._applyEnhance();
      this.h.onEnhance && this.h.onEnhance(mode);
    }

    /* ------------------------------ 音频图 ------------------------------ */

    _ensureGraph() {
      if (this.ctx) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        const ctx = new AC();
        const src = ctx.createMediaElementSource(this.audio);
        const input = ctx.createGain();
        input.gain.value = 1;

        // 变调：src → shifterIn → [直通 / worklet] → input
        const shifterIn = ctx.createGain();
        shifterIn.gain.value = 1;
        const bypass = ctx.createGain();
        bypass.gain.value = 1; // 默认直通
        const shifterWet = ctx.createGain();
        shifterWet.gain.value = 0;
        src.connect(shifterIn);
        shifterIn.connect(bypass).connect(input);
        shifterIn.connect(shifterWet).connect(input);

        this.shifterIn = shifterIn;
        this.shifterBypass = bypass;
        this.shifterWet = shifterWet;

        const pre = ctx.createGain();
        pre.gain.value = 1;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -8;
        comp.knee.value = 12;
        comp.ratio.value = 3;
        comp.attack.value = 0.004;
        comp.release.value = 0.22;
        const master = ctx.createGain();
        master.gain.value = this.muted ? 0 : this.volume;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;

        const dry = ctx.createGain();
        dry.gain.value = 1;
        input.connect(dry).connect(pre);

        const conv = ctx.createConvolver();
        conv.buffer = makeImpulse(ctx, 2.8, 2.6);
        const wet = ctx.createGain();
        wet.gain.value = 0;
        input.connect(conv).connect(wet).connect(pre);

        // 空洞环绕专用：更长衰减的大厅混响
        const convHall = ctx.createConvolver();
        convHall.buffer = makeImpulse(ctx, 4.6, 1.35);
        const hall = ctx.createGain();
        hall.gain.value = 0;
        input.connect(convHall).connect(hall).connect(pre);

        // 低频搁架（柏林之声 / 曼哈顿的低频塑形）
        const eqLow = ctx.createBiquadFilter();
        eqLow.type = 'lowshelf';
        eqLow.frequency.value = 105;
        eqLow.gain.value = 0;

        // 中频挖空（空洞感）+ 人声临场感 + 高频空气感
        const eqMid = ctx.createBiquadFilter();
        eqMid.type = 'peaking';
        eqMid.frequency.value = 900;
        eqMid.Q.value = 1.35;
        eqMid.gain.value = 0;

        const eqPres = ctx.createBiquadFilter();
        eqPres.type = 'peaking';
        eqPres.frequency.value = 2800;
        eqPres.Q.value = 0.9;
        eqPres.gain.value = 0;

        const eqAir = ctx.createBiquadFilter();
        eqAir.type = 'highshelf';
        eqAir.frequency.value = 6500;
        eqAir.gain.value = 0;

        pre.connect(eqLow).connect(eqMid).connect(eqPres).connect(eqAir).connect(comp).connect(master).connect(analyser).connect(ctx.destination);

        const speakers = SPEAKERS.map((s) => {
          const delay = ctx.createDelay(0.05);
          delay.delayTime.value = s.dist / 343;
          const pan = ctx.createPanner();
          pan.panningModel = 'HRTF';
          pan.distanceModel = 'inverse';
          pan.refDistance = 1;
          pan.rolloffFactor = 0.9;
          pan.maxDistance = 12;
          const rad = (s.az * Math.PI) / 180;
          const el = (s.el * Math.PI) / 180;
          pan.positionX.value = Math.cos(el) * Math.sin(rad) * s.dist;
          pan.positionY.value = Math.sin(el) * s.dist;
          pan.positionZ.value = -Math.cos(el) * Math.cos(rad) * s.dist;
          const g = ctx.createGain();
          g.gain.value = 0;
          let head = delay;
          if (s.lowpass) {
            const lp = ctx.createBiquadFilter();
            lp.type = 'lowpass';
            lp.frequency.value = s.lowpass;
            delay.connect(lp);
            head = lp;
          }
          head.connect(pan).connect(g).connect(pre);
          input.connect(delay);
          // 保留 pan 引用：3D 环绕模式要实时改它的位置
          return { ...s, node: g, pan, baseAz: s.az, baseEl: s.el, dist: s.dist };
        });

        this.ctx = ctx;
        // ctx 就绪之后再加载变调模块（这一步是异步的，失败不影响播放）
        this._ensureShifter().catch(() => {});
        this.nodes = { src, input, pre, comp, master, analyser, dry, wet, conv, convHall, hall, eqLow, eqMid, eqPres, eqAir, speakers };
        // 建图时就把当前音效预设和音量套上去，否则首次播放会是默认干声
        this._applyEnhance();
      } catch (e) {
        console.warn('音频图创建失败，退回普通播放', e);
      }
    }

    _applyEnhance() {
      if (!this.nodes) return;
      const preset = ENHANCE_PRESETS[this.enhance] || ENHANCE_PRESETS.off;
      const t = this.ctx.currentTime;
      const ramp = (param, v) => param.setTargetAtTime(v, t, 0.08);

      ramp(this.nodes.dry.gain, preset.dry);
      ramp(this.nodes.wet.gain, preset.wet);
      if (this.nodes.hall) ramp(this.nodes.hall.gain, preset.hall || 0);
      if (this.nodes.eqLow) ramp(this.nodes.eqLow.gain, preset.low || 0);
      if (this.nodes.eqMid) ramp(this.nodes.eqMid.gain, preset.mid || 0);
      if (this.nodes.eqPres) ramp(this.nodes.eqPres.gain, preset.pres || 0);
      if (this.nodes.eqAir) ramp(this.nodes.eqAir.gain, preset.air || 0);

      // 顶置声道额外加权：空洞环绕把「上方」拉得更明显
      const hb = preset.height || 1;
      const pick = preset.pick || null;
      this.nodes.speakers.forEach((s, i) => {
        const on = pick ? pick.includes(s.id) : i < preset.speakers;
        const isHeight = String(s.id).startsWith('T');
        const gain = on ? s.g * (isHeight ? hb : 1) : 0;
        ramp(s.node.gain, gain);
      });
      ramp(this.nodes.master.gain, this.muted ? 0 : this.volume);

      // 3D 环绕：声场持续旋转；其他档位停下并恢复静态摆位
      if (preset.orbit) this._startOrbit();
      else this._stopOrbit();

      if (this.ctx.state === 'suspended') this.ctx.resume();
    }

    /* -------------------- 3D 环绕：让声场绕着听者转 -------------------- */

    /** 把某个音箱摆到指定的方位角/俯仰角 */
    _place(speaker, azDeg, elDeg) {
      if (!speaker.pan) return;
      const rad = (azDeg * Math.PI) / 180;
      const el = (elDeg * Math.PI) / 180;
      const d = speaker.dist || 2.4;
      const p = speaker.pan;
      const t = this.ctx.currentTime + 0.02;
      const x = Math.cos(el) * Math.sin(rad) * d;
      const y = Math.sin(el) * d;
      const z = -Math.cos(el) * Math.cos(rad) * d;
      try {
        p.positionX.setTargetAtTime(x, t, 0.04);
        p.positionY.setTargetAtTime(y, t, 0.04);
        p.positionZ.setTargetAtTime(z, t, 0.04);
      } catch {
        // 老浏览器没有 positionX，退回 setPosition
        try {
          p.setPosition(x, y, z);
        } catch {}
      }
    }

    _startOrbit() {
      if (this._orbitTimer) return;
      const started = this.ctx.currentTime;
      const tick = () => {
        if (!this.nodes) return;
        const el = this.ctx.currentTime - started;
        // 24 秒转一圈；顶层再加 0.06Hz 的上下起伏
        const turn = (el / 24) * 360;
        this.nodes.speakers.forEach((s, i) => {
          const on = i < (ENHANCE_PRESETS.orbit.speakers || 8);
          if (!on) return;
          const bias = (i / 8) * 22; // 各声道错开，避免整块一起平移
          const az = (s.baseAz || 0) + turn + bias;
          const elv = (s.baseEl || 0) + Math.sin((el / 17) * Math.PI * 2 + i * 0.7) * 16;
          this._place(s, az, Math.max(-30, Math.min(80, elv)));
        });
      };
      tick();
      this._orbitTimer = setInterval(tick, 50); // 20Hz 足够平滑
    }

    _stopOrbit() {
      if (this._orbitTimer) {
        clearInterval(this._orbitTimer);
        this._orbitTimer = 0;
      }
      // 回到静态摆位
      if (this.nodes && this.nodes.speakers) {
        this.nodes.speakers.forEach((s) => this._place(s, s.baseAz || 0, s.baseEl || 0));
      }
    }

    /* ------------------------------- 歌词 ------------------------------- */

    async loadLyric(song) {
      this.lyrics = [];
      if (!song) return [];
      try {
        const d = await api.lyric(song.id);
        const main = parseLrc(d.lrc || '');
        let trans = parseLrc(d.tlyric || '');
        this.lyrics = mergeTranslation(main, trans);

        // 没有官方翻译，且是英/日/韩/俄语歌 → 后台补翻译
        // 注意：不 await —— 翻译可能要 5~25 秒，不能让歌词页一直空着
        if (!trans.length && main.length) {
          this._bgTranslate(song, main);
        }
      } catch {
        this.lyrics = [];
      }
      return this.lyrics;
    }

    /**
     * 后台补翻译：拿到结果后替换歌词并通知界面刷新。
     * 只在「还是同一首歌」时才应用，避免快速切歌时串词。
     */
    async _bgTranslate(song, main) {
      const token = this.token;
      try {
        const tr = await api.lyricTrans(song.id);
        if (token !== this.token) return; // 已经切歌
        if (!tr || !tr.ok || !Array.isArray(tr.lines) || tr.lines.length !== main.length) return;
        const mapped = [];
        for (let k = 0; k < main.length; k++) {
          const text = String(tr.lines[k] || '').trim();
          if (text) mapped.push({ t: main[k].t, text });
        }
        if (!mapped.length) return;
        this.lyrics = mergeTranslation(main, mapped);
        if (this.h && this.h.onLyricsUpdated) this.h.onLyricsUpdated(this.lyrics, song);
      } catch {}
    }

    lyricIndex(sec) {
      const ls = this.lyrics;
      if (!ls.length) return -1;
      let lo = 0,
        hi = ls.length - 1,
        ans = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (ls[mid].t <= sec + 0.12) {
          ans = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      return ans;
    }
  }

  /* 音效可视化：把当前激活的声道交给界面画点 */
  Player.SPEAKERS = SPEAKERS;
  Player.ENHANCE_PRESETS = ENHANCE_PRESETS;
  Player.MODES = MODES;
  Player.parseLrc = parseLrc;

  window.Player = Player;
})();




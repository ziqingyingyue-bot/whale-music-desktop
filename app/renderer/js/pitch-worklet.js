/**
 * 变调（pitch shift）处理器
 *
 * 原理：两条延迟抽头读取同一个环形缓冲，读指针相对写指针以速率 r 前进，
 * 因此输出音高 = r × 输入音高；延迟量周期性回绕（每 G 个采样），
 * 两条抽头相位差 G/2，用互补窗交叉淡化把回绕处的跳变盖掉，时长保持不变。
 *
 * r = 2^(semitones/12)，+12 半音就是升八度，-12 是降八度。
 */
class PitchShifter extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opt = (options && options.processorOptions) || {};
    this.size = 1 << 16; // 65536 采样，约 1.5 秒 @44.1k，足够容纳最大延迟
    this.bufL = new Float32Array(this.size);
    this.bufR = new Float32Array(this.size);
    this.wpos = 0;

    // 颗粒长度取 90ms：太短会有明显颤动，太长会有金属音
    this.grain = Math.round(sampleRate * 0.09);
    this.ratio = typeof opt.ratio === 'number' && opt.ratio > 0 ? opt.ratio : 1;
    if (typeof opt.grain === 'number' && opt.grain > 0) {
      this.grain = Math.max(256, Math.round(opt.grain));
    }
    this.phase = 0;

    this.port.onmessage = (e) => {
      const d = e.data || {};
      if (typeof d.ratio === 'number' && d.ratio > 0) this.ratio = d.ratio;
      if (typeof d.grain === 'number' && d.grain > 0) {
        this.grain = Math.max(256, Math.round(d.grain));
      }
    };
  }

  /** 环形缓冲线性插值读取 */
  _read(buf, pos) {
    const n = this.size;
    let p = pos % n;
    if (p < 0) p += n;
    const i = Math.floor(p);
    const f = p - i;
    const a = buf[i % n];
    const b = buf[(i + 1) % n];
    return a + (b - a) * f;
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || !output[0]) return true;

    const frames = output[0].length;
    const r = this.ratio;

    // 没有输入（暂停/断流）时输出静音，但继续存活
    if (!input || !input.length || !input[0]) {
      for (let c = 0; c < output.length; c++) output[c].fill(0);
      return true;
    }

    const inL = input[0];
    const inR = input[1] || input[0];

    // 1) 先把这一块写进环形缓冲
    const n = this.size;
    for (let i = 0; i < frames; i++) {
      const p = (this.wpos + i) % n;
      this.bufL[p] = inL[i] || 0;
      this.bufR[p] = inR[i] || 0;
    }
    const wStart = this.wpos;
    this.wpos = (this.wpos + frames) % n;

    // 2) 逐采样输出
    const G = this.grain;
    const drift = 1 - r; // 延迟量每采样变化
    const outL = output[0];
    const outR = output[1] || null;
    const TAU = Math.PI * 2;

    let phase = this.phase;

    for (let i = 0; i < frames; i++) {
      // 写指针在该采样时刻的位置
      const w = wStart + i + frames; // 已提前写入整块，读时基顺延

      phase += drift;
      if (phase >= G) phase -= G;
      else if (phase < -G) phase += G;

      // 两条抽头的延迟量（都保证 ≥ G，读的是已经写进来的数据）
      let dA = G + phase;
      let dB = G + ((phase + G / 2) % G);
      if (dA < 0) dA += G;
      if (dB < 0) dB += G;

      // 互补窗：正弦平方和恒为 1，交叉淡化处功率连续
      let x = phase / G;
      if (x < 0) x += 1;
      const wA = 0.5 - 0.5 * Math.cos(TAU * x);
      const wB = 1 - wA;

      const pA = w - dA;
      const pB = w - dB;

      outL[i] = this._read(this.bufL, pA) * wA + this._read(this.bufL, pB) * wB;
      if (outR) outR[i] = this._read(this.bufR, pA) * wA + this._read(this.bufR, pB) * wB;
    }

    this.phase = phase;
    if (this.phase >= G) this.phase -= G;
    if (this.phase < 0) this.phase += G;

    return true;
  }
}

registerProcessor('pitch-shifter', PitchShifter);

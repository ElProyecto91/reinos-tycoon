/** Audio 100 % procedural con Web Audio: no hay ningún archivo de sonido. */
export interface AudioState {
  /** Régimen normalizado (0.18 ralentí – 1 corte). */
  rpm: number;
  throttle: number;
  /** m/s */
  speed: number;
  skid: number;
  gear: number;
  crowd: number;
  /** Ruedas fuera del asfalto (0-1). */
  gravel: number;
  wet: boolean;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private engineGain!: GainNode;
  private oscs: { osc: OscillatorNode; ratio: number }[] = [];
  private filter!: BiquadFilterNode;
  private whistle!: OscillatorNode;
  private whistleGain!: GainNode;
  private intake!: { gain: GainNode; band: BiquadFilterNode };
  private skidGain!: GainNode;
  private squeal!: { gain: GainNode; osc: OscillatorNode };
  private windGain!: GainNode;
  private roadGain!: GainNode;
  private gravelGain!: GainNode;
  private rainGain!: GainNode;
  private crowdGain!: GainNode;
  private noise!: AudioBuffer;
  private volume = 0.7;
  private lastGear = 1;
  private boost = 0;
  private lastThrottle = 0;
  private lastTime = 0;

  /** Debe llamarse desde un gesto del usuario. */
  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx({ latencyHint: 'interactive' }));
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 6;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(limiter);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Motor: armónicos del encendido de un cuatro cilindros, saturados y filtrados.
    const n = 24;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let i = 1; i < n; i++) imag[i] = (1 / i ** 0.85) * (i % 2 ? 1 : 0.7) * (i === 3 || i === 6 ? 1.5 : 1);
    const wave = ctx.createPeriodicWave(real, imag);
    const shaper = ctx.createWaveShaper();
    shaper.curve = Float32Array.from({ length: 1024 }, (_, i) => Math.tanh(((i / 511.5) - 1) * 2.6));
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.Q.value = 1.4;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const body = ctx.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = 180;
    body.gain.value = 6;
    shaper.connect(this.filter).connect(body).connect(this.engineGain).connect(this.master);
    for (const [ratio, level, detune] of [[1, 0.42, 0], [1.004, 0.28, 7], [0.5, 0.34, -5], [0.25, 0.2, 0]]) {
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(wave);
      osc.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g).connect(shaper);
      osc.start();
      this.oscs.push({ osc, ratio });
    }

    const loop = (type: BiquadFilterType, freq: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = type;
      band.frequency.value = freq;
      band.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(band).connect(gain).connect(this.master);
      src.start(0, Math.random() * 1.9);
      return { gain, band };
    };
    this.intake = loop('bandpass', 900, 1.6);
    this.skidGain = loop('bandpass', 1300, 3).gain;
    this.windGain = loop('lowpass', 600, 0.3).gain;
    this.roadGain = loop('lowpass', 220, 0.7).gain;
    this.gravelGain = loop('highpass', 1800, 0.4).gain;
    this.rainGain = loop('highpass', 3500, 0.2).gain;
    this.crowdGain = loop('bandpass', 850, 0.8).gain;

    const tone = (type: OscillatorType) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain).connect(this.master);
      osc.start();
      return { osc, gain };
    };
    const turbo = tone('sine');
    this.whistle = turbo.osc;
    this.whistleGain = turbo.gain;
    this.squeal = tone('triangle');
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  update(s: AudioState) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const dt = Math.min(0.1, Math.max(0, t - this.lastTime));
    this.lastTime = t;
    const revs = 900 + s.rpm * 6600;
    const f = revs / 30;
    for (const { osc, ratio } of this.oscs) osc.frequency.setTargetAtTime(f * ratio, t, 0.025);
    this.filter.frequency.setTargetAtTime(420 + s.rpm * 2100 + s.throttle * 1500, t, 0.04);
    this.engineGain.gain.setTargetAtTime(0.1 + s.throttle * 0.13 + s.rpm * 0.04, t, 0.04);
    this.intake.gain.gain.setTargetAtTime(s.throttle * s.rpm * 0.11, t, 0.05);
    this.intake.band.frequency.setTargetAtTime(500 + s.rpm * 1900, t, 0.05);

    // Turbo: se carga con gas y vueltas, y sopla al soltar.
    const target = s.throttle * Math.max(0, s.rpm - 0.3) * 1.5;
    this.boost += (target - this.boost) * Math.min(1, dt * (target > this.boost ? 2.5 : 8));
    this.whistle.frequency.setTargetAtTime(1600 + this.boost * 3800, t, 0.06);
    this.whistleGain.gain.setTargetAtTime(this.boost * 0.018, t, 0.05);
    if (this.lastThrottle > 0.6 && s.throttle < 0.15 && s.rpm > 0.55) {
      this.burst(3200, 0.12, 0.28, 'highpass');
      // Petardeo del antirretardo.
      for (let i = 0; i < 4; i++) if (Math.random() < 0.6) this.burst(700, 0.3, 0.05, 'lowpass', 0.06 + i * 0.07 + Math.random() * 0.04);
    }
    this.lastThrottle = s.throttle;

    if (s.gear !== this.lastGear) {
      this.engineGain.gain.setValueAtTime(0.02, t);
      this.burst(2400, 0.1, 0.06);
      this.lastGear = s.gear;
    }
    const roll = Math.min(1, s.speed / 45);
    this.skidGain.gain.setTargetAtTime(s.gravel > 0 ? 0 : Math.min(1, s.skid * 1.6) * 0.14, t, 0.04);
    this.squeal.osc.frequency.setTargetAtTime(760 + s.skid * 260 + Math.sin(t * 31) * 25, t, 0.03);
    this.squeal.gain.gain.setTargetAtTime(s.wet || s.gravel > 0 ? 0 : Math.max(0, s.skid - 0.2) * 0.07, t, 0.05);
    this.windGain.gain.setTargetAtTime(roll ** 2 * 0.22, t, 0.1);
    this.roadGain.gain.setTargetAtTime(roll * 0.3, t, 0.1);
    this.gravelGain.gain.setTargetAtTime(s.gravel * roll * 0.32 * (0.6 + Math.random() * 0.8), t, 0.02);
    this.rainGain.gain.setTargetAtTime(s.wet ? 0.035 + roll * 0.09 : 0, t, 0.2);
    this.crowdGain.gain.setTargetAtTime(s.crowd * 0.16 * (1 + 0.5 * Math.sin(t * 7)), t, 0.1);
  }

  private burst(freq: number, level: number, dur: number, type: BiquadFilterType = 'lowpass', delay = 0) {
    const ctx = this.ctx;
    if (!ctx) return;
    const at = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(at, Math.random());
    src.stop(at + dur);
  }

  impact(strength: number) {
    this.burst(600, 0.3 + strength * 0.5, 0.3);
    this.burst(4000, 0.1 + strength * 0.2, 0.12, 'highpass');
  }

  beep(high: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = high ? 1320 : 660;
    g.gain.setValueAtTime(0.25, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (high ? 0.6 : 0.2));
    o.connect(g).connect(this.master);
    o.start();
    o.stop(ctx.currentTime + 0.7);
  }

  suspend() {
    void this.ctx?.suspend();
  }

  resume() {
    void this.ctx?.resume();
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
    this.oscs = [];
  }
}

/** Audio 100 % procedural con Web Audio: no hay ningún archivo de sonido. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private engineGain!: GainNode;
  private oscs: OscillatorNode[] = [];
  private filter!: BiquadFilterNode;
  private skidGain!: GainNode;
  private windGain!: GainNode;
  private crowdGain!: GainNode;
  private noise!: AudioBuffer;
  private volume = 0.7;
  private lastGear = 1;

  /** Debe llamarse desde un gesto del usuario. */
  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx({ latencyHint: 'interactive' }));
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 900;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.filter.connect(this.engineGain).connect(this.master);
    for (const [type, level] of [['sawtooth', 0.5], ['square', 0.28], ['triangle', 0.4]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      const g = ctx.createGain();
      g.gain.value = level;
      o.connect(g).connect(this.filter);
      o.start();
      this.oscs.push(o);
    }

    const loop = (freq: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = freq;
      band.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(band).connect(gain).connect(this.master);
      src.start();
      return gain;
    };
    this.skidGain = loop(1500, 5);
    this.windGain = loop(350, 0.5);
    this.crowdGain = loop(800, 0.9);
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  update(s: { rpm: number; throttle: number; speed: number; skid: number; gear: number; crowd: number }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = 38 + s.rpm * 165;
    this.oscs[0].frequency.setTargetAtTime(f, t, 0.03);
    this.oscs[1].frequency.setTargetAtTime(f * 0.5, t, 0.03);
    this.oscs[2].frequency.setTargetAtTime(f * 2.02, t, 0.03);
    this.filter.frequency.setTargetAtTime(500 + s.rpm * 1400 + s.throttle * 900, t, 0.05);
    this.engineGain.gain.setTargetAtTime(0.11 + s.throttle * 0.11, t, 0.05);
    if (s.gear !== this.lastGear) {
      this.engineGain.gain.setValueAtTime(0.02, t);
      this.burst(2400, 0.07, 0.05);
      this.lastGear = s.gear;
    }
    this.skidGain.gain.setTargetAtTime(Math.min(1, s.skid * 1.6) * 0.2, t, 0.04);
    this.windGain.gain.setTargetAtTime(Math.min(1, s.speed / 45) ** 2 * 0.2, t, 0.1);
    this.crowdGain.gain.setTargetAtTime(s.crowd * 0.13 * (1 + 0.5 * Math.sin(t * 7)), t, 0.1);
  }

  private burst(freq: number, level: number, dur: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(ctx.currentTime, Math.random());
    src.stop(ctx.currentTime + dur);
  }

  impact(strength: number) {
    this.burst(600, 0.25 + strength * 0.5, 0.25);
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

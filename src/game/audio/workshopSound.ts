/** Ambiente del taller: el fondo de una nave de verdad y, de vez en cuando, herramientas a distinta distancia. */
type Kind = 'pistola' | 'carraca' | 'llaves' | 'golpe' | 'caida' | 'valvula' | 'amoladora';
type Index = Record<'fondo' | Kind, [at: number, length: number][]>;

/** Lo que se oye según el puesto donde se trabaja (workshopCrew.ts) y cuando no hay obra. */
export const HEARD: Record<string, Kind[]> = {
  motor: ['carraca', 'llaves', 'carraca'], delante: ['pistola', 'golpe', 'pistola'], detras: ['pistola', 'golpe'], bajos: ['carraca', 'golpe', 'llaves'], chapa: ['amoladora', 'golpe'],
  nadie: ['llaves', 'caida', 'valvula', 'carraca', 'golpe'],
};
/** Nivel de cada sonido respecto al fondo: los agudos y los largos, más atrás. */
const LEVEL: Record<Kind, number> = { pistola: 0.3, carraca: 0.34, llaves: 0.4, golpe: 0.3, caida: 0.22, valvula: 0.3, amoladora: 0.2 };

/** Segundos hasta el siguiente ruido: nunca seguido, para que acompañe y no canse. */
export const pause = (busy: boolean, rand: number) => (busy ? 2.2 + rand * 4.5 : 6 + rand * 10);

export class WorkshopSound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private timer = 0;
  private gone = false;
  private posts: string[] = [];
  private last = '';

  constructor(private volume: number) {}

  /** Empieza (o sigue, si el navegador lo había dejado en espera hasta el primer toque). */
  async start() {
    if (this.ctx) { await this.ctx.resume().catch(() => undefined); return; }
    const ctx = (this.ctx = new AudioContext());
    const out = (this.out = ctx.createGain());
    out.gain.value = 0;
    out.connect(ctx.destination);
    const base = `${import.meta.env.BASE_URL}sonidos/taller`;
    try {
      const [index, sound] = await Promise.all([
        fetch(`${base}.json`).then((r) => (r.ok ? (r.json() as Promise<Index>) : Promise.reject(new Error(String(r.status))))),
        fetch(`${base}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((b) => ctx.decodeAudioData(b)),
      ]);
      if (this.gone) return;
      const room = ctx.createConvolver();
      room.buffer = this.echo(ctx);
      const wet = ctx.createGain();
      wet.gain.value = 0.5;
      room.connect(wet).connect(out);
      const loop = ctx.createBufferSource();
      loop.buffer = sound;
      loop.loop = true;
      [loop.loopStart] = index.fondo[0];
      loop.loopEnd = loop.loopStart + index.fondo[0][1];
      loop.connect(out);
      loop.start(0, loop.loopStart + Math.random() * index.fondo[0][1]);
      out.gain.setTargetAtTime(this.volume, ctx.currentTime, 0.8);
      const next = () => {
        this.timer = window.setTimeout(() => { if (ctx.state === 'running' && !document.hidden) this.play(ctx, sound, index, out, room); next(); }, pause(this.posts.length > 0, Math.random()) * 1000);
      };
      next();
    } catch (e) {
      console.warn('Ambiente del taller no disponible', e);
    }
  }

  private play(ctx: AudioContext, sound: AudioBuffer, index: Index, dry: AudioNode, room: AudioNode) {
    const post = this.posts.length ? this.posts[Math.floor(Math.random() * this.posts.length)] : 'nadie';
    const kinds = HEARD[post].filter((k) => k !== this.last);
    const kind = (kinds.length ? kinds : HEARD[post])[Math.floor(Math.random() * (kinds.length || HEARD[post].length))];
    this.last = kind;
    const takes = index[kind];
    const [at, length] = takes[Math.floor(Math.random() * takes.length)];
    // Cerca cuando es el coche que se mira; si no, al fondo de la nave, sin agudos.
    const far = this.posts.length ? 0.25 + Math.random() * 0.3 : 0.6 + Math.random() * 0.4;
    const src = ctx.createBufferSource();
    src.buffer = sound;
    src.playbackRate.value = 0.95 + Math.random() * 0.1;
    const dull = ctx.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 9000 * (1 - far) + 1400;
    const level = ctx.createGain();
    level.gain.value = LEVEL[kind] * (1 - 0.55 * far);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.3 - 0.65;
    const near = ctx.createGain();
    near.gain.value = 1 - 0.7 * far;
    src.connect(dull).connect(level).connect(pan);
    pan.connect(near).connect(dry);
    pan.connect(room);
    src.start(0, at, length);
  }

  /** Eco de una nave de chapa: un segundo de ruido que se apaga. */
  private echo(ctx: AudioContext) {
    const n = Math.round(ctx.sampleRate * 1.1);
    const b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (const c of [0, 1]) {
      const d = b.getChannelData(c);
      let soft = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        soft += (Math.random() * 2 - 1 - soft) * (0.75 - 0.55 * t);
        d[i] = soft * Math.exp(-5.2 * t) * 0.16;
      }
    }
    return b;
  }

  /** Puestos en los que se trabaja ahora. */
  setPosts(posts: string[]) { this.posts = posts; }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.15);
  }

  stop() {
    this.gone = true;
    window.clearTimeout(this.timer);
    const { ctx, out } = this;
    if (!ctx || !out) return;
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.12);
    window.setTimeout(() => void ctx.close(), 500);
  }
}

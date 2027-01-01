import { currentLanguage } from '../../i18n';
import type { CopilotClips } from '../copiloto/voice';
import type { Wear } from '../vehicles/damage';
import { Motor, VOICES, type Takes, type Voices } from './motor';
import workletUrl from './motor.worklet.ts?worker&url';

/** Sonido del juego: grabaciones reales (motor, derrape, grava, cambio y copiloto) mezcladas con Web Audio. */
export interface AudioState {
  /** Régimen normalizado (0.18 ralentí – 1 corte). */
  rpm: number;
  throttle: number;
  /** m/s */
  speed: number;
  skid: number;
  gear: number;
  seat: Seat;
  crowd: number;
  /** Ruedas fuera del asfalto (0-1). */
  gravel: number;
  wet: boolean;
  /** Pedal de freno (0-1). */
  brake: number;
  /** A qué velocidad trabaja la rueda que más se mueve (m/s). */
  travel: number;
  /** Desgaste de cada pieza (0-1), para que una avería se oiga. */
  wear: Wear;
  /** Temperatura del motor por encima de la normal (0-1). */
  heat: number;
}

/** Perímetro de la rueda (m): una goma tocada golpea una vez por vuelta. */
const TURN = 2;
/** Cuánto se oye una avería: nada hasta un 15 % de desgaste y todo al final. */
export const audible = (wear: number) => Math.max(0, (wear - 0.15) / 0.85) ** 1.2;

interface Point {
  x: number;
  y: number;
  z: number;
}

export interface EngineSpec {
  id: string;
  turbo: boolean;
  redline: number;
}

/** Desde dónde se escucha: detrás del coche, sobre el morro o en el asiento. */
export type Seat = 'fuera' | 'morro' | 'dentro';

interface Clip {
  file: string;
  /** Segundos que dura el bucle, sin el margen que lleva a cada lado. */
  length: number;
}
interface Bank {
  pad: number;
  motor: Record<'escape_turbo' | 'escape_atmosferico' | 'bloque_turbo' | 'bloque_atmosferico' | 'retencion' | 'ralenti_turbo' | 'ralenti_atmosferico', Takes>;
  petardos: Clip[];
  derrape: Clip;
  grava: Clip;
  cambio: Clip;
  publico: Clip;
}
interface Layer {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

const FOLDER = `${import.meta.env.BASE_URL}sonidos/`;
/** Cuánto baja todo lo demás mientras habla el copiloto. */
const DUCK = 0.3;
/** Nivel del dron: un murmullo de fondo, siempre por debajo del motor. */
const DRONE = 0.012;

const get = async (file: string) => {
  const r = await fetch(FOLDER + file);
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  return r;
};

/** Qué grabaciones usa cada coche. */
export const voicesOf = (bank: Bank['motor'], turbo: boolean): Voices => ({
  escape: turbo ? bank.escape_turbo : bank.escape_atmosferico,
  bloque: turbo ? bank.bloque_turbo : bank.bloque_atmosferico,
  retencion: bank.retencion,
  ralenti: turbo ? bank.ralenti_turbo : bank.ralenti_atmosferico,
});

/**
 * Tamaño aparente del motor: mueve las resonancias sin tocar el régimen. Los que giran menos suenan
 * más gordos y cada modelo tiene su matiz, así que dos coches con la misma grabación no suenan igual.
 */
export function engineSize({ id, redline }: EngineSpec): number {
  let hash = 0;
  for (const c of id) hash = (hash * 31 + c.charCodeAt(0)) % 997;
  return Math.min(1.08, Math.max(0.9, 7400 / redline)) * (0.96 + (hash / 997) * 0.08);
}

export class AudioEngine {
  private ctx: BaseAudioContext | null = null;
  /** Volumen general. */
  private master!: GainNode;
  /** Todo menos la voz: baja cuando habla el copiloto. */
  private world!: GainNode;
  private voiceBus!: GainNode;
  private voiceClips: { buffer: AudioBuffer; index: CopilotClips } | null = null;
  private talking: { source: AudioBufferSourceNode; gain: GainNode; end: number }[] = [];

  private engineGain!: GainNode;
  /** Motor: entradas de régimen y carga del sintetizador, y lo que suena cada mitad según dónde se escuche. */
  private motor: { rpm: (v: number, t: number) => void; gas: (v: number, t: number) => void } | null = null;
  private tone!: BiquadFilterNode;
  private block!: GainNode;
  private cabin!: BiquadFilterNode;
  private bangs: AudioBuffer[] = [];
  private blipUntil = 0;
  private shift: AudioBuffer | null = null;
  private skid: Layer | null = null;
  private gravel: Layer | null = null;

  private spool!: { gain: GainNode; band: BiquadFilterNode };
  private wind!: { gain: GainNode; band: BiquadFilterNode };
  private road!: { gain: GainNode; band: BiquadFilterNode };
  private rain!: GainNode;
  private brakes!: { gain: GainNode; band: BiquadFilterNode };
  private steam!: GainNode;
  private gears!: { gain: GainNode; tone: OscillatorNode };
  private missUntil = 0;
  private nextMiss = 0;
  private nextKnock = 0;
  private nextRattle = 0;
  private rolled = 0;
  private crowd: Layer | null = null;
  private crowdBus!: GainNode;
  private shouting: number[] = [];
  private noise!: AudioBuffer;
  private volume = 0.7;
  private voiceVolume = 1;
  private lastGear = 1;
  private cutUntil = 0;
  private boost = 0;
  private load = 0;
  private lastThrottle = 0;
  private lastTime = 0;

  /** Coche que suena; hay que fijarlo antes de `start`. */
  car: EngineSpec = { id: '', turbo: false, redline: 7000 };

  /** Debe llamarse desde un gesto del usuario. */
  start() {
    if (this.ctx) {
      this.resume();
      return;
    }
    if (window.AudioContext) void this.open(new window.AudioContext({ latencyHint: 'interactive' }));
  }

  /** Monta la mesa de mezclas sobre `ctx` y carga las grabaciones. */
  async open(ctx: BaseAudioContext) {
    this.ctx = ctx;
    const compressor = (threshold: number, ratio: number, attack: number, release: number) => {
      const c = ctx.createDynamicsCompressor();
      c.threshold.value = threshold;
      c.ratio.value = ratio;
      c.attack.value = attack;
      c.release.value = release;
      return c;
    };
    const limiter = compressor(-5, 20, 0.002, 0.08);
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.world = ctx.createGain();
    this.world.connect(this.master).connect(compressor(-14, 5, 0.006, 0.2)).connect(limiter);

    // Voz por su propio canal: sin graves, con presencia y comprimida, para que se entienda en el altavoz del móvil.
    this.voiceBus = ctx.createGain();
    this.voiceBus.gain.value = this.voiceVolume;
    const low = this.filter('highpass', 190, 0.7);
    const presence = this.filter('peaking', 2700, 0.8);
    presence.gain.value = 5;
    low.connect(presence).connect(compressor(-20, 4, 0.004, 0.12)).connect(this.voiceBus).connect(limiter);
    this.voiceIn = low;

    this.crowdBus = ctx.createGain();
    this.crowdBus.gain.value = 1.15;
    this.crowdBus.connect(this.world);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    // Escape y bloque llegan por separado; juntos pasan por la chapa si se escucha desde el asiento.
    this.tone = this.filter('lowpass', 3000, 0.4);
    this.block = ctx.createGain();
    this.cabin = this.filter('lowpass', 20000, 0.4);
    const weight = this.filter('peaking', 130, 0.9);
    weight.gain.value = 3;
    this.tone.connect(weight);
    this.block.connect(weight);
    weight.connect(this.cabin).connect(this.engineGain).connect(this.world);

    const hiss = (type: BiquadFilterType, freq: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const band = this.filter(type, freq, q);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(band).connect(gain).connect(this.world);
      src.start(0, Math.random() * 1.9);
      return { gain, band };
    };
    this.spool = hiss('bandpass', 4000, 14);
    this.wind = hiss('lowpass', 600, 0.3);
    this.road = hiss('lowpass', 240, 0.7);
    this.rain = hiss('highpass', 3500, 0.2).gain;
    this.brakes = hiss('bandpass', 1400, 1.2);
    this.steam = hiss('bandpass', 6200, 0.6).gain;
    // Silbido de los piñones: sube con la velocidad y crece con la caja tocada.
    const tone = ctx.createOscillator();
    tone.type = 'triangle';
    const gain = ctx.createGain();
    gain.gain.value = 0;
    tone.connect(gain).connect(this.world);
    tone.start();
    this.gears = { gain, tone };

    // Zumbido del dron, colocado donde vuela: dos hélices casi a la par y el aire que mueven.
    this.drone = ctx.createPanner();
    this.drone.panningModel = 'equalpower';
    this.drone.refDistance = 7;
    this.drone.rolloffFactor = 1.5;
    this.drone.connect(this.world);
    const hum = this.filter('lowpass', 900, 0.6);
    const level = ctx.createGain();
    level.gain.value = DRONE;
    hum.connect(level).connect(this.drone);
    for (const f of [109, 113.5]) {
      const blade = ctx.createOscillator();
      blade.type = 'sawtooth';
      blade.frequency.value = f;
      blade.connect(hum);
      blade.start();
    }
    const air = ctx.createBufferSource();
    air.buffer = this.noise;
    air.loop = true;
    air.connect(this.filter('bandpass', 700, 0.8)).connect(level);
    air.start();

    await Promise.all([this.loadVoice(), this.loadSounds(ctx)].map((p) => p.catch((e: unknown) => console.warn('Sonido no disponible', e))));
  }

  private voiceIn!: AudioNode;
  private drone: PannerNode | null = null;

  private filter(type: BiquadFilterType, freq: number, q: number) {
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  private async sound(ctx: BaseAudioContext, file: string) {
    return ctx.decodeAudioData(await (await get(`${file}.mp3`)).arrayBuffer());
  }

  /** Voces: se descomprimen a 22 kHz, que es como están grabadas, y ocupan la mitad de memoria. */
  async decode(file: string): Promise<AudioBuffer> {
    const data = await (await get(`${file}.mp3`)).arrayBuffer();
    return new OfflineAudioContext(1, 1, 22050).decodeAudioData(data);
  }

  private async loadVoice() {
    const file = currentLanguage() === 'en' ? 'copiloto-en' : 'copiloto';
    const [index, buffer] = await Promise.all([get(`${file}.json`).then((r) => r.json() as Promise<CopilotClips>), this.decode(file)]);
    this.voiceClips = { index, buffer };
  }

  private async loadSounds(ctx: BaseAudioContext) {
    const bank = (await (await get('motor.json')).json()) as Bank;
    const voices = voicesOf(bank.motor, this.car.turbo);
    const loops: Clip[] = [bank.derrape, bank.grava, bank.publico];
    const [engine, [skid, gravel, crowd], shift, ...bangs] = await Promise.all([
      Promise.all(VOICES.map((v) => this.sound(ctx, voices[v].file))),
      Promise.all(loops.map((c) => this.sound(ctx, c.file))),
      this.sound(ctx, bank.cambio.file),
      ...bank.petardos.map((c) => this.sound(ctx, c.file)),
    ]);
    if (this.ctx !== ctx) return;
    const rate = ctx.sampleRate / 44100;
    const layers = Object.fromEntries(VOICES.map((v, i) => [v, { data: engine[i].getChannelData(0), takes: voices[v].takes.map((t) => t.map((m) => m * rate)) }])) as ConstructorParameters<typeof Motor>[0];
    await this.startMotor(ctx, layers);
    const layer = (clip: Clip, buffer: AudioBuffer, out: AudioNode): Layer => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = bank.pad;
      source.loopEnd = bank.pad + clip.length;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(gain).connect(out);
      source.start(0, bank.pad);
      return { source, gain };
    };
    this.skid = layer(bank.derrape, skid, this.world);
    this.gravel = layer(bank.grava, gravel, this.world);
    this.crowd = layer(bank.publico, crowd, this.crowdBus);
    this.shift = shift;
    this.bangs = bangs;
  }

  /** Pone en marcha el sintetizador del motor en el hilo de audio, o en el principal si el navegador no deja. */
  private async startMotor(ctx: BaseAudioContext, layers: ConstructorParameters<typeof Motor>[0]) {
    const spec = { redline: this.car.redline, size: engineSize(this.car) };
    const split = ctx.createChannelSplitter(2);
    split.connect(this.tone, 0);
    split.connect(this.block, 1);
    try {
      await ctx.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(ctx, 'motor', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { layers, spec } });
      node.connect(split);
      const param = (name: string) => (v: number, t: number) => void node.parameters.get(name)!.setTargetAtTime(v, t, 0.008);
      this.motor = { rpm: param('rpm'), gas: param('gas') };
    } catch (e) {
      console.warn('Motor en el hilo principal', e);
      const motor = new Motor(layers, ctx.sampleRate, spec);
      const node = ctx.createScriptProcessor(1024, 1, 2);
      const now = { rpm: 1000, gas: 0 };
      node.onaudioprocess = ({ outputBuffer: o }) => motor.fill(o.getChannelData(0), o.getChannelData(1), now.rpm, now.gas);
      node.connect(split);
      this.motor = { rpm: (v) => void (now.rpm = v), gas: (v) => void (now.gas = v) };
    }
  }

  setVolume(volume: number, voice = this.voiceVolume) {
    this.volume = volume;
    this.voiceVolume = voice;
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.05);
    this.voiceBus.gain.setTargetAtTime(voice, this.ctx.currentTime, 0.05);
  }

  update(s: AudioState) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const dt = Math.min(0.1, Math.max(0, t - this.lastTime));
    this.lastTime = t;

    this.load += (s.throttle - this.load) * Math.min(1, dt * 16);
    // Desde fuera manda el escape; sobre el morro, el motor; en el asiento, los dos a través de la chapa.
    this.tone.frequency.setTargetAtTime(s.seat === 'fuera' ? 2600 + s.rpm * 4000 + this.load * 8000 : 1800 + s.rpm * 2200 + this.load * 3500, t, 0.04);
    this.block.gain.setTargetAtTime({ fuera: 0.45, morro: 1, dentro: 0.85 }[s.seat], t, 0.08);
    this.cabin.frequency.setTargetAtTime(s.seat === 'dentro' ? 2600 + this.load * 1400 : 18000, t, 0.08);

    // Turbo: soplido que se carga con gas y vueltas, y se descarga al soltar.
    if (this.car.turbo) {
      const target = s.throttle * Math.max(0, s.rpm - 0.3) * 1.45;
      this.boost += (target - this.boost) * Math.min(1, dt * (target > this.boost ? 2.5 : 8));
      this.spool.band.frequency.setTargetAtTime(2600 + this.boost * 4200, t, 0.06);
      this.spool.gain.gain.setTargetAtTime(this.boost ** 2 * 0.07, t, 0.05);
      if (this.lastThrottle > 0.6 && s.throttle < 0.15 && s.rpm > 0.55) {
        // Descarga del turbo: aire que se escapa y se va apagando.
        this.burst(5200, 0.13, 0.3, 'bandpass', 0.02, 2300);
        // Petardeo del antirretardo.
        const n = Math.floor(Math.random() * 3.6);
        for (let i = 0, at = 0.1; i < n; i++, at += 0.05 + Math.random() * 0.14) this.bang(0.22 + Math.random() * 0.25, at);
      }
    }
    this.lastThrottle = s.throttle;

    if (s.gear !== this.lastGear) {
      if (this.shift) this.play(this.shift, s.seat === 'dentro' ? 0.5 : 0.28);
      this.cutUntil = t + 0.1;
      if (s.gear > this.lastGear && this.load > 0.7 && s.rpm > 0.8 && Math.random() < (this.car.turbo ? 0.6 : 0.25)) this.bang(0.3, 0.05);
      // Al reducir, golpe de gas para igualar vueltas.
      if (s.gear < this.lastGear && s.gear > 0) this.blipUntil = t + 0.22;
      this.lastGear = s.gear;
    }
    this.mechanics(s, t, dt);
    // Al cambiar de marcha, o si falla, se corta el encendido: el motor sigue girando sin empujar.
    const cut = t < this.cutUntil || t < this.missUntil;
    this.motor?.rpm(s.rpm * this.car.redline, t);
    this.motor?.gas(cut ? 0 : Math.max(s.throttle, t < this.blipUntil ? 0.55 : 0), t);
    this.engineGain.gain.setTargetAtTime((0.55 + s.rpm * 0.45 + this.load * 0.3) * (cut ? 0.7 : 1), t, cut ? 0.01 : 0.03);

    // A 120 km/h el aire y la rodadura ya suenan enteros: más deprisa apenas se corre.
    const roll = Math.min(1, s.speed / 34);
    const slide = Math.min(1, Math.max(0, s.skid - 0.12) * 1.5) * Math.min(1, s.speed / 4);
    this.skid?.gain.gain.setTargetAtTime(s.gravel > 0 ? 0 : slide * (s.wet ? 0.12 : 0.62), t, 0.05);
    this.skid?.source.playbackRate.setTargetAtTime(0.86 + slide * 0.16 + roll * 0.12, t, 0.08);
    this.gravel?.gain.gain.setTargetAtTime(Math.min(1, s.gravel * (0.25 + roll) * Math.min(1, s.speed / 3)) * 0.95, t, 0.04);
    this.gravel?.source.playbackRate.setTargetAtTime(0.9 + roll * 0.7, t, 0.1);
    // El aire y la rodadura no solo suben de volumen: se hacen más agudos al correr más.
    this.wind.gain.gain.setTargetAtTime(roll ** 1.8 * 0.34, t, 0.1);
    this.wind.band.frequency.setTargetAtTime(380 + roll * 1500, t, 0.12);
    this.road.gain.gain.setTargetAtTime(roll * 0.4, t, 0.1);
    this.road.band.frequency.setTargetAtTime(150 + roll * 330, t, 0.12);
    this.rain.gain.setTargetAtTime(s.wet ? 0.035 + roll * 0.09 : 0, t, 0.2);
    this.crowd?.gain.gain.setTargetAtTime(s.crowd ** 1.5 * 0.5, t, 0.15);
  }

  /** Frenos, suspensión y averías. Con el coche sano casi no se notan: crecen con el daño de cada pieza. */
  private mechanics(s: AudioState, t: number, dt: number) {
    const { wear } = s;
    const moving = Math.min(1, s.speed / 8);

    // Motor tocado: falla explosiones, más cuanto más gas se le pide.
    const sick = audible(wear.motor);
    if (sick > 0 && t > this.nextMiss && s.rpm > 0.2) {
      this.nextMiss = t + (0.06 + Math.random() * 0.5) / (0.25 + sick * (0.5 + this.load));
      this.missUntil = t + 0.03 + sick * 0.05;
      if (Math.random() < 0.35 + sick * 0.4) this.burst(520, 0.5 + sick * 2, 0.06, 'lowpass', 0.02, 140);
    }

    // Frenos: un roce; gastados, chirrido de metal que se afila al ir parándose.
    const pads = audible(Math.max(wear.frenos_del, wear.frenos_tra));
    this.brakes.gain.gain.setTargetAtTime(s.brake * moving * (0.05 + pads * 1.5), t, 0.04);
    this.brakes.band.frequency.setTargetAtTime(1300 + pads * (2400 - Math.min(1, s.speed / 30) * 900), t, 0.08);
    this.brakes.band.Q.setTargetAtTime(1.2 + pads * 7, t, 0.08);

    const box = audible(wear.transmision);
    this.gears.tone.frequency.setTargetAtTime(140 + s.speed * (38 - Math.min(6, Math.max(1, s.gear)) * 3), t, 0.03);
    this.gears.gain.gain.setTargetAtTime(moving * (0.01 + box * 0.24) * (0.5 + this.load * 0.5), t, 0.05);

    // Radiador roto y motor caliente: silba el vapor.
    this.steam.gain.setTargetAtTime(Math.min(1, audible(wear.radiador) * 0.35 + s.heat) * 0.09, t, 0.3);

    // Suspensión: golpe sordo al llegar al suelo o a un bache; con las rótulas sueltas, además suena a hierro.
    const loose = audible(Math.max(wear.suspension_del, wear.suspension_tra));
    const limit = 1.5 - loose * 0.8;
    if (s.travel > limit && t > this.nextKnock) {
      const hard = Math.min(1, (s.travel - limit) / 2.5);
      this.nextKnock = t + 0.11;
      this.burst(260, 0.9 + hard * 2, 0.13, 'lowpass', 0, 60);
      if (loose > 0) this.burst(850 + Math.random() * 500, loose * (2.5 + hard * 2.5), 0.07, 'bandpass', 0.015);
    }

    // Goma tocada: un golpe por vuelta de rueda.
    const flat = audible(wear.neumaticos);
    this.rolled += s.speed * dt;
    if (this.rolled > TURN) {
      this.rolled %= TURN;
      if (flat > 0 && s.speed > 2) {
        this.burst(170, flat * 4.5, 0.05, 'lowpass', 0, 70);
        // El altavoz del móvil no da graves: también tiene que oírse el golpe seco.
        this.burst(620, flat * 3, 0.035, 'bandpass');
      }
    }

    // Chapa suelta: tintinea con la marcha y con cada bache.
    const torn = audible(wear.carroceria);
    if (torn > 0 && s.speed > 3 && t > this.nextRattle) {
      this.nextRattle = t + 0.05 + Math.random() * 0.5 / (0.3 + moving + s.travel);
      this.burst(1800 + Math.random() * 1600, torn * (1.3 + Math.min(1.8, s.travel * 0.9)), 0.045, 'bandpass');
    }
  }

  /** Volumen al que se oye el público (0-1). */
  get crowdLevel() {
    return this.volume;
  }

  /** Dónde está el oído (la cámara) y hacia dónde mira. */
  listen(at: Point, ahead: Point) {
    const l = this.ctx?.listener;
    if (!l) return;
    if (l.positionX) {
      const t = this.ctx!.currentTime;
      const put = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, 0.02);
      put(l.positionX, at.x);
      put(l.positionY, at.y);
      put(l.positionZ, at.z);
      put(l.forwardX, ahead.x);
      put(l.forwardY, ahead.y);
      put(l.forwardZ, ahead.z);
    } else {
      // Firefox todavía usa la forma antigua.
      l.setPosition(at.x, at.y, at.z);
      l.setOrientation(ahead.x, ahead.y, ahead.z, 0, 1, 0);
    }
  }

  /** Dónde está el dron. */
  hover(at: Point) {
    const t = this.ctx?.currentTime;
    if (t === undefined || !this.drone) return;
    this.drone.positionX.setTargetAtTime(at.x, t, 0.03);
    this.drone.positionY.setTargetAtTime(at.y, t, 0.03);
    this.drone.positionZ.setTargetAtTime(at.z, t, 0.03);
  }

  /** Alguien grita desde un punto del mundo. Devuelve false si ya hay demasiadas voces a la vez. */
  shout(buffer: AudioBuffer, from: number, length: number, at: Point, pitch: number, pitchEnd: number, delay: number): boolean {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return false;
    const now = ctx.currentTime;
    this.shouting = this.shouting.filter((end) => end > now);
    if (!delay && this.shouting.length >= 6) return false;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.setValueAtTime(pitch, now + delay);
    source.playbackRate.linearRampToValueAtTime(pitchEnd, now + delay + length);
    const place = ctx.createPanner();
    place.panningModel = 'equalpower';
    place.distanceModel = 'inverse';
    place.refDistance = 6;
    place.rolloffFactor = 1.1;
    place.positionX.value = at.x;
    place.positionY.value = at.y;
    place.positionZ.value = at.z;
    source.connect(place).connect(this.crowdBus);
    source.start(now + delay, from, length);
    this.shouting.push(now + delay + length);
    return true;
  }

  /** Dice una nota con la voz grabada. Devuelve false si falta algún trozo y hay que usar la voz del dispositivo. */
  speak(phrases: string[]): boolean {
    const ctx = this.ctx;
    const clips = this.voiceClips;
    if (!ctx || !clips || phrases.some((p) => !clips.index[p])) return false;
    const now = ctx.currentTime;
    this.talking = this.talking.filter((c) => c.end > now);
    // Una nota que termina enseguida se deja acabar; si no, manda la nueva.
    const busy = Math.max(0, ...this.talking.map((c) => c.end - now));
    if (busy > 0.7) this.hush();
    let at = now + (busy > 0.7 ? 0.05 : busy + 0.03);
    for (const p of phrases) {
      const [offset, length] = clips.index[p];
      const source = ctx.createBufferSource();
      source.buffer = clips.buffer;
      const gain = ctx.createGain();
      source.connect(gain).connect(this.voiceIn);
      source.start(at, offset, length + 0.06);
      at += length + 0.035;
      this.talking.push({ source, gain, end: at });
    }
    this.duck(at - now);
    return true;
  }

  /** Aparta el resto del sonido durante `seconds` para que se oiga la voz. */
  duck(seconds: number) {
    if (!this.ctx || this.voiceVolume <= 0) return;
    const g = this.world.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(DUCK, now, 0.04);
    g.setTargetAtTime(1, now + seconds, 0.18);
  }

  /** Corta la voz. */
  hush() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const c of this.talking) {
      c.gain.gain.setTargetAtTime(0, now, 0.012);
      c.source.stop(now + 0.06);
    }
    this.talking = [];
    this.world.gain.cancelScheduledValues(now);
    this.world.gain.setTargetAtTime(1, now, 0.1);
  }

  /** Explosión en el escape: una de las grabadas, nunca con el mismo tono. */
  private bang(level: number, delay: number) {
    const buffer = this.bangs[Math.floor(Math.random() * this.bangs.length)];
    if (buffer) this.play(buffer, level, delay, 0.85 + Math.random() * 0.5);
  }

  private play(buffer: AudioBuffer, level: number, delay = 0, rate = 1) {
    const src = this.ctx!.createBufferSource();
    src.buffer = buffer;
    const g = this.ctx!.createGain();
    g.gain.value = level;
    src.playbackRate.value = rate;
    src.connect(g).connect(this.world);
    src.start(this.ctx!.currentTime + delay);
  }

  private burst(freq: number, level: number, dur: number, type: BiquadFilterType = 'lowpass', delay = 0, slideTo = freq) {
    const ctx = this.ctx;
    if (!ctx) return;
    const at = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.filter(type, freq, type === 'bandpass' ? 2.5 : 1);
    f.frequency.setValueAtTime(freq, at);
    f.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    src.connect(f).connect(g).connect(this.world);
    src.start(at, Math.random());
    src.stop(at + dur);
  }

  /** Golpe de aire al rebasar algo pegado a la carretera, por el lado en que está (−1 izquierda, 1 derecha). */
  whoosh(strength: number, side: number, speed: number) {
    const ctx = this.ctx;
    const t = ctx?.currentTime ?? 0;
    if (!ctx || t < this.nextWhoosh) return;
    this.nextWhoosh = t + 0.07;
    const fast = Math.min(1, speed / 40);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const band = this.filter('bandpass', 500 + fast * 900, 0.9);
    // Baja de tono al quedar atrás, como todo lo que se aleja.
    band.frequency.exponentialRampToValueAtTime(260 + fast * 260, t + 0.24);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.002, strength * fast ** 1.5 * 0.55), t + 0.035);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.13 + strength * 0.14);
    const pan = ctx.createStereoPanner();
    pan.pan.value = side * 0.75;
    src.connect(band).connect(g).connect(pan).connect(this.world);
    src.start(t, Math.random() * 1.5);
    src.stop(t + 0.32);
  }
  private nextWhoosh = 0;

  impact(strength: number) {
    this.burst(600, 0.3 + strength * 0.5, 0.3, 'lowpass', 0, 120);
    this.burst(4000, 0.1 + strength * 0.2, 0.12, 'highpass');
  }

  /** Ruidos de la subida al coche. */
  foley(what: 'portazo' | 'casco' | 'cierre' | 'hoja') {
    if (what === 'portazo') {
      this.burst(260, 0.9, 0.16, 'lowpass', 0, 60);
      this.burst(1400, 0.22, 0.05, 'bandpass');
      this.burst(2600, 0.1, 0.09, 'bandpass', 0.03, 1500);
    } else if (what === 'casco') this.burst(500, 0.25, 0.22, 'bandpass', 0, 220);
    else if (what === 'cierre') {
      this.burst(3200, 0.4, 0.03, 'bandpass');
      this.burst(1700, 0.35, 0.05, 'bandpass', 0.045);
    } else this.burst(2400, 0.14, 0.28, 'highpass', 0, 5200);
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
    if (this.ctx instanceof AudioContext) void this.ctx.suspend();
  }

  resume() {
    if (this.ctx instanceof AudioContext) void this.ctx.resume();
  }

  dispose() {
    if (this.ctx instanceof AudioContext) void this.ctx.close();
    this.ctx = null;
    this.motor = null;
    this.crowd = null;
    this.drone = null;
    this.talking = [];
    this.voiceClips = null;
  }
}

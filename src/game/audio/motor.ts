/**
 * Motor leído de grabaciones, no de bucles: cada capa guarda un acelerón real y la posición de cada
 * ciclo (dos vueltas). Se lee por donde la grabación giraba al régimen que pide el coche y se sigue
 * hacia delante mientras encajen; al separarse, se salta a otro ciclo parecido con un fundido de un ciclo.
 * Así el tono apenas se estira, las resonancias del escape se quedan en su sitio y nada se repite igual.
 */
export interface Takes {
  file: string;
  /** Una lista por toma: muestra (a 44,1 kHz) en la que empieza cada ciclo. */
  takes: number[][];
}

/** Régimen de cada ciclo de una toma. */
export const cycleRpm = (marks: number[], rate = 44100) => marks.slice(1).map((m, i) => (120 * rate) / (m - marks[i]));

/** Lo que puede separarse la grabación del régimen pedido antes de buscar otro sitio. */
const TOLERANCE = 0.045;
/** Ciclos que se escuchan como poco antes de volver a saltar. */
const STAY = 5;

interface Head {
  take: number;
  /** Posición en ciclos desde el principio de la toma. */
  at: number;
  age: number;
}

export class Reader {
  private readonly cycles: { take: number; i: number; rpm: number }[];
  private head: Head | null = null;
  private old: Head | null = null;
  private fade = 0;
  private readonly last: number[] = [];

  constructor(private readonly data: Float32Array, private readonly takes: number[][], private readonly rate: number, private readonly random: () => number = Math.random) {
    this.cycles = takes
      // Al final de la toma tiene que quedar sitio para el fundido.
      .flatMap((marks, take) => cycleRpm(marks, rate).slice(0, -3).map((rpm, i) => ({ take, i, rpm })))
      .sort((a, b) => a.rpm - b.rpm);
  }

  /** Elige por dónde seguir: al azar entre los ciclos que giraban parecido, sin repetir los últimos. */
  private pick(rpm: number): Head {
    const { cycles } = this;
    let lo = 0;
    let hi = cycles.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cycles[mid].rpm < rpm) lo = mid + 1;
      else hi = mid;
    }
    let a = lo;
    let b = lo;
    while (a > 0 && cycles[a - 1].rpm > rpm * (1 - TOLERANCE * 0.8)) a--;
    while (b < cycles.length && cycles[b].rpm < rpm * (1 + TOLERANCE * 0.8)) b++;
    // Fuera de lo grabado se usan los ciclos del extremo.
    while (b - a < Math.min(8, cycles.length)) {
      if (a > 0 && (b >= cycles.length || rpm - cycles[a - 1].rpm < cycles[b].rpm - rpm)) a--;
      else b++;
    }
    let choice = a;
    for (let n = 0; n < 6; n++) {
      choice = a + Math.min(b - a - 1, Math.floor(this.random() * (b - a)));
      const c = cycles[choice];
      if (!this.last.some((l) => Math.abs(l - (c.take * 1000 + c.i)) < 2)) break;
    }
    const c = cycles[choice];
    this.last.push(c.take * 1000 + c.i);
    if (this.last.length > 3) this.last.shift();
    return { take: c.take, at: c.i, age: 0 };
  }

  private read(h: Head): number {
    const marks = this.takes[h.take];
    const i = Math.min(marks.length - 2, Math.floor(h.at));
    const x = marks[i] + (marks[i + 1] - marks[i]) * (h.at - i);
    const n = Math.floor(x);
    const k = x - n;
    const d = this.data;
    const p0 = d[n - 1] ?? 0;
    const p1 = d[n] ?? 0;
    const p2 = d[n + 1] ?? 0;
    const p3 = d[n + 2] ?? 0;
    return p1 + 0.5 * k * (p2 - p0 + k * (2 * p0 - 5 * p1 + 4 * p2 - p3 + k * (3 * (p1 - p2) + p3 - p0)));
  }

  /** Siguiente muestra. `step` son los ciclos que avanza el motor; `rpm`, el régimen que se busca en la grabación. */
  next(step: number, rpm: number): number {
    let h = this.head;
    if (!h) h = this.head = this.pick(rpm);
    const before = Math.floor(h.at);
    h.at += step;
    h.age += step;
    if (Math.floor(h.at) !== before && !this.old) {
      const marks = this.takes[h.take];
      const i = Math.floor(h.at);
      const over = i >= marks.length - 3;
      const real = over ? 0 : (120 * this.rate) / (marks[i + 1] - marks[i]);
      if (over || (h.age >= STAY && Math.abs(rpm / real - 1) > TOLERANCE)) {
        this.old = h;
        this.fade = 0;
        // Este paso ya lo ha dado: se compensa el que se da al fundir.
        h.at -= step;
        const frac = h.at + step - i;
        h = this.head = this.pick(rpm);
        h.at += frac;
      }
    }
    let out = this.read(h);
    if (this.old) {
      this.fade += step;
      this.old.at += step;
      const k = Math.min(1, this.fade);
      out = out * k + this.read(this.old) * (1 - k);
      if (k === 1) this.old = null;
    }
    return out;
  }
}

/** Capas de un motor: escape y bloque a fondo, retención y ralentí. */
export interface Voices {
  escape: Takes;
  bloque: Takes;
  retencion: Takes;
  ralenti: Takes;
}
export type VoiceName = keyof Voices;
export const VOICES: VoiceName[] = ['escape', 'bloque', 'retencion', 'ralenti'];

/** Mezcla las capas siguiendo el cigüeñal. La salida va separada: escape por un lado y bloque por otro. */
export class Motor {
  private readonly readers: Record<VoiceName, Reader>;
  private load = 0;
  private rpm = 1000;
  private limiter = 0;
  private drift = 0;

  constructor(
    layers: Record<VoiceName, { data: Float32Array; takes: number[][] }>,
    private readonly rate: number,
    /** Corte de encendido (rpm) y tamaño del coche: por encima de 1 suena más grave que la grabación. */
    private readonly spec: { redline: number; size: number },
    private readonly random: () => number = Math.random,
  ) {
    const reader = (n: VoiceName) => new Reader(layers[n].data, layers[n].takes, rate, random);
    this.readers = { escape: reader('escape'), bloque: reader('bloque'), retencion: reader('retencion'), ralenti: reader('ralenti') };
  }

  /** Rellena un bloque. `gas` es la carga pedida (0-1); con el encendido cortado, cero. */
  fill(escape: Float32Array, bloque: Float32Array, rpm: number, gas: number) {
    const { readers, rate, spec } = this;
    const n = escape.length;
    const dt = n / rate;
    // Ningún motor gira clavado: se mueve despacio, más cuanto más bajo de vueltas.
    this.drift += (this.random() - 0.5) * 0.004 - this.drift * Math.min(1, dt * 5);
    const target = Math.max(850, rpm) * (1 + this.drift * (rpm < 2200 ? 1.6 : 0.6));
    // En el corte el encendido se va y vuelve unas quince veces por segundo.
    this.limiter = rpm > spec.redline * 0.995 && gas > 0.5 ? this.limiter + dt * 15 : 0;
    const want = this.limiter % 1 > 0.55 ? 0 : gas;
    const load0 = this.load;
    const rpm0 = this.rpm;
    this.load += (want - this.load) * (1 - Math.exp(-dt / (want > this.load ? 0.022 : 0.014)));
    this.rpm += (target - this.rpm) * (1 - Math.exp(-dt / 0.018));
    const idle0 = Math.min(1, Math.max(0, (2300 - rpm0) / 700)) * (1 - load0);
    const idle1 = Math.min(1, Math.max(0, (2300 - this.rpm) / 700)) * (1 - this.load);
    for (let i = 0; i < n; i++) {
      const k = (i + 1) / n;
      const r = rpm0 + (this.rpm - rpm0) * k;
      const load = load0 + (this.load - load0) * k;
      const idle = idle0 + (idle1 - idle0) * k;
      const step = r / (120 * rate);
      const seek = r * spec.size;
      const on = Math.sin((load * Math.PI) / 2);
      const off = Math.cos((load * Math.PI) / 2);
      escape[i] = on * readers.escape.next(step, seek) + off * 0.5 * (1 - idle) * readers.retencion.next(step, seek) + idle * 0.55 * readers.ralenti.next(step, r);
      bloque[i] = on * readers.bloque.next(step, seek);
    }
  }
}

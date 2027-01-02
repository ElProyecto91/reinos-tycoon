/** Resultado de medir el juego en un dispositivo. Los tiempos van en milisegundos. */
export interface MeterReport {
  seconds: number;
  fps: number;
  /** FPS del 1 % de fotogramas más lentos: lo que se nota como tirón. */
  low: number;
  worst: number;
  /** Trabajo del procesador por fotograma. */
  cpu: number;
  /** FPS del primer y del último minuto: si caen, el dispositivo se calienta. */
  start: number;
  end: number;
  calls: number;
  triangles: number;
  heap: number | null;
}

const PIECE = 60;
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
const fps = (times: number[]) => 1 / Math.max(1e-6, mean(times));

/** Cronometra fotogramas reales. Los de la carga y los de después de una pausa no cuentan. */
export class Meter {
  private readonly times: number[] = [];
  private readonly work: number[] = [];
  private elapsed = 0;
  private skip = 60;
  private calls = 0;
  private triangles = 0;
  private heap: number | null = null;

  constructor(readonly seconds: number) {}

  get left() { return Math.max(0, this.seconds - this.elapsed); }

  settle() { this.skip = 30; }

  /** `real`: segundos desde el fotograma anterior; `work`: segundos de procesador. Devuelve true al acabar. */
  frame(real: number, work: number, calls: number, triangles: number): boolean {
    if (this.skip > 0) {
      this.skip--;
      return false;
    }
    this.times.push(real);
    this.work.push(work);
    this.elapsed += real;
    this.calls = Math.max(this.calls, calls);
    this.triangles = Math.max(this.triangles, triangles);
    if (this.times.length % 120 === 0) {
      const used = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
      if (used) this.heap = Math.max(this.heap ?? 0, used / 1048576);
    }
    return this.elapsed >= this.seconds;
  }

  report(): MeterReport {
    const sorted = [...this.times].sort((a, b) => b - a);
    const slow = sorted.slice(0, Math.max(1, Math.ceil(sorted.length / 100)));
    const piece = Math.min(PIECE, this.elapsed / 3);
    const part = (from: number, to: number) => {
      let t = 0;
      return this.times.filter((x) => { t += x; return t > from && t <= to; });
    };
    return {
      seconds: this.elapsed, fps: fps(this.times), low: fps(slow), worst: (sorted[0] ?? 0) * 1000, cpu: mean(this.work) * 1000,
      start: fps(part(0, piece)), end: fps(part(this.elapsed - piece, this.elapsed + 1)), calls: this.calls, triangles: this.triangles, heap: this.heap,
    };
  }
}

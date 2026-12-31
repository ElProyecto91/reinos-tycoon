/** Qué se dibuja en cada momento: nitidez (píxeles por punto) y alcance del decorado (0-1). */
export interface Detail {
  ratio: number;
  reach: number;
}

const WINDOW = 60;
const SLOW = 1 / 42;
const CRITICAL = 1 / 32;
const FAST = 1 / 56;
const REACH = [1, 0.82, 0.66];

/**
 * Ajuste automático de rendimiento. Prefiere quitar decorado lejano antes que nitidez,
 * nunca baja de `floor` y, si bajar la resolución no acelera el juego (porque el límite
 * es el procesador), la devuelve y no vuelve a intentarlo.
 */
export class Governor {
  private readonly times: number[] = [];
  private level = 0;
  private ratio: number;
  private trial: { before: number; ratio: number } | null = null;
  private ratioHelps = true;
  private calm = 0;
  /** Ventanas buenas necesarias para subir; crece si al subir se vuelve a ir lento. */
  private patience = 3;
  private before: { ratio: number; level: number } | null = null;
  private skip = 30;

  constructor(private readonly max: number, private readonly floor: number) {
    this.ratio = max;
  }

  get detail(): Detail {
    return { ratio: this.ratio, reach: REACH[this.level] };
  }

  /** Tras una pausa o la carga, los primeros fotogramas no son representativos. */
  settle() {
    this.times.length = 0;
    this.skip = 30;
  }

  /** Anota un fotograma. Devuelve true si ha cambiado algo. */
  frame(seconds: number): boolean {
    if (this.skip > 0) {
      this.skip--;
      return false;
    }
    this.times.push(seconds);
    if (this.times.length < WINDOW) return false;
    // La mediana ignora los tirones sueltos (compilar un material, abrir una notificación).
    const t = this.times.sort((a, b) => a - b)[WINDOW >> 1];
    this.times.length = 0;
    return this.decide(t);
  }

  private decide(t: number): boolean {
    if (this.trial) {
      const { before, ratio } = this.trial;
      this.trial = null;
      if (t > before * 0.93) {
        this.ratioHelps = false;
        this.ratio = ratio;
        return true;
      }
    }
    if (t > SLOW) {
      this.calm = 0;
      if (this.before) {
        // La última subida no se sostiene: se deshace y se tarda más en volver a probar.
        ({ ratio: this.ratio, level: this.level } = this.before);
        this.before = null;
        this.patience = Math.min(120, this.patience * 3);
        return true;
      }
      if (this.level < REACH.length - 1) {
        this.level++;
        return true;
      }
      if (t > CRITICAL && this.ratioHelps && this.ratio > this.floor) {
        this.trial = { before: t, ratio: this.ratio };
        this.ratio = Math.max(this.floor, this.ratio - 0.25);
        this.skip = 5;
        return true;
      }
      return false;
    }
    this.before = null;
    if (t < FAST && ++this.calm >= this.patience && (this.ratio < this.max || this.level > 0)) {
      this.calm = 0;
      this.before = { ratio: this.ratio, level: this.level };
      if (this.ratio < this.max) this.ratio = Math.min(this.max, this.ratio + 0.25);
      else this.level--;
      return true;
    }
    return false;
  }
}

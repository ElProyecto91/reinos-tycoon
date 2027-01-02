import type { StageData } from '../engine/world';

/** Algo junto a la carretera que corta el aire al pasar: distancia en el tramo, sitio y bulto (0-1). */
interface Passer { s: number; x: number; z: number; size: number }
export interface Pass { size: number; near: number; x: number; z: number }

/** Lo que se oye pasar por la ventanilla: árboles, postes, hitos, casas y extremos de los muros. */
export class Passing {
  private readonly list: Passer[] = [];
  private at = 0;
  private last = 0;

  constructor(data: StageData) {
    const SIZE: Record<string, number> = { pino: 0.6, laurel: 0.6, palmera: 0.5, poste: 0.5, hito: 0.25, baliza: 0.22, chevron: 0.35, pancarta: 0.45, valla: 0.6 };
    for (const p of data.props) if (SIZE[p.kind]) this.list.push({ s: p.s, x: p.x, z: p.z, size: SIZE[p.kind] });
    for (const h of data.houses) this.list.push({ s: h.s, x: h.x, z: h.z, size: 1 });
    data.barriers.forEach((b, i) => {
      if (data.barriers[i - 1]?.kind !== b.kind || Math.abs(b.s - data.barriers[i - 1].s) > 8) this.list.push({ s: b.s, x: b.x, z: b.z, size: 0.7 });
    });
    this.list.sort((a, b) => a.s - b.s);
  }

  /** Lo más cercano que se ha rebasado desde la última vez, o nada. */
  update(s: number, x: number, z: number): Pass | null {
    // Marcha atrás, vuelta a pista o reinicio: se recoloca sin sonar.
    if (s < this.last - 2 || s > this.last + 25) {
      this.at = this.list.findIndex((p) => p.s > s);
      if (this.at < 0) this.at = this.list.length;
      this.last = s;
      return null;
    }
    this.last = Math.max(this.last, s);
    let best: Pass | null = null;
    for (; this.at < this.list.length && this.list[this.at].s <= s; this.at++) {
      const p = this.list[this.at];
      const near = 1 - (Math.hypot(p.x - x, p.z - z) - p.size * 2) / 9;
      if (near > 0 && (!best || near * p.size > best.near * best.size)) best = { size: p.size, near: Math.min(1, near), x: p.x, z: p.z };
    }
    return best;
  }
}

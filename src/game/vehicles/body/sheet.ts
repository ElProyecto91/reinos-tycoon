import * as THREE from 'three';

/**
 * Plano de vistas del coche. Cada cara (costados, planta, frontal y trasera) se dibuja
 * en metros sobre un atlas y a la vez sobre sus mapas de relieve, brillo y luz propia,
 * de modo que faros, parrillas y juntas salen de un único trazo.
 */
export type Chart = 'left' | 'right' | 'top' | 'front' | 'rear';

/** Longitud y altura máximas representables (m), origen en el centro entre ejes y el suelo. */
export const SPAN = { z: 4.6, y: 1.55, x: 1.92 };
const S = 440;
const W = 2048;
const H = 2896;

interface Area { ox: number; oy: number; w: number; h: number }
const AREA: Record<Chart, Area> = {
  left: { ox: 8, oy: 8, w: SPAN.z, h: SPAN.y },
  right: { ox: 8, oy: 698, w: SPAN.z, h: SPAN.y },
  top: { ox: 8, oy: 1388, w: SPAN.z, h: SPAN.x },
  front: { ox: 8, oy: 2208, w: SPAN.x, h: SPAN.y },
  rear: { ox: 900, oy: 2208, w: SPAN.x, h: SPAN.y },
};

/** Coordenadas del atlas para un punto (z longitudinal, y altura, x lateral). */
export function atlasUV(chart: Chart, x: number, y: number, z: number): [number, number] {
  const a = AREA[chart];
  const h = chart === 'front' || chart === 'rear' ? x + a.w / 2 : z + a.w / 2;
  const v = chart === 'top' ? x + a.h / 2 : y;
  return [(a.ox + h * S) / W, 1 - (a.oy + (a.h - v) * S) / H];
}

export interface Ink {
  /** Color (o degradado creado con `linear`). */
  c?: string | CanvasGradient;
  /** Relieve 0–1 (0,5 = chapa). */
  h?: number;
  /** Rugosidad, metal y barniz 0–1. */
  r?: number;
  m?: number;
  cc?: number;
  /** Luz propia. El rojo puro responde al freno. */
  e?: string;
  alpha?: number;
}

export type Pt = [number, number, number?];

/** Polígono de esquinas redondeadas; el tercer valor de cada punto es su radio. */
export function poly(points: Pt[], radius = 0): Path2D {
  const p = new Path2D();
  const n = points.length;
  const [ax, ay] = points[n - 1];
  const [bx, by] = points[0];
  p.moveTo((ax + bx) / 2, (ay + by) / 2);
  for (let i = 0; i < n; i++) {
    const [x, y, r = radius] = points[i];
    const [nx, ny] = points[(i + 1) % n];
    p.arcTo(x, y, (x + nx) / 2, (y + ny) / 2, r);
    p.lineTo((x + nx) / 2, (y + ny) / 2);
  }
  p.closePath();
  return p;
}

export const mirror = (points: Pt[]): Pt[] => points.map(([x, y, r]) => (r === undefined ? [-x, y] : [-x, y, r]));

export function line(points: Pt[], radius = 0.04): Path2D {
  const p = new Path2D();
  p.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i + 1 < points.length; i++) {
    const [x, y, r = radius] = points[i];
    p.arcTo(x, y, (x + points[i + 1][0]) / 2, (y + points[i + 1][1]) / 2, r);
  }
  const e = points[points.length - 1];
  p.lineTo(e[0], e[1]);
  return p;
}

export const circle = (x: number, y: number, r: number, ry = r, rot = 0): Path2D => {
  const p = new Path2D();
  p.ellipse(x, y, r, ry, rot, 0, Math.PI * 2);
  return p;
};

/** Óptica redonda del frontal, para darle volumen después. */
export interface Lamp { x: number; y: number; r: number; on: boolean }

/** Boca del frontal que se abre en la chapa, con su rejilla detrás. */
export interface Mouth { pts: Pt[]; kind: 'panal' | 'lamas' | 'barras'; step: number }

export class Sheet {
  readonly lamps: Lamp[] = [];
  readonly mouths: Mouth[] = [];
  /** Color+recorte, material (barniz/rugosidad/metal), relieve y luz. */
  private readonly ctx: CanvasRenderingContext2D[];
  private readonly factor: number[];

  /** `deep`: abre las bocas del frontal en vez de pintarlas. */
  constructor(quality: number, readonly deep = false) {
    this.factor = [quality, quality / 2, quality / 2, quality / 2];
    this.ctx = this.factor.map((f) => {
      const c = document.createElement('canvas');
      c.width = Math.round(W * f);
      c.height = Math.round(H * f);
      return c.getContext('2d')!;
    });
    const fills = ['#888', 'rgb(255,82,60)', 'rgb(128,128,128)', '#000'];
    this.ctx.forEach((g, i) => {
      g.fillStyle = fills[i];
      g.fillRect(0, 0, g.canvas.width, g.canvas.height);
    });
  }

  private each(chart: Chart, ink: Ink, draw: (g: CanvasRenderingContext2D) => void) {
    const a = AREA[chart];
    const styles: (string | CanvasGradient | undefined)[] = [
      ink.c,
      ink.r === undefined ? undefined : `rgb(${Math.round((ink.cc ?? 1) * 255)},${Math.round(ink.r * 255)},${Math.round((ink.m ?? 0) * 255)})`,
      ink.h === undefined ? undefined : `rgb(${Math.round(ink.h * 255)},${Math.round(ink.h * 255)},${Math.round(ink.h * 255)})`,
      ink.e,
    ];
    this.ctx.forEach((g, i) => {
      const style = styles[i];
      if (style === undefined) return;
      const k = S * this.factor[i];
      const f = this.factor[i];
      g.save();
      g.setTransform(f, 0, 0, f, 0, 0);
      g.beginPath();
      g.rect(a.ox - 6, a.oy - 6, a.w * S + 12, a.h * S + 12);
      g.clip();
      const h0 = a.w / 2;
      const v0 = chart === 'top' ? a.h / 2 : a.h;
      g.setTransform(k, 0, 0, -k, (a.ox + h0 * S) * f, (a.oy + v0 * S) * f);
      g.globalAlpha = ink.alpha ?? 1;
      g.fillStyle = g.strokeStyle = style;
      draw(g);
      g.restore();
    });
  }

  /** Recorta en `clip` todo lo que dibuje `draw`. */
  fill(chart: Chart, path: Path2D, ink: Ink, clip?: Path2D) {
    this.each(chart, ink, (g) => {
      if (clip) g.clip(clip);
      g.fill(path);
    });
  }

  stroke(chart: Chart, path: Path2D, width: number, ink: Ink, clip?: Path2D) {
    this.each(chart, ink, (g) => {
      if (clip) g.clip(clip);
      g.lineWidth = width;
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.stroke(path);
    });
  }

  sides(path: Path2D, ink: Ink, clip?: Path2D) {
    this.fill('left', path, ink, clip);
    this.fill('right', path, ink, clip);
  }

  sideLines(path: Path2D, width: number, ink: Ink, clip?: Path2D) {
    this.stroke('left', path, width, ink, clip);
    this.stroke('right', path, width, ink, clip);
  }

  /** Mismo trazo a ambos lados del eje del coche (frontal, trasera). */
  pair(chart: 'front' | 'rear', points: Pt[], ink: Ink, radius = 0) {
    this.fill(chart, poly(points, radius), ink);
    this.fill(chart, poly(mirror(points), radius), ink);
  }

  /** Abre un hueco en la chapa (pasos de rueda). */
  cut(path: Path2D) {
    for (const chart of ['left', 'right'] as const) this.open(chart, path);
  }

  open(chart: Chart, path: Path2D) {
    this.each(chart, { c: '#000' }, (g) => {
      g.globalCompositeOperation = 'destination-out';
      g.fill(path);
    });
  }

  linear(chart: Chart, a: [number, number], b: [number, number], stops: [number, string][]): CanvasGradient {
    void chart;
    const grad = this.ctx[0].createLinearGradient(a[0], a[1], b[0], b[1]);
    for (const [t, c] of stops) grad.addColorStop(t, c);
    return grad;
  }

  /** Rótulo legible desde fuera; `size` es la altura de letra en metros. */
  text(chart: Chart, label: string, h: number, v: number, size: number, ink: Ink, opts: { font?: string; stroke?: string; rot?: number; stretch?: number; front?: boolean } = {}) {
    // El costado izquierdo y la trasera se miran con el eje horizontal invertido.
    const flip = chart === 'left' || chart === 'rear' ? -1 : 1;
    this.each(chart, ink, (g) => {
      g.translate(h, v);
      if (chart === 'top') g.rotate(opts.front ? Math.PI / 2 : -Math.PI / 2);
      g.rotate(opts.rot ?? 0);
      g.scale((flip * size * (opts.stretch ?? 1)) / 100, -size / 100);
      g.font = opts.font ?? 'italic 800 134px "Barlow Condensed", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (opts.stroke) {
        const fill = g.fillStyle;
        g.strokeStyle = opts.stroke;
        g.lineWidth = 16;
        g.lineJoin = 'round';
        g.strokeText(label, 0, 6);
        g.fillStyle = fill;
      }
      g.fillText(label, 0, 6);
    });
  }

  textures() {
    return this.ctx.map((g, i) => {
      const t = new THREE.CanvasTexture(g.canvas);
      t.anisotropy = 8;
      if (i === 0 || i === 3) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    });
  }
}

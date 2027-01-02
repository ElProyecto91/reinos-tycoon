import { PLATE, type BodyShape, type Curve, type Loft, type Rib } from './loft';
import { circle, line, poly, type Ink, type Mouth, type Pt, type Sheet } from './sheet';

export interface Look {
  body: string;
  accent: string;
  rims: string;
  livery: 'lisa' | 'franjas' | 'diagonal' | 'bicolor' | 'ajedrez' | 'olas' | 'volcan' | 'calima' | 'bandera' | 'pintadera' | 'rayo';
  number: number;
  /** Texto de la matrícula; sin él, una derivada del dorsal. */
  plate?: string;
  /** Tripulación, rotulada en la luneta lateral. */
  driver?: string;
  codriver?: string;
  suit?: string;
  helmet?: string;
  /** Detalles comprados en una liga; solo cambian el aspecto. */
  extras?: string[];
}

export interface Pen {
  sh: Sheet;
  l: Loft;
  look: Look;
}

/** Dibujo de la llanta. */
export type Spokes = 'cinco' | 'seis' | 'ocho' | 'diez' | 'doce' | 'estrella' | 'minilite' | 'bbs';

export interface BodyDef {
  shape: BodyShape;
  /** Base y coronación del parabrisas y de la luneta (z). */
  screen: [number, number];
  back: [number, number];
  /** Cristales laterales. */
  windows(l: Loft): Pt[][];
  /** Juntas de puertas (z, y) y tiradores. */
  seams: Pt[][];
  handles: [number, number][];
  /** Rasgos propios: faros, parrilla, pilotos, nervios. */
  draw(pen: Pen): void;
  wing: { kind: 'rally2' | 'techo' | 'maletero' | 'alto'; z: number; y: number; span: number; chord: number };
  scoop: boolean;
  mirror: [number, number];
  exhaust: { x: number; y: number; twin?: boolean }[];
  spokes: Spokes;
  /** Toma de aire sobre el capó (z del labio). */
  hoodScoop?: number;
  /** Nombre (sin logotipos) para portón y matrícula. */
  badge: string;
}

export const BLACK: Ink = { c: '#0c0d0f', r: 0.62, m: 0, cc: 0, h: 0.42 };
export const GLASS: Ink = { c: '#1a2127', r: 0.05, m: 0.65, cc: 1, h: 0.47 };
export const CARBON: Ink = { c: '#17191c', r: 0.38, m: 0.2, cc: 0.6, h: 0.5 };
export const CHROME: Ink = { c: '#c9ced4', r: 0.14, m: 1, cc: 1, h: 0.56 };
export const SEAM: Ink = { c: 'rgba(6,7,9,0.85)', h: 0.2 };

/** Sección habitual de un compacto moderno: hombro marcado y costado algo entrante. */
export const MODERN: [number, number][] = [[0, 0.93], [0.08, 0.965], [0.25, 0.975], [0.5, 0.985], [0.72, 1], [0.88, 0.99], [1, 0.945]];
/** Sección de berlina clásica: costado casi plano. */
export const CLASSIC: [number, number][] = [[0, 0.95], [0.1, 0.985], [0.4, 1], [0.75, 0.995], [0.92, 0.975], [1, 0.94]];

export const RED: Ink = { c: '#8f0f0f', r: 0.08, m: 0.25, cc: 1, h: 0.56 };
export const RED_ON: Ink = { c: '#d81a14', r: 0.08, m: 0.2, cc: 1, h: 0.6, e: '#ff0000' };
export const LAMP: Ink = { c: '#23292e', r: 0.06, m: 0.7, cc: 1, h: 0.44 };
export const DRL: Ink = { c: '#ffffff', r: 0.1, m: 0, cc: 1, h: 0.62, e: '#f4f8ff' };

/** Nervio del costado: arista a una altura, con la chapa de encima de vuelta a su sitio. */
export const ridge = (at: Curve, out: Curve, above = 0.045): Rib[] => [{ at, out }, { at: at.map(([z, y]) => [z, y + above]), out: [[0, 0]] }];

/** Moldura de cantos vivos entre dos alturas, de una z a otra; bajo el dorsal se interrumpe para no doblarlo. */
export const moulding = (y0: number, y1: number, out: number, from: number, to: number): Rib[] => {
  const run: Curve = [[from - 0.02, 0], [from, out], [-0.09, out], [-0.07, 0], [0.43, 0], [0.45, out], [to, out], [to + 0.02, 0]];
  return [[y0, [[0, 0]]], [y0 + 0.009, run], [y1 - 0.009, run], [y1, [[0, 0]]]].map(([y, o]) => ({ at: [[0, y as number]], out: o as Curve }));
};

/** Ventana lateral: aristas inferiores dadas; la superior sigue la línea del techo. */
export function pane(l: Loft, frontBase: number, frontTop: number, rearTop: number, rearBase: number, inset = 0.045, sill = 0.025): Pt[] {
  const pts: Pt[] = [[rearBase, l.belt(rearBase) + sill, 0.02], [frontBase, l.belt(frontBase) + sill, 0.012]];
  for (let i = 0; i <= 5; i++) {
    const z = frontTop + ((rearTop - frontTop) * i) / 5;
    pts.push([z, l.railY(z) - inset, i === 0 || i === 5 ? 0.03 : 0.2]);
  }
  return pts;
}

/** Óptica circular: cuba cromada, lente y halo. */
export function lens(sh: Sheet, x: number, y: number, r: number, on = true, ry = r) {
  sh.lamps.push({ x, y, r: Math.min(r, ry), on });
  sh.fill('front', circle(x, y, r, ry), { c: '#6d757c', r: 0.16, m: 0.95, cc: 1, h: 0.4 });
  sh.fill('front', circle(x, y, r * 0.72, ry * 0.72), { c: on ? '#fff7e6' : '#9aa4ad', r: 0.05, m: 0.4, cc: 1, h: 0.62, ...(on ? { e: '#fff1d2' } : {}) });
  sh.stroke('front', circle(x, y, r, ry), r * 0.12, { c: '#1a1c1f', r: 0.2, m: 0.6, h: 0.5 });
}

/** Malla de panal o lamas dentro de un hueco negro. */
export function grille(sh: Sheet, pts: Pt[], radius: number, box: [number, number, number, number], kind: Mouth['kind'], step: number) {
  const shape = poly(pts, radius);
  sh.fill('front', shape, { ...BLACK, h: 0.12 });
  const [x0, y0, x1, y1] = box;
  const ink: Ink = { c: '#23262a', r: 0.5, m: 0.2, cc: 0, h: 0.46 };
  const p = new Path2D();
  if (kind === 'lamas') for (let y = y0; y <= y1; y += step) p.addPath(line([[x0, y], [x1, y]]));
  else if (kind === 'barras') for (let x = 0; x <= x1; x += step) for (const k of [x, -x]) p.addPath(line([[k, y0], [k, y1]]));
  else {
    for (let y = y0, k = 0; y <= y1; y += step * 0.75, k++) {
      for (let x = x0 + (k % 2) * step * 0.65; x <= x1; x += step * 1.3) p.addPath(poly(Array.from({ length: 6 }, (_, i): Pt => [x + Math.sin((i * Math.PI) / 3) * step * 0.5, y + Math.cos((i * Math.PI) / 3) * step * 0.5])));
    }
  }
  sh.stroke('front', p, kind === 'panal' ? step * 0.12 : step * 0.3, ink, shape);
  // Las bocas grandes se abren de verdad: detrás va la rejilla con su fondo (mouth.ts).
  if (sh.deep && box[3] - box[1] > 0.075) {
    sh.mouths.push({ pts, kind, step });
    sh.open('front', shape);
  }
}

/** Decoración, común a todos los modelos y elegible en el garaje. */
function livery({ sh, l, look }: Pen) {
  const { z0, z1 } = l;
  const skin: Ink = { c: look.body, r: 0.32, m: 0.12, cc: 1, h: 0.5 };
  const everything = poly([[-3, -1], [3, -1], [3, 3], [-3, 3]]);
  for (const c of ['left', 'right', 'top', 'front', 'rear'] as const) sh.fill(c, everything, skin);
  const a: Ink = { c: look.accent };
  if (look.livery === 'franjas') {
    for (const c of ['top', 'front', 'rear'] as const) {
      for (const x of [0.17, -0.17]) {
        const p = c === 'top' ? poly([[-3, x - 0.085], [3, x - 0.085], [3, x + 0.085], [-3, x + 0.085]]) : poly([[x - 0.085, 0], [x + 0.085, 0], [x + 0.085, 2], [x - 0.085, 2]]);
        sh.fill(c, p, a);
      }
    }
    sh.sides(poly([[z0 + 0.3, 0.36], [z1 - 0.42, 0.4], [z1 - 0.5, 0.47], [z0 + 0.22, 0.45]]), a);
    sh.sides(poly([[z0 + 0.36, 0.31], [z1 - 0.36, 0.35], [z1 - 0.4, 0.37], [z0 + 0.33, 0.335]]), a);
  } else if (look.livery === 'diagonal') {
    for (const [z, w] of [[-0.95, 0.62], [-0.2, 0.2], [0.09, 0.08]]) sh.sides(poly([[z, 0], [z + w, 0], [z + w - 0.85, 1.55], [z - 0.85, 1.55]]), a);
    sh.fill('rear', everything, a);
    sh.sides(poly([[z0 - 0.1, 0], [z0 + 0.42, 0], [z0 + 0.3, 1.55], [z0 - 0.1, 1.55]]), a);
    sh.fill('top', poly([[-3, -1], [-1.3, -1], [-1.75, 0], [-1.3, 1], [-3, 1]]), a);
    sh.fill('top', poly([[1.05, -1], [1.35, -1], [1.95, 0], [1.35, 1], [1.05, 1], [1.62, 0]]), a);
    sh.fill('front', poly([[-0.12, 0], [0.12, 0], [0.12, 2], [-0.12, 2]]), a);
  } else if (look.livery === 'bicolor') {
    sh.sides(poly([[z0 - 0.1, 0], [z1 + 0.1, 0], [z1 + 0.1, 0.42], [0.9, 0.5], [-0.6, 0.86], [-1.0, 1.55], [z0 - 0.1, 1.55]]), a);
    sh.fill('rear', everything, a);
    sh.fill('front', poly([[-1, 0], [1, 0], [1, 0.42], [-1, 0.42]]), a);
    sh.fill('top', poly([[-3, -1], [-0.95, -1], [-1.25, 0], [-0.95, 1], [-3, 1]]), a);
  } else if (look.livery === 'ajedrez') {
    // Cuadros que se deshacen hacia delante, como una bandera de meta al viento.
    const c = 0.115;
    for (let i = 0; i < 24; i++) {
      for (let j = 0; j < 14; j++) {
        if ((i + j) % 2) continue;
        const k = (1 - i / 24) ** 0.6 * 0.5;
        const z = z0 + 0.1 + i * c;
        const sq = (u: number, v: number) => poly([[u - c * k, v - c * k], [u + c * k, v - c * k], [u + c * k, v + c * k], [u - c * k, v + c * k]]);
        sh.sides(sq(z, 0.2 + j * c), a);
        sh.fill('top', sq(z, -0.75 + j * c), a);
      }
    }
    sh.fill('rear', everything, a);
  } else if (look.livery === 'olas') {
    // Alisios: tres olas que suben de la aleta delantera a la trasera.
    for (const [y, h, w] of [[0.3, 0.2, 0.09], [0.52, 0.09, 0.07], [0.68, 0.045, 0.06]]) {
      const up: Pt[] = [];
      const down: Pt[] = [];
      for (let i = 0; i <= 30; i++) {
        const z = z0 - 0.05 + ((z1 - z0 + 0.1) * i) / 30;
        const lift = (1 - i / 30) * 0.28 + Math.sin(i * 0.62) * w;
        up.push([z, y + lift + h * (1 - i / 40), 0.03]);
        down.push([z, y + lift, 0.03]);
      }
      sh.sides(poly([...up, ...down.reverse()]), a);
    }
    for (const x of [0.42, -0.42]) {
      const edge = Array.from({ length: 31 }, (_, i): Pt => [z0 + ((z1 - z0) * i) / 30, x + Math.sin(i * 0.62) * 0.07, 0.03]);
      sh.fill('top', poly([...edge, ...edge.slice().reverse().map(([z, y]): Pt => [z, y + 0.12, 0.03])]), a);
    }
  } else if (look.livery === 'volcan') {
    // Perfil de cumbres y coladas de lava por los bajos.
    const ridge: Pt[] = [[z0 - 0.1, 0]];
    for (let i = 0; i <= 26; i++) ridge.push([z0 - 0.1 + ((z1 - z0 + 0.2) * i) / 26, 0.34 + (i % 2 ? 0.17 : 0) + Math.sin(i * 1.7) * 0.07 + 0.32 * Math.max(0, 1 - Math.abs(i - 6) / 6)]);
    ridge.push([z1 + 0.1, 0]);
    sh.sides(poly(ridge, 0.012), a);
    sh.fill('rear', poly([[-1, 0], [1, 0], [1, 0.62], [0.5, 0.8], [0.2, 0.6], [-0.1, 0.92], [-0.45, 0.6], [-1, 0.75]]), a);
    sh.fill('front', poly([[-1, 0], [1, 0], [1, 0.42], [0.55, 0.3], [0.2, 0.44], [-0.2, 0.28], [-0.6, 0.42], [-1, 0.33]]), a);
    sh.fill('top', poly([[1.95, -0.2], [1.2, -0.34], [1.45, -0.1], [0.98, 0], [1.45, 0.12], [1.15, 0.32], [1.95, 0.2]]), a);
  } else if (look.livery === 'calima') {
    // Polvo del Sáhara: puntos que se espesan hacia la zaga.
    const step = 0.075;
    for (let i = 0; i < 62; i++) {
      const z = z0 + i * step;
      const r = step * 0.62 * Math.max(0, 1 - i / 46) ** 0.75;
      if (r < 0.006) break;
      for (let j = 0; j < 27; j++) {
        const u = (j + (i % 2) / 2) * step;
        sh.sides(circle(z, u, r), a);
        sh.fill('top', circle(z, u - 1, r), a);
      }
    }
    sh.fill('rear', everything, a);
  } else if (look.livery === 'bandera') {
    // Blanco, azul y amarillo en bandas inclinadas sobre la zaga.
    const bands: [number, number, string][] = [[-3.2, 0.55, '#f4c81e'], [0.55, 1.35, '#1657a8'], [1.35, 2.05, '#f3f3ef']];
    for (const [from, to, c] of bands) {
      sh.sides(poly([[z0 + from, 0], [z0 + to, 0], [z0 + to + 0.55, 1.55], [z0 + from + 0.55, 1.55]]), { c });
      sh.fill('top', poly([[z0 + from + 0.3, -1], [z0 + to + 0.3, -1], [z0 + to + 0.3, 1], [z0 + from + 0.3, 1]]), { c });
    }
    sh.fill('rear', everything, { c: '#f4c81e' });
    sh.fill('front', poly([[-0.36, 0], [-0.12, 0], [-0.12, 2], [-0.36, 2]]), { c: '#f3f3ef' });
    sh.fill('front', poly([[-0.12, 0], [0.12, 0], [0.12, 2], [-0.12, 2]]), { c: '#1657a8' });
    sh.fill('front', poly([[0.12, 0], [0.36, 0], [0.36, 2], [0.12, 2]]), { c: '#f4c81e' });
  } else if (look.livery === 'pintadera') {
    // Sellos de barro de los antiguos canarios: triángulos enfrentados en fajas.
    const tooth = 0.17;
    const count = Math.ceil((z1 - z0) / tooth) + 1;
    for (const [y, h] of [[0.33, 0.15], [0.5, -0.15]]) {
      for (let i = 0; i < count; i++) sh.sides(poly([[z0 + i * tooth, y], [z0 + (i + 1) * tooth, y], [z0 + (i + 0.5) * tooth, y + h]]), a);
    }
    sh.sides(poly([[z0, 0.285], [z1, 0.285], [z1, 0.31], [z0, 0.31]]), a);
    sh.sides(poly([[z0, 0.52], [z1, 0.52], [z1, 0.545], [z0, 0.545]]), a);
    for (const z of [z1 - 0.72, -0.28, z0 + 0.42]) {
      const at = (r: number, k: number): Pt => [z + Math.cos((k * Math.PI) / 8) * r, Math.sin((k * Math.PI) / 8) * r];
      for (let k = 0; k < 16; k += 2) sh.fill('top', poly([at(0.13, k), at(0.36, k - 0.8), at(0.36, k + 0.8)]), a);
      sh.stroke('top', circle(z, 0, 0.41), 0.035, a);
      sh.fill('top', circle(z, 0, 0.075), a);
    }
    sh.fill('rear', poly([[-1, 0], [1, 0], [1, 0.3], [-1, 0.3]]), a);
  } else if (look.livery === 'rayo') {
    const bolt: Pt[] = [[z1 + 0.05, 0.5], [0.55, 0.72], [0.72, 0.5], [-0.75, 0.86], [-0.55, 0.62], [z0 - 0.05, 1.12], [z0 - 0.05, 0.62], [-0.95, 0.36], [-0.72, 0.6], [0.36, 0.26], [0.2, 0.47], [z1 + 0.05, 0.36]];
    sh.sides(poly(bolt, 0.008), a);
    sh.fill('top', poly([[2.3, -0.1], [1.3, 0.24], [1.5, 0], [0.5, 0.3], [0.5, 0.02], [1.35, -0.26], [1.18, -0.02], [2.3, -0.3]]), a);
    sh.fill('rear', poly([[-1, 0.5], [1, 0.62], [1, 1.12], [-1, 1.12]]), a);
  }
}

const isDark = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 < 120;
};

/** Dibuja el coche completo sobre las cinco vistas. */
export function paintBody(def: BodyDef, pen: Pen, wheelY: number) {
  const { sh, l, look } = pen;
  livery(pen);
  // Sombra de contacto entre paneles y nervios comunes.
  for (const s of def.seams) sh.sideLines(line(s, 0.05), 0.0065, SEAM);
  const [cowl, header] = def.screen;
  const [backBase, backTop] = def.back;
  // Capó: juntas y clavijas.
  const nose = l.z1 - 0.1;
  const hood: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const z = cowl + 0.05 + ((nose - cowl - 0.05) * i) / 8;
    hood.push([z, l.rail(z) - 0.03]);
  }
  // Antirreflejos: negro mate entre las juntas, para que el sol bajo no deslumbre.
  if (look.extras?.includes('capo')) sh.fill('top', poly([...hood, ...hood.slice().reverse().map(([z, x]): Pt => [z, -x])]), { c: '#17181a', r: 0.82, m: 0 });
  for (const k of [1, -1]) {
    sh.stroke('top', line(hood.map(([z, x]): Pt => [z, x * k])), 0.007, SEAM);
    const pin = circle(nose - 0.16, k * (l.rail(nose - 0.16) - 0.16), 0.022);
    sh.fill('top', pin, CHROME);
    sh.stroke('top', pin, 0.006, BLACK);
  }
  sh.stroke('top', line([[nose, -hood[8][1]], [nose + 0.015, 0], [nose, hood[8][1]]], 0.4), 0.007, SEAM);

  // Cristales: planta (parabrisas, luneta tendida) y alzados.
  const plan = (za: number, zb: number, inset: number, ink: Ink, grow = 0) => {
    const [a, b] = za < zb ? [za, zb] : [zb, za];
    const pts: Pt[] = [];
    for (let i = 0; i <= 6; i++) pts.push([a - grow + ((b - a + 2 * grow) * i) / 6, l.rail(a + ((b - a) * i) / 6) - inset, i % 6 ? 0.2 : 0.05]);
    const p = poly([...pts, ...pts.slice().reverse().map(([z, x, r]): Pt => [z, -x, r])]);
    sh.fill('top', p, ink);
    // El mismo cristal visto de frente o por detrás, si es casi vertical.
    const chart = za > zb ? 'front' : 'rear';
    const yz: Pt[] = pts.map(([z, x, r]) => [x, (l.top(z) + l.railY(z)) / 2, r]);
    sh.fill(chart, poly([...yz, ...yz.slice().reverse().map(([x, y, r]): Pt => [-x, y, r])]), ink);
  };
  plan(cowl, header, 0.02, BLACK, 0.025);
  plan(cowl - 0.02, header + 0.02, 0.055, GLASS);
  plan(backBase, backTop, 0.045, BLACK, 0.02);
  plan(backBase + 0.02, backTop - 0.02, 0.085, GLASS);
  // Parasol con el nombre de la prueba.
  const sun = header + (cowl - header) * 0.16;
  sh.fill('top', poly([[header - 0.01, -l.rail(header) + 0.05], [sun, -l.rail(sun) + 0.055], [sun, l.rail(sun) - 0.055], [header - 0.01, l.rail(header) - 0.05]]), { c: look.accent, r: 0.35, m: 0, h: 0.5 });
  if (look.extras?.includes('parasol')) {
    // Los tres colores de Canarias de lado a lado, con la franja blanca a la izquierda de quien conduce.
    const [xa, xb] = [l.rail(header) - 0.05, l.rail(sun) - 0.055];
    ['#ffffff', '#0768a9', '#ffcc00'].forEach((c, i) => {
      const [u, v] = [1 - (2 * i) / 3, 1 - (2 * (i + 1)) / 3];
      sh.fill('top', poly([[header - 0.01, xa * u], [sun, xb * u], [sun, xb * v], [header - 0.01, xa * v]]), { c, r: 0.35, m: 0, h: 0.5 });
    });
  }
  for (const w of def.windows(l)) {
    sh.sideLines(poly(w), 0.03, BLACK);
    sh.sides(poly(w), GLASS);
  }
  for (const [z, y] of def.handles) {
    sh.sides(poly([[z - 0.1, y - 0.022], [z + 0.1, y - 0.014], [z + 0.1, y + 0.022], [z - 0.1, y + 0.022]], 0.02), { c: 'rgba(0,0,0,0.35)', h: 0.34 });
    sh.sides(poly([[z - 0.092, y - 0.004], [z + 0.092, y + 0.002], [z + 0.092, y + 0.022], [z - 0.092, y + 0.022]], 0.01), { c: look.body, h: 0.72 });
  }
  def.draw(pen);

  // Dorsal y patrocinadores ficticios.
  const plate = (chart: 'left' | 'right', z: number, y: number) => {
    sh.fill(chart, poly([[z - 0.24, y - 0.2], [z + 0.24, y - 0.2], [z + 0.24, y + 0.2], [z - 0.24, y + 0.2]], 0.015), look.extras?.includes('dorsal') ? { c: '#d9a520', r: 0.28, m: 0.75, h: 0.52 } : { c: '#f5f5f1', r: 0.35, m: 0, h: 0.52 });
    sh.fill(chart, poly([[z - 0.24, y + 0.13], [z + 0.24, y + 0.13], [z + 0.24, y + 0.2], [z - 0.24, y + 0.2]]), { c: '#c51f17' });
    sh.text(chart, 'RALLY CANARIAS', z, y + 0.165, 0.045, { c: '#ffffff' });
    sh.text(chart, String(look.number), z, y - 0.035, 0.27, { c: '#0e1012' });
  };
  const ink = isDark(look.body) ? '#ffffff' : '#101418';
  const outline = isDark(look.body) ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.75)';
  const wb = l.shape.wheelbase / 2;
  for (const c of ['left', 'right'] as const) {
    plate(c, 0.18, 0.66);
    sh.text(c, 'ALISIO', -wb + 0.74, l.belt(-wb + 0.74) - 0.11, 0.12, { c: ink }, { stroke: outline });
    sh.text(c, 'BARRANCO', wb - 0.02, l.belt(wb) - 0.05, 0.05, { c: ink }, { stroke: outline });
    sh.text(c, 'CUMBRE LUBRICANTES', -0.1, l.bottom(0) + 0.13, 0.065, { c: ink }, { stroke: outline });
  }
  sh.text('top', String(look.number), -0.55, 0, 0.42, { c: ink }, { stroke: outline });
  sh.text('top', 'ALISIO', nose - 0.24, 0, 0.13, { c: ink }, { stroke: outline, front: true });

  // Tripulación en el cristal trasero lateral, con su bandera.
  const windows = def.windows(l);
  const rear = windows[1] ?? windows[0];
  const zs = rear.map((q) => q[0]);
  const mid = (Math.min(...zs) + Math.max(...zs)) / 2;
  const sill = Math.min(...rear.map((q) => q[1]));
  [look.driver, look.codriver].forEach((name, i) => {
    if (!name) return;
    const y = sill + 0.15 - i * 0.075;
    const wide = Math.max(...zs) - Math.min(...zs) - 0.2;
    const size = Math.min(0.062, wide / (name.length * 0.52));
    sh.sides(poly([[mid - wide / 2 - 0.05, y - 0.032], [mid + wide / 2 + 0.05, y - 0.032], [mid + wide / 2 + 0.05, y + 0.032], [mid - wide / 2 - 0.05, y + 0.032]], 0.008), { c: 'rgba(12,14,17,0.9)', r: 0.5, m: 0, cc: 0.2, h: 0.5 });
    for (const [c, front] of [['left', 1], ['right', 1]] as const) {
      const f = mid + (wide / 2) * front;
      ['#ffffff', '#0768a9', '#fcd116'].forEach((color, k) => sh.fill(c, poly([[f - k * 0.024, y - 0.02], [f - (k + 1) * 0.024, y - 0.02], [f - (k + 1) * 0.024, y + 0.02], [f - k * 0.024, y + 0.02]]), { c: color }));
      sh.text(c, name.toUpperCase(), mid - 0.035, y, size, { c: '#ffffff' });
    }
  });

  // Suciedad de carretera y, encima, la matrícula.
  const dust = sh.linear('left', [0, 0.16], [0, 0.5], [[0, 'rgba(74,62,48,0.62)'], [1, 'rgba(74,62,48,0)']]);
  const low = poly([[-3, 0], [3, 0], [3, 0.5], [-3, 0.5]]);
  for (const c of ['left', 'right', 'rear'] as const) sh.fill(c, low, { c: dust });
  const tag = look.plate?.trim() || `GC ${1000 + look.number * 37} RC`;
  const [y, w, h] = [PLATE.at, PLATE.w + 0.01, PLATE.h + 0.01];
  sh.fill('rear', poly([[-w, y - h], [w, y - h], [w, y + h], [-w, y + h]]), { c: '#f1f1ec', r: 0.4, m: 0, h: 0.5 });
  sh.fill('rear', poly([[0.225, y - h], [w, y - h], [w, y + h], [0.225, y + h]]), { c: '#1b3f94' });
  sh.stroke('rear', poly([[-0.256, y - 0.051], [0.256, y - 0.051], [0.256, y + 0.051], [-0.256, y + 0.051]], 0.008), 0.004, { c: '#22252a' });
  sh.text('rear', tag, -0.015, y, Math.min(0.085, 0.8 / Math.max(1, tag.length)), { c: '#131517', h: 0.56 });
  for (const z of [wb, -wb]) sh.cut(circle(z, wheelY, def.shape.arch.r));
}

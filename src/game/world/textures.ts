/**
 * Texturas generadas en el propio navegador (son originales: no se descarga
 * ningún material de terceros). Ruido periódico para que repitan sin costuras.
 */
import * as THREE from 'three';
import { clamp, rng, smoothstep } from '../../utils/math';

/** Ruido fractal que repite cada `size` píxeles. Devuelve valores en [0, 1]. */
function tileNoise(size: number, seed: number, baseCells: number, octaves: number, gain = 0.55): Float32Array {
  const out = new Float32Array(size * size);
  const rand = rng(seed);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const cells = Math.min(size, baseCells << o);
    const grid = Float32Array.from({ length: cells * cells }, rand);
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * cells;
      const j = gy | 0;
      const v = (gy - j) * (gy - j) * (3 - 2 * (gy - j));
      const j1 = (j + 1) % cells;
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * cells;
        const i = gx | 0;
        const u = (gx - i) * (gx - i) * (3 - 2 * (gx - i));
        const i1 = (i + 1) % cells;
        const a = grid[j * cells + i] + (grid[j * cells + i1] - grid[j * cells + i]) * u;
        const b = grid[j1 * cells + i] + (grid[j1 * cells + i1] - grid[j1 * cells + i]) * u;
        out[y * size + x] += (a + (b - a) * v) * amp;
      }
    }
    total += amp;
    amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d', { willReadFrequently: true })! };
}

function pixels(w: number, h: number, fn: (i: number, x: number, y: number) => [number, number, number]) {
  const { c, g } = canvas(w, h);
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const [r, gr, b] = fn(i, x, y);
      img.data[i * 4] = r;
      img.data[i * 4 + 1] = gr;
      img.data[i * 4 + 2] = b;
      img.data[i * 4 + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return { c, g };
}

export function texture(source: HTMLCanvasElement, srgb = true, anisotropy = 8) {
  const t = new THREE.CanvasTexture(source);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Mapa de normales a partir de un mapa de alturas periódico. */
function normalMap(height: Float32Array, w: number, h: number, strength: number) {
  const at = (x: number, y: number) => height[((y + h) % h) * w + ((x + w) % w)];
  return pixels(w, h, (_, x, y) => {
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
    const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    return [((dx / l) * 0.5 + 0.5) * 255, ((dy / l) * 0.5 + 0.5) * 255, ((1 / l) * 0.5 + 0.5) * 255];
  }).c;
}

/** Detalle del suelo: gris medio (se multiplica por el color real del satélite). */
export function groundDetail(size = 512) {
  const fine = tileNoise(size, 11, 64, 4, 0.7);
  const clump = tileNoise(size, 23, 8, 4, 0.6);
  return pixels(size, size, (i) => {
    const v = clamp(128 + (fine[i] - 0.5) * 190 + (clump[i] - 0.5) * 110, 20, 235);
    return [v, v, v];
  }).c;
}

export function rockDetail(size = 512) {
  const big = tileNoise(size, 41, 4, 6, 0.6);
  const fine = tileNoise(size, 43, 32, 4, 0.6);
  return pixels(size, size, (i, x, y) => {
    // Estratos horizontales y grietas.
    const strata = Math.sin((y / size) * Math.PI * 14 + big[i] * 9) * 0.5 + 0.5;
    const crack = smoothstep(0.035, 0, Math.abs(big[(i + x * 3) % big.length] - 0.5));
    const v = clamp(70 + big[i] * 90 + strata * 46 + (fine[i] - 0.5) * 120 - crack * 70, 15, 240);
    return [v, v * 0.97, v * 0.93];
  }).c;
}

export interface RoadTextures {
  dashed: HTMLCanvasElement;
  solid: HTMLCanvasElement;
  normal: HTMLCanvasElement;
  roughness: HTMLCanvasElement;
}

/** Asfalto de carretera de montaña: árido, rodadas, parches, grietas y marcas viales. */
export function roadTextures(wet: boolean, w = 512, h = 1024): RoadTextures {
  const grain = tileNoise(w, 5, 256, 2, 0.8);
  const patch = tileNoise(w, 9, 6, 5, 0.6);
  const wear = tileNoise(w, 13, 32, 3, 0.6);
  const G = (x: number, y: number) => grain[(y % w) * w + x];
  const paint = (dashed: boolean) =>
    pixels(w, h, (_, x, y) => {
      const u = x / w;
      const py = (y % w) * w + x;
      const rut = Math.max(0, 1 - Math.abs(u - 0.27) * 9) + Math.max(0, 1 - Math.abs(u - 0.73) * 9);
      let v = 66 + (G(x, y) - 0.5) * 72 + (patch[py] - 0.5) * 34 - rut * 9;
      // Parches de reasfaltado y grietas selladas.
      if (patch[((y * 1 + 137) % w) * w + ((x + 311) % w)] > 0.66) v -= 12;
      if (Math.abs(wear[py] - 0.5) < 0.006 && patch[py] > 0.52) v -= 26;
      let r = v;
      let g = v;
      let b = v + 3;
      const line = (at: number, half: number) => Math.abs(u - at) < half;
      const edge = line(0.045, 0.011) || line(0.955, 0.011);
      const centre = line(0.5, 0.009) && (!dashed || y % h < h * 0.42);
      if ((edge || centre) && wear[py] > 0.3) {
        const c = 196 + (G(x, y) - 0.5) * 60 - (wear[py] < 0.42 ? 45 : 0);
        r = g = c;
        b = c - 8;
      }
      const k = wet ? 0.55 : 1;
      return [r * k, g * k, b * k];
    }).c;
  const heights = new Float32Array(w * h);
  for (let i = 0; i < heights.length; i++) heights[i] = grain[i % (w * w)];
  const roughness = pixels(w, h, (_, x, y) => {
    const u = x / w;
    const py = (y % w) * w + x;
    const rut = Math.max(0, 1 - Math.abs(u - 0.27) * 9) + Math.max(0, 1 - Math.abs(u - 0.73) * 9);
    // En mojado, charcos casi especulares en las rodadas.
    const v = wet ? (patch[py] > 0.55 ? 12 : 75 - rut * 45) : 232 - rut * 34 - (patch[py] > 0.62 ? 24 : 0);
    return [v, v, v];
  }).c;
  return { dashed: paint(true), solid: paint(false), normal: normalMap(heights, w, h, wet ? 0.8 : 2.2), roughness };
}

export function gravelTextures(size = 256) {
  const n = tileNoise(size, 61, 64, 3, 0.7);
  const m = tileNoise(size, 67, 6, 4, 0.6);
  const color = pixels(size, size, (i) => {
    const v = 100 + (n[i] - 0.5) * 190 + (m[i] - 0.5) * 70;
    return [v * 1.08, v * 0.93, v * 0.74];
  }).c;
  return { color, normal: normalMap(n, size, size, 3) };
}

export function stoneWall(size = 256) {
  const n = tileNoise(size, 71, 16, 4, 0.6);
  const { c, g } = pixels(size, size, (i) => {
    const v = 112 + (n[i] - 0.5) * 120;
    return [v * 1.02, v * 0.95, v * 0.86];
  });
  const rand = rng(73);
  g.strokeStyle = 'rgba(30,24,18,0.75)';
  g.lineWidth = 3;
  const rows = 5;
  for (let r = 0; r < rows; r++) {
    const y = (r * size) / rows;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(size, y);
    g.stroke();
    for (let x = rand() * 40; x < size; x += 34 + rand() * 42) {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rand() - 0.5) * 14, y + size / rows);
      g.stroke();
    }
  }
  return c;
}

export function bark(size = 128) {
  const n = tileNoise(size, 81, 8, 4, 0.6);
  return pixels(size, size, (i, x) => {
    const groove = Math.abs(Math.sin((x / size) * Math.PI * 9 + n[i] * 8));
    const v = 46 + groove * 62 + (n[i] - 0.5) * 70;
    return [v * 1.15, v * 0.86, v * 0.64];
  }).c;
}

/** Fachada de 3 × 3 m: enfoscado con una ventana. */
export function facade(size = 128) {
  const n = tileNoise(size, 91, 32, 3, 0.6);
  const { c, g } = pixels(size, size, (i, _x, y) => {
    const v = 232 + (n[i] - 0.5) * 36 - (y > size * 0.9 ? 40 : 0);
    return [v, v, v];
  });
  const s = size / 128;
  g.fillStyle = '#d9d5cb';
  g.fillRect(40 * s, 34 * s, 48 * s, 58 * s);
  g.fillStyle = '#4a3626';
  g.fillRect(44 * s, 38 * s, 40 * s, 50 * s);
  g.fillStyle = '#1c2c38';
  g.fillRect(47 * s, 41 * s, 16 * s, 44 * s);
  g.fillRect(65 * s, 41 * s, 16 * s, 44 * s);
  g.fillStyle = 'rgba(190,215,235,0.35)';
  g.fillRect(49 * s, 43 * s, 6 * s, 18 * s);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(36 * s, 92 * s, 56 * s, 5 * s);
  return c;
}

export function roofTiles(size = 128) {
  const n = tileNoise(size, 93, 16, 3, 0.6);
  return pixels(size, size, (i, x, y) => {
    const rib = Math.abs(Math.sin((x / size) * Math.PI * 10));
    const row = (y % (size / 6)) / (size / 6);
    const v = 0.62 + rib * 0.42 - row * 0.2 + (n[i] - 0.5) * 0.5;
    return [172 * v, 86 * v, 58 * v];
  }).c;
}

/** Hoja de sprites transparente: dibuja sobre fondo vacío. */
function sprite(size: number, seed: number, draw: (g: CanvasRenderingContext2D, rand: () => number) => void) {
  const { g } = canvas(size, size);
  draw(g, rng(seed));
  // Rellena el color de los píxeles vacíos con el medio para evitar halos oscuros en los mipmaps.
  const img = g.getImageData(0, 0, size, size);
  const d = img.data;
  let r = 0;
  let gr = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] > 200) {
      r += d[i];
      gr += d[i + 1];
      b += d[i + 2];
      n++;
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = (y * size + x) * 4;
      const t = ((size - 1 - y) * size + x) * 4;
      const empty = d[s + 3] < 8;
      data[t] = empty ? r / (n || 1) : d[s];
      data[t + 1] = empty ? gr / (n || 1) : d[s + 1];
      data[t + 2] = empty ? b / (n || 1) : d[s + 2];
      data[t + 3] = d[s + 3];
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

const hsl = (h: number, s: number, l: number) => `hsl(${h} ${s}% ${l}%)`;

function strokes(g: CanvasRenderingContext2D, x: number, y: number, len: number, angle: number, width: number, color: string) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
  g.stroke();
}

/** Penachos de acículas de pino canario. */
export const needleSprite = (size = 256) =>
  sprite(size, 101, (g, rand) => {
    const s = size / 256;
    for (let c = 0; c < 46; c++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * 92;
      const cx = 128 + Math.cos(a) * r;
      const cy = 128 + Math.sin(a) * r * 0.66;
      const light = 16 + rand() * 20 + (cy < 128 ? 8 : 0);
      for (let i = 0; i < 46; i++) {
        const dir = rand() * Math.PI * 2;
        strokes(g, cx * s, cy * s, (14 + rand() * 20) * s, dir, 1.6 * s, hsl(82 + rand() * 34, 34 + rand() * 18, light + rand() * 8));
      }
    }
  });

/** Racimo de hojas (laurel, brezo, arbustos). */
export const leafSprite = (size: number, seed: number, hue: number, sat: number, light: number, leaf: number, flower?: string) =>
  sprite(size, seed, (g, rand) => {
    const s = size / 256;
    for (let i = 0; i < 620; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * (104 + rand() * 18);
      const x = (128 + Math.cos(a) * r) * s;
      const y = (128 + Math.sin(a) * r * 0.86) * s;
      const depth = i / 620;
      g.fillStyle = hsl(hue + rand() * 26 - 13, sat + rand() * 14 - 7, light * (0.6 + depth * 0.55) + rand() * 9);
      g.beginPath();
      g.ellipse(x, y, leaf * (0.7 + rand() * 0.7) * s, leaf * 0.46 * s, rand() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
    if (flower) {
      g.fillStyle = flower;
      for (let i = 0; i < 260; i++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * 100;
        g.beginPath();
        g.arc((128 + Math.cos(a) * r) * s, (128 + Math.sin(a) * r * 0.8) * s, (2 + rand() * 2.6) * s, 0, Math.PI * 2);
        g.fill();
      }
    }
  });

export const grassSprite = (size = 128) =>
  sprite(size, 111, (g, rand) => {
    const s = size / 128;
    for (let i = 0; i < 90; i++) {
      const x = (20 + rand() * 88) * s;
      const h = (30 + rand() * 92) * s;
      const lean = (rand() - 0.5) * 46 * s;
      g.strokeStyle = hsl(46 + rand() * 40, 34 + rand() * 20, 30 + rand() * 30);
      g.lineWidth = (1 + rand() * 1.8) * s;
      g.beginPath();
      g.moveTo(x, size);
      g.quadraticCurveTo(x + lean * 0.2, size - h * 0.7, x + lean, size - h);
      g.stroke();
    }
  });

/** Silueta completa de un árbol para verlo de lejos. */
export const impostorSprite = (kind: 'pino' | 'copa', size = 128) =>
  sprite(size, kind === 'pino' ? 121 : 123, (g, rand) => {
    const s = size / 128;
    g.fillStyle = '#4a3322';
    g.fillRect(61 * s, 60 * s, 6 * s, 68 * s);
    for (let i = 0; i < 900; i++) {
      let x: number;
      let y: number;
      if (kind === 'pino') {
        y = 6 + rand() * 96;
        const half = 10 + (y / 102) * 34 * (0.7 + 0.3 * Math.sin(y * 0.33));
        x = 64 + (rand() * 2 - 1) * half;
      } else {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand());
        x = 64 + Math.cos(a) * r * 56;
        y = 56 + Math.sin(a) * r * 50;
      }
      const light = 12 + rand() * 14 + (1 - y / 128) * 14 + (x < 64 ? 5 : 0);
      g.fillStyle = hsl((kind === 'pino' ? 98 : 104) + rand() * 24, 34, light);
      g.beginPath();
      g.ellipse(x * s, y * s, (2 + rand() * 3.4) * s, (1.6 + rand() * 2) * s, rand() * 3, 0, Math.PI * 2);
      g.fill();
    }
  });

/** Punto suave para polvo, humo y salpicaduras. */
export function softDot(size = 64) {
  const { c, g } = canvas(size, size);
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0.85)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0.35)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function textBanner(label: string, color: string, w = 1024, h = 160) {
  const { c, g } = canvas(w, h);
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#fff';
  g.font = `italic 800 ${h * 0.68}px "Barlow Condensed", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, w / 2, h * 0.54, w - 30);
  return c;
}

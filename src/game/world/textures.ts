/**
 * Texturas generadas en el propio navegador (son originales: no se descarga
 * ningún material de terceros). Ruido periódico para que repitan sin costuras.
 */
import * as THREE from 'three';
import { rng } from '../../utils/math';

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

/**
 * Fachadas: 4 módulos de 3 m por 2 plantas. Abajo puertas, garaje y ventanas;
 * arriba ventanas, balcón canario de madera y un paño ciego.
 */
export function facade(m = 128) {
  const n = tileNoise(m, 91, 16, 4, 0.6);
  const { c, g } = pixels(m * 4, m * 2, (_i, x, y) => {
    // Chorretones bajo la cornisa y zócalo sucio.
    const low = y >= m ? Math.max(0, (y - m * 1.86) / (m * 0.14)) : 0;
    const v = 236 + (n[(y % m) * m + (x % m)] - 0.5) * 46 - low * 46;
    return [v, v * 0.995, v * 0.98];
  });
  const k = m / 128;
  const rect = (col: number, row: number, color: string, x: number, y: number, w: number, h: number) => {
    g.fillStyle = color;
    g.fillRect((col * 128 + x) * k, (row * 128 + y) * k, w * k, h * k);
  };
  const glass = (col: number, row: number, x: number, y: number, w: number, h: number) => {
    const gr = g.createLinearGradient(0, (row * 128 + y) * k, 0, (row * 128 + y + h) * k);
    gr.addColorStop(0, '#5d7484');
    gr.addColorStop(0.45, '#26343e');
    gr.addColorStop(1, '#141c22');
    g.fillStyle = gr;
    g.fillRect((col * 128 + x) * k, (row * 128 + y) * k, w * k, h * k);
  };
  const window = (col: number, row: number, wood: string) => {
    rect(col, row, 'rgba(0,0,0,0.28)', 37, 33, 57, 62);
    rect(col, row, '#b9b1a2', 36, 30, 56, 62);
    rect(col, row, wood, 41, 35, 46, 52);
    glass(col, row, 45, 39, 17, 44);
    glass(col, row, 66, 39, 17, 44);
    rect(col, row, wood, 45, 58, 38, 3);
    rect(col, row, '#cfc8ba', 33, 90, 62, 5);
    rect(col, row, 'rgba(0,0,0,0.25)', 33, 95, 62, 3);
  };
  // Planta alta
  window(0, 0, '#3f5a3c');
  rect(1, 0, 'rgba(0,0,0,0.35)', 14, 30, 100, 86);
  glass(1, 0, 46, 30, 36, 60);
  rect(1, 0, '#4b2f1c', 14, 26, 100, 7);
  for (const x of [14, 46, 78, 109]) rect(1, 0, '#5a3921', x, 30, 5, 84);
  rect(1, 0, '#5a3921', 14, 74, 100, 40);
  for (let x = 20; x < 110; x += 9) rect(1, 0, '#3a2314', x, 80, 3, 28);
  window(2, 0, '#6b4a30');
  // Planta baja
  rect(0, 1, '#b9b1a2', 38, 32, 52, 96);
  rect(0, 1, '#4a2f1d', 43, 38, 42, 90);
  for (const y of [46, 86]) for (const x of [48, 66]) rect(0, 1, '#38220f', x, y, 14, 32);
  window(1, 1, '#4a3322');
  rect(2, 1, '#8f8a80', 12, 34, 104, 94);
  rect(2, 1, '#7a8288', 17, 40, 94, 88);
  for (let y = 48; y < 126; y += 9) rect(2, 1, '#596066', 17, y, 94, 2);
  window(3, 1, '#3f5a3c');
  return c;
}

const hsl = (h: number, s: number, l: number) => `hsl(${h} ${s}% ${l}%)`;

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

/** Hoja de palmera: raquis y dos filas de pinnas. */
export function palmFrond(w = 128, h = 512) {
  const { c, g } = canvas(w, h);
  const rand = rng(12);
  g.clearRect(0, 0, w, h);
  g.lineCap = 'round';
  for (let i = 0; i < 150; i++) {
    const t = i / 150;
    const y = h * (0.97 - t * 0.93);
    const reach = w * 0.49 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.9)) ** 0.55;
    for (const s of [-1, 1]) {
      g.strokeStyle = hsl(72 + rand() * 18, 30 + rand() * 14, 20 + rand() * 16);
      g.lineWidth = 2.2 + rand() * 1.2;
      g.beginPath();
      g.moveTo(w / 2, y);
      g.quadraticCurveTo(w / 2 + s * reach * 0.6, y - 16, w / 2 + s * reach * (0.88 + rand() * 0.12), y - 30 - rand() * 12);
      g.stroke();
    }
  }
  g.strokeStyle = '#8c8a4c';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(w / 2, h);
  g.lineTo(w / 2, h * 0.05);
  g.stroke();
  return texture(c);
}

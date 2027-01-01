import * as THREE from 'three';
import type { SkyImage } from './sky';

/**
 * Materiales escaneados de Poly Haven (CC0), servidos desde el propio juego.
 * Los nombres con `_n` son mapas de normales; `_a`, máscaras de transparencia.
 */
const COLOR = ['asfalto', 'asfalto_gastado', 'roca', 'tierra', 'hierba', 'grava', 'muro', 'teja', 'risco_a', 'risco_b', 'risco_c', 'pena_a', 'pena_b', 'pena_c', 'pena_d', 'fachada', 'cielo_seco', 'cielo_cumulos', 'cielo_alisios', 'cielo_calima', 'cielo_mojado', 'cielo_tarde', 'cielo_amanecer', 'cielo_noche'] as const;
const DATA = ['asfalto_n', 'roca_n', 'tierra_n', 'grava_n', 'muro_n', 'teja_n', 'risco_a_n', 'risco_b_n', 'risco_c_n', 'pena_a_n', 'pena_b_n', 'pena_c_n', 'pena_d_n', 'fachada_n', 'grietas'] as const;

export type MaterialName = (typeof COLOR)[number] | (typeof DATA)[number];

export interface RockShape { p: number[]; n: number[]; u: number[]; i: number[] }

export interface Library {
  tex: Record<MaterialName, THREE.Texture>;
  /** Riscos de talud y peñascos sueltos, cada uno en dos niveles de detalle. */
  rocks: Record<'risco_a' | 'risco_b' | 'risco_c' | 'risco_d' | 'pena_a' | 'pena_b' | 'pena_c' | 'pena_d', RockShape[]>;
}

export function rockGeometry(r: RockShape): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(r.p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(r.n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(r.u, 2));
  g.setIndex(r.i);
  return g;
}

const url = (file: string) => `${import.meta.env.BASE_URL}materiales/${file}`;

export async function loadLibrary(sky: SkyImage, anisotropy: number): Promise<Library> {
  const loader = new THREE.TextureLoader();
  const wanted = [...COLOR.filter((n) => !n.startsWith('cielo') || n === sky), ...DATA];
  const json = async (file: string): Promise<unknown> => {
    const r = await fetch(url(file));
    if (!r.ok) throw new Error(`${file}: ${r.status}`);
    return r.json();
  };
  const [rocks, ...textures] = await Promise.all([
    json('riscos.json') as Promise<Library['rocks']>,
    ...wanted.map(async (name) => {
      const t = await loader.loadAsync(url(`${name}.webp`));
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = name.startsWith('cielo') ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
      t.anisotropy = anisotropy;
      if ((COLOR as readonly string[]).includes(name)) t.colorSpace = THREE.SRGBColorSpace;
      return [name, t] as const;
    }),
  ]);
  return { tex: Object.fromEntries(textures) as Record<MaterialName, THREE.Texture>, rocks };
}

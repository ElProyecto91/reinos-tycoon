import * as THREE from 'three';

/**
 * Materiales escaneados de Poly Haven (CC0), servidos desde el propio juego.
 * Los nombres con `_n` son mapas de normales; `_a`, máscaras de transparencia.
 */
const COLOR = ['asfalto', 'asfalto_gastado', 'roca', 'tierra', 'hierba', 'grava', 'muro', 'corteza', 'teja', 'pedrusco', 'ramas_c', 'matas_c', 'cielo_seco', 'cielo_mojado'] as const;
const DATA = ['asfalto_n', 'roca_n', 'tierra_n', 'grava_n', 'muro_n', 'teja_n', 'pedrusco_n', 'ramas_a', 'matas_a'] as const;

export type MaterialName = (typeof COLOR)[number] | (typeof DATA)[number];

export interface RockShape { p: number[]; n: number[]; u: number[]; i: number[] }

export interface Library {
  tex: Record<MaterialName, THREE.Texture>;
  rocks: RockShape[];
}

const url = (file: string) => `${import.meta.env.BASE_URL}materiales/${file}`;

export async function loadLibrary(sky: 'cielo_seco' | 'cielo_mojado', anisotropy: number): Promise<Library> {
  const loader = new THREE.TextureLoader();
  const wanted = [...COLOR.filter((n) => !n.startsWith('cielo') || n === sky), ...DATA];
  const [rocks, ...textures] = await Promise.all([
    fetch(url('rocas.json')).then((r) => {
      if (!r.ok) throw new Error(`rocas.json: ${r.status}`);
      return r.json() as Promise<RockShape[]>;
    }),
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

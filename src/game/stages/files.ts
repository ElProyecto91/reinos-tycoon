import { cutFiles } from './cut';
import type { StageDef, StageFiles, StageMeta } from './types';

export function parseStageFiles(meta: StageMeta, relieve: ArrayBuffer, vegetacion: ArrayBuffer): StageFiles {
  const r = new Int16Array(relieve);
  const v = new Uint8Array(vegetacion);
  if (r.length !== meta.relieve.cols * meta.relieve.rows) throw new Error('relieve.bin no coincide con tramo.json');
  if (v.length !== meta.vegetacion.cols * meta.vegetacion.rows) throw new Error('vegetacion.bin no coincide con tramo.json');
  return { meta, relieve: r, vegetacion: v };
}

export const stageUrl = (id: string, file: string) => `${import.meta.env.BASE_URL}stages/${id}/${file}`;

export async function fetchBuffer(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo cargar ${url} (${res.status})`);
  return res.arrayBuffer();
}

/** Datos de un tramo, entero o recortado de otro. */
export async function loadStage(def: StageDef): Promise<StageFiles> {
  const files = await fetchStageFiles(def.base ?? def.id);
  return def.base ? cutFiles(files, def.from ?? 0, def.lengthM) : files;
}

async function fetchStageFiles(id: string): Promise<StageFiles> {
  const [meta, relieve, veg] = await Promise.all([
    fetch(stageUrl(id, 'tramo.json')).then((r) => {
      if (!r.ok) throw new Error(`Tramo ${id} no disponible`);
      return r.json() as Promise<StageMeta>;
    }),
    fetchBuffer(stageUrl(id, 'relieve.bin')),
    fetchBuffer(stageUrl(id, 'vegetacion.bin')),
  ]);
  return parseStageFiles(meta, relieve, veg);
}

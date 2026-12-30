import { readFileSync } from 'node:fs';
import { parseStageFiles } from '../src/game/stages/files';
import type { StageFiles } from '../src/game/stages/types';

/** Carga los datos reales del tramo desde disco (lo que en el navegador hace fetch). */
export function readStage(id = 'valleseco-artenara'): StageFiles {
  const file = (name: string) => readFileSync(`public/stages/${id}/${name}`);
  const buffer = (name: string) => new Uint8Array(file(name)).buffer;
  return parseStageFiles(JSON.parse(file('tramo.json').toString()), buffer('relieve.bin'), buffer('vegetacion.bin'));
}

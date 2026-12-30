import type { StageDef } from '../../game/stages/types';
import { vallesecoArtenara } from './valleseco-artenara';

export interface StageEntry {
  id: string;
  order: number;
  name: string;
  /** Posición aproximada en el mapa esquemático de Gran Canaria (0-100). */
  map: [number, number];
  /** Null mientras el tramo no está construido. */
  def: StageDef | null;
}

export const STAGES: StageEntry[] = [
  { id: 'valleseco-artenara', order: 1, name: 'Valleseco – Artenara', map: [47, 34], def: vallesecoArtenara },
  { id: 'tejeda-san-mateo', order: 2, name: 'Tejeda – San Mateo', map: [53, 45], def: null },
  { id: 'mogan-la-aldea', order: 3, name: 'Mogán – La Aldea', map: [22, 57], def: null },
  { id: 'maspalomas', order: 4, name: 'Maspalomas', map: [55, 89], def: null },
  { id: 'arucas-firgas-teror', order: 5, name: 'Arucas – Firgas – Teror', map: [62, 23], def: null },
  { id: 'moya-galdar', order: 6, name: 'Moya – Gáldar', map: [40, 17], def: null },
  { id: 'ingenio-valsequillo', order: 7, name: 'Ingenio – Valsequillo', map: [73, 55], def: null },
  { id: 'santa-lucia-aguimes', order: 8, name: 'Santa Lucía – Agüimes', map: [68, 70], def: null },
  { id: 'las-palmas', order: 9, name: 'Las Palmas de Gran Canaria', map: [79, 20], def: null },
  { id: 'santa-brigida', order: 10, name: 'Santa Brígida – Shakedown', map: [68, 37], def: null },
];

export function getStage(id: string): StageDef {
  const def = STAGES.find((s) => s.id === id)?.def;
  if (!def) throw new Error(`Tramo no disponible: ${id}`);
  return def;
}

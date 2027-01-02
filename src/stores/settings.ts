import { create } from 'zustand';
import { CARS } from '../data/cars';
import type { CameraMode } from '../game/cameras/modes';
import type { QualityName } from '../game/engine/quality';
import type { Condition, Tyre } from '../game/physics/surfaces';
import { NO_BINDS, type Binds } from '../game/controls/binds';
import type { TouchAxis, TouchButton } from '../game/controls/input';
import type { Hour } from '../game/world/hours';
import type { CarLook } from '../game/vehicles/carModel';
import type { Language } from '../i18n';
import type { DamageLevel } from '../game/vehicles/damage';
import { storage } from '../systems/persistence/storage';

export type AssistLevel = 'altas' | 'medias' | 'ninguna';
/** Control de tracción, antibloqueo, estabilidad y contravolante asistido. */
export const ASSIST: Record<AssistLevel, number> = { altas: 1, medias: 0.6, ninguna: 0 };
/** En ligas y campeonatos se corre sin ayudas, igual para todos; por libre decide cada piloto. */
export const assistFor = (level: AssistLevel, official = false) => (official ? 0 : ASSIST[level]);

export type TouchLayout = Partial<Record<TouchButton | TouchAxis, [number, number]>>;

export interface Settings {
  language: Language;
  player: string;
  carId: string;
  /** El que recibe en la portada; sin favorito, el último elegido o corrido. */
  favorite: string | null;
  lastCar: string | null;
  stageId: string;
  looks: Record<string, CarLook>;
  /** Copiloto, mono y casco: los mismos en todos los coches. */
  codriver: string;
  suit: string;
  helmet: string;
  tyre: Tyre;
  condition: Condition;
  hour: Hour;
  automatic: boolean;
  assist: AssistLevel;
  damage: DamageLevel;
  quality: QualityName | 'auto';
  camera: CameraMode;
  cameraShake: boolean;
  /** El móvil vibra en los golpes y las penalizaciones. */
  vibration: boolean;
  /** Antes de la primera salida de cada sesión se ve a la tripulación subir al coche. */
  boarding: boolean;
  volume: number;
  /** Volumen del copiloto, aparte del volumen del juego. */
  voiceVolume: number;
  muted: boolean;
  voice: boolean;
  /** El público grita y llama al piloto por su nombre. */
  crowd: boolean;
  /** Ambiente del taller de las ligas: herramientas, compresor, eco de la nave. */
  workshopSound: boolean;
  ghost: boolean;
  touch: 'auto' | 'si' | 'no';
  /** Botones de todo o nada, o volante y pedales con recorrido. */
  touchMode: 'botones' | 'deslizar';
  /** Cuánto gira el volante deslizante con el mismo gesto. */
  touchSens: number;
  touchSwap: boolean;
  touchScale: number;
  /** Cuánto se ha movido cada botón desde su sitio, en fracción de pantalla; aparte en horizontal y en vertical. */
  touchLayout: Record<'h' | 'v', TouchLayout>;
  /** Teclas, botones y ejes cambiados por quien juega. */
  binds: Binds;
  fpsCap: 0 | 30 | 60;
}

export const DEFAULT_LOOKS: Record<string, CarLook> = {
  'peugiot-208-r4': { body: '#e9e9e4', accent: '#e63224', rims: '#d9dde2', livery: 'franjas', number: 7 },
  'skoba-favia-r2': { body: '#14437f', accent: '#f2c21b', rims: '#c9a227', livery: 'diagonal', number: 12 },
  'toyoda-yariz-r2': { body: '#d6361f', accent: '#111418', rims: '#1f2328', livery: 'bicolor', number: 3 },
  'bmv-m3-e30': { body: '#ecebe6', accent: '#1d4fa3', rims: '#d9dde2', livery: 'bicolor', number: 21 },
  'citroem-saxo-n2': { body: '#f2c21b', accent: '#14233f', rims: '#f1f1ee', livery: 'diagonal', number: 34 },
  'subaro-impresa-n4': { body: '#173f96', accent: '#f0c419', rims: '#c9a227', livery: 'diagonal', number: 15 },
  'mitsubichi-evo-n4': { body: '#e6e7e6', accent: '#d2231a', rims: '#eceff1', livery: 'bicolor', number: 9 },
  'peugiot-106-a': { body: '#efefec', accent: '#c8261b', rims: '#eceff1', livery: 'diagonal', number: 28 },
  'susuki-zwift-n2': { body: '#f2c21b', accent: '#c8261b', rims: '#eceff1', livery: 'olas', number: 41 },
  'renolt-klio-r3': { body: '#f0c419', accent: '#14171b', rims: '#1f2328', livery: 'bicolor', number: 18 },
  'fort-fiexta-r2': { body: '#f3f3ef', accent: '#1657a8', rims: '#eceff1', livery: 'diagonal', number: 5 },
  'fort-fokus-wrc': { body: '#1d4fa3', accent: '#e9ecef', rims: '#eceff1', livery: 'volcan', number: 4 },
  'folkswagen-golz-gti': { body: '#b3201b', accent: '#f1f1ee', rims: '#d9dde2', livery: 'franjas', number: 52 },
  'fort-siera-cosword': { body: '#eceeee', accent: '#1f4f9a', rims: '#d9dde2', livery: 'franjas', number: 12 },
  'opol-manda-400': { body: '#f1f0ea', accent: '#e8b417', rims: '#c9a227', livery: 'bicolor', number: 16 },
  'bmv-m3-e36': { body: '#d9dde2', accent: '#7a1f8c', rims: '#1f2328', livery: 'diagonal', number: 24 },
};

export const DEFAULT_PLAYER = 'Piloto';

const DEFAULTS: Settings = {
  language: 'es',
  player: DEFAULT_PLAYER,
  carId: CARS[0].id,
  favorite: null,
  lastCar: null,
  stageId: 'valleseco-artenara',
  looks: DEFAULT_LOOKS,
  codriver: '',
  suit: '#1d2f57',
  helmet: '#e6e6e2',
  tyre: 'asfalto',
  condition: 'seco',
  hour: 'dia',
  automatic: true,
  assist: 'medias',
  damage: 'leves',
  quality: 'auto',
  camera: 'media',
  cameraShake: true,
  vibration: true,
  boarding: true,
  volume: 0.7,
  voiceVolume: 1,
  muted: false,
  voice: true,
  crowd: true,
  workshopSound: true,
  ghost: true,
  touch: 'auto',
  touchMode: 'botones',
  touchSens: 1,
  touchSwap: false,
  touchScale: 1,
  touchLayout: { h: {}, v: {} },
  binds: NO_BINDS,
  fpsCap: 0,
};

const saved = storage.load<Partial<Settings>>('settings', {});

interface Store extends Settings {
  set(patch: Partial<Settings>): void;
}

export const useSettings = create<Store>((set, get) => ({
  ...DEFAULTS,
  ...saved,
  looks: { ...DEFAULT_LOOKS, ...saved.looks },
  set(patch) {
    set(patch.carId ? { lastCar: patch.carId, ...patch } : patch);
    const state = get();
    const data = Object.fromEntries(Object.entries(state).filter(([, v]) => typeof v !== 'function'));
    storage.save('settings', data);
  },
}));

/** Coche de la portada: el favorito y, si no hay, el último elegido en el garaje o corrido en un campeonato. */
export function homeCar(s: Pick<Settings, 'carId' | 'favorite' | 'lastCar'>): { carId: string; why: 'favorito' | 'ultimo' } {
  const known = (id: string | null): id is string => CARS.some((c) => c.id === id);
  if (known(s.favorite)) return { carId: s.favorite, why: 'favorito' };
  return { carId: known(s.lastCar) ? s.lastCar : s.carId, why: 'ultimo' };
}

/** Aspecto completo de un coche: su pintura y la tripulación que lo lleva. */
export const crewLook = (s: Settings, carId: string): CarLook => ({
  ...s.looks[carId], driver: s.player === DEFAULTS.player ? '' : s.player, codriver: s.codriver, suit: s.suit, helmet: s.helmet,
});

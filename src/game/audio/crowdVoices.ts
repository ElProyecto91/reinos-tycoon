import type { Vector3 } from 'three';
import { assignCast, PEOPLE } from '../world/crowd';
import type { Prop } from '../stages/scenery';
import type { AudioEngine } from './audioEngine';

/** Gritos grabados de cada persona: inicio, duración y texto, por motivo (tools/sonido/publico.py). */
export type ShoutKind = 'pase' | 'derrape' | 'golpe' | 'parado' | 'salida' | 'meta' | 'llamada';
export type ShoutIndex = Record<string, Record<ShoutKind, [number, number, string][]>>;

export const slug = (name: string) => name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Grabación que corresponde al nombre escrito por el jugador: entero, los dos primeros o el primero que se conozca. */
export function recordedName(name: string, known: ReadonlySet<string>): string | null {
  const words = slug(name.replace(/([a-záéíóúñ])([A-ZÁÉÍÓÚÑ])/g, '$1 $2').replace(/\d+/g, ' ')).split('-').filter(Boolean);
  for (const s of [words.join('-'), words.slice(0, 2).join('-'), ...words]) if (s && known.has(s)) return s;
  return null;
}

interface Spectator {
  x: number;
  y: number;
  z: number;
  /** Número de orden en PEOPLE: así van también las voces dentro del archivo de cada nombre. */
  who: number;
  /** Hasta cuándo recupera el aliento. */
  rest: number;
}

export interface Moment {
  phase: 'countdown' | 'running' | 'finished';
  position: Vector3;
  velocity: Vector3;
  speed: number;
  skid: number;
}

const FOLDER = `${import.meta.env.BASE_URL}sonidos/`;

/** El público: decide quién grita, cuándo y qué. El sonido sale de donde está esa persona. */
export class CrowdVoices {
  enabled = true;
  private readonly people: Spectator[];
  private index: ShoutIndex | null = null;
  private shouts: AudioBuffer | null = null;
  private name: AudioBuffer | null = null;
  private next = 0;
  private hitUntil = 0;
  private spoken = 0;

  constructor(private readonly audio: AudioEngine, props: Prop[], cast: number, private readonly driver: string) {
    const spots = props.filter((p) => p.kind === 'persona');
    const kinds = assignCast(spots, cast);
    this.people = spots.map((p, i) => ({ x: p.x, y: p.y + 1.6 * p.scale, z: p.z, who: kinds[i], rest: 0 }));
  }

  async load() {
    const json = <T>(file: string) => fetch(FOLDER + file).then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error(`${file}: ${r.status}`))));
    const [index, shouts, known] = await Promise.all([json<ShoutIndex>('publico.json'), this.audio.decode('publico'), json<string[]>('nombres.json')]);
    this.index = index;
    this.shouts = shouts;
    const file = recordedName(this.driver, new Set(known));
    if (file) this.name = await this.audio.decode(`nombres/${file}`);
  }

  /** Un golpe: quien lo ve, lo comenta. */
  impact(now: number) {
    this.hitUntil = now + 1.6;
  }

  update(now: number, m: Moment) {
    if (!this.enabled || !this.index || !this.shouts || now < this.next) return;
    this.next = now + 0.12;
    // Se arrancan antes cuanto más rápido viene, para que el grito coincida con el paso.
    const reach = 20 + Math.min(45, m.speed) * 1.1;
    const near = this.people.filter((p) => p.rest < now && Math.hypot(p.x - m.position.x, p.z - m.position.z) < reach);
    if (!near.length) return;
    const p = near[Math.floor(Math.random() * near.length)];
    const { kind, name } = this.choose(now, m);
    const mine = this.index[PEOPLE[p.who]];
    const lines = mine[kind];
    const [from, length] = lines[Math.floor(Math.random() * lines.length)];
    // Doppler: agudo al acercarse y grave al alejarse.
    const pitch = (after: number) => {
      const dx = p.x - m.position.x - m.velocity.x * after;
      const dz = p.z - m.position.z - m.velocity.z * after;
      return 1 + (m.velocity.x * dx + m.velocity.z * dz) / (Math.hypot(dx, dz) || 1) / 343;
    };
    const voice = 0.97 + Math.random() * 0.06;
    const at = { x: p.x, y: p.y, z: p.z };
    if (!this.audio.shout(this.shouts, from, length, at, voice * pitch(0), voice * pitch(length), 0)) return;
    let total = length;
    if (name && this.name) {
      const slot = this.name.duration / PEOPLE.length;
      const wait = Math.max(0.15, length - 0.3);
      this.audio.shout(this.name, slot * p.who, slot, at, voice * pitch(wait), voice * pitch(wait + slot), wait);
      total = wait + slot;
    } else if (name) this.device(now, p, m);
    p.rest = now + total + 2.5 + Math.random() * 4;
    this.next = now + 0.16 + Math.random() * (m.phase === 'running' && m.speed > 4 ? 0.3 : 1.1);
  }

  private choose(now: number, m: Moment): { kind: ShoutKind; name: boolean } {
    if (m.phase === 'countdown') return Math.random() < 0.45 ? { kind: 'llamada', name: true } : { kind: 'salida', name: false };
    if (m.phase === 'finished') return Math.random() < 0.4 ? { kind: 'llamada', name: true } : { kind: 'meta', name: false };
    if (now < this.hitUntil) return { kind: 'golpe', name: false };
    if (m.speed < 1.5) return { kind: 'parado', name: false };
    if (m.skid > 0.45 && m.speed > 8 && Math.random() < 0.5) return { kind: 'derrape', name: false };
    return Math.random() < 0.42 ? { kind: 'llamada', name: true } : { kind: 'pase', name: false };
  }

  /** Nombre sin grabar: lo dice de vez en cuando la voz del dispositivo, con el tono de cada persona. */
  private device(now: number, p: Spectator, m: Moment) {
    const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
    const label = this.driver.replace(/[\d_.-]+/g, ' ').trim();
    if (!synth || !label || now - this.spoken < 5 || synth.speaking || this.audio.crowdLevel <= 0) return;
    const voices = synth.getVoices().filter((v) => v.lang.startsWith('es'));
    if (!voices.length) return;
    this.spoken = now;
    const u = new SpeechSynthesisUtterance(`¡${label}!`);
    u.voice = voices[p.who % voices.length];
    u.lang = u.voice.lang;
    u.pitch = 0.7 + ((p.who * 5) % 14) / 14;
    u.rate = 1.1;
    u.volume = this.audio.crowdLevel * Math.min(1, 9 / Math.max(9, Math.hypot(p.x - m.position.x, p.z - m.position.z)));
    synth.speak(u);
  }
}

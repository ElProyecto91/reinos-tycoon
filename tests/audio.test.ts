import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STAGES } from '../src/data/stages';
import { CARS } from '../src/data/cars';
import { audible, engineSize, voicesOf } from '../src/game/audio/audioEngine';
import { cycleRpm, Motor, Reader, VOICES, type Takes } from '../src/game/audio/motor';
import { recordedName } from '../src/game/audio/crowdVoices';
import { PEOPLE } from '../src/game/world/crowd';
import { buildPaceNotes } from '../src/game/copiloto/pacenotes';
import { notePhrases, PHRASES } from '../src/game/copiloto/phrases';
import { Track } from '../src/game/stages/track';
import { readStage } from './stage-files';

const read = (file: string) => JSON.parse(readFileSync(`public/sonidos/${file}`, 'utf8'));

describe('sonido', () => {
  it('un coche sano no suena a averiado y el ruido crece con el daño', () => {
    expect([0, 0.1, 0.15].map(audible)).toEqual([0, 0, 0]);
    expect(audible(0.4)).toBeGreaterThan(0.1);
    expect(audible(0.8)).toBeGreaterThan(audible(0.4) * 2);
    expect(audible(1)).toBe(1);
  });

  it('todas las frases del copiloto están grabadas', () => {
    const clips = read('copiloto.json');
    expect(PHRASES.filter((p) => !clips[p])).toEqual([]);
    const missing = new Set<string>();
    for (const stage of STAGES) for (const n of buildPaceNotes(new Track(stage.seed, readStage(stage.id)))) for (const p of notePhrases(n)) if (!clips[p]) missing.add(p);
    expect([...missing]).toEqual([]);
  });

  it('existen todos los archivos que pide el motor de sonido', () => {
    const bank = read('motor.json');
    const clips = [...Object.values(bank).flat(), ...Object.values(bank.motor)].filter((c): c is { file: string } => typeof c === 'object' && 'file' in (c as object));
    expect(clips.length).toBeGreaterThan(15);
    for (const c of clips as { file: string }[]) expect(existsSync(`public/sonidos/${c.file}.mp3`), c.file).toBe(true);
  });

  it('cada persona del público tiene su propia voz para cada momento', () => {
    const voices = read('publico.json');
    expect(Object.keys(voices)).toEqual([...PEOPLE]);
    const spans: [number, number][] = [];
    for (const who of PEOPLE) {
      for (const kind of ['pase', 'derrape', 'golpe', 'parado', 'salida', 'meta', 'llamada']) {
        expect(voices[who][kind].length, `${who} ${kind}`).toBeGreaterThan(0);
        for (const [from, length] of voices[who][kind]) spans.push([from, from + length]);
      }
    }
    spans.sort((a, b) => a[0] - b[0]);
    spans.forEach(([, end], i) => i + 1 < spans.length && expect(end).toBeLessThanOrEqual(spans[i + 1][0]));
  });

  it('el público reconoce el nombre del piloto', () => {
    const names = read('nombres.json') as string[];
    expect(names.length).toBeGreaterThan(300);
    for (const n of names) expect(existsSync(`public/sonidos/nombres/${n}.mp3`), n).toBe(true);
    const known = new Set(names);
    expect(recordedName('Yeray', known)).toBe('yeray');
    expect(recordedName('José Luis', known)).toBe('jose-luis');
    expect(recordedName('  MARÍA Suárez ', known)).toBe('maria');
    expect(recordedName('Dani_91', known)).toBe('dani');
    expect(recordedName('PepeRally', known)).toBe('pepe');
    expect(recordedName('Xyzzy', known)).toBeNull();
    expect(recordedName('', known)).toBeNull();
  });

  const bank = read('motor.json').motor;
  /** Graba en cada toma una explosión por cilindro: un seno que da cuatro vueltas por ciclo. */
  const pure = ({ takes }: Takes) => {
    const data = new Float32Array(takes.at(-1)!.at(-1)! + 4410);
    for (const marks of takes) for (let i = 0; i + 1 < marks.length; i++) for (let n = marks[i]; n < marks[i + 1]; n++) data[n] = Math.sin((8 * Math.PI * (n - marks[i])) / (marks[i + 1] - marks[i]));
    return { data, takes };
  };
  const crossings = (x: Float32Array) => x.reduce((t, v, i) => t + (i > 0 && x[i - 1] < 0 && v >= 0 ? 1 : 0), 0);

  it('los acelerones grabados suben sin tirones y cubren el régimen de cada coche', () => {
    for (const [name, { takes }] of Object.entries(bank) as [string, Takes][]) {
      for (const marks of takes) {
        const rpm = cycleRpm(marks);
        expect(rpm.length, name).toBeGreaterThan(8);
        rpm.forEach((r, i) => i && expect(Math.abs(Math.log(r / rpm[i - 1])), `${name} ${i}`).toBeLessThan(0.08));
      }
    }
    for (const car of CARS) {
      const { escape } = voicesOf(bank, car.turbo);
      const all = escape.takes.flatMap((t) => cycleRpm(t));
      // Nunca se estira más de un 20 % arriba; es lo que separa un motor de un disco acelerado.
      expect((car.redline * engineSize(car)) / Math.max(...all), car.id).toBeLessThan(1.2);
    }
  });

  it('el motor da las explosiones del régimen pedido, sin huecos ni chasquidos', () => {
    for (const rpm of [1500, 3000, 4600, 6200, 7400]) {
      const clip = pure(bank.escape_turbo);
      const reader = new Reader(clip.data, clip.takes, 44100);
      const out = new Float32Array(44100);
      for (let i = 0; i < out.length; i++) out[i] = reader.next(rpm / (120 * 44100), rpm);
      expect(Math.abs(crossings(out) - rpm / 30), `${rpm}`).toBeLessThanOrEqual(2);
      // Un salto mal casado se ve como un escalón mayor que la propia pendiente del seno.
      const slope = (2 * Math.PI * rpm) / 30 / 44100;
      out.forEach((v, i) => i && expect(Math.abs(v - out[i - 1])).toBeLessThan(slope * 1.6));
      expect(Math.max(...out)).toBeGreaterThan(0.95);
    }
  });

  it('a régimen fijo no repite siempre el mismo trozo', () => {
    const clip = pure(bank.escape_turbo);
    const reader = new Reader(clip.data, clip.takes, 44100);
    const seen = new Set<number>();
    for (let i = 0; i < 44100 * 2; i++) {
      reader.next(6200 / (120 * 44100), 6200);
      const head = (reader as unknown as { head: { take: number; at: number } }).head;
      seen.add(head.take * 1000 + Math.floor(head.at));
    }
    expect(seen.size).toBeGreaterThan(20);
  });

  it('con gas suena a fondo, sin gas retiene y en el corte tartamudea', () => {
    const layers = Object.fromEntries(VOICES.map((v) => [v, pure(voicesOf(bank, true)[v])])) as ConstructorParameters<typeof Motor>[0];
    const run = (rpm: number, gas: number, blocks = 300) => {
      const m = new Motor(layers, 44100, { redline: 7000, size: 1 });
      return Array.from({ length: blocks }, () => {
        const a = new Float32Array(128);
        const b = new Float32Array(128);
        m.fill(a, b, rpm, gas);
        return [a, b].map((x) => Math.sqrt(x.reduce((t, v) => t + v * v, 0) / 128));
      }).slice(60);
    };
    const mean = (x: number[][], k: number) => x.reduce((t, v) => t + v[k], 0) / x.length;
    expect(mean(run(5000, 1), 0)).toBeGreaterThan(mean(run(5000, 0), 0) * 1.5);
    expect(mean(run(5000, 0), 1)).toBeLessThan(0.01);
    expect(mean(run(1100, 0), 0)).toBeGreaterThan(0.2);
    expect(Math.min(...run(7000, 1).map((v) => v[1]))).toBeLessThan(0.25);
    expect(Math.min(...run(6000, 1).map((v) => v[1]))).toBeGreaterThan(0.35);
  });

  it('el dron queda muy por debajo del motor', () => {
    const source = readFileSync('src/game/audio/audioEngine.ts', 'utf8');
    expect(Number(/const DRONE = ([\d.]+)/.exec(source)![1])).toBeLessThanOrEqual(0.015);
  });
});

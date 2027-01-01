import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STAGES } from '../src/data/stages';
import { audible, blend } from '../src/game/audio/audioEngine';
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
    const clips = Object.values(bank).flat().filter((c): c is { file: string } => typeof c === 'object');
    expect(clips.length).toBeGreaterThan(15);
    for (const c of clips) expect(existsSync(`public/sonidos/${c.file}.mp3`), c.file).toBe(true);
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

  it('la mezcla de regímenes no tiene saltos ni huecos', () => {
    const marks = [1560, 3660, 4350, 5040, 6240];
    let last = blend(marks, 800);
    for (let rpm = 800; rpm < 8500; rpm += 10) {
      const now = blend(marks, rpm);
      expect(now.reduce((t, g) => t + g * g, 0)).toBeCloseTo(1, 6);
      now.forEach((g, i) => expect(Math.abs(g - last[i])).toBeLessThan(0.05));
      last = now;
    }
  });
});

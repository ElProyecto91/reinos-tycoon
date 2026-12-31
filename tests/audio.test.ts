import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STAGES } from '../src/data/stages';
import { blend } from '../src/game/audio/audioEngine';
import { buildPaceNotes } from '../src/game/copiloto/pacenotes';
import { notePhrases, PHRASES } from '../src/game/copiloto/phrases';
import { Track } from '../src/game/stages/track';
import { readStage } from './stage-files';

const read = (file: string) => JSON.parse(readFileSync(`public/sonidos/${file}`, 'utf8'));

describe('sonido', () => {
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

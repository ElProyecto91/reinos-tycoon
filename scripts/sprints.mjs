// Elige y mide los tramos cortos de las ligas: `node scripts/sprints.mjs`. Escribe src/data/stages/sprints.json.
// Conduce el piloto automático cada tramo entero, busca los trozos con más curvas de la duración buscada
// y los vuelve a correr recortados, con salida parada, hasta que duran lo que deben.
import { readFileSync, writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const TARGET = 52;
const read = (id) => {
  const raw = (f) => readFileSync(`public/stages/${id}/${f}`);
  const buf = (f) => new Uint8Array(raw(f)).buffer;
  return [JSON.parse(raw('tramo.json').toString()), buf('relieve.bin'), buf('vegetacion.bin')];
};

async function measure(ids) {
  const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', configFile: false, optimizeDeps: { noDiscovery: true, include: [] } });
  const load = (p) => vite.ssrLoadModule(p);
  const [{ STAGES }, { getCar }, { Simulation }, { buildStageData, initPhysics }, { autopilot }, { parseStageFiles }, { cutFiles }] = await Promise.all(
    ['/src/data/stages/index.ts', '/src/data/cars/index.ts', '/src/game/engine/simulation.ts', '/src/game/engine/world.ts', '/src/game/engine/autopilot.ts', '/src/game/stages/files.ts', '/src/game/stages/cut.ts'].map(load));
  await initPhysics();
  const car = getCar('skoba-favia-r2');
  const drive = (data, each) => {
    const sim = new Simulation({ data, car, condition: 'seco', tyre: 'asfalto', automatic: true });
    for (let n = 0; sim.session.phase !== 'finished' && n < 120 * 3000; n++) {
      sim.step(autopilot(sim));
      each?.(sim);
    }
    const t = sim.session.result?.total ?? Infinity;
    sim.dispose();
    return t;
  };
  const out = [];
  for (const id of ids) {
    const def = STAGES.find((s) => s.id === id);
    const files = parseStageFiles(...read(id));
    const data = buildStageData(def, files);
    const { track } = data;
    const at = []; // segundos al pasar por cada 10 m
    drive(data, (sim) => {
      const k = Math.floor((sim.session.s - track.startS) / 10);
      while (at.length <= k) at.push(sim.session.driveTime);
    });
    const spots = [];
    for (let a = 15; a < at.length; a += 5) {
      let b = a;
      while (b < at.length && at[b] - at[a] < TARGET - 4) b++;
      if (b * 10 + 120 > def.lengthM) break;
      const inside = track.corners.filter((c) => c.s0 - track.startS > a * 10 && c.s1 - track.startS < b * 10);
      // Salida en recta o casi, y muchas curvas variadas.
      const calm = Math.abs(track.at(track.startS + a * 10).k) < 1 / 150;
      if (calm) spots.push({ from: a * 10, len: (b - a) * 10, score: inside.reduce((t, c) => t + Math.min(110, Math.abs(c.angle)), 0) });
    }
    spots.sort((x, y) => y.score - x.score);
    const want = Math.min(3, Math.max(1, Math.round(def.lengthM / 6500)));
    const chosen = [];
    for (const p of spots) {
      if (chosen.length >= want) break;
      if (chosen.some((c) => p.from < c.from + c.len + 400 && c.from < p.from + p.len + 400)) continue;
      chosen.push(p);
    }
    for (const p of chosen) {
      let len = p.len;
      let t = Infinity;
      for (let k = 0; k < 4; k++) {
        const cut = `${id}.${p.from}`;
        t = drive(buildStageData({ ...def, id: `${cut}#${len}`, lengthM: len }, cutFiles(files, p.from, len)));
        if (Math.abs(t - TARGET) < 3 || !Number.isFinite(t)) break;
        len = Math.min(def.lengthM - p.from - 60, Math.round((len * (0.3 + (0.7 * TARGET) / t)) / 10) * 10);
      }
      if (t > 47 && t < 58) out.push({ id: `${id}.${p.from}`, base: id, from: p.from, lengthM: len, refS: +t.toFixed(1) });
      else console.error('descartado', id, p.from, len, t);
    }
  }
  await vite.close();
  return out;
}

if (isMainThread) {
  const ids = JSON.parse(readFileSync('src/data/stages/tramos.json', 'utf8')).map((t) => [t.id, t.lengthM]).sort((a, b) => b[1] - a[1]);
  const groups = [[], [], [], []];
  ids.forEach(([id], i) => groups[i % 8 < 4 ? i % 4 : 3 - (i % 4)].push(id));
  const all = (await Promise.all(groups.map((g) => new Promise((ok, no) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: g });
    w.on('message', ok);
    w.on('error', no);
  })))).flat();
  const order = JSON.parse(readFileSync('src/data/stages/tramos.json', 'utf8')).map((t) => t.id);
  all.sort((a, b) => order.indexOf(a.base) - order.indexOf(b.base) || a.from - b.from);
  writeFileSync('src/data/stages/sprints.json', `[\n${all.map((p) => `  ${JSON.stringify(p)}`).join(',\n')}\n]\n`);
  // Mientras no esté aplicada en ningún servidor se puede regenerar; después, los cambios van en otra migración.
  writeFileSync('supabase/migrations/20261231000400_tramos_cortos.sql', `-- Tramos cortos de las ligas. Los genera scripts/sprints.mjs; tests/catalog.test.ts comprueba que coinciden con el juego.
insert into public.sprints (id, stage_id, length_m, splits, ref_ms) values\n${all.map((p) => `  ('${p.id}', '${p.base}', ${p.lengthM}, 3, ${Math.round(p.refS * 1000)})`).join(',\n')};\n`);
  console.log(all.length, 'tramos cortos', Math.min(...all.map((p) => p.refS)), '-', Math.max(...all.map((p) => p.refS)), 's');
} else {
  parentPort.postMessage(await measure(workerData));
}

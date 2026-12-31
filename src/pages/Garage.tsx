import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Choice, Panel, Screen } from '../components/ui';
import { CARS, carStats, DRIVES, getCar, type CarSpec } from '../data/cars';
import type { CarLook } from '../game/vehicles/carModel';
import { createShowroom, parkedCar } from '../game/vehicles/showroom';
import { crewLook, useSettings } from '../stores/settings';
import { loadProgress, REWARDS, unlocked, type Progress } from '../systems/progress/achievements';

const COLORS = ['#e9e9e4', '#111418', '#d6361f', '#f2821b', '#f2c21b', '#1f6b46', '#14437f', '#35a7d8', '#6a2c91', '#d9468f'];
const RIMS: [string, string][] = [['#d9dde2', 'Plata'], ['#1f2328', 'Negro'], ['#c9a227', 'Oro'], ['#e8e4da', 'Blanco'], ['#c0392b', 'Rojo']];

function Preview({ spec, look }: { spec: CarSpec; look: CarLook }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const holder = useRef<THREE.Group | null>(null);

  useEffect(() => {
    const room = createShowroom(ref.current!, 3.2);
    if (!room) return;
    const { scene, camera } = room;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(2.9, 64), new THREE.MeshStandardMaterial({ color: '#23272d', roughness: 0.42, metalness: 0.1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.9, 2.95, 96), new THREE.MeshBasicMaterial({ color: '#ff3b1f', toneMapped: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.005;
    const turn = new THREE.Group();
    turn.rotation.y = 0.9;
    scene.add(floor, ring, turn);
    holder.current = turn;
    room.onFrame = (dt) => { turn.rotation.y += dt * 0.45; };
    room.onResize = (aspect) => {
      // En pantallas estrechas se aleja para que el coche quepa entero.
      const d = Math.max(6.6, 9.4 / aspect);
      camera.position.set(0, 0.48 + d * 0.24, d);
      camera.lookAt(0, 0.6, 0);
    };
    return () => {
      floor.geometry.dispose();
      ring.geometry.dispose();
      room.dispose();
    };
  }, []);

  useEffect(() => {
    const turn = holder.current;
    if (!turn) return;
    const car = parkedCar(spec, look);
    turn.add(car.group);
    return () => {
      turn.remove(car.group);
      car.dispose();
    };
  }, [spec, look]);

  return <canvas ref={ref} className="h-60 w-full sm:h-80" aria-label={`Vista 3D de ${spec.name}`} />;
}

function Swatches({ label, value, onChange }: { label: string; value: string; onChange: (c: string) => void }) {
  return (
    <fieldset className="mb-3">
      <legend className="race-label mb-1 text-sm text-white/60">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {COLORS.map((c) => (
          <button key={c} type="button" aria-label={`${label} ${c}`} aria-pressed={c === value} onClick={() => onChange(c)} style={{ background: c }} className={`h-9 w-9 -skew-x-6 border-2 ${c === value ? 'border-ambar' : 'border-white/15'}`} />
        ))}
      </div>
    </fieldset>
  );
}

/** Lo que se gana jugando: los detalles ya conseguidos se ponen y quitan, y lo que falta dice cómo se consigue. */
function Rewards({ look, progress, update }: { look: CarLook; progress: Progress; update: (patch: Partial<CarLook>) => void }) {
  const on = look.extras ?? [];
  const locked = REWARDS.filter((r) => !unlocked(progress, r.id));
  return (
    <fieldset className="mb-3">
      <legend className="race-label mb-1 text-sm text-white/60">Detalles ganados</legend>
      <div className="flex flex-wrap gap-1.5">
        {REWARDS.filter((r) => r.kind === 'extra' && unlocked(progress, r.id)).map((r) => (
          <button key={r.id} type="button" aria-pressed={on.includes(r.id)} onClick={() => update({ extras: on.includes(r.id) ? on.filter((x) => x !== r.id) : [...on, r.id] })} className={`cut race-label px-4 py-2 text-base ${on.includes(r.id) ? 'bg-ambar text-black' : 'bg-white/8 hover:bg-white/15'}`}>{r.name}</button>
        ))}
      </div>
      {locked.length > 0 && (
        <ul className="mt-2 border-l-2 border-line pl-3 text-sm text-white/60">
          {locked.map((r) => <li key={r.id}><span className="race-label text-white/80">{r.name}</span> · {r.by.text}</li>)}
        </ul>
      )}
    </fieldset>
  );
}

export default function Garage() {
  const [progress] = useState(loadProgress);
  const s = useSettings();
  const spec = getCar(s.carId);
  const look = s.looks[spec.id];
  const { player, codriver, suit, helmet, looks } = s;
  // Repintar el coche cuesta: mientras se escribe un nombre, la vista va por detrás del teclado.
  const shown = useDeferredValue(useMemo(() => crewLook({ ...useSettings.getState(), player, codriver, suit, helmet, looks }, spec.id), [player, codriver, suit, helmet, looks, spec.id]));
  const update = (patch: Partial<CarLook>) => s.set({ looks: { ...s.looks, [spec.id]: { ...look, ...patch } } });
  const stats = carStats(spec);

  return (
    <Screen title="Garaje" kicker="Selección de vehículo">
      <Choice label="Coche" value={s.carId} options={CARS.map((c) => [c.id, c.name])} onChange={(carId) => s.set({ carId })} />
      <button type="button" aria-pressed={s.favorite === spec.id} onClick={() => s.set({ favorite: s.favorite === spec.id ? null : spec.id })} className={`cut race-label mb-4 px-4 py-2 text-base transition ${s.favorite === spec.id ? 'bg-ambar text-black' : 'bg-white/8 hover:bg-white/15'}`}>
        {s.favorite === spec.id ? '★ Es tu favorito: sale en la portada' : '☆ Marcar como favorito'}
      </button>
      <div className="grid gap-4 md:grid-cols-2">
        <Panel>
          <Preview spec={spec} look={shown} />
          <div className="race-label text-ambar">{spec.category} · {DRIVES[spec.drive]}</div>
          <h2 className="race-title text-3xl">{spec.name}</h2>
          <p className="mb-3 text-sm text-white/70">{spec.description}</p>
          <p className="race-label mb-3 text-sm">{Math.round(spec.power / 1000)} kW · {spec.mass} kg · {Math.round(spec.gears[spec.gears.length - 1] * 3.6)} km/h</p>
          {Object.entries(stats).map(([k, v]) => (
            <div key={k} className="race-label mb-1 flex items-center gap-3 text-sm">
              <span className="w-28">{k === 'aceleracion' ? 'aceleración' : k}</span>
              <div className="h-2 flex-1 -skew-x-12 bg-white/10"><div className="h-full bg-rojo" style={{ width: `${v}%` }} /></div>
            </div>
          ))}
        </Panel>
        <Panel>
          <Swatches label="Carrocería" value={look.body} onChange={(body) => update({ body })} />
          <Swatches label="Detalles" value={look.accent} onChange={(accent) => update({ accent })} />
          <Choice label="Llantas" value={look.rims} options={RIMS} onChange={(rims) => update({ rims })} />
          <Choice label="Decoración" value={look.livery} options={[['lisa', 'Lisa'], ['franjas', 'Franjas'], ['diagonal', 'Diagonal'], ['bicolor', 'Bicolor'], ['ajedrez', 'Ajedrez'], ['olas', 'Alisios'], ['volcan', 'Volcán'], ...REWARDS.filter((r) => r.kind === 'livery' && unlocked(progress, r.id)).map((r): [CarLook['livery'], string] => [r.id as CarLook['livery'], r.name])]} onChange={(livery) => update({ livery })} />
          <Rewards look={look} progress={progress} update={update} />
          <label className="race-label mb-1 block text-sm text-white/60" htmlFor="dorsal">Dorsal</label>
          <input id="dorsal" type="number" inputMode="numeric" min={1} max={99} value={look.number} onChange={(e) => update({ number: Math.min(99, Math.max(1, Math.round(Number(e.target.value)) || 1)) })} className="mb-3 w-24 border border-line bg-carbon px-3 py-2 text-lg" />
          <label className="race-label mb-1 block text-sm text-white/60" htmlFor="matricula">Matrícula</label>
          <input id="matricula" maxLength={10} value={look.plate ?? ''} placeholder={`GC ${1000 + look.number * 37} RC`} onChange={(e) => update({ plate: e.target.value.toUpperCase().replace(/[^A-ZÑ0-9 -]/g, '') })} className="race-label mb-3 w-44 border border-line bg-carbon px-3 py-2 text-lg not-italic" />
          <Choice label="Neumáticos" value={s.tyre} options={[['asfalto', 'Asfalto'], ['mixto', 'Mixto'], ['lluvia', 'Lluvia']]} onChange={(tyre) => s.set({ tyre })} />
          <h2 className="race-title mt-5 mb-3 border-t border-line pt-4 text-2xl">Tripulación</h2>
          <div className="mb-3 grid gap-3 sm:grid-cols-2">
            <label><span className="race-label mb-1 block text-sm text-white/60">Piloto</span><input maxLength={20} value={player} onChange={(e) => s.set({ player: e.target.value })} onBlur={() => { if (!player.trim()) s.set({ player: 'Piloto' }); }} className="w-full border border-line bg-carbon px-3 py-2 text-lg" /></label>
            <label><span className="race-label mb-1 block text-sm text-white/60">Copiloto</span><input maxLength={20} value={codriver} placeholder="Sin rotular" onChange={(e) => s.set({ codriver: e.target.value })} className="w-full border border-line bg-carbon px-3 py-2 text-lg" /></label>
          </div>
          <Swatches label="Mono" value={suit} onChange={(c) => s.set({ suit: c })} />
          <Swatches label="Casco" value={helmet} onChange={(c) => s.set({ helmet: c })} />
          <p className="text-xs text-white/50">Los coches están disponibles desde el principio. Algunas decoraciones y detalles se ganan jugando; no hay compras.</p>
        </Panel>
      </div>
    </Screen>
  );
}

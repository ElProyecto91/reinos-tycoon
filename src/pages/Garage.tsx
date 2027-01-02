import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { CarPicker } from '../components/CarPicker';
import { Choice, Panel, Screen } from '../components/ui';
import { carStats, DRIVES, getCar, type CarSpec } from '../data/cars';
import type { CarLook } from '../game/vehicles/carModel';
import { createShowroom, parkedCar } from '../game/vehicles/showroom';
import { crewLook, useSettings } from '../stores/settings';
import { loadProgress, REWARDS, unlocked, type Progress } from '../systems/progress/achievements';
import { tr, trOptions } from '../i18n';

const COLORS = ['#e9e9e4', '#111418', '#d6361f', '#f2821b', '#f2c21b', '#1f6b46', '#14437f', '#35a7d8', '#6a2c91', '#d9468f'];
const STAT_NAMES = { potencia: 'Potencia', aceleracion: 'Aceleración', punta: 'Punta', frenada: 'Frenada', agarre: 'Agarre' } as const;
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
    const canvas = ref.current!;
    let held = false;
    let from = 0;
    const down = (e: PointerEvent) => { held = true; from = e.clientX; canvas.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      if (!held) return;
      turn.rotation.y += (e.clientX - from) * 0.009;
      from = e.clientX;
    };
    const up = () => { held = false; };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    scene.add(floor, ring, turn);
    holder.current = turn;
    room.onFrame = (dt) => { if (!held) turn.rotation.y += dt * 0.35; };
    room.onResize = (aspect) => {
      // En pantallas estrechas se aleja para que el coche quepa entero.
      const d = Math.max(6.6, 9.4 / aspect);
      camera.position.set(0, 0.48 + d * 0.24, d);
      camera.lookAt(0, 0.6, 0);
    };
    return () => {
      for (const [type, f] of [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up]] as const) canvas.removeEventListener(type, f as EventListener);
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

  return <canvas ref={ref} data-testid="coche-garaje" className="h-[26vh] max-h-80 min-h-32 w-full touch-pan-y sm:h-[52vh]" aria-label={tr`Vista 3D de ${spec.name}. Arrastra para girarlo.`} />;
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
      <legend className="race-label mb-1 text-sm text-white/60">{tr`Detalles ganados`}</legend>
      <div className="flex flex-wrap gap-1.5">
        {REWARDS.filter((r) => r.kind === 'extra' && unlocked(progress, r.id)).map((r) => (
          <button key={r.id} type="button" aria-pressed={on.includes(r.id)} onClick={() => update({ extras: on.includes(r.id) ? on.filter((x) => x !== r.id) : [...on, r.id] })} className={`cut race-label px-4 py-2 text-base ${on.includes(r.id) ? 'bg-ambar text-black' : 'bg-white/8 hover:bg-white/15'}`}>{tr(r.name)}</button>
        ))}
      </div>
      {locked.length > 0 && (
        <ul className="mt-2 border-l-2 border-line pl-3 text-sm text-white/60">
          {locked.map((r) => <li key={r.id}><span className="race-label text-white/80">{tr(r.name)}</span> · {tr(r.by.text)}</li>)}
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
    <Screen title={tr`Garaje`} kicker={tr`Selección de vehículo`}>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {/* El coche se queda a la vista mientras se elige y se pinta: arriba en vertical, al lado en apaisado. */}
        <section className="sticky top-0 z-10 -mx-4 self-start border-b border-line bg-panel px-4 pt-2 pb-3 sm:mx-0 sm:border">
          <Preview spec={spec} look={shown} />
          <div className="flex items-end gap-3">
            <div className="min-w-0 flex-1">
              <div className="race-label truncate text-sm text-ambar">{tr(spec.category)} · {tr(DRIVES[spec.drive])}</div>
              <h2 className="race-title truncate text-2xl sm:text-3xl">{spec.name}</h2>
            </div>
            <button type="button" aria-pressed={s.favorite === spec.id} title={tr`El favorito sale en la portada`} onClick={() => s.set({ favorite: s.favorite === spec.id ? null : spec.id })} className={`cut race-label shrink-0 px-3 py-2 text-base transition ${s.favorite === spec.id ? 'bg-ambar text-black' : 'bg-white/8 hover:bg-white/15'}`}>
              {s.favorite === spec.id ? tr`★ Favorito` : tr`☆ Favorito`}
            </button>
          </div>
        </section>
        <div className="grid min-w-0 content-start gap-4">
        <CarPicker label={tr`Coche`} value={s.carId} onChange={(carId) => s.set({ carId })} wide="lado" />
        <Panel>
          <p className="mb-3 text-sm text-white/70">{tr(spec.description)}</p>
          <p className="race-label mb-3 text-sm">{Math.round(spec.power / 1000)} kW · {spec.mass} kg · {Math.round(spec.gears[spec.gears.length - 1] * 3.6)} km/h</p>
          {Object.entries(stats).map(([k, v]) => (
            <div key={k} className="race-label mb-1 flex items-center gap-3 text-sm">
              <span className="w-28">{tr(STAT_NAMES[k as keyof typeof stats])}</span>
              <div className="h-2 flex-1 -skew-x-12 bg-white/10"><div className="h-full bg-rojo" style={{ width: `${v}%` }} /></div>
            </div>
          ))}
        </Panel>
        <Panel>
          <Swatches label={tr`Carrocería`} value={look.body} onChange={(body) => update({ body })} />
          <Swatches label={tr`Detalles`} value={look.accent} onChange={(accent) => update({ accent })} />
          <Choice label={tr`Llantas`} value={look.rims} options={trOptions(RIMS)} onChange={(rims) => update({ rims })} />
          <Choice label={tr`Decoración`} value={look.livery} options={[['lisa', tr`Lisa`], ['franjas', tr`Franjas`], ['diagonal', tr`Diagonal`], ['bicolor', tr`Bicolor`], ['ajedrez', tr`Ajedrez`], ['olas', tr`Alisios`], ['volcan', tr`Volcán`], ...REWARDS.filter((r) => r.kind === 'livery' && unlocked(progress, r.id)).map((r): [CarLook['livery'], string] => [r.id as CarLook['livery'], r.name])]} onChange={(livery) => update({ livery })} />
          <Rewards look={look} progress={progress} update={update} />
          <label className="race-label mb-1 block text-sm text-white/60" htmlFor="dorsal">{tr`Dorsal`}</label>
          <input id="dorsal" type="number" inputMode="numeric" min={1} max={99} value={look.number} onChange={(e) => update({ number: Math.min(99, Math.max(1, Math.round(Number(e.target.value)) || 1)) })} className="mb-3 w-24 border border-line bg-carbon px-3 py-2 text-lg" />
          <label className="race-label mb-1 block text-sm text-white/60" htmlFor="matricula">{tr`Matrícula`}</label>
          <input id="matricula" maxLength={10} value={look.plate ?? ''} placeholder={`GC ${1000 + look.number * 37} RC`} onChange={(e) => update({ plate: e.target.value.toUpperCase().replace(/[^A-ZÑ0-9 -]/g, '') })} className="race-label mb-3 w-44 border border-line bg-carbon px-3 py-2 text-lg not-italic" />
          <Choice label={tr`Neumáticos`} value={s.tyre} options={[['asfalto', tr`Asfalto`], ['mixto', tr`Mixto`], ['lluvia', tr`Lluvia`]]} onChange={(tyre) => s.set({ tyre })} />
          <h2 className="race-title mt-5 mb-3 border-t border-line pt-4 text-2xl">{tr`Tripulación`}</h2>
          <div className="mb-3 grid gap-3 sm:grid-cols-2">
            <label><span className="race-label mb-1 block text-sm text-white/60">{tr`Piloto`}</span><input maxLength={20} value={player} onChange={(e) => s.set({ player: e.target.value })} onBlur={() => { if (!player.trim()) s.set({ player: tr`Piloto` }); }} className="w-full border border-line bg-carbon px-3 py-2 text-lg" /></label>
            <label><span className="race-label mb-1 block text-sm text-white/60">{tr`Copiloto`}</span><input maxLength={20} value={codriver} placeholder={tr`Sin rotular`} onChange={(e) => s.set({ codriver: e.target.value })} className="w-full border border-line bg-carbon px-3 py-2 text-lg" /></label>
          </div>
          <Swatches label={tr`Mono`} value={suit} onChange={(c) => s.set({ suit: c })} />
          <Swatches label={tr`Casco`} value={helmet} onChange={(c) => s.set({ helmet: c })} />
          <p className="text-xs text-white/50">{tr`Los coches están disponibles desde el principio. Algunas decoraciones y detalles se ganan jugando; no hay compras.`}</p>
        </Panel>
        </div>
      </div>
    </Screen>
  );
}

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { wearColor } from '../../components/CarWear';
import type { CarSpec } from '../../data/cars';
import { showWear, type CarLook, type CarMesh } from '../../game/vehicles/carModel';
import { PART_NAMES, PARTS, wearStage, type Part, type Wear } from '../../game/vehicles/damage';
import { puddles, RepairBay } from '../../game/vehicles/repair';
import { createShowroom, parkedCar } from '../../game/vehicles/showroom';
import { workshopSet } from '../../game/vehicles/workshopSet';
import { tr, trOptions } from '../../i18n';

export type View = 'giro' | 'frente' | 'trasera' | 'lateral' | 'interior';
export const VIEWS: [View, string][] = [['giro', 'Exterior'], ['frente', 'Delante'], ['trasera', 'Detrás'], ['lateral', 'Lateral'], ['interior', 'Interior']];
const ANGLE: Record<View, number> = { giro: 0.75, frente: 0.12, trasera: Math.PI - 0.12, lateral: Math.PI / 2, interior: 0 };

/** Dónde se señala cada pieza: metros desde el centro del coche, a la altura del suelo. */
const SPOT: Record<Part, [number, number, number]> = {
  motor: [0.15, 0.95, 1.25], radiador: [0, 0.45, 1.95], direccion: [0.55, 0.62, 1.55], suspension_del: [0.85, 0.72, 1.25], frenos_del: [0.95, 0.32, 1.25],
  suspension_tra: [0.85, 0.75, -1.25], frenos_tra: [0.95, 0.32, -1.25], neumaticos: [-0.95, 0.32, 1.25], transmision: [0, 0.4, -1.9], carroceria: [-0.8, 0.95, -0.2],
};

/** Coche en 3D que se gira con el dedo, con sus daños señalados. En el taller, dos mecánicos trabajan en él. */
export function CarStage({ spec, look, wear, working = null, onPart }: { spec: CarSpec; look: CarLook; wear: Wear; working?: Part[] | null; onPart?: (p: Part) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const marks = useRef<Partial<Record<Part, HTMLButtonElement | null>>>({});
  const [view, setView] = useState<View>('giro');
  const [ready, setReady] = useState(false);
  const stage = useRef<{ turn: THREE.Group; car: CarMesh | null; bay: RepairBay | null; view: View; angle: number } | null>(null);
  const busy = !!working;
  // Las últimas piezas en obra y cuánto está desmontado: al acabar la reparación, el coche vuelve a montarse y baja.
  const job = useRef<{ parts: Part[]; wear: Wear; up: number }>({ parts: [], wear, up: 0 });
  const jobKey = working?.join() ?? '';

  useEffect(() => {
    const el = canvas.current!;
    const room = createShowroom(el, 5.2, { shadowMap: 2048, sun: new THREE.Vector3(0.35, 1, 0.55) });
    if (!room) return;
    const { scene, camera } = room;
    const set = workshopSet(busy);
    const turn = new THREE.Group();
    // En obra, de cara al lado donde trabajan.
    const first = busy ? -0.85 : ANGLE.giro;
    turn.rotation.y = job.current.up > 0 && !busy ? -0.85 : first;
    // Quien trabaja en el coche gira con él: siempre está junto a su pieza.
    scene.add(set.group, turn);
    turn.add(set.crew);
    const state = { turn, car: null as CarMesh | null, bay: null as RepairBay | null, view: 'giro' as View, angle: first };
    stage.current = state;
    let dragging = false;
    let from = 0;
    let aspect = 2;
    let blend = 0;
    const eye = new THREE.Vector3();
    const target = new THREE.Vector3();
    const p = new THREE.Vector3();
    room.onResize = (a) => { aspect = a; };
    room.onFrame = (dt) => {
      set.tick(dt);
      if (state.bay) {
        const j = job.current;
        const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
        j.up = still ? Number(busy) : Math.min(1, Math.max(0, j.up + (busy ? dt / 4.5 : -dt / 3)));
        state.bay.update(dt, j.up, busy && j.up > 0.95 && !still);
      }
      if (state.view === 'giro' && !dragging && !busy) state.angle += dt * 0.16;
      const inside = state.view === 'interior' && state.car;
      const goal = inside ? 0 : state.angle;
      turn.rotation.y += (goal - turn.rotation.y) * (dragging ? 1 : Math.min(1, dt * 5));
      state.car?.crew?.hideDriver(!!inside);
      const d = Math.max(6.4, 9.2 / aspect);
      if (inside) {
        eye.copy(state.car!.mounts.eye).applyMatrix4(state.car!.group.matrixWorld);
        target.set(eye.x * 0.55 + Math.sin(state.angle) * 2, eye.y - 0.42, eye.z + 2);
        camera.fov = aspect < 1 ? 88 : 68;
      } else {
        eye.set(0, 0.62 + d * 0.17, d);
        target.set(0, 0.66, 0);
        camera.fov = 30;
      }
      camera.near = inside ? 0.04 : 0.1;
      blend = inside ? 1 : 0;
      camera.position.copy(eye);
      camera.lookAt(target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      for (const part of PARTS) {
        const b = marks.current[part];
        if (!b) continue;
        p.set(...SPOT[part]);
        // Lo que queda al otro lado del coche se atenúa.
        const away = Math.cos(turn.rotation.y) * p.z - Math.sin(turn.rotation.y) * p.x;
        turn.localToWorld(p).project(camera);
        b.style.transform = `translate(-50%, -50%) translate(${((p.x + 1) / 2) * el.clientWidth}px, ${((1 - p.y) / 2) * el.clientHeight}px)`;
        b.style.opacity = blend ? '0' : away < -0.5 ? '0.45' : '1';
        b.style.pointerEvents = blend ? 'none' : 'auto';
      }
    };
    const down = (e: PointerEvent) => { dragging = true; from = e.clientX; el.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      state.angle += (e.clientX - from) * 0.009;
      from = e.clientX;
    };
    const up = () => { dragging = false; };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      stage.current = null;
      set.dispose();
      room.dispose();
    };
  }, [busy]);

  useEffect(() => {
    const state = stage.current;
    if (!state) return;
    let car: CarMesh | null = null;
    let bay: RepairBay | null = null;
    const spills = puddles(wear);
    let gone = false;
    void document.fonts.load('italic 800 80px "Barlow Condensed"').catch(() => undefined).then(() => {
      if (gone) return;
      car = parkedCar(spec, look);
      showWear(car, wear);
      car.setDirt(0.1 + 0.5 * wear.carroceria, new THREE.Color('#7a5a42'));
      state.car = car;
      state.turn.add(car.group, spills);
      if (busy) Object.assign(job.current, { parts: jobKey.split(',') as Part[], wear });
      if (busy || job.current.up > 0) {
        bay = state.bay = new RepairBay(car, job.current.parts, job.current.wear, spec.track);
        bay.update(0, job.current.up, false);
        state.turn.add(bay.group);
      }
      setReady(true);
    });
    return () => {
      gone = true;
      spills.dispose();
      if (car) {
        if (bay) {
          state.turn.remove(bay.group);
          bay.dispose();
          if (state.bay === bay) state.bay = null;
        }
        state.turn.remove(car.group, spills);
        if (state.car === car) state.car = null;
        car.dispose();
      }
    };
  }, [spec, look, wear, busy, jobKey]);

  const show = (v: View) => {
    setView(v);
    if (!stage.current) return;
    stage.current.view = v;
    // Por el camino más corto desde donde esté.
    const now = stage.current.angle;
    if (v !== 'giro') stage.current.angle = ANGLE[v] + Math.round((now - ANGLE[v]) / (Math.PI * 2)) * Math.PI * 2;
  };

  return (
    <div>
      <div className="relative overflow-hidden bg-[#0c0e11]">
        <canvas ref={canvas} data-testid="coche-liga" data-vista={view} className={`h-72 w-full touch-pan-y transition-opacity duration-500 sm:h-[26rem] ${ready ? 'opacity-100' : 'opacity-0'}`} aria-label={tr`Vista 3D de ${spec.name}. Arrastra para girarlo.`} />
        {PARTS.map((p) => (wearStage(wear[p]) > 0 || working?.includes(p)) && (
          <button key={p} ref={(b) => { marks.current[p] = b; }} type="button" onClick={() => onPart?.(p)} title={tr(PART_NAMES[p])} aria-label={tr`${tr(PART_NAMES[p])}: ${Math.round(wear[p] * 100)} % de daño`}
            className={`race-label tabnum absolute top-0 left-0 flex h-8 min-w-8 items-center justify-center rounded-full border-2 bg-black/75 px-1 text-xs not-italic ${working?.includes(p) ? 'animate-pulse' : ''}`} style={{ borderColor: wearColor(wear[p]), color: wearColor(wear[p]) }}>
            {Math.round(wear[p] * 100)}
          </button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={tr`Vista`}>
        {trOptions(VIEWS).map(([v, text]) => <button key={v} type="button" aria-pressed={v === view} onClick={() => show(v)} className={`cut race-label px-3 py-1.5 text-sm ${v === view ? 'bg-ambar text-black' : 'bg-white/8 hover:bg-white/15'}`}>{text}</button>)}
      </div>
    </div>
  );
}

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { Choice, Panel, Screen } from '../components/ui';
import { CARS, carStats, getCar, type CarSpec } from '../data/cars';
import { createCarMesh, type CarLook } from '../game/vehicles/carModel';
import { applyLook } from '../game/world/look';
import { atmosphere, environmentMap } from '../game/world/sky';
import { WHEEL_OUT, WHEEL_RADIUS } from '../game/vehicles/vehicleSim';
import { useSettings } from '../stores/settings';

const COLORS = ['#e9e9e4', '#111418', '#d6361f', '#f2821b', '#f2c21b', '#1f6b46', '#14437f', '#35a7d8', '#6a2c91', '#d9468f'];
const RIMS: [string, string][] = [['#d9dde2', 'Plata'], ['#1f2328', 'Negro'], ['#c9a227', 'Oro'], ['#e8e4da', 'Blanco'], ['#c0392b', 'Rojo']];

function Preview({ spec, look }: { spec: CarSpec; look: CarLook }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const holder = useRef<THREE.Group | null>(null);

  useEffect(() => {
    const canvas = ref.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    applyLook();
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 2, 0.1, 50);
    const atm = atmosphere('seco');
    renderer.toneMappingExposure = atm.exposure * 1.05;
    const key = new THREE.DirectionalLight(atm.sunColor, atm.sunIntensity * 0.85);
    key.position.set(4, 6, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.radius = 5;
    Object.assign(key.shadow.camera, { left: -3.2, right: 3.2, top: 3.2, bottom: -3.2 });
    scene.add(key);
    // Refleja el mismo cielo fotografiado que se ve en carrera.
    let env: THREE.Texture | null = null;
    let gone = false;
    new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}materiales/cielo_seco.webp`, (image) => {
      image.colorSpace = THREE.SRGBColorSpace;
      image.wrapS = THREE.RepeatWrapping;
      if (!gone) {
        env = environmentMap(renderer, atm, 'seco', image);
        scene.environment = env;
        scene.environmentIntensity = atm.skyIntensity * 1.15;
      }
      image.dispose();
    });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(2.9, 64), new THREE.MeshStandardMaterial({ color: '#23272d', roughness: 0.42, metalness: 0.1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.48;
    floor.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.9, 2.95, 96), new THREE.MeshBasicMaterial({ color: '#ff3b1f', toneMapped: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.475;
    scene.add(floor, ring);
    const turn = new THREE.Group();
    turn.rotation.y = 0.9;
    scene.add(turn);
    holder.current = turn;

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      turn.rotation.y += Math.min(0.05, (now - last) / 1000) * 0.45;
      last = now;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.floor(w * renderer.getPixelRatio())) {
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // En pantallas estrechas se aleja para que el coche quepa entero.
        const d = Math.max(6.6, 9.4 / camera.aspect);
        camera.position.set(0, d * 0.24, d);
        camera.lookAt(0, 0.12, 0);
        camera.updateProjectionMatrix();
      }
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      gone = true;
      env?.dispose();
      floor.geometry.dispose();
      ring.geometry.dispose();
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    const turn = holder.current;
    if (!turn) return;
    const car = createCarMesh(spec, look);
    const y = -0.48 + spec.cogHeight;
    car.group.position.y = y;
    car.wheels.forEach((w, i) => {
      w.position.set((i % 2 ? -1 : 1) * (spec.track / 2) * WHEEL_OUT, WHEEL_RADIUS - spec.cogHeight, (i < 2 ? 1 - spec.weightFront : -spec.weightFront) * spec.wheelbase);
    });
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

export default function Garage() {
  const s = useSettings();
  const spec = getCar(s.carId);
  const look = s.looks[spec.id];
  const update = (patch: Partial<CarLook>) => s.set({ looks: { ...s.looks, [spec.id]: { ...look, ...patch } } });
  const stats = carStats(spec);

  return (
    <Screen title="Garaje" kicker="Selección de vehículo">
      <Choice label="Coche" value={s.carId} options={CARS.map((c) => [c.id, c.name])} onChange={(carId) => s.set({ carId })} />
      <div className="grid gap-4 md:grid-cols-2">
        <Panel>
          <Preview spec={spec} look={look} />
          <div className="race-label text-ambar">{spec.category} · {spec.drive === 'awd' ? 'Tracción total' : spec.drive === 'fwd' ? 'Delantera' : 'Trasera'}</div>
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
          <Choice label="Decoración" value={look.livery} options={[['lisa', 'Lisa'], ['franjas', 'Franjas'], ['diagonal', 'Diagonal'], ['bicolor', 'Bicolor']]} onChange={(livery) => update({ livery })} />
          <label className="race-label mb-1 block text-sm text-white/60" htmlFor="dorsal">Dorsal</label>
          <input id="dorsal" type="number" inputMode="numeric" min={1} max={99} value={look.number} onChange={(e) => update({ number: Math.min(99, Math.max(1, Math.round(Number(e.target.value)) || 1)) })} className="mb-3 w-24 border border-line bg-carbon px-3 py-2 text-lg" />
          <Choice label="Neumáticos" value={s.tyre} options={[['asfalto', 'Asfalto'], ['mixto', 'Mixto'], ['lluvia', 'Lluvia']]} onChange={(tyre) => s.set({ tyre })} />
          <p className="text-xs text-white/50">Todo está disponible desde el principio. No hay compras.</p>
        </Panel>
      </div>
    </Screen>
  );
}

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { go } from '../../app/router';
import { Button, Screen } from '../../components/ui';
import { getCar } from '../../data/cars';
import { createShowroom, parkedCar } from '../../game/vehicles/showroom';
import type { CarMesh } from '../../game/vehicles/carModel';
import { flagTexture } from '../../game/world/ads';
import { DEFAULT_LOOKS } from '../../stores/settings';
import * as api from '../../systems/online/api';
import { safeLook } from '../../systems/online/ghosts';
import { useOnline } from '../../systems/online/session';
import { Loading, Problem, useLoad } from './kit';
import { ordinal, tr } from '../../i18n';

interface Place { pos: number; name: string; points: number; car: string; look: ReturnType<typeof safeLook> }

async function load(id: string) {
  const data = await api.championship(id);
  const places = await Promise.all(data.standings.slice(0, 3).map(async (s): Promise<Place> => {
    const car = data.entries.find((e) => e.user_id === s.user_id)?.car_id ?? Object.keys(DEFAULT_LOOKS)[0];
    // El coche sale con los colores con los que corrió, si alguna de sus repeticiones los guarda.
    const [ghost] = await api.ghostIds(data.attempts.filter((a) => a.user_id === s.user_id).map((a) => a.id)).catch(() => []);
    const look = ghost ? (await api.ghost(ghost).catch(() => null))?.look : null;
    return { pos: s.pos, name: s.display_name, points: s.points, car, look: safeLook(look, car) };
  }));
  return { name: data.champ.name, places };
}

const SPOTS: Record<number, { x: number; h: number }> = { 1: { x: 0, h: 0.95 }, 2: { x: -3.15, h: 0.55 }, 3: { x: 3.15, h: 0.28 } };

function numberTexture(n: number) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = ['#ffb400', '#c9ced4', '#b8703a'][n - 1];
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#101418';
  g.font = 'italic 800 110px "Barlow Condensed", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n), 60, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Los tres primeros con sus coches sobre el cajón, banderas y confeti. */
function Stage({ places }: { places: Place[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const room = createShowroom(ref.current!, 6.5, { shadowMap: 2048 });
    if (!room) return;
    const { scene, camera } = room;
    const trash: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => (trash.push(x), x);
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(keep(g), keep(m));
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
      return mesh;
    };
    add(new THREE.CircleGeometry(11, 80), new THREE.MeshStandardMaterial({ color: '#23272d', roughness: 0.35, metalness: 0.1 }), 0, 0, 0).rotation.x = -Math.PI / 2;
    const cars: { mesh: CarMesh; y: number; at: number }[] = [];
    for (const p of places) {
      const { x, h } = SPOTS[p.pos] ?? SPOTS[3];
      add(new THREE.BoxGeometry(3, h, 5.2), new THREE.MeshStandardMaterial({ color: '#e9ebee', roughness: 0.5 }), x, h / 2, 0);
      add(new THREE.BoxGeometry(3.02, 0.06, 5.22), new THREE.MeshStandardMaterial({ color: '#ff3b1f', roughness: 0.5 }), x, h - 0.05, 0);
      const size = Math.min(0.75, h * 0.72);
      add(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ map: keep(numberTexture(p.pos)), roughness: 0.6 }), x, h * 0.46, 2.63);
      const spec = getCar(p.car);
      const mesh = parkedCar(spec, p.look, 0.7);
      mesh.group.rotation.y = 0.5 * -Math.sign(x || 0.6);
      mesh.group.position.x = x;
      scene.add(mesh.group);
      // Del tercero al primero, van cayendo sobre el cajón.
      cars.push({ mesh, y: h + spec.cogHeight, at: (3 - p.pos) * 0.7 });
    }
    const flag = keep(flagTexture());
    const cloths = [-5.6, -2.1, 2.1, 5.6].map((x) => {
      add(new THREE.CylinderGeometry(0.035, 0.045, 4.6, 10), new THREE.MeshStandardMaterial({ color: '#d5d9dd', roughness: 0.35, metalness: 0.7 }), x, 2.3, -3.4);
      const cloth = add(new THREE.PlaneGeometry(1.7, 1.1, 24, 6), new THREE.MeshStandardMaterial({ map: flag, roughness: 0.8, side: THREE.DoubleSide }), x + 0.87, 3.95, -3.4);
      return { cloth, rest: (cloth.geometry.getAttribute('position') as THREE.BufferAttribute).clone() };
    });
    const COUNT = 420;
    const paper = new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(0.09, 0.055)), keep(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6 })), COUNT);
    paper.frustumCulled = false;
    const bits = Array.from({ length: COUNT }, (_, i) => {
      paper.setColorAt(i, new THREE.Color(['#ffffff', '#0768a9', '#fcd116', '#ff3b1f'][i % 4]));
      return { x: (Math.random() - 0.5) * 13, y: 5 + Math.random() * 9, z: (Math.random() - 0.5) * 7, fall: 0.8 + Math.random() * 0.8, turn: Math.random() * 6 };
    });
    scene.add(paper);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let t = still ? 60 : 0;
    const dummy = new THREE.Object3D();
    let far = 12;
    room.onResize = (aspect) => { far = Math.max(10.5, 16 / aspect); };
    room.onFrame = (dt) => {
      t += dt;
      for (const c of cars) {
        const k = Math.max(0, t - c.at - 0.4);
        // Caída y un par de rebotes de suspensión.
        c.mesh.group.visible = t > c.at + 0.05;
        c.mesh.group.position.y = c.y + (k <= 0 ? ((c.at + 0.4 - t) / 0.35) ** 2 * 1.6 : Math.abs(Math.sin(k * 9)) * 0.12 * Math.exp(-k * 4));
      }
      cloths.forEach(({ cloth, rest }, n) => {
        const p = cloth.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < p.count; i++) {
          const u = (rest.getX(i) + 0.85) / 1.7;
          p.setZ(i, Math.sin(u * 7 - (still ? 0 : t) * 5 + n) * 0.13 * u);
        }
        p.needsUpdate = true;
        cloth.geometry.computeVertexNormals();
      });
      bits.forEach((b, i) => {
        const y = b.y + 2 - Math.max(0, t - 1.6) * b.fall;
        dummy.position.set(b.x + Math.sin(t * 1.4 + b.turn) * 0.35, Math.max(0.012, y), b.z);
        dummy.rotation.set(y > 0.02 ? t * 3 + b.turn : Math.PI / 2, y > 0.02 ? t * 2 : 0, b.turn);
        dummy.updateMatrix();
        paper.setMatrixAt(i, dummy.matrix);
      });
      paper.instanceMatrix.needsUpdate = true;
      const a = still ? 0 : Math.sin(t * 0.22) * 0.3;
      const d = far + (still ? 0 : 5 * Math.exp(-t * 1.1));
      camera.position.set(Math.sin(a) * d, 2.6 + d * 0.06, Math.cos(a) * d);
      camera.lookAt(0, 1.35, 0);
    };
    return () => {
      cars.forEach((c) => c.mesh.dispose());
      trash.forEach((x) => x.dispose());
      room.dispose();
    };
  }, [places]);
  return <canvas ref={ref} className="h-[52vh] min-h-64 w-full" aria-label={tr`Podio en 3D`} />;
}

export default function Podium({ id }: { id: string }) {
  const { userId } = useOnline();
  const { data, error, reload } = useLoad(() => load(id), `${id}:${userId}`);
  return (
    <Screen title={data?.name ?? tr`Podio`} kicker={tr`Podio`} back={`campeonato/${id}`}>
      <Problem text={error} retry={reload} />
      {!data && !error && <Loading />}
      {data && !data.places.length && <p className="py-8 text-center text-white/60">{tr`No terminó nadie.`}</p>}
      {data && data.places.length > 0 && (
        <>
          <Stage places={data.places} />
          <ol className="mt-3 grid gap-2 sm:grid-cols-3">
            {data.places.map((p) => (
              <li key={p.pos} className={`border-t-4 bg-panel/90 p-3 ${['border-ambar', 'border-white/60', 'border-[#b8703a]'][p.pos - 1]}`}>
                <span className="race-title text-4xl">{ordinal(p.pos)}</span>
                <div className="race-title truncate text-2xl">{p.name}</div>
                <div className="race-label text-sm text-white/60">{tr`${getCar(p.car).name} · ${p.points} puntos`}</div>
              </li>
            ))}
          </ol>
          <Button className="mt-4" tone="ghost" onClick={() => go(`campeonato/${id}`)}>{tr`Ver clasificación completa`}</Button>
        </>
      )}
    </Screen>
  );
}

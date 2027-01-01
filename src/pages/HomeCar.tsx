import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { getCar } from '../data/cars';
import { createShowroom, parkedCar } from '../game/vehicles/showroom';
import type { CarLook } from '../game/vehicles/carModel';
import { tr } from '../i18n';

/**
 * El coche del jugador sobre la carretera de la portada. La cámara es la misma con la que se fotografió el fondo
 * (`tools/visor`, función `escena`), así que coche, asfalto y sol encajan en cualquier tamaño de pantalla.
 */
const PLATE = { aspect: 16 / 9, fov: 32, height: 1.05, pitch: -0.4, sun: [0.95, 0.281, -0.134] as const };

export default function HomeCar({ carId, look }: { carId: string; look: CarLook }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const stage = useRef<{ turn: THREE.Group } | null>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const room = createShowroom(canvas, 3.4, { hour: 'tarde', sun: new THREE.Vector3(...PLATE.sun), shadowMap: 2048 });
    if (!room) return;
    const { scene, camera } = room;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.62, color: '#0a0608' }));
    floor.receiveShadow = true;
    const turn = new THREE.Group();
    scene.add(floor, turn);
    let spin = 0;
    let drag = 0;
    let time = 0;
    room.onFrame = (dt) => {
      time += dt;
      // Vuelve despacio a su sitio cuando se suelta.
      if (!dragging) drag *= Math.exp(-dt * 0.9);
      spin = -0.62 + Math.sin(time * 0.22) * 0.16 + drag;
      turn.rotation.y = spin;
    };
    room.onResize = (aspect) => {
      // El fondo se recorta como `background-size: cover`; la cámara abarca justo lo que queda a la vista.
      const seen = Math.min(1, PLATE.aspect / aspect);
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(PLATE.fov / 2)) * seen));
      camera.position.set(0, PLATE.height, 0);
      camera.rotation.set(THREE.MathUtils.degToRad(PLATE.pitch), 0, 0);
      const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect;
      const tall = aspect < 1;
      const far = tall ? Math.max(9.5, 2.5 / half) : 8.2;
      // Apaisado, a la derecha del menú; en vertical, centrado entre el título y los botones.
      turn.position.set(tall ? 0 : half * far * 0.42, 0, -far);
      floor.position.copy(turn.position).setY(0.002);
      room.aim(turn.position);
    };
    let dragging = false;
    let from = 0;
    const down = (e: PointerEvent) => {
      dragging = true;
      from = e.clientX;
      canvas.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      drag += (e.clientX - from) * 0.008;
      from = e.clientX;
    };
    const up = () => { dragging = false; };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    stage.current = { turn };
    return () => {
      stage.current = null;
      floor.geometry.dispose();
      floor.material.dispose();
      room.dispose();
    };
  }, []);

  useEffect(() => {
    const holder = stage.current?.turn;
    if (!holder) return;
    let car: ReturnType<typeof parkedCar> | null = null;
    let gone = false;
    // Los rótulos del coche usan la letra de carreras: sin ella saldrían con otra.
    void document.fonts.load('italic 800 80px "Barlow Condensed"').catch(() => undefined).then(() => {
      if (gone) return;
      car = parkedCar(getCar(carId), look);
      car.setDirt(0.22, new THREE.Color('#7a5a42'));
      car.crew?.pose(0, 0.15, 0, 0.1);
      holder.add(car.group);
      setReady(true);
    });
    return () => {
      gone = true;
      if (car) {
        holder.remove(car.group);
        car.dispose();
      }
    };
  }, [carId, look]);

  return <canvas ref={ref} aria-label={tr`Vista 3D de ${getCar(carId).name}`} data-testid="coche-portada" data-coche={carId} className={`absolute inset-0 h-full w-full touch-pan-y transition-opacity duration-700 ${ready ? 'opacity-100' : 'opacity-0'}`} />;
}

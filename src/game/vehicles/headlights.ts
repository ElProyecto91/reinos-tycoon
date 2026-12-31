import * as THREE from 'three';
import type { Quality } from '../engine/quality';

/** Reparto de luz de unos faros de rally: dos focos de largo alcance, abanico ancho y menos luz a pie de coche. */
function beamPattern() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 256, 256);
  g.globalCompositeOperation = 'lighter';
  const spot = (x: number, y: number, rx: number, ry: number, light: number) => {
    g.save();
    g.translate(x, y);
    g.scale(rx, ry);
    const r = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    r.addColorStop(0, `rgba(255,248,232,${light})`);
    r.addColorStop(0.35, `rgba(255,244,222,${light * 0.5})`);
    r.addColorStop(1, 'rgba(255,240,214,0)');
    g.fillStyle = r;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };
  spot(108, 118, 46, 30, 0.75);
  spot(148, 118, 46, 30, 0.75);
  spot(128, 142, 128, 66, 0.42);
  spot(128, 170, 110, 70, 0.08);
  return new THREE.CanvasTexture(c); // es luz, no color: sin conversión sRGB
}

/** Faros del coche: una sola luz con el dibujo de los dos haces, para no pagar dos veces las sombras. */
export class Headlights {
  readonly light: THREE.SpotLight;
  private readonly pattern: THREE.Texture | null = null;

  constructor(quality: Quality, front: number) {
    // Algo más alta que los faros reales, como una parrilla de focos: alumbra la carretera sin quemar el primer plano.
    const l = new THREE.SpotLight('#fff1dc', quality.shadows ? 640 : 260, 210, 0.62, quality.shadows ? 0.35 : 1, 1.05);
    l.position.set(0, 0.75, front);
    l.target.position.set(0, -0.35, front + 20);
    if (quality.shadows) {
      l.map = this.pattern = beamPattern();
      l.castShadow = true;
      l.shadow.mapSize.setScalar(quality.shadowSize);
      l.shadow.camera.near = 0.5;
      l.shadow.camera.far = 130;
      l.shadow.bias = -0.0006;
      l.shadow.normalBias = 0.06;
    }
    this.light = l;
  }

  attach(car: THREE.Object3D) {
    car.add(this.light, this.light.target);
  }

  dispose() {
    this.pattern?.dispose();
    this.light.dispose();
  }
}

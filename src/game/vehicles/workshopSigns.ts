import * as THREE from 'three';

/** Nombre del taller, el mismo en la interfaz y en los rótulos de la nave. */
export const WORKSHOP_NAME = 'Taller de Maxi';

/** Rótulo dibujado en un lienzo. Se repinta cuando llega la tipografía, por si la nave se abre antes. */
function signboard(width: number, size: [number, number], light: string, paint: (c: CanvasRenderingContext2D, text: (s: string, x: number, y: number, px: number, color: string, most: number) => void) => void) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = size;
  const c = canvas.getContext('2d')!;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const text = (s: string, x: number, y: number, px: number, color: string, most: number) => {
    c.font = `italic 800 ${px}px "Barlow Condensed", sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.fillStyle = color;
    c.fillText(s, x, y, most);
  };
  const draw = () => { paint(c, text); map.needsUpdate = true; };
  draw();
  void document.fonts.load('italic 800 80px "Barlow Condensed"').then(draw).catch(() => undefined);
  const geometry = new THREE.PlaneGeometry(width, (width * size[1]) / size[0]);
  const material = new THREE.MeshBasicMaterial({ map, color: light });
  return { mesh: new THREE.Mesh(geometry, material), dispose: () => { geometry.dispose(); material.dispose(); map.dispose(); } };
}

/** El rótulo luminoso con el nombre, colgado de la cercha y girado hacia la entrada: se lee entero en la vista con que se abre la nave. */
export function hangingSign() {
  const [w, h] = [4.6, 0.86];
  const face = signboard(w, [2048, 383], '#ffffff', (c, text) => {
    const band = (color: string, a: number, b: number) => { c.fillStyle = color; c.beginPath(); c.moveTo(a + 62, 0); c.lineTo(b + 62, 0); c.lineTo(b - 62, 383); c.lineTo(a - 62, 383); c.fill(); };
    c.fillStyle = '#0d0e10';
    c.fillRect(0, 0, 2048, 383);
    band('#d4231c', -140, 130);
    band('#f2b705', 130, 186);
    text(WORKSHOP_NAME.toUpperCase(), 1110, 312, 350, '#ffffff', 1690);
  });
  // Es una caja de luz: más viva que lo que la rodea.
  face.mesh.material.color.setScalar(1.9);
  face.mesh.position.z = 0.066;
  const dark = new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.5, metalness: 0.4 });
  const glow = new THREE.MeshBasicMaterial({ color: '#f2b705' });
  const body = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, h + 0.06, 0.12), dark);
  const line = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.025, 0.02), glow);
  line.position.set(0, -h / 2 - 0.035, 0.05);
  const cable = new THREE.CylinderGeometry(0.008, 0.008, 1.4, 6);
  const mesh = new THREE.Group();
  mesh.add(face.mesh, body, line, ...[-0.4, 0.4].map((k) => { const o = new THREE.Mesh(cable, dark); o.position.set(w * k, h / 2 + 0.7, 0); return o; }));
  mesh.position.set(-3.15, 3.3, -5.6);
  mesh.rotation.y = 0.2;
  return { mesh, dispose: () => { for (const d of [face, dark, glow, body.geometry, line.geometry, cable]) d.dispose(); } };
}

/** Plancha con el nombre para la caja de quien dirige. */
export const caseSign = () => signboard(0.92, [512, 244], '#8f8d88', (c, text) => {
  c.fillStyle = '#17191d';
  c.fillRect(0, 0, 512, 244);
  const [small, big] = WORKSHOP_NAME.toUpperCase().split(/ (?=\S+$)/);
  text(small, 256, 78, 62, '#f2b705', 480);
  text(big, 256, 212, 158, '#ffffff', 480);
});

/** El nombre pintado en el suelo del box, al costado del coche que se ve al entrar. */
export function floorSign() {
  const made = signboard(2.7, [1024, 160], '#8d8b85', (c, text) => {
    c.clearRect(0, 0, 1024, 160);
    text(WORKSHOP_NAME.toUpperCase(), 512, 138, 168, '#f2b705', 1000);
  });
  made.mesh.material.transparent = true;
  made.mesh.material.opacity = 0.86;
  made.mesh.material.depthWrite = false;
  made.mesh.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
  made.mesh.position.set(1.95, 0.008, -0.05);
  return made;
}

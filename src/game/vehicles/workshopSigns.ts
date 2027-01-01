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
  map.anisotropy = 4;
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

/** El rótulo grande del fondo, encima del que trae la nave horneado y del mismo tamaño. */
export function wallSign() {
  const made = signboard(6.4, [2048, 300], '#ffffff', (c, text) => {
    const band = (color: string, ...[a, b, d, e]: number[]) => { c.fillStyle = color; c.beginPath(); c.moveTo(a, 0); c.lineTo(b, 0); c.lineTo(d, 300); c.lineTo(e, 300); c.fill(); };
    band('#101214', 0, 2048, 2048, 0);
    band('#c8201a', 0, 330, 230, 0);
    band('#f2b705', 330, 390, 290, 230);
    text('01', 135, 228, 220, '#ffffff', 220);
    text(WORKSHOP_NAME.toUpperCase(), 1190, 206, 230, '#ffffff', 1600);
    text('RALLY CANARIAS  ·  PARQUE DE ASISTENCIA', 1190, 276, 60, '#f2b705', 1600);
  });
  made.mesh.position.set(0.3, 4, -6.83);
  return made;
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

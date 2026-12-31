import * as THREE from 'three';
import { windTime } from '../world/billboard';
import { loadCast, person } from '../world/crowd';

/** Nave de asistencia: suelo pintado, chapa, bancos, ruedas y, si hay trabajo, dos mecánicos. */
export function workshopSet(working: boolean) {
  const group = new THREE.Group();
  const crew = new THREE.Group();
  const trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (trash.push(x), x);
  const base = `${import.meta.env.BASE_URL}materiales/`;
  const loader = new THREE.TextureLoader();
  let gone = false;
  const tex = (file: string, repeat: number, srgb: boolean) => {
    const t = keep(loader.load(base + file));
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.setScalar(repeat);
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const mat = (color: string, roughness: number, metalness = 0, more: THREE.MeshStandardMaterialParameters = {}) => keep(new THREE.MeshStandardMaterial({ color, roughness, metalness, ...more }));
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, shadow = true) => {
    const mesh = new THREE.Mesh(keep(g), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

  // Suelo de resina gris con el grano del asfalto y una zona de trabajo marcada.
  const floor = mat('#8b9095', 0.34, 0, { roughnessMap: tex('asfalto_gastado.webp', 5, false), bumpMap: tex('asfalto.webp', 9, false), bumpScale: 0.35 });
  add(new THREE.PlaneGeometry(26, 26).rotateX(-Math.PI / 2), floor, 0, 0, 0, false);
  const line = mat('#c9a227', 0.5);
  for (const x of [-1.75, 1.75]) add(box(0.07, 0.004, 5.4), line, x, 0.002, 0, false);
  for (const z of [-2.7, 2.7]) add(box(3.57, 0.004, 0.07), line, 0, 0.002, z, false);

  // Pared del fondo de chapa grecada, con zócalo y rótulo.
  const profile = new THREE.Shape();
  profile.moveTo(-9, 0);
  for (let x = -9; x < 9; x += 0.3) profile.lineTo(x, 0).lineTo(x + 0.05, 0.045).lineTo(x + 0.2, 0.045).lineTo(x + 0.25, 0);
  profile.lineTo(9, 0).lineTo(9, -0.05).lineTo(-9, -0.05);
  const wall = new THREE.ExtrudeGeometry(profile, { depth: 4.4, bevelEnabled: false }).rotateX(-Math.PI / 2).rotateY(Math.PI);
  add(wall, mat('#5a636c', 0.55, 0.45), 0, 0, -5.6, false).scale.z = -1;
  add(box(18, 0.5, 0.12), mat('#23282e', 0.6), 0, 0.25, -5.5, false);
  const sign = document.createElement('canvas');
  sign.width = 1024;
  sign.height = 128;
  const c = sign.getContext('2d')!;
  c.fillStyle = '#c51f17';
  c.fillRect(0, 0, 1024, 128);
  c.fillStyle = '#fff';
  c.font = 'italic 800 86px "Barlow Condensed", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('ASISTENCIA · RALLY CANARIAS', 512, 70);
  const print = keep(new THREE.CanvasTexture(sign));
  print.colorSpace = THREE.SRGBColorSpace;
  add(box(5.6, 0.7, 0.05), mat('#ffffff', 0.5, 0, { map: print }), 0, 2.3, -5.45, false);

  // Los otros tres lados solo se ven desde dentro: no estorban a la cámara que gira por fuera.
  const drawn = (paint: (p: CanvasRenderingContext2D) => void) => {
    const el = document.createElement('canvas');
    el.width = 512;
    el.height = 256;
    paint(el.getContext('2d')!);
    const t = keep(new THREE.CanvasTexture(el));
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const sheet = drawn((p) => {
    p.fillStyle = '#59626b';
    p.fillRect(0, 0, 512, 256);
    for (let x = 0; x < 512; x += 9) { p.fillStyle = '#4a525a'; p.fillRect(x, 0, 2, 256); p.fillStyle = '#69737d'; p.fillRect(x + 2, 0, 2, 256); }
    p.fillStyle = '#23282e';
    p.fillRect(0, 228, 512, 28);
  });
  // Portón enrollable abierto un palmo, con la claridad de la calle por debajo y por las mirillas.
  const door = drawn((p) => {
    p.drawImage(sheet.image as HTMLCanvasElement, 0, 0);
    p.fillStyle = '#2b3036';
    p.fillRect(132, 28, 248, 228);
    for (let y = 36; y < 236; y += 9) { p.fillStyle = '#a4abb1'; p.fillRect(140, y, 232, 7); p.fillStyle = '#7e868d'; p.fillRect(140, y + 7, 232, 2); }
    p.fillStyle = '#e8f1fb';
    p.fillRect(140, 238, 232, 18);
    for (const x of [168, 236, 304]) p.fillRect(x, 92, 40, 15);
  });
  for (const [x, z, turn, w, map] of [[0, 7, Math.PI, 18, door], [-9, 0.7, Math.PI / 2, 12.6, sheet], [9, 0.7, -Math.PI / 2, 12.6, sheet]] as const) {
    add(new THREE.PlaneGeometry(w, 4.4), mat('#ffffff', 0.6, 0.2, { map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.18 }), x, 2.2, z, false).rotation.y = turn;
  }

  // Tubos de luz.
  const tube = keep(new THREE.MeshBasicMaterial({ color: '#f4f8ff', toneMapped: false }));
  for (const x of [-5.6, 0, 5.6]) add(box(3.4, 0.05, 0.08), tube, x, 3.1, -5.3, false);

  // Carros de herramientas con cajones.
  const red = mat('#b3241a', 0.35, 0.3);
  const steel = mat('#aab0b6', 0.3, 0.9);
  const black = mat('#15171a', 0.6);
  for (const [x, z, n] of [[-4.2, -4.8, 6], [-3.1, -4.8, 5], [4.6, -4.9, 6]] as const) {
    add(box(0.95, 0.95, 0.55), n === 5 ? black : red, x, 0.6, z);
    add(box(1, 0.04, 0.6), steel, x, 1.1, z);
    for (let i = 0; i < n; i++) add(box(0.8, 0.018, 0.02), steel, x, 0.24 + (0.8 / n) * i + 0.06, z + 0.285, false);
    for (const dx of [-0.38, 0.38]) add(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 12).rotateZ(Math.PI / 2), black, x + dx, 0.06, z + 0.16);
  }
  // Banco con tornillo y botes.
  add(box(2.6, 0.07, 0.75), mat('#7a5a3a', 0.7), 2.4, 0.92, -4.95);
  for (const x of [1.2, 3.6]) add(box(0.08, 0.9, 0.65), steel, x, 0.45, -4.95);
  for (const [x, col] of [[1.6, '#1f6b46'], [1.8, '#d6361f'], [2, '#e9e9e4'], [3.2, '#14437f']] as const) add(new THREE.CylinderGeometry(0.05, 0.05, 0.24, 14), mat(col, 0.35, 0.2), x, 1.08, -5);
  // Montones de ruedas.
  const tyre = keep(new THREE.TorusGeometry(0.235, 0.088, 12, 32).rotateX(Math.PI / 2));
  const rubber = mat('#17181a', 0.88);
  for (const [x, z, n] of [[-5.7, -4.6, 5], [-6.4, -4.4, 4], [6, -4.6, 4]] as const) {
    for (let i = 0; i < n; i++) {
      add(tyre, rubber, x + Math.sin(i * 2.1) * 0.02, 0.1 + i * 0.19, z).scale.y = 1.12;
      add(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 20), steel, x, 0.1 + i * 0.19, z);
    }
  }

  if (working) {
    // Gato y lámpara de trabajo junto a la rueda delantera.
    void loadCast('taller', ['mecanico_a', 'mecanico_b'], 4).then((cast) => {
      const spots: [number, number, number, number, number][] = [[0, 0, 1.42, 1.25, -Math.PI / 2], [1, 1, 0.55, 2.75, Math.PI + 0.12]];
      for (const [who, gesture, x, z, turn] of spots) {
        const m = person(cast[who], gesture, who * 0.4);
        trash.push(m, cast[who].near, cast[who].far, cast[who].colour, cast[who].poses);
        m.mesh.position.set(x, 0, z);
        m.mesh.rotation.y = turn;
        if (gone) m.dispose();
        else crew.add(m.mesh);
      }
    }).catch((e: unknown) => console.warn('Mecánicos no disponibles', e));
  }

  return {
    group, crew,
    tick: (dt: number) => { windTime.value += dt; },
    dispose: () => {
      gone = true;
      trash.forEach((t) => t.dispose());
    },
  };
}

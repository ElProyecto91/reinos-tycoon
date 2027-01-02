/** Qué tecla, botón o eje hace cada cosa. Sin cambios de quien juega mandan los de fábrica. */
export type Target = 'throttle' | 'brake' | 'left' | 'right' | 'handbrake' | 'shiftUp' | 'shiftDown' | 'pause' | 'restart' | 'recover' | 'camera';

/**
 * Un botón, o el recorrido de un eje entre su reposo y su tope: los pedales de un volante descansan en un extremo.
 * `pad` es el nombre del aparato, porque volante y pedales pueden ir por separado; vacío, el primero conectado.
 */
export type PadBind = { pad: string; button: number } | { pad: string; axis: number; rest: number; end: number };

export interface Binds {
  keys: Partial<Record<Target, string[]>>;
  pad: Partial<Record<Target, PadBind>>;
}

export const NO_BINDS: Binds = { keys: {}, pad: {} };
export const TARGETS: [Target, string][] = [
  ['throttle', 'Acelerar'], ['brake', 'Frenar'], ['left', 'Girar a la izquierda'], ['right', 'Girar a la derecha'], ['handbrake', 'Freno de mano'], ['shiftUp', 'Subir marcha'], ['shiftDown', 'Bajar marcha'],
  ['recover', 'Volver a la carretera'], ['camera', 'Cambiar de cámara'], ['restart', 'Reiniciar'], ['pause', 'Pausa'],
];

const KEYS: Record<Target, string[]> = {
  throttle: ['KeyW', 'ArrowUp'], brake: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], handbrake: ['Space'], shiftUp: ['KeyE'], shiftDown: ['KeyQ'],
  pause: ['KeyP'], restart: ['KeyR'], recover: ['KeyT'], camera: ['KeyC'],
};
const PAD: Record<Target, PadBind> = {
  left: { pad: '', axis: 0, rest: 0, end: -1 }, right: { pad: '', axis: 0, rest: 0, end: 1 }, throttle: { pad: '', button: 7 }, brake: { pad: '', button: 6 }, handbrake: { pad: '', button: 0 }, shiftUp: { pad: '', button: 5 }, shiftDown: { pad: '', button: 4 },
  pause: { pad: '', button: 9 }, camera: { pad: '', button: 3 }, recover: { pad: '', button: 2 }, restart: { pad: '', button: 8 },
};

export const keysFor = (b: Binds, t: Target): string[] => b.keys[t] ?? KEYS[t];
export const padFor = (b: Binds, t: Target): PadBind => b.pad[t] ?? PAD[t];

/** Tecla → lo que hace. Escape siempre es pausa: nadie se queda encerrado en la carrera. */
export function keyMap(b: Binds): Map<string, Target> {
  return new Map([...TARGETS.flatMap(([t]) => keysFor(b, t).map((k) => [k, t] as const)), ['Escape', 'pause'] as const]);
}

/** Asigna una tecla; si la usaba otra cosa, la pierde. */
export function withKey(b: Binds, target: Target, code: string): Binds {
  const keys: Binds['keys'] = { ...b.keys };
  for (const [t] of TARGETS) if (t !== target && keysFor(b, t).includes(code)) keys[t] = keysFor(b, t).filter((k) => k !== code);
  keys[target] = [code];
  return { ...b, keys };
}

const same = (a: PadBind, b: PadBind) => a.pad === b.pad && ('button' in a ? 'button' in b && a.button === b.button : !('button' in b) && a.axis === b.axis && Math.sign(a.end - a.rest) === Math.sign(b.end - b.rest));
/** Un mando que no existe: así queda lo que se ha quedado sin el suyo. */
export const NONE: PadBind = { pad: '', button: -1 };

/** `first`: el aparato que responde a los de fábrica, para saber cuáles pisa el nuevo. */
export function withPad(b: Binds, target: Target, bind: PadBind, first = bind.pad): Binds {
  const pad: Binds['pad'] = { ...b.pad };
  for (const [t] of TARGETS) {
    const old = padFor(b, t);
    if (t !== target && same({ ...old, pad: old.pad || first }, bind)) pad[t] = NONE;
  }
  // Al girar un volante a un lado se sabe ya cuál es el otro.
  const other = target === 'left' ? 'right' : target === 'right' ? 'left' : null;
  if (other && 'axis' in bind) pad[other] = { ...bind, end: 2 * bind.rest - bind.end };
  pad[target] = bind;
  return { ...b, pad };
}

type Pads = readonly (Gamepad | null)[];
export const pads = (): Gamepad[] => ((navigator.getGamepads?.() ?? []) as Pads).filter((p): p is Gamepad => !!p?.connected);

/** Recorrido de un mando, de 0 a 1. */
export function level(list: Gamepad[], b: PadBind): number {
  const p = b.pad ? list.find((x) => x.id === b.pad) : list[0];
  if (!p) return 0;
  if ('button' in b) return p.buttons[b.button]?.value ?? 0;
  const v = p.axes[b.axis];
  return v === undefined ? 0 : Math.min(1, Math.max(0, (v - b.rest) / (b.end - b.rest)));
}

/** Foto de los mandos en reposo, para saber después cuál se ha movido. */
export const snapshot = (list: Gamepad[]) => list.map((p) => ({ id: p.id, axes: [...p.axes], buttons: p.buttons.map((b) => b.value) }));

/**
 * Primer botón o eje que se ha movido de verdad desde la foto.
 * Un pedal de volante dice 0 hasta que se toca y entonces salta a su reposo de verdad, en un extremo: con `pedal`, ese salto corrige la foto.
 */
export function moved(list: Gamepad[], rest: ReturnType<typeof snapshot>, pedal = false): PadBind | null {
  for (const p of list) {
    const was = rest.find((r) => r.id === p.id);
    if (!was) continue;
    const button = p.buttons.findIndex((b, i) => b.value > 0.5 && (was.buttons[i] ?? 0) < 0.3);
    if (button >= 0) return { pad: p.id, button };
    const axis = p.axes.findIndex((v, i) => Math.abs(v - (was.axes[i] ?? 0)) > 0.6);
    if (axis >= 0) {
      const from = was.axes[axis] ?? 0;
      if (pedal && from === 0 && p.mapping !== 'standard') {
        was.axes[axis] = p.axes[axis];
        return null;
      }
      const rested = Math.abs(from) > 0.6 ? Math.sign(from) : 0;
      return { pad: p.id, axis, rest: rested, end: Math.sign(p.axes[axis] - from) };
    }
  }
  return null;
}

/** Mandos y volantes sin el reparto habitual: la dirección responde en línea recta y casi sin zona muerta. */
export const isWheel = (list: Gamepad[], b: PadBind) => (b.pad ? list.find((p) => p.id === b.pad) : list[0])?.mapping !== 'standard';

export const NAMES: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Espacio', Enter: 'Intro', Escape: 'Esc', Backspace: '⌫', Tab: 'Tab', ShiftLeft: 'Mayús izq.', ShiftRight: 'Mayús der.', ControlLeft: 'Ctrl izq.', ControlRight: 'Ctrl der.', AltLeft: 'Alt izq.', AltRight: 'Alt der.' };
export const keyName = (code: string) => NAMES[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');

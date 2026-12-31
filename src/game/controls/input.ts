import type { DriveInput } from '../vehicles/vehicleSim';

export type Action = 'pause' | 'restart' | 'recover' | 'camera';
export type TouchButton = 'throttle' | 'brake' | 'left' | 'right' | 'handbrake' | 'shiftUp' | 'shiftDown';

const KEYS: Record<string, TouchButton> = {
  KeyW: 'throttle', ArrowUp: 'throttle',
  KeyS: 'brake', ArrowDown: 'brake',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  Space: 'handbrake',
  KeyE: 'shiftUp', KeyQ: 'shiftDown',
};
const ACTIONS: Record<string, Action> = { Escape: 'pause', KeyP: 'pause', KeyR: 'restart', KeyT: 'recover', KeyC: 'camera' };

/** Une teclado, pantalla táctil y mando en una sola entrada de conducción. */
export class InputManager {
  private readonly keys = new Set<string>();
  private readonly touch = new Map<TouchButton, number>();
  private prevPad: boolean[] = [];
  onAction: (a: Action) => void = () => {};

  private readonly down = (e: KeyboardEvent) => {
    // En un control de la página (la barra de la repetición) las flechas y las letras son suyas.
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    const action = ACTIONS[e.code];
    if (action && !e.repeat) this.onAction(action);
    if (KEYS[e.code]) {
      this.keys.add(e.code);
      e.preventDefault();
    }
  };
  private readonly up = (e: KeyboardEvent) => this.keys.delete(e.code);
  private readonly blur = () => this.clear();

  attach() {
    window.addEventListener('keydown', this.down);
    window.addEventListener('keyup', this.up);
    window.addEventListener('blur', this.blur);
  }

  detach() {
    window.removeEventListener('keydown', this.down);
    window.removeEventListener('keyup', this.up);
    window.removeEventListener('blur', this.blur);
    this.clear();
  }

  clear() {
    this.keys.clear();
    this.touch.clear();
  }

  /** Cada botón táctil lleva la cuenta de dedos que lo pulsan. */
  press(b: TouchButton, pressed: boolean) {
    this.touch.set(b, Math.max(0, (this.touch.get(b) ?? 0) + (pressed ? 1 : -1)));
  }

  private held(b: TouchButton) {
    if ((this.touch.get(b) ?? 0) > 0) return true;
    for (const code of this.keys) if (KEYS[code] === b) return true;
    return false;
  }

  read(): DriveInput {
    const input: DriveInput = {
      throttle: this.held('throttle') ? 1 : 0,
      brake: this.held('brake') ? 1 : 0,
      steer: (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0),
      handbrake: this.held('handbrake'),
      shiftUp: this.held('shiftUp'),
      shiftDown: this.held('shiftDown'),
    };
    const pad = navigator.getGamepads?.().find((p) => p && p.connected);
    if (pad) {
      const axis = pad.axes[0] ?? 0;
      if (Math.abs(axis) > 0.08) input.steer = Math.sign(axis) * ((Math.abs(axis) - 0.08) / 0.92) ** 1.3;
      input.throttle = Math.max(input.throttle, pad.buttons[7]?.value ?? 0);
      input.brake = Math.max(input.brake, pad.buttons[6]?.value ?? 0);
      input.handbrake ||= !!pad.buttons[0]?.pressed;
      input.shiftUp ||= !!pad.buttons[5]?.pressed;
      input.shiftDown ||= !!pad.buttons[4]?.pressed;
      const edge = (i: number, a: Action) => {
        const now = !!pad.buttons[i]?.pressed;
        if (now && !this.prevPad[i]) this.onAction(a);
        this.prevPad[i] = now;
      };
      edge(9, 'pause');
      edge(3, 'camera');
      edge(2, 'recover');
      edge(8, 'restart');
    }
    return input;
  }
}

import type { DriveInput } from '../vehicles/vehicleSim';
import { lerp } from '../../utils/math';
import { isWheel, keyMap, level, NO_BINDS, padFor, pads, type Binds, type Target } from './binds';

export type Action = 'pause' | 'restart' | 'recover' | 'camera';
export type TouchButton = 'throttle' | 'brake' | 'left' | 'right' | 'handbrake' | 'shiftUp' | 'shiftDown';
/** Mandos táctiles con recorrido: volante (-1 a 1) y pedales (0 a 1). */
export type TouchAxis = 'wheel' | 'throttle' | 'brake';

/**
 * Un botón solo sabe estar pulsado o suelto. El gas entra de golpe hasta un tercio y sube a fondo como un pie:
 * en un cuarto de segundo en recta y en medio con el volante girado, donde de golpe cruzaría a un propulsión.
 */
const BITE = 0.35;
const RISE = 2.5;
const RISE_TURNING = 1.2;
const FALL = 8;
/**
 * El freno de botón tampoco pisa siempre igual: con el volante girado afloja hasta la mitad. A fondo, sin ABS, las
 * ruedas delanteras se bloquean y el coche sigue recto; así gira y conserva tres cuartas partes de la frenada.
 */
const TRAIL = 0.5;
const PRESS = 5;
/** Por debajo de esta velocidad (m/s) el freno también es la marcha atrás: pisa entero. */
const ROLLING = 4;

const ACTIONS: Action[] = ['pause', 'restart', 'recover', 'camera'];
const isAction = (t: Target): t is Action => (ACTIONS as Target[]).includes(t);
/** Juego de la palanca de un mando alrededor del centro; un volante apenas tiene. */
const SLACK = 0.08;
const WHEEL_SLACK = 0.02;

/** Une teclado, pantalla táctil y mando en una sola entrada de conducción. */
export class InputManager {
  private readonly keys = new Set<string>();
  private readonly touch = new Map<TouchButton, number>();
  private readonly axes = new Map<TouchAxis, number>();
  private pedal = 0;
  private stop = 0;
  private readonly prevPad: Partial<Record<Action, boolean>> = {};
  private readonly codes: Map<string, Target>;
  onAction: (a: Action) => void = () => {};

  constructor(private readonly binds: Binds = NO_BINDS) {
    this.codes = keyMap(binds);
  }

  private readonly down = (e: KeyboardEvent) => {
    // En un control de la página (la barra de la repetición) las flechas y las letras son suyas.
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    const target = this.codes.get(e.code);
    if (!target) return;
    if (isAction(target)) {
      if (!e.repeat) this.onAction(target);
    } else {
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
    this.axes.clear();
    this.pedal = 0;
    this.stop = 0;
  }

  /** Dedo sobre un mando con recorrido; `null` al levantarlo. */
  slide(a: TouchAxis, value: number | null) {
    if (value === null) this.axes.delete(a);
    else this.axes.set(a, value);
  }

  /** Cada botón táctil lleva la cuenta de dedos que lo pulsan. */
  press(b: TouchButton, pressed: boolean) {
    this.touch.set(b, Math.max(0, (this.touch.get(b) ?? 0) + (pressed ? 1 : -1)));
  }

  private held(b: TouchButton) {
    if ((this.touch.get(b) ?? 0) > 0) return true;
    for (const code of this.keys) if (this.codes.get(code) === b) return true;
    return false;
  }

  /** `dt`: segundos desde la lectura anterior. `speed`: velocidad del coche (m/s). */
  read(dt: number, speed = 0): DriveInput {
    const input: DriveInput = {
      throttle: this.axes.get('throttle') ?? 0,
      brake: this.axes.get('brake') ?? 0,
      steer: (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0) || (this.axes.get('wheel') ?? 0),
      handbrake: this.held('handbrake'),
      shiftUp: this.held('shiftUp'),
      shiftDown: this.held('shiftDown'),
    };
    const list = pads();
    if (list.length) {
      const at = (t: Target) => level(list, padFor(this.binds, t));
      const turn = at('right') - at('left');
      const wheel = isWheel(list, padFor(this.binds, 'right'));
      const slack = wheel ? WHEEL_SLACK : SLACK;
      if (Math.abs(turn) > slack) input.steer = Math.sign(turn) * ((Math.abs(turn) - slack) / (1 - slack)) ** (wheel ? 1 : 1.3);
      // Un pedal que no vuelve del todo no debe dejar el coche frenado.
      const pedal = (t: Target) => Math.max(0, (at(t) - 0.03) / 0.97);
      input.throttle = Math.max(input.throttle, pedal('throttle'));
      input.brake = Math.max(input.brake, pedal('brake'));
      input.handbrake ||= at('handbrake') > 0.5;
      input.shiftUp ||= at('shiftUp') > 0.5;
      input.shiftDown ||= at('shiftDown') > 0.5;
      for (const a of ACTIONS) {
        const now = at(a) > 0.5;
        if (now && !this.prevPad[a]) this.onAction(a);
        this.prevPad[a] = now;
      }
    }
    const turned = Math.min(1, Math.abs(input.steer));
    this.pedal = this.held('throttle') ? Math.min(1, Math.max(BITE, this.pedal) + lerp(RISE, RISE_TURNING, turned) * dt) : Math.max(0, this.pedal - FALL * dt);
    input.throttle = Math.max(input.throttle, this.pedal);
    const most = speed > ROLLING ? 1 - (1 - TRAIL) * turned : 1;
    this.stop = !this.held('brake') ? 0 : speed > ROLLING ? Math.min(most, Math.max(TRAIL, this.stop) + PRESS * dt) : 1;
    input.brake = Math.max(input.brake, this.stop);
    return input;
  }
}

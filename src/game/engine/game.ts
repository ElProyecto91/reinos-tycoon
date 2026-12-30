import * as THREE from 'three';
import { getCar, type CarSpec } from '../../data/cars';
import { getStage } from '../../data/stages';
import { useHud, initialHud } from '../../stores/hud';
import { useSettings, type Settings } from '../../stores/settings';
import { validateResult } from '../../systems/anti-cheat/validate';
import { recordAttempt } from '../../systems/persistence/record';
import { storage, type Ghost } from '../../systems/persistence/storage';
import { AudioEngine } from '../audio/audioEngine';
import { ChaseCamera, CAMERA_MODES } from '../cameras/chaseCamera';
import { InputManager, type Action } from '../controls/input';
import { buildPaceNotes, Copilot, noteSpeech } from '../copiloto/pacenotes';
import { CopilotVoice } from '../copiloto/voice';
import { decodeReplay, REPLAY_HZ, type Frame } from '../replay/recorder';
import { buildStageScene, type StageScene } from '../stages/stageScene';
import { createCarMesh, type CarMesh } from '../vehicles/carModel';
import { autopilot } from './autopilot';
import { detectQuality, QUALITY, type Quality } from './quality';
import { STEP } from './session';
import { Simulation } from './simulation';
import { initPhysics, loadStageData, type StageData } from './world';

export interface GameOptions {
  stageId: string;
  /** Demostración: conduce el piloto automático y no se guarda nada. */
  demo?: boolean;
  /** Metros que el piloto automático avanza antes de empezar a dibujar (solo demo). */
  skip?: number;
}

const MAX_STEPS = 12;

export class Game {
  private renderer!: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly chase = new ChaseCamera();
  private readonly input = new InputManager();
  private readonly audio = new AudioEngine();
  private readonly voice = new CopilotVoice();
  private sim!: Simulation;
  private data!: StageData;
  private stage!: StageScene;
  private car!: CarMesh;
  private carSpec!: CarSpec;
  private settings!: Settings;
  private quality!: Quality;
  private copilot!: Copilot;
  private ghost: { data: Ghost; frames: Frame[]; mesh: CarMesh } | null = null;
  private sun!: THREE.DirectionalLight;
  private dust!: THREE.Points;
  private dustData = new Float32Array(0);
  private dustNext = 0;
  private raf = 0;
  private last = 0;
  private accumulator = 0;
  private hudTimer = 0;
  private replayTime = 0;
  private message: { text: string; until: number } | null = null;
  private delta: number | null = null;
  private beeped = 4;
  private disposed = false;
  private paused = false;
  private lost = false;
  private readonly prevPos = new THREE.Vector3();
  private readonly prevQuat = new THREE.Quaternion();
  private readonly curPos = new THREE.Vector3();
  private readonly curQuat = new THREE.Quaternion();
  private resizeObserver?: ResizeObserver;
  private frameTimes: number[] = [];
  private pixelRatio = 1;
  private readonly cleanups: (() => void)[] = [];

  constructor(private readonly canvas: HTMLCanvasElement, private readonly options: GameOptions) {}

  async start() {
    useHud.setState(initialHud, true);
    this.settings = useSettings.getState();
    await initPhysics();
    await document.fonts?.load('italic 800 80px "Barlow Condensed"').catch(() => {});
    if (this.disposed) return;
    const s = this.settings;
    this.quality = QUALITY[s.quality === 'auto' ? detectQuality() : s.quality];
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: this.quality.antialias, powerPreference: 'high-performance' });
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.data = loadStageData(getStage(this.options.stageId));
    this.carSpec = getCar(s.carId);
    this.sim = new Simulation({ data: this.data, car: this.carSpec, condition: s.condition, tyre: s.tyre, automatic: this.options.demo ? true : s.automatic });
    this.buildScene();
    this.copilot = new Copilot(buildPaceNotes(this.data.track));
    this.voice.enabled = s.voice && !s.muted;
    this.voice.volume = s.volume;
    this.audio.start();
    this.audio.setVolume(s.muted ? 0 : s.volume);
    this.chase.mode = s.camera;
    this.chase.shake = s.cameraShake;

    this.input.onAction = (a) => this.action(a);
    this.input.attach();
    this.listen(window, 'pointerdown', () => this.audio.start());
    this.listen(window, 'keydown', () => this.audio.start());
    this.listen(document, 'visibilitychange', () => {
      if (document.hidden) this.setPaused(true);
    });
    this.listen(this.canvas, 'webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      this.setPaused(true);
      useHud.setState({ contextLost: true });
    });
    this.listen(this.canvas, 'webglcontextrestored', () => {
      this.lost = false;
      useHud.setState({ contextLost: false });
    });
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.canvas);
    this.resize();

    if (this.options.demo && this.options.skip) this.fastForward(this.options.skip);
    this.syncTransforms(true);
    this.last = performance.now();
    this.loop(this.last);
  }

  private listen(target: EventTarget, type: string, fn: (e: Event) => void) {
    target.addEventListener(type, fn);
    this.cleanups.push(() => target.removeEventListener(type, fn));
  }

  private buildScene() {
    const s = this.settings;
    const wet = s.condition === 'mojado';
    this.stage = buildStageScene(this.data, this.quality, s.condition);
    this.scene.add(this.stage.group, this.stage.sky, this.chase.camera);
    this.scene.fog = new THREE.Fog(wet ? '#b4bcc2' : '#cfe0ea', this.quality.drawDistance * 0.35, this.quality.drawDistance * 0.97);
    this.scene.add(new THREE.HemisphereLight(wet ? '#c9d3dd' : '#cfe4ff', '#5a4a38', wet ? 1.7 : 1.45));
    this.sun = new THREE.DirectionalLight(wet ? '#d5dce6' : '#fff0d4', wet ? 0.9 : 2.0);
    if (this.quality.shadows) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.setScalar(this.quality.shadowSize);
      const c = this.sun.shadow.camera;
      c.left = c.bottom = -45;
      c.right = c.top = 45;
      c.far = 220;
      this.sun.shadow.bias = -0.0008;
      this.sun.shadow.normalBias = 0.6;
    }
    this.scene.add(this.sun, this.sun.target);

    this.car = createCarMesh(this.carSpec, s.looks[this.carSpec.id]);
    this.scene.add(this.car.group);

    const ghost = s.ghost && !this.options.demo ? storage.ghost(this.options.stageId, s.condition) : null;
    if (ghost) {
      const frames = decodeReplay(ghost.replay);
      if (frames.length) {
        const mesh = createCarMesh(getCar(ghost.carId), s.looks[ghost.carId], true);
        this.ghost = { data: ghost, frames, mesh };
        this.scene.add(mesh.group);
      }
    }

    // Partículas de polvo / agua
    const N = this.quality.name === 'bajo' ? 60 : 180;
    this.dustData = new Float32Array(N * 4);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3).fill(-9999), 3));
    this.dust = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.55, color: wet ? '#c8d2da' : '#b99f7c', transparent: true, opacity: 0.45, depthWrite: false }));
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
  }

  private fastForward(meters: number) {
    const goal = this.data.track.startS + meters;
    for (let i = 0; i < 120 * 400 && this.sim.session.s < goal && this.sim.session.phase !== 'finished'; i++) {
      this.sim.step(autopilot(this.sim));
    }
    while (this.copilot.update(this.sim.session.s, this.sim.vehicle.speed)) {
      // descarta las notas ya superadas
    }
    this.sim.events = [];
  }

  private resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.chase.resize(w / h);
  }

  action(a: Action) {
    if (a === 'pause') this.setPaused(!this.paused);
    else if (a === 'restart') this.restart();
    else if (a === 'recover' && !this.paused) this.sim.recover();
    else if (a === 'camera') {
      this.chase.mode = CAMERA_MODES[(CAMERA_MODES.indexOf(this.chase.mode) + 1) % CAMERA_MODES.length];
      this.chase.reset();
      useSettings.getState().set({ camera: this.chase.mode });
    }
  }

  press: InputManager['press'] = (b, p) => this.input.press(b, p);

  setPaused(paused: boolean) {
    if (this.paused === paused || (!paused && this.lost) || !this.sim) return;
    if (paused && this.sim.session.phase === 'finished') return;
    this.paused = paused;
    if (paused) {
      if (this.sim.session.phase === 'running') this.sim.session.telemetry.pauses++;
      this.audio.suspend();
      this.voice.stop();
    } else {
      this.audio.resume();
      this.last = performance.now();
    }
    this.input.clear();
    useHud.setState({ paused });
  }

  restart() {
    this.sim.reset();
    this.copilot.reset();
    this.chase.reset();
    this.voice.stop();
    this.message = null;
    this.delta = null;
    this.beeped = 4;
    this.accumulator = 0;
    this.replayTime = 0;
    this.dustData.fill(0);
    useHud.setState({ ...initialHud, phase: 'countdown' }, true);
    this.paused = false;
    this.audio.resume();
    this.syncTransforms(true);
  }

  private say(text: string, seconds = 2.2) {
    this.message = { text, until: performance.now() + seconds * 1000 };
  }

  private handleEvents() {
    for (const e of this.sim.events.splice(0)) {
      if (e.type === 'go') {
        this.audio.beep(true);
        this.say('¡YA!', 1);
      } else if (e.type === 'impact') {
        this.audio.impact(e.strength);
        this.chase.bump(0.25 + e.strength);
      } else if (e.type === 'penalty') {
        this.say(e.reason === 'recuperacion' ? `Recuperado · +${e.seconds} s` : `Recorte · +${e.seconds} s`);
        if (e.reason === 'recuperacion') this.chase.reset();
      } else if (e.type === 'split') {
        const best = this.ghost?.data.splits[e.index];
        this.delta = best === undefined ? null : e.time - best;
        this.say(`Parcial ${e.index + 1}`, 2);
      } else if (e.type === 'finish') this.finish();
    }
  }

  private finish() {
    const r = this.sim.session.result!;
    const s = this.settings;
    const stageId = this.options.stageId;
    const track = this.data.track;
    const check = validateResult(r, this.carSpec, track.finishS - track.startS, this.sim.session.checkpoints.length + 1);
    const demo = !!this.options.demo;
    const outcome = recordAttempt(storage, r, check, {
      player: s.player, stageId, carId: this.carSpec.id, condition: s.condition, tyre: s.tyre, automatic: s.automatic,
    }, this.sim.recorder.encode(), demo);
    this.audio.beep(true);
    this.voice.say('Meta');
    useHud.setState({ result: { ...outcome, demo } });
  }

  private syncTransforms(snap = false) {
    const b = this.sim.vehicle.body;
    const t = b.translation();
    const q = b.rotation();
    this.prevPos.copy(snap ? this.curPos.set(t.x, t.y, t.z) : this.curPos);
    this.prevQuat.copy(snap ? this.curQuat.set(q.x, q.y, q.z, q.w) : this.curQuat);
    this.curPos.set(t.x, t.y, t.z);
    this.curQuat.set(q.x, q.y, q.z, q.w);
  }

  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const cap = this.settings.fpsCap;
    if (cap && now - this.last < 1000 / cap - 2) return;
    const real = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    if (this.lost) return;
    const dt = Math.min(real, 0.1);

    const input = this.input.read();
    if (!this.paused) {
      if (this.sim.session.phase === 'running') this.sim.session.telemetry.wallTime += real;
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= STEP && steps < MAX_STEPS) {
        this.sim.step(this.options.demo ? autopilot(this.sim) : input);
        this.syncTransforms();
        this.accumulator -= STEP;
        steps++;
        this.handleEvents();
      }
      if (steps === MAX_STEPS) this.accumulator = 0;
      this.replayTime = this.sim.session.phase === 'countdown' ? 0 : this.replayTime + steps * STEP;
    }
    this.render(dt, now, input);
    this.adapt(real);
  };

  private render(dt: number, now: number, input: { throttle: number; brake: number }) {
    const v = this.sim.vehicle;
    const alpha = Math.min(1, this.accumulator / STEP);
    const pos = this.prevPos.clone().lerp(this.curPos, alpha);
    const quat = this.prevQuat.clone().slerp(this.curQuat, alpha);
    this.car.group.position.copy(pos);
    this.car.group.quaternion.copy(quat);
    v.wheels.forEach((w, i) => {
      const mesh = this.car.wheels[i];
      // Extensión de la suspensión = longitud de rayo menos compresión y radio.
      const drop = w.contact ? 0.34 - w.compression : 0.34;
      mesh.position.set(w.local.x * 1.09, w.local.y - drop, w.local.z);
      mesh.rotation.set(w.spin % (Math.PI * 2), w.steerAngle, 0);
    });
    this.car.brakeLights.color.set(input.brake > 0 ? '#ff2a1a' : '#5a0d0d');

    if (this.ghost) {
      const f = this.replayTime * REPLAY_HZ;
      const i = Math.min(this.ghost.frames.length - 2, Math.floor(f));
      const a = this.ghost.frames[i];
      const b = this.ghost.frames[i + 1];
      const k = Math.min(1, f - i);
      const g = this.ghost.mesh;
      g.group.position.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
      g.group.quaternion.set(a.qx, a.qy, a.qz, a.qw).normalize().slerp(new THREE.Quaternion(b.qx, b.qy, b.qz, b.qw).normalize(), k);
      g.wheels.forEach((w, n) => {
        const local = v.wheels[n].local;
        w.position.set(local.x * 1.09, local.y - 0.22, local.z);
      });
      g.group.visible = g.group.position.distanceTo(pos) > 3.5;
    }

    const lv = v.body.linvel();
    this.chase.update(dt, pos, quat, Math.max(0, v.speed), new THREE.Vector3(lv.x, lv.y, lv.z), (x, z) => this.data.terrain.height(Math.round(x / 4) * 4, Math.round(z / 4) * 4));
    this.sun.position.set(pos.x + 40, pos.y + 70, pos.z + 25);
    this.sun.target.position.copy(pos);
    this.stage.update(this.chase.camera.position);
    this.updateDust(dt, pos);
    this.renderer.render(this.scene, this.chase.camera);

    if (!this.paused) {
      const phase = this.sim.session.phase;
      if (phase === 'countdown') {
        const n = Math.ceil(this.sim.session.countdown);
        if (n < this.beeped) {
          this.beeped = n;
          this.audio.beep(false);
        }
      }
      const note = this.copilot.update(this.sim.session.s, v.speed);
      if (note && phase !== 'finished') this.voice.say(noteSpeech(note));
      const crowdS = [this.data.track.startS, this.data.track.finishS];
      const crowd = Math.max(0, 1 - Math.min(...crowdS.map((c) => Math.abs(c - this.sim.session.s))) / 70);
      this.audio.update({ rpm: v.rpm, throttle: input.throttle, speed: Math.abs(v.speed), skid: v.skid, gear: v.gear, crowd });
    }

    this.hudTimer += dt;
    if (this.hudTimer >= 1 / 20 || this.sim.session.phase === 'countdown') {
      this.hudTimer = 0;
      this.publishHud(now);
    }
  }

  private publishHud(now: number) {
    const s = this.sim.session;
    const v = this.sim.vehicle;
    const track = this.data.track;
    useHud.setState({
      phase: s.phase,
      countdown: s.countdown,
      time: s.driveTime,
      penalty: s.penaltyTime,
      speed: Math.abs(v.speed) * 3.6,
      gear: v.gear,
      rpm: v.rpm,
      progress: s.progress,
      remaining: Math.max(0, track.finishS - s.s),
      notes: this.copilot.upcoming(s.s).map((note) => ({ note, distance: Math.max(0, note.s - s.s) })),
      delta: this.delta,
      message: this.message && this.message.until > now ? this.message.text : null,
    });
  }

  private updateDust(dt: number, pos: THREE.Vector3) {
    const v = this.sim.vehicle;
    const attr = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
    const N = attr.count;
    const wet = this.settings.condition === 'mojado';
    if (!this.paused && Math.abs(v.speed) > 4) {
      for (let w = 2; w < 4; w++) {
        const wheel = v.wheels[w];
        if (!wheel.contact || !(wheel.surface !== 'asfalto' || wheel.slip > 0.45 || (wet && Math.abs(v.speed) > 12))) continue;
        const local = new THREE.Vector3(wheel.local.x, wheel.local.y - 0.25, wheel.local.z - 0.4).applyQuaternion(this.curQuat).add(pos);
        const i = this.dustNext++ % N;
        attr.setXYZ(i, local.x + (Math.random() - 0.5) * 0.5, local.y, local.z + (Math.random() - 0.5) * 0.5);
        this.dustData.set([(Math.random() - 0.5) * 1.5, 0.6 + Math.random(), (Math.random() - 0.5) * 1.5, 0.7], i * 4);
      }
    }
    for (let i = 0; i < N; i++) {
      const life = this.dustData[i * 4 + 3];
      if (life <= 0) continue;
      this.dustData[i * 4 + 3] = life - dt;
      if (life - dt <= 0) attr.setXYZ(i, 0, -9999, 0);
      else attr.setXYZ(i, attr.getX(i) + this.dustData[i * 4] * dt, attr.getY(i) + this.dustData[i * 4 + 1] * dt, attr.getZ(i) + this.dustData[i * 4 + 2] * dt);
    }
    attr.needsUpdate = true;
  }

  /** Calidad automática: si no se llega a ~40 FPS, baja la resolución de dibujo. */
  private adapt(real: number) {
    if (this.settings.quality !== 'auto' || this.paused) return;
    this.frameTimes.push(real);
    if (this.frameTimes.length < 90) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes = [];
    const max = Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio);
    const next = avg > 1 / 40 ? Math.max(0.6, this.pixelRatio - 0.2) : avg < 1 / 55 ? Math.min(max, this.pixelRatio + 0.1) : this.pixelRatio;
    if (next !== this.pixelRatio) {
      this.pixelRatio = next;
      this.renderer.setPixelRatio(next);
      this.resize();
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.cleanups.forEach((c) => c());
    this.resizeObserver?.disconnect();
    this.input.detach();
    this.voice.stop();
    this.audio.dispose();
    this.stage?.dispose();
    this.car?.dispose();
    this.ghost?.mesh.dispose();
    this.sim?.dispose();
    this.renderer?.dispose();
  }
}

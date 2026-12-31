import * as THREE from 'three';
import { getCar, type CarSpec } from '../../data/cars';
import { getStage } from '../../data/stages';
import { useHud, initialHud } from '../../stores/hud';
import { ASSIST, useSettings, type Settings } from '../../stores/settings';
import { validateResult } from '../../systems/anti-cheat/validate';
import { recordAttempt } from '../../systems/persistence/record';
import { storage, type Ghost } from '../../systems/persistence/storage';
import { markOfficialStarted, setOfficial, type OfficialAttempt } from '../../systems/online/official';
import { useOnline } from '../../systems/online/session';
import { syncPending } from '../../systems/online/sync';
import { AudioEngine } from '../audio/audioEngine';
import { CrowdVoices } from '../audio/crowdVoices';
import { ChaseCamera, CAMERA_MODES } from '../cameras/chaseCamera';
import { InputManager, type Action } from '../controls/input';
import { buildPaceNotes, Copilot } from '../copiloto/pacenotes';
import { notePhrases } from '../copiloto/phrases';
import { CopilotVoice } from '../copiloto/voice';
import { decodeReplay, REPLAY_HZ, type Frame } from '../replay/recorder';
import { fetchStageFiles } from '../stages/files';
import { environmentMap } from '../world/sky';
import { loadPlants } from '../world/billboard';
import { crowdFocus } from '../world/crowd';
import { plantsIn } from '../world/vegetation';
import { buildStageScene, loadStageAssets, type StageAssets, type StageScene } from '../world/stageScene';
import { WHEEL_OUT } from '../vehicles/vehicleSim';
import { Headlights } from '../vehicles/headlights';
import { createCarMesh, type CarMesh } from '../vehicles/carModel';
import { autopilot } from './autopilot';
import { Effects } from './effects';
import { Rain } from './rain';
import { SceneRenderer } from './renderer';
import { Governor } from './governor';
import { detectQuality, QUALITY, type Quality } from './quality';
import { STEP } from './session';
import { Simulation } from './simulation';
import { buildStageData, cachedStage, initPhysics, type StageData } from './world';

export interface GameOptions {
  stageId: string;
  /** Demostración: conduce el piloto automático y no se guarda nada. */
  demo?: boolean;
  /** Metros que el piloto automático avanza antes de empezar a dibujar (solo demo). */
  skip?: number;
  /** Intento de campeonato: fija coche, carretera y neumáticos, y no se puede repetir. */
  official?: OfficialAttempt | null;
}

const MAX_STEPS = 12;
/** Solo en compilaciones de prueba (tests/e2e/online.mjs): conduce el piloto automático en una carrera normal. */
const TEST_DRIVER = import.meta.env.VITE_TEST_DRIVER === '1';

export class Game {
  private renderer!: SceneRenderer;
  private readonly scene = new THREE.Scene();
  /** Polvo y humo: se dibujan al final, cuando el fondo ya está puesto. */
  private readonly effectScene = new THREE.Scene();
  private readonly chase = new ChaseCamera();
  private readonly input = new InputManager();
  private readonly audio = new AudioEngine();
  private readonly voice = new CopilotVoice(this.audio);
  private crowd!: CrowdVoices;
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
  private headlights: Headlights | null = null;
  private rain: Rain | null = null;
  private effects!: Effects;
  private assets!: StageAssets;
  private clock = 0;
  private spectators: { x: number; z: number }[] = [];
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
  private governor!: Governor;
  private readonly cleanups: (() => void)[] = [];

  constructor(private readonly canvas: HTMLCanvasElement, private readonly options: GameOptions) {}

  async start() {
    useHud.setState(initialHud, true);
    const { official } = this.options;
    this.settings = { ...useSettings.getState(), ...(official && { carId: official.carId, condition: official.condition, tyre: official.tyre, hour: 'dia' as const }) };
    await initPhysics();
    await document.fonts?.load('italic 800 80px "Barlow Condensed"').catch(() => {});
    if (this.disposed) return;
    const s = this.settings;
    this.quality = QUALITY[s.quality === 'auto' ? detectQuality() : s.quality];
    const def = getStage(this.options.stageId);
    const files = cachedStage(def.id)?.track.files ?? (await fetchStageFiles(def.id));
    const assets = await loadStageAssets(def.id, files.meta.fondo, s.condition, s.hour, this.quality);
    if (this.disposed) return;
    this.assets = assets;
    // Deja que se pinte el aviso de carga antes de generar el mundo.
    await new Promise((done) => setTimeout(done, 30));
    if (this.disposed) return;
    this.data = cachedStage(def.id) ?? buildStageData(def, files);
    assets.plants = await loadPlants(plantsIn(this.data.props), this.quality);
    if (this.disposed) return;
    this.spectators = this.data.props.filter((p) => p.kind === 'persona');
    this.renderer = new SceneRenderer(this.canvas, this.quality);
    const max = this.renderer.pixelRatio;
    this.governor = new Governor(max, Math.min(max, this.quality.minPixelRatio));
    this.carSpec = getCar(s.carId);
    this.sim = new Simulation({ data: this.data, car: this.carSpec, condition: s.condition, tyre: s.tyre, automatic: this.options.demo ? true : s.automatic, assist: this.options.demo ? undefined : ASSIST[s.assist] });
    this.buildScene();
    this.copilot = new Copilot(buildPaceNotes(this.data.track));
    this.audio.car = this.carSpec;
    this.voice.enabled = s.voice && !s.muted;
    this.voice.volume = s.voiceVolume;
    this.crowd = new CrowdVoices(this.audio, this.data.props, assets.people.length, s.player);
    this.crowd.enabled = s.crowd && !s.muted && s.volume > 0;
    if (this.crowd.enabled) this.crowd.load().catch((e: unknown) => console.warn('Voces del público no disponibles', e));
    this.audio.start();
    this.audio.setVolume(s.muted ? 0 : s.volume, s.muted ? 0 : s.voiceVolume);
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

    if ((this.options.demo || TEST_DRIVER) && this.options.skip) this.fastForward(this.options.skip);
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
    this.stage = buildStageScene(this.data, this.assets, this.quality, s.condition, s.hour);
    const atm = this.stage.atmosphere;
    this.renderer.gl.toneMappingExposure = atm.exposure;
    this.scene.add(this.stage.group, this.chase.camera);
    this.scene.fog = new THREE.FogExp2(atm.fogColor, atm.fogDensity);
    this.scene.environment = environmentMap(this.renderer.gl, atm, s.condition, this.assets.lib.tex[atm.sky.image]);
    this.scene.environmentIntensity = atm.skyIntensity;
    this.scene.add(new THREE.HemisphereLight(atm.ambientColor, '#6d5a42', atm.ambient * 0.7));
    this.sun = new THREE.DirectionalLight(atm.sunColor, atm.sunIntensity);
    // De noche las sombras que cuentan son las de los faros.
    if (this.quality.shadows && !atm.night) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.setScalar(this.quality.shadowSize);
      const c = this.sun.shadow.camera;
      const r = this.quality.shadowRange;
      c.left = c.bottom = -r;
      c.right = c.top = r;
      c.near = 1;
      c.far = 420;
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.35;
    }
    this.scene.add(this.sun, this.sun.target);
    this.renderer.setup(this.scene, this.chase.camera, this.stage.backdrop, this.effectScene);

    this.car = createCarMesh(this.carSpec, s.looks[this.carSpec.id], false, this.quality.name === 'bajo' ? 0.5 : 1);
    this.scene.add(this.car.group);
    if (atm.night) {
      this.headlights = new Headlights(this.quality, 2.15);
      this.headlights.attach(this.car.group);
    }

    const ghost = s.ghost && !this.options.demo ? storage.ghost(this.options.stageId, s.condition) : null;
    if (ghost) {
      const frames = decodeReplay(ghost.replay);
      if (frames.length) {
        const mesh = createCarMesh(getCar(ghost.carId), s.looks[ghost.carId], true);
        this.ghost = { data: ghost, frames, mesh };
        this.scene.add(mesh.group);
      }
    }

    this.effects = new Effects(s.condition === 'mojado', this.quality.name === 'bajo' ? 40 : 140, atm.night ? 0.07 : s.hour === 'tarde' ? 0.7 : 1);
    this.effectScene.add(this.effects.group);
    this.effectScene.fog = this.scene.fog;
    if (s.condition === 'mojado') {
      this.rain = new Rain({ bajo: 1200, medio: 2600, alto: 4500 }[this.quality.name], atm.night, new THREE.Color('#c3ccd6').multiplyScalar(s.hour === 'tarde' ? 0.55 : 1));
      this.effectScene.add(this.rain.mesh);
    }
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
    this.chase.resize(w / h);
    this.renderer.resize(w, h);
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
      this.governor.settle();
    }
    this.input.clear();
    useHud.setState({ paused });
  }

  restart() {
    if (this.options.official) return;
    this.sim.reset();
    this.copilot.reset();
    this.chase.reset();
    this.voice.stop();
    this.message = null;
    this.delta = null;
    this.beeped = 4;
    this.accumulator = 0;
    this.replayTime = 0;
    this.effects.reset();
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
        if (this.options.official) markOfficialStarted();
        this.audio.beep(true);
        this.say('¡YA!', 1);
      } else if (e.type === 'impact') {
        this.audio.impact(e.strength);
        this.chase.bump(0.25 + e.strength);
        if (e.strength > 0.15) this.crowd.impact(this.clock);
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
    const { official } = this.options;
    const me = useOnline.getState();
    const online = official
      ? { userId: official.userId, groupId: official.groupId, attemptId: official.attemptId }
      : me.status === 'dentro' && me.groupId ? { userId: me.userId, groupId: me.groupId } : undefined;
    const outcome = recordAttempt(storage, r, check, {
      player: s.player, stageId, carId: this.carSpec.id, condition: s.condition, tyre: s.tyre, automatic: s.automatic, online,
    }, this.sim.recorder.encode(), demo);
    this.audio.beep(true);
    this.voice.say(['Meta']);
    useHud.setState({ result: { ...outcome, demo } });
    if (official) setOfficial(null);
    if (!demo && online) void syncPending(outcome.record);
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
        this.sim.step(this.options.demo || TEST_DRIVER ? autopilot(this.sim) : input);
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
      mesh.position.set(w.local.x * WHEEL_OUT, w.local.y - drop, w.local.z);
      mesh.rotation.set(w.spin % (Math.PI * 2), w.steerAngle, 0);
    });
    this.car.setBrake(input.brake > 0);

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
        w.position.set(local.x * WHEEL_OUT, local.y - 0.22, local.z);
      });
      g.group.visible = g.group.position.distanceTo(pos) > 3.5;
    }

    const lv = v.body.linvel();
    this.chase.update(dt, pos, quat, Math.max(0, v.speed), new THREE.Vector3(lv.x, lv.y, lv.z), (x, z) => this.data.terrain.height(x, z));
    this.placeSun(pos);
    crowdFocus.value.copy(pos);
    if (!this.paused) this.clock += dt;
    this.stage.update(this.chase.camera.position, this.clock, this.governor.detail.reach);
    this.rain?.update(this.clock, this.chase.camera.position, new THREE.Vector3(lv.x, lv.y, lv.z), pos, new THREE.Vector3(0, -0.04, 1).applyQuaternion(quat));
    this.effects.update(this.paused ? 0 : dt, v, pos, quat, !this.paused);
    this.renderer.render(this.scene, this.chase.camera, this.stage.backdrop, this.effectScene, Math.abs(v.speed));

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
      if (note && phase !== 'finished') this.voice.say(notePhrases(note));
      const crowd = this.crowdNear(pos);
      const { position } = this.chase.camera;
      this.audio.listen(position, this.chase.camera.getWorldDirection(new THREE.Vector3()));
      this.crowd.update(this.clock, { phase, position: pos, velocity: new THREE.Vector3(lv.x, lv.y, lv.z), speed: Math.abs(v.speed), skid: v.skid });
      const gravel = v.wheels.filter((w) => w.contact && w.surface !== 'asfalto').length / 4;
      this.audio.update({ rpm: v.rpm, throttle: input.throttle, speed: Math.abs(v.speed), skid: v.skid, gear: v.gear, crowd, gravel, wet: this.settings.condition === 'mojado' });
    }

    this.hudTimer += dt;
    if (this.hudTimer >= 1 / 20 || this.sim.session.phase === 'countdown') {
      this.hudTimer = 0;
      this.publishHud(now);
    }
  }

  /** Bullicio del público según la gente que haya cerca (0-1). */
  private crowdNear(pos: THREE.Vector3) {
    let sum = 0;
    for (const p of this.spectators) sum += Math.max(0, 1 - Math.hypot(p.x - pos.x, p.z - pos.z) / 75);
    return Math.min(1, sum / 12);
  }

  private publishHud(now: number) {
    const s = this.sim.session;
    const v = this.sim.vehicle;
    const track = this.data.track;
    useHud.setState({
      phase: s.phase,
      x: this.curPos.x,
      z: this.curPos.z,
      countdown: s.countdown,
      time: s.driveTime,
      penalty: s.penaltyTime,
      speed: Math.abs(v.speed) * 3.6,
      gear: v.gear,
      rpm: v.rpm,
      boost: this.carSpec.turbo ? v.boost : 0,
      splitMarks: s.checkpoints.slice(0, -1).map((c) => (c - track.startS) / (track.finishS - track.startS)),
      progress: s.progress,
      remaining: Math.max(0, track.finishS - s.s),
      notes: this.copilot.upcoming(s.s).map((note) => ({ note, distance: Math.max(0, note.s - s.s) })),
      delta: this.delta,
      message: this.message && this.message.until > now ? this.message.text : null,
    });
  }

  /** La sombra sigue al coche, ajustada a la rejilla del mapa para que no tiemble. */
  private placeSun(pos: THREE.Vector3) {
    const dir = this.stage.atmosphere.sunDir;
    const texel = (this.quality.shadowRange * 2) / this.quality.shadowSize;
    const ahead = this.sim.vehicle.forward;
    const target = this.sun.target.position.set(
      pos.x + ahead.x * this.quality.shadowRange * 0.55, pos.y, pos.z + ahead.z * this.quality.shadowRange * 0.55,
    );
    const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    const up = dir.clone().cross(right);
    target.addScaledVector(right, Math.round(target.dot(right) / texel) * texel - target.dot(right));
    target.addScaledVector(up, Math.round(target.dot(up) / texel) * texel - target.dot(up));
    this.sun.position.copy(target).addScaledVector(dir, 220);
  }

  private adapt(real: number) {
    if (this.settings.quality !== 'auto' || this.settings.fpsCap || this.paused || !this.governor.frame(real)) return;
    const { ratio } = this.governor.detail;
    if (ratio === this.renderer.pixelRatio) return;
    this.renderer.setPixelRatio(ratio);
    this.resize();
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
    this.effects?.dispose();
    this.rain?.dispose();
    this.headlights?.dispose();
    this.scene.environment?.dispose();
    this.car?.dispose();
    this.ghost?.mesh.dispose();
    this.sim?.dispose();
    this.renderer?.dispose();
  }
}

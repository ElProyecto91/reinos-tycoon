import { keepAwake } from '../../app/awake';
import * as THREE from 'three';
import { getCar, type CarSpec } from '../../data/cars';
import { upgraded } from '../../data/cars/upgrades';
import { getStage } from '../../data/stages';
import { useHud, initialHud } from '../../stores/hud';
import { loadProgress, noteRun } from '../../systems/progress/achievements';
import { assistFor, crewLook, useSettings, type Settings } from '../../stores/settings';
import { validateResult, type Validation } from '../../systems/anti-cheat/validate';
import { recordAttempt } from '../../systems/persistence/record';
import { storage, type Ghost } from '../../systems/persistence/storage';
import { markOfficialStarted, setOfficial, type OfficialAttempt } from '../../systems/online/official';
import { useOnline } from '../../systems/online/session';
import { syncPending } from '../../systems/online/sync';
import { AudioEngine } from '../audio/audioEngine';
import { CrowdVoices } from '../audio/crowdVoices';
import { Passing } from '../audio/passing';
import { ChaseCamera, rush } from '../cameras/chaseCamera';
import { CAMERA_NAMES } from '../cameras/modes';
import { InputManager, type Action } from '../controls/input';
import { buildPaceNotes, Copilot } from '../copiloto/pacenotes';
import { notePhrases } from '../copiloto/phrases';
import { CopilotVoice } from '../copiloto/voice';
import { tr } from '../../i18n';
import { Director, REPLAY_CAMERAS, type ReplayCamera } from '../cameras/director';
import { pack, unpack } from '../replay/pack';
import { ReplayPath } from '../replay/path';
import { Field, standings, type Entrant } from '../replay/field';
import { loadStage } from '../stages/files';
import type { Condition } from '../physics/surfaces';
import type { Hour } from '../world/hours';
import { AIR_LIGHT } from '../world/hours';
import { environmentMap, fogAt } from '../world/sky';
import { loadPlants } from '../world/billboard';
import { crowdFocus } from '../world/crowd';
import { Drone } from '../world/drone';
import { plantsIn } from '../world/vegetation';
import { buildStageScene, dressStage, loadStageAssets, type Scenery, type StageAssets, type StageScene } from '../world/stageScene';
import { WHEEL_OUT } from '../vehicles/vehicleSim';
import { Headlights } from '../vehicles/headlights';
import { DAMAGE, fromPercent, PART_NAMES, STAGE_NAMES, wearStage, toPercent, type RetireCause, type Wear } from '../vehicles/damage';
import { createCarMesh, showWear, type CarLook, type CarMesh } from '../vehicles/carModel';
import { autopilot } from './autopilot';
import { Effects } from './effects';
import { Motes } from './motes';
import { Rain } from './rain';
import { SceneRenderer } from './renderer';
import { Governor } from './governor';
import { Meter } from './meter';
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
  /** Mide el rendimiento durante estos segundos, con el piloto automático dando vueltas (solo demo). */
  measure?: number;
  /** Intento de campeonato: fija coche, carretera y neumáticos, y no se puede repetir. */
  official?: OfficialAttempt | null;
  /** Solo ver una carrera grabada, propia o de otro piloto. */
  replay?: { data: string; carId: string; look: CarLook; condition: Condition; hour: Hour; /** Una jornada de liga entera: todos a la vez, y a quién se sigue al empezar. */ field?: Entrant[]; follow?: string } | null;
}

/** Segundos de plano de meta antes de enseñar los resultados. */
const FINISH_SHOT = 3.6;

const MAX_STEPS = 12;
/** Solo en compilaciones de prueba (tests/e2e/online.mjs): conduce el piloto automático en una carrera normal. */
const TEST_DRIVER = import.meta.env.VITE_TEST_DRIVER === '1';

/** La subida al coche se ve una vez por sesión: a la tercera carrera seguida sobraría. */
let boarded = false;

export class Game {
  private renderer!: SceneRenderer;
  private readonly scene = new THREE.Scene();
  /** Polvo y humo: se dibujan al final, cuando el fondo ya está puesto. */
  private readonly effectScene = new THREE.Scene();
  private readonly chase = new ChaseCamera();
  private readonly input = new InputManager(useSettings.getState().binds);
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
  private dented = false;
  private ghost: { data: Ghost; path: ReplayPath; mesh: CarMesh; name: string | null } | null = null;
  private director!: Director;
  private replay: { path: ReplayPath; duration: number; time: number; speed: number; playing: boolean; camera: ReplayCamera; /** Velocidad del coche en ese momento (m/s), también en pausa. */ pace: number } | null = null;
  /** Los demás coches de una repetición conjunta, y a quién sigue la cámara. */
  private field: Field | null = null;
  private followed = '';
  /** Llegada: segundos desde que cruzó la meta y resultado que falta por enseñar. */
  private arrival: { time: number; result: NonNullable<ReturnType<typeof useHud.getState>['result']> | null } | null = null;
  /** El plano de presentación solo se ve la primera vez: al reiniciar se quiere correr ya. */
  private introduced = false;
  /** Segundo de la subida al coche, antes de la primera cuenta atrás. */
  private boarding: number | null = null;
  /** Grabación que se ve en la repetición (incluye lo rodado tras la meta). */
  private film = '';
  private sun!: THREE.DirectionalLight;
  private headlights: Headlights | null = null;
  private drone!: Drone;
  private rain: Rain | null = null;
  private effects!: Effects;
  private assets!: StageAssets;
  private scenery!: Scenery;
  private clock = 0;
  private motes: Motes | null = null;
  private passing!: Passing;
  private spectators: { x: number; z: number }[] = [];
  private raf = 0;
  private last = 0;
  private accumulator = 0;
  /** Recorrido de cada muelle en el fotograma anterior. */
  private springs: number[] = [];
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
  /** Cambiar el tamaño borra el lienzo: solo se hace justo antes de dibujar (si no, un fotograma sale en negro). */
  private stale = false;
  private readonly crewPose = { steer: 0, nod: 0 };
  /** Suciedad que lleva encima el coche (0-1). */
  private grime = 0.04;
  /** Alcance del decorado que se ve; sigue poco a poco al que pide el ajuste automático. */
  private reach = 1;
  private governor!: Governor;
  private meter: Meter | null = null;
  private readonly cleanups: (() => void)[] = [];

  constructor(private readonly canvas: HTMLCanvasElement, private readonly options: GameOptions) {}

  async start() {
    useHud.setState(initialHud, true);
    const { official, replay } = this.options;
    this.settings = { ...useSettings.getState(), ...(official && { carId: official.carId, condition: official.condition, tyre: official.tyre, hour: official.hour ?? 'dia', damage: official.damage ?? 'no' }),
      ...(replay && { carId: replay.carId, condition: replay.condition, hour: replay.hour }) };
    await initPhysics();
    await document.fonts?.load('italic 800 80px "Barlow Condensed"').catch(() => {});
    if (this.disposed) return;
    const s = this.settings;
    this.quality = QUALITY[s.quality === 'auto' ? detectQuality() : s.quality];
    const def = getStage(this.options.stageId);
    const files = cachedStage(def.id)?.track.files ?? (await loadStage(def));
    const assets = await loadStageAssets(def.base ?? def.id, files.meta.fondo, s.condition, s.hour, this.quality);
    if (this.disposed) return;
    this.assets = assets;
    // Deja que se pinte el aviso de carga antes de generar el mundo.
    await new Promise((done) => setTimeout(done, 30));
    if (this.disposed) return;
    this.data = cachedStage(def.id) ?? buildStageData(def, files);
    this.scenery = dressStage(this.data);
    assets.plants = await loadPlants(plantsIn(this.scenery.plants), this.quality);
    if (this.disposed) return;
    this.passing = new Passing(this.data);
    this.spectators = this.data.props.filter((p) => p.kind === 'persona');
    this.renderer = new SceneRenderer(this.canvas, this.quality);
    const max = this.renderer.pixelRatio;
    this.governor = new Governor(max, Math.min(max, this.quality.minPixelRatio));
    this.carSpec = upgraded(getCar(s.carId), official?.upgrades);
    this.sim = new Simulation({ data: this.data, car: this.carSpec, condition: s.condition, tyre: s.tyre, automatic: this.options.demo ? true : s.automatic, assist: this.options.demo ? undefined : assistFor(s.assist, !!official), damage: DAMAGE[s.damage], wear: this.startWear(), retire: this.options.official?.retire });
    const rival = replay || this.options.demo ? null : storage.rival(def.id, s.condition);
    const ghost = rival?.ghost ?? (s.ghost && !replay && !this.options.demo ? storage.ghost(def.id, s.condition) : null);
    const run = ghost && (await unpack(ghost.replay).catch(() => ''));
    const film = replay && (await unpack(replay.data).catch(() => ''));
    const mates = await Promise.all((replay?.field ?? []).map(async (e) => ({ ...e, data: await unpack(e.data).catch(() => '') })));
    if (this.disposed) return;
    this.buildScene();
    this.director = new Director(this.chase.camera, this.data);
    if (ghost && run) this.addGhost(ghost, run, rival?.name ?? null, rival?.look ?? s.looks[ghost.carId]);
    this.copilot = new Copilot(buildPaceNotes(this.data.track));
    this.audio.car = this.carSpec;
    this.voice.enabled = s.voice && !s.muted;
    this.voice.volume = s.voiceVolume;
    this.crowd = new CrowdVoices(this.audio, this.data.props, assets.people.people.length, s.player);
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
      if (document.hidden) this.setPaused(true, true);
    });
    this.cleanups.push(keepAwake());
    this.listen(this.canvas, 'webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      this.setPaused(true, true);
      useHud.setState({ contextLost: true });
    });
    this.listen(this.canvas, 'webglcontextrestored', () => {
      this.lost = false;
      useHud.setState({ contextLost: false });
    });
    this.resizeObserver = new ResizeObserver(() => (this.stale = true));
    this.resizeObserver.observe(this.canvas);
    this.resize();

    if (this.options.demo && this.options.measure) {
      this.meter = new Meter(this.options.measure);
      this.renderer.count();
    }
    if ((this.options.demo || TEST_DRIVER) && this.options.skip) this.fastForward(this.options.skip);
    if (replay) {
      if (!film) throw new Error('repetición vacía');
      this.sim.step(); // deja listas las consultas de suelo
      this.film = film;
      if (mates.length) {
        this.field = new Field(mates, this.data.track, this.scene, this.effectScene, this.quality.name === 'bajo' ? 0.5 : 1);
        this.followed = this.field.get(replay.follow ?? '')?.id ?? this.field.runs[0]?.id ?? '';
      }
      this.playReplay();
    }
    this.syncTransforms(true);
    if (this.settings.boarding && !boarded && !replay && !this.options.demo && !this.options.skip) {
      // Hace falta el modelo de la tripulación; si tarda, se sale sin ella.
      for (let i = 0; i < 30 && !this.car.crew; i++) await new Promise((r) => setTimeout(r, 100));
      if (this.disposed) return;
      if (this.car.board(0)) {
        this.boarding = 0;
        this.chase.closeup = true;
        this.listen(window, 'keydown', () => this.endBoarding());
      }
    }
    if (!replay && !this.options.demo) boarded = true;
    this.last = performance.now();
    this.loop(this.last);
  }

  /** Avanza la subida: puerta, casco, cinturón y notas, con sus ruidos. */
  private stepBoarding(dt: number) {
    const { crew } = this.car;
    if (this.boarding === null || !crew) return;
    const from = this.boarding;
    this.boarding += dt;
    for (const what of ['portazo', 'casco', 'cierre', 'hoja'] as const) if (from < crew.moments[what] && this.boarding >= crew.moments[what]) this.audio.foley(what);
    if (this.boarding >= crew.boardTime) this.endBoarding();
    else this.car.board(this.boarding, this.stage.atmosphere.night ? 0.16 : 0.05);
  }

  /** Termina (o se salta) la subida y empieza la cuenta atrás. */
  endBoarding() {
    if (this.boarding === null || this.paused) return;
    this.boarding = null;
    this.car.board(null);
    this.chase.closeup = false;
    this.chase.reset();
    this.director.cut();
  }

  private listen(target: EventTarget, type: string, fn: (e: Event) => void) {
    target.addEventListener(type, fn);
    this.cleanups.push(() => target.removeEventListener(type, fn));
  }

  /** En campeonato el coche sale como quedó tras la asistencia; si no, siempre nuevo. */
  private startWear(): Wear {
    return fromPercent(this.options.official?.wear);
  }

  private addGhost(data: Ghost, replay: string, name: string | null, look: CarLook) {
    const path = new ReplayPath(replay, this.data.track);
    if (path.frames.length < 2) return;
    const mesh = createCarMesh(getCar(data.carId), look, true);
    this.ghost = { data, path, mesh, name };
    this.scene.add(mesh.group);
  }

  /** Empieza la repetición de la carrera que se acaba de correr (o de la que se ha pedido ver). */
  playReplay() {
    const path = this.field?.get(this.followed)?.path ?? new ReplayPath((this.film ||= this.sim.recorder.encode()), this.data.track);
    if (path.frames.length < 2) return;
    this.stage.furniture.reset();
    this.replay = { path, duration: this.field?.duration ?? path.duration, time: 0, speed: 1, playing: true, camera: 'tv', pace: 0 };
    this.arrival = null;
    this.message = null;
    this.voice.stop();
    this.effects.reset();
    this.director.cut();
    this.audio.resume();
    this.last = performance.now();
  }

  replayControl(patch: { time?: number; speed?: number; playing?: boolean; camera?: ReplayCamera; follow?: string }) {
    const r = this.replay;
    if (!r) return;
    if (patch.follow !== undefined) return this.follow(patch.follow);
    if (patch.time !== undefined) {
      this.effects.reset();
      this.stage.furniture.reset();
      this.director.cut();
      this.chase.reset();
    } else if (patch.playing && r.time >= r.duration) r.time = 0;
    Object.assign(r, patch);
    r.time = Math.min(r.duration, Math.max(0, r.time));
  }

  /** La cámara, el sonido y el polvo pasan a otro coche, como un corte de realización. */
  private follow(id: string) {
    const to = this.field?.get(id);
    if (!to || !this.replay || id === this.followed) return;
    this.followed = id;
    this.replay.path = to.path;
    this.carSpec = getCar(to.carId);
    const { config } = this.sim;
    this.sim.dispose();
    this.sim = new Simulation({ ...config, car: this.carSpec });
    this.sim.step();
    this.scene.remove(this.car.group);
    const old = this.car;
    this.newCar();
    this.headlights?.attach(this.car.group);
    old.dispose();
    this.audio.car = this.carSpec;
    this.effects.reset();
    this.stage.furniture.reset();
    this.director.cut();
    this.chase.reset();
    this.last = performance.now();
  }

  /** Vuelve de la repetición a los resultados. */
  endReplay() {
    if (!this.replay || this.options.replay) return;
    this.replayControl({ time: this.replay.duration, playing: false });
    this.stepReplay(0); // el coche vuelve a donde se paró
    this.replay = null;
    this.arrival = { time: FINISH_SHOT, result: null };
    this.syncTransforms(true);
    this.director.cut();
    this.chase.reset();
    useHud.setState({ replay: null });
  }

  /** Abolladuras con las que ya sale el coche. */
  private showWear() {
    showWear(this.car, this.sim.vehicle.damage.wear);
  }

  private look() {
    const { replay, official } = this.options;
    // En una liga mandan los detalles comprados en ella; fuera, los ganados jugando.
    return this.field?.get(this.followed)?.look ?? replay?.look ?? { ...crewLook(this.settings, this.carSpec.id), ...(official?.league && { extras: official.extras }) };
  }

  private newCar() {
    const detail = this.quality.name === 'bajo' ? 0.5 : 1;
    this.car = createCarMesh(this.carSpec, this.look(), false, detail);
    this.scene.add(this.car.group);
    this.chase.mounts = this.car.mounts;
    const { sunDir, sunIntensity, night } = this.stage.atmosphere;
    if (!this.quality.shadows && !night) this.car.setSun(sunDir, sunIntensity / (sunIntensity + 3.2));
    this.dented = false;
  }

  private buildScene() {
    const s = this.settings;
    this.stage = buildStageScene(this.data, this.scenery, this.assets, this.quality, s.condition, s.hour);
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

    this.newCar();
    this.drone = new Drone(this.data, this.quality.shadows && !atm.night);
    this.scene.add(this.drone.group);
    if (atm.night) {
      this.headlights = new Headlights(this.quality, 2.15);
      this.headlights.attach(this.car.group);
    }
    this.showWear();

    this.effects = new Effects(s.condition === 'mojado', this.quality.name === 'bajo' ? 40 : 140, AIR_LIGHT[s.hour]);
    this.effectScene.add(this.effects.group);
    this.effectScene.fog = this.scene.fog;
    if (s.condition === 'mojado') {
      this.rain = new Rain({ bajo: 1200, medio: 2600, alto: 4500 }[this.quality.name], atm.night, new THREE.Color('#c3ccd6').multiplyScalar(s.hour === 'noche' ? 1 : AIR_LIGHT[s.hour] ** 1.7));
      this.effectScene.add(this.rain.mesh);
    } else if (s.cameraShake) {
      this.motes = new Motes({ bajo: 140, medio: 260, alto: 420 }[this.quality.name], atm.night, new THREE.Color('#fff4dc').multiplyScalar(s.hour === 'noche' ? 1 : AIR_LIGHT[s.hour]));
      this.effectScene.add(this.motes.mesh);
    }
  }

  private fastForward(meters: number) {
    const goal = this.data.track.startS + meters;
    for (let i = 0; i < 120 * 400 && this.sim.session.s < goal && this.sim.session.phase !== 'finished'; i++) {
      this.sim.step(autopilot(this.sim));
    }
    this.grime += meters / 16000;
    while (this.copilot.update(this.sim.session.s, this.sim.vehicle.speed)) {
      // descarta las notas ya superadas
    }
    // En las pruebas la salida ya se ha dado: se apunta igual que en una carrera normal.
    if (this.options.official) markOfficialStarted(this.options.official);
    this.sim.events = [];
  }

  private resize() {
    this.stale = false;
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.chase.resize(w / h);
    this.renderer.resize(w, h);
  }

  action(a: Action) {
    if (this.replay) {
      if (a === 'pause') this.replayControl({ playing: !this.replay.playing });
      else if (a === 'camera') this.replayControl({ camera: REPLAY_CAMERAS[(REPLAY_CAMERAS.indexOf(this.replay.camera) + 1) % REPLAY_CAMERAS.length] });
      return;
    }
    if (a === 'pause') this.setPaused(!this.paused);
    else if (a === 'restart') this.restart();
    else if (a === 'recover' && !this.paused) this.sim.recover();
    else if (a === 'camera') {
      this.chase.next();
      this.say(tr`Cámara: ${tr(CAMERA_NAMES[this.chase.mode])}`, 1.2);
      useSettings.getState().set({ camera: this.chase.mode });
    }
  }

  press: InputManager['press'] = (b, p) => this.input.press(b, p);
  slide: InputManager['slide'] = (a, v) => this.input.slide(a, v);

  /** Solo en la carrera propia y si el móvil lo permite (iPhone no). */
  private buzz(ms: number) {
    if (!this.replay && !this.options.demo && useSettings.getState().vibration) navigator.vibrate?.(ms);
  }

  /** `cut`: no la pide quien juega, la impone el dispositivo. La primera se perdona. */
  setPaused(paused: boolean, cut = false) {
    if (this.replay) {
      // La repetición se detiene sola al salir de la pantalla; nada que marcar en la carrera.
      if (paused) this.replayControl({ playing: false });
      return;
    }
    if (this.paused === paused || (!paused && this.lost) || !this.sim) return;
    if (paused && this.sim.session.phase === 'finished') return;
    this.paused = paused;
    if (paused) {
      const { phase, telemetry } = this.sim.session;
      if (phase === 'running' && !(cut && telemetry.cuts++ === 0)) telemetry.pauses++;
      this.audio.suspend();
      this.voice.stop();
    } else {
      this.audio.resume();
      this.last = performance.now();
      this.governor.settle();
      this.meter?.settle();
    }
    this.input.clear();
    useHud.setState({ paused });
  }

  restart() {
    if (this.options.official || this.replay) return;
    this.arrival = null;
    this.introduced = true;
    this.film = '';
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
    this.stage.furniture.reset();
    this.grime = 0.04;
    if (this.dented) {
      // Chapa nueva: se descarta el coche abollado.
      this.scene.remove(this.car.group);
      const old = this.car;
      this.newCar();
      this.showWear();
      this.headlights?.attach(this.car.group);
      old.dispose();
    }
    useHud.setState({ ...initialHud, phase: 'countdown' }, true);
    this.paused = false;
    this.audio.resume();
    this.syncTransforms(true);
  }

  /** Lo que el coche tira a su paso: cae, suena y se nota en la mano, pero no lo frena. */
  private knock(dt: number, pos: THREE.Vector3, quat: THREE.Quaternion, lv: { x: number; z: number }) {
    if (!dt) return;
    const { furniture } = this.stage;
    const nose = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
    const loud = furniture.strike(pos.x, pos.y, pos.z, Math.atan2(nose.x, nose.z), lv.x, lv.z);
    furniture.update(dt);
    if (!loud) return;
    this.audio.impact(loud * 0.3);
    this.buzz(20 + 30 * loud);
    this.chase.bump(0.12 * loud);
  }

  private say(text: string, seconds = 2.2) {
    this.message = { text, until: performance.now() + seconds * 1000 };
  }

  private handleEvents() {
    for (const e of this.sim.events.splice(0)) {
      if (e.type === 'go') {
        if (this.options.official) markOfficialStarted(this.options.official);
        this.audio.beep(true);
        this.say(tr`¡YA!`, 1);
      } else if (e.type === 'impact') {
        this.audio.impact(e.strength);
        this.buzz(20 + 160 * e.strength);
        const { body } = this.sim.vehicle;
        if (Math.abs(this.sim.vehicle.speed) > 5) this.effects.strike(body.translation(), body.rotation(), body.linvel(), e.hit, e.strength);
        this.chase.bump(0.25 + e.strength);
        if (e.strength > 0.15) this.crowd.impact(this.clock);
        if (this.sim.config.damage && e.push > 0.4) {
          this.car.dent(e.hit.x, e.hit.z, e.hit.dx, e.hit.dz, Math.min(0.2, e.push * 0.02));
          this.dented = true;
        }
      } else if (e.type === 'damage') {
        this.car.wreck(this.sim.vehicle.damage.wear);
        this.dented = true;
        this.say(`${tr(PART_NAMES[e.part])}: ${tr(STAGE_NAMES[wearStage(this.sim.vehicle.damage.wear[e.part])])}`);
      } else if (e.type === 'penalty') {
        this.buzz(60);
        this.say(e.reason === 'recuperacion' ? tr`Recuperado · +${e.seconds} s` : tr`Recorte · +${e.seconds} s`);
        if (e.reason === 'recuperacion') this.chase.reset();
      } else if (e.type === 'split') {
        this.say(tr`Parcial ${e.index + 1}`, 2);
      } else if (e.type === 'finish') this.finish();
      else if (e.type === 'retire') this.finish(e.cause);
    }
  }

  private finish(retired?: RetireCause) {
    if (this.meter) return this.restart();
    const r = this.sim.session.result!;
    const s = this.settings;
    const stageId = this.options.stageId;
    const track = this.data.track;
    const check: Validation = retired ? { status: 'no_valido', flags: [] } : validateResult(r, this.carSpec, track.finishS - track.startS, this.sim.session.checkpoints.length + 1);
    const demo = !!this.options.demo;
    const { official } = this.options;
    const me = useOnline.getState();
    const online = official
      ? { userId: official.userId, groupId: official.groupId, attemptId: official.attemptId, ...(official.league && { league: official.league }) }
      : me.status === 'dentro' && me.groupId ? { userId: me.userId, groupId: me.groupId } : undefined;
    const recorded = this.sim.recorder.encode();
    const tape = official?.league && !retired ? this.sim.recording : '';
    // Antes de guardar esta carrera: la primera vez, el progreso se saca de lo ya corrido.
    const before = loadProgress();
    const outcome = recordAttempt(storage, r, check, {
      player: s.player, stageId, carId: this.carSpec.id, condition: s.condition, tyre: s.tyre, automatic: s.automatic, online, ...(retired && { retired }), ...(this.sim.config.damage && { wear: toPercent(this.sim.vehicle.damage.wear) }),
    }, recorded, demo);
    if (!retired) {
      this.audio.beep(true);
      this.voice.say(['Meta']);
    }
    const aids = assistFor(s.assist, !!official);
    const won = demo || retired || check.status === 'no_valido' ? [] : noteRun({
      stageId, carId: this.carSpec.id, wet: s.condition === 'mojado', hour: s.hour, penalties: r.penalties.length, automatic: s.automatic, unaided: aids === 0,
      improved: outcome.best !== null && r.total < outcome.best, unscathed: !!this.sim.config.damage && Object.values(this.sim.vehicle.damage.wear).every((w) => w < 0.01),
    }, before);
    this.arrival = { time: 0, result: { ...outcome, demo, won } };
    if (official) setOfficial(null);
    if (demo) return;
    const { record } = outcome;
    void Promise.all([pack(recorded), pack(tape)]).then(([data, inputs]) => {
      storage.shrinkGhost(stageId, s.condition, record.id, data);
      if (online && (record.status !== 'no_valido' || retired)) storage.keepReplay({ id: record.id, remoteId: official?.attemptId ?? record.id, userId: online.userId, data, look: this.look(), ...(official?.league && { league: true }), ...(inputs && { tape: inputs }) });
      if (online) void syncPending(record);
    });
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

    let input = this.input.read(dt, this.sim.vehicle.speed);
    if (this.replay) input = { ...input, ...this.stepReplay(dt) };
    else if (!this.paused) {
      if (this.sim.session.phase === 'running') this.sim.session.telemetry.wallTime += real;
      // Cámara lenta al cruzar la meta.
      this.accumulator += dt * (this.arrival ? 0.3 + 0.7 * Math.min(1, Math.max(0, this.arrival.time - 1.1) / 0.9) : 1);
      if (this.arrival) this.arrive(dt);
      this.stepBoarding(dt);
      let steps = 0;
      while (this.accumulator >= STEP && steps < MAX_STEPS) {
        const { countdown } = this.sim.session;
        this.sim.step(this.options.demo || (TEST_DRIVER && !input.steer) ? autopilot(this.sim) : input);
        // El coche se asienta mientras suben, pero la cuenta atrás espera.
        if (this.boarding !== null) this.sim.session.countdown = countdown;
        this.syncTransforms();
        this.accumulator -= STEP;
        steps++;
        this.handleEvents();
      }
      if (steps === MAX_STEPS) this.accumulator = 0;
      this.replayTime = this.sim.session.phase === 'countdown' ? 0 : this.replayTime + steps * STEP;
    }
    // Tras la meta conduce el juego: ni el gas del jugador suena ni se apagan las luces de freno.
    if (this.arrival && !this.replay) input = { ...input, throttle: 0, brake: this.sim.session.retired ? 0 : 1 };
    this.adapt(real);
    if (this.stale) this.resize();
    this.render(dt, now, input);
    if (this.meter && !this.paused) this.measure(real, (performance.now() - now) / 1000);
  };

  private measure(real: number, work: number) {
    const { calls, triangles } = this.renderer.load;
    const over = this.meter!.frame(real, work, calls, triangles);
    if (!over) return;
    const report = this.meter!.report();
    this.meter = null;
    this.setPaused(true);
    useHud.setState({ paused: false, meter: { ...report, quality: this.quality.name, ratio: this.renderer.pixelRatio, reach: this.governor.detail.reach, width: this.canvas.width, height: this.canvas.height, gpu: this.renderer.gpu } });
  }

  /** Avanza el plano de meta y, cuando termina, enseña los resultados. */
  private arrive(dt: number) {
    const a = this.arrival!;
    a.time += dt;
    if (a.result && a.time > FINISH_SHOT) {
      useHud.setState({ result: a.result });
      a.result = null;
    }
  }

  private stepReplay(dt: number): { throttle: number; brake: number } {
    const r = this.replay!;
    const step = r.playing ? dt * r.speed : 0;
    r.time = Math.min(r.duration, r.time + step);
    if (r.time >= r.duration) r.playing = false;
    const vel = new THREE.Vector3();
    const next = new THREE.Vector3();
    const later = new THREE.Quaternion();
    r.path.sample(r.time + 0.05, next, later);
    r.path.sample(r.time, this.curPos, this.curQuat, vel);
    r.pace = vel.length();
    this.sim.follow(r.path.distanceAt(r.time));
    // Giro en el mundo: lo que falta para la orientación de dentro de 50 ms.
    const turn = later.multiply(this.curQuat.clone().invert());
    const yaw = (2 * turn.y * Math.sign(turn.w || 1)) / 0.05;
    const pedals = this.sim.vehicle.mimic(this.curPos, this.curQuat, r.playing ? vel : vel.multiplyScalar(0.0001), yaw, step);
    this.prevPos.copy(this.curPos);
    this.prevQuat.copy(this.curQuat);
    this.accumulator = 0;
    this.replayTime = r.time;
    return pedals;
  }

  /** Elige el plano: salida, conducción, meta, resultados o repetición. */
  private direct(dt: number, pos: THREE.Vector3, quat: THREE.Quaternion, velocity: THREE.Vector3) {
    const { session } = this.sim;
    if (this.replay) {
      const { camera, path, time } = this.replay;
      if (camera === 'coche') return;
      if (camera === 'tv' && this.director.tv(pos, path.distanceAt(time), dt)) return;
      if (camera === 'lateral') this.director.side(pos, path.distanceAt(time), dt);
      else this.director.helicopter(pos, velocity, dt);
    } else if (session.phase === 'countdown') {
      if (this.boarding !== null && this.car.crew) {
        const { mesh, moments } = this.car.crew;
        this.car.group.updateMatrixWorld();
        this.director.board(this.boarding, moments, (v) => mesh.localToWorld(v));
      } else if (!this.introduced) this.director.intro(pos, quat, session.countdown);
    } else if (this.arrival) {
      if (this.arrival.time < FINISH_SHOT && !session.retired) this.director.finish(pos);
      else this.director.around(pos, dt);
    }
  }

  private render(dt: number, now: number, input: { throttle: number; brake: number }) {
    const v = this.sim.vehicle;
    const alpha = Math.min(1, this.accumulator / STEP);
    const pos = this.prevPos.clone().lerp(this.curPos, alpha);
    const quat = this.prevQuat.clone().slerp(this.curQuat, alpha);
    this.car.group.position.copy(pos);
    this.car.group.quaternion.copy(quat);
    v.wheels.forEach((w, i) => {
      const mesh = this.car.wheels[i];
      mesh.position.set(w.local.x * WHEEL_OUT, w.local.y - w.drop, w.local.z);
      mesh.rotation.set(w.spin % (Math.PI * 2), w.steerAngle, 0);
    });
    this.car.setBrake(input.brake > 0);
    this.animateCrew(dt, input);

    if (this.ghost) {
      const g = this.ghost.mesh;
      this.ghost.path.sample(this.replayTime, g.group.position, g.group.quaternion);
      g.wheels.forEach((w, n) => {
        const local = v.wheels[n].local;
        w.position.set(local.x * WHEEL_OUT, local.y - 0.22, local.z);
      });
      // Con margen entre aparecer y desaparecer: a la misma altura no parpadea.
      g.group.visible = g.group.position.distanceTo(pos) > (g.group.visible ? 3.2 : 5);
    }

    const lv = v.body.linvel();
    this.chase.update(dt, pos, quat, Math.max(0, v.speed), new THREE.Vector3(lv.x, lv.y, lv.z), (x, z) => this.data.terrain.height(x, z));
    this.direct(dt, pos, quat, new THREE.Vector3(lv.x, lv.y, lv.z));
    if (this.replay) this.field?.update(this.replay.time, this.followed, this.chase.camera);
    this.placeSun(pos);
    if (this.stage.atmosphere.mist) {
      const fog = this.scene.fog as THREE.FogExp2;
      fog.density = fogAt(this.stage.atmosphere, this.data.track.samples[this.sim.trackIndex].s);
      this.stage.backdrop.setFog(fog.density);
    }
    crowdFocus.value.copy(pos);
    const frozen = this.paused || this.replay?.playing === false;
    if (!frozen) this.clock += dt * (this.replay?.speed ?? 1);
    const reach = this.governor.detail.reach;
    this.reach += Math.min(dt * 0.08, Math.max(-dt * 0.08, reach - this.reach));
    this.stage.update(this.chase.camera, this.clock, this.reach);
    this.knock(frozen ? 0 : dt, pos, quat, lv);
    const air = [this.clock, this.chase.camera.position, this.onBoard ? new THREE.Vector3(lv.x, lv.y, lv.z) : new THREE.Vector3(), pos, new THREE.Vector3(0, -0.04, 1).applyQuaternion(quat)] as const;
    this.drone.update(frozen ? 0 : dt * (this.replay?.speed ?? 1), this.replay ? this.replay.path.distanceAt(this.replay.time) : this.sim.session.s, v.speed);
    this.rain?.update(...air);
    this.motes?.update(...air);
    this.effects.update(frozen ? 0 : dt * (this.replay?.speed ?? 1), v, pos, quat, !frozen);
    this.renderer.render(this.scene, this.chase.camera, this.stage.backdrop, this.effectScene, this.onBoard && this.settings.cameraShake ? rush(Math.abs(v.speed) - 2) * (this.chase.inside ? 0.2 : 1) : 0);

    if (!this.paused) {
      const phase = this.replay ? 'running' : this.sim.session.phase;
      if (phase === 'countdown') {
        const n = Math.ceil(this.sim.session.countdown);
        if (n < this.beeped) {
          this.beeped = n;
          this.audio.beep(false);
        }
      }
      const note = this.replay ? null : this.copilot.update(this.sim.session.s, v.speed);
      if (note && phase !== 'finished') this.voice.say(notePhrases(note));
      const crowd = this.crowdNear(pos);
      const { position } = this.chase.camera;
      this.audio.listen(position, this.chase.camera.getWorldDirection(new THREE.Vector3()));
      this.audio.hover(this.drone.group.position);
      this.crowd.update(this.clock, { phase: this.sim.session.retired ? 'running' : phase, position: pos, velocity: new THREE.Vector3(lv.x, lv.y, lv.z), speed: Math.abs(v.speed), skid: v.skid });
      const by = this.replay ? null : this.passing.update(this.sim.session.s, pos.x, pos.z);
      if (by) {
        const right = new THREE.Vector3(-1, 0, 0).applyQuaternion(quat);
        this.audio.whoosh(by.size * by.near, Math.sign((by.x - pos.x) * right.x + (by.z - pos.z) * right.z), Math.abs(v.speed));
      }
      const gravel = v.wheels.filter((w) => w.contact && w.surface !== 'asfalto').length / 4;
      // Cuánto se ha movido la rueda que más ha trabajado desde el fotograma anterior.
      const travel = frozen ? 0 : Math.max(...v.wheels.map((w, i) => (w.contact ? Math.abs(w.compression - (this.springs[i] ?? w.compression)) : 0))) / Math.max(0.008, dt);
      this.springs = v.wheels.map((w) => w.compression);
      const seat = this.chase.mode === 'interior' ? 'dentro' : this.chase.mode === 'capo' || this.chase.mode === 'parachoques' ? 'morro' : 'fuera';
      this.audio.update({ brake: frozen ? 0 : input.brake, travel, wear: v.damage.wear, heat: v.damage.heat, rpm: v.rpm, throttle: input.throttle, speed: Math.abs(v.speed), skid: frozen ? 0 : v.skid, gear: v.gear, seat, crowd, gravel, wet: this.settings.condition === 'mojado' });
    }

    this.hudTimer += dt;
    if (this.hudTimer >= 1 / 20 || this.sim.session.phase === 'countdown') {
      this.hudTimer = 0;
      this.publishHud(now);
    }
  }

  /** Manos al volante, cabezas que miran a la curva y acusan los pedales, copiloto que lee y levanta la vista. */
  private animateCrew(dt: number, input: { throttle: number; brake: number }) {
    const v = this.sim.vehicle;
    const steer = (v.wheels[0].steerAngle + v.wheels[1].steerAngle) / 2;
    const c = this.crewPose;
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    c.steer += (steer - c.steer) * ease(14);
    c.nod += ((input.brake > 0.1 ? 0.13 : 0) - (input.throttle > 0.5 && v.speed < 25 ? 0.06 : 0) - c.nod) * ease(5);
    // Cada pocos segundos levanta la vista del libro para situarse.
    const glance = THREE.MathUtils.smoothstep(Math.sin(this.clock * 0.9) + Math.sin(this.clock * 0.37 + 1), 0.7, 1.3);
    const running = this.replay || this.sim.session.phase === 'running';
    this.car.crew?.pose(
      THREE.MathUtils.clamp(c.steer * 4.2, -1.35, 1.35),
      THREE.MathUtils.clamp(c.steer * 1.3, -0.55, 0.55) + Math.sin(this.clock * 0.6) * 0.03,
      c.nod + Math.sin(this.clock * 23) * Math.min(0.012, v.speed * 0.0003),
      (running ? 0.36 * (1 - glance) : 0.1) + c.nod * 0.8,
    );
    const inside = this.chase.inside && this.onBoard;
    this.car.crew?.hideDriver(inside);
    if (inside) this.car.crew?.dash(v.gear, Math.abs(v.speed) * 3.6, Math.max(900, v.rpm * this.carSpec.redline), this.carSpec.redline, Math.max(0, this.sim.session.s - this.data.track.startS));
    this.chase.steer = c.steer;
    // Polvo que se pega: poco a poco por el asfalto, deprisa por la cuneta, y más con la carretera mojada.
    const dusty = v.wheels.filter((w) => w.contact && w.surface !== 'asfalto').length / 4;
    const wet = this.settings.condition === 'mojado' ? 1.6 : 1;
    if (running) this.grime = Math.min(1, this.grime + Math.abs(v.speed) * dt * wet * (1 / 16000 + dusty / 700));
    this.car.setDirt(this.grime);
  }

  /** ¿Manda la cámara del propio coche, y no la de televisión, la de salida o la de meta? */
  private get onBoard() {
    if (this.replay) return this.replay.camera === 'coche';
    return this.boarding === null && !this.arrival && (this.sim.session.phase !== 'countdown' || this.introduced);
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
    const r = this.replay;
    const at = r ? r.path.distanceAt(r.time) : s.s;
    const race = s.phase === 'running' && this.ghost ? this.ghost.path.timeAt(at) : null;
    if (race !== null) this.delta = s.driveTime - race;
    useHud.setState({
      replay: r && { time: r.time, duration: r.duration, playing: r.playing, speed: r.speed, camera: r.camera },
      field: r && this.field && { rows: standings(this.field.runs, r.time), followed: this.followed },
      boarding: this.boarding !== null,
      rival: this.ghost?.name ?? null,
      phase: r ? 'running' : s.phase,
      x: this.curPos.x,
      z: this.curPos.z,
      countdown: s.countdown,
      time: r ? r.time : s.driveTime,
      penalty: r ? 0 : s.penaltyTime,
      speed: (r ? r.pace : Math.abs(v.speed)) * 3.6,
      gear: v.gear,
      rpm: v.rpm,
      boost: this.carSpec.turbo ? v.boost : 0,
      splitMarks: s.checkpoints.slice(0, -1).map((c) => (c - track.startS) / (track.finishS - track.startS)),
      progress: r ? Math.min(1, Math.max(0, (at - track.startS) / (track.finishS - track.startS))) : s.progress,
      remaining: Math.max(0, track.finishS - at),
      notes: r ? [] : this.copilot.upcoming(s.s).map((note) => ({ note, distance: Math.max(0, note.s - s.s) })),
      delta: r ? null : this.delta,
      retired: r ? null : s.retired,
      wear: this.sim.config.damage && !r ? { ...v.damage.wear } : null,
      message: this.message && this.message.until > now ? this.message.text : null,
      missed: s.missedFinish,
      inside: this.chase.inside && this.onBoard,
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
    this.stale = true;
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
    this.drone?.dispose();
    this.rain?.dispose();
    this.motes?.dispose();
    this.headlights?.dispose();
    this.scene.environment?.dispose();
    this.car?.dispose();
    this.ghost?.mesh.dispose();
    this.field?.dispose();
    this.sim?.dispose();
    this.renderer?.dispose();
  }
}

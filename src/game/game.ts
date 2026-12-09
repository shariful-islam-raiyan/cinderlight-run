import { advanceSig, signalFor, redInfo, sigClock } from './signals';
import { setLodView } from '../world/lodbatch';
import { startEnter, startExit, exitInstant, updateCarAnim, driveHands } from './carAnim';
import * as THREE from 'three';
import { HALF, NBLOCKS, lineCoord, QUALITY, QualityPreset, Settings } from '../config';
import { Assets } from '../render/assets';
import { loadModelManifest } from '../render/modelRegistry';
import { EnvManager } from '../render/environment';
import { Weather } from '../render/weather';
import { Post } from '../render/post';
import { City, POIS, DISTRICT_NAMES, districtAt } from '../world/city';
import { Sky } from '../world/sky';
import { Vehicle, VTeam } from '../entities/vehicle';
import { Actor, ActorKind, ActorTeam } from '../entities/actor';
import { CarKind, ENEMY_LOOK, HumanOpts, setHeadlightLevel, buildCar, buildHuman, randomHuman, buildGun } from '../entities/models';
import { Particles } from './particles';
import { AudioSys } from './audio';
import { Input } from './input';
import { UI } from './ui';
import { Cinema } from './cinema';
import { PedManager, TrafficManager, roadPointNear, updateGunman } from './ai';
import { PoliceManager } from './police';
import { MissionRunner, MissionDef, allMissions, Marker } from './missions';
import { SaveData, cleanPlayerName, loadSave, loadSettings, newSave, saveSettings, writeSave } from './storage';
import { angleDiff, clamp, damp, wrapAngle } from '../util';
import story from '../data/story.json';

export type GState = 'loading' | 'menu' | 'playing' | 'paused' | 'dialogue' | 'dead' | 'result';

// kick = recoil-spring amplitude, bloom = spread added per shot (rad), vel = projectile speed m/s (impact lands after travel),
// fall = [full-damage range m, min-damage range m, min fraction]
export const WEAPONS: Record<string, { name: string; dmg: number; rate: number; spread: number; range: number; auto: boolean; color: number; kick: number; bloom: number; vel: number; fall: [number, number, number] }> = {
  pistol: { name: 'Sidearm', dmg: 25, rate: 0.3, spread: 0.01, range: 110, auto: false, color: 0xffe9a0, kick: 0.75, bloom: 0.012, vel: 360, fall: [25, 80, 0.45] },
  smg: { name: 'Drum SMG', dmg: 13, rate: 0.085, spread: 0.035, range: 100, auto: true, color: 0xffd070, kick: 0.45, bloom: 0.008, vel: 380, fall: [18, 60, 0.4] },
  arc: { name: 'Arc Pulse', dmg: 42, rate: 0.4, spread: 0.004, range: 150, auto: false, color: 0x35f0ff, kick: 1.35, bloom: 0.02, vel: 130, fall: [40, 120, 0.6] },
};
const WEAPON_KEYS: [string, string][] = [['Digit1', 'pistol'], ['Digit2', 'smg'], ['Digit3', 'arc']];

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();

const CAM_LENS_R = 0.5, CAM_MARGIN_MAX = 1.5, CAM_PULL_RATE = 3.5, CAM_H_MAX = 80; const CAM_FAN_W = 1.3, CAM_FAN_D = 0.05, CAM_FAN_SLOPE = 4.5, CAM_PROP_SLOPE = 8, CAM_PROP_FLOOR = 1.6, CAM_SH_W = 0.8, CAM_SH_D = 0.07, CAM_SH_SLOPE = 5;
export class Game {
  settings: Settings = loadSettings();
  save: SaveData = loadSave() ?? newSave();
  hasSave = loadSave() !== null;
  canvas: HTMLCanvasElement;
  renderer!: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(65, 1, 0.3, 900);
  assets!: Assets; env!: EnvManager; weather!: Weather; post!: Post;
  city = new City();
  sky!: Sky;
  particles!: Particles;
  audio = new AudioSys();
  input: Input;
  ui: UI;
  traffic!: TrafficManager;
  peds!: PedManager;
  police!: PoliceManager;
  missions!: MissionRunner;

  state: GState = 'loading';
  prevState: GState = 'menu';
  time = 0;
  vehicles: Vehicle[] = [];
  actors: Actor[] = [];
  player!: Actor;
  heat = 0;
  playerSpeed = 0; private pvx = 0; private pvz = 0; // on-foot velocity (m/s) for acceleration-based movement
  private coyoteT = 0; private jumpBufT = 0; private jumpCut = false; private recoilRecover = 0; // jump feel timers (s); recoilRecover = muzzle climb the camera eases back from
  q: QualityPreset = QUALITY.medium;

  camYaw = 0; camPitch = 0.28; camShake = 0; camRoll = 0; armor = 0; wheelOpen = false; cinema!: Cinema;
  sirenLights: THREE.PointLight[] = [];
  private tourT = 0; private tourI = -1;
  private camT = new THREE.Vector3(); private camTInit = false; private aimK = 0;
  markers: Marker[] = [];
  beams: THREE.Group[] = [];
  objective = { title: '', text: '', timer: null as number | null, extra: '' };
  tracers: { line: THREE.Line; life: number; x1?: number; y1?: number; z1?: number; x2?: number; y2?: number; z2?: number; prog?: number; vel?: number; len?: number }[] = [];
  stamina = 100; private stamDelay = 0; private exhausted = false; private bloom = 0; private meleeCd = 0; private meleeHitT = -1; private lastStepIdx = 0;
  private pendingShots: { t: number; fn: () => void }[] = []; // bullet impacts scheduled by projectile travel time
  hurtFlash = 0; lastHurt = 99; fireCd = 0; missionCooldown = 3;
  hintCd = 0; god = false; fpsAcc = 0; fpsFrames = 0; fps = 0; frameMs = 0; low1 = 0; drawCalls = 0; triCount = 0; private frameTimes: number[] = [];
  sun!: THREE.DirectionalLight; hemi!: THREE.HemisphereLight;
  headlight!: THREE.SpotLight;
  fill!: THREE.PointLight;
  startBeam!: THREE.Group;
  deadT = 0;
  private lastT = 0;
  private lockWanted = false;

  constructor() {
    this.canvas = document.getElementById('c') as HTMLCanvasElement;
    this.input = new Input(this.canvas);
    this.ui = new UI(this);
  }

  get stars() { return this.heat <= 0.001 ? 0 : Math.min(5, Math.ceil(this.heat - 0.0001)); }
  get weaponsOwned() { return this.save.weapons; }

  // ------------------------------------------------------------------ init
  async init(progress: (p: number, t: string) => void) {
    const wait = () => new Promise<void>((r) => setTimeout(r, 16));
    progress(0.05, 'Starting renderer');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.0; this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    await wait();
    progress(0.15, 'Lighting the sky');
    this.hemi = new THREE.HemisphereLight(0x4a5cff, 0x1a1030, 0.7); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 1); this.sun.castShadow = true;
    const sc = this.sun.shadow.camera; sc.left = -75; sc.right = 75; sc.top = 75; sc.bottom = -75; sc.near = 10; sc.far = 450;
    this.sun.shadow.bias = -0.00035; this.sun.shadow.normalBias = 0.35;
    this.scene.add(this.sun, this.sun.target);
    this.sky = new Sky(this.scene, this.sun, this.hemi);
    this.assets = new Assets(this.renderer); this.env = new EnvManager(this.renderer, this.scene);
    this.weather = new Weather(this.scene); this.post = new Post(this.renderer, this.scene, this.camera);
    this.cinema = new Cinema(this);
    for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(i ? 0x2a60ff : 0xff2020, 0, 26, 2); l.castShadow = false; this.sirenLights.push(l); this.scene.add(l); }
    this.weather.wetU = this.city.shared.wet;
    this.weather.onThunder = (delay, loud) => { setTimeout(() => this.audio.thunder(loud, Math.min(1, delay / 5)), delay * 1000); };
    this.post.hideForAO = [this.sky.dome, this.sky.stars, this.weather.group];
    this.headlight = new THREE.SpotLight(0xfff0cc, 0, 70, 0.5, 0.5, 1.2); this.scene.add(this.headlight, this.headlight.target);
    this.fill = new THREE.PointLight(0xbfd8ff, 0, 26, 1.4); this.scene.add(this.fill);
    await wait();
    progress(0.2, 'Loading sky light');
    await this.env.load();
    progress(0.3, 'Building Nova Kestrel');
    await loadModelManifest(this.assets);
    await this.city.build((p, t) => progress(0.3 + (p - 0.3) * 0.45, t), this.assets); this.scene.add(this.city.group);
    await wait();
    progress(0.6, 'Warming up models');
    for (const k of ['sedan', 'coupe', 'sports', 'van', 'truck', 'police', 'armored'] as CarKind[]) buildCar(k, 0x888888);
    for (const k of Object.keys(ENEMY_LOOK)) buildHuman(ENEMY_LOOK[k]);
    for (let i = 0; i < 12; i++) buildHuman(randomHuman());
    ['pistol', 'smg', 'arc'].forEach(buildGun);
    this.particles = new Particles(this.scene);
    for (let i = 0; i < 20; i++) {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)]);
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, fog: false })); line.visible = false; line.frustumCulled = false;
      this.scene.add(line); this.tracers.push({ line, life: 0 });
    }
    await wait();
    progress(0.8, 'Spawning people');
    this.player = new Actor('player', 'player', ENEMY_LOOK.player, 100, 'player');
    this.scene.add(this.player.model.group);
    this.traffic = new TrafficManager(this); this.peds = new PedManager(this); this.police = new PoliceManager(this);
    this.missions = new MissionRunner(this);
    this.startBeam = this.makeBeam(0xffd34a);
    this.startBeam.visible = false;
    this.applySettings();
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'playing') this.pause(); });
    document.addEventListener('pointerlockchange', () => {
      if (!this.input.locked && this.state === 'playing' && this.lockWanted) this.pause();
      if (this.input.locked) this.lockWanted = true;
    });
    this.canvas.addEventListener('mousedown', () => { if (this.state === 'playing' && !this.input.locked) this.input.lock(); this.audio.init(); });
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => { if (e.code === 'KeyQ' && this.wheelOpen) this.closeWheel(true); });
    this.resetWorld(); this.newGameWorldState();
    this.resize();
    progress(1, 'Ready');
    await wait();
    this.lastT = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  applySettings() {
    this.q = QUALITY[this.settings.quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.q.pixelRatio));
    const shadows = this.q.shadow > 0;
    this.renderer.shadowMap.enabled = shadows; this.sun.castShadow = shadows;
    if (shadows) { this.sun.shadow.mapSize.set(this.q.shadow, this.q.shadow); this.sun.shadow.map?.dispose(); (this.sun.shadow as any).map = null; }
    this.sun.shadow.radius = this.q.shadowRadius; this.sun.shadow.blurSamples = 12;
    this.applyAniso();
    this.camera.far = this.q.far; this.camera.updateProjectionMatrix();
    this.audio.setVolumes(this.settings.music, this.settings.sfx);
    this.post.build(this.q, this.settings.post);
    this.env.setEnabled(this.q.env);
    this.weather.setQuality(this.q.rain); this.weather.setMode(this.settings.weather);
    for (const b of this.city.detail) b.setCastShadow?.(shadows);
    this.resize();
    saveSettings(this.settings);
  }

  private applyAniso() {
    const max = Math.min(this.renderer.capabilities.getMaxAnisotropy(), this.q.aniso);
    const seen = new Set<THREE.Texture>();
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined; if (!m) return;
      for (const mm of Array.isArray(m) ? m : [m]) for (const k of ['map', 'normalMap', 'roughnessMap'] as const) {
        const t = (mm as any)[k] as THREE.Texture | undefined; if (t && !seen.has(t)) { seen.add(t); if (t.anisotropy !== max) { t.anisotropy = max; t.needsUpdate = true; } }
      }
    });
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.post?.setSize(w, h);
  }

  // ------------------------------------------------------------------ entities
  spawnVehicle(kind: CarKind, color: number, x: number, z: number, heading: number, team: VTeam = 'civ') {
    const v = new Vehicle(kind, color, x, z, heading); v.team = team;
    this.scene.add(v.model.group); this.vehicles.push(v); return v;
  }
  removeVehicle(v: Vehicle) {
    if (this.player.vehicle === v) this.exitVehicle(true);
    this.scene.remove(v.model.group);
    const i = this.vehicles.indexOf(v); if (i >= 0) this.vehicles.splice(i, 1);
  }
  spawnActor(kind: ActorKind, team: ActorTeam, look: HumanOpts, x: number, z: number, hp: number, lookName = '') {
    const a = new Actor(kind, team, look, hp, lookName); a.x = x; a.z = z;
    this.scene.add(a.model.group); this.actors.push(a); a.animate(0, 0); return a;
  }
  removeActor(a: Actor) {
    a.remove = true; this.scene.remove(a.model.group);
    const i = this.actors.indexOf(a); if (i >= 0) this.actors.splice(i, 1);
  }

  tracer(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, color = 0xffe9a0, vel = 360) {
    const t = this.tracers.find((q) => q.life <= 0); if (!t) return;
    Object.assign(t, { x1, y1, z1, x2, y2, z2, prog: 0, vel, len: Math.hypot(x2 - x1, y2 - y1, z2 - z1) });
    (t.line.material as THREE.LineBasicMaterial).color.setHex(color);
    t.line.visible = true; t.life = Math.max(0.05, (t.len || 0) / vel + 0.04);
  }

  toast(text: string) { this.ui.toast(text); }
  hint(text: string) { if (this.hintCd <= 0) { this.ui.toast(text); this.hintCd = 3; } }

  addHeat(n: number) { if (this.god) return; this.heat = clamp(this.heat + n, 0, 5); if (this.heat > 0) { this.police.zeroT = 0; this.police.grace = Math.max(this.police.grace, 6); } }
  setHeat(stars: number) { this.heat = stars <= 0 ? 0 : stars - 0.15; this.police.sightT = 0; this.police.grace = stars > 0 ? 10 : 0; }

  hurtPlayer(n: number, sx?: number, sz?: number) {
    if (this.god || this.player.dead || this.state !== 'playing') return;
    if (this.armor > 0) { const soak = Math.min(this.armor, n * 0.7); this.armor -= soak; n -= soak; }
    this.player.hp -= n; this.lastHurt = 0; this.hurtFlash = 1; this.camShake = Math.max(this.camShake, clamp(0.12 + n * 0.012, 0.15, 0.55));
    this.player.flinch = 1;
    if (sx !== undefined && sz !== undefined) { const dx = this.player.x - sx, dz = this.player.z - sz, l = Math.hypot(dx, dz) || 1; this.player.flinchX = dx / l; this.player.flinchZ = dz / l; this.player.knock(dx, dz, clamp(n * 0.05, 0.3, 2.2)); }
    this.audio.hit();
    if (this.player.hp <= 0) { this.player.hp = 0; this.playerDied(); }
  }

  /** Apply damage to an actor from the player or the world. */
  damageActor(a: Actor, dmg: number, byPlayer: boolean, fromX: number, fromZ: number, knockImpulse = 0) {
    if (a.dead || a === this.player) return;
    this.particles.emit(a.x, a.y + 1.3, a.z, 0, 1, 0, 0.4, 0.6, 0.8, 0.05, 0.05, -4);
    if (a.kind === 'ped') { a.fleeT = 8; (a.tag as any).thr = { x: fromX, z: fromZ }; this.peds.panic(a.x, a.z, 18); if (byPlayer) this.addHeat(0.2); }
    if (a.kind === 'enemy' || a.kind === 'cop') a.aggro = true;
    if (knockImpulse > 0) a.knock(a.x - fromX, a.z - fromZ, knockImpulse);
    if (a.damage(dmg, fromX, fromZ)) this.killActor(a, byPlayer);
  }
  killActor(a: Actor, byPlayer: boolean) {
    this.particles.emit(a.x, a.y + 1, a.z, 0, 2, 0, 0.6, 1, 0.7, 0.02, 0.02, -3);
    if (a.vehicle) a.vehicle = null;
    if (!byPlayer) return;
    this.save.kills++;
    if (a.kind === 'ped') this.addHeat(0.9);
    else if (a.team === 'police') this.addHeat(1.6);
    else if (a.kind === 'enemy') {
      this.save.money += 40; this.ui.toast('+$40');
      if (this.actors.some((c) => c.team === 'police' && !c.dead && Math.hypot(c.x - this.player.x, c.z - this.player.z) < 40)) this.addHeat(0.3);
    }
  }

  /** Jump the clock (also used by tests / screenshot tool). */
  setTimeOfDay(h: number) { this.sky.setHour(h); }
  setWeather(w: 'clear' | 'rain' | 'storm', instant = true) { this.weather.setMode(w); this.weather.set(w, instant); }
  placePlayerAt(x: number, z: number) {
    if (this.player.vehicle) this.exitVehicle(true);
    const p = this.player; const r = this.city.collideCircle(x, z, 0.6);
    p.x = r.x; p.z = r.z; p.y = 0; p.vy = 0; p.dead = false; p.hp = 100; p.deathTilt = 0; p.model.group.rotation.x = 0;
    p.model.group.visible = true;
  }

  /** Make sure the player has a drivable car close by (used by missions that need one). */
  ensurePlayerCar(kind: CarKind = 'sedan', color = 0xd4ac0d): Vehicle {
    const p = this.player;
    if (p.vehicle) return p.vehicle;
    let best: Vehicle | null = null, bd = 28;
    for (const v of this.vehicles) {
      if (v.destroyed || v.team === 'police' || v.tag?.noEnter || v.team === 'enemy') continue;
      const d = Math.hypot(v.x - p.x, v.z - p.z); if (d < bd && (v.team === 'mission' || v.team === 'civ')) { bd = d; best = v; }
    }
    if (best) return best;
    const rp = roadPointNear(p.x + 5, p.z + 5);
    const along = rp.heading === 0 ? [0, 1] : [1, 0];
    let x = rp.x + along[0] * 4, z = rp.z + along[1] * 4;
    x += rp.heading === 0 ? 3.6 : 0; z += rp.heading === 0 ? 0 : 3.6;
    const v = this.spawnVehicle(kind, color, x, z, rp.heading === 0 ? 0 : Math.PI / 2, 'mission');
    v.mission = true; v.tag = { noEnter: false, loaner: true };
    this.toast('A car is waiting nearby. Press E to get in.');
    return v;
  }

  enterVehicle(v: Vehicle) {
    const p = this.player;
    if (v.destroyed) return;
    if (!v.driverIsPlayer && v.hasDriver && (v.team === 'civ' || v.team === 'police') && v.tag && (v.tag.civ || v.tag.police)) {
      // carjack
      const ped = this.spawnActor('ped', 'civ', randomHuman(), v.x + Math.cos(v.heading) * 2.2, v.z - Math.sin(v.heading) * 2.2, 40);
      ped.tag = { cx: 0, cz: 0, sx: 1, sz: 1, px: -9, pz: -9, psx: 0, psz: 0, thr: { x: v.x, z: v.z } }; ped.fleeT = 8; this.peds.peds.push(ped);
      if (v.team === 'police') this.addHeat(1.2);
      else if (this.actors.some((c) => c.team === 'police' && Math.hypot(c.x - p.x, c.z - p.z) < 50) || this.police.cars.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 60)) this.addHeat(0.6);
      this.traffic.cars = this.traffic.cars.filter((c) => c !== v);
      this.police.cars = this.police.cars.filter((c) => c !== v);
      v.tag = { ...(v.tag || {}), civ: false, police: false, drive: null };
      v.team = 'player';
    }
    if (v.team === 'enemy' || v.team === 'rival') return;
    if (p.carAnim) return;
    startEnter(this, p, v);
    this.audio.click();
  }
  exitVehicle(silent = false) {
    const p = this.player; const v = p.vehicle ?? (p.carAnim?.v as Vehicle | undefined); if (!v) return;
    if (silent) { exitInstant(this, p, v); return; }
    if (p.carAnim) return; // already entering/exiting
    startExit(this, p, v); this.audio.click();
  }

  // ------------------------------------------------------------------ state
  setState(s: GState) {
    this.prevState = this.state; this.state = s;
    if (s !== 'menu') { this.player.model.group.visible = true; }
    this.ui.onState(s);
    if (s !== 'playing') { this.input.unlock(); this.lockWanted = false; this.audio.engine(false, 0); this.audio.siren(false); }
  }
  pause() { if (this.state === 'playing') { this.setState('paused'); this.ui.showPause(); } }
  resume() { if (this.state === 'paused') { this.setState('playing'); this.ui.hideScreens(); } }

  closeWheel(apply: boolean) {
    this.wheelOpen = false; const r = this.ui.closeWheel();
    if (apply && r && !this.player.vehicle && r.key !== this.player.weapon) { this.player.setWeapon(r.key); this.audio.click(); }
  }

  onKey(e: KeyboardEvent) {
    if (e.code === 'Escape') {
      if (this.state === 'playing' && !this.input.locked) this.pause();
      else if (this.state === 'paused') this.resume();
    }
    if (e.code === 'KeyQ' && !e.repeat && this.state === 'playing' && !this.player.vehicle && !this.player.dead && this.input.locked) { this.wheelOpen = true; this.ui.openWheel(this.player.weapon); }
    if (this.state === 'playing' && e.code === 'F3') { this.settings.fps = !this.settings.fps; saveSettings(this.settings); }
  }

  // ------------------------------------------------------------------ new game / world reset
  resetWorld() {
    for (const v of [...this.vehicles]) this.removeVehicle(v);
    for (const a of [...this.actors]) this.removeActor(a);
    this.traffic.cars = []; this.peds.peds = []; this.police.cars = [];
    this.heat = 0; this.markers = [];
  }
  newGameWorldState() {
    const p = POIS.loft;
    this.placePlayerAt(p.x + 6, p.z + 6); this.camYaw = Math.PI * 0.75; this.camPitch = 0.3;
    this.player.hp = 100; this.armor = 0; this.player.setWeapon(null);
  }
  /** The hero's name, chosen by the player at New Game (default Alex; old saves load as Alex). */
  get playerName() { return cleanPlayerName(this.save.playerName); }
  /** Story text is authored with the placeholder hero name; swap in the player's name for display. */
  nameText(s: string) { const n = this.playerName; return s.replace(/Ryan's/g, `${n}'s`).replace(/\bRyan\b/g, n); }
  startNewGame(playerName?: string) {
    this.save = newSave(playerName); writeSave(this.save); this.hasSave = true;
    this.resetWorld(); this.newGameWorldState(); this.missions.abort();
    this.sky.hour = 17.4;
    this.ui.hideScreens(); this.setState('playing'); this.input.lock();
    this.toast(`Welcome to Nova Kestrel, ${this.playerName}. Walk into the yellow marker to begin mission 1.1`);
  }
  continueGame() {
    const s = loadSave(); if (s) this.save = s;
    this.resetWorld(); this.newGameWorldState(); this.missions.abort();
    this.ui.hideScreens(); this.setState('playing'); this.input.lock();
  }
  quitToMenu() {
    this.writeSave(); this.missions.abort(); this.resetWorld(); this.newGameWorldState();
    this.setState('menu'); this.ui.showMainMenu();
  }
  writeSave() { this.hasSave = true; writeSave(this.save); }

  isUnlocked(id: string) {
    const list = allMissions(); const i = list.findIndex((m) => m.id === id); if (i < 0) return false;
    return i === 0 || this.save.completed.includes(list[i - 1].id) || this.save.completed.includes(id);
  }
  nextMission(): MissionDef | null {
    for (const m of allMissions()) if (!this.save.completed.includes(m.id)) return m;
    return null;
  }

  playerDied() {
    if (this.state !== 'playing') return;
    this.player.dead = true; this.player.hp = 0;
    if (this.player.vehicle) this.exitVehicle(true);
    this.player.model.group.visible = true;
    this.setState('dead'); this.deadT = 0; this.audio.fail(); this.ui.showWasted('WASTED');
  }
  busted() {
    if (this.state !== 'playing') return;
    this.setState('dead'); this.deadT = 0; this.audio.fail(); this.ui.showWasted('BUSTED');
    this.player.dead = true; this.bustedFlag = true;
  }
  bustedFlag = false;
  respawn() {
    const busted = this.bustedFlag; this.bustedFlag = false;
    const fee = Math.min(500, Math.floor(this.save.money * 0.1));
    this.save.money -= fee;
    const hadMission = this.missions.active;
    this.police.reset(); this.heat = 0;
    const spot = busted ? POIS.precinct : POIS.loft;
    this.placePlayerAt(spot.x + 6, spot.z + 6);
    this.player.dead = false; this.player.hp = 100; this.player.deathTilt = 0; this.player.model.group.rotation.x = 0;
    this.ui.hideScreens();
    if (hadMission) { this.missions.fail(busted ? `${this.playerName} was busted by the Watch.` : `${this.playerName} was taken down.`); }
    else { this.setState('playing'); this.input.lock(); this.toast(busted ? `Busted. Paid $${fee} in fines.` : `Patched up. Hospital bill $${fee}.`); }
  }

  // ------------------------------------------------------------------ main loop
  loop(now: number) {
    requestAnimationFrame((t) => this.loop(t));
    if (this.manual) { this.lastT = now; return; } // debug: evidence tools step the game by hand
    const rawReal = Math.max(0.001, (now - this.lastT) / 1000); const raw = Math.min(0.1, rawReal); this.lastT = now;
    this.fpsAcc += rawReal; this.fpsFrames++; this.frameTimes.push(rawReal * 1000); if (this.frameTimes.length > 600) this.frameTimes.shift();
    if (this.fpsAcc > 0.5) { this.fps = Math.round(this.fpsFrames / this.fpsAcc); this.frameMs = Math.round((this.fpsAcc / this.fpsFrames) * 10000) / 10;
      const sorted = [...this.frameTimes].sort((a, b) => b - a); const worst = sorted.slice(0, Math.max(1, Math.floor(sorted.length * 0.01)));
      this.low1 = worst.length ? Math.round(1000 / (worst.reduce((a, b) => a + b, 0) / worst.length)) : this.fps;
      this.fpsAcc = 0; this.fpsFrames = 0; }
    // stable delta: long frames are split into equal sub-steps (<= 20 ms) so physics/AI/animation behave the same at 20, 60 or 144 FPS
    const n = Math.max(1, Math.ceil(raw / 0.02)), h = raw / n;
    for (let i = 0; i < n; i++) { this.update(h, i === n - 1); this.input.endFrame(); }
    this.render();
  }

  render() {
    this.renderer.info.autoReset = false; this.renderer.info.reset();
    this.post.update(this.sky.grade, this.time, this.hurtFlash, this.sky.night, this.weather.rain, this.weather.flash);
    this.renderer.toneMappingExposure = this.sky.exposure;
    if (!this.post.render()) this.renderer.render(this.scene, this.camera); this.drawCalls = this.renderer.info.render.calls; this.triCount = this.renderer.info.render.triangles;
  }

  /** Deterministic stepping without rendering (used by tests). */
  advance(seconds: number, step = 1 / 30) {
    const n = Math.round(seconds / step);
    for (let i = 0; i < n; i++) { this.update(step); this.input.endFrame(); }
  }

  /** debug/evidence tools set this to stop the real-time loop and step manually */
  manual = false;
  /** debug-only helpers for tools/evidence.mjs */
  tools = { lineCoord, NBLOCKS, signalFor, redInfo, sigClock };
  update(dt: number, last = true) {
    if (this.wheelOpen && (this.state !== 'playing' || !this.input.locked)) this.closeWheel(false);
    if (this.wheelOpen) { this.ui.moveWheel(this.input.mouseDX, this.input.mouseDY); this.input.mouseDX = 0; this.input.mouseDY = 0; this.input.lmb = false; dt *= 0.25; }
    this.hintCd -= dt;
    if (this.state === 'playing' && this.post.dof > 0) this.post.dof = Math.max(0, this.post.dof - dt * 3);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2);
    this.camShake = Math.max(0, this.camShake - dt * (0.55 + this.camShake * 2.2)); // trauma decay: big hits settle fast, small tremor lingers briefly (was linear, same rate for a bullet graze and an explosion)
    Vehicle.wet = this.weather.wet;
    for (const t of this.tracers) { if (t.life > 0) { t.life -= dt; if (t.life <= 0) t.line.visible = false;
      else if (t.len) { t.prog = Math.min(t.len, (t.prog || 0) + (t.vel || 360) * dt); const tail = Math.max(0, t.prog - 7) / t.len, head = t.prog / t.len; // 7 m glowing segment travelling at projectile speed
        const pos = t.line.geometry.attributes.position as THREE.BufferAttribute;
        pos.setXYZ(0, t.x1! + (t.x2! - t.x1!) * tail, t.y1! + (t.y2! - t.y1!) * tail, t.z1! + (t.z2! - t.z1!) * tail);
        pos.setXYZ(1, t.x1! + (t.x2! - t.x1!) * head, t.y1! + (t.y2! - t.y1!) * head, t.z1! + (t.z2! - t.z1!) * head); pos.needsUpdate = true; } } }
    for (let i = this.pendingShots.length - 1; i >= 0; i--) { this.pendingShots[i].t -= dt; if (this.pendingShots[i].t <= 0) { this.pendingShots[i].fn(); this.pendingShots.splice(i, 1); } }
    const st = this.state;
    if (st !== 'paused' && st !== 'loading') advanceSig(dt);
    if (st === 'playing') {
      this.time += dt; this.save.playTime += dt;
      this.sky.update(dt, this.camera.position, this.player.vehicle ? _v.set(this.player.vehicle.x, 0, this.player.vehicle.z) : _v.set(this.player.x, 0, this.player.z), this.q.fogFar);
      { // district atmosphere: fog + hemisphere tint shift per neighbourhood (subtle, readable)
        const tint: Record<string, number> = { glass: 0x9fd4ee, lowrail: 0xf2c894, ironbell: 0xe8b98a, halberd: 0xbcd8a8, skyhook: 0xcdbcf2, pier: 0xaee6da, mixed: 0xcfe8b8 };
        const d = districtAt(this.player.x, this.player.z);
        const fog = this.scene.fog as THREE.Fog | null;
        if (fog) fog.color.lerp(new THREE.Color(tint[d]), 0.16 * (1 - this.sky.night * 0.7));
        this.hemi.color.lerp(new THREE.Color(tint[d]), 0.05);
      }
      this.updatePlayer(dt);
      this.updateWorld(dt); this.updateSirenLights(this.stars > 0);
      this.missions.update(dt);
      this.updateWorldMission(dt);
      if (last) { if (this.cinema.active && !this.cinema.returning) this.cinema.end(); if (!(this.cinema.returning && this.cinema.update(dt))) this.updateCamera(dt); this.ui.updateHUD(dt); } // cutscene hands back with a blend
    } else {
      if (st === 'menu') this.menuWorld(dt);
      if (st !== 'paused') this.updateSirenLights(false);
      this.sky.update(st === 'loading' ? 0 : dt * (st === 'menu' ? 1.2 : 0.3), this.camera.position, _v.set(this.player.x, 0, this.player.z), this.q.fogFar);
      if (st === 'menu') this.menuTour(dt); else if (!((st === 'dialogue' || st === 'result') && this.cinema.update(dt))) { this.cinema.active && st !== 'dialogue' && st !== 'result' && this.cinema.end(); this.orbitCamera(dt); }
      if (st === 'dead') { this.deadT += dt; this.animateOnly(dt); if (this.deadT > 2.8) this.respawn(); }
      else if (st === 'dialogue' || st === 'result') this.animateOnly(dt); // full-speed acting/traffic behind the scene, not slow-mo
      else if (st === 'menu' || st === 'paused') { if (st === 'menu') this.animateOnly(dt * 0.5); }
    }
    const wdt = st === 'loading' ? 0 : dt;
    this.weather.update(wdt, this.camera.position, performance.now() / 1000, this.renderer.domElement.height);
    this.audio.ambience(this.weather.rain, this.sky.night, clamp((this.player.z - (HALF - 70)) / 90, 0, 1), !!this.player.vehicle);
    this.audio.setListener(this.player.x, this.player.z, this.camYaw);
    this.audio.setMusicMode(st === 'menu' || st === 'loading' ? 'menu' : st === 'dialogue' || st === 'result' ? 'cinema' : st === 'playing' && this.stars >= 2 ? 'chase' : 'game');
    this.sky.overcast = this.weather.overcast; this.sky.flash = this.weather.flash;
    this.env.update(dt, this.sky.envWeights);
    this.scene.environmentIntensity = this.sky.envIntensity;
    this.camera.updateMatrixWorld(); setLodView(this.camera);
    this.city.update(this.sky.night, performance.now() / 1000, this.camera.position, this.q.propDist, this.weather.rain);
    setHeadlightLevel(this.sky.night, this.weather.rain);
    this.particles.update(st === 'playing' || st === 'menu' ? dt : 0);
  }

  /** Keep vehicles/peds animating lightly while overlays are open. */
  private animateOnly(dt: number) {
    for (const v of this.vehicles) { if (!v.driverIsPlayer) { v.update(dt, this.city); } }
    for (const a of this.actors) a.animate(dt, 0);
    if (!this.actors.includes(this.player)) this.player.animate(dt, 0); // the player is not in the actor list: without this the death/idle pose never updated
  }

  /** Red/blue point lights on the two nearest active cruisers; on wet roads they smear across the glossy surface. */
  private updateSirenLights(on: boolean) {
    const L = this.sirenLights; if (!L.length) return;
    const cand = on ? this.police.cars.filter((v) => !v.destroyed).sort((a, b) => Math.hypot(a.x - this.player.x, a.z - this.player.z) - Math.hypot(b.x - this.player.x, b.z - this.player.z)).slice(0, 2) : [];
    const wet = this.weather.wet; const flash = Math.floor(this.time * 5) % 2 === 0;
    for (let i = 0; i < L.length; i++) {
      const v = cand[i]; const l = L[i];
      if (!v || this.q.msaa < 0) { l.intensity = 0; continue; }
      l.position.set(v.x, 3.2, v.z); const on2 = (i === 0) === flash; l.color.setHex(on2 ? 0xff2018 : 0x2a60ff);
      l.intensity = (40 + 220 * wet) * (0.6 + 0.4 * (1 - this.sky.night * 0.5)) * (this.q.env ? 1 : 0.5);
    }
  }

  /** Keeps traffic and pedestrians alive behind the main menu. */
  private menuWorld(dt: number) {
    this.traffic.update(dt); this.peds.update(dt);
    for (const v of this.vehicles) v.update(dt, this.city);
    for (const a of this.actors) if (a !== this.player) a.animate(dt, 0);
  }

  /** Main-menu camera tour: cuts between landmarks, moving the (hidden) player so the live city streams in around each shot. */
  private menuTour(dt: number) {
    const keys = ['loft', 'tower', 'pier', 'skyhook', 'precinct'].filter((k) => POIS[k]); const list = keys.length ? keys : Object.keys(POIS).slice(0, 5);
    this.player.model.group.visible = false;
    this.tourT -= dt;
    if (this.tourT <= 0) {
      this.tourI = (this.tourI + 1) % list.length; this.tourT = 13; const poi = POIS[list[this.tourI]];
      const first = this.tourI === 0 && this.tourClock === 0 && !this.tourStarted; this.tourStarted = true;
      this.placePlayerAt(poi.x + 6, poi.z + 6); if (!first) this.ui.fadeBlack(900); this.camYaw = this.tourI * 1.7 + 0.4; this.tourClock = 0;
    }
    this.tourClock += dt; const poi = POIS[list[Math.max(0, this.tourI)]];
    const a = this.camYaw + this.tourClock * 0.045; const r = 20 + Math.sin(this.tourClock * 0.2) * 3; const h = 3.2 + this.tourClock * 0.28;
    let cx = poi.x + Math.sin(a) * r, cz = poi.z + Math.cos(a) * r; const c = this.city.collideCircle(cx, cz, 0.6); cx = c.x; cz = c.z;
    this.camera.position.set(cx, h, cz); this.camera.lookAt(poi.x, 5 + Math.sin(this.tourClock * 0.15) * 1.2, poi.z);
    this.camera.fov = 50; this.camera.updateProjectionMatrix();
  }
  private tourClock = 0; private tourStarted = false;

  private orbitCamera(dt: number) {
    const p = this.player;
    this.camYaw += dt * (this.state === 'menu' ? 0.12 : 0.05);
    const dist = this.state === 'menu' ? 12 : 6;
    const tx = p.x, ty = p.y + 1.5, tz = p.z;
    const cp = Math.cos(0.22), sp = Math.sin(0.22);
    this.camera.position.set(tx - Math.sin(this.camYaw) * cp * dist, ty + sp * dist + 0.5, tz - Math.cos(this.camYaw) * cp * dist);
    this.camera.lookAt(tx, ty, tz);
  }

  // ------------------------------------------------------------------ player
  private updatePlayer(dt: number) {
    const inp = this.input, p = this.player, veh = p.vehicle;
    // camera look
    const sens = 0.0022 * this.settings.sens;
    this.camYaw -= inp.mouseDX * sens; this.camPitch = clamp(this.camPitch + inp.mouseDY * sens, -0.25, 1.15);
    if (inp.key('ArrowLeft')) this.camYaw += 1.9 * dt; if (inp.key('ArrowRight')) this.camYaw -= 1.9 * dt;
    if (inp.key('ArrowUp')) this.camPitch = clamp(this.camPitch - 1.1 * dt, -0.25, 1.15); if (inp.key('ArrowDown')) this.camPitch = clamp(this.camPitch + 1.1 * dt, -0.25, 1.15);
    this.camYaw = wrapAngle(this.camYaw);
    if (p.dead) return;
    if (p.carAnim) { // door / seat animation owns the player; the car is held with the handbrake
      const ca = p.carAnim; if (p.seat) { p.x = ca.v.x; p.z = ca.v.z; p.y = 0; }
      const lock = updateCarAnim(this, p, dt); this.playerSpeed = 0;
      if (lock || p.carAnim) { if (p.seat && ca.mode === 'enter') driveHands(p, ca.v); if (!p.seat) p.handTargets = null; p.animate(dt, 0); return; }
    }
    this.lastHurt += dt;
    if (this.lastHurt > 7 && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + 2.2 * dt);
    this.fireCd -= dt; this.bloom = Math.max(0, this.bloom - dt * 0.055); // bloom recovers over ~0.5-0.9 s
    if (this.recoilRecover > 0.0001) { const rec = this.recoilRecover * Math.min(1, dt * 6.5); this.camPitch = clamp(this.camPitch + rec, -0.25, 1.15); this.recoilRecover -= rec; } // recoil recovery: crosshair settles back toward the aim point

    // weapon switching
    if (!veh) for (const [code, key] of WEAPON_KEYS) {
      if (inp.was(code)) {
        if (!this.save.weapons.includes(key)) this.hint(`${WEAPONS[key].name} is not unlocked yet.`);
        else { p.setWeapon(p.weapon === key ? null : key); this.audio.click(); }
      }
    }

    if (inp.was('KeyE')) {
      if (veh) this.exitVehicle();
      else {
        let best: Vehicle | null = null, bd = 99;
        for (const v of this.vehicles) {
          if (v.destroyed || v.tag?.noEnter) continue;
          const d = Math.hypot(v.x - p.x, v.z - p.z);
          if (d < v.length / 2 + 2.2 && d < bd) { bd = d; best = v; }
        }
        if (best) this.enterVehicle(best);
      }
    }

    if (veh) {
      p.x = veh.x; p.z = veh.z; p.y = 0;
      const c = veh.ctrl;
      c.throttle = (inp.key('KeyW') ? 1 : 0) - (inp.key('KeyS') ? 1 : 0);
      c.steer = (inp.key('KeyA') ? 1 : 0) - (inp.key('KeyD') ? 1 : 0);
      c.hand = inp.key('Space');
      this.playerSpeed = veh.speed;
      this.audio.engine(true, clamp(veh.speed / veh.phys.maxSpeed, 0, 1), Math.abs(c.throttle)); this.audio.skid(veh.skid);
      p.steerVis = c.steer * -0.6; p.pedal = c.throttle; p.headBias = c.steer * 0.5; driveHands(p, veh); p.animate(dt, 0);
      return;
    }
    this.audio.engine(false, 0); this.audio.skid(0);

    // on foot
    const armed = !!p.weapon;
    const fwd = (inp.key('KeyW') ? 1 : 0) - (inp.key('KeyS') ? 1 : 0);
    const str = (inp.key('KeyD') ? 1 : 0) - (inp.key('KeyA') ? 1 : 0);
    const sy = Math.sin(this.camYaw), cy = Math.cos(this.camYaw);
    let mx = sy * fwd + -cy * str, mz = cy * fwd + sy * str;
    const ml = Math.hypot(mx, mz);
    let speed = 0;
    // real-life speeds: jog ~3.4 m/s, sprint ~7.4 m/s (26.6 km/h); armed slightly slower; aiming = deliberate 1.9 m/s walk
    const wantSprint = (inp.key('ShiftLeft') || inp.key('ShiftRight')) && ml > 0.01 && !inp.rmb;
    if (wantSprint && !this.exhausted && p.y <= 0.001) { this.stamina = Math.max(0, this.stamina - 11 * dt); this.stamDelay = 1; if (this.stamina <= 0) { this.exhausted = true; this.hint('Out of breath — ease off to recover.'); } }
    else { this.stamDelay -= dt; if (this.stamDelay <= 0) this.stamina = Math.min(100, this.stamina + 18 * dt); if (this.exhausted && this.stamina > 25) this.exhausted = false; }
    const sprinting = wantSprint && !this.exhausted;
    const targetSpeed = ml > 0.01 ? (armed && inp.rmb ? 1.9 : sprinting ? (armed ? 6.4 : 7.4) : armed ? 3.0 : 3.4) : 0;
    if (ml > 0.01) { mx /= ml; mz /= ml; }
    const tvx = mx * targetSpeed, tvz = mz * targetSpeed;
    // human accel: ~8.5 m/s^2 from a standstill (sprint reached in ~0.9 s), firmer plant-and-turn when reversing direction,
    // ~12 m/s^2 braking to a stop over a couple of steps, weak air control
    const reversing = (this.pvx * mx + this.pvz * mz) < -0.5;
    const accel = p.y > 0.001 ? 3.2 : targetSpeed > 0 ? (reversing ? 13 : 8.5) : 12;
    const dvx = tvx - this.pvx, dvz = tvz - this.pvz, dv = Math.hypot(dvx, dvz), maxDv = accel * dt;
    if (dv > maxDv && dv > 0) { this.pvx += dvx / dv * maxDv; this.pvz += dvz / dv * maxDv; } else { this.pvx = tvx; this.pvz = tvz; }
    if (Math.abs(this.pvx) > 0.001 || Math.abs(this.pvz) > 0.001) { const ox2 = p.x, oz2 = p.z; p.moveBy(this.pvx * dt, this.pvz * dt, this.city);
      if (dt > 1e-5) { const axv = (p.x - ox2) / dt, azv = (p.z - oz2) / dt; if (Math.abs(axv) < Math.abs(this.pvx) * 0.92) this.pvx = axv; if (Math.abs(azv) < Math.abs(this.pvz) * 0.92) this.pvz = azv; } } // contact removes into-wall momentum: clean wall slide, no stored push
    speed = Math.hypot(this.pvx, this.pvz);
    this.playerSpeed = speed;
    const wantYaw = armed ? this.camYaw : ml > 0.01 ? Math.atan2(mx, mz) : p.yaw;
    // turn rate falls with speed (sprint turning radius ~2.2 m); aiming stays responsive
    const maxTurn = (armed ? 9 : clamp(7.5 - speed * 0.55, 3.3, 7.5)) * dt; p.yaw += clamp(angleDiff(p.yaw, wantYaw), -maxTurn, maxTurn);
    // jump / gravity (vy 5.4 m/s, g 13.5 m/s^2: ~1.08 m apex, ~0.8 s airtime) with coyote time, input buffering and variable height
    const onGround = p.y <= 0.001;
    this.coyoteT = onGround ? 0.1 : Math.max(0, this.coyoteT - dt);
    this.jumpBufT = inp.was('Space') ? 0.12 : Math.max(0, this.jumpBufT - dt);
    if (this.jumpBufT > 0 && (onGround || this.coyoteT > 0)) { p.vy = 5.25; this.jumpBufT = 0; this.coyoteT = 0; this.jumpCut = false; }
    if (!inp.key('Space') && p.vy > 2.3 && !this.jumpCut) { p.vy = 2.3; this.jumpCut = true; } // release early = short hop
    const fallV = p.vy;
    p.vy -= (p.vy > 0 ? 12.6 : 16.5) * dt; // asymmetric gravity: ~1.09 m apex, weighted fall (lands ~6.0 m/s) instead of floaty symmetric arc
    p.y += p.vy * dt;
    if (p.y <= 0) {
      p.y = 0;
      if (fallV < -3) { p.landK = clamp((-fallV - 3) / 5.5, 0.15, 1); if (fallV < -7.5) this.camShake = Math.max(this.camShake, 0.12);
        const keep = 1 - clamp((-fallV - 5) * 0.06, 0, 0.5); this.pvx *= keep; this.pvz *= keep; // hard landing kills horizontal momentum
        if (fallV < -9) this.hurtPlayer(Math.min(45, (-fallV - 9) * 5)); } // fall damage past ~3 m drop (vy 9 m/s); a normal jump lands at 5.4
      p.vy = 0;
    }
    p.aimPitch = clamp(-(this.camPitch - 0.25) * 0.55, -0.5, 0.7);
    // melee: F (or LMB unarmed) — 0.14 s windup, contact at 0.14-0.24 s, 0.52 s total, 18 stamina, alternating arms
    this.meleeCd -= dt;
    if ((inp.was('KeyF') || (!armed && inp.lmb)) && this.meleeCd <= 0 && this.stamina >= 18 && p.y <= 0.001) {
      this.meleeCd = 0.52; this.meleeHitT = 0.14; this.stamina -= 18; this.stamDelay = 1; p.meleeT = 0; p.meleeSide = -p.meleeSide; this.audio.meleeSwing();
      this.pvx += Math.sin(p.yaw) * 1.7; this.pvz += Math.cos(p.yaw) * 1.7; // step-in: body weight travels with the strike (whiffing still carries you forward)
    }
    if (this.meleeHitT >= 0) { this.meleeHitT -= dt; if (this.meleeHitT < 0) this.meleeHit(armed); }
    p.animate(dt, speed, armed && (inp.rmb || inp.lmb || this.fireCd > -0.6));
    { const si = Math.floor(p.phase / Math.PI); if (si !== this.lastStepIdx) { this.lastStepIdx = si; if (p.y <= 0.001 && speed > 0.6) this.audio.footstep(Math.min(1, speed / 6.5), this.weather.wet); } }
    // shooting
    if (armed && inp.lmb && this.fireCd <= 0) this.fireWeapon();
  }

  camDebug = false; private camYawPrev = 0; private camPushLat = 0; private camPushAlong = 0; private camPropX = 0; private camPropZ = 0; private camH = new Float32Array(CAM_H_MAX);
  /** last player bullet result (tests / debug): what stopped it */
  lastShot: { t: number; kind: string | null } = { t: 0, kind: null };
  private meleeHit(armed: boolean) {
    const p = this.player; let best: Actor | null = null, bd = 1.9;
    for (const a of this.actors) { if (a.dead || a.vehicle) continue; const dx = a.x - p.x, dz = a.z - p.z, d = Math.hypot(dx, dz);
      if (d < bd && (dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw)) / (d || 1) > 0.35) { bd = d; best = a; } } // 1.9 m reach, ~70 deg arc
    if (best) { const closing = clamp(this.playerSpeed * 0.35, 0, 1.6); this.damageActor(best, (armed ? 12 : 18) + closing * 3, true, p.x, p.z, 3.2 + closing); this.audio.meleeHit(); this.camShake = Math.max(this.camShake, 0.08 + closing * 0.03); } // a running strike lands harder than a standing one
  }
  private fireWeapon() {
    const p = this.player; const w = WEAPONS[p.weapon!]; if (!w) return;
    this.fireCd = w.rate;
    this.camera.updateMatrixWorld();
    const origin = _v.copy(this.camera.position);
    const dir = this.camera.getWorldDirection(_v2).clone();
    // spread: base x (aimed 0.55 / hip 1.7) + movement + airborne + accumulated bloom; breathing sway on top (matches actor pose)
    const aiming = this.input.rmb;
    const sp = w.spread * (aiming ? 0.55 : 1.7) + this.playerSpeed * 0.0035 + (p.y > 0.05 ? 0.02 : 0) + this.bloom;
    const g1 = (Math.random() + Math.random() - 1), g2 = (Math.random() + Math.random() - 1); // triangular, centre-weighted
    dir.x += g1 * sp + Math.sin(this.time * 1.35) * 0.0016; dir.y += g2 * sp + Math.sin(this.time * 2.7 + 1.3) * 0.0011; dir.z += (Math.random() + Math.random() - 1) * sp; dir.normalize();
    this.bloom = Math.min(0.05, this.bloom + w.bloom);
    const ox = origin.x, oy = origin.y, oz = origin.z;
    let bestT = w.range; let hitA: Actor | null = null; let hitV: Vehicle | null = null;
    const tb = this.city.rayHitShot(ox, oy, oz, dir.x, dir.y, dir.z, w.range); if (tb < bestT) bestT = tb; const hitKind = tb < w.range ? this.city.shotKind : null;
    const a2 = dir.x * dir.x + dir.z * dir.z;
    const circle = (cx: number, cz: number, r: number, y0: number, y1: number) => {
      const fx = ox - cx, fz = oz - cz;
      const b = 2 * (dir.x * fx + dir.z * fz), c = fx * fx + fz * fz - r * r;
      const disc = b * b - 4 * a2 * c; if (disc < 0 || a2 < 1e-9) return Infinity;
      const t = (-b - Math.sqrt(disc)) / (2 * a2); if (t < 0.5) return Infinity;
      const y = oy + dir.y * t; return y >= y0 - 0.1 && y <= y1 + 0.1 ? t : Infinity;
    };
    for (const a of this.actors) {
      if (a.dead || a === p) continue;
      const t = circle(a.x, a.z, 0.55, a.y, a.y + 1.9); if (t < bestT) { bestT = t; hitA = a; hitV = null; }
    }
    for (const v of this.vehicles) {
      if (v === p.vehicle || v.destroyed) continue;
      const off = v.offset;
      for (const s of [1, -1, 0]) {
        const t = circle(v.x + Math.sin(v.heading) * off * s, v.z + Math.cos(v.heading) * off * s, v.radius, 0, 1.8);
        if (t < bestT) { bestT = t; hitV = v; hitA = null; }
      }
    }
    const hx = ox + dir.x * bestT, hy = oy + dir.y * bestT, hz = oz + dir.z * bestT;
    const mz = p.model.gun?.getObjectByName('muzzle'); if (mz) { mz.updateWorldMatrix(true, false); mz.getWorldPosition(_v2); } else p.model.gunHolder.getWorldPosition(_v2);
    this.tracer(_v2.x, _v2.y, _v2.z, hx, hy, hz, w.color, w.vel);
    p.recoil = Math.max(p.recoil, w.kick); p.recoilV = Math.min(8.5, p.recoilV + w.kick * 6); this.camShake = Math.max(this.camShake, 0.05 * w.kick);
    const climb = 0.007 * w.kick * clamp(1 - this.bloom * 6, 0.45, 1); // climb saturates as bloom builds (sustained fire walks, doesn't rocket skyward)
    this.camPitch = clamp(this.camPitch - climb, -0.25, 1.15); this.recoilRecover += climb * 0.65; this.camYaw += (Math.random() - 0.5) * 0.004 * w.kick; // muzzle climb + slight lateral walk, 65% eases back
    this.audio.shot(p.weapon!);
    this.peds.panic(p.x, p.z, 38, 5);
    const fallK = bestT <= w.fall[0] ? 1 : bestT >= w.fall[1] ? w.fall[2] : 1 - (1 - w.fall[2]) * (bestT - w.fall[0]) / (w.fall[1] - w.fall[0]);
    const impact = () => {
      if (hitA && !hitA.dead) { this.damageActor(hitA, w.dmg * fallK, true, p.x, p.z, clamp(w.dmg * fallK * 0.05, 0.4, 2.4)); this.audio.hit(); }
      else if (hitV && !hitV.destroyed) { hitV.damage(w.dmg * 0.6 * fallK); this.particles.sparks(hx, hy, hz, 6); this.audio.hit(); if (hitV.team === 'police') this.addHeat(0.35); }
      else if (bestT < w.range) this.particles.sparks(hx, hy, hz, 5);
    };
    const travel = bestT / w.vel; if (travel > 0.03) this.pendingShots.push({ t: travel, fn: impact }); else impact(); // bullet travel: 360 m/s pistol, 130 m/s arc
    this.lastShot = { t: bestT, kind: hitA ? 'actor' : hitV ? 'vehicle' : bestT < w.range ? (hitKind ?? 'world') : null };
  }

  // ------------------------------------------------------------------ world update
  private lodT = 0;
  /** Tyre smoke, damage smoke/fire and detail-distance (LOD) for cars and pedestrians. */
  private visualFx(dt: number) {
    const cam = this.camera.position;
    this.lodT -= dt; const doLod = this.lodT <= 0; if (doLod) this.lodT = 0.3;
    for (const v of this.vehicles) {
      const d = Math.hypot(v.x - cam.x, v.z - cam.z);
      if (doLod) v.model.setLOD(d > 52);   // doors, decals and small detail drop out beyond 52 m (v4: 75 m): about 15 draw calls per car
      if (d > 90) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = -fz, rz = fx;
      if (v.skid > 0.25 && !v.destroyed && Math.random() < dt * 30 * v.skid) {
        const ax = v.kind === 'truck' || v.kind === 'armored' ? 2.0 : 1.4;
        for (const sd of [-1, 1]) this.particles.smoke(v.x - fx * ax + rx * sd * 0.85, 0.25, v.z - fz * ax + rz * sd * 0.85);
      }
      const frac = v.hp / v.maxHp;
      if (!v.destroyed && frac < 0.4) {
        const hx = v.x + fx * (v.length / 2 - 0.9), hz = v.z + fz * (v.length / 2 - 0.9);
        if (Math.random() < dt * (frac < 0.18 ? 22 : 9)) this.particles.smoke(hx, 1.1, hz);
        if (frac < 0.18 && Math.random() < dt * 10) this.particles.fire(hx, 1.0, hz);
      }
    }
    if (doLod) for (const a of this.actors) { if (a === this.player) { a.model.setLod(0); a.far = false; continue; } if (a.seat) { const d = Math.hypot(a.x - cam.x, a.z - cam.z); a.model.setLod(d < 14 ? 0 : d < 45 ? 1 : 3); continue; } a.setLodByDist(Math.hypot(a.x - cam.x, a.z - cam.z)); }
  }

  private updateWorld(dt: number) {
    this.visualFx(dt);
    this.traffic.update(dt); this.peds.update(dt); this.police.update(dt);
    // vehicles
    for (const v of this.vehicles) {
      if (!v.driverIsPlayer && v.team === 'player') { v.ctrl.throttle = 0; v.ctrl.steer = 0; v.ctrl.hand = true; }
      v.update(dt, this.city);
    }
    this.resolveVehicles(dt);
    // explosions & burning
    for (const v of this.vehicles) {
      if (v.justDestroyed) {
        v.justDestroyed = false;
        this.particles.explosion(v.x, 1, v.z); this.audio.boom();
        const dp = Math.hypot(v.x - this.player.x, v.z - this.player.z); this.camShake = Math.max(this.camShake, clamp(1 - dp / 60, 0, 0.8));
        for (const a of this.actors) if (!a.dead && Math.hypot(a.x - v.x, a.z - v.z) < 7) this.damageActor(a, 50, v.driverIsPlayer || v.team === 'player', v.x, v.z);
        if (dp < 7 && !this.player.vehicle) this.hurtPlayer(35);
        if (v.driverIsPlayer) { this.exitVehicle(true); this.hurtPlayer(30); const p = this.player; p.vy = 5; }
        v.tag = { ...(v.tag || {}), noEnter: true };
      }
      if (v.destroyed && v.burnT > 0 && Math.random() < dt * 14) { this.particles.fire(v.x, 1.1, v.z); if (Math.random() < 0.5) this.particles.smoke(v.x, 1.6, v.z); }
    }
    // gunmen
    for (const a of [...this.actors]) {
      if (a.kind === 'enemy' || a.kind === 'cop' || a.kind === 'npc') updateGunman(this, a, dt);
    }
    // run-over damage
    for (const v of this.vehicles) {
      if (v.destroyed || v.speed < 4.5) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = -fz, rz = fx;
      const byPlayer = v.driverIsPlayer;
      const targets: Actor[] = this.actors; 
      for (const a of targets) {
        if (a.dead || a.hurtT > 0 || a.vehicle) continue;
        const dx = a.x - v.x, dz = a.z - v.z; if (Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
        const lz = dx * fx + dz * fz, lx = dx * rx + dz * rz;
        if (Math.abs(lz) < v.length / 2 + 0.4 && Math.abs(lx) < v.width / 2 + 0.4 && a.y < 1.2) {
          a.hurtT = 0.6; this.damageActor(a, v.speed * 4.5, byPlayer, v.x, v.z, Math.min(8.5, v.speed * 0.6)); a.vy = Math.max(a.vy, Math.min(4.5, v.speed * 0.22)); if (byPlayer) { this.particles.sparks(a.x, 1, a.z, 4); this.camShake = Math.max(this.camShake, 0.2); }
        }
      }
      const p = this.player;
      if (!p.vehicle && !p.dead && v !== p.vehicle && p.y < 1.2) {
        const dx = p.x - v.x, dz = p.z - v.z;
        if (Math.abs(dx) < 5 && Math.abs(dz) < 5) {
          const lz = dx * fx + dz * fz, lx = dx * rx + dz * rz;
          if (Math.abs(lz) < v.length / 2 + 0.4 && Math.abs(lx) < v.width / 2 + 0.4 && p.hurtT <= 0) { p.hurtT = 0.8; this.hurtPlayer(Math.min(40, v.speed * 2.2), v.x, v.z); this.pvx += fx * Math.min(8, v.speed * 0.55); this.pvz += fz * Math.min(8, v.speed * 0.55); p.vy = Math.max(p.vy, Math.min(4, v.speed * 0.2)); }
        }
      }
    }
    for (const a of this.actors) if (a.hurtT > 0) a.hurtT -= dt;
    this.player.hurtT -= dt;
    this.fill.position.set(this.player.x, 4.5, this.player.z); this.fill.intensity = 14 * this.sky.night;
    // headlight for player's vehicle at night
    const pv = this.player.vehicle;
    if (pv && this.sky.night > 0.2 && this.q.shadow >= 0) {
      this.headlight.intensity = 25 * this.sky.night;
      this.headlight.position.set(pv.x + Math.sin(pv.heading) * 2, 1, pv.z + Math.cos(pv.heading) * 2);
      this.headlight.target.position.set(pv.x + Math.sin(pv.heading) * 20, 0, pv.z + Math.cos(pv.heading) * 20);
    } else this.headlight.intensity = 0;
    // free some memory of removed actors
    if (this.actors.length > 300) this.actors = this.actors.filter((a) => !a.remove);
  }

  private resolveVehicles(dt: number) {
    const vs = this.vehicles;
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i];
      for (let j = i + 1; j < vs.length; j++) {
        const b = vs[j];
        const dx = b.x - a.x, dz = b.z - a.z; const reach = (a.length + b.length) / 2 + 0.6;
        if (dx > reach || dx < -reach || dz > reach || dz < -reach) continue;
        let worst = 0;
        for (const sa of [1, -1]) for (const sb of [1, -1]) {
          const ax = a.x + Math.sin(a.heading) * a.offset * sa, az = a.z + Math.cos(a.heading) * a.offset * sa;
          const bx = b.x + Math.sin(b.heading) * b.offset * sb, bz = b.z + Math.cos(b.heading) * b.offset * sb;
          let nx = ax - bx, nz = az - bz; const d = Math.hypot(nx, nz); const rr = a.radius + b.radius;
          if (d >= rr || d < 1e-4) continue;
          nx /= d; nz /= d; const pen = rr - d;
          const ma = a.phys.mass, mb = b.phys.mass; const tot = ma + mb;
          a.x += nx * pen * (mb / tot) * 0.6; a.z += nz * pen * (mb / tot) * 0.6;
          b.x -= nx * pen * (ma / tot) * 0.6; b.z -= nz * pen * (ma / tot) * 0.6;
          const vrel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
          if (vrel < 0) {
            // crumpling cars: restitution 0.12 (was 0.3, too bouncy), plus tangential friction so sideswipes scrub speed and
            // off-centre hits spin both cars instead of sliding through each other like billiard balls
            const j2 = (-(1 + 0.12) * vrel) / (1 / ma + 1 / mb);
            a.vx += (j2 / ma) * nx; a.vz += (j2 / ma) * nz; b.vx -= (j2 / mb) * nx; b.vz -= (j2 / mb) * nz;
            const tx2 = -nz, tz2 = nx, vtRel = (a.vx - b.vx) * tx2 + (a.vz - b.vz) * tz2;
            const jt = clamp(-vtRel / (1 / ma + 1 / mb), -0.45 * j2, 0.45 * j2); // friction impulse capped at mu * normal impulse
            a.vx += (jt / ma) * tx2; a.vz += (jt / ma) * tz2; b.vx -= (jt / mb) * tx2; b.vz -= (jt / mb) * tz2;
            const spin = (v: Vehicle, s: number, jx: number, jz: number) => { const fx2 = Math.sin(v.heading), fz2 = Math.cos(v.heading); v.yawVel = clamp(v.yawVel + (s * v.offset * (fz2 * jx - fx2 * jz) * 2.2) / (v.phys.mass * v.length), -1.1, 1.1); };
            spin(a, sa, (j2 * nx + jt * tx2) / ma, (j2 * nz + jt * tz2) / ma);
            spin(b, sb, -(j2 * nx + jt * tx2) / mb, -(j2 * nz + jt * tz2) / mb);
            worst = Math.max(worst, -vrel);
          }
        }
        for (const v of [a, b]) { const fx3 = Math.sin(v.heading), fz3 = Math.cos(v.heading); v.fs = v.vx * fx3 + v.vz * fz3; v.ls = v.vx * -fz3 + v.vz * fx3; }
        if (worst > 5 && a.hitCool <= 0 && b.hitCool <= 0) {
          a.damage((worst - 5) * 1.4 * (b.phys.mass / a.phys.mass)); b.damage((worst - 5) * 1.4 * (a.phys.mass / b.phys.mass));
          a.hitCool = b.hitCool = 0.35;
          this.particles.sparks((a.x + b.x) / 2, 0.8, (a.z + b.z) / 2, 8); this.audio.crash();
          if (a.driverIsPlayer || b.driverIsPlayer) {
            this.camShake = Math.max(this.camShake, clamp(worst / 25, 0.1, 0.6));
            const o = a.driverIsPlayer ? b : a;
            if (o.team === 'police') this.addHeat(0.25);
          }
        }
      }
    }
    void dt;
  }

  // ------------------------------------------------------------------ mission trigger / markers
  makeBeam(color: number) {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 70, 12, 1, true), mat); cyl.position.y = 35; g.add(cyl);
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.4, 3.2, 28), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, fog: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.2; g.add(ring);
    this.scene.add(g); return g;
  }
  private beamColor(k: Marker['kind']) {
    return { goal: 0x35f0ff, item: 0x7dff5a, cp: 0xff3fb4, cp2: 0x884470, target: 0xff4a4a, start: 0xffd34a, zone: 0xffa030 }[k];
  }
  setMarkers(list: Marker[]) { this.markers = list; }

  private updateBeams() {
    const list = this.markers;
    while (this.beams.length < list.length) this.beams.push(this.makeBeam(0xffffff));
    for (let i = 0; i < this.beams.length; i++) {
      const b = this.beams[i];
      if (i >= list.length) { b.visible = false; continue; }
      const m = list[i]; b.visible = true; b.position.set(m.x, 0, m.z);
      const col = this.beamColor(m.kind);
      b.children.forEach((c) => (((c as THREE.Mesh).material) as THREE.MeshBasicMaterial).color.setHex(col));
      const s = m.kind === 'cp2' ? 0.6 : m.kind === 'zone' ? 4 : 1;
      b.scale.set(s, m.kind === 'cp2' ? 0.4 : 1, s);
    }
  }

  private updateWorldMission(dt: number) {
    this.missionCooldown -= dt;
    this.updateBeams();
    const m = this.nextMission();
    const show = !this.missions.active && !!m && this.state === 'playing';
    this.startBeam.visible = show;
    if (!show || !m) return;
    const poi = POIS[m.start];
    this.startBeam.position.set(poi.x, 0, poi.z);
    this.markers = [...this.markers.filter((k) => k.kind !== 'start'), { x: poi.x, z: poi.z, kind: 'start', label: `${m.id} ${m.title}` }];
    this.objective.title = `Next: ${m.id} ${m.title}`; this.objective.text = `Go to ${this.nameText(poi.name)}`; this.objective.timer = null; this.objective.extra = '';
    const p = this.player;
    if (this.missionCooldown <= 0 && Math.hypot(p.x - poi.x, p.z - poi.z) < 8) this.missions.startFlow(m, true);
  }

  // ------------------------------------------------------------------ camera
  /** Camera state (persisted between frames so every value is damped and mode changes blend instead of jumping). */
  private camVeh: Vehicle | null = null; private driveK = 0; private camDist = 5.2; private camSh = 0.35; private camSide = 1; private camSideT = 0; private camLift = 0; private camTY = 0; private camVLim = 99; private camEnv = 99; private camNX = new Float32Array(80); private camNZ = new Float32Array(80);
  /** Debug/test info for the camera collision route harness. */
  camInfo = { dist: 0, limit: 0, shoulder: 0, lift: 0, vehBlock: false, driveK: 0, clip: false, src: '', push: 0 };

  /** If a point (lens, probe) is inside any vehicle's box it is pushed out sideways along the shortest axis. Returns true if it moved. */
  pushOutOfVehicles(v: THREE.Vector3, margin = 0.35): boolean {
    let moved = false;
    for (const o of this.vehicles) {
      if (o.destroyed || Math.abs(o.x - v.x) > 8 || Math.abs(o.z - v.z) > 8) continue;
      const ch = Math.cos(o.heading), sh = Math.sin(o.heading), hl = o.length / 2 + margin, hw = o.width / 2 + margin;
      const roof = o.kind === 'truck' || o.kind === 'armored' || o.kind === 'van' ? 3.0 : 1.75;
      const dx = v.x - o.x, dz = v.z - o.z, lx = dx * ch - dz * sh, lz = dx * sh + dz * ch;
      if (Math.abs(lx) >= hw || Math.abs(lz) >= hl || v.y >= roof) continue;
      const ex = hw - Math.abs(lx), ez = hl - Math.abs(lz);
      let nx = lx, nz = lz; if (ex < ez) nx = Math.sign(lx || 1) * hw; else nz = Math.sign(lz || 1) * hl;
      v.x = o.x + nx * ch + nz * sh; v.z = o.z - nx * sh + nz * ch; moved = true;
    }
    return moved;
  }

  /** Nearest other-vehicle box crossing the camera ray: returns {t, roof} of the first blocking sample or null. */
  camVehicleBlock(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number, own: Vehicle | null): { t: number; roof: number } | null {
    for (const o of this.vehicles) {
      if (o === own || o.destroyed) continue;
      if (Math.abs(o.x - ox) > maxT + 6 || Math.abs(o.z - oz) > maxT + 6) continue;
      const ch = Math.cos(o.heading), sh = Math.sin(o.heading), hl = o.length / 2 + 0.25, hw = o.width / 2 + 0.25;
      const roof = o.kind === 'truck' || o.kind === 'armored' || o.kind === 'van' ? 3.0 : 1.75;
      for (let t = 0.6; t <= maxT; t += 0.35) {
        const wx = ox + dx * t - o.x, wz = oz + dz * t - o.z;
        const lx = wx * ch - wz * sh, lz = wx * sh + wz * ch;
        if (Math.abs(lx) < hw && Math.abs(lz) < hl && oy + dy * t < roof) return { t, roof };
      }
    }
    return null;
  }

  private updateCamera(dt: number) {
    const p = this.player, seated = p.vehicle;
    if (seated) this.camVeh = seated;
    // on-foot <-> driving blend: asymmetric so entering feels quick and leaving settles gently; no hard jump of distance / FOV / target
    this.driveK = damp(this.driveK, seated ? 1 : 0, seated ? 2.8 : 3.4, dt);
    if (!seated && this.driveK < 0.004) { this.driveK = 0; this.camVeh = null; }
    // teleports / silent exits far from the old car: forget it instead of easing the lens across the map
    if (!seated && this.camVeh && Math.hypot(this.camVeh.x - p.x, this.camVeh.z - p.z) > 10) { this.driveK = 0; this.camVeh = null; }
    const veh = this.camVeh, dk = this.driveK;
    const aiming = !seated && !!p.weapon && this.input.rmb && !p.carAnim;
    this.aimK = damp(this.aimK, aiming ? 1 : 0, 9, dt);
    // follow target: player blended into the car as the driving factor rises (player walks to the door / out of it while the camera eases across)
    const rawX = veh ? p.x + (veh.x - p.x) * dk : p.x, rawZ = veh ? p.z + (veh.z - p.z) * dk : p.z;
    if (!this.camTInit) { this.camT.set(rawX, p.y, rawZ); this.camTInit = true; this.camTY = p.y; }
    const vSpeed = veh ? veh.speed : 0;
    const lag = 18 + ((10 - Math.min(3, vSpeed * 0.05)) - 18) * dk; // driving target trails ~v/lambda (<=5 m at 35 m/s, was ~10 m)
    this.camT.x = damp(this.camT.x, rawX, lag, dt); this.camT.z = damp(this.camT.z, rawZ, lag, dt);
    if (Math.hypot(this.camT.x - rawX, this.camT.z - rawZ) > 6) this.camT.set(rawX, p.y, rawZ);
    this.camTY = damp(this.camTY, p.y * (1 - dk), 10, dt);            // jumps / landings move the target softly
    const tx = this.camT.x, tz = this.camT.z, ty = 1.5 * dk + (this.camTY + 1.55 - p.landK * 0.07) * (1 - dk); // landing dip follows the knees
    const hasW = !!p.weapon;
    const footDist = (hasW ? 4.0 : 5.0) + (2.4 - (hasW ? 4.0 : 5.0)) * this.aimK;
    const driveDist = veh ? 7.6 + vSpeed * 0.11 + (veh.kind === 'truck' || veh.kind === 'armored' || veh.kind === 'van' ? 2.5 : 0) + (veh.fs < -2 ? 0.8 : 0) : 8.2;
    let want = footDist + (driveDist - footDist) * dk;
    const footSh = (hasW ? 0.75 : 0.35) + (1.0 - (hasW ? 0.75 : 0.35)) * this.aimK;
    // driving: stay behind the car (reverse does NOT flip the camera); slowly recentre when the mouse is idle
    if (seated && veh && !p.carAnim) {
      const idle = performance.now() - this.input.lastMouseMove > 1100 && !this.input.key('ArrowLeft') && !this.input.key('ArrowRight');
      if (idle) this.camYaw = wrapAngle(this.camYaw + angleDiff(this.camYaw, veh.heading) * Math.min(1, dt * (veh.fs < -2 ? 0.9 : 1.6 + Math.min(1.4, vSpeed * 0.03))));
      if (this.camPitch > 0.5 || this.camPitch < 0.1) { /* respect the player's pitch */ } else this.camPitch = damp(this.camPitch, 0.2, 0.8, dt);
    }
    const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
    const dx = -Math.sin(this.camYaw) * cp, dz = -Math.cos(this.camYaw) * cp, dy = sp;
    const rx = -Math.cos(this.camYaw), rz = Math.sin(this.camYaw);

    // ---- shoulder: signed, collision-checked, swaps side when the wall is on the aiming side (never puts the lens/origin inside geometry)
    const wantMag = footSh * (1 - dk);
    this.camSideT += dt;
    // side clearance as an angular envelope (same idea as the distance envelope below): a corner crossing the side ray shrinks the shoulder over several degrees, never in one frame
    const shEnv = (sgn: number) => {
      const base = this.camYaw + sgn * Math.PI / 2, maxLen = wantMag + 0.4; let c = maxLen;
      if (wantMag <= 0.01) return c;
      const e = this.city.rayHit(tx, ty, tz, -Math.sin(base), 0, -Math.cos(base), maxLen); if (e < maxLen) c = e - 0.3;
      for (let k = Math.ceil((base - CAM_SH_W) / CAM_SH_D), k1 = Math.floor((base + CAM_SH_W) / CAM_SH_D); k <= k1; k++) {
        const b = k * CAM_SH_D, h = this.city.rayHit(tx, ty, tz, -Math.sin(b), 0, -Math.cos(b), maxLen); if (h >= maxLen) continue;
        const w = h - 0.3 + Math.abs(b - base) * CAM_SH_SLOPE; if (w < c) c = w;
      }
      return c;
    };
    const clearR = shEnv(1), clearL = shEnv(-1);
    const free = (side: number) => (side > 0 ? clearR : clearL);
    if (wantMag > 0.25 && this.camSideT > 0.7 && free(this.camSide) < wantMag * 0.55 && free(-this.camSide) > wantMag * 0.9) { this.camSide = -this.camSide; this.camSideT = 0; }
    const shLimit = Math.max(0, free(this.camSide));
    const shTarget = this.camSide * Math.min(wantMag, shLimit);
    this.camSh = damp(this.camSh, shTarget, 10, dt);
    if (Math.abs(this.camSh) > shLimit) this.camSh = Math.sign(this.camSh) * shLimit;   // hard clamp: smooth easing, never clips
    const shoulder = this.camSh;
    const ox = tx + rx * shoulder, oz = tz + rz * shoulder;

    // ---- distance: wall ray from the shoulder origin; pull-in is immediate-but-eased with a hard limit, release is slow
    const reach = want + 0.6;
    // Collision envelope (replaces "one ray + eased pull-in"): limit(theta) = min over nearby view directions a of ( hit(a) - margin + SLOPE*|a - theta| ).
    // It contains the exact centre ray (so the lens can never be placed behind a wall) but is Lipschitz in the view angle, so a convex building corner
    // (hit distance jumps from "far" to "near") turns into a ramp spread over ~35 degrees of turn instead of a one-frame pop.
    // The sampling grid is fixed in WORLD yaw (not relative to the view) so the samples do not slide and alias while turning.
    let limit = Infinity; let src = '';
    const wall = this.city.rayHit(ox, ty, oz, dx, dy, dz, reach); const exactLim = wall < reach ? wall - 0.55 : Infinity; if (wall < reach && this.camDebug) src = 'centre ' + wall.toFixed(2);
    if (this.city.anyWithin(ox, oz, reach + 0.5)) {                // open street: nothing in reach -> skip the fan entirely
      const RL = 0.55, H = this.camH;
      const k0 = Math.ceil((this.camYaw - CAM_FAN_W) / CAM_FAN_D), n = Math.min(CAM_H_MAX, Math.floor((this.camYaw + CAM_FAN_W) / CAM_FAN_D) - k0 + 1);
      const NX = this.camNX, NZ = this.camNZ;
      for (let i = 0; i < n; i++) { const ya = (k0 + i) * CAM_FAN_D; H[i] = this.city.rayHit(ox, ty, oz, -Math.sin(ya) * cp, dy, -Math.cos(ya) * cp, reach); NX[i] = this.city.hitNX; NZ[i] = this.city.hitNZ; }
      for (let i = 0; i < n; i++) {
        const hh = H[i]; if (hh >= reach) continue;
        const ya = (k0 + i) * CAM_FAN_D, aD = Math.abs(ya - this.camYaw);
        // Lipschitz relaxation for EVERY sample (continuous in view angle AND in walking position; flagging "silhouette" samples would itself flicker).
        // cone = lens radius seen from the origin (capped): walls inside it get no relaxation -> sphere-sweep clearance. Slope is raised for near hits so even a
        // wall 0.6 m away entering the fan edge lands at the wanted distance (no step at the fan boundary).
        const cone = Math.min(0.2, 0.45 / Math.max(0.6, hh)), sl = Math.max(CAM_FAN_SLOPE, (reach - hh - 0.05) / CAM_FAN_W);
        // sphere-sweep margin: a lens of radius LENS_R needs LENS_R of clearance PERPENDICULAR to the wall, so a grazing ray needs a longer margin along itself
        const cn = Math.abs(-Math.sin(ya) * NX[i] - Math.cos(ya) * NZ[i]) * cp, rm = cn > 0.05 ? clamp(CAM_LENS_R / cn, RL, CAM_MARGIN_MAX) : RL;
        const wl = hh - rm + Math.max(0, aD - cone) * sl;
        if (wl < limit) { limit = wl; if (this.camDebug) src = 'fan d=' + (ya - this.camYaw).toFixed(2) + ' h=' + hh.toFixed(2); }
      }
    }
    // props (poles, signs, trunks, barriers, billboards ...): analytic capsule in the same envelope -> continuous in view angle AND in walking position; low props the lens can look over are skipped by the height test
    for (const a of this.city.nearProps(ox, oz)) {
      const mx = (a.minX + a.maxX) / 2, mz = (a.minZ + a.maxZ) / 2, rr = Math.hypot(a.maxX - a.minX, a.maxZ - a.minZ) / 2 + 0.2;
      const vx = mx - ox, vz = mz - oz, dpp = Math.hypot(vx, vz); if (dpp - rr < 2.2 || dpp > reach + rr) continue;   // props glued to the hero are ignored (the lens is already beyond them) - with a smooth blend below, so crossing 2.2 m is not a step
      const yAt = ty + dy * dpp / Math.max(0.2, cp); if (yAt > a.h + 0.5 || yAt < (a.y0 ?? 0) - 0.5) continue;
      if (dx * vx + dz * vz <= 0) continue;
      const ang = Math.abs(Math.atan2(dx * vz - dz * vx, dx * vx + dz * vz)); const rho = Math.asin(Math.min(0.99, rr / dpp));
      if (ang > rho + 0.35) continue;
      const blend = clamp((dpp - rr - 2.2) / 1.2, 0, 1), sb = blend * blend * (3 - 2 * blend);
      const wl = Math.max(CAM_PROP_FLOOR, dpp - rr - 0.55) + CAM_PROP_SLOPE * Math.max(0, ang - rho) + (1 - sb) * reach; if (wl < limit) { limit = wl; if (this.camDebug) src = 'prop ' + (a.kind || '?') + ' d=' + dpp.toFixed(2); }
    }
    if (!Number.isFinite(limit)) limit = 99;
    // The envelope is a SOFT clearance (margin + cone): walking past a corner can make it drop faster than anything is really approaching, so its pull-in is velocity-limited;
    // the exact centre ray (hard) and the lens push-out below still guarantee the lens never ends up inside a building.
    this.camEnv = Math.min(this.camEnv, want + 0.6);
    const yawRate = Math.abs(angleDiff(this.camYaw, this.camYawPrev)) / Math.max(1e-3, dt); this.camYawPrev = this.camYaw;
    const pullRate = Math.min(24, CAM_PULL_RATE + 3 * Math.pow(yawRate, 1.7));         // the envelope's own geometric rate (slope x turn speed) is always allowed -> a fast flick tracks the envelope, so the exact ray never has to step
    this.camEnv = limit < this.camEnv ? Math.max(limit, this.camEnv - pullRate * dt) : limit;
    limit = Math.min(exactLim, this.camEnv);
    const vb = this.camVehicleBlock(ox, ty, oz, dx, dy, dz, want, veh);
    let lift = 0, vLim = 99;
    if (vb) {                                                   // a truck / car between the lens and the hero: climb over it first, pull in only if climbing is not enough
      const need = (vb.roof + 0.35 - (ty + dy * vb.t)) * (want / Math.max(0.6, vb.t));
      lift = clamp(need, 0, 2.4);
      if (need > 2.4) vLim = Math.max(1.4, vb.t - 0.4);
    }
    this.camVLim = Math.min(this.camVLim, want + 0.6);                              // a pull-in never starts from "no limit" far above the lens
    if (vLim < this.camVLim) this.camVLim = Math.max(vLim, this.camVLim - 3 * dt); else this.camVLim = damp(this.camVLim, vLim, 2.5, dt);   // vehicles are soft obstacles: velocity-limited ramp, never a one-frame jump
    limit = Math.min(limit, this.camVLim);
    this.camLift = lift > this.camLift ? Math.min(damp(this.camLift, lift, 7, dt), this.camLift + 2.2 * dt) : Math.max(damp(this.camLift, lift, 2.5, dt), this.camLift - 2.2 * dt);
    limit = Math.max(1.3 - 0.5 * this.aimK, limit);               // aiming: the 1 m shoulder offset keeps the lens clear of the head, so it may sit closer instead of being forced into the wall and pushed out sideways
    const soft = want > this.camDist ? Math.min(damp(this.camDist, want, 2.6, dt), this.camDist + 3 * dt) : damp(this.camDist, want, 12, dt);   // rate-limited recovery (never a lunge when a wall lets go)
    this.camDist = Math.min(soft, limit);
    const dist = this.camDist;
    const tight = clamp((2.3 - dist) / 1.0, 0, 1);               // backed against a wall: rise a little and look down at the hero instead of clipping into his head
    const sh = this.camShake; const tt = performance.now() / 1000;
    const cx0 = ox + dx * dist, cz0 = oz + dz * dist;
    const shA = sh * (0.35 + 0.65 * sh) * 0.26; // trauma^~2 amplitude: small shakes stay subtle, explosions still punch (was linear 0.3 m at 7.5 Hz = jitter)
    let cx = cx0 + (Math.sin(tt * 31) + 0.55 * Math.sin(tt * 53 + 1.7)) * shA, cz = cz0 + (Math.cos(tt * 27) + 0.55 * Math.sin(tt * 47 + 0.6)) * shA;
    const cy = Math.max(0.55, ty + dy * dist + this.camLift + tight * 0.7 + (Math.sin(tt * 37 + 2.1) + 0.5 * Math.sin(tt * 61)) * shA);
    { // lens vs. BUILDINGS: the push-out component ALONG the view is applied at once (hard guarantee), the SIDEWAYS component is damped (a hard sideways shove swings the view)
      const px0 = cx, pz0 = cz, c = this.city.collideCircle(cx, cz, 0.45, true, cy, 1); const pxd = c.x - px0, pzd = c.z - pz0, inv = 1 / Math.max(0.2, cp);
      const ux = dx * inv, uz = dz * inv, along = pxd * ux + pzd * uz, lat = -pxd * uz + pzd * ux;
      this.camPushLat = damp(this.camPushLat, lat, Math.abs(lat) < 1e-4 ? 6 : 14, dt);
      // along-view push: rate-limited, but the lens never sits more than 0.2 m deeper than the exact push-out (>= 0.25 m of clearance always remains, near plane is 0.1 m)
      let pa = this.camPushAlong + clamp(along - this.camPushAlong, -3.5 * dt, 3.5 * dt);
      if (along > 0) pa = Math.max(pa, along - 0.2); else if (along < 0) pa = Math.min(pa, along + 0.2);
      this.camPushAlong = pa;
      cx = px0 + ux * pa - uz * this.camPushLat; cz = pz0 + uz * pa + ux * this.camPushLat; this.camInfo.push = pa;
    }
    { // lens vs. PROPS (thin poles / signs / trunks): damped in both axes - a pole is thin, so the lens may graze it for a few frames instead of flipping side (a push-out near a pole axis is a topological discontinuity)
      const pp = this.city.collideCircle(cx, cz, 0.45, true, cy, 2);
      this.camPropX = damp(this.camPropX, pp.x - cx, 12, dt); this.camPropZ = damp(this.camPropZ, pp.z - cz, 12, dt);
      cx += this.camPropX; cz += this.camPropZ;
    }
    this.camera.position.set(cx, cy, cz);
    // the view direction is the CONTROL direction: lens displacement (push-out, shake) slides the camera, it never swings the view (no yaw snaps at close range)
    // look-ahead: aim the lens up the road by up to 2.8 m at speed so corners/braking zones are readable earlier
    const la = veh ? clamp(vSpeed * 0.09, 0, 2.8) * dk : 0;
    const laSide = veh ? clamp(-veh.loadLat * 0.055, -0.55, 0.55) * dk : 0; // glance into the corner with lateral load
    this.camera.lookAt(ox + (cx - cx0) + (veh ? Math.sin(veh.heading) * la + Math.cos(veh.heading) * laSide : 0), ty + 0.1 - 0.4 * dk - tight * 0.25, oz + (cz - cz0) + (veh ? Math.cos(veh.heading) * la - Math.sin(veh.heading) * laSide : 0));
    // roll follows actual lateral load (m/s^2), not raw steer input, so it builds with weight transfer and settles in a slide
    this.camRoll = damp(this.camRoll, (veh ? clamp(-veh.loadLat * 0.004, -0.035, 0.035) : 0) * dk + Math.sin(tt * 29) * sh * (0.35 + 0.65 * sh) * 0.02, 6, dt);
    this.camera.rotateZ(this.camRoll);
    const sprintK = clamp((p.animSpeed - 4.2) / 2.2, 0, 1) * (1 - dk) * (p.dead ? 0 : 1);
    const footFov = 65 + (46 - 65) * this.aimK + 4 * sprintK * (1 - this.aimK);
    const driveFov = 62 + 13 * (1 - Math.exp(-vSpeed / 28)); // saturating speed FOV: ~72 deg at 38 m/s, ~73 at 56 (was 76/82, too distorted)
    const targetFov = footFov + (driveFov - footFov) * dk;
    this.camera.fov = damp(this.camera.fov, targetFov, targetFov > this.camera.fov ? 2.2 : 3.5, dt); this.camera.updateProjectionMatrix(); // widen slowly, narrow quicker: no FOV pumping
    const ci = this.camInfo; ci.dist = dist; ci.limit = limit; ci.shoulder = shoulder; ci.lift = this.camLift; ci.vehBlock = !!vb; ci.driveK = dk; ci.clip = false; ci.src = src;
  }

  get districtName() { const p = this.player; return DISTRICT_NAMES[districtAt(p.x, p.z)]; }
}

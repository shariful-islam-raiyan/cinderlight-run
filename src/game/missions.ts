import * as THREE from 'three';
import story from '../data/story.json';
import { POIS } from '../world/city';
import { Vehicle } from '../entities/vehicle';
import { Actor } from '../entities/actor';
import { CarKind } from '../entities/models';
import { clamp, rand } from '../util';
import { cautionCap, driveToward, followPath, roadPointNear, routeTo, setPath, spawnEnemy, driveTag } from './ai';
import type { Game } from './game';

export interface Marker { x: number; z: number; kind: 'goal' | 'item' | 'cp' | 'cp2' | 'target' | 'start' | 'zone'; label?: string }
export interface MissionDef {
  id: string; chapter: number; title: string; start: string; objective: string; intro: string[][]; outro: string[][];
  success: string; fail: string; reward: { money: number; text: string }; unlocks: string; steps: any[];
}
export type StepResult = 'run' | 'ok' | 'fail';

let _all: MissionDef[] | null = null;
export function allMissions(): MissionDef[] {
  if (!_all) _all = (story.chapters as any[]).flatMap((c) => c.missions.map((m: any) => ({ ...m, chapter: c.n })));
  return _all!;
}
export const chapters = story.chapters as { n: number; title: string; summary: string; missions: any[] }[];
const WEAPON_REWARD: Record<string, string> = { '1.2': 'pistol', '7.2': 'smg', '8.3': 'arc' };

const ptOf = (v: string | number[]): { x: number; z: number; name: string } => {
  if (typeof v === 'string') { const p = POIS[v]; return { x: p.x, z: p.z, name: p.name }; }
  return { x: v[0], z: v[1], name: 'checkpoint' };
};

abstract class Step {
  failReason = '';
  constructor(protected g: Game, protected def: any, protected m: MissionDef) {}
  abstract start(): void;
  abstract update(dt: number): StepResult;
  end(): void { /* cleanup */ }
  protected obj(text: string, timer: number | null = null, extra = '') {
    this.g.objective.title = `${this.m.id} ${this.m.title}`; this.g.objective.text = text; this.g.objective.timer = timer; this.g.objective.extra = extra;
  }
  protected failWith(r: string): StepResult { this.failReason = r; return 'fail'; }
  protected ensureWeapon() {
    const g = this.g;
    if (!g.save.weapons.length) g.save.weapons.push('pistol');
    if (!g.player.vehicle && !g.player.weapon) g.player.setWeapon(g.save.weapons[0]);
  }
}

// ------------------------------------------------------------ reach
class ReachStep extends Step {
  t = { x: 0, z: 0, name: '' }; time: number | null = null; hintT = 0;
  start() {
    this.t = ptOf(this.def.to); this.time = this.def.time ?? null;
    if (this.def.car && !this.g.player.vehicle) this.g.ensurePlayerCar('sedan');
  }
  update(dt: number): StepResult {
    const g = this.g, p = g.player;
    if (this.time !== null) { this.time -= dt; if (this.time <= 0) return this.failWith('Time ran out.'); }
    const dist = Math.hypot(p.x - this.t.x, p.z - this.t.z);
    g.setMarkers([{ x: this.t.x, z: this.t.z, kind: 'goal' }]);
    const needCar = this.def.car && !p.vehicle;
    this.obj(needCar ? `Get in a car (E). ${this.def.text}` : `${this.def.text} (${Math.round(dist)} m)`, this.time);
    if (dist < 9) { if (!needCar) return 'ok'; g.hint('You need to arrive in a car.'); }
    return 'run';
  }
}

// ------------------------------------------------------------ race
class RaceStep extends Step {
  cps: { x: number; z: number }[] = []; idx = 0; time = 0; countdown = 3.4; rivals: Vehicle[] = []; rIdx = new Map<Vehicle, number>(); done = false;
  start() {
    const g = this.g, p = g.player;
    this.cps = this.def.cps.map((c: any) => ptOf(c)); this.time = this.def.time;
    if (!p.vehicle) g.ensurePlayerCar('sports', 0xff3fb4);
    const n = this.def.rivals ?? 0;
    const ch = this.m.chapter;
    const rp = roadPointNear(p.x, p.z);
    const cp0 = this.cps[0];
    const axisZ = rp.heading === 0;
    const heading = axisZ ? (cp0.z >= rp.z ? 0 : Math.PI) : cp0.x >= rp.x ? Math.PI / 2 : -Math.PI / 2;
    const fx = Math.sin(heading), fz = Math.cos(heading), rx = -fz, rz = fx;
    for (let i = 0; i < n; i++) {
      const lane = i % 2 === 0 ? 3.6 : -3.6, back = 7 + Math.floor(i / 2) * 7;
      const kind: CarKind = ch >= 6 ? 'sports' : 'coupe';
      const colors = [0xe84393, 0x2e86c1, 0xe67e22, 0x17a589, 0x7d3c98];
      const v = g.spawnVehicle(kind, colors[i % colors.length], rp.x + rx * lane - fx * back, rp.z + rz * lane - fz * back, heading, 'rival');
      v.mission = true; v.tag = { rival: true, cap: 28 + ch * 1.5 + rand(-1.5, 1.5), noEnter: true };
      this.rivals.push(v); this.rIdx.set(v, 0);
      setPath(v, cp0.x, cp0.z);
    }
  }
  update(dt: number): StepResult {
    const g = this.g, p = g.player; const n = this.cps.length;
    if (this.countdown > 0) {
      this.countdown -= dt;
      for (const v of this.rivals) { v.ctrl.throttle = 0; v.ctrl.hand = true; v.ctrl.steer = 0; }
      this.obj(this.countdown > 0.4 ? `Get ready... ${Math.ceil(this.countdown - 0.4)}` : 'GO!', this.time);
      g.setMarkers([{ x: this.cps[0].x, z: this.cps[0].z, kind: 'cp' }]);
      return 'run';
    }
    this.time -= dt; if (this.time <= 0) return this.failWith('Time ran out.');
    const c = this.cps[this.idx];
    if (Math.hypot(p.x - c.x, p.z - c.z) < 13) { this.idx++; g.audio.pickup(); if (this.idx >= n) return 'ok'; g.toast(`Checkpoint ${this.idx}/${n}`); }
    for (const v of this.rivals) {
      let ri = this.rIdx.get(v)!;
      if (v.destroyed) continue;
      const rc = this.cps[Math.min(ri, n - 1)];
      if (Math.hypot(v.x - rc.x, v.z - rc.z) < 15) { ri++; this.rIdx.set(v, ri); if (ri >= n) return this.failWith('A rival won the race.'); const nc = this.cps[ri]; setPath(v, nc.x, nc.z); }
      let cap = v.tag.cap * (ri > this.idx + 1 ? 0.8 : ri < this.idx - 1 ? 1.15 : 1);
      cap = cautionCap(g, v, cap, false); // rivals brake for queues/each other/peds instead of pile-driving (lights still run: it's a race)
      v.ctrl.hand = false;
      followPath(v, cap, dt, false);
    }
    const mk: any[] = [{ x: this.cps[this.idx].x, z: this.cps[this.idx].z, kind: 'cp' }];
    if (this.idx + 1 < n) mk.push({ x: this.cps[this.idx + 1].x, z: this.cps[this.idx + 1].z, kind: 'cp2' });
    g.setMarkers(mk);
    let pos = 1;
    for (const v of this.rivals) { const ri = this.rIdx.get(v)!; if (ri > this.idx) pos++; else if (ri === this.idx) { const q = this.cps[this.idx]; if (Math.hypot(v.x - q.x, v.z - q.z) < Math.hypot(p.x - q.x, p.z - q.z)) pos++; } }
    this.obj(`${this.def.text}: checkpoint ${this.idx + 1}/${n}`, this.time, this.rivals.length ? `Position ${pos}/${this.rivals.length + 1}` : '');
    return 'run';
  }
  end() { for (const v of this.rivals) this.g.removeVehicle(v); this.rivals = []; }
}

// ------------------------------------------------------------ collect
interface Item { x: number; z: number; mesh: THREE.Group }
class CollectStep extends Step {
  items: Item[] = []; got = 0; n = 0; time: number | null = null; spin = 0;
  start() {
    const g = this.g; const c = ptOf(this.def.center); this.n = this.def.n; this.time = this.def.time ?? null;
    const label = String(this.def.text).toLowerCase();
    const color = label.includes('crate') ? 0xffb020 : label.includes('chip') ? 0x7dff5a : label.includes('drive') ? 0xff3fb4 : label.includes('cash') ? 0xffd34a : 0x35f0ff;
    let guard = 0;
    while (this.items.length < this.n && guard++ < 400) {
      const a = Math.random() * Math.PI * 2, r = rand(25, this.def.radius);
      const rp = roadPointNear(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r);
      const x = rp.x + (rp.heading === 0 ? rand(-3, 3) : 0), z = rp.z + (rp.heading === 0 ? 0 : rand(-3, 3));
      if (Math.abs(x) > 620 || Math.abs(z) > 620) continue;
      if (this.items.some((q) => Math.hypot(q.x - x, q.z - z) < 28)) continue;
      if (g.city.collideCircle(x, z, 1.4).hit) continue; // never bury a collectible inside a prop/building footprint
      const grp = new THREE.Group();
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 0), new THREE.MeshBasicMaterial({ color }));
      const halo = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.07, 6, 18), new THREE.MeshBasicMaterial({ color }));
      core.position.y = 1.4; halo.position.y = 1.4; grp.add(core, halo); grp.position.set(x, 0, z);
      g.scene.add(grp); this.items.push({ x, z, mesh: grp });
    }
    if (this.def.wanted) g.setHeat(this.def.wanted);
  }
  update(dt: number): StepResult {
    const g = this.g, p = g.player;
    if (this.time !== null) { this.time -= dt; if (this.time <= 0) return this.failWith('Time ran out.'); }
    this.spin += dt;
    const reach = p.vehicle ? 5 : 3.4;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.mesh.rotation.y = this.spin * 2; it.mesh.children[0].position.y = 1.4 + Math.sin(this.spin * 3 + i) * 0.25; it.mesh.children[1].rotation.x = this.spin * 2;
      if (Math.hypot(p.x - it.x, p.z - it.z) < reach) {
        g.scene.remove(it.mesh); this.items.splice(i, 1); this.got++; g.audio.pickup(); g.toast(`${this.got}/${this.n}`);
      }
    }
    if (this.got >= this.n) return 'ok';
    g.setMarkers(this.items.map((it) => ({ x: it.x, z: it.z, kind: 'item' as const })));
    this.obj(`${this.def.text}: ${this.got}/${this.n}`, this.time, this.g.stars > 0 ? 'Wanted! Police are after you.' : '');
    return 'run';
  }
  end() { for (const it of this.items) this.g.scene.remove(it.mesh); this.items = []; }
}

// ------------------------------------------------------------ eliminate
class EliminateStep extends Step {
  foes: Actor[] = []; c = { x: 0, z: 0, name: '' }; n = 0;
  start() {
    const g = this.g; this.c = ptOf(this.def.at); this.n = this.def.n; this.ensureWeapon();
    const ch = this.m.chapter;
    const look = this.m.id === '10.2' || this.m.id === '5.2' || ch === 5 ? 'guard' : ch >= 7 ? 'trooper' : 'collector';
    const hp = look === 'trooper' ? 100 : look === 'guard' ? 70 : 55;
    for (let i = 0; i < this.n; i++) {
      const axisZ = Math.random() < 0.5; const off = (Math.random() < 0.5 ? -1 : 1) * rand(8, 34), lat = rand(-4, 4);
      const x = this.c.x + (axisZ ? lat : off), z = this.c.z + (axisZ ? off : lat);
      const e = spawnEnemy(g, look, x, z, hp, look === 'trooper' ? 'smg' : 'pistol');
      e.mission = true; this.foes.push(e);
    }
    if (g.player.vehicle) g.toast('Get out (E) and press 1 to equip your weapon.');
  }
  update(): StepResult {
    const g = this.g, p = g.player;
    const alive = this.foes.filter((f) => !f.dead);
    if (alive.length === 0) return 'ok';
    const far = Math.hypot(p.x - this.c.x, p.z - this.c.z) > 50;
    g.setMarkers(far ? [{ x: this.c.x, z: this.c.z, kind: 'goal' }] : alive.map((f) => ({ x: f.x, z: f.z, kind: 'target' as const })));
    this.obj(`${this.def.text}: ${this.n - alive.length}/${this.n}`, null, p.weapon || p.vehicle ? '' : 'Press 1 to equip your weapon');
    return 'run';
  }
  end() { for (const f of this.foes) this.g.removeActor(f); this.foes = []; }
}

// ------------------------------------------------------------ defend
class DefendStep extends Step {
  c = { x: 0, z: 0, name: '' }; t = 0; integrity = 100; spawned = 0; foes: Actor[] = [];
  start() { this.c = ptOf(this.def.at); this.ensureWeapon(); if (this.g.player.vehicle) this.g.toast('Get out (E) and press 1 to equip your weapon.'); }
  update(dt: number): StepResult {
    const g = this.g, p = g.player, d = this.def;
    this.t += dt;
    const nextAt = 2 + this.spawned * Math.max(4, (d.secs - 14) / d.waves);
    if (this.spawned < d.waves && this.t >= nextAt) {
      this.spawned++;
      const ch = this.m.chapter; const look = ch >= 8 ? 'trooper' : ch >= 5 ? 'guard' : 'collector';
      for (let i = 0; i < d.per; i++) {
        const a = Math.random() * Math.PI * 2, r = rand(55, 85);
        const rp = roadPointNear(this.c.x + Math.cos(a) * r, this.c.z + Math.sin(a) * r);
        const e = spawnEnemy(g, look, rp.x + rand(-3, 3), rp.z + rand(-3, 3), look === 'trooper' ? 90 : 60, look === 'trooper' ? 'smg' : 'pistol');
        e.aggro = true; e.mission = true; (e.tag as any).goal = { x: this.c.x, z: this.c.z }; this.foes.push(e);
      }
      g.toast(`Wave ${this.spawned}/${d.waves}`);
    }
    let attackers = 0;
    for (const f of this.foes) if (!f.dead && Math.hypot(f.x - this.c.x, f.z - this.c.z) < 15) attackers++;
    this.integrity = clamp(this.integrity - attackers * 1.3 * dt, 0, 100);
    if (this.integrity <= 0) return this.failWith(`${this.c.name === 'checkpoint' ? 'The position' : this.c.name} was overrun.`);
    if (this.t >= d.secs && this.spawned >= d.waves) return 'ok';
    const mk: Marker[] = [{ x: this.c.x, z: this.c.z, kind: 'zone' }];
    for (const f of this.foes) if (!f.dead && Math.hypot(f.x - p.x, f.z - p.z) < 110) mk.push({ x: f.x, z: f.z, kind: 'target' });
    g.setMarkers(mk);
    this.obj(`${this.def.text}`, Math.max(0, d.secs - this.t), `Integrity ${Math.round(this.integrity)}%${Math.hypot(p.x - this.c.x, p.z - this.c.z) > 70 ? '  - get back to the zone!' : ''}`);
    return 'run';
  }
  end() { for (const f of this.foes) this.g.removeActor(f); this.foes = []; }
}

// ------------------------------------------------------------ escort
class EscortStep extends Step {
  car!: Vehicle; to = { x: 0, z: 0, name: '' }; hostiles: Vehicle[] = []; ambushLeft = 0; ambushT = 8; lostT = 0; waitHint = 0; holdT = 0;
  start() {
    const g = this.g; const from = ptOf(this.def.from); this.to = ptOf(this.def.to); this.ambushLeft = this.def.ambush ?? 0;
    const rp = roadPointNear(from.x + 12, from.z + 12);
    const axisZ = rp.heading === 0;
    const heading = axisZ ? (this.to.z >= rp.z ? 0 : Math.PI) : this.to.x >= rp.x ? Math.PI / 2 : -Math.PI / 2;
    const rx = -Math.cos(heading), rz = Math.sin(heading);
    this.car = g.spawnVehicle('sedan', 0xf5e6b8, rp.x + rx * 3.6, rp.z + rz * 3.6, heading, 'mission');
    this.car.mission = true; this.car.hp = this.car.maxHp = 340; this.car.tag = { noEnter: true, escort: true };
    setPath(this.car, this.to.x, this.to.z);
    if (!g.player.vehicle) g.ensurePlayerCar('sports', 0x35f0ff);
  }
  update(dt: number): StepResult {
    const g = this.g, p = g.player, car = this.car;
    if (car.destroyed) return this.failWith('The person you were escorting was killed.');
    const dp = Math.hypot(car.x - p.x, car.z - p.z);
    const moving = dp < 50;
    if (moving) {
      car.ctrl.hand = false; const underFire = this.hostiles.some((h) => !h.destroyed && Math.hypot(h.x - car.x, h.z - car.z) < 110); const capE = cautionCap(g, car, 25, !underFire); // under ambush the driver runs the lights (but still keeps a braking gap)
      // a stalled civilian wedged in front for 6 s is cleared so the escort never deadlocks
      if (capE < 0.5 && car.speed < 1) { this.holdT = (this.holdT || 0) + dt; if (this.holdT > 6) { this.holdT = 0; for (const o of g.vehicles) { if (o !== car && !o.mission && o.team === 'civ' && Math.hypot(o.x - car.x, o.z - car.z) < 14) { g.removeVehicle(o); break; } } } } else this.holdT = 0;
      followPath(car, capE, dt, true);
    } else { car.ctrl.throttle = 0; car.ctrl.hand = true; car.ctrl.steer = 0; if (dp > 65 && this.waitHint <= 0) { g.toast('Stay close to the escort.'); this.waitHint = 6; } }
    this.waitHint -= dt;
    if (dp > 120) { this.lostT += dt; if (this.lostT > 8) return this.failWith('You lost your escort.'); } else this.lostT = 0;
    if (moving && this.ambushLeft > 0) {
      this.ambushT -= dt;
      if (this.ambushT <= 0) {
        this.ambushT = 9; this.ambushLeft--;
        const a = Math.random() * Math.PI * 2, r = rand(100, 150);
        const rp = roadPointNear(car.x + Math.cos(a) * r, car.z + Math.sin(a) * r);
        if (!g.vehicles.some((o) => Math.hypot(o.x - rp.x, o.z - rp.z) < 8)) {
          const h = g.spawnVehicle('coupe', 0x222831, rp.x, rp.z, Math.atan2(car.x - rp.x, car.z - rp.z), 'enemy');
          h.mission = true; h.hp = h.maxHp = 70; h.tag = { hostile: true, noEnter: true, fireT: rand(1, 2) };
          this.hostiles.push(h); g.toast('Ambush! Hostiles incoming.');
        }
      }
    }
    for (const h of this.hostiles) {
      if (h.destroyed) { h.despawnT += dt; continue; }
      const dc = Math.hypot(h.x - car.x, h.z - car.z);
      const dd = driveTag(h); dd.rerouteT -= dt;
      if (dc > 40) { if (dd.rerouteT <= 0 || dd.path.length === 0) { dd.rerouteT = 1.3; setPath(h, car.x, car.z); } followPath(h, 36, dt, false); }
      else driveToward(h, car.x, car.z, dc < 8 ? Math.max(0, car.speed - 2) : Math.min(34, car.speed + 2 + Math.sqrt(12 * Math.max(0, dc - 6))), dt); // ambushers ride alongside and shoot instead of T-boning the escort; the cap is a braking curve so even a suddenly stopped escort is never rammed
      h.tag.fireT -= dt;
      if (h.tag.fireT <= 0 && dc < 26) {
        h.tag.fireT = rand(0.8, 1.4);
        const atPlayer = Math.hypot(h.x - p.x, h.z - p.z) < 22 && Math.random() < 0.4;
        const tx = atPlayer ? p.x : car.x, tz = atPlayer ? p.z : car.z;
        g.tracer(h.x, 1.4, h.z, tx + rand(-1, 1), 1.1, tz + rand(-1, 1), 0xff9060); g.audio.shotFrom('pistol', h.x, h.z);
        if (Math.random() < 0.4) { if (atPlayer) g.hurtPlayer(4, h.x, h.z); else car.damage(3); }
      }
    }
    if (Math.hypot(car.x - this.to.x, car.z - this.to.z) < 11 && dp < 70) return 'ok';
    g.setMarkers([{ x: car.x, z: car.z, kind: 'target' }, { x: this.to.x, z: this.to.z, kind: 'goal' }, ...this.hostiles.filter((h) => !h.destroyed).map((h) => ({ x: h.x, z: h.z, kind: 'target' as const }))]);
    this.obj(`${this.def.text}`, null, `Escort health ${Math.round((car.hp / car.maxHp) * 100)}%${moving ? '' : '  - get closer'}`);
    return 'run';
  }
  end() { this.g.removeVehicle(this.car); for (const h of this.hostiles) this.g.removeVehicle(h); this.hostiles = []; }
}

// ------------------------------------------------------------ chase
class ChaseStep extends Step {
  car!: Vehicle; to = { x: 0, z: 0, name: '' }; started = false; t = 0; caught = 0;
  start() {
    const g = this.g; const from = ptOf(this.def.from); this.to = ptOf(this.def.to);
    const rp = roadPointNear(from.x + 14, from.z + 14);
    const axisZ = rp.heading === 0;
    const heading = axisZ ? (this.to.z >= rp.z ? 0 : Math.PI) : this.to.x >= rp.x ? Math.PI / 2 : -Math.PI / 2;
    const kind: CarKind = this.m.id === '7.1' ? 'armored' : 'coupe';
    this.car = g.spawnVehicle(kind, 0x77808c, rp.x, rp.z, heading, 'mission');
    this.car.mission = true; this.car.tag = { noEnter: true }; this.car.hp = this.car.maxHp = 260;
    setPath(this.car, this.to.x, this.to.z);
    if (!g.player.vehicle) g.ensurePlayerCar('sports', 0xff7a1a);
  }
  update(dt: number): StepResult {
    const g = this.g, p = g.player, car = this.car; this.t += dt;
    const dist = Math.hypot(car.x - p.x, car.z - p.z);
    if (!this.started && (dist < 70 || this.t > 8)) this.started = true;
    const cap = this.def.speed * (dist > 90 ? 0.55 : dist > 45 ? 0.85 : 1);
    if (this.started && !car.destroyed) { car.ctrl.hand = false; followPath(car, cap, dt, false); }
    if (car.destroyed) return 'ok';
    if (dist < 13) this.caught += dt; else this.caught = Math.max(0, this.caught - dt);
    if (this.caught >= 1.2) return 'ok';
    if (Math.hypot(car.x - this.to.x, car.z - this.to.z) < 14) return this.failWith('The target escaped.');
    g.setMarkers([{ x: car.x, z: car.z, kind: 'target' }]);
    this.obj(`${this.def.text} (${Math.round(dist)} m)`, null, this.started ? 'Get within range, or wreck it' : 'Get closer to start the chase');
    return 'run';
  }
  end() { this.g.removeVehicle(this.car); }
}

// ------------------------------------------------------------ evade
class EvadeStep extends Step {
  to: { x: number; z: number; name: string } | null = null; started = 0;
  start() {
    const g = this.g; this.to = this.def.to ? ptOf(this.def.to) : null;
    if (!g.player.vehicle) g.ensurePlayerCar('sports', 0x7dff5a);
    g.setHeat(this.def.stars);
  }
  update(dt: number): StepResult {
    const g = this.g, p = g.player; this.started += dt;
    const cleared = g.stars === 0 && this.started > 1;
    const dist = this.to ? Math.hypot(p.x - this.to.x, p.z - this.to.z) : 0;
    if (cleared && (!this.to || dist < 10)) return 'ok';
    g.setMarkers(this.to ? [{ x: this.to.x, z: this.to.z, kind: 'goal' }] : []);
    this.obj(cleared && this.to ? `Heat cleared. Reach ${this.to.name} (${Math.round(dist)} m)` : this.def.text, null, g.stars > 0 ? `Wanted level ${g.stars}. Break line of sight and get away.` : '');
    return 'run';
  }
}

/** Conservative timer increases from tools/timer-audit.mjs (estimated minimum human route time x1.5). Only ever raises a timer.
 *  Human feel is UNCONFIRMED - see PLAYTEST_CHECKLIST.md. */
const TIMER_TUNING: Record<string, Record<number, number>> = {"1.2":{0:135},"2.1":{0:100},"2.2":{0:160},"3.1":{0:110},"4.3":{0:125},"5.1":{0:145},"8.1":{0:160},"10.1":{0:200}};
function makeStep(g: Game, def0: any, m: MissionDef): Step {
  const idx = (m.steps as any[]).indexOf(def0); const tuned = TIMER_TUNING[m.id]?.[idx];
  const def = tuned && def0.time ? { ...def0, time: Math.max(def0.time, tuned) } : def0;
  switch (def.type) {
    case 'reach': return new ReachStep(g, def, m);
    case 'race': return new RaceStep(g, def, m);
    case 'collect': return new CollectStep(g, def, m);
    case 'eliminate': return new EliminateStep(g, def, m);
    case 'defend': return new DefendStep(g, def, m);
    case 'escort': return new EscortStep(g, def, m);
    case 'chase': return new ChaseStep(g, def, m);
    case 'evade': return new EvadeStep(g, def, m);
  }
  throw new Error('Unknown step type ' + def.type);
}

// ------------------------------------------------------------ runner
export class MissionRunner {
  active: MissionDef | null = null;
  lastFail = '';
  stepIdx = 0;
  step: Step | null = null;
  constructor(private g: Game) {}

  /** Teleport next to the mission start (used from menus) and begin with intro dialogue. */
  startFromMenu(id: string) {
    const m = allMissions().find((q) => q.id === id); if (!m) return;
    const g = this.g; this.abort();
    g.police.reset(); g.heat = 0;
    const poi = POIS[m.start];
    g.placePlayerAt(poi.x + 7, poi.z + 7);
    g.ui.hideScreens(); g.setState('playing');
    this.startFlow(m, true);
  }

  startFlow(m: MissionDef, withIntro: boolean) {
    const g = this.g; g.missionCooldown = 2;
    this.active = m;
    g.markers = []; g.player.setWeapon(g.player.weapon);
    if (withIntro) {
      g.setState('dialogue');
      const poi = POIS[m.start];
      const run = () => { g.ui.showDialogue(m.intro, `${m.id} ${m.title}`, () => { g.setState('playing'); g.input.lock(); g.audio.missionStart(); this.begin(); }); };
      const ch = chapters.find((c) => c.n === m.chapter); const first = ch && ch.missions[0]?.id === m.id && !g.save.completed.includes(m.id);
      if (first && g.settings.cutscenes && ch) { g.cinema.beginChapter(poi); g.audio.chapter(); g.ui.showChapterCard(ch.n, ch.title, ch.summary, run); }
      else { g.cinema.begin(poi); run(); }
    }
    else this.begin();
  }

  private begin() {
    const m = this.active!; this.stepIdx = 0; this.g.police.reset(); this.g.heat = 0;
    this.startStep();
    void m;
  }
  private startStep() {
    const m = this.active!; const def = m.steps[this.stepIdx];
    this.step = makeStep(this.g, def, m); this.step.start();
    this.g.toast(def.text);
  }

  update(dt: number) {
    if (!this.active || !this.step) return;
    const r = this.step.update(dt);
    if (r === 'ok') {
      this.step.end(); this.g.audio.objective();
      this.stepIdx++;
      if (this.stepIdx >= this.active.steps.length) { this.step = null; this.complete(); } else this.startStep();
    } else if (r === 'fail') { const why = this.step.failReason; this.fail(why); }
  }

  complete() {
    const g = this.g, m = this.active!; g.markers = []; g.audio.success();
    g.setState('dialogue'); g.cinema.begin(POIS[m.start]);
    g.ui.showDialogue(m.outro, `${m.id} ${m.title}`, () => {
      const first = !g.save.completed.includes(m.id);
      const money = first ? m.reward.money : Math.round(m.reward.money * 0.25);
      g.save.money += money; g.armor = Math.min(100, g.armor + 50);
      if (first) g.save.completed.push(m.id);
      const wk = WEAPON_REWARD[m.id]; if (wk && !g.save.weapons.includes(wk)) g.save.weapons.push(wk);
      g.writeSave();
      const list = allMissions(); const i = list.findIndex((q) => q.id === m.id); const next = list[i + 1];
      this.active = null; g.police.reset(); g.heat = 0; g.missionCooldown = 5;
      const final = !next;
      g.setState('result');
      g.ui.showResult({
        title: 'MISSION PASSED', tone: 'ok', sub: `${m.id} ${m.title}`,
        lines: [`Reward: +$${money}${first ? '' : ' (replay, 25%)'}`, `Money: $${g.save.money}`, first && m.unlocks ? `Unlocked: ${m.unlocks}` : '', final ? 'Story complete! Free roam continues.' : ''].filter(Boolean),
        buttons: [
          ...(next ? [{ label: `Next: ${next.id} ${next.title}`, action: () => this.startFromMenu(next.id) }] : []),
          { label: 'Free roam', action: () => { g.ui.hideScreens(); g.setState('playing'); g.input.lock(); } },
        ],
      });
    });
  }

  fail(reason: string) {
    const g = this.g, m = this.active; if (!m) return;
    this.lastFail = reason;
    this.step?.end(); this.step = null; g.markers = []; g.audio.fail();
    g.setState('result');
    g.ui.showResult({
      title: 'MISSION FAILED', tone: 'bad', sub: `${m.id} ${m.title}`, lines: [reason || m.fail],
      buttons: [
        { label: 'Retry', action: () => { const poi = POIS[m.start]; g.police.reset(); g.heat = 0; g.placePlayerAt(poi.x + 7, poi.z + 7); g.ui.hideScreens(); g.setState('playing'); g.input.lock(); this.startFlow(m, false); } },
        { label: 'Quit to city', action: () => { this.abort(); g.ui.hideScreens(); g.setState('playing'); g.input.lock(); g.missionCooldown = 6; } },
      ],
    });
  }

  abort() {
    this.step?.end(); this.step = null; this.active = null; this.g.markers = [];
  }
}

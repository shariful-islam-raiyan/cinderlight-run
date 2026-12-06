import * as THREE from 'three';
import { buildCar, CarKind, CarModel, CAR_DIMS, barMats } from './models';
import type { City } from '../world/city';
import { clamp, damp } from '../util';

export interface CarPhys { maxSpeed: number; accel: number; hp: number; mass: number }
export const CAR_PHYS: Record<CarKind, CarPhys> = {
  sedan: { maxSpeed: 38, accel: 16, hp: 100, mass: 1 },
  coupe: { maxSpeed: 44, accel: 18, hp: 95, mass: 0.95 },
  sports: { maxSpeed: 56, accel: 25, hp: 90, mass: 0.9 },
  van: { maxSpeed: 32, accel: 11, hp: 130, mass: 1.4 },
  truck: { maxSpeed: 28, accel: 9, hp: 170, mass: 2.4 },
  police: { maxSpeed: 43, accel: 21, hp: 110, mass: 1.1 },
  armored: { maxSpeed: 36, accel: 12, hp: 420, mass: 3 },
};

export type VTeam = 'civ' | 'police' | 'enemy' | 'rival' | 'mission' | 'player';
let VID = 1;

export class Vehicle {
  id = VID++;
  model: CarModel;
  x = 0; z = 0; heading = 0; vx = 0; vz = 0; steerAngle = 0;
  hp: number; maxHp: number; destroyed = false; burnT = 0; justDestroyed = false;
  ctrl = { throttle: 0, steer: 0, hand: false };
  driverIsPlayer = false; hasDriver = true; team: VTeam = 'civ';
  stuckT = 0; lastImpact = 0; spin = 0; roll = 0; pitch = 0; fs = 0; ls = 0;
  phys: CarPhys; kind: CarKind; color: number; maxSpeedCap = 999;
  tag: any = null; // AI data
  doorK = [0, 0]; doorT = [0, 0]; _lastFrac = 1; skid = 0; prevFs = 0; sp = { p: 0, pv: 0, r: 0, rv: 0, y: 0, yv: 0 }; wheelY = 0;
  hitCool = 0; fireT = 0; despawnT = 0; mission = false;
  constructor(kind: CarKind, color: number, x: number, z: number, heading: number) {
    this.kind = kind; this.color = color; this.phys = CAR_PHYS[kind];
    this.model = buildCar(kind, color); this.hp = this.maxHp = this.phys.hp;
    this.x = x; this.z = z; this.heading = heading; this.sync();
  }
  get length() { return CAR_DIMS[this.kind].len; }
  get width() { return CAR_DIMS[this.kind].wid; }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get radius() { return this.width * 0.52; }
  get offset() { return Math.max(0.6, this.length * 0.5 - this.radius - 0.1); }

  damage(n: number) {
    if (this.destroyed) return;
    this.hp -= n;
    if (this.hp <= 0) { this.hp = 0; this.destroyed = true; this.justDestroyed = true; this.ctrl.throttle = 0; this.ctrl.steer = 0; this.burnT = 14; }
  }

  update(dt: number, city: City) {
    const c = this.ctrl; const ph = this.phys;
    if (this.destroyed) { c.throttle = 0; c.steer = 0; c.hand = true; }
    let h = this.heading;
    let fx = Math.sin(h), fz = Math.cos(h), rx = -Math.cos(h), rz = Math.sin(h);
    let fs = this.vx * fx + this.vz * fz, ls = this.vx * rx + this.vz * rz;
    // AI traffic/pursuit caps must never follow the player into the driver's seat.
    const maxS = this.driverIsPlayer ? ph.maxSpeed : Math.min(ph.maxSpeed, this.maxSpeedCap);
    if (c.throttle > 0.01) {
      if (fs < -0.5) fs += 42 * dt; else { const r = clamp(fs / maxS, 0, 1.2); fs += ph.accel * (this.driverIsPlayer ? 1.15 : 1) * c.throttle * (1 - r * r) * dt; }
    } else if (c.throttle < -0.01) {
      if (fs > 0.5) fs -= 40 * dt; else if (fs > -maxS * 0.35) fs -= ph.accel * 0.6 * dt;
    }
    if (fs > maxS) fs -= (fs - maxS) * 2 * dt;
    if (c.hand) fs *= Math.exp(-1.6 * dt);
    if (Math.abs(c.throttle) < 0.01) { const d = Math.min(Math.abs(fs), (0.8 + Math.abs(fs) * 0.12) * dt); fs -= Math.sign(fs) * d; }
    const grip = c.hand ? 1.4 : 7;
    ls *= Math.exp(-grip * dt);
    const maxSteer = 0.62 / (1 + Math.abs(fs) * 0.045);
    this.steerAngle = damp(this.steerAngle, c.steer * maxSteer, 9, dt);
    const yawRate = (fs / 2.7) * Math.tan(this.steerAngle) * (c.hand ? 1.5 : 1);
    ls += -yawRate * fs * dt * (c.hand ? 0.9 : 0.12);
    h += yawRate * dt;
    this.heading = h;
    fx = Math.sin(h); fz = Math.cos(h); rx = -Math.cos(h); rz = Math.sin(h);
    this.vx = fs * fx + ls * rx; this.vz = fs * fz + ls * rz;
    this.fs = fs; this.ls = ls;
    this.x += this.vx * dt; this.z += this.vz * dt;

    // building collisions: two circles (front/back)
    this.lastImpact = 0;
    const off = this.offset, r = this.radius;
    for (let k = 0; k < 2; k++) {
      const s = k === 0 ? 1 : -1;
      const cx = this.x + fx * off * s, cz = this.z + fz * off * s;
      const res = city.collideCircle(cx, cz, r);
      if (res.hit) {
        this.x += res.x - cx; this.z += res.z - cz;
        const vn = this.vx * res.nx + this.vz * res.nz;
        if (vn < 0) {
          this.vx -= 1.25 * vn * res.nx; this.vz -= 1.25 * vn * res.nz;
          this.vx *= 0.85; this.vz *= 0.85;
          if (-vn > this.lastImpact) this.lastImpact = -vn;
        }
      }
    }
    if (this.lastImpact > 6 && this.hitCool <= 0) { this.damage((this.lastImpact - 6) * 2.4); this.hitCool = 0.3; }
    this.hitCool -= dt;

    this.spin += (fs * dt) / (0.38 * (this.kind === 'truck' || this.kind === 'armored' ? 1.2 : this.kind === 'van' ? 1.1 : 1));   // rolling radius of the scaled tyres (models.ts `WS`)
    // spring-damper suspension: body pitches under accel/brake, rolls in corners, bounces on impacts
    const ax = dt > 0 ? (fs - this.prevFs) / dt : 0; this.prevFs = fs;
    const tp = clamp(-ax * 0.0016, -0.06, 0.06), tr = clamp(-yawRate * fs * 0.0045, -0.1, 0.1);
    const S = this.sp; const k = 85, cdamp = 9.5; const sub = Math.min(dt, 0.033);
    if (this.lastImpact > 2.5) { S.yv += Math.min(2.6, this.lastImpact * 0.12); S.pv += (Math.random() - 0.5) * this.lastImpact * 0.012; S.rv += (Math.random() - 0.5) * this.lastImpact * 0.02; }
    S.pv += (k * (tp - S.p) - cdamp * S.pv) * sub; S.p += S.pv * sub;
    S.rv += (k * (tr - S.r) - cdamp * S.rv) * sub; S.r += S.rv * sub;
    S.yv += (k * 1.6 * (0 - S.y) - cdamp * 1.1 * S.yv) * sub; S.y += S.yv * sub; S.y = clamp(S.y, -0.08, 0.12);
    this.pitch = S.p; this.roll = S.r;
    // tyre-smoke intensity: sliding sideways, handbrake turns, burnouts from standstill
    const slide = Math.abs(ls) > 3.2 ? Math.min(1, (Math.abs(ls) - 3.2) / 6) : 0;
    const burn = c.throttle > 0.8 && Math.abs(fs) < 4.5 && Math.abs(fs) > 0.2 && this.phys.accel > 12 ? 0.6 : 0;
    const hb = c.hand && Math.abs(fs) > 7 ? 0.8 : 0;
    this.skid = Math.max(slide, burn, hb);
    if (this.destroyed) { this.burnT -= dt; }
    this.sync();
  }

  sync() {
    const m = this.model;
    m.group.position.set(this.x, 0, this.z); m.group.rotation.y = this.heading;
    m.tilt.rotation.x = this.pitch; m.tilt.rotation.z = this.roll; m.tilt.position.y = this.sp.y;
    for (const w of m.wheels) w.rotation.x = this.spin;
    for (const p of m.frontPivots) p.rotation.y = this.steerAngle;
    if (m.steering) m.steering.rotation.z = -this.steerAngle * 2.4;
    for (let i = 0; i < 2; i++) { if (Math.abs(this.doorK[i] - this.doorT[i]) > 0.002) { this.doorK[i] = this.doorK[i] + (this.doorT[i] - this.doorK[i]) * 0.2; m.setDoor(i, this.doorK[i]); } else if (this.doorK[i] !== this.doorT[i]) { this.doorK[i] = this.doorT[i]; m.setDoor(i, this.doorK[i]); } }
    m.setBraking((this.ctrl.throttle < -0.01 && this.fs > 1) || (this.ctrl.hand && this.speed > 0.5) || this.destroyed === false && this.ctrl.throttle === 0 && this.fs > 6 && false);
    const frac = this.hp / this.maxHp; if (frac !== this._lastFrac) { this._lastFrac = frac; m.setDamage(frac); }
  }
  siren(t: number, on: boolean) {
    const b = this.model.bar; if (!b) return;
    const ph = Math.floor(t * 6) % 2;
    b.a.visible = on ? ph === 0 : true; b.b.visible = on ? ph === 1 : true;
    void barMats;
  }
  dispose(scene: THREE.Scene) { scene.remove(this.model.group); }
}

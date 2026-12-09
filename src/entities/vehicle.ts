import * as THREE from 'three';
import { buildCar, CarKind, CarModel, CAR_DIMS, barMats } from './models';
import type { City } from '../world/city';
import { clamp, damp } from '../util';

export interface CarPhys { maxSpeed: number; accel: number; hp: number; mass: number }
export const CAR_PHYS: Record<CarKind, CarPhys> = {
  // accel = peak m/s^2 (real cars: sedan ~5, sports ~8, truck ~2.5); mass in tonnes
  sedan: { maxSpeed: 38, accel: 5.6, hp: 100, mass: 1.45 },
  coupe: { maxSpeed: 44, accel: 6.8, hp: 95, mass: 1.35 },
  sports: { maxSpeed: 56, accel: 8.6, hp: 90, mass: 1.3 },
  van: { maxSpeed: 32, accel: 3.9, hp: 130, mass: 2.1 },
  truck: { maxSpeed: 28, accel: 2.7, hp: 170, mass: 4.5 },
  police: { maxSpeed: 43, accel: 7.4, hp: 110, mass: 1.6 },
  armored: { maxSpeed: 36, accel: 3.6, hp: 420, mass: 4.2 },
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
  /** road wetness 0..1, set once per frame by Game from Weather.wet (rain tip promised slick roads; physics now honours it) */
  static wet = 0;
  /** smoothed longitudinal/lateral acceleration (m/s^2) = weight-transfer state; yawVel = impact-induced spin (rad/s), decays with tyre scrub */
  loadLong = 0; loadLat = 0; yawVel = 0; private prevLongA = 0; private gripK = 8.5;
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
    const fsBefore = fs;
    // desired longitudinal acceleration (m/s^2), then jerk-limited: a real pedal/brake bite ramps over ~0.15-0.3 s instead of stepping
    let longA = 0;
    const wet = Vehicle.wet, brakeMax = 9.5 * (1 - 0.34 * wet); // wet asphalt: ~0.97g dry -> ~0.64g soaked
    if (c.throttle > 0.01) {
      if (fs < -0.5) longA = brakeMax * Math.min(1, c.throttle + 0.35); else { const r = clamp(fs / maxS, 0, 1.2); longA = ph.accel * c.throttle * (1 - r * r * 0.85) * (1 - 0.22 * wet * Math.max(0, 1 - Math.abs(fs) / 12)); } // low-speed traction limit in the wet (wheelspin zone)
    } else if (c.throttle < -0.01) {
      if (fs > 0.5) longA = -brakeMax * Math.min(1, -c.throttle + 0.35); else if (fs > -maxS * 0.28) longA = -Math.min(3.2, ph.accel * 0.55); // brake, then reverse
    }
    if (c.hand && Math.abs(fs) > 0.1) longA -= Math.sign(fs) * 4.6; // handbrake: rear-axle lock ~0.47g, not a full brake
    if (Math.abs(c.throttle) < 0.01 && !c.hand) longA -= Math.sign(fs) * Math.min(Math.abs(fs) / Math.max(dt, 1e-4), 0.25 + Math.abs(fs) * 0.02 + fs * fs * 0.0009); // rolling resistance + aero drag
    const jerk = (longA * this.prevLongA < 0 || Math.abs(longA) > Math.abs(this.prevLongA)) ? 34 : 55; // m/s^3: bite ramps, release is quicker
    longA = this.prevLongA + clamp(longA - this.prevLongA, -jerk * dt, jerk * dt); this.prevLongA = longA;
    fs += longA * dt;
    if ((fsBefore > 0 && fs < 0 && c.throttle >= -0.01 && !c.hand) || (fsBefore < 0 && fs > 0 && c.throttle <= 0.01 && !c.hand)) fs = 0; // drag/handbrake never reverses the car
    if (fs > maxS) fs -= (fs - maxS) * 2 * dt;
    // weight transfer: braking loads the front axle (sharper turn-in, less rear grip), throttle loads the rear (mild understeer);
    // the friction circle is shared, so hard braking/acceleration leaves less lateral budget for steering
    this.loadLong = damp(this.loadLong, longA, 6, dt);
    const gripT = c.hand ? 1.6 : Math.max(3.4, (8.5 - clamp(Math.abs(this.loadLong) * 0.28, 0, 2.4) - clamp(Math.abs(this.loadLat) - 6, 0, 3) * 0.4)) * (1 - 0.3 * wet); // combined slip: saturated tyres also lose lateral bite // lateral tyre grip decay, reduced under combined load and on wet roads (slides last longer)
    this.gripK = damp(this.gripK, gripT, c.hand ? 9 : 3.2, dt); // grip breaks away fast but recovers over ~0.3 s after handbrake release: drift straightens progressively, no snap
    ls *= Math.exp(-this.gripK * dt);
    const wheelbase = this.kind === 'truck' ? 4.2 : this.kind === 'armored' ? 3.6 : this.kind === 'van' ? 3.1 : this.kind === 'coupe' ? 2.6 : this.kind === 'police' ? 2.8 : 2.7;
    const maxSteer = 0.6 * clamp(2.7 / wheelbase, 0.68, 1.04) / (1 + Math.abs(fs) * 0.085); // lock shrinks with speed; long vehicles steer less (real rack + stability)
    const steerLambda = clamp(9.5 - Math.abs(fs) * 0.13, 4.2, 9.5) / Math.sqrt(ph.mass / 1.45) * (Math.abs(c.steer) < 0.05 ? 1.45 : 1); // heavier/faster = slower rack; self-centring is quicker
    this.steerAngle = damp(this.steerAngle, c.steer * maxSteer, steerLambda, dt);
    const mu = 8.8 * (1 - 0.3 * wet); const latBudget = c.hand ? 6.5 * (1 - 0.2 * wet) : Math.sqrt(Math.max(3.2 * 3.2, mu * mu - this.loadLong * this.loadLong * 0.62)); // combined-slip friction circle (~0.9g dry, ~0.63g wet)
    const transfer = c.hand ? 1.35 : 1 + clamp(-this.loadLong * 0.018, -0.1, 0.16); // brake = +turn-in, throttle = understeer
    let yawRate = (fs / wheelbase) * Math.tan(this.steerAngle) * transfer; // bicycle model on the real wheelbase: a truck turns like a truck, not a sedan const latCap = latBudget / Math.max(3, Math.abs(fs)); yawRate = clamp(yawRate, -latCap, latCap);
    this.loadLat = damp(this.loadLat, yawRate * fs, 7, dt);
    ls += -yawRate * fs * dt * (c.hand ? 0.9 : 0.12);
    this.yawVel *= Math.exp(-3.2 * dt); // impact spin scrubbed off by the tyres
    h += (yawRate + this.yawVel) * dt;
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
          // crumple, don't bounce: restitution 0.08 only above 3 m/s (no jitter at rest); the tangential component mostly
          // survives so the car slides along the wall, losing more the more head-on the hit (grazing keeps ~92%)
          const txv = this.vx - vn * res.nx, tzv = this.vz - vn * res.nz, vt = Math.hypot(txv, tzv);
          const headOn = -vn / Math.max(0.5, Math.hypot(vn, vt));
          const keepT = 0.92 - 0.2 * headOn, rest = -vn > 3 ? 0.08 : 0;
          this.vx = txv * keepT - vn * rest * res.nx; this.vz = tzv * keepT - vn * rest * res.nz;
          // off-centre hit twists the car: torque from the contact offset, scaled by inverse inertia (~mass * length^2)
          const lever = s * off; this.yawVel = clamp(this.yawVel + (lever * (fz * res.nx - fx * res.nz) * -vn * 2.2) / (ph.mass * this.length), -1.1, 1.1);
          if (-vn > this.lastImpact) this.lastImpact = -vn;
        }
      }
    }
    if (this.lastImpact > 6 && this.hitCool <= 0) { this.damage((this.lastImpact - 6) * 2.4); this.hitCool = 0.3; }
    this.hitCool -= dt;
    this.fs = this.vx * fx + this.vz * fz; this.ls = this.vx * rx + this.vz * rz; // keep components honest after collision response

    this.spin += (fs * dt) / (0.38 * (this.kind === 'truck' || this.kind === 'armored' ? 1.2 : this.kind === 'van' ? 1.1 : 1));   // rolling radius of the scaled tyres (models.ts `WS`)
    // spring-damper suspension: body pitches under accel/brake, rolls in corners, bounces on impacts
    this.prevFs = fs;
    // body motion follows the (smoothed) weight-transfer state: ~2.5 deg dive under full braking, ~4 deg roll at the lateral limit; tall/heavy kinds move more
    const bodyK = this.kind === 'truck' || this.kind === 'armored' ? 1.35 : this.kind === 'van' ? 1.2 : this.kind === 'sports' ? 0.7 : 1;
    const tp = clamp(-this.loadLong * 0.0046 * bodyK, -0.07, 0.07), tr = clamp(-this.loadLat * 0.0075 * bodyK, -0.1, 0.1);
    const S = this.sp; const k = 85 / (ph.mass / 1.45), cdamp = 9.5 / Math.sqrt(ph.mass / 1.45); const sub = Math.min(dt, 0.033); // heavier = slower, softer suspension response
    if (this.lastImpact > 2.5) { S.yv += Math.min(2.6, this.lastImpact * 0.12); S.pv += (Math.random() - 0.5) * this.lastImpact * 0.012; S.rv += (Math.random() - 0.5) * this.lastImpact * 0.02; }
    for (let si2 = 0; si2 < 2; si2++) { const h2 = sub / 2; // two half-steps: stiff spring stays stable at low frame rates
      S.pv += (k * (tp - S.p) - cdamp * S.pv) * h2; S.p += S.pv * h2;
      S.rv += (k * (tr - S.r) - cdamp * S.rv) * h2; S.r += S.rv * h2;
      S.yv += (k * 1.6 * (0 - S.y) - cdamp * 1.1 * S.yv) * h2; S.y += S.yv * h2; S.y = clamp(S.y, -0.08, 0.12); }
    this.pitch = S.p; this.roll = S.r;
    // tyre-smoke intensity: sliding sideways, handbrake turns, burnouts from standstill
    const slide = Math.abs(ls) > 3.2 ? Math.min(1, (Math.abs(ls) - 3.2) / 6) : 0;
    const burn = c.throttle > 0.8 && Math.abs(fs) < 4.5 && Math.abs(fs) > 0.2 && this.phys.accel > 6.4 ? 0.55 : 0; // launch wheelspin on powerful kinds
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

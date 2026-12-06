import * as THREE from 'three';
import type { Game } from './game';
import { clamp } from '../util';

/** Lightweight cutscene director: builds a shot per dialogue line (establishing / close-up / over-shoulder / low hero) around the player and
 *  the mission start. Camera never enters buildings (ray + circle push-out). Used for chapter intros, mission intro/outro and result panels. */
type ShotKind = 'establish' | 'close' | 'over' | 'low' | 'orbit';
const _a = new THREE.Vector3(), _c = new THREE.Vector3(), _b = new THREE.Vector3(), _look = new THREE.Vector3(), _f = new THREE.Vector3(), _l = new THREE.Vector3();

export class Cinema {
  active = false;
  private t = 0; private dur = 4; private kind: ShotKind = 'establish'; private idx = 0;
  private from = new THREE.Vector3(); private to = new THREE.Vector3();
  private lookFrom = new THREE.Vector3(); private lookTo = new THREE.Vector3();
  private fov0 = 40; private fov1 = 34; private seed = 0; private orbitCenter = 0;
  private focus = new THREE.Vector3(); private faceYaw = 0; private poi: { x: number; z: number } | null = null;
  dof = 0.9; lastAngle = 0; get shot() { return this.kind; } get focusPoint() { return this.focus; }

  constructor(private g: Game) {}

  /** Start directing around the player; poi = where the mission/story is pointing (optional). */
  begin(poi?: { x: number; z: number } | null) {
    const g = this.g; if (!g.settings.cutscenes) { this.active = false; return; }
    this.active = true; this.idx = 0; this.poi = poi ?? null; this.seed = Math.random() * 100;
    this.focus.set(g.player.x, g.player.y + 1.45, g.player.z); this.faceYaw = g.player.yaw;
    this.cut('establish');
  }
  end() { this.active = false; this.g.post.dof = 0; }

  /** Called by the UI for every dialogue line so each line gets a fresh camera setup. */
  onLine(i: number, who: string) {
    if (!this.active) return;
    this.idx = i;
    const hero = /nova|you|player/i.test(who);
    if (hero) this.g.player.speakT = 3.4;
    const seq: ShotKind[] = hero ? ['close', 'over', 'low', 'close'] : ['over', 'low', 'establish', 'close'];
    this.cut(i === 0 ? 'establish' : seq[i % seq.length]);
  }
  onResult() { if (!this.g.settings.cutscenes) return; this.active = true; this.focus.set(this.g.player.x, this.g.player.y + 1.4, this.g.player.z); this.cut('orbit'); this.dur = 30; }

  private cut(kind: ShotKind) {
    this.kind = kind; this.t = 0;
    const f = this.focus, y = this.faceYaw;
    const fx = Math.sin(y), fz = Math.cos(y); // player forward
    const rx = Math.cos(y), rz = -Math.sin(y);
    const side = (Math.floor(this.seed + this.idx) % 2 === 0) ? 1 : -1;
    switch (kind) {
      case 'establish': this.dur = 4.5; this.fov0 = 52; this.fov1 = 40;
        this.from.set(f.x - fx * 15 + rx * 9 * side, f.y + 9, f.z - fz * 15 + rz * 9 * side);
        this.to.set(f.x - fx * 10 + rx * 6 * side, f.y + 4.2, f.z - fz * 10 + rz * 6 * side);
        this.lookFrom.set(f.x, f.y - 0.3, f.z); this.lookTo.set(f.x, f.y, f.z); break;
      case 'close': this.dur = 4; this.fov0 = 34; this.fov1 = 28;
        this.from.set(f.x + fx * 2.7 + rx * 0.7 * side, f.y + 0.05, f.z + fz * 2.7 + rz * 0.7 * side);
        this.to.set(f.x + fx * 2.2 + rx * 0.9 * side, f.y + 0.1, f.z + fz * 2.2 + rz * 0.9 * side);
        this.lookFrom.set(f.x, f.y - 0.22, f.z); this.lookTo.set(f.x - rx * 0.1 * side, f.y - 0.17, f.z); break; // aimed a little low so the hero sits above the dialogue box
      case 'over': this.dur = 4.5; this.fov0 = 40; this.fov1 = 36; {
        // true over-the-shoulder: camera sits behind the hero on the line toward whatever the story points at, so the hero is always in the foreground
        const px = this.poi ? this.poi.x : f.x + fx * 20, pz = this.poi ? this.poi.z : f.z + fz * 20; const l = Math.hypot(px - f.x, pz - f.z) || 1;
        const ux = (px - f.x) / l, uz = (pz - f.z) / l, vx = uz, vz = -ux;
        this.from.set(f.x - ux * 1.9 + vx * 0.8 * side, f.y + 0.25, f.z - uz * 1.9 + vz * 0.8 * side);
        this.to.set(f.x - ux * 2.5 + vx * 1.1 * side, f.y + 0.3, f.z - uz * 2.5 + vz * 1.1 * side);
        this.lookFrom.set(f.x + ux * 4, f.y, f.z + uz * 4); this.lookTo.copy(this.lookFrom); } break;
      case 'low': this.dur = 4.5; this.fov0 = 46; this.fov1 = 40;
        this.from.set(f.x + fx * 3.2 + rx * 2.0 * side, 0.55, f.z + fz * 3.2 + rz * 2.0 * side);
        this.to.set(f.x + fx * 3.6 + rx * 1.4 * side, 0.7, f.z + fz * 3.6 + rz * 1.4 * side);
        this.lookFrom.set(f.x, f.y + 0.2, f.z); this.lookTo.set(f.x, f.y + 0.35, f.z); break;
      case 'orbit': this.dur = 30; this.fov0 = 38; this.fov1 = 34; this.orbitCenter = this.pickOrbitCenter(); break;
    }
    // wall right behind the lens: instead of hugging the hero's head, mirror the whole shot to the open side (decided once per cut, so it never pops mid-shot)
    if (kind === 'over' || kind === 'low') {
      const tight = (v: THREE.Vector3) => { _c.copy(v); this.constrain(_c); return Math.hypot(_c.x - f.x, _c.z - f.z) < 1.6; };
      if (tight(this.from) || tight(this.to)) {
        for (const v of [this.from, this.to]) { v.x = 2 * f.x - v.x; v.z = 2 * f.z - v.z; }
        this.lookFrom.set(f.x, f.y - 0.1, f.z); this.lookTo.copy(this.lookFrom);
      }
    }
  }

  /** Free distance (m) along one lens azimuth around the hero: walls and parked vehicles shorten it. */
  private orbitClear(az: number, R: number): number {
    const g = this.g, f = this.focus, dx = Math.sin(az), dz = Math.cos(az), dy = 0.4 / R;
    let clear = R;
    const hit = g.city.rayHit(f.x, f.y, f.z, dx, dy, dz, R); if (hit < R) clear = Math.min(clear, Math.max(1.2, hit - 0.45));
    const vb = g.camVehicleBlock(f.x, f.y, f.z, dx, dy, dz, R, null); if (vb) clear = Math.min(clear, Math.max(1.2, vb.t - 0.4));
    return clear;
  }
  /** The result-panel orbit is a slow swing (+-60 deg) around the best-open side of the hero, never a full circle through a parked truck or wall. */
  private pickOrbitCenter(): number {
    const R = 5.2; let best = this.seed, bestScore = -1e9;
    for (let k = 0; k < 24; k++) {
      const az = k * (Math.PI / 12); let worst = R;
      for (const off of [-1.05, -0.52, 0, 0.52, 1.05]) worst = Math.min(worst, this.orbitClear(az + off, R));
      let d = Math.abs(((az - this.seed) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
      const score = worst - 0.05 * d; if (score > bestScore) { bestScore = score; best = az; }
    }
    return best;
  }

  private constrain(p: THREE.Vector3) {
    const g = this.g, f = this.focus;
    _b.set(p.x - f.x, 0, p.z - f.z); const dist = _b.length();
    if (dist > 0.01) {
      const hit = g.city.rayHit(f.x, f.y, f.z, _b.x / dist, (p.y - f.y) / dist, _b.z / dist, dist);
      if (hit < dist) { const s = Math.max(1.2, hit - 0.45) / dist; p.x = f.x + _b.x * s; p.z = f.z + _b.z * s; }
      // a parked truck / car between lens and hero: step the lens in front of it
      const vb = g.camVehicleBlock(f.x, f.y, f.z, _b.x / dist, (p.y - f.y) / dist, _b.z / dist, dist, null);
      if (vb) { const s2 = Math.max(1.2, vb.t - 0.4) / dist; p.x = f.x + _b.x * s2; p.z = f.z + _b.z * s2; }
    }
    const c = g.city.collideCircle(p.x, p.z, 0.5, true); p.x = c.x; p.z = c.z;
    g.pushOutOfVehicles(p, 0.35);   // a low shot must never put the lens inside a parked truck
  }

  /** Returns true when it positioned the camera. */
  update(dt: number): boolean {
    if (!this.active) return false;
    const g = this.g, cam = g.camera;
    this.t += dt; const k = clamp(this.t / this.dur, 0, 1); const e = k * k * (3 - 2 * k);
    if (this.kind === 'orbit') {
      const a = this.orbitCenter + 1.05 * Math.sin(this.t * 0.2); const f = this.focus;
      _a.set(f.x + Math.sin(a) * 5.2, f.y + 0.4 + Math.sin(this.t * 0.3) * 0.2, f.z + Math.cos(a) * 5.2); _look.set(f.x, f.y - 0.1, f.z);
    } else {
      _a.lerpVectors(this.from, this.to, e); _look.lerpVectors(this.lookFrom, this.lookTo, e);
    }
    // never inside a building / parked vehicle: push the lens out, shorten toward the hero
    this.constrain(_a);
    // subject guard: whatever the shot looks at, the hero stays inside the frame (never an empty-street shot)
    _f.subVectors(this.focus, _a); _l.subVectors(_look, _a);
    const lf = _f.length() || 1, ll = _l.length() || 1; _f.multiplyScalar(1 / lf); _l.multiplyScalar(1 / ll);
    const ang = Math.acos(clamp(_f.dot(_l), -1, 1)), maxAng = THREE.MathUtils.degToRad(this.fov0 * 0.5) * 0.8;
    this.lastAngle = ang;
    if (ang > maxAng) { const t = maxAng / ang; _l.copy(_f).lerp(_l, t).normalize(); _look.copy(_a).addScaledVector(_l, ll); }
    cam.position.copy(_a); cam.lookAt(_look);
    cam.fov = this.fov0 + (this.fov1 - this.fov0) * e; cam.updateProjectionMatrix();
    g.post.dof = this.dof;
    return true;
  }
}

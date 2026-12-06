// Car entry / exit state machine: walk to a door, door opens, body moves into the seat (sit pose blends in), door closes.
// Exit: door opens, body leaves the seat through the door to a validated safe spot, door closes. Never teleports.
import * as THREE from 'three';
import type { Game } from './game';
import type { Vehicle } from '../entities/vehicle';
import type { Actor } from '../entities/actor';
import { angleDiff, clamp } from '../util';

const sm = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

/** car-local (lx,lz) -> world */
export function carToWorld(v: Vehicle, lx: number, lz: number) {
  const c = Math.cos(v.heading), s = Math.sin(v.heading);
  return { x: v.x + lx * c + lz * s, z: v.z - lx * s + lz * c };
}
function seatZ(v: Vehicle) { return v.model.seatLocal.z; }
/** Door standing point outside the given side (+1 = driver/left, -1 = right) */
export function doorPoint(v: Vehicle, side: number) { return carToWorld(v, side * (v.width / 2 + 0.72), seatZ(v) + 0.25); }

function pointFree(g: Game, x: number, z: number, ignore: Vehicle | null, actor: Actor) {
  const r = g.city.collideCircle(x, z, 0.5); if (r.hit) return false;
  for (const o of g.vehicles) {
    if (o === ignore || o.destroyed) continue;
    const dx = x - o.x, dz = z - o.z; const c = Math.cos(o.heading), s = Math.sin(o.heading);
    const lx = dx * c - dz * s, lz = dx * s + dz * c; // into o's frame
    if (Math.abs(lx) < o.width / 2 + 0.45 && Math.abs(lz) < o.length / 2 + 0.45) return false;
  }
  void actor; return true;
}

/** pick the best exit/entry standing point: preferred side first, then the other side, then rear, front. */
export function pickExit(g: Game, v: Vehicle, a: Actor, preferred: number): { x: number; z: number; side: number; ok: boolean; lx: number; lz: number } {
  const cands: { lx: number; lz: number; side: number }[] = [];
  const w = v.width / 2 + 0.72, sz = seatZ(v) + 0.25;
  cands.push({ lx: preferred * w, lz: sz, side: preferred }, { lx: -preferred * w, lz: sz, side: -preferred });
  for (const f of [0.6, -0.6]) { cands.push({ lx: preferred * (w + 0.4), lz: sz + f * 1.2, side: preferred }, { lx: -preferred * (w + 0.4), lz: sz + f * 1.2, side: -preferred }); }
  cands.push({ lx: preferred * 0.9, lz: -v.length / 2 - 1.1, side: preferred }, { lx: preferred * 0.9, lz: v.length / 2 + 1.1, side: preferred });
  for (const c of cands) { const p = carToWorld(v, c.lx, c.lz); if (pointFree(g, p.x, p.z, v, a)) return { x: p.x, z: p.z, side: c.side, ok: true, lx: c.lx, lz: c.lz }; }
  // all blocked: push out of whatever hit us from the preferred side
  const p = carToWorld(v, preferred * w, sz); const r = g.city.collideCircle(p.x, p.z, 0.5);
  return { x: r.x, z: r.z, side: preferred, ok: false, lx: preferred * w, lz: sz };
}

export interface CarAnim { mode: 'enter' | 'exit'; t: number; side: number; v: Vehicle; walkT: number; start: { x: number; z: number }; door: { x: number; z: number }; noDoor: boolean; exit?: { x: number; z: number; ok: boolean; lx: number; lz: number; side: number }; done: boolean; tSeat: number; began?: boolean; exitLocked?: boolean; waitT?: number }

export const ENTER_OPEN = 0.0, SIT_DUR = 0.55, CLOSE_DUR = 0.3;

export function startEnter(g: Game, a: Actor, v: Vehicle) {
  // which side? driver side unless the player is on the other side and that door is usable
  const lx = (a.x - v.x) * Math.cos(v.heading) - (a.z - v.z) * Math.sin(v.heading);
  let side = lx < -0.3 ? -1 : 1;
  const dp = doorPoint(v, side); const alt = doorPoint(v, -side);
  const okMain = pointFree(g, dp.x, dp.z, v, a), okAlt = pointFree(g, alt.x, alt.z, v, a);
  let door = dp, noDoor = false;
  if (!okMain && okAlt) { side = -side; door = alt; } else if (!okMain && !okAlt) { noDoor = true; const r = g.city.collideCircle(dp.x, dp.z, 0.5); door = { x: r.x, z: r.z }; }
  v.driverIsPlayer = true; v.hasDriver = true; v.maxSpeedCap = 999; if (v.tag) { v.tag.vTgt = undefined; v.tag.hardCap = undefined; } a.vehicle = v; a.setWeapon(null);
  v.ctrl.hand = true; v.ctrl.throttle = 0; v.ctrl.steer = 0;
  // scripted entries (missions, debug) may call enterVehicle from far away: appear at the door instead of walking 100 m through the city
  if (Math.hypot(door.x - a.x, door.z - a.z) > 7) { a.x = door.x; a.z = door.z; a.y = 0; a.vy = 0; }
  const dist = Math.hypot(door.x - a.x, door.z - a.z);
  a.carAnim = { mode: 'enter', t: 0, side, v, walkT: Math.max(0.18, dist / 4.2), start: { x: a.x, z: a.z }, door, noDoor, done: false, tSeat: 0 } as CarAnim;
  a.handTargets = null;
}

export function startExit(g: Game, a: Actor, v: Vehicle) {
  const driverSide = 1;
  const ex = pickExit(g, v, a, driverSide);
  v.driverIsPlayer = false; v.ctrl.throttle = 0; v.ctrl.steer = 0; v.ctrl.hand = true; a.vehicle = null;
  a.carAnim = { mode: 'exit', t: 0, side: ex.side, v, walkT: 0, start: { x: a.x, z: a.z }, door: ex, noDoor: !ex.ok, exit: ex, done: false, tSeat: 0 } as CarAnim;
}

/** Instant (silent) exit for teleports/death/mission resets: places the player at a validated safe spot with doors shut. */
export function exitInstant(g: Game, a: Actor, v: Vehicle) {
  const ex = pickExit(g, v, a, 1);
  v.driverIsPlayer = false; v.ctrl.throttle = 0; v.ctrl.steer = 0; v.ctrl.hand = true; a.vehicle = null; a.carAnim = null;
  v.doorT[0] = v.doorT[1] = 0; v.doorK[0] = v.doorK[1] = 0; v.model.setDoor(0, 0); v.model.setDoor(1, 0);
  a.x = ex.x; a.z = ex.z; a.y = 0; a.vy = 0; a.sitForce = null; a.useSeatOff = false; a.handTargets = null; a.leanIn = 0; a.headBias = 0; a.steerVis = 0; a.pedal = 0;
  a.unsit(g.scene, a.x, a.z, v.heading + ex.side * Math.PI / 2); a.sitK = 0;
}

const _seat = new THREE.Vector3();
function seatLocalFromWorld(v: Vehicle, a: Actor, x: number, z: number, out: THREE.Vector3) {
  // express a ground point (x,z) in the seat object's space (so the body can glide from it into the seat)
  v.model.group.updateMatrixWorld(true); _w.set(x, 0, z); v.model.seat.worldToLocal(_w); out.copy(_w); void a;
}

/** Returns true while the animation owns the player (input should be ignored). */
export function updateCarAnim(g: Game, a: Actor, dt: number): boolean {
  const c = a.carAnim as CarAnim | null; if (!c) return false;
  const v = c.v; c.t += dt;
  let di = c.side > 0 ? 0 : 1;
  if (c.mode === 'enter') {
    v.ctrl.hand = true; v.ctrl.throttle = 0;
    const wT = c.walkT;
    if (c.t < wT) {
      // walk to the door point; face the door
      const k = clamp(c.t / wT, 0, 1); const dx = c.door.x - c.start.x, dz = c.door.z - c.start.z;
      const e = sm(k) * 0.55 + k * 0.45; a.x = c.start.x + dx * e; a.z = c.start.z + dz * e;
      const want = Math.hypot(dx, dz) > 0.3 ? Math.atan2(dx, dz) : a.yaw; a.yaw += angleDiff(a.yaw, want) * Math.min(1, dt * 14);
      if (c.t > wT - 0.22 && !c.noDoor) v.doorT[di] = 1;
      return true;
    }
    // at the door: face the car, door open, then glide into the seat
    if (!c.noDoor) v.doorT[di] = 1;
    const u = (c.t - wT);
    const faceCar = v.heading - c.side * Math.PI / 2 + 0; a.yaw += angleDiff(a.yaw, faceCar) * Math.min(1, dt * 14);
    const openWait = c.noDoor ? 0 : 0.18;
    if (!a.seat) {
      if (u < openWait) { a.x = c.door.x; a.z = c.door.z; return true; }
      // hand over to the seat (body continues from the door point)
      seatLocalFromWorld(v, a, c.door.x, c.door.z, _seat); _seat.y += 0.86; a.useSeatOff = true; a.seatOff.copy(_seat);
      a.sit(v.model); a.useSeatOff = true; a.sitForce = 0; c.tSeat = 0; a.seatOff.copy(_seat);
      return true;
    }
    c.tSeat += dt; const e = clamp(c.tSeat / SIT_DUR, 0, 1), s = sm(e);
    a.sitForce = s; // sit pose blends in
    a.seatOff.set(_seat.x * (1 - s), _seat.y * (1 - s) + Math.sin(Math.PI * e) * 0.1, _seat.z * (1 - s));
    a.leanIn = Math.sin(Math.PI * e) * 1.0; a.yaw = v.heading;
    if (e >= 1) { a.sitForce = null; a.useSeatOff = false; a.leanIn = 0; v.doorT[di] = 0; c.mode = 'enter'; c.done = true; }
    if (c.done) { // door closing continues in the vehicle; player may drive once it is mostly shut
      if (c.tSeat > SIT_DUR + CLOSE_DUR * 0.6) { a.carAnim = null; v.ctrl.hand = false; return false; }
    }
    return true;
  }
  // ---- exit: the car brakes first (like a real stop); a fast car is only abandoned after a short timeout
  v.ctrl.hand = true; v.ctrl.throttle = 0; v.ctrl.steer = 0;
  if (!c.began) { c.waitT = (c.waitT ?? 0) + dt; if (Math.abs(v.speed) > 3.5 && c.waitT < 2.2) { driveHands(a, v); return true; } c.began = true; c.t = 0; c.exit = pickExit(g, v, a, 1); c.side = c.exit.side; c.exitLocked = true; di = c.side > 0 ? 0 : 1; }
  const openT = 0.26;
  v.doorT[di] = 1;
  if (c.t < openT) { a.leanIn = 0.25 * (c.t / openT); return true; }
  const u = (c.t - openT); const dur = 0.5; const e = clamp(u / dur, 0, 1), s = sm(e);
  if (e === 0 || !a.useSeatOff) { a.useSeatOff = true; a.seatOff.set(0, 0, 0); }
  // target: exit point expressed in seat space (recomputed every frame so a rolling car carries us)
  if (!c.exit || !c.exitLocked) { c.exit = pickExit(g, v, a, c.side); c.side = c.exit.side; c.exitLocked = true; }
  const lp = carToWorld(v, c.exit.lx, c.exit.lz); const ex = { x: lp.x, z: lp.z }; { const r = g.city.collideCircle(ex.x, ex.z, 0.45); ex.x = r.x; ex.z = r.z; }
  seatLocalFromWorld(v, a, ex.x, ex.z, _v); const ty = _v.y + 0.86;
  a.seatOff.set(_v.x * s, (ty) * s + Math.sin(Math.PI * e) * 0.12, _v.z * s);
  a.sitForce = 1 - s; a.leanIn = Math.sin(Math.PI * Math.min(1, e * 1.4)) * 0.9; a.handTargets = e > 0.15 ? null : a.handTargets;
  if (e >= 1) {
    a.sitForce = null; a.useSeatOff = false; a.leanIn = 0; a.headBias = 0; a.steerVis = 0; a.pedal = 0; a.handTargets = null;
    a.x = ex.x; a.z = ex.z; a.y = 0; a.vy = 0;
    a.unsit(g.scene, ex.x, ex.z, v.heading + c.side * Math.PI / 2); a.sitK = 0; a.prevX = NaN;
    a.carAnim = null; v.doorT[di] = 0; // door swings shut behind the player
    return false;
  }
  return true;
}

/** Hand targets on the wheel rim (world space), following wheel rotation. Call each frame while driving. */
const _hl = new THREE.Vector3(), _hr = new THREE.Vector3();
export function driveHands(a: Actor, v: Vehicle) {
  const w = v.model.steering; if (!w) { a.handTargets = null; return; }
  w.updateWorldMatrix(true, false);
  _hl.set(0.15, 0, 0.0); _hr.set(-0.15, 0, 0.0); w.localToWorld(_hl); w.localToWorld(_hr);
  a.handTargets = { L: _hl.clone(), R: _hr.clone() };
}

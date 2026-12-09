import { BLOCK, HALF, NBLOCKS, lineCoord, snapLine } from '../config';
import { Vehicle } from '../entities/vehicle';
import { Actor } from '../entities/actor';
import { CAR_COLORS, ENEMY_LOOK, randomHuman, visRand, CarKind } from '../entities/models';
import { angleDiff, clamp, rand, pick } from '../util';
import { districtAt } from '../world/city';
import type { Game } from './game';
import { redInfo, signalFor, sigClock } from './signals';

export interface Pt { x: number; z: number }

// ---------------------------------------------------------------- routing / driving
export function routeTo(fx: number, fz: number, heading: number, tx: number, tz: number): Pt[] {
  const onZRoad = Math.abs(fx - snapLine(fx)) <= Math.abs(fz - snapLine(fz)); // travelling along z
  let ix: number, iz: number;
  if (onZRoad) {
    ix = snapLine(fx);
    const up = Math.cos(heading) >= 0;
    const idx = up ? Math.ceil((fz + HALF) / BLOCK) : Math.floor((fz + HALF) / BLOCK);
    iz = lineCoord(clamp(idx, 0, NBLOCKS));
  } else {
    iz = snapLine(fz);
    const right = Math.sin(heading) >= 0;
    const idx = right ? Math.ceil((fx + HALF) / BLOCK) : Math.floor((fx + HALF) / BLOCK);
    ix = lineCoord(clamp(idx, 0, NBLOCKS));
  }
  const T = { x: snapLine(tx), z: snapLine(tz) };
  const path: Pt[] = [{ x: ix, z: iz }];
  const corner = onZRoad ? { x: ix, z: T.z } : { x: T.x, z: iz };
  if (corner.x !== ix || corner.z !== iz) path.push(corner);
  const last = path[path.length - 1];
  if (last.x !== T.x || last.z !== T.z) path.push(T);
  return path;
}

interface DriveTag { path: Pt[]; idx: number; reverseT: number; stuckT: number; rerouteT: number; lastSeenX: number; lastSeenZ: number }
export function driveTag(v: Vehicle): DriveTag {
  if (!v.tag || !v.tag.drive) { v.tag = v.tag || {}; v.tag.drive = { path: [], idx: 0, reverseT: 0, stuckT: 0, rerouteT: 0, lastSeenX: 0, lastSeenZ: 0 } as DriveTag; }
  return v.tag.drive as DriveTag;
}

/** Steer/throttle the vehicle toward a point. Returns distance to the point. */
export function driveToward(v: Vehicle, tx: number, tz: number, cap: number, dt: number, arrive = false): number {
  const dx = tx - v.x, dz = tz - v.z; const dist = Math.hypot(dx, dz);
  const dt2 = driveTag(v);
  if (!v.tag?.smooth) v.maxSpeedCap = cap + 6;
  if (dt2.reverseT > 0) {
    dt2.reverseT -= dt; v.ctrl.throttle = -1; v.ctrl.hand = false;
    if (v.tag?.smooth) { const e0 = angleDiff(v.heading, Math.atan2(dx, dz)); v.ctrl.steer = dt2.reverseT > 0.4 ? -Math.sign(e0 || 1) : 0; }   // back out swinging the nose TOWARD the target (reversing inverts the steering), then straighten
    else v.ctrl.steer = dt2.reverseT > 0.6 ? -1 : 1;
    return dist;
  }
  const want = Math.atan2(dx, dz);
  const err = angleDiff(v.heading, want);
  v.ctrl.steer = clamp(err * 2.4 / (1 + Math.abs(v.fs) * 0.035), -1, 1); // gentler steering demand at speed (no full-lock flicks at 20 m/s)
  let c = cap * (1 - Math.min(0.75, Math.abs(err) * (0.5 + Math.abs(v.fs) * 0.012))); // slow more for a corner the faster you arrive
  if (arrive && dist < 18) c = Math.min(c, dist * 1.2 + 2);
  if (v.tag?.smooth) {
    // Pursuit-grade speed control (police): the TARGET speed is slew-limited and the throttle is proportional, so a cruiser never flips between "full throttle" and
    // "hard brake" (that bang-bang was the run-to-run speed variance). The hard ceiling is the star cap, not cap + 6.
    const tg = v.tag; const hard = tg.hardCap ?? cap; v.maxSpeedCap = hard;
    c = Math.max(Math.min(c, hard), Math.min(8, hard));
    if (tg.vTgt === undefined) tg.vTgt = v.fs;
    tg.vTgt += clamp(c - tg.vTgt, -24 * dt, 7 * dt);
    const e = tg.vTgt - v.fs;
    if (Math.abs(err) > 2.3 && dist < 24) { v.ctrl.throttle = -0.9; v.ctrl.steer = -v.ctrl.steer; }
    else if (e > 0.4) v.ctrl.throttle = clamp(e * 0.5, 0.15, 1);
    else if (e > -3.5) v.ctrl.throttle = 0;
    else v.ctrl.throttle = -clamp((-e - 3.5) / 8, 0.25, 0.8);
  } else {
    // proportional pedal (traffic/mission cars): full throttle only well below target, firm brake only well above it,
    // light cruise throttle near it - replaces the bang-bang 1 / 0.25 / -0.6 steps that made queues surge and slam
    if (Math.abs(err) > 2.3 && dist < 24) { v.ctrl.throttle = -0.9; v.ctrl.steer = -v.ctrl.steer; }
    else if (c < 0.8) { v.ctrl.throttle = v.fs > 0.4 ? -0.8 : 0; } // braking profile says stop (queue/ped/light): hold, never creep into it on cruise throttle
    else { const e = c - v.fs; v.ctrl.throttle = e > 0.3 ? clamp(0.18 + e * 0.22, 0.18, 1) : e > -1.2 ? 0.08 : clamp(e * 0.16, -0.85, -0.15); }
  }
  v.ctrl.hand = false;
  // progress-based stuck detection (smooth/pursuit cars): a cruiser that creeps at 1-2 m/s against a wreck / kerb never trips the "speed < 1.2" test below, so measure displacement instead
  if (v.tag?.smooth) { const tg = v.tag; tg.pgT = (tg.pgT ?? 0) + dt; if (tg.pgX === undefined) { tg.pgX = v.x; tg.pgZ = v.z; } if (tg.pgT >= 1.5) { if (c > 8 && dist > 12 && dt2.reverseT <= 0 && Math.hypot(v.x - tg.pgX, v.z - tg.pgZ) < 3.0) { dt2.reverseT = 1.4; } tg.pgX = v.x; tg.pgZ = v.z; tg.pgT = 0; } }
  // stuck handling
  if (c > 4 && v.speed < 1.2 && dist > 6) { dt2.stuckT += dt; if (dt2.stuckT > 1.1) { dt2.reverseT = 1.2; dt2.stuckT = 0; } } else dt2.stuckT = 0;
  return dist;
}

/** Follow v.tag.drive.path; returns true once the final point is reached. */
export function followPath(v: Vehicle, cap: number, dt: number, arrive = true): boolean {
  const d = driveTag(v);
  if (d.idx >= d.path.length) { v.ctrl.throttle = -0.5; v.ctrl.steer = 0; return true; }
  const p = d.path[d.idx];
  const last = d.idx === d.path.length - 1;
  const dist = driveToward(v, p.x, p.z, cap, dt, arrive && last);
  if (dist < (last ? 7 : 9 + Math.abs(v.fs) * 0.25)) d.idx++;
  return d.idx >= d.path.length;
}
/** Speed governor for scripted cars that are not part of the ambient traffic flow (escort / ally cars): keep a braking gap behind the car in front and stop for red lights,
 *  so a mission car no longer plows through queues at 28 m/s and dies from collisions. Returns the allowed speed (<= cap). */
export function cautionCap(g: Game, v: Vehicle, cap: number, obeyLights = true, skip: Vehicle | null = null): number {
  const fx = Math.sin(v.heading), fz = Math.cos(v.heading); const fs = Math.max(0, v.fs);
  const wetK = 1 - 0.35 * g.weather.wet; // braking profiles lengthen on wet roads
  for (const o of g.vehicles) {
    if (o === v || o === skip || o.destroyed) continue;
    const ox = o.x - v.x, oz = o.z - v.z; if (ox > 70 || ox < -70 || oz > 70 || oz < -70) continue;
    const fd = ox * fx + oz * fz, ld = Math.abs(ox * -fz + oz * fx);
    if (fd > 0 && fd < 70 && ld < 2.7) {
      const gap = fd - (v.length + o.length) / 2 - 2.5 - g.weather.wet * 2; const ahead = Math.max(0, o.fs * (o.heading === v.heading ? 1 : Math.cos(o.heading - v.heading)));
      cap = Math.min(cap, Math.sqrt(2 * 3.2 * wetK * Math.max(0, gap)) + ahead); // 3.2 m/s^2 comfortable braking profile (2.1 wet)
    }
  }
  // people in the lane (scripted cars used to plow through crossing peds / an on-foot player): same braking profile to a stop 2 m short
  for (const a of g.actors) {
    if (a.dead || a.vehicle) continue;
    const ax = a.x - v.x, az = a.z - v.z; if (ax > 40 || ax < -40 || az > 40 || az < -40) continue;
    const fd = ax * fx + az * fz, ld = Math.abs(ax * -fz + az * fx);
    if (fd > 0 && fd < 40 && ld < 2.4) cap = Math.min(cap, Math.sqrt(2 * 3.4 * wetK * Math.max(0, fd - v.length / 2 - 2)));
  }
  if (!g.player.vehicle && !g.player.dead) { const ax = g.player.x - v.x, az = g.player.z - v.z; const fd = ax * fx + az * fz, ld = Math.abs(ax * -fz + az * fx); if (fd > 0 && fd < 40 && ld < 2.4) cap = Math.min(cap, Math.sqrt(2 * 3.4 * wetK * Math.max(0, fd - v.length / 2 - 2))); }
  if (obeyLights) {
    const alongX = Math.abs(fx) > 0.7; const dir = alongX ? Math.sign(fx) : Math.sign(fz); const pos = alongX ? v.x : v.z; const axis = alongX ? 0 : 1;
    const i = dir > 0 ? Math.ceil((pos + HALF) / BLOCK - 1e-6) : Math.floor((pos + HALF) / BLOCK + 1e-6);
    const gapC = dir > 0 ? lineCoord(i) - pos : pos - lineCoord(i);
    if (gapC > 0 && gapC < Math.max(70, fs * fs / 4.5 + 30)) {
      const sig = signalFor(axis); const gap = gapC - 10.4; const brakeDist = fs * fs / (2 * 3.6 * wetK) + 1.8;
      const tg = (v.tag ||= {} as any);
      if (sig === 'g' || gap <= -1) tg.stopY = false;
      if (gap > -1 && (sig === 'r' || (sig === 'y' && (gap > brakeDist || tg.stopY === true)))) { if (sig === 'y') tg.stopY = true; cap = Math.min(cap, Math.sqrt(Math.max(0, gap - 0.7) * 2 * 2.8 * wetK)); if (gap < 1.2 && fs < 1.6) cap = 0; }
    }
  }
  return cap;
}

export function setPath(v: Vehicle, tx: number, tz: number) {
  const d = driveTag(v); d.path = routeTo(v.x, v.z, v.heading, tx, tz); d.idx = 0;
}

// ---------------------------------------------------------------- spawning helpers
export function roadPointNear(x: number, z: number): { x: number; z: number; heading: number } {
  const sx = snapLine(x), sz = snapLine(z);
  if (Math.abs(x - sx) < Math.abs(z - sz)) return { x: sx, z: clamp(z, -HALF + 10, HALF - 10), heading: 0 };
  return { x: clamp(x, -HALF + 10, HALF - 10), z: sz, heading: Math.PI / 2 };
}

// ---------------------------------------------------------------- traffic
export class TrafficManager {
  cars: Vehicle[] = [];
  spawnCd = 0;
  constructor(private g: Game) {}
  spawn() {
    const g = this.g; const p = g.player;
    const ang = Math.random() * Math.PI * 2, d = rand(90, 220);
    const ix = clamp(Math.round((p.x + Math.cos(ang) * d + HALF) / BLOCK), 0, NBLOCKS);
    const iz = clamp(Math.round((p.z + Math.sin(ang) * d + HALF) / BLOCK), 0, NBLOCKS);
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => ix + dx >= 0 && ix + dx <= NBLOCKS && iz + dz >= 0 && iz + dz <= NBLOCKS);
    const [dx, dz] = pick(dirs);
    const heading = Math.atan2(dx, dz);
    const rxn = -Math.cos(heading), rzn = Math.sin(heading);
    const px = lineCoord(ix) + rxn * 3.6 + dx * rand(8, 30), pz = lineCoord(iz) + rzn * 3.6 + dz * rand(8, 30);
    if (Math.hypot(px - p.x, pz - p.z) < 70) return;
    for (const v of g.vehicles) if (Math.hypot(v.x - px, v.z - pz) < 9) return;
    const kinds: CarKind[] = ['sedan', 'sedan', 'coupe', 'van', 'truck', 'sports', 'sedan', 'coupe'];
    const v = g.spawnVehicle(pick(kinds), pick(CAR_COLORS), px, pz, heading, 'civ');
    const cruise = v.kind === 'truck' ? rand(8.5, 10.5) : v.kind === 'van' ? rand(9.5, 12) : v.kind === 'sports' ? rand(12, 15) : rand(10.5, 14); // city cruise 31-54 km/h by kind (was 47-79 for everything)
    v.tag = { drive: null, tix: ix + dx, tiz: iz + dz, dx, dz, cap: cruise, civ: true };
    this.cars.push(v);
  }
  update(dt: number) {
    const g = this.g; const p = g.player; const max = g.q.traffic;
    this.cars = this.cars.filter((v) => g.vehicles.includes(v));
    this.spawnCd -= dt;
    const civ = this.cars.length;
    if (civ < max && this.spawnCd <= 0) { this.spawn(); this.spawnCd = 0.25; }
    for (const v of this.cars) {
      const t = v.tag; if (!t || !t.civ) continue;
      if (v.driverIsPlayer) continue;
      const dp = Math.hypot(v.x - p.x, v.z - p.z);
      if (v.destroyed) { v.despawnT += dt; if (v.despawnT > 16) g.removeVehicle(v); continue; }
      if (dp > 280) { g.removeVehicle(v); continue; }
      if (dp > 150) { /* far: still simulate cheaply */ }
      // obstacle check
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      let block = false, nearest = 99, followCap = 99;
      for (const o of g.vehicles) {
        if (o === v) continue;
        const ox = o.x - v.x, oz = o.z - v.z; if (ox > 42 || ox < -42 || oz > 42 || oz < -42) continue;
        const fd = ox * fx + oz * fz, ld = Math.abs(ox * -fz + oz * fx);
        if (fd > 0 && fd < 42 && ld < 2.7) {
          // car-following: keep ~2.2 m + 0.55 s headway; allowed speed follows a 3 m/s^2 braking profile to that gap,
          // so traffic eases up behind a queue instead of binary full-brake at a fixed trigger distance
          const gap = fd - (v.length + o.length) / 2;
          const aheadV = Math.max(0, o.fs * Math.cos(o.heading - v.heading));
          followCap = Math.min(followCap, aheadV + Math.sqrt(2 * 3 * (1 - 0.35 * g.weather.wet) * Math.max(0, gap - 2.2 - g.weather.wet * 1.8 - Math.max(0, v.fs) * (0.25 + 0.2 * g.weather.wet))));
          if (gap < 1.6) { block = true; nearest = Math.min(nearest, fd); }
        }
      }
      const px = g.player.x - v.x, pz = g.player.z - v.z; // pedestrians-on-road avoidance for player on foot
      if (!g.player.vehicle) { const fd = px * fx + pz * fz, ld = Math.abs(px * -fz + pz * fx); if (fd > 0 && fd < 26 && ld < 2.2) { followCap = Math.min(followCap, Math.sqrt(2 * 3.4 * (1 - 0.35 * g.weather.wet) * Math.max(0, fd - v.length / 2 - 2))); if (fd < v.length / 2 + 1.6) { block = true; nearest = Math.min(nearest, fd); } } }
      const rxn = -Math.cos(v.heading), rzn = Math.sin(v.heading);
      const tx = lineCoord(t.tix) + rxn * 3.6, tz = lineCoord(t.tiz) + rzn * 3.6;
      let cap = block ? 0 : Math.min(t.cap, followCap);
      // --- traffic lights: stop at the line on red / late amber, slow near junctions, never stop inside the junction box
      let holdAtLine = false;
      {
        const icx = lineCoord(t.tix), icz = lineCoord(t.tiz); const gapC = (icx - v.x) * t.dx + (icz - v.z) * t.dz; // distance to junction centre along travel
        const gap = gapC - (7 + 3.4); // to the stop line
        if (gapC > 0 && gapC < Math.max(70, v.fs * v.fs / 4.5 + 30)) { // look further ahead when fast so even a 22 m/s car can brake for a light that turned red
          const axis = t.dx !== 0 ? 0 : 1; const sig = signalFor(axis); const fs = Math.max(0, v.fs);
          const brakeDist = fs * fs / (2 * 3.6) + 1.8;
          // amber: a car that has already decided to stop keeps that decision (otherwise accelerating changes brakeDist and flips it to "go" right as the light turns red)
          const mustStop = sig === 'r' || (sig === 'y' && (gap > brakeDist || t.stopY === true));
          if (sig === 'g' || gap <= -1) t.stopY = false;
          if (gap > -1 && mustStop) {
            if (sig === 'y') t.stopY = true;
            holdAtLine = true; cap = Math.min(cap, Math.sqrt(Math.max(0, gap - 0.7) * 2 * 2.8));
            if (gap < 1.2 && fs < 1.6) cap = 0;
          } else if (sig === 'g' && gapC < 60 && gap > -1) {
            // green: do not enter if the exit side is blocked by a queue
            for (const o of g.vehicles) {
              if (o === v || o.destroyed || o.speed > 2.5) continue;
              const ex = (o.x - icx) * t.dx + (o.z - icz) * t.dz, el = Math.abs((o.x - icx) * -t.dz + (o.z - icz) * t.dx);
              if (ex > 6 && ex < 26 && el < 6) { holdAtLine = true; cap = Math.min(cap, Math.sqrt(Math.max(0, gap) * 2 * 3.2)); break; }
            }
          }
          if (!holdAtLine && gapC < 28) cap = Math.min(cap, 8.5); // junction approach ~31 km/h
        }
      }
      // pedestrians crossing in front of the car: braking profile to a stop 2 m short (was binary cap=0 at a fixed
      // trigger = full-brake jolt, and at cruise speed the trigger was inside the real stopping distance)
      if (!block) for (const a of g.actors) {
        if (a.dead || a === g.player || a.vehicle) continue;
        const ax = a.x - v.x, az = a.z - v.z; if (ax > 30 || ax < -30 || az > 30 || az < -30) continue;
        const fd = ax * fx + az * fz, ld = Math.abs(ax * -fz + az * fx);
        if (fd > 0 && fd < 30 && ld < 2.6) { cap = Math.min(cap, Math.sqrt(2 * 3.4 * (1 - 0.35 * g.weather.wet) * Math.max(0, fd - v.length / 2 - 2))); if (fd < v.length / 2 + 1.6) { block = true; nearest = Math.min(nearest, fd); } }
      }
      const dist = driveToward(v, tx, tz, cap, dt);
      if (!block && cap < t.cap) { // over any braking profile (queue / ped / light): brake proportionally, don't coast into it
        if (v.fs > cap + 0.8) v.ctrl.throttle = Math.min(v.ctrl.throttle, v.fs > cap + 3 ? -0.9 : -0.5);
        else if (v.fs > cap) v.ctrl.throttle = Math.min(v.ctrl.throttle, 0);
      }
      if (holdAtLine && !block && cap < 30) { // braking for a light: never accelerate above the stopping profile, brake firmly when over it
        if (v.fs > cap + 0.8) v.ctrl.throttle = Math.min(v.ctrl.throttle, v.fs > cap + 3 ? -0.9 : -0.5);
        else if (v.fs > cap) v.ctrl.throttle = Math.min(v.ctrl.throttle, 0);
      }
      if (holdAtLine && cap < 1.5 && !block) { v.ctrl.throttle = v.fs > 0.4 ? -0.8 : 0; v.ctrl.hand = v.fs < 0.6; }
      if (block) { v.ctrl.throttle = nearest < 5 ? -1 : -0.3; v.ctrl.steer = 0; }
      if (dist < 8) {
        const opts: [number, number][] = [[t.dx, t.dz], [t.dx, t.dz], [-t.dz, t.dx], [t.dz, -t.dx]];
        const ok = opts.filter(([dx, dz]) => t.tix + dx >= 0 && t.tix + dx <= NBLOCKS && t.tiz + dz >= 0 && t.tiz + dz <= NBLOCKS);
        const [ndx, ndz] = ok.length ? pick(ok) : [-t.dx, -t.dz];
        t.dx = ndx; t.dz = ndz; t.tix += ndx; t.tiz += ndz;
      }
      if (v.speed < 1 && !block && !holdAtLine) { t.stuck = (t.stuck || 0) + dt; if (t.stuck > 9) { g.removeVehicle(v); } } else t.stuck = 0;
    }
  }
}

// ---------------------------------------------------------------- pedestrians
const corner = (cx: number, cz: number, sx: number, sz: number): Pt => ({ x: lineCoord(cx) + sx * 9, z: lineCoord(cz) + sz * 9 });
interface PedTag { cx: number; cz: number; sx: number; sz: number; px: number; pz: number; psx: number; psz: number; thr?: Pt; cross?: number; go?: boolean; waitT?: number }

export class PedManager {
  peds: Actor[] = [];
  spawnCd = 0;
  constructor(private g: Game) {}
  private nextCorner(t: PedTag) {
    const opts: [number, number, number, number][] = [
      [t.cx, t.cz, -t.sx, t.sz], [t.cx, t.cz, t.sx, -t.sz],
      [t.cx + t.sx, t.cz, -t.sx, t.sz], [t.cx, t.cz + t.sz, t.sx, -t.sz],
    ];
    const valid = opts.filter(([cx, cz]) => cx >= 0 && cx <= NBLOCKS && cz >= 0 && cz <= NBLOCKS);
    const nonBack = valid.filter(([cx, cz, sx, sz]) => !(cx === t.px && cz === t.pz && sx === t.psx && sz === t.psz));
    const [cx, cz, sx, sz] = pick(nonBack.length ? nonBack : valid);
    // same junction, other kerb => the ped crosses a road: changing x-side crosses the Z-running road (cars on axis 1), changing z-side crosses axis 0
    t.cross = (cx === t.cx && cz === t.cz) ? (sx !== t.sx ? 1 : 0) : -1; t.go = false; t.waitT = 0;
    t.px = t.cx; t.pz = t.cz; t.psx = t.sx; t.psz = t.sz; t.cx = cx; t.cz = cz; t.sx = sx; t.sz = sz;
  }
  spawn() {
    const g = this.g; const p = g.player;
    const ang = Math.random() * Math.PI * 2, d = rand(45, 130);
    const cx = clamp(Math.round((p.x + Math.cos(ang) * d + HALF) / BLOCK), 0, NBLOCKS);
    const cz = clamp(Math.round((p.z + Math.sin(ang) * d + HALF) / BLOCK), 0, NBLOCKS);
    const sx = Math.random() < 0.5 ? 1 : -1, sz = Math.random() < 0.5 ? 1 : -1;
    const c = corner(cx, cz, sx, sz);
    if (Math.hypot(c.x - p.x, c.z - p.z) < 25) return;
    const dk = districtAt(c.x, c.z); const a = g.spawnActor('ped', 'civ', randomHuman(dk === 'pier' && visRand() < 0.75 ? 'beach' : visRand() < (dk === 'halberd' || dk === 'skyhook' ? 0.3 : 0.07) ? 'worker' : 'city'), c.x, c.z, 40);   // beach outfits on Pier Nine, hi-vis workers in the industrial districts
    a.tag = { cx, cz, sx, sz, px: -9, pz: -9, psx: 0, psz: 0 } as PedTag;
    this.nextCorner(a.tag as PedTag);
    a.walkSpeed = rand(1.2, 1.9);
    this.peds.push(a);
  }
  panic(x: number, z: number, radius: number, time = 6) {
    for (const a of this.peds) { if (a.dead) continue; if (Math.hypot(a.x - x, a.z - z) < radius) { a.fleeT = time; (a.tag as PedTag).thr = { x, z }; } }
  }
  update(dt: number) {
    const g = this.g; const p = g.player; const max = g.q.peds;
    this.peds = this.peds.filter((a) => !a.remove);
    this.spawnCd -= dt;
    if (this.peds.length < max && this.spawnCd <= 0) { this.spawn(); this.spawnCd = 0.12; }
    for (const a of this.peds) {
      const dp = Math.hypot(a.x - p.x, a.z - p.z);
      if (a.dead) { a.deadT += dt; if (a.deadT > 8) { g.removeActor(a); } a.animate(dt, 0); continue; }
      if (dp > 210) { g.removeActor(a); continue; }
      const t = a.tag as PedTag;
      if (a.fleeT > 0) {
        a.fleeT -= dt;
        let dx = a.x - (t.thr?.x ?? p.x), dz = a.z - (t.thr?.z ?? p.z); const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const sp = 5.2; // panicked run ~19 km/h, reached with human acceleration, turning at <=5 rad/s
        const actual = a.moveVel(dx, dz, sp, dt, g.city, 10);
        a.yaw += clamp(angleDiff(a.yaw, Math.atan2(dx, dz)), -5 * dt, 5 * dt); a.animate(dt, actual);
        if (a.fleeT <= 0) { // re-attach to nearest corner
          t.cx = clamp(Math.round((a.x + HALF) / BLOCK), 0, NBLOCKS); t.cz = clamp(Math.round((a.z + HALF) / BLOCK), 0, NBLOCKS);
          t.sx = a.x >= lineCoord(t.cx) ? 1 : -1; t.sz = a.z >= lineCoord(t.cz) ? 1 : -1; t.px = -9; t.pz = -9; t.psx = 0; t.psz = 0;
        }
        continue;
      }
      // dangerous cars: flee from fast vehicles bearing down on us
      let scared = false;
      for (const v of g.vehicles) {
        if (v.destroyed || v.speed < 9) continue; const vx = a.x - v.x, vz = a.z - v.z; if (vx > 11 || vx < -11 || vz > 11 || vz < -11) continue;
        const fd = vx * Math.sin(v.heading) + vz * Math.cos(v.heading); const lat = vx * Math.cos(v.heading) - vz * Math.sin(v.heading); if (fd > 0 && fd < 11 && Math.abs(lat) < 3.4) { a.fleeT = 2.5; const sgn = lat >= 0 ? 1 : -1; t.thr = { x: v.x - Math.sin(v.heading) * 2 - Math.cos(v.heading) * sgn * 5, z: v.z - Math.cos(v.heading) * 2 + Math.sin(v.heading) * sgn * 5 }; scared = true; break; } // threat point offset so fleeing runs sideways out of the lane, not along it ahead of the car
      }
      if (scared) continue;
      const c = corner(t.cx, t.cz, t.sx, t.sz);
      let dx = c.x - a.x, dz = c.z - a.z; const d = Math.hypot(dx, dz);
      if (d < 0.6) { this.nextCorner(t); a.animate(dt, 0); continue; }
      // crosswalk: wait at the kerb until the cars on the road being crossed have a red light
      if (t.cross !== undefined && t.cross >= 0 && !t.go) {
        const pc = corner(t.px, t.pz, t.psx, t.psz); const atStart = Math.hypot(a.x - pc.x, a.z - pc.z) < 1.6;
        if (atStart) { t.waitT = (t.waitT || 0) + dt; const r = redInfo(t.cross, sigClock()); if ((r.s === 'r' && r.redLeft > 3) || t.waitT > 30) t.go = true; else { a.lookTarget = null; a.animate(dt, 0); continue; } }
        else t.go = true;
      }
      a.lookTarget = dp < 7 && dp > 1.5 ? { x: p.x, z: p.z } : null;
      dx /= d; dz /= d;
      // separation: peds used to walk through each other, through the player, and through parked/slow cars.
      // Blend a repulsion direction into the walk heading (moveVel normalises, so this steers, never speeds up).
      { let sx = 0, sz = 0;
        for (const o of this.peds) { if (o === a || o.dead) continue; const ox = a.x - o.x, oz = a.z - o.z; const d2 = ox * ox + oz * oz; if (d2 > 0.9 || d2 < 1e-6) continue; const od = Math.sqrt(d2), w = (0.95 - od) / 0.95; sx += ox / od * w; sz += oz / od * w; }
        if (dp < 1.3 && dp > 1e-4 && !p.vehicle) { const w = (1.3 - dp) / 1.3 * 1.4; sx += (a.x - p.x) / dp * w; sz += (a.z - p.z) / dp * w; }
        for (const v of g.vehicles) { if (v.destroyed || v.speed > 9) continue; const vx = a.x - v.x, vz = a.z - v.z; if (vx > 6 || vx < -6 || vz > 6 || vz < -6) continue; const fx2 = Math.sin(v.heading), fz2 = Math.cos(v.heading); const lz = vx * fx2 + vz * fz2, lx = vx * fz2 - vz * fx2; if (Math.abs(lz) < v.length / 2 + 0.7 && Math.abs(lx) < v.width / 2 + 0.7) { const sgn = lx >= 0 ? 1 : -1; sx += fz2 * sgn * 2.2; sz += -fx2 * sgn * 2.2; } }
        if (sx || sz) { dx += sx * 1.6; dz += sz * 1.6; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; }
      }
      const sp = a.walkSpeed; // 1.2-1.9 m/s stroll, eased starts/stops at corners
      const actual = a.moveVel(dx, dz, sp, dt, g.city, 6);
      const target = Math.atan2(dx, dz); a.yaw += clamp(angleDiff(a.yaw, target), -4.5 * dt, 4.5 * dt);
      a.animate(dt, actual);
    }
  }
}

// ---------------------------------------------------------------- gunmen (enemy + cop actors)
export function spawnEnemy(g: Game, look: keyof typeof ENEMY_LOOK, x: number, z: number, hp: number, weapon = 'pistol', team: 'enemy' | 'police' = 'enemy'): Actor {
  // outfit variety only (hp / weapon / behaviour stay keyed to `look`)
  const VAR: Record<string, string[]> = { collector: ['collector', 'collector', 'gangster', 'smuggler'], guard: ['guard', 'guard', 'gangster'], trooper: ['trooper', 'trooper', 'swat'], cop: ['cop'] };
  const vs = VAR[look as string]; const vis = team === 'police' || !vs ? look : vs[(visRand() * vs.length) | 0];
  const a = g.spawnActor(team === 'police' ? 'cop' : 'enemy', team, ENEMY_LOOK[vis], x, z, hp, look);
  a.setWeapon(weapon); a.tag = { goal: null as Pt | null, role: look, melee: false };
  a.fireCd = rand(0.9, 1.8); // readable reaction window before the first shot a.strafe = Math.random() < 0.5 ? 1 : -1;
  return a;
}

export function updateGunman(g: Game, a: Actor, dt: number) {
  if (a.dead) { a.deadT += dt; if (a.deadT > 10) g.removeActor(a); a.animate(dt, 0); return; }
  const p = g.player;
  const dx = p.x - a.x, dz = p.z - a.z; const d = Math.hypot(dx, dz);
  const tag = a.tag as { goal: Pt | null; role: string; melee: boolean; busting?: boolean };
  const isCop = a.team === 'police';
  if (!a.aggro && (d < 50 || isCop)) a.aggro = true;
  let speed = 0;
  a.losT -= dt;
  if (a.losT <= 0) {
    a.losT = 0.35;
    const t = g.city.rayHitShot(a.x, 1.4, a.z, dx / (d || 1), 0, dz / (d || 1), d);   // props (poles, trees, barriers...) block shots too
    a.blocked = t < d - 0.5;
  }
  const playerDead = g.state !== 'playing' || p.dead;
  if (a.aggro && !playerDead) {
    const yawT = Math.atan2(dx, dz); a.yaw += clamp(angleDiff(a.yaw, yawT), -6 * dt, 6 * dt); // tracking capped at 6 rad/s: no instant turn-and-hit
    if (tag.goal && d > 36) {
      const gx = tag.goal.x - a.x, gz = tag.goal.z - a.z; const gd = Math.hypot(gx, gz);
      if (gd > 14) { speed = a.moveVel(gx, gz, 3.6, dt, g.city, 8); a.yaw += clamp(angleDiff(a.yaw, Math.atan2(gx, gz)), -6 * dt, 6 * dt); a.state = 'advance'; }
      else { a.state = 'attack'; }
    } else if (isCop && g.stars <= 1) {
      // bust-type cop: short burst, then fatigue - a sprinting player (7-8.6 m/s) always opens distance
      (tag as any).chaseT = ((tag as any).chaseT || 0) + dt;
      if (d > 1.8) { speed = a.moveVel(dx, dz, (tag as any).chaseT < 7 ? 5.8 : 4.2, dt, g.city, 9); } else speed = a.moveVel(0, 0, 0, dt, g.city, 10);
      a.state = 'chase';
    } else {
      if (d > 24 || a.blocked) { speed = a.moveVel(dx, dz, 3.8, dt, g.city, 8); a.state = 'advance'; }
      else if (d < 7) { speed = a.moveVel(-dx, -dz, 2, dt, g.city, 8); a.state = 'retreat'; }
      else { a.stateT -= dt; if (a.stateT <= 0) { a.strafe = -a.strafe; a.stateT = rand(1, 2.4); } speed = a.moveVel(dz * a.strafe, -dx * a.strafe, 2.2, dt, g.city, 7); a.state = 'strafe'; }
      // melee shove at arm's length (telegraphed 0.14 s windup, 1.3 s cooldown) instead of point-blank gunfire
      (tag as any).meleeCd = ((tag as any).meleeCd || 0) - dt;
      if ((tag as any).meleeHit !== undefined) { (tag as any).meleeHit -= dt; if ((tag as any).meleeHit < 0) { (tag as any).meleeHit = undefined; if (d < 2.2 && !p.vehicle) g.hurtPlayer(6, a.x, a.z); } }
      else if (d < 1.9 && (tag as any).meleeCd <= 0 && !p.vehicle) { (tag as any).meleeCd = 1.3; (tag as any).meleeHit = 0.14; a.meleeT = 0; a.meleeSide = -a.meleeSide; }
      // shooting
      a.fireCd -= dt;
      const canShoot = !a.blocked && d < 42 && (!isCop || g.stars >= 2) && !(tag.goal && a.state === 'attack' && false);
      if (a.fireCd <= 0 && canShoot) {
        a.fireCd = rand(1.0, 1.7) * (tag.role === 'trooper' ? 0.7 : 1);
        a.recoil = 1;
        const hitChance = clamp(0.62 - d * 0.011, 0.12, 0.55);
        const mx = a.x + Math.sin(a.yaw) * 0.6, mz = a.z + Math.cos(a.yaw) * 0.6;
        const hit = Math.random() < hitChance;
        const ex = p.x + (hit ? 0 : rand(-1.5, 1.5)), ez = p.z + (hit ? 0 : rand(-1.5, 1.5));
        g.tracer(mx, 1.3, mz, ex, 1.2 + (p.vehicle ? 0 : 0), ez, 0xffb070);
        g.audio.shotFrom('pistol', a.x, a.z); void d;
        if (hit) g.hurtPlayer(tag.role === 'trooper' ? 7 : isCop ? 4 : 5, a.x, a.z);
      }
    }
  }
  // separation: gunmen converging on the same range ring used to stack inside each other
  for (const o of g.actors) { if (o === a || o.dead || (o.kind !== 'enemy' && o.kind !== 'cop' && o.kind !== 'npc')) continue; const ox = a.x - o.x, oz = a.z - o.z; const d2 = ox * ox + oz * oz; if (d2 > 1.2 || d2 < 1e-6) continue; const od = Math.sqrt(d2); a.moveBy(ox / od * (1.1 - od) * 0.5 * Math.min(1, dt * 6), oz / od * (1.1 - od) * 0.5 * Math.min(1, dt * 6), g.city); }
  a.animate(dt, speed, true);
}

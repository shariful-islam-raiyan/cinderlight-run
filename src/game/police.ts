import { HALF } from '../config';
import { Vehicle } from '../entities/vehicle';
import { clamp, rand } from '../util';
import { cautionCap, driveToward, followPath, roadPointNear, setPath, spawnEnemy, driveTag, Pt } from './ai';
import type { Game } from './game';

export class PoliceManager {
  /** put a wedged cruiser back on a free road 90-150 m from the player, facing along the road toward them */
  reseat(v: Vehicle) {
    const g = this.g; const p = g.player;
    for (let k = 0; k < 8; k++) {
      const a = Math.random() * Math.PI * 2, r = 90 + Math.random() * 60;
      const rp = roadPointNear(clamp(p.x + Math.sin(a) * r, -HALF + 20, HALF - 20), clamp(p.z + Math.cos(a) * r, -HALF + 20, HALF - 20));
      if (g.vehicles.some((o) => o !== v && !o.destroyed && Math.hypot(o.x - rp.x, o.z - rp.z) < 9)) continue;
      const toZ = p.z - rp.z, toX = p.x - rp.x; const h = rp.heading === 0 ? (toZ >= 0 ? 0 : Math.PI) : (toX >= 0 ? Math.PI / 2 : -Math.PI / 2);
      v.x = rp.x; v.z = rp.z; v.heading = h; v.fs = 0; v.ls = 0; v.vx = 0; v.vz = 0; v.ctrl.throttle = 0; v.ctrl.steer = 0; v.hitCool = 0.3;
      const dd = driveTag(v); dd.path = []; dd.idx = 0; dd.reverseT = 0; dd.stuckT = 0; dd.rerouteT = 0; v.tag.slowT = 0; v.sync(); return;
    }
    v.tag.slowT = 0;
  }
  cars: Vehicle[] = [];
  /** A/B switch for evidence only: true = the old full-throttle / hard-brake pursuit controller. */
  legacy = false;
  sightT = 99;
  lastSeen: Pt = { x: 0, z: 0 };
  spawnCd = 0;
  zeroT = 0;
  bustT = 0;
  grace = 0;
  constructor(private g: Game) {}

  reset() {
    for (const v of this.cars) this.g.removeVehicle(v);
    this.cars = []; this.sightT = 99; this.bustT = 0; this.roadblockCd = 8; this.roadblocks = 0;
    for (const a of [...this.g.actors]) if (a.team === 'police') this.g.removeActor(a);
  }

  private desired(stars: number) { return stars === 0 ? 0 : [0, 2, 3, 4, 6, 7][stars]; }
  roadblockCd = 8; roadblocks = 0;
  private cap(stars: number) { return [0, 30, 33, 36, 39, 41][stars]; }
  /** fixed per-cruiser pace offset (-0.8 .. +0.8 m/s) so a pack is not perfectly synchronised - deterministic, never random */
  private skill(v: Vehicle) { const i = this.cars.indexOf(v); return ((i * 3) % 5 - 2) * 0.4; }

  update(dt: number) {
    const g = this.g; const p = g.player; const stars = g.stars;
    this.cars = this.cars.filter((v) => g.vehicles.includes(v));
    const mobile = () => this.cars.filter((v) => !v.tag?.roadblock).length;
    const cops = g.actors.filter((a) => a.team === 'police' && !a.dead);
    // --- sight & decay
    let sees = false, minD = 999;
    const consider = (x: number, z: number) => {
      const d = Math.hypot(x - p.x, z - p.z); if (d < minD) minD = d;
      if (d < 70 && !sees) {
        const t = g.city.rayHit(x, 1.5, z, (p.x - x) / (d || 1), 0, (p.z - z) / (d || 1), d);
        if (t > d - 1) sees = true;
      }
    };
    for (const v of this.cars) if (!v.destroyed) consider(v.x, v.z);
    for (const a of cops) consider(a.x, a.z);
    if (sees) { this.sightT = 0; this.lastSeen.x = p.x; this.lastSeen.z = p.z; } else this.sightT += dt;
    if (stars > 0) {
      this.zeroT = 0;
      this.grace -= dt;
      if (this.sightT > 4 && this.grace <= 0) g.heat = Math.max(0, g.heat - (0.22 + (minD > 120 ? 0.18 : 0)) * dt);
    } else this.zeroT += dt;

    // --- spawn
    this.spawnCd -= dt;
    if (mobile() < this.desired(stars) && this.spawnCd <= 0) {
      this.spawnCd = 1.2;
      const ang = Math.random() * Math.PI * 2, d = rand(130, 190);
      const rp = roadPointNear(clamp(p.x + Math.cos(ang) * d, -HALF + 20, HALF - 20), clamp(p.z + Math.sin(ang) * d, -HALF + 20, HALF - 20));
      if (Math.hypot(rp.x - p.x, rp.z - p.z) > 100 && !g.vehicles.some((o) => Math.hypot(o.x - rp.x, o.z - rp.z) < 8)) {
        const h = Math.atan2(p.x - rp.x, p.z - rp.z);
        const hd = Math.abs(rp.heading) < 0.1 ? (Math.cos(h) >= 0 ? 0 : Math.PI) : (Math.sin(h) >= 0 ? Math.PI / 2 : -Math.PI / 2);
        const v = g.spawnVehicle('police', 0, rp.x, rp.z, hd, 'police');
        v.tag = { police: true, dismounted: false, fireT: rand(0.5, 1.5), smooth: true, hardCap: this.cap(stars) };
        this.cars.push(v);
      }
    }

    // --- roadblocks (4+ stars, player in a vehicle): two cruisers parked across the road ahead + officers on foot
    this.roadblockCd -= dt;
    if (stars >= 4 && p.vehicle && this.roadblockCd <= 0 && this.roadblocks < 2) {
      this.roadblockCd = 22;
      const v0 = p.vehicle; const ahead = 120 + Math.min(80, v0.speed * 2.2);
      const rp = roadPointNear(clamp(p.x + Math.sin(v0.heading) * ahead, -HALF + 30, HALF - 30), clamp(p.z + Math.cos(v0.heading) * ahead, -HALF + 30, HALF - 30));
      if (Math.hypot(rp.x - p.x, rp.z - p.z) > 70 && !g.vehicles.some((o) => Math.hypot(o.x - rp.x, o.z - rp.z) < 12)) {
        const alongX = Math.abs(rp.heading) > 0.1; // road runs along X => cruisers face along Z to block it
        for (let i = 0; i < 2; i++) {
          const off = (i === 0 ? -1 : 1) * 3.4; const x = rp.x + (alongX ? 0 : off), z = rp.z + (alongX ? off : 0);
          const v = g.spawnVehicle('police', 0, x, z, alongX ? 0.35 * (i ? 1 : -1) : Math.PI / 2 + 0.3 * (i ? 1 : -1), 'police');
          v.tag = { police: true, dismounted: true, roadblock: true, fireT: rand(0.5, 1.5) }; v.ctrl.hand = true; this.cars.push(v);
          if (stars >= 4) { const c = spawnEnemy(g, 'cop', x + (alongX ? 0 : 2.4), z + (alongX ? 2.4 : 0), 60, 'pistol', 'police'); c.aggro = true; }
        }
        this.roadblocks++; g.ui.toast('Roadblock ahead!');
      }
    }
    for (const v of this.cars) if (v.tag?.roadblock && (Math.hypot(v.x - p.x, v.z - p.z) > 300 || stars === 0)) { if (stars === 0 || Math.hypot(v.x - p.x, v.z - p.z) > 300) { g.removeVehicle(v); } }
    this.roadblocks = this.cars.filter((v) => v.tag?.roadblock && !v.destroyed).length / 2 | 0;

    // --- car AI
    let sirenNear = false, sirenD = 999, sirenX = 0, sirenZ = 0;
    for (const v of this.cars) {
      const d = Math.hypot(v.x - p.x, v.z - p.z);
      v.siren(g.time, stars > 0);
      if (v.destroyed) { v.despawnT += dt; if (v.despawnT > 12) g.removeVehicle(v); continue; }
      if (d < 140 && stars > 0) { sirenNear = true; if (d < sirenD) { sirenD = d; sirenX = v.x; sirenZ = v.z; } }
      const dd = driveTag(v);
      if (stars === 0) {
        // leave the scene
        dd.rerouteT -= dt;
        if (dd.rerouteT <= 0 || dd.path.length === 0) { dd.rerouteT = 5; setPath(v, v.x + rand(-300, 300), v.z + rand(-300, 300)); }
        followPath(v, 18, dt, false);
        if ((d > 140 && this.zeroT > 5) || this.zeroT > 40) g.removeVehicle(v);
        continue;
      }
      if (v.tag.roadblock) { v.ctrl.throttle = 0; v.ctrl.hand = true; v.ctrl.steer = 0; continue; }
      // pursuit target: lead the player's motion; each cruiser takes a different lateral slot so they flank instead of stacking
      let tx = this.sightT < 1 ? p.x : this.lastSeen.x, tz = this.sightT < 1 ? p.z : this.lastSeen.z;
      if (this.sightT < 1 && p.vehicle) {
        const pv = p.vehicle; const lead = clamp(Math.hypot(pv.x - v.x, pv.z - v.z) / 22, 0, 1.6); const ci = this.cars.indexOf(v); const slot = ((ci % 5) - 2) * 2.7; const stagger = (ci % 3) * 5; // 5 flank slots (6-7 cruisers no longer share 3) + longitudinal stagger so the pack is a formation, not a wall
        tx += Math.sin(pv.heading) * (pv.speed * lead - stagger) + Math.cos(pv.heading) * slot; tz += Math.cos(pv.heading) * (pv.speed * lead - stagger) - Math.sin(pv.heading) * slot;
      }
      const dist = Math.hypot(tx - v.x, tz - v.z);
      if (v.tag.dismounted && !v.tag.roadblock) {
        // officers got out to arrest an on-foot player; once the player is driving again the crew gets back in and the cruiser rejoins the chase
        if (p.vehicle && !p.carAnim) { v.tag.remountT = (v.tag.remountT || 0) + dt; if (v.tag.remountT > 2.5) { v.tag.dismounted = false; v.tag.remountT = 0; v.tag.slowT = 0; } }
        else v.tag.remountT = 0;
        v.ctrl.throttle = -0.4; v.ctrl.hand = true; v.ctrl.steer = 0; continue;
      }
      const cap = this.cap(stars); v.tag.hardCap = cap; v.tag.smooth = !this.legacy;
      // Pursuit speed = the player's speed + a gap term (close the distance when far, hang on the bumper when near), clamped to the star cap. Deterministic: no random speed term,
      // so the same chase plays out the same way run after run. On foot: approach briskly and arrive (officers dismount < 17 m).
      const pv = p.vehicle;
      // following gap grows with the player's speed (~0.45 s headway + 10 m): cruisers pressure the bumper at city speed
      // but keep a braking margin at 30+ m/s instead of ramming at a fixed 14 m
      const gapWant = (stars >= 3 ? 9 : 13) + (pv ? pv.speed * ((stars >= 3 ? 0.42 : 0.55) + 0.25 * g.weather.wet) : 0); // wet roads: longer following headway
      // On foot the cruisers stage an arrest, they do not run the player down: approach speed follows the player's pace and stays
      // escapable (a sprinting player at 7-8.6 m/s must be able to open a gap; pressure comes from officers and roadblocks).
      let vT = pv ? clamp(Math.max(0, pv.speed) + clamp((dist - gapWant) * 0.16, -4, 11) + this.skill(v), 12, cap) : clamp(g.playerSpeed + clamp((dist - 18) * 0.18, 0, 5), 7, 11);
      if (!pv && dist < 30) vT = Math.min(vT, dist * 0.45 + 2); // arrive, don't run the player down
      // brake for traffic / other cruisers / peds ahead (not the player's car: closing on it is the pursuit), wet-aware via cautionCap
      const vDrive = this.legacy ? cap : Math.min(vT, cautionCap(g, v, cap, false, pv ?? null));   // legacy = the pre-stabilisation bang-bang controller, kept only for A/B evidence (tools/chase-repeat.mjs LEGACY=1)
      if (dist > 45) {
        dd.rerouteT -= dt;
        if (dd.rerouteT <= 0 || dd.path.length === 0) { dd.rerouteT = 1.3; setPath(v, tx, tz); }
        followPath(v, vDrive, dt, false);
      } else {
        driveToward(v, tx, tz, vDrive, dt, this.legacy ? false : !pv);
      }
      // stuck recovery: reversing did not free the cruiser (wedged on a roadblock / lamp post / wreck) -> re-seat it on a road well out of sight, like a real chase director
      v.tag.slowT = (v.speed < 1.6 && !v.tag.dismounted && d > 14) ? (v.tag.slowT || 0) + dt : 0;
      if (v.tag.slowT > 4.5) { this.reseat(v); continue; }
      // crawl recovery: a cruiser that wants to go fast but creeps < 4 m/s for a while is shoving a civilian (a van left sideways across the lane, a queue) -> back off first so the
      // civilian can straighten, then re-seat it on a free road if it is still crawling (the speed test above misses 2 m/s pushing, the progress window waits 6 s)
      v.tag.age = (v.tag.age || 0) + dt; const wantsFast = !p.vehicle ? false : vDrive > 10;
      v.tag.crawlT = (wantsFast && v.speed < 4 && !v.tag.dismounted && d > 30 && dist > 30 && v.tag.age > 3) ? (v.tag.crawlT || 0) + dt : 0;
      if (v.tag.crawlT > 1.0 && v.tag.crawlT < 1.0 + dt * 1.5 && dd.reverseT <= 0) { dd.reverseT = 0.9; dd.stuckT = 0; }
      if (v.tag.crawlT > 2.6) { v.tag.crawlT = 0; this.reseat(v); continue; }
      const pw = (v.tag.pw ||= { x: v.x, z: v.z, t: 0 }); pw.t += dt;   // progress window: < 6 m in 6 s while chasing = wedged (the speed test misses a cruiser creeping against a wreck)
      if (pw.t >= 6) { if (!v.tag.dismounted && d > 14 && dist > 30 && Math.hypot(v.x - pw.x, v.z - pw.z) < 6) { pw.x = v.x; pw.z = v.z; pw.t = 0; this.reseat(v); continue; } pw.x = v.x; pw.z = v.z; pw.t = 0; }
      // dismount to arrest on-foot player
      if (!p.vehicle && d < 15 && g.playerSpeed < 5.5 && !v.tag.dismounted && stars >= 1) {
        v.tag.dismounted = true;
        const n = stars >= 3 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          const rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
          const c = spawnEnemy(g, 'cop', v.x + rx * (2.2 + i * 1.2), v.z + rz * (2.2 + i * 1.2), 60, 'pistol', 'police');
          c.aggro = true;
        }
      }
      // shooting from the car
      if (stars >= 3 && p.vehicle && this.sightT < 1 && d < 32) {
        v.tag.fireT -= dt;
        if (v.tag.fireT <= 0) {
          v.tag.fireT = rand(1.1, 1.8);
          g.tracer(v.x, 1.3, v.z, p.x + rand(-1.5, 1.5), 1.2, p.z + rand(-1.5, 1.5), 0xff9060);
          g.audio.shotFrom('pistol', v.x, v.z); void d;
          if (Math.random() < 0.25) g.hurtPlayer(3, v.x, v.z);
        }
      }
    }
    g.audio.siren(sirenNear, Math.max(0, 1 - sirenD / 140), sirenNear ? g.audio.panFor(sirenX, sirenZ) : 0);

    // --- cop actors tidy-up
    if (stars === 0 && this.zeroT > 4) for (const a of cops) g.removeActor(a);

    // --- busted
    let nearCop = false;
    if (stars > 0 && !g.player.dead) {
      if (!p.vehicle) { for (const a of cops) if (Math.hypot(a.x - p.x, a.z - p.z) < 2.4 && g.playerSpeed < 3) nearCop = true; }
      else if (g.playerSpeed < 3.5) { for (const v of this.cars) if (!v.destroyed && Math.hypot(v.x - p.x, v.z - p.z) < 6.5) nearCop = true; }
    }
    this.bustT = nearCop ? this.bustT + dt : Math.max(0, this.bustT - dt * 1.5);
    if (this.bustT > 2.6) { this.bustT = 0; g.busted(); }
  }
}

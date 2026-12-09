import * as THREE from 'three';
import type { Game } from './game';
import type { Actor } from '../entities/actor';
import { angleDiff, clamp, damp, wrapAngle } from '../util';

/** Cutscene director: stages the hero (and the nearest bystander as the other speaker when one is
 *  around) and cuts between film shots per dialogue line — crane establishing, two-shot, close-up,
 *  reverse close-up, over-shoulder, profile, low hero, slow push-in, result orbit. Letterbox bars
 *  slide in, music/ambience duck under the lines, and the scene hands back to gameplay with a
 *  smooth camera blend instead of a snap. Camera never enters buildings (ray + circle push-out). */
type ShotKind = 'establish' | 'two' | 'close' | 'reverse' | 'over' | 'profile' | 'low' | 'push' | 'orbit';
const _a = new THREE.Vector3(), _c = new THREE.Vector3(), _b = new THREE.Vector3(), _look = new THREE.Vector3(), _f = new THREE.Vector3(), _l = new THREE.Vector3();

export class Cinema {
  active = false;
  returning = false; // blending back to the gameplay camera (game keeps calling update)
  private t = 0; private dur = 4; private kind: ShotKind = 'establish'; private idx = 0; private clock = 0;
  private from = new THREE.Vector3(); private to = new THREE.Vector3();
  private lookFrom = new THREE.Vector3(); private lookTo = new THREE.Vector3();
  private fov0 = 40; private fov1 = 34; private seed = 0; private orbitCenter = 0;
  private focus = new THREE.Vector3(); private partnerFocus = new THREE.Vector3();
  private faceYaw = 0; private poi: { x: number; z: number } | null = null;
  private partner: Actor | null = null; private partnerYaw0 = 0; private lastKind: ShotKind | null = null;
  private snap = true; private retFrom = new THREE.Vector3(); private retLook = new THREE.Vector3(); private retFov = 40; private retT = 0;
  dof = 0.9; lastAngle = 0; get shot() { return this.kind; } get focusPoint() { return this.focus; }

  constructor(private g: Game) {}

  /** Start directing around the player; poi = where the mission/story is pointing (optional). */
  begin(poi?: { x: number; z: number } | null) { this.start(poi, false); }
  /** Chapter intro: a long crane-down establishing shot plays behind the chapter title card. */
  beginChapter(poi?: { x: number; z: number } | null) { this.start(poi, true); }

  private start(poi: { x: number; z: number } | null | undefined, chapter: boolean) {
    const g = this.g; if (!g.settings.cutscenes) { this.active = false; return; }
    this.active = true; this.returning = false; this.idx = 0; this.lastKind = null; this.poi = poi ?? null;
    this.seed = Math.random() * 100;
    this.focus.set(g.player.x, g.player.y + 1.45, g.player.z);
    // stage the nearest calm bystander as the other speaker; both turn to face each other in update()
    this.partner = null; let bd = 28;
    for (const a of g.actors) {
      if (a.dead || a.vehicle || a.team === 'police' || a.team === 'enemy') continue;
      const d = Math.hypot(a.x - g.player.x, a.z - g.player.z);
      if (d < bd) { bd = d; this.partner = a; }
    }
    if (this.partner) {
      this.partnerYaw0 = this.partner.yaw;
      this.partnerFocus.set(this.partner.x, this.partner.y + 1.45, this.partner.z);
      this.faceYaw = Math.atan2(this.partner.x - g.player.x, this.partner.z - g.player.z);
    } else {
      this.partnerFocus.copy(this.focus);
      this.faceYaw = poi ? Math.atan2(poi.x - g.player.x, poi.z - g.player.z) : g.player.yaw;
    }
    g.audio.duck(true);
    this.letterbox(true);
    this.cut('establish');
    if (chapter) this.dur = 6.5; // slow crane while the title card is up
  }

  /** End the scene: blend the lens back behind the hero (~1 s) instead of snapping to gameplay. */
  end() {
    const g = this.g;
    this.letterbox(false); g.audio.duck(false);
    if (this.partner) { this.partner.yaw = this.partnerYaw0; this.partner = null; }
    if (!this.active || !g.settings.cutscenes) { this.active = false; this.returning = false; g.post.dof = 0; return; }
    this.returning = true; this.retT = 0;
    this.retFrom.copy(g.camera.position); this.retFov = g.camera.fov;
    g.camera.getWorldDirection(_l); this.retLook.copy(g.camera.position).addScaledVector(_l, 6);
    g.camYaw = g.player.yaw; g.camPitch = 0.28; // gameplay continues looking where the hero faces
  }

  /** Called by the UI for every dialogue line so each line gets a fresh camera setup. */
  onLine(i: number, who: string, text = '') {
    if (!this.active || this.returning) return;
    this.idx = i;
    const hero = /nova|you|player|ryan/i.test(who);
    const speakSecs = clamp(1.2 + text.length * 0.045, 1.6, 5.5);
    if (hero) this.g.player.speakT = speakSecs;
    else if (this.partner) this.partner.speakT = speakSecs;
    this.g.audio.speak(who, speakSecs);
    if (i === 0) { if (this.kind !== 'establish') this.cut('establish'); else this.t = Math.min(this.t, this.dur * 0.5); return; } // keep the crane moving into line 1
    const seq: ShotKind[] = hero
      ? ['close', 'two', 'push', 'profile', 'close', 'low']
      : this.partner ? ['reverse', 'over', 'two', 'reverse', 'profile'] : ['over', 'low', 'two', 'profile', 'push'];
    let kind = seq[(i - 1) % seq.length];
    if (kind === this.lastKind) kind = seq[i % seq.length]; // never repeat the same setup back-to-back
    this.cut(kind);
  }

  onResult() {
    if (!this.g.settings.cutscenes) return;
    this.active = true; this.returning = false; this.partner = null;
    this.focus.set(this.g.player.x, this.g.player.y + 1.4, this.g.player.z);
    this.faceYaw = this.g.player.yaw;
    this.g.audio.duck(true); this.letterbox(true);
    this.cut('orbit'); this.dur = 30;
  }

  // ---------------------------------------------------------------- letterbox
  private bars: HTMLElement[] | null = null;
  private letterbox(on: boolean) {
    if (typeof document === 'undefined') return;
    if (!this.bars) {
      if (!document.getElementById('cine-bars-css')) {
        const st = document.createElement('style'); st.id = 'cine-bars-css';
        st.textContent = `.cine-bar{position:absolute;left:0;right:0;height:0;background:#000;z-index:24;pointer-events:none;transition:height .8s cubic-bezier(.22,.8,.3,1)}
        .cine-bar.on{height:9vh}.cine-bar.top{top:0}.cine-bar.bot{bottom:0}`;
        document.head.appendChild(st);
      }
      this.bars = ['top', 'bot'].map((s) => {
        const el = document.createElement('div'); el.className = `cine-bar ${s}`;
        (document.getElementById('app') ?? document.body).appendChild(el); return el;
      });
    }
    for (const b of this.bars) b.classList.toggle('on', on);
  }

  private cut(kind: ShotKind) {
    this.kind = kind; this.lastKind = kind; this.t = 0; this.snap = true; // hard film cut, then operated movement
    const f = this.focus, pf = this.partnerFocus, y = this.faceYaw;
    const fx = Math.sin(y), fz = Math.cos(y); // hero forward (toward partner / poi)
    const rx = Math.cos(y), rz = -Math.sin(y);
    const side = (Math.floor(this.seed + this.idx) % 2 === 0) ? 1 : -1;
    const midX = this.partner ? (f.x + pf.x) / 2 : f.x, midZ = this.partner ? (f.z + pf.z) / 2 : f.z;
    switch (kind) {
      case 'establish': this.dur = 5; this.fov0 = 52; this.fov1 = 40; // crane down + push in over the street
        this.from.set(midX - fx * 16 + rx * 10 * side, f.y + 10.5, midZ - fz * 16 + rz * 10 * side);
        this.to.set(midX - fx * 9.5 + rx * 5.5 * side, f.y + 3.6, midZ - fz * 9.5 + rz * 5.5 * side);
        this.lookFrom.set(midX, f.y - 0.4, midZ); this.lookTo.set(midX, f.y - 0.1, midZ); break;
      case 'two': this.dur = 4.5; this.fov0 = 42; this.fov1 = 38; // both speakers in frame, slow lateral drift
        this.from.set(midX + rx * 4.6 * side - fx * 1.2, f.y + 0.35, midZ + rz * 4.6 * side - fz * 1.2);
        this.to.set(midX + rx * 4.1 * side + fx * 0.6, f.y + 0.2, midZ + rz * 4.1 * side + fz * 0.6);
        this.lookFrom.set(midX, f.y - 0.15, midZ); this.lookTo.copy(this.lookFrom); break;
      case 'close': this.dur = 4; this.fov0 = 34; this.fov1 = 28;
        this.from.set(f.x + fx * 2.7 + rx * 0.7 * side, f.y + 0.05, f.z + fz * 2.7 + rz * 0.7 * side);
        this.to.set(f.x + fx * 2.15 + rx * 0.9 * side, f.y + 0.1, f.z + fz * 2.15 + rz * 0.9 * side);
        this.lookFrom.set(f.x, f.y - 0.22, f.z); this.lookTo.set(f.x - rx * 0.1 * side, f.y - 0.17, f.z); break; // aimed low so the hero sits above the subtitles
      case 'reverse': this.dur = 4; this.fov0 = 34; this.fov1 = 28; { // close on the other speaker, hero's shoulder edge in frame
        const px = this.partner ? pf.x : f.x + fx * 3, pz = this.partner ? pf.z : f.z + fz * 3;
        this.from.set(px - fx * 2.6 + rx * 0.65 * side, f.y + 0.05, pz - fz * 2.6 + rz * 0.65 * side);
        this.to.set(px - fx * 2.1 + rx * 0.85 * side, f.y + 0.1, pz - fz * 2.1 + rz * 0.85 * side);
        this.lookFrom.set(px, f.y - 0.2, pz); this.lookTo.set(px + rx * 0.08 * side, f.y - 0.16, pz); } break;
      case 'over': this.dur = 4.5; this.fov0 = 40; this.fov1 = 36; {
        // true over-the-shoulder toward whatever the story points at, hero always in the foreground
        const px = this.partner ? pf.x : this.poi ? this.poi.x : f.x + fx * 20;
        const pz = this.partner ? pf.z : this.poi ? this.poi.z : f.z + fz * 20;
        const l = Math.hypot(px - f.x, pz - f.z) || 1;
        const ux = (px - f.x) / l, uz = (pz - f.z) / l, vx = uz, vz = -ux;
        this.from.set(f.x - ux * 1.9 + vx * 0.8 * side, f.y + 0.25, f.z - uz * 1.9 + vz * 0.8 * side);
        this.to.set(f.x - ux * 2.5 + vx * 1.1 * side, f.y + 0.3, f.z - uz * 2.5 + vz * 1.1 * side);
        this.lookFrom.set(f.x + ux * 4, f.y - 0.1, f.z + uz * 4); this.lookTo.copy(this.lookFrom); } break;
      case 'profile': this.dur = 4.5; this.fov0 = 38; this.fov1 = 34; // side-on tracking past the hero
        this.from.set(f.x + rx * 3.4 * side - fx * 1.4, f.y + 0.15, f.z + rz * 3.4 * side - fz * 1.4);
        this.to.set(f.x + rx * 3.2 * side + fx * 1.2, f.y + 0.05, f.z + rz * 3.2 * side + fz * 1.2);
        this.lookFrom.set(f.x, f.y - 0.18, f.z); this.lookTo.copy(this.lookFrom); break;
      case 'low': this.dur = 4.5; this.fov0 = 46; this.fov1 = 40;
        this.from.set(f.x + fx * 3.2 + rx * 2.0 * side, 0.55, f.z + fz * 3.2 + rz * 2.0 * side);
        this.to.set(f.x + fx * 3.6 + rx * 1.4 * side, 0.75, f.z + fz * 3.6 + rz * 1.4 * side);
        this.lookFrom.set(f.x, f.y + 0.2, f.z); this.lookTo.set(f.x, f.y + 0.35, f.z); break;
      case 'push': this.dur = 5.5; this.fov0 = 36; this.fov1 = 27; // slow push-in for the important line
        this.from.set(f.x + fx * 4.4 + rx * 0.4 * side, f.y + 0.3, f.z + fz * 4.4 + rz * 0.4 * side);
        this.to.set(f.x + fx * 1.9 + rx * 0.55 * side, f.y + 0.02, f.z + fz * 1.9 + rz * 0.55 * side);
        this.lookFrom.set(f.x, f.y - 0.1, f.z); this.lookTo.set(f.x, f.y - 0.18, f.z); break;
      case 'orbit': this.dur = 30; this.fov0 = 38; this.fov1 = 34; this.orbitCenter = this.pickOrbitCenter(); break;
    }
    // wall right behind the lens: mirror the whole shot to the open side (decided once per cut, never pops mid-shot)
    if (kind === 'over' || kind === 'low' || kind === 'profile' || kind === 'two') {
      const tight = (v: THREE.Vector3) => { _c.copy(v); this.constrain(_c); return Math.hypot(_c.x - f.x, _c.z - f.z) < 1.6; };
      if (tight(this.from) || tight(this.to)) {
        for (const v of [this.from, this.to]) { v.x = 2 * f.x - v.x; v.z = 2 * f.z - v.z; }
        this.lookFrom.set(f.x, f.y - 0.1, f.z); this.lookTo.copy(this.lookFrom);
      }
    }
    this.dof = kind === 'close' || kind === 'reverse' || kind === 'push' ? 1 : kind === 'establish' ? 0.45 : 0.8;
  }

  /** Free distance (m) along one lens azimuth around the hero: walls and parked vehicles shorten it. */
  private orbitClear(az: number, R: number): number {
    const g = this.g, f = this.focus, dx = Math.sin(az), dz = Math.cos(az), dy = 0.4 / R;
    let clear = R;
    const hit = g.city.rayHit(f.x, f.y, f.z, dx, dy, dz, R); if (hit < R) clear = Math.min(clear, Math.max(1.2, hit - 0.45));
    const vb = g.camVehicleBlock(f.x, f.y, f.z, dx, dy, dz, R, null); if (vb) clear = Math.min(clear, Math.max(1.2, vb.t - 0.4));
    return clear;
  }
  /** The result-panel orbit is a slow swing (+-60 deg) around the best-open side of the hero. */
  private pickOrbitCenter(): number {
    const R = 5.2; let best = this.seed, bestScore = -1e9;
    for (let k = 0; k < 24; k++) {
      const az = k * (Math.PI / 12); let worst = R;
      for (const off of [-1.05, -0.52, 0, 0.52, 1.05]) worst = Math.min(worst, this.orbitClear(az + off, R));
      const d = Math.abs(((az - this.seed) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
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
      const vb = g.camVehicleBlock(f.x, f.y, f.z, _b.x / dist, (p.y - f.y) / dist, _b.z / dist, dist, null);
      if (vb) { const s2 = Math.max(1.2, vb.t - 0.4) / dist; p.x = f.x + _b.x * s2; p.z = f.z + _b.z * s2; }
    }
    const c = g.city.collideCircle(p.x, p.z, 0.5, true); p.x = c.x; p.z = c.z;
    g.pushOutOfVehicles(p, 0.35); // a low shot must never put the lens inside a parked truck
  }

  /** Returns true when it positioned the camera. */
  update(dt: number): boolean {
    if (!this.active) return false;
    const g = this.g, cam = g.camera;
    this.clock += dt;
    if (this.returning) {
      this.retT += dt; const k = clamp(this.retT / 0.95, 0, 1); const e = k * k * (3 - 2 * k);
      const p = g.player, dist = 5, pitch = 0.28;
      _a.set(p.x - Math.sin(g.camYaw) * Math.cos(pitch) * dist, p.y + 1.55 + Math.sin(pitch) * dist, p.z - Math.cos(g.camYaw) * Math.cos(pitch) * dist);
      this.constrain(_a);
      cam.position.lerpVectors(this.retFrom, _a, e);
      _look.set(p.x + Math.sin(g.camYaw) * 4, p.y + 1.45, p.z + Math.cos(g.camYaw) * 4);
      _l.lerpVectors(this.retLook, _look, e);
      cam.lookAt(_l);
      cam.fov = this.retFov + (65 - this.retFov) * e; cam.updateProjectionMatrix();
      g.post.dof = this.dof * (1 - e);
      if (k >= 1) { this.active = false; this.returning = false; g.post.dof = 0; }
      return true;
    }
    // staging: hero and partner turn to face each other (or the story point) and hold the eyeline
    const p = g.player;
    p.yaw = wrapAngle(p.yaw + angleDiff(p.yaw, this.faceYaw) * Math.min(1, dt * 2.6));
    if (this.partner && !this.partner.dead) {
      const want = Math.atan2(p.x - this.partner.x, p.z - this.partner.z);
      this.partner.yaw = wrapAngle(this.partner.yaw + angleDiff(this.partner.yaw, want) * Math.min(1, dt * 2.2));
      this.partnerFocus.set(this.partner.x, this.partner.y + 1.45, this.partner.z);
    }
    this.focus.set(p.x, p.y + 1.45, p.z);
    this.t += dt; const k = clamp(this.t / this.dur, 0, 1); const e = k * k * (3 - 2 * k);
    if (this.kind === 'orbit') {
      const a = this.orbitCenter + 1.05 * Math.sin(this.t * 0.2); const f = this.focus;
      _a.set(f.x + Math.sin(a) * 5.2, f.y + 0.4 + Math.sin(this.t * 0.3) * 0.2, f.z + Math.cos(a) * 5.2); _look.set(f.x, f.y - 0.1, f.z);
    } else {
      _a.lerpVectors(this.from, this.to, e); _look.lerpVectors(this.lookFrom, this.lookTo, e);
      // handheld breathing + a short settle after each cut, so shots feel operated, not locked off
      const settle = Math.exp(-this.t * 5) * 0.05, sway = this.kind === 'establish' ? 0.012 : 0.02;
      _a.x += Math.sin(this.clock * 0.9) * sway + settle; _a.y += Math.sin(this.clock * 1.27 + 1.3) * sway * 0.7 - settle * 0.6;
      _a.z += Math.cos(this.clock * 0.74 + 0.6) * sway;
    }
    this.constrain(_a);
    // subject guard: whatever the shot looks at, the hero stays inside the frame
    _f.subVectors(this.focus, _a); _l.subVectors(_look, _a);
    const lf = _f.length() || 1, ll = _l.length() || 1; _f.multiplyScalar(1 / lf); _l.multiplyScalar(1 / ll);
    const ang = Math.acos(clamp(_f.dot(_l), -1, 1)), maxAng = THREE.MathUtils.degToRad(this.fov0 * 0.5) * 0.85;
    this.lastAngle = ang;
    if (ang > maxAng) { const tt = maxAng / ang; _l.copy(_f).lerp(_l, tt).normalize(); _look.copy(_a).addScaledVector(_l, ll); }
    if (this.snap) { cam.position.copy(_a); this.snap = false; } // cut, don't swoop through buildings
    else { // light damping only smooths constrain() jitter between frames
      cam.position.x = damp(cam.position.x, _a.x, 18, dt);
      cam.position.y = damp(cam.position.y, _a.y, 18, dt);
      cam.position.z = damp(cam.position.z, _a.z, 18, dt);
    }
    cam.lookAt(_look);
    cam.fov = damp(cam.fov, this.fov0 + (this.fov1 - this.fov0) * e, 6, dt); cam.updateProjectionMatrix();
    g.post.dof = damp(g.post.dof, this.dof, 4, dt);
    return true;
  }
}

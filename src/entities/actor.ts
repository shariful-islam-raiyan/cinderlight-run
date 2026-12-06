import * as THREE from 'three';
import { buildGun, buildHuman, HumanModel, HumanOpts, visRand } from './models';
import type { City } from '../world/city';
import type { Vehicle } from './vehicle';
import { angleDiff, clamp, damp, wrapAngle } from '../util';
import type { CarModel } from './models';

export type ActorKind = 'player' | 'ped' | 'enemy' | 'cop' | 'npc';
export type ActorTeam = 'player' | 'civ' | 'police' | 'enemy' | 'ally';
let AID = 1;

export class Actor {
  id = AID++;
  model: HumanModel;
  x = 0; y = 0; z = 0; vy = 0; yaw = 0;
  hp: number; maxHp: number;
  dead = false; deadT = 0; remove = false;
  speed = 0; phase = 0; recoil = 0; deathTilt = 0;
  weapon: string | null = null; fireCd = 0;
  state = 'idle'; stateT = 0; tx = 0; tz = 0; aggro = false;
  // pedestrian lane data
  axis = 0; line = 0; dir = 1; side = 1; fleeT = 0; lookTarget: { x: number; z: number } | null = null;
  vehicle: Vehicle | null = null;
  tag: any = null; mission = false; look: string;
  // animation state
  seat: THREE.Object3D | null = null; sitK = 0; entryK = 1; t = Math.random() * 10; flinch = 0; aimPitch = 0; steerVis = 0; far = false; private dieT = 0; private skipF = 0; private headYaw = 0;
  strafe = 1; bustT = 0; strideScale = 0.94 + Math.random() * 0.12; postureLean = (Math.random() - 0.5) * 0.06; animSpeed = 0; hipYaw = 0; prevX = NaN; prevZ = NaN; prevYaw = NaN; turnRate = 0; airK = 0; footL = 0; footR = 0; hipsLowest = 0; aimK = 0; lowK = 0; stance: [boolean, boolean] = [true, true];
  /** car interaction: seat offset (in seat space), forced sit blend, lean-in, driver head bias, throttle for pedal foot, hand IK targets */
  seatOff = new THREE.Vector3(); useSeatOff = false; sitForce: number | null = null; leanIn = 0; headBias = 0; pedal = 0; handTargets: { L: THREE.Vector3; R: THREE.Vector3 } | null = null; carAnim: any = null; walkSpeed = 1.6; hurtT = 0; losT = 0; blocked = false;
  /** face / hand animation state (blink, talk, hit cues, finger grips) */
  speakT = 0; private blinkIn = 1.5 + visRand() * 3; private blinkP = 1; private lidV = 0.3; private jawV = 0; private browV = 0; private faceT = visRand() * 20;
  private fc: { L: number[]; R: number[] } = { L: [0.22, 0.28, 0.34, 0.42, 0.18], R: [0.22, 0.28, 0.34, 0.42, 0.18] };
  private static readonly FMAX = [1.38, 1.7, 1.15]; private static readonly FSPREAD = [0.1, 0.03, -0.05, -0.15];
  /** the outfit options this actor was built from (read by the screenshot / test tools) */
  readonly outfit: HumanOpts;
  constructor(public kind: ActorKind, public team: ActorTeam, look: HumanOpts, hp = 60, lookName = '') {
    this.model = buildHuman(look); this.outfit = look; this.hp = this.maxHp = hp; this.look = lookName;
  }
  setWeapon(kind: string | null) {
    if (this.weapon === kind) return;
    if (this.model.gun) { this.model.gunHolder.remove(this.model.gun); this.model.gun = null; }
    this.weapon = kind;
    if (kind) { const g = buildGun(kind); this.model.gunHolder.add(g); this.model.gun = g; }
  }
  /** Move horizontally with building collision; returns true if blocked. Axis-separated so a runner slides along walls/props instead of sticking. */
  moveBy(dx: number, dz: number, city: City, r = 0.45) {
    let blocked = false;
    this.x += dx; let res = city.collideCircle(this.x, this.z, r);
    if (res.hit) { this.x = res.x; this.z = res.z; blocked = true; }
    this.z += dz; res = city.collideCircle(this.x, this.z, r);
    if (res.hit) { this.x = res.x; this.z = res.z; blocked = true; }
    return blocked;
  }
  damage(n: number) {
    if (this.dead) return false;
    this.hp -= n; this.flinch = 1;
    if (this.hp <= 0) { this.hp = 0; this.dead = true; this.deadT = 0; return true; }
    return false;
  }
  /** Sit in a car (driver pose). The body is parented to the car so it moves with suspension and tilt. */
  sit(car: CarModel) { this.seat = car.seat; car.seat.add(this.model.group); this.entryK = 0; this.model.group.rotation.set(0, 0, 0); this.model.group.visible = true; }
  /** Leave the seat: return to the scene at world position (x,z) facing yaw; the pose blends back to standing. */
  unsit(scene: THREE.Object3D, x: number, z: number, yaw: number) { this.seat = null; scene.add(this.model.group); this.x = x; this.z = z; this.y = 0; this.yaw = yaw; this.model.group.rotation.set(0, yaw, 0); }
  /** distance LOD: 0 <24 m full, 1 <55 m reduced (shadow-casting), 2 <120 m coarse (no shadow, half-rate animation), 3 hidden */
  setLodByDist(d: number) {
    const l = d < 24 ? 0 : d < 55 ? 1 : d < 120 ? 2 : 3; this.far = l >= 2; this.model.setLod(l);
  }
  setFar(f: boolean) { if (f === this.far) return; this.far = f; this.model.mesh.castShadow = !f; }

  // ---------------------------------------------------------------- animation
  // Leg geometry from the rig: thigh 0.42 m, shin 0.49 m, hip bone 0.03 m above the thigh joint.
  private static readonly L1 = 0.42; private static readonly L2 = 0.5;
  private static drop(th: number, kn: number) { return 0.03 + Actor.L1 * Math.cos(th) + Actor.L2 * Math.cos(th + kn); }
  private static tmpV = new THREE.Vector3(); private static tmpD = new THREE.Vector3(); private static tmpE = new THREE.Vector3(); private static tmpP = new THREE.Vector3();
  private static supV = new THREE.Vector3(); private static gP = new THREE.Vector3(); private static gV = new THREE.Vector3(); private static gQ = new THREE.Quaternion(); private static gQ2 = new THREE.Quaternion(); private static gX = new THREE.Vector3(1, 0, 0); private static tmpX = new THREE.Vector3(); private static tmpY = new THREE.Vector3(); private static tmpZ = new THREE.Vector3(); private static tmpM = new THREE.Matrix4(); private static tmpQ = new THREE.Quaternion();
  /** Analytic two-bone arm IK: reach a world-space target with the hand, elbow bending down/out. Returns false when the arm cannot move toward it. */
  private armIK(sh: THREE.Bone, el: THREE.Bone, worldTarget: THREE.Vector3, side: number, w: number) {
    const { tmpV: S, tmpD: d, tmpE: E, tmpP: pole, tmpX: xa, tmpY: ya, tmpZ: za } = Actor;
    const parent = sh.parent!; parent.updateWorldMatrix(true, false);
    const T = parent.worldToLocal(Actor.tmpV.copy(worldTarget)).clone();
    S.copy(sh.position); d.copy(T).sub(S);
    const L1 = 0.291, L2 = 0.272; let D = d.length(); if (D < 1e-4) return false;
    const Dc = clamp(D, Math.abs(L1 - L2) + 0.02, L1 + L2 - 0.004);
    const dh = d.clone().multiplyScalar(1 / D);
    const cosA = clamp((L1 * L1 + Dc * Dc - L2 * L2) / (2 * L1 * Dc), -1, 1); const alpha = Math.acos(cosA);
    pole.set(side * 0.35, -1, -0.15); pole.addScaledVector(dh, -pole.dot(dh)); if (pole.lengthSq() < 1e-6) pole.set(0, -1, 0); pole.normalize();
    const u = dh.clone().multiplyScalar(Math.cos(alpha)).addScaledVector(pole, Math.sin(alpha)).normalize();
    E.copy(S).addScaledVector(u, L1); const tgt = S.clone().addScaledVector(dh, Dc);
    const f = tgt.clone().sub(E).normalize();
    ya.copy(u).multiplyScalar(-1); za.copy(f).addScaledVector(u, -f.dot(u)); if (za.lengthSq() < 1e-6) za.set(0, 0, 1); za.normalize(); xa.crossVectors(ya, za).normalize();
    Actor.tmpM.makeBasis(xa, ya, za); Actor.tmpQ.setFromRotationMatrix(Actor.tmpM);
    const flex = Math.acos(clamp(u.dot(f), -1, 1));
    sh.quaternion.slerp(Actor.tmpQ, w); el.rotation.x = el.rotation.x + (-flex - el.rotation.x) * w;
    return D <= L1 + L2;
  }

  /** 3D two-bone leg IK in the hips frame (so pelvis twist / roll never drags a planted foot):
   *  target vector D from the hip joint to the ankle -> [thigh flexion (+ = back), thigh abduction, knee flexion]. Matches the Euler XYZ rig (thigh x then z, knee x). */
  private legIK3(dx: number, dy: number, dz: number): [number, number, number] {
    const L1 = Actor.L1, L2 = Actor.L2; let d = Math.hypot(dx, dy, dz); const dm = L1 + L2 - 0.002;
    if (d > dm) { const s = dm / d; dx *= s; dy *= s; dz *= s; d = dm; }
    if (d < 0.25) { const s = 0.25 / Math.max(d, 1e-6); dx *= s; dy *= s; dz *= s; d = 0.25; }
    const kn = Math.acos(clamp((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1));
    const Rr = L1 + L2 * Math.cos(kn);
    const c = Math.asin(clamp(dx / Rr, -1, 1));
    const th0 = Math.atan2(L2 * Math.sin(kn), Math.cos(c) * Rr);
    return [Math.atan2(-dz, -dy) - th0, c, kn];
  }
  private static fQa = new THREE.Quaternion(); private static fQb = new THREE.Quaternion(); private static fQc = new THREE.Quaternion(); private static fE = new THREE.Euler(); private static fY = new THREE.Vector3(0, 1, 0); private static fX = new THREE.Vector3(1, 0, 0); private static fV = new THREE.Vector3(); private static fQh = new THREE.Quaternion();
  /** Ankle orientation in WORLD space: sole pitch from the gait (+ = toe down), yaw along the travel direction, no roll; blended to the seated pose by k. */
  private footWorld(kn: THREE.Bone, an: THREE.Bone, pf: number, add: number, k: number) {
    const { fQa, fQb, fQc, fE, fY, fX } = Actor; const g = this.model.group;
    kn.updateWorldMatrix(true, false); kn.getWorldQuaternion(fQa); g.getWorldQuaternion(fQb);
    fQc.setFromAxisAngle(fY, this.hipYaw); fQb.multiply(fQc); fQc.setFromAxisAngle(fX, pf); fQb.multiply(fQc);
    fQa.invert().multiply(fQb);
    if (k > 0.001) { const th = kn.parent as THREE.Bone; fE.set(-(th.rotation.x + kn.rotation.x) + pf * (1 - k) + add, 0, 0); fQc.setFromEuler(fE); fQa.slerp(fQc, k); }
    an.quaternion.copy(fQa);
  }

  /** sagittal 2-bone leg IK: foot at (fx forward, fy below the hip joint) -> thigh angle (positive = back) and knee flex */
  private legIK(fx: number, fy: number): [number, number] {
    const L1 = Actor.L1, L2 = Actor.L2; let d = Math.hypot(fx, fy); const dm = L1 + L2 - 0.002;
    if (d > dm) { const k = dm / d; fx *= k; fy *= k; d = dm; } if (d < 0.25) d = 0.25;
    const phi = Math.atan2(fx, fy);
    const al = Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
    const kn = Math.PI - Math.acos(clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1));
    return [-(phi + al), kn];
  }

  /** eyelids (blink / hit squint / death), brows, jaw (talk), and the 28 finger bones (relaxed / loose fist when running / pistol grip / support hand / steering-wheel grip) */
  private faceFingers(dt: number, runK: number, aK: number, lK: number, k: number) {
    const R = this.model.rig; if (!R.lids || this.model.lod > 0) return;
    this.faceT += dt; const dead = this.hp <= 0;
    // blink: random 2.5-6 s interval, 0.17 s long (a quick double blink now and then); closed while dead, squint when hit
    this.blinkIn -= dt; if (this.blinkIn <= 0 && this.blinkP >= 1) { this.blinkP = 0; this.blinkIn = 2.5 + visRand() * 3.5; if (visRand() < 0.18) this.blinkIn = 0.35; }
    if (this.blinkP < 1) this.blinkP = Math.min(1, this.blinkP + dt / 0.17);
    const bl = Math.sin(Math.PI * this.blinkP);
    const hit = clamp(this.flinch * 1.3, 0, 1) + clamp(this.hurtT, 0, 1) * 0.4;
    const lidT = dead ? 2.5 : Math.max(0.62 + bl * 1.9, 0.62 + hit * 1.2, this.speakT > 0 ? 0.5 : 0);
    this.lidV = damp(this.lidV, lidT, bl > 0.01 || dead ? 40 : 18, dt); R.lids.rotation.x = this.lidV;
    // talking: syllable-like jaw motion; brows lift on stress and knit when hurt
    this.speakT = Math.max(0, this.speakT - dt);
    const syl = this.speakT > 0 ? 0.03 + 0.1 * Math.abs(Math.sin(this.faceT * 11.3 + Math.sin(this.faceT * 3.1) * 2)) * (0.6 + 0.4 * Math.abs(Math.sin(this.faceT * 4.7))) : 0;
    const jawT = dead ? 0.22 : syl + hit * 0.3; this.jawV = damp(this.jawV, jawT, 24, dt); R.jaw.rotation.x = this.jawV;
    const browT = (this.speakT > 0 ? Math.max(0, Math.sin(this.faceT * 2.3)) * 0.0045 : 0) - hit * 0.006 - (this.aggro ? 0.0025 : 0);
    this.browV = damp(this.browV, browT, 12, dt); if (R.brows.userData.by === undefined) R.brows.userData.by = R.brows.position.y; R.brows.position.y = R.brows.userData.by + this.browV;
    // finger targets (curl 0..1 for index, middle, ring, pinky, thumb)
    const tgt = this.fc; const rel = [0.22, 0.28, 0.34, 0.42, 0.18], fist = [0.52, 0.56, 0.6, 0.66, 0.34];
    const L: number[] = rel.map((v, i) => v + (fist[i] - v) * runK), Rr: number[] = L.slice();
    const gunR = [clamp(0.3 + this.recoil * 0.3, 0, 1), 0.84, 0.88, 0.9, 0.5], gunL = [0.78, 0.82, 0.86, 0.9, 0.34], wheel = [0.72, 0.76, 0.8, 0.84, 0.46];
    const wR = Math.max(aK, lK) * (1 - k), wL = aK * (1 - k), wW = this.handTargets ? smooth((k - 0.35) / 0.65) : 0;
    for (let i = 0; i < 5; i++) { Rr[i] += (gunR[i] - Rr[i]) * wR; L[i] += (gunL[i] - L[i]) * wL; Rr[i] += (wheel[i] - Rr[i]) * wW; L[i] += (wheel[i] - L[i]) * wW; }
    for (let i = 0; i < 5; i++) { tgt.L[i] = damp(tgt.L[i], L[i], 16, dt); tgt.R[i] = damp(tgt.R[i], Rr[i], 16, dt); }
    const FM = Actor.FMAX, FS = Actor.FSPREAD;
    for (const H of ['L', 'R'] as const) {
      const sg = H === 'R' ? 1 : -1, bones = R.fingers[H], c = tgt[H];
      for (let f = 0; f < 4; f++) { const b = bones[f]; for (let j = 0; j < 3; j++) { b[j].rotation.z = sg * c[f] * FM[j]; b[j].rotation.x = j === 0 ? -FS[f] * (1 - c[f]) : 0; } }
      const th = bones[4]; th[0].rotation.set(c[4] * 0.55, 0, sg * c[4] * 0.55); th[1].rotation.z = sg * c[4] * 0.85;
    }
  }

  animate(dt: number, moveSpeed: number, aiming = false) {
    const g = this.model.group; const R = this.model.rig; const sc = g.scale.y || 1;
    this.t += dt;
    if (this.far && !this.dead && !this.seat) { this.skipF ^= 1; g.position.set(this.x, this.y, this.z); g.rotation.y = this.yaw; if (this.skipF) return; }
    if (this.seat) {
      if (!this.useSeatOff) this.seatOff.set(0, 0, 0);
      g.position.set(this.seatOff.x, -0.9 * sc + 0.04 + this.seatOff.y, this.seatOff.z); g.rotation.set(0, 0, 0);
    } else {
      g.position.set(this.x, this.y, this.z); g.rotation.y = this.yaw;
    }
    const seated = !!this.seat;
    if (this.sitForce !== null) this.sitK = this.sitForce; else this.sitK = damp(this.sitK, seated ? 1 : 0, seated ? 14 : 9, dt);
    if (this.dead) {
      this.dieT += dt; this.deathTilt = damp(this.deathTilt, 1, 6, dt); const tl = this.deathTilt; const buckle = Math.min(1, this.dieT * 4) * (1 - tl * 0.6);
      g.rotation.x = -Math.PI / 2 * tl; g.position.y = this.y + 0.12 * tl;
      R.thL.rotation.set(-0.2 * buckle - 0.3 * tl, 0, 0.12 * tl); R.thR.rotation.set(0.1 * buckle, 0, -0.18 * tl); R.knL.rotation.x = 1.2 * buckle; R.knR.rotation.x = 0.7 * buckle;
      R.shL.rotation.set(-0.3 * tl, 0, 1.0 * tl); R.shR.rotation.set(-0.5 * tl, 0, -0.9 * tl); R.elL.rotation.x = -0.3 * tl; R.elR.rotation.x = -0.2 * tl;
      R.anL.rotation.set(0, 0, 0); R.anR.rotation.set(0, 0, 0);
      R.spine.rotation.set(0.2 * buckle * (1 - tl), 0, 0); R.head.rotation.set(0.15 * tl, 0, 0.2 * tl); R.hips.position.y = 0.95 - 0.28 * buckle * (1 - tl); R.hips.rotation.set(0, 0, 0);
      return;
    }
    this.dieT = 0;
    // ---- measured ground velocity (so legs never run against a wall and strafe/backpedal animate correctly)
    let vx = 0, vz = 0, vmeas = 0;
    if (!seated && dt > 1e-5) {
      if (!Number.isNaN(this.prevX)) { vx = (this.x - this.prevX) / dt; vz = (this.z - this.prevZ) / dt; vmeas = Math.hypot(vx, vz); if (vmeas > 16) { vx = vz = vmeas = 0; } }
      const yd = Number.isNaN(this.prevYaw) ? 0 : angleDiff(this.prevYaw, this.yaw); this.turnRate = damp(this.turnRate, yd / dt, 10, dt);
    }
    this.prevX = this.x; this.prevZ = this.z; this.prevYaw = this.yaw;
    const wantV = seated ? 0 : (dt > 1e-5 ? vmeas : moveSpeed);
    this.animSpeed = damp(this.animSpeed, wantV, wantV > this.animSpeed ? 14 : 9, dt);
    const v = this.animSpeed;
    // travel direction relative to facing: legs follow travel, torso keeps facing (strafe / backpedal)
    let rel = 0, dirSign = 1;
    if (vmeas > 0.4) { rel = angleDiff(this.yaw, Math.atan2(vx, vz)); if (Math.abs(rel) > Math.PI / 2) { rel = wrapAngle(rel - Math.PI * Math.sign(rel)); dirSign = -1; } }
    this.hipYaw = damp(this.hipYaw, rel, 12, dt);
    const gate = smooth(v / 0.45);
    // ---- gait generator: planted feet move back at exactly ground speed (linear stance), swing is a Hermite arc, hips ride on 2-bone leg IK
    const strideLen = (0.85 + 0.33 * v) * this.strideScale;                       // metres per full cycle (two steps)
    const betaMin = !!this.weapon && !!this.model.gun ? 0.5 : 0.22; // gun-up movement is a grounded walk (always a foot down); only unarmed jog/sprint have a flight phase
    const beta = clamp(0.64 - 0.4 * clamp((v - 1.2) / 6.2, 0, 1), betaMin, 0.64);       // stance duty factor (walk 0.64 -> sprint 0.24)
    const S = beta * strideLen;                                                   // foot travel (hip-relative) during stance
    const runK = clamp((v - 3.2) / 3.4, 0, 1), walkK = gate;
    if (v > 0.03) this.phase += dirSign * v * dt * Math.PI * 2 / strideLen;
    const ph = this.phase, sn = Math.sin(ph), cs = Math.cos(ph);
    const armed = !!this.weapon && !!this.model.gun; const aimPose = armed && (aiming || this.kind === 'enemy' || this.kind === 'cop'); // the player lowers the gun when not aiming (low-ready)
    this.recoil = damp(this.recoil, 0, 12, dt); this.flinch = damp(this.flinch, 0, 7, dt);
    this.airK = damp(this.airK, this.y > 0.06 && !seated ? 1 : 0, 14, dt); const air = this.airK;
    const u0 = ((ph / (Math.PI * 2)) % 1 + 1) % 1;
    const mvS = -S * (1 - beta) / beta;                                           // hip-frame foot velocity at lift-off / touchdown (per swing unit)
    const liftAmp = (0.045 + 0.05 * walkK + 0.1 * runK) * gate;
    const leg = (u: number) => {
      if (u < beta) { const s1 = u / beta; return { fx: S / 2 - S * s1, lift: 0, st: true, s: s1 }; }
      const s1 = (u - beta) / (1 - beta), s2 = s1 * s1, s3 = s2 * s1;
      const fx = (2 * s3 - 3 * s2 + 1) * (-S / 2) + (s3 - 2 * s2 + s1) * mvS + (-2 * s3 + 3 * s2) * (S / 2) + (s3 - s2) * mvS;
      return { fx, lift: liftAmp * Math.sin(Math.PI * s1), st: false, s: s1 };
    };
    const lg = [leg(u0), leg((u0 + 0.5) % 1)];
    const Lmax = 0.91, comp = 0.1 * runK + 0.02 * walkK;
    const Hidle = 0.895;
    let Hg = 9;
    for (const l of lg) if (l.st) { const Lw = Lmax * (1 - comp * Math.sin(Math.PI * l.s)); Hg = Math.min(Hg, Math.sqrt(Math.max(0.05, Lw * Lw - l.fx * l.fx))); }
    if (Hg === 9) { // flight (running): ballistic arc between toe-off and touchdown
      const Hend = Math.sqrt(Lmax * Lmax - (S / 2) * (S / 2)); const u = u0 < 0.5 ? u0 : u0 - 0.5; const w = clamp((u - beta) / Math.max(0.01, 0.5 - beta), 0, 1);
      Hg = Hend + 0.05 * runK * Math.sin(Math.PI * w) + 0.01;
    }
    const Hh = Hidle + (Hg - Hidle) * gate; // blend to the idle stance at rest
    // foot pitch in WORLD space (+ = toe down): heel-strike toe-up, flat through mid-stance, heel-off at push-off, toe-down at lift-off.
    // The ankle is lifted so the lowest corner of the shoe (toe at push-off, heel at touchdown) just touches the ground instead of sinking into it.
    const sm01 = (x: number) => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };
    const bMax = 0.34 + 0.3 * runK, aTD = 0.2;
    const footPitch = (l: { st: boolean; s: number }) => (l.st ? -aTD * (1 - sm01(l.s / 0.14)) + bMax * sm01((l.s - 0.72) / 0.28) : bMax + (-aTD - bMax) * sm01(l.s)) * gate;
    const rise = (pf: number) => pf > 0 ? 0.1675 * Math.sin(pf) : 0.0775 * Math.sin(-pf);
    const pfs = [footPitch(lg[0]), footPitch(lg[1])];
    const swing = 1 - air;
    // toe / heel pivot: the contact point (toe tip at push-off, heel at touchdown) stays put in the world while the foot pitches about it, so the ankle shifts by the arc difference
    const pivX = (pf: number) => pf > 0 ? 0.1675 * (1 - Math.cos(pf)) : 0.0775 * (Math.cos(pf) - 1);
    this.stance[0] = lg[0].st; this.stance[1] = lg[1].st;
    const hipY = Hh + 0.03 + Math.sin(this.t * 1.7) * 0.003 * (1 - walkK);
    this.hipsLowest = hipY;
    // pelvis roll/twist and chest counter-rotation (left foot forward at u=0 => left hip forward)
    const hipsRoll = -cs * 0.03 * walkK, hipsTwist = -cs * (0.08 + 0.1 * runK) * walkK;
    const arm = (0.28 + 0.5 * runK) * walkK * clamp(strideLen / 2.2, 0.5, 1.3);
    const P = {
      shLx: cs * arm - 0.04, shRx: -cs * arm - 0.04, shLy: 0, shRy: 0, shLz: 0.07 + 0.05 * walkK, shRz: -0.07 - 0.05 * walkK,
      elLx: -(0.2 + 0.25 * walkK + 0.7 * runK) - 0.2 * walkK * Math.max(0, -cs), elRx: -(0.2 + 0.25 * walkK + 0.7 * runK) - 0.2 * walkK * Math.max(0, cs),
      spx: runK * 0.28 + walkK * 0.05 + this.postureLean, spy: 0, chy: -hipsTwist * 1.3, hdx: -runK * 0.16 - walkK * 0.02, hipY,
      chx: Math.sin(this.t * 1.7) * 0.015 * (1 - walkK), spz: -this.turnRate * 0.035 * walkK,
    };
    // ---- weapon stance: smooth blend between walking arms, low-ready and the two-handed aim pose (no snapping)
    this.aimK = damp(this.aimK, armed && aimPose ? 1 : 0, 13, dt); this.lowK = damp(this.lowK, armed && !aimPose ? 1 : 0, 9, dt);
    const aK = this.aimK, lK = this.lowK;
    if (lK > 0.001) { // low ready: gun held down in front, off-hand swings
      P.shRx += (-0.75 + sn * 0.1 * walkK - P.shRx) * lK; P.elRx += (-0.7 - P.elRx) * lK; P.shRy += (0.06 - P.shRy) * lK;
    }
    if (aK > 0.001) {
      const ap = clamp(this.aimPitch, -0.7, 0.9); const rc = this.recoil;
      const T = { shRx: -Math.PI / 2 - ap - rc * 0.16, shRy: 0.1, shRz: -0.03, elRx: -0.1 - rc * 0.1, shLx: -1.3 - ap - rc * 0.1, shLy: -0.58, shLz: 0.02, elLx: -0.6, spy: -0.22, spx: P.spx - rc * 0.05, hdx: -ap * 0.5 - 0.02 };
      for (const key of Object.keys(T) as (keyof typeof T)[]) (P as any)[key] += (T[key] - (P as any)[key]) * aK;
    }
    let gunH = aK * (Math.PI / 2);                                  // FK start; the world-space blocks below refine it
    // hit reaction: torso snaps back, arms jerk
    P.spx -= this.flinch * 0.4; P.hdx += this.flinch * 0.25; P.shLx += this.flinch * 0.5; P.shRx += this.flinch * 0.4;
    // ---- head tracking
    let want = this.headBias; if (this.lookTarget) want = clamp(angleDiff(this.yaw, Math.atan2(this.lookTarget.x - this.x, this.lookTarget.z - this.z)), -1.1, 1.1);
    this.headYaw = damp(this.headYaw, want, 6, dt);
    // ---- sitting pose (driver): thighs forward, shins down, hands on the wheel (IK below)
    const k = this.sitK; const L = (a: number, b: number) => a + (b - a) * k;
    if (k > 0.001) { gunH = L(gunH, 0); }
    const st = this.steerVis;
    R.hips.position.y = L(P.hipY, 0.95);
    R.hips.rotation.set(0, L(this.hipYaw + hipsTwist, 0), L(hipsRoll, 0));
    R.hips.updateMatrix();
    { // legs: 3D IK from the (twisting, rolling) hips to world-planted ankles
      const { fV, fQh, fY } = Actor; fQh.setFromEuler(R.hips.rotation).invert();
      const solve = (l: { fx: number; lift: number }, pf: number, sx: number, th: THREE.Bone) => {
        fV.set(sx * 0.137, l.lift * gate + rise(pf), l.fx * gate + pivX(pf)).applyAxisAngle(fY, this.hipYaw).sub(R.hips.position).applyQuaternion(fQh);
        return this.legIK3(fV.x - th.position.x, fV.y - th.position.y, fV.z - th.position.z);
      };
      const [aL, cL, kL] = solve(lg[0], pfs[0], 1, R.thL), [aR, cR, kR] = solve(lg[1], pfs[1], -1, R.thR);
      R.thL.rotation.set(L(aL * swing + air * -0.5, -1.5), 0, L(cL * swing, 0.04)); R.thR.rotation.set(L(aR * swing + air * 0.25, -1.5 + this.pedal * 0.12), 0, L(cR * swing, -0.04));
      R.knL.rotation.x = L(kL * swing + air * 1.1, 1.5); R.knR.rotation.x = L(kR * swing + air * 0.5, 1.5 - this.pedal * 0.15);
    }
    // ankles: cancel the shin's swing so the foot follows the gait foot-pitch (flat on the ground), toe pressing the pedal when driving
    { const pfL = pfs[0] * swing + air * 0.35, pfR = pfs[1] * swing + air * 0.35;
      this.footWorld(R.knL, R.anL, pfL, 0, k); this.footWorld(R.knR, R.anR, pfR, k * Math.max(0, this.pedal) * 0.3, k); }
    R.shL.rotation.order = 'YXZ'; R.shR.rotation.order = 'YXZ';
    R.shL.rotation.set(L(P.shLx, -1.12), L(P.shLy, -0.1 + st * 0.35), L(P.shLz, 0.12)); R.shR.rotation.set(L(P.shRx, -1.12), L(P.shRy, 0.1 + st * 0.35), L(P.shRz, -0.12));
    R.elL.rotation.x = L(P.elLx, -0.6); R.elR.rotation.x = L(P.elRx, -0.6);
    R.spine.rotation.set(L(P.spx, -0.1) + this.leanIn * 0.5, L(P.spy - (this.hipYaw + hipsTwist) * 0.9, 0), L(P.spz, -st * 0.12));
    R.chest.rotation.set(P.chx * (1 - k), P.chy * (1 - k), 0);
    R.neck.rotation.y = this.headYaw * 0.35; R.head.rotation.set(L(P.hdx, 0) + this.leanIn * -0.25, this.headYaw * 0.65, 0);
    if (this.model.gun) { this.model.gunHolder.rotation.x = gunH; this.model.gunHolder.position.z = 0.04 - this.recoil * 0.1; }
    // ---- two-handed aim: the gun sits on the aim line in front of the chest, BOTH hands reach it with arm IK
    //      (right hand on the grip, left hand on the support point); the gun's world orientation = facing * aim pitch
    if (this.model.gun && lK > 0.02 && k < 0.5) { // low ready: the muzzle points forward and ~30 deg down, whatever the arm swing does
      const { gQ, gQ2, gX } = Actor; g.updateMatrixWorld(true);
      g.getWorldQuaternion(gQ); gQ2.setFromAxisAngle(gX, 0.55); gQ.multiply(gQ2);
      R.handR.getWorldQuaternion(gQ2); gQ2.invert().multiply(gQ); this.model.gunHolder.quaternion.slerp(gQ2, lK * (1 - k * 2));
    }
    if (this.model.gun && aK > 0.02 && k < 0.5) {
      const wA = smooth(aK) * (1 - k * 2); const { gP, gV, gQ, gQ2, gX } = Actor;
      g.updateMatrixWorld(true);
      const ap = clamp(this.aimPitch, -0.7, 0.9);
      g.getWorldQuaternion(gQ); gQ2.setFromAxisAngle(gX, -ap); gQ.multiply(gQ2);
      R.shL.getWorldPosition(gP); R.shR.getWorldPosition(gV); gP.add(gV).multiplyScalar(0.5);
      gV.set(0, -0.03 * sc, ((this.model.gun.userData.hold ?? 0.5) - this.recoil * 0.07) * sc).applyQuaternion(gQ); gP.add(gV);
      this.armIK(R.shR, R.elR, gP, -1, wA);
      g.updateMatrixWorld(true);
      R.handR.getWorldQuaternion(gQ2); gQ2.invert().multiply(gQ);
      const gh = this.model.gunHolder; gh.quaternion.slerp(gQ2, wA); gh.position.set(0, -0.02 * (1 - wA), 0.04 * (1 - wA));
      const sup = this.model.gun.getObjectByName('support');
      if (sup) { gV.copy(sup.position).multiplyScalar(sc).applyQuaternion(gQ).add(gP); this.armIK(R.shL, R.elL, gV, 1, wA); }
    }
    // ---- hand IK on the wheel (driver) - blended in with the sit pose
    if (this.handTargets && k > 0.35) {
      g.updateMatrixWorld(true);
      const w = smooth((k - 0.35) / 0.65);
      this.armIK(R.shL, R.elL, this.handTargets.L, 1, w); this.armIK(R.shR, R.elR, this.handTargets.R, -1, w);
    }
    this.faceFingers(dt, runK, aK, lK, k);
  }
}
function smooth(x: number) { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); }

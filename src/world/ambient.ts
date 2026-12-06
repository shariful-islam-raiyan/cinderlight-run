import * as THREE from 'three';
import { BLOCK, HALF, NBLOCKS, ROAD_W, lineCoord } from '../config';
import { box as pbox, boatGeo, cyl as pcyl, merge as pmerge, paint } from './propgeo';
import type { City } from './city';

/** Original ambient dressing: parked cars, market stalls, bus stops, beach-goers, moving boats, far traffic, birds and aircraft. */
const wheelGeo = (x: number, z: number, y = 0.33) => { const g = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 10); g.rotateZ(Math.PI / 2); g.translate(x, y, z); return paint(g, 0x0c0c0e); };
const personGeo = () => pmerge([pcyl(0.12, 0.12, 0.8, 6, -0.1, 0, 0, 0x2a3446), pcyl(0.12, 0.12, 0.8, 6, 0.1, 0, 0, 0x2a3446), pbox(0.42, 0.6, 0.24, 0, 0.8, 0, 0xffffff), pcyl(0.13, 0.13, 0.22, 8, 0, 1.4, 0, 0xc99a7a)]);

export class AmbientLife {
  private far!: THREE.InstancedMesh; private farCars: { axis: number; line: number; pos: number; dir: number; sp: number; off: number }[] = []; private farMat!: THREE.MeshBasicMaterial;
  private boats: { mesh: THREE.Mesh; sp: number; z: number }[] = [];
  private birds!: THREE.InstancedMesh; private birdData: { r: number; a: number; h: number; sp: number; ph: number; cx: number; cz: number }[] = [];
  private planes: { g: THREE.Group; light: THREE.Mesh; sp: number; z: number; y: number; ph: number }[] = [];
  report: string[] = [];
  private glowMats: { m: THREE.MeshBasicMaterial; base: THREE.Color }[] = [];

  constructor(private city: City, private g: THREE.Group, rng: () => number) {
    this.parkedCars(rng); this.stalls(rng); this.busStops(rng); this.beachPeople(rng); this.movingBoats(rng); this.farTraffic(rng); this.birdsAndPlanes(rng);
  }

  private parkedCars(rng: () => number) {
    const body = pmerge([pbox(1.8, 0.62, 4.3, 0, 0.28, 0, 0xffffff), pbox(1.56, 0.5, 2.2, 0, 0.88, -0.2, 0x1d2732), pbox(1.5, 0.07, 1.9, 0, 1.36, -0.2, 0xffffff), pbox(1.82, 0.14, 0.2, 0, 0.5, 2.1, 0xf0e8d0), pbox(1.82, 0.14, 0.2, 0, 0.5, -2.1, 0xd02020), wheelGeo(-0.9, 1.4), wheelGeo(0.9, 1.4), wheelGeo(-0.9, -1.4), wheelGeo(0.9, -1.4)]);
    const b = this.city.newBatch(body, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.55, envMapIntensity: 1.2 }), { cast: true, name: 'parked' });
    const blob = this.city.blobB; const col = new THREE.Color(); const pal = [0xc8ccd2, 0x23262c, 0xa51d24, 0x1c4a8a, 0xd9b53a, 0x2a6a4a, 0xeeeeee, 0x6a3a8a, 0x4b4f58, 0xd2691e];
    let n = 0;
    for (let tries = 0; tries < 900 && n < 260; tries++) {
      const axis = rng() < 0.5 ? 0 : 1; const li = 1 + Math.floor(rng() * (NBLOCKS - 1)); const seg = Math.floor(rng() * NBLOCKS); const t = lineCoord(seg) + 18 + rng() * (BLOCK - 36);
      const side = rng() < 0.5 ? 1 : -1; const lat = lineCoord(li) + side * (ROAD_W / 2 - 1.7);
      const x = axis === 0 ? t : lat, z = axis === 0 ? lat : t; const ry = axis === 0 ? Math.PI / 2 : 0;
      if (Math.abs(x) > HALF - 10 || Math.abs(z) > HALF - 10) continue;
      col.setHex(pal[Math.floor(rng() * pal.length)]); b.addAt(x, 0.1, z, 1, 1, 1, ry + (rng() < 0.5 ? 0 : Math.PI), col);
      blob.addAt(x, 0.135, z, axis === 0 ? 5.6 : 2.8, 1, axis === 0 ? 2.8 : 5.6);
      const hw = axis === 0 ? 2.2 : 0.95, hd = axis === 0 ? 0.95 : 2.2;
      this.city.addCollider({ minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd, h: 1.5 }); n++;
    }
    b.build(this.g); this.report.push(`parked cars: ${n}`);
  }

  private stalls(rng: () => number) {
    const stall = pmerge([pbox(2.4, 0.9, 1.0, 0, 0, 0, 0x5a4a3a), pbox(0.08, 2.3, 0.08, -1.15, 0, -0.55, 0x30343c), pbox(0.08, 2.3, 0.08, 1.15, 0, -0.55, 0x30343c), pbox(0.08, 2.0, 0.08, -1.15, 0, 0.5, 0x30343c), pbox(0.08, 2.0, 0.08, 1.15, 0, 0.5, 0x30343c), pbox(2.7, 0.07, 1.5, 0, 2.15, 0, 0xffffff), pbox(0.5, 0.3, 0.4, -0.7, 0.9, 0, 0xc2452d), pbox(0.5, 0.3, 0.4, 0.2, 0.9, 0, 0x6aa84a), pbox(0.5, 0.25, 0.4, 0.8, 0.9, 0, 0xe8a63a), personGeo().translate(0, 0, -0.2)]);
    const b = this.city.newBatch(stall, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), { cast: true, name: 'stall' }); const col = new THREE.Color(); const pal = [0xd9382e, 0x2e7dd9, 0xe8b02e, 0x2ea86a, 0xd9582e, 0x8a3ad9]; let n = 0;
    const edge = BLOCK / 2 - ROAD_W / 2 - 2.2;
    for (let tries = 0; tries < 400 && n < 46; tries++) {
      const i = Math.floor(rng() * NBLOCKS), j = Math.floor(rng() * NBLOCKS); const cx = lineCoord(i) + BLOCK / 2, cz = lineCoord(j) + BLOCK / 2; const side = Math.floor(rng() * 4); const t = (rng() - 0.5) * 40;
      const x = side < 2 ? cx + t : cx + (side === 2 ? edge : -edge), z = side < 2 ? cz + (side === 0 ? edge : -edge) : cz + t; const ry = side < 2 ? (side === 0 ? Math.PI : 0) : (side === 2 ? -Math.PI / 2 : Math.PI / 2);
      col.setHex(pal[Math.floor(rng() * pal.length)]); b.addAt(x, 0.12, z, 1, 1, 1, ry, col); this.city.blobB.addAt(x, 0.135, z, 3.2, 1, 2.2); n++;
    }
    b.build(this.g); this.report.push(`market stalls: ${n}`);
  }

  private busStops(rng: () => number) {
    const shelter = pmerge([pbox(0.1, 2.5, 0.1, -1.6, 0, 0, 0x2f343c), pbox(0.1, 2.5, 0.1, 1.6, 0, 0, 0x2f343c), pbox(3.5, 0.12, 1.5, 0, 2.5, 0.2, 0x3a424e), pbox(3.2, 1.7, 0.05, 0, 0.55, -0.6, 0x8fb8c8), pbox(2.0, 0.08, 0.45, 0, 0.5, -0.3, 0x6b4a2a), pbox(0.08, 3.2, 0.08, 2.2, 0, 0.4, 0x2f343c)]);
    const sb = this.city.newBatch(shelter, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 }), { cast: true, name: 'busstop' });
    const gm = new THREE.MeshBasicMaterial({ color: 0x35f0ff }); this.glowMats.push({ m: gm, base: new THREE.Color(0x35f0ff) });
    const panel = this.city.newBatch(pmerge([pbox(0.9, 0.9, 0.06, 0, 1.1, -0.55, 0x35f0ff), pbox(0.5, 0.5, 0.08, 2.2, 2.6, 0.4, 0x35f0ff)]).translate(0, 0, 0), gm, { name: 'busstop-glow' });
    const edge = BLOCK / 2 - ROAD_W / 2 - 1.8; let n = 0;
    for (let tries = 0; tries < 300 && n < 34; tries++) {
      const i = Math.floor(rng() * NBLOCKS), j = Math.floor(rng() * NBLOCKS); const cx = lineCoord(i) + BLOCK / 2, cz = lineCoord(j) + BLOCK / 2; const side = Math.floor(rng() * 4); const t = (rng() - 0.5) * 24;
      const x = side < 2 ? cx + t : cx + (side === 2 ? edge : -edge), z = side < 2 ? cz + (side === 0 ? edge : -edge) : cz + t; const ry = side < 2 ? (side === 0 ? Math.PI : 0) : (side === 2 ? -Math.PI / 2 : Math.PI / 2);
      sb.addAt(x, 0.12, z, 1, 1, 1, ry); panel.addAt(x, 0.12, z, 1, 1, 1, ry); this.city.blobB.addAt(x, 0.135, z, 3.8, 1, 2); n++;
    }
    sb.build(this.g); panel.build(this.g); this.report.push(`bus stops: ${n}`);
  }

  private beachPeople(rng: () => number) {
    const b = this.city.newBatch(personGeo(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), { cast: true, name: 'beachfolk' }); const col = new THREE.Color();
    const towel = this.city.newBatch(pbox(0.9, 0.03, 1.9, 0, 0, 0, 0xffffff), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), { name: 'towel' });
    for (let k = 0; k < 44; k++) {
      const x = -520 + rng() * 1040, z = HALF + 16 + rng() * 52; col.setHSL(rng(), 0.7, 0.55); const ry = rng() * 6.28;
      if (rng() < 0.6) { towel.addAt(x, 0.1, z, 1, 1, 1, ry, col); } else b.addAt(x, 0.1, z, 1, 1, 1, ry, col);
    }
    b.build(this.g); towel.build(this.g); this.report.push('beach-goers: 44');
  }

  private movingBoats(rng: () => number) {
    const geo = boatGeo(); const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.2 });
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.rotation.y = i % 2 ? Math.PI / 2 : -Math.PI / 2; m.scale.setScalar(0.9 + rng() * 0.8);
      const z = HALF + 190 + i * 55 + rng() * 30; m.position.set(-700 + rng() * 1400, 0.2, z); this.boats.push({ mesh: m, sp: (i % 2 ? 1 : -1) * (4 + rng() * 5), z }); this.g.add(m);
    }
    this.report.push('moving boats: 5');
  }

  private farTraffic(rng: () => number) {
    const geo = pmerge([pbox(1.8, 0.8, 4.2, 0, 0.2, 0, 0xcfd3da), pbox(1.4, 0.5, 2.0, 0, 1.0, -0.2, 0x8892a0), pbox(0.5, 0.25, 0.1, -0.6, 0.6, 2.12, 0xfff2c0), pbox(0.5, 0.25, 0.1, 0.6, 0.6, 2.12, 0xfff2c0), pbox(0.5, 0.25, 0.1, -0.6, 0.6, -2.12, 0xff2a2a), pbox(0.5, 0.25, 0.1, 0.6, 0.6, -2.12, 0xff2a2a)]);
    this.farMat = new THREE.MeshBasicMaterial({ vertexColors: true }); const N = 140; this.far = new THREE.InstancedMesh(geo, this.farMat, N); this.far.frustumCulled = false;
    const col = new THREE.Color(); for (let i = 0; i < N; i++) { this.farCars.push({ axis: rng() < 0.5 ? 0 : 1, line: 1 + Math.floor(rng() * (NBLOCKS - 1)), pos: (rng() - 0.5) * 2 * HALF, dir: rng() < 0.5 ? 1 : -1, sp: 9 + rng() * 9, off: 0 }); col.setHSL(rng(), 0.25, 0.7); this.far.setColorAt(i, col); }
    this.g.add(this.far); this.report.push('distant traffic: 140 instanced cars beyond the live-traffic radius');
  }

  private birdsAndPlanes(rng: () => number) {
    const wing = new THREE.BufferGeometry(); wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.5, -1.0, 0.1, -0.2, 0, 0, -0.2, 0, 0, 0.5, 0, 0, -0.2, 1.0, 0.1, -0.2], 3)); wing.computeVertexNormals();
    this.birds = new THREE.InstancedMesh(wing, new THREE.MeshBasicMaterial({ color: 0x1a1d24, side: THREE.DoubleSide }), 22); this.birds.frustumCulled = false;
    for (let i = 0; i < 22; i++) this.birdData.push({ r: 25 + rng() * 40, a: rng() * 6.28, h: 60 + rng() * 40, sp: 0.25 + rng() * 0.15, ph: rng() * 6, cx: -120 + rng() * 240, cz: HALF - 60 + rng() * 100 });
    this.g.add(this.birds);
    for (let i = 0; i < 2; i++) {
      const g = new THREE.Group(); const mat = new THREE.MeshBasicMaterial({ color: 0xd8dde6, fog: false });
      const fus = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.8, 14, 8), mat); fus.rotation.z = Math.PI / 2; g.add(fus);
      const wg = new THREE.Mesh(new THREE.BoxGeometry(3, 0.25, 18), mat); wg.position.x = 0.5; g.add(wg);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 0.2), mat); tail.position.set(-6, 1.6, 0); g.add(tail);
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.7, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff3030, fog: false })); light.position.set(0, 1.4, 0); g.add(light);
      const y = 380 + i * 90; g.position.set(-1400, y, -300 + i * 400); g.scale.setScalar(1.6); this.g.add(g); this.planes.push({ g, light, sp: 38 + i * 10, z: g.position.z, y, ph: i * 2 });
    }
    this.report.push('birds: 22, aircraft: 2');
  }

  private static _m = new THREE.Matrix4(); private static _q = new THREE.Quaternion(); private static _p = new THREE.Vector3(); private static _s = new THREE.Vector3(); private static _e = new THREE.Euler();

  update(t: number, dt: number, night: number, cam: THREE.Vector3) {
    const { _m, _q, _p, _s, _e } = AmbientLife;
    for (const gm of this.glowMats) gm.m.color.copy(gm.base).multiplyScalar(0.35 + 1.1 * night);
    // distant traffic: slides along grid roads; hidden inside the live-traffic radius
    this.farMat.color.setScalar(1 - 0.78 * night);
    for (let i = 0; i < this.farCars.length; i++) {
      const c = this.farCars[i]; c.pos += c.dir * c.sp * dt; if (c.pos > HALF - 5) { c.pos = HALF - 5; c.dir = -1; } else if (c.pos < -HALF + 5) { c.pos = -HALF + 5; c.dir = 1; }
      const L = lineCoord(c.line) + c.dir * (c.axis === 0 ? 3.6 : -3.6) * (c.axis === 0 ? 1 : 1);
      const x = c.axis === 0 ? c.pos : L, z = c.axis === 0 ? L : c.pos; const d = Math.hypot(x - cam.x, z - cam.z);
      _q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, c.axis === 0 ? (c.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (c.dir > 0 ? 0 : Math.PI));
      _p.set(x, 0.1, z); _s.setScalar(d < 190 || d > 640 ? 0.0001 : 1); this.far.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    this.far.instanceMatrix.needsUpdate = true;
    for (const b of this.boats) { b.mesh.position.x += b.sp * dt; if (b.mesh.position.x > 760) b.mesh.position.x = -760; else if (b.mesh.position.x < -760) b.mesh.position.x = 760; b.mesh.position.y = 0.2 + Math.sin(t * 0.9 + b.z) * 0.1; b.mesh.rotation.y = b.sp > 0 ? Math.PI / 2 : -Math.PI / 2; b.mesh.rotation.z = Math.sin(t * 0.7 + b.z) * 0.03; }
    const dayK = 1 - night;
    for (let i = 0; i < this.birdData.length; i++) {
      const b = this.birdData[i]; const a = b.a + t * b.sp; _p.set(b.cx + Math.cos(a) * b.r, b.h + Math.sin(t * 0.7 + b.ph) * 3, b.cz + Math.sin(a) * b.r);
      _e.set(0, -a, Math.sin(t * 9 + b.ph) * 0.35); _q.setFromEuler(_e); const sc = dayK > 0.15 ? 1.4 : 0.0001; _s.set(sc, sc * (0.6 + 0.6 * Math.sin(t * 10 + b.ph)), sc); this.birds.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    this.birds.instanceMatrix.needsUpdate = true;
    for (const p of this.planes) { p.g.position.x += p.sp * dt; if (p.g.position.x > 1500) p.g.position.x = -1500; p.light.visible = Math.sin(t * 3 + p.ph) > 0.2; }
  }
}

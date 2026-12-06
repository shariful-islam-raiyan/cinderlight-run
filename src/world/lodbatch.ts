import * as THREE from 'three';

/**
 * Per-instance distance LOD for street props / facade modules.
 *
 * Every prop kind keeps ALL of its placements (matrix + optional tint) in a coarse spatial grid. Each frame the instances that are
 *   - closer than `far` metres,
 *   - inside the camera frustum (plus a near-field margin so shadows of just-off-screen casters stay),
 * are copied into ONE InstancedMesh per primitive per LOD level: LOD0 (full detail) up to `near` metres, LOD1 (cheap variant) up to `far` metres,
 * nothing beyond. Shadows are only cast by LOD0 (= the shadow distance limit). Draw calls stay at (primitives x 2) per prop kind
 * no matter how large the city is, triangle cost follows what is actually near the camera.
 */
export interface LodPart { geo: THREE.BufferGeometry; mat: THREE.Material }

const CELL = 40;
const _sph = new THREE.Sphere();
const _fr = new THREE.Frustum();
const _pv = new THREE.Matrix4();
let frustumReady = false;
/** call once per frame with the active camera before any `cull()` */
export function setLodView(camera: THREE.Camera) {
  _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _fr.setFromProjectionMatrix(_pv); frustumReady = true;
}

export class LodProp {
  count = 0;
  private mats: number[] = [];
  private cols: number[] = [];
  private hasCol = false;
  private px: number[] = []; private py: number[] = []; private pz: number[] = []; private ps: number[] = [];
  private cells = new Map<number, number[]>();
  private nearMeshes: THREE.InstancedMesh[] = []; private farMeshes: THREE.InstancedMesh[] = [];
  private radius0 = 1; private radius1 = 1;
  /** visible instance counts of the last refresh (diagnostics / tests) */
  nearCount = 0; farCount = 0;
  private tmpQ = new THREE.Quaternion(); private tmpS = new THREE.Vector3(); private tmpP = new THREE.Vector3(); private tmpM = new THREE.Matrix4(); private yAxis = new THREE.Vector3(0, 1, 0);
  private nearIdx: number[] = []; private farIdx: number[] = [];

  /**
   * @param near distance (m at propDist 200, i.e. Medium) up to which LOD0 is drawn
   * @param far  distance beyond which the prop is not drawn at all
   */
  constructor(public name: string, public lod0: LodPart[], public lod1: LodPart[] | null, public near: number, public far: number, public cast = true) {}

  /** InstanceBatch-compatible: empty until `build()` ran */
  get meshes() { return this.nearMeshes; }

  addAt(x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0, color: THREE.Color | null = null) {
    this.tmpM.compose(this.tmpP.set(x, y, z), this.tmpQ.setFromAxisAngle(this.yAxis, ry), this.tmpS.set(sx, sy, sz));
    const i = this.count++;
    for (let k = 0; k < 16; k++) this.mats.push(this.tmpM.elements[k]);
    if (color) { this.hasCol = true; this.cols.push(color.r, color.g, color.b); } else this.cols.push(1, 1, 1);
    this.px.push(x); this.py.push(y); this.pz.push(z); this.ps.push(Math.max(Math.abs(sx), Math.abs(sy), Math.abs(sz)));
    const key = Math.floor((x + 1500) / CELL) * 1000 + Math.floor((z + 1500) / CELL);
    let l = this.cells.get(key); if (!l) { l = []; this.cells.set(key, l); } l.push(i);
  }

  build(parent: THREE.Object3D) {
    const mk = (parts: LodPart[], cast: boolean, tag: string) => parts.map((p) => {
      const im = new THREE.InstancedMesh(p.geo, p.mat, Math.max(1, this.count));
      im.count = 0; im.frustumCulled = false; im.castShadow = cast; im.receiveShadow = true; im.name = `prop-${this.name}${tag}`;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (this.hasCol) { im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, this.count) * 3), 3); im.instanceColor.setUsage(THREE.DynamicDrawUsage); }
      parent.add(im); return im;
    });
    for (const p of this.lod0) { p.geo.computeBoundingSphere(); this.radius0 = Math.max(this.radius0, p.geo.boundingSphere!.radius); }
    this.nearMeshes = mk(this.lod0, this.cast, '');
    if (this.lod1) { for (const p of this.lod1) { p.geo.computeBoundingSphere(); this.radius1 = Math.max(this.radius1, p.geo.boundingSphere!.radius); } this.farMeshes = mk(this.lod1, false, '-lod1'); }
  }

  /** `dist` is the quality preset's propDist (200 = Medium): every prop's near/far scale with it */
  cull(cam: THREE.Vector3, dist: number) {
    if (!this.nearMeshes.length) return;
    const k = dist / 200, near = this.near * k, far = this.far * k;
    const near2 = near * near, far2 = far * far, hasLod1 = this.farMeshes.length > 0;
    const ni = this.nearIdx, fi = this.farIdx; ni.length = 0; fi.length = 0;
    const reach = far + CELL * 0.75 + 4;
    for (const [key, list] of this.cells) {
      const cx = (Math.floor(key / 1000) + 0.5) * CELL - 1500, cz = (key % 1000 + 0.5) * CELL - 1500;
      const ddx = cx - cam.x, ddz = cz - cam.z; if (ddx * ddx + ddz * ddz > reach * reach) continue;
      for (let q = 0; q < list.length; q++) {
        const i = list[q]; const dx = this.px[i] - cam.x, dz = this.pz[i] - cam.z; const d2 = dx * dx + dz * dz;
        if (d2 > far2) continue;
        if (frustumReady && d2 > 900) { // inside 30 m always kept (shadow casters behind the camera)
          _sph.center.set(this.px[i], this.py[i] + 1, this.pz[i]); _sph.radius = this.radius0 * this.ps[i] + 3; if (!_fr.intersectsSphere(_sph)) continue;
        }
        if (d2 < near2 || !hasLod1) ni.push(i); else fi.push(i);
      }
    }
    this.nearCount = ni.length; this.farCount = fi.length;
    this.fill(this.nearMeshes, ni); this.fill(this.farMeshes, fi);
  }

  private fill(meshes: THREE.InstancedMesh[], idx: number[]) {
    const n = idx.length;
    for (const im of meshes) {
      const arr = im.instanceMatrix.array as Float32Array; const col = im.instanceColor?.array as Float32Array | undefined;
      for (let j = 0; j < n; j++) {
        const o = idx[j] * 16, t = j * 16; for (let k = 0; k < 16; k++) arr[t + k] = this.mats[o + k];
        if (col) { const c = idx[j] * 3; col[j * 3] = this.cols[c]; col[j * 3 + 1] = this.cols[c + 1]; col[j * 3 + 2] = this.cols[c + 2]; }
      }
      im.count = n; im.visible = n > 0;
      im.instanceMatrix.clearUpdateRanges(); if (n) im.instanceMatrix.addUpdateRange(0, n * 16); im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) { im.instanceColor.clearUpdateRanges(); if (n) im.instanceColor.addUpdateRange(0, n * 3); im.instanceColor.needsUpdate = true; }
    }
  }

  setCastShadow(on: boolean) { for (const m of this.nearMeshes) m.castShadow = on && this.cast; }
  setAllVisible(v: boolean) { for (const m of this.nearMeshes) m.visible = v && m.count > 0; for (const m of this.farMeshes) m.visible = v && m.count > 0; }
}

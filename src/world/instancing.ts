import * as THREE from 'three';
import { HALF } from '../config';

const CHUNK = 320; // metres per spatial chunk (4 x 4 city blocks)
/** flat road / ground decals are a few triangles each: one coarse chunk (fewer draw calls) beats fine frustum culling */
const COARSE = new Set(['zebra', 'dash', 'kerbX', 'kerbZ', 'stopline', 'sidewalk', 'lawn', 'sign', 'blob']);
const COARSE_CHUNK = 720;
const _p = new THREE.Vector3();

/**
 * Collects instances, then emits one InstancedMesh per spatial chunk so three.js frustum culling works
 * and detail layers can be hidden by distance (cheap LOD).
 */
export class InstanceBatch {
  private lists = new Map<number, { m: THREE.Matrix4[]; c: (THREE.Color | null)[]; st: number[] }>();
  hasStyle = false;
  meshes: { mesh: THREE.InstancedMesh; cx: number; cz: number; r: number }[] = [];
  count = 0;
  private chunk: number;
  constructor(public geo: THREE.BufferGeometry, public mat: THREE.Material | THREE.Material[], public opts: { cast?: boolean; receive?: boolean; name?: string; cullable?: boolean } = {}) { this.chunk = opts.name && COARSE.has(opts.name) ? COARSE_CHUNK : CHUNK; }

  add(m: THREE.Matrix4, color?: THREE.Color | null, style?: number) {
    _p.setFromMatrixPosition(m);
    const key = Math.floor((_p.x + HALF + 400) / this.chunk) * 100 + Math.floor((_p.z + HALF + 400) / this.chunk);
    let l = this.lists.get(key); if (!l) { l = { m: [], c: [], st: [] }; this.lists.set(key, l); }
    l.m.push(m.clone()); l.c.push(color ? color.clone() : null); l.st.push(style ?? 0); if (style !== undefined) this.hasStyle = true; this.count++;
  }
  addAt(x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0, color?: THREE.Color | null) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, ry), new THREE.Vector3(sx, sy, sz));
    this.add(m, color);
  }

  build(parent: THREE.Object3D): THREE.InstancedMesh[] {
    const out: THREE.InstancedMesh[] = [];
    this.geo.computeBoundingSphere();
    const gr = this.geo.boundingSphere!.radius;
    for (const [, l] of this.lists) {
      let geo = this.geo;
      if (this.hasStyle) { geo = this.geo.clone(); geo.setAttribute('aStyle', new THREE.InstancedBufferAttribute(new Float32Array(l.st), 1)); }
      const im = new THREE.InstancedMesh(geo, this.mat as THREE.Material, l.m.length);
      let sx = 0, sz = 0, any = false;
      l.m.forEach((m, i) => { im.setMatrixAt(i, m); const c = l.c[i]; if (c) { im.setColorAt(i, c); any = true; } _p.setFromMatrixPosition(m); sx += _p.x; sz += _p.z; });
      void any;
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.computeBoundingBox();
      im.castShadow = !!this.opts.cast; im.receiveShadow = this.opts.receive ?? true; if (this.opts.name) im.name = this.opts.name;
      parent.add(im); out.push(im);
      const bs = im.boundingSphere!;
      this.meshes.push({ mesh: im, cx: bs.center.x, cz: bs.center.z, r: bs.radius + gr });
    }
    this.lists.clear();
    return out;
  }

  /** Hide chunks farther than `dist` (plus chunk radius) from the camera. */
  cull(cam: THREE.Vector3, dist: number) {
    for (const c of this.meshes) { const dx = c.cx - cam.x, dz = c.cz - cam.z; c.mesh.visible = Math.hypot(dx, dz) - c.r < dist; }
  }
  setCastShadow(on: boolean) { for (const c of this.meshes) c.mesh.castShadow = on && !!this.opts.cast; }
  setAllVisible(v: boolean) { for (const c of this.meshes) c.mesh.visible = v; }
}

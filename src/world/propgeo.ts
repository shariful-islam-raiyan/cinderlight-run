import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Helpers for small vertex-coloured prop geometry (all original, procedural). */
export function paint(g: THREE.BufferGeometry, hex: number, jitter = 0) {
  const c = new THREE.Color(hex); const n = g.attributes.position.count; const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const j = 1 + (Math.random() - 0.5) * jitter; a[i * 3] = c.r * j; a[i * 3 + 1] = c.g * j; a[i * 3 + 2] = c.b * j; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
export const merge = (l: THREE.BufferGeometry[]) => { const n = l.map((g) => { const x = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'color'].includes(k)) x.deleteAttribute(k); if (!x.attributes.normal) x.computeVertexNormals(); return x; }); return mergeGeometries(n, false)!; };
export const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, jitter = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y + h / 2, z); return paint(g, hex, jitter); };
export const cyl = (r0: number, r1: number, h: number, seg: number, x: number, y: number, z: number, hex: number, jitter = 0) => { const g = new THREE.CylinderGeometry(r1, r0, h, seg); g.translate(x, y + h / 2, z); return paint(g, hex, jitter); };

export function palmGeo() {
  const parts: THREE.BufferGeometry[] = [];
  // curved trunk from 5 tapered segments
  let x = 0, y = 0, z = 0; const lean = 0.18;
  for (let i = 0; i < 6; i++) {
    const g = new THREE.CylinderGeometry(0.2 - i * 0.02, 0.24 - i * 0.02, 1.3, 7); g.translate(0, 0.65, 0); g.rotateZ(-lean * (0.6 + i * 0.12)); g.translate(x, y, z);
    parts.push(paint(g, i % 2 ? 0x6b5233 : 0x5e4830, 0.15));
    x += Math.sin(lean * (0.6 + i * 0.12)) * 1.3; y += Math.cos(lean * (0.6 + i * 0.12)) * 1.3;
  }
  for (let i = 0; i < 9; i++) { // fronds: bent thin triangles
    const a = (i / 9) * Math.PI * 2; const g = new THREE.BufferGeometry();
    const L = 3.6, W = 0.55; const v = [0, 0, 0, -W, -0.5, L * 0.55, W, -0.5, L * 0.55, 0, -1.9, L];
    g.setAttribute('position', new THREE.Float32BufferAttribute([...v.slice(0, 9), ...v.slice(3, 6), ...v.slice(6, 9), ...v.slice(9, 12)], 3));
    g.setIndex(null); g.computeVertexNormals(); g.rotateY(a); g.translate(x, y + 0.15, z);
    const ng = g.index ? g.toNonIndexed() : g; parts.push(paint(ng, 0x2a8a4a, 0.3));
  }
  const m = merge(parts); m.computeVertexNormals(); return m;
}
export function treeGeo() {
  const parts: THREE.BufferGeometry[] = [cyl(0.34, 0.2, 3.6, 6, 0, 0, 0, 0x4a3524, 0.2)];
  const blobs: [number, number, number, number, number][] = [[0, 4.6, 0, 2.1, 0x1f7a48], [1.1, 3.9, 0.4, 1.4, 0x2a8a4a], [-1.0, 4.1, -0.5, 1.5, 0x196c40], [0.2, 5.7, -0.2, 1.3, 0x2c8f50], [0.9, 5.2, -0.7, 1.0, 0x237a44], [-0.8, 5.4, 0.6, 0.95, 0x2e9455], [0.1, 3.6, 0.9, 1.05, 0x1c6e3e]];
  for (const [bx, by, bz, r, c] of blobs) { const g = new THREE.IcosahedronGeometry(r, 1); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + (Math.sin(p.getX(i) * 7 + p.getY(i) * 5) * 0.08); p.setXYZ(i, p.getX(i) * k, p.getY(i) * 0.85 * k, p.getZ(i) * k); } g.translate(bx, by, bz); parts.push(paint(g, c, 0.25)); }
  for (let i=0;i<5;i++){ const a=i/5*Math.PI*2; const br=cyl(0.09,0.05,2.0,5,0,2.8,0,0x4a3524,0.2); br.translate(0,-2.8,0); br.rotateZ(0.65); br.rotateY(a); br.translate(0,3.4,0); parts.push(br); }
  return merge(parts);
}
export function umbrellaGeo() {
  const parts: THREE.BufferGeometry[] = [cyl(0.04, 0.04, 2.4, 6, 0, 0, 0, 0xdddddd)];
  const cone = new THREE.ConeGeometry(1.4, 0.55, 12, 1, true); cone.translate(0, 2.6, 0);
  const c = new THREE.Color(0xffffff), d = new THREE.Color(0xe83a3a); const n = cone.attributes.position.count; const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const ang = Math.atan2(cone.attributes.position.getZ(i), cone.attributes.position.getX(i)); const k = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 12) % 2 ? c : d; a[i * 3] = k.r; a[i * 3 + 1] = k.g; a[i * 3 + 2] = k.b; }
  cone.setAttribute('color', new THREE.BufferAttribute(a, 3)); parts.push(cone);
  return merge(parts);
}
export function boatGeo() {
  const parts: THREE.BufferGeometry[] = [];
  const hull = new THREE.BoxGeometry(2.6, 1.0, 8); const p = hull.attributes.position;
  for (let i = 0; i < p.count; i++) { if (p.getZ(i) > 0) p.setX(i, p.getX(i) * (1 - (p.getZ(i) / 4) * 0.85)); }
  hull.translate(0, 0.5, 0); parts.push(paint(hull, 0xe8ecf2));
  parts.push(box(2.7, 0.12, 6.6, 0, 1.0, -0.5, 0x2a4a7a)); const cab=new THREE.SphereGeometry(1,14,10); cab.scale(0.95,0.62,1.25); cab.translate(0,1.55,-1.2); parts.push(paint(cab,0xf4f6fa)); parts.push(box(1.7, 0.45, 2.1, 0, 1.55, -1.2, 0x1a2a3a)); parts.push(cyl(0.05, 0.05, 3.2, 6, 0, 2.2, -1.2, 0xcccccc));
  return merge(parts);
}
export function rockGeo() {
  const g = new THREE.IcosahedronGeometry(1, 1); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = 0.75 + Math.abs(Math.sin(i * 12.9898) * 0.5); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.7, p.getZ(i) * k); }
  g.computeVertexNormals(); return paint(g, 0x59595e, 0.35);
}

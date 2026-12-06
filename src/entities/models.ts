import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// All vehicle and character art in this file is original and procedural. Optional licensed GLBs can replace it
// through src/render/assets.ts; this code is the always-available fallback.

const merge = (list: THREE.BufferGeometry[]) => { const n = list.map((g) => (g.index ? g.toNonIndexed() : g)); for (const g of n) { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color', 'skinIndex', 'skinWeight'].includes(k)) g.deleteAttribute(k); } return mergeGeometries(n, false)!; };
function colorize(g: THREE.BufferGeometry, hex: number) {
  const c = new THREE.Color(hex); const n = g.attributes.position.count; const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}

// ====================================================================== CARS
export type CarKind = 'sedan' | 'coupe' | 'sports' | 'van' | 'truck' | 'police' | 'armored';
export interface CarModel {
  group: THREE.Group; tilt: THREE.Group; wheels: THREE.Object3D[]; frontPivots: THREE.Group[];
  bar: { a: THREE.Mesh; b: THREE.Mesh } | null; length: number; width: number;
  steering: THREE.Object3D | null; seat: THREE.Object3D; detail: THREE.Object3D[]; decals: THREE.Mesh[]; brake: THREE.Mesh[]; beam: THREE.Mesh | null;
  setBraking(on: boolean): void; setDamage(frac: number): void; setLOD(far: boolean): void; far: boolean; braking: boolean; hood: THREE.Vector3;
  /** animated doors: index 0 = +X (driver) side, 1 = -X side; setDoor(i, 0..1 open) */ doors: (THREE.Group | null)[]; setDoor(i: number, k: number): void; seatLocal: THREE.Vector3; wheelLocal: THREE.Vector3;
}
/** driver seat z: mid-cab for normal cars, half a metre behind the wheel for long cabs (van / armoured) */
const seatZOf = (s: { cabLen: number; cabZ: number }) => (s.cabLen > 2.6 ? s.cabZ + s.cabLen / 2 - 0.82 - 0.5 : s.cabZ - 0.1);
interface Spec { len: number; wid: number; bodyH: number; cabLen: number; cabH: number; cabZ: number; axle: number; lift: number }
const SPECS: Record<CarKind, Spec> = {
  sedan: { len: 4.5, wid: 1.85, bodyH: 0.7, cabLen: 2.3, cabH: 0.62, cabZ: -0.2, axle: 1.45, lift: 0.3 },
  coupe: { len: 4.3, wid: 1.85, bodyH: 0.62, cabLen: 1.9, cabH: 0.56, cabZ: -0.3, axle: 1.35, lift: 0.28 },
  sports: { len: 4.6, wid: 2.0, bodyH: 0.55, cabLen: 1.8, cabH: 0.5, cabZ: -0.2, axle: 1.45, lift: 0.22 },
  van: { len: 5.0, wid: 2.0, bodyH: 1.0, cabLen: 3.4, cabH: 0.95, cabZ: -0.5, axle: 1.6, lift: 0.4 },
  truck: { len: 7.0, wid: 2.3, bodyH: 0.9, cabLen: 1.8, cabH: 1.0, cabZ: 2.2, axle: 2.5, lift: 0.5 },
  police: { len: 4.6, wid: 1.9, bodyH: 0.72, cabLen: 2.3, cabH: 0.62, cabZ: -0.2, axle: 1.45, lift: 0.3 },
  armored: { len: 6.2, wid: 2.5, bodyH: 1.3, cabLen: 3.2, cabH: 0.9, cabZ: -0.2, axle: 2.2, lift: 0.55 },
};
export const CAR_COLORS = [0xc0392b, 0x2e86c1, 0xd4ac0d, 0x7d3c98, 0x1e8449, 0xe67e22, 0xbfc9ca, 0x34495e, 0xe84393, 0x17a589, 0x15171c, 0xe8e8ec];
export const CAR_DIMS: Record<CarKind, { len: number; wid: number }> = Object.fromEntries(
  (Object.keys(SPECS) as CarKind[]).map((k) => [k, { len: SPECS[k].len, wid: SPECS[k].wid }])) as any;

// ---- shared materials ----
const paintCache = new Map<string, THREE.MeshPhysicalMaterial>();
function paintMat(color: number, dirt: number) {
  const key = `${color}-${dirt}`; let m = paintCache.get(key); if (m) return m;
  const c = new THREE.Color(color).multiplyScalar(1 - dirt * 0.14);
  m = new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.62 - dirt * 0.12, roughness: 0.34 + dirt * 0.2, clearcoat: 1 - dirt * 0.35, clearcoatRoughness: 0.06 + dirt * 0.22, envMapIntensity: 1.1 });
  paintCache.set(key, m); return m;
}
const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0e1822, metalness: 0.6, roughness: 0.04, transparent: true, opacity: 0.74, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6 });
const trimMat = new THREE.MeshStandardMaterial({ color: 0x121419, roughness: 0.55, metalness: 0.3 });
const interiorMat = new THREE.MeshStandardMaterial({ color: 0x1b1d24, roughness: 0.9 });
const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd8dde4, metalness: 1, roughness: 0.14 });
const tireMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0e, roughness: 0.92, metalness: 0 });
const rimMat = new THREE.MeshStandardMaterial({ color: 0xb4bcc8, metalness: 0.95, roughness: 0.22 });
const brakeMetal = new THREE.MeshStandardMaterial({ color: 0x59606a, metalness: 0.8, roughness: 0.45 });
export const lightsMat = new THREE.MeshBasicMaterial({ color: 0xfff3d0 }); // headlights (scaled by game: bright at night)
export const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a }); // tail lights
export const brakeMat = new THREE.MeshBasicMaterial({ color: 0xff3a22 }); // brake lights (brighter)
const barMatR = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.1, 0.1).multiplyScalar(2.6) });
const barMatB = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.3, 1).multiplyScalar(2.8) });
const barOff = new THREE.MeshBasicMaterial({ color: 0x151822 });
export const barMats = { r: barMatR, b: barMatB };
const decalMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, opacity: 0.85 });
const beamMat = new THREE.ShaderMaterial({
  uniforms: { uInt: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: 'uniform float uInt; varying vec2 vUv; void main(){ float x = abs(vUv.x-0.5)*2.0; float a = (1.0-vUv.y) * (1.0 - x*x) * uInt * 0.38; if(a<0.004) discard; gl_FragColor = vec4(vec3(1.0,0.92,0.72)*1.2, a); }',
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
});
export const setHeadlightLevel = (night: number, rain: number) => {
  const k = 0.5 + 3.2 * night; lightsMat.color.setRGB(1 * k, 0.95 * k, 0.8 * k);
  tailMat.color.setRGB(1 * (0.5 + 1.5 * night), 0.12 * (0.5 + night), 0.08);
  brakeMat.color.setRGB(2.6, 0.25, 0.15);
  beamMat.uniforms.uInt.value = Math.min(1.2, night * 1.0 + rain * 0.5);
};

// ---- textures: plates and decals ----
const plateCache: THREE.CanvasTexture[] = [];
function plateTexture(i: number, text?: string) {
  const key = text ? -1 : i % 12; if (!text && plateCache[key]) return plateCache[key];
  const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d')!;
  g.fillStyle = '#e9edf2'; g.fillRect(0, 0, 128, 64); g.fillStyle = '#1d3a8a'; g.fillRect(0, 0, 128, 14);
  g.fillStyle = '#fff'; g.font = '700 10px Arial'; g.textAlign = 'center'; g.fillText('NOVA KESTREL', 64, 11);
  g.fillStyle = '#111'; g.font = '800 32px "Courier New", monospace'; g.textBaseline = 'middle';
  const L = 'ABCDEFGHJKLMNPRSTUVWXYZ'; const n = (i * 7919 + 13) >>> 0;
  g.fillText(text ?? `${L[n % 23]}${L[(n >> 3) % 23]}-${(1000 + (n % 8999))}`, 64, 40);
  g.strokeStyle = '#333'; g.lineWidth = 3; g.strokeRect(1.5, 1.5, 125, 61);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; if (!text) plateCache[key] = t; return t;
}
let policeDecal: THREE.CanvasTexture | null = null;
function policeTex() {
  if (policeDecal) return policeDecal;
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d')!;
  g.fillStyle = '#eef2f8'; g.fillRect(0, 0, 256, 64); g.fillStyle = '#1b46b5'; g.fillRect(0, 44, 256, 10);
  g.fillStyle = '#10151f'; g.font = '800 34px "Segoe UI", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('NOVA WATCH', 128, 22);
  policeDecal = new THREE.CanvasTexture(c); policeDecal.colorSpace = THREE.SRGBColorSpace; return policeDecal;
}
const dmgTexCache: THREE.CanvasTexture[] = [];
function damageTex(k: number) {
  if (dmgTexCache[k]) return dmgTexCache[k];
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  const rnd = (a: number) => (Math.sin(k * 91.7 + a * 12.9) * 43758.5453) % 1;
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 58); gr.addColorStop(0, 'rgba(10,10,12,0.9)'); gr.addColorStop(0.6, 'rgba(25,22,22,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(210,210,215,0.7)'; g.lineWidth = 2; for (let i = 0; i < 6; i++) { g.beginPath(); const x = 64 + (rnd(i) - 0.5) * 70, y = 64 + (rnd(i + 9) - 0.5) * 70; g.moveTo(x, y); g.lineTo(x + (rnd(i + 3) - 0.5) * 50, y + (rnd(i + 5) - 0.5) * 50); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; dmgTexCache[k] = t; return t;
}

// ---- geometry helpers ----
/** Extrude a side-profile polygon (u = forward z, v = up y) across the car width, with soft bevels. */
function profile(pts: [number, number][], width: number, bevel = 0.07, curve = 2) {
  const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.02, width - bevel * 2), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: curve, curveSegments: 4 });
  g.translate(0, 0, -(width - bevel * 2) / 2); g.rotateY(-Math.PI / 2); return g;
}
const bx = (w: number, h: number, d: number, x: number, y: number, z: number) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; };
const cy = (r0: number, r1: number, h: number, seg: number, x: number, y: number, z: number, rotZ = false) => { const g = new THREE.CylinderGeometry(r1, r0, h, seg); if (rotZ) g.rotateZ(Math.PI / 2); g.translate(x, y, z); return g; };

/** Rounder bodies: smooth normals across bevels but keep hard 90-degree edges crisp. */
const smooth = (g: THREE.BufferGeometry) => { try { const r = toCreasedNormals(g, 0.95); return r; } catch { return g; } };
interface Parts { paint: THREE.BufferGeometry; glass: THREE.BufferGeometry; trim: THREE.BufferGeometry; chrome: THREE.BufferGeometry; interior: THREE.BufferGeometry; head: THREE.BufferGeometry; tail: THREE.BufferGeometry; accent?: THREE.BufferGeometry }
const partsCache = new Map<CarKind, Parts>();
function carParts(kind: CarKind): Parts {
  const hit = partsCache.get(kind); if (hit) return hit;
  const s = SPECS[kind]; const w = s.wid, L = s.len, hz = L / 2;
  const y0 = s.lift, yb = s.lift + s.bodyH, yr = yb + s.cabH;
  const paint: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], trim: THREE.BufferGeometry[] = [], chrome: THREE.BufferGeometry[] = [], interior: THREE.BufferGeometry[] = [], head: THREE.BufferGeometry[] = [], tail: THREE.BufferGeometry[] = [], accent: THREE.BufferGeometry[] = [];
  const boxy = kind === 'van' || kind === 'armored' || kind === 'truck';
  // lower body shell (hood / trunk slopes)
  const low: [number, number][] = boxy
    ? [[-hz, y0 + 0.1], [-hz, yb], [hz - 0.1, yb], [hz, yb - 0.25], [hz, y0 + 0.12]]
    : [[-hz, y0 + 0.1], [-hz, yb - 0.12], [-hz + 0.35, yb + 0.02], [s.cabZ - s.cabLen / 2, yb + 0.02], [s.cabZ + s.cabLen / 2 + 0.3, yb + 0.02], [hz - 0.45, yb - 0.06], [hz, yb - 0.2], [hz, y0 + 0.14]];
  paint.push(profile(low, w * 0.98, 0.09, 3));
  // greenhouse
  const cz0 = s.cabZ - s.cabLen / 2, cz1 = s.cabZ + s.cabLen / 2;
  let cab: [number, number][];
  if (kind === 'truck') cab = [[cz0, yb], [cz0, yr], [cz1 - 0.35, yr], [cz1, yb + 0.35], [cz1, yb]];
  else if (kind === 'van') cab = [[cz0, yb], [cz0, yr], [cz1 - 0.9, yr], [cz1 - 0.1, yb + 0.35], [cz1, yb]];
  else if (kind === 'armored') cab = [[cz0, yb], [cz0 + 0.15, yr], [cz1 - 0.5, yr], [cz1, yb + 0.25], [cz1, yb]];
  else if (kind === 'sports') cab = [[cz0 - 0.2, yb], [s.cabZ - 0.1, yr], [s.cabZ + 0.4, yr], [cz1 + 0.5, yb]];
  else if (kind === 'coupe') cab = [[cz0 - 0.1, yb], [cz0 + 0.55, yr], [s.cabZ + 0.4, yr], [cz1 + 0.35, yb]];
  else cab = [[cz0 - 0.15, yb], [cz0 + 0.5, yr], [s.cabZ + 0.45, yr], [cz1 + 0.3, yb]];
  const cabW = w * (boxy ? 0.94 : 0.86);
  glass.push(profile(cab, cabW, 0.035, 1));
  // roof slab + pillars (paint) so the cabin reads as glass between solid pillars
  const rz0 = cab[1][0], rz1 = cab[2][0];
  paint.push(profile([[rz0 - 0.05, yr - 0.06], [rz0, yr + 0.035], [rz1, yr + 0.035], [rz1 + 0.05, yr - 0.06]], cabW + 0.05, 0.03, 1));
  for (const sx of [-1, 1]) {
    const px = sx * (cabW / 2 - 0.02);
    const pil = (za: number, ya: number, zb: number, yb2: number, th = 0.09) => { const len = Math.hypot(zb - za, yb2 - ya); const g = new THREE.BoxGeometry(0.06, len, th); const a = Math.atan2(zb - za, yb2 - ya); g.rotateX(-a); g.translate(px, (ya + yb2) / 2, (za + zb) / 2); return g; };
    paint.push(pil(cab[0][0], cab[0][1], cab[1][0], cab[1][1], 0.1), pil(cab[3][0], cab[3][1], cab[2][0], cab[2][1], 0.1), pil(s.cabZ + 0.05, yb, s.cabZ + 0.05, yr, 0.07));
  }
  // bumpers, grille, sills, mirrors, handles, wheel arches
  trim.push(bx(w * 1.0, 0.2, 0.22, 0, y0 + 0.2, hz + 0.02), bx(w * 1.0, 0.2, 0.22, 0, y0 + 0.2, -hz - 0.02), bx(w * 0.96, 0.1, L * 0.55, 0, y0 + 0.06, 0));
  trim.push(bx(w * 0.55, 0.2, 0.06, 0, yb - 0.32, hz + 0.01));
  chrome.push(bx(w * 0.5, 0.025, 0.07, 0, yb - 0.22, hz + 0.045), bx(w * 0.5, 0.025, 0.07, 0, yb - 0.4, hz + 0.045));
  for (const sx of [-1, 1]) {
    trim.push(bx(0.16, 0.1, 0.12, sx * (cabW / 2 + 0.1), yb + 0.14, cz1 - 0.35)); // mirrors
    trim.push(bx(0.025, 0.04, 0.2, sx * (w / 2 + 0.005), yb - 0.05, s.cabZ + 0.55), bx(0.025, 0.04, 0.2, sx * (w / 2 + 0.005), yb - 0.05, s.cabZ - 0.55));
    const ax = [s.axle, -s.axle];
    for (const az of ax) {
      trim.push(cy(0.46, 0.46, 0.06, 14, sx * (w / 2 - 0.02), 0.38, az, true));
      const flare = new THREE.TorusGeometry(0.5, 0.05, 6, 18, Math.PI); flare.rotateY(Math.PI / 2); flare.translate(sx * (w / 2 - 0.015), 0.38, az); paint.push(flare); // fender flare over each wheel
      const arch = new THREE.CylinderGeometry(0.47, 0.47, 0.22, 16, 1, true, 0, Math.PI); arch.rotateZ(Math.PI / 2); arch.rotateX(0); arch.translate(sx * (w / 2 - 0.2), 0.38, az); interior.push(arch);
    }
    head.push(bx(0.42, 0.14, 0.05, sx * w * 0.3, yb - 0.22, hz + 0.06));
    tail.push(bx(0.42, 0.12, 0.05, sx * w * 0.33, yb - 0.2, -hz - 0.07));
  }
  if (kind === 'sports') { accent.push(bx(w * 0.8, 0.05, 0.42, 0, yb + 0.5, -hz + 0.2), bx(0.06, 0.18, 0.12, -w * 0.3, yb + 0.4, -hz + 0.3), bx(0.06, 0.18, 0.12, w * 0.3, yb + 0.4, -hz + 0.3)); }
  if (kind === 'police') accent.push(bx(w * 1.0, 0.3, 2.2, 0, y0 + 0.55, -0.05));
  if (kind === 'armored') { trim.push(bx(w * 0.9, 0.2, 0.4, 0, yb + 0.25, hz - 0.5), bx(0.6, 0.35, 1.4, 0, yr + 0.18, s.cabZ), cy(0.06, 0.06, 1.6, 6, 0, yr + 0.35, s.cabZ + 1.4, false).rotateX(Math.PI / 2)); }
  if (kind === 'truck') { paint.push(bx(w * 1.0, 2.2, 4.3, 0, yb + 1.1, -1.1)); trim.push(bx(w * 1.02, 0.15, 4.4, 0, yb + 0.05, -1.1)); chrome.push(cy(0.07, 0.07, 1.5, 8, w * 0.46, yb + 1.1, s.cabZ + 1.1)); }
  // interior: dash, seats, steering column
  interior.push(bx(w * 0.7, 0.18, 0.4, 0, yb + 0.2, cz1 - 0.55));
  // long cabs (van, armoured): the seats sit half a metre behind the wheel instead of mid-cab so the driver can actually reach it
  const seatZ = seatZOf(s);
  for (const sx of [-1, 1]) interior.push(bx(0.42, 0.36, 0.4, sx * 0.42, yb + 0.05, seatZ), bx(0.42, 0.5, 0.1, sx * 0.42, yb + 0.3, seatZ - 0.24));
  interior.push(bx(0.9, 0.35, 0.5, 0, yb + 0.05, cz0 + 0.35));
  const out: Parts = {
    paint: smooth(merge(paint)), glass: smooth(merge(glass)), trim: merge(trim), chrome: merge(chrome), interior: merge(interior), head: merge(head), tail: merge(tail),
    accent: accent.length ? smooth(merge(accent)) : undefined,
  };
  partsCache.set(kind, out); return out;
}

const tireGeo = (() => { // lathe profile with sidewall bulge
  const pts: THREE.Vector2[] = []; const R = 0.38, r = 0.22, hw = 0.15;
  pts.push(new THREE.Vector2(r, -hw), new THREE.Vector2(R - 0.05, -hw), new THREE.Vector2(R, -hw * 0.6), new THREE.Vector2(R + 0.005, 0), new THREE.Vector2(R, hw * 0.6), new THREE.Vector2(R - 0.05, hw), new THREE.Vector2(r, hw));
  const g = new THREE.LatheGeometry(pts, 18); g.rotateZ(Math.PI / 2); return g;
})();
const rimGeoSet = (() => {
  const parts: THREE.BufferGeometry[] = [cy(0.22, 0.22, 0.04, 16, 0.095, 0, 0, true)];
  for (let i = 0; i < 5; i++) { const g = new THREE.BoxGeometry(0.03, 0.06, 0.34); g.translate(0.11, 0, 0); g.rotateX((i / 5) * Math.PI * 2 + 0.3); parts.push(g); }
  parts.push(cy(0.05, 0.05, 0.05, 8, 0.12, 0, 0, true)); return merge(parts);
})();
const brakeGeo = cy(0.17, 0.17, 0.02, 14, 0.05, 0, 0, true);
const plateGeo = new THREE.PlaneGeometry(0.52, 0.26);
const decalGeo = new THREE.PlaneGeometry(0.7, 0.7);
const beamGeo = (() => { const g = new THREE.PlaneGeometry(4.6, 15); g.rotateX(-Math.PI / 2); g.translate(0, 0.06, 8.5); return g; })();

import { carGLB } from '../render/modelRegistry';
import { isBlenderCar, instantiateBlenderCar, type BlenderInst } from './blenderCar';
const hiddenMat = new THREE.MeshStandardMaterial({ visible: false });
const paintAO = new Map<string, THREE.MeshPhysicalMaterial>();
/** paint with the baked vertex-AO multiplied in (Blender cars) */
function paintMatAO(color: number, dirt: number) { const k = `${color}-${dirt}`; let m = paintAO.get(k); if (m) return m; m = paintMat(color, dirt).clone(); m.vertexColors = true; paintAO.set(k, m); return m; }
let carSerial = 0;
export function buildCar(kind: CarKind, color: number): CarModel {
  const s = SPECS[kind]; const P = carParts(kind); const serial = carSerial++;
  const group = new THREE.Group(); const tilt = new THREE.Group(); group.add(tilt);
  const dirt = serial % 5 === 0 ? 2 : serial % 3 === 0 ? 1 : 0;
  let main = color, second = 0x15181f;
  if (kind === 'police') { main = 0x14161c; second = 0xf2f4f8; }
  if (kind === 'armored') { main = 0x2c3326; second = 0x12150f; }
  const detail: THREE.Object3D[] = [];
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, cast = false, isDetail = false) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; tilt.add(m); if (isDetail) detail.push(m); return m; };
  const scene0 = carGLB(kind); const bl = scene0 && isBlenderCar(scene0) ? scene0 : null; const glb = bl ? undefined : scene0;
  let inst: BlenderInst | null = null; let blNodes: { lod0: THREE.Object3D[]; lod1: THREE.Object3D[] } = { lod0: [], lod1: [] };
  if (bl) {
    inst = instantiateBlenderCar(bl, { paint: paintMatAO(main, dirt), accent: kind === 'police' ? paintMatAO(second, 0) : paintMatAO(main, dirt), paintPlain: paintMat(main, dirt), accentPlain: kind === 'police' ? paintMat(second, 0) : paintMat(main, dirt), glass: glassMat, head: lightsMat, tail: tailMat, barR: barMatR, barB: barMatB });
    tilt.add(inst.body0, inst.body1); blNodes.lod0.push(inst.body0); blNodes.lod1.push(inst.body1);
  } else if (glb) { // licensed GLB body: fitted to this car's length, facing +Z, wheels baked in
    const body = glb.clone(true); const box = new THREE.Box3().setFromObject(body); const sz = box.getSize(new THREE.Vector3());
    const k = s.len / Math.max(0.001, sz.z); body.scale.setScalar(k); const b2 = new THREE.Box3().setFromObject(body);
    body.position.set(-(b2.min.x + b2.max.x) / 2, -b2.min.y, -(b2.min.z + b2.max.z) / 2);
    body.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); tilt.add(body);
  } else {
    add(P.paint, paintMat(main, dirt), true);
    if (P.accent) add(P.accent, paintMat(second, 0));
    add(P.glass, glassMat);
    add(P.trim, trimMat, false); add(P.chrome, chromeMat, false, true);
    add(P.interior, interiorMat, false, true);
  }
  if (!inst) { add(P.head, lightsMat); add(P.tail, tailMat); }
  // wheel set
  const wheels: THREE.Object3D[] = []; const frontPivots: THREE.Group[] = [];
  const track = inst ? inst.track : s.wid / 2 - 0.02;
  const axles = kind === 'truck' ? [s.axle, -2.0, -3.1] : [s.axle, -s.axle];
  const WS = kind === 'truck' || kind === 'armored' ? 1.2 : kind === 'van' ? 1.1 : 1;   // tyre scale (car.py `ws`); the wheel centre sits at its radius so tyres touch the ground
  axles.forEach((az, ai) => {
    for (const sx of [-1, 1]) {
      const pivot = new THREE.Group(); pivot.position.set(sx * track, 0.38 * WS, az); group.add(pivot);
      const wh = new THREE.Group(); const tire = new THREE.Mesh(tireGeo, tireMat); const rim = new THREE.Mesh(rimGeoSet, rimMat);
      if (inst) { const wc = (sx > 0 ? inst.wheelP : inst.wheelN).clone(true); wh.add(wc); wc.traverse((o) => { if (/_L0$/.test(o.name)) blNodes.lod0.push(o); else if (/_L1$/.test(o.name)) blNodes.lod1.push(o); }); } else if (glb) { /* wheels are part of the GLB */ } else wh.add(tire, rim); if (sx < 0) { rim.scale.x = -1; rim.rotation.y = 0; }
      tire.castShadow = true; wh.scale.setScalar(WS);
      pivot.add(wh); wheels.push(wh); if (ai === 0) frontPivots.push(pivot);
      const br = new THREE.Mesh(brakeGeo, brakeMetal); if (sx < 0) br.scale.x = -1; if (!glb && !inst) { pivot.add(br); detail.push(rim, br); }
    }
  });
  // plates (original text), police livery, steering wheel
  const hz = s.len / 2; const ptex = plateTexture(serial);
  const pm = new THREE.MeshBasicMaterial({ map: kind === 'police' ? plateTexture(0, 'WATCH-07') : ptex });
  const pf = new THREE.Mesh(plateGeo, pm); pf.position.set(0, s.lift + 0.3, hz + 0.075); tilt.add(pf);
  const pr = new THREE.Mesh(plateGeo, pm); pr.position.set(0, s.lift + 0.45, -hz - 0.085);
  if (inst) { pf.position.copy(inst.plateF); pr.position.copy(inst.plateR); } pr.rotation.y = Math.PI; tilt.add(pr); detail.push(pf, pr);
  if (kind === 'police') {
    const dm = decalMat.clone(); dm.map = policeTex(); dm.opacity = 1;
    for (const sx of [-1, 1]) { const d = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.4), dm); d.position.set(sx * (s.wid / 2 + (inst ? 0.03 : 0.012)), s.lift + 0.5, -0.05); d.rotation.y = sx * Math.PI / 2; tilt.add(d); detail.push(d); }
  }
  let steering: THREE.Object3D | null = null;
  { const sw = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.022, 6, 14), trimMat); sw.position.set(0.42, s.lift + s.bodyH + 0.4, s.cabZ + s.cabLen / 2 - 0.82); sw.rotation.x = -1.1; const holder = new THREE.Group(); holder.position.copy(sw.position); sw.position.set(0, 0, 0); if (inst && inst.steerObj) { sw.material = hiddenMat; sw.add(inst.steerObj); } holder.add(sw); tilt.add(holder); steering = sw; detail.push(holder); }
  // police light bar
  let bar: CarModel['bar'] = null;
  if (kind === 'police' && inst && inst.barA && inst.barB) { tilt.add(inst.barA, inst.barB); bar = { a: inst.barA, b: inst.barB }; }
  else if (kind === 'police') {
    const mk = (m: THREE.Material, x: number) => { const a = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.13, 0.3), m); a.position.set(x, s.lift + s.bodyH + s.cabH + 0.1, s.cabZ); tilt.add(a); return a; };
    bar = { a: mk(barMatR, -0.3), b: mk(barMatB, 0.3) };
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 0.36), trimMat); base.position.set(0, s.lift + s.bodyH + s.cabH + 0.04, s.cabZ); tilt.add(base);
  } else if (kind === 'sedan' && serial % 4 === 1) { // roof "CAB" light on some sedans
    const cabSign = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.16, 0.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.8, 0.2).multiplyScalar(1.6) })); cabSign.position.set(0, s.lift + s.bodyH + s.cabH + 0.1, s.cabZ); tilt.add(cabSign); detail.push(cabSign);
  }
  // brake-light overlays (swap bright when braking)
  const brake: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(inst ? 0.44 : 0.46, inst ? 0.11 : 0.14, 0.04), brakeMat); b.position.set(sx * s.wid * 0.33, s.lift + s.bodyH - (inst ? 0.17 : 0.2), inst ? -hz - 0.03 : -hz - 0.1); b.visible = false; tilt.add(b); brake.push(b); }
  // damage decals
  const decals: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const dm = decalMat.clone(); dm.map = damageTex(i);
    const d = new THREE.Mesh(decalGeo, dm); const side = i % 2 ? 1 : -1;
    if (i < 2) { d.position.set(side * (s.wid / 2 + 0.012), s.lift + 0.4, (i ? 0.9 : -0.8) * hz * 0.6); d.rotation.y = side * Math.PI / 2; }
    else { d.position.set(side * 0.35, s.lift + s.bodyH + 0.04, hz * 0.55 * (i === 2 ? 1 : -1)); d.rotation.x = -Math.PI / 2; d.scale.setScalar(1.2); }
    d.visible = false; tilt.add(d); decals.push(d);
  }
  // headlight pool on the road (night)
  const beam = new THREE.Mesh(beamGeo, beamMat); beam.frustumCulled = false; group.add(beam);
  const seat = new THREE.Object3D(); seat.position.set(0.42, s.lift + s.bodyH - 0.22, seatZOf(s)); tilt.add(seat);
  // animated doors (overlay panels hinged at the front edge; paint + a glass pane). Skipped for GLB bodies.
  const doors: (THREE.Group | null)[] = [null, null];
  if (inst) { inst.doors.forEach((d, i) => { if (d) { tilt.add(d); doors[i] = d as THREE.Group; detail.push(d); } }); }
  else if (!glb) {
    const dl = s.cabLen * 0.62, hz0 = s.cabZ + s.cabLen * 0.32, yLo = s.lift + 0.14, yMid = s.lift + s.bodyH - 0.03, yTop = s.lift + s.bodyH + s.cabH * 0.82;
    const dpaint = paintMat(main, dirt);
    [1, -1].forEach((sx, i) => {
      const pv = new THREE.Group(); pv.position.set(sx * (s.wid / 2 + 0.025), 0, hz0);
      const lower = new THREE.Mesh(new THREE.BoxGeometry(0.045, yMid - yLo, dl), dpaint); lower.position.set(0, (yLo + yMid) / 2, -dl / 2); lower.castShadow = true;
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.03, yTop - yMid, dl * 0.86), glassMat); win.position.set(-sx * 0.1, (yMid + yTop) / 2, -dl / 2);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.16), chromeMat); handle.position.set(sx * 0.02, yMid - 0.1, -dl * 0.78);
      pv.add(lower, win, handle); tilt.add(pv); doors[i] = pv; detail.push(pv);
    });
  }
  const model: CarModel = {
    group, tilt, wheels, frontPivots, bar, length: s.len, width: s.wid, steering, seat, detail, decals, brake, beam, far: false, braking: false, hood: new THREE.Vector3(0, s.lift + s.bodyH, hz - 0.8), doors, seatLocal: seat.position.clone(), wheelLocal: new THREE.Vector3(0.42, s.lift + s.bodyH + 0.4, s.cabZ + s.cabLen / 2 - 0.82),
    setDoor(i, k) { const d = doors[i]; if (d) d.rotation.y = (i === 0 ? -1 : 1) * k * 1.05; },
    setBraking(on) { if (on === this.braking) return; this.braking = on; for (const b of brake) b.visible = on; },
    setDamage(frac) { const n = frac < 0.75 ? 1 : 0; decals[0].visible = n > 0 || frac < 0.6; decals[1].visible = frac < 0.5; decals[2].visible = frac < 0.35; decals[3].visible = frac < 0.2; },
    setLOD(far) { if (far === this.far) return; this.far = far; for (const d of doors) if (d) d.visible = !far; for (const d of decals) d.visible = !far; for (const o of detail) o.visible = !far; for (const o of blNodes.lod0) o.visible = !far; for (const o of blNodes.lod1) o.visible = far; beam.visible = !far; if (bar) { bar.a.visible = true; } },
  };
  return model;
}

// ====================================================================== HUMANS (rigged, skinned, procedural)
export interface HumanOpts {
  shirt: number; pants: number; skin: number; hair?: number; tall?: number;
  top?: 'tee' | 'jacket' | 'hoodie' | 'vest' | 'uniform' | 'coat' | 'armor' | 'tank' | 'worker'; hairStyle?: 'short' | 'long' | 'bun' | 'cap' | 'bald' | 'mohawk' | 'helmet' | 'hardhat';
  bottom?: 'long' | 'shorts';
  shoes?: number; accent?: number; build?: 'slim' | 'avg' | 'broad'; glasses?: boolean; bag?: boolean; sleeves?: 'short' | 'long';
}
export interface HumanModel {
  group: THREE.Group; legL: THREE.Object3D; legR: THREE.Object3D; torso: THREE.Object3D; gunHolder: THREE.Group; gun: THREE.Group | null; rig: HumanRig; mesh: THREE.SkinnedMesh;
  /** 0 full (Blender head / hands / shoes), 1 reduced, 2 coarse, 3 hidden */
  lod: number; setLod(l: number): void;
}
export interface HumanRig {
  root: THREE.Bone; hips: THREE.Bone; spine: THREE.Bone; chest: THREE.Bone; neck: THREE.Bone; head: THREE.Bone;
  shL: THREE.Bone; elL: THREE.Bone; shR: THREE.Bone; elR: THREE.Bone; thL: THREE.Bone; knL: THREE.Bone; thR: THREE.Bone; knR: THREE.Bone; handR: THREE.Bone; handL: THREE.Bone; anL: THREE.Bone; anR: THREE.Bone;
  /** face bones: eyelids (blink), brows, jaw (talk) */
  lids: THREE.Bone; brows: THREE.Bone; jaw: THREE.Bone;
  /** finger chains per hand: [index, middle, ring, pinky, thumb][joint] */
  fingers: { L: THREE.Bone[][]; R: THREE.Bone[][] };
}
export const SKINS = [0xf1c7a1, 0xd9a273, 0xa8744f, 0x7a4d33, 0xe8b88a, 0x5a3825];
export const SHIRTS = [0xc0392b, 0x2e86c1, 0xd4ac0d, 0x7d3c98, 0x1e8449, 0xe67e22, 0xecf0f1, 0x2c3e50, 0xe84393, 0x16a085, 0x8e44ad, 0xf39c12];
export const PANTS = [0x1c2833, 0x34495e, 0x4a3b2a, 0x20262e, 0x5d6d7e, 0x6b5a3a, 0x2a3a2a];
const HAIRS = [0x2a1f18, 0x111111, 0x6b4a2a, 0xb08a3a, 0xcfcfcf, 0x7a2a1a, 0x1a1a3a];
const STYLES: NonNullable<HumanOpts['hairStyle']>[] = ['short', 'long', 'bun', 'cap', 'bald', 'short', 'long', 'mohawk'];
const TOPS: NonNullable<HumanOpts['top']>[] = ['tee', 'jacket', 'hoodie', 'vest', 'tee', 'coat'];

const humanMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.04 });
// micro surface detail without textures: bind-pose-space weave / pore normal perturbation + roughness breakup, faded out with distance (no shimmer)
humanMat.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFabP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFabP = position;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vFabP;
float fabH(vec3 p) { vec3 q = p * 520.0; float w = sin(q.x + sin(q.y * 0.5)) * sin(q.y * 1.3 + q.z); float n = fract(sin(dot(floor(q * 0.35), vec3(12.9898, 78.233, 37.719))) * 43758.5453); return 0.6 * w + 0.4 * n; }
vec3 fabN(vec3 sp, vec3 sn, vec2 dH, float fd) { vec3 sx = normalize(dFdx(sp)), sy = normalize(dFdy(sp)); vec3 r1 = cross(sy, sn), r2 = cross(sn, sx); float det = dot(sx, r1) * fd; vec3 g = sign(det) * (dH.x * r1 + dH.y * r2); return normalize(abs(det) * sn - g); }`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ float fh = fabH(vFabP); float amp = clamp(1.0 - length(vViewPosition) / 7.0, 0.0, 1.0); normal = fabN(-vViewPosition, normal, vec2(dFdx(fh), dFdy(fh)) * 0.0042 * amp, faceDirection); }`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor * (0.9 + 0.2 * fract(sin(dot(floor(vFabP * 90.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453)), 0.2, 1.0);`);
};
// bone indices (order MUST match assets_src/blender/char.py BONES)
export const BONE_NAMES: string[] = ['hips', 'spine', 'chest', 'neck', 'head', 'shL', 'elL', 'shR', 'elR', 'thL', 'knL', 'thR', 'knR', 'handL', 'handR', 'anL', 'anR', 'lids', 'brows', 'jaw'];
export const FINGER_DEF: [string, number][] = [['i', 3], ['m', 3], ['r', 3], ['p', 3], ['t', 2]];
for (const H of ['R', 'L']) for (const [f, n] of FINGER_DEF) for (let j = 0; j < n; j++) BONE_NAMES.push(`${f}${H}${j}`);
const B: Record<string, number> = Object.fromEntries(BONE_NAMES.map((n, i) => [n, i])) as any;
// finger geometry in the right-hand local frame (left mirrors x); identical numbers live in char.py
const FING: Record<string, [number, number[]]> = { i: [0.0755, [0.043, 0.026, 0.021]], m: [0.054, [0.047, 0.029, 0.022]], r: [0.0325, [0.044, 0.027, 0.021]], p: [0.011, [0.034, 0.02, 0.018]] };
const FX = -0.022, FY0 = -0.006; const HAND0: Record<string, number[]> = { R: [-0.24, 0.9, 0.02], L: [0.24, 0.9, 0.02] };
function fingerJoints(f: string): number[][] {
  if (f === 't') { let x = 0.002, y = 0.016, z = 0.092; const pts = [[x, y, z]]; for (const l of [0.038, 0.03]) { y -= l; x += 0.002; z += 0.002; pts.push([x, y, z]); } return pts; }
  const [z, L] = FING[f]; let y = FY0; const pts = [[FX, y, z]]; for (const l of L) { y -= l; pts.push([FX, y, z]); } return pts;
}
const handToModel = (H: string, p: number[]) => { const o = HAND0[H]; return H === 'R' ? [o[0] + p[0], o[1] + p[1], o[2] + p[2]] : [o[0] - p[0], o[1] + p[1], o[2] + p[2]]; };
const geoCache = new Map<string, THREE.BufferGeometry>();
/** Blender-authored character parts (<bone>__<Role>); null -> fully procedural body. */
let charParts: { name: string; geo: THREE.BufferGeometry }[] | null = null;
export function setCharacterParts(p: { name: string; geo: THREE.BufferGeometry }[] | null) { charParts = p; geoCache.clear(); }
/** tint one Blender part by role, keep its baked vertex AO, skin it (two-bone mix from the _bonea/_boneb/_bonew attributes, else rigid to the named bone) */
/** Drop triangles whose centroid matches (used to remove the HairShort sideburn blocks that read as black ovals on the cheeks). */
function filterTriangles(g: THREE.BufferGeometry, drop: (x: number, y: number, z: number) => boolean) {
  const pos = g.attributes.position; const idx = g.index; const tris: number[] = [];
  const cent = (a: number, b: number, c: number) => [(pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3, (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3] as const;
  if (idx) { for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2); const [x, y, z] = cent(a, b, c); if (!drop(x, y, z)) tris.push(a, b, c); } g.setIndex(tris); }
  else { const keep: number[] = []; for (let i = 0; i < pos.count; i += 3) { const [x, y, z] = cent(i, i + 1, i + 2); if (!drop(x, y, z)) keep.push(i, i + 1, i + 2); } for (const k of Object.keys(g.attributes)) { const at = g.attributes[k]; const arr = new (at.array.constructor as any)(keep.length * at.itemSize); keep.forEach((vi, j) => { for (let c = 0; c < at.itemSize; c++) arr[j * at.itemSize + c] = at.getComponent(vi, c); }); g.setAttribute(k, new THREE.BufferAttribute(arr, at.itemSize)); } }
}
/** Face refinement pass on the Blender parts: less protruding eyes, thinner brows, tapered jaw, no sideburn blocks. */
function refineFace(g: THREE.BufferGeometry, role: string) {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const around = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, dz = 0) => { for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); if (Math.sign(x) !== Math.sign(cx) && cx !== 0) continue; pos.setXYZ(i, cx + (x - cx) * sx, cy + (pos.getY(i) - cy) * sy, cz + (pos.getZ(i) - cz) * sz + dz); } };
  if (role === 'HairShort') filterTriangles(g, (x, y, z) => Math.abs(x) > 0.08 && y > 1.635 && y < 1.695 && z > 0.01 && z < 0.045);
  if (role === 'Head' || role === 'Jaw') { for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y < 1.64) { const k = Math.min(1, (1.64 - y) / 0.09); pos.setX(i, pos.getX(i) * (1 - 0.1 * k)); if (pos.getZ(i) > 0.03 && y < 1.6) pos.setZ(i, pos.getZ(i) + 0.003 * k); } } }
  if (role === 'Eye') { around(0.036, 1.6815, 0.077, 0.94, 0.9, 0.94, -0.0015); around(-0.036, 1.6815, 0.077, 0.94, 0.9, 0.94, -0.0015); }
  if (role === 'Iris') { around(0.0362, 1.6815, 0.0883, 1.12, 1.12, 1, 0.0008); around(-0.0362, 1.6815, 0.0883, 1.12, 1.12, 1, 0.0008); }
  if (role === 'Brow') { around(0.04, 1.7118, 0.0885, 1, 0.55, 0.7); around(-0.04, 1.7118, 0.0885, 1, 0.55, 0.7); }
  if (role === 'Lip') around(0, 1.624, 0.085, 1.05, 0.9, 1);
  pos.needsUpdate = true; g.computeVertexNormals();
}
function skinPart(p: { name: string; geo: THREE.BufferGeometry }, bone: string, hex: number): THREE.BufferGeometry {
  const g = p.geo.clone(); const role = p.name.slice(p.name.indexOf('__') + 2); refineFace(g, role); const n = g.attributes.position.count; const src = g.attributes.color as THREE.BufferAttribute | undefined;
  const ao = new Float32Array(n); for (let i = 0; i < n; i++) ao[i] = src ? src.getX(i) : 1;
  colorize(g, hex); const c = g.attributes.color as THREE.BufferAttribute; for (let i = 0; i < n; i++) c.setXYZ(i, c.getX(i) * ao[i], c.getY(i) * ao[i], c.getZ(i) * ao[i]);
  if (role.startsWith('Hair')) { const pp = g.attributes.position; for (let i = 0; i < n; i++) { const v = 0.9 + 0.16 * Math.sin(pp.getX(i) * 160 + pp.getY(i) * 70 + pp.getZ(i) * 120); c.setXYZ(i, c.getX(i) * v, c.getY(i) * v, c.getZ(i) * v); } }
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  const bi = B[bone] ?? 0; const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  const A = g.getAttribute('_bonea') as THREE.BufferAttribute | undefined, Bb = g.getAttribute('_boneb') as THREE.BufferAttribute | undefined, W = g.getAttribute('_bonew') as THREE.BufferAttribute | undefined;
  for (let i = 0; i < n; i++) {
    if (A && Bb && W) { const w = Math.min(1, Math.max(0, W.getX(i))); si[i * 4] = Math.round(A.getX(i)); si[i * 4 + 1] = Math.round(Bb.getX(i)); sw[i * 4] = 1 - w; sw[i * 4 + 1] = w; }
    else { si[i * 4] = bi; sw[i * 4] = 1; }
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  for (const k of ['_bonea', '_boneb', '_bonew']) g.deleteAttribute(k);
  return g;
}
function blendPart(bone: string, role: string, hex: number): THREE.BufferGeometry[] {
  if (!charParts) return [];
  return charParts.filter((p) => p.name === `${bone}__${role}`).map((p) => skinPart(p, bone, hex));
}
/** every part of one role (any bone), e.g. role 'SleeveLong' = both arms */
function roleParts(role: string, hex: number): THREE.BufferGeometry[] {
  if (!charParts) return [];
  const out: THREE.BufferGeometry[] = [];
  for (const p of charParts) { const ix = p.name.indexOf('__'); if (ix > 0 && p.name.slice(ix + 2) === role) out.push(skinPart(p, p.name.slice(0, ix), hex)); }
  return out;
}
const darker = (hex: number, k: number) => { const c = new THREE.Color(hex).multiplyScalar(k); return c.getHex(); };

function part(g: THREE.BufferGeometry, bone: number, hex: number, jitter = 0) {
  const n = g.attributes.position.count; colorize(g, hex);
  if (jitter) { const c = g.attributes.color as THREE.BufferAttribute; for (let i = 0; i < n; i++) { const j = 1 + (Math.sin(i * 12.9) * 0.5) * jitter; c.setXYZ(i, c.getX(i) * j, c.getY(i) * j, c.getZ(i) * j); } }
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4); for (let i = 0; i < n; i++) { si[i * 4] = bone; sw[i * 4] = 1; }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  return g;
}
let LQ = 0; // geometry LOD while humanGeo runs: 0 full, 1 reduced, 2 coarse
const cap = (r: number, len: number, x: number, y: number, z: number, sx = 1, sz = 1) => { const g = new THREE.CapsuleGeometry(r, len, LQ === 0 ? 4 : LQ === 1 ? 2 : 1, LQ === 0 ? 8 : LQ === 1 ? 6 : 5); g.scale(sx, 1, sz); g.translate(x, y, z); return g; };
const sph = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, seg = 10) => { if (LQ) seg = LQ === 1 ? Math.max(6, seg - 4) : 5; const g = new THREE.SphereGeometry(r, seg, Math.max(4, seg - 2)); g.scale(sx, sy, sz); g.translate(x, y, z); return g; };

// bind-pose joint positions (model space, metres; model ~1.8 m tall)
const J = { hips: [0, 0.95, 0], spine: [0, 1.08, 0], chest: [0, 1.28, 0], neck: [0, 1.5, 0], head: [0, 1.56, 0], shL: [0.21, 1.46, 0], elL: [0.23, 1.17, 0], shR: [-0.21, 1.46, 0], elR: [-0.23, 1.17, 0], thL: [0.1, 0.92, 0], knL: [0.1, 0.5, 0], thR: [-0.1, 0.92, 0], knR: [-0.1, 0.5, 0], handL: [0.24, 0.9, 0.02], handR: [-0.24, 0.9, 0.02], anL: [0.1, 0, 0], anR: [-0.1, 0, 0] } as const;

const JALL: Record<string, number[]> = { ...(J as unknown as Record<string, number[]>), lids: [0, 1.6815, 0.077], brows: [0, 1.7135, 0.0925], jaw: [0, 1.655, -0.005] };
const PARENT: Record<string, string | null> = { hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', shL: 'chest', elL: 'shL', shR: 'chest', elR: 'shR', thL: 'hips', knL: 'thL', thR: 'hips', knR: 'thR', handL: 'elL', handR: 'elR', anL: 'knL', anR: 'knR', lids: 'head', brows: 'head', jaw: 'head' };
for (const H of ['R', 'L']) for (const [f, n] of FINGER_DEF) { const pts = fingerJoints(f); for (let j = 0; j < n; j++) { const nm = `${f}${H}${j}`; JALL[nm] = handToModel(H, pts[j]); PARENT[nm] = j === 0 ? `hand${H}` : `${f}${H}${j - 1}`; } }

function humanGeo(o: HumanOpts, lod = 0) {
  const key = JSON.stringify(o) + '|' + lod; const hit = geoCache.get(key); if (hit) return hit;
  LQ = lod;
  const build = o.build ?? 'avg'; const bw = build === 'slim' ? 0.9 : build === 'broad' ? 1.12 : 1;
  const top = o.top ?? 'tee'; const longSleeve = o.sleeves === 'long' || top === 'jacket' || top === 'hoodie' || top === 'coat' || top === 'uniform' || top === 'armor';
  const shoes = o.shoes ?? 0x15161a; const hair = o.hair ?? 0x2a1f18; const acc = o.accent ?? 0x222;
  const P: THREE.BufferGeometry[] = [];
  const BL = lod === 0 && !!charParts && charParts.some((q) => q.name === 'head__Head');
  const NB = BL && charParts!.some((q) => q.name === 'chest__Torso'); // new lofted Blender body (torso / sleeves / pants / fingers)
  const bottom = o.bottom ?? 'long';
  const shirt = o.shirt, skin = o.skin;
  // pelvis + belt
  if (!NB) {
  P.push(part(cap(0.15 * bw, 0.1, 0, 0.98, 0, 1.15, 0.8), B.hips, o.pants, 0.05));
  P.push(part(new THREE.BoxGeometry(0.34 * bw, 0.045, 0.2).translate(0, 1.04, 0), B.hips, top === 'uniform' ? 0x15171c : 0x2a2018));
  // torso (spine + chest)
  P.push(part(cap(0.15 * bw, 0.1, 0, 1.15, 0, 1.15, 0.78), B.spine, shirt, 0.04));
  P.push(part(cap(0.17 * bw, 0.1, 0, 1.36, 0, 1.18, 0.82), B.chest, shirt, 0.04));
  if (top === 'vest' || top === 'uniform' || top === 'armor') P.push(part(new THREE.BoxGeometry(0.36 * bw, 0.38, 0.24).translate(0, 1.3, 0.005), B.chest, top === 'armor' ? 0x1a1c20 : top === 'uniform' ? o.accent ?? 0x1d3a6e : 0x20242c));
  if (top === 'uniform') { P.push(part(new THREE.BoxGeometry(0.06, 0.07, 0.01).translate(0.1, 1.42, 0.125), B.chest, 0xe6c34a)); P.push(part(new THREE.BoxGeometry(0.2, 0.025, 0.02).translate(0, 1.18, 0.12), B.spine, 0x101216)); }
  if (top === 'jacket' || top === 'coat') P.push(part(new THREE.BoxGeometry(0.06, 0.34, 0.012).translate(0, 1.3, 0.125), B.chest, 0x15161a));
  if (top === 'coat') P.push(part(new THREE.CylinderGeometry(0.17 * bw, 0.23 * bw, 0.5, 10).translate(0, 0.86, 0), B.hips, shirt, 0.04));
  if (top === 'hoodie') P.push(part(new THREE.TorusGeometry(0.1, 0.045, 6, 10).rotateX(Math.PI / 2).translate(0, 1.52, -0.03), B.chest, shirt));
  if (o.bag) P.push(part(new THREE.BoxGeometry(0.3, 0.38, 0.14).translate(0, 1.25, -0.2), B.chest, 0x3a4a5a));
  if (BL && (top === 'jacket' || top === 'coat' || top === 'hoodie' || top === 'uniform')) { const tc = top === 'uniform' ? 0x101216 : darker(shirt, 0.55); for (const g of [...blendPart('chest', 'Trim', tc), ...blendPart('hips', 'Trim', tc)]) P.push(g); }
  }
  // neck + head
  if (!NB) P.push(part(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 8).translate(0, 1.52, 0), B.neck, skin));
  if (NB) {
    const lipHex = new THREE.Color(skin).lerp(new THREE.Color(0x8a3636), 0.4).getHex();
    for (const g of [...roleParts('Head', skin), ...roleParts('Jaw', skin), ...roleParts('Lid', skin), ...roleParts('Eye', 0xe9e2d2), ...roleParts('Iris', 0x38220f), ...roleParts('Brow', hair), ...roleParts('Lip', lipHex), ...roleParts('Mouth', 0x24080a), ...roleParts('Teeth', 0xece7d8)]) P.push(g);
  } else if (BL) {
    for (const g of [...blendPart('head', 'Head', skin), ...blendPart('head', 'Eye', 0xf1efe9), ...blendPart('head', 'Iris', 0x1c120c), ...blendPart('head', 'Brow', hair), ...blendPart('head', 'Lip', new THREE.Color(skin).lerp(new THREE.Color(0x8a3636), 0.55).getHex())]) P.push(g);
  } else {
  P.push(part(sph(0.105, 0, 1.67, 0.005, 0.92, 1.08, 1.0, 14), B.head, skin, 0.02));
  P.push(part(sph(0.03, 0, 1.655, 0.095, 1, 0.9, 0.8, 6), B.head, skin)); // nose
  for (const sx of [-1, 1]) { P.push(part(sph(0.014, sx * 0.04, 1.69, 0.095, 1, 0.9, 0.6, 6), B.head, 0x0c0c10)); P.push(part(new THREE.BoxGeometry(0.04, 0.008, 0.01).translate(sx * 0.04, 1.715, 0.098), B.head, hair)); }
  P.push(part(new THREE.BoxGeometry(0.05, 0.007, 0.01).translate(0, 1.62, 0.097), B.head, 0x7a3a3a));
  }
  const hs = o.hairStyle ?? 'short';
  const blHair = BL && (hs === 'short' || hs === 'long' || hs === 'bun');
  if (blHair) { for (const g of blendPart('head', 'Hair' + hs[0].toUpperCase() + hs.slice(1), hair)) P.push(g); }
  else if (hs === 'short') P.push(part(new THREE.SphereGeometry(0.112, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58).scale(0.96, 1.08, 1.04).translate(0, 1.675, -0.005), B.head, hair, 0.1));
  else if (hs === 'long') { P.push(part(new THREE.SphereGeometry(0.114, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6).scale(0.97, 1.1, 1.06).translate(0, 1.675, -0.008), B.head, hair, 0.1)); P.push(part(cap(0.075, 0.17, 0, 1.55, -0.07, 1.1, 0.7), B.head, hair, 0.1)); }
  else if (hs === 'bun') { P.push(part(new THREE.SphereGeometry(0.111, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(0.96, 1.05, 1.02).translate(0, 1.675, 0), B.head, hair, 0.1)); P.push(part(sph(0.05, 0, 1.78, -0.07, 1, 1, 1, 8), B.head, hair)); }
  else if (hs === 'cap') { P.push(part(new THREE.SphereGeometry(0.115, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(0.98, 1, 1.05).translate(0, 1.7, 0), B.head, o.accent ?? 0x1d3a6e)); P.push(part(new THREE.BoxGeometry(0.15, 0.012, 0.09).translate(0, 1.708, 0.12), B.head, o.accent ?? 0x1d3a6e)); if (top === 'uniform') P.push(part(new THREE.BoxGeometry(0.035, 0.035, 0.01).translate(0, 1.745, 0.11), B.head, 0xe6c34a)); }
  else if (hs === 'mohawk') P.push(part(new THREE.BoxGeometry(0.03, 0.07, 0.17).translate(0, 1.79, -0.01), B.head, hair));
  else if (hs === 'hardhat') { P.push(part(new THREE.SphereGeometry(0.122, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 1, 1.06).translate(0, 1.688, 0), B.head, o.accent ?? 0xf2c21b)); P.push(part(new THREE.BoxGeometry(0.2, 0.012, 0.09).translate(0, 1.69, 0.1), B.head, o.accent ?? 0xf2c21b)); P.push(part(new THREE.BoxGeometry(0.025, 0.02, 0.24).translate(0, 1.805, 0), B.head, o.accent ?? 0xf2c21b)); }
  else if (hs === 'helmet') { P.push(part(new THREE.SphereGeometry(0.125, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.66).scale(1, 1.05, 1.08).translate(0, 1.68, 0), B.head, 0x1a1c22)); P.push(part(new THREE.BoxGeometry(0.17, 0.035, 0.03).translate(0, 1.685, 0.115), B.head, 0x35f0ff)); }
  if (o.glasses) P.push(part(new THREE.BoxGeometry(0.15, 0.03, 0.012).translate(0, 1.69, 0.103), B.head, 0x101216));
  // arms
  for (const sx of [1, -1]) {
    const shB = sx > 0 ? B.shL : B.shR, elB = sx > 0 ? B.elL : B.elR, hB = sx > 0 ? B.handL : B.handR;
    const slv = longSleeve ? shirt : skin;
    P.push(part(sph(0.058, sx * 0.205, 1.46, 0, 1, 1, 1, 8), B.chest, shirt));
    if (!NB) P.push(part(cap(0.045, 0.2, sx * 0.215, 1.32, 0), shB, top === 'vest' ? skin : slv, 0.04));
    if (!NB) P.push(part(cap(0.04, 0.2, sx * 0.23, 1.07, 0.0), elB, longSleeve && top !== 'vest' ? shirt : skin, 0.04));
    if (NB) { /* hands + fingers: NB block below */ } else if (BL) { for (const g of blendPart(sx > 0 ? 'handL' : 'handR', 'Hand', top === 'armor' ? 0x15161a : skin)) P.push(g); }
    else P.push(part(sph(0.04, sx * 0.24, 0.9, 0.02, 1, 1.2, 0.85, 8), hB, top === 'armor' ? 0x15161a : skin));
    if (BL && !NB && longSleeve && top !== 'vest') for (const g of blendPart(sx > 0 ? 'elL' : 'elR', 'Trim', darker(shirt, 0.55))) P.push(g);
  }
  // legs
  for (const sx of [1, -1]) {
    const thB = sx > 0 ? B.thL : B.thR, knB = sx > 0 ? B.knL : B.knR;
    if (!NB) { P.push(part(cap(0.065 * bw, 0.3, sx * 0.1, 0.71, 0, 1, 1), thB, o.pants, 0.05));
    P.push(part(cap(0.052 * bw, 0.3, sx * 0.1, 0.3, 0, 1, 1), knB, o.pants, 0.05)); }
    const anB = sx > 0 ? B.anL : B.anR; // shoes hang on the ankle bone (pivot at the sole centre) so the foot can stay flat while the shin swings
    if (BL) { const bn = sx > 0 ? 'anL' : 'anR'; for (const g of [...blendPart(bn, 'Shoe', shoes), ...blendPart(bn, 'Sole', 0xdcdcdc), ...blendPart(bn, 'Lace', 0xeeeeee)]) P.push(g); }
    else {
    P.push(part(new THREE.BoxGeometry(0.1, 0.07, 0.24).translate(sx * 0.1, 0.045, 0.045), anB, shoes));
    P.push(part(new THREE.BoxGeometry(0.103, 0.02, 0.245).translate(sx * 0.1, 0.01, 0.045), anB, 0xd8d8d8));
    }
  }
  if (NB) {
    const trimC = top === 'uniform' ? 0x101216 : darker(shirt, 0.55);
    const gloves = top === 'armor' ? 0x15161a : skin;
    P.push(...roleParts('Neck', skin), ...roleParts('Torso', shirt), ...roleParts('Belt', top === 'uniform' ? 0x15171c : 0x2a2018));
    if (longSleeve && top !== 'vest') P.push(...roleParts('SleeveLong', shirt), ...roleParts('SleeveCuff', trimC), ...roleParts('ArmSeam', darker(shirt, 0.75)));
    else { P.push(...roleParts('ArmSkin', skin)); if (top !== 'vest' && top !== 'tank') P.push(...roleParts('SleeveShort', shirt), ...roleParts('SleeveHem', trimC)); }
    P.push(...roleParts('Hand', gloves), ...roleParts('Finger', gloves));
    switch (top) {
      case 'jacket': P.push(...roleParts('JacketTrim', trimC)); break;
      case 'coat': P.push(...roleParts('JacketTrim', trimC), ...roleParts('CoatSkirt', shirt), ...roleParts('CoatTrim', trimC)); break;
      case 'hoodie': P.push(...roleParts('HoodTrim', shirt)); break;
      case 'uniform': P.push(...roleParts('UniformTrim', o.accent ? darker(o.accent, 0.5) : 0x15171c)); break;
      case 'vest': P.push(...roleParts('VestPlate', 0x20242c)); break;
      case 'worker': P.push(...roleParts('VestPlate', o.accent ?? 0xe8661c), ...roleParts('VestStripe', 0xdfe3e8)); break;
      case 'armor': P.push(...roleParts('ArmorPlate', 0x1a1c20)); break;
    }
    if (bottom === 'shorts') P.push(...roleParts('Shorts', o.pants), ...roleParts('ShortsHem', darker(o.pants, 0.7)), ...roleParts('LegSkin', skin));
    else P.push(...roleParts('PantsLong', o.pants), ...roleParts('PantsCuff', darker(o.pants, 0.7)), ...roleParts('LegSeam', darker(o.pants, 0.62)));
    P.push(...roleParts('HipSeam', darker(o.pants, 0.6)));
    if (o.bag) P.push(part(new THREE.BoxGeometry(0.3, 0.38, 0.14).translate(0, 1.25, -0.2), B.chest, 0x3a4a5a));
  }
  void acc;
  LQ = 0;
  const g = merge(P); geoCache.set(key, g); return g;
}

export function buildHuman(o: HumanOpts): HumanModel {
  const group = new THREE.Group();
  const names = BONE_NAMES;
  const bones: THREE.Bone[] = names.map((n) => { const b = new THREE.Bone(); b.name = n; return b; });
  const parentOf = PARENT;
  names.forEach((n, i) => {
    const jp = JALL[n]; const pn = parentOf[n]; const pj = pn ? JALL[pn] : [0, 0, 0];
    bones[i].position.set(jp[0] - pj[0], jp[1] - pj[1], jp[2] - pj[2]);
    if (pn) bones[names.indexOf(pn as any)].add(bones[i]); else group.add(bones[i]);
  });
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const lodGeo: (THREE.BufferGeometry | null)[] = [humanGeo(o, 0), null, null];
  const mesh = new THREE.SkinnedMesh(lodGeo[0]!, humanMat); mesh.castShadow = true; mesh.receiveShadow = true;
  group.add(mesh); mesh.bind(skeleton, new THREE.Matrix4());
  // fixed conservative bounds: frustum + shadow-frustum culling works without re-skinning the bounds every frame
  mesh.frustumCulled = true; mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.4);
  const get = (n: keyof typeof B) => bones[B[n]];
  const rig: HumanRig = { root: get('hips'), hips: get('hips'), spine: get('spine'), chest: get('chest'), neck: get('neck'), head: get('head'), shL: get('shL'), elL: get('elL'), shR: get('shR'), elR: get('elR'), thL: get('thL'), knL: get('knL'), thR: get('thR'), knR: get('knR'), handL: get('handL'), handR: get('handR'), anL: get('anL'), anR: get('anR'), lids: get('lids'), brows: get('brows'), jaw: get('jaw'),
    fingers: { L: FINGER_DEF.map(([f, n]) => Array.from({ length: n }, (_, j) => get(`${f}L${j}` as any))), R: FINGER_DEF.map(([f, n]) => Array.from({ length: n }, (_, j) => get(`${f}R${j}` as any))) } };
  const gunHolder = new THREE.Group(); gunHolder.position.set(0, -0.02, 0.04); rig.handR.add(gunHolder);
  if (o.tall) group.scale.setScalar(o.tall);
  const model: HumanModel = { group, legL: rig.thL, legR: rig.thR, torso: rig.spine, gunHolder, gun: null, rig, mesh, lod: 0,
    setLod(l: number) {
      if (l === model.lod) return; model.lod = l;
      if (l >= 3) { mesh.visible = false; return; }
      mesh.visible = true; mesh.geometry = (lodGeo[l] ??= humanGeo(o, l)); mesh.castShadow = l <= 1;
    } };
  return model;
}

// ---- guns (blocky, PBR) ----
const gunMat = new THREE.MeshStandardMaterial({ color: 0x1b1d22, metalness: 0.8, roughness: 0.35 });
const arcMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.94, 1).multiplyScalar(2.4) });
export function buildGun(kind: string): THREE.Group {
  // Every gun is modelled around its GRIP: local origin = centre of the grip, +z = barrel direction, +y = up.
  // The gun holder sits on the hand bone, so the fist closes exactly around the grip.
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.castShadow = true; g.add(mesh); return mesh; };
  let muzzleZ = 0.28, muzzleY = 0.09, sup: [number, number, number] = [-0.02, -0.06, 0.05], hold = 0.5; // hold = grip distance in front of the mid-shoulder line when aimed
  if (kind === 'pistol') {
    add(new THREE.BoxGeometry(0.07, 0.1, 0.3), gunMat, 0, 0.09, 0.1);           // slide
    add(new THREE.BoxGeometry(0.06, 0.16, 0.08), gunMat, 0, 0, 0);              // grip
    muzzleZ = 0.27; muzzleY = 0.09; sup = [-0.03, -0.075, 0.035];               // off-hand cups the front of the grip
  } else if (kind === 'smg') {
    add(new THREE.BoxGeometry(0.08, 0.13, 0.55), gunMat, 0, 0.13, 0.2);         // receiver
    const d = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 12), gunMat); d.rotation.z = Math.PI / 2; d.position.set(0, 0, 0.17); g.add(d); // drum
    add(new THREE.BoxGeometry(0.06, 0.14, 0.07), gunMat, 0, 0, 0);              // grip
    muzzleZ = 0.5; muzzleY = 0.13; sup = [0, 0.02, 0.25]; hold = 0.28;                       // off-hand under the receiver, ahead of the drum
  } else {
    add(new THREE.BoxGeometry(0.1, 0.14, 0.62), gunMat, 0, 0.07, 0.18); add(new THREE.BoxGeometry(0.06, 0.05, 0.4), arcMat, 0, 0.16, 0.22);
    add(new THREE.SphereGeometry(0.06, 8, 6), arcMat, 0, 0.07, 0.52);
    add(new THREE.BoxGeometry(0.06, 0.14, 0.07), gunMat, 0, 0, 0);              // grip
    muzzleZ = 0.6; muzzleY = 0.07; sup = [0, -0.02, 0.26]; hold = 0.24;
  }
  // muzzle marker used for flash placement + support marker for the off-hand IK
  const muzzle = new THREE.Object3D(); muzzle.name = 'muzzle'; muzzle.position.set(0, muzzleY, muzzleZ); g.add(muzzle);
  g.userData.hold = hold;
  const support = new THREE.Object3D(); support.name = 'support'; support.position.set(sup[0], sup[1], sup[2]); g.add(support);
  return g;
}

/** Visual-only random stream (outfits, blink timing, enemy outfit pick): gameplay keeps using Math.random in exactly the same order as before, so adding visual variety never changes spawns, AI or chase behaviour. */
let _vs = 0x9e3779b9;
export function visRand() { _vs = (_vs + 0x6d2b79f5) | 0; let t = Math.imul(_vs ^ (_vs >>> 15), 1 | _vs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
/** civilian outfit variants: 'city' (tee / hoodie / jacket / coat / vest, runner, office), 'beach' (tank or tee + shorts, bare-ish shoes), 'worker' (hi-vis vest + hard hat) */
export function randomHuman(kind: 'city' | 'beach' | 'worker' = 'city'): HumanOpts {
  for (let i = 0; i < 12; i++) Math.random();   // legacy gameplay-stream parity (the v4 outfit roll consumed 12 draws)
  const r = <T,>(a: T[]) => a[(visRand() * a.length) | 0];
  const base = { skin: r(SKINS), hair: r(HAIRS), tall: 0.92 + visRand() * 0.16, build: r(['slim', 'avg', 'avg', 'broad'] as const), glasses: visRand() < 0.15 };
  if (kind === 'beach') {
    const tank = visRand() < 0.5;
    return { ...base, shirt: r([0xf4f1e8, 0x2e86c1, 0xe84393, 0xf39c12, 0x16a085, 0xc0392b, 0x1abc9c]), pants: r([0x2e86c1, 0xe67e22, 0x1e8449, 0xd4ac0d, 0x7d3c98, 0xe84393]), top: tank ? 'tank' : 'tee', bottom: 'shorts', hairStyle: r(['short', 'long', 'bun', 'cap', 'bald'] as const), sleeves: 'short', shoes: r([0xd8d8d8, 0xe8c07a, 0x2a3a5a, 0xd9602b]), bag: visRand() < 0.25, glasses: visRand() < 0.4 };
  }
  if (kind === 'worker') return { ...base, shirt: r([0xe8661c, 0xd7e32a, 0xe8c21b]), pants: r([0x4a3b2a, 0x34495e, 0x6b5a3a]), top: 'worker', hairStyle: 'hardhat', accent: r([0xf2c21b, 0xe8e8ee, 0xe8661c]), shoes: 0x3a2a1a, sleeves: 'long' };
  const v = visRand();
  if (v < 0.09) return { ...base, shirt: r([0xc0392b, 0x2e86c1, 0x16a085, 0xf39c12]), pants: r([0x20262e, 0x2c3e50]), top: 'tee', bottom: 'shorts', hairStyle: r(['short', 'bun', 'cap'] as const), sleeves: 'short', shoes: 0xe8e8e8 };   // runner
  if (v < 0.2) return { ...base, shirt: r([0x2c3e50, 0x34495e, 0x2f333c, 0x4a4a52]), pants: r([0x1c2833, 0x20262e]), top: 'coat', hairStyle: r(['short', 'short', 'bun', 'bald'] as const), shoes: 0x15161a, sleeves: 'long' };              // office
  return { ...base, shirt: r(SHIRTS), pants: r(PANTS), top: r(TOPS), hairStyle: r(STYLES), bag: visRand() < 0.18, shoes: r([0x15161a, 0xd8d8d8, 0x7a2a1a, 0x2a3a5a]), sleeves: visRand() < 0.4 ? 'long' : 'short' };
}
export const ENEMY_LOOK: Record<string, HumanOpts> = {
  collector: { shirt: 0x2f333c, pants: 0x14161c, skin: 0xd9a273, hair: 0x111111, top: 'coat', hairStyle: 'short', glasses: true, build: 'broad' },
  guard: { shirt: 0xe8e8ee, pants: 0x20242c, skin: 0xf1c7a1, hair: 0x111111, top: 'vest', hairStyle: 'short', build: 'broad', sleeves: 'short' },
  trooper: { shirt: 0x15161a, pants: 0x101114, skin: 0xa8744f, hair: 0x2c2f38, top: 'armor', hairStyle: 'helmet', build: 'broad' },
  cop: { shirt: 0x6a8fd8, pants: 0x14213d, skin: 0xe8b88a, hair: 0x222222, top: 'uniform', hairStyle: 'cap', accent: 0x1d3a6e, build: 'avg' },
  player: { shirt: 0x138f9b, pants: 0x20262e, skin: 0xd9a273, hair: 0x15110e, top: 'jacket', hairStyle: 'short', build: 'avg', sleeves: 'long', shoes: 0xe8e8e8 },
  gangster: { shirt: 0x6b1f2a, pants: 0x14161c, skin: 0xa8744f, hair: 0x111111, top: 'jacket', hairStyle: 'bald', build: 'broad', sleeves: 'long', shoes: 0x15161a, glasses: true },
  smuggler: { shirt: 0x2e5a3a, pants: 0x3a3226, skin: 0xd9a273, hair: 0x2a1f18, top: 'hoodie', hairStyle: 'cap', build: 'avg', shoes: 0x2a2a2a },
  dockhand: { shirt: 0xe8661c, pants: 0x34495e, skin: 0xe8b88a, hair: 0x6b4a2a, top: 'worker', hairStyle: 'hardhat', accent: 0xf2c21b, build: 'broad', sleeves: 'long', shoes: 0x3a2a1a },
  swat: { shirt: 0x1d2330, pants: 0x151a24, skin: 0xd9a273, hair: 0x111111, top: 'armor', hairStyle: 'helmet', accent: 0x0c0f16, build: 'broad', shoes: 0x0e0f12 },
  npc: { shirt: 0xd9602b, pants: 0x20262e, skin: 0xe8b88a, hair: 0x15110e, top: 'hoodie', hairStyle: 'short' },
};

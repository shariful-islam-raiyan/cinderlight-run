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
  m = new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.62 - dirt * 0.12, roughness: 0.34 + dirt * 0.2, clearcoat: 1 - dirt * 0.35, clearcoatRoughness: 0.05 + dirt * 0.2, envMapIntensity: 1.45 });
  paintCache.set(key, m); return m;
}
const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0e1822, metalness: 0.6, roughness: 0.04, transparent: true, opacity: 0.72, clearcoat: 1, clearcoatRoughness: 0.015, envMapIntensity: 1.9 });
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
function profileCurve(pts: [number, number][], width: number, bevel = 0.09) {
  const sh = new THREE.Shape(); sh.moveTo(pts[0][0], pts[0][1]);
  sh.splineThru(pts.slice(1).map(([x,y]) => new THREE.Vector2(x,y))); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.02, width - bevel*2), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 10 });
  g.translate(0,0,-(width-bevel*2)/2); g.rotateY(-Math.PI/2); return g;
}
const ell = (rx:number, ry:number, rz:number, x:number, y:number, z:number, ry2=0) => { const g=new THREE.SphereGeometry(1,18,12); g.scale(rx,ry,rz); if(ry2) g.rotateY(ry2); g.translate(x,y,z); return g; };
const capsuleX = (r:number, len:number, x:number, y:number, z:number) => { const g=new THREE.CapsuleGeometry(r,len,6,14); g.rotateZ(Math.PI/2); g.translate(x,y,z); return g; };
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
  const ptsCurve = (pts:[number,number][], ww:number) => boxy ? profile(pts, ww*0.98, 0.09, 3) : profileCurve(pts, ww*0.98, 0.11);
  // lower body shell (hood / trunk slopes)
  const low: [number, number][] = boxy
    ? [[-hz, y0 + 0.1], [-hz, yb], [hz - 0.1, yb], [hz, yb - 0.25], [hz, y0 + 0.12]]
    : [[-hz, y0 + 0.16], [-hz - 0.02, yb - 0.3], [-hz + 0.18, yb - 0.08], [-hz + 0.62, yb + 0.03], [s.cabZ - s.cabLen / 2, yb + 0.03], [s.cabZ + s.cabLen / 2 + 0.25, yb + 0.02], [hz - 0.85, yb - 0.03], [hz - 0.3, yb - 0.14], [hz + 0.02, yb - 0.34], [hz, y0 + 0.2], [hz - 0.5, y0 + 0.08], [-hz + 0.5, y0 + 0.08]];
  paint.push(ptsCurve(low, w));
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
  glass.push(boxy ? profile(cab, cabW, 0.05, 2) : profileCurve(cab, cabW, 0.07));
  // roof slab + pillars (paint) so the cabin reads as glass between solid pillars
  const rz0 = cab[1][0], rz1 = cab[2][0];
  paint.push(profileCurve([[rz0 - 0.12, yr - 0.09], [rz0 + 0.15, yr + 0.05], [(rz0+rz1)/2, yr + 0.09], [rz1 - 0.15, yr + 0.05], [rz1 + 0.12, yr - 0.09]], cabW + 0.04, 0.045));
  for (const sx of [-1, 1]) {
    const px = sx * (cabW / 2 - 0.02);
    const pil = (za: number, ya: number, zb: number, yb2: number, th = 0.09) => { const len = Math.hypot(zb - za, yb2 - ya); const g = new THREE.BoxGeometry(0.06, len, th); const a = Math.atan2(zb - za, yb2 - ya); g.rotateX(-a); g.translate(px, (ya + yb2) / 2, (za + zb) / 2); return g; };
    paint.push(pil(cab[0][0], cab[0][1], cab[1][0], cab[1][1], 0.1), pil(cab[3][0], cab[3][1], cab[2][0], cab[2][1], 0.1), pil(s.cabZ + 0.05, yb, s.cabZ + 0.05, yr, 0.07));
  }
  // bumpers, grille, sills, mirrors, handles, wheel arches
  trim.push(capsuleX(0.13, w*0.72, 0, y0 + 0.22, hz + 0.03), capsuleX(0.13, w*0.72, 0, y0 + 0.22, -hz - 0.03), bx(w * 0.9, 0.09, L * 0.55, 0, y0 + 0.06, 0));
  trim.push(ell(w*0.3, 0.13, 0.07, 0, yb - 0.34, hz + 0.02));
  chrome.push(bx(w * 0.5, 0.025, 0.07, 0, yb - 0.22, hz + 0.045), bx(w * 0.5, 0.025, 0.07, 0, yb - 0.4, hz + 0.045));
  for (const sx of [-1, 1]) {
    trim.push(ell(0.11, 0.07, 0.09, sx * (cabW / 2 + 0.12), yb + 0.16, cz1 - 0.35)); // mirrors
    trim.push(bx(0.025, 0.04, 0.2, sx * (w / 2 + 0.005), yb - 0.05, s.cabZ + 0.55), bx(0.025, 0.04, 0.2, sx * (w / 2 + 0.005), yb - 0.05, s.cabZ - 0.55));
    const ax = [s.axle, -s.axle];
    for (const az of ax) {
      trim.push(cy(0.46, 0.46, 0.06, 14, sx * (w / 2 - 0.02), 0.38, az, true));
      const flare = new THREE.TorusGeometry(0.5, 0.05, 6, 18, Math.PI); flare.rotateY(Math.PI / 2); flare.translate(sx * (w / 2 - 0.015), 0.38, az); paint.push(flare); // fender flare over each wheel
      const arch = new THREE.CylinderGeometry(0.47, 0.47, 0.22, 16, 1, true, 0, Math.PI); arch.rotateZ(Math.PI / 2); arch.rotateX(0); arch.translate(sx * (w / 2 - 0.2), 0.38, az); interior.push(arch);
    }
    head.push(ell(0.3, 0.09, 0.1, sx * w * 0.32, yb - 0.24, hz + 0.03, sx * -0.35));
    tail.push(ell(0.3, 0.08, 0.08, sx * w * 0.33, yb - 0.2, -hz - 0.04, sx * 0.25));
    if (!boxy) { // sculpted haunches, shoulder crease, rocker curve — breaks the flat slab side
      paint.push(ell(0.14, 0.3, 0.85, sx * (w/2 - 0.04), y0 + 0.42, -s.axle));
      paint.push(ell(0.12, 0.26, 0.75, sx * (w/2 - 0.05), y0 + 0.4, s.axle));
      const crease=new THREE.CapsuleGeometry(0.02, L*0.52, 4, 8); crease.rotateX(Math.PI/2); crease.translate(sx*(w/2+0.005), yb-0.18, 0); chrome.push(crease);
    }
  }
  if (!boxy) { paint.push(ell(w*0.34, 0.09, hz*0.34, 0, yb + 0.01, hz*0.62)); paint.push(ell(w*0.36, 0.08, 0.32, 0, yb + 0.02, -hz + 0.42)); }
  for (const sx of [-1,1]) chrome.push(cy(0.045,0.05,0.22,10, sx*w*0.32, y0+0.14, -hz-0.12).rotateX(Math.PI/2));
  if (kind === 'sports') { accent.push(bx(w * 0.8, 0.05, 0.42, 0, yb + 0.5, -hz + 0.2), bx(0.06, 0.18, 0.12, -w * 0.3, yb + 0.4, -hz + 0.3), bx(0.06, 0.18, 0.12, w * 0.3, yb + 0.4, -hz + 0.3)); }
  if (kind === 'police') accent.push(bx(w * 1.0, 0.3, 2.2, 0, y0 + 0.55, -0.05));
  if (kind === 'armored') { trim.push(bx(w * 0.9, 0.2, 0.4, 0, yb + 0.25, hz - 0.5), bx(0.6, 0.35, 1.4, 0, yr + 0.18, s.cabZ), cy(0.06, 0.06, 1.6, 6, 0, yr + 0.35, s.cabZ + 1.4, false).rotateX(Math.PI / 2)); }
  if (kind === 'truck') { paint.push(profileCurve([[-3.25,yb],[-3.25,yb+1.9],[-2.9,yb+2.25],[0.7,yb+2.25],[1.05,yb+1.9],[1.05,yb]], w*0.98, 0.09)); trim.push(bx(w * 1.02, 0.15, 4.4, 0, yb + 0.05, -1.1)); chrome.push(cy(0.07, 0.07, 1.5, 8, w * 0.46, yb + 1.1, s.cabZ + 1.1)); }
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
      const dShape = new THREE.Shape(); const dw=dl, dh=yMid-yLo, r=0.14;
      dShape.moveTo(-dw+r,0); dShape.lineTo(-r,0); dShape.quadraticCurveTo(0,0,0,r); dShape.lineTo(0,dh-r); dShape.quadraticCurveTo(0,dh,-r,dh); dShape.lineTo(-dw+r,dh); dShape.quadraticCurveTo(-dw,dh,-dw,dh-r); dShape.lineTo(-dw,r); dShape.quadraticCurveTo(-dw,0,-dw+r,0);
      const dGeo = new THREE.ExtrudeGeometry(dShape,{depth:0.045,bevelEnabled:true,bevelThickness:0.02,bevelSize:0.02,bevelSegments:2,curveSegments:6});
      dGeo.rotateY(Math.PI/2); const lower = new THREE.Mesh(dGeo, dpaint); lower.position.set(-0.022, yLo, 0); lower.castShadow = true;
      const win = new THREE.Mesh(new THREE.SphereGeometry(1,14,10), glassMat); win.scale.set(0.025,(yTop-yMid)/2,dl*0.43); win.position.set(-sx*0.1,(yMid+yTop)/2,-dl/2);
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
  /** Ryan hero look: top bun + loose strands, scar/stubble, dirty off-white shirt details, rolled cuffs, gold watch */
  hero?: boolean;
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

const humanMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0.0, envMapIntensity: 0.5 });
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
let heroBuild = false; // set while humanGeo builds Ryan so Blender parts get his face shape
/** midpoint-subdivide (all attributes averaged) so hero vertex paint/displacement has cm-scale resolution on lofted parts */
function subdivideGeo(g: THREE.BufferGeometry, iter: number): THREE.BufferGeometry {
  let cur = g;
  for (let s = 0; s < iter; s++) {
    const pos = cur.attributes.position; const idx = cur.index ? Array.from(cur.index.array as ArrayLike<number>) : Array.from({ length: pos.count }, (_, i) => i);
    const keys = Object.keys(cur.attributes);
    const data: Record<string, number[]> = {}; for (const k of keys) { const at = cur.attributes[k]; data[k] = []; for (let i = 0; i < at.count; i++) for (let c = 0; c < at.itemSize; c++) data[k].push(at.getComponent(i, c)); } // getComponent is normalized-aware
    const midCache = new Map<string, number>(); let vcount = pos.count;
    const mid = (a: number, b: number) => { const key = a < b ? a + '_' + b : b + '_' + a; const hit = midCache.get(key); if (hit !== undefined) return hit;
      for (const k of keys) { const at = cur.attributes[k], arr = data[k]; for (let c = 0; c < at.itemSize; c++) arr.push((at.getComponent(a, c) + at.getComponent(b, c)) / 2); }
      midCache.set(key, vcount); return vcount++; };
    const out: number[] = [];
    for (let t = 0; t < idx.length; t += 3) { const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]]; const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca); }
    const ng = new THREE.BufferGeometry();
    for (const k of keys) ng.setAttribute(k, new THREE.BufferAttribute(new Float32Array(data[k]), cur.attributes[k].itemSize));
    ng.setIndex(out); cur = ng;
  }
  return cur;
}
function refineFace(g: THREE.BufferGeometry, role: string) {
  if (heroBuild && ['Torso', 'SleeveLong', 'ArmSkin', 'PantsLong'].includes(role)) { const sg = subdivideGeo(g, 2); for (const k of Object.keys(g.attributes)) g.deleteAttribute(k); for (const k of Object.keys(sg.attributes)) g.setAttribute(k, sg.attributes[k]); g.setIndex(sg.index); }
  else if (heroBuild && ['Hand', 'Finger', 'Neck', 'SleeveCuff', 'PantsCuff'].includes(role)) { const sg = subdivideGeo(g, 1); for (const k of Object.keys(g.attributes)) g.deleteAttribute(k); for (const k of Object.keys(sg.attributes)) g.setAttribute(k, sg.attributes[k]); g.setIndex(sg.index); }
  const pos = g.attributes.position as THREE.BufferAttribute;
  const around = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, dz = 0) => { for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); if (Math.sign(x) !== Math.sign(cx) && cx !== 0) continue; pos.setXYZ(i, cx + (x - cx) * sx, cy + (pos.getY(i) - cy) * sy, cz + (pos.getZ(i) - cz) * sz + dz); } };
  if (role === 'HairShort') filterTriangles(g, (x, y, z) => Math.abs(x) > 0.08 && y > 1.635 && y < 1.695 && z > 0.01 && z < 0.045);
  if (role === 'Head' || role === 'Jaw') { for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y < 1.64) { const k = Math.min(1, (1.64 - y) / 0.09); pos.setX(i, pos.getX(i) * (1 - 0.1 * k)); if (pos.getZ(i) > 0.03 && y < 1.6) pos.setZ(i, pos.getZ(i) + 0.003 * k); } } }
  if (role === 'Eye') { around(0.036, 1.6815, 0.077, 0.94, 0.9, 0.94, -0.0015); around(-0.036, 1.6815, 0.077, 0.94, 0.9, 0.94, -0.0015); }
  if (role === 'Iris') { around(0.0362, 1.6815, 0.0883, 1.12, 1.12, 1, 0.0008); around(-0.0362, 1.6815, 0.0883, 1.12, 1.12, 1, 0.0008); }
  if (role === 'Brow') { around(0.04, 1.7118, 0.0885, 1, 0.55, 0.7); around(-0.04, 1.7118, 0.0885, 1, 0.55, 0.7); }
  if (role === 'Lip') around(0, 1.624, 0.085, 1.05, 0.9, 1);
  if (heroBuild) {
    // Ryan: longer narrower face, strong jaw/chin, cheekbones, brow ridge, straighter nose, narrower eyes
    if (role === 'Head' || role === 'Jaw') {
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        if (y > 1.5 && y < 1.82) {
          y = 1.685 + (y - 1.685) * 1.06;               // lengthen face
          x *= y < 1.63 ? 0.88 : y < 1.7 ? 0.93 : 0.92;                    // narrower cheeks/jaw
          if (y < 1.6 && z > 0.02) z += 0.006;           // chin forward
          if (Math.abs(x) > 0.04 && y > 1.65 && y < 1.705 && z > 0.03) { z += 0.004; } // cheekbones
          if (y > 1.7 && y < 1.735 && z > 0.05) z += 0.0035; // brow ridge
          if (Math.abs(x) < 0.02 && y > 1.625 && y < 1.705 && z > 0.06) z += 0.005; // nose bridge/tip
          if (Math.abs(Math.abs(x) - 0.037) < 0.024 && y > 1.665 && y < 1.7 && z > 0.05) z -= 0.004; // deep-set eye sockets
          if (Math.abs(x) > 0.062 && y > 1.71 && y < 1.78) x *= 0.94; // narrower temples / high forehead
          if (Math.abs(x) > 0.04 && y > 1.625 && y < 1.66 && z > 0.03) z -= 0.0025; // cheek hollow under cheekbone
          if (y > 1.56 && y < 1.62 && Math.abs(x) > 0.045) x *= 1.03; // defined jaw angle
        }
        pos.setXYZ(i, x, y, z);
      }
    }
    if (role === 'Eye') { around(0.034, 1.6815, 0.077, 0.95, 0.5, 0.9, -0.002); around(-0.034, 1.6815, 0.077, 0.95, 0.5, 0.9, -0.002); }
    if (role === 'Iris') { around(0.0342, 1.6815, 0.0883, 1.05, 0.85, 1, 0.001); around(-0.0342, 1.6815, 0.0883, 1.05, 0.85, 1, 0.001); }
    if (role === 'Brow') { // thicker, inner ends pulled down (intense)
      for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); pos.setX(i, x * 0.92); pos.setY(i, 1.708 + (pos.getY(i) - 1.7118) * 1.45 - Math.max(0, 0.055 - Math.abs(x)) * 0.09); }
    }
    if (role === 'Lip') around(0, 1.622, 0.085, 1.22, 0.95, 1.05);
    if (role.startsWith('Hair')) { // slicked back tight to skull, high hairline, crown raised toward bun
      for (let i = 0; i < pos.count; i++) { let x = pos.getX(i) * 0.93, y = pos.getY(i), z = pos.getZ(i); if (y > 1.72) { y += 0.022; z -= 0.018; x *= 1.03; } if (z > 0.03 && y < 1.77) { z -= 0.002; y -= 0.006; } if (Math.abs(x) > 0.07 && y < 1.7) z -= 0.01; pos.setXYZ(i, x, y, z); }
    }
    // Ryan shirt body: narrower natural shoulders, tapered waist, soft front wrinkle displacement
    if (role === 'Torso') {
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const shoulderK = Math.max(0, Math.min(1, (y - 1.4) / 0.12));
        x *= 1.38 - 0.10 * shoulderK; z *= 1.18; if (y > 1.455) y -= Math.max(0, Math.abs(x) - 0.07) * 0.16 * shoulderK;          // sloped natural shoulders
        if (y < 1.18) x *= 0.94;                         // waist taper
        if (y < 1.02) { x *= 1.035; z *= 1.05; if (z > 0.04) y -= 0.012 * (1 - Math.abs(x) / 0.18); }              // untucked hem flare, front lower
        if (z > 0.05) z += Math.sin(x * 48 + y * 14) * 0.0032 + Math.sin(y * 30 - Math.abs(x) * 26) * 0.0022 + Math.sin((x + y) * 38) * 0.0016; // drape folds
        if (Math.abs(x) > 0.13 && y < 1.35) x += Math.sign(x) * Math.sin(y * 42) * 0.002;                            // side drape
        pos.setXYZ(i, x, y, z);
      }
    }
    // Rolled sleeves from the lofted Blender sleeve: keep upper arm only, cuff ring moved to just above elbow
    if (role === 'SleeveLong') {
      for (let i = 0; i < pos.count; i++) { let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); const ax = Math.sign(x) * 0.228; x = ax + (x - ax) * 1.07; z *= 1.04; if (y > 1.4) { const k=(y-1.4)/0.12; x = ax + (x-ax)*(1-0.25*k); z *= 1-0.2*k; y -= (y - 1.4) * 0.35; } pos.setXYZ(i, x, y, z); }
      filterTriangles(g, (_x, y) => y < 1.155);
    }
    if (role === 'ArmSkin') filterTriangles(g, (_x, y) => y > 1.452);
    if (role === 'Neck') { for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) * 0.92, 1.52 + (pos.getY(i) - 1.52) * 0.45, pos.getZ(i) * 1.12); }
    if (role === 'PantsLong' || role === 'PantsCuff') { for (let i = 0; i < pos.count; i++) { const x0 = pos.getX(i), cx0 = Math.sign(x0 || 1) * 0.1; pos.setXYZ(i, cx0 + (x0 - cx0) * 1.26, pos.getY(i), pos.getZ(i) * 1.10); } }
    if (role === 'SleeveCuff') {
      for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); pos.setXYZ(i, Math.sign(x) * 0.23 + (x - Math.sign(x) * 0.238) * 0.94, pos.getY(i) + 0.205, pos.getZ(i) * 0.96); }
    }
    if (role === 'Hand' || role === 'Finger') { for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), z = pos.getZ(i); const cx = Math.sign(x) * 0.24; pos.setX(i, cx + (x - cx) * 1.03); pos.setZ(i, 0.045 + (z - 0.045) * 1.04); } }
    // Muscular forearms, slimmer upper arms (skin under the rolled sleeve)
    if (role === 'ArmSkin') {
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); const ax = Math.sign(x) * 0.23;
        const fore = Math.max(0, Math.min(1, (1.17 - y) / 0.08)) * Math.max(0, Math.min(1, (y - 0.92) / 0.06));
        const bulge = 1 + 0.64 * fore * Math.sin(Math.min(1, Math.max(0, (1.17 - y) / 0.25)) * Math.PI);
        const upK = y > 1.4 ? 0.78 : y > 1.2 ? 0.9 : bulge; x = ax + (x - ax) * upK; z *= upK;
        pos.setXYZ(i, x, y, z);
      }
    }
  }

  pos.needsUpdate = true;
  if (heroBuild && ['Head', 'Jaw', 'Torso', 'SleeveLong', 'ArmSkin', 'HairBun'].includes(role)) {
    const ng = toCreasedNormals(g, Math.PI / 2.6);
    for (const k of Object.keys(g.attributes)) g.deleteAttribute(k);
    for (const k of Object.keys(ng.attributes)) g.setAttribute(k, ng.attributes[k]);
    g.setIndex(null);
  } else g.computeVertexNormals();
}
function skinPart(p: { name: string; geo: THREE.BufferGeometry }, bone: string, hex: number): THREE.BufferGeometry {
  const g = p.geo.clone(); const role = p.name.slice(p.name.indexOf('__') + 2); refineFace(g, role); const n = g.attributes.position.count; const src = g.attributes.color as THREE.BufferAttribute | undefined;
  const ao = new Float32Array(n); for (let i = 0; i < n; i++) { ao[i] = src ? src.getX(i) : 1; if (heroBuild && (role === 'Jaw' || role === 'Head')) ao[i] = 0.9 + 0.1 * ao[i]; }
  colorize(g, hex); const c = g.attributes.color as THREE.BufferAttribute; for (let i = 0; i < n; i++) c.setXYZ(i, c.getX(i) * ao[i], c.getY(i) * ao[i], c.getZ(i) * ao[i]);
  if (role.startsWith('Hair')) { const pp = g.attributes.position; for (let i = 0; i < n; i++) { const v = 0.9 + 0.16 * Math.sin(pp.getX(i) * 160 + pp.getY(i) * 70 + pp.getZ(i) * 120); c.setXYZ(i, c.getX(i) * v, c.getY(i) * v, c.getZ(i) * v); } }
  if (heroBuild) { // Ryan detail pass: shirt dirt/wrinkle shading, skin variation, stubble density, hair strand stripes
    const pp = g.attributes.position;
    const hash = (x: number, y: number, z: number) => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return v - Math.floor(v); };
    for (let i = 0; i < n; i++) {
      const x = pp.getX(i), y = pp.getY(i), z = pp.getZ(i); let r = c.getX(i), gg = c.getY(i), b = c.getZ(i);
      if (role === 'Torso' || role === 'SleeveLong' || role === 'SleeveCuff') {
        const fold = 0.90 + 0.08 * Math.sin(x * 48 + y * 14) + 0.05 * Math.sin(y * 30 - Math.abs(x) * 26) + 0.03 * Math.sin((x + y) * 38);
        const blotch = Math.max(0, _vnoise(x * 13, y * 13, z * 13) - 0.55) * 1.1;
        const dirtK = Math.min(0.95, Math.max(0, _vnoise(x * 34 + 9, y * 34, z * 34) - 0.50) * (y < 1.25 ? 2.0 : 1.25) + blotch * (y < 1.3 ? 0.8 : 0.45));
        r = r * fold * (1 - dirtK * 0.55) + dirtK * 0.05; gg = gg * fold * (1 - dirtK * 0.6) + dirtK * 0.04; b = b * fold * (1 - dirtK * 0.65) + dirtK * 0.025;
        if (role === 'Torso' && z > 0.07 && y < 1.41 && y > 0.96) { const pk = Math.abs(x) < 0.011 ? 0.9 : Math.abs(Math.abs(x) - 0.013) < 0.0018 ? 0.78 : 1; r *= pk; gg *= pk; b *= pk; }
      } else if (role === 'Head' || role === 'Jaw' || role === 'Neck' || role === 'ArmSkin' || role === 'Hand' || role === 'Finger') {
        const v = 0.97 + 0.05 * _vnoise(x * 90, y * 90, z * 90);
        r *= v; gg *= v; b *= v;
        // stubble: jaw/chin/upper-lip zone darkened with noisy density (not a flat patch)
        const jawZone = role === 'Jaw' && y < 1.63;
        const lipZone = y > 1.632 && y < 1.648 && Math.abs(x) < 0.032 && z > 0.06;
        // socket + cheek shading for deep-set intense eyes
        if ((role === 'Head') && z > 0.05 && y > 1.665 && y < 1.715 && Math.abs(Math.abs(x) - 0.034) < 0.028) { const k = 0.82; r*=k; gg*=k; b*=k; }
        if ((role === 'Head' || role === 'Jaw') && z > 0.04 && y > 1.6 && y < 1.66 && Math.abs(x) > 0.045) { const k = 0.9; r*=k; gg*=k; b*=k; }
        if ((jawZone || lipZone) && z > -0.02) {
          const dens = (lipZone ? 0.55 : 0.42) * (0.55 + 0.45 * hash(Math.round(x * 300), Math.round(y * 300), 3));
          r = r * (1 - dens) + 0.012 * dens; gg = gg * (1 - dens) + 0.008 * dens; b = b * (1 - dens) + 0.005 * dens;
        }
      } else if (role === 'PantsLong' || role === 'PantsCuff') {
        const weave = 0.92 + 0.08 * Math.sin(x * 700) * Math.sin(y * 700); r *= weave; gg *= weave; b *= weave;
        if (z > 0.02 && y > 0.88 && y < 1.02 && Math.abs(Math.abs(x) - 0.145) < 0.004) { r *= 0.55; gg *= 0.55; b *= 0.6; } // front pocket seam
        const fade = z > 0.03 ? 0.16 * Math.exp(-0.5 * (((Math.abs(x) - 0.1) / 0.055) ** 2 + ((y - 0.72) / 0.22) ** 2)) : 0;
        const dirt = y < 0.18 ? 0.25 * _vnoise(x * 45, y * 45, 2) : 0;
        r = r * (1 + fade) * (1 - dirt) + fade * 0.10; gg = gg * (1 + fade) * (1 - dirt) + fade * 0.11; b = b * (1 + fade * 0.7) * (1 - dirt) + fade * 0.10;
      } else if (role.startsWith('Hair')) {
        const stripe = 0.82 + 0.3 * Math.max(0, Math.sin(x * 260 + y * 40 - z * 90));
        r *= stripe; gg *= stripe; b *= stripe * 1.15;
      }
      c.setXYZ(i, r, gg, b);
    }
  }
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


// ---- Ryan hero head: high-segment parametric sculpt (analytic landmark displacement + painted
// vertex detail: stubble speckle, moustache, lip colour, socket/frown shading, scar). Same bones
// as the Blender head (head/jaw/lids/brows) so blink/talk/brow animation is unchanged.
const _g2 = (x: number, y: number, cx: number, cy: number, sx: number, sy: number) => Math.exp(-0.5 * (((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2));
const _hash = (x: number, y: number, z: number) => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return v - Math.floor(v); };
/** smooth trilinear value noise (no cell checkerboard in vertex paint) */
const _vnoise = (x: number, y: number, z: number) => { const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); let xf = x - xi, yf = y - yi, zf = z - zi; xf = xf * xf * (3 - 2 * xf); yf = yf * yf * (3 - 2 * yf); zf = zf * zf * (3 - 2 * zf);
  const L = (a: number, b: number, t: number) => a + (b - a) * t;
  return L(L(L(_hash(xi, yi, zi), _hash(xi + 1, yi, zi), xf), L(_hash(xi, yi + 1, zi), _hash(xi + 1, yi + 1, zi), xf), yf), L(L(_hash(xi, yi, zi + 1), _hash(xi + 1, yi, zi + 1), xf), L(_hash(xi, yi + 1, zi + 1), _hash(xi + 1, yi + 1, zi + 1), xf), yf), zf); };
// Ryan face albedo grid (156x201 RGB) projected from the user-supplied reference portrait,
// baked into hero head vertex colours so close-up likeness carries real skin/brow/eye/stubble detail.
const RYAN_FACE_B64 =
  'OERKKjU6HiYrGR4jEBIYBQYLBwoOBwwPBQkOBwoQEBQaDxIZERQZERIXCwwOAgMDAQIEAgMFAwQGBQUHBQUHAgIDAwMFBAIFBwUI' +
  'CwoMCQkLCQkJDAwMDQ0NDAsLCwoJERAOHRsZIh0dJR4cJx0aJBoYJh0ZKyQeNS4mNSwkLCYdIRwSIxwSKSAXKR4WKR4XKiAaKyIc' +
  'Jh4ZIBkSIBkUJR0ZKiMeKiMdJyAbKCEdJh4aJBsYHxcSHhURHBQRHRQUGxcUIh0aKCMgJiEeIx8bHxkVHxgUHBYQHhUOHRQOHhcR' +
  'Jh4aIhkVHhYRIRkSIBcQGhAKFg0HFQwIFhAKGRENFxEMFxINGhUOGxYQFg4LEAoGDgsHDwwIEhINERINDQ4JDg8KDA0IBQUBAgIA' +
  'AgIABQUDAgIAAgIACwsKDw8OBgYFAgICBgYGEhISDAwNBQUGAAABAAACAgIEAAABAAABCQkLEBAVEhIYFhUaEhEXFRQZGRgdDQwQ' +
  'BwYLAgEGBAQHCgkOCgkOCgkOBAQJAwQIAQIGAAAEAAEFAwQIBQYKCQoOAwQIAQIGAAAFAgMHAAEGAQIGAQIGBwcLCwsNFRUXDg4R' +
  'CwwOBgoLAwYHDQ8QGRkbCQkLOURKLDU6HSMnFRkdDxEYBQcNBggNBwkNBwkNBQYKDQ8UEBIYEBIXEBEVDQ4SBQYJAgIEAQEDAwMF' +
  'BgYIBwcJCAgICAgJBwcHCQgKDAsMDQsMDw8OEREREREREhEREQ8NFRAPHBYWHRcXIBgWJBsWJx0YKSEaLiYfLycgKiIbIxsVHhgQ' +
  'IBkSJhwWJhsWKR0YLCEcLiIcJhsWIhgQIhkRIxoVJh0WKR8YJx0WKB0YKyAbKiAbJx0ZJhsYIxkVHxQRHRYRHxcUJB0aLCUiLyci' +
  'LCIeKR4aKh4ZKBsWJRgSIhYPKh4XLyMbKyEYLiIZKR4VIxkPIRYNIhcQIhgQIRYQJBkSJBoUJxsVJhwXHhUPFw8JFA4HFhILFhQN' +
  'Dw4JCwsGCQkFCQoFBQYBAwMBAwMBBgYEBAMCBQIEDAoMCwoMBAIFAwEECQcJDg0OBgUHAAACAAACBAIGAwEGAAABAgEDCwkMDw0Q' +
  'FREVFA8UEhAVGBcaFhUZBwcKAwMGAwMGCgoMDQ0PCgoNCQkMBAMGAwIGAAABAAACAwIHBQUKBgULBwcNAQEHAAAEAAEDAQIEAAED' +
  'AQIFAgMHBQYKCAkNDxAVCAkMCgsOBwkLBAUJDA0QGRodDA0PMDg/HyUqFhsfFRccEhQbBwgQBQYMCQoOCQoOBAUJBgcLDA0RDg8U' +
  'DQ4SDxAVCQoOAgIEAgIEBAQGAgIEBAQGCAgICgoKDAwMDw8QEhESEQ8QERAOFRQSFRQSFhUUFBAOFxEPHBUUHRUUIRgVKiEbMCUf' +
  'MCYfKiIbKB8YJh0XJx0YKSAaKR8ZKh0YJxoVKBsWKR0YKh0XKx4XKR0VKx8XLyIbMSMcLiAZLB8YLiAZLB8YLB8ZMSQeNCciNSkk' +
  'LiEdJhsXIxgVIRcSKB8aMykjNSgjOColOiokOikiNiUfMB8XLh0UNicdPS8jQTMmQTMnOSofMyQaNygfNSUdMCAZNiYeOCghOCYf' +
  'NSUeKh4YIBYNHRUMGhUMGBYOEhALDgwHCgkFBgYBBgYBBgUCBAQCCAgHCAcIBgQFCggJCQcJAwEDAgACBwUGBgUGAAAAAAAABAIF' +
  'AwEFBAEFAgEECAYJDAoNDgsPEg8SEA0QERAUGBgaDAwOAwMEAgIECgoLDg4QCwsNCgsMBQUGBAMFAQABAAAAAQAFBQQJBAQJBwcM' +
  'BQUKAAAFAAAFAAIDAAECAgIFAgMGAgMHBQYKCwwQDg8VBwgNAwQJAgMGAwMICQkNHR0fDw8SIigwFRofFRccEhUZEhIZDAsUBQYL' +
  'CgsPCgsPBQYKAwQIBgcLDA0RDxAVDxAVCgoOAgIEAQACAwQGAwMFAQECBAQEBwcHDAwMEBEQFBIUGBUUGRcUGhgVHRwZHBoXGxcU' +
  'HRgUIhkXIxkXJx0ZLiMdMygiMicgKiAZKx8YMSQdOi4mPzIqOCojNSUfNCQeNCQeMCEaLB0VLh4VLh4VMCEYNSUdOSggOSggOCgf' +
  'OiohNyggMSMaNCYeOiwlPjEqPTApNSchLyEbLCAaKh4YMSQcNicgQzQsTz01TTkyTTkxTDgvSTUqRDIlSDQnUT4xV0M3W0g8UkA1' +
  'TDkvTDguRDEoQS4lRjMqRDEpRTMrPSwlLiAXJhsSIRkQIBkSGRQOFA4KEAwJCQYDCAYDCQcFBQQCBgUFCQgJBgQFBgQEBwQFAwAB' +
  'AgABBgQFBAIDAAAAAQAABQQFBAMEAwIEBwYICAgJCAgJDAsNCgkKDQsNFRQWEhIVBwcJAQEDBgYIEBARDg4QDg4QCQkLAgEEAAAC' +
  'AAAAAAABBQQIBgULCQgNBwYLAQEFAAEGAwQIAAEEAAEDAgMFAgMGAQIGAgMHCAkNCQoPCAkOAQMHAAEEAgMHCgoOHh4hDAwPHyIp' +
  'FhgeGRkfFxYcFhUbEA4WBgYLCQoODg8UCQoOAwQIAQIGBAUJDA0RDg8UDQ0QBgYIAAACAAACAwMFAQECAwMDCAgIDg4OEhISFhQS' +
  'GxcUIh4aIyAcIB4ZHRoVHxwWJh8bJx4bKh8dMCMgNiklPC8qOy8oNichNSYfOyojRDMrSjgwQTAnPCghPSojPiwjOigeNiIYNyMZ' +
  'OCMZOSUaPSgeQS4iQC8jQC4jQTAlPy8jOyohOCcdNiYdOioiOyoiOioiNycfNycfNyggPS4kQzMpSjguV0M5XUg+WUI4XUU5Zk1B' +
  'ZU0/XEQ2XUQ2Zk4/blVJc1tPa1NGX0Y7WUE2UzsxVz40Vz83VT41TzszQTAmNiYdLyEYKh8YIxsVHBIOGA8MEAkHDgkHEQ0LCgcG' +
  'BwUFCggJCgkJBwUFCAcHBAMDAQAABAIDBAMDBAIDAwECBQQEBgQECAgICAgIBQUFCAgHBgYGCAcIDw4PEBARCgoLBQUHAgIEDAwO' +
  'EBASERESDQ0OBQUGAAAAAAAAAQACBAIFBQUHCAcLCQcNAgEGAAAEAgMIAgMIAAEEAgMGAQIFAAEEAgMHAwQIBAUJAgMIBgcMAQIG' +
  'AAADAAEFDw8UGxsdCAgKFxgeEhIZGRgdFxYaFBAYFBAYDQsQBwgMDxAVDxAVBQYKAAEFAQIGBQYKDA0RDg4SCgoNAQEEAAABAQED' +
  'AwMFBwcHDAwMERERFRUWGhgXHhsYJSAcJSIdIR8ZHxsVIh0XKiMeMCUhMiUiNykmPjEuQTMwPzAqOyskOyojPyslQzAnRjIoQy8k' +
  'QishRS8jSjImSDEkRC4hSDAjSS8iSC8hSzIkTjUoTDYnSzQnTTcqTTkrSjUpQS4iPiofPiofPyshPywiPisgPCkePywhSTYpTzsv' +
  'VT8zWkM3alBEcFVJb1JEdVdKeVxNd1pKcFJAbU4+dFRFgmJUhGRXeVpPcVRIcVNJbU9Db1FGa09EZEs/XEU6Uj0xQjEkNyYeMSEb' +
  'KRsXIRQQFwsIFgwJGhQQFg8ODAgGCQYFCwkHCQgFDQsJCwoHBQMBBgMCBgMCCAcEBwYECAYEDQsJDQsJBwYEBgYDBQUDBQUECwsK' +
  'DAwMBwcHBgYGAwMDBgYGDw8PERERDg4PBgYGAAAAAAAAAAAABAIFBwYJBQUHBwcKBAMIAAAFAgIHAQIGAAADAAEFAgMHAAAEAAEF' +
  'BAYKBwkNBQYKAQIGAwMHAAADAAABAQIGEA8UEREUAwMFDg8WEBEXGRgdFhQZFREZEA0VDgwSCwsPDg8UERIXCgsPAwQIAAEFBAUJ' +
  'CwwQDQ4SDA0PBgYIAQEDBAQGAwMFBQUGDAwMEREQGRkaIR8eJSIfJyIeIR4ZIR0YJSEbJSAaKSIdMichNCciOCkmPzIwQDEuPCsm' +
  'OSchPCgiQy8mRTAlRCwiRCwgSjEiTzQmVjsuWD0vWDwuVzoqVzgqWDkpWDkpVTgpUTUmUTYnVTorVz0wVTsuUTkrUzsuUTkrTTQn' +
  'TDQnSzMmRS8hSTEjTzkqVj4wXUI1ZUk6cVNEfV1Pgl9Rf1tMgl9NimdTiWVRhF5NgFlJiWBSjGRXh2JVhWJUimdahmJVgV1RfVpP' +
  'cVJFb1JFaU9CXEU4SjMpPScgOSUfMB4ZIRINHA4KHxURHRURFA4LDgoHDwwIEAwJDQkGDwsIDAgFDQoHDQkGDAgFDAgFDQoGEA0J' +
  'DgoGDAoGBgQBBQQBCQkGCQkHBQUEAgEBBAQDBAQECQkKDAwMDAwMBQUFAAAAAAAAAAAAAwIDBgQFBwYHBgYHAwMFAAADAgEFAgIH' +
  'AAADAAADAgMHAAEFAAEFBgcLCAoOCAoOBAUIAAEFAAACAAABAAABAwMHDAsQCgoMAwMFCwwREhIXGxofGRccGBYbDw0UCQgOCgoP' +
  'DxAWEBEWCgsPBAUJAAAEAAEFCQoODQ4RCQoNCgoNCAgKAgIEAgIEBwcIDg4OEhISFxcYHh0cIh8cJCEcIR4ZIB4ZJSQeKSUeKyUf' +
  'LiQfMCQfMSQhNSglNSckNCQfNSMcOSUdRC8jSDAjRSwgSzEiUjUmVzkpXj8wZEMzZkQ0akk3bks6bko4akU0aUU1ZEIyZEMzZ0U3' +
  'ako6aUo7a00+bU9AaUs9YEI1VzorVjkqVjkpWTwsYkU1Z0o5bU09dFNCf1pMiGJSjWZVjmZTjmdSlmxXl2xXl2tWmGtYl2hXk2VW' +
  'jmRVimJSjWRVj2dYjGNWh15Sd1JEdFJDd1hKcVRFYkU7TzQpSC8kPiggMB0WJxcQKBwXIhgSHRUQFg0KFA0JFQ0KEAoGEAkGEQsI' +
  'EgwIFQ4KFQ4KEgsIEQoGEQsGFQ4IEg0ICwgDCggECgkGCAcEAwMBAgEABAQDBwcHBwcIBAQEAwMDAAAAAAAAAAAAAwMDAwICCAYH' +
  'BwYHAgECAAABAQEDAgIFAAADAAABAAAEAgMIAgIHBgcMCAkNBwgMBAUJAAABAAAAAAAAAAABAAACBQUJDAsPCAgLCAgKCg0RERQY' +
  'GxsgFhUaGBYbFBIYCQkOCgoPCwwRERIYCwwQAwUJAAADAAACAQIGCQoNCwwPCQkMCwsNBAQGAwMFBgYGCgoKDg0NDw8QFRUSGBYR' +
  'HBoVHhwYGhkUGxsVIB0XIRwXJBwXKyIdLiMfLiIfLCEdMiMdNiQdOyceQSseRi4gTTIjVjopXj4rZUMybEo3b0w5cEw5dlE+eVI/' +
  'dU06dUw5eFA+fVVDfFVDelVEfVhIfFhIfVlJeFREdFFCclBAakY3bUs6dFFAeFZEelpGflxJg15Mi2RRkmlYmW1bm25bm21Yn3Fb' +
  'n3BZnm5YonBbpXNfom5cn2taoXBfnnBgmm1dk2hXj2JTi15QgFdIelVFgV1Of1xOcFBDXT8yVzouUDUpQishMyEZNicfLCAZIRcP' +
  'HBIMFw4IGA8KGhEMFg0IFg0IFg4JHBQOHxcSHRUPGA8JGQ8JGxEKFAwHDwoFDwkGCgYDCAUCBgQCBwYFCQkICwsKCAgHAQEAAAAA' +
  'AAAAAQEAAgIBBAQCBgUFCQcIBgQFAQEBAQECBAQFAgIEAAABAAEDAgMHAwQJCAgNCQkPBAUKAwQIAAACAAAAAAAAAAAAAAAAAAAE' +
  'CAcMCgoOBgYJCAgKCg8SERYZGxsfEhEWERAWFRUZDg4UCgsPCgsPEBEWDxAVCAkMAgMHAAAEAAAEAwUJCwwPDAwNCAgKBwcJBQUH' +
  'AwMEAwMDBgYGCAgJCwsKERANFhURGRkVFxcRFRUPFhUPGhUQHRcSJBwZJRwZIxkXJRkWLB4YNSQcOiUbRC4fUDcoWTwsXkEvbEs2' +
  'dVI+d1I+fFVBfVVAfFI+f1RAfVE9gFRAh1tJh1xKg1hGhVtKiWBPiWBQh15OhV1NglpLg1xMhl5OiWNRkmxZmXJfmnRgmXJenHNg' +
  'oXZjpnlnpndlp3dkqHdirHxlsH5nsX5nsHplsn1osHhlrndmsXxqrH1rrH1rp3dmn3BenG1dmGxbkGhWiF9PhmBQd1REZ0Y2Y0Q1' +
  'XUEzUjosRDElPi4jNiceJxwVIxkSHRINHRIOIRgSHBEMGhALHxYQJBoVIxkVIxkSIhcPJRoSIxgQGxELGREMFQ0KDwkGDgkFDgoH' +
  'DQsIDQwKCQkHBwcFAgIAAQEAAwMBAwQBAgIAAwQCBgUFBgQFBQMEBQUFAwMDAQEDAAAAAAAAAAEDAwQGBwgNCAkOCQkOBAUJAAAD' +
  'AAABAAAAAAABAAAAAAAAAQEFBwcLBQQJBQQHCgoMBwwPFRcaHB0fEhIWDQwREBAVDg4UCQoOCgsPCQoPDQ4SCwsRBggMAQIGAAAE' +
  'AwQIDA0PDw8RCgoMBQUHBQUGAQEBAQEBAgIBAwMDBwcHBwgFCwwJDxAMDg8LFBQPFhQQGBIPGxYSHhYVHhUUHxYUIxcSLB0XNCMb' +
  'PykeTzYnWTwsYEEwakk1eFM+f1dCiV9LimJNhltFg1dBhlhCiFpEjF5Jj2BNjF5LjV5NlmhWmmxam25cl2pZlGhXk2hXmm1dnXBf' +
  'nHBeoXZkqH5rrIJurYNvsINvsYRvtIVxsIBsrn1ps4BrtYFqtIBpt4Jstn9quYFrt39puIBtt4FvtYJvt4Rys4BvsX9tsoFvs4Jx' +
  'p3lolGdWiV9OgVpJd1RAbUw6ZUg3W0AyUTksQS4iOSgdMiEYKx4XJRgSJRgSLB8aKBsWIRQOJRgSKRwWJxoUKBsVLB8YLyAZKx0V' +
  'KBsVJBgSIBQQGxEOGhEOGBANEg0KDwsJCwoHCQcEBAMBBAQCBAQCBQUDBQUDCAkGCgkICQcGBgQEAwMDAAAAAAAAAAAAAAABBAUF' +
  'BQYHBgcLBwcMAwMIAAADAAACAAACAAAAAAAAAAAAAAACBQUJBQYKAwIICAcLCgoNCAoNEREVHBwfFRQYDgwSCQgOCAgOBQYKBwkO' +
  'BgcOBwgPCQkQCgsRCAgNAgIGAgIECgsNEBASDQ0OBgYGBgYGBAQEBQUFAwMDAgIBBAQCAwYBBQcDCAoGCwsJEA8NEhAPEQ0OFxAS' +
  'GxQUGhEQHRQQJhsWMyIbPSkfSjMmVTkpWjspZEIwc086f1VAiVxIk2dRkWVQiVtFiltCjV5GjV1FjV1FkWBMmmlUn25aoXFdpHFg' +
  'qXdnp3hopHRjoXBfpXVlqHhop3dnqXlorn9ttIRwu4x4vo96uIlzuYp0tINvsn5suINxuINvuYNvvIdyvYZyvIZwuoNuu4Ruu4Vy' +
  'vIZ1u4RztoFwtYFvuIRyuIRysHxqqHRjl2lWjWRQjWZRgVtIbEo3X0ExWT0vSzIkQioeQCshNyMbLhsWKhoSMyEbMyEbLhwWLx4X' +
  'NCMbMB8XMSAYNiUcOCcfOScfNSEbMh4YLhsWKRYUJhcVIhUUHREPGBAOFA0KEAwIDAcECAQCBwYCBwYCBwcECAkGCgkHBwQCAQAA' +
  'AAAAAAAAAAABAgIDBQQEBwYECAYGBAMHAAAEAAACAAABAAACAAACAAACAAACAAACAAAEBQMJAgIGBQQJCQgMBQQJCAkLDxASHBwe' +
  'FBIXDQwRBwYOBgYOBgcMAwQKBQYOCQoSDAwVCQkQCgoQBQYKAgMFBAUHCAgKCgoLCgoKCAgJCQkJCwsLCgoJBgYEAQIAAgQBAwUC' +
  'BgcECQkHDw4MDw4MDwsKFg8PFxEQGxIPIRcSLyIcOikhRDElUDcpVTgoXT4rbEk1dk87glZBjl9LkWNNkWNNj15KkWJJkGBJk2JL' +
  'mGZPn21XpnReqnhkpnRfqHZjtYRws4JwsH9ss4JvsoFutYRzt4Z1toV0uIZ1uop3v499vo98t4hytodxuIdztIBuuIRxu4ZyuoVx' +
  'vIZzv4l1vohzuIJtuIJsuoNwvYV1v4h3vYd1vYZ1u4VztoFutYButoFvqHdlk2dSjmVQjmdTfFdEakk3ZUU3Wz8xSjEjSDElRC8l' +
  'OSMdMh4XNB8ZNyIcNSEaOCQcOycfOCQbOCUbOiYcPSkfQS4jQCsjPighOiUfNB8bMR0ZKxsYJRYSIBQRIBUSHRQQGQ8NEQoHDwoH' +
  'DQoHCwkFBwYCCAUCBQIAAQAAAQEBAAEDBQYIBgcJBggIBwcGBgUFAQEEAAACAAABAAAAAAABAAAAAAAAAQEDAwMFBQUHBAQGAwMF' +
  'BgYIBgYIBAQGCAkLEBASHh4hGBccDw4VBwcOBAUMBQYLAQIHAwMKCAgQDAwVCAgPBwcNBQYJBAUHAwQGBAQGCQkKCQkJBQUGAgIC' +
  'BAQEBwcGBgYEAwMBAQEBAwQECAgGDAsJDw0LDgsIEg4MGxURHRgUIRkVJRsWMyUeQzQqTDgrUTgpWzwsZkMxcEs3gFZCkGRPnG1Y' +
  'mGhSl2dRmGdRlmZOmWdQnWtTn21VpnRcrHpksH5nrX1msoFquIdxt4ZyuYh0uop1toVytoZ0vIx8wpKBxZaExJaCwJF+uYp2uYp2' +
  'u4x3u4p2toNvtoFvvId0vol1u4ZyvIZywIp1uoRvuYNtvYVyvIVywIh2v4h2u4RyuINvuINvuINwtYBtqnhlnG1ZkmdTlmxYimNQ' +
  'eFVDako6ZUY4VjsuSzIlTTQpSC8nQCchPSUfQCghPiYfPSUcPygdQywhQSofPygcQywfSjMmTTQpTTIpSi8pQigjPCYgOCMdMh8a' +
  'LhwYKRgVJRYSJBYSHxQPGxIPEg4JDQoFCwgDCwcDCAUCBgUEBwcHBQYIBwoMCAoMBwgKBQYGBAQEBAQGAwMFAgIEAAACAAABAAAC' +
  'AQEDAwMFBgYIBgYIBAQGBgYIBQUHAQEDAAABCw0QDw8SHh4hIB8kFBIZCAcOAwQLCQoPBAUKAAAGAQEJCQkSDA0UCQoPBQYJAQIE' +
  'AwMFAQEDAwMEAgICAQEBAAAAAAAAAgIBAwMBAgEABAIEBAMFBwUFCwkGDQoHEg4KGRQPGxYPHxoUJR0XKiAaPC8mUD81UjwxVTos' +
  'XDssa0U0eVI/jWNOl2hTmWlUmWhSnWxUm2pSmmlSnWtUoW5WoW5Wp3RcrHpjrn1ltoVtuYdwuolyvIt1uopzu4t0vIx3u4x5wZKC' +
  'xpiGx5mHx5mGw5SBvo98vo98wJB9v418toNxtH9tvYh0wIt3v4p2vYZyvohyuYNtuINsu4NvuYFuu4Nxu4Nxtn9st4Fut4JutX9s' +
  'rHhkpnJeoXBbm21ZmWxZkWhVg1xLbUs6Y0IzXkEzVDgqUjYqUTQrTDAoSCsjRioiSCwjSSwhSCsgTDAlTTElSzEiTDEiUjUoVzou' +
  'VzowVTcuTjEnSS4lRSwiQSkhPychOSEdMh0YLBkUJxgRIhcRGxELEg0IEAwGDwsIDAkHCAcFBwcHBQYIBAgLBAgKAwYIAwQGAQID' +
  'AwMFAgIEAQEEAwMFBAQGAwMFBAQGBAQGAwMFAQEDAgIEBAQGBAQHAQEDAAAADhAUDQ0PGRkcHBsgFBIZDAwSBQYMCAkOBgcMAAAG' +
  'AAAHBQUNDAwSCwwRCgsPAwQGAgIDAQECAgIDAQEBAgICAAAAAAAAAwMCBQUCBAQDBwUGCAUGDAkIEg4MFxIOHBcSGxYPHhoQJSAY' +
  'MCYeNSkiRTUsUT40UjouVTgpYz8vd1A9hltIkWZQl2dRmmlUnWtUnm1WnGpSnmxVpHFZpXFZpnJarHhgrHpjsoBouYdvuohxwZB5' +
  'w5N8vo52wJB4xZaBxJiFxpqIw5aFxJaExJaFxJaDwZN/vY56v499v416uoVztoFvu4ZyvYh0vol1wIl1wYp1vYdwuoRuu4Nwu4Jw' +
  'vIJwvYNxuIFus31qsnxprHZkom1ZoGxYo3BcoG9blmZTkWVShl1Lck07ZkIyZEQ1YkI0XD8yXD0zWToxVDUqTS4jTCwhUDIlUDIl' +
  'UTMmVDYnVDYoVDUmVzgpXTwvXz4wWzovVjYpVDYqUTUoTTElSy4lSCojQikhOiIbMR0WKRoSIxYOHRIKFQ0GEg0HEQwJDAoHCQkI' +
  'BwgJBggKBgkMBQcKBAUHBAUGBQUGAwMEAwMEBAQFBQUGBAQFBAQFAwMEAQECAQECBQUGBAQFAQECAAABAAAADA4QBwgKDQwPEhEX' +
  'DQwSCwsRBAUMAgMIAgMIAAAFAAAFAAAIBgYMCAkOCQoOCQoMDA0PDAwNBgYHBgYGCQkJBgYGAwMDAwMCAwMBCAcFCwcGDQkIGBIQ' +
  'Ix4bIx4bIBsXJSAaLCceLygfMyohOSwkRDUqTDgsTzYoWzwsbUk2gFZCiltJkmRPnm1XonBapHFao3FaoW9XqHRdqXVdqHRcqnZe' +
  'rnpjrXpks4Fqt4VuvYt0wpB6wZB6wJB5xpeAyJmEyp2LyJyLxpqJyJyKx5uJx5eHwpKBuot4uYl3v416vId1uoVzvol1vIdzvIZz' +
  'u4RxwIl0v4lzuoRuuoFtuX9tuX9tu4BuuIFutX5rt4Bts3xppnBcqHJerHdlrXlnoW9cmWpXjGJPelRBbkk3ZkMzY0IyY0EzYkA1' +
  'YD4zWjksUzIlUC8hUzIkUzIkVTUlWzorXj0sXz4uY0AwZ0M0aEQ1ZD8xXz0vYEAxXD4vWTsuVzgsUDImTTElRiwjPykgNyQaKxsS' +
  'IxULHRAIGhAIGBALFA4KDwwKCwsKCgoMCgsNCAkLBgcIBwcHBwcHBgYGBQUFBAQDAgICAwMCAQEBAAAAAgICBAQFBAQEAgICAAAA' +
  'AAAAAAAABggLBAQHBwYJDg0SCQgOBQULAgMKAAEGAAAFAAAHAAAFAAAGBAQLBQULAgMHAwQGCQkLDAwOCgoLBgYGBgYGBgYGCAgI' +
  'BgYEBQQCCgkGEAwJGRQQJiEdKSMfJR8bKiQfMCkjLicfLCQcMScfOCsiQzQoSzYpUjcpYkAxd1E/hVlFjl5KmWhTo3FbpnJcpHBZ' +
  'o29YqXVdrHdgqHNbp3JarHZdtYBos4BpsH5ntoRtuohxvox2wpF9x5eCx5eDzZyIzZ+NyJ2MxZuKxpuKyJyKx5mIxJaEvY18uYl3' +
  'u4l3uIRyuYRyvYh0uINvuIJut4FtvIVwvIZwtoBquIBquH9puYBrtn1ot31pt39quIJstoBqsHlksHhksXlnsHloqHRjnmxajmBP' +
  'hFpIfFRBck07aUY1aEQ1aEM3Z0I1Xz0uWTYnVzQkWzgnWzgoXjwqZ0Mzakg1a0Y2bUg3cEs6cU08bUg4aEQ0aUY2ZkY0ZEQzYEAy' +
  'WDkrUTUmTTIlSzMnQy4iOCUbLh0RJRYMHhEJGQ8IFQ0IEAoGCwgGCgoJCwsLCgoKCAgICQkJBgYGBQUGBQUFBAQEBAQEBQUFAwMD' +
  'AgICAwMDAgICAAAAAAAAAAAAAAAAAAAABAYJBAQGBAMGCAcLCQkOBAQLAgMKAwUJAgMIAAAIAAAEAAAGBAQKBQYKAAADAAAAAAAC' +
  'AgIDBgYHBwcHBQUFBQUFCQkJCwsKCwoIERAMIBoVKCEcKSIdKSIcKiMeLiYhKSMdKiMcLyYfOC4lQTUqSTksTzosWj4xbUs7glpK' +
  'i19Nl2ZRoG1YpG9ZpHBapnJbpnJaq3VeqnRdqXNbrHZesHlgtoBosoBpsX9ptYNtuIZxwY98xpaDzZyJzZyJy5yKzqKQzqSSy6GQ' +
  'zaGQz6KRzaCOxpiGwpKBuol3uIZ0uYRyuoVyuIRwtoFtuYNvuYNvvYdyu4VvtH1nsnlktXlmtnxotXpnt35ptHpmsHhjsnplsXpl' +
  'rXdirnRjq3JgqnNiom9clGVTh1tKgFdDfFVBdVA9cU08cU0+cUw9bEg4ZUAwYz4sZ0IxaUQyakYzcEw6ck89ck09c049dE49dU8+' +
  'cUs6bEg2bEk4ako3aEk2ZUg1Y0Q0Wj4sVDgpUDcoSjIkQCoeOSQYMh8VJxgPHxQKGxEJFA0IEAsHDAoHCgoICgkHBwcFCgoICgoK' +
  'CgoKCQkJBwcHCAgICQkJBQUFBAQEAgICAAAAAAAAAAAAAAAAAAAAAAAAAgMGBgYIBgYJBAQIBgUKAwIKAgMKBggMBgYMAAAIAAAF' +
  'AAAFAAAEAQEHAAAEAAAAAAABAAABBQUGCwsKDQ0NCwsLDAwLEBAPFhYSHx0ZKSEaLCMcKSEaKyQeKCEbJh4ZJyEaNi4nPDQuRDoy' +
  'SDowTDsvVT8yZko7eVZFh19Nj2JOnWxWpXFcpnBbqHRcqnVernpjrnhjqnRcq3VcrXZesnpksn1msoBrtoRut4Ryvox3wpF+xJOC' +
  'zZyKzZyLzJ2Lz6OR0KeX1KiZ2Kuc1amZ1aeYzJ2MwZGBvIt6uoh2vId1uoVzu4ZyuINvuYNwv4h1vYdytX9qsnxmsHdisnZjrXNf' +
  'rXNftXxnsXdjqnJcsXhjsXhkrXdiq3FgqnBeqHBeqHNioG5ckGJRhlpIf1dDeVM/dlA+dVA/dVA/dVA/bkk3a0UzbUk1cU05cEw3' +
  'c087dVA/c04/dE4/dk9AeFJBeVJCdE8+c1A/dFNAclM/a045aEw2Y0gzXUEvVTsrTTUnRS4hQCkeOyUaMh8VKRwQIhgNGhEKFQ0I' +
  'DgoHDAkGCQYDCQUCCggFCwsKCgoKCQkJBwcHBwYHBwcHAgICAwMDAgECAAAAAAEBAgICAgICAAAAAAAAAQMFAgMFBgYIBAUIBgYL' +
  'BgYNBAQMBQULBQQLAAAFAAAFAQEGAAADAAACAAACAAAAAAAAAAAAAgEBCgkIFhUSGhkWFxcSFxYSIiEdJiMeJyAaKSAbLCQeJyAc' +
  'IBkUIxsWLiUfPDIrPjMsRTgwSjkvUTwwYEY4clNCgVtKg1lEjF5JnWxVqHReq3Vgq3ResXlktX1osHdirXVfqXFaqXFarnZgrnhk' +
  's4BqtoRtuoh0wI95vY15u4t4xJSE0J+P0qOS1KiY0qWX0qSX1qib1aeZ2Kmb1KWUxZaFwpKCwpF/wo99vot3vol2uYRwuoVxv4l1' +
  'uoRwtX5qtX5qs3llsnZiq3Bcq3Fds3hlrXNfq3BcrXNfq3JerXJfrnRkrnRkqXBgqnJjpnFgnGlYkWJQil5MhVpGf1VDfVZDfVRD' +
  'fFRCd1E+dE46dlA8dlA9c006dU88eFFBdk5AdU0/eFBCeVBCfFREd1JBdlNBeVhFeFhFdFRCbk8+aUs5ZUg3Wz8xUjcoTzQmSjAj' +
  'PyYaNyIXMiEXKhsSIRQLHBAJFw8JFAwHDAgECQYBCgYDDAsIDQwKCwoICgoICgoJBwYFBAQCBAUDAQIBAgIBBQUEBQUEAQAAAAAA' +
  'AAAAAwUHAwQGAgIEAQEFAQIHBQUMBgYNBwYMBAMJAAADAAADAAADAAAAAAAAAAAAAAAAAgEAAgEAAgEACAcDERANHBsXGBcSFhUQ' +
  'HRwXIh8aKCEcKSEdJR0aHRYUHBYSIBkWLiQfOjAoPDEnRjcuUDwxWEA0Z0s7d1ZEglpGglZBi1xGmWdQpXFbq3Rfq3JdsXdjsnhk' +
  'rHNeq3Jdp21Zpm1Ypm5Zp3Fbrnlkt4RtuYdxvIx2vIt4vY16xpeF0KGP06WT1Kia0KSX0KOX06aa1aab1KWY0qOSxZeGxJaDxZaD' +
  'xJJ+vox3vop2vol1vol1uYRwtn9stn9stX5rtHxmq3Bbqm9arHNfsXdkrHFdqW5brHFfq3Ffq3FfsHVmsXZnqnBiqG9fpW5en2hX' +
  'lGNQjl5MjGBMiV1MhFtKflNCfFJBflNCfFJAfFJAd089d048fVNAfFNEelFDfFFDfVJFflFEeFFBd1A/dlNBfFlIelpId1VGdFND' +
  'cFJAa049ZEY4WT0uUzcnTzQkRCocPCUZNCAXLxsSJBQLIBEKHhILGRAJEQsGDAkEDAkEDQwIDw4KCwoGCgoGCgoFCQkGCQkHCgsI' +
  'BQcEBAQCBgUDBgUDBQQCAwIBAQEAAAIDAwQGBAQGBAUHAQEFAQAGAwIIBAMIBAMJAAAEAAADAAABAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAgEABgUCCwoGDg0JEhIOFxUQIB0ZIx4aHRcUFQ8MFQ8NGBIPHhgUKSIcOTAnOzAmQDEmTTgrWT8yaEo6dlNAflVBhVhDkGBK' +
  'mmhRpXFbq3Rfq3JdrnVgsnhksHZirHNepm1Yo2pVpGtWp3BarHhitoNtu4hzvIt2wI98xZaCzZ6KzZ6Mz6KQ0aWX06ic2Kyh1qie' +
  '1aed0aSYz6GRypuKw5SDw5OBwI96uYdyuIVwvop1vol1uINvtYBstH1qsHhmsXllpm9Zpm5YqHBbqXFcp29apGxZqXFerHRirHNg' +
  'rXNkrXRlpmxcomlZn2hXnWdWmWdUkmJPjWBMjF9OhlpKgVVEgVVEf1NCfVJBflNBf1NCgFRDgVVEeVBBeE5AfE9BfFBCfVFCfFND' +
  'eFJBelZFf1tLfVtKeVhJeFZGclNCbE49Z0k5Wz4wVjkqUjcnSi8fQCkdNyEYMR4UKhgPIxUNIRYOHBIMFg4JFA0JEQ0IDgwHDw4J' +
  'DQwIDAsHCQkFDA0IDAwJDQ4LDQ0LCAcFCAYEBwYECQgGCgkIBwYFAAIEAAACAQIEBQYIBgYKBAQJAwIIAgEHAQAGAQAFAAACAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAQAAAgEAAwIABwYCCAcDCgoGDw4KGRYSGxcUEQ0LDgoJEg8OHRoYJB4bKSIdMichNikhQC8lTzks' +
  'XUI1bk8+elZCgFZBh1lDkGBJl2VOoW5XrHZgq3JdqnFcrnVgrXVgqG9apGtWpWxXqG9arHVgq3dgsH1nuIZwvYx3vo15xJSCxZeE' +
  'yJmI0KOS1Kia2rGk27Cl06ad0qWb0qaa0aWXy56NwZSDvo99v456uohztIJtuYVxuoZytoFttoFtsn1pqnVgqHNepnFbpnFapXBa' +
  'o25ZpXBboWxYoWxYoWxYpG9bqXNiqXJipWxbomlZnmdWn2pYmmdVkmJPjF5LiVxLhVlJhFhIhFdGglZFhFdGhFhGgVVEglZFf1NC' +
  'eE49d04+eU4/fFBBgFRFflNEfFNDf1hIf1lJeVZFeFdJd1ZGclFBbU49aEo6XUAxVTkpUzgoTDIiRS4fOiQaNSAYMB0VKRoQJRkR' +
  'HxQPGhELGRELFA8LEA4IEQ0IDg0IDw4KDAsHDQwICgsGCwwIEBANDw4LDAkGCAcFCAcECgkHCAcFBggKAQIEAAECAQIEBQcKCgkO' +
  'CQgNBQQJAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgIABAUAAwQABgcCDA0IDw4KDQwKCQYGDgwMGBYVHRsa' +
  'IBsZJR0aMCQfOSojSDUqWEAzZkk7clJAfFZCglhCiVxDjl1FkV9JmmdQp3JbqXNdqnNdqnNdpm9an2hSoGpUqXNdrnZis31nsXxm' +
  'qndirn5os4Jtt4Zyv498vI16x5mH0KOS06ia162g1Kmf1Kif16qh06ab0aWXy5+OwZSDv5B+wZB9uYhzs4FstoNvtoNus39rtH9r' +
  'sHpnpnFdo25YoG5XnmxVn2xXo3Fco3FdonBbn21Ym2hUnGhWpXBeqHJgpW1cpW1doWpZnGdUlGJQjVxKh1hFhVhGhllJhllJglVE' +
  'gVRDhVhIhFdGgFNCgVRDgFNCeU49eU49eE08fVBAglRGflJDflNDg1tLglxMfFdGeVdFeFZEclFBcVFBbk8/ZUg3Wj0vVjkqTzMk' +
  'SS8iPSUbOCIXNCAXLhwUKRsSIBUNGxELGhELFA0IEg4JEA0IEA0IFBAMEg4LDAoGDAsHCwoHDw4MFRQPEg4LCgcFCwgGDgwKDAsJ' +
  'CAoNBQYHAwUFAQIEAgMFBAMHAwIGAAADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAQCBQYDAwQABgcCDQ4J' +
  'CwwIBgYFBgUFDAsLDg0MDw0MGhQRJh0aMCMePC4lUDsxW0I0ZEU2b006d1A8gVZAiVpCj15GkV9JmGZPom1XpnFbrnhjq3VfpW9Z' +
  'nGZQn2lTrHZgrnhjsn1nsHxmqnhiq3llq3pmtoVxuop2uot3x5mHzJ6Nz6SUzqSX0aWZ2a2i27Cj1aic0qaYzaCOxZiFwpOAvYx4' +
  'toVwt4VwuIZxtoRvtoJttYFtrHdkpXBdoGxXmmlSnGpUn25ZoXBboW9aoG5boG9bmmlVmWdUn2xapXBepW9dpW9eo21bm2dVkV5N' +
  'jVxKh1hFh1pIiFxLiVxLhVhGglVEhVdGg1ZEhFdFhFhGf1NBflNAelE+fVE/g1ZFhVhKglVIglZIhlxOhV1OgFlLfVlJeVdFdFRB' +
  'clJBb1A/Z0o5XkEwWT0rUTQlSzAiRCofPSUbNR8VLBoQKhsRJRkPHxIMGxAKGRAIFQ8JFQ8LEQwIEg4JFRAMEA0JEQ0KDgwIDgwI' +
  'FRIOFhIPEAwJCgYDDQkHFBEPCQwOCAkLBggHBAUFBAUGAgIEAAACAAAAAAAAAAAAAAAAAQEBAgICAAAAAAAAAAAAAAAAAAAAAQEB' +
  'AgIBAQEAAgIAAwMABAUBCAkFBwgEBQYFBgcHCAgICAcGDQsJGRIQIxgVKx4YOikhTDUqVzwuZEQ0b0w5eFA8hFdCiVlCjlxFkF1I' +
  'mGRPoWtVpnBarXdiqXNdp3Fbn2lToGpUq3RerXdiq3ZgqnZfp3Vern1ns4Ftuol1uop3vo98y5yLzZ+O0aWU0aaX06eZ16ue1Kea' +
  '0qWX0KKSx5qHwpSAwpN/vIt2uol0uYhztYNusX9qs4BrsH5pqXZiqHRgonBbn25Zn25YnGxWm2pWnWtXnWxZnGxZmmpWmmhVmWZU' +
  'n2taomxboGtZn2pYmWVTlGJQjVxKi1xJi1xKiFlIiVtKh1hIh1hIi1xLiltKiltLh1lIglRDflM+fFE9f1RChFdGh1hIhVZIglVG' +
  'hVlMhFlMf1ZJelZFfFlIeFdEcVA+bE07ZEU1XUAvVzspUTQkTjIkSSwiQicdOyMZMBsRKRkPJhcPIhQLHhQLHhUOGRIMFg4JFA4J' +
  'FRALGRUPFRALEQ0JEQ4LEAwJFRANFhANEAsIDgoGCgYDDgsIDQ8RCAkLBwkIBggGBwgIBAMFAgIDBQUEAwMDAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAQIBAQICAAEAAgMAAwQCAwMBAgMAAwQBAgQCAwUDBQUFCAcFEAwJGA8MIhUQLh4XPioiTzYqWT0uY0Ix' +
  'bEg1elI9hFdCiFdBjVtEj1xGl2JOnWhSpnFbrHdiqXRepXBan2lTn2lTqXRerXhjq3ZgpnJcqndirHpmtYNvvIp3wJB+vo98wpOD' +
  'zJ6M1KeX1aiY06WWz6CRz6GRzZ6NwpKBu4t3t4hyuIlytYRvt4ZxsoFsrHpmq3lltIFsrHpmpXNepnNepHJdpHJdnWxXl2ZQmGdT' +
  'lGNQk2JQmGZUmGZTlGRRlmRSm2lXm2dVm2ZUn2pYnWlXlGJQjVxKjFxJiVpIh1ZGhFRDg1NChlZFjFtLjVxMi1pKhVRDglJBfE88' +
  'fFE9glVDhlhGiVhJiVhKh1hKiltPh1pOgFZJflhGelhEdlRBdFNAbk88ZUY1YkQzWz4sVDgnUjUnSy4iRSofQCgdNiAWLhsRKhkQ' +
  'JBcNIhYNIRYPGhEMGBAJFQ0IFw8LHBYSGxUQFA8LFQ8MEg0KFQ8LEg0JDwoHEAwJDAgFCwgFDA8UDQ4QBwkICAoJBggIBgYICgoK' +
  'CQkIAgICAAAAAAAAAAAAAAAAAwMDAQEBAAAAAAAAAAAAAAAAAAEAAgQCBAYDBAYDBQcEAAIAAAIAAAEABQUDBwYECgcFEg0KHBEN' +
  'JhgRNSMbRTAlUTcpWjwsZkQzb0o2fFI+hVdCiFZAi1lCj1xGmWRQn2pVoWxWpnFbqHNdpXBan2pUoWxWqnVfrHdirHdiqHReqHZg' +
  'pHJdp3ZitYVwvo56v5B+tYV0tYd1v5F/xJaExpeGypqKxZeGvIx6vIt3vYx2tYVusYBpqnlkrn5prn5prn5psYBrtoRurn1oqXZj' +
  'qXZipnRfo3FcmGZRmGVRnGpWlmNQkl9OmWZUm2hWlmRSlGNQmGZTlGNRmGRSnmlXm2hWlGJQjVxKiFhEhFRBhVRDhFNChVRDiVhI' +
  'illJi1pKhlVEgE8+fk49fU87glZAiFpJjFxLjl1Oj15Qjl5QiltQiltRh1xOhFxLfllGd1RCclE+bU06ZkY1ZEU0X0ExVjooUTQm' +
  'TC4hSCoeQykdOiQYMx8VLxwSKBgQJBcOIxgOHRUNHRYPGRELGBALHRURGxURFQ8LFQ8LFA4LFA8MFQ8LEQwIEg4KDgoHDQoHCgwP' +
  'DxEUDA4NCAoJCAoJEBIUFBQVBwcGAAAAAAAAAAAAAAAAAAAAAQEBAAAAAAAAAAIBAAEAAAAAAAEAAAEAAgQBBggFBwkHAgQBAAEA' +
  'AwQABAQBBAIACQUBFQ4JIhYPKxwUOSUcRjAlUTYoXz8xbEk3dE46flI+h1hDillCildBj1pGmWRQn2pVoGtVoWxWpG9ZoWxWnGZQ' +
  'om1XpXBapXFbqHNdqnZgp3ReoW5ZoG5aq3pnsH9rtoVytYVysoNvt4dzv499wpF/wI9+uId2t4VyvYp3vox3uYdwsX9orX1msH9p' +
  'rn5qs4JtsoBrqnhjqHVgqnZiqHVfpXJdn2xXmGVQn2tXoW1anWlXm2hVnWhWnmpYlmJQkF5NlmNRk2JPmGRSl2NRk2BPkmBPjVxK' +
  'hFRAg1NAhlVDhFNCh1ZEillIillJiVhGhFRCgVA/gFA+gVNAhFdDiVlIiVpGillJjFpLj15QjV1Qi1xQiFxNgltJelVCck89bk07' +
  'ako3Y0MxYEIwX0ExWDsqUDMlSy4hRSgdQCYaOyQZNSAWLx0UKRkRJxgQJRkQIBUOHhUPHBQOGA8KGhEMGRIOFA4KEQwIFA4KEQwI' +
  'FQ8LFA4KFxEOFRANDgoHCAsODQ8QDQ8OCQsLCwwMFBUXDg4PBQUGAgIDBAQFAwMFAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQEA' +
  'AAAAAwQBBQYFAwUEAAEAAQIABQYCBQQABQEACwQAFwwFIxQMMh8XQCkhSzIoVDYqXzwvakQ0cks4ek87hVZBiVhDiVZBjVtGmWZR' +
  'om1Xo21XoWxWoWtWnmlTmWROnWlSnmtTnmtUpXFbqHNdp3JcpG9bpnNfqndlpnViqXhkrn5pt4dxvIt1wZB8v414vYt3vIl3uIRx' +
  'uoVzu4dzuYVxt4NusH1nqnhjsX5ot4RtrHhio29ZpXBapXBapW9Zo21YnmhUnWhUomxZoWtYom1aoWtYm2VSmGNQkFtKkVxLmWZU' +
  'lmRRl2RSlGJQj11Mj11MiVhFg1E/glA+hFJAhFNAg1I/hVRBhlVCgVE+fU47fk87f1A8gVE/gVFAhFNBhlVEh1VEilhIjFxMjl9P' +
  'i11Ng1hGeVM/c006b0s3bkw5akk3YkExXkAwXD4vVTcoTjMkSzAjSCsgQSgcOiMYNiAXMBwSLx0VKBkQKBkRJxgQIxUNIRQNHA8K' +
  'HRENHBQPFhAMEAsIEAwJDgkHEgwKFxEOFxEOGBIPEQwJCw0PCAoLCAoJCQsKCAkKBQYIAwMFBAQGAwMFBAQGAgIEAAAAAAABAAAB' +
  'AAAAAAABAAAAAAAAAAAAAgIAAgMBAgIAAAAAAAAAAAAAAAAAAgIABwYCCgYCEAgCGAsFJRUNNCAXPSYcRi4iUTImXTkraUIydUw5' +
  'flA9hVQ/jFtEjFpDj11GmGZQoGtVo21XpnBao21YoGtVnGdRl2VNnGpSn21Vp3RdqnVfpXFboW1ZoGxZp3RiqXdkrXxmtIJruYhw' +
  'uolxvox1wIx3v4p3vId0uINwvIZzu4Vyt4FtsXxoqXVfqnZgtIBqsHxmpG9ZoGtVoGpUpm5Ypm5ZomtXnGVTnGZSn2hVnmdUomtY' +
  'oWlWmWJPll5MkVtJkl1LmGVSkl9Oj1xLkF1MjVxKjFtJillFg1I/fk06gE07glA+g1A+g1E+gE88fEs4eEk2fEs4fU06fUw6fk08' +
  'gVA/h1VEiFZGhlREiFdGilxLhVlGfFI+dE46cUs3akQyaEQyaEY0YkEwXT8vWTssUTQlTDAhSSwgRiofQSgcOyQZOSMaMh4WLhsU' +
  'KhkQJxgPKRkRJRUNIxUOHRAJGxAKHhUPGBAMEQwIEQ0JEAwIDgkGFQ8MFhANFQ8MFxEOCgwPCAoLBwkICAoKAwUGAAECAgIEAQED' +
  'AAABAAABAQEDAAABAAACAQEDAAACAAABAwMDAQEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEABQQBCgUCEQgEHQ8JKRkPMx4S' +
  'PCQYSS4gVDMlZj8vcUk3flI/g1Q/iVhCkF1Ikl5Ikl9Kl2RNnWhSoGpUpG5ZomxXoWxWnmpUlmRNmGZOnGpTpXJbpnFbqHRepG9b' +
  'nmpXo3BeqHZksH5ot4VvuYZvtYJrtIBpuYVvu4VwtYBrtH5qs31osXhlrnZkrXZiqXNdp3FbqHJco25YomxWompVoGdSo2pVomlU' +
  'nGRQm2RRnmdUnmdUnWZTnWZTm2RRl19NmGBOlmBNk19MkV5LjFlGilhEi1pGiFdDhlVBhVRAgVE8fkw5f0s6f0s5gU48hVJAg1E/' +
  'fEo3eUk2fk06fk06f089gE8+gVA/g1FAhVNDhFNCh1dGhlhIf1NAdk87dE46b0k2aEIwYz8sYD8uXDwrVzopUjUlTC8gSi4fRSse' +
  'QykdQSgdPSYbOiUaOCUbMR8WKxsRLBsSKBcPJhUNJBYPHhELGxAKHBINFw8KDwoFDgsGEAwIDQgFDwoHFhANFRANGBIPCw4QDQ8Q' +
  'CgwLBggIAQMEAAACAAACAgIEAAABAAABAwMFBAQGAAACAAACAwMFAgIEAgIBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgEC' +
  'BQEBCQMAEgkFIRIKKxkOOSEURi4eUDQkXDopbEQzdUo3g1VBjFtFkV5IkV1GlmBLlmBLlmJLn2pUo21Wo25Xn2pUn2lUoGtVmmdQ' +
  'mmhRnmxVpnNdpXFbpnFcpG9bom5cpXJgrXposoBrtYNsuYZwuIVutYBps31nsXpkrHZfrHVfrHVfq3JdrHJdsHVgqXFco2xWpGxW' +
  'pGxWompUn2ZRm2JNnmRPnGJOmWBNm2RRmmNQmWJPnWZTnmdUmWNPlF1Lk1xKlF9MkFxIjltGi1lEi1lEjVxIjVxIhlU/gE87gVE8' +
  'g1E9g048gUw6g048hlJAg1E/fkw6fk06fkw6fEs5f089fk49f049g1NChVRDhlVEiVpKh1lJf1NAd088dE06bkk1a0UzYz4sXz0s' +
  'XD0sVzopUTQkTDAgSi8hRSoeQikdQSodPicdPScdPSkeNyQaMyAYLhwULBsULBsUJxcQHg8JGg4JGxEMFw8JDQgDCgYCCwcDDAgF' +
  'CwcEEQ0KFhEOEg4LBwoMCAoLDA4NCgwLBQcIAQEEAwMFBQUHAgIEAAABAQEDBAQGBQUHBAQGBAQGAAABAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAQAAAAAAAAAAAgAAAgAABwICDAUDGAsHJRQMNB8SRCobUTQiWjsoZD4rcUU0ek04iFlCj11Gk19IlmBJlmJKk11IlF9JnGdQ' +
  'oWtUo25XoWxWnWhSnGhRmGVOmWdRnGpUom9aqHRdqHNeqHRfo3BdpXJfrHlnq3lkrHpktIJrt4NstIBprnhiqnNcqXJcrnZgsXdi' +
  'rnZfqnFaqG5Zo2lUo2lUpW1XpW1Xn2ZRnmVQnGJNnmNPnmRQmF9Lll5LmmNQmWNPmmNQnmhUnWdTll9Nk11Lk15MkF1KkV9Lj11J' +
  'ilhDilhDi1tGh1ZBhFI+hVQ/hlNAh1JAhlE/h1JAhVJAfks5gE48gE87fks5fEs4eEk4dUY2eEk4f08+gFA/glFAhVZEglVDeU88' +
  'dk46cEs4bUk2aUQzZEEwXjwsWDkpVjkpUTQlSi8hSC4hRCsfQioeQSodPygdOiQaOiYbNyQZNiMZMB0SLBkRLBsUJxcPHg8IHxEL' +
  'HhQOGRALDggECQQABwIABwIACgYDDAgFFRANEg4LBwkLBwgKCAoJCwwLBQYHAgMFAgIEAgIEAAACAAABAwMFAwMFBQUHBAQGAAAB' +
  'AAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAABQEABQEBCgMBEgcEHw8JLhoPPiUXTS8dVzciZkEsb0Yyd0w2hVY/i1tDjVpB' +
  'kVtCll5Fl19Il2BJk19ImmRMn2lRnmlSnmlSnmlSmWVPlmNMl2VQlmRQmmdSpXFaqnZgqXRfo3BdoG1cqndlsX9psoBps4Jrs39p' +
  'sHxlrXdjrndjq3VfrXVfsXhisHdep25WoWdRnmVPn2RQomlUoWlUn2ZRm2NOnWRPoGhSnWZQlF1KklxKlmBNlF9MmGNPn2pWn2pW' +
  'l2JOk15LlF9MlGNOlGNOkV9KiVZBh1U/hVU/glI8gE86gFA6gE46gEw6gU07gk89gE07ekk3fUs4eks3eEg1eEk1dUg3c0Q0dUU1' +
  'eEg3eUo5fEw7flA+ek88dkw5dEw4bkk2Z0IxYj4sXz4uWTkpUjQjUDMjSy8hQygcQigcQiodQCkcPicaPCUYOCIXNyMYNyQYNCEV' +
  'LxwQLxsSMB0VKhkRIxQMIhUNHhIMGhAKDwkDCgUACAMABwIACgYDCQUCDgoHFRANCQsNCgsNCQoKBAQEAAECAQIEAgIEAAAAAAAA' +
  'AgIECAgKBwcJAgIEAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAQAAAwAABAAACgIAEAYDHQ4IKxkPOiIWRSgYVDIeYDwl' +
  'bEQsdkozgVI7illBj1xEkFtBll1DmmNJmWJJl19IlmBJmWNLo21Uo25WnWlRnGhQm2dRmWZQm2lUmWdSmmdRom5YqnVgpXBbn2xZ' +
  'nWpZqXdksoBqs4FrsoFqtIFstoJusn1prnhlqXNeqHJcrHVerHRdpm5XpGtVp25YomlVomlUo2pVn2dSnWZRn2lToGpUnGZQlmBM' +
  'lmBOl2JNlF9Mk15LnGdTm2ZSkl1Kj1pGkl1Kkl9LkmBKjlxFildBiFdAhFQ8gVE6fU02eEkyc0Eucj8udUMyd0U0eEg1fUw6fUw5' +
  'dUUyb0Asb0AsbkEwcEIybj8vckIyeUs6fU49fE89eU47d047cEk1aEIxZUAwXjwqWjgoUjIiSywdSiweRisdQicZQCYZPSYZPSYZ' +
  'OyQXOCQWOCQWOCQWOCQXNyQWNCAVMx8WNCAZLhsUIhILHxEKGw8JGhAJEAkCCgQACQQABQIABgUBCQgECwoGEA8LCAoNBggJCQoK' +
  'BggHAAECAAEDAAABAAABAAABAgIEBwcJCAgKBAQGAAACAAACAAAAAAAAAAAAAAAAAAAAAAAAAQAAAgAABAAABgAACQIADwUAGQsD' +
  'KBcMOSMWRiscUzIfYDolb0Qvd0oyekw0hFM7iVY+jVg/k1xCmF9FnGRKm2NJnGVNnWdPnWdOomxTpG9Wn2tSmWVNmGNNmmhTnWtX' +
  'oW5ZoW5ZoWxWpXBapnFdoW1boG1apXNgrXxmsX9ptoVvu4h1uIVzt4Nxs31rrnllsHplsXplrndiq3RerXZfrnZgqG9bp29apG1X' +
  'o2xXpG5YnmlTnWdRnmhTmGNOlmJNlF9LlmBMlF9MmWRQlF9MjllFi1ZCi1ZCi1dBjVtDilhBhlM8hFM8g1M7hVU9fk43ckIqbz0p' +
  'cT8sc0IwdUUzd0g1eEo3dkg0bkAsaz4qaj0oaz0rb0AwbT4ucEAwdkY2eUw6dUo3dUo4dUw6b0k2aEExZUEwXjwrWTgoUTEhSSoc' +
  'RSgcQSYZPCIUPCMWOyQXOyQXOiMWOCQWOSUXNyMVNyMVNiIUNB8SMx4VNSEaLBoRIhEKHhAJGw8JGxEKFAsFCwUACQQAAwIAAgEA' +
  'BwYCCwoGCwoGCQwOBggJBQcGBggHBAYHBQUHAgIEAwMFBAQGBgYIBQUIAwMFAQEDAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAA' +
  'BwAADAYCDwgEFQsEGw4DJRQIMx4QQikaUDEfWjYia0EreEs1gFA4gVA4iFY9i1c+jlk+kVk+lFxBmV9EmF9FnWVMoGlQnmhOnmhP' +
  'n2pRm2dOmGNMmWROmWdSmmhUoW5bpHFcoWxXoW1YpXFdpnJfo3Bdp3VjtIFsvIp1wI96v419u4p4u4h3tYFwsX1qtYFttYBqsXxl' +
  'rnljsnxmsHlkqXJcqXNdp3BaomxWoGtVmmdQm2hSn2tUlGJMkVxIk15LkVxJkVxIkVtIj1pFi1ZCiVQ/iFM+iVZAj11GjFpDhlM9' +
  'hVM8iFc/hlY+fEw0ckIqcUErdUUydkYzc0QxcEIvbkEuaj0pZjklZTklZzsnaj0qaTwqaDkobDwrbz8wdUU1dEg2dUo4c0o4bEY0' +
  'ZkAwXjwqWDcmVDMjTCscRScZRSkcQicaOyIVOiMWOiMWOSIVOCMWOSUXOCQWNiIUNiIUNiISMh4RMh4VMx8YKhkQIREJHhAIHhIL' +
  'HRQMFw4IDAUABwIABAMABAMABAMABQQACAcDDA8SCw4PAwUEAAICAwUGBwgJBQUHAgIEAwMFBgYHBAQFAQECAAABAAABAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAwAACQEAEQUAGw4IHxILJhYNMh0OOiISSSsbVzYjYjwnaD0oc0Uvfk02hFE6hVE5iVQ7j1k/kFo/kFc9lFlA' +
  'mF1EllxDml9InmZNnWZNoGpSn2pSmmVNlmJKl2JMlmJNmGVQn2xXo3BbpHBbo3Bbp3RfpXNfonBdqHZks4Ftuol1vo55vYx8uYl4' +
  'uoh4s4JxrHppsH5qsoBrs4FrtIFrtYJstYFqsHpksXxlrnlkpXBZpHBYom9WnGlRm2hQl2NLklxIk11JklxIll9Kl2BLkVtGjVhC' +
  'jFdBi1ZAjlpDlGBKjltEjFlDilhBiFdAiFdBg1M8fk43eUs1ckMudEQxc0UyaDsnYzYiZTgkZDglZjsnaj4qaj0qaDooaTopcUEx' +
  'dEU1dkk4c0g2b0Uza0MxZD8sXDonWDclVTUlTSwfQyQYQCIXQSQaQSQaPiQWOiMWOCEWNyEVNyQXOCMXOSQXOiUZOiYZOSQXNSEW' +
  'NiIaNiIbKhgQIhEKHxAJIRYNHxUNGhAKDgYCBgEAAwEABQQBBwYDBAMABAMACw4QCg4PAgQFAAABAAABBgYIBgYIBQUHBQUHAQEB' +
  'AAAAAAAAAQEBAAAAAAAAAAAAAAAAAAAAAAAABQAADAIAFggBIxAILxkONRwQPCEVRScWUTAcYjonbUMsdEYvd0kygU83h1M8h1E6' +
  'iVE5jVY9kFg/jlY9jVQ8kVdAmV5Gml5InWBKomhQn2dOn2lRm2VOm2ZOmmVOlmBKlmJLnGdSom9Zo3Fbo3FbpnRfpnVgpHNep3Zj' +
  'rn1qs4RwuYl1vo99uox6uYt6vI19t4d2sIBusYFtt4h1v456vIp3uYdyuYZwtIBpsn5nsX1nqndfqndfqHRao29Wm2hQmGRNmmNN' +
  'mmNNmWNNoWtUoGpTmmROlmBLlmJKk19Ikl1Gk11Ij1lDj1pEildBh1U+hVU/hlZAhFQ+fU85ckQvcUIvbUArZTgkZTcjZzsnaj4s' +
  'bkMwcEQxbEAuaz0rbT0uckIzdUg3cUY1bEIxaEEwZ0EwYD0qVTUhUTIfTTAgRCgcQCMZQCIaPiAaPiAYPSEWOyQYOCMYNiEWOCIY' +
  'NSAVOCMYOCMZOSQZOCMYNSEWNSEaNCAZLBoRJxcOIhIMIhUOHhIMGxAKEggDCQIAAwIAAwIACAcGCAcGBAMBBwkKCQsLBQgIAQMF' +
  'AAACAgIEAgIEAgIEAgIEAAAAAQEAAwMDAgICAAAAAAAAAAAAAAAAAAAAAQAACQAAGAkCKBUKOCIWQicaRikbTS4eVDIfXzklbUMu' +
  'dUkxeEkwgU41iFQ6i1Y9iVI6ilI6i1Q7jVU8jlY9kFY+k1lBlFpCml5InmNMoGZOm2NKmGJKmWNLlmBJmWRMmmZOl2NMmmVPom1W' +
  'pnFcp3RfpXJdpHJdpnVgqHdkrn5rs4Rwuot3vpB+vZB/vpGAwZSDwJGBu4x6uIp2wJF+xZSCv458uol0uYdytYJsrXxlrnxmq3hj' +
  'q3liqHZeqHZeoG1Wn2pUoWtVoWtVo25XomxWn2pTn2pUm2ZQnWhRmmVOklxGkVtFklxGkl1IjVlDjFpDiFhChFQ/g1M+f1A6eEs1' +
  'dEYybD4paDsnajwoaj0qbkEwckY0cEQyaT0raDooaz4sdEg3cEM0aD0sYzknXzknXjooWDcjUjUfTzMeSSscQSUYQCQZPyEZPCEX' +
  'PCAXPCAVOSEWNB8UMx4RNSAVNiEWOSQYOCMYOSQZOyYbOyYcNiIaMR0WKhgPKBgPIREKHhAKGw8JGQ8JEgkECgMABAMAAgEABgUD' +
  'CQgHCQgHCAoJCQsLBQgIBgcJBQYIAwQGAgIEAQEDAAABAgICBQUEBAQEAAABAAAAAAAAAAAAAAAAAgAABwAAEgYCKRcNPSUYSi4e' +
  'UTEgUzEgWDQhYzsnbEMud0s0fU00f0wyhlE1ilM4i1Q6kFg+j1g/jlg/i1Q7jFM7j1c+kVlAk1tClFtDmF1FmF5Fl15Fll9GmGJJ' +
  'k1xEk15ImWVNmmZOmmVPn2pTpnFcq3VjqXRgpXJdpXRfpHNfqHdlroFts4Rws4Z0uo18vpGCwJODu45+t4p4u418wpOBx5iFxZaC' +
  'v498vot4u4h0tIJts4Fss4BrrXxnrXxmrHplo3Fao3BZoGtVo25Yp3JcpG5ZoWxWpG9ZoWxWnmlSnmlTmGJMlF5Jll9Kk15JkFxG' +
  'kV9Kjl1JiFhDhlZAf085ekw2dkgycEEuaz0paTwoaDwobD8ucEQya0AuZjonZzoobD8uckU1bUExYzkoXjYkWzclVjQiTzAdTDAa' +
  'Sy4aRCgXPyMVQCQYPyMYPSEWOiEVOiEVNyAUMh0RMRwQNB8UNSAVNSAVOSQZOiUaOiUaPCgeOSUeMx8YKxkQJRUMHQ4HGw0HHA8J' +
  'GQ8KFQwHCwUCAwIAAAAAAAAABQQCCgkHCQkICAsKBgoKBQgJBQYIBgYIAQEDAQEDAgIDBAQEAwMDAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AQAACwIAIhEKPCUZTTAfVTMgWjUhXTYiZDsmb0QvdUkxgE83hFE3hU80i1M3j1U6kFc7k1k9kFk+j1k+jlg9j1Y8kVk/kVk/lFxC' +
  'klo/lFtCll1CmF9GmWBImGJJklxEk11FmWNMn2pToGtUom1WqXReqnRfrXdjq3djq3llq3lnrX5rsYNvsIJvrYJwsoV0t4t5u49/' +
  'vZCAtol4soVzuox5v5B+wZJ/vY16vIh5uod3toRxs4FutIJus4Btsn9sq3hmpHJdo3BanmpUo25YpXBaoW1XpnBbqHJcoGpUmmRO' +
  'nmhSmmROmGJMk11IkFtFjlpEj11GjVxGiVhDhlQ/f045ekw2dkgycEEubD0pbT8rbEAsbUAvbkEwbD8uaDwpaD4qZzspZjopYzgm' +
  'WzMhWTMgVDIfTi4cSSoYSCsXRiwYRSoYQSYXQSUYPSIWOiEVOSAUOB8SNyEVNB8UMx4SMx4SMh0RNSAVNiEWNiEWOSQZOyYbOCQc' +
  'Mx8YLhwUJxcOHw8IGgwGGw8JGA4JFQwIDAUCBQMBAwIAAAAAAQAABQQCCwwLBggHAgYGAAQFAAIEAwMFBAQGCAgKCAgJBQUFAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAABQAAFggENB8VSi4eVzUhXzkkYjgiZzslb0Qvd0o0fEw0hVM6i1Y7i1M2jVM1j1Q3llo9lFo+j1c8' +
  'i1Q5jlc7j1c8kFg9klo/lFxBlFxBmF9ElFxBll1DmmBGmmJJk1xEkVtDll9InmlSom1Wom1VpnFarXZgrnhjrnhkrn1nsH5qs4Nv' +
  's4Vzs4Z1uIx6vJCAvJGBvZGBvpGCu45+roJxroFvs4RyuYp4vY59uoh5toR1soBvrn1rsYBttoRzsoFwrHppqXhlpXJdom9YoW5X' +
  'pXFbpHFaom1XomxWnGZQmWJMmWNNmWNMl2BLll9Kkl1IkV1IkFxGjFlEiVVBhFI8glE8fk44d0YyckMwcUIvckQxcEMxbUAvcEMy' +
  'ckY0b0MxaD0pZTknZDgnYDYkWTAfUi4bUC4bTCsaSCoYSSwaRSoYQygWQSUVPyQVPyUXPCIVOSAROCAUNB0QMh0RNB8UMx4SNSAV' +
  'OiUaOSQZNiEWOSQZOSUaNSEZMx8YLBsSKBcOIBEKGw0HHA8JGA0JFAsHCgUCBQQCBAMBAgEAAQAABgUDEA4MCQoKAgUFAAUGAQMF' +
  'AgIDAwMFBwcJBwcJAQEBAAAAAgICAAAAAAAAAAAAAAAAAwAADQQBJBQMQikdVDQiYDolZz0mZzskaz4odUgyfEw3glE6h1Q7jFY6' +
  'j1g6jVQ1j1U2l1s9mF4/lFs/jVQ6jFM4j1c8lFtAl11Cl11Dl15DmWBFl15Dl15DnGNJm2JIlFtCk1tDmGJJnmhQoGpTom1WpG1W' +
  'rHNdsnplsnxmsHxns4Juuop3vI1+u419vY9/wpeHx52NyJ2NxZmJwpaFu45+uYx6toh2t4l3u4t6vIp8uIZ4s4JxsH9utINyuoh3' +
  'tYRyrHxpqXlmpXRfpHJco3JcpHJcp3ReoGxXoGtWoWtXoGpVnWZRmGNLk11ImWNNmWROmWROl2BMkVxJiVRAhlI+glE8eko1d0gz' +
  'eEk1dkg0c0UycEIwcEExd0k4dko4cEQybUIvaTwraDwrZTopXDMiVzEfVTIfUDAdTTAdTC8eRikZSCoaRioZQycXRCkaQCUYPiQW' +
  'PSQXNh8SMh0RNB8UNSAVOCMYPCccOyYbOSQZOiQZOCMYNyMbNCAZMB0VLBsUIxQNHA0HGg0HGQ4JFAoFCgQBBQQCAgEAAgEAAQAA' +
  'AwIAFg4NCAcHAAMEAAQHAwUHBgYHBwcIAwMFAgIDAQECBAQEAQEBAAAAAAAAAAAAAAAABAAAEgYCLBkPTDEiXTsnaD8pbD4majwl' +
  'bj8qd0o1gFA6hlQ9iVQ9kFk/kVk8jVQ2j1Q2klc6llw9mF1Bllk/kFU7klc8lltAmFxCml9FnGNIm2JGmF9DmmJGnWVKmmJGll1D' +
  'kltBll9GnGVMoGlSpW5Xpm5Xq3FbsXdjsXllsXxouIZyu4t4vo+AwpaFwZSFwpeIx5yNzKCQzaGQyJ2Mw5eGwZSDvpGAvZB/vI59' +
  'vYt9u4p6uId2toV0toV0uId1toVysH9sqnloo3NeoG9apnVgpnVgp3VfpHBcpG9bom1ZomtYnWdSk15Ij1pDlmBLmmVPmmVPmmVQ' +
  'lmBNjllFilVCgU86fEo1eUo1eUo1dEQyc0MwdUY0d0k4eUk4dUg3ckY0c0Y1ckU1c0Y2bkExZDkoZT0qYjwqWDclUTEfTzAgSiob' +
  'TCwcTC4bSSsZSiwbRCcYQSUZQCUZOSEWNR4SNiEWOSQZOSQZOiUaNyIXNyIXOSQZOCMZNSEaMR4XLxwULhwVJhcQGw0HFgoEFwwH' +
  'EQgDDAUCBAMAAAAAAAAAAAAAAAAAGBAPCggJAQMGAAIFAAIEBgYHBwcIBAQGBQUGBAQFAwMDAAAAAAAAAAAAAAAAAAAACAAAGQgE' +
  'Nh8WVTcnZkAvbkMvbz8qbD4qb0Mxd0o3gFA6hFI7jVhAkVlAjlU6j1U4kFc4kVc7k1g8m15CnV5DmltAm11BnF9Eml5Cm19DnGJF' +
  'n2VJnmRJoWdNnWRJnmVKnWVKmF9EmmJJn2dOoGpRpW9Wq3JbsHRfrnRfrXVgs31pt4Rxt4Z0uot6w5aFxJiIxpuMxZuMyJ2Oyp6O' +
  'yp6NxJmIw5eGwpaFvI9/uox6uol4uYh3uId2uId2s4JwsYBusYBtrX1qrX1ppnZin29apnZipHJeonBbpXJdpHBbnmlVnmdUnmhU' +
  'lGBKkFxFkl1Ill9Kl2BLmWNOlF5LlF5LklxKiVZBhlU/hVVAg1I+fk06fk46fk48ekw7eks6ekw7eUw7dkk3d0o5eEs6dEg3cUU1' +
  'cEg2a0Q0XzsqWTYmWDYnUjEjTi4dTS4bTjAcSisZRScYQyYXPSEVOCAUNiEWNyIXOCMYOCMYOSQZOSQZOyYbPCccNyMYNCAZNCEa' +
  'Lx0VLBwUJxgQHA4IFwoFGAwHFQoGDgcEBAMAAAAAAAAAAAAAAQAAGxIRDAoLAwQGAAMGAQIFAwIEBAQECAcIBgYHAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAgAADQMAIg8JRCofYD8vbUUzc0UxckMvckUxc0g2d0o4glE9h1Q+jllBkFg/jFM5klg8lls/k1k9l1o+nV9DoF5D' +
  'nlxCoGBFo2RKomRJn2JGoGVJn2VKnWNJomdNoGZMoWhNoWlOoGdNo2lRqG5Vpm9WqXFYq3FasHRfs3hjsHZisXlnsn5rtIJwuot6' +
  'v5GBwJOExZuMyKCQy6GSyJ6OxZuLwpeGv5KDwJSDvZGAuo18toZ1tYRzuId2uId0soFusH9ssH9rsH9qq3pmpHRfo3RepHReo3Jc' +
  'nmxXoG5Zn2tWnWdTn2lVnWZRl2JLkl1Gk15Jl2JMnWZRnWdRl19Mll5Lk1xJjVlEjFpFjFtGiVhDhFI/hVVAhFVChFRDhVVEhFRD' +
  'glNCf08+fEw8eUo6fE08fE8+d0w7cEk4ZkAxYj0vXTouVTMlUTAfUjIeTy8cSSkZSSgZSCgaQCIWOyEWOyUaOyUaOCMYOCMYNiEW' +
  'OiUaPigdPSgdOCMYNSAZNCAZMh8YLx0VJRcPIBQMFwwFFQsFFgwIDggFBQMBAAAAAAAAAQAAAgIAJRoWFQ4OBwUHBgUIBgUHBgQF' +
  'BgMDBgUEAwMDAAAAAAAAAAABAAAAAAAAAAAABAEAEgkCLBkOTjIiaUQxdEs2eEo2fE04eUo4d0g1fUs4h1VBjFhDj1pDjlk/j1Y7' +
  'k1g8ml1Bm1xBn15EpWNIpmJEo19DpWRJqGZNpmVMpWZNomVMml5Fl1tDomZNo2ZPpWlQpmlQpWhQqWxUrnFXrnRZs3ZcsXVetXll' +
  'tnxntnxotH1qtoFvtoNxvIt5wJGAvpKCwZmJxqGRyqOUx5+Rxp6PxJuKv5OFwZaHv5GDt4l4sIBvsIBvs4Jxs4JwsoBttYNvtYNv' +
  's4BrqndjpnJeqHRgp3RfpnRfoG5Zl2ZRlmNOmmZRnGZSmmNOmmBMlFxGk1xGnGNNomlTn2dRnGRPmmBMmGBLk15JjlpEjltFilhC' +
  'hFI+h1ZBillFilpIiltIh1hFhVVDh1dGhVRDhlVEi1pKiFlIg1RDeU49b0U1Z0AyXTouWDUoVDIjUTAgUTEhTCweSysdSSsdQiUY' +
  'PyUZOiQZOSIXOCIXOSIXOCEWOyQYPCYZOyQYOiQZNSAaMh0XMx4WMR4VKRgOJhcNHRAHFwwFFg0GDgkEBwQCAAAAAAAAAAAAAAAA' +
  'IhQNGA4MDAkJBgYIBQQGBQIEAgAABQUDBQUFAQEBAAAAAAABAAAAAAAAAAAAAwMAFgwDMRwOUTMgbEMvd0s0fEw4gFA9gE88fUs3' +
  'f0w4hlNAjFdCjFY/jVY8k1o/llo9nVxApGNIqGRKqmhMp2hLomNGo2BFqGdNqWlQpWhQoWVNk1lAm19GqGpSqGhRqGlQqWtSqGtS' +
  'q25VrnJYsnZduHxjt31mtXpms3lltn1puIJuuINwt4Nxu4l3wZB/wpKCwpuKxqCQyKCQzaOTzqKSxJqKwJSFxZmJw5aGuYp5t4d2' +
  'tYVzrn5srX1qtYRwt4VwtIJtsn1prnplrXZjq3RipHBco3Fcn21Yk2NOkmBMmmdSm2ZSmmNPmmBNklpEll1JomlTpWxWoGdRm2JN' +
  'm2JNnmZQmmNOk11IkFtFiVZAg087h1VBiFdCi1pGjFxJh1dDh1dFillJi1pJj11MkmBQjl1LiVpJf1JBc0k5a0Q1Yz4yXjsvWjcq' +
  'VTQlUzMlTzEiTS8gSSsdQicaQigcPyccOyMYPCUaPCUaPCUZQCkcPygaOCIWNyIXOSQdNiAaMh0VMx8VLhsQKBkNIRIJGA0EFAoC' +
  'DQcCBwMCAAAAAAAAAAAAAAAAJBEIGg0IDggHCQcICggLCAUHAwICAQEAAwMCAAAAAAAAAAAAAAAAAAAAAAAABAQAGg8GNyAUVTYi' +
  'bkQweUs1fk05gVE/hFNAg1A7gk45h1M/i1ZBiVM8jFU7lFo+mFo9n11Ap2VJq2dMqWpPomlNml5DlFc9o2VMqWxSqW1TomhNlFo/' +
  'pmtQrW9VrGxTrW5VrW9Wq29VrXJZtHhfuX9nuYBot35nuIBqs3pltX1otoFstYFtuoZyvIp3vo15w5SCxJeFx5yLzJ+OzqGQz6CP' +
  'xpiHwZOCxJeFwpSCv49+xZaEwI99s4Fvrn1quYdzt4VvtYNutIBstYBrsnxoq3ZjoG1YnGpVnm1Yl2ZRlGRPmWZRk19Lk11KlFtG' +
  'kllEnGNOpm1Yo2pVnWRPnmVQn2ZRn2ZRmmJNlF1IlF5JjllDh1I9hlI+ildDj11KjlxKilhFi1pJjlxLjlxLk2BOk2BPjl1KjFtL' +
  'hFZFeE09cEg5aEM3ZEE0ZEA0XjwvWjorUzQlUTMkTC4fRSkcRSwfRCsgPycdQCkePiccPygeQiwgPyodNyMWNSEVNyMaNiEaNB8X' +
  'NSEYMR4UKxoPIhQKGQ4FFgsDDgcDBwMBAQAAAAAAAAAAAAAANh8UKhkRFwwJDgkJCwkKBQMGBAMDAwMCAQECAAAAAAAAAAAAAAAA' +
  'AAAAAgAACgcAIRQJPycYWzklc0kyfk43gVA8hVVChVZChlM+g086hlM/ilVAilM8j1c9mVxAnV1ApGNFrGlMrmxPqm9Vm2ZNhE41' +
  'iVA4pGlQrnNasHRaoWdMnGJFq3BWsHJXsHBXs3Vbs3ZdsXVcs3litX1mu4RtvIZvuINsuoRut4FruYNtuIRut4Rvu4h0vox4vo15' +
  'wZB9xJOBw5KAx5eFypqHypmHxZSCxZaCxpeDv498vYx4w5J/vYx4soBtrXxot4VxtYNutYNutIJttYJtsXxoq3dkoW9ammlUnWxX' +
  'mmlUm2pVlmRPiVZBi1ZBkltFl15KmmJNm2NOl15KmF5KnGNOnGNOn2ZRnmVQm2JNnGROmWJMjlhDilRAjVhFj1tJjVlIk19Ok2JQ' +
  'kF5NkV9NmGdTmWZTkmJPj19Oh1hIfFA/c0s8bkg7a0g6aEQ4Yz8yXz4xWTorWDorUzUmTTAiTDEjSC8jSDAkRC4hQSofQywhPyof' +
  'PikeOCMYNyIYOCQdOSUdNiEZNB8WMBwRLhsRJhYNHQ8HGA0FDgcCBwMAAgAAAAAAAAAAAAAAVzsuQCkhJBYPEgoHCQYFAwICBAQD' +
  'BgUDAwMDAAAAAAAAAAAAAAAAAQEABAIADwkCJxcLRSobXzsmd0s0glE5hlQ+iVhEhldCh1ZAg1A8g1E9iFQ+ilM7kVY8mlxAnVxA' +
  'pGRGrGtNrm5RpW1Vg1I9bTolj1lCqnFZs3Zes3ZcpWpQqW9Vt3xit3pguHpiun1kuoFouIFpuoVuu4dxvot2vox3uohzuYZxuYdw' +
  'vYtzvYt1uIZxuIZyuol0uYhzuYdyv4t2vop2vol1wIx4wIx3v4x2w5B6w5F8vYt1tYJst4VvtYJtrHpnqHZisoFssX9qsH5psX5q' +
  'sX9qrnpnp3Nfo3Jdnm1YmmlVmGdSm2pVmGdSj1xIkl1Km2ZRnmdSmWNNl2BLmmNNnWVQnWRPnGNOpGtWpmxYpWpWpmxXpGtWmV5N' +
  'jlZEkFpImGNQmmZUmWVTlGJRkV9OmmdUm2lUmWdTmGdSkGBNhVdFeU08cUg5bkg7bUg7Z0I2YD0wXzwwWzssWjssVDYnTjAiTDAi' +
  'SC4hSzIlQysfQSoeRC4iPigdOyccNyMYNiMZOiYeOiYdNSEXNSAWNSAVMyAWKxoQHw8IGAsEDwUBCAIAAwAAAAAAAAAAAAAAb0w8' +
  'TjElMRwUHA4JDQYDBQMBAgEAAwIAAQEBAAAAAAAAAAAAAAAAAgAABQIAFQ0FMx8STzEgZT0odkkygk83iVdBilpFiFhEillEh1Q/' +
  'hVM+hlI7jFQ8lFg/m15CnmJDpmlMrW9TrXJYmmhRaDsqaTkom2dTtHlluH5ntHhio2dRsnhivYRuu4JruoJqvYZuwIx1wY54wZF9' +
  'wZF+xZeExZeFv5F/vY16wI98v455vYx3vo14u4l1t4VwtIJttIFttYBrs3xntn1otX5otoBpu4VuvIZvu4ZuuIRrsn5nt4JsuoVw' +
  's39qrHlms4JtsoBrrXxnrn1orXxnrHlmpnNgpXNionJfm2xYl2hUl2dUmGZTkV5MlGBOnmlUn2pUmmVPmmVPnGZPnWZRnWVQoWhT' +
  'p25aqG5aqm5bqW9aqW5aoWdVl11LmWNQoWpXo25coW1bm2hWmWZUnmpXnWhUmWVRmWdSlGRQiVpJek49ckk5cUs8bko6bEY4ZEAx' +
  'Yj8wYD8xXDwsVTYmUTMjTDAhSS4gSC4gQCcbPicbQCsfOyYbNyMYNSIYNyUaOSUdNiIZOCQaOyYcOiUaNCEVLBoQIxILHA0FEgcD' +
  'CgMABAAAAAAAAAAAAAAAdEw7VzUmQCYbKhkQGAwHCwYCBAEAAgAAAgECAAAAAAAAAAAAAAAAAgAACwcBHhUMOCMWUjIfaUAqeUkw' +
  'hlI6jFpCjFtFj15KjVtGhlM9hVE6iVM9kFdAmFxDnmNGoGRIpGpPqnJXqXVcnXFcf1ZId0s7n25ds3xpt35prXRgnGRQsXpnvIZz' +
  'uIVyuIZyvIt2wZF+w5aDw5eEwpeFxpyLx52MwpiGwZODxJaExJSEv49+wJB+wY99vIp3tYJws39ssXpnqXFcp29ZqnFbsXdgsXhg' +
  'sXlgtn9mtX5mtX9nuYRtuoVws35osn5otIFrtIFssH5psH5prn1ornxoqHVjpXNipXVioHFdmmtXl2dTkmBOjltJkF1LmmhTnWtW' +
  'm2dTnWdTm2VQmWJOmF9Mn2VTpWtZp21ZqW9bp2xYpGlVo2pXnmZTnWdUn2pXpXFepHBenWpYm2dVnmpWnWlUl2NOk2JNkmJOh1hF' +
  'ek09ckk5cUo8cUw9a0U3Yz8wXjwsXz4vXDsrWzoqVzgoUTQlSCwfQykcPiUZPCUYOyUZNCAWMyAVMR4UNCIYNSIZNCAWOCQZPCcc' +
  'OyYbNCAULhsQKRgPHw8IFgkDDQYDBgEAAQAAAAAAAAAAckU0Zj4uTC4gNR4UIhQMDwcBBwMAAwAAAQABAAAAAAAAAAAAAAAABAIA' +
  'EQoEJhoQPSUYVjMgbkIrfUwzi1c+kF1FkF9KkWBMjFtFh1Q8iFM8jldAlFtDml5GnmNKoGZNo2xUo3BZnW9ZkGxajGxdeVVGkGdW' +
  'o3NipHRglmRRjVxMpHZmrIBwroFysINztIl4vJKCv5eGvpaGvpeHxJ6OxJ+PwpqKwpeHxJiIx5mJx5iIwZGBv419vIp5tYJxrXln' +
  'qnRgpG1WoGhSn2dRpm1WqXBXqXBYq3FZrHJasnlisnxlrXdiqnVfrnpkrnllsX1orXxnrn1oq3llqndlpHJfn25bnW1ZmGhUkWNP' +
  'kGBNkV9OjVtJkF1Ll2ZSnGlVm2hTnWlUn2lVm2NRmmBPnWNRpGpXrHFernVgqW9bo2pVpGtYqHFepnFdoGtYom5boW5bnGlWnGhU' +
  'nmpVn2tVm2dRk19LjVtIglJAeUs7dEk5dEw8b0k6ZT8xXDgpWjcnXTwsXj0uWzoqVjYlUTMkSSwfRSocQikcOyQXNyIWMx8VMyAW' +
  'Mh8WNiQbNiMaNSIYOCQZOyYaOiUZNiAWMR4SLhsRJBILGAwGDwgEBwIAAgAAAAAAAAAAazwobUMzWzorQCYaKhkOFgoDDQYCCAQE' +
  'AQEBAAAAAAAAAAAAAQEACQUAGQ8ILh8VQyobXTolcUUugE4zjlk+kFxEkmBKj19Ih1c/h1U9jllAlFxDmF5GnWJLo2lSnGVPkmBL' +
  'iFxGd1A8aEs6bFRGXkQ1aEY2d1JBd1I/bEMwc049hmRUjWpclm5jmXFlnXZqp4J0sYt9s42AtI+Cu5eIvJiJv5iKxp2OyJ2Px5uN' +
  'ypuMyJmKxZOEwI1+uYZ1sHxqqnRgpG5XoGlTmmNNnmVPpGpSqG1VpmpTqWxVqm9XqG9YpW9Yp3JbrnljrXhjsn1osH1oq3llqXZj' +
  'qXZkpnRinW1ZmWhUk2VRjl9MjF1KilpIjVtKlmNRmmlVnGtWmmhTnWlVom1ZompYpGtZq3FesnZkt3xpt31psHViqHBbqHFdrXdk' +
  'q3djqXVipHBepHFepXJgpnFeo25ZnGhTmWVPmGVPj15KhFRAeUw6dEk5dEw9bEQ3XzorWjYmWzgoWDcnVzYmVTQkUjEhTS4fRikd' +
  'QygbRCodPycaOSQYNyQZNSMZNCIZOSceOykfOygcOSUaOSQYOSUXOCMYNiIYMBwUJhUMHA4IDwgCBwEAAgAAAAAAAAAAbT0qbkIy' +
  'ZUAxUjQmOSMYIRQKFAsEDAgEAgAAAAAAAAAAAAAAAwIADgkDHxYNNSUaTDAhYz0qc0Ywgk82jllAkF1FkV9JjVxGhlY/iFU9kVpB' +
  'lFxCmWBJnWZNomtTm2VQiFlFdk48WDYmTjYnTTkrPSgZOSAQRSobRSkbPSEVTDAkXEM3aE1CdVZNfFpQgF1ViGZckXBlm3lup4Z5' +
  'sY6CrYt+sIp+u5OHwJeLwJaKxZmLyJqMxZOGvox9tYNyrnxrp3NgoWxYn2lVm2RQm2JOn2VOpWhSpmhSqWpUpWdRpGlRpW1Vp3BY' +
  'qHJbrHZgrnllrXxnsYBrsH9qqnpnqXhmn21ammhVmWhVkWJOiltIiFhEjl1LnGlXnGtWnGpVm2lUnWpVom1ZpG1Zq3Jft31qvX9t' +
  'voFuun9rsndkq3NesHhltH5qs39qsX1qpnBepHBeq3ZmrnhnqXRin2tWmmZRl2VQjV1JhlZCfU89d008cko5Z0AwXTgnWzYlWzcn' +
  'WTcnVzYmUzEiUTAhTi4gSisgRCgcQycbQSgcQCoePSgdNyMaNCEYOSYbPSofPSodOyYcOSQZOSQXOiUbNyMaLxsSJxYOHhAKDwcC' +
  'BgAAAQAAAAAAAAAAdkU1aTsqZz8vXTsrRCodKxoPGg8IDgoEBgQAAAAAAAAAAAAAAwEADwgDIRcNNycaUjMhaEAsdUozhFU8i1pC' +
  'k2NLk2JLi1lCh1U/jVdClFlCll1CmWRGmWVJm2hPl2RPiltLck0/TS8iOSQXNSEULhkKJxEGKRYLJxUOJBILKxgQOCIaSC8lVjw2' +
  'Y0lBblROfWBZhmpgimxjjm9lknNolnVqmHZrnnpvqIJ3s4l+vI6DvY2CuYh6toV1tYRzsoFwqXdmo3BepG9coWpYn2ZTn2VQnmNN' +
  'oGJNo2RPpWVPpmlQo2hPn2ZOoGhQp3BZp3JcqHVgsX9rs4JurYBspnhlnmxZn2lXnmpXkV9LiFdDi1lGlGNQnWpXoW5Zom9aoW9a' +
  'onBbqHNeqXJds3hlwINwwoJwv4Btv4Juu4BssHZirndjtH5ptYBst39trnVlp25fq3RmsXlqqnVknWlVlGRPj19LhlZCfU88eU07' +
  'dUs6b0k0Z0AvXDgkVzMfVjMgWTclVDIiTSocSygbSygeSiogRikeRSgdRiogRSsfQSkdPCcbOSUYPisdQiwfPykbPCYaOiUZOyYa' +
  'PSgeOSUcMB0VKxsSIhcOFAwFCQQAAgAAAAAAAAAAiFlKZzopXTUkXTkoSSwfMR4SHxEIEQkDCQYDAQAAAAAAAAAABQMAEgsFJRoR' +
  'OygbWTcmckg0ek43hFU9jFpClGNLkF5GhlQ8iFZAkVtFl1xFm2RJmmVImWVJkl5FkF1IiFlJa0U4QSQaOiIWRC4fOyMVLhYJJQ8G' +
  'Ig8JHw4KIxAKKxgNOiMaSTIrVT85YktEblZPd15XfmNafGBXeF1TeFtSel1ThGNZkW5lon1yrYN5sYR4sYJ0s4V0tod2s4VzroBs' +
  'qXhmqXdjpnNeoGtXnWdSnWRPnWNNoGRPomZPpGZOoGRNnWNLnWRNqHBaqnRepnJdpXNeqnhlp3hmnW1amWVToGpYnWZVjVtJh1hE' +
  'jFxKk2JPmGRRnWhUpnFcqnVfqHNdqHRdqXJbtXllwINvwoJvvn9rv4FsvIBrrnRfsXlkt4BruIFvu4JxtnxssHRmrnZosHpspXFg' +
  'lGJPjFxIhldCfU87dEg1cUU0bEIyZ0EvXzonVTIfTywaUjAeUzEhTCocSScaSCYZSCUbSigfSSogSSsgSi4iSjAjSDAiRTAiQSwe' +
  'QCseQywfQioeQCsdQCseQi8jRTEmOygeMR4WLx4WJhsSGREKCwUBAgAAAAAAAAABjF9PbkMzXzcmWDQkRCcZNB8SIhQLFQwHBwMA' +
  'AAAAAAABAgEBCggEGBAJKx8WQSwfYD8uek86hVdBiVlCkmBJlmNLilc/hFI6jFpClmBJm2JKnGVKlmJEk2JFjFlAiFZAgFJAaUI0' +
  'QiMWQyYYWjsqWjsoTS8dNhwOJg8FIg4GJxIJMBoOOCAVPCcgRTMrTzs0VEA4X0tCaFNLaVVLZ1JJaFJIbFNKcldOfF1VimpgmHJp' +
  'nXVqonZpqX9uroNwrYJvqn9prYFps4Ntrn9oqHdgpXNcom1Xn2pTn2hSmmBLnmRMn2VOm19KnWNOqXFbqXJdo21ZnGhUnGlWnWxZ' +
  'mmhWl2JQnGVUl2NRi1lGg1ZCgVNAi1pIl2NPnmhTqXNdrnhipnBapnBYrHRdun9pxIZxx4dyw4RvwoRvuX5psXVgsHZjtHxptn9s' +
  'uYFvt31tsXRmqnNlqXVnmmdXhlVCf087dkk1bkIvb0MxbEIyZT0sWDUjUCwbTCkYTCobTisdSigbRSUYRicbSCgcSCgdSyogTCwh' +
  'SiwgSi4hTDIkSzMkSzQmSjQlRjIjRjAhRS8hRS8hRTAjRTIlRjQoPywiNCIaMSEZKB0VGRILCgUBAQAAAAAAAAAAiF1OdU08ZD0s' +
  'WTYmSisdPSYaKRsRFQwHBgEAAAAAAAAABAUDCQcDGA8IKx4URC8gakQzgVM/i1tFkV9Jm2hRl2NMiFQ8iFU9j1xElF9ImmJJmGNI' +
  'jlxBilo+iVc+hlU/fE88aUExSiYXUjEfbEYzcUo0cUs1XDspPSIUNyASOCIWOSIUOSIVMyAWNyQdPi4lQjMpSzkxTT01SzsxSzox' +
  'Tz82V0M7XEU+XkY/a1FJelpRhGBWimVXj2lZm3JgondlqX9prYJqrH9oqHlkrX5osoFrsHxnpHJcnGlTmWNNnmVPnmNOnGJMpmxX' +
  'sXdjp29anGVRmGJPmmVRn2xYnmlXm2RTm2NTlmJQh1hGeE46c0g0jl9Lom9aqnNdsHdgrnZepm5Xpm5WsHVdvYFpxYdwx4dwwoNt' +
  'v4JtsXVgrHJdrHNes3lntn1ruIButHlqpGpanGdXnGlYjFtKfU47c0UyaTwpZDknZjwrYjopVzIiTCgYRiQURiUWSykbSSgbQiMX' +
  'QiIWRCUaQyUaRCYbSSkeTS4iTjEkTTIkUDUnVT0vWUI0WEEzVD4wUDkqUDgpTTYoSTMlQi8iQjAjQC4kOigfNSQcKRwUGBAJCQQA' +
  'AQAAAAAAAAAAaUI0WzYmTykZTiobSiocOyMYJRUNFQoGCgUDBAMDAgICBgUDCgUBHBEJMB8UTDIjcUo3hFU/jFpEmGVPnmlUkV1G' +
  'hlI6ilc/j1xDkVxDl2JJlGBIiVo+glI4gVA3gk85fE04Zz4rUCsZYzwnd002fVA3gFM7fFU/Z0Y1W0AyWkM0UTkoRS4eOiUaOCQc' +
  'OigfOyshOywjPTAnOy8lOCohOSwjPjEoQzIrSDUuUj02X0Y+Z0tBbk9DeVdKh2RUkWxamG9cnnFboXNep3llrH1psYBsrXxoqndl' +
  'pHFdom1YpW1YpGlUqG9ZtX1osnpmoWlVmmJPmWJPm2VSn2pWnWdUmmNSmF9Qj1tMflFAaUAubEIskWNNo29ap3BZrXRcqXBXoWhO' +
  'n2ZNrHFYuHxjwIJpwYFpvH1mtnllqm9arnNerXNerHJfsnZlsnhnp25dmGBQjltLiVhIf1A+dEY0ZzonXjQiXDQjWjMjVC4fTSga' +
  'RSMUQyISQiEURCMXQyMXQCEVQyQZRSYbRCUaSCkeTS4iUjInUzYpUzYpVzsvXUM2ZEw9aFBBbVZIaVBBX0g5WkI1TjgqRDEiQzEk' +
  'RTUpPCshNiYcJhsRFxAICQQAAgAAAAABAAABQiEVOxoMPh0NTiwdSSsfOiAXIxAKGQ0KEQsJCAYGBAIBBgMBDwkDHxYLNCIWVjsr' +
  'elI+jFxEkl9JnWlSoGpUjllDiVU9ilY+jVlAkFxBll9FkF1DhVU6f1A1fk41fEs0dkgya0ArXDchbkMsfU4zgFAzgFE2gFY9c087' +
  'WTwsYEg5aE4+X0Y3TzgqQCogOiUbNiQZMiIYMiMaMSMbMSQbNCkfNSkiNigkOiokQzMrTjoyVkE4XkU7aU1BbU9CcVFCflhJkGVT' +
  'mW1boHJgo3RjqXhnrXpqrXdnrHhns35rs3xnsXpltoBqu4VwrXdknWdUmGJPlF1Ll19NmmRRl2BOlF5NkFtMhlREc0Y2YDckaT8p' +
  'j2BLoW1XpG1VpWtToGdOm2NKm2JJpmxSsXVcvYFnvoBmuHpjs3ZiqG1Yqm9aqW1Zqm5bq3BepmxbmmNSj1lJhFNCfE48dEg2Zz0q' +
  'WjIgVS4cVC4dUiweTCcbSSUZRiUYRiUYRCMWRCMWRCMXQyMXSSkeTCwhSysgTzElUjQnVjcrVzosVjosWj8yX0Q3Z04/cllLhm1e' +
  'hWtcdVxOa1NFWUM1STYnSjgqRjYpOCkeMSMYJhsQGRAJCQQAAQAAAAAAAAAALBAGKQwDMxYJSyweSCwgOR8XJRINHRAOEgsKBwMD' +
  'AQAABAQCEg4IIBULPCcaXkAwgVQ/k2JKnGhRoGpUnmhSkVtFkVtEj1pBjVk/kV1CkFxBiFY7gFE3gFI4gFE4fEw0d0kyc0YxbUYu' +
  'dUwzfU80fEsvf00xfFA3ckw4TS4gQiYcWT4wX0Q2WT4xUDUoSC8iRC4hQSwiOigfNygfOiwjOCwjNSkiMycjMycgOSslQTMrQjQq' +
  'STcsUj0zVj41WD00Z0U6eVRGglpMi2JTmGxco3VmqHhprHpquIR0vIh2toNvtoNtvIlztIBrpHBcnmpWnGdTkVpIjVdDlGBMkl9L' +
  'jVhFjVpLg1NDcUY2YDckbEEsmGdRp3Jbp25Xo2lRnWRLmGBImmNKoWlPsHVcvYJovIBms3ZeqW9ZoWZRoGVQoWVRpmpXpWtZn2ZU' +
  'kVpKilVDgFA/cUY1ZTsoWzQgVC4bUS4aUCwdTisfSicdSygeTCgdSycbSycbSigbTCkdSykdTi8iUjIkUzQnWTssXT8xWz4vWDsr' +
  'Wj0vX0Q3ZEg5aU49eV1PmX5uoIV2j3Vng2pca1RGUDwuTTosRTUnNygcMSQYKR8VHBUMCwYCAQAAAAAAAAAAIwoDIwoBLBEFQSYa' +
  'QSgeMhsSJhUQGw4MDgYFBAICAwIBCAgFGhIMJxkPQywfZ0Y1iVpFm2ZPoGpTpW5ZoWlVl15Kk1xGkVxDkF1BkF1AjFk+gVA2fE40' +
  'fVE4f1E5fk01dkgvdEgvcUkwdk4zd0sweUoufk8xfU82dlA8Xz4yPiIaRCogUzYqWDgrWTkrVzkrVTksTzUoRTAlQCwjOSkgMSIa' +
  'MSMcMCMdKx8ZKB4XLCEZKyAXLiEYNiYdOighPyokTTMpXD40ako+dFNFhF5Rj2dYlmtbpXdns4RztYVxrn9qsoJtsYFrpXRfoG9a' +
  'n21YmmdSjFhEiVVAlGNNkV9KhVI/hVNDek09a0EyWzMgbD8rkF5JoGhSo2pUn2ZQlFxFj1hAjVg/ll9GqG9XtnxjtXlgq3BZoWhS' +
  'mV5Jm15KnF5LoGRRoWVUmV5Oi1NChlJBeUs6ZzwqXDQhVjEdUy4bTywbTCkbSykdTCogUS4kUSwhUCofUS4hUjAjWDUoWDYoWTkr' +
  'XTwuXz4xYkI0Y0Q2XT8xWjwuWz4wX0M2YkU3Z0s7dFhJim9foIV1qY5/qI+Bh3BjWkY4SzkqQzQmOSseMycaLCIYHRYNCwcCAQAA' +
  'AAAAAAAAIQoDJQwELBIHPSIXOiEYLhcRJRIPGQsJDwYFBwQFBAQDDg4KGxUPLx8WTDMlb008jl9KnWdQoGpTo2pVn2VSllxIkFlD' +
  'jlg/j1xAkF1AjFg9gE81eUwyeU81fU82fEszd0gwcUMrb0Qqckovc0oweUwwfU8xek4zdlA7b00+VjkwOx8YTi8kXTorXzsrYD0v' +
  'Xz4zWDkvTTMoRS4kQCsjNSIZLx0WKRsSIxkPHhIMHRQLHBIKGxIKHxUNIxgSLBwZOCUdQSwjTTUrWD4zaEo+dFNEgVxMjWVUnHJf' +
  'o3dkoXRgnnFdmWxXmmpVnGxXl2VRi1lEglA7h1RAjl1Ig1M8dkUzdkY2bUAxXDQjVSwacEIvkV5KnGNOmmBMmF9KkFlDgk01eUYw' +
  'hFA5m2ROp25Xq3JZqnBZnWZQk1pDlFhDmVxKoGRSoGRSklhGhk49fko5b0ExYDclWTIfWjQhWDQhUzEeTSocSSgcTCsiVjQqWzcq' +
  'WjQnXDcpXTgrZD8yZUI0Y0AyZEEyZUM0ZUQ2YkQ2XT8xWDwuVjorVzwvWTwwW0Ezak4/f2NVlnlrspeIwKeYpI2AcFxOTz0vRDYn' +
  'OCodMCQXKyEWHRYOCgYCAQAAAAAAAAAALhEJMhULNxsPPyMYOSAULxcMJRELHQ0JFQsJCQUDBQUEEA8LGhQMMSAWTzQmck49j2JL' +
  'nWlSpXBZn2lSmGBLl19Jk1xFkFlAjlk+i1c7hlQ4fk8zfU81ek00dkgyd0kydkgxcEMqb0Mpc0gvdEgvdkkveEwyd001eFA7a0U1' +
  'YkAxTiwgWzkra0IyakIxZTsrZTwuZkAzYkAyWjwvVjkuTDMnQikgNB4WKhkPHg4IFQoEFAoDEAoFEAsGEQwJGBAPIxkRLB4XNCMc' +
  'OycfRi8lVDkvYEI2akk7dFFBfVZFg1lIhFlIhlxJil9MjF9Ng1NAeks3eUs3f046eUs3b0Euaj0qaz8vXjYmUisZVS4ad0o3jlxJ' +
  'lF1Kk1xIjlhDhlE9c0EuaTkld0Yykl5Ln2dSqG5XqW1YnmJOkVdDiVE7jlVCnWJRnWJSjFNDfkk4dEMyaz4uYDcmXTYkYzwpYj0p' +
  'XDonUzIiTSwgTi8jWjgrYzwvZDsrYz0sZ0EybUk4bUs6akk3aEY2ZUQ2YEEzXD4xWDsuVDgrTjMnSC8jRS4iSTIlUzsuYkg7c1hM' +
  'l3xvu6GUsJqMfGhYUUAxRjgoOSweMSQYKR8WHBUOCAQBAAAAAAAAAAAARSEWTCgcTisfSCgbPCARMxkMLBgNIhILFQoHBwQBCgkI' +
  'FBEOGxIMMyEXUjcndlI+kGBLnGhRo25XnmhRll9Jk11Fk11Fll5FkltCi1Y7glEzfU4xflA1fEw1dUYxdEgzcUYxbkErbUApcUUs' +
  'c0UuckUuc0gxcUkydU45b0o3bEg1Yz4sZD8ua0QwbUIwaT4saD0rbEExa0MzaEU0ZkQ0Xj8wVjgqRiogOSEXLBkPHg0HEgYCDgYB' +
  'CgQBCAQCCgYEEQ0HHBQOIhcSJBcSKRgSMR0XOyQcRCohUDQpWjksYjssZkAxbUk3dE49eE8+dUs5dks4dks4cUMyaTwrZTkoYDcm' +
  'WTQhTicYSyUUXzglhFdEj15Mk15LiVM/gEw4dkUzZzooXTAfcEExk2BPo2xYqm9bo2ZSmVxJi1M+hE85h1M/lF1MlFxNiE9AeEQ1' +
  'b0AwbD8wZjwsaD8vbEUzakUyY0AuXTwrVTUnUTElWTcrZj4xZz8xYz4uZ0IzbEo5bEw7akw7Zkg4XEAyVTkrUzUpTjQoSjEmPykg' +
  'OCMbMh8WMR8WOSYcRjInVj81b1hNln1xqZOGh3RlVEM0RTcnOCsdLyIYJx0XFxAOBQEAAAAAAAAAAAAAXzYna0I0aUEyUy8fQyIS' +
  'PiESOyUaJxoSFAoGCQUCDg4KEhIOHhUNOCUaWjwsfVVBlGVPoWxVoGtUnGZPmGJKklxEk11Ell5Fk11DjFc7g1E0gFEzfU4zdkgx' +
  'ckMvbkIvbUQwbEEuakAra0Isa0ErbEIuaUEsYz0oYjwoXzwqWzooVDQiUzEgWDYjXzooYjsqYjoqYzsrYzwsY0ExY0MzXkExWj0v' +
  'VDkqSjAjPygbMR4WIRAKFggDDQIACgIACQIACgcCCwgEDggGEAgGGAwLHQ8NJRYRLx0YMx4YOCIZQSQYRigbTjAhWDcoXzwuZ0Iz' +
  'a0Q0akEwZj0rXTQjVi8fUiwcSycXQh8QSiUVb0k3ilxMj15NjlpIgk47eEUzbD0qXjMhVikZajwrkV9No2tYqGxZn2NPkFhDf0w4' +
  'eEk1gFA8hlRBiFNBgEs6dEMzb0Ixaj8va0ExcEk3ckw5bko2aEU0ZkU1YkI0WTksVjUpXDosXjwwXDsuXDsuX0EzX0I1WkAzVz0w' +
  'TzYnQyofPiYdPCYeOiYeNCIbLx4YKBkUJBUNJxgPMiEZPSkhTTsxa1hMkYByjX5vWkw8QjQmOCofLCAXJBsVFg8MBAEAAAAAAAAA' +
  'AAAClGVUnm5dgFNBWjEfUSoaVzUkTzYpLB0WEAgEDAgFEA8MEg8LIxgQPSccXz0uf1VCk2ROoWtUnmhSnGZOll9FkltDlFxDl15E' +
  'lFxBjlg7iFc3hVQ3fEwxc0QsbkAqZzwnZDwoZDwpYjonXjomWjYiVzQgTywbRCQSPR8QOhwPOR0PNBkMMhYKNBgKOh0RQSQYRSca' +
  'RicbSSsfSi8hTTQnTzYpTzcpTzcnSjMkQSsePCgdMyAYJxgOHAwGEgYBDgMABwMAAgIAAgAABAAACgMEDwgKFAkIGQ8NHA8NHA0I' +
  'JRQILhgLNR4RQCYaSCsfUjMmVzUoWTQmWDQlUi4eTiobSSYYQiASPx0PVDAgd09AgFJDf049fUo5fEs3d0k2bEAuWzEgTSMUXzQj' +
  'iFZFmGBPnmRRmV5Mi1VDd0g1b0AudUg1fU07gE88fUw5ckUybUUwbEM0bkU2ckw6cUw5bEo2Z0Y1aEg3aEo6XT8zUTMnTTAkUDMo' +
  'TzQpTTMnTjYpTDQoRDAkQS4hOyYcMx8WKxoSJhcQJRkUIxgUIBYRHRIOGg8KGQwHHhELJhgQMiUcRDgrXFBCZllMT0E0QDQnOSsi' +
  'LiEZJx0YGBEPBQIBAAAAAAAAAAAAw458q3ZkgE05aDkmb0MycEs5WDwwKxsUEAgDDQoGEQ8LEgwJJRgQQSgdZUAxhFdDl2RPnmpT' +
  'n2lSnWdPll9GkVpAk1tAmF9El19ElFw/kl09jFg6gE4zdUYub0IsZjsmXDQhWDEfUy8eSysbQSMUOBwNMBQGJQsCIAkDHgkDIQwF' +
  'IQwFHQkDGAUAGQYAGwgDHgsEHwwFIQ4IIhAJJxcPKhoSLhwUMB0SMSASLhwRLBwSKxsUKBoRJBYOHA4JFwkFDQcDBgUBBAIABQAA' +
  'BAAABwIDCgMCCgMCDQYDDwUAFQkAHg4EJRUJLxwSNSAWOyEXQiUbRicdRSUbSCYZQyMVPB0QOBcLQyEVZT8ydk5AdEY4cUEycUAw' +
  'dkg2dEk2aT8sVi8eSCEQWzEhhFRDk15NmV9Nj1ZEgU89ckIyaz0rcEQzeUs5fEw6eUo3cEMwakIuZ0EzaEM1akg3Z0QzZEMyXkAw' +
  'X0IzXUI1Vz0xTTQoQishOyYdOycfOCUdNiQbMiEaLx4XLh8YKRsSIRUOGw8LFwwJFQ0LEQoJDwkIDgcGDgYDEAcFEQkDFgwGHxgO' +
  'LyccQTgrTUM3QzcrPzMoOSsiLCAXJBoWFQ8MAwEAAAAAAAAAAAAAv4ZxrXRekFhCgE03iVpGelNAUDIlJBIMEAcDEAwJFBAMFQ8J' +
  'LB0WTDAkb0k5i1tIm2ZQn2lSoWtUnmhQll5Fk1xBmF9DmmBEmmJEmF5CmF9CkFo8hE80fEoxdkgxaj8qXDMfUywcSiQWPh8RMBcL' +
  'Jw8FIgoCHwkDHAoGGwsHGQsIFQcGDwMADAEADAIACwMCCwMACQIACgIADggGFQ0LFAsJDwcEEAYCEgkCEAYBEQcCEgYDEgcEFAkF' +
  'FgkHFAgFEAkEDQgCDAYCDAYECwMCCgIBCwIACwIADQMADQQADgYAFgsCHBEIJBQKJxQLKxYNNBwSOR0UORsRORoNNhcKMBEGNBUK' +
  'TiwhaEI2bkY4bT8xajssbDsqcEMxbUIwXzgmTScYQhwNVi4efU8/i1lIjVdEhEw7eEM1bz4vZzopaT0scEIycUIzcEEyaj4uYDwr' +
  'XDorWjsuWjwuWj0sVTkqTjUlSzMlRjEkQSshPCggNCMcKx0XKBsVIxcQHBAKGg4JGg8KGhALFw0HEgoHDwoHDQgHCgcIBwUFBgME' +
  'BwIDCAMBCgUCCwYCDQcBFxAHJB8UMCkdQDgrTkM3Sz40Oy4kMSMbJxwXEAsIAgAAAAAAAAAAAAABvYJrt3pjn2ZOmWVNmWlUc0o3' +
  'QSMXIREKEgkFFA8MFA4LGhAOMyAZVTYqfVJClmJPoGpUpG1Xo2tVnGRNklpBklo/mF5Cl11AmF4/m2JEnWNGml9DjVU6gk40fEsy' +
  'b0EqYzgkWzIhUCcZQiIXNhwSMBYMKRILIw4IGwkFEgUCDgIBDQICDwUFFAoKGRERGhUVEg4NBQICBgQEEQ8RFxQXDgwPBwUGCQUB' +
  'BgMABAAABQAABgAABAAABQAACAAACgEACwMACwIADQQAEAcFFAgHFAgFFAcDEgYAFAYAEgYADwYAEggAGg0FHxAIIA0GIg0GKhIK' +
  'LhUKMBIKMBQGLxEGMRQIPyEWUzImXTksXzgpXTMjXzQiZzkncEQybEEwXDYkRiMVOxcJTCYXcEU2fk49fUo2dD8vbzsuaTwuYDgo' +
  'XzcpYzgqYDUoXDMnVjMlUDEjSy8jSjEmSjImSTIlQi4hPCkdOCYcMiIZKhoSJBcRHxYQGhENFw8LFA0JEAkFDggEDggFDAgFCwYC' +
  'CgYECQcFBgUEAwIDAQAAAwMDBgMDCAQCCQMACQMADAYAFg4GGxYLIx0RNy8iVEk8T0E2QTIoOywkLCEbDwkHAgAAAAAAAAAAAAAA' +
  'un5lsXNZqm9WqnVclmZQZDsoQSUYJxgRFAoHEQwJFA0KIBUROSUeXDwxhVhJm2VSo2xWpGtWoWhTm2BLlFxDl11Dm2JEmV9BmF4+' +
  'mmBBnWBFnWJIl15Cjlg8h1Q4fUwzdEYxbUAuYzcmWDMlTy4hQyQXOh0UMxkQJA0HGwcDGQYEHgsKLh0cOiwqQTY0RDw6MCknCwcH' +
  'BAECCAcJCQgLBgQIBQQGCQcFBQQCAAAAAQAAAgAABgEABAAABQAABwEACQEACQAACAAADQIAFAgHGAoJGgwIHA0FGwwCGQsCFgoC' +
  'FQkAGgsDHg0FHwwDIAoCJA0DKA8EKxAGLhIFMRUIORwQRSccUC8iUzAiUy4dUisZWTIcZz0ob0MxZzwrVi8gRSIVOhcKSCMVZz8w' +
  'b0Q0bT4raDcnZTYnXDQlVDAhUC8hTywhSSQcQSIYOyEXNSAVMR0VLx0WKxsSLB0UKh4UJxsRIBYNGxEMFwwJEgoIEAwJDgkGCgYD' +
  'CgcECwgGCgcFCQYFBgUEBQQDAwMBAgIAAQEAAQEAAAAAAQAABAEABwIACQMADAQAEQoEGxILHxcNKiEXOzEkTT8zTT4ySjgsSTcv' +
  'MiUgDggGAgAAAAAAAAACAAAAwoZssnRZrnNYqXRbiltEXjgkUDUnJxoSDgYDEAoHGRIPJBkUPSggZkM3iVlKm2NQpWxYqG9apWxW' +
  'n2VPmmJImV9Em2JCnmRFnWRDnmREnWBFm15GmmBElFxAk15Bi1g9gU83d0Yxc0Mxb0IxakAvYDknWTUmUjAjQiMZOhwUNhsUNhwX' +
  'STArW0U/ZVFMaVhTT0I9GhEOCAIACAQDCAQFBQEEAwABBgMABAEAAQAAAwAABgIADwsJEAwJCQQCBgEABgAACQEABgAABgAADAEB' +
  'FQcHGwwIHw8IHw8HHg8GHg4HHQwEHg0EIAwEIAsCIQsBJA0CKA8EKxEFLhQGNhoMPSAUQCIVRiQYRSMVQh8NRSMNVTIaaEEqcEQy' +
  'ZTgoUScaQR0QORYJQB8QWDQkYDonYDcjXDAeVCobSCUXPiESOiASOB4SMxkPKxcOJhcNHxULHQ8JGw4LGAwHFw4IGA8IFQ0IDwoF' +
  'CwgFCQUGBgMEBgUCCAcEBAMAAgAAAgEAAgEAAgABAQEBAgICAgMAAQIAAQEAAwEAAwEABQMBCQQBDAUCDwcDEgkEGg8KIBQNJxsS' +
  'MyYcPS8jSjouUD8yTzwwUD40NigiDgcFAgAAAQAAAwIEAAACxYhurnBVo2hOmWVLgFI7ZD0pVDouIhUODgYDFA4KGhUOIxgPQSke' +
  'a0U4iltKm2NPpGtXp25Zpm1XoGdPmmBGml9EnWNEnmNEnmRDo2hKo2ZLml5DmF1Blls+ll5BkFo/hlE4gEw0gU44gVE6flA5d0o1' +
  'c0k1Zz8uXDQnWDQnTSsgSCgfUDIoX0I6dVlRfmddaFVNLyIcFAkFEgoHDgYFCgICCAEACQMACQMABwEACQIAEAoHJR0ZKiIdHBQO' +
  'EQgFCgIACAECBgACBQAACAAADQEAFgcFHg4KIBAKIRAIIQ0GIAwFIQ4GJA8GJg0EJw8EKhEFLBQHMRUINBgLOBsOPSASPB4QNxgK' +
  'NRUEORcFSCUPXDohbkYwbkMyXzQlTCQWPhsONBIHNBYHQyMVTSkZUCkWTSYVQyIRNhoMLhcIKRYJJxYKJBIJHQ4IGA4HFA0HEAgE' +
  'DgcGCwUCCgUCCgYDCAUBBQQCBQUEAgMEAAECAgIBAAAAAAAAAAAAAAAAAAAAAQAAAgAAAgAABQIABwMACAQACwYCDAYEEAwJFQ0J' +
  'Fw4JGQ4JGw4IHhALJRgRKRwUNSUbPy8jTTsuVkI1Uj4xUj80NCYfCwYEAgAAAgAAAwEDAAABu31lp2hQnmJLklxGfU05Zj4sTTIm' +
  'Gw4JDAYCEA0IFRAIJhoNSzEfdU47j19MnWZTpm5aqXFcqG9ZpGpSn2RJoGRGo2dKo2ZJomdJomdJo2hKn2RGnGJEmV5AnGNEmmBF' +
  'kFg+jFQ6i1Q7jFlBiVlCg1M9flA8dEg2aj8wZT0uWjYnWzosY0E1Y0A4bk9GgGRbemVcUT84JxkSGw4JGg0JFgkGFAgCFAkCFQoD' +
  'FAgCFwoFKR0YQTQsPzIrMiMdJBYQFgoFDQMACwIACQAACgAADAAAEQIAGgoHHw4JIA0GHgoEHQkCHgoEIxAHJxEIKhQILhUINBgL' +
  'NxkNORoPORgNOBoONBYJLhEEMRIDQCANVjIeaD8rb0UyZz0rVS8dSCQVPx8RNBYKLBADNRkKPB8PPSAOOh8PMxkNKRIIIxAEHg4F' +
  'HRAHHA8JFwsHFAgGEQkGCwYEBwMCBQEABQEAAgEAAQAAAQAAAAAAAAAAAAAAAAACAAAAAAAAAQAAAgAABAAABwIACgQADAUBDwcB' +
  'EgkBGAsDGxAIHRELIBIMIRIMIRIMIBILIRIKIxULKhwSMSMbOikfSDUoVUIzXkk4WEQ1UEAzKyEbCAQEAgAABAECAQAAAgAAtnZf' +
  'p2lRomdRmWNOgVI+aEEwQCYaFQgECwYCDwsHFA4FLyARUzglelI9jl9Lm2VSo21aqHBcpWtVo2hQn2RIo2ZJpGZJo2VIpGdLo2dK' +
  'qGtNqm5Qp2xOoWdIo2lMpmxRnWVLll5DlF1DlGJJkWBJiFhBgVE8ekw5cEMya0AxaEEyakU3aEU4ZUI5aUg+dFZNfmVccl1VTDkx' +
  'KxsUIhELHg4JHg4IHQ0GHQ0GHg4KMSEbTjw0V0U9TTs0PiskLx0YIhIOFggEDQIACwEACgAACwEADAAAEQQBGQkFGgkEGQYCFwYA' +
  'GQcAHQsEIxAHKhYKMBgMNRkNOBoPORgNNhUINBQHMhEFNBYHQiAPVzMgZj4qbkQxa0EvXjclTyoaRSMVQSEVOBsPKxEFKxEFMBcJ' +
  'MBgJLhYJKBIIIg4FHg0FGgsDGAsEFQwFEQgDDgMCDAIBBwEBAwAAAgAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAwEBBAEBBwIBCQQB' +
  'DAYCDwgDFAoEGg4HHREJIBQLIhULJBYMJRgNKBcOKRgQKRgQKBgQJxYOJxcOKhoOLh4UMyUdPCwhTDkqV0MzXEg1WUU1T0AzKCAZ' +
  'CAQDAgAABAECAQAAAgAAsnNcpWdQoWVOlmBMgFE9aEAvOiEVFQgDDgkFEg4JFg8GMiESVjomeVA7jVxJmWNPomtXo2tXomlToWdP' +
  'oGRJpGdJqGpNpmhLpmlMqW1Qq29RsXRWs3dZrHJVqW9TqnFWpGxRo21SoWtRnGlPmGdPkGBJhlQ/fUs5c0QzcEMzb0U2cUs7akQ2' +
  'YjwxbEg9gF5UgmZbf2ZbcVtRVEA3PSggMBwVJREKJBEJKRcQPCkjV0Q9Yk5FXEhAUTw1QSskMR0YJRQQGgsJDwMDDAEACgAACwEA' +
  'DAIADQIAEQQAFAYAEgQAEgQAFAUAFwgAHAsCJBEHKxYKMRcKNBgMNxgKORkJPhwMQRwNSyUVWjQhaUAubkQxbUQwZTwmVTAdSiUW' +
  'QSASPR4SNhsQLBUJJxAFJxIHJxIGJxIIJBIJHw4GHA4GGQwFEgkCDwcCDQUCCwIACQEABgAAAwAAAgAAAgAAAAAAAAAAAAAAAAAA' +
  'AwIDBgUEDAcFDwkIFQwKGA4LHBAMIBQLIxUNJhgPKBoQKhsSKxsSKhoQKhoRLhoSLhsSKxkRKxkRMBwWNCAYNSMXMiIYNicfPS4i' +
  'TDkrXUk4Xks3WEU1UkI1JyAaBwQDAwAABQIDAgABAwAApWdRoWROmV9KiFQ/eUw4aUIwPSQYGQwGDAYCEAsGGhEJNiQXWTsoek88' +
  'jlxKm2RRoWpXo2tXp21XpGlRomVLpWdKp2lMp2hLpmlNqm5Rq29RsXRWuH1etnxetHldsnhdrHVZq3Vap3JZn2xUmWhRl2VQj1xJ' +
  'hFA9d0Y0cUExcEIzc0o6cko6cUo7d1FDc1BDbEw/d1pOel9UcVhOaFBFWUE4RC4kPykgRjEoVD42XEQ9V0A4UDcwQikjNh0WKREM' +
  'HwoIGQgIFAUEEgYGEAUEDQIBDwUDDgUBEQUAEQUAEQQAEgQAFQUAFwcAGggAIg4DKRIHMBQINhgMPB0MQyIQUCoZWC4dYDQiaTwp' +
  'bkEvbkIvZz4oWjMeTigYRiIVPyAUOx8UNR0SKxcOJREIIA4GHw0FIA8HHA0EFwkBFAoBEgkCDQcCDAcCDAcDCwQCCQMABQEAAgAA' +
  'AgAAAwAAAAAAAAAAAAAAAwEBBAMEBgYFDwkGFQsJGg8NHRQOHxUPIhQNJhgPKhoQLBwULhwULh0WMB8XMiAYNCAZMx8YMh4XNB4X' +
  'OCIbOSQcOScbOSgePjAmQzMoTjsuXUk4YEo3W0g3VUU6Jh8ZBgMDAwEBBwUGAwAAAgAAgUMujE85jldBglA8fFA8aEMxPCMXFwoF' +
  'DQcDEQsHHRQMOiYaXT4ufFA8jFpFmWVRoGpXpW1Yp21WoWZNoWVKpmlMp2lMrG5RrG9TrXJWsXJVtHVYuH1fuH5guYBkuoJntX9k' +
  'rHdcp3RapHFZn21WnGlSmWRQj1tIgU46dkQzckIydEg2dks6elA/elFBbkY4ZkEyZUQ2XT4yXUE1ak1CY0Y8VjsxUDcrTDInSi8l' +
  'RiwjQycgPSEaNRkRMBQMKAwHHgcEGQYFGAYGGQgIFgcHDwMCDwQBFgoGGAwGFwoDGAkCGQoCHAoBHQwDHgsBJRAFLhUINRcLPR4R' +
  'SCUSVC4aYzkmcEEveUY2fUo3eUY0b0AqYjcgVi8YTicWRSEVPyAUOB0SMhwUKxoRIxILHhAIGgsFFwkCEAQADAIADAUADAcBCgcC' +
  'CAUBBgMABQEAAwAAAgAAAQAAAAAAAAAAAAAAAAAAAAAAAQAAAQABAQAABgIBCQMCDgYFEAgFEgkHGA0JGg4JHhELHxINJRYOKRkR' +
  'Lh0WMiAYMyAZMyAZNSIaOSQdOiMbOCIaOCUcPi8kQjQqRDQqSjcpWUQ0YEs4Y08+WEk8JR0XBQMDAwEBBwUGBQEBAwAAYiUPbTIc' +
  'f0k0hVNAjGBNa0g0Nx4QGAsEDwkFEAsFHxQMPikdYj8weVA8i1pFlmJNnGVSo2tWomlSoGZNpGhNqWxPqmxPrW9SsXNWs3datXZa' +
  'unpevoJmvIJmuYFlt4BmtYBnsn5krXxjq3hgpHFan2tVn2pVmWRPjFdDfks4dUQyc0UydEg1eEw6dks5dEw6cUs6aUQ1VjUlVDQm' +
  'WTgsUTEmTi8kTC8iSSsgRCYbQCMZQCMaPSAYOhwUOBoRMhUNKhINJxEPJRAPHw0MGggIFAQCFQUCHAwHJBUNKBcPJhULKxkNKRYJ' +
  'KBYJKRIFMBYHNxoLPx4PTCcZWTIeaz8odkgyg087kFhElF1KkFtGgE83bkEpXzUeUysaRiMVQSIWOR4UMRsSKBcQIBAKGAwGEAUA' +
  'DAMACQAACAEACQMACAQABQMAAQAAAAAAAgAAAAAAAQAAAQAAAQAAAQAAAAAAAAAAAAAABAIDBAMDAAAAAgABAgAABAAABQEABQAA' +
  'BwIACAEACwQCDAQCFAgEFwkEHhAKIxQMJxcPLBsUMR8XOCMcOiUdOSQbOSccPi8kQTMpQDImSjcpW0Y2Z1E/alZFW01AJh4YBQMD' +
  'AQAABgMECAMEBQAAWR4IWyIMbDYigVE+j2ZTbUo2Nx4QGg0HEgsHDgcDHhIMPygdXz8veVA8i1tIl2JOnWZTpm5ZpWtVoWZOomZL' +
  'p2lMqGpNqWtOrnFUsnZZtHVZunpfwYRpwohtv4dswIpvv4txvYpwuYlvtoVtqnljpXNcpXFboWxXmGNOildCfUs3c0MvcUIucUMy' +
  'cUQzckg3cEk4bEU2ZD8xYj4yXjkwVzMoVjMnUDEiTCsfRicbQyQaRSYcRSceQSIZPB0VNhkRMhkUMBkVMBoVKxgVKRcUJBEMIxAL' +
  'JxUOKxgQNR8WOyUYRCwePiYXOSAPOh8NPx4NRiMPUSkXYDUicEApf0wyiVY9mWNMo2xVp3Baom1Wk19Jg1I6b0ErXjYjTikZRCMW' +
  'Ox8UMBoRJBQMGAkEDgMACgAACAAABwAABgAABQAAAwAAAQAAAAAAAAAAAwAAAQAAAgAABQEBBgIBAgAAAAAAAAAAAgEBCggJCggJ' +
  'AwMDBAQEAQECAAABAQABAgEBBgUDAwEBAwEABAAACAIADAMAFAkEFwsGGAsFGgwHHxAKKhkUMyAYNyQbOSccOywiPC8kPCwiSjYo' +
  'XEY2aVRAa1hIWUs+IhoUAwIAAAAAAgECCQQECgEBWiAKVBsGWSURbT4rglhFaUMyPCMWHRIKEAkGDAUCIhQNQikfYz8vfFA7j11J' +
  'mWRQnmdTpW1YpGpUn2VMomdLp2pNp2lMqmtOrXFUs3Zat3hdt3hdvoNnw4luw4twxZB3xpN5wpF3v5B2vYx0s4NrqHdgrHljrXhj' +
  'pHFammhRjFtEeks0bT4oZzkmZzknaT0saUAwaEAxaEI1aEM3Z0A2YzwyXDgsWjgoVjUlTi4gTCsgTSwiSCgeQSIYOhsSNRgPNBoS' +
  'MRgRLhcQMBoWMx8ZNSAaNyEaOCIaOB8VPCIWSSscVjgmUDIfTCwZTisXUCkVWCsYZDQgdEIshEw0jVM6mV9GqXJZtoBnvYdutoJp' +
  'qHNbmGNMg1E7bUAsWzUjTSocPB8UMBgPHgwFEAMACgAACQAACQAABwAABwAABgEAAwAAAgEAAQAAAAAAAgAABwECCQQEEAsLEAwL' +
  'BgMCAAAAAAAAAAAAAwICAgECAAAAAQIBAAAAAAAAAAAABQMCDw4NDw0KBgUDAwEABAEABAAABwIADwgFFw4KFw0KEgcEFwkFIRIL' +
  'MCAXNiYbOisgOSsiOSkgSTYoYkw7cltIcV1NWkw+HhYOBAEBAAAAAwAACwUFEAcFZCsUVR8JTx0JXC8bdEo3ZkIwRCsfIBUMEQoG' +
  'DwcDIxYNQyofYDwreEs3jVpGmGNPnmdUoGdToGdRoGVNoWVKp2pNp2lMq21PrXBUrnFWtnZcuHleu39kwYdrwYlvxZF3x5Z8xZR6' +
  'xZd9wpN6toduqXlirXplsH1mqHVfoW9Yl2dPiVlCeEo0ajsnXzIgXDEfXDQiXDUlXDcpXjksXzkvXTcsWjYpWTcmVzUlTy4fTCkc' +
  'RiYcQCEWOhsQMxQMMRILMBUMLBQLKxQLLxYPMxwWNh8YPSMaPyUbQCUZSCocUzIfYD0oXDgiWTMdXDMcYzYfbDoid0EqiE44llc9' +
  'nFxBo2dLtX1jwo1zyJJ6wo11toBopm1XkVpFeUk2Zj0rVTMjQCMXMRkPHQoEDwIACQAACAAACAAABwAACAAABwEBAgAAAQAAAQAA' +
  'AgAABwEDEAgJFQ4NGxcWHxoYDwwLAgAAAgABAAAAAQAAAAAAAAAAAQAAAAAAAwEABAIADgwIIB4ZIh8ZGRQQEQ0ICQcFAwIAAQAA' +
  'BQEADQkGGBENFQwJDwYCFgoFJBcOLiAVMyQZMiMbOCgeRjQlaFJBfGZTd2RTV0k7GxIMBgQCBQIEBQECCwYFEQkHeT8kZiwVVyIL' +
  'VycSbUEvbUg1SC8iHRAJEgoHFAoHJhgRRi4iYj4sdks3iltFkWBMmGRPmWROn2hRoGhPoWdMpGhMp2tOq25RrG5UsHFXunpgvn9k' +
  'u35ivIJlvoVqxY50xpN5w5F4wpJ6v493vYt1tIJsqXZgqHZfqHVfpHNbnW5WmGlRjl9KgVI+bkEwYjYjWC8dUysbUiwdUiwfUywi' +
  'UishUS4hTy4eTCkbRiUXPx4QOhsPNhcLMxQJMBIJMhUKMhcNMRcNMhcNMhcPNhwUOB0UPSAVRSgcTzIjWTgnZD0oa0Eraj8obD4m' +
  'cD8nd0Iqf0Usik41mFg+oV1BpGBDqGpNuYJmyJR5zZiByJJ8uYFrq29bmWJMhFE8bkIvXTcmSSocMhoPHAkCDgEACgAACgEACwMB' +
  'DAQCCgIBBgAAAgAAAgAAAgAAAwAACAIDEgkKGREPHxkWJiEeHRgWCQUEAQAAAgAABQQDBQQDBgQDBQEABQAABgEADgcFIhsYMyom' +
  'MCYhKR8bJRsYHRcUDAgGAQEAAgAABQEADQcEEgwJEAoGFAsFHhQLJhkPKhwSLh8WOCcbSzYnbVRBfGNRd2NTVkY9GhENBQMCBQME' +
  'CgUFDQQEEQUElFk7h0sudT8kbDkhcEMvb0g1RisfHQ8JEQgFEgkHJRUPRCofXjwqc0s2h1tFjF9LkF1JlF9JmWNLm2VLo2tPpWtP' +
  'p21RrG9UrnBXsnNZunxgv4FmvoFkvoJlwYdqxo90ypZ9x5R9wJB4vIt1v413vIdzrnxnrXxltIJrtoZutIVtroBno3NcmmtUjV9M' +
  'f1M/cEUzYjknWjQiVzAhUiweTSgdSCYaQyIVQB4QPRwPORoMNhYKNxgMOBkNOBsOOh0RPB8VPB8WPiAXPB4VPyEXRSYaTSwgWzsr' +
  'ZkQzZ0IvckUwfEw0fk01g082h1E4jVM5kVQ5mlk+pWNEqmNErWdKrW5SuoJo0JuC1J6Iy5F/uoBsrHNemmNMiFM8dUQvZTsoTiwc' +
  'MRkLGwoBDwMACwIADQQADwcEDwYCCwIABQAAAwAAAwAAAwAABAAABgAADAICEAcEFg0JHxcUIhsYFA0LBgIABQEABwQDCQYFCwcF' +
  'CwUDCwUDDgcGIhgWPC8uPzEwNygkMyQiMiIgJBkXDwkHBwEABQAABAAACAEACwUCEAsGFg8IHhUNJBkPJxoRKx4VNSMWTzcmd1pG' +
  'hWpYfGVXTz85FQwLBgECBAAACgMDDwQDDwIBtHlarnRWpG9TlGNKgFQ+bkk2SCwgHxELDwUCEQgFJhYPQikeWjgmb0YzhFhCi15J' +
  'j11Jk19Jk11FmGJIoWlOpWtPpWlOqGtRq21UrW9VtXZbu31ivH5iv4Jlv4Rnw4xwx5R6y5mByJmBxZR/xZSAwpF9uohzt4VuuYhx' +
  'vIx0vIx0uYpxsYFoqHhjoHFcmWxWj2NPgVdDd1A9b0k3akMzYj0vVjMlUS4gTSkdTSseTCocSykdTCofTCsgSyofSioeSioeSCgb' +
  'SCYbSScbUCwgWTYnZkAybUg2dE06d004glE5iVY+jVg/k1pBmFxCnFxCnlxApF9CrWdKsmdKsWlMsXFVvYRq0ZuE1J6Kx459t3xp' +
  'rXJenmVQjVdAeEgyaD0qUC4dMxoNHgsCEgUADgQADwUBEAcDEQgCDQMBCQIACQMCCQICCQICDAQDDAQDEAUEDwUDEgcDFAkGGA0K' +
  'GQ8MDQUDCQIABwEACgQCCwQCCwQDEgoJIxoYOS8rRjk2RDYzOisnNSUiLBwZHA4LDgUDCwIADwYFEQkJDAMDDQQCEAgDFg0GGxAK' +
  'IhYNJBcOKRoPNSMVUjonf2JNjHFff2haTT43FAwKBgICBgIBDAUDFQkIFAUDyo9vzJJzvIdrnGtSgFU+bEYzQigbGwwGDQYCEgoG' +
  'KBoSRCwhWzkob0gyglZAilxJkWBMkl9Jk15Gll9GmmNIoGdLomdMoWVLomVMp2hPrW1Vs3JZuHddvoBkwYVpx490zJl+ypmAzJ2F' +
  'ypuFx5mExpiCxJR+v493uIhxtoZutIRstYVts4NrqnpjpnZfpHRdoHJbmm5YkWhTjGRQh19Nf1hGdE8+bUk6akQ3aEM1ZUEzXzwv' +
  'WzkrWTcqWDYpVDMlUzEhVTIhVDAgXDYnZj4vc0o5fVE/gVM/hVZAh1U9jlc+lltCml5En2JGoWJGpGBFp2NFsGhLtGxOtWtNtnBT' +
  'uHlewIlvzJmBz5mFw4l3s3dlrXJeo2lVk11GglE7cEUzVzQkOR4RIg4FFwcAEgYAEQcCEgcCEQYBEQgEFAsIFQwKEgoJEgoJFw0L' +
  'GQ4MGg4MGw0KHQ8MHQ8LGw8LHBAMGQ0LGQ0LFgoIEQgFEQgGFw0LJRwZNCklPjMuPjEsOSomMCEcJhcRHg4KGAkGFQgGGAsJJhoZ' +
  'MyYkIBQSGAsIFgoFGw8IHBAIIRILJRcPKxsQOSYYVz4rgGROjnJffGVXSDgxEQkIBAABBAAACQIBFAgHEgQDs3hYtX1dpG9SiFg+' +
  'd002ZD4pOR4QGAcBDgUAFgsGJhgQQCoeVjclbUQxflM/iVtGjV1JjFlDj1tDlF9GmGBGn2dLoWhNn2RKnmJKo2ZPrGpUsGxVs3FY' +
  't3dcvYFmxo1zzJh9zZyDypuDx5yFxJiCxZmCxZiBwZN8vI11uYlxtoVttoVts4FprHxjsH9ms4Fpq3xkpHVennBbmm5Zk2pVjmVR' +
  'h15Mf1ZGelJDdU4/cEo6akQ1Zj8xYjwuXzosWzYmXTglYDklZz0qd0s5gVRCiFhFjltIk15IklxEllxDm11DpGVLqGlOrW1RrWtP' +
  'qmZIrmhKtWxOt2xNuG5QuXRXun5jwIpwyJZ/zZeDwol3snZmq29domhUlF1IjFlEeE06WjcmPCASJA8FGggAFgcAFQcBFAYAEQUA' +
  'FQoEGQ4KGA0KFw0LFwwKFwwKHBAMHhANIBENIxUPJRcQJRcRJxkUJxgUKhoXKhoXJxgUJBYSIRYQIxgSJhsVJxsVJhkUJRcRHxEL' +
  'GwwGGQsFGgsHGQoHHxANNiYjTT05MyMfJRUQHg4JHg8IHxEJIxILJBUMLBwRQi4eYkk2hGhSjXFdfGVXQzQsDggHBAAABAAACwQD' +
  'EAUEEAEAl109klo6hlEzekovcUQsXTYhOR0OGggCEQYAFgwHIhUNPCYaVDQiZz8rd046g1ZDillFiFZAildAj1tDk15EmWJGm2NI' +
  'n2VLnmRMoWVOqGdSqmlSrW1VsXJZun5kv4VsxZB2yph/ypqBxJeAxJmCyp2Gy52GxJZ+wZF5wpF6v452vYt0vIpyuohvvIlwuodu' +
  'soBnq3pjqXdipHVem21Xl2lUkWVRiFxLgFREfVJCdk08bkU1aUAvZDsrYzsrZTwsaj8rcUUxf1E7j15Kl2VQm2VQnGVPoGZOpGlO' +
  'p2pPqWlNrGlNsm5RtnJVtG9SsWlLsWhJtGpLum9Ru3JUuXZYvYJnxpN6y5iCyJKAv4R0tHdnrG9dpGhVmWBMkF1JeEw6WTQkPR8R' +
  'KBEGHwsBHQsDGwoCFgcAEgQAFAcAGAwGGA0IGQ0KFwsIFQkFGQsGHA0IIhELJBQNKBgQJhYPKRgRLhwWMBwXMBsWLxoUKxgSIxQM' +
  'IREKIRILHQ0HGgsEHg4IHg8IHxAJGwwGHAwHGwoHIQ4LMh8bRTIsOSYgMR4YJhUOIhEKIhIKJxYNKRgONCIYVT8xcllFh2tVjHBb' +
  'fmZXQzQsEAkHBgEABwEADgYFEQUEEAEAjFIziU8wgUord0Mpbj8nXTUfQSIUIw8IFwkDFQkFHhAJOiUZUzUlZj8rc0Y0f1E+hVRB' +
  'hFI9g1E7iVc/kV1DlmBEmWBFmmBImV9ImV1Gn2JMqWpUrG1WsHBYtXdevIFpvYVtwYx0wo94vo54wpN+y5yGzJyHxZZ/wpF5wY94' +
  'uohxvIpzwI52v4tyu4ZttH9msn1krHhgqHVdo3FZnGpTl2ZQj19LhVZCf1A+f1E/d0s4bkIxbD8vbEAwbEAwcEQzfE05iFdCkmBM' +
  'nmlVp3FcrXRfrnNcsHNas3VZsnNWsm5Rsm5Rt3JVuHJVtG1PsmpMsmpLtm1OvHJTvHVWvX1fxItvz52D0p+JypSCv4R0s3VmqGpZ' +
  'oGNQl11Kj1tIeEs4WjQjPR8QLhUHJBAFIQwEHgwDHAoCGQkAFwgAGgwGHhIMIBQOHRAMGQwGGQkEGgoEHgwFIxEKJxYNKRcPLhoU' +
  'LhkSMRoUMhsUMBcQLBUOJhAJJRAJJhILJBEKHw0GHw0HIhEKJRUNIhEKIBAKIRALLxwWOiYfPScfOSMbNiEZLBoRJxcNJhgOKxgQ' +
  'MBwUPikfZEw9hmtXj3Jbj3NefGVVPzEnDwcFBwEACwMBDwUEEAMCDwAAk1g6klc4i1E0g00zeEgwaDsmTCocKRUMGQsFFQsEIBIL' +
  'PSkeVzsqZT8rb0Mxek48g1NBg1I9gVA6iVg/j1xCk19EmGBGlFxCkVhAkVdBm19KomZQpWhRrW9XsnNat3lgs3dfuH5nwYpzv4t2' +
  'w5F9y5mFy5mEwY95vot1vot1t4Vus4FqtYJqt4FptH1lsHhgrHVdpm9Yo21Wn2tTl2JMj1pEh1M+f006eko2fEs4eks4dUU0dEU0' +
  'eEo5fE07g1RClmVRoG1YpXBbqnNgs3hmun9qu4BpuXxjuXxftnZZuXVXundaunVYtW9SsWtOsWtNtnFSvHVWvXdXvXlbvoJkxo9z' +
  'z52D0J+IypOBwIV1tndpqWlaoWJQml9KkVxGfU87YjooQyMWNBkMLBYKJA4EIQ0DIxAGIA8EGwsCGwwFIRQMJhkRJhkRIRQNHw0H' +
  'HgwGHQwEHg0EIA4FJhIKLhkQMxsUNh4WOiEYOh8XOh0WNBoRMBcOMRoRMRsSKhYOJxQMLBoSMB0WLBsUKRkSKxsUOiggPiohPSYc' +
  'PSUaOSQZMB0RKxsPKhwSLhwUNSIaQzAlZE09im9akXRcjXFcfmdWQDIoDggGCQMBDQUDDAIADQAADwAApWhLpGdJnF9Ck1tBilc/' +
  'eEo1WDYmMhwSHg8JFw0GIRYNPSofVzsqZD8ucEY0eU07flE9f086fU03g1M6h1Y7jFg+k11ElF1Dj1c/kFdBl11InWJNnmJMpWhQ' +
  'qGpQrG9XrG9YsXNeu4Bru4Juu4RyvYh1vol0wY13wYx2wIt1v412uohws4BotH1ms3ljsHZgqG9ZpGtVo2tVoGpTkVpEilM+hE86' +
  'gEw4fUo1gE46g1E9glA9hFNAillIkF9Om2pYqXVjsXxptX5ruIBuwYZ0xIp2wYZwvoNqv4NovH5ivn1fvXldt3NWsm5Rs29StXFU' +
  'unZXvXlavnpcvn5gw4hrz5l91KOJ0qONyJODwYZ5unptrWxepmdVm19Mj1lEfE05YzooRiUWOB0OMxsOKxUJKBEGKBQIJBIFHw0E' +
  'HQ4FIRQKJxoSKhwWKRoSKRgQJxUNIhEJIA8FHg0DIg4FKBQKMhsRNh0UPCIYQCMaQiQbQSMbOyAZPCEYPCMbOCAYNR4WNyIaNiEb' +
  'Mh4XLhwVMB4WOCYdPSgdQCkdPSUZOyUYMyASLx8SMB8UNiEbPCcfSjYqaFFBi3Bak3ZgkHNeeWNSPzAnDggHCwQDDgYEDAIADgEA' +
  'EAEAs3NWrG5QpmpMrXVapnNbjl5KakU1QCgeJBcPGA0GIhYNOCYaUTYmY0AubkQyckY0fE46gFE8f1A6fk42glA3ilY8kVtCkltD' +
  'jVY/i1M9jlZAll1ImV5Jml1Gn2JLqGpTq2xXp2hTpmlVq29ds3hntHpptHpou4VwvohyvIVvvIdxuIVttoFptX5nuH5otnpmrnRe' +
  'rHJcqW9anGNOkFdCi1I9h1A7ilU/iVU/h1M+ilZBkV1LmWdToW5cqndnsH1rtYBvu4RzwIp5xI18ypCAyI99wYhyxIhxw4ZtvYBk' +
  'vHpeuXZatHBUs3BTuHVXuXZZu3hbvXpcv31fvoBjxIlt05+E2aiQ1qSRypSEwod6uHdsrGpdpmZVnWBNkVxGfE05XzcmRCIUOh0O' +
  'Nx4QMhsOLBYKKhQIKRUJJhUKIxIJJBQMKRkRLh0WLh4XLxwUKxkRKRkOJxgMJRIIJBAGJhEGLBULMBcMOB0RPiIXQSUaQiQcQSQd' +
  'QSMbQSYePiMbOiEaOSIbNiAaMx4XLB0VLxsRNSEXOiQZPycaPiYYPigaOCQXNCQYNSIYOyYeRTEnVkE1cFlJkXZgmX1mjnFed19R' +
  'QTIoEgoHDwcFEAcFDAEADgAADwAAvX9ft3hZsnVWvodrvIhwnmxXdE49Si8jLBoQHhAHIxcNNSIYTTElXzwubEEwb0Mvdkk0fk86' +
  'glI8f043gU84hFI7jFhBjVhBhlA6gks1hk44jlZBj1ZBkVhBml9LomdSpmlVnFxKl1VEn15OrW5dsXJis3ZjtXlls3djsndjs3pl' +
  's3xktX1luX5ovH9oun5osnZgsXVfqW5ZnGNNk1pEj1dBj1hCkVxGkVxGlF9KoGpUpnFdq3dlsX5ruYVzwo59xY+AxI+AxpGCypOD' +
  'zZaDxo56w4l0xYhywoNswoBpvXpiuXVbt3JYuXVZv31fwX5gvXlbvXhZwH1cxIRmy5B01KCI1qSQ1aGQzpOGwYN2unhsrGpeoWJU' +
  'mmBOjlpIek07YDgoRiQVPR8QPCAUOyASNxsOMxgMNBsPNB0RLxkNKxYMLhgOMh0WNB8ZNCAYNSAZNR8XNR4WNBoSNBsSMBgNLhYL' +
  'LxgLMBgLNRsOOR8SPB4XQCEbQCIaQCQcPSEaOB4XNhwVMxoUMRkRMBkQMxwROCEXOiIYPSQZPyYbPiYcOiMYOSMYPCYcQyshUTgs' +
  'ZEw9eF5Mk3Zjm31okXVleWNVPzEoFAsIFAwIEQoFDQMAEQIAEgAAx4dnvX5dt3pbvYNnuoRroG5ZeVE/TjAjMR0RIhIJJhgONSMb' +
  'SS4kXToubEMxcEYwdkk0f1A8gVE9fk04fUw3gk86i1dBjVhChE85gEkzgko0iFE8ilQ/j1hCk11Im2BNnF9OllZFklFBllVFnl5O' +
  'pGNSrG5bsnNfrXBbq3BbrnRernNcsHRdt3hju31nuHplsHNdrnJdq3BboWhTnWROoGhSomxVn2pTnmhTqHJdsXxntYBruINwu4Zz' +
  'xZCAzpmIz5mJzJeIxZGDxZKByJOBxY55xYt2wYRuxYRuxYBqwH5mvXhivnliwX1jxIFlw4Bjv3lbvXdYwX1cx4dp0ph92qSO2KOT' +
  '2aKUzpKFvoByuHZprWxfnl9Tk1pKhlNCdEY3WzQkRCIVPh8UPiEVQCIWPB8SORwQOx8UPCAWNxwSMhgOMhgPMxoSNBwVNR8XOCEa' +
  'OSEaPCMbPiQcQCcePiQaPCMYNx8UNB0PNBoNNRkNNxoROhsVOhwUOh0VORwUNxsSNRoRMxkPMhkPNRsQOR4SPSIYPyQZPiMZQSYb' +
  'PiQZPiQZQigdQykfSS4iVz0walFAdltIim1YknNfkXZmdmBTOCkiEQgGEgsHDgcBDQIAEgIAFwAAwH9evHpZvHpaun5fsXdenGlV' +
  'eFA/TTAjMh4UJxkPKhsRNiMbSC4jWjgpZ0EsbUUudUo0gFE9f087eks2fUw3glA7h1Q9iVQ+hVA6g003g0s2hU04iVM9ilQ+jldB' +
  'l11JmFxJlFZFlFVEk1RClFZFmFlIoWNQqWtXqm1Yq29asXRfsnRfsXJcs3NetnZgsnReqm5ZqW5arnVfq3RernditX9ptH9prnlk' +
  'sHpmtoFtuINwv4p3xZB/xZCAzJaGzpiIx5GDw41/v4p6v4p4xY58xo55xop0wIJrw4Jrwn9nwH5lwH5kw4BnxIBmw4BkwH1fwX5f' +
  'v3lbvnlawoJkzZJ42qOP3aeZ3aWZz5OHwYJzu3lssG5jn2BUkllJg1FAckQ1WzQkRiQXQSEWQSQYQyYaQCMWOx8SPCAVPyMYPiIZ' +
  'OR8VOB4VNRwUNRwSNx4XNx8YOB8XPSMbQyogRi4jRisiRisgRCofQygcQiUaPh8UPB8VPB4VOx0SOh0SOh4SOh4UOB0SNx0ROB4S' +
  'OyAUPiMXQCQYQCUZQCQZQicbRCgcRisfTzMmUzcrUzcqXkQ2cVdGfmNPim1YjW5bjHFibVhMMCEZEgcDFQkFEAQAEQIAGAUAHgUA' +
  'sm9QtXJQtXRUsHNWo2tTjl1Lb0g6SCshMR0UJxoQKRwSNiIZSC8iWTkoZT8rakMscUUxekw4eUo2eEk0fUw3fUs2f043gU02gEs1' +
  'g0w3gUk0gEk0g004hlA7i1U/klpFlFlFk1ZDlldEl1pGl1tImV1KoGRQq29bs3Zitnllu31pu31ovHxpu3xounpmuXpntHdjrnRf' +
  'sHdgsXplt4Ntv4t2vox2vYl1wo56wYx6wo19xpGAxY9/ypOEyJKExpCCwox9wIl5voh3u4VyvYRxv4VvwYRtvX5mvXxkw4JoxYRq' +
  'xIJowoBmxoNox4Row39jvnxevXhbwHxdxIRoz5N83qiW5a6g3qaazZGFxYV3v35vsG5ioGJVk1pLg09AcUI0WTIjRiMXQiIXQyYa' +
  'RikcRCYZQCMWPyMYQSUaQycdQSYbPyUaPCMZOyEXOiAYOyAZOiEYPCMZQyofSC4jSiwjSy8jTTAkTjAjTi4jTCofSSoeRCcbQiUY' +
  'QSMXQSUYQicaQSYZQSYZQicaQygbRSocRSodRisdRiseRiocSS4gSi8hUDUnWDwvWDwvX0U3dFlJgWZRjnFcjnBdiW1dZ1JFKRsS' +
  'EgYCGAgFFgUAGAUAHwgBKA4HoWVJpmZIpWhLn2VMj1pGeU08XTkuPSMbKxkRIRUMJRkPNCIYSC8iWTsrZkIva0Uvckgzdkg1d0k0' +
  'fEw3fk45fkw3f003f0s0fkkzgUw2g004gEo2gk05h1I9ilQ/j1lDk1pFkVZClFdDl1xInGROomlUpmtWrHFdtXhltXllvH5rvX9r' +
  'tXVisXFeuHdluHlmsnVis3hluIBruYRuu4hzw5F9xZOBxpOCyJaEwY5+xZGCxpKCvYd4xI5/wYt8wIl6wot8wYp5vod1vINwuoBs' +
  'uX5nvoFovn9lvXxiwX9kx4VryIZsxIJnxYRoyIVqxYFmv3xeu3hbvn1fx4hs1puE57Ce67Wo5ayh0ZaIxIR1vn1vtXFmpWZamF5Q' +
  'hlFCbz8yVi4gSCQXQyQWRCcbSSocRigZQiUYPiIXPiIXQyccQyccQiYbRCofRCgfQCQbQCQaPSUbPiQZQiccRCccRikeSyshUDAk' +
  'UjElUzEmUzEkUTMkUTMjTzEiTjAhTjEiTzIiTTAhTC8gSjAfTDAgTC8gTTAhTjEiTzIjTzIjUDQlUDMkUTUlVjkqWDsuZUg5fWBP' +
  'iG1WjXBaj3Fdh2tbXko+IhYNFwkDHwwIIQ0HJA8GKxEJNhcPiVhEjVhCjFZAg1A9ckQ2WzYoRCQcLBcQIxQMIBUMJxsROCYcTDIm' +
  'XDwsZUAuZ0IsbkMvdko2ek04eEo0eks2f045glA6f002gEw2gk04hE46gUs3fks2g1E7hVI7iVQ+jVZBklhCmV1JnWNNoGpTpW1Y' +
  'pWtVoGZRpmtXrXJesXNgsHJfqmxaq21buHlnv4NvwIZyxIt4xY58xZB9xZJ+yJeDy5mHy5qJy5eGw5CBw4+AwY1+vId2uoRyuYJx' +
  'uYFwvYV0voVzuYBtuX5quHxnt3liu31ju3xfuXlcvX1gxYZryohuxoRqxYNpxYRox4Row39ku3dcvXpfxods152G6bKh67Wp5a2j' +
  '05iLw4R2vHprtHFlpGZZl1xPg00/azsvWDAiTSgbSCcaSCkbSSocSSobRSgbPyMYPCAVPyIXQyYbRikeSCsgTTAjSy4iRSkeRSof' +
  'RSkfRCccQyYbSSkeTiwhUS4jVDImVjMmVDEkVjUlWTkpVzkoVDYmVTcmVTcmUzYmUzYlUjYlUzYlUTUjUDQiVDcmVjkoUjYkUjYl' +
  'VjkpVzspVzsqWz8wZko5fGJNjXJbj3Fbi21ZhWlZW0Y7IRIMGwsFKRUPOiIbQSgePiEXQCEYXDwxZD8zZT8yWzcsSikhOB0UKRIM' +
  'Hg4IHxUNJRsSLiIYOCUbSzAkWjcoXzonZT8qbEEudEg0ek04ekw2fU44gVE6f043f042fks1fUo0f0o3gk06gE05fUs2fUs1gEw2' +
  'hlA6kllDn2VPoWhSnmhRompVp25YoGZQnWRPpGtWq3BcsnVjtXlnu4BtxIp1y5F+y5F/ypKAzpiFz5qHzJiEyJSDxpOCyJaGxpKD' +
  'x5ODxZCAvIZ1uoNytHxrtn5stn5rs3lotXpnuX5pun5puXpltHVbt3dcuXlct3hau35exIVpx4dsxYRqxoVrxoRqyIZrxYJowH1k' +
  'wX9myopy2p+L5a6g5a6j3qee0JOJxIR2u3lqsG5foWJVklhMgEk9aTgsVywgTScaSicaSisdSywcSyoaRikbQiUaPiEWQCMXQyYa' +
  'RigdSywhUjMnUDIkTS8iTS8jSishSiofSCccSCccTiwgUi8iUzAjVDAjUzAiVTQkWzoqWzsrWTgoVzgnVTcmVDYmVDcmVTcnVTcn' +
  'VDcnVTgoVjkqWDorVTcoUzUmVzoqWj0uXD4wXkIyZko3d1xGjXFak3ZfjG5ag2hYUj40HhAJHAwGLxcRSC8mXEE2TjElRCQaKRsZ' +
  'NiMhRTEvRDAuMiAdHxALFggDFQkDGhUMJyEYLyMZNyQZSy8iVzYmYDknaUEucEUyckUydko1eEs1gFE7gVA7ekozeUkyekgyeko0' +
  'ekY1fUo4f005eEgzeEYxfko0hlA5kVlCmF1GmmBJmF9JmmJMpWxWpWxWpW1YrXZgtn5puYBtuIBtv4hzx5F9x5F+xI58x5KAz5qH' +
  '0ZyKy5eEx5GCxZCBwo59wY18xZB/wox6uoNxtHpqrnRisHVjsHRisHVitXlltnlltndit3ZetHNZt3VZu3pdunxcvoFiw4Now4Jp' +
  'xIRqx4dtxYRqxIJpw4FnxIFoxYNry4t015yK36eZ4auh26SczpGIxIR4vn1vsnBgomNVlFlOgktAbDowWi8jUCkdTCkdTC4fTS4e' +
  'SyoaSSkbRCccQCMXQSQYRCUaSCkcTCwgVDQnVTYoWjorWTkuVDQoVDMoUS8iTCkdTSodTywfUS4gUjAhVDEjVjQmWDYoWjgqXDor' +
  'XDssWTkqWzssWjwuXD4vXD0wXT4yXT8yXT8yXT8yWzwwWDksWDksWTsuXD4xZ0o5cFNAfWBLi29YknVei2xYfWNSSDUqGg4JIxQM' +
  'OB8ZUDYscVVKVzkuPyAVFxccJCEnOzY7Qjw/MCsrGxYUEQsIEAoEGxgPKCUbLCMYPCofUDMlWjYmZz0scUY1dUs3dEk1eE04ek84' +
  'f1A6glI8fUw1eUkyfUs0fUs2eUY2eUY1fUs4eUo1ekk0glA4ilU9jFU9kFc+ll1EnmVOn2ZPoWhRpm1XqHBbs31nuIFrtX9stoFt' +
  'u4dzwo56yJSBx5KBzJeFzpmHxpB/v4h4ypGDx5GCv4l4wox6xI19vIRytXxqsXRjqG1ZpWlVrXFdt3xoun9ptnhjtXVesW9XsW5U' +
  'tnNXu3pbvH1cvoJiwIBlwYFnxIRqyIhux4ZsxoRrxYNpxoRry4hvy4x205iG3aaY5K6k3qafz5GIxIR3wH9wtXRlpGZYlltPg0xB' +
  'cT80YzcrVjElTy4gTS8gTSsdTSwaSyscRSccQCIXQCMXQyQZRScaTS4fVDMkWjkpYkAyYj80XTovXTksWTUoVDEjUS4gUCweUzIi' +
  'VjUlVTQkVDEkVTIjVzQmWjcqXDouXTwwYD8yY0I0ZEU2ZEM3YEA2YEA1Xz80XT4zXDwyWjswWzsvWzwwYkI1aUw8blE+hWlTjnJa' +
  'jXBZiGpXemJSQTAlHBAJJxgQOyMdXEI4fWBUVDYoOxsPHCQqICcxNzpDPkJKMzY4HyEhFBQREhAJIh8XKycdMSYbQC4hUjcnWzko' +
  'akIxdk05dEs2cUYyd0w2fE84ek02f1E6gFA5fUw1fUs1eEYyd0Uzekk1fUs3fUw3gE44hVM7ilY+jFY+j1hAl19GnmROomhRpm1X' +
  'rnRerHNetX1ntX1ns31ovIZyxI99wpB8xJB9x5KBzZeEx5GAu4Ryt4Bvw4p6xIx8wIh3wol3voVyt31rtnpot3ppsHNgpWlWqW1Y' +
  'sHNesHRerXBZsG9XrWtRrGlOsGxQtnVXuHhZu31dvX9kwIJnwIFoxYVux4dxzIpyyodvyIZuzopzz4551ZmH36ia4q2k3aif0ZeM' +
  'xoh6wH9vtXNkqGpbml9ShlBDckI2ZTouWzYoUTAiTS8fTCscTCsaSiwdRSgdPyIXPyIWQSMYRSYZTy8gUzMjXDsrZEAzZT80YDsw' +
  'YDwvYDwwWzgrVzQlUzAiVDIjVjUmVTMkVjMkVzMkWTcoXTkrXTsuXz4vY0EzZUM1ZkY3aUg5Z0M3ZUE1ZUI2Xz0yXz4yXT0xWDcr' +
  'VTUpWzovZUY5bE89gWRPh2pUg2ZRg2lYcVpPNiQaGw4GJxgPPCQcW0A1bFBCSSodORsPHSUrIiw0OEFJPkhOMjo/HyYpERcVDxAJ' +
  'JCAYMCUcNSUaPysdTzclWj0paEMvdk04bkQva0Aqckgxd0w1dks0fE43fk44fUo2d0UxdkQweEYydkQwd0Uwfk01glA5g084gU42' +
  'i1Y+kl5GklxEll1IoGdSqG9ZrHJdqm9atHhjt3xmtHllun5qw4t4x5F+xJB9wo16x5B+xo99wYp3vYVywYh3w4h3wYV0voJwuHxq' +
  't3ppt3pouHxqsHNgqW1bq3Bbqm9ZpGlRomZMpGRLpmRJqWVKqWdNrm5TsXBWtnZevoFowINqvoBov4BqwoNwy4p0yolzx4dvy4px' +
  '0JB31pmG3KWW3aie2KWa0pmOyIt+u3xvs3BkqGpbnGJTiVNFc0M2ZDssXDkpVDMjUTMiTjAfSCkZRSgZQyccQCQZPSIWQCUYRioc' +
  'TS4gVDMlWzkpYjwuZUE0ZEE0ZkI2ZUE1ZD8zYz8xXDksWTYpWjcqWzcoXDYmXzopYj0uZT8wZEAwYz8vZkQzZUMyZEMyaUU1aUM0' +
  'ZkEyZD8yXzsuXjwvWjksUTElTi8jTzMnXEA2Zks6dlhFfl5MfF9OeGJUYk5FKRgUGgoGKhYOQCUbVTgsUjUpPB8VOB0WGB8mJjA3' +
  'OkNLPkhNMjs/HycrEhkXEBQLJCIZMCYcNCUZPiscUDglXD4rZkAsc0o1bUIsakApcUYwdks0d0w1f1A6gVA7fUs3eEYyd0UxdEMv' +
  'ckEsc0MueUozf043gE02fEszhFE5jVtDiVU+jlhBnWdQqHFbrHRdqW9aqW5ZsXVfrnJdsnZiuYBswIl2wop4wop4xYx6xo16wYd1' +
  'vIFvvYJwu39tuHxpt3lntXhmtXdlsnVjq29coGVRn2RRqG1ZqG5XoGZNnWBGnl5FoF9FpWNKqWhQrm1WsXBZtnZgv4JpxIduwoVu' +
  'voBrwYJuxIRwx4dxxoZux4dvzY110ZSB1p+P2qac1qGazZaKxIh6uXhrsG9fpmhanWRWjlpMeUs8aUAyXTorVzYnVjcnUjQjSSsb' +
  'QycYQSUaPSEWPCEVQSYZSCseUTIkWjkqXTsrYDwuaEI1aUM3bEY6akQ4akQ4akQ3ZT8zYz0xZD4xXzkqXzkpYzwrZD4uZj8vZ0Iy' +
  'Z0MzaUg2ZUQyYkAuZEAwZj8wYjssXDcpWTYpVzYnUTMmTzEkTC8iSS4iTzUpW0AydVhFeVlJcldIcVtPVkQ8IhENHQsHLxgORSgd' +
  'VDUpQyUbNRsSPCYgGB8mISoyNz9GOUJIMDc7ICYnFxwaFRcQJSIaMSQcNSMZPSkcTjglXkEuZUArc0o1cUYwb0Quc0kyc0gxdUgy' +
  'fU44f045fEs2f045fUw3dkYxc0QvdUYxd0gyeks0gVE5fU01fU01hVQ8iFY/jFhAk15ImmVOomxVpW1WomlTpWtVp2xXrnRftHln' +
  'tXxpuoBuvoRywYZ0wIVzvIFvvYFwvIBut3lnsnVisHNfq29bqWxXp2pWpWlUnWJNmV1JmV1JllxElFpBmF1CnV9GoWBJp2dQsG5Z' +
  'tnVitnZju3xpvIFpwoZtwoZuwoRuxIVxw4RwxYZwyIhwx4hvzY131ZqH16GS1qOY1KCXzJSJwYR2unlqrG1domZXnWVVkV1PgFFC' +
  'b0Q3Yz0wXTwvWzwuVTcmSywcQyUYPyMYOyAVPCEVQicbSCsdUjMkWzorXjwsZD4waEE0aEE0bEU4a0M3a0Q3a0Q3aEA0aEE0aUI1' +
  'ZT4wYzsrYDopYDsqYzwrZD4uZkExZ0QzZkUzY0IwZEAwYz0vXjkqWDUnVjQmUzMmTS8iTC8iSiwhRSofSC8iVjsscVNAdVdEcVdG' +
  'bFdKSTcvIBALJRIMNx8VTjAkWDkuQyYcOiEaSDYxJCs0GiIqLDU8MztAJzAzHCIjFhsaFBUQIR0XLiIbNyUdPyoeTTYkX0IuZkEs' +
  'dUs2dUo0ckYwdUozdkozdUgxeUs1fEw3eks2f086fU03dUYydEYxc0Ywc0YwdUgxfk83f1A4eUszfk42h1c+jFtCj11Fkl5ImmVN' +
  'o21VoGlSn2dQomlTrHJds3dktXlmuHxpv4RxwoVzvX9tvoBuu31rtXdmtndkqm1Zo2dSpGhSomZPoGROoGdPmmBKkVhBilE5iVE4' +
  'jlU8mF5En2JLp2hSsXBcuXhlunlnuHhnun1rv4Jrv4FqwYNsxIZww4Rvv4BqwIFrx4dwy4t00ZJ+152L26WY1qKY056TzZKHw4Z3' +
  'u3xtq2xdn2JVmmBSj1tMgFFCb0U4ZkEzZEI0XD4wUzUlSywdRCcaPyIXOh8UOyAUQSYaRiocTjAhVjUmWjcnYz4vZj8yZj0xbUM3' +
  'cUk7cEg6b0Y5cEg6b0Y5akE0akE0a0I0Zj4vZD4uZT4uYz0sYj0rYD0rYkAuX0AsXjsrWjYnVTIiUC4gTSweSisfRigdQyYbQSUa' +
  'PiUZQikdUTYnZUg2a047bVVDX0w/NSQcIA4IKBYOOiEXTzEkVDcrRCsiQC8nUERALjY9HycwIioyKDA2ISgrGR4hERYWDQ4LIBsX' +
  'MSQePCoiQi8hTjclXkIuZ0Iud004eE03c0gxdks0eEw1d0ozfE03fU04eUs1ekw2dkgycEMvcEQvcEQvbkErb0ErdEYwfE02eUsz' +
  'fU42hlY+i1tCj11Gkl9Jkl9JmWVOmGNMmGBKoGhSqW9bsHNfsnZjtnhlvH9rv4Fuv39tvX1qs3Jgq2xZqGlVomRPnmBLoWVOoWZO' +
  'nmRMmmBJkFlAhE01gEgwhE00kVpBnmVNpGlTrnBbunpnvX5ruHdntXVmuXxqv4Fqv39pw4Nuw4Ruvn9pvH1mwIFrxodxzY53z5F+' +
  '1ZuL26WZ26ec16GW0JSIxId3vX1urm5foWRWmF9Qi1dGfE0+bkQ2ZkI0ZEI2WjwvUTMlSywfRikePyMYOx8UPCAVQicaSCsdUDIj' +
  'VDMkWDYmYjwuZjwwaD4yb0Q4c0k8c0k8ckg7dUs+ckg7cEU5bUM2cEg4bkU2aUExZT0uZkAvYz4sXzwqXzwqXDsoWDYmUzAhUC4f' +
  'TSsfRSYZQiUYPyMYOyAVPCEVPCMXQikdUTYnX0MxZko3ZU08TjsvJxgOIQ8HKRYLPCIWSiodSi8iQCojQzYzU01MMjpBKjQ7Hygv' +
  'HiUqISYqHyIlFBcXDA4LHRkVLiEcOykhRjMlUDknX0Iva0YyeU86fE84d0s0eEw1dEgxdEYweEo0d0kzfE03fE03dkgzcUUxb0Mw' +
  'b0IvbkIsbkErcUMudUYxdUYwekw0hFQ8iVlBi1lCjVtFkFxGl2NNmGNNl19Km2ROoWdTrHBctHdltXdltndkuHhmuHdltHNgrWxa' +
  'qmlXrGxZqGlUomRNnmNMml9Il11EjVU8gkwzekQsfEUshU82mGBIoGdQq25buXhmv39svH1qtXVjsnNgtXdkunpnv4Bpv4BqwYJr' +
  'voBowIJpw4Vux4lyz5B60ZaD2Z+Q3aec26eb16CTzpKFwIJxuXlps3Nlpmpcm2RTildGeEs7bUQ3ZD80YD4zVzgsUDEmSiofSCoe' +
  'QCQZPCAVPSEWQicaRiocUTMjVzYnWjgoXjkqZzwwbEA0bUI1cUU5dUo8eE1Adko9d0s+c0g6dEk7cEY4cEY4bEM0akIzZT4uXzop' +
  'XzkoXDooWDYkVDIhUjAgTy4eSyodQyQZQCMXPiIWOR8UOSAVOyIXRCsfWD0vZEk2Z0w5Y0s6RDIkIREHHw0EKRIHOR0QQSMYQike' +
  'QC8pSkNAUlVUMTpBMDlAKjQ6ICcrICYpHSEjEBUVCgsJFxIPKx8bOCYfRDEkTzcmXUAsa0Uxdkw2eUw2flA6fU45dkYydEUwekw2' +
  'eEo0ekw2fE04dkk0c0YzdEg0cUQxcEMwdEYyc0MucUEsdEQveUo1glI7iVhAjFpDjFlClF5JmWNNmGJMnGRPnmZRn2VRpmlWsXNg' +
  'tHVjs3Ris3NgtHNgrm5brWxasG9drGxZpGVPn2BLml1IlFlBjlU8gksyeEMqd0IqgEwyjVc+nGNMpWpWtXdkvX5rvn5ru3pouXll' +
  'unlmt3hjunlmwIBqwYNrxIZtxYdtxYduw4Zux4t00ZaA1puI2aCR2qWa16KZ1Z2RzpGDwYJwunlosXNkpGlanWZWj1xMfE4+bUU3' +
  'YDsxWTcsUzUpTzAlSiogSSsgQyccPSEVPCEVQicaRiodTzAiVTQlVzQlYjsubEI0b0M1cUU3dko8fFBBeU8/dks8dks8dEk6dUo7' +
  'cUU3bUI0bkU2a0MzYjsqXDcmWTUkVjMhUi8dTiscTSseSSgbQiQXQSQYQCQZPiMXOCAVNx8UPCQZSTAhWT8wZEk3ZUs4XEY3OCYa' +
  'Hg0EIxAGLBYJOBwOPyIYPicfRTk1UVBPUFhaMjtCMDk/MDk+Ji4xGyAkEhYYCw4PCwsKFxIPMCQgOykiRTImTzgnXD4raEMuckkz' +
  'fEw3f1A6fE03dEUwckMuekw2eUs1eEw1eEw2c0Yyb0IvdUg0d0o2dUYzd0k0c0Qvc0IueEkzf045hFI8hFI7iVZAjVlDmGJMnmlS' +
  'nmdRo2pVp21asHRitnhmtnhmrnJeq25arXBcsHFerm9csXFeqmpXoWJPoWJNoGJNmVtIj1Q+iE43ekQsdUEoekYvi1g/mGBJn2VQ' +
  'q25bvH1qwYFvwYBtw4Ftw4NrwoJqv4Bnv39qwoJtyIhxy4tyx4luyIpwxopxy4530ZSB1ZmI1ZyO2aOY2KOY2J+T0ZSFxod1v39t' +
  'sHJjnmRVm2RUkl9Pf1BBbkQ3Yz0zWDYrUjMoTzAlTS8jTTAkSSwhPCAVOBwQQCQYRSkbTCwfVDMlWTYnZD0va0I0bUI0c0g5dko7' +
  'd0w8fFBBek9AeU4/eU9Ad009cUU3b0M1b0Y3a0M0ZT4uXzkoWTQjVTEfUS4cTCkbSSgbRCYZQCMWQSUYQSQZPCIWOiIWOiMXQCkd' +
  'TTUnVTsqXUMxY0o3VkAyKhkOHQ0DKBQIMxsNOx4QPiMZPyslTENBUlZYTllgNj9ILzc9KTE3HyUoFhsdDxEVCw4PDA0MGhUSNCck' +
  'QDAmSDMoUTkpX0Iwa0YxdEozfVA5f1A6fU44dEUwb0AqdUYxek02eU42fE85d0s2cEEwcEEvd0k1eUo3eEk2dUQyeEkzfEs2f004' +
  'hFE8hE87hVE8ilRAl19MoGpWoWpWpGtYpmtZsXVjvIFts3ZjsHRfs3djsHNerXFcs3RisXJeqGlVoWJOomNPnWBLj1M+hEk0fkMu' +
  'dkApeEQshFA4kl5InGROo2dTtHVjwYFuxYJyyod0yodzx4VsxIRrxoVryolyy4p1zIp0zIxzy4xyz5F2zpJ5z5F81pqF2KCP2aKW' +
  '3Kab26ab1p6Qz5GDxod1wIJvtHdnpm1dnmhXj1xNfE0/bkQ3ZkE2XToxVDUrUTMpUzQqVzkvVDcsRSgdORwRPCEUQSQYSSkcVTUm' +
  'XjssZT4wZj0vbEI0dkw9dk0+dEs7d04+eE4/eVBAeU9Ac0o6cEQ2b0M2a0EyZz4vZj4uXjgnWTMiWTQiVTAfTSsdSSkcRCYYQCMX' +
  'PCASPCEVOSAVOyQZOyQZQSoeTjYnVjwrXEMxZU06TzssJBIJIhIHMx0QPSQXPyIWPiYdRDQvUk5NUFdbS1tjOUFIMTg+JCsxFxwh' +
  'ERYaEhUZERQXDg4PGRIQMiUgQDAlRjQnTjkpXkMxbEkzcUgwfE84gVI8fk85dUYxbj8pckMufE02flA4fU84fU45dEUxbD8pdUkz' +
  'fE45eU03d0s2eEk1eEg0fUs3gk05h1A9h1I+hlI+kl5KnWlUn2lWoGhWpGpYqnBdtHlmsXVisXViu4BruH1osnVisnNfq21ZpGVR' +
  'n2BMnV9KlFlChUs0fUIueD8qd0ErgEo0jFZBlF5KnWJNqmtWu3llwn9syIZyzYt2yIhzx4hyx4pzyo11zpF9zpB+zIx4z4150ZB9' +
  '0pR/0JSA05qF2aKO1aKQ1aOU26ea26WZ1p6P0JOGx4l3vX9vvH9utHhpoWpZjFlKfEs+bUE1aEA2YD00WjkxVzcuWDkvXkA1YEI4' +
  'VTcrQCIYOh8RQiUZSikeUzIjXjorZD0uZz4vbkM1dEo7dEo7d00+eE0+fFFBfE9Adko7cUQ2bUA0aj4yZzwvZTsuZDssXDYmVzIi' +
  'WDQjUzEiSSkbQyYZPiMVOiEUOCAROCMVNyEUOiUYOyYaQikdTzImVzkrXUMzYks5RTEjJREHKRUIOiIWQyodPygePS8mSkI9UlRU' +
  'TVddSltjNDtBKjA2GyAmERYdDxEZEBQaEhQZEA8RGxURMSUcPCwfQjAhTzkqWz8va0gzcUYvek03fk88fU46dkgybj8pdUYxfE02' +
  'fE01eEoyfEw2eEs0bkEqcEQud0s2eU44eU43d0o1eks3gE87gU06hlE9hVI9gk86ilhDk2JNmWRQoWpXp21bqm9csHZis3lmtXpn' +
  'tXlmsnViqW1ZqWxYqmxZpGZSm15JkVc/ilA4gEgvfEIseUEsf0g0ilNAl15Mm2NQomVSsXBbvHpmwYBsx4dyy4t2y416zZB+zZOC' +
  'zZaDzpaFzJCAzI5/0I+B0ZCC0JKC0ZeG16KP26iW2KeX26qa4Kye2aOU0ZiJzpCDyIl6vn9wvX9vs3ZnoGdWkV1OglFDcUM4aD40' +
  'ZUA2Yj82XTwyXz80Z0Y8aEk+Y0M5TS8kPSEVPyEWSSkeVTMlXTcoZj8vbEIzcUU3d0w9dUk6dUk7ekw/flBCd0s8dEY5dUg6b0E2' +
  'aj0yaT0yYzkuYDgqXDcoVzQmUzEjTiwfSCodQygcPSUXOSMVOSMWNyUWNiMVNyQVPCgaRCwgUjMnWzwxZEk6Y0w7PigZJxQFKxcK' +
  'PCUYQy4iOysjPjgzTU1KTlVXSVZcRFZeJy40HCEnEhgeFBgeEhceFhogDxEYDAwOFhANMCQcQTEkRDEiUDgoXUAvb0w3dUszd0s1' +
  'fk46fU46c0Qvbj8pdEUwd0kyeUszd0kyfU43fE02c0QvbUApb0MudUs0eEw1eU02glM9hVQ/hFI9iVZBiVdBhFM9h1VAkV1JmWNP' +
  'oGdUpmtYp2tXqnBbrXNesHVisnZjrXFdpWlVpmlVpWdUoGBOmVxGj1U9hU01gEgvfEIrgUYyi1M/ll5NnGRSm2NRoWdVsXNjunxp' +
  'w4Rxyop3zo981JiG156N16CQ16GR052Nz5SFz5KEzpCC0ZKE0pSF0ZmI1KGP26iX4rGg5bOh4Kuc05uLx4x9xoh5w4R0vHpruXdo' +
  'q25dnWZVkFxOgVBBcUU5akE3aEM5ZkM5YkA2ZUM6bU5DcFFGbE1CXT81RikePyEWSikeUzEkXDgnZj8va0AybUEzdEk6dkw9dUs8' +
  'fE9AfU9BeUw+dkk7cUM2az4zaT0waT0yYzouWjQmVzMlVDEkUDAhSyseSSsfQicdOiEWNyAUNiEUNiMVNSEUNiEUPScbRCwgUjYo' +
  'WT0wZEo7XEU3Mx0QKBUILx0ROSgePC4lPTUwRUZDTFFRSFJWRlVcRVdgGR8lFxwiGyEnGyAmHSIoISYsFhgeDg8RFQ8MNSggTTsv' +
  'TjgpVj0sXkAvbko1c0kydEYyeEo3dkg0c0QvcUIsdkgyeEozfU42ekw0fk84ekw1dEUwb0IrcUQueE02fVA5gFE6hlY/ilhCiFZA' +
  'i1lCiVlBhFI7gE03jFZAm2NNoWZRpGZTqWpXrnJerXJdrHFcrnJesHNeq3BbqGxXoWVQnF1KkldBilE4hk41gUgygUYxjVQ/nWVQ' +
  'oWpXoGlWmmJQomhWsXZmtnlqv4NwxYd1yo181JiH2aCP2aKR1Z+PzZaGzZOEz5GEyox9y4x+zZCCzpaE052L3aiW4qyb3KWT2KCO' +
  '0ZaExYd2wYJxvn5tt3Zlrm9dqGxam2RTiFZGekw9bkM3akI4aEM6ZkM5Y0I4Z0Y8bk9Ec1RJcFFGaEo/UzYqQyUZRSUZTywfWTMk' +
  'YzsrZz4vaD0vb0Q2dEo6fE9AfU9BeUw+d0o8dEY5cEI1bEA0ZjsvZTsvYzsuWjUnVTMmUjIkSyweRSgcQyYcPCEYNh0SNh8UNB8V' +
  'NB8UNB8VOiQZQywhSzMlTTQkVDssXUQ2SzQnKxULKRcPLCAZMigiOjUvRUVDSE9RSFJWRlVbQlRcRFhiFRwiIScuKDA2IigvJisy' +
  'JywzHyQoFRcZGhQQNigfTTkrUjsrXEIyY0Ixb0k1dko1ckQwdEUycUIucUIsbj8pc0QveEoyfU42ekw0ekw0dEUvckMsc0UvdEkw' +
  'eU41fk83gVA4hVM7ilc/iVY+iFc+hlU8iFQ9jFdAlFtFnGJLoGNOp2ZTrm5btHZitnhksXRfsXRfrHBbpmtVpWlUo2dSnV9Kj1Q+' +
  'hkw2gkkzg0o0i1E8nmVQo2tXo2xZoWpXmV9OnmRSsHRktnhoun1qu31qvH5rwoVxyI16yo9+xo19wId3xIp6x4p6wYJxvn9uwYNx' +
  'yox50JaB1JqF0pmEzJB9yo16x4l2vXxqt3Vks3FfrGxaqWtYoWdVlGBPhlZFeEw9bUM2ZT4zYj81Xz40YkE3Y0M4aks/clNJclNJ' +
  'bE5DXkA1SiogQyMYTCkdVS8gXTYmYjoqaD8wcEU3c0g5fFBBf1JEfU9BeEs9dkk7cUM2az8zZDksYjksXDYpVTIlVDMnTi8jRCcb' +
  'QSUZPSIZNxwUNhwUOSIZOCMZNB8WNyIYPicdRjAkTDMmTjYlVT8vWEE0OiQbIxELJxgWKyQiNjU1REhGSlJTRlNYQlFYQ1RcQlVe' +
  'QlZgIikwMTg+MDc9JCoxKTA2JSsyHyUpFhgcGREPMyQbSjUnUjkpXkEyZEIxa0IweEs3dkg0c0QxcUIudEUwbj8pckMueUs0ekw1' +
  'dkgwdUYvckMrdkgwfk83eUwzfE41fk41gE41hlI5jFc+jVtBilo/iVY8i1c+ll5Gn2NNo2ZPpWVQrWpWsG5ZsXFcsHFbsXJdrnJb' +
  'p2xUomdQo2dRoGROmFtEi1A6g0k0g0o1i1I8nGJOqW9cqG9cqXJfp3BdnWNSoGRSrW9cs3Rgs3JdsnFctXVguHhkt31ptHxpsXhn' +
  'sHdksXZktXhltHVgtHRgt3ZiunxmvIBnwYRsw4ZvvoJstndksXJerGxZqGdVpGZTomVRnmNPk1xKiVdFgFFBcUU3Zj0xYDwwXjwx' +
  'WTkuWjswXT4zZkY7cVJGclNJa05CY0U6UzUpRSYaTCkcVjEiWzUkYzsrbUQ1cUk5c0o7ek9AfFBBek9Ad0s8ckU3bD8xaj4wYzku' +
  'YDksWTMnUS8iTi8iRSkdPiQXPCQXOiAYNRwWNh4WOCEZOCMaOSQaPikeRS4jSzInTTQmUjwrWUQ1Uz8zLhwWIRUSKyUlOzo9Q0pO' +
  'SlRYSVhdRlhfQFJbP1JbQlZfQlZeMzpANz5EMDc9JS4zKzQ5JCsyGR8kERQYFxAPNSYdTDYoVzwsZUU1ZUAwaT4seEo3eUs3dEUy' +
  'cUIuc0QvcEErckMsd0kyd0kxd0kxdUYvdEUufU42hFY+gFI5glM5g1I5hVI4jVc9k1pAk19EkWBDkVxBk1xCml9Go2VOqmtTrWxV' +
  'rWxVsnFatHNcsHBYsXFZrW9XpmlRomVNnWBJmVxDkVU8iU44hUs4i1I+nWNPqnBdsHVks3lns3poq3NgnmVRn2NOpmhTqWtUpmhQ' +
  'pGVNqGlTqW9ZqHFcpG5an2pXnGdUnGZSnmZSoGZSomdSqGxVrG9WrG9WsnNaun1mt3llrXBcqGpWpGZSn2BOnF9Mml9MklxIilZC' +
  'f1E/dEg4aD0wYDosXjsvWjovVTYqUzQnVTcqXkA0a0xAbU5DaEs/YkQ5VzkuSCYbRSQWVDAgXTcmZz8wbkQ1b0Y3cks6dUs8d0w9' +
  'dks8cEQ2bkEzaz8xYzgpXDUmWjQmVTEjTi4gSy8hQikdOSEVNh4UOCEYOCAZNR0XNB8WNyIYOiUbPyoeRi8iTjMoUzosUz0uVkM0' +
  'RjguLiMfKiUlOjs/SE5TSVRbSVlfS1xlSFplQVReQFNdQVZeQ1ddOD9FNz5EKTI4IisxKTM4JC8zGB8kEhUZGxUSNyceTjYnVzsq' +
  'ZUMzaUMza0Avfk89gVI+dEUyb0ArcUIucUIscEEqdUYwdkgwc0QsckMrc0QsfE01glM6flA3g1M5hVQ5h1M3j1c7lFo/l19DlmJE' +
  'mGBEm2JGomRLqWlQsG9WsG9Wq2tTrm5WtHNbs3RbsHBYqGpRp2lQpWdOnV9GlFg/jlI5ik86jVJAm2BPqnBds3hntHlouoFutn5r' +
  'qnNgn2ZTmV5KmlxIml1GlFlCk1pDllxKk19NkmJQj2BRjl9QiltLi1tLiFdEh1RAiFRAj1lDmGBKnWRMoWdQqm5YrXFcqm9apWlV' +
  'oWVRmV5Mk1xIi1dChFI+gVI+eEw7bEAyYjkqXDcpVjUoUzMnUzQoUTIlUDIkVTcpXkA0Y0M5XkE2Wz4zVTcsRCQZRSMWUSscWjQj' +
  'Zj4va0Q0cko6dU08ckk5ckk5c0k5bEAyaDwuZDoqXDUkWzUkWDQkTiweSCkcRioePicbNyAVMx0SNB0VNR4XMxwUNSAWOyccPCgc' +
  'PyodRS4gTTQlVDwuV0EzUD8zNSoiKSUjMDM1PkhNRVNbSFdgSlljS1xmSFpkQ1ZgQlVdQ1deQlZcOUBGMztBJzA2JCwyKTQ4JDAz' +
  'GSInFRgcGRIRNyYdTzUnVjgmYD4saEAxaT0sekw6glNAc0QxcEEsdUYxdUUxc0Qvd0kycEEpbj8ncUIqeUszf1A4glI6gFA3hFM5' +
  'hlQ5ilU5kVk8lFk9mF9CmmJEml9DnWBEo2NJqWdNsG5UsnFXsHBWsnFYsG9XsG9XrW1Vp2hQpGZNo2ZNnmJJlllAkFQ8kVZBml5N' +
  'qG1bsndmt31ruoBuvoVyuIFurndlpG1amGBNjVVBiVI+g046gE45fUs7d0o8cUk8bUg8a0U7bEU5cUo8c0s8cUk4cUU1dEg1fE05' +
  'gVA8hlM/j1lEnGRPoGVRnWNPmF5Lj1hFhlM+fU04dUk1dEk1cEQ0Zz0uXzkpVzQmUjElTi8jUDElUzQlUDIjUTMlVDYpVDUqUzYq' +
  'UTMnTzAlRSUaRSMWTCcYVzEgYzsraEExbkY2cko6cEg4bEM0bEIzZTorYDUmXjQlWzQjWzUkVTEhSykaRCcZPCIWNh8SNCAUMR4U' +
  'Mh0SNR8WNR8VOiUaPCocPSkbQy8fSjMjTzUkUTgpVUAzTDwyKSMdHyIhLDk6PE5TQlVeSltnTFtnSVhjSVpiSFhfQ1RbRFVbRVdc' +
  'Nz9GNT1DKzU6JjA0JDAzICsuHCUpGRwfGhQRNiYdTzYmWjspXz0rZDwqaz8veUo4gVE9dkg0bj8qdEUwc0Mvc0Mud0kxb0Apb0Ao' +
  'c0Msekw0fU42glM7glI5g1M4hVM3jFc7klo9k1g8l11AmV5CnF9Dn2BFomJGq2lPsW9VtHRatndbuHhetnRcsnFZsG9Xq2xTp2lQ' +
  'pGdPn2NKmVxDmFtDn2NPq3BftXpru4FvvoRywYd2wYh2vYZzuIFvrnZlnmhWh1NAdUQzbz8uajwsXTMmTigfPh0XNhgSMxYRNRgS' +
  'PB4YSCggUjInWjcrYDsuZj4wa0IycUQzeUg2g1A8i1RBjVZCiVRBg1A9eEk2cUQzbUMwaT8sYzorXTUmWTMmVTMmUzMnTzAlTS8j' +
  'TzElUDElTzAkUDIlTjAkTTAkTS4iTCwiRiYbRSMWSyUXUCkcWjMkYjoqZj4ua0EzbUQ1a0IzakEyZDoqXzMlWzIjWjMiVTAfTSka' +
  'RSUXQSQXNx4RNB0QNB8VMiAWMRwSNR4WNiAXPCccPSkcQCsdSTMjTDYlUjgnUzoqUj8zPzMrIyEeHyYoLz9EP1NaRFpkS11oTFpm' +
  'SllkRllgSFhgQ1RbQ1VaRFVaMDhBND1EMj1BJDAzHCgpIiwsIywuGR0dGhUSMyMeTTUpWj0vWjkmXjklcEUzfEw5hFRAgVE8ckEu' +
  'ckEudkUxdUUwdEMuc0Mud0gxeEkyeUkzeks0fU82f082gVE3g1E2jlk9ll5BmF1Bm2BDnWJDo2dKpmlMpWdKqWpOsnJWtHVYs3RY' +
  'tHRYtHNZsG9Wq2xTqWtSpWdPn2JLm15Iml5IomZRrXNft31swIZ1w4l5wId2wol4w4x8v4h3vIRzs3pqqXNgkV1Lc0IyXjAgUigb' +
  'Qx8VNBINJgoGHgcEGgUCGwQCGwUDIAgFKA4KNRkUSCggVjUqXTouYzwsaT4ub0MydEY2eEs7eEs7c0Q4bT8zbEAzZz0vYDgqWzUp' +
  'UzAkUTAlUTIoUTMrTTIpSy8mTjEpTzMqTzEoTzIlTjElTS4jTy8jTy4iSicdSCQaSSQaTygdWDAjYDgqZTouaT0xaz8yaj8yaD0w' +
  'YDYpWzIlWzMlVjIjUCseRSUYQSQXOx8SNx4RNyAVNyAXNB4WMRwUNR8XOSMbQSohQysiSC4iTzUnUDcoUjspVkAwSjouLCUfHiEi' +
  'JDE2O0xVSFpjTWBoTV5mS15mSV1lSFpkRVhiRVlgRFdeQVVcMDc/Ljg9Kzc6ICsuIissKDEwHSUlEBUVFhAPMyIeUTkvXUAxWjsm' +
  'XzsmcEUxd0k1g1M+h1Y/d0YwcD8odUUvc0Msbz8oc0MsfEw0eEgyd0gxfEw1fk83gFE4hVU7hlQ5jFg8ll1AmF1Bml9BoWdIqGxP' +
  'q25QqGpNqWtOsnJVt3datXZZs3NXsG9VqGhPpGVMpmdOpWdPnmBKnGBLoWdSsXZiv4Rww4l3yo9/ypB/xo18yJB/x5B+wYp3vod0' +
  'tX9trnhmom9cg1JBYDMlRh0QNhEJKwoGJQkGIgkHHggFHgkEHgkEHwcEHwUBIQcDKg4KPR0XUjEkXTkrXzorYz0uZD4waUE0aEA0' +
  'YjkuXzgsYzwxXzovWDYqTzAlTTAlTTIoSC4nQCgiOSIdNyAbPCQeRCslSzEoTzImTTAkTzAlTy4iTCofTCkfTCcdSyUbTygeWDEk' +
  'XDQmZTosZzosZjgrZTgrXzQlWjEiWjMkVjAhVDAhTCkcRCYYQSUYOR8SNx8SOCEWNh8UNx0WNyAYOyUdQCggSC8lSzAmTTImTzMm' +
  'UDYnUzsqVUAwQjUoJCAcJCksNEFIRFZfSlxmT2BpTV9mSFxjRlxkRltlRFljRlpiRFhfQVVcNTtALDU5IiouHyYoIykrHiQkERkZ' +
  'DhESFhERNiYiUjsyXEAyXz8sXzsna0EuckMxgFA6hlU9eEgwbj4mckIqd0gwdkYveEkxfU01eEkxdEMueUkzf084glI6iFg9iVg7' +
  'jVk9kVk9lFs+mF5An2ZGp2xOq21QrnBTrW5Rrm9StHVYtHVYsHBUrW1TqmpQqGlQpmhPn2JKnmBLomZQrHFbuoFsw4l1xo16ypB9' +
  'ypF+x498y5J/x5B9v4l0vYdyvIdytoNurXxomWhWeUw8VywgPBUMKwgDJAUCJAcEJgsGJQ8GKBAJJw4HKA0HKAwFKAoFKwsHPRwS' +
  'UjEkWjkrWz0vWDkrWDcqWTcrVDImVDMnVjYqUzUpTjInSC8lQiwjOiUdKhcSHg0JFwcEFwYEHAoHJxQNNyEYSCogTjAkTzAlUC8k' +
  'TiwiTywhTyshTCccTikdVjAgWTIhYDgmYzgnZjoqZTkqXzUkWjIgWjMiVzIiTysdTSseSSocQSYYOiASOSAUOiIXNx8VOiEYPycd' +
  'QSkfRi4jSzAkTTAkTTIlSzAiTDMjUTooTjoqNiohHx0aJy8yPUxTQlVdSVtkT2BoTmBnSV1lSV1mSFxmRVpkRlpiRFhfQFRbKzE0' +
  'JSswICUoIiYpHyIkGRwdFBkaERUYGhUWOSomUjszWDwvXkAuXjsnZj0pbkAugFA7hVU+eUoyckIqcUEpfU01f083gE83gFE5fU01' +
  'eko0fUw2f084hVU9hlY8iVg8kFxAkls/ml9Dm2JDoGZIqW5QrnBTsHBTsHBTrm9Srm9SsHFUsHFUsXBWsG9Vq2xTpGdOnF9IoGRN' +
  'qm9Zt3xmvoVwwYhzwot2xY14x5F8xY95x5F8x5F8wo13wYx2wI13vIp0tYRvpndkkWVUeU5AXTQqQhwVMg4KLgsHLw4ILxUIMxgN' +
  'NRkPNRkONhkPMhQLLw8JMA8HPR4VTzEmUzcrUDMnTS4jSysiSCgfSSohSzEnSzIoRS8mOiceKhoRHQ0IFQYDDwIADQEAEQMAFQUB' +
  'GQcBJhAINx0SQiQaSCgeTCohTiwiUS8jUzAkTysgUCsdVjEgWTQhXTckYDgmZDkoYjgmXzclVzAeVC4bUy8dTSocTCsdRigaQCQX' +
  'PyUZPiYZPSUYOyIXPiUaQikdQigcSC4gTDAiSiwfRiseSzAhTjUlTDUlRTMlJx8XGBkYJjA0PU1VRFdgTWBoUmVsUWRqTGBoSFxn' +
  'SFxmRVpkSFtjRVlgRFhfJiosHB8iGx4gICIlHR4iGh0gGx8iGBwfHRgaOSooUDszUzgrXEAuXz0qZj4rbD8sfk44hlY+fU01d0gw' +
  'dEQsfk42glI6gVA4gE84fEs0fEs2eko2ekw1g1Q7hFQ7iVg9kFxBl15DnGJGm2JDnmRFpmtNq25QqmtOrG1QsHBTrW9Sq21QrnBT' +
  'sHFWrm9UqGpQomVMnmNKpWpTs3hju4Frv4Zwwop0wYx2xI54xpF8x5J9w495wo53w495v4x1vYx1vIt1t4dyq31qn3JikWZXg1hN' +
  'b0Y9WjQsTCcgSSUcQiMWQiYYRSgcQiUZQiQaPh8XOhsUMxQMNRYOPyMbSCwjSi4kRikiRCYgQSQeQiggQCoiOyYfMh4XIhEKGQkE' +
  'FgcDFwkGFggGFQcFFwcEGQcDHAkDIw0GMRUMPB4VQyQbTCohUC8jUzAlVjMnUzAjUCodUSsbVTEdWjMgXzgmXzclXjYkXDQiWTMg' +
  'Uy4aTSgXSCUXSSgaRikbQSUXQScZPiYYPSUYQikdRi4hRSwgQScbSSwgSi4fRSkaRCobSjIiSjMjSzYmQjQoIRwXGRweLDk+QlRd' +
  'TV9pUWVsU2VrUWRqS2JpRlxmSFxmRVpkRlpiRVlgQ1ZdJykqHB4gFxkcFxkdGBsgHSEnHyQpGh8jGhYZMSQiSTUuTzUpXEAwZ0Uz' +
  'a0Myb0MxfU01h1Y9hVM7gE42fUszgE01g1E5hFI6gU83eUgyd0YzdUUxfU44hFU9hVQ8hVI6i1c9lF1Cm2JFnGJEnmREomdJpmhL' +
  'qWpNqmtOsXFUs3NWrW9SrG5RqmxQqGpPpmpQomZNo2hPrXNbtn1muYBquoFrvodxwIt1xpF8yJR/x5J9wo95wY53w5B6uYdwtYRt' +
  'uop1uYp3rYBtoXRkm29fl2xei2JXflZOcEpBaUQ6YEAxXT8wXD4xVTcpTzIkSy4jRCcfOh0WNRgRNBkSOB0WPiIcPiEcPyEdPSId' +
  'OSAbMBkVIQ0IGwgDGAgCFgUCFggFGAoIGQkJFwgFGAYEGQUBHAcCJQ0GMxYNPSAXRSYeUTAmVjUqVjQoVTIlUzAjUCodUSsbVTEd' +
  'VzIeWDMgXTYkXTUjVzEeVjEdUy8aTCcWSCUYSCgaQiUXPiMUQCYXQSkaQSkbSi8hTzQnSi4iRikeSS4gSS4eRiwbRi4dRjEgRDEh' +
  'RTQmOi8lHRwZISgsOEhPRlpmT2NsUGNrUWNpUWZrTGRqSF5oSVxnRVpkRFhfQVRbPU9XICAhGhsdGhwfHB8kIygvKzM7KzI5Iigu' +
  'GxgbJRoZPiskRi4iVzsraUk3akQ0bkM0eUo0g1I6jVtDiVc/glA4glA4glE5glA4f001ekkyd0Yyeko3gFA7gVE6hFM7g1E5jFc9' +
  'mGJGnmZKnmRIoGZJpGhKpWdKpmhLqGlMrW5RsnJVs3RXsHFUqmxQqGtQp2pQpmtRrHJZtn1lu4JsuoFrtn9otoFquoZwxJB6xZJ8' +
  'vox1u4lzuolyvYx1uYhxtIRttYZysoRzpXhopHdooXVomW9jkWldjmheg1xTglxSfltPcVFDbE4/YkM1VzosUTYqSS4kOyIaNBsU' +
  'LxYPMBcQLxYPLhIMLhIOKhINJg8LHQkDFAQAEQMAFQUBFAYDEgUDEgYEEgUEEgMBFQIAGgUCIQsGLBIMOx4XRSggTS4lVTQqWzow' +
  'WjgsVTMlVTMjVC8gTysbUCsbUyscVjAfWjQjWTMiUisbUCoZUCwbTCoZSSkbRigaQSUWPyUWQysbSzMiTDQjTjMkUjUnTTElSSwh' +
  'RSodSS4eSDAeRC8dPyscQDAhOishKyMdHiEgKjY8O01WQlZiS19pUGNrT2BnTWJnRl9mQ1tkQ1ljQFVePlNaPVBXPk5XIB8hGxsd' +
  'GhwfHyQpKjM7NUBKNEBJKzQ6ISAjJBkZOygiRCwiVTkqaUk4aEIybkQyfE04hVQ8kV5Gj11FglA4glA4h1Y+hVM7g1E5ekkzeko1' +
  'fEs4fU44g1M8hlU9hVM6jFg+mmNJnmVKnmRIomhKp2tNpmhLqWpNq2xPqmpNq2xPrnBTrnBTqWtQpWhNpmpQqW5UsXZduX9ou4Js' +
  'u4RuuYNsuoVuuYZxvIp0u4p0tYRurn1orn9ptINutYVwtINvtYVzroFxoHNmn3Jln3RolGxfkGldjGddgFlQglxTgV5Uc1JGbE5B' +
  'ZUg6XUI0UTgqQSkeNyEYLxkQKxYPKxcPKBQMJQ8IJA8JIg8JHQ0GEgUADAEADQQADwUAEQgCEggGEAYEDwQCEgUCGAcEIAwIKxcQ' +
  'Nx4XQSMdSywmVDUsWTgvWzowWTcrVzQnWDQlUy4eTSoaTCkaTyscVjAhWTMjWTMkUisdTyobUC4dTCobSSocRCcZQiYYQyobSzMi' +
  'UDgnUzopVDkpUjUmSy8iSC4iQikdQysdQy4cPSoaPSwdQTQnNCggHRgSGiAhJDM6M0VQPlNeRFpkS15mSl1iRVpfPlheO1VdPVRc' +
  'PVJaPlNaQ1ZdRVRdJiUnJCQoJSguKDA2LDhBMUBLMj9JLDU7JCMnJh0dPSsmSTIoVTsrZEQ0ZUEwbEIxgFA7i1c/j1xEkl9IiFQ8' +
  'hVE5i1hAiFU9hFE5fEozeEk1c0Mweks2hFU+h1c/iFY9kl1EmGBImV5EmV5Cn2VGpWlLpmhLq2xPrm5Rq2xPp2hLqGpNqmxPp2pO' +
  'pmpPq29VsHVbtHlftXxkuIBquYNtuIJsuIRvtYNutoNwtoRxsX9srHxosIBsrX5rq31psIFtsYNxqHxrnG9ikmdakGdaiWNWiWNY' +
  'hF9VdlJJdlRLclBGbEtCZUY7Y0Y5YEY4TTUnOiMZLhoQKBYOKRgQKBoQJhgOIxQLIRQLIRYMGxEIDwgACQUABwUACAQADAcADgkD' +
  'EAoFDwgDFAkFGw4IIxQMMR4XOyMcQyYgTC4nVjYvXDsyXTwyXTswXTouWzgoVDAfTiscTCkcTSkcUSoeUiseVS8iUy4gUCseSyga' +
  'SCYaRCYYPyMVQCUWQyobTTQkUTgoVToqVTopTDAhRSseRCwfPygbPicZOiUUNSMUNycaPjMoMSkjFRQQFR4hIjQ6M0hRP1VfQ1li' +
  'Q1heQldbP1ZbPVdeQFpjQ1tjQ1hiRFhgRVhgRlVdKikxNDQ8Oz5JO0JNN0JOMD1JKjhCJy81IiMnIxwcOCkmRjIqUTgrXj8xZkEy' +
  'a0EwgFA7i1dAjVlAmGJKlF5Fj1hAjllAiFU7g1A3gU44ekk0dUMwg1I9iVdBiFY+i1lAlF9Ill5FlFtBmF1CoGZJpWlMpmhLqGpM' +
  'q2pNqGlMpWdKqGpNq21Rq25Rqm5SrXJWsHZdtHxjrnljrXhjrnpmqHRgpnRiqXlmqn1qq35rp3pop3poo3dkmW5bm3Bcondlpnpp' +
  'nHJgkWlZh19Rg11QgV5Sg2JWeVpPbE5BbU9DZUY9X0E3VzovWz8zWT4ySDAjNB8UJBIKIA8IIxUMJRcNIxYMIRYLJBkOIhoOGxQI' +
  'DgkACAQABwUABwMACQUACgYBDAkDEQsFFw0HHhAJKBkQNCEYPSUfSiwmUzUuVzcuXDovYz8yYj8xXz0vWTcnVjQkVTIjUSwfUSsf' +
  'USsfTykdTyoeTikeSyccSiccSigeRCQaQCIWQiUYRSkbTzQkUzkoUjkmTzUjRSwdQioeQSogPygcOiMVNR8QMyAUNyccPTEpLycj' +
  'GxsaHCcqKDpAMkhPPFJZPlVcQlleSF5lSWBnSGBpSGBpRV1kRVpiRVlgRVZeQVBXNTQ/PD1LQURUP0ZWPkZVNkBNLDdBKDA1IyUp' +
  'HRobLiEgPSolSC8mWDkuZkM1a0MyfE46h1Q9jFc/l19GmmNKl19Gk11DjVo/h1U7hlM8gE04gE04hlQ/iVdAiFU+iVY+kFxEk11E' +
  'll1EnGNIoWdLpGpMqGlMp2hKqGhLqGhLqGlNpWZLp2lOq21QqWxQqW9TqnNZrXlgo3JbnGtXn25cm2tammxbm3BdmXBck21ZkGlV' +
  'kmtXjmhVh2BOiWRRjmlWlG9ak25ai2hWelpJeFlMel5Sd1tPaVBCWkEzXUM3XEI3WD4yUDQnVTgsTDElPiYbLhkOIRAJGgwFHAwH' +
  'IhEKIxQMIxUMJBgNIRgNGhEIDwcACgIACwMACAIDCgQECAMBCwUBEgoFGAwGIRILLBsSNyQbPyUfSiwlVDcvXDwyXz0wYjwuYD0s' +
  'XTsqVzYmVzcoVzQlUSweUCodUiwgUiwgTSkdTCgeSyceTSkgTCgfRCIbQiIZRiccSy4eUzkmVj0pUzwnTjYjRS8eQCsePigdOiMX' +
  'NR4QNR8QNiIYOysiOzApJB4bHh8fIiswKzxAN0tPQFZbRl9lS2RqT2ZtTGVsSWNsSmJpRF1gQ1leRFddPk5WNkNLPj5LOz5MPEBP' +
  'PUNSQEpXQUpXO0RPNDpAJCUpGxgaKB4eOCcjQCoiTzMnYD8yakMzdUk1f043hlI7klxEmmJJmF9GkFtAjVpAilg/hVM8gEw3hVE9' +
  'hFI9hlQ9hlQ8g1E5ilU9k1xEl15FnGJIoWdMpGhMpGZJqWpMq2xOqmpNqGlNo2RJo2VLqWtPqm5TqHBVpXFYoXFZmGtVkGRRil5O' +
  'jWBSjWRUhF5Nf1lGf1pIf1pIgl1MflpJcU48ck89eFZEgF1Lh2ZUgGBPb1FCbE9Cb1ZKZUw/WUE0Vj0xVz4yVDsvUzgrTzImWz0z' +
  'TTAlOyIaLhgPJBQNGgwGFwoFHQ4JIxYPKBkSKRkRJhgPHxQNFAoGDQUCDAUDCQIDCwUFCwYEDAYDDwcDFQoEHhEJKBgPMyEZPygh' +
  'SSwlUDQpWzswYj8zYz4wYz0sYD0sWzkpWTcnVzQkVC8fUCodUiwgUCoeSycbTCgeTCgeSygeSCYcRCMaRSMaSCkcTTEgVzspWD4s' +
  'UzsoSTMfQSsbPikdOyUbNR8SMhsOMxwQNSEYOikjMygkIh0cHyEiIiwyLj9EQVVaSl9kTmRqT2dsUGZsTmRqTGBpRltjRFpeQ1dc' +
  'PU9VMD9GJDI5Q0hUPUFPOj9OPEJQQ0pYSE5bRExWOD9FJScrHhseKSEhOCklPCcgRiohVjUpZkEybkMxd0o0g1A6j1pClF1FkVpA' +
  'iFI5iFU7iFY+gVA4hVE8jFhEh1Q/iFZAiVdAglA4hVE5j1lAklpBmV5EoGZLo2hLpWhLq21Pq2xOpmdKpWZLomRKpGdOp2xTpWxT' +
  'om5VmmpSkGVOjmdSh19OflhIhF5QhGBRd1ZFakg4b049eVdId1VFa0k6Yj8xa0k5cFBAcFBAdVdIcVREak0/Z0s/Z01AXEI1WD0y' +
  'YkU4YEM3XD4yXUA1Xj8zY0A3VTUsRSgiNBwXKBYQHw8LGAsIHQ8LKRoWMyAcNyAcMx4ZKxoVHw8MFQcFEAcGCwUECwYDDQgFDgkG' +
  'DwkFFQwFGg4HIxYOMiMbPiojSC8mTjUpVDcqXT0wYD4wYz8vZEAxYj8vXjkoXDcnWDMkUSwfTysfSycbSiYaTCofTCkfSCUbRSMZ' +
  'SSYdSCccSyweUDMiVjspVj0rUDgmQiwbOyYXOSUZNyIYMhwQMhsPMRwRNSIZNykiJx8cIB0dIiUoKDQ6NkhORlpfTWBnT2NpTmNo' +
  'TF9mS11lSFhgRFVcPlBWNEVMJjc+Hi41Hy82RE1XQUlVPURSPkVURElYSExaRUxXOkFJKy80IB8iKSIiNykmOCQePiUcTCwiXDsr' +
  'bEQxdks2glM8h1U9jFdAi1U+hU84hFA4glA6f004iVZBjVlFiVdCiFU/i1hBhlQ8hlM6jlg/kVpAm2JIoWZLoWVJpGdKq21QrG1Q' +
  'p2hLpGZJoWVKpGlRpm5XoW1Wl2dRil9Kg1tIf1tJd1ZEdldGdFdIbE5AZUU4XD4xZkY5bEw+ZEM1Xj8xZ0Y5clBCbk49ZUU1ako4' +
  'b1A/bEw9cFJEclVIZUY5ZEM2b0w9bEo7bUo7dlFEeVNGcUo+ZT81VjQqQSMdMhcRJg8LIA4GJRUMNSEZRCkkTiwpTy4pRScjNRwZ' +
  'Ig8LGQsHFAoHDwYDDwYEDwgEDwkDFAwFGQ8IJBkRMCEaOCcfQCshSDImTzUoVTgqWDgpXDsrYD4vYj8vXzsqXDkpVjMjUjAhTSoe' +
  'SykcSygbSSccRSUaRCUaRiYbSysgSysgUDMlVjoqVjwqUDclSjMiPikZNyMVNiIWMh4UMBsPMh0RMh8SOCceNyslIhwZHRscIiUp' +
  'KjU9O0xURlhfTF1lS1xkSlxjSVpfQlJZO0lQM0BIKTg/IjE5IzM6MEBIOktSQk1WQEpVPUVSP0ZVRktZSEtYSE5YP0ZOLzI4ISEk' +
  'LigoNiknNCIdOiMcRiohUTIkZUEwdU04gFQ+g1M7hFI7h1I8g044fUkzfEo2gU87iFVBjFdDiFVAhVM9i1hBjFlBjFlAk11El19F' +
  'nmVMo2hOo2dMpWdLqGpNq25Rqm1QomZLoWZMpGxUoW5YmGhTjmNOgVpGbkw5Z0k2Zks5ZUs6W0EzTjIlUDMmXkE2Z0o9YkQ3Vjcp' +
  'WTosZ0U3aUY5ZEExYj4raEMwdlJAd1JCf1pLhmNSdVBAd1BAg1lJg1hJhltMjmNTj2JThllLfFFCaD8yUisgQR4VNRYNMBYKNBwQ' +
  'RikeWDQqZTszb0M8aUE5VTIqOx8XKhYOIhEMGgsHFwoGFwsGFQsEFw0GHBELIxgRJxoULB0VNiIXPCgdQiwfSjEjUDQlUDMkVjYm' +
  'WzkoWzgmWTcnVzYmVTQlTiwfSykcSSkbQyQYQiMYQyQZSCkeSy4hTC8hUjYnWD4uUTknSDEfRDAgPikcNiIWMyAWMh8VMR4SMh8S' +
  'NCIXOSohMigjIh4dIyMlJSowMDlBP05VRlZcRldeQ1VcP1BWOEZMLDk/JTI4JTE4KzhAM0FKOkpRQFJZQ1ZcQ09XQU1XPklVQEpW' +
  'Rk1ZSEtXRUxWPkZOMDY7JyksLCkpLyUiMSEcOCMcRCoiSy4jXDoqbkk1fFM+gFI8glA7fko1fEYyfEg0glA9iFZCh1M/hlE8gU45' +
  'hFI8jVtEjFlBjVlBll9GmWBInGJKn2RMp2pRq21SqmxPqmxPqW1QomdMn2ZMnmpRl2hTiF1KgFhFclA9X0AuXUEwWD4vUDgoRi4f' +
  'QykdUjYpXkE1XD8zWTssWDgqWzkpYj4vaUQ1a0Q0cUk1d044fFM/imJOlGtanHJikWdWk2dXm21bnW1dnW5dm2pak2RTkWBQkGJQ' +
  'gFREbEAyWC8hSiIWQx8QRSQUVC8gZzoudUQ4f05BfU5CbEE2VjImQyYcNh8YKhcQJBILIhELHxELIBQMIxcPJBcQJRcQJhcOKxwR' +
  'MiEWNCIXOCQZQiwgRi4hTjMkUjUkWDgnWjkpVzYmVTUmUDAiSCgbRScZQyUZRCYbRCYbRigdSy4gTDAhUTUlVjwsUTkoRC8eOycZ' +
  'OSUaNCAYMR4UMh8VNCEXNyQaOyogOCskKCAcIR8eJCYpJSwyMTxCP01TQVBWPExSNERKKjpAJjQ6KTY8NUBGPUlRQk5XQVBYQFFY' +
  'QVRbQlddQlFZQVBaQlBaQU5XRU5ZRkxXRU1VPkZNMjg9KiwxKScnLCQiMCIdOiUfRCwkRCogUDIiYD8rck04fFE9f087fEk1ekUy' +
  'fko3h1RCilZEgUw4fEYyf0w3iVdBjVpDiVY+i1c/kVtClFxDl1xEm2BIpmtRrG9UrG5SrG5RqW1RomdMoGdNnWlRi2BMdE87bEo3' +
  'ZEUyWDwoVjspTDMjQysdQSgbTDEjUTUmUzYnVTcnWDgoYD4uYz4saEIweFA/glhFiVxJkmVQi19Nl2tapHhqpXlsoHNlmWtckGBS' +
  'ilpMglNGeEk8ckI1dkk4gVNChVdGhlhIfE09azwvYjYnYDYmaTwrdkY3hFNDillKglJEc0U5Zj0wWzcsTzIoQCYfNR0WLxoRLhwU' +
  'LBsSKBgPKRkRKRkRJRcNJxkQLB4VKx0ULB0VMyEZNyMZQCkdTTUlVTopVjcmUzMjUzQkUTMjSisdRScZRScbRikdRSgcSiwgTjEi' +
  'TzMiVTooWEAvUjsrRDAgOCQXNCEXMh8WLhwSKxoPMB4UNyUbQDEmOC4mKCIeJiYmICQnIyowLzk+PUlOO0lOM0JILz5DMUBGOUlP' +
  'QFBWSFZcSVZeQ1FZQE9YQlRcQ1ZdQVZdQU9YQFBZQFFaQU9YRVBZRU5XQ01VPEVNMzo/MTQ3LiorKCEgKR0ZOigiRC8nQikfSi4e' +
  'VDQiZUAseE47glM/gVA8f0o4fEg3hlNChVE/eUQxd0Ivg1A7iVdAiFY+ilc/jlpCklxDkltBmFxEnF9Io2hOqmxRqmxQrHBTqG5R' +
  'pGtPomtRm2pRgVtFakg0XkAsVTolVz0pUDYkRi4dSTAhSTAiTjMjUDQjVDYlWTknXjwqaUQzbUU0ckk2g1ZDjWBNj2BOk2ZUkGRT' +
  'jWJTil5TgldOfE9FckU9aTwzZTcuXTEqWSwlWi8kXzUoaT0vb0M0eU4+hFRGhlVGglNFglNFhlZIiVpMiVxMglNDcUQ2YzgrXTQo' +
  'XDcsWTcuUC8mRScfPiMaPCQcNiAYMx4WNSEZMyAYKxoSKRoSKBsSJRgRIhYPJBgRKhwUNyUbQS8hTDcmUjgnUzYlVjgnUzUmSisd' +
  'RCcaRSccRigcSSoeUDMlUzcnUzgmWEAuVT4rSTMiPCgaNCEVMiAWNCIZMR8XKxoPLx0SOScdPzEnMygiJB8cJCUmIScrJi8zMjs/' +
  'P0pNP01QOUlNOElOO05TPlBWQFJZRFVcQlJaPUxVP09YQldeQFVcPlRbQU9YP1BZPU1WP05XRVFZRU5WQ01UPEVMNDtAOTo9NzQ2' +
  'Jh8eJBgVNiUgPyskPSUdRCocTi8fWzgncEg0gFI+g1NAgE09fUs6gE49fks6d0IwekYyhFA7hVM9h1U+hlQ8jFdAk11Fll9Fl1xF' +
  'mFxDnWJIpGZLpmhNqWxQqW9Tp21Sn2lPkWJJd1I9ZkYzWTwoVzwnW0EsUTckSjAfTTMjSTAhSi8eTDAfUDIgVTUjXDsoaUMycEY2' +
  'dUo5glRAhVhFf1E/d0s7b0M3ZTsxXDQrVy4oVSsnUikmUCYjUyklUyspUywpVzIqWDMpXDUqYjkuZDovaTwwcUI4d0k/ek1CfE5C' +
  'dEk7Zz4xWzMkUSkcTCQZSyIZTSUcUiwjVDAmUjInTS8kSi8jPyYdOiIZOiQbOCIaMR0WKhsWJhkQIhYPHBEMHBILIhkQLiEWNCUZ' +
  'Py8eSjMjUTUkVTgoUzYmSiweRCcZRCcaQiYZRiodUDUlVDkoVzsqWEAvTzgmPyoaNyMVMR4SLx0VMyEaNCIaLx4SMyEXPSwiOiwk' +
  'Jh4ZHRoYICMlKTE2LDc8MTs/N0FDNUFFM0JFN0lNOk1TPE9WP1NaQFNbPU9WPEtUQVJaQlVcPVNZPVRaRVJZRFJaQE1WQExVQ05X' +
  'Q05XQE1TPUhMOj5BPzo9Qzo7LiMiIxgVLiAbOSYfPSUgQiceTTAiVzYnaEIyeU88f1M/gVJAfE46dkY1dkUzdUMveUYygU45h1U/' +
  'hVI7hlI7jVhBkVxGl2JKmmJKmV5FnWBGpGZLqGlPqWxRpmxQpGtRnWhOjl9IdE88Xj8uXD4rX0EsXT8qWDsoUjYlSi8gQikaPyYY' +
  'PyUWQCMVSCkaUjMkXDorZkAxbEQ1cEQ2a0AzXTQnUykfTiUdSiMcSCIdRSAdRiEgRCAdQh0cSiYlUCwqUzEuUzIrTi4nUTAoWjYu' +
  'XDUuWTAnWi4nWi8oWjEoWDAmTigfRSMZQiAUQR8UQR0SQxwSQx0VRCEYSSYcTy4iUjInUjMpTS8lRCgfOyQaNyIXMx8WKxsUKRwV' +
  'JBkRHBINGhILGxILIRcNKyEWNSYbPCgdSTAjTjQnUDUnSy8gRCgZRCgYQygZSC4eTzUlUzcoVTkpUzoqRC8gOCQXMh8UKxkPLxsU' +
  'NCAZMx8YNCEZOikgPjEoMSYgHhgVIyEgKy4wMzk8OUBFOkRLNT9GLDlAMD1ENURMO01UP1JZQFRbQVVcPVBXPE1VQVNbQlVcPVFY' +
  'PVFYQ09VRVFXQ09WQUxTQUxTQUxTP01RPUhKPDw+QTg6Sz4+NSgmHRIOIRYQMCAcPCYiPyUdSCogVTUpZkI0bUY1dk05fVE9ek46' +
  'ckUyc0QxeUk0fEs2g1I9hlQ+hFA6hVA6ilU+kFtFmGJLm2NKmV5FnGBGomRKp2dNp2pPomhMoGhOnWhPkGJLbkk4Xz4vZkU0Yj8s' +
  'WjklVjckTjEgQCUXNRwNLxkLLBcLLhYKNBsPPyQaSSofUDAlUzInUCsiSiQbQR0VPRkSPBkUPxwXPRwYPBsYPx4cPRwaOxsZQCEg' +
  'SCYkTCwpSiomQyQgRiYiUC4oUy8oUSolUyglUCcjTSUhSCMdPx0XPBwWPB4VPRwUPhwUQRwUQRwUPR4VPB4VQCEYRiYeTC4lTzEm' +
  'Si8kQSkeOSMYNCAVMiAXLh8XJBgQHBELGRAKGRIMGhEKIBcOKB0UMyEZOyUdQSofSTAiSS4fSCscSi4cSzAfUDcmVDoqVTgoUzkp' +
  'SzMkPCcZMR0QLBsPKxkQLhoUMBwVLxsRNiQbQDEmPDAnIxsWGBQQIiEiLjAzOkBEP0hPPkhQMjxGMj5JOklSPkxVPExUPlBYP1Ja' +
  'QFRbO01VOUtTP1JZQFRbPVFYP1NaQExSQExRQExRQk5TRFBVQ09UP01PPUhJPT0+RDw7UEJBOy4pHhQOGxALJhkWNiQhOSIcQSYd' +
  'UzUpYD8xZ0Ixcks3eE46d0w4ckUyc0Uxeks2fUs2glE7glA6fks1f0s0hE85jFdBkl1GmGBIm2BGnF9GoWNIpWVMpWdMpGlOnmZM' +
  'kl5EhldAbkg2aEU1ZUIyYj8vWDgmUzQjSCsdOB4QLBQHJBAFHAoCGgcBHQkDJhAKLBUNNBkSNhoUNBYQNBQOMRIMMBEMMhINMxQP' +
  'MxQPNRcSNBYSMxQRMxQQNxgVOhoYPh8cPB4bPiAdQCEePyAdRCMeRCEeSCIfRiEeRB4cPBkWNxYROBgUOxwXPB0YPh0ZQBwZPx0Z' +
  'Ox8ZNhsUNxoUOh0XPiEaRScfRSsiQyshPygdOiQZNiIYMh8XKhoSIhYOHRQOHBQOGRAKGQ4IHhELJxgQMBwUOSMZSDAiTDEiTDEh' +
  'TDIhUDYlWUAwWD8wVDkqUDYoRi4gOCIWMBwQLhwRMR4WMB0XLBkSLxsROigcQDEnNSkhGhENFxUSISMlLzM3PENJP0lROUNOMj1I' +
  'PEpTRVRdRFRdQVFaO01VOk1VOU1UM0ZONEZPO05VPVFYO09WO09WQU1RP0tPP0tOQk5RRFBTQExQPktMQktKQUE/TURBYFNOTz44' +
  'Kx0WHA8KHQ8MLh8cNyMeQCggTDImVjgpY0ExcEw5dU06b0UybUEucEIvd0g0eEgzfEs2gE84fkw1gE02hlI7jFdBj1tEl2BJnWVL' +
  'nWNIoGRIpGZLpmhNoWZMl19GiFU8gVI7dE06aEUzZUEwXj0qWDglUjMjRSkcNxwPKhEHIw4FGwkDFwMBFQMBFgUDGgUDIAgFIgkG' +
  'IwkHKAwLKQwKKw0LLw8MMREOMxQQMxQQLg4MLAwJLAsIKgoIKwkIKwsJMRAONBUUNBYUNBYSORsXOhwZQCAdQB8ePhwbNhUUNBQR' +
  'NxkWNxoXOBsYORwaORoZNxkYNBsYMxsXNBoWNBoVNBsVOB4XOyIZPSYbQCkcPSYZNyAVMhwULBkRJBQNIhUPIBUQGxAMFwsHGQwI' +
  'IhQNKRgPNyIYRS8iSTAhSzEhUjcnWD4uXUU1WD8wVDcrTDIlPicbMx8RLBoOKxkPMR4WMR8YMBwWNB8WOigcOisiKB0XFg0KGhkY' +
  'JSksMztAOEJKN0JMM0BKN0ROQE5XRVNcQ1NcQlNcPU9XOk5VOExTMURMMkNMNklQOExTN0tSNUlQRFBTRFBSQU1PP0tNQU1PQk5Q' +
  'QU5OQ0tKQ0RBUEhBZ1lQX01DQC4kJBUOGQsIIBQRMB8bOiYfPygeSS8hWToqaUY1cU05akMwZz8qbEAsd0gzekk1eks2ekozekky' +
  'f002g1E6h1I8jVlBmGJKnmZNnmRKn2NJoGRKoWRLnWNLll9IiFY+gVM8dE05akUyZkEuXTomVjQjTi4eRicbPiIVOh4ROB4VNB8W' +
  'MhsUMRkVLxgSLBUQMRYSNBgVOh0aQiUkSyspUjIwVjQyVTQyVzQzVDAuTSgmSyQjRR4dOhUSMQwLKgcHKAgHJwYGJQYFJQgGLg8M' +
  'MhURNRkVNhkXNRYVLxAOLhAOMBUULhUSLxYVLxgXLxcWKxYVLhkXLxkYMRoYMRwYMBsVMBoUMhwUNR8WOyQaPCQZNx8SMxwSLhoS' +
  'JhUOJRYPIhQPHA8NFwsJGAwKHhAKJhYNNCAWRC8jSzQlTDQkUjgoW0AxX0Y3XkQ2VjsvSC4iOiMXMRwQLhsPKBcMKhoRLx0VLx4W' +
  'NSMZOSceOCoiIRcREgsJFxcYJCkuND1ENEBJMj5KNUJMOUhRPUxVQVBZP05XPlBYP1FZPFBXOU1UNEZPNkZPN0lRNUlQNkpRNEhP' +
  'QU1QQ09SQ09SQU1PQU5OQU5OQU1OREtKQkM/TkU9YlJGY00/TzgsMh4XGwsHGQ0KJBgULx8ZNSEYQSgdUzYnYkEva0k1ZUAsYzwo' +
  'bUMwckMweEgzfEs2eks0eUoyeUkxf002gE43h1U9k19Gm2VMm2NJmF1El1tCml9GmV9GkVxEhVQ8fE83dU04b0gzZ0AsYDonWTYk' +
  'US8eTSocTi8gUTEjVTUnXDwvaUo8dFNIb09DY0A3YD43Yj85ZEE8a0ZDdlFOhl5eh15dh15cimBfflNRdktJeEpKckNDZTg2Vyws' +
  'TSQkQxwcOBIRMAsKKQcGJgYFJgkHJQoHJgoIJggGIwUFIwgHJAsJIAsJIgsJIAwLHw0NHw4NIhAPJBARJxUUKRgVKRkVKhkVLhsV' +
  'Mh4WNyMbOSQbNiAWNB0VMRwSLBoRLBoUKBkUIBIQGw8OGAsKHQ4JJhUNNyMaSDElTzYpUDYnVToqWD0vXEEzXkM3VTkvQyofOCEV' +
  'LhoOKhkNKBgOKRsSLhwULxwUMyIZNiUeMCQdFg0JDAgHERIVJSsxMTtCLztDMkBNOUhQOEZQO0xUP1BYPk9XPU9XPlBYPlBYOUxT' +
  'NklROkxUOkxUN0tSNkpRNkpRPEhNPUlNQExPQk5RQE1NPkpKPklKQkhKSEVCU0tAaFRIa09AXD4yPiMaJBELGA0JHxQQKBsWLh0W' +
  'OyUbTjMmWzwsZEIxXjsoYDsoakEvcEIud0k0fEw2fU03eEkxd0gwfUw1f002g1E5jVpCkl5FkltCkFY9klc+mF1Dll5FjFlAgVE5' +
  'ek42cUgya0IvZT4rZT8sYz0qWzYlWjQiYDooaEAvcUg1f1I+j2VSondnoHVnj2RXh1tShVpShVlShVlTiVxYlmdllmZkpXZ0qnp5' +
  'n25soXBuoW9umGVliFZWektLcUNCaz08YDQzUycnSyIiPhkZMQ4NLw0LLA0LKwsIKQkIJwgGJggGIwgGHgYFGQYFGAYFFQQDFQME' +
  'FgQGGQkJHA0MHhAOIBEPIhQPJxgRLB0XMB4XLxwVMBwVMR4WMBwVLhsUKBgRIRIOIBIQHRAPIREMKhkQOyYdSDAlTjMnUDMmVTkr' +
  'Wj0xXUAzWT0yTjIpQCYeOSEYMRwSLhwRLx8XLiAWKRsQKhsRLyEZLCEbIhgSDgkGCAcHERQXICcuKDM7MDxEN0VON0ZPNEVOOkxU' +
  'P1FZQFFZQFJaQFJaP1FZOkxUN0lROkxUO01VN0tSN0tSNUlQQExSPkpPPUlNP0tPQ09RQk9QQEpQREpQTExKWlJIcVxOdlVGZkAy' +
  'TCohNR0WHg8LHxIQJxwZLB8ZNCEYSDAjVzsrYEAvWTckWjckaEAsc0Uxdkgydkgxeks0eksyd0gwekoyfEkzgU43ilY/jllBj1g/' +
  'jlY8k1k/mV5FmWNKkF1Fg1M7d0o0cUYya0EsaD8raEAua0MxbUMxbUEvcEMweEo1hlQ+kF1Im2ZQqHVgqnZmoW5fmmdalmRZl2Vb' +
  'lGNbkl9Zk2BclmJeonBtpHBtp3Rxs4B9wYyLvIiIrnx6oG1skFxbhFBPfElIc0BAbj4+ZTc3VCkpVCwqVCwpTiYjSiIgSCEfRB4d' +
  'PhoZNRUVLxQSKREQHwsKGwcJGAYHEgQEDwMCDwUDDwUEEgcFFQkGGQwKHhAMIRIKJRYOKxsRLxwVKxkRKxoSJhcRHxANHhAOIA8L' +
  'LxwVQCkiSzInUTUpVTYqWTouYkI3ZEM4VjguSSwlPSQdNB4WMR4VMiEXMSEZMCIZKh0UKBsRKR4YIxsXFg8NDQsKCwwNDhEWGB8l' +
  'JTA3NkNMOktTOEtTNklROUxUO05WPE5WP1FZPlBYPlBYOUtTN0lRO01VO01VOExTN0tSNUlQRVFZRFBWRFBVQk5SRVFUSFNVSFFY' +
  'S1FXT09OW1NJdF1PfVZGc0g4XzguQiUeJhQOGxEOJBsXKx8aMR8XQCodTzQkWjwqWDglWjklaEArcEIub0ErckMueEkyfU01eksz' +
  'eEkxd0YwfUs0hlQ8i1c+j1pAkllAlFtCmWBImGJKj11Fg1Q8eEw2cUYxakAraD8rakEvbkQyd0w4gFA6g1A6i1Y+lF5GnGNKnmRN' +
  'pGtVpm1bpW5en2hbm2ZZm2ZcmmRcmWVbmGNbmWVdmGNdl2RenmxorXx4wpCNxJGQwo6Nu4WDqG9umV5dj1VVjlRVhU5QfEhJcUBA' +
  'dklId0hEbz88bDs5azo5ZjY1XzQzVSsrTCcnQyQjOyAgMhscKRgZHg0NFAgIDgUFCwMCCAAABwAACQEBCwIBDgQAFgoDIBEIJxcO' +
  'KRgPLBsSKBgRIA8LHQ0LIQ8LLxsUPychSi8lUDMnWTouY0E2ZEE3ZUE4VzcuRioiOyEaMhwVMR0VMCAXLB0VLB8WLB4VKh0VKR8b' +
  'HBcXEg8PGBkZGx4hERYbFRsgJjA3O0ZPQVBXPE5WOEtSOU1UOU1UOUxUO05WOkxVO01VO01VOUtTPE5WPE5WOExTNktRNEhPRVBa' +
  'RlJaSFJZRlFYRE9VRlJWSlJaTFNZUVFRXlVOeF5ShFpMfU49bkI1VDQpNB4YHRAOHRQSJRoWKRkSNB8VRCodVDgnVjcmWjknZT8s' +
  'a0AsbEArc0Uxdkkyekw1eUozeUkyd0gxeUkzgE84hlQ7ilY8ilQ7j1g/klxEkFtEiVhAgVE5dkozckgxa0Asa0EsbUIuckYyfE44' +
  'hlQ+i1Y+k1xCnWRLoWVPoGROoWZQo2hVo2hXnWNUmmBTm2RWm2RXmmRXmWRXmmZamGJXlF5WlmJaoWtmqHNvsXx4uYF/tXp4p2tq' +
  'nmBgmFpbm19gkFZYiVFShVFRkF5ejlxZhlJPh1FPh1FRgUxMfElJb0BCaT4/XTY3UTAxQykpOiUlMBwcJBYVHREQFg0MDQUECAEA' +
  'BwAACAAACwEAEAUAHA4FJhUMKhoRKhkQKRgQIhEMHQwHJhQONR8ZQSgiTTEoVTcrY0E2aEY7ZEQ4YkA1UzYrRS4kOiQcNSAZNiEa' +
  'MiAZLx4WKRoRKBoQKBoSJBsYFRARFhYXKCwuMTc6IykwGSEnIisyOkRMQk9XPE9WOUxUO09XPVFYPFBXPVFYPE5XPU9YO05WOUtU' +
  'PE5XPE5WOExTNkpSNEhPQ09YRE9YRE9YRU9YRU9YSVJaSlRcTVVaUlNUY1dTfmNYiF1OgFA9dkg2ZkEzSS4jJRUUGQ4MHhQRJhgR' +
  'LBoROiMYTTEjUjMlVzYnYz4uaUEva0MwcEYyc0gyd0o0dkYyd0YyeUk1fEw4f1A5gVA4hFI6g1E5hlU9iVlBiFdAiFdBglE8eEk1' +
  'dUY0ckYzc0kzdUozek84glQ8h1U+kVxEmF9GnmNLoWJPoWNOn2NOnWJNnmNOml9MlFtLlF1Mll5Nll5NmGJTnWVWnmVYml9Vml5V' +
  'nF9XmVtVoGNdq2xpqGppn19gnF5gl1lblFlailBSi1NUiVNVmGRknGhmlF9clF9dmmNjk15filZYeEhLdEVLZzk+VTA0SywsQign' +
  'PCQjMh8eKRoYIhYSGQwLEggGEgcGFQgFGAsCGgsEIhEIKhgQLxwVLhsSKBYOIhEKIRAJKRYOOCAZRiwjUTMnXj0xa0o9b1BCak4+' +
  'XUI0TjkpRTAlPCgfOSQdOCMdMh0YMR0XKxsSJxgQJBcRGxEQDwsPGB0fLjk8O0lON0NKIiw1HCUvMz1GQU9XQFBaPEtXPlBaQlRe' +
  'QFJcPVBaO05ZPlFbPE9ZOUxWO05YO05YOEtVOEtVNUhSQ1BZQ05XRE9YRE5XRE5XRU9ZRFBYSFJWT1BRYlVSfmBYiV5Pg1Q/eEk1' +
  'cEk4WjowNB8bHQ8MGQwJHRELIxUMMyAWRCwhSiwgUzIjXDkoYDsoZD0paD8qckYxeEs0eEkxd0gweko1gVA6glE6gFA3g1M6glI6' +
  'g1M7hlY/hFM9hFM+f086eEk0dUg0dks2eU85eE43fVA5glQ8illBk19ImmRKm2BKnV9MnmJNnWBMmFxImV1JmF5KlFxIklxGkFpF' +
  'kVpJkVpLll1NnmNUoWZYn2NWn2JWnFxTnlxUo2JcomBenFlZnFtbmFhYkVRThktKilBPhk5NkltamWNgkl1akVtZlF1ckFpbiVRW' +
  'd0ZKbkBEYDY6UiowSykqQyUlPyUkOSIgMR0aKRoWJhgVIxcSJBYSJBYQJxgNKRkOLxsRMRwVMBoUMRwVLhoSJxUMJxUMLxoROSEZ' +
  'RSsgVTgsZkQ5bU0+cFJDbVNDXUY3TTgpQCwgOSYcOCMcNiAaMRsVMh8YMSEZKRwVIxkSFAwKDQsPGB8iKzo9P09TPk1UKDQ8GyQu' +
  'Kzc/PUxTP09YO0xWPlBaQlReQVNdPU9ZPE9ZQFNdP1JcO05YPE9ZO05YOEtVN0pUNklTQVBYQk5XRE9YRE9YRE9YRE9YRE9XRlBV' +
  'T1BSY1ZUf2NZimBQiVlDgVA6dEs4Xz8xQyshKxkRGgwGFwwHIRYPMiMcQCwjQykdUDAfWDQhWDQgXzomZDsmbUErd0kxeEgxeUky' +
  'fkw1g1E7g1M8f1A4gVI6gVI6glM7hFU+gFE7fU44dkgyckMucEMvdEk0dkw2dks1d0s0fU42h1Y+kF1EmGNLm2NMmlxJl1tGlFpF' +
  'llpFlltGkVpEjlhCj1lDjVhDi1RChk89iFA+kFZFmF1Om19QnV9RnV9SnVxQnVtRnFdTl1FOl1JQk1BPi0pJhkhFh0pIhklIkFVT' +
  'lFlVkFZRkllWkFdVh1FQgUxNbz5AYDU4VSwxTCcqSScoQCEhPCAeOB8dNB8bMyAbMB4ZLx8ZMB4ZLx0WMR4SNCAWNyAYNB0VMRkR' +
  'MxsUMRsUKRUOKBUOLhgPOCAXSC4jWz4yaks+cVNDcFRFa1JCWUM0SDQlPSofOCUbNCEYMh4WLBoRLBsULyEZJRsUHRUNEQwKEBAW' +
  'HiYpLz1APE5SPEtRKTQ9HigxKTc+O0tRPU9XPE5XQVNdQlReQFJcPlBaPlFbPlFbPVBaOUxWOUxWOk1XN0pUNklTNUhSQU9XQU9X' +
  'Qk5XQk9YRVBZRVBZRFBZRVBWTlBSY1ZUfWBXh1xLilhCiVY/fVE9cEw7XUAyQCkeJBULGAwGHBINKSEcNicfOyUZSiwcUjEeVTIe' +
  'YDwoZT0oaT0ncUIrd0Yvfkw1gk85gU84gFA5fE01fE42f1A4glM8hFU/gVI8fE03ckMvbkArcUQwdks1dUs1dks1dEgxd0oygFA5' +
  'hlQ8kFxFll5JlltGkllDkVhDkVlEjFU/iFE8hlE8h1E8hVA7f0o2fkk1gEo3g0s5hk48jFNAlFhJl1tMlldImFdMl1NNk05JkU5I' +
  'jElDiEVCgT87fz47gUNAiE1Ki05Kik5KjFFNiU1LfkRDcj09YzAzVyosTiQnRiIlRCIiQB8fOx4cOSAdOSMdOCMdNCAZNCEZNSAY' +
  'NSEXOCIXOiIYOyMaOR4WNRkRMxkRMRkRLBcOKxcOMRoROyIZSzEmWz80aEw+cFNDcFZIZ1BAUz0vSTUmPywhNiMYMyAVLxwULBwU' +
  'KBsRJRsUHRYOEg0IDw0NFxodJzI2NUNJO0xROUhPKzdAJjI6Lz1DOEhON0lRO01XQlReRFZgQFNdQlReQlVfP1NcPVFaOU1WOUxW' +
  'Ok5YOEtVOEtVN0pUQE5WQlBYPk1UQE5WQk9XRFBYRFFZRVFXTE9SYlVSfmBWil1LjVlBi1c/glI9fFNAbkw6Wj4uPikeHxEKFA0H' +
  'HBUPKB4WMyEXQCgYSCkYUTEeXDonXzolaD4ob0IqdkYvfUw1gVA4f042fk42fEw1ekw0fk84glM+hFU/gVI8fE04ckMvbkArb0Iv' +
  'dEg0dEkzdEszckgwd0szf1A5gVA5hlM9ilU/jFQ+iFE7ilM+i1VAh1I8hE46hE87gE04eUUyd0MvfEgzfUk1eUUyeEMxekUzg0w6' +
  'iFE/ilJAi1BDik1EiUpEhkhBgUM+fj88dTk0cjcydTw3eT86fD05f0A9f0I+fD07bzQ0ZSwsXCgqVCYnTSIkSCAhRSIiQyIhQCEf' +
  'PCEdOCEaOSMaOCIYOCIYOiUZPCYaPSUaPiQaPSEXOh0UOBwUNRoQMRgPMRkQLxkPMxsSPCMaSzImWkA1ZUs9a1BBa1NDXkk6TTgq' +
  'SDQoPywjNSIZMR4VMB4VLB4VJRsRIRkSGRUPDgwKEhQVHSMnLDg8OEZNP1BWOUhPKzhAKTY+MD9ENUhOMUNMNklSQFNdQ1VfP1Jc' +
  'QFNdQVVfQVZfQFVeO09ZOUxWO05YOUxWOk1XOEtVPEpSPkxUPkxUPkxUPkxUP01VP05WQk5USUtPXlJRfmBXjF9NkltDkFtAiVdA' +
  'gVZBd1E8akk3UjgqLx4VGg4IFQwHHxcPLB4VNSEVOyESSiwcVTUkXTomaEArbEIrcEIqdkYwfU42f1A4fk84fk84flA4f1A6glQ+' +
  'hFU/gVM+eUw5ckMwbkAscEIvb0MubUErb0QudEozeU43fU84fU03eko0fks1gEs0f0s0gk43hVE8hFA7gEs3fUg0eEYydEEudEIu' +
  'd0UydUQxckEscD4qbz4rbj4rbj0scD8wdEE1d0E6dT45cDw1bDgzaTQwYzEqYC4oZDIrZDMvZzEsbDEuazEvaS4sZCkpXycnWykp' +
  'VikoUCYmSyMiRiMhRCQgQSQePSIbOiIYOiMXPCUZOyQXOyQXPiYZQCYaQiYbQSQZPiAXPB8WNx0SNRwRNBwUMhwRNR0VPyUdTzYq' +
  'XUU4Z09Ba1NEaVNDWkY4TDgqQzAmOykiMyEaLx4WLh4WKBwSHxcPGxYQEhAOEBERGx8iKTM3NkNIPE9TQFJYNkRMKjhAJzU8MUJI' +
  'N0pQMUNMMUJNPE5YQ1VfRFdiQlZfRFhiQ1hiQldgPVFbOkxWOk1XO05YOUxWOUxWPUtTO0tSPU1UPU1UP09WPk5VO0tTPkpRRUhN' +
  'XlJPfl9UjF1KklpAklk9jFg/h1lDgFdCck06WTwrOyUZJxgPGQ0GGQ0HIxYPKxsUMRwSQCcaTDAgWTkoYj0qZDwnbEEqdEYweUs1' +
  'f1E7gFI8fVE6fFE6fFA5flI7f1I+fU87dUo1b0IvbUArcEQucEQuaz8oa0ApcUYwdEozc0YxdEQwdEMvdkQweEgwfEozeEYweUYy' +
  'ekk0eUgzd0Qxd0UxdEIwc0IvcEAuaDomZTklYzckXjUkXDQjVC4fUCobUCodUyskUSkkUCgiTyciTSchSiUfSyYgUColUCsnVSon' +
  'WyooWiwqWykoVyUlVycmVCgmUickTiQjSSEdQyIbQiMbQiUcQCccPycbPCUYPycbPicaPSUZPyUZQSYZQSUaQiUaQiUaQCQZPCAW' +
  'OSEWNiEWNB8UOCAXQigfUjkuYEk8aFFDaFNEYE0+VkM1SjcrOyghMiAdLhsXKhsVKRsVIxkRHhgSFBEPEBESFhseICguND9EP1BV' +
  'QFNZPlBYNEJMKjlBKTg+N0lMPVFVNEhQMUJNOUxWQlVfRVhjRFljRVpkQ1hiQFZePlJbO05YPE9ZPlFbO05YPE9ZPkxUPUtTO0pR' +
  'O0tSPU5VPU9WPE1VP0xUSElPYFJQfl9Ui1xIkFc9j1Q4iVM5h1dAg1hDd088XDspSCsdOiQZJRULGg0GGg4JHxIPKBcQOCAWRiwf' +
  'VjgoWjgmWzYiaD8qcEUxckUyeEw4fVA6flI7fVE6fFA5fVE6gFQ+flE9dUk1cUQxcEMvcEErcUQubUEqaj8obUIsbkMubUAscUIv' +
  'c0MwdUQwd0gwdkYvckErc0EsdUQwd0Yyd0UzdkMycD0rbD0pZTglXDIfVSwbUSkZTCgbSCYZQCMXORwOMBYLKREKJg0JJAsJJw0J' +
  'Jw4LJw8LKRENLhcUMBgVNxsYPh4cQyMgSCUiSCIfSSIfRCEdQyAbRCEcRCMbRCYaRCgbRCkdQiodQCkcPikbQCkcQSodQCgcQScb' +
  'RCkcQygbQyYaQiUaQCQZPCIWOiMWNyMYNiEVOiEYRSshVT0xYks9ZlFCY09AWEU3TjsvRDInNiMeLhoaJRQSJBURJBcSIhoUGxgU' +
  'Dw8PERYaJSwzMTtCOUZNP1FWQVVaPU9XM0FKLDpCLz1DPlBUQldbO09XNklTPFBaQFVeQFVeQVZfQldgQldgP1ZeP1ReP1JcQFNd' +
  'QVRePlFbPE9ZQU9XQE5WO0tSOEhPOktSO01UPE1VQE1USktQYlRRf2BVi1tIj1Y7jVI2hU81g1I6gFM+d088ZD8uVDQjSC4fNSAW' +
  'JBUNFgoGFAgGHQ4MLxsRPygcTjIjVDUiVzQiZ0Aub0YzcEUydEk2eE44ek84fFA5ek84fE86flE9fVA8eEw4dEg1cUQxcUIscEMs' +
  'bkMrbkMubkQwbkMvbUAscEIvcUIvcEEscUEqbj8ocT8qckEsckEsc0Iuc0EvcD4sazonZDYiXjMgViwbTCUWRSMVPyASOR4QNBsP' +
  'KRIJIQ4FGAoEFgcCFAQBFAMAEAEADwEADwIAEQMCEgQDFgcEHAoHJBANLBgSMxkUNhkUNhoUOR0UPyMaQicbQiYXQicXQSgYPycZ' +
  'PigaPiobPSgaPygcPyccPyUaQykbRCodQykcQicaPSMXOiIWOiQWOSUXOCMVPSUaTjQpW0M3ZlBCaVRGYk9AU0E0RjUqPiwkMR4a' +
  'JxUWIxESJBUUJRkXIBgWFREQDxEUGiAmOkJMRFFZQ1JZQFNaQVVbPE5WM0FKMDtENUNLQFRXQlhcPlJaO05ZQVNeQ1ZgQVZfQFVe' +
  'QFVeP1ZePVZeP1VeRFdiRFdiP1JcQFNdQFNdRVNbQlFZPkxVOklRPExTPk5VOk5WPE9VRU1QX1ZRf2NWi15Lj1k/jVU5h1E3hVI6' +
  'glQ+flI+bEUyXDknVDUmRCsfMR0UGgsEDwUBFAUDJhUNNyMaQiofSSseTiwdYDwqbUU0bUQxcEYydEo1d0w2eE04eEw3eEw3d0s3' +
  'd0s3dUo2dko3dUY0cUQvb0IrbUIrbkMubkQwa0Asaj8raj0qbkAvb0Evajwoajsnbz8rbj4rbT0qbT0rbTwqbz4sbDwqZDckXTMh' +
  'Vi4dTigZRCUXOx8RNxwOMBgMJhAHIQ0FGQ0HFwwGFgoFEgcCDwMADQIADQEADQEADAMCDgQCEQUDFwkHHQ4KJBAKKBUNLhkPMRwQ' +
  'NiAVOyUZPCYYOyYXOyUWPiYYPyUYQCUYQCUZQScaQCUZQiYaQyccQCYZPicZPScZOSUXOiUYOiYXPCUYPCUYQSodUjosX0o7ZlJD' +
  'ZlJEXEo9TTsxQC4lNyUfKBkVIBEQHhEQIBUSIBgVGhYUDg4OEhgbIiszP0pTSFReSVdfRldfPlJaOUlTMkBLMD5JOkpTQlRbRFde' +
  'QFNbPlJaQlZeRVliRVpjQldfQldeQFVdP1VcQVZeRVpkRFhjQFVeQFReRFhiRFJbP05XPUtUPUxVPkxUPUxTOU1VOk5TQ01OX1ZQ' +
  'gWVXi2BNjVlCjVY9iFM6iVU8hVY+gFU+b0UxXzomXjwqTzIjOSEWJBIJFwgCEAMAGwoFKxoSOSQbPiQZRScaWTcnZ0EwaEAsakAr' +
  'bUIudEo1dks3dEg0dEg0dko2eEs3dUgzdEgzdkgzc0gxcUUvbkMsbUEsbkIubkMxbUMwaT4saj0raj0sajwoajopbT0sbDwrazsq' +
  'bDwrbTwrbj0ubj8vaTwpYjgnXDUkVjEhTiweQyQXOx8SMhkNKxUJJxQJIBEJHw8HHg4HGgsFFgcDFAcCEgYEEQYDDgICDgMCEQYF' +
  'FgkHGgwIHQ0HIhEJKBYMKxkNLxwOMx8SNSMWNiQWOSMWQScaQyYZQSMXQyYZRCgaRCkaRioeRSgeQCcbPikcPSodOyscPSsdPikc' +
  'QScdRCgdSDEjUz4vY1BAaVZJYE5AUT40QTAnNSMdLx0aJRYVHxIQHRQRGA8MFRENEA8ODhESHCMoMTpBPktURlReSVdjSFZgQVBb' +
  'O0lVNEJPM0NPQFFbSFlkSVtkQ1deQVVbQ1deSFtiRVlgQ1hfQldeQVZdQldeRFliRltlRltlRVpkQ1hiRFliQ1JbQFBZO0tUO0pT' +
  'O0tSO0xSOUxSO0tQSExNY1ZPgmVWjmJPj1tDjlc+iVM6iFU7hlc/g1Q9dkozaT8qYz0qWDgmRiseNiAXJhQLFgcCFQUBHw0ILBkQ' +
  'Nx8VQSUZUzMlYDwrYjsoZD0paD8qb0QwcUUyckUycUQxdEg0ek04ekw2eEk0eEo0d0ozdUkyc0YwckUxc0UydEYzcEQybEAuaz0q' +
  'az4rb0EubT4rajooajspajopbDspbTwrbz4ubj0saTwpZjwoYzknWzUiUSwcSiYYQyMWOhwQNRgLMhgLLhcLLBYLKxUKJhAIIQ0G' +
  'Hw0HGgkEFwYCFgUDFQcFFgkGGQoHGwwHHAwFHw0FJBEHKRYKKxgKLBkKMB4PMiARNiESPycZQigaPyQXQSUZQicYQykaRSodRSkg' +
  'QysgQi4hPywgPi4gQC4hQiwhQikfSSwjTjYqWUU3Z1RGZ1RIWkg8STcuOCYfKhsXIxQRHhAPGA4MGBEOEg0KDAsIDhAPFRsdKzU6' +
  'QExTQE5XQlBcRVNfQlFcP05ZPk5ZOElUOUtVRlhjTF1oSlxmRFdfQVVcRFhfRlpiRVlgQ1hfQldeQ1hfRVpiRltkRltlRltlRVpk' +
  'RFljRFhgQlBaQlJaPVBXPU1UPU9VPlBVQ1VaVWBjc3NxjH50kHFjkWVRkl1Fj1g9iVM6hlI4hVQ6hVU9glM7d0s1bEMvZkEuVjgn' +
  'RCseMx0QHw0FFwcCGQgDHgwGKxcOOSEYTC8kWDcpXTopZD8saUIuakEsbkMvc0g0c0Yzdkk0f1E7gFA7gE86f084fk84fU42ekw1' +
  'eUs1eEo0dkgxcUMvcEEsckMvckMvcUIubD0oajsmazwnbj4qcT8scUAubz8razsnaTsmaT0oZjonXTMgUyoZTiYWTCYXRSESQyAR' +
  'QyIUQiIUQiIVPyEUORwRNBkPLxYNJQ8IIAsFHgkFHQsGHQwGHg0HHg0GHw0EIg4EJBAFKBQHKxcIKxcIMB0OMh8QNCAROyQXPiUZ' +
  'QCgbQCgaQSkbQSocQyoeRCkfQiogQSsgPSkdPSoePiofQCsgQisgSjInVT40YExBZVJGXUxAUD41Py8mMSEbJhgWHA4OFwsLEAsH' +
  'DQoHCAYDCQsJFBoZISosNUFGRVVcRFVfQFBbQlFcP05ZO0tWPE1XOUtVPlBaSVtmSl1oRVhjQVVdP1NaQlZdRVlgQ1deQ1hfQlde' +
  'Q1hfRVpiRltjRltlRltlRltlRFpkRlpjQVFZQFBYQVFXSFZbUmBmZ3V5hJGTpayrwby3wK2jnnxsk2dSkl1Fj1g9ilU5h1M5h1M5' +
  'iFY7iFc+glI6d0s0bUUwXTomTjAeQCUXLhkNHw4IGgoFFwYCHAoELhoSQSkgTjMmVTcoXj4uZD8sZj8ra0MwbkYzcUgzeU44flA5' +
  'f086gVA6f083gFA5gFE5f084gFA4f084ekszeEkxeUkyd0Yxc0IrcUEqckIrdEQudEMsdUMueEUxeEUxdkMudUMudUUwc0QvcEIs' +
  'bD4pZjklZDglYjclXTQjYDYlZj0sZj0sXzcnWTMjUi4gTCoeRCQaOh0UMRYOLhQMKREJJxEIJhEJJhIIJhEGKhUJKRUILhcJMhsM' +
  'MRsMMR4PMx8QNB8QOiQXPCUYPicaQCkcQiseQiseQSkeQCgdQCkdQCofPysfPCoeOyccPykfQisgTTUqXUg/ZFBIYk9GVkQ8SDgw' +
  'OiojKx0aIxYXGg4PFgwMDwoIBwUDAwYDDRQRIy4uLz1AOElORFdeRVdiQVJdQVBbPE1XO0xWOUtVNUhSPlFbSFplRVlkRlljQVVc' +
  'P1NaQlZdRlpgRFhfQ1hfQldeQ1hfRFlgRVpjRltlRltlRltlRVpkRVliQVBWRFJYTlpdaHN2jpmbs7y9wsrKyMrEyr+3uaKWnXhn' +
  'l2hSlF5Fjlg+jVg8iVU5ilU6jFc7iVY7hVM6fk82dEoyZz8pWjgjUjMhQScaMRwVIxINGAYDFAQAIA4HMh4WPygdSjEkVDgoVzcm' +
  'WzkmZEAsaEIvbEQxdk05fVE8f1E8gE85gVA6hlU+iFhAg1M6glA4glA4gU83gU83f0szeEUueEUvekkxgE42gk83hFA5gk43hlI6' +
  'hlE6iVQ9jFdAiFY+gVA5gVA6gVA6f086gFE8fk87fU47gVNAhVVDhldEgFE/eEw6cUU2akI0XzksUzEjSSccQyMZOx4SOB0QNBkN' +
  'MhgLMRgLNRwOMxoMNRwONx8RNBwONR8RNyEUNh8RNR8RNiIUOSQWOycZPikbPiocQCodQSoePikdPigdPioePSseOygcPSgdQi4h' +
  'UTsyX0tDYE5FWklAUUE5QDIqMCIcIxgVHhQSFwsNEAgJCQcFBwYFCw8OGSIiMD0/OkxQPE9WQFRdQVVfPlFbQFFbP1FbQFJcO01X' +
  'N0pUQFNdRVhjRVhjRVhjQVRdPlFbQFRdRFdgRFdiRFhiQ1hgQldfQldfQ1hiRFljRltlRltlRFljRFhgSFRZUlxgdn5/qa2sxsjH' +
  'xsfEtbSupqCYno6DnIJzmXFemWlTll5Gjlg9jFc7ilY5i1U7ilU6jVk9jVo/h1U7glM6eE42bEUwXjomUDEgQikeNB4WIQwGGAYB' +
  'GQkCHg0IKBYNOSQaRCwgSjAgUzYkWzwrZEIwaUUzcks3d046ek46fk46gE86hlU+illBilhAiVY9i1c+iFQ7hE83gEoxgEoxhlA4' +
  'i1Y9i1Y9ilQ7jlg/lFxFll1FmF9ImV9Jm2JLl2BKlF9KmGNNmmVPmmdSmGVPmGZRmmlUm2lWmmhUnmtXmmZSj15MiVlJglRDd008' +
  'akMzYjwsWTQkVDEiTy4fRiYYQiIUPyARPR8RPB4QPB8RPB8ROh8QOB0ROR8SNx8RNB8QNCASNSAUNyMXOiYaPCgbPigdPykePSke' +
  'OiUbOSUbOiYbOCQaPSgeSDInVkA2W0lAV0U9U0I6SjszNCcgIxgRHhURGhEPEAkLCQQECAYFERIRJCkpMTw+N0hMQlVcQlZeQVVf' +
  'Q1djQVVfRVdiRVdiRFZgPU9ZO05YQ1ZgRlplRFljQ1diQFNdPlFbQFNdQlVfQ1ZgQVdfQldgQ1hiQ1hiQ1hiRFljRltlRltlRFlj' +
  'RVliV2BlfoSGtLa0zszGwry2p5+ZjoV8gXRpgWxekHJimnBcnGlSl19Fjlg9i1c7i1c8jVg+i1U7jFY7kFtAjltBiVc+gFI6dkw1' +
  'akMuWTgkTzIjRCkdMBkOIg8IGAkDEQQBGAkDJxgPNiQZPyodSzMjVDgqXD4wZ0U2cEw5dE06eE07flA+g1Q/iVhBj1xEkF1EkV1D' +
  'j1lAiVM5h1A2h080jVQ4k1tBmF5FmF1El1xDnGJJoWZOpGlQpGhQoWVNpWpTqnFarHNeq3NerndjrnllrnplsH1nrXxnq3lmqnhl' +
  'rHhmpHFdmGVSkV9Oi1tJhFZDek87dEs4bUQyZz8uYDopWzUlVjIiUi4dSiYYRiQWRCIUQCASQSESPB0SOh0ROBwQNBwPMh0QMx4S' +
  'NB8UNyAXNyEXNiEXNyMZNyQaNiIZOCMaOCIaOyYdQi4kTzsxXUpAXEtBVEI6TTwzQDMpMSUdIRgQGhENDwkHCAIDBgICDQwLIyYm' +
  'OT9BQ1BURFZcTF9oTGBqSVxoSVxoSlxoSltlSVplQlRePE5YQVReRlpkRlpkRFpkQ1ljQFNdQFNdQVReQlVfRFdiQ1hiQ1hiQ1hi' +
  'QldgQldgRFljRltlRltlRFljRVliiI6QtLa2xMG9uLCon5GJh3ZsfGpdd2ZXf2ZWk3Jgm3BbmmhQl19GkFg+jFc7jFg8jVg+jFY9' +
  'i1U7jVg+kFxBi1pAflA3dUoycUgyZkEsWzooUDIiOyIWKRYMHQ4IEQUBDwIAFwkEJBYONiQaRDAiTjYqVDosXkAzaEY2bEY1b0Y2' +
  'eE08glRAiFZAjltBkVxDjVg+jlc9jlU6kFY7kVc8l1s/nGBFn2JJn2NJoGRKo2dNqWtSrG5Vq2xTrG5VtXZeuHxmuH5quX5quYBr' +
  'vYdxvopzvIhzuodytoNvsH5qqndmp3Vkn2xamWdVkmNQiFhEgVM+f1I9eU45c0g0bEAvaj4uZTwqYDknWTEiUiodTCYZRiMWQyEV' +
  'RCIYQB8WOx0SNx4SNR4UNB8UNB8UNh4WNh4VNB4VNCIXNiQaNyIZNyIZOCMaPikgSTQqVUM5Yk9FXk5EU0I6RjgvNCceKyEYHBQL' +
  'DwkDCQQBBQEACQYGISEgRUhGT1VYTVheT2BoT2RuUGVvS2BrSV1oTF9rTV5pSVtmP1FbP1JcRllkSFtlRFljRltlQ1hiQFRdQlVf' +
  'Q1ZgQ1ZgRVljRltlQ1hiQVZfQFVeQVZfRFljRltlRltlRFljQ1hgwsPBurm0oZmQjYB1fmpgdF1QcVxPdV9Tf2RVknBemW5Zl2VN' +
  'l2BGkVs/jVg8jFg8jVg/jllAkFlAkFtBi1g9h1c8f1E3d0wyckoxbUUvYz0nVjUhRiobMxsOJBAJGAoDEAIADQIAEgYDJBUMNSQa' +
  'Qi8kTTUpVzovXTwvYj0uZj4vb0Y1ek87g1E8iFQ6i1Y/jFY+k1pAlFtBlls/llo+m19Do2dLpmhNomRJpGZLp2hNrGxRtHNYsW9V' +
  's3FXu3pivoFrvYFuvIJuwol1wox3vop0wo96wY56uYZxrnxqqndopnJknmtamWhWlGRRiVlEgVI7g1Q8gVI6eEo2dkY2dUY2bkEx' +
  'bEExZz0uXjcnVjAhUSsdSiYZSCUaQB8VOx0ROyAVOSIYNiEWNyIZOSEZOiEZNyAXNCAWNyMZNyIYOCEZOiUbQSwiTjowX05BZFNG' +
  'W0tBTDszPDEnLCIZIRgQEQkECAIABgEACQUCHRYVQj06WVlWXF9jWmRqVmVuVGdxUGRvT2ZvTGJsSV1oSl1oQ1ZgQVReRllkSFtm' +
  'RltlRVpkRltlQVZfP1NcQlVfQlVfQlVfRFhjRVpkQVZfQFVeQldgRFljRFljRltlRltlRFlkQlde1s/EraOYgXJncF5TaFNJaVFE' +
  'bVZKa1VKcFRJi2lYl25Wk2dNlGRIkV5BjFk9jFk+j1k/kFg9j1g9kFtAi1k+iFg9hFc7f1Q4dk4zb0YvZT0lVjIcUTAbQyUUMhkK' +
  'JRAFGwgBEQIADgEAEggDHxILMSEaQiwlUDYsWDgvXDksYjsuaEEzbkM0eEU0g005i1ZBjlhCk1tDlFxCmF1CmmBDoGhIqG1QqmxR' +
  'pmdNpmVKq2lNrm1RtXNYtHNZsnNaunxkvIJsvIRvv4hzxY15wYx4v4t3wIx4uYVytoJusn1tq3RpoGpdlmNUk2JRkF5NiFZDglA8' +
  'g1I9hFI8g087gU89f0w6dUQ0dUY2bUIzZT0rXzopWzcnUzEiSCkdQSMYPSAWPSEWOyMXOiMYOiMYOiQZOCMYNB4UNh8VOyQaOyQZ' +
  'PiUbQSofSjQoV0M2ZFJEYFFCVEI5QTIqMiciIhsWEhANCAUDBQAACQMAGA4KNyskXlFFb2hgcXBvZWtxXGlxWGhyUmZuTmduSWNq' +
  'SF5oQ1diQ1diSV1nSl5oSFxmRVpkRFxlQ1tkQVdfPVNbP1RdQlhgQ1hiQVZfQVZfPVRdPVVdQFhgRFxlRFxlRV1mRltlQ1hiQVZe' +
  '1ce7qZqLeWhbZ1NJYk5DZExBZU9DWUM7YEY6iGhWk2xVk2dMl2ZKlmNGj1s/jVg+kVpAklk+jlc8j1o/ilg+ilo/h1k9gVY5dEwv' +
  'bEIoZT0lWjUeVjIcUC8aRCYVOB0PKRQJGwkDEQMADgMAEAcDHxALMh4ZQyslTzMqUzMoWDUqWjcqXzkrbj4wfkw7hlRBiFQ/jVdA' +
  'kltDlFxCm2JGpGtOqW1SqWtSqGlPqGhMqWdLq2lNsG1SsnFXsnNatHdgtX1nuIFrvohywox3wYt2voh0uYJvs31qtX9rrnZnpWtf' +
  'mWJUkl1PiVZFhlRCiFZDhVQ/iVhDiVdCh1RAhlE/g1A+fU06eEs5bUIyZT0sYz4sXzwrVjUlTjAiSSwgRCgcQSUaPyUZQCcbPica' +
  'PiccOyQZNyAVOSIWPycbPyYbQSkeSTImVD4zXEo+YlFDWUo/Szw0NyklJRwZFA4NCAYFAwAACQMAFw0IKh0XTTswdmRWkIN4npqX' +
  'i46Sbnd9XWtyV2hvTmVsSmVtRF1mQldiSl5oT2RtSl5oSFxmRFtkQ1tkQlpjP1dfPlNcQFVeQ1hiQ1hiQVZfQFVePFRcPFRcQFhg' +
  'RFxlRl1mSFxmRVpkQ1hiQFVcxLSomYZ5b1tQX0xBY05EX0k/V0I4STQpXEI1i2xZkmtTkWRJmGZJm2dLmGJIlF1Dl15El11CkltA' +
  'k15Cj11Cilo/hVc7flM2dEsubEIoZj4mZD0lYDokVzMfTSwbRCgaOSAVJhILGwoEFwgEEgYCFQYCHw8KMyEbQS8lSDEnTDAnTzEn' +
  'VjQpZDsuckY3ek08fk88hVQ+ilY/jVc/l15Eo2pPqG1TqGxSpWdNpGVKqGlMq2pNq2xPq2tQrnBVrHBYrXReuIBqwIhywYp0v4dy' +
  'uIBst35qsnlnrHRipGpZml9RllxPjVhJgk8+gU89hFNAhVVBiVlFh1ZChlNBhFE/g1JAfk89eE07bkUzZT8sYj4rXTwpVDQjTzEj' +
  'UDIkSy8hSCoeRiseRCodQSkcQikeQCkdPCUYOyQWPicaPygcQiwhTDYrVkE4W0pAW0xCUUQ9PTMvKSAgFRAPCAUFAwEBBQEAEgwH' +
  'Kx0VQjEmZE0/hm9gg3FnnJOOuLi3n6WmdoCCXGpvT2RsSWJtRVxoSFxoT2NtUGRuS19pS15oRl1mRFxlQ1tkQFhgQFVdQldgQldg' +
  'QVZfQldgQFZePVRcPVVdQFhgRFtlSV5oRlxmRFljQldgPlJarJmOgW1gXktAWUY9XEk/VD82RTInPSgeXEI0i2xYkGlSkWRKmGRI' +
  'nWZLnWRMnGNLmF9FmGBFkltAkVxAkmBFj19EiVs/gFQ3d0wxcUYsbEIraEAoZz8pXzkkUi8cSCkZPSEWMhsQJxIKIg4JHAsHFQUB' +
  'EgcCHRELLyMbOysjQS4nSC4oTzEqWDgsZUEza0U2bkUzdks3hFM9iVdAkl1Fm2RLnmVLnmVLnF9Em15ComVJpmhLpWhLpGdLpmpQ' +
  'p2xUqXBasnhjtnxmuoFruYBrs3llsHZgqnFepWxYml9NkVhGjlZFhVE/fks4eUk2eUs4gFE9g1RAgVI/gVA+f088gFE+eU06dEo4' +
  'akMxZUAuY0AuXTwqVTUkUzMjUjQkTC8gSCocSCseSCseRCocQyodQiodQCgbPCYYPSgaQCkcQi4hSjUrUT42U0I8U0U/Qzk1KiQj' +
  'FxIWCQcJAwIDBQICDQcEIRYOOyccVT4xc1dJiGxea1RKdWlgrKeiysjDqa6sdH+CV2hxTWNxTGBuT2NuUGVuUWZvUGVuTmJrSV9o' +
  'RF1mRFxlQVliQlZfQ1hiQVdgP1RdQldgQ1hiPlZePVVdQFhgRFtkSV5nRltlQ1hiQlZfPFBZlH90blhNVEA3UD83TTszQTAnOCQb' +
  'OCEXX0Q2kG9bkmpSkmRJmGVJm2NInGBKnWNMmmBImmJGk1xAkFs/kl5EkWBFi1xAgVM3eEwxcUUrckgwcEgwakApYjojWzYiUC4c' +
  'RCUXOh8RMRcNLhUPJhAMHAwFEAUBDwgDGhILKSEaMyQfOCUgPygjTDQpVDksVjgpXTsra0U0eE46gFI9iVdAjVlCjVhAjVg/k1tB' +
  'lltAmFxBm19Dml5CmmBFnWRKn2ZMnmZQoWlSompUpm5YpGxXoWlTn2dSnWRQmF9LjlZCh1A+gUs3d0Qyc0IwbkAsb0Iwc0YzdUk2' +
  'ek48d0o2dUg0dko3ckY1a0IxZ0EvaEMyY0EvXDsqVDMjUTAgUTIiTC4fSSodSy4fSy4fRiocQyocPygZPicZPSkYPiobQSsfRDAl' +
  'TTkxTj03TT46Sz88NSwpGBIVCQcJBAIEBQICDQkHHRQNMyIYSTIjY0U1fFpKg2VXXUQ5V0U8g3huv7qwz8/HoaemanV9U2VyUmVy' +
  'UGRvU2hxVWpzUmdwUWVuS2JqRl9nRV1mQ1tkQ1dgRVlkQldgQFVeRFljRVpkQFdfPlZeQVliRVxlSV5oRltlQ1diQVReO09Yg2pg' +
  'YEo/TDcwRTUuPC4lNCMbMB0UOSAWZ0o7kG1ZkWhPkWJGmGRJm2NInGJKnGJMmmBIl2BElmJElmBEkV1Cjl1Ci1xAh1g8gFI3dkow' +
  'ckYvc0kxcEUuaj4nYzokWTQfUjAeSSkbQCEWOx4WNxwWLhkQHhAGFAoCDwgDGRILKB0YMCIeNCQgOikhPishRC8jUjcpWjssaEIy' +
  'cEg1eEw3eUo1eUgzglI7jFhBjFc+j1g+kltAkltAll9FmmNJlmBGlF9JlGBJlmJLlmBLk15Ikl1IkVxGi1ZBhlE9gEw5dkMzckAv' +
  'bDwqZTckZjooaT8sa0AubUMxckg1cUUza0AsbEEvbEIwaEEvaEMyZUIxXDwqVjUlUjQjUjEiTCwdSywdTC4fSiweSSweSSwfRCwe' +
  'QCgaPScYPCgaPiocPysgRDEoTDkzSDgzPDAsMyknIBoYDAcJBAIDBgQEDAcGFw8KJxoQOycaUTclbEw3gV5MhGRVVjswSDUpXlFE' +
  'l42AzMa8xsfDjpaZXmx1UmRwU2dwU2lyU2hxUmdwUmdwTWRsSF9oRFxlQlpjRVhjRltlSFxmRFljQldgRFljQlpjQVliRFxlSmBp' +
  'Sl5pRFljQ1ZgP1JcPE9Yc1tSVT42RDAqPComMiMeKx0VLhoRQCUadFRFkGpWjmNLkF5DmWNJnWVLm2NKnGRMmmJIl2BEl2JFmWRI' +
  'lGJGjVtBiVk+h1c8hlY8f1E3c0gvcUUucUQsbEAnZTojXzchWzUhVjMhTCobQyIWRCUZPiQYMx8SIhQIGAsDEgoDGg8JIxkVKR0Z' +
  'Kh8YLiAZNiYdRC8jUTcpWjorZkIybUUybEAscEQxfVI9g1VAfk43gE41iVY9jFg/jVpBkF1Eilg/hlY/hVU+hlY+iVhCiFdCiVhC' +
  'h1ZAglE9fk46dkY1az0sZTkpXzUkWDAeWTIgXTckZT0qakEvbEEwakAvZj4qZz8ra0QxaEMxZD8vXTwpVDQiUDEgUDIhTS8gRScZ' +
  'RScZSywfTC8iSCwfSC4hRSwgPSYZOiUYPSodPisgQi8lSTYvTDs1QjUyLCIgFxANCwcFBwICCQQDEgwKGhALJRkPMyIVQywcWDwo' +
  'clE7h2VRhmdXUjgqPyofSzsub2JUraOXz8zEuLu6eYSIV2duUWVtUGVuUGVuUGVuUGVuTWNsSF9oRFxlQlpjQ1dgRVlkRltlRVpk' +
  'RFljRVpkQ1tkQ1tkRV1mSmBpS15pRllkQ1ZgQFNdO01XaVJJTzkzQS4pNiYkLiAcKhwWLxkRTzElgl5Pk2tXj2JKjVxAlmNFmWRJ' +
  'll9Gl2BJmGJJl2JFmWRIm2ZKmWVLkl9FjVxBiVg9h1Y9hFU8ek01dUgwdUgvc0UubUAoaj8oYzolXzklVjIfSyYWTiobTSwdRCca' +
  'Nh0QKBUKGgsDEgUAEQkFGhEMIRgSIhgSJxsUPCsiTTcrUTYpWTopXjwoZD4rbkg1dU89dE05b0QvcEIseks0gFA4f1A3gVI6glQ8' +
  'flI7fFA5fFA4fE86ek46fE86ek45dko3ckY0aT4sWjIiVC4gTykbTSgYTSgYUi4cXDckYDonXzglYzsoZD0pZT4qZ0EvYz8sWjcl' +
  'UzIgUTIgUDEgSisbRScaRCcbRSgbSCsfSi8jRi4hQSkdQiofPygdOiUaOycdPSkhQi8nSTgyRTYxMiYjGBAOCwcECAQBCgQAFgsH' +
  'HhELIxQKLhwOPSkZTjQiXkAudFM/i2pWiGxaUjorOycbPy8jU0M4jH5yw7yz0dDKo6qpaXh9VGdvU2dwUWZvUWZvT2RtTWRsSF9o' +
  'RFxlQ1tkRFhiRVpkRltlRltlRltlRVpkQ1tkRV1mSWBpSl9pS11oRVhjQlVfQFJcO01WZE1CTzkyQC4qNiYkMCMgKBwXNh4XYD80' +
  'iWNTlmxXkGJIjVs+kl5BlF9ElF9GlmJJmGNJl2JFmWRIm2ZKmmVKkl5EjlxBjlxBjVtBhFQ7fE41dUYudEUsd0kwc0Usb0Iraj8o' +
  'ZT0oYDklVjAcUysZVjIgUzAgSSocPSIYKRQLGQoFDwYCEAgEFA4LFw4LIhgRNicgPiwjQiwgTDEhVTckWjomY0AuaUQzaUMxZ0Ar' +
  'aj8rbkIuc0YvcUYwdEkzdkw2c0k0ckozckkzcUk0cko1dEw3dEs3bkQyZTspWTIhTSgcSSccRCQYRiUXRiUWTCkZVDAeVjEeVzIf' +
  'XjckYzwoYjwnXzwpWTclVjUiTi4dSisbSywcSCobQyYZQyccQygcQygcRCsfQiofPSYbOiQZPCYbPCgfPSkiOychOykjOCgkMCIe' +
  'HBAPCgUDCAQBCwkFFQsEIREJJxgNKhgLMx8PQisaVDolZEYyeFhDjm9ZhWtXUjwsPSkdOigfRTQrcGBWrqSa09DFxsvDjJqcXXB4' +
  'VGhwUWdwUWZvT2NsTGNrSF9oRV1mRFtkRllkRltlSFxmSV1nSV1nRVpkRFtkSWBpS2NrS2BqTF5pRllkRFdiQVNdPE5XZExCTzoz' +
  'QTAsOiwpMyMeLBkSQiYebkg5imBQl2pWj2BJjFxBkF5Bk2BFl2RKmmdMmWZKlmJElmBDm2VInGZJl2BEkFs/jVk9jlxBhlY7gFE3' +
  'eUsxeEkvdUUsc0Mrb0ApbkAqa0ApaT4pYDcjVy8cWTIfWzYkVTIhTCsePiYaMB4UHxAJDgYDDAYDDgkEGRIMIxoUKh4YOSkfRDAk' +
  'SDEiSzEgUzgoVzssWTosXjwuXDcnWzQjZDomakIubkUxbkUxakMuaEEraD8qZT0oaUEub0g0b0g1aEAwXTcnTyweQyUZPiMYPB8U' +
  'PB4QQSIUSCYYTyocUSwbVTEfWjYjXDslXz0oXTwpVjUkUDEfTTAfSCocQycZRCgbQigbPCMXPCMXPygcPScbPyofPikfNyMZNyMa' +
  'OSYeOSUhOickMSIeIBQQFQkHCwIBCAAACwQBFAwHHA4HJhQKLxwQMx4ROiMVSTAfWj4rakw5gF9MlHVigGVTTTYoPSkfOSYePisl' +
  'W0pAkoV6w7yx0tLKtLu5eYWKXGp0VWdzUWRxT2RtTWRrSWJnRFxmQ1pmSV1oSVxmSV1nSV1nSV1nRltlRlxmSV9pS2JrTWBrTmBr' +
  'SVtmRFdiQlRePU9YYEpBTjs0QjUwOi4pMB4XLxgOVDEkdko4ilxIlmdRjl9JiltBkWBFlmVJlGNGmWdKmWdJlGNDlmBCm2JFm2BE' +
  'm2NGl15CkFs9jVo7hlQ2hFM2glE1fk0yd0YudUQsdEMscD8pbT4obj8qaTwpYjckXzUhXjYiWTQgTy8dSi4eQSscNSIXHw8IDAUB' +
  'CQQADQgEGBAMJB0ZNCokOSojNiUcPCgcRTAlRjAnSjAoUDMqTCwhTisfWTYmZ0IyaEIxZD0qYzwpZDwqYzsoXjcjZT0qaUEwZkAv' +
  'WzcnVDIkRicbOyEVOR8UNxsPNxkNPBwQSCQYTSkdUC8eUjEgUTAdVDQgXDwpXDwqVDUlTC4fSiwfQiYbPCEWPCIXPCUYNiAUNR8U' +
  'OCQaNyQaOScdOigfNyUcOCYeOCchNCIgLB0cIRYUDwYFBwIBCQEACwIAEQYDHg8KJBQLKxkOMR0SNiAVPSUYSS4fWj0sa0w6gmBP' +
  'lHZldVtMQSkeOiYeOCQeOiYgSjcub19WpJqPy8W9zMzFnaSja3N8WmZ0V2h1UGZvTWZpS2VoRF5mRFxpSl9rSl5oSl9pS19pSl5o' +
  'Sl5oSl5oS19pTmNsT2NsTV9qSFplQlVfQVRePlJaWUQ8SzkyQTQuNSgjJhQNNxwSZT8xfU87jFxFlmZPj19GjFpAkl9DmGVJmGVI' +
  'mWVFlmNDlmNDmmRFnGNGm2BEmV9Dll1Ak15AjFk6h1Q2hVQ4hFM1g1I2f040fUszekoyc0Mrbz4obz8qazwpZzomYzgjXjUfWjMe' +
  'VTMfTi8dSC4cQywfNiIYHhAJEQYCDQUCEgsFHRUQJx8aKR8aLiEbMyUdMiIbNSMdPCcgPyohQCceRSgeTjAjWTkqWDcnVjMjVTIi' +
  'WTQkWTQjVzIgWjUjXDYlWDQkUjEhTSwfQiQYOyIWOR8VNhkONhcLPBsPRiMXTSkcTSobTSobTSsbUC4dVjUkVjYmTS8gRCgbQicb' +
  'PSIXNyAUNh8UNB8VLBoQKxoPMR8WMyIaMyIbMiIaMSEaNCUdMCEdJxkYGQwLDAQDBwAACAICDQcEEQgEGg0IJBUOJxYNLhsQNCAW' +
  'OCIXQCgaSCwdVzopaUo4gF9MlHZkcVlLMR0WLx0XNCIdNSMdPisiU0E4f3FosqmhzcvAu723goaMYmx5V2l4T2ZxTGhsTGdrSmRr' +
  'SmJtTmRtTGBqTGBqTWJrS19pTGBqTGBqTWJrT2RtTmNsTF5pSFplQ1ZgQVReQFNcWEQ7SDYuOy8oKR0XIg4IRCcecEk5gFE7jVtE' +
  'mGZOkF1EilY8kFs/mWRGnGdIm2ZFlGBBk19BmGJDnGVInmZJm2NFlFw/kVs9ilY4iVc4ilU5hlI1glE1gk81f000ekoyckIqbz4n' +
  'cUApbj4naDkjZTghZTgiYDcgXTcjVzUhUjQhSzAfRCseOCMXLBoQHw4HFQcCEQcDGA4KHxgSJR4aJR0ZIhkVKR0YLyAaLx8YNCMb' +
  'OycePSUbRCofSiwhTC4hTi4gTiwgUzEjVjMjVTIiUi8gTywfTy8hSSoeQiYbQCUbOh4SNxkNOhoOQiAVSSUZTCgbSiYZTSobUCwe' +
  'US4fUzEjUC8iSCkePSIXOSAVNh8VNCAWLxwSKBcOJxgPJhcPJRcPKBsULB4ZLiAaLCEbKh4ZIBUREAcGCAAABgAABgEADAcEEQoF' +
  'HBELIxUNJhYOKhgOMR4UNCAWOSMXQCgaTDAhWz0sbU07gF5NknZlcFpOJRYSIBQOLiAcNiUgOiggRDMpZFVNlImCv7iszcjApqip' +
  'b3iDWGx4UGx3TWtyTGpuSmZrTWVtT2RuTWJrTGBqTGBqS19pTGBqTGBqTGBqTmNsTWJrS11oSFplRFdiQlVfQFRcWUQ8QzMrMiMe' +
  'HA4KJA8JVDQpeE48glA5i1g/l2NKkl1CjFc7kFk8mmNDnmZGnGRDl2BClmBCll9BlmBCm2ZIm2ZIlmBCj1o8jFc6j1o9jVg8hVE1' +
  'gk8zgE0yfksxekkvc0Iqbz4mbz4mbj4lbT4laTkiZTYfZDYfXzYhXDYiWTYiVTUiTS8dSSscRCkcOyMYJhQLFgcDEQUCFAsHFhAM' +
  'FA8OFRANHhkUIRkUIBcQKB0XLiAaLx4XNiEZPCUdPyUeRCgfRSkdSSoeUTIlUTIkTS4hSSkeSCogQycdQSgePyYbOh8UOh0RPyAW' +
  'RSQZRSQZSSYbSScaSyodTSseTiofTCofRCUaPiEXOCAWMx4VMBwULBwUJRYOHREKIBUPIBUQGw8MHBEMIBUQJRoXIhgWGhANDgcF' +
  'BwAABAAABgIACgUBEAoEFw4GIhcOJhgNJxYLLBoPMh4SNyIWPiYaRi4fTzQjXT8uclE+gl9NkHNialVLIBEPEQcFIRgVMSQgNSQd' +
  'OighUEA4fW9orqKX0ce8x8bBjZabYHN+U214TWt2TGpyTGhtT2htUWZvT2RsTmNsTmNsTGBqTGBqTGBqTGBqTWNrTGBqSltmSFpl' +
  'RVhjQ1ZgQlZeW0lAPSwmIxYRFgYDLBYNXTovek47gk84i1Y9mGJJl19FkFg8kVk7mV9Bm2BBml8+mF9Bl2JDlF5AlF9BmGNEmWVF' +
  'lGBBkFw9klw/k15Aj1o+iVU5h1I2hVE2gk80f0wyeUUsc0Eobz4kbDwibz4kbDwiZjceZTUeYzUfYDciWzUgXDgjWDYiVjMgUTAe' +
  'TTAgQCcbLBkQHQ0HEAYDDAcECgYEDQoHFhUPGRcSFxQOGxcQIRoVIxkUKRsXLxwYMBsXNiAZOSIaPyYdRSshRishRSogQSYdPiQc' +
  'OyIbOyQcOyQZPCQZPCIYQCMaRSYdRCUaRiccRCcbQicbQyQZRiYcRCYdPSEYNBwUMR0WKxoSJxkSHxQNGg8KFw8KGxQPGREOFAwJ' +
  'Fg0KGREOGhIPFAwKDggFBwIABAAABwIADAgEFA0HGhEJHRQJJxoPKhoPKRgMLBsOMx8SOyUZQSkcSzEjVjkoY0MxdVRBh2VRkHNi' +
  'Yk9EGg8MCAEAEgsJKR8bNSYfNSQdQjMqa1xVoZKHzsCy2tXMtrq6doWLWG94UGx2TmtzS2dsTmhrUmhvUmdxUmdwUGVuTmNsTWJr' +
  'S19pTGBqTGBqS19pSlxnSVtmRllkRFdiQ1dfXEpBMiEcGAkHFQQBMxoQYjsuekw4gU03iVM7ll5Fl15DkVk8kVk7mV9AmmBAmV4+' +
  'l19Am2VFmmRFl2JDlmJCl2NDkl0/j1k7klw+mGJDl2BEkltAjlg8iVU4hE80gEwxfkovekksdUMobz8jcEAlbT0iazsjajojZzci' +
  'ZDYiYzkkXzkiXjghXTgjWDUhVjUiVDYlSzEjOCIYIBEKDwUCCgMBCwYDDgwJEg8MEA8LEA8KFA8LGBEOIRcWIxYUIxIQKBYSLBkV' +
  'NCAaNyIaNyAYOCEZNR4XMx4YNB8YNB8XNiIZOCMaOCEYOiEZQCYeQSceQCYcOiEXNR4UNh0UOR8XOSEaNSAZLhsUJhYPIxcQGxEM' +
  'FQ0JFQ4LFhAOEg0LFA4MEg4LFQ8MEg0LCwYECwYEDgkGCQQBCAMADQgDFQ0HGhEIHRQJIBUJJxgMKBcLKxkMLhsNNB8UPScbQSkc' +
  'SzAhWz0saUk2c1I+hmVRjXJgWEg+FAwLBQAACgQDIBgUMiYfMyUeOSojWUtDjn90w7Sn3NTI09LMoampa3qAVmt0T2dwT2luT2lt' +
  'UGduU2hxUmdwUWZvT2RtT2RtTGBqTWJrTGBrS15oSlxnSVtmRllkRFdiRFhgYE5GLBwYFAQCGgcCOx8VZDwsekw4gEw2hVA5jlhA' +
  'kVpBjlY7kFc7mF5Am2BBml9Aml9DnGVGm2ZImWVGk19Bk2BBkl0/jVc6j1g7l15CmWBEllxBkFo+i1Y5iFM2hlE0gk0xf0wvekkr' +
  'd0gqdkgrcEAnbT0mcD8qbj8qaTonZzsmZz0mYjoiXzojWjYgWjUhXTwoWDkoTTIjOyQZJhUNGwwGEQQBCwIACgUCCQYCDAsHCwoG' +
  'Dw0KGRQQGhAPHA8QIBERJRYVKBkWKRcUKxkSLhoUKxkSLhwVMB4YKxsWKRsSKxwULBwULBkRNSAaNyMcNCAaLBoSKxkRKxkQKxkQ' +
  'KhoUKhsUJxsVHxUPGRAMEgwJDAgGDAkIDwwMDgwLEA4MDgsJDgsJCQQCBQAABwIACwYDCwQBEAgDGA4IHhUMIRYLIBQIJRYKJRUK' +
  'KRcNLxwQMBwQNiEWPScaQCcZSy8fWjwraUk2c1E9hmRPjW9fU0E7EgwKBAAABQEBFg8MKiEcMiYgNCciSDs3dGZesKGX2My/39jO' +
  'ysfDkJaYZXB4U2ZvTWZrTmptUWhvUWZvT2RtUGVuUmdwUWZvT2RtT2RtT2RtTGBqSlxnSlxnSVtmRllkRVhiZlNNKxwXEQQCHAoD' +
  'PiEWZj0ufU05gU03hE85i1Y/jVhAjFU7jlY7ll1AmmBCmWBAm2BDl15Bl2JDmWZGlmNDkF0+kF0+j1k7kVk8ll5ClF1Cklo/kFg8' +
  'jFQ3jFU4ilQ2gk0vfkkrekgoeUord0kscUIocUEqdUQwdUUybz8saz0oa0AoakEoZ0EpXzwlXjojYDwnXTomWDckTzAhQScbMxwR' +
  'Hw0HEAQDCAAABgEABQMBBwcFCAcFDQsJFAwOFwwQGg8QHhISIBISIBEOIRANJhUQKBgSJhcSJxoWIxgSIBUNHxQLJBgPJBYPKRkV' +
  'KBkUKRoVJRgRIxYPIRUNIhcOHxQNHRILHBUOGBEMEAsIEA0LCggHCQgIDw0ODAsLCAgGBQIBBAEABgEABgEACQQADggFEQgFFwwF' +
  'HhQKJBcNJRcKJBUHJhYJKRcNLxsSMR0WMR0SNyIVOyUWQCcZTTEhVzgoZkUzeFVBh2NPimtbUDw2EgoJBAAAAgABEA0LKCEdNCkj' +
  'MiYhPDEsX1JNm42G0cS35NfI39XMvry6hImOXmx1UGhuTGZsUGhvUWVvUGVuUmdwVGlyU2hxUGVuUWZvUGZvT2NsTV9qTV9qTF5p' +
  'SlxnSFtkbl5XMSIcEQYDGwkDPiAWZz0ufk44glA6hlA7i1ZAjFc/ilQ8i1Q6kls+mV5BmV9AmFs+llxAlF5Al2RElmREj10+j1s8' +
  'kl4/lFs/lFxAkFc9kVg+klo9kFc7jFU4iVM1hE8xgkwvf0opeUksdkkscEIocEAqdEQwdkYzdEQxcUMvbkMrbUUrakUwa0QvaEEr' +
  'aEAqZT4pXjgkVzMiUDAhQygcMx0VHAwJDgMACwMABQEAAwIABQQCCAUFCwYIEAgLEQkLFAkKFwwMGg8NGw4MIRIPJBcUIBIQHhEQ' +
  'GxENHBQNGBAJGhEMIBYSIxgVIBUQIBQQHxcRHxcRGhIMGREMGRIMFg8JEAwIDAgGDAkHDQwLCQgHBwcHCgkKBQQEBAMBAwAABgIA' +
  'CgQBDAYCEQsFGBAKHBIMIRQLJBYMJhYLJRQHJxUIKhgMKxoPLhoSMR0WMhwSOCEVPCUXQSgaTTEiWToqaUg1eVZDhWJNgWNVRjIu' +
  'EAgHAwAAAQABDQsIJSAbNCslMigiNSsnUEVAh3lzw7ep4tTC5djI29TPs7K0dH2EWGtyT2huUGdvUWdvUWdwVGhxVWpzU2hxUWZv' +
  'UWZvT2ZuUGRtT2JsTWBqTF5pSlxnSFtkfG1lPC4nFwgGHwsGPR4UZDkpfk45hVM5hFE4hlQ8h1U9hlU7i1g9lF9BmmNDmmA/mlw+' +
  'ml0/mF9Al2JClmNDkF4/jls8kF0+kV0+kVk9kVY8kVY9l1pAl1pAkVU7jlQ5iVE2g0wxgk0xf04zeEkxckMqcEEobz8pcUEuc0Qv' +
  'dEUwcUUvb0Uub0gycUgzbkMuaT8oZz4nYzsnXjkmVzQiTzAhQCccKBUMHAwGGQsEEAYACwMACAMACQQECAMDCAECCQICCgIBCwUE' +
  'DggHDwkIFw4MGhEOFg4MEgwLFg8MFQ8MEg0KFhANFxEPHRYUHRYSGBEPHBYSHBUSFxEPFhEPFhAQEAwLDAoJBgUFBQYFBAYFAgMC' +
  'AAEAAQEBAQAABgMCBwIADgkEFg0HGA0FHA8GIBQKJRcNKBYOKhcPKhcOKRUKKRULLBgOLxoQMBsRMBsRMR0ROCQYPSYZQSgaTTEi' +
  'XD0uZ0U2dFJBgFxOclVJOiYhDgUEAgAAAAAACgoIJCEfNy8rMSglMSckRj45c2dgsaSZ2sy95NXH5dvS1dHNm5+gZ3R3WG1wUWxv' +
  'T2xwUWlvWGtzWmt0WGlyVGhvT2dtTWlrT2ZtUGJuT19sTF9pSlxnSVtmhXVtRDUvGgoHIAoFORsRXTYmekw3hlE6hFA3hFI6hFM7' +
  'h1U8kFxAlF9AmWBAnGNAnl9Cm15AmmBBmGJBlGBBl2REkmBBkV4/kFw+k1w/mFxCmFpBmFlAl1k/l1g/kFY9ilE2hE8zg1A0gE82' +
  'f083ekozcUEqbz8ocEIrcEErcUIrb0ErbEAqbkQwckYycUUxbUEqaT0nZTwnXzkmWjYkUzEhSCwdOiMVMB0RLBsPJBYMHA8HEQYB' +
  'DgYDCgQCBgAABwEABwEABwAABwEABgEACQUDDAYECQQCBwMBCgcGCgYGCQUFDQoJDQkIEA0MFhAOEg4NEg4NEg0MDwsLDwsNDAkL' +
  'BgQGBgUGAgICAAAAAAAAAAAAAAAAAAAAAwEBDQgHEQoHGhALHRIJIRQKJBYLJhYIKRUKKhYPKxcPKxcOKxcNKxcNLBgOMBsQMRwQ' +
  'MBsPMx8UNyQXPCYYRiweUzcoWz0uaUg4c1JDeFdKXEE3Lx0WDQQBAQAAAAAABwcHIB0dNCwsLyUkLCQgQDgyZVpTm46EzL6y4tTF' +
  '59vP5dzUxcTBh42NX29wU21uUGtuVW1yVmpxWmp0Wmp0VWhwUWZtTmdrT2VsT2BtT2BsTV9qS15nSVxlkIF2Tz85HAsKHQcDNBcM' +
  'Uy4ec0YyhFA5hlI5hFE5hFE5iFQ6klxBmGBDmF4/m19AnmBCnF9Bm2BBmWJBl2JBmmZFmmVFmGNEkVw+k1s/nGBGn2NInmBGml1C' +
  'mFpAkVc9iVE2h1E0hVI0f040f083fU01dkYvdUUuc0QucEErb0AqbT4oaTwmaj4qbUAsb0IucEQubEErZTolXDYiWTUjVjQjTzEg' +
  'RSwdPicaOiUXMyAVKRkOHA4HGQ0IEgkFCwIADgUBDQUACQAABwAABQAABgIABgEAAwAAAgAAAwEABAAAAwAABgIBBgIABwQCCgUE' +
  'CAQEBwMCBwMCBgECBgEDBAABAgAAAQAAAAAAAAAAAAAAAAAAAQAABQIACQQBEgwIGRALHxUNIRULJBYMJxYLJxUIKBQJKxYOKxcP' +
  'LBgOLBgOLBgOLhkPMBsQMRwQMBsPMyAUNyQWPykbTDIjVjoqXkAxZkY3bk9Aa00/TDInKhkREQgEAQEAAAAABAQEHRkaMyoqMSYk' +
  'KyQePzcwXFRMin90vK6i286+4tXH5dvQ3dnStLayeIKBW25wVWxwVmtxV2tzWmx3WWp2VmhzVWZwU2NuUWJtTmBqTF9pTF5oS15m' +
  'Sl5lnYyDXU1FIg8NGwUBLhEISiYWaz8pgUw1hlE6hFA4hVE5h1I4kFo9mF9CmV4/mV0+nWBBnGBBnWREnWVEmGNCl2JBmGREmmVG' +
  'lmBCl19CnWRIoGZJoGRJn2RInmNGl1xAjFU4hVAyg08wf00yfEszekoxfU01fEw0dkgwc0QucUIrb0AqbD0obD8raz4rbkAqcEQs' +
  'cEQuaj4pXzkkWzUiWDQjUTEeSy8cSCwcQykaPCUXMRwQKBcMJRUMGwwFFwkCGQwEFgkBDwQADQMACwMACwUABgEABAAAAwAAAgAA' +
  'AwAAAwAABAAABQAABQAABgAAAwAAAwAAAwAAAwAABAAABAAABAAAAgAABAAAAgAABAEACAQBDAkFFAwIFgwHHBIMIBUNIhcNJhgN' +
  'JhYKJxUIKRYJKhYKKhYNLBgOLxoPLxoQMBsRMRwRMx4SMx4SMh0RNCAUOycaQCkcSzIjUzcnXT8yZkg5aUw+VzwwPiUbKBgQEAgF' +
  'AAAAAAAABAQEHBgZMysqMygnLCUgPTYwWVFKgHVrs6WZ1se54NLE4dXI5NvR1dHIpKijbnp8Wm1wWW50WW93VWx2Vmp2V2p3WWh1' +
  'WWNyVWNwUWVsTWJoS19nSl5mS2BnqZiOblxVKxoVGgYBJw4EPiAQXzgleko0hFA6hE85hVA5h1E3jlc7ll1AmF4/mV0+ml4/m2JB' +
  'n2ZFn2dGnmZFmGBAmGJBnWdInWdImmNEnWNGn2VJnGBEnmNGoGVJnGJFklo9iFM1gk4xglA1f001fEsyfk41fU01ekszdEUucUIq' +
  'bT4obD0obj8rb0AscUIsckQub0ErbEApZz4pYDonWTUiUzEeTS4ZSysZSCsbQycYPCMWNh8SLhkNJRIIJBIIIhEGHAoAFwYAFgYA' +
  'FgcBEgcCCwMACAEACAMBBgEABwIACQMACAMACgQBCAMACAEABgAABAAABQAABwAACQAACQEACQEACAAACQEACwQBEgsHFg4JGhIM' +
  'IBUOIBQLIxYNJhgOJhcMJxYLJxUJKRYIKRcHKRYKKhYMLBgOMBsQMBsRMh0SMx4SNSAVNSAVNB8UNyIXPScbQCgbSTAhUzgoXUAy' +
  'ZUk6XkM2SCwgNh8WJxcQEQkFAgEAAAAABQUFHBkZMyopMigmKyQeOjMuU01GeG9mp5uP0MCz3s++3c+/5NbI4NfMy8jAkZqZZnR3' +
  'XHF0V3B1VXF4Umx2VGx5WWp5W2d3WGd0VWlxUWZsTWNqTGJnS2NnsZ6UfWpiNyUfHAcDIgsCNxwNVzMgc0Yzfk45gU84gk42hU81' +
  'jVU5ll1AmmBBm2JCmF4/mmBAnGNCnGNCnmVEnGRDmmNCnGZFnmdGmmNDm2JFnWVInGJFnWNGnGJFm2BEmF9CkVs+h1M2g1A0g1E3' +
  'f001fUwzfEwzfEw0eEkxckMrcEEpckIsckMxckEwbz4qbz8pcUErbkEraD4oZj4pXzonWTUhVDIcUC4aTCsaRScXQiUXPSEUNRsN' +
  'MRkLLxcLJxEFIQ0AIAsAHQoAHw0FGw4GFwoFEQcDDgUDDQUBCwMADAMAEQgEEQgFDgUCEAcEEAcEDAIADQMADwUBDgQBFAkGFAkF' +
  'FAgEFQkEGw8JHhIMHREKIRYOJhcOJRYNJxcOKhkOKhkOKxkMJxYIKRUJKhcJKhYKKxcNMBsQMh0SLxoPMh0RNB8UMh0RNSESOSQY' +
  'OSUXPCYZPCUXSDAgVTwsXEEzXEI1TjUnOyMXNB4WKBcUFAoHBAIAAAAABQUEHBkYLyclMScjKiIcNjAqTUZBbGRcl4uBxrir2sq7' +
  '28q64NHB5dbH3tfNu7+6go2MY3V1W3R3WHV5VHJ6VXB8Wm59XGt8Wmp4WG10VmtyU2pxTmZsSmNnuqedi3dvRjQuHQoGHQkALhcI' +
  'TCsabUQxfE45fk42f00zhlI2jlc6kVo7ll09mmJAmF8+mGA9mWI/m2JBn2REnmNDm2BBmGBAmWJBnWdGnGdGmmVEnmZGoGdInWNE' +
  'm2JCmWJBl2BCkl0/iVU5hFI4gU82gU82fEoyeUoxeEkwcUIqbz8oc0IsdUQzdkUzcUAscUAqbj4mbD8naD0maEAqZT4qYDsmXDgj' +
  'WTYhVTIeTSoZRiUWQSMUPSASOR0QMxoLLBYHJhADJA8CIAwBIg8FJBQJIBEIGQsEFgcCFAcBFQgCFQcDFQkDFgkEFwkFGQwHGw4J' +
  'GQwIGg0IHA8KGgwGHA4IHRAJHg8JIRILJBYNIxQLIxULJxcPKBYNKxkOLhwRKxkOKBYLKxkNKRcLKhgNLBoOLhoPLhkPLhkNMBsP' +
  'Mh0RMx4UMx8SNCARNiIUOCQWOSMWPCYZPCUXRCweUjoqVj0vTjcoPicbNB8UMBwWJRUREAgFAgAAAAAABQUEGxcWKyMhMCYjKiMd' +
  'NjEqS0VBZl1Xin92uqug1cW42ci64NDA59bH4NbK1dXMrrWxfYuIZHl5WnR1V3R5WXN9WG55WWx6Wm98V292Vm11VGx0UGlwTGZr' +
  'xbKom4Z+V0Q+IxAMGwgAJxIERSYXZ0AveU86ek02fEsyhlI2j1o8klw8klw8mGJAl2I/l2A9mWI+nWNBoGREoWVFoGVFmmBBmWBB' +
  'nWdGnWhImmRDnGVEnWVEml9AmmBBll4+lmBAmGNCkl5Bilg9g1E3f00zgE41fEoyfEwzdkgvcEAobz8ockAvdkQzd0YzdkUwbT0m' +
  'aToiZzskZT0nZD0nYjsmXzklXTgkWTUhUS4cTCkaRiUXPyERPB4QORwOMhkLKhQGKBEFJA8DJhIGKhkNJhYLHw4FHAoCGgoDGw0F' +
  'Gw0GGwsDGwsEHQ8HHxAJIRIKHxIKIRILIhYOIBIMIhULIREIIxEKJxcOJxcMKRgOKhsRKxgOLhoPLBoPLhsQKhgNKBYLKRcNKBcN' +
  'KxoQLBwRLBoPKhYLLBgMLhkNMRwQMh4RNSESNyMVOCQWNiIUOiQWPCQXPSUYRCweTTYnSzQmPigbNSEVLxwRLBsSJBQQEAcFAgAA' +
  'AAAABQYFGhcWKSMgMSgkLiUfNzAqSEE+X1dRgHVurqGYz7+01sW53My+59bH4dPE3dnN1dXOrrauhJCOaXp6XXN3XHF4XHN8W3B5' +
  'WW55WHB6VG12VG12U2x1UGpx';
let _ryanFace: Uint8Array | null = null;
function ryanFaceSample(u: number, v: number): [number, number, number] {
  if (!_ryanFace) { const bin = atob(RYAN_FACE_B64); _ryanFace = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) _ryanFace[i] = bin.charCodeAt(i); }
  const W = 156, H = 201;
  const fx = Math.max(0, Math.min(W - 1.001, u * (W - 1))), fy = Math.max(0, Math.min(H - 1.001, v * (H - 1)));
  const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
  const px = (xx: number, yy: number, c: number) => { let acc = 0, wsum = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const w = (3 - Math.abs(dx)) * (3 - Math.abs(dy)); acc += _ryanFace![(Math.max(0, Math.min(H - 1, yy + dy)) * W + Math.max(0, Math.min(W - 1, xx + dx))) * 3 + c] / 255 * w; wsum += w; } return acc / wsum; };
  const out: number[] = [];
  for (let c = 0; c < 3; c++) {
    const top = px(x0, y0, c) * (1 - tx) + px(x0 + 1, y0, c) * tx;
    const bot = px(x0, y0 + 1, c) * (1 - tx) + px(x0 + 1, y0 + 1, c) * tx;
    out.push(Math.pow(top * (1 - ty) + bot * ty, 1.85));
  }
  return out as [number, number, number];
}
function heroHeadParts(skin: number, hair: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const CY = 1.680, SX = 0.071, SY = 0.109, SZ = 0.089;
  const skull = new THREE.SphereGeometry(1, 224, 168);
  const sp = skull.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    let x = sp.getX(i), y = sp.getY(i), z = sp.getZ(i);
    if (y < 0) { const t = -y; x *= 1 - 0.23 * Math.pow(t, 1.5); z *= 1 - 0.05 * t; if (t > 0.5 && z > 0) z += 0.07 * (t - 0.5); }
    if (z > 0) { z *= 1 - 0.06 * z * z; x *= 1 - 0.04 * z * z; } // flatter, narrower face plane
    if (z < 0) z *= 1.06;                          // occiput
    if (y > 0.3 && z > 0) z -= (y - 0.3) * 0.055;  // forehead slope back to hairline
    if (Math.abs(x) > 0.55 && y > -0.15 && y < 0.35) x *= 1.02; // parietal width
    let px = x * SX, py = CY + y * SY, pz = z * SZ - 0.002;
    const a = Math.abs(px), G = _g2; let d = 0;
    d -= 0.007 * G(a, py, 0.0295, 1.688, 0.017, 0.010);            // deep eye sockets
    d += 0.006 * G(a, py, 0.028, 1.706, 0.028, 0.007);             // heavy brow ridge
    d -= 0.0032 * G(a, py, 0.0045, 1.703, 0.0042, 0.009);            // glabella furrow (frown)
    d += 0.0022 * G(a, py, 0.0285, 1.673, 0.014, 0.0042);             // lower lid / tear trough
    const nt = Math.max(0, Math.min(1, (1.702 - py) / 0.058));       // nose root->tip
    if (py > 1.636 && py < 1.706) d += (0.0025 + 0.0125 * Math.pow(nt, 1.5)) * Math.exp(-0.5 * (a / (0.0052 + 0.0026 * nt)) ** 2);
    d += 0.0075 * G(a, py, 0, 1.6435, 0.0095, 0.0075);               // nose tip
    d += 0.007 * G(a, py, 0.0115, 1.640, 0.0056, 0.0048);           // nostril wings
    d -= 0.006 * G(a, py, 0.0075, 1.636, 0.0032, 0.0026);           // nostrils
    d -= 0.002 * G(a, py, 0, 1.634, 0.0045, 0.0045);                 // philtrum
    d += 0.003 * G(a, py, 0.045, 1.665, 0.016, 0.014);             // cheekbones
    d -= 0.0025 * G(a, py, 0.043, 1.635, 0.017, 0.012);              // cheek hollow
    d += 0.005 * G(a, py, 0, 1.6285, 0.018, 0.0042);                // upper lip
    d += 0.0055 * G(a, py, 0, 1.6155, 0.0165, 0.005);                // lower lip (full)
    d -= 0.0045 * G(a, py, 0, 1.6218, 0.020, 0.0017);                // mouth line
    d -= 0.006 * G(a, py, 0.023, 1.6155, 0.0045, 0.0035);             // downturned corners
    d += 0.008 * G(a, py, 0, 1.588, 0.027, 0.014);                 // chin (wide, flat)
    d -= 0.0032 * G(a, py, 0, 1.603, 0.016, 0.004);                  // chin groove
    d += 0.007 * G(a, py, 0.052, 1.600, 0.015, 0.017);              // jaw angle
    d -= 0.003 * G(a, py, 0.059, 1.728, 0.014, 0.02);                // temples
    d += 0.003 * G(a, py, 0, 1.738, 0.04, 0.018);                    // forehead
    if (py < 1.655 && py > 1.56) px *= 1 - 0.018 * ((1.655 - py) / 0.095); // jaw taper below cheekbones
    { const ss = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
      px *= 1 - 0.04 * ss(1.655, 1.685, py) * (1 - ss(1.70, 1.73, py));       // narrower eye-line, smooth
      px *= 1 + 0.06 * (1 - ss(1.60, 1.635, py)) * ss(1.545, 1.575, py); }   // squarer jaw/chin, smooth
    const front = Math.max(0, Math.min(1, (z - 0.12) / 0.5));
    d *= front * front * (3 - 2 * front);
    const nl = Math.hypot(px, py - CY, pz) || 1;
    px += (px / nl) * d; py += ((py - CY) / nl) * d; pz += (pz / nl) * d;
    sp.setXYZ(i, px, py, pz);
  }
  skull.computeVertexNormals();
  const paintSkin = (g: THREE.BufferGeometry) => {
    const p = g.attributes.position as THREE.BufferAttribute, c = g.attributes.color as THREE.BufferAttribute;
    const base = new THREE.Color(skin), lip = new THREE.Color(0x5f2f28), dark = new THREE.Color(0x140d09), tmp = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.abs(x), G = _g2;
      tmp.copy(base);
      const v = 0.965 + 0.06 * _hash(Math.round(x * 420), Math.round(y * 420), Math.round(z * 420)); // pore-level variation
      tmp.multiplyScalar(v);
      tmp.lerp(new THREE.Color(0x9c6c46), 0.3 * G(a, y, 0, 1.742, 0.045, 0.02) * Math.max(0, z));   // forehead sheen zone
      tmp.lerp(new THREE.Color(0x9c6c46), 0.26 * G(a, y, 0.041, 1.665, 0.016, 0.013));                    // cheekbone light
      tmp.multiplyScalar(1 - 0.34 * G(a, y, 0.0285, 1.695, 0.017, 0.009));                               // socket shadow
      tmp.multiplyScalar(1 - 0.22 * G(a, y, 0.0285, 1.670, 0.014, 0.005));                               // under-eye
      tmp.multiplyScalar(1 - 0.3 * G(a, y, 0.0045, 1.702, 0.0035, 0.009));                              // frown lines
      tmp.multiplyScalar(1 - 0.18 * G(a, y, 0.021, 1.636, 0.005, 0.012));                               // nasolabial
      tmp.multiplyScalar(1 - 0.25 * G(a, y, 0.0072, 1.6355, 0.0032, 0.0028));                           // nostril dark
      tmp.multiplyScalar(1 - 0.34 * G(a, y, 0.0135, 1.662, 0.0042, 0.026));                              // nose side shadow
      tmp.lerp(new THREE.Color(0x9c6c46), 0.35 * G(a, y, 0, 1.668, 0.004, 0.028));                      // bridge highlight
      tmp.lerp(new THREE.Color(0x9c6c46), 0.3 * G(a, y, 0, 1.644, 0.007, 0.006));                       // tip highlight
      tmp.multiplyScalar(1 - 0.22 * G(a, y, 0, 1.633, 0.011, 0.0035));                                  // under-nose shadow
      tmp.multiplyScalar(1 - 0.16 * G(a, y, 0, 1.604, 0.014, 0.003));                                   // chin crease
      const lipK = Math.max(G(a, y, 0, 1.6285, 0.016, 0.0048), G(a, y, 0, 1.6155, 0.0145, 0.0058));
      if (z > 0.05) tmp.lerp(lip, Math.min(1, lipK * 1.3) * 0.92);
      tmp.multiplyScalar(1 - 0.45 * G(a, y, 0, 1.6218, 0.019, 0.0016)); tmp.multiplyScalar(1 - 0.45 * G(a, y, 0.0225, 1.6165, 0.0035, 0.003));
      tmp.lerp(new THREE.Color(0x9c6c46), 0.25 * G(a, y, 0, 1.614, 0.011, 0.0035)); // lower-lip light                                 // mouth line dark
      // stubble: jaw/chin/neckline + moustache + soul patch, speckled density, edge strongest
      const jawK = Math.max(0, Math.min(1, (1.636 - y) / 0.03)) * (z > -0.045 ? 1 : 0.35);
      const mousK = G(a, y, 0.0105, 1.6368, 0.015, 0.0052);
      const dens = Math.max(jawK * (0.46 + 0.30 * Math.max(0, (1.615 - y) / 0.05)) * (0.62 + 0.38 * Math.min(1, a / 0.055)), mousK * 1.05);
      if (dens > 0.02 && z > -0.05) {
        const spk = 0.45 + 0.55 * _hash(Math.round(x * 900), Math.round(y * 900), 7);
        tmp.lerp(dark, Math.min(0.88, dens * spk * 1.45));
      }
      // scar: short pale-dark slash above character-right brow (-x)
      const scarD = Math.abs((y - 1.717) - 0.55 * (x + 0.045));
      if (x < -0.040 && x > -0.052 && scarD < 0.0012 && z > 0.06) tmp.lerp(new THREE.Color(0x5a3423), 0.75);
      // reference-face projection: front of head takes photo albedo, blended out at silhouette
      if (z > 0.008 && y > 1.555 && y < 1.792 && Math.abs(x) < 0.074) {
        const u = 0.5 + x / 0.142, v = (1.7635 - y) / 0.205;
        const edge = Math.max(0, Math.min(1, (z - 0.008) / 0.045)) * Math.max(0, Math.min(1, (0.074 - Math.abs(x)) / 0.015));
        const [fr, fg, fb] = ryanFaceSample(u, v);
        const cheekFade = 1 - 0.35 * Math.max(0, Math.min(1, (Math.abs(x) - 0.040) / 0.030));
        const browFade = 1 - 0.55 * Math.max(0, Math.min(1, (y - 1.718) / 0.038)); // smooth forehead fade, no band
        const k = Math.min(0.64, edge * 0.82) * cheekFade * browFade;
        tmp.r = tmp.r * (1 - k) + fr * 1.08 * k; tmp.g = tmp.g * (1 - k) + fg * 1.08 * k; tmp.b = tmp.b * (1 - k) + fb * 1.08 * k;
      }
      c.setXYZ(i, tmp.r, tmp.g, tmp.b);
    }
  };
  // split upper skull (head bone) / jaw (jaw bone) with a small overlap band at the mouth line
  const split = (keep: (y: number, z: number) => boolean) => {
    const idx = skull.index!, pos = skull.attributes.position, nor = skull.attributes.normal;
    const verts: number[] = [], norms: number[] = [];
    for (let t = 0; t < idx.count; t += 3) {
      const ids = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
      const cy = (pos.getY(ids[0]) + pos.getY(ids[1]) + pos.getY(ids[2])) / 3;
      const cz = (pos.getZ(ids[0]) + pos.getZ(ids[1]) + pos.getZ(ids[2])) / 3;
      if (!keep(cy, cz)) continue;
      for (const id of ids) { verts.push(pos.getX(id), pos.getY(id), pos.getZ(id)); norms.push(nor.getX(id), nor.getY(id), nor.getZ(id)); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(norms), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((verts.length / 3) * 2), 2));
    return g;
  };
  const upper = part(split((y, z) => y >= 1.626 || z < -0.02), B.head, skin); paintSkin(upper); out.push(upper);
  const jawG = part(split((y, z) => y < 1.626 && z >= -0.03), B.jaw, skin); paintSkin(jawG); out.push(jawG);
  // mouth interior + teeth (visible when jaw opens)
  out.push(part(new THREE.BoxGeometry(0.026, 0.014, 0.03).translate(0, 1.621, 0.054), B.head, 0x24080a));
  out.push(part(new THREE.BoxGeometry(0.02, 0.004, 0.005).translate(0, 1.621, 0.048), B.head, 0xcfc4ae));
  // ears (close to skull, reference ears sit flat)
  for (const sx of [1, -1]) {
    out.push(part(sph(1, sx * 0.0695, 1.674, -0.005, 0.006, 0.021, 0.013, 20), B.head, darker(skin, 0.85), 0.03));
    out.push(part(sph(1, sx * 0.0745, 1.675, -0.003, 0.0026, 0.011, 0.007, 14), B.head, darker(skin, 0.7)));
  }
  // eyes: warm sclera almond + limbal ring / iris / pupil / catchlight; heavy upper lid shell on lids bone
  for (const sx of [1, -1]) {
    const ex = sx * 0.028, ey = 1.692, ez = 0.072;
    out.push(part(sph(0.0095, ex, ey, ez + 0.004, 1.35, 0.62, 0.7, 24), B.head, 0xe8dcc8));
    const disc = (r: number, z: number, hex: number, dy = 0) => { const g = new THREE.CircleGeometry(r, 28); g.translate(ex, ey + dy, z); out.push(part(g, B.head, hex)); };
    disc(0.0062, ez + 0.0108, 0x140b06); disc(0.0028, ez + 0.0112, 0x050302);
    
    // upper lid: almond shell over top of eyeball; pre-rotated -0.62 about lids pivot so rest pose (0.62) = authored, blink (2.5) closes
    const lid = new THREE.SphereGeometry(0.0138, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.28);
    lid.scale(1.22, 0.34, 1); lid.rotateX(Math.PI * 0.17); lid.translate(ex, ey + 0.0062, ez + 0.001);
    lid.translate(0, -1.6815, -0.077); lid.rotateX(-0.62); lid.translate(0, 1.6815, 0.077);
    out.push(part(lid, B.lids, darker(skin, 0.92)));
    // lower lid rim
    const low = new THREE.TorusGeometry(0.0115, 0.0018, 8, 20, Math.PI); low.rotateZ(Math.PI); low.scale(1.15, 0.8, 1); low.translate(ex, ey - 0.001, ez + 0.0105);
    out.push(part(low, B.head, darker(skin, 0.88)));
    // brow: thick tapered curve, inner end low + pulled in (intense), on brows bone
    const pts = [new THREE.Vector3(sx * 0.005, 1.6985, 0.088), new THREE.Vector3(sx * 0.018, 1.7045, 0.090), new THREE.Vector3(sx * 0.032, 1.7065, 0.086), new THREE.Vector3(sx * 0.043, 1.7015, 0.075)];
    const brow = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0039, 10);
    brow.translate(0, -1.698, -0.089); brow.scale(1, 0.5, 0.7); brow.translate(0, 1.698, 0.089);
    out.push(part(brow, B.brows, 0x0d0a08, 0.12));
  }
  // hair: slicked shell following skull, hairline lower at temples/sides, strand stripes, top bun + tie, loose wet strands
  const hairGeo = new THREE.SphereGeometry(1, 128, 88);
  const hp = hairGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < hp.count; i++) {
    let x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i);
    if (y < 0) { const t = -y; x *= 1 - 0.30 * Math.pow(t, 1.35); }
    if (z > 0.55) z *= 0.95; if (z < 0) z *= 1.06;
    let px = x * (SX + 0.0026), py = CY + 0.002 + y * (SY + 0.007), pz = z * (SZ + 0.003) - 0.004;
    if (py > 1.784) py = 1.784 + (py - 1.784) * 0.55; // flatter crown, no helmet dome
    if (py > 1.76) { pz -= (py - 1.76) * 0.22; } // shell stays above skull crown // swept back/up toward bun
    const line = pz > 0.02 ? 1.746 - 0.011 * Math.pow(Math.abs(px) / 0.076, 2.6) - 0.007 * Math.exp(-((px / 0.016) ** 2)) : pz < -0.05 ? 1.640 : 1.706 - 0.014 * Math.abs(px) / 0.070;
    const pull = Math.max(0, Math.min(1, (line - py) / 0.012)) * 0.14; // below hairline: sink shell inside skull (smooth edge, no fringe steps)
    if (pull > 0) { px *= 1 - pull; pz = -0.004 + (pz + 0.004) * (1 - pull); py = CY + (py - CY) * (1 - pull * 0.6); }
    hp.setXYZ(i, px, py, pz);
  }
  hairGeo.computeVertexNormals();
  const hIdx = hairGeo.index!, hPos = hairGeo.attributes.position, hNor = hairGeo.attributes.normal;
  const hv: number[] = [], hn: number[] = [];
  for (let t = 0; t < hIdx.count; t += 3) {
    const ids = [hIdx.getX(t), hIdx.getX(t + 1), hIdx.getX(t + 2)];
    const cx = (hPos.getX(ids[0]) + hPos.getX(ids[1]) + hPos.getX(ids[2])) / 3;
    const cy = (hPos.getY(ids[0]) + hPos.getY(ids[1]) + hPos.getY(ids[2])) / 3;
    const cz = (hPos.getZ(ids[0]) + hPos.getZ(ids[1]) + hPos.getZ(ids[2])) / 3;
    // hairline: front 1.748 centre dipping at temples, sides 1.698 above ears, nape 1.628
    const frontK = Math.max(0, Math.min(1, cz / 0.07));
    const line = cz > 0.02 ? 1.746 - 0.011 * Math.pow(Math.abs(cx) / 0.076, 2.6) - 0.007 * Math.exp(-((cx / 0.016) ** 2)) : cz < -0.05 ? 1.640 : 1.706 - 0.014 * Math.abs(cx) / 0.070;
    if (cy < line - 0.02) continue;
    for (const id of ids) { hv.push(hPos.getX(id), hPos.getY(id), hPos.getZ(id)); hn.push(hNor.getX(id), hNor.getY(id), hNor.getZ(id)); }
  }
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.BufferAttribute(new Float32Array(hv), 3));
  shell.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(hn), 3));
  shell.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((hv.length / 3) * 2), 2));
  const shellP = part(shell, B.head, hair);
  { // slicked strand stripes running front-to-back + wet sheen variation
    const p = shellP.attributes.position as THREE.BufferAttribute, c = shellP.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const s = 0.90 + 0.20 * Math.pow(0.5 + 0.5 * Math.sin(Math.atan2(x, 0.10 - z) * 34 + y * 18), 2);
      const sheen = 1 + 0.5 * _g2(Math.abs(x), y, 0.035, 1.775, 0.03, 0.025);
      c.setXYZ(i, c.getX(i) * s * sheen, c.getY(i) * s * sheen, c.getZ(i) * s * sheen * 1.25);
    }
  }
  out.push(shellP);
  // bun: wrapped knot (squashed sphere + wrap torus + stripe paint) high on crown, slightly back
  const bun = part(sph(0.045, 0, 1.815, -0.035, 1.0, 0.82, 0.95, 28), B.head, hair);
  { const p = bun.attributes.position as THREE.BufferAttribute, c = bun.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const s = 0.7 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(Math.atan2(p.getZ(i) + 0.048, p.getX(i)) * 9 + p.getY(i) * 60), 2); c.setXYZ(i, c.getX(i) * s, c.getY(i) * s, c.getZ(i) * s * 1.2); } }
  out.push(bun);
  out.push(part(new THREE.TorusGeometry(0.046, 0.008, 10, 24).rotateX(Math.PI / 2.25).translate(0, 1.805, -0.035), B.head, 0x0a0a0c));
  // loose wet strands: curved tapered-look tubes framing face to jaw, plus sideburn taper into stubble
  for (const sx of [1, -1]) {
    const strands: [number, number, number][][] = [
      [[0.071, 1.720, 0.038], [0.076, 1.672, 0.042], [0.074, 1.632, 0.035], [0.069, 1.640, 0.028]],
      [[0.074, 1.708, 0.004], [0.079, 1.660, 0.006], [0.075, 1.645, 0.0]],
      [[0.072, 1.698, -0.032], [0.077, 1.656, -0.034], [0.072, 1.648, -0.030]],
    ];
    for (const s of strands) {
      const curve = new THREE.CatmullRomCurve3(s.map(([x, y, z]) => new THREE.Vector3(sx * x, y, z)));
      out.push(part(new THREE.TubeGeometry(curve, 20, 0.0024, 6), B.head, hair));
    }
    const burn = new THREE.CapsuleGeometry(0.0032, 0.032, 3, 8); burn.scale(0.45, 1, 1.1); burn.translate(sx * 0.0725, 1.665, 0.022);
    out.push(part(burn, B.head, hair, 0.1));
  }
  return out;
}

function humanGeo(o: HumanOpts, lod = 0) {
  const key = JSON.stringify(o) + '|' + lod; const hit = geoCache.get(key); if (hit) return hit;
  LQ = lod; heroBuild = !!o.hero;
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
    if (o.hero) P.push(...heroHeadParts(skin, hair));
    else for (const g of [...roleParts('Head', skin), ...roleParts('Jaw', skin), ...roleParts('Lid', skin), ...roleParts('Eye', 0xe9e2d2), ...roleParts('Iris', 0x38220f), ...roleParts('Brow', hair), ...roleParts('Lip', lipHex), ...roleParts('Mouth', 0x24080a), ...roleParts('Teeth', 0xece7d8)]) P.push(g);
  } else if (o.hero && lod < 2) {
    P.push(...heroHeadParts(skin, hair));
  } else if (BL) {
    for (const g of [...blendPart('head', 'Head', skin), ...blendPart('head', 'Eye', 0xf1efe9), ...blendPart('head', 'Iris', 0x1c120c), ...blendPart('head', 'Brow', hair), ...blendPart('head', 'Lip', new THREE.Color(skin).lerp(new THREE.Color(0x8a3636), 0.55).getHex())]) P.push(g);
  } else {
  P.push(part(sph(0.105, 0, 1.67, 0.005, 0.92, 1.08, 1.0, 14), B.head, skin, 0.02));
  P.push(part(sph(0.03, 0, 1.655, 0.095, 1, 0.9, 0.8, 6), B.head, skin)); // nose
  for (const sx of [-1, 1]) { P.push(part(sph(0.014, sx * 0.04, 1.69, 0.095, 1, 0.9, 0.6, 6), B.head, 0x0c0c10)); P.push(part(new THREE.BoxGeometry(0.04, 0.008, 0.01).translate(sx * 0.04, 1.715, 0.098), B.head, hair)); }
  P.push(part(new THREE.BoxGeometry(0.05, 0.007, 0.01).translate(0, 1.62, 0.097), B.head, 0x7a3a3a));
  }
  const hs = o.hairStyle ?? 'short';
  const blHair = BL && !o.hero && (hs === 'short' || hs === 'long' || hs === 'bun');
  if (blHair) { for (const g of blendPart('head', 'Hair' + hs[0].toUpperCase() + hs.slice(1), hair)) P.push(g); }
  else if (o.hero) { /* hair in heroHeadParts */ }
  else if (hs === 'short') P.push(part(new THREE.SphereGeometry(0.112, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58).scale(0.96, 1.08, 1.04).translate(0, 1.675, -0.005), B.head, hair, 0.1));
  else if (hs === 'long') { P.push(part(new THREE.SphereGeometry(0.114, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6).scale(0.97, 1.1, 1.06).translate(0, 1.675, -0.008), B.head, hair, 0.1)); P.push(part(cap(0.075, 0.17, 0, 1.55, -0.07, 1.1, 0.7), B.head, hair, 0.1)); }
  else if (hs === 'bun') { P.push(part(new THREE.SphereGeometry(0.111, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(0.96, 1.05, 1.02).translate(0, 1.675, 0), B.head, hair, 0.1)); P.push(part(sph(0.05, 0, 1.78, -0.07, 1, 1, 1, 8), B.head, hair)); }
  else if (hs === 'cap') { P.push(part(new THREE.SphereGeometry(0.115, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(0.98, 1, 1.05).translate(0, 1.7, 0), B.head, o.accent ?? 0x1d3a6e)); P.push(part(new THREE.BoxGeometry(0.15, 0.012, 0.09).translate(0, 1.708, 0.12), B.head, o.accent ?? 0x1d3a6e)); if (top === 'uniform') P.push(part(new THREE.BoxGeometry(0.035, 0.035, 0.01).translate(0, 1.745, 0.11), B.head, 0xe6c34a)); }
  else if (hs === 'mohawk') P.push(part(new THREE.BoxGeometry(0.03, 0.07, 0.17).translate(0, 1.79, -0.01), B.head, hair));
  else if (hs === 'hardhat') { P.push(part(new THREE.SphereGeometry(0.122, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 1, 1.06).translate(0, 1.688, 0), B.head, o.accent ?? 0xf2c21b)); P.push(part(new THREE.BoxGeometry(0.2, 0.012, 0.09).translate(0, 1.69, 0.1), B.head, o.accent ?? 0xf2c21b)); P.push(part(new THREE.BoxGeometry(0.025, 0.02, 0.24).translate(0, 1.805, 0), B.head, o.accent ?? 0xf2c21b)); }
  else if (hs === 'helmet') { P.push(part(new THREE.SphereGeometry(0.125, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.66).scale(1, 1.05, 1.08).translate(0, 1.68, 0), B.head, 0x1a1c22)); P.push(part(new THREE.BoxGeometry(0.17, 0.035, 0.03).translate(0, 1.685, 0.115), B.head, 0x35f0ff)); }

  if (o.hero) {
    const gold = 0xa8822f;
    // trapezius slope neck->shoulders (skin, mostly under collar) + sloped shirt shoulder caps blending torso into sleeves
    P.push(part(sph(1, 0, 1.498, -0.014, 0.118, 0.038, 0.064, 20), B.chest, darker(skin, 0.92), 0.04)); // trapezius slope into collar
    P.push(part(new THREE.CylinderGeometry(0.036, 0.05, 0.12, 24).scale(0.95, 1, 1.1).translate(0, 1.522, -0.002), B.neck, darker(skin, 0.92))); // neck blend jaw->collar, no bare cylinder gap
    for (const sx of [1, -1]) {
      const capG = sph(1, 0, 0, 0, 0.068, 0.032, 0.052, 20); capG.rotateZ(sx * -0.55); capG.translate(sx * 0.192, 1.442, 0);
      P.push(part(capG, B.chest, darker(shirt, 0.92), 0.07));
      // rolled cuff: double fold ring just above elbow
      const roll = new THREE.TorusGeometry(0.046, 0.0085, 10, 22); roll.rotateX(Math.PI / 2); roll.scale(1, 1, 0.92); roll.translate(sx * 0.231, 1.168, 0);
      P.push(part(roll, sx > 0 ? B.shL : B.shR, darker(shirt, 0.9), 0.08));
      const roll2 = new THREE.TorusGeometry(0.044, 0.0075, 10, 22); roll2.rotateX(Math.PI / 2); roll2.scale(1, 1, 0.92); roll2.translate(sx * 0.232, 1.148, 0);
      P.push(part(roll2, sx > 0 ? B.shL : B.shR, darker(shirt, 0.88), 0.08));
    }
    // open collar: collar band behind neck + two soft angled wings + skin chest V (chest-hair speckle) + flush placket + pearl buttons
    const band = new THREE.TorusGeometry(0.048, 0.009, 10, 24, Math.PI * 1.25); band.rotateX(Math.PI / 2.15); band.rotateY(Math.PI * 0.87); band.translate(0, 1.536, -0.004);
    P.push(part(band, B.chest, darker(shirt, 0.92), 0.03));
    for (const sx of [1, -1]) {
      const collar = new THREE.BoxGeometry(0.05, 0.02, 0.006); collar.rotateZ(sx * 0.52); collar.rotateY(sx * -0.3); collar.translate(sx * 0.044, 1.518, 0.094);
      P.push(part(collar, B.chest, darker(shirt, 0.94), 0.06));
    }
    const chestV = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-0.024, 1.518), new THREE.Vector2(0.024, 1.518), new THREE.Vector2(0, 1.405)]));
    chestV.translate(0, 0, 0.118); P.push(part(chestV, B.chest, darker(skin, 0.78)));
    for (let i = 0; i < 18; i++) { const yy = 1.44 + (i % 6) * 0.012, xx = Math.sin(i * 12.9) * 0.009 * (yy - 1.4) * 5; P.push(part(sph(0.0012, xx, yy, 0.12, 1, 1.6, 0.5, 6), B.chest, 0x241812)); }
    /* placket painted on torso vertices in detail pass */
    for (let i = 0; i < 5; i++) { P.push(part(sph(0.0052, 0, 1.335 - i * 0.082, 0.127, 1, 1, 0.5, 10), i < 2 ? B.chest : B.spine, 0xdfd5bc)); }
    // gold wristwatch on left wrist: link band, case, dark dial, rim, hands, crown
    P.push(part(new THREE.TorusGeometry(0.042, 0.010, 10, 24).rotateX(Math.PI / 2).translate(0.238, 0.962, 0.02), B.elL, darker(gold, 0.78)));
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const link = new THREE.BoxGeometry(0.016, 0.012, 0.02); link.rotateY(-a); link.translate(0.238 + Math.sin(a) * 0.043, 0.958, 0.02 + Math.cos(a) * 0.043); P.push(part(link, B.elL, i % 2 ? darker(gold, 0.85) : gold)); }
    const caseG = new THREE.CylinderGeometry(0.024, 0.024, 0.011, 28); caseG.rotateZ(Math.PI / 2); caseG.translate(0.272, 0.962, 0.02); P.push(part(caseG, B.elL, gold));
    const dial = new THREE.CylinderGeometry(0.019, 0.019, 0.013, 28); dial.rotateZ(Math.PI / 2); dial.translate(0.273, 0.962, 0.02); P.push(part(dial, B.elL, 0x11161d));
    P.push(part(new THREE.TorusGeometry(0.020, 0.003, 10, 28).rotateY(Math.PI / 2).translate(0.278, 0.962, 0.02), B.elL, 0xd8b45a));
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; P.push(part(sph(0.0013, 0.280, 0.962 + Math.cos(a) * 0.014, 0.02 + Math.sin(a) * 0.014, 0.6, 1, 1, 6), B.elL, 0xd8b45a)); }
    const hand1 = new THREE.BoxGeometry(0.002, 0.012, 0.0025); hand1.translate(0.280, 0.966, 0.02); P.push(part(hand1, B.elL, 0xe8e2d2));
    const hand2 = new THREE.BoxGeometry(0.002, 0.0025, 0.010); hand2.translate(0.280, 0.962, 0.025); P.push(part(hand2, B.elL, 0xe8e2d2));
    P.push(part(sph(0.0038, 0.272, 0.962, 0.045, 1, 1, 1, 10), B.elL, gold)); // crown
  }
  if (o.glasses) P.push(part(new THREE.BoxGeometry(0.15, 0.03, 0.012).translate(0, 1.69, 0.103), B.head, 0x101216));
  // arms
  for (const sx of [1, -1]) {
    const shB = sx > 0 ? B.shL : B.shR, elB = sx > 0 ? B.elL : B.elR, hB = sx > 0 ? B.handL : B.handR;
    const slv = longSleeve ? shirt : skin;
    if (!o.hero) P.push(part(sph(0.058, sx * 0.205, 1.46, 0, 1, 1, 1, 8), B.chest, shirt)); // hero shoulders come from the lofted torso/sleeve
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
    if (BL) { const bn = sx > 0 ? 'anL' : 'anR'; for (const g of [...blendPart(bn, 'Shoe', shoes), ...blendPart(bn, 'Sole', 0x8f9296), ...blendPart(bn, 'Lace', 0xb9bcbe)]) P.push(g); }
    else {
    P.push(part(new THREE.BoxGeometry(0.1, 0.07, 0.24).translate(sx * 0.1, 0.045, 0.045), anB, shoes));
    P.push(part(new THREE.BoxGeometry(0.103, 0.02, 0.245).translate(sx * 0.1, 0.01, 0.045), anB, 0xd8d8d8));
    }
  }
  if (NB) {
    const trimC = top === 'uniform' ? 0x101216 : darker(shirt, 0.55);
    const gloves = top === 'armor' ? 0x15161a : skin;
    P.push(...roleParts('Neck', skin), ...roleParts('Torso', shirt)); if (!o.hero) P.push(...roleParts('Belt', top === 'uniform' ? 0x15171c : 0x2a2018));
    if (o.hero) P.push(...roleParts('ArmSkin', skin), ...roleParts('SleeveLong', shirt), ...roleParts('SleeveCuff', darker(shirt, 0.92))); // rolled shirt sleeves, bare muscular forearms
    else if (longSleeve && top !== 'vest') P.push(...roleParts('SleeveLong', shirt), ...roleParts('SleeveCuff', trimC), ...roleParts('ArmSeam', darker(shirt, 0.75)));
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
    if (!o.hero) P.push(...roleParts('HipSeam', darker(o.pants, 0.6)));
    if (o.bag) P.push(part(new THREE.BoxGeometry(0.3, 0.38, 0.14).translate(0, 1.25, -0.2), B.chest, 0x3a4a5a));
  }
  void acc;
  LQ = 0; heroBuild = false;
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
  player: { shirt: 0xe3dac6, pants: 0x1a2f4a, skin: 0x8a5a38, hair: 0x0a0a0c, top: 'tee', hairStyle: 'bun', build: 'broad', sleeves: 'short', shoes: 0x2a2a2a, hero: true },
  gangster: { shirt: 0x6b1f2a, pants: 0x14161c, skin: 0xa8744f, hair: 0x111111, top: 'jacket', hairStyle: 'bald', build: 'broad', sleeves: 'long', shoes: 0x15161a, glasses: true },
  smuggler: { shirt: 0x2e5a3a, pants: 0x3a3226, skin: 0xd9a273, hair: 0x2a1f18, top: 'hoodie', hairStyle: 'cap', build: 'avg', shoes: 0x2a2a2a },
  dockhand: { shirt: 0xe8661c, pants: 0x34495e, skin: 0xe8b88a, hair: 0x6b4a2a, top: 'worker', hairStyle: 'hardhat', accent: 0xf2c21b, build: 'broad', sleeves: 'long', shoes: 0x3a2a1a },
  swat: { shirt: 0x1d2330, pants: 0x151a24, skin: 0xd9a273, hair: 0x111111, top: 'armor', hairStyle: 'helmet', accent: 0x0c0f16, build: 'broad', shoes: 0x0e0f12 },
  npc: { shirt: 0xd9602b, pants: 0x20262e, skin: 0xe8b88a, hair: 0x15110e, top: 'hoodie', hairStyle: 'short' },
};

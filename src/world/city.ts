import * as THREE from 'three';
import { BLOCK, HALF, NBLOCKS, NLINES, ROAD_W, WORLD_LIMIT, lineCoord, snapLine } from '../config';
import { mulberry32, clamp } from '../util';
import story from '../data/story.json';
import { InstanceBatch } from './instancing';
import { LodProp, type LodPart } from './lodbatch';
import { AmbientLife } from './ambient';
import { phaseOf, sigClock } from '../game/signals';
import { blobGeometry, blobMaterial, BILLBOARD_TAGS, BRANDS, Shared, makeAsphalt, makePaintWear, makeBillboardTexture, makeGrass, makePavers, makeSand, makeShared, makeSignTexture, makeWaterNormal, patchFacade, patchWater, patchWet } from './materials';
import { box as pbox, boatGeo, cyl as pcyl, merge as pmerge, palmGeo, rockGeo, treeGeo, umbrellaGeo, paint } from './propgeo';
import type { Assets } from '../render/assets';

/** One logical prop made of several GLB primitives; LOD0/LOD1 per-instance distance LOD lives in LodProp. */
class MultiBatch {
  constructor(public lp: LodProp) {}
  addAt(x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0, color: THREE.Color | null = null) { this.lp.addAt(x, y, z, sx, sy, sz, ry, color); }
  get count() { return this.lp.count; }
  build(g: THREE.Object3D) { this.lp.build(g); }
}
/** [LOD0 up to, drawn up to] in metres at Medium (propDist 200); other presets scale with propDist. Small furniture disappears early, tall poles stay long. */
export const PROP_LOD: Record<string, [number, number]> = {
  lamp: [60, 230], signal: [50, 190], bench: [30, 85], bin: [28, 80], hydrant: [26, 75], bollard: [26, 75], cone: [24, 70], jersey: [40, 120], signpost: [40, 130],
  shopfront: [38, 140], awning: [38, 140], balcony: [32, 120], acunit: [30, 100], hvac: [45, 150], tank: [60, 200], umbrella: [50, 150], lounger: [32, 100], tree: [55, 240], palm: [55, 240],
};

/** street-furniture kinds that carry collision metadata */
export type PropKind = 'lamp' | 'signal' | 'sign' | 'hydrant' | 'bin' | 'bench' | 'tree' | 'barrier' | 'billboard' | 'bollard' | 'shopfront' | 'lounger';
/** Collider box. Buildings have no `kind`. Props (`thin`) are solid for people / NPCs / cars, STOP BULLETS (rayHitShot), keep the camera lens out of them
 *  (lens push-out + an analytic angular envelope in the camera) and have a vertical range [y0, h]. */
export interface AABB { minX: number; maxX: number; minZ: number; maxZ: number; h: number; /** lowest solid height (rooftop billboards stand on the roof) */ y0?: number; /** thin props (poles, trunks, furniture) */ thin?: boolean; kind?: PropKind; /** internal dedupe stamp */ ps?: number }
export type District = 'glass' | 'lowrail' | 'ironbell' | 'halberd' | 'skyhook' | 'pier' | 'mixed';

export const POIS = story.pois as Record<string, { name: string; x: number; z: number }>;

export interface CollideResult { x: number; z: number; nx: number; nz: number; hit: boolean }
const RES: CollideResult = { x: 0, z: 0, nx: 0, nz: 0, hit: false };

/** lamp / traffic-light poles stand this much further out than the pedestrian corner nodes (9 m) so walkers and poles never share a point */
export const POLE_OFF = 1.25;
const blockIdx = (v: number) => clamp(Math.floor((v + HALF) / BLOCK), 0, NBLOCKS - 1);
const blockCenter = (i: number) => -HALF + i * BLOCK + BLOCK / 2;
const Z_LIMIT_SOUTH = HALF + 70; // players can walk onto the beach

export function districtAt(x: number, z: number): District {
  if (x < -300 && z > 240) return 'halberd';
  if (x > 360 && z < -380) return 'skyhook';
  if (z > 400 && x > -300 && x < 200) return 'pier';
  if (x < -120 && z < 200) return 'lowrail';
  if (Math.abs(x) < 200 && Math.abs(z) < 200) return 'glass';
  if (x > 300 && z > -100 && z < 400) return 'ironbell';
  return 'mixed';
}
export const DISTRICT_NAMES: Record<District, string> = {
  glass: 'Glass Mile', lowrail: 'Lowrail', ironbell: 'Ironbell', halberd: 'Halberd Zone', skyhook: 'Skyhook Terminal', pier: 'Pier Nine', mixed: 'Nova Kestrel',
};

// Blocks that host landmarks (block centres)
const LANDMARKS: { type: string; x: number; z: number; poi: string }[] = [
  { type: 'tower', x: 280, z: -40, poi: 'tower' },
  { type: 'estate', x: 520, z: 360, poi: 'verrin' },
  { type: 'estate', x: 440, z: -360, poi: 'hollis' },
  { type: 'garage', x: -520, z: -520, poi: 'garage' },
  { type: 'loft', x: -360, z: -280, poi: 'loft' },
  { type: 'shop', x: -200, z: -360, poi: 'noodle' },
  { type: 'scrap', x: -600, z: 40, poi: 'cinder' },
  { type: 'precinct', x: -40, z: -40, poi: 'precinct' },
  { type: 'plaza', x: 120, z: 280, poi: 'metro' },
  { type: 'foundry', x: 440, z: 200, poi: 'foundry' },
  { type: 'depot', x: -520, z: 440, poi: 'depot' },
  { type: 'skyhook', x: 520, z: -520, poi: 'skyhook' },
  { type: 'park', x: -120, z: 520, poi: 'oasis' },
  { type: 'pierpark', x: 40, z: 600, poi: 'pier' },
];

function labelSprite(text: string, color = '#7ff') {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const g = c.getContext('2d')!;
  g.font = 'bold 54px "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = color; g.shadowBlur = 18; g.fillStyle = '#fff';
  g.fillText(text.toUpperCase(), 256, 50);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: 0.9 });
  const s = new THREE.Sprite(m); s.scale.set(40, 7.5, 1);
  return s;
}
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

export class City {
  group = new THREE.Group();
  colliders: AABB[][] = [];
  shared: Shared = makeShared();
  nightU = this.shared.night;
  detail: (InstanceBatch | LodProp)[] = []; // distance-culled detail layers
  private lampMat!: THREE.MeshBasicMaterial;
  private signMats: THREE.MeshBasicMaterial[] = [];
  private neonMats: { m: THREE.MeshBasicMaterial; base: THREE.Color }[] = [];
  private stamp = new Uint32Array(NBLOCKS * NBLOCKS);
  private stampN = 0;
  private facadeMat!: THREE.MeshStandardMaterial;
  private lightDiscs: THREE.InstancedMesh | null = null;
  private lightMeta: { axis: number; slot: number; phase: number }[] = [];
  private lightPhase = -1;
  blobB!: InstanceBatch;
  ambient: AmbientLife | null = null; private _lastT = 0;
  private coneMat!: THREE.ShaderMaterial;
  private boats: { m: THREE.Matrix4; base: THREE.Vector3; ph: number }[] = [];
  private boatMesh: THREE.InstancedMesh | null = null;
  private foam!: THREE.Mesh;
  private beaconMat!: THREE.MeshBasicMaterial;
  buildingCount = 0;
  dreadnought = new THREE.Group();
  ring = new THREE.Group();
  radarDishes: THREE.Object3D[] = [];
  propReport: string[] = [];
  /** Blender-authored prop primitives (null when the GLB is missing -> procedural fallback). */
  glbProps: Record<string, { geo: THREE.BufferGeometry; mat: THREE.Material }[] | null> = {};
  shopGlow: THREE.Material[] = [];
  triCount = 0;
  waterMat!: THREE.MeshStandardMaterial;

  constructor() {
    for (let i = 0; i < NBLOCKS * NBLOCKS; i++) this.colliders.push([]);
  }

  addCollider(a: AABB) {
    const i0 = blockIdx(a.minX), i1 = blockIdx(a.maxX - 0.01), j0 = blockIdx(a.minZ), j1 = blockIdx(a.maxZ - 0.01);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) this.colliders[i * NBLOCKS + j].push(a);
  }
  newBatch(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], opts: { cast?: boolean; receive?: boolean; name?: string } = {}, cullable = true) {
    const b = new InstanceBatch(geo, mat, opts); if (cullable) this.detail.push(b); return b;
  }
  /** GLB (Blender) primitives when available, otherwise the supplied procedural fallback. LOD1 = `<name>_lod1.glb` when present. */
  private multi(name: string, fb: () => { geo: THREE.BufferGeometry; mat: THREE.Material }, cast = true): MultiBatch {
    const parts = this.glbProps[name]; const [n0, n1] = PROP_LOD[name] ?? [40, 120];
    if (parts && parts.length) {
      const l1 = this.glbProps[name + '_lod1']; this.propReport.push(`${name}: Blender GLB (${parts.length} primitives${l1?.length ? ', LOD1' : ''})`);
      const lp = new LodProp(name, parts as LodPart[], l1?.length ? (l1 as LodPart[]) : null, n0, n1, cast); this.detail.push(lp); return new MultiBatch(lp);
    }
    const f = fb(); this.propReport.push(`${name}: procedural fallback`);
    const lp = new LodProp(name, [f], null, n0, n1, cast); this.detail.push(lp); return new MultiBatch(lp);
  }
  private neonMat(hex: number, boost = 1) {
    const m = new THREE.MeshBasicMaterial({ color: hex }); this.neonMats.push({ m, base: new THREE.Color(hex).multiplyScalar(boost) }); return m;
  }

  async build(progress: (p: number, t: string) => void = () => {}, assets: Assets | null = null) {
    const rng = mulberry32(20261205);
    const g = this.group; const sh = this.shared;
    const m4 = new THREE.Matrix4(); const col = new THREE.Color();

    // ---- PBR surfaces (procedural textures) ----
    progress(0.32, 'Laying asphalt and pavers');
    const asp = makeAsphalt(512); const pav = makePavers(512); const gra = makeGrass(256); const snd = makeSand(256);
    asp.map.repeat.set(220, 220); asp.normalMap.repeat.set(220, 220);
    const roadMat = new THREE.MeshStandardMaterial({ map: asp.map, normalMap: asp.normalMap, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.92, metalness: 0.0, color: 0xb8b8c0 });
    patchWet(roadMat, sh, { puddles: true, lamps: true });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2 + 40, HALF * 2 + 40), roadMat);
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; g.add(ground);
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000), new THREE.MeshStandardMaterial({ color: 0x1c2218, roughness: 1 }));
    outer.rotation.x = -Math.PI / 2; outer.position.y = -0.04; g.add(outer);

    // ---- sidewalks / parks ----
    const parkBlocks = new Set<number>();
    for (const l of LANDMARKS) if (l.type === 'park' || l.type === 'pierpark') parkBlocks.add(blockIdx(l.x) * NBLOCKS + blockIdx(l.z));
    const reserved = new Set<number>();
    for (const l of LANDMARKS) reserved.add(blockIdx(l.x) * NBLOCKS + blockIdx(l.z));
    for (let i = 0; i < NBLOCKS; i++) for (let j = 0; j < NBLOCKS; j++) {
      const k = i * NBLOCKS + j;
      if (reserved.has(k)) continue;
      const d = districtAt(blockCenter(i), blockCenter(j));
      if ((d === 'pier' && rng() < 0.65) || rng() < 0.03) parkBlocks.add(k);
    }
    const bw = BLOCK - ROAD_W;
    const swGeo = new THREE.BoxGeometry(bw, 0.12, bw); swGeo.translate(0, 0.06, 0);
    { const uv = swGeo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * bw / 4, uv.getY(i) * bw / 4); }
    const swMat = new THREE.MeshStandardMaterial({ map: pav.map, normalMap: pav.normalMap, roughness: 0.85, color: 0xb4b4b8 }); patchWet(swMat, sh, { puddles: false, strength: 0.8 });
    const grMat = new THREE.MeshStandardMaterial({ map: gra.map, normalMap: gra.normalMap, roughness: 1, color: 0xcfe8c0 }); patchWet(grMat, sh, { puddles: false, strength: 0.4 });
    const swB = new InstanceBatch(swGeo, swMat, { receive: true, name: 'sidewalk' }); const grB = new InstanceBatch(swGeo.clone(), grMat, { receive: true, name: 'lawn' });
    for (let i = 0; i < NBLOCKS; i++) for (let j = 0; j < NBLOCKS; j++) {
      const k = i * NBLOCKS + j; m4.makeTranslation(blockCenter(i), 0, blockCenter(j));
      if (parkBlocks.has(k)) { col.setRGB(0.9 + rng() * 0.2, 1, 0.9 + rng() * 0.15); grB.add(m4, col); }
      else { const v = 0.82 + rng() * 0.3; col.setRGB(v, v, v * 1.04); swB.add(m4, col); }
    }
    swB.build(g); grB.build(g);
    // kerb stones: a lighter, weathered lip along every pavement edge (top 5 mm proud only, so foot contact stays within the 1 cm gate)
    { const kerbMat = new THREE.MeshStandardMaterial({ map: pav.map, normalMap: pav.normalMap, roughness: 0.9, color: 0xc9c9c6, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }); patchWet(kerbMat, sh, { puddles: false, strength: 0.8 });
      const kGeoX = new THREE.BoxGeometry(bw, 0.125, 0.26); kGeoX.translate(0, 0.0625, 0); const kGeoZ = new THREE.BoxGeometry(0.26, 0.125, bw); kGeoZ.translate(0, 0.0625, 0);
      for (const kg of [kGeoX, kGeoZ]) { const uv = kg.attributes.uv; for (let q = 0; q < uv.count; q++) uv.setXY(q, uv.getX(q) * 20, uv.getY(q) * 0.5); }
      const kbX = new InstanceBatch(kGeoX, kerbMat, { receive: true, name: 'kerbX' }), kbZ = new InstanceBatch(kGeoZ, kerbMat.clone(), { receive: true, name: 'kerbZ' }); const kr = mulberry32(99);
      for (let i = 0; i < NBLOCKS; i++) for (let j = 0; j < NBLOCKS; j++) { const k = i * NBLOCKS + j; if (parkBlocks.has(k)) continue; const cx = blockCenter(i), cz = blockCenter(j), e = bw / 2 - 0.13; const v = 0.85 + kr() * 0.25;
        for (const sgn of [-1, 1]) { col.setRGB(v, v, v); kbX.add(m4.makeTranslation(cx, 0, cz + sgn * e), col); col.setRGB(v * 0.97, v * 0.97, v); kbZ.add(m4.makeTranslation(cx + sgn * e, 0, cz), col); } }
      kbX.build(g); kbZ.build(g); }

    // ---- road markings: dashed centre lines, crosswalks, stop lines ----
    const markMat = new THREE.MeshStandardMaterial({ color: 0xd9d3a2, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); patchWet(markMat, sh, { puddles: false, strength: 0.7 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); patchWet(whiteMat, sh, { puddles: false, strength: 0.7 });
    const wear = makePaintWear(128); (markMat as THREE.MeshStandardMaterial).map = wear; (whiteMat as THREE.MeshStandardMaterial).map = wear; markMat.needsUpdate = true; whiteMat.needsUpdate = true;
    const scaleUV = (geo: THREE.BufferGeometry, su: number, sv: number) => { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return geo; };
    const dashGeo = scaleUV(new THREE.PlaneGeometry(0.45, 5), 0.25, 2.5); dashGeo.rotateX(-Math.PI / 2);
    const dashB = new InstanceBatch(dashGeo, markMat, { receive: true, name: 'dash' });
    for (let li = 0; li < NLINES; li++) {
      const L = lineCoord(li);
      for (let t = -HALF + 5; t < HALF; t += 10) {
        if (Math.abs(t - snapLine(t)) < 10) continue;
        dashB.add(m4.makeTranslation(L, 0.03, t)); dashB.add(m4.makeRotationY(Math.PI / 2).setPosition(t, 0.03, L));
      }
    }
    dashB.build(g);
    const barGeo = scaleUV(new THREE.PlaneGeometry(0.55, 3.4), 0.3, 1.7); barGeo.rotateX(-Math.PI / 2);
    const barB = new InstanceBatch(barGeo, whiteMat, { receive: true, name: 'zebra' });
    const stopGeo = scaleUV(new THREE.PlaneGeometry(ROAD_W / 2 - 0.4, 0.5), 3.3, 0.25); stopGeo.rotateX(-Math.PI / 2);
    const stopB = new InstanceBatch(stopGeo, whiteMat, { receive: true, name: 'stopline' });
    for (let a = 0; a < NLINES; a++) for (let b = 0; b < NLINES; b++) {
      const L = lineCoord(a), M = lineCoord(b);
      for (const sx of [-1, 1]) {
        if (Math.abs(L + sx * 9) <= HALF) for (let q = -4.5; q <= 4.5; q += 1.15) barB.add(m4.makeTranslation(L + sx * 9.2, 0.03, M + q));
        if (Math.abs(M + sx * 9) <= HALF) for (let q = -4.5; q <= 4.5; q += 1.15) barB.add(m4.makeRotationY(Math.PI / 2).setPosition(L + q, 0.03, M + sx * 9.2));
        if (Math.abs(L + sx * 12.4) <= HALF) stopB.add(m4.makeRotationY(Math.PI / 2).setPosition(L + sx * 12.4, 0.03, M - sx * ROAD_W / 4));
        if (Math.abs(M + sx * 12.4) <= HALF) stopB.add(m4.makeTranslation(L + sx * ROAD_W / 4, 0.03, M + sx * 12.4));
      }
    }
    barB.build(g); stopB.build(g);
    await tick();

    // ---- Blender-authored props (lamp, signal, furniture, facade + rooftop modules, beach) ----
    const propNames = ['lamp', 'signal', 'bench', 'jersey', 'signpost', 'shopfront', 'awning', 'balcony', 'acunit', 'hvac', 'tank', 'umbrella', 'lounger', 'tree', 'palm'];
    await Promise.all(propNames.flatMap((n) => [n, n + '_lod1']).map(async (n) => {
      try { this.glbProps[n] = assets ? await assets.loadMeshes(`models/props/${n}.glb`) : null; } catch { this.glbProps[n] = null; }
    }));
    const rngDeco = mulberry32(5150); // separate stream: decoration never shifts the city layout
    const rngTint = mulberry32(7331); // own stream for tree/palm colour tint: never shifts layout OR the decoration stream
    // ---- buildings (chunked instanced meshes, PBR facade shader) ----
    progress(0.4, 'Raising towers');
    this.facadeMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.02 }); patchFacade(this.facadeMat, sh);
    const boxGeo = new THREE.BoxGeometry(1, 1, 1); boxGeo.translate(0, 0.5, 0);
    const bB = new InstanceBatch(boxGeo, this.facadeMat, { cast: true, receive: true, name: 'bld' });
    const tint: Record<District, [number, number, number]> = {
      glass: [0.34, 0.44, 0.6], lowrail: [0.62, 0.45, 0.36], ironbell: [0.6, 0.44, 0.32], halberd: [0.36, 0.36, 0.42], skyhook: [0.44, 0.5, 0.6], pier: [0.55, 0.6, 0.66], mixed: [0.5, 0.52, 0.6],
    };
    const brandTex = BRANDS.map((b) => makeSignTexture(b));
    const signMats = brandTex.map((t) => { const m = new THREE.MeshBasicMaterial({ map: t, transparent: false, side: THREE.DoubleSide }); this.signMats.push(m); return m; });
    const signGeo = new THREE.PlaneGeometry(1, 0.25);
    const signBatches = signMats.map((m) => this.newBatch(signGeo, m, { name: 'sign' }));
    const bbTex = BRANDS.slice(0, 6).map((b, i) => makeBillboardTexture(b, BILLBOARD_TAGS[i % BILLBOARD_TAGS.length]));
    const bbMats = bbTex.map((t) => { const m = new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide }); this.signMats.push(m); return m; });
    const bbPanelGeo = new THREE.PlaneGeometry(12, 6);
    const bbBatches = bbMats.map((m) => this.newBatch(bbPanelGeo, m, { name: 'billboard' }));
    const frameGeo = pmerge([pbox(12.6, 6.6, 0.35, 0, 0, 0, 0x1a1c24), pbox(0.4, 3, 0.4, -4, -3, 0, 0x222630), pbox(0.4, 3, 0.4, 4, -3, 0, 0x222630)]);
    const frameB = this.newBatch(frameGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.6 }), { cast: true, name: 'bbframe' });
    const acGeo = pmerge([pbox(1.8, 0.9, 1.2, 0, 0, 0, 0x8a9096, 0.2), pbox(1.5, 0.08, 0.9, 0, 0.9, 0, 0x5a6066), pbox(0.7, 0.55, 0.05, 0, 0.15, 0.62, 0x2a2e34)]);
    const acB = this.multi('hvac', () => ({ geo: acGeo, mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.5 }) }), false);
    const acGlb = !!this.glbProps.hvac?.length;
    const acWall = this.glbProps.acunit?.length ? this.multi('acunit', () => ({ geo: acGeo, mat: new THREE.MeshBasicMaterial() }), false) : null;
    const shopM = this.glbProps.shopfront?.length ? this.multi('shopfront', () => ({ geo: acGeo, mat: new THREE.MeshBasicMaterial() }), false) : null;
    const awnM = this.glbProps.awning?.length ? this.multi('awning', () => ({ geo: acGeo, mat: new THREE.MeshBasicMaterial() }), false) : null;
    if (shopM) for (const p of this.glbProps.shopfront!) if (p.mat.name === 'ShopGlow') this.shopGlow.push(p.mat);
    const tankGeo = pmerge([pcyl(1.2, 1.2, 2.4, 10, 0, 1.4, 0, 0x6a4a36, 0.2), pcyl(1.25, 0.1, 0.7, 10, 0, 3.8, 0, 0x5a3e2e), pbox(0.18, 1.4, 0.18, -0.8, 0, -0.8, 0x333840), pbox(0.18, 1.4, 0.18, 0.8, 0, -0.8, 0x333840), pbox(0.18, 1.4, 0.18, -0.8, 0, 0.8, 0x333840), pbox(0.18, 1.4, 0.18, 0.8, 0, 0.8, 0x333840)]);
    const tankB = this.multi('tank', () => ({ geo: tankGeo, mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }) }), false);
    const antGeo = pmerge([pcyl(0.08, 0.04, 7, 5, 0, 0, 0, 0x7a8088), pbox(1.6, 0.06, 0.06, 0, 5, 0, 0x7a8088), pbox(1.1, 0.06, 0.06, 0, 6, 0, 0x7a8088)]);
    const antB = this.newBatch(antGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.7 }), { name: 'antenna' });
    this.beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
    const beaconB = this.newBatch(new THREE.SphereGeometry(0.28, 6, 4), this.beaconMat, { name: 'beacon' });
    const slabGeo = pmerge([pbox(1, 0.16, 1.2, 0, 0, 0, 0xa8a8ac), pbox(1, 0.95, 0.05, 0, 0.16, 0.56, 0x30343c)]);
    const balcB = this.multi('balcony', () => ({ geo: slabGeo, mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }) }), false);
    const balcGlb = !!this.glbProps.balcony?.length;

    const pickStyle = (dist: District) => {
      const r = rng();
      switch (dist) {
        case 'glass': return r < 0.58 ? 1 : r < 0.82 ? 3 : 0;
        case 'skyhook': return r < 0.5 ? 1 : r < 0.8 ? 3 : 0;
        case 'lowrail': case 'ironbell': return r < 0.5 ? 2 : r < 0.8 ? 0 : 3;
        case 'halberd': return r < 0.55 ? 3 : 0;
        case 'pier': return r < 0.45 ? 0 : r < 0.75 ? 3 : 2;
        default: return Math.floor(r * 4);
      }
    };
    const blobB = this.newBatch(blobGeometry(), blobMaterial(), { receive: false, name: 'blob' });
    this.blobB = blobB;
    const addBuilding = (x: number, z: number, w: number, d: number, h: number, c: THREE.Color, dist: District) => {
      const style = pickStyle(dist);
      bB.add(m4.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(w, h, d)), c, style);
      this.addCollider({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, h });
      this.buildingCount++;
      let top = h, tw = w, td = d;
      if (h > 50) { // setback crowns for skyline variety
        const tiers = h > 100 ? 2 : 1;
        for (let t = 0; t < tiers; t++) { const th = 8 + rng() * 14; tw *= 0.78; td *= 0.78; bB.add(m4.compose(new THREE.Vector3(x, top, z), new THREE.Quaternion(), new THREE.Vector3(tw, th, td)), c, style); top += th; }
      }
      // rooftop props
      const nAC = (rng() * 4) | 0;
      for (let i = 0; i < nAC; i++) { const sc = acGlb ? 0.8 + rngDeco() * 0.4 : 1; acB.addAt(x + (rng() - 0.5) * tw * 0.7, top, z + (rng() - 0.5) * td * 0.7, sc, sc, sc, acGlb ? Math.floor(rngDeco() * 4) * (Math.PI / 2) + (rng() - 0.5) * 0 : rng() * 3); }
      if (h < 45 && rng() < 0.35) tankB.addAt(x + (rng() - 0.5) * tw * 0.5, top, z + (rng() - 0.5) * td * 0.5, 1, 1, 1, rng() * 6);
      if (rng() < 0.5) {
        const ax = x + (rng() - 0.5) * tw * 0.6, az = z + (rng() - 0.5) * td * 0.6; const sc = h > 60 ? 2.4 : 1;
        antB.addAt(ax, top, az, sc, sc, sc, rng() * 6);
        if (h > 30) beaconB.addAt(ax, top + 7 * sc, az);
      }
      // balconies on residential-ish blocks
      if ((dist === 'lowrail' || dist === 'mixed' || dist === 'pier' || dist === 'ironbell') && h > 10 && h < 48) {
        for (let q = 0; q < 2; q++) {
          const fl = 2 + ((rng() * Math.max(1, Math.floor((h - 4.4) / 3.6) - 2)) | 0); const by = 4.4 + fl * 3.6 + 0.02; if (by > h - 3) continue;
          const side = (rng() * 4) | 0; const len = Math.min(8, (side < 2 ? w : d) * 0.7);
          const rot = [0, Math.PI, Math.PI / 2, -Math.PI / 2][side];
          const off = [[0, d / 2 + 0.55], [0, -d / 2 - 0.55], [w / 2 + 0.55, 0], [-w / 2 - 0.55, 0]][side];
          if (balcGlb) { // 2 m Blender modules tiled along the face (wall plane = module back)
            const nm = Math.max(1, Math.floor(len / 2)); const nrm = [[0, 1], [0, -1], [1, 0], [-1, 0]][side]; const tan = [[1, 0], [-1, 0], [0, -1], [0, 1]][side];
            const wx = x + nrm[0] * (side < 2 ? 0 : w / 2) + (side < 2 ? 0 : 0), wz = z + nrm[1] * (side < 2 ? d / 2 : 0);
            for (let mi = 0; mi < nm; mi++) { const o = (mi - (nm - 1) / 2) * 2.0; balcB.addAt(wx + tan[0] * o + nrm[0] * 0.03, by - 0.02, wz + tan[1] * o + nrm[1] * 0.03, 1, 1, 1, rot); }
          } else balcB.addAt(x + off[0], by, z + off[1], len, 1, 1, rot);
        }
      }
      // Blender facade modules (own RNG stream so the city layout is unchanged): wall AC condensers + ground-floor shopfronts
      if (acWall && (dist === 'lowrail' || dist === 'mixed' || dist === 'pier' || dist === 'ironbell') && h > 9) {
        const nU = Math.floor(rngDeco() * 4);
        for (let q = 0; q < nU; q++) {
          const side = Math.floor(rngDeco() * 4); const len = side < 2 ? w : d; const fl = 1 + Math.floor(rngDeco() * Math.max(1, Math.floor((h - 4) / 3.6)));
          const ay = 4.4 + fl * 3.6 - 2.6 + rngDeco() * 0.4; if (ay > h - 3) continue; const along = (rngDeco() - 0.5) * Math.max(0, len - 2.2);
          const nrm = [[0, 1], [0, -1], [1, 0], [-1, 0]][side], tan = [[1, 0], [-1, 0], [0, -1], [0, 1]][side];
          acWall.addAt(x + nrm[0] * (side < 2 ? 0 : w / 2) + tan[0] * along, ay, z + nrm[1] * (side < 2 ? d / 2 : 0) + tan[1] * along, 1, 1, 1, [0, Math.PI, Math.PI / 2, -Math.PI / 2][side]);
        }
      }
      if (shopM && (dist === 'lowrail' || dist === 'ironbell' || dist === 'mixed' || dist === 'pier') && h > 8 && h < 36 && rngDeco() < 0.7) {
        const bi = blockIdx(x), bj = blockIdx(z); const cx0 = blockCenter(bi), cz0 = blockCenter(bj);
        const ox = x - cx0, oz = z - cz0; // face looking at the nearest street
        const sd = Math.abs(ox) + w / 2 > Math.abs(oz) + d / 2 ? (ox > 0 ? 2 : 3) : (oz > 0 ? 0 : 1);
        const len = sd < 2 ? w : d; const nm = Math.min(3, Math.floor((len - 0.6) / 4.05));
        if (nm >= 1) {
          const nrm = [[0, 1], [0, -1], [1, 0], [-1, 0]][sd], tan = [[1, 0], [-1, 0], [0, -1], [0, 1]][sd]; const rot = [0, Math.PI, Math.PI / 2, -Math.PI / 2][sd];
          const wx = x + nrm[0] * (sd < 2 ? 0 : w / 2), wz = z + nrm[1] * (sd < 2 ? d / 2 : 0);
          const along = (rngDeco() - 0.5) * Math.max(0, len - nm * 4.05 - 0.6);
          for (let mi = 0; mi < nm; mi++) {
            const o = along + (mi - (nm - 1) / 2) * 4.05; const c = new THREE.Color().setHSL(rngDeco(), 0.55 + rngDeco() * 0.25, 0.42 + rngDeco() * 0.12);
            const px = wx + tan[0] * o + nrm[0] * 0.02, pz = wz + tan[1] * o + nrm[1] * 0.02; shopM.addAt(px, 0.12, pz, 1, 1, 1, rot); awnM?.addAt(px, 0.12, pz, 1, 1, 1, rot, c);
            const hx = (sd < 2 ? 2.0 : 0.5), hz = (sd < 2 ? 0.5 : 2.0);
            this.addCollider({ minX: px + nrm[0] * 0.24 - hx * (sd < 2 ? 1 : 0.5) , maxX: px + nrm[0] * 0.24 + hx * (sd < 2 ? 1 : 0.5), minZ: pz + nrm[1] * 0.24 - hz * (sd < 2 ? 0.5 : 1), maxZ: pz + nrm[1] * 0.24 + hz * (sd < 2 ? 0.5 : 1), h: 4.4, thin: true, kind: 'shopfront' });
          }
        }
      }
      // signage: storefront banner + upper neon strip + occasional billboard
      const faces = (side: number) => ({ rot: [0, Math.PI, Math.PI / 2, -Math.PI / 2][side], pos: [[0, d / 2 + 0.06], [0, -d / 2 - 0.06], [w / 2 + 0.06, 0], [-w / 2 - 0.06, 0]][side], len: side < 2 ? w : d });
      if (rng() < 0.4) {
        const f = faces((rng() * 4) | 0); const bi = (rng() * BRANDS.length) | 0; const sw = Math.min(4, f.len * 0.8);
        const along = (rng() - 0.5) * Math.max(0, f.len - sw - 1); const ax = f.rot === 0 || f.rot === Math.PI ? along : 0, az = f.rot === 0 || f.rot === Math.PI ? 0 : along;
        signBatches[bi].add(m4.compose(new THREE.Vector3(x + f.pos[0] + ax, 4.95, z + f.pos[1] + az), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, f.rot), new THREE.Vector3(sw, sw, 1)));
      }
      if (h > 16 && rng() < 0.35) {
        const f = faces((rng() * 4) | 0); const bi = (rng() * BRANDS.length) | 0; const sw = Math.min(7, f.len * 0.8); const sy = 8 + rng() * Math.min(h - 10, 24);
        signBatches[bi].add(m4.compose(new THREE.Vector3(x + f.pos[0], sy, z + f.pos[1]), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, f.rot), new THREE.Vector3(sw, sw, 1)));
      }
      if (h > 20 && h < 60 && rng() < 0.07) {
        const bi = (rng() * bbMats.length) | 0; const ry = rng() < 0.5 ? 0 : Math.PI / 2;
        const bm = m4.compose(new THREE.Vector3(x, top + 3.2, z), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, ry), new THREE.Vector3(1, 1, 1));
        this.addCollider({ minX: x - (ry ? 0.3 : 6.3), maxX: x + (ry ? 0.3 : 6.3), minZ: z - (ry ? 6.3 : 0.3), maxZ: z + (ry ? 6.3 : 0.3), h: top + 6.5, y0: top, thin: true, kind: 'billboard' });
        frameB.add(bm); bbBatches[bi].add(m4.compose(new THREE.Vector3(x + (ry ? 0.25 : 0), top + 3.3, z + (ry ? 0 : 0.25)), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, ry), new THREE.Vector3(1, 1, 1)));
        bbBatches[bi].add(m4.compose(new THREE.Vector3(x - (ry ? 0.25 : 0), top + 3.3, z - (ry ? 0 : 0.25)), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, ry + Math.PI), new THREE.Vector3(1, 1, 1)));
      }
    };

    for (let i = 0; i < NBLOCKS; i++) for (let j = 0; j < NBLOCKS; j++) {
      const k = i * NBLOCKS + j;
      if (reserved.has(k) || parkBlocks.has(k)) continue;
      const cx = blockCenter(i), cz = blockCenter(j);
      const d = districtAt(cx, cz);
      const big = (d === 'glass' || d === 'ironbell' || d === 'halberd') && rng() < 0.22;
      const nx = big ? 1 : rng() < 0.3 ? 1 : 2, nz = big ? 1 : rng() < 0.3 ? 1 : 2;
      const lotW = 58 / nx, lotD = 58 / nz;
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
        if (!big && rng() < 0.1) continue;
        const px = cx - 29 + lotW * (a + 0.5), pz = cz - 29 + lotD * (b + 0.5);
        const w = lotW * (0.72 + rng() * 0.24), dd = lotD * (0.72 + rng() * 0.24);
        let h: number;
        switch (d) {
          case 'glass': h = Math.abs(cx) < 120 && Math.abs(cz) < 120 ? 70 + rng() * 90 : 40 + rng() * 70; break;
          case 'lowrail': h = 8 + rng() * 20; break;
          case 'ironbell': h = 10 + rng() * 14; break;
          case 'halberd': h = 8 + rng() * 8; break;
          case 'skyhook': h = 14 + rng() * 26; break;
          case 'pier': h = 10 + rng() * 22; break;
          default: h = 18 + rng() * 44;
        }
        const t = tint[d]; const v = 0.7 + rng() * 0.6; const cc = new THREE.Color(t[0] * v, t[1] * v, t[2] * v);
        const hsl = { h: 0, s: 0, l: 0 }; cc.getHSL(hsl); cc.setHSL((hsl.h + (rng() - 0.5) * 0.09 + 1) % 1, clamp(hsl.s * (0.7 + rng() * 0.8), 0, 1), hsl.l);
        addBuilding(px, pz, w, dd, h, cc, d);
      }
    }
    bB.build(g); progress(0.5, 'Detailing facades');
    for (const b of this.detail) if (b.count === 0 && b.meshes.length === 0) { /* empty */ }
    await tick();

    // ---- streetlamps (+ faux light cones), traffic lights ----
    progress(0.56, 'Wiring streetlights');
    this.lampMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
    const postGeo = pmerge([pcyl(0.14, 0.09, 8, 6, 0, 0, 0, 0x2a2f3a), (() => { const a = pbox(2.0, 0.12, 0.12, 0, 0, 0, 0x2a2f3a); a.rotateY((3 * Math.PI) / 4); a.translate(-0.7, 7.9, -0.7); return a; })(), pcyl(0.22, 0.22, 0.22, 6, 0, 0, 0, 0x2a2f3a)]);
    const postB = this.multi('lamp', () => ({ geo: postGeo, mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.7 }) }));
    const lampGlb = !!this.glbProps.lamp?.length;
    // emissive lens: a flat panel under the Blender luminaire (the procedural fallback keeps its glowing ellipsoid)
    const headGeo = lampGlb ? new THREE.BoxGeometry(0.84, 0.03, 0.28) : new THREE.SphereGeometry(0.42, 8, 6);
    if (lampGlb) headGeo.translate(0, -0.015, 0); else headGeo.scale(1.5, 0.55, 0.9);
    headGeo.rotateY((3 * Math.PI) / 4);
    const headB = this.newBatch(headGeo, this.lampMat, { name: 'lamphead' });
    this.coneMat = new THREE.ShaderMaterial({
      uniforms: { uInt: { value: 0 }, uColor: { value: new THREE.Color(1.0, 0.82, 0.55) } },
      vertexShader: 'varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform float uInt; uniform vec3 uColor; varying float vY; void main(){ float a = smoothstep(-8.0, 0.0, vY) * uInt * 0.16; if (a < 0.003) discard; gl_FragColor = vec4(uColor * 1.5, a); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    });
    const coneGeo = new THREE.ConeGeometry(3.4, 8, 12, 1, true); coneGeo.translate(0, -4, 0);
    const coneB = this.newBatch(coneGeo, this.coneMat, { receive: false, name: 'lampcone' });
    for (let a = 0; a < NLINES; a++) for (let b = 0; b < NLINES; b++) for (const s of [1, -1]) {
      const x = lineCoord(a) + (9 + POLE_OFF) * s, z = lineCoord(b) + (9 + POLE_OFF) * s; const ry = s === 1 ? 0 : Math.PI;
      this.addCollider({ minX: x - 0.18, maxX: x + 0.18, minZ: z - 0.18, maxZ: z + 0.18, h: 8, thin: true, kind: 'lamp' });
      postB.addAt(x, 0, z, 1, 1, 1, ry); this.blobB.addAt(x, 0.135, z, 2.0, 1, 2.0);
      const hx = x + (-1.3) * s, hz = z + (-1.3) * s;
      headB.addAt(hx, 7.82, hz, 1, 1, 1, ry); coneB.addAt(hx, 7.7, hz);
    }
    // traffic lights: pole + arm at the two free corners, with discs for both road axes
    const tlPole = pmerge([pcyl(0.12, 0.09, 5.8, 6, 0, 0, 0, 0x30343c), (() => { const a = pbox(2.8, 0.12, 0.12, 0, 0, 0, 0x30343c); a.rotateY((3 * Math.PI) / 4); a.translate(-1.0, 5.5, 1.0); a.rotateY(0); return a; })(), pbox(0.34, 1.0, 0.34, -2.0, 4.5, 2.0, 0x15171c)]);
    // pole geometry points toward (-1,+1); the opposite corner uses a 180deg turn
    const tlB = this.multi('signal', () => ({ geo: tlPole, mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.5 }) }));
    const discGeo = new THREE.CircleGeometry(0.12, 8);
    const discMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const discPos: { x: number; y: number; z: number; ry: number; axis: number; slot: number }[] = [];
    for (let a = 0; a < NLINES; a++) for (let b = 0; b < NLINES; b++) {
      for (const s of [1, -1]) {
        const px = lineCoord(a) + (9 + POLE_OFF) * s, pz = lineCoord(b) - (9 + POLE_OFF) * s; const ry = s === 1 ? 0 : Math.PI;
        this.addCollider({ minX: px - 0.17, maxX: px + 0.17, minZ: pz - 0.17, maxZ: pz + 0.17, h: 5.8, thin: true, kind: 'signal' });
        tlB.addAt(px, 0, pz, 1, 1, 1, ry);
        const hx = px - 2.0 * s, hz = pz + 2.0 * s;
        for (let slot = 0; slot < 3; slot++) {
          const y = 5.4 - slot * 0.3; // red on top, green at the bottom (like a real signal head)
          discPos.push({ x: hx + 0.18, y, z: hz, ry: Math.PI / 2, axis: 0, slot }, { x: hx - 0.18, y, z: hz, ry: -Math.PI / 2, axis: 0, slot });
          discPos.push({ x: hx, y, z: hz + 0.18, ry: 0, axis: 1, slot }, { x: hx, y, z: hz - 0.18, ry: Math.PI, axis: 1, slot });
        }
      }
    }
    const tld = new THREE.InstancedMesh(discGeo, discMat, discPos.length);
    discPos.forEach((d, i) => { m4.compose(new THREE.Vector3(d.x, d.y, d.z), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, d.ry), new THREE.Vector3(1, 1, 1)); tld.setMatrixAt(i, m4); tld.setColorAt(i, col.setRGB(0.04, 0.04, 0.04)); this.lightMeta.push({ axis: d.axis, slot: d.slot, phase: (a2(i) ) }); });
    function a2(i: number) { return ((i * 2654435761) >>> 0) % 4; }
    tld.frustumCulled = false; g.add(tld); this.lightDiscs = tld;
    for (const b of [postB, headB, coneB, tlB]) b.build(g);
    await tick();

    // ---- street furniture (GLB props with procedural fallback) ----
    progress(0.62, 'Placing street props');
    await this.buildStreetProps(g, assets, rng, parkBlocks, reserved);

    // ---- trees (+ palms on the waterfront) ----
    progress(0.7, 'Planting trees');
    const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    const treeB = this.multi('tree', () => ({ geo: treeGeo(), mat: treeMat }), true);
    const palmB = this.multi('palm', () => ({ geo: palmGeo(), mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }) }), true);
    const addTree = (x: number, z: number, palm = false) => {
      const s = 0.8 + rng() * 0.8;
      this.addCollider({ minX: x - 0.3, maxX: x + 0.3, minZ: z - 0.3, maxZ: z + 0.3, h: 5, thin: true, kind: 'tree' });
      const tv = 0.82 + rngTint() * 0.3; col.setRGB(tv * (0.9 + rngTint() * 0.2), tv * (0.95 + rngTint() * 0.12), tv * (0.85 + rngTint() * 0.2));   // separate stream: tinting never shifts the city layout
      if (palm) palmB.addAt(x, 0, z, s, s, s, rng() * 6, col); else treeB.addAt(x, 0, z, s, s * (0.9 + rng() * 0.3), s, rng() * 6, col);
      this.blobB.addAt(x, 0.135, z, palm ? 3.4 * s : 5.5 * s, 1, palm ? 3.4 * s : 5.5 * s);
    };
    for (const k of parkBlocks) {
      const i = Math.floor(k / NBLOCKS), j = k % NBLOCKS; const cx = blockCenter(i), cz = blockCenter(j);
      const palm = districtAt(cx, cz) === 'pier';
      for (let t = 0; t < 12; t++) addTree(cx + (rng() - 0.5) * 56, cz + (rng() - 0.5) * 56, palm && rng() < 0.7);
    }
    for (const l of LANDMARKS) if (l.type === 'plaza' || l.type === 'estate' || l.type === 'garage') for (let t = 0; t < 5; t++) addTree(l.x + (rng() - 0.5) * 60, l.z + (rng() > 0.5 ? 1 : -1) * (24 + rng() * 5));
    // street trees along the waterfront road
    for (let x = -620; x <= 620; x += 22) if (rng() < 0.8) addTree(x + rng() * 6, HALF - 4.2, true);
    treeB.build(g); palmB.build(g);

    // ---- landmarks ----
    progress(0.76, 'Building landmarks');
    for (const l of LANDMARKS) this.buildLandmark(l.type, l.x, l.z);
    for (const [id, p] of Object.entries(POIS)) {
      const s = labelSprite(p.name, id === 'tower' ? '#4ff' : id === 'depot' ? '#f55' : '#fd7');
      s.position.set(p.x, 22, p.z); g.add(s);
    }
    await tick();

    // ---- beach, sea, pier, boats ----
    progress(0.86, 'Filling the harbour');
    this.buildCoast(g, rng, snd);

    progress(0.9, 'Parking cars, opening stalls');
    this.ambient = new AmbientLife(this, g, rng);
    for (const l of this.ambient.report) this.propReport.push(l);
    // ---- sky structures: orbital ring + skyhook cable + dreadnought ----
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x7fe8ff, fog: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(160, 5, 8, 48), ringMat); ring.rotation.x = Math.PI / 2;
    this.ring.add(ring);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(24, 24, 14, 12), new THREE.MeshBasicMaterial({ color: 0xd9f6ff, fog: false })); this.ring.add(hub);
    for (let q = 0; q < 6; q++) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 160), new THREE.MeshBasicMaterial({ color: 0x5ac8ff, fog: false }));
      sp.rotation.y = (q / 6) * Math.PI; this.ring.add(sp);
    }
    this.ring.position.set(520, 820, -520); g.add(this.ring);
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.6, 820, 8), new THREE.MeshBasicMaterial({ color: 0x9fe9ff, fog: false }));
    cable.position.set(520, 410, -520); g.add(cable);
    this.buildDreadnought();
    g.add(this.dreadnought);
    for (const b of this.detail) if (b.meshes.length === 0 && b.count > 0) b.build(g);
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.geometry) { const gg = m.geometry; const idx = gg.index ? gg.index.count : gg.attributes.position.count; this.triCount += (idx / 3) * ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1); } });
    progress(0.95, 'City ready');
  }

  // ------------------------------------------------------------------ street props
  private async buildStreetProps(g: THREE.Group, assets: Assets | null, rng: () => number, parkBlocks: Set<number>, reserved: Set<number>) {
    const kinds: { name: string; url: string; fallback: () => THREE.BufferGeometry; scale: number }[] = [
      { name: 'cone', url: 'models/props/cone.glb', fallback: () => pmerge([pcyl(0.2, 0.04, 0.7, 10, 0, 0, 0, 0xf2610a), pbox(0.5, 0.04, 0.5, 0, 0, 0, 0x151518)]), scale: 1 },
      { name: 'hydrant', url: 'models/props/hydrant.glb', fallback: () => pmerge([pcyl(0.16, 0.12, 0.7, 8, 0, 0, 0, 0xb3120c), pbox(0.46, 0.1, 0.1, 0, 0.4, 0, 0xb3120c)]), scale: 1 },
      { name: 'bin', url: 'models/props/bin.glb', fallback: () => pmerge([pcyl(0.36, 0.38, 0.95, 10, 0, 0, 0, 0x1a5233), pcyl(0.4, 0.4, 0.07, 10, 0, 0.95, 0, 0x8a9096)]), scale: 1 },
      { name: 'bollard', url: 'models/props/bollard.glb', fallback: () => pmerge([pcyl(0.11, 0.11, 0.85, 8, 0, 0, 0, 0xe6b81a), pcyl(0.115, 0.115, 0.1, 8, 0, 0.55, 0, 0x151518)]), scale: 1 },
    ];
    const place: Record<string, { x: number; z: number; ry: number }[]> = { cone: [], hydrant: [], bin: [], bollard: [] };
    const jersey: { x: number; z: number; ry: number }[] = [];
    const benches: { x: number; z: number; ry: number }[] = [];
    const signs: { x: number; z: number; ry: number }[] = [];
    const edge = BLOCK / 2 - ROAD_W / 2 - 0.9; // just inside the kerb
    for (let i = 0; i < NBLOCKS; i++) for (let j = 0; j < NBLOCKS; j++) {
      const k = i * NBLOCKS + j; if (reserved.has(k) && !parkBlocks.has(k)) continue;
      const cx = blockCenter(i), cz = blockCenter(j);
      const edgePt = (side: number, t: number) => side === 0 ? { x: cx + t, z: cz + edge, ry: 0 } : side === 1 ? { x: cx + t, z: cz - edge, ry: 0 } : side === 2 ? { x: cx + edge, z: cz + t, ry: Math.PI / 2 } : { x: cx - edge, z: cz + t, ry: Math.PI / 2 };
      const n = 3 + ((rng() * 3) | 0);
      for (let q = 0; q < n; q++) {
        const p = edgePt((rng() * 4) | 0, (rng() - 0.5) * 56); const r = rng();
        if (r < 0.42) place.bin.push(p); else if (r < 0.62) place.hydrant.push(p); else if (r < 0.78) { for (let b = 0; b < 4; b++) place.bollard.push({ x: p.x + (p.ry ? 0 : b * 1.6), z: p.z + (p.ry ? b * 1.6 : 0), ry: 0 }); }
        else if (!parkBlocks.has(k)) benches.push(p);
      }
      if (rng() < 0.55) { const sp = edgePt((rng() * 4) | 0, (rng() - 0.5) * 50); signs.push({ x: sp.x, z: sp.z, ry: sp.ry }); }
      if (rng() < 0.12) { // roadworks: cones + jersey barriers on the kerb
        const p = edgePt((rng() * 4) | 0, (rng() - 0.5) * 30);
        for (let b = 0; b < 3; b++) jersey.push({ x: p.x + (p.ry ? 0 : b * 3.2), z: p.z + (p.ry ? b * 3.2 : 0), ry: p.ry ? 0 : Math.PI / 2 }); // barriers run ALONG the kerb (they used to stand across the pavement)
        for (let b = 0; b < 6; b++) place.cone.push({ x: p.x + (p.ry ? 0.9 : b * 1.7), z: p.z + (p.ry ? b * 1.7 : 0.9), ry: 0 });
      }
    }
    const loaded = await Promise.all(kinds.map(async (k) => (assets ? await assets.loadMeshes(k.url) : null)));
    const loaded1 = await Promise.all(kinds.map(async (k) => (assets ? await assets.loadMeshes(k.url.replace('.glb', '_lod1.glb')) : null)));
    kinds.forEach((k, ki) => {
      const parts = loaded[ki]; const parts1 = loaded1[ki];
      const list = place[k.name]; const [n0, n1] = PROP_LOD[k.name] ?? [28, 80];
      if (parts && parts.length) {
        this.propReport.push(`${k.name}: GLB (${parts.length} primitives${parts1?.length ? ', LOD1' : ''})`);
        const lp = new LodProp(k.name, parts as LodPart[], parts1?.length ? (parts1 as LodPart[]) : null, n0, n1, false); this.detail.push(lp);
        for (const q of list) lp.addAt(q.x, 0.12, q.z, 1, 1, 1, q.ry); lp.build(g);
        for (const q of list) this.blobB.addAt(q.x, 0.135, q.z, 1.1, 1, 1.1);
      } else {
        this.propReport.push(`${k.name}: procedural fallback`);
        const b = this.newBatch(k.fallback(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 }), { cast: true, name: 'prop-' + k.name });
        for (const q of list) b.addAt(q.x, 0.12, q.z, 1, 1, 1, q.ry); b.build(g);
        for (const q of list) this.blobB.addAt(q.x, 0.135, q.z, 1.1, 1, 1.1);
      }
    });
    // solid street furniture (people, cops and cars bump into it; the camera ignores the thin ones)
    const solid = (list: { x: number; z: number; ry: number }[], hx: number, hz: number, h: number, kind: PropKind) => {
      for (const q of list) { const sw = Math.abs(Math.sin(q.ry)) > 0.7; const ax = sw ? hz : hx, az = sw ? hx : hz; this.addCollider({ minX: q.x - ax, maxX: q.x + ax, minZ: q.z - az, maxZ: q.z + az, h, thin: true, kind }); }
    };
    solid(place.bin, 0.4, 0.4, 1.0, 'bin'); solid(place.hydrant, 0.22, 0.22, 0.75, 'hydrant'); solid(place.bollard, 0.14, 0.14, 0.9, 'bollard');
    solid(jersey, 0.32, 1.5, 0.95, 'barrier'); solid(benches, 0.95, 0.3, 0.95, 'bench'); solid(signs, 0.12, 0.12, 2.6, 'sign');
    // street signs: a post with a street-name plate / warning plate (original, generic wording)
    const signPostGeo = pmerge([pcyl(0.045, 0.045, 2.6, 6, 0, 0, 0, 0x6b7078, 0.7), pbox(0.62, 0.3, 0.04, 0, 2.2, 0, 0x1b4f8f), pbox(0.66, 0.34, 0.03, 0, 2.2, -0.012, 0xe8ecf0), pbox(0.5, 0.5, 0.04, 0, 1.78, 0.0, 0xe6b81a), pbox(0.42, 0.42, 0.045, 0, 1.78, 0.0, 0xf2f2f2), pbox(0.3, 0.08, 0.05, 0, 1.78, 0.0, 0xb3120c)]);
    const signPostB = this.multi('signpost', () => ({ geo: signPostGeo, mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4 }) }), false);
    for (const q of signs) { signPostB.addAt(q.x, 0.12, q.z, 1, 1, 1, q.ry); this.blobB.addAt(q.x, 0.135, q.z, 0.7, 1, 0.7); } signPostB.build(g);
    const jGeo = pmerge([pbox(0.6, 0.35, 3, 0, 0, 0, 0x9a9a9a), pbox(0.34, 0.45, 3, 0, 0.35, 0, 0x9a9a9a), pbox(0.5, 0.08, 3.02, 0, 0.5, 0, 0xe6b81a)]);
    const jb = this.multi('jersey', () => ({ geo: jGeo, mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }) }));
    for (const q of jersey) jb.addAt(q.x, 0.12, q.z, 1, 1, 1, q.ry); jb.build(g);
    const bGeo = pmerge([pbox(1.8, 0.08, 0.5, 0, 0.45, 0, 0x6b4a2a), pbox(1.8, 0.5, 0.06, 0, 0.5, -0.22, 0x6b4a2a), pbox(0.08, 0.45, 0.45, -0.8, 0, 0, 0x30343c), pbox(0.08, 0.45, 0.45, 0.8, 0, 0, 0x30343c)]);
    const bench = this.multi('bench', () => ({ geo: bGeo, mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }) }));
    for (const q of benches) { bench.addAt(q.x, 0.12, q.z, 1, 1, 1, q.ry); this.blobB.addAt(q.x, 0.135, q.z, 2.3, 1, 1.0); } bench.build(g);
  }

  // ------------------------------------------------------------------ coast
  private buildCoast(g: THREE.Group, rng: () => number, snd: { map: THREE.Texture; normalMap: THREE.Texture }) {
    snd.map.repeat.set(520, 15.2); snd.normalMap.repeat.set(520, 15.2);   // square 5 m tiles on the 2600 x 76 m strip (was 160 x 20 = 16 x 3.8 m tiles: the sand was smeared 4:1 along the shore)
    const sandMat = new THREE.MeshStandardMaterial({ map: snd.map, normalMap: snd.normalMap, roughness: 1, color: 0xf2e6d0 }); patchWet(sandMat, this.shared, { puddles: false, strength: 0.7 });
    const sand = new THREE.Mesh(new THREE.PlaneGeometry(2600, 76), sandMat); sand.rotation.x = -Math.PI / 2; sand.position.set(0, 0.03, HALF + 10 + 38); sand.receiveShadow = true; g.add(sand);
    const wn = makeWaterNormal(256); wn.wrapS = wn.wrapT = THREE.RepeatWrapping; wn.repeat.set(420, 160);
    this.waterMat = new THREE.MeshStandardMaterial({ color: 0x0b4a5a, roughness: 0.08, metalness: 0.15, normalMap: wn, normalScale: new THREE.Vector2(0.7, 0.7), envMapIntensity: 1.6 });
    patchWater(this.waterMat, this.shared);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(4200, 1800), this.waterMat);
    sea.rotation.x = -Math.PI / 2; sea.position.set(0, 0.0, HALF + 70 + 900 - 60); g.add(sea);
    const fm = document.createElement('canvas'); fm.width = 256; fm.height = 32; const fg = fm.getContext('2d')!; const gr = fg.createLinearGradient(0, 0, 0, 32);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); fg.fillStyle = gr; fg.fillRect(0, 0, 256, 32);
    for (let i = 0; i < 90; i++) { fg.fillStyle = `rgba(0,0,0,${Math.random() * 0.4})`; fg.fillRect(Math.random() * 256, Math.random() * 32, 3 + Math.random() * 9, 2); }
    const ft = new THREE.CanvasTexture(fm); ft.wrapS = THREE.RepeatWrapping; ft.repeat.set(60, 1); ft.colorSpace = THREE.SRGBColorSpace;
    this.foam = new THREE.Mesh(new THREE.PlaneGeometry(2600, 6), new THREE.MeshBasicMaterial({ map: ft, transparent: true, opacity: 0.8, depthWrite: false, color: 0xcfeaf0 }));
    this.foam.rotation.x = -Math.PI / 2; this.foam.position.set(0, 0.07, HALF + 10 + 76 + 1); g.add(this.foam);
    // pier planks + piles + lamps
    const plank = new THREE.Mesh(new THREE.BoxGeometry(10, 0.5, 100), new THREE.MeshStandardMaterial({ color: 0x6a5240, roughness: 0.85 }));
    plank.position.set(0, 0.5, HALF + 10 + 50 + 20); plank.castShadow = true; plank.receiveShadow = true; g.add(plank);
    const pileB = new InstanceBatch(pcyl(0.22, 0.22, 4.5, 6, 0, -2.5, 0, 0x2a2018), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), { cast: true, name: 'piles' });
    const lampB = new InstanceBatch(new THREE.SphereGeometry(0.28, 8, 6), this.lampMat, { name: 'pierlamps' });
    const postB = new InstanceBatch(pcyl(0.06, 0.06, 2.4, 6, 0, 0, 0, 0x30343c), new THREE.MeshStandardMaterial({ vertexColors: true }), { name: 'pierposts' });
    for (let q = 0; q < 12; q++) for (const s of [-1, 1]) {
      const z = HALF + 18 + q * 8.5; pileB.addAt(s * 5.2, 0, z); postB.addAt(s * 4.9, 1.0, z); lampB.addAt(s * 4.9, 3.5, z);
    }
    pileB.build(g); postB.build(g); lampB.build(g);
    // umbrellas + towels on the sand, rocks along the shore
    const umB = this.multi('umbrella', () => ({ geo: umbrellaGeo(), mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }) }), false);
    const umGlb = !!this.glbProps.umbrella?.length;
    const lgB = this.glbProps.lounger?.length ? this.multi('lounger', () => ({ geo: umbrellaGeo(), mat: new THREE.MeshBasicMaterial() }), false) : null;
    const palette = [0xe8453c, 0x1f9ed1, 0xf2b630, 0x2dbd8a, 0xe36bb0, 0xf2f0e8];
    const decoR = mulberry32(8123);
    for (let i = 0; i < 26; i++) {
      const x = -260 + rng() * 520, z = HALF + 16 + rng() * 40, ry = rng() * 6;
      umB.addAt(x, 0.03, z, 1, 1, 1, ry, umGlb ? new THREE.Color(palette[Math.floor(decoR() * palette.length)]) : null);
      if (lgB) for (const sx of [-1, 1]) { const a = decoR() * 0.5 - 0.25; lgB.addAt(x + sx * 1.9 * Math.cos(ry) + Math.sin(ry) * 0.2, 0.05, z - sx * 1.9 * Math.sin(ry) + Math.cos(ry) * 0.2, 1, 1, 1, ry + Math.PI / 2 + a, new THREE.Color(0xf4f1ea)); }
    }
    const rockB = this.newBatch(rockGeo(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), { cast: true, name: 'rock' });
    for (let i = 0; i < 46; i++) { const s = 0.7 + rng() * 1.8; rockB.addAt(-500 + rng() * 1000, 0.1, HALF + 10 + 70 + rng() * 6, s, s, s, rng() * 6); }
    for (let i = 0; i < 10; i++) { const s = 1.4 + rng() * 2; rockB.addAt(380 + rng() * 120, 0.1, HALF + 10 + 40 + rng() * 30, s, s, s, rng() * 6); }
    umB.build(g); lgB?.build(g); rockB.build(g);
    // moored boats (animated bob)
    const bg = boatGeo();
    const mats = [new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.2 })];
    const bm = new THREE.InstancedMesh(bg, mats[0], 9); bm.castShadow = true; bm.frustumCulled = false;
    for (let i = 0; i < 9; i++) {
      const x = i < 5 ? -80 + i * 22 : 20 + (i - 5) * 24 + 40, z = HALF + 10 + 98 + (i % 3) * 22 + rng() * 6;
      this.boats.push({ m: new THREE.Matrix4(), base: new THREE.Vector3(x, 0.05, z), ph: rng() * 6 });
      bm.setColorAt(i, new THREE.Color().setHSL(rng(), 0.1, 0.95));
    }
    this.boatMesh = bm; g.add(bm);
  }

  // ------------------------------------------------------------------ landmarks
  private fbox(w: number, h: number, d: number, x: number, y: number, z: number, color: number, collide = true) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85 }); patchFacade(mat, this.shared);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y + h / 2, z); m.castShadow = true; m.receiveShadow = true; this.group.add(m);
    if (collide) this.addCollider({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, h: y + h });
    return m;
  }
  private pbr(color: number, rough = 0.6, metal = 0.2) { return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }); }
  private plain(w: number, h: number, d: number, x: number, y: number, z: number, color: number, collide = true, rough = 0.7, metal = 0.2) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.pbr(color, rough, metal));
    m.position.set(x, y + h / 2, z); m.castShadow = true; m.receiveShadow = true; this.group.add(m);
    if (collide) this.addCollider({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, h: y + h });
    return m;
  }
  private neon(w: number, h: number, d: number, x: number, y: number, z: number, color: number, boost = 1.6) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.neonMat(color, boost)); m.position.set(x, y + h / 2, z); this.group.add(m); return m;
  }
  private signPlane(text: number | typeof BRANDS[number], w: number, x: number, y: number, z: number, ry: number) {
    const b = typeof text === 'number' ? BRANDS[text] : text; const mat = new THREE.MeshBasicMaterial({ map: makeSignTexture(b), side: THREE.DoubleSide }); this.signMats.push(mat);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), mat); m.position.set(x, y, z); m.rotation.y = ry; this.group.add(m); return m;
  }

  private buildLandmark(type: string, cx: number, cz: number) {
    const g = this.group;
    switch (type) {
      case 'tower': {
        this.fbox(58, 6, 58, cx, 0, cz, 0x3a4a5c); this.fbox(54, 10, 54, cx, 6, cz, 0x2c3a4a);
        this.fbox(30, 150, 30, cx, 16, cz, 0x4a86a8); this.fbox(25, 40, 25, cx, 166, cz, 0x3f7a9c); this.fbox(18, 24, 18, cx, 206, cz, 0x3a6e90);
        for (let y = 30; y < 200; y += 34) this.neon(30.6, 0.7, 30.6, cx, y, cz, 0x19e3ff, 1.4);
        this.neon(19, 2.5, 19, cx, 228, cz, 0x19e3ff, 2.2);
        const mast = this.plain(1.2, 46, 1.2, cx, 230, cz, 0xcfd6dc, false, 0.4, 0.8); void mast;
        this.neon(1.6, 1.6, 1.6, cx, 275, cz, 0xff2a2a, 2.4);
        for (const sx of [-1, 1]) { this.plain(1.8, 14, 1.8, cx + sx * 24, 0, cz + 28.5, 0xcfd6dc, false, 0.3, 0.7); }
        this.plain(54, 0.7, 6, cx, 14, cz + 30, 0x20262e, false); this.neon(54, 0.3, 0.4, cx, 14.4, cz + 33, 0x19e3ff, 1.8);
        this.signPlane({ text: 'GLASSLINE', sub: 'HOLDINGS - TOWER ONE', c1: '#19e3ff', c2: '#ffffff' }, 22, cx, 11, cz + 29.3, 0);
        break;
      }
      case 'estate': {
        const W = 56; const lawnMat = new THREE.MeshStandardMaterial({ color: 0x2f7a46, roughness: 1 });
        const lawn = new THREE.Mesh(new THREE.PlaneGeometry(W, W), lawnMat); lawn.rotation.x = -Math.PI / 2; lawn.position.set(cx, 0.13, cz); lawn.receiveShadow = true; g.add(lawn);
        const wallC = 0xb4aa98;
        this.plain(W, 2.2, 0.8, cx, 0, cz - W / 2, wallC, true, 0.9, 0); this.plain(W, 2.2, 0.8, cx, 0, cz + W / 2, wallC, true, 0.9, 0);
        this.plain(0.8, 2.2, W, cx - W / 2, 0, cz, wallC, true, 0.9, 0); this.plain(0.8, 2.2, W, cx + W / 2, 0, cz, wallC, true, 0.9, 0);
        const bars = new InstanceBatch(pcyl(0.04, 0.04, 1.3, 5, 0, 0, 0, 0x1a1c20), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.8, roughness: 0.4 }), { name: 'fence' });
        for (let q = -W / 2; q <= W / 2; q += 1.1) { bars.addAt(cx + q, 2.2, cz - W / 2); bars.addAt(cx + q, 2.2, cz + W / 2); bars.addAt(cx - W / 2, 2.2, cz + q); bars.addAt(cx + W / 2, 2.2, cz + q); }
        bars.build(g);
        for (const sx of [-1, 1]) this.plain(1.4, 3.6, 1.4, cx + sx * 4, 0, cz + W / 2, 0x8a8070, false, 0.9, 0);
        this.fbox(26, 11, 16, cx, 0, cz - 4, 0xd8cdb4); this.fbox(10, 14, 9, cx + 10, 0, cz + 5, 0xd2c6ac); this.fbox(10, 8, 9, cx - 11, 0, cz + 5, 0xd2c6ac);
        const roofMat = this.pbr(0x5a3a30, 0.8, 0.1); const roof = new THREE.Mesh(new THREE.ConeGeometry(18.5, 5.5, 4), roofMat); roof.rotation.y = Math.PI / 4; roof.position.set(cx, 11 + 2.7, cz - 4); roof.scale.set(1.12, 1, 0.78); roof.castShadow = true; g.add(roof);
        const roof2 = new THREE.Mesh(new THREE.ConeGeometry(8.2, 4.5, 4), roofMat); roof2.rotation.y = Math.PI / 4; roof2.position.set(cx + 10, 14 + 2.2, cz + 5); roof2.castShadow = true; g.add(roof2);
        for (let q = -2; q <= 2; q++) this.plain(0.7, 6, 0.7, cx + q * 3, 0, cz + 5.2, 0xf0e8d8, false, 0.5, 0);
        this.plain(14, 0.5, 3, cx, 6, cz + 5.5, 0xf0e8d8, false);
        this.neon(26, 0.5, 16.4, cx, 11, cz - 4, 0xffb020, 1.3);
        const fountain = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.2, 0.7, 20), this.pbr(0xc8c2b4, 0.7, 0)); fountain.position.set(cx - 10, 0.5, cz + 16); g.add(fountain);
        const fw = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.7, 0.1, 20), new THREE.MeshStandardMaterial({ color: 0x1a5a6a, roughness: 0.05, metalness: 0.2 })); fw.position.set(cx - 10, 0.86, cz + 16); g.add(fw);
        this.plain(1.6, 2.4, 1.6, cx - 10, 0.8, cz + 16, 0xc8c2b4, false);
        break;
      }
      case 'garage': {
        this.fbox(40, 7, 24, cx, 0, cz, 0x8a5e4a);
        for (let q = -1; q <= 1; q++) { this.plain(8, 4.6, 0.3, cx + q * 11, 0, cz + 12.1, 0x2a2c34, false, 0.5, 0.6); this.neon(7.4, 0.25, 0.1, cx + q * 11, 4.7, cz + 12.3, 0xff7a1a, 1.8); }
        this.signPlane({ text: 'RUSTJAW GARAGE', sub: 'TUNING - NO QUESTIONS', c1: '#ff7a1a', c2: '#ffd34a' }, 16, cx, 9, cz + 12.2, 0);
        const tyre = new InstanceBatch(new THREE.TorusGeometry(0.42, 0.18, 8, 14).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.95 }), { cast: true, name: 'tyres' });
        for (let s = 0; s < 4; s++) for (let t = 0; t < 4; t++) tyre.addAt(cx + 24 + (s % 2) * 1.1, 0.2 + t * 0.36, cz + 18 + Math.floor(s / 2) * 1.1);
        tyre.build(g);
        const drum = new InstanceBatch(pcyl(0.35, 0.35, 0.9, 10, 0, 0, 0, 0x2a5f8a), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.6, roughness: 0.5 }), { cast: true, name: 'drums' });
        for (let q = 0; q < 5; q++) drum.addAt(cx - 22 + (q % 3) * 0.9, 0, cz + 14 + Math.floor(q / 3) * 0.9);
        drum.build(g);
        this.plain(6, 3, 6, cx + 24, 0, cz + 20 - 12, 0x6a4a3a);
        break;
      }
      case 'loft': {
        this.fbox(30, 34, 30, cx, 0, cz, 0x806c76);
        this.plain(8, 3, 6, cx - 8, 34, cz - 6, 0x5a5560, false); this.plain(3.4, 2.2, 3.4, cx + 8, 34, cz + 6, 0x5a5560, false);
        this.neon(8, 2, 0.4, cx, 20, cz + 15.3, 0xff3fb4, 2.0);
        for (let q = 0; q < 5; q++) { this.plain(3.2, 0.12, 1.1, cx + 15.6, 6 + q * 5.6, cz - 6 + (q % 2) * 5, 0x30343c, false); }
        this.signPlane({ text: 'LOFT 9', sub: 'STUDIOS - CHEAP RENT', c1: '#ff3fb4', c2: '#19e3ff' }, 9, cx, 25, cz + 15.2, 0);
        break;
      }
      case 'shop': {
        this.fbox(40, 8, 24, cx, 0, cz, 0x6a6a90);
        this.signPlane(0, 14, cx, 10.4, cz + 12.2, 0);
        this.neon(18, 0.5, 0.4, cx, 12.5, cz + 12.3, 0x19e3ff, 1.8);
        for (let q = -2; q <= 2; q++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.9, 10), this.neonMat(0xff2a2a, 1.8)); l.position.set(cx + q * 3.4, 4.1, cz + 13.4); g.add(l); }
        this.plain(30, 0.2, 2.4, cx, 4.5, cz + 13.2, 0x8a1c1c, false);
        for (let q = 0; q < 6; q++) { const st = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.65, 8), this.pbr(0x3a2e28, 0.8, 0)); st.position.set(cx - 7 + q * 2.8, 0.45, cz + 15); g.add(st); }
        break;
      }
      case 'scrap': {
        const cols = [0x8a3b2a, 0x2a5f8a, 0x7a6a2a, 0x3a7a4a];
        for (let q = 0; q < 6; q++) {
          const m = this.plain(12, 3, 5, cx - 18 + (q % 3) * 18, q > 2 ? 3 : 0, cz - 12 + (q > 2 ? 0 : 20), cols[q % 4], true, 0.65, 0.5);
          void m;
        }
        this.plain(50, 3, 0.5, cx, 0, cz + 28, 0x585a66, true, 0.7, 0.6); this.plain(50, 3, 0.5, cx, 0, cz - 28, 0x585a66, true, 0.7, 0.6);
        this.signPlane({ text: 'CINDER YARD', sub: 'SCRAP - SALVAGE - SWAP', c1: '#ffb020', c2: '#ffffff' }, 10, cx, 5.4, cz - 28.4, Math.PI);
        const pile = new InstanceBatch(rockGeo(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.5 }), { cast: true, name: 'junk' });
        for (let q = 0; q < 14; q++) pile.addAt(cx - 20 + Math.random() * 40, 0.4, cz + 4 + Math.random() * 8, 1.6, 1.4, 1.6, Math.random() * 6);
        pile.build(g);
        break;
      }
      case 'precinct': {
        this.fbox(44, 16, 40, cx, 0, cz, 0x6a88c0); this.neon(44.4, 1, 40.4, cx, 16, cz, 0x2a8cff, 1.8);
        this.signPlane({ text: 'NOVA WATCH', sub: 'PRECINCT 1 - CITY GUARD', c1: '#2a8cff', c2: '#ffffff' }, 14, cx, 11, cz + 20.3, 0);
        for (let q = 0; q < 4; q++) this.plain(0.8, 6, 0.8, cx - 5 + q * 3.3, 0, cz + 21.5, 0xe6e8ee, false, 0.5, 0);
        for (let q = 0; q < 3; q++) this.plain(14 - q * 2, 0.2, 2.5 - q * 0.4, cx, q * 0.2, cz + 22 + q * 0.4, 0xb8bcc6, false);
        for (const sx of [-1, 1]) this.plain(0.2, 11, 0.2, cx + sx * 20, 0, cz + 22, 0xcfd6dc, false, 0.3, 0.8);
        break;
      }
      case 'plaza': {
        this.plain(10, 5, 6, cx, 0, cz, 0x4a8a64, true, 0.6, 0.2);
        const glass = new THREE.Mesh(new THREE.BoxGeometry(11, 0.2, 7), new THREE.MeshStandardMaterial({ color: 0x4f9ad0, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.55 })); glass.position.set(cx, 5.2, cz); g.add(glass);
        this.neon(8, 3, 0.4, cx, 1, cz + 3.3, 0x7dff5a, 1.8); this.neon(10, 0.6, 6.4, cx, 5.4, cz, 0x7dff5a, 1.8);
        this.signPlane({ text: 'NOVA METRO', sub: 'LINE 3 - ORBITAL EXPRESS', c1: '#7dff5a', c2: '#ffffff' }, 8, cx, 7.2, cz + 3.4, 0);
        for (let q = 0; q < 8; q++) this.plain(1.2, 0.08, 1.2, cx - 6 + q * 1.7, 0.05, cz + 7, 0x2a2e34, false);
        break;
      }
      case 'foundry': {
        this.fbox(50, 14, 40, cx, 0, cz, 0x8a6a56);
        for (const dx of [-14, 14]) {
          const c = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.6, 50, 12), this.pbr(0x5a4638, 0.85, 0.2)); c.position.set(cx + dx, 25, cz); c.castShadow = true; g.add(c);
          this.addCollider({ minX: cx + dx - 3, maxX: cx + dx + 3, minZ: cz - 3, maxZ: cz + 3, h: 50 }); this.neon(6.4, 1.2, 6.4, cx + dx, 49.5, cz, 0xff7a1a, 2.4);
        }
        for (let q = 0; q < 4; q++) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 40, 8), this.pbr(0x6a6e76, 0.4, 0.8)); p.rotation.z = Math.PI / 2; p.position.set(cx, 4 + q * 2.2, cz + 20.8); g.add(p); }
        this.signPlane({ text: 'IRONBELL FOUNDRY', sub: 'HEAVY METAL SINCE 2061', c1: '#ff7a1a', c2: '#ffd34a' }, 16, cx, 11, cz + 20.3, 0);
        break;
      }
      case 'depot': {
        this.fbox(36, 8, 22, cx - 8, 0, cz - 10, 0x6a756a); this.fbox(20, 6, 14, cx + 14, 0, cz + 14, 0x747a70);
        for (const sx of [-1, 1]) this.plain(60, 2.6, 0.6, cx, 0, cz + sx * 30, 0x585862, true, 0.5, 0.7);
        this.neon(8, 1, 0.4, cx - 8, 9, cz + 1.3, 0xff2a2a, 2.0);
        const cc = [0xa83a2a, 0x2a6aa8, 0xc8a02a, 0x3a8a4a];
        for (let q = 0; q < 8; q++) this.plain(6, 2.6, 2.4, cx - 22 + (q % 4) * 6.4, q > 3 ? 2.6 : 0, cz + 22, cc[q % 4], false, 0.55, 0.6);
        const dish = new THREE.Group(); dish.position.set(cx + 14, 6, cz + 14);
        const bowl = new THREE.Mesh(new THREE.SphereGeometry(4, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), new THREE.MeshStandardMaterial({ color: 0x9a9aaa, side: THREE.DoubleSide, roughness: 0.3, metalness: 0.8 }));
        bowl.rotation.x = -Math.PI / 3; bowl.position.y = 4; dish.add(bowl); g.add(dish); this.radarDishes.push(dish);
        break;
      }
      case 'skyhook': {
        this.fbox(40, 12, 40, cx, 0, cz, 0x6a88b0); this.neon(40.4, 0.8, 40.4, cx, 12, cz, 0x7fe8ff, 2.0);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(14, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8fd0ff, roughness: 0.04, metalness: 0.7, transparent: true, opacity: 0.5 }));
        dome.position.set(cx - 8, 12, cz + 20); g.add(dome);
        for (let q = 0; q < 3; q++) this.neon(7 - q * 1.6, 0.6, 7 - q * 1.6, cx, 12.8 + q * 0.8, cz, 0x7fe8ff, 2.2 + q * 0.2);
        this.addCollider({ minX: cx - 3, maxX: cx + 3, minZ: cz - 3, maxZ: cz + 3, h: 800 });
        this.signPlane({ text: 'SKYHOOK', sub: 'TERMINAL - ORBIT GATE A', c1: '#7fe8ff', c2: '#ffffff' }, 16, cx, 9, cz + 20.3, 0);
        break;
      }
      case 'park': case 'pierpark': {
        if (type === 'pierpark') break;
        const pond = new THREE.Mesh(new THREE.CircleGeometry(12, 28), new THREE.MeshStandardMaterial({ color: 0x1a6a78, roughness: 0.04, metalness: 0.1 })); pond.rotation.x = -Math.PI / 2; pond.position.set(cx, 0.15, cz); g.add(pond);
        const ring = new THREE.Mesh(new THREE.RingGeometry(12, 13.2, 28), this.pbr(0x9a948a, 0.8, 0)); ring.rotation.x = -Math.PI / 2; ring.position.set(cx, 0.16, cz); g.add(ring);
        for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(3, 26), this.pbr(0xb8ae9a, 0.9, 0)); p.rotation.x = -Math.PI / 2; p.rotation.z = a; p.position.set(cx + Math.sin(a) * 26, 0.15, cz + Math.cos(a) * 26); g.add(p); }
        break;
      }
    }
  }

  private buildDreadnought() {
    const d = this.dreadnought;
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2e38, roughness: 0.4, metalness: 0.85 });
    const hull = new THREE.Mesh(new THREE.BoxGeometry(46, 12, 150), dark); d.add(hull);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(23, 60, 4), dark); nose.rotation.x = Math.PI / 2; nose.rotation.z = Math.PI / 4; nose.position.z = 105; d.add(nose);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(18, 14, 30), dark); bridge.position.set(0, 12, -30); d.add(bridge);
    for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.BoxGeometry(50, 3, 60), dark); w.position.set(s * 40, -2, -30); w.rotation.z = s * 0.1; d.add(w); }
    const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.16, 0.16).multiplyScalar(2.2) });
    for (let q = 0; q < 6; q++) { const l = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), glowMat); l.position.set(q % 2 ? 10 : -10, 7, -60 + q * 24); d.add(l); }
    const eng = new THREE.Mesh(new THREE.BoxGeometry(30, 6, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.42, 0.16).multiplyScalar(2.6) })); eng.position.set(0, 0, -76); d.add(eng);
    d.position.set(-520, 120, 440); d.rotation.y = 0.6;
  }

  update(night: number, t: number, cam?: THREE.Vector3, propDist = 250, rain = 0) {
    this.shared.night.value = night; this.shared.time.value = t;
    const lamp = 0.18 + 0.82 * night; this.shared.lamp.value = lamp;
    this.lampMat.color.setRGB(1 * lamp * 2.2, 0.85 * lamp * 2.2, 0.62 * lamp * 2.2);
    const sg = 0.4 + 0.9 * night; for (const m of this.signMats) m.color.setScalar(sg);
    for (const n of this.neonMats) n.m.color.copy(n.base).multiplyScalar(0.45 + 1.2 * night);
    this.coneMat.uniforms.uInt.value = clamp(night * 0.9 + rain * 0.7, 0, 1.2);
    this.beaconMat.color.setRGB(1, 0.15, 0.1).multiplyScalar(0.5 + 2.5 * (Math.sin(t * 3) > 0.2 ? 1 : 0.15) * (0.4 + night));
    for (const m of this.shopGlow) { const sm = m as THREE.MeshStandardMaterial; sm.emissiveIntensity = 0.26 + 0.4 * night; }
    this.ring.rotation.y = t * 0.03;
    this.dreadnought.position.y = 120 + Math.sin(t * 0.4) * 2.5;
    for (const r of this.radarDishes) r.rotation.y = t * 0.8;
    if (this.waterMat) { this.foam.position.z = HALF + 10 + 77 + Math.sin(t * 0.6) * 1.2; (this.foam.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.25 * Math.sin(t * 0.6); }
    if (this.boatMesh) { // gentle bobbing
      const q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
      this.boats.forEach((b, i) => { e.set(Math.sin(t * 0.9 + b.ph) * 0.03, Math.sin(b.ph) * 0.4 + 0.2, Math.sin(t * 0.7 + b.ph * 2) * 0.04); q.setFromEuler(e); p.copy(b.base); p.y += Math.sin(t * 0.8 + b.ph) * 0.12; this.boatMesh!.setMatrixAt(i, b.m.compose(p, q, s)); });
      this.boatMesh.instanceMatrix.needsUpdate = true;
    }
    // traffic-light cycle (shared with the traffic AI and pedestrians via game/signals.ts)
    const ph = phaseOf(sigClock());
    if (this.lightDiscs && ph !== this.lightPhase) {
      this.lightPhase = ph; const c = new THREE.Color(); const D = this.lightDiscs; const state = [0, 1, 2, 1][ph]; // 0 axis0 green,1 amber,2 axis1 green
      for (let i = 0; i < this.lightMeta.length; i++) {
        const meta = this.lightMeta[i]; const off = ((meta.phase * 0) | 0);
        const ax = meta.axis === 0 ? (ph === 0 ? 'g' : ph === 1 ? 'y' : 'r') : (ph === 2 ? 'g' : ph === 3 ? 'y' : 'r'); void state; void off;
        const lit = ax === 'r' ? 0 : ax === 'y' ? 1 : 2; // slot 0=red top, 1=amber, 2=green
        if (meta.slot === lit) c.setRGB(ax === 'r' ? 4 : ax === 'y' ? 4 : 0.3, ax === 'r' ? 0.15 : ax === 'y' ? 2.6 : 3.6, ax === 'g' ? 1.0 : 0.1); else c.setRGB(0.03, 0.03, 0.035);
        D.setColorAt(i, c);
      }
      D.instanceColor!.needsUpdate = true;
    }
    if (this.ambient && cam) { const dt = this._lastT ? Math.min(0.1, t - this._lastT) : 0.016; this.ambient.update(t, dt, night, cam); }
    this._lastT = t;
    if (cam) for (const b of this.detail) b.cull(cam, propDist);
  }

  // ---------- collision ----------
  /** `skipThin` ignores props; pass `lensY` together with it to still respect props whose vertical range contains that height (camera lens). */
  collideCircle(x: number, z: number, r: number, skipThin = false, lensY?: number, mode = 0): CollideResult {   // mode: 0 = everything, 1 = buildings only, 2 = props only
    let nx = 0, nz = 0, hit = false;
    const bi = blockIdx(x), bj = blockIdx(z);
    for (let i = Math.max(0, bi - 1); i <= Math.min(NBLOCKS - 1, bi + 1); i++) for (let j = Math.max(0, bj - 1); j <= Math.min(NBLOCKS - 1, bj + 1); j++) {
      const list = this.colliders[i * NBLOCKS + j];
      for (let q = 0; q < list.length; q++) {
        const a = list[q]; if (mode === 1 && a.thin) continue; if (mode === 2 && !a.thin) continue; if (a.thin) { if (skipThin && (lensY === undefined || lensY > a.h + 0.3 || lensY < (a.y0 ?? 0) - 0.3)) continue; if (!skipThin && lensY !== undefined && (lensY > a.h + 0.3 || lensY < (a.y0 ?? 0) - 0.3)) continue; }
        const cx = x < a.minX ? a.minX : x > a.maxX ? a.maxX : x;
        const cz = z < a.minZ ? a.minZ : z > a.maxZ ? a.maxZ : z;
        const dx = x - cx, dz = z - cz; const d2 = dx * dx + dz * dz;
        if (d2 < r * r) {
          hit = true;
          if (d2 > 1e-8) { const d = Math.sqrt(d2); const p = r - d; x += (dx / d) * p; z += (dz / d) * p; nx += dx / d; nz += dz / d; }
          else {
            const l = x - a.minX, rr = a.maxX - x, t = z - a.minZ, b = a.maxZ - z; const m = Math.min(l, rr, t, b);
            if (m === l) { x = a.minX - r; nx -= 1; } else if (m === rr) { x = a.maxX + r; nx += 1; } else if (m === t) { z = a.minZ - r; nz -= 1; } else { z = a.maxZ + r; nz += 1; }
          }
        }
      }
    }
    const lim = WORLD_LIMIT;
    if (x < -lim) { x = -lim; hit = true; nx += 1; } else if (x > lim) { x = lim; hit = true; nx -= 1; }
    if (z < -lim) { z = -lim; hit = true; nz += 1; } else if (z > Z_LIMIT_SOUTH) { z = Z_LIMIT_SOUTH; hit = true; nz -= 1; }
    const l = Math.hypot(nx, nz) || 1;
    RES.x = x; RES.z = z; RES.nx = nx / l; RES.nz = nz / l; RES.hit = hit;
    return RES;
  }

  /** true if any BUILDING box is within r (2D) of the point: cheap pre-check so open streets skip the camera fan */
  anyWithin(x: number, z: number, r: number): boolean {
    const bi = blockIdx(x), bj = blockIdx(z);
    for (let i = Math.max(0, bi - 1); i <= Math.min(NBLOCKS - 1, bi + 1); i++) for (let j = Math.max(0, bj - 1); j <= Math.min(NBLOCKS - 1, bj + 1); j++) {
      const list = this.colliders[i * NBLOCKS + j];
      for (let q = 0; q < list.length; q++) { const a = list[q]; if (a.thin) continue; const cx = x < a.minX ? a.minX : x > a.maxX ? a.maxX : x, cz = z < a.minZ ? a.minZ : z > a.maxZ ? a.maxZ : z; if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < r * r) return true; }
    }
    return false;
  }
  /** Kind of the last obstacle returned by rayHitShot ('building' or a PropKind). */
  shotKind: PropKind | 'building' | null = null;
  /** Horizontal face normal of the last rayHit / rayHitShot building hit (0,0 when the ray started inside the box or hit a prop). */
  hitNX = 0; hitNZ = 0;
  /** Props near (x,z) (3x3 collider cells), de-duplicated; the returned array is reused. */
  private _near: AABB[] = []; private psN = 0;
  nearProps(x: number, z: number): AABB[] {
    const out = this._near; out.length = 0; this.psN++;
    const bi = blockIdx(x), bj = blockIdx(z);
    for (let i = Math.max(0, bi - 1); i <= Math.min(NBLOCKS - 1, bi + 1); i++) for (let j = Math.max(0, bj - 1); j <= Math.min(NBLOCKS - 1, bj + 1); j++) {
      const list = this.colliders[i * NBLOCKS + j];
      for (let q = 0; q < list.length; q++) { const a = list[q]; if (!a.thin || a.ps === this.psN) continue; a.ps = this.psN; out.push(a); }
    }
    return out;
  }

  /** Distance along ray (ox,oy,oz)+t*(dx,dy,dz) to the first BUILDING hit (camera / sight rays: props are ignored), or Infinity. dx,dz need not be normalised in 2D. */
  rayHit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): number {
    return this.ray(ox, oy, oz, dx, dy, dz, maxT, false);
  }
  /** Bullet ray: buildings AND props (poles, signs, trees, barriers, hydrants, bins, benches, billboards) stop it. Sets `shotKind`. */
  rayHitShot(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): number {
    return this.ray(ox, oy, oz, dx, dy, dz, maxT, true);
  }

  private ray(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number, props: boolean): number {
    this.stampN++;
    let best = Infinity; let bestA: AABB | null = null; let bnx = 0, bnz = 0;
    const step = 20;
    for (let t = 0; t <= maxT + step; t += step) {
      const px = ox + dx * Math.min(t, maxT), pz = oz + dz * Math.min(t, maxT);
      const bi = blockIdx(px), bj = blockIdx(pz);
      for (let i = Math.max(0, bi - 1); i <= Math.min(NBLOCKS - 1, bi + 1); i++) for (let j = Math.max(0, bj - 1); j <= Math.min(NBLOCKS - 1, bj + 1); j++) {
        const key = i * NBLOCKS + j;
        if (this.stamp[key] === this.stampN) continue; this.stamp[key] = this.stampN;
        const list = this.colliders[key];
        for (let q = 0; q < list.length; q++) {
          const a = list[q]; if (a.thin && !props) continue;
          let t0 = 0, t1 = maxT, lnx = 0, lnz = 0;
          if (Math.abs(dx) < 1e-9) { if (ox < a.minX || ox > a.maxX) continue; } else {
            let ta = (a.minX - ox) / dx, tb = (a.maxX - ox) / dx; if (ta > tb) { const s = ta; ta = tb; tb = s; }
            if (ta > t0) { t0 = ta; lnx = dx > 0 ? -1 : 1; lnz = 0; } t1 = Math.min(t1, tb);
          }
          if (Math.abs(dz) < 1e-9) { if (oz < a.minZ || oz > a.maxZ) continue; } else {
            let ta = (a.minZ - oz) / dz, tb = (a.maxZ - oz) / dz; if (ta > tb) { const s = ta; ta = tb; tb = s; }
            if (ta > t0) { t0 = ta; lnx = 0; lnz = dz > 0 ? -1 : 1; } t1 = Math.min(t1, tb);
          }
          if (t0 > t1 || t1 < 0) continue;
          if (a.thin) { // prop: the ray must be inside the vertical range [y0,h] somewhere along its footprint crossing
            const lo = a.y0 ?? 0; let tl = t0, th = t1;
            if (Math.abs(dy) > 1e-9) { let ta = (lo - oy) / dy, tb = (a.h - oy) / dy; if (ta > tb) { const s = ta; ta = tb; tb = s; } tl = Math.max(tl, ta); th = Math.min(th, tb); } else if (oy < lo || oy > a.h) continue;
            if (tl > th) continue; if (tl < best) { best = tl; bestA = a; bnx = 0; bnz = 0; } continue;
          }
          const y = oy + dy * t0;
          if (y > a.h || y < 0) { if (dy < 0 && oy > a.h) { /* descending onto roof */ const tr = (a.h - oy) / dy; if (tr >= t0 && tr <= t1 && tr < best) { best = tr; bestA = a; bnx = 0; bnz = 0; } } continue; }
          if (t0 < best) { best = t0; bestA = a; bnx = lnx; bnz = lnz; }
        }
      }
    }
    this.hitNX = bnx; this.hitNZ = bnz;
    if (props) this.shotKind = best <= maxT && bestA ? (bestA.kind ?? 'building') : null;
    return best <= maxT ? best : Infinity;
  }

  isOnRoad(x: number, z: number) {
    return Math.abs(x - snapLine(x)) < ROAD_W / 2 || Math.abs(z - snapLine(z)) < ROAD_W / 2;
  }
}

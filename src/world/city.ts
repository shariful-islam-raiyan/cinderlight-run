import * as THREE from 'three';
import { BLOCK, HALF, NBLOCKS, NLINES, ROAD_W, WORLD_LIMIT, lineCoord, snapLine } from '../config';
import { mulberry32, clamp } from '../util';
import story from '../data/story.json';
import { InstanceBatch } from './instancing';
import { LodProp, type LodPart } from './lodbatch';
import { AmbientLife } from './ambient';
import { phaseOf, sigClock } from '../game/signals';
import { blobGeometry, blobMaterial, BILLBOARD_TAGS, BRANDS, Shared, makeAsphalt, makePaintWear, makeBillboardTexture, makeGrass, makePavers, makeSand, makeShared, makeSignTexture, makeWaterNormal, patchFacade, patchFoliage, patchWater, patchWet } from './materials';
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

/**
 * Island district map (the road grid and every mission POI stay exactly where they were;
 * only what each neighbourhood IS has been redesigned):
 *  glass   = downtown tower core around Glassline Tower / the precinct
 *  lowrail = old town (west): low brick, tight lots, alleys, lanterns
 *  pier    = beachfront (south shore): pastel hotels, boardwalk, ferris wheel
 *  ironbell= east port & works: warehouses, containers, quay cranes
 *  halberd = west port yards (south-west): depots, silos, container stacks
 *  skyhook = north-east terminal quarter
 *  mixed   = residential rows (north + south-east): houses, gardens, pitched roofs
 */
export function districtAt(x: number, z: number): District {
  if (z > 400 && x > -380 && x < 300) return 'pier';
  if (x > 320 && z < -320) return 'skyhook';
  if (x < -260 && z > 200) return 'halberd';
  if (x > 300 && z > -80) return 'ironbell';
  const dx = (x - 60) / 310, dz = (z + 20) / 290;
  if (dx * dx + dz * dz < 1) return 'glass';
  if (x < -140 && z < 240) return 'lowrail';
  return 'mixed';
}
export const DISTRICT_NAMES: Record<District, string> = {
  glass: 'Glass Mile · Downtown', lowrail: 'Lowrail · Old Town', ironbell: 'Ironbell · Port & Works',
  halberd: 'Halberd Yards · West Port', skyhook: 'Skyhook Terminal', pier: 'Pier Nine · Beachfront',
  mixed: 'Marlowe Rows · Residential',
};
/** Authored park / plaza / hill blocks (block centres) so green space clusters into places, not noise. */
const PARK_BLOCKS: [number, number][] = [
  [-440, -120], [-360, -120],   // Kestrel Hill viewpoint park (old-town edge)
  [200, -440], [280, -440],      // north residential gardens
  [-120, 120],                   // downtown plaza (fountain + sculpture)
  [360, 440],                    // south-east residential green
  [120, 600],                    // ferris-wheel green on the beachfront
  [-520, 120],                   // west pocket park by Cinder Yard
];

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
  { type: 'hospital', x: 40, z: -200, poi: 'hospital' },
  { type: 'university', x: -40, z: -520, poi: 'university' },
  { type: 'foodstreet', x: -280, z: -40, poi: 'foodstreet' },
  { type: 'market', x: -360, z: 40, poi: 'market' },
];
/** Civic places a real town needs, labelled in-world (sprites + signs) and on the minimap.
 *  Pure dressing on reserved blocks: no mission, save or POI data changes. */
export const CIVIC: { id: string; name: string; short: string; icon: string; x: number; z: number; color: string }[] = [
  { id: 'hospital', name: 'St Cinder Hospital', short: 'HOSPITAL', icon: '+', x: 40, z: -200, color: '#ff4040' },
  { id: 'university', name: 'Cinderlight University', short: 'UNIVERSITY', icon: 'U', x: -40, z: -520, color: '#ffd34a' },
  { id: 'foodstreet', name: 'Lowrail Food Street', short: 'FOOD ST', icon: 'F', x: -280, z: -40, color: '#ff9a3a' },
  { id: 'market', name: 'Lowrail Market', short: 'MARKET', icon: 'M', x: -360, z: 40, color: '#7dff5a' },
  { id: 'police', name: 'Nova Watch Police Station', short: 'POLICE', icon: 'P', x: -40, z: -40, color: '#4a9aff' },
  { id: 'park', name: 'Oasis Gardens Park', short: 'PARK', icon: 'T', x: -120, z: 520, color: '#4ad67a' },
  { id: 'beach', name: 'Pier Nine Beach', short: 'BEACH', icon: 'B', x: -120, z: 672, color: '#ffd98a' },
  { id: 'port', name: 'Ironbell Port', short: 'PORT', icon: 'A', x: 684, z: 120, color: '#ff7a1a' },
  { id: 'terminal', name: 'Skyhook Terminal', short: 'TERMINAL', icon: 'S', x: 520, z: -520, color: '#7fe8ff' },
];

function labelSprite(text: string, color = '#7ff') {
  const c = document.createElement('canvas'); c.width = 640; c.height = 112;
  const g = c.getContext('2d')!;
  g.beginPath(); g.roundRect(10, 14, 620, 84, 42);
  g.fillStyle = 'rgba(8,22,38,.78)'; g.fill();
  g.lineWidth = 5; g.strokeStyle = color; g.stroke();
  g.beginPath(); g.arc(58, 56, 17, 0, 7); g.fillStyle = color; g.fill();
  g.font = '800 44px "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.fillText(text.toUpperCase(), 340, 58, 520);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: 0.9 });
  const s = new THREE.Sprite(m); s.scale.set(30, 5.25, 1);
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
  /** animated island landmarks (ferris wheel + lighthouse beam), driven from update() */
  private wheel: THREE.Group | null = null;
  private wheelCabins: THREE.InstancedMesh | null = null;
  private beam: THREE.Group | null = null;
  /** lots left empty by the building pass, dressed per district (gardens / container yards) */
  private emptyLots: { x: number; z: number; d: District }[] = [];
  /** user-uploaded model groups (distance-culled) + crowd animation mixers */
  private userGroups: { obj: THREE.Object3D; x: number; z: number; r: number }[] = [];
  private userMixers: { mixer: THREE.AnimationMixer; x: number; z: number }[] = [];
  userModelReport: string[] = [];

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
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2 + 16, HALF * 2 + 16), roadMat);
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; g.add(ground);
    // (the old flat "outer land" plane is gone: buildCoast now wraps the city in an island
    //  landmass with a shoreline on every side, surrounded by open water)

    // ---- sidewalks / parks ----
    const parkBlocks = new Set<number>();
    for (const l of LANDMARKS) if (l.type === 'park' || l.type === 'pierpark') parkBlocks.add(blockIdx(l.x) * NBLOCKS + blockIdx(l.z));
    const reserved = new Set<number>();
    for (const l of LANDMARKS) reserved.add(blockIdx(l.x) * NBLOCKS + blockIdx(l.z));
    for (const [px, pz] of PARK_BLOCKS) { const k = blockIdx(px) * NBLOCKS + blockIdx(pz); if (!reserved.has(k)) parkBlocks.add(k); }
    const parkChance: Record<District, number> = { glass: 0.05, lowrail: 0.07, ironbell: 0.02, halberd: 0.02, skyhook: 0.08, pier: 0.6, mixed: 0.16 };
    for (let i = 0; i < NBLOCKS; i++) for (let j = 0; j < NBLOCKS; j++) {
      const k = i * NBLOCKS + j;
      if (reserved.has(k) || parkBlocks.has(k)) continue;
      if (rng() < parkChance[districtAt(blockCenter(i), blockCenter(j))]) parkBlocks.add(k);
    }
    const bw = BLOCK - ROAD_W;
    const swGeo = new THREE.BoxGeometry(bw, 0.12, bw); swGeo.translate(0, 0.06, 0);
    { const uv = swGeo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * bw / 4, uv.getY(i) * bw / 4); }
    const swMat = new THREE.MeshStandardMaterial({ map: pav.map, normalMap: pav.normalMap, roughness: 0.85, color: 0xb4b4b8 }); patchWet(swMat, sh, { puddles: false, strength: 0.8 });
    const grMat = new THREE.MeshStandardMaterial({ map: gra.map, normalMap: gra.normalMap, roughness: 1, color: 0xcfe8c0 }); patchWet(grMat, sh, { puddles: false, strength: 0.4 });
    const swB = new InstanceBatch(swGeo, swMat, { receive: true, name: 'sidewalk' }); const grB = new InstanceBatch(swGeo.clone(), grMat, { receive: true, name: 'lawn' });
    // pavement tint is a district cue you read at street level: cool stone downtown, warm
    // cobble in the old town, stained concrete in the ports, pale boardwalk at the beach
    const swTint: Record<District, [number, number, number]> = {
      glass: [0.78, 0.86, 1.0], lowrail: [1.05, 0.88, 0.72], ironbell: [0.96, 0.84, 0.72], halberd: [0.82, 0.92, 0.8],
      skyhook: [0.82, 0.78, 1.05], pier: [1.1, 0.94, 0.72], mixed: [0.86, 1.0, 0.78],
    };
    for (let i = 0; i < NBLOCKS; i++) for (let j = 0; j < NBLOCKS; j++) {
      const k = i * NBLOCKS + j; m4.makeTranslation(blockCenter(i), 0, blockCenter(j));
      if (parkBlocks.has(k)) { col.setRGB(0.85 + rng() * 0.3, 1, 0.8 + rng() * 0.25); grB.add(m4, col); }
      else { const t = swTint[districtAt(blockCenter(i), blockCenter(j))]; const v = 0.85 + rng() * 0.25; col.setRGB(t[0] * v, t[1] * v, t[2] * v); swB.add(m4, col); }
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
    // chamfered-corner footprint: buildings stop reading as plain slabs, facade faces stay flat
    const chamferGeo = (cut = 0.09) => { const sh = new THREE.Shape(); const a=0.5, c=cut;
      sh.moveTo(-a+c,-a); sh.lineTo(a-c,-a); sh.lineTo(a,-a+c); sh.lineTo(a,a-c); sh.lineTo(a-c,a); sh.lineTo(-a+c,a); sh.lineTo(-a,a-c); sh.lineTo(-a,-a+c); sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh,{depth:1,bevelEnabled:false}); g.rotateX(-Math.PI/2); return g; };
    const boxGeo = chamferGeo(0.1);
    const bB = new InstanceBatch(boxGeo, this.facadeMat, { cast: true, receive: true, name: 'bld' });
    // per-district facade palettes (instance colour; the facade shader adds windows/dirt).
    // Neighbouring buildings pick different palette entries so a street never reads as one slab.
    const palette: Record<District, [number, number, number][]> = {
      glass: [[0.32, 0.42, 0.55], [0.38, 0.5, 0.58], [0.45, 0.55, 0.68], [0.26, 0.34, 0.48], [0.55, 0.62, 0.7], [0.4, 0.46, 0.62]],
      lowrail: [[0.62, 0.4, 0.32], [0.7, 0.5, 0.36], [0.78, 0.64, 0.48], [0.58, 0.38, 0.36], [0.68, 0.56, 0.44], [0.52, 0.42, 0.36]],
      ironbell: [[0.6, 0.44, 0.34], [0.44, 0.5, 0.52], [0.4, 0.52, 0.48], [0.68, 0.56, 0.42], [0.52, 0.48, 0.44]],
      halberd: [[0.46, 0.54, 0.42], [0.42, 0.5, 0.52], [0.6, 0.52, 0.4], [0.52, 0.56, 0.5]],
      skyhook: [[0.58, 0.62, 0.74], [0.68, 0.66, 0.78], [0.5, 0.58, 0.72], [0.76, 0.76, 0.8]],
      pier: [[0.82, 0.62, 0.52], [0.52, 0.72, 0.68], [0.84, 0.76, 0.6], [0.58, 0.7, 0.8], [0.8, 0.6, 0.6], [0.66, 0.78, 0.66]],
      mixed: [[0.8, 0.72, 0.58], [0.6, 0.74, 0.6], [0.8, 0.66, 0.6], [0.6, 0.7, 0.8], [0.82, 0.78, 0.58], [0.7, 0.68, 0.78]],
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
    // pitched (hip) roofs: one 4-sided cone instanced over low-rise districts — the single
    // cheapest silhouette change that separates old town / residential / warehouses from towers
    const roofGeo = new THREE.ConeGeometry(0.74, 1, 4); roofGeo.rotateY(Math.PI / 4); roofGeo.translate(0, 0.5, 0);
    const roofB = this.newBatch(roofGeo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), { cast: true, name: 'roof' });
    const roofCols: Record<string, number[]> = {
      lowrail: [0x8a4030, 0x6e4a3a, 0x54606e, 0x7a5a34], mixed: [0x9a4a38, 0x5a6a72, 0x3f6a66, 0x8a6a44],
      ironbell: [0x6a5a4c, 0x54626a, 0x7a4c34], halberd: [0x5c665c, 0x6a5a4c], pier: [0xb4624a, 0x4a7a8a],
    };
    // neon crown strips on tall / hotel / terminal buildings (instanced thin box ring)
    const crownGeo = chamferGeo(0.12); crownGeo.scale(1, 0.4, 1);
    const crownB = this.newBatch(crownGeo, this.neonMat(0xffffff, 1), { name: 'crown' });
    const crownCols: Partial<Record<District, number[]>> = { glass: [0x19e3ff, 0x2a8cff, 0xb36bff, 0x19ffb0], pier: [0xff7a5a, 0xffb020, 0x19e3ff], skyhook: [0x7fe8ff, 0xb36bff] };
    // clarity kit: district-accent plinth + parapet trim + corner fins + domes/spires.
    // One instanced batch each, so every building reads its district at street level for ~4 draw calls total.
    const accent: Record<District, number> = { glass: 0x3a7ca8, lowrail: 0xa85a34, ironbell: 0xb06a34, halberd: 0x5f8a52, skyhook: 0x7a6ab8, pier: 0xc46a52, mixed: 0x6a9a5e };
    const plinthGeo = chamferGeo(0.08); plinthGeo.scale(1, 1.25, 1);
    const plinthB = this.newBatch(plinthGeo, new THREE.MeshStandardMaterial({ roughness: 0.7 }), { name: 'plinth' });
    const trimGeo = chamferGeo(0.14); trimGeo.scale(1, 0.55, 1);
    const trimB = this.newBatch(trimGeo, new THREE.MeshStandardMaterial({ roughness: 0.6 }), { cast: true, name: 'parapet' });
    const finGeo = new THREE.CylinderGeometry(0.34, 0.4, 1, 10); finGeo.translate(0, 0.5, 0);
    const finB = this.newBatch(finGeo, new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.35 }), { cast: true, name: 'cornerfin' });
    const domeGeo = new THREE.SphereGeometry(0.5, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const domeB = this.newBatch(domeGeo, new THREE.MeshStandardMaterial({ roughness: 0.55 }), { cast: true, name: 'dome' });
    const spireGeo = new THREE.ConeGeometry(0.5, 1, 6); spireGeo.translate(0, 0.5, 0);
    const spireB = this.newBatch(spireGeo, new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.3 }), { cast: true, name: 'spire' });

    // house kit: gabled ridge roof (overhang), chimney, porch (slab+posts+steps), bay window
    const ridgeShape = new THREE.Shape(); ridgeShape.moveTo(-0.56,0); ridgeShape.lineTo(0.56,0); ridgeShape.lineTo(0.1,1); ridgeShape.lineTo(-0.1,1); ridgeShape.closePath();
    const ridgeGeo = new THREE.ExtrudeGeometry(ridgeShape,{depth:1.08,bevelEnabled:true,bevelThickness:0.03,bevelSize:0.03,bevelSegments:1}); ridgeGeo.translate(0,0,-0.54);
    const ridgeB = this.newBatch(ridgeGeo, new THREE.MeshStandardMaterial({ roughness: 0.92 }), { cast: true, name: 'ridgeroof' });
    const chimGeo = pmerge([pbox(0.85,2.2,0.85,0,0,0,0x8a5a48,0.15), pbox(1.05,0.28,1.05,0,2.2,0,0x6e4a3a), pcyl(0.22,0.26,0.7,8,0,2.45,0,0x9a6a52)]);
    const chimB = this.newBatch(chimGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), { cast: true, name: 'chimney' });
    const porchGeo = pmerge([pbox(5.6,0.28,2.4,0,2.85,1.1,0x7a5a44), pbox(5.6,0.5,0.18,0,2.35,2.22,0x8a6a50),
      pcyl(0.11,0.13,2.85,8,-2.55,0,2.1,0xf0e8da), pcyl(0.11,0.13,2.85,8,2.55,0,2.1,0xf0e8da), pcyl(0.11,0.13,2.85,8,0,0,2.1,0xf0e8da),
      pbox(5.8,0.22,2.6,0,0.02,1.2,0xb8a890), pbox(2.2,0.16,0.7,0,0.02,2.75,0xa89880), pbox(5.2,0.07,0.07,0,1.0,2.18,0xf0e8da)]);
    const porchB = this.newBatch(porchGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), { cast: true, name: 'porch' });
    const bayGeo = (() => { const g = new THREE.CylinderGeometry(1.35,1.45,3.1,12,1,false,0,Math.PI); g.rotateY(Math.PI/2); g.translate(0,1.55,0); return g; })();
    const bayB = this.newBatch(bayGeo, new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.25, color: 0x9fc4d8 }), { cast: true, name: 'baywindow' });
    const pickStyle = (dist: District) => {
      const r = rng();
      switch (dist) {
        case 'glass': return r < 0.58 ? 1 : r < 0.82 ? 3 : 0;
        case 'skyhook': return r < 0.5 ? 1 : r < 0.8 ? 3 : 0;
        case 'lowrail': return r < 0.62 ? 2 : r < 0.9 ? 0 : 3;      // brick piers dominate the old town
        case 'ironbell': case 'halberd': return r < 0.6 ? 3 : r < 0.85 ? 2 : 0; // ribbon-window sheds
        case 'pier': return r < 0.6 ? 0 : r < 0.85 ? 3 : 2;
        case 'mixed': return r < 0.55 ? 0 : r < 0.85 ? 2 : 3;       // punched windows + brick houses
        default: return Math.floor(r * 4);
      }
    };
    const blobB = this.newBatch(blobGeometry(), blobMaterial(), { receive: false, name: 'blob' });
    this.blobB = blobB;
    const addBuilding = (x: number, z: number, w: number, d: number, h: number, c: THREE.Color, dist: District) => {
      const style = pickStyle(dist);
      bB.add(m4.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(w, h, d)), c, style);
      const acc = new THREE.Color(accent[dist]);
      plinthB.add(m4.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(w + 0.5, 1, d + 0.5)), acc);
      if (dist === 'glass' || dist === 'skyhook') for (const sx of [-1, 1]) for (const sz of [-1, 1])
        finB.add(m4.compose(new THREE.Vector3(x + sx * (w / 2 + 0.1), 0, z + sz * (d / 2 + 0.1)), new THREE.Quaternion(), new THREE.Vector3(1, h, 1)), acc.clone().lerp(new THREE.Color(0xffffff), 0.35));
      this.addCollider({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, h });
      this.buildingCount++;
      let top = h, tw = w, td = d;
      if (h > 50) { // setback crowns for skyline variety
        const tiers = h > 100 ? 2 : 1;
        for (let t = 0; t < tiers; t++) { const th = 8 + rng() * 14; tw *= 0.78; td *= 0.78; bB.add(m4.compose(new THREE.Vector3(x, top, z), new THREE.Quaternion(), new THREE.Vector3(tw, th, td)), c, style); top += th; }
      }
      // pitched roof on low-rise stock (old town / residential / warehouses / some beach hotels)
      const roofPalette = roofCols[dist];
      const roofed = !!roofPalette && h < (dist === 'pier' ? 20 : 27) && rng() < (dist === 'pier' ? 0.35 : 0.8);
      if (roofed) {
        const rh = (dist === 'ironbell' || dist === 'halberd') ? 2 + rng() * 1.6 : 2.6 + rng() * 2.6;
        roofB.add(m4.compose(new THREE.Vector3(x, h - 0.05, z), new THREE.Quaternion(), new THREE.Vector3(w * 1.04, rh, d * 1.04)),
          new THREE.Color(roofPalette[(rng() * roofPalette.length) | 0]).multiplyScalar(0.85 + rng() * 0.3));
      }
      if (roofed && (dist === 'mixed' || dist === 'lowrail') && rng() < 0.72) {
        const rh2 = 2.8 + rng() * 2.2; const rotY = w >= d ? Math.PI/2 : 0;
        ridgeB.add(m4.compose(new THREE.Vector3(x, h - 0.05, z), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rotY), new THREE.Vector3(rotY ? d : w, rh2, rotY ? w : d)),
          new THREE.Color(roofPalette![(rng() * roofPalette!.length) | 0]).multiplyScalar(0.9 + rng() * 0.25));
        if (rng() < 0.8) chimB.addAt(x + (rng()-0.5)*w*0.45, h + rh2*0.45, z + (rng()-0.5)*d*0.45, 1, 1, 1, rng()*0.6);
      }
      if ((dist === 'mixed' || dist === 'lowrail') && h < 18) {
        const bi2 = blockIdx(x), bj2 = blockIdx(z); const ox2 = x - blockCenter(bi2), oz2 = z - blockCenter(bj2);
        const sd2 = Math.abs(ox2) + w/2 > Math.abs(oz2) + d/2 ? (ox2 > 0 ? 2 : 3) : (oz2 > 0 ? 0 : 1);
        const nrm2 = [[0,1],[0,-1],[1,0],[-1,0]][sd2]; const rot2 = [0,Math.PI,Math.PI/2,-Math.PI/2][sd2];
        const fx = x + nrm2[0]*(sd2<2?0:w/2), fz = z + nrm2[1]*(sd2<2?d/2:0);
        if (rng() < 0.75) porchB.addAt(fx, 0.12, fz, Math.min(1.25, Math.max(0.8,(sd2<2?w:d)/9)), 1, 1, rot2);
        if (rng() < 0.55) { const tan2 = [[1,0],[-1,0],[0,-1],[0,1]][sd2]; const off2 = (rng()<0.5?-1:1) * Math.min(4.5,(sd2<2?w:d)*0.3);
          bayB.addAt(fx + tan2[0]*off2, 0.12, fz + tan2[1]*off2, 1, 1, 1, rot2); }
      }
      // neon crown: downtown towers, beach hotels and terminal slabs get a lit roofline
      const crownPalette = crownCols[dist];
      if (crownPalette && h > (dist === 'glass' ? 55 : 18) && rng() < 0.75) {
        crownB.add(m4.compose(new THREE.Vector3(x, top - 0.4, z), new THREE.Quaternion(), new THREE.Vector3(tw + 0.35, 1, td + 0.35)),
          new THREE.Color(crownPalette[(rng() * crownPalette.length) | 0]));
      }
      // parapet trim on flat roofs + silhouette caps (dome = beach/residential, spire = terminal/downtown)
      if (!roofed) trimB.add(m4.compose(new THREE.Vector3(x, top - 0.1, z), new THREE.Quaternion(), new THREE.Vector3(tw + 0.45, 1, td + 0.45)), acc);
      if (!roofed && (dist === 'pier' || dist === 'mixed') && h < 34 && rng() < 0.4)
        domeB.add(m4.compose(new THREE.Vector3(x, top + 0.35, z), new THREE.Quaternion(), new THREE.Vector3(Math.min(tw, td) * 0.72, 3.2 + rng() * 2, Math.min(tw, td) * 0.72)), acc.clone().lerp(new THREE.Color(0xffffff), 0.25));
      if (!roofed && (dist === 'skyhook' || dist === 'glass') && h > 26 && rng() < 0.42)
        spireB.add(m4.compose(new THREE.Vector3(x, top + 0.4, z), new THREE.Quaternion(), new THREE.Vector3(Math.min(tw, td) * 0.4, 6 + rng() * 7, Math.min(tw, td) * 0.4)), acc);
      // rooftop props (not on a pitched roof)
      const nAC = roofed ? 0 : (rng() * 4) | 0;
      for (let i = 0; i < nAC; i++) { const sc = acGlb ? 0.8 + rngDeco() * 0.4 : 1; acB.addAt(x + (rng() - 0.5) * tw * 0.7, top, z + (rng() - 0.5) * td * 0.7, sc, sc, sc, acGlb ? Math.floor(rngDeco() * 4) * (Math.PI / 2) + (rng() - 0.5) * 0 : rng() * 3); }
      if (!roofed && h < 45 && rng() < 0.35) tankB.addAt(x + (rng() - 0.5) * tw * 0.5, top, z + (rng() - 0.5) * td * 0.5, 1, 1, 1, rng() * 6);
      if (!roofed && rng() < 0.5) {
        const ax = x + (rng() - 0.5) * tw * 0.6, az = z + (rng() - 0.5) * td * 0.6; const sc = h > 60 ? 2.4 : 1;
        antB.addAt(ax, top, az, sc, sc, sc, rng() * 6);
        if (h > 30) beaconB.addAt(ax, top + 7 * sc, az);
      }
      // balconies on residential-ish blocks
      if ((dist === 'lowrail' || dist === 'mixed' || dist === 'pier') && h > 9 && h < 48) {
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
      if (shopM && (dist === 'lowrail' || dist === 'pier' || dist === 'glass') && h > 8 && h < 40 && rngDeco() < (dist === 'lowrail' || dist === 'pier' ? 0.9 : 0.45)) {
        const bi = blockIdx(x), bj = blockIdx(z); const cx0 = blockCenter(bi), cz0 = blockCenter(bj);
        const ox = x - cx0, oz = z - cz0; // face looking at the nearest street
        const sd = Math.abs(ox) + w / 2 > Math.abs(oz) + d / 2 ? (ox > 0 ? 2 : 3) : (oz > 0 ? 0 : 1);
        const len = sd < 2 ? w : d; const nm = Math.min(3, Math.floor((len - 0.6) / 4.05));
        if (nm >= 1) {
          const nrm = [[0, 1], [0, -1], [1, 0], [-1, 0]][sd], tan = [[1, 0], [-1, 0], [0, -1], [0, 1]][sd]; const rot = [0, Math.PI, Math.PI / 2, -Math.PI / 2][sd];
          const wx = x + nrm[0] * (sd < 2 ? 0 : w / 2), wz = z + nrm[1] * (sd < 2 ? d / 2 : 0);
          const along = (rngDeco() - 0.5) * Math.max(0, len - nm * 4.05 - 0.6);
          for (let mi = 0; mi < nm; mi++) {
            const o = along + (mi - (nm - 1) / 2) * 4.05; const awnPal = dist === 'pier' ? [0xff7a5a, 0x19b8c9, 0xffc94d, 0xff5f8f] : dist === 'glass' ? [0x123a5e, 0x19a7c9, 0x243b8f, 0x101828] : [0x8a3324, 0xb45a2d, 0x315c4d, 0x7a4a21]; const c = new THREE.Color(awnPal[(rngDeco() * awnPal.length) | 0]);
            const px = wx + tan[0] * o + nrm[0] * 0.02, pz = wz + tan[1] * o + nrm[1] * 0.02; shopM.addAt(px, 0.12, pz, 1, 1, 1, rot); awnM?.addAt(px, 0.12, pz, 1, 1, 1, rot, c);
            const hx = (sd < 2 ? 2.0 : 0.5), hz = (sd < 2 ? 0.5 : 2.0);
            this.addCollider({ minX: px + nrm[0] * 0.24 - hx * (sd < 2 ? 1 : 0.5) , maxX: px + nrm[0] * 0.24 + hx * (sd < 2 ? 1 : 0.5), minZ: pz + nrm[1] * 0.24 - hz * (sd < 2 ? 0.5 : 1), maxZ: pz + nrm[1] * 0.24 + hz * (sd < 2 ? 0.5 : 1), h: 4.4, thin: true, kind: 'shopfront' });
          }
        }
      }
      // signage: storefront banner + upper neon strip + occasional billboard
      const faces = (side: number) => ({ rot: [0, Math.PI, Math.PI / 2, -Math.PI / 2][side], pos: [[0, d / 2 + 0.06], [0, -d / 2 - 0.06], [w / 2 + 0.06, 0], [-w / 2 - 0.06, 0]][side], len: side < 2 ? w : d });
      const signChance = dist === 'lowrail' || dist === 'pier' ? 0.68 : dist === 'glass' ? 0.52 : dist === 'mixed' ? 0.16 : 0.3;
      if (rng() < signChance) {
        const f = faces((rng() * 4) | 0); const bi = (rng() * BRANDS.length) | 0; const sw = Math.min(4, f.len * 0.8);
        const along = (rng() - 0.5) * Math.max(0, f.len - sw - 1); const ax = f.rot === 0 || f.rot === Math.PI ? along : 0, az = f.rot === 0 || f.rot === Math.PI ? 0 : along;
        signBatches[bi].add(m4.compose(new THREE.Vector3(x + f.pos[0] + ax, 4.95, z + f.pos[1] + az), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, f.rot), new THREE.Vector3(sw, sw, 1)));
      }
      if (h > 16 && rng() < (dist === 'glass' ? 0.6 : dist === 'lowrail' || dist === 'pier' ? 0.35 : 0.15)) {
        const f = faces((rng() * 4) | 0); const bi = (rng() * BRANDS.length) | 0; const sw = Math.min(7, f.len * 0.8); const sy = 8 + rng() * Math.min(h - 10, 24);
        signBatches[bi].add(m4.compose(new THREE.Vector3(x + f.pos[0], sy, z + f.pos[1]), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, f.rot), new THREE.Vector3(sw, sw, 1)));
      }
      if (!roofed && h > 20 && h < 70 && rng() < (dist === 'glass' ? 0.13 : dist === 'ironbell' || dist === 'halberd' ? 0.05 : 0.03)) {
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
      // lot grain is a district signature: tight old-town plots, house lots with yards,
      // single big warehouse / tower footprints in the ports and downtown
      let nx = 2, nz = 2;
      if (d === 'lowrail') { nx = rng() < 0.5 ? 3 : 2; nz = rng() < 0.5 ? 2 : 3; }
      else if (d === 'glass') { const big = rng() < 0.4; nx = big ? 1 : 2; nz = big ? 1 : rng() < 0.5 ? 1 : 2; }
      else if (d === 'ironbell' || d === 'halberd') { const big = rng() < 0.5; nx = big ? 1 : rng() < 0.5 ? 2 : 1; nz = big ? 1 : nx === 2 ? 1 : 2; }
      else if (d === 'pier') { nx = rng() < 0.5 ? 2 : 1; nz = nx === 2 ? 1 : 2; }
      else if (d === 'skyhook') { nx = rng() < 0.4 ? 1 : 2; nz = rng() < 0.4 ? 1 : 2; }
      const lotW = 58 / nx, lotD = 58 / nz;
      const emptyChance = d === 'mixed' ? 0.14 : d === 'ironbell' || d === 'halberd' ? 0.1 : d === 'lowrail' ? 0.04 : 0.05;
      const fill = d === 'lowrail' ? 0.86 + rng() * 0.12 : d === 'mixed' ? 0.58 + rng() * 0.2 : d === 'ironbell' || d === 'halberd' ? 0.82 + rng() * 0.14 : 0.7 + rng() * 0.22;
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
        const px = cx - 29 + lotW * (a + 0.5), pz = cz - 29 + lotD * (b + 0.5);
        if (rng() < emptyChance) { this.emptyLots.push({ x: px, z: pz, d }); continue; }
        const w = lotW * Math.min(0.98, fill + (rng() - 0.5) * 0.08), dd = lotD * Math.min(0.98, fill + (rng() - 0.5) * 0.08);
        let h: number;
        switch (d) {
          case 'glass': { // height falls off from the tower core so downtown has a skyline peak
            const distC = Math.hypot(cx - 60, cz + 20);
            h = 30 + rng() * 42 + Math.max(0, 1 - distC / 360) * (55 + rng() * 65); break;
          }
          case 'lowrail': h = 8 + rng() * 9 + (rng() < 0.1 ? 6 : 0); break;
          case 'ironbell': h = nx * nz === 1 ? 8 + rng() * 6 : 10 + rng() * 12; break;
          case 'halberd': h = 8 + rng() * 8; break;
          case 'skyhook': h = 20 + rng() * 30; break;
          case 'pier': h = 11 + rng() * 17; break;
          default: h = 6.5 + rng() * 8 + (rng() < 0.12 ? 8 : 0); break; // houses + the odd apartment block
        }
        const pal = palette[d]; const t = pal[(rng() * pal.length) | 0]; const v = 0.78 + rng() * 0.42;
        const cc = new THREE.Color(t[0] * v, t[1] * v, t[2] * v);
        const hsl = { h: 0, s: 0, l: 0 }; cc.getHSL(hsl); cc.setHSL((hsl.h + (rng() - 0.5) * 0.05 + 1) % 1, clamp(hsl.s * (0.8 + rng() * 0.5), 0, 1), hsl.l);
        addBuilding(px, pz, w, dd, h, cc, d);
      }
    }
    bB.build(g); progress(0.5, 'Detailing facades');
    this.buildDistrictDressing(g, rng, parkBlocks);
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
    const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }); patchFoliage(treeMat, sh);
    const treeB = this.multi('tree', () => ({ geo: treeGeo(), mat: treeMat }), true);
    const palmB = this.multi('palm', () => ({ geo: palmGeo(), mat: (() => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide }); patchFoliage(m, sh); return m; })() }), true);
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
    for (const c of CIVIC) { // one clear pill label per civic landmark (icons match the minimap)
      const s = labelSprite(`${c.icon}  ${c.name}`, c.color); s.scale.set(30, 5.25, 1);
      s.position.set(c.x, c.id === 'beach' || c.id === 'port' ? 15 : 24, c.z); g.add(s);
    }
    await tick();

    // ---- beach, sea, pier, boats ----
    progress(0.86, 'Filling the harbour');
    this.buildCoast(g, rng, snd);
    await this.buildUserModels(g, assets);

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

  // ------------------------------------------------------------------ district dressing
  /**
   * Street-level district identity: coloured road paint, gateway arches with district names,
   * old-town lantern strings, garden lots in the residential rows, container yards and silos
   * in the ports, the Kestrel Hill viewpoint park, downtown plaza and the beachfront wheel.
   * Everything is instanced and distance-culled through the detail batches; the only new
   * colliders are gateway posts, hedges, ground containers and landmark bases, all off-road.
   */
  private buildDistrictDressing(g: THREE.Group, rng: () => number, parkBlocks: Set<number>) {
    const col = new THREE.Color();
    const r2 = mulberry32(424242); // own stream: dressing never shifts layout rng

    // ---- coloured kerb paint per district (read the neighbourhood from the road itself)
    const paintCols: Record<District, number> = { glass: 0x19a7d8, lowrail: 0xd86a2a, ironbell: 0xe07a24, halberd: 0x6fae4e, skyhook: 0x9a7fe8, pier: 0xff7a5a, mixed: 0x7ab85e };
    const stripGeo = new THREE.PlaneGeometry(0.85, 76); stripGeo.rotateX(-Math.PI / 2);
    const paintB = this.newBatch(stripGeo, new THREE.MeshStandardMaterial({ roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), { name: 'districtpaint' });
    for (let li = 0; li < NLINES; li++) {
      const L = lineCoord(li);
      for (let s = 0; s < NBLOCKS; s++) {
        const c = blockCenter(s);
        col.setHex(paintCols[districtAt(L, c)]).multiplyScalar(0.95);
        for (const sg of [-1, 1]) paintB.addAt(L + sg * 6.1, 0.025, c, 1, 1, 1, 0, col);
        col.setHex(paintCols[districtAt(c, L)]).multiplyScalar(0.95);
        for (const sg of [-1, 1]) paintB.addAt(c, 0.025, L + sg * 6.1, 1, 1, 1, Math.PI / 2, col);
      }
    }
    paintB.build(g);

    // ---- gateway arches where a main road enters a district
    const archGeo = pmerge([
      pbox(0.8, 7.6, 0.8, -8.4, 0, 0, 0xffffff), pbox(0.8, 7.6, 0.8, 8.4, 0, 0, 0xffffff),
      pbox(18.4, 0.9, 0.9, 0, 7.4, 0, 0xe8e8e8), pbox(18.4, 0.28, 0.95, 0, 6.9, 0, 0xffffff),
      pbox(1.4, 0.5, 1.4, -8.4, 0, 0, 0x888888), pbox(1.4, 0.5, 1.4, 8.4, 0, 0, 0x888888),
    ]);
    const archB = this.newBatch(archGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.5 }), { cast: true, name: 'gateway' });
    const gates: { x: number; z: number; ry: number; text: string; sub: string; c1: string; c2: string; color: number }[] = [
      { x: 0, z: -320, ry: 0, text: 'GLASS MILE', sub: 'DOWNTOWN', c1: '#19e3ff', c2: '#ffffff', color: 0x2a7a9a },
      { x: -240, z: -160, ry: Math.PI / 2, text: 'LOWRAIL', sub: 'OLD TOWN', c1: '#ffb020', c2: '#ffd34a', color: 0xa86a2a },
      { x: 0, z: 400, ry: Math.PI / 2, text: 'PIER NINE', sub: 'BEACHFRONT', c1: '#ff7a5a', c2: '#19e3ff', color: 0xc85a4a },
      { x: 320, z: 160, ry: 0, text: 'IRONBELL', sub: 'PORT & WORKS', c1: '#ff7a1a', c2: '#ffd34a', color: 0xa85a24 },
      { x: -400, z: 240, ry: Math.PI / 2, text: 'HALBERD YARDS', sub: 'WEST PORT', c1: '#7dff5a', c2: '#ffffff', color: 0x5a7a4a },
      { x: 200, z: -320, ry: Math.PI / 2, text: 'MARLOWE ROWS', sub: 'RESIDENTIAL', c1: '#9ad67a', c2: '#ffffff', color: 0x6a8a5a },
      { x: 400, z: -400, ry: 0, text: 'SKYHOOK', sub: 'TERMINAL QUARTER', c1: '#7fe8ff', c2: '#b36bff', color: 0x6a5ac8 },
    ];
    for (const gt of gates) {
      archB.addAt(gt.x, 0, gt.z, 1, 1, 1, gt.ry, col.setHex(gt.color));
      this.signPlane({ text: gt.text, sub: gt.sub, c1: gt.c1, c2: gt.c2 }, 16.5, gt.x, 8.6, gt.z, gt.ry);
      for (const sg of [-1, 1]) {
        const px = gt.x + Math.cos(gt.ry) * sg * 8.4, pz = gt.z - Math.sin(gt.ry) * sg * 8.4;
        this.addCollider({ minX: px - 0.45, maxX: px + 0.45, minZ: pz - 0.45, maxZ: pz + 0.45, h: 7.6, thin: true, kind: 'sign' });
        this.blobB.addAt(px, 0.135, pz, 2.2, 1, 2.2);
      }
    }
    archB.build(g);

    // ---- old-town lantern strings across the streets
    const lantB = this.newBatch(new THREE.IcosahedronGeometry(0.24, 0), this.neonMat(0xffffff, 1.1), { name: 'lantern' });
    const wireGeo = new THREE.BoxGeometry(1, 0.035, 0.035); wireGeo.translate(0.5, 0, 0);
    const wireB = this.newBatch(wireGeo, new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.8 }), { name: 'lanternwire' });
    const lantCols = [0xff5a3a, 0xffb020, 0xff3fb4, 0xffd34a];
    const string = (x0: number, z0: number, x1: number, z1: number) => {
      const N = 9; let px = x0, pz = z0, py = 6.7;
      for (let i = 1; i <= N; i++) {
        const t = i / N, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, y = 6.7 - Math.sin(t * Math.PI) * 0.75;
        const dx = x - px, dz = z - pz, dy = y - py, len = Math.hypot(dx, dy, dz);
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(-dz, dx), Math.asin(dy / len), 'YZX'));
        wireB.add(new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), q, new THREE.Vector3(len, 1, 1)));
        if (i < N) lantB.addAt(x, y - 0.32, z, 1, 1.25, 1, 0, col.setHex(lantCols[(r2() * lantCols.length) | 0]));
        px = x; pz = z; py = y;
      }
    };
    for (let x = -560; x <= -240; x += 80) for (let z = -520; z <= 160; z += 80)
      if (districtAt(x, z) === 'lowrail' && r2() < 0.6) string(x - 7.6, z, x + 7.6, z);
    for (let z = -480; z <= 160; z += 80) for (let x = -520; x <= -280; x += 80)
      if (districtAt(x, z) === 'lowrail' && r2() < 0.45) string(x, z - 7.6, x, z + 7.6);
    lantB.build(g); wireB.build(g);

    // ---- empty-lot dressing: gardens (residential/old town), container yards (ports), palm courts (beach)
    const hedgeGeo = new THREE.IcosahedronGeometry(0.62, 1); hedgeGeo.scale(1, 0.82, 1); hedgeGeo.translate(0, 0.5, 0);
    const hedgeB = this.newBatch(hedgeGeo, new THREE.MeshStandardMaterial({ roughness: 1 }), { cast: true, name: 'hedge' });
    const contGeo = pmerge([
      pbox(6, 2.6, 2.4, 0, 0, 0, 0xffffff), pbox(6.1, 0.16, 2.5, 0, 2.6, 0, 0xcccccc),
      pbox(0.22, 2.6, 0.22, -2.95, 0, -1.15, 0x888888), pbox(0.22, 2.6, 0.22, 2.95, 0, -1.15, 0x888888),
      pbox(0.22, 2.6, 0.22, -2.95, 0, 1.15, 0x888888), pbox(0.22, 2.6, 0.22, 2.95, 0, 1.15, 0x888888),
    ]);
    const contB = this.newBatch(contGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.45 }), { cast: true, name: 'container' });
    const contCols = [0xa83a2a, 0x2a6aa8, 0xc8a02a, 0x3a8a4a, 0x7a4a8a, 0xb4622a, 0x4a7a8a];
    const siloGeo = pmerge([pcyl(2.3, 2.3, 11, 12, 0, 0, 0, 0xffffff, 0.08), pcyl(2.45, 0.25, 1.8, 12, 0, 11, 0, 0x999999), pcyl(2.36, 2.36, 0.5, 12, 0, 7.5, 0, 0xbbbbbb)]);
    const siloB = this.newBatch(siloGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.5 }), { cast: true, name: 'silo' });
    const treeB2 = this.multi('tree', () => ({ geo: treeGeo(), mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }) }), true);
    const palmB2 = this.multi('palm', () => ({ geo: palmGeo(), mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }) }), true);
    const addTree2 = (x: number, y: number, z: number, palm = false) => {
      const s = 0.85 + r2() * 0.7;
      if (y === 0) this.addCollider({ minX: x - 0.3, maxX: x + 0.3, minZ: z - 0.3, maxZ: z + 0.3, h: 5, thin: true, kind: 'tree' });
      const tv = 0.85 + r2() * 0.3; col.setRGB(tv, tv * (0.95 + r2() * 0.1), tv * 0.9);
      if (palm) palmB2.addAt(x, y, z, s, s, s, r2() * 6, col); else treeB2.addAt(x, y, z, s, s * (0.9 + r2() * 0.3), s, r2() * 6, col);
      if (y === 0) this.blobB.addAt(x, 0.135, z, palm ? 3.4 * s : 5.5 * s, 1, palm ? 3.4 * s : 5.5 * s);
    };
    for (const lot of this.emptyLots) {
      if (lot.d === 'ironbell' || lot.d === 'halberd') {
        if (r2() < 0.3) { // silo pair
          for (const sg of [-1, 1]) { const x = lot.x + sg * 5.4, z = lot.z + (r2() - 0.5) * 6; siloB.addAt(x, 0, z, 1, 0.85 + r2() * 0.5, 1, 0, col.setHex(r2() < 0.5 ? 0xb8bcc0 : 0x9aa8a0)); this.addCollider({ minX: x - 2.4, maxX: x + 2.4, minZ: z - 2.4, maxZ: z + 2.4, h: 13 }); }
        }
        const stacks = 2 + ((r2() * 3) | 0);
        for (let sIdx = 0; sIdx < stacks; sIdx++) {
          const ry = r2() < 0.5 ? 0 : Math.PI / 2;
          const x = lot.x + (r2() - 0.5) * 13, z = lot.z + (r2() - 0.5) * 13, levels = 1 + ((r2() * 3) | 0);
          for (let lv = 0; lv < levels; lv++) contB.addAt(x, lv * 2.72, z, 1, 1, 1, ry, col.setHex(contCols[(r2() * contCols.length) | 0]));
          const hw = ry ? 1.3 : 3.1, hd = ry ? 3.1 : 1.3;
          this.addCollider({ minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd, h: levels * 2.72, thin: true, kind: 'barrier' });
        }
      } else if (lot.d === 'pier') {
        for (let t = 0; t < 4; t++) addTree2(lot.x + (r2() - 0.5) * 16, 0, lot.z + (r2() - 0.5) * 16, true);
      } else if (lot.d === 'glass' || lot.d === 'skyhook') {
        for (const sg of [-1, 1]) { hedgeB.addAt(lot.x + sg * 7, 0.12, lot.z, 2.2, 0.85, 9, 0, col.setHex(0x2a6a3e).multiplyScalar(0.85 + r2() * 0.3)); this.addCollider({ minX: lot.x + sg * 7 - 1.1, maxX: lot.x + sg * 7 + 1.1, minZ: lot.z - 4.5, maxZ: lot.z + 4.5, h: 1, thin: true, kind: 'barrier' }); }
        addTree2(lot.x, 0, lot.z); addTree2(lot.x + (r2() - 0.5) * 8, 0, lot.z + (r2() - 0.5) * 8);
      } else { // residential / old-town garden lot: hedge border with a gap, trees inside
        const R = 9.5, gapSide = (r2() * 4) | 0;
        for (let side = 0; side < 4; side++) {
          if (side === gapSide) continue;
          const hx = lot.x + (side === 2 ? R : side === 3 ? -R : 0), hz = lot.z + (side === 0 ? R : side === 1 ? -R : 0);
          const sx = side < 2 ? R * 2 : 1.1, sz = side < 2 ? 1.1 : R * 2;
          hedgeB.addAt(hx, 0.12, hz, sx, 0.95, sz, 0, col.setHex(0x2e7040).multiplyScalar(0.8 + r2() * 0.4));
          this.addCollider({ minX: hx - sx / 2, maxX: hx + sx / 2, minZ: hz - sz / 2, maxZ: hz + sz / 2, h: 1.05, thin: true, kind: 'barrier' });
        }
        for (let t = 0; t < 3; t++) addTree2(lot.x + (r2() - 0.5) * 12, 0, lot.z + (r2() - 0.5) * 12);
      }
    }
    hedgeB.build(g); contB.build(g); siloB.build(g);
    this.dressingTrees = { add: addTree2, build: () => { treeB2.build(g); palmB2.build(g); } };

    // ---- Kestrel Hill viewpoint park (terraced mound + stone tower, old-town edge)
    {
      const hx = -440, hz = -120;
      const grassMat = new THREE.MeshStandardMaterial({ color: 0x3d7a44, roughness: 1 });
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x6a6a66, roughness: 0.95 });
      const tiers: [number, number][] = [[27, 3], [20, 3], [13, 3]];
      let ty = 0;
      for (const [r, h] of tiers) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(r - 2.5, r, h, 22), grassMat);
        m.position.set(hx, ty + h / 2, hz); m.castShadow = true; m.receiveShadow = true; g.add(m);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(r - 2.2, 0.35, 6, 30), rockMat);
        rim.rotation.x = Math.PI / 2; rim.position.set(hx, ty + h, hz); g.add(rim);
        ty += h;
      }
      this.addCollider({ minX: hx - 23, maxX: hx + 23, minZ: hz - 23, maxZ: hz + 23, h: 9 });
      // viewpoint tower on the summit
      const stone = new THREE.MeshStandardMaterial({ color: 0x9a8f7c, roughness: 0.9 });
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.2, 15, 12), stone);
      tower.position.set(hx, ty + 7.5, hz); tower.castShadow = true; g.add(tower);
      const deck = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 0.7, 14), stone);
      deck.position.set(hx, ty + 15.2, hz); deck.castShadow = true; g.add(deck);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(5.6, 4.2, 12), new THREE.MeshStandardMaterial({ color: 0x8a4030, roughness: 0.85 }));
      cap.position.set(hx, ty + 19.6, hz); cap.castShadow = true; g.add(cap);
      this.neon(0.9, 0.9, 0.9, hx, ty + 21.6, hz, 0xffb020, 2.2);
      this.addCollider({ minX: hx - 4.4, maxX: hx + 4.4, minZ: hz - 4.4, maxZ: hz + 4.4, h: ty + 16 });
      this.signPlane({ text: 'KESTREL HILL', sub: 'VIEWPOINT PARK', c1: '#9ad67a', c2: '#ffffff' }, 11, hx + 27, 5.5, hz, Math.PI / 2);
      for (let t = 0; t < 10; t++) { const a = r2() * Math.PI * 2, rr = 15 + r2() * 8; addTree2(hx + Math.cos(a) * rr, rr > 19 ? 3 : 6, hz + Math.sin(a) * rr); }
      // meadow half of the park: path cross + picnic shelters
      const pathMat = new THREE.MeshStandardMaterial({ color: 0xb8ae9a, roughness: 0.95 });
      for (const ry of [0, Math.PI / 2]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 62), pathMat); p.rotation.x = -Math.PI / 2; p.rotation.z = ry; p.position.set(-360, 0.16, hz); p.receiveShadow = true; g.add(p); }
      const shelterGeo = pmerge([pbox(0.18, 2.6, 0.18, -2.2, 0, -1.6, 0x5a4632), pbox(0.18, 2.6, 0.18, 2.2, 0, -1.6, 0x5a4632), pbox(0.18, 2.6, 0.18, -2.2, 0, 1.6, 0x5a4632), pbox(0.18, 2.6, 0.18, 2.2, 0, 1.6, 0x5a4632), pbox(5.6, 0.16, 4.4, 0, 2.6, 0, 0x8a4030), pbox(2.6, 0.1, 1.1, 0, 0.75, 0, 0x6b4a2a)]);
      const shelterB = this.newBatch(shelterGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), { cast: true, name: 'shelter' });
      for (const [sx, sz] of [[-378, -140], [-342, -140], [-360, -96]] as const) { shelterB.addAt(sx, 0.12, sz, 1, 1, 1, r2() * 3); this.addCollider({ minX: sx - 2.6, maxX: sx + 2.6, minZ: sz - 2, maxZ: sz + 2, h: 2.8, thin: true, kind: 'bench' }); }
      shelterB.build(g);
    }

    // ---- downtown plaza: fountain, flag row, chrome sculpture
    {
      const px = -120, pz = 120;
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(21, 21, 0.18, 28), new THREE.MeshStandardMaterial({ color: 0x8a94a4, roughness: 0.7 }));
      disc.position.set(px, 0.2, pz); disc.receiveShadow = true; g.add(disc);
      const basin = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 6.8, 0.9, 22), new THREE.MeshStandardMaterial({ color: 0xb8bcc6, roughness: 0.6 }));
      basin.position.set(px, 0.65, pz); basin.castShadow = true; g.add(basin);
      const fwater = new THREE.Mesh(new THREE.CylinderGeometry(5.9, 5.9, 0.12, 22), new THREE.MeshStandardMaterial({ color: 0x1a7a8a, roughness: 0.05, metalness: 0.2 }));
      fwater.position.set(px, 1.05, pz); g.add(fwater);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(1.1, 5.5, 10), new THREE.MeshStandardMaterial({ color: 0xcfd6dc, roughness: 0.3, metalness: 0.8 }));
      spire.position.set(px, 3.6, pz); spire.castShadow = true; g.add(spire);
      this.neon(2.6, 0.35, 2.6, px, 5.6, pz, 0x19e3ff, 2.0);
      this.addCollider({ minX: px - 6.8, maxX: px + 6.8, minZ: pz - 6.8, maxZ: pz + 6.8, h: 1.2, thin: true, kind: 'barrier' });
      const poleGeo = pcyl(0.07, 0.07, 11, 6, 0, 0, 0, 0xcfd6dc);
      const poleB = this.newBatch(poleGeo, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.4 }), { name: 'flagpole' });
      const bannerGeo = new THREE.BoxGeometry(0.06, 3.4, 1.15); bannerGeo.translate(0, 9.2, 0.62);
      const bannerB = this.newBatch(bannerGeo, new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide }), { name: 'banner' });
      const bannerCols = [0x19e3ff, 0xff3fb4, 0xffb020, 0x7dff5a, 0xb36bff, 0xff7a5a];
      for (let i = 0; i < 6; i++) {
        const fx = px - 17.5 + i * 7;
        poleB.addAt(fx, 0.12, pz - 24); bannerB.addAt(fx, 0.12, pz - 24, 1, 1, 1, 0, col.setHex(bannerCols[i]));
        this.addCollider({ minX: fx - 0.15, maxX: fx + 0.15, minZ: pz - 24.15, maxZ: pz - 23.85, h: 11, thin: true, kind: 'sign' });
      }
      poleB.build(g); bannerB.build(g);
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(4.5, 1.6, 4.5), new THREE.MeshStandardMaterial({ color: 0x3a4250, roughness: 0.6 }));
      plinth.position.set(px + 15, 0.9, pz + 13); plinth.castShadow = true; g.add(plinth);
      const knot = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.85, 10, 26), new THREE.MeshStandardMaterial({ color: 0xd8e4ee, roughness: 0.12, metalness: 0.95 }));
      knot.position.set(px + 15, 5.2, pz + 13); knot.rotation.set(0.7, 0.4, 0.2); knot.castShadow = true; g.add(knot);
      this.addCollider({ minX: px + 12.7, maxX: px + 17.3, minZ: pz + 10.7, maxZ: pz + 15.3, h: 1.8, thin: true, kind: 'barrier' });
      this.signPlane({ text: 'GLASS MILE PLAZA', sub: 'FOUNTAIN SQUARE', c1: '#19e3ff', c2: '#ffffff' }, 11, px, 6, pz - 27, 0);
    }

    // ---- north residential gardens: pond + paths
    {
      const pond = new THREE.Mesh(new THREE.CircleGeometry(11, 26), new THREE.MeshStandardMaterial({ color: 0x1a6a78, roughness: 0.04, metalness: 0.1 }));
      pond.rotation.x = -Math.PI / 2; pond.position.set(200, 0.16, -440); g.add(pond);
      const ring = new THREE.Mesh(new THREE.RingGeometry(11, 12.4, 26), new THREE.MeshStandardMaterial({ color: 0x9a948a, roughness: 0.85 }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(200, 0.17, -440); g.add(ring);
      const pathMat = new THREE.MeshStandardMaterial({ color: 0xc2b6a0, roughness: 0.95 });
      for (const [cx2, cz2] of [[200, -440], [280, -440], [360, 440]] as const)
        for (const ry of [0, Math.PI / 2]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(3, 60), pathMat); p.rotation.x = -Math.PI / 2; p.rotation.z = ry; p.position.set(cx2, 0.15, cz2); p.receiveShadow = true; g.add(p); }
    }

    // ---- beachfront ferris wheel (animated in update)
    {
      const wx = 120, wz = 610, hubY = 25, R = 21;
      const steel = new THREE.MeshStandardMaterial({ color: 0xe8ecf2, roughness: 0.4, metalness: 0.6 });
      const platform = new THREE.Mesh(new THREE.BoxGeometry(30, 0.6, 16), new THREE.MeshStandardMaterial({ color: 0x8a6a4c, roughness: 0.9 }));
      platform.position.set(wx, 0.42, wz); platform.receiveShadow = true; g.add(platform);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.9, hubY + 2, 0.9), steel);
        leg.position.set(wx + sx * 6.5, (hubY + 2) / 2, wz + sz * 3.4); leg.rotation.z = sx * 0.26; leg.castShadow = true; g.add(leg);
      }
      const wheel = new THREE.Group(); wheel.position.set(wx, hubY, wz);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.38, 8, 44), steel); rim.castShadow = true; wheel.add(rim);
      const rim2 = new THREE.Mesh(new THREE.TorusGeometry(R * 0.62, 0.22, 6, 36), steel); wheel.add(rim2);
      const spokeParts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 8; i++) { const s = pbox(0.24, R * 2, 0.24, 0, -R, 0, 0xd8dde6); s.rotateZ((i / 8) * Math.PI); spokeParts.push(s); }
      wheel.add(new THREE.Mesh(pmerge(spokeParts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.55 })));
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 2.4, 12), new THREE.MeshStandardMaterial({ color: 0xff7a5a, roughness: 0.4, metalness: 0.4 }));
      hub.rotation.x = Math.PI / 2; wheel.add(hub);
      const bulbGeo = new THREE.SphereGeometry(0.3, 6, 5);
      const bulbs = new THREE.InstancedMesh(bulbGeo, this.neonMat(0xffffff, 1.2), 36);
      const m4 = new THREE.Matrix4(); const bulbCols = [0xff7a5a, 0x19e3ff, 0xffd34a, 0xff3fb4];
      for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; m4.makeTranslation(Math.cos(a) * R, Math.sin(a) * R, 0.55); bulbs.setMatrixAt(i, m4); bulbs.setColorAt(i, col.setHex(bulbCols[i % 4])); }
      wheel.add(bulbs);
      g.add(wheel); this.wheel = wheel;
      const cabinGeo = pmerge([pbox(2.3, 2.1, 2.1, 0, -3.1, 0, 0xffffff), pbox(2.5, 0.3, 2.3, 0, -0.95, 0, 0xdddddd), pbox(0.16, 1.1, 0.16, 0, -0.9, 0, 0x888888), pbox(2.34, 0.8, 2.14, 0, -2.2, 0, 0x2a3a4a)]);
      const cabins = new THREE.InstancedMesh(cabinGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }), 12);
      cabins.castShadow = true; cabins.frustumCulled = false;
      const cabinCols = [0xff7a5a, 0x19b8d8, 0xffd34a, 0x7ad67a, 0xff8ac8, 0x9a8aff];
      for (let i = 0; i < 12; i++) cabins.setColorAt(i, col.setHex(cabinCols[i % cabinCols.length]));
      g.add(cabins); this.wheelCabins = cabins;
      this.addCollider({ minX: wx - 14, maxX: wx + 14, minZ: wz - 7, maxZ: wz + 7, h: 3.2, thin: true, kind: 'barrier' });
      this.signPlane({ text: 'PIER NINE WHEEL', sub: 'BEACHFRONT RIDES', c1: '#ff7a5a', c2: '#ffd34a' }, 12, wx, 7.5, wz + 9, 0);
    }

    // ---- street-level identity kit: district totems, blade signs, awnings, planters,
    //      port stacks, residential fences/gardens, terminal guide strips, cobbled junctions.
    //      All instanced + distance-culled; colliders only where a body/car would hit the thing.
    {
      const landmarkBlocks = new Set(LANDMARKS.map((l) => blockIdx(l.x) * NBLOCKS + blockIdx(l.z)));
      const distCol: Record<District, number> = { glass: 0x19e3ff, lowrail: 0xffb020, ironbell: 0xff7a1a, halberd: 0x7dff5a, skyhook: 0xb36bff, pier: 0xff7a5a, mixed: 0x9ad67a };
      const totemB: Partial<Record<District, InstanceBatch>> = {};
      const totemGeo = new THREE.PlaneGeometry(5.2, 1.3);
      for (const d of Object.keys(DISTRICT_NAMES) as District[]) {
        const [nm, sub] = DISTRICT_NAMES[d].split(' · ');
        const mat = new THREE.MeshBasicMaterial({ map: makeSignTexture({ text: nm.toUpperCase(), sub: (sub ?? '').toUpperCase(), c1: '#' + distCol[d].toString(16).padStart(6, '0'), c2: '#ffffff' }), side: THREE.DoubleSide });
        this.signMats.push(mat); totemB[d] = this.newBatch(totemGeo, mat, { name: 'totem' });
      }
      const postGeo2 = pcyl(0.07, 0.07, 3.6, 6, 0, 0, 0, 0x2a2f3a);
      const postB2 = this.newBatch(postGeo2, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.6 }), { name: 'totempost' });
      for (let a = 0; a < NLINES; a += 2) for (let b = 0; b < NLINES; b += 2) {
        const x = lineCoord(a) + 10.6, z = lineCoord(b) + 10.6;
        if (Math.abs(x) > HALF - 4 || Math.abs(z) > HALF - 4) continue;
        const d = districtAt(x, z);
        postB2.addAt(x, 0.12, z);
        totemB[d]!.addAt(x, 3.35, z, 1, 1, 1, (a + b) % 4 === 0 ? Math.PI / 2 : 0);
        this.addCollider({ minX: x - 0.14, maxX: x + 0.14, minZ: z - 0.14, maxZ: z + 0.14, h: 3.6, thin: true, kind: 'sign' });
        this.blobB.addAt(x, 0.135, z, 0.9, 1, 0.9);
      }
      postB2.build(g); for (const d of Object.keys(totemB) as District[]) totemB[d]!.build(g);
      const bladeGeo = pmerge([pbox(0.16, 2.3, 1.05, 0, 3.4, 0, 0xffffff), pbox(0.08, 0.08, 0.9, 0, 5.55, -0.75, 0x888888)]);
      const bladeB = this.newBatch(bladeGeo, this.neonMat(0xffffff, 1.15), { name: 'bladesign' });
      const awnGeoBase = new THREE.BoxGeometry(4.4, 0.09, 1.9); awnGeoBase.rotateX(0.42); awnGeoBase.translate(0, 3.25, 0.75);
      const awnGeo = paint(awnGeoBase, 0xffffff);
      const awnB2 = this.newBatch(awnGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), { cast: true, name: 'streetawning' });
      const awnCols: Partial<Record<District, number[]>> = { lowrail: [0x8a3324, 0xb45a2d, 0x315c4d, 0x7a4a21, 0xa83a5a], pier: [0xff7a5a, 0x19b8c9, 0xffc94d, 0xff5f8f, 0x2dbd8a] };
      const planterGeo = pmerge([pbox(3.4, 0.65, 1.1, 0, 0, 0, 0x3a4250), pbox(3.2, 0.55, 0.9, 0, 0.6, 0, 0x2e7040)]);
      const planterB = this.newBatch(planterGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), { cast: true, name: 'planter' });
      const stripGeo2 = new THREE.PlaneGeometry(0.32, 62); stripGeo2.rotateX(-Math.PI / 2);
      const guideB = this.newBatch(stripGeo2, this.neonMat(0xffffff, 1.2), { name: 'guidestrip' });
      const fenceGeo = pmerge([...Array.from({length:17},(_,i)=>pbox(0.22,0.95,0.06,-3.7+i*0.4625,0.1,0,0xffffff)),
        ...Array.from({length:17},(_,i)=>{ const c=new THREE.ConeGeometry(0.16,0.24,4); c.rotateY(Math.PI/4); c.translate(-3.7+i*0.4625,1.16,0); return paint(c,0xf4efe2); }),
        pbox(7.8,0.1,0.05,0,0.35,-0.05,0xe8e2d4), pbox(7.8,0.1,0.05,0,0.78,-0.05,0xe8e2d4),
        pcyl(0.1,0.12,1.25,8,-3.9,0,0,0xd8d2c4), pcyl(0.1,0.12,1.25,8,3.9,0,0,0xd8d2c4)]);
      const fenceB = this.newBatch(fenceGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), { cast: true, name: 'gardenfence' });
      const flowerGeo = pmerge([pbox(3.6, 0.32, 0.9, 0, 0, 0, 0x4a3826), pbox(3.5, 0.3, 0.8, 0, 0.3, 0, 0xffffff)]);
      const flowerB = this.newBatch(flowerGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), { name: 'flowerbed' });
      const flowerCols = [0xe8453c, 0xffc94d, 0xff8ac8, 0xb36bff, 0xf2f0e8];
      const mailGeo = pmerge([pbox(0.09, 0.95, 0.09, 0, 0, 0, 0x5a4632), pbox(0.55, 0.34, 0.36, 0, 0.95, 0, 0xffffff)]);
      const mailB = this.newBatch(mailGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), { name: 'mailbox' });
      const hazardGeo = pmerge([pbox(2.2, 0.5, 0.5, 0, 0, 0, 0xf2b630), pbox(0.4, 0.52, 0.52, -0.7, 0, 0, 0x1a1c20), pbox(0.4, 0.52, 0.52, 0.1, 0, 0, 0x1a1c20), pbox(0.4, 0.52, 0.52, 0.9, 0, 0, 0x1a1c20)]);
      const hazardB = this.newBatch(hazardGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), { cast: true, name: 'hazard' });
      const contGeo3 = pmerge([pbox(6, 2.6, 2.4, 0, 0, 0, 0xffffff), pbox(6.1, 0.16, 2.5, 0, 2.6, 0, 0xcccccc)]);
      const edgeContB = this.newBatch(contGeo3, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.45 }), { cast: true, name: 'edgecontainer' });
      const edgeContCols = [0xa83a2a, 0x2a6aa8, 0xc8a02a, 0x3a8a4a, 0xb4622a];
      const E = 32.4;
      for (let i = 0; i < NBLOCKS; i++) for (let j = 0; j < NBLOCKS; j++) {
        const k = i * NBLOCKS + j;
        if (parkBlocks.has(k) || landmarkBlocks.has(k)) continue;
        const cx = blockCenter(i), cz = blockCenter(j), d = districtAt(cx, cz);
        const edgePt = (side: number, t: number) => side === 0 ? { x: cx + t, z: cz + E, ry: 0 } : side === 1 ? { x: cx + t, z: cz - E, ry: Math.PI } : side === 2 ? { x: cx + E, z: cz + t, ry: Math.PI / 2 } : { x: cx - E, z: cz + t, ry: -Math.PI / 2 };
        if (d === 'glass' || d === 'lowrail' || d === 'pier' || d === 'skyhook') {
          const nb = d === 'glass' ? 3 : 2;
          for (let q = 0; q < nb; q++) { const pp = edgePt((r2() * 4) | 0, (r2() - 0.5) * 52); bladeB.addAt(pp.x, 0, pp.z, 1, 1, 1, pp.ry + Math.PI / 2, col.setHex(distCol[d]).offsetHSL((r2() - 0.5) * 0.14, 0, 0)); }
        }
        const awnPal = awnCols[d];
        if (awnPal) for (let q = 0; q < 4; q++) { const pp = edgePt((r2() * 4) | 0, (r2() - 0.5) * 50); awnB2.addAt(pp.x, 0, pp.z, 1, 1, 1, pp.ry, col.setHex(awnPal[(r2() * awnPal.length) | 0])); }
        if (d === 'glass') for (let q = 0; q < 2; q++) {
          const pp = edgePt((r2() * 4) | 0, (r2() - 0.5) * 44);
          planterB.addAt(pp.x, 0.12, pp.z, 1, 1, 1, pp.ry);
          const sw = Math.abs(Math.sin(pp.ry)) > 0.7;
          this.addCollider({ minX: pp.x - (sw ? 0.6 : 1.75), maxX: pp.x + (sw ? 0.6 : 1.75), minZ: pp.z - (sw ? 1.75 : 0.6), maxZ: pp.z + (sw ? 1.75 : 0.6), h: 1.15, thin: true, kind: 'barrier' });
          this.blobB.addAt(pp.x, 0.135, pp.z, 3.8, 1, 1.6);
        }
        if (d === 'skyhook') for (const sg of [-1, 1]) {
          guideB.addAt(cx + sg * E, 0.16, cz, 1, 1, 1, 0, col.setHex(sg > 0 ? 0x19e3ff : 0xb36bff));
          guideB.addAt(cx, 0.16, cz + sg * E, 1, 1, 1, Math.PI / 2, col.setHex(sg > 0 ? 0xb36bff : 0x19e3ff));
        }
        if (d === 'ironbell' || d === 'halberd') {
          for (let q = 0; q < 2; q++) {
            const pp = edgePt((r2() * 4) | 0, (r2() - 0.5) * 40);
            const ix = cx + (pp.x - cx) * 0.86, iz = cz + (pp.z - cz) * 0.86;
            const levels = 1 + ((r2() * 2) | 0);
            for (let lv = 0; lv < levels; lv++) edgeContB.addAt(ix, 0.12 + lv * 2.72, iz, 1, 1, 1, pp.ry, col.setHex(edgeContCols[(r2() * edgeContCols.length) | 0]));
            const sw = Math.abs(Math.sin(pp.ry)) > 0.7;
            this.addCollider({ minX: ix - (sw ? 1.3 : 3.1), maxX: ix + (sw ? 1.3 : 3.1), minZ: iz - (sw ? 3.1 : 1.3), maxZ: iz + (sw ? 3.1 : 1.3), h: levels * 2.72, thin: true, kind: 'barrier' });
          }
          const hp = edgePt((r2() * 4) | 0, (r2() - 0.5) * 48);
          hazardB.addAt(hp.x, 0.12, hp.z, 1, 1, 1, hp.ry);
          this.addCollider({ minX: hp.x - 1.1, maxX: hp.x + 1.1, minZ: hp.z - 0.35, maxZ: hp.z + 0.35, h: 0.55, thin: true, kind: 'barrier' });
        }
        if (d === 'mixed') {
          for (let side = 0; side < 4; side++) {
            const gap = (r2() * 8) | 0;
            for (let seg = 0; seg < 8; seg++) {
              if (seg === gap) continue;
              const pp = edgePt(side, -28 + seg * 8);
              fenceB.addAt(pp.x, 0.12, pp.z, 1, 1, 1, pp.ry, col.setHSL(0.1, 0.18, 0.78 + r2() * 0.14));
              const sw = Math.abs(Math.sin(pp.ry)) > 0.7;
              this.addCollider({ minX: pp.x - (sw ? 0.12 : 3.9), maxX: pp.x + (sw ? 0.12 : 3.9), minZ: pp.z - (sw ? 3.9 : 0.12), maxZ: pp.z + (sw ? 3.9 : 0.12), h: 1.05, thin: true, kind: 'barrier' });
            }
            const gp = edgePt(side, -28 + gap * 8);
            mailB.addAt(gp.x, 0.12, gp.z, 1, 1, 1, gp.ry, col.setHex(flowerCols[(r2() * flowerCols.length) | 0]));
            const fp = edgePt(side, (r2() - 0.5) * 44);
            flowerB.addAt(cx + (fp.x - cx) * 0.94, 0.12, cz + (fp.z - cz) * 0.94, 1, 1, 1, fp.ry, col.setHex(flowerCols[(r2() * flowerCols.length) | 0]));
          }
        }
      }
      bladeB.build(g); awnB2.build(g); planterB.build(g); guideB.build(g);
      fenceB.build(g); flowerB.build(g); mailB.build(g); hazardB.build(g); edgeContB.build(g);
      const cobbleGeo = new THREE.PlaneGeometry(15.5, 15.5); cobbleGeo.rotateX(-Math.PI / 2);
      const cobbleB = this.newBatch(cobbleGeo, new THREE.MeshStandardMaterial({ color: 0x9a7a5c, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), { name: 'cobble' });
      for (let a = 0; a < NLINES; a++) for (let b = 0; b < NLINES; b++) {
        const x = lineCoord(a), z = lineCoord(b);
        if (districtAt(x, z) === 'lowrail') cobbleB.addAt(x, 0.02, z, 1, 1, 1, 0, col.setHSL(0.07, 0.2, 0.33 + r2() * 0.1));
      }
      cobbleB.build(g);
    }
    void rng;
  }
  /** tree/palm batches created by district dressing, built after the coast adds its trees */
  private dressingTrees: { add: (x: number, y: number, z: number, palm?: boolean) => void; build: () => void } | null = null;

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
  /**
   * Island coastline. The playable grid is unchanged; around it sits a designed landmass:
   * beach + boardwalk south, working port quay east, marina west, rocky headland north,
   * a causeway to a lighthouse islet south-east, and open water on every side.
   * Shore aprons are non-walkable dressing beyond the seawall (flat gameplay plane kept).
   */
  private buildCoast(g: THREE.Group, rng: () => number, snd: { map: THREE.Texture; normalMap: THREE.Texture }) {
    const r3 = mulberry32(90210);
    const col = new THREE.Color();
    // ---- island landmass: irregular rounded-rectangle (superellipse + shoreline noise)
    const shorePoint = (a: number, scale = 1): [number, number] => {
      const ca = Math.cos(a), sa = Math.sin(a);
      const A = 745, B = sa > 0 ? 728 : 775; // south shore is the beach waterline, north headland reaches further
      const p = 5.5;
      const r = 1 / Math.pow(Math.pow(Math.abs(ca) / A, p) + Math.pow(Math.abs(sa) / B, p), 1 / p);
      const n = 1 + (Math.sin(a * 7 + 1.3) * 0.016 + Math.sin(a * 13 + 4.1) * 0.011 + Math.sin(a * 3 + 0.5) * 0.014) * (sa > 0.55 ? 0.35 : 1);
      return [ca * r * n * scale, sa * r * n * scale];
    };
    const islandShape = (scale: number) => {
      const sh = new THREE.Shape();
      // negative angle sweep: shape coords are (x, -z), so this keeps the winding CCW and the face pointing up after rotateX(-PI/2)
      for (let i = 0; i <= 140; i++) { const [x, z] = shorePoint(-(i / 140) * Math.PI * 2, scale); if (i === 0) sh.moveTo(x, -z); else sh.lineTo(x, -z); }
      return new THREE.ShapeGeometry(sh);
    };
    const sandRing = new THREE.Mesh(islandShape(1.035), new THREE.MeshStandardMaterial({ color: 0xc9b490, roughness: 1 }));
    sandRing.rotation.x = -Math.PI / 2; sandRing.position.y = -0.14; sandRing.receiveShadow = true; g.add(sandRing);
    const apronGrass = makeGrass(256); apronGrass.map.repeat.set(0.02, 0.02); apronGrass.normalMap.repeat.set(0.02, 0.02);
    const apron = new THREE.Mesh(islandShape(1), new THREE.MeshStandardMaterial({ map: apronGrass.map, normalMap: apronGrass.normalMap, color: 0x9ab88a, roughness: 1 }));
    apron.rotation.x = -Math.PI / 2; apron.position.y = -0.05; apron.receiveShadow = true; g.add(apron);

    snd.map.repeat.set(520, 15.2); snd.normalMap.repeat.set(520, 15.2);   // square 5 m tiles on the 2600 x 76 m strip (was 160 x 20 = 16 x 3.8 m tiles: the sand was smeared 4:1 along the shore)
    const sandMat = new THREE.MeshStandardMaterial({ map: snd.map, normalMap: snd.normalMap, roughness: 1, color: 0xe8e0d2 }); patchWet(sandMat, this.shared, { puddles: false, strength: 0.7 });
    const sand = new THREE.Mesh(new THREE.PlaneGeometry(1500, 76), sandMat); sand.rotation.x = -Math.PI / 2; sand.position.set(0, 0.03, HALF + 10 + 38); sand.receiveShadow = true; g.add(sand);
    const wn = makeWaterNormal(256); wn.wrapS = wn.wrapT = THREE.RepeatWrapping; wn.repeat.set(520, 520);
    this.waterMat = new THREE.MeshStandardMaterial({ color: 0x0b4a5a, roughness: 0.08, metalness: 0.15, normalMap: wn, normalScale: new THREE.Vector2(0.7, 0.7), envMapIntensity: 1.6 });
    patchWater(this.waterMat, this.shared);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(6500, 6500), this.waterMat);
    sea.rotation.x = -Math.PI / 2; sea.position.set(0, -0.32, 0); g.add(sea);
    const fm = document.createElement('canvas'); fm.width = 256; fm.height = 32; const fg = fm.getContext('2d')!; const gr = fg.createLinearGradient(0, 0, 0, 32);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); fg.fillStyle = gr; fg.fillRect(0, 0, 256, 32);
    for (let i = 0; i < 90; i++) { fg.fillStyle = `rgba(0,0,0,${Math.random() * 0.4})`; fg.fillRect(Math.random() * 256, Math.random() * 32, 3 + Math.random() * 9, 2); }
    const ft = new THREE.CanvasTexture(fm); ft.wrapS = THREE.RepeatWrapping; ft.repeat.set(60, 1); ft.colorSpace = THREE.SRGBColorSpace;
    this.foam = new THREE.Mesh(new THREE.PlaneGeometry(1500, 6), new THREE.MeshBasicMaterial({ map: ft, transparent: true, opacity: 0.8, depthWrite: false, color: 0xcfeaf0 }));
    // static foam lines along the other three shores
    for (const [fx, fz, fry, flen] of [[0, -782, 0, 1500], [762, 0, Math.PI / 2, 1500], [-762, 0, Math.PI / 2, 1500]] as const) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(flen, 7), new THREE.MeshBasicMaterial({ map: ft, transparent: true, opacity: 0.55, depthWrite: false, color: 0xcfeaf0 }));
      f.rotation.x = -Math.PI / 2; f.rotation.z = fry; f.position.set(fx, -0.16, fz); g.add(f);
    }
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
      this.addCollider({ minX: x - 0.16, maxX: x + 0.16, minZ: z - 0.16, maxZ: z + 0.16, h: 2.3, thin: true, kind: 'lounger' }); // umbrella pole
      if (lgB) for (const sx of [-1, 1]) { const a = decoR() * 0.5 - 0.25; const lx = x + sx * 1.9 * Math.cos(ry) + Math.sin(ry) * 0.2, lz = z - sx * 1.9 * Math.sin(ry) + Math.cos(ry) * 0.2; lgB.addAt(lx, 0.05, lz, 1, 1, 1, ry + Math.PI / 2 + a, new THREE.Color(0xf4f1ea)); this.addCollider({ minX: lx - 0.55, maxX: lx + 0.55, minZ: lz - 0.55, maxZ: lz + 0.55, h: 0.55, thin: true, kind: 'lounger' }); }
    }
    const rockB = this.newBatch(rockGeo(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), { cast: true, name: 'rock' });
    for (let i = 0; i < 46; i++) { const s = 0.7 + rng() * 1.8; rockB.addAt(-500 + rng() * 1000, 0.1, HALF + 10 + 70 + rng() * 6, s, s, s, rng() * 6); }
    for (let i = 0; i < 10; i++) { const s = 1.4 + rng() * 2; rockB.addAt(380 + rng() * 120, 0.1, HALF + 10 + 40 + rng() * 30, s, s, s, rng() * 6); }
    umB.build(g); lgB?.build(g); rockB.build(g);
    // ---- shoreline dressing: seawall + promenades, cliffs, port, marina, causeway
    {
      // promenade aprons between the edge road and the water, one character per shore
      const prom = (w: number, d: number, x: number, z: number, color: number) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.22, d), new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
        m.position.set(x, 0.05, z); m.receiveShadow = true; g.add(m); return m;
      };
      prom(1330, 62, 0, -682, 0x7a7f76);          // north: grey stone promenade under the cliffs
      prom(66, 1330, 684, 0, 0x8a8578);           // east: concrete port quay
      prom(58, 1330, -680, 0, 0x8a6a4c);          // west: timber marina boardwalk
      // seawall segments + railing posts on the three hard shores (south stays open beach)
      const wallGeo = pmerge([pbox(20, 1.15, 0.7, 0, 0, 0, 0xb8b4a8), pbox(20, 0.18, 0.95, 0, 1.15, 0, 0xd8d4c8)]);
      const wallB = new InstanceBatch(wallGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), { cast: true, name: 'seawall' });
      for (let t = -640; t <= 640; t += 20) {
        wallB.addAt(t + 10, 0, -652); wallB.addAt(652, 0, t + 10, 1, 1, 1, Math.PI / 2); wallB.addAt(-652, 0, t + 10, 1, 1, 1, Math.PI / 2);
      }
      wallB.build(g);
      // north rocky headland: big rocks + pines behind the promenade
      const cliffB = this.newBatch(rockGeo(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.98 }), { cast: true, name: 'cliffrock' });
      for (let x = -680; x <= 680; x += 26) {
        const s = 5 + r3() * 7;
        cliffB.addAt(x + (r3() - 0.5) * 14, -0.5, -724 - r3() * 34, s, s * (0.75 + r3() * 0.6), s, r3() * 6, col.setHSL(0.08, 0.08, 0.32 + r3() * 0.16));
        if (r3() < 0.55) this.dressingTrees?.add(x + (r3() - 0.5) * 18, 0, -700 - r3() * 22);
      }
      for (let i = 0; i < 26; i++) { const s = 2.5 + r3() * 4; cliffB.addAt((r3() < 0.5 ? -1 : 1) * (712 + r3() * 30), -0.6, -560 + r3() * 1120, s, s * 0.8, s, r3() * 6); }
      cliffB.build(g);
      // east port: container rows, quay cranes, moored cargo ship
      const contGeo2 = pmerge([pbox(6, 2.6, 2.4, 0, 0, 0, 0xffffff), pbox(6.1, 0.16, 2.5, 0, 2.6, 0, 0xcccccc)]);
      const quayContB = new InstanceBatch(contGeo2, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.45 }), { cast: true, name: 'quaycontainer' });
      const contCols2 = [0xa83a2a, 0x2a6aa8, 0xc8a02a, 0x3a8a4a, 0x7a4a8a, 0xb4622a];
      for (let z = -560; z <= 560; z += 15) for (const x of [676, 694]) {
        if (r3() < 0.22) continue;
        const levels = 1 + ((r3() * 3) | 0);
        for (let lv = 0; lv < levels; lv++) quayContB.addAt(x, 0.16 + lv * 2.72, z + (r3() - 0.5) * 3, 1, 1, 1, Math.PI / 2, col.setHex(contCols2[(r3() * contCols2.length) | 0]));
      }
      quayContB.build(g);
      const craneGeo = pmerge([
        pbox(1.4, 34, 1.4, -7, 0, -6, 0xd86a2a), pbox(1.4, 34, 1.4, 7, 0, -6, 0xd86a2a),
        pbox(1.4, 34, 1.4, -7, 0, 6, 0xd86a2a), pbox(1.4, 34, 1.4, 7, 0, 6, 0xd86a2a),
        pbox(17, 2, 1.6, 0, 33, -6, 0xc85a24), pbox(17, 2, 1.6, 0, 33, 6, 0xc85a24),
        pbox(46, 1.8, 2.2, 12, 36, 0, 0xe87a34), pbox(1.2, 12, 1.2, 0, 35, 0, 0xb44c1c),
        pbox(0.18, 17, 0.18, 30, 19, 0, 0x333840), pbox(6, 2.6, 2.4, 30, 16.4, 0, 0x2a6aa8),
        pbox(7, 4, 6, -4, 35.4, 0, 0xf0f0ea),
      ]);
      const craneB = new InstanceBatch(craneGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.5 }), { cast: true, name: 'quaycrane' });
      for (const z of [-420, -160, 140, 420]) craneB.addAt(706, 0, z, 1, 1, 1, 0);
      craneB.build(g);
      { // cargo ship moored off the east quay
        const ship = new THREE.Group(); ship.position.set(812, 0, 60); ship.rotation.y = 0.04;
        const hull = new THREE.Mesh(new THREE.BoxGeometry(26, 11, 168), new THREE.MeshStandardMaterial({ color: 0x6e2a24, roughness: 0.7, metalness: 0.3 }));
        hull.position.y = 3.2; hull.castShadow = true; ship.add(hull);
        const bow = new THREE.Mesh(new THREE.ConeGeometry(13, 34, 4), hull.material);
        bow.rotation.set(Math.PI / 2, Math.PI / 4, 0); bow.scale.set(1, 1, 0.42); bow.position.set(0, 3.2, 100); ship.add(bow);
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(20, 17, 14), new THREE.MeshStandardMaterial({ color: 0xe8ecf0, roughness: 0.6 }));
        bridge.position.set(0, 16, -70); bridge.castShadow = true; ship.add(bridge);
        const deckCont = new THREE.InstancedMesh(contGeo2, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 }), 60);
        const m4 = new THREE.Matrix4(); let ci = 0;
        for (let rz = -52; rz <= 72 && ci < 60; rz += 13) for (let rx = -8; rx <= 8 && ci < 60; rx += 8) {
          const levels = 1 + ((r3() * 3) | 0);
          for (let lv = 0; lv < levels && ci < 60; lv++) { m4.makeRotationY(Math.PI / 2).setPosition(rx, 8.7 + lv * 2.72, rz); deckCont.setMatrixAt(ci, m4); deckCont.setColorAt(ci, col.setHex(contCols2[(r3() * contCols2.length) | 0])); ci++; }
        }
        deckCont.count = ci; ship.add(deckCont);
        g.add(ship);
      }
      // west marina: finger docks + moored sailboats
      const dockGeo = pmerge([pbox(46, 0.5, 3.2, 0, 0.35, 0, 0x7a5c3e), pbox(46, 0.14, 3.5, 0, 0.85, 0, 0x9a7a52)]);
      const dockB = new InstanceBatch(dockGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), { name: 'marinadock' });
      const marinaBoatB = new InstanceBatch(boatGeo(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.2 }), { cast: true, name: 'marinaboat' });
      for (let z = -520; z <= 520; z += 74) {
        dockB.addAt(-716, 0, z);
        for (let b = 0; b < 4; b++) marinaBoatB.addAt(-700 - (b % 2) * 20, -0.1, z + (b < 2 ? -7.5 : 7.5) + (r3() - 0.5) * 3, 1, 1, 1, Math.PI / 2 + (r3() - 0.5) * 0.24, col.setHSL(r3(), 0.25, 0.88));
      }
      dockB.build(g); marinaBoatB.build(g);
      // south boardwalk, beach huts, lifeguard towers, dune grass
      prom(1240, 7, 0, HALF + 13, 0x9a7a52);
      const hutGeo = pmerge([pbox(3.4, 2.6, 3, 0, 0, 0, 0xffffff), pbox(3.9, 0.18, 3.5, 0, 2.6, 0, 0x666666), pbox(1.1, 1.9, 0.1, 0, 0, 1.52, 0x3a3a42)]);
      const hutB = this.newBatch(hutGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), { cast: true, name: 'beachhut' });
      const hutCols = [0xe8453c, 0x1f9ed1, 0xf2b630, 0x2dbd8a, 0xe36bb0, 0xf2f0e8, 0x7a5ac8];
      for (let x = -540; x <= 540; x += 45) {
        if (Math.abs(x) < 26) continue; // keep the pier approach clear
        hutB.addAt(x, 0.05, HALF + 24, 1, 1, 1, 0, col.setHex(hutCols[((x / 45) % hutCols.length + hutCols.length) % hutCols.length | 0]));
        this.addCollider({ minX: x - 1.8, maxX: x + 1.8, minZ: HALF + 22.4, maxZ: HALF + 25.6, h: 2.8, thin: true, kind: 'lounger' });
      }
      hutB.build(g);
      const towerGeo = pmerge([
        pbox(0.22, 3.4, 0.22, -1.1, 0, -1.1, 0xe8e8e8), pbox(0.22, 3.4, 0.22, 1.1, 0, -1.1, 0xe8e8e8),
        pbox(0.22, 3.4, 0.22, -1.1, 0, 1.1, 0xe8e8e8), pbox(0.22, 3.4, 0.22, 1.1, 0, 1.1, 0xe8e8e8),
        pbox(3.2, 0.24, 3.2, 0, 3.4, 0, 0xd8d8d8), pbox(2.6, 1.7, 2.6, 0, 3.64, 0, 0xf2f2ee),
        pbox(3.4, 0.2, 3.4, 0, 5.4, 0, 0xe8453c), pbox(2.64, 0.7, 2.64, 0, 4.5, 0, 0x2a4a5a),
      ]);
      const towerB = this.newBatch(towerGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), { cast: true, name: 'lifeguard' });
      for (const x of [-420, -210, 210, 420]) {
        towerB.addAt(x, 0.05, HALF + 44, 1, 1, 1, Math.PI);
        this.addCollider({ minX: x - 1.5, maxX: x + 1.5, minZ: HALF + 42.5, maxZ: HALF + 45.5, h: 5.6, thin: true, kind: 'lounger' });
      }
      towerB.build(g);
      // labelled beach entrance arch on the boardwalk + volleyball courts + surfboard racks
      for (const sx of [-1, 1]) this.plain(0.55, 7.6, 0.55, -120 + sx * 9, 0, HALF + 13, 0x8a5a3a, false, 0.8, 0.1);
      this.plain(19.5, 0.6, 0.7, -120, 7.3, HALF + 13, 0x9a6a44, false, 0.8, 0.1);
      this.signPlane({ text: 'PIER NINE BEACH', sub: 'SAND - SEA - BOARDWALK', c1: '#ff7a5a', c2: '#19e3ff' }, 16, -120, 6.1, HALF + 12.6, Math.PI);
      this.signPlane({ text: 'PIER NINE BEACH', sub: 'SAND - SEA - BOARDWALK', c1: '#ff7a5a', c2: '#19e3ff' }, 16, -120, 6.1, HALF + 13.4, 0);
      const netMat = new THREE.MeshBasicMaterial({ color: 0xf2f2ee, transparent: true, opacity: 0.4, side: THREE.DoubleSide });
      for (const vx of [-300, -60, 300]) {
        for (const sx of [-1, 1]) this.plain(0.16, 2.5, 0.16, vx + sx * 5, 0, HALF + 52, 0xe8e8e8, false, 0.6, 0.3);
        const net = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.0), netMat);
        net.position.set(vx, 1.9, HALF + 52); g.add(net);
        this.plain(10, 0.14, 0.08, vx, 2.42, HALF + 52, 0xff7a5a, false, 0.8, 0);
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), this.pbr(0xf2f0e8, 0.6, 0));
        ball.position.set(vx + 2.4, 0.36, HALF + 48); ball.castShadow = true; g.add(ball);
      }
      const surfGeo = new THREE.BoxGeometry(0.62, 2.7, 0.1); surfGeo.translate(0, 1.35, 0); surfGeo.rotateX(-0.22);
      const surfB = this.newBatch(paint(surfGeo, 0xffffff), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 }), { cast: true, name: 'surfboard' });
      const surfCols = [0xe8453c, 0x1f9ed1, 0xf2b630, 0x2dbd8a, 0xe36bb0, 0xf2f0e8];
      for (const rx of [-190, 60, 250]) for (let q = 0; q < 6; q++)
        surfB.addAt(rx + q * 0.95, 0.1, HALF + 18.5, 1, 1, 1, 0, col.setHex(surfCols[q % surfCols.length]));
      surfB.build(g);
      // port gate sign on the east quay
      for (const sz of [-1, 1]) this.plain(0.6, 9, 0.6, 662, 0, 120 + sz * 11, 0x8a4a24, false, 0.6, 0.5);
      this.signPlane({ text: 'IRONBELL PORT', sub: 'CARGO - CRANES - CUSTOMS', c1: '#ff7a1a', c2: '#ffd34a' }, 20, 661.6, 7.4, 120, -Math.PI / 2);
      const duneGeo = new THREE.ConeGeometry(0.55, 1.1, 6); duneGeo.translate(0, 0.55, 0);
      const duneB = this.newBatch(duneGeo, new THREE.MeshStandardMaterial({ roughness: 1 }), { name: 'dunegrass' });
      for (let i = 0; i < 130; i++) duneB.addAt(-600 + r3() * 1200, 0.02, HALF + 30 + r3() * 34, 0.8 + r3(), 0.8 + r3() * 0.9, 0.8 + r3(), r3() * 6, col.setHSL(0.26, 0.42, 0.3 + r3() * 0.16));
      duneB.build(g);
      // causeway to the lighthouse islet (south-east, visual landmark beyond the seawall)
      {
        const ax = 585, az = 688, bx = 905, bz = 845;
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), ang = Math.atan2(dx, dz);
        const deck = new THREE.Mesh(new THREE.BoxGeometry(11, 1.1, len), new THREE.MeshStandardMaterial({ color: 0x5a5e66, roughness: 0.85 }));
        deck.position.set((ax + bx) / 2, 2.6, (az + bz) / 2); deck.rotation.y = ang; deck.castShadow = true; deck.receiveShadow = true; g.add(deck);
        const railMat = new THREE.MeshStandardMaterial({ color: 0xd8dde6, roughness: 0.4, metalness: 0.6 });
        for (const sg of [-1, 1]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.9, len), railMat);
          rail.position.set((ax + bx) / 2 + Math.cos(ang) * sg * 5.2, 3.6, (az + bz) / 2 - Math.sin(ang) * sg * 5.2);
          rail.rotation.y = ang; g.add(rail);
        }
        const pylonB = new InstanceBatch(pcyl(1.5, 1.9, 5.5, 8, 0, -2.6, 0, 0x8a8e96), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), { name: 'causewaypylon' });
        const lampPostB = new InstanceBatch(pcyl(0.09, 0.09, 5.4, 6, 0, 0, 0, 0x30343c), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.6, roughness: 0.5 }), { name: 'causewaylamp' });
        const lampHeadB = new InstanceBatch(new THREE.SphereGeometry(0.34, 8, 6), this.lampMat, { name: 'causewaylamphead' });
        for (let t = 0.06; t < 1; t += 0.09) {
          const x = ax + dx * t, z = az + dz * t;
          pylonB.addAt(x, 0, z);
          const sg = (Math.round(t * 100) % 2) ? 1 : -1;
          const lx = x + Math.cos(ang) * sg * 4.8, lz = z - Math.sin(ang) * sg * 4.8;
          lampPostB.addAt(lx, 3.1, lz); lampHeadB.addAt(lx, 8.6, lz);
        }
        pylonB.build(g); lampPostB.build(g); lampHeadB.build(g);
        // islet + striped lighthouse with rotating beam
        const islet = new THREE.Mesh(new THREE.CylinderGeometry(58, 74, 5, 26), new THREE.MeshStandardMaterial({ color: 0x7a9a62, roughness: 1 }));
        islet.position.set(bx + 26, 0.4, bz + 18); islet.receiveShadow = true; g.add(islet);
        const isletSand = new THREE.Mesh(new THREE.CylinderGeometry(76, 92, 2.4, 26), new THREE.MeshStandardMaterial({ color: 0xc9b490, roughness: 1 }));
        isletSand.position.set(bx + 26, -0.7, bz + 18); g.add(isletSand);
        const lx = bx + 34, lz = bz + 8;
        const stripeCols = [0xe8453c, 0xf2f0e8, 0xe8453c, 0xf2f0e8, 0xe8453c];
        for (let i = 0; i < 5; i++) {
          const seg = new THREE.Mesh(new THREE.CylinderGeometry(3.4 - i * 0.32, 3.7 - i * 0.32, 6.4, 14), new THREE.MeshStandardMaterial({ color: stripeCols[i], roughness: 0.7 }));
          seg.position.set(lx, 2.9 + i * 6.4 + 3.2, lz); seg.castShadow = true; g.add(seg);
        }
        const lampRoom = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 3, 10), this.neonMat(0xffe2a0, 1.6));
        lampRoom.position.set(lx, 36.4, lz); g.add(lampRoom);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(2.9, 3.2, 10), new THREE.MeshStandardMaterial({ color: 0x2a2e38, roughness: 0.6 }));
        cap.position.set(lx, 39.5, lz); g.add(cap);
        const beam = new THREE.Group(); beam.position.set(lx, 36.4, lz);
        const beamMesh = new THREE.Mesh(new THREE.ConeGeometry(9, 190, 14, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xffe8b0, transparent: true, opacity: 0.13, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
        beamMesh.rotation.z = Math.PI / 2; beamMesh.position.x = 95; beam.add(beamMesh); g.add(beam); this.beam = beam;
        for (let i = 0; i < 7; i++) this.dressingTrees?.add(bx + 2 + r3() * 52, 2.9, bz - 6 + r3() * 48, true);
        this.signPlane({ text: 'KESTREL LIGHT', sub: 'CAUSEWAY - KEEPERS ONLY', c1: '#ffd34a', c2: '#ffffff' }, 12, ax - 6, 6.5, az - 4, Math.PI / 4);
      }
      // distant islets on the horizon (silhouettes; fog does the rest)
      const farMat = new THREE.MeshStandardMaterial({ color: 0x4a6a72, roughness: 1 });
      for (const [ix, iz, ir, ih] of [[-1150, -520, 300, 70], [260, -1300, 380, 92], [1220, -380, 260, 58], [-1240, 620, 280, 52]] as const) {
        const m = new THREE.Mesh(new THREE.ConeGeometry(ir, ih, 18), farMat);
        m.position.set(ix, ih / 2 - 6, iz); m.scale.z = 0.62; g.add(m);
      }
    }
    this.dressingTrees?.build();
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


  /**
   * User-uploaded models (optimized offline into public/models/user/*.glb; see ASSETS.md
   * for licences/credits). Every load is optional: a missing file just skips that model.
   * Buildings go on empty lots in matching districts; crowd/car/city-model/phone are
   * placed at named spots. All groups distance-culled in update().
   */
  private async buildUserModels(g: THREE.Group, assets: Assets | null) {
    if (!assets) return;
    const load = async (name: string) => {
      const gltf = await assets.load(`models/user/${name}.glb`);
      if (!gltf) { this.userModelReport.push(`${name}: FAILED to load, skipped`); return null; }
      const obj = gltf.scene;
      obj.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      return { obj, animations: gltf.animations };
    };
    /** Scale so the model's height (or footprint width) hits `target`, centre it on x/z, sit on y. */
    const place = (obj: THREE.Object3D, x: number, y: number, z: number, ry: number, target: number, by: 'height' | 'width' | 'length', collideH = 0) => {
      const box = new THREE.Box3().setFromObject(obj);
      const size = box.getSize(new THREE.Vector3());
      const dim = by === 'height' ? size.y : by === 'width' ? Math.max(size.x, size.z) : Math.max(size.x, size.z);
      const sc = target / Math.max(0.001, dim);
      const wrap = new THREE.Group();
      obj.scale.setScalar(sc);
      obj.position.set(-(box.min.x + box.max.x) / 2 * sc, -box.min.y * sc, -(box.min.z + box.max.z) / 2 * sc);
      wrap.add(obj); wrap.position.set(x, y, z); wrap.rotation.y = ry;
      g.add(wrap);
      const w = size.x * sc, d = size.z * sc, h = size.y * sc;
      const cw = Math.abs(Math.sin(ry)) > 0.7 ? d : w, cd = Math.abs(Math.sin(ry)) > 0.7 ? w : d;
      if (collideH > 0) this.addCollider({ minX: x - cw / 2, maxX: x + cw / 2, minZ: z - cd / 2, maxZ: z + cd / 2, h: y + Math.min(h, collideH) });
      this.userGroups.push({ obj: wrap, x, z, r: Math.max(w, d) });
      return { w, d, h };
    };
    const usedLots = new Set<string>();
    const lotFor = (districts: District[]) => {
      for (const lot of this.emptyLots) {
        const k = `${lot.x},${lot.z}`;
        if (districts.includes(lot.d) && !usedLots.has(k)) { usedLots.add(k); return lot; }
      }
      return null;
    };
    // CCity building set (USDZ -> GLB) + neighbourhood house, on empty lots per district
    const buildings: [string, District[], number, string][] = [
      ['clinic', ['glass', 'mixed'], 13, 'CLINIC'],
      ['paramount', ['glass'], 19, 'PARAMOUNT CINEMA'],
      ['laundrette', ['lowrail', 'mixed'], 8, 'LAUNDRETTE'],
      ['pawnshop', ['lowrail'], 10, 'PAWN SHOP'],
      ['fishfactory', ['ironbell', 'halberd'], 12, 'FISH FACTORY'],
      ['apartments', ['mixed'], 13, 'MARLOWE APARTMENTS'],
      ['projects', ['mixed', 'lowrail'], 18, 'KESTREL PROJECTS'],
      ['neighbourhood-house', ['mixed'], 11, 'NEIGHBOURHOOD HOUSE'],
    ];
    for (const [name, districts, height, label] of buildings) {
      const lot = lotFor(districts); if (!lot) { this.userModelReport.push(`${name}: no empty lot`); continue; }
      const m = await load(name); if (!m) continue;
      const ry = Math.PI; // CCity fronts face -z in source; turn them to the south street
      const { d } = place(m.obj, lot.x, 0.12, lot.z, ry, height, 'height', height);
      this.signPlane({ text: label, sub: 'NOVA KESTREL', c1: '#ffd34a', c2: '#ffffff' }, Math.min(13, height), lot.x, height + 1.6, lot.z + d / 2 + 0.4, 0);
      this.userModelReport.push(`${name}: placed at ${Math.round(lot.x)},${Math.round(lot.z)} (${lot.d})`);
    }
    // animated crowd (Just People) at the market + food street
    for (const [x, z, ry] of [[-360, 58, 0.4], [-280, -18, -0.3]] as const) {
      const m = await load('people'); if (!m) break;
      m.obj.traverse((o) => { const mm = o as THREE.Mesh; if (mm.isMesh) mm.castShadow = false; });
      place(m.obj, x, 0.12, z, ry, 1.78, 'height', 0);
      if (m.animations.length) {
        const mixer = new THREE.AnimationMixer(m.obj);
        const act = mixer.clipAction(m.animations[0]);
        act.timeScale = 0.92; act.time = m.animations[0].duration * 0.37; act.play(); // offset phase/rate so the crowd clip does not read as one synced loop
        this.userMixers.push({ mixer, x, z });
      }
      this.userModelReport.push(`people: crowd at ${x},${z} anims=${m.animations.length}`);
    }
    // debadged generic GT coupe show car at Rustjaw Garage
    {
      const m = await load('gt-coupe');
      if (m) {
        place(m.obj, -492, 0.12, -492, Math.PI / 5, 4.7, 'length', 1.4);
        this.signPlane({ text: 'CINDER GT COUPE', sub: 'SHOW CAR - NOT FOR SALE', c1: '#ff7a1a', c2: '#ffd34a' }, 6, -492, 2.9, -487.5, 0);
        this.userModelReport.push('gt-coupe: show car at Rustjaw Garage');
      }
    }
    // city-map diorama as a university exhibit on a plinth
    {
      const m = await load('city-model');
      if (m) {
        this.plain(18, 1.0, 14, -8, 0, -500, 0x3a4250, true, 0.6, 0.3);
        m.obj.traverse((o) => { const mm = o as THREE.Mesh; if (mm.isMesh) mm.castShadow = false; });
        place(m.obj, -8, 1.0, -500, 0.3, 16, 'width', 0);
        this.signPlane({ text: 'NOVA KESTREL', sub: 'CITY MODEL - UNIVERSITY EXHIBIT', c1: '#7fe8ff', c2: '#ffffff' }, 7, -8, 3.6, -492.4, 0);
        this.userModelReport.push('city-model: university exhibit');
      }
    }
    // smart-phone props on food-street tables + a market stall
    {
      const m = await load('phone');
      if (m) {
        const spots: [number, number, number, number][] = [[-306, 0.92, -29.4, 0.6], [-280, 0.92, -50.6, 2.2], [-254, 0.92, -29.4, 1.4], [-360, 1.25, 42, 0.9]];
        spots.forEach(([x, y, z, ry], i) => {
          const obj = i === 0 ? m.obj : m.obj.clone(true);
          place(obj, x, y, z, ry, 0.26, 'length', 0);
        });
        this.userModelReport.push('phone: 4 table props');
      }
    }
    // CCity street lamps flanking the downtown plaza
    for (const x of [-152, -138, -102, -88]) {
      const m = await load('streetlamp'); if (!m) break;
      place(m.obj, x, 0.12, 92, 0, 6.5, 'height', 6.5);
    }
    for (const line of this.userModelReport) this.propReport.push('user-model ' + line);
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
        this.signPlane({ text: 'POLICE STATION', sub: 'NOVA WATCH - REPORT HERE', c1: '#4a9aff', c2: '#ffffff' }, 15, cx, 6.2, cz + 20.3, 0);
        for (const dx of [-15, 15]) { // marked police cars out front
          const ax = cx + dx, az = cz + 27;
          this.plain(1.9, 0.75, 4.6, ax, 0.35, az, 0xf0f2f4, true, 0.35, 0.4);
          this.plain(1.7, 0.65, 2.3, ax, 1.1, az - 0.2, 0x1d2732, false, 0.15, 0.5);
          this.plain(1.94, 0.34, 4.64, ax, 0.62, az, 0x1f4a9a, false, 0.4, 0.3);
          this.neon(0.55, 0.22, 0.55, ax - 0.45, 1.78, az - 0.2, 0xff2a2a, 2.0);
          this.neon(0.55, 0.22, 0.55, ax + 0.45, 1.78, az - 0.2, 0x2a6aff, 2.0);
          for (const wx of [-1, 1]) for (const wz of [-1.5, 1.5]) this.plain(0.32, 0.72, 0.72, ax + wx * 0.88, 0, az + wz, 0x0c0c0e, false, 0.95, 0);
        }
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
        this.plain(38, 0.5, 10, cx, 6.4, cz + 25, 0x2a3446, false, 0.4, 0.6); // departure canopy
        this.neon(38, 0.35, 0.4, cx, 6.4, cz + 30.1, 0x7fe8ff, 1.9);
        for (const dx of [-17, 0, 17]) this.plain(0.6, 6.4, 0.6, cx + dx, 0, cz + 29.4, 0xcfd6dc, false, 0.4, 0.7);
        for (const dx of [-11, 11]) { // shuttle buses at the kerb
          const ax = cx + dx, az = cz + 25;
          this.plain(2.6, 2.9, 10.5, ax, 0.5, az, 0xe8ecf2, true, 0.35, 0.4);
          this.plain(2.64, 1.0, 10.54, ax, 2.2, az, 0x1d3a52, false, 0.15, 0.6);
          this.neon(2.64, 0.3, 10.54, ax, 1.15, az, 0x7fe8ff, 1.6);
          for (const wx of [-1, 1]) for (const wz of [-3.6, 3.6]) this.plain(0.4, 1.0, 1.0, ax + wx * 1.2, 0, az + wz, 0x0c0c0e, false, 0.95, 0);
        }
        break;
      }

      case 'hospital': {
        // white slab + red cross (roof + facade), emergency canopy and ambulance bay
        this.fbox(48, 20, 30, cx, 0, cz - 8, 0xe8ecec);
        this.fbox(30, 9, 22, cx - 6, 20, cz - 8, 0xdfe6e8);
        this.neon(48.4, 0.8, 30.4, cx, 20, cz - 8, 0xff4040, 1.5);
        // roof cross (visible from the air / minimap-height views)
        this.plain(14, 0.5, 4.4, cx - 6, 29, cz - 8, 0xd81f26, false, 0.5, 0);
        this.plain(4.4, 0.5, 14, cx - 6, 29, cz - 8, 0xd81f26, false, 0.5, 0);
        // facade cross + signs
        this.neon(2.2, 7, 0.4, cx - 19, 11, cz + 7.3, 0xff2a2a, 2.0);
        this.neon(7, 2.2, 0.4, cx - 19, 13.4, cz + 7.3, 0xff2a2a, 2.0);
        this.signPlane({ text: 'ST CINDER HOSPITAL', sub: 'EMERGENCY - OPEN 24H', c1: '#ff4040', c2: '#ffffff' }, 24, cx + 4, 15.5, cz + 7.3, 0);
        this.signPlane({ text: 'EMERGENCY', sub: 'AMBULANCE BAY', c1: '#ff4040', c2: '#ffd34a' }, 13, cx + 8, 6.4, cz + 24, 0);
        // entrance glass + canopy on columns, red ground cross in the bay
        this.plain(16, 4.6, 0.4, cx - 10, 0, cz + 7.2, 0x2a4a5a, false, 0.15, 0.6);
        this.plain(30, 0.5, 12, cx + 8, 5.2, cz + 18, 0xf0f2f2, false, 0.5, 0.2);
        this.neon(30, 0.35, 0.4, cx + 8, 5.2, cz + 24.1, 0xff4040, 1.9);
        for (const dx of [-6, 8, 22]) this.plain(0.6, 5.2, 0.6, cx + dx, 0, cz + 23.4, 0xcfd6dc, false, 0.4, 0.6);
        this.plain(10, 0.06, 3, cx + 8, 0.14, cz + 27, 0xd81f26, false, 0.8, 0);
        this.plain(3, 0.06, 10, cx + 8, 0.14, cz + 27, 0xd81f26, false, 0.8, 0);
        // two ambulances in the bay
        for (const dx of [0, 15]) {
          const ax = cx + dx, az = cz + 17;
          this.plain(2.3, 2.2, 6.4, ax, 0.45, az, 0xf4f6f6, true, 0.35, 0.3);
          this.plain(2.34, 0.55, 6.44, ax, 1.55, az, 0xd81f26, false, 0.4, 0.2);
          this.plain(2.1, 0.8, 1.4, ax, 1.7, az + 3.4, 0x1d2732, false, 0.15, 0.5);
          this.neon(0.7, 0.7, 0.2, ax, 2.75, az - 1, 0xff2a2a, 2.2);
          for (const wx of [-1, 1]) for (const wz of [-2.2, 2.2]) this.plain(0.35, 0.8, 0.8, ax + wx * 1.05, 0, az + wz, 0x0c0c0e, false, 0.95, 0);
        }
        // helipad ring on the side roof + flag
        const pad = new THREE.Mesh(new THREE.RingGeometry(5.4, 6.4, 26), this.pbr(0xf2f2ee, 0.8, 0));
        pad.rotation.x = -Math.PI / 2; pad.position.set(cx + 17, 20.15, cz - 8); g.add(pad);
        this.plain(0.18, 11, 0.18, cx - 27, 0, cz + 24, 0xcfd6dc, false, 0.4, 0.7);
        this.plain(0.08, 2.2, 3.4, cx - 27, 8.6, cz + 25.8, 0xffffff, false, 0.85, 0);
        this.neon(0.1, 0.7, 2.2, cx - 27, 9.35, cz + 25.8, 0xff2a2a, 1.4);
        this.neon(0.1, 2.2, 0.7, cx - 27, 8.6, cz + 25.8, 0xff2a2a, 1.4);
        break;
      }
      case 'university': {
        // brick main hall + clock tower, side halls, green quad with paths and banners
        const quad = new THREE.Mesh(new THREE.PlaneGeometry(64, 64), new THREE.MeshStandardMaterial({ color: 0x35784a, roughness: 1 }));
        quad.rotation.x = -Math.PI / 2; quad.position.set(cx, 0.14, cz); quad.receiveShadow = true; g.add(quad);
        const pathMat2 = this.pbr(0xc2b6a0, 0.95, 0);
        for (const ry of [0, Math.PI / 2]) { const pp = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 64), pathMat2); pp.rotation.x = -Math.PI / 2; pp.rotation.z = ry; pp.position.set(cx, 0.16, cz + 8); pp.receiveShadow = true; g.add(pp); }
        this.fbox(44, 15, 18, cx, 0, cz - 20, 0x9a5a44);
        const roofU = new THREE.Mesh(new THREE.ConeGeometry(26, 6, 4), this.pbr(0x4a3a44, 0.85, 0.1));
        roofU.rotation.y = Math.PI / 4; roofU.scale.set(1.28, 1, 0.62); roofU.position.set(cx, 18, cz - 20); roofU.castShadow = true; g.add(roofU);
        this.fbox(11, 30, 11, cx, 0, cz - 20, 0xa8644c); // clock tower
        const clock = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.1, 0.35, 22), this.pbr(0xf4ecd8, 0.6, 0));
        clock.rotation.x = Math.PI / 2; clock.position.set(cx, 25.5, cz - 14.3); g.add(clock);
        this.plain(0.28, 2.4, 0.12, cx, 25.5, cz - 14.05, 0x1a1c20, false);
        const hand = this.plain(0.28, 1.7, 0.12, cx + 0.7, 24.9, cz - 14.05, 0x1a1c20, false); hand.rotation.z = -1.1;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(8.4, 9, 4), this.pbr(0x2e4a52, 0.7, 0.2));
        spire.rotation.y = Math.PI / 4; spire.position.set(cx, 34.5, cz - 20); spire.castShadow = true; g.add(spire);
        this.neon(0.8, 0.8, 0.8, cx, 39.2, cz - 20, 0xffd34a, 2.0);
        for (const sx of [-1, 1]) { // side halls (library / science)
          this.fbox(16, 11, 30, cx + sx * 24, 0, cz + 6, sx < 0 ? 0xb08a62 : 0x8a9aa8);
          const r2m = new THREE.Mesh(new THREE.ConeGeometry(13.5, 4.5, 4), this.pbr(0x5a3a30, 0.85, 0.1));
          r2m.rotation.y = Math.PI / 4; r2m.scale.set(0.85, 1, 1.45); r2m.position.set(cx + sx * 24, 13.2, cz + 6); r2m.castShadow = true; g.add(r2m);
        }
        this.signPlane({ text: 'CINDERLIGHT UNIVERSITY', sub: 'EST 1962 - ALL ARE WELCOME', c1: '#ffd34a', c2: '#ffffff' }, 24, cx, 12.6, cz - 10.7, 0);
        this.signPlane({ text: 'LIBRARY', sub: 'OPEN TIL LATE', c1: '#7dff5a', c2: '#ffffff' }, 9, cx - 24, 8.6, cz + 21.3, 0);
        this.signPlane({ text: 'SCIENCE HALL', sub: 'LABS - LECTURES', c1: '#19e3ff', c2: '#ffffff' }, 9, cx + 24, 8.6, cz + 21.3, 0);
        for (let q = -3; q <= 3; q++) this.plain(0.7, 7.5, 0.7, cx + q * 3.4, 0, cz - 9.6, 0xf0e8d8, false, 0.5, 0); // colonnade
        this.plain(26, 0.6, 3.4, cx, 7.5, cz - 9.6, 0xf0e8d8, false);
        for (const sx of [-1, 1]) { // banner poles on the quad
          this.plain(0.16, 10, 0.16, cx + sx * 9, 0, cz + 16, 0xcfd6dc, false, 0.4, 0.7);
          this.plain(0.07, 4.2, 1.5, cx + sx * 9, 5.6, cz + 16.85, sx < 0 ? 0x7a1f3a : 0x1f4a7a, false, 0.85, 0);
        }
        const fount = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.5, 0.8, 20), this.pbr(0xc8c2b4, 0.7, 0));
        fount.position.set(cx, 0.55, cz + 8); fount.castShadow = true; g.add(fount);
        this.addCollider({ minX: cx - 4.5, maxX: cx + 4.5, minZ: cz + 3.5, maxZ: cz + 12.5, h: 1, thin: true, kind: 'barrier' });
        break;
      }
      case 'foodstreet': {
        // two rows of small restaurants/cafes facing a pedestrian lane with tables
        const lane = new THREE.Mesh(new THREE.PlaneGeometry(66, 15), this.pbr(0xa8845e, 0.95, 0));
        lane.rotation.x = -Math.PI / 2; lane.position.set(cx, 0.15, cz); lane.receiveShadow = true; g.add(lane);
        const foods: [string, string, string][] = [
          ['NOODLE BAR', 'HAND-PULLED DAILY', '#ff3fb4'], ['BURGER BARN', 'SMASHED + STACKED', '#ff7a1a'],
          ['CAFE LUMEN', 'COFFEE - CAKES', '#19e3ff'], ['PIZZA FORNO', 'WOOD FIRED', '#ff4040'],
          ['SUSHI KAI', 'FRESH FROM THE PIER', '#4fffd0'], ['BAKERY ANA', 'BREAD AT DAWN', '#ffd34a'],
          ['TACO SOL', 'HOT SAUCE BAR', '#7dff5a'], ['KEBAB HOUSE', 'CHARCOAL GRILL', '#ffb020'],
          ['TEA GARDEN', 'HERBAL + SWEET', '#9ad67a'], ['DESSERT LAB', 'ICE CREAM - WAFFLES', '#ff8ac8'],
        ];
        const unitCols = [0xc86a4a, 0xd8a85a, 0x7aa8a0, 0xc85a6a, 0x8a7ab8, 0xd8c8a0, 0xa8c86a, 0xc89a5a, 0x6a9a7a, 0xd88ab8];
        foods.forEach(([nm, sub, c1], idx) => {
          const north = idx < 5, q = idx % 5;
          const ux = cx - 26 + q * 13, uz = cz + (north ? -19 : 19);
          const face = north ? 1 : -1;
          this.fbox(11.5, 7.5 + (idx % 3), 13, ux, 0, uz, unitCols[idx]);
          this.plain(9, 3.4, 0.35, ux, 0, uz + face * 6.7, 0x2a3a44, false, 0.15, 0.5); // glass front
          const awn = this.plain(10.5, 0.16, 3.2, ux, 3.9, uz + face * 8, new THREE.Color(c1).getHex(), false, 0.85, 0);
          awn.rotation.x = face * 0.38;
          this.signPlane({ text: nm, sub, c1, c2: '#ffffff' }, 9.5, ux, 5.9, uz + face * 6.75, north ? 0 : Math.PI);
          for (const tx of [-3, 0.5, 3.6]) { // pavement tables + stools
            const px2 = ux + tx, pz2 = uz + face * 10.6;
            this.plain(1.3, 0.1, 1.3, px2, 0.78, pz2, 0xf0e8d8, false, 0.7, 0);
            this.plain(0.14, 0.78, 0.14, px2, 0, pz2, 0x30343c, false, 0.5, 0.6);
            this.plain(0.45, 0.5, 0.45, px2 - 1, 0, pz2, 0x6b4a2a, false, 0.85, 0);
            this.plain(0.45, 0.5, 0.45, px2 + 1, 0, pz2, 0x6b4a2a, false, 0.85, 0);
          }
        });
        this.signPlane({ text: 'FOOD STREET', sub: 'EAT - DRINK - WANDER', c1: '#ff9a3a', c2: '#ffd34a' }, 15, cx - 34.5, 6.8, cz, -Math.PI / 2);
        this.signPlane({ text: 'FOOD STREET', sub: 'OPEN LATE', c1: '#ff9a3a', c2: '#ffd34a' }, 15, cx + 34.5, 6.8, cz, Math.PI / 2);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.plain(0.5, 7.4, 0.5, cx + sx * 34, 0, cz + sz * 6.4, 0x8a3324, false, 0.7, 0.2);
        break;
      }
      case 'market': {
        // market hall + rows of canopy stalls with crates (shops for the whole town)
        this.fbox(46, 10, 20, cx, 0, cz - 18, 0xb89a72);
        const mroof = new THREE.Mesh(new THREE.ConeGeometry(28, 7, 4), this.pbr(0x315c4d, 0.8, 0.15));
        mroof.rotation.y = Math.PI / 4; mroof.scale.set(1.32, 1, 0.66); mroof.position.set(cx, 13.5, cz - 18); mroof.castShadow = true; g.add(mroof);
        this.plain(38, 4.2, 0.4, cx, 0, cz - 7.8, 0x2a3a44, false, 0.15, 0.5);
        this.signPlane({ text: 'LOWRAIL MARKET', sub: 'FOOD - CLOTHES - EVERYTHING', c1: '#7dff5a', c2: '#ffd34a' }, 22, cx, 8.2, cz - 7.7, 0);
        const stallGeo2 = pmerge([pbox(3.4, 1.0, 1.6, 0, 0, 0, 0x5a4a3a), pbox(0.1, 2.7, 0.1, -1.6, 0, -0.8, 0x30343c), pbox(0.1, 2.7, 0.1, 1.6, 0, -0.8, 0x30343c), pbox(0.1, 2.4, 0.1, -1.6, 0, 0.8, 0x30343c), pbox(0.1, 2.4, 0.1, 1.6, 0, 0.8, 0x30343c), pbox(3.9, 0.1, 2.3, 0, 2.6, 0, 0xffffff), pbox(0.7, 0.4, 0.6, -1, 1.0, 0, 0xc2452d), pbox(0.7, 0.4, 0.6, 0, 1.0, 0, 0x6aa84a), pbox(0.7, 0.35, 0.6, 1, 1.0, 0, 0xe8a63a)]);
        const stallB2 = new InstanceBatch(stallGeo2, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), { cast: true, name: 'marketstall' });
        const stallCols = [0xd9382e, 0x2e7dd9, 0xe8b02e, 0x2ea86a, 0xd9582e, 0x8a3ad9];
        const colM = new THREE.Color(); let si = 0;
        for (const rz of [2, 12, 22]) for (let q = 0; q < 7; q++) {
          const sx2 = cx - 27 + q * 9, sz2 = cz + rz;
          stallB2.addAt(sx2, 0.12, sz2, 1, 1, 1, rz === 12 ? Math.PI : 0, colM.setHex(stallCols[si++ % stallCols.length]));
          this.addCollider({ minX: sx2 - 1.8, maxX: sx2 + 1.8, minZ: sz2 - 0.95, maxZ: sz2 + 0.95, h: 2.7, thin: true, kind: 'bench' });
          this.blobB.addAt(sx2, 0.135, sz2, 4.2, 1, 2.6);
        }
        stallB2.build(g);
        for (let q = 0; q < 8; q++) this.plain(1.1, 1.1, 1.1, cx - 30 + q * 8.6, 0, cz + 29, q % 2 ? 0x8a6a44 : 0x6b4a2a, true, 0.9, 0);
        break;
      }
      case 'park': case 'pierpark': {
        if (type === 'pierpark') break;
        const pond = new THREE.Mesh(new THREE.CircleGeometry(12, 28), new THREE.MeshStandardMaterial({ color: 0x1a6a78, roughness: 0.04, metalness: 0.1 })); pond.rotation.x = -Math.PI / 2; pond.position.set(cx, 0.15, cz); g.add(pond);
        const ring = new THREE.Mesh(new THREE.RingGeometry(12, 13.2, 28), this.pbr(0x9a948a, 0.8, 0)); ring.rotation.x = -Math.PI / 2; ring.position.set(cx, 0.16, cz); g.add(ring);
        for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(3, 26), this.pbr(0xb8ae9a, 0.9, 0)); p.rotation.x = -Math.PI / 2; p.rotation.z = a; p.position.set(cx + Math.sin(a) * 26, 0.15, cz + Math.cos(a) * 26); g.add(p); }
        this.signPlane({ text: 'OASIS GARDENS', sub: 'PARK - POND - PICNICS', c1: '#4ad67a', c2: '#ffffff' }, 13, cx, 5.6, cz + 31, 0);
        for (const sx of [-1, 1]) this.plain(0.4, 5.6, 0.4, cx + sx * 7.5, 0, cz + 31, 0x5a4632, false, 0.85, 0);
        for (const [bx2, bz2] of [[-17, 10], [17, 10], [-17, -12], [17, -12]] as const) {
          this.plain(2.2, 0.12, 0.6, cx + bx2, 0.5, cz + bz2, 0x6b4a2a, true, 0.85, 0);
          this.plain(2.2, 0.55, 0.1, cx + bx2, 0.62, cz + bz2 - 0.3, 0x6b4a2a, false, 0.85, 0);
        }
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
    { const dt = Math.min(0.1, Math.max(0, t - this._lastT));
      for (const mx of this.userMixers) if (!cam || Math.hypot(mx.x - cam.x, mx.z - cam.z) < propDist) mx.mixer.update(dt);
      if (cam) for (const u of this.userGroups) u.obj.visible = Math.hypot(u.x - cam.x, u.z - cam.z) < propDist + u.r; }
    if (this.wheel) { // beachfront ferris wheel: rim turns, cabins stay upright on the rim
      const a = t * 0.07; this.wheel.rotation.z = a;
      if (this.wheelCabins) {
        const m4 = new THREE.Matrix4();
        for (let i = 0; i < 12; i++) {
          const ca = a + (i / 12) * Math.PI * 2;
          m4.makeTranslation(120 + Math.cos(ca) * 21, 25 + Math.sin(ca) * 21, 610);
          this.wheelCabins.setMatrixAt(i, m4);
        }
        this.wheelCabins.instanceMatrix.needsUpdate = true;
      }
    }
    if (this.beam) { this.beam.rotation.y = t * 0.22; this.beam.visible = night > 0.25; }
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

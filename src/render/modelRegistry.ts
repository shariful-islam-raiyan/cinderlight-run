import * as THREE from 'three';
import type { Assets } from './assets';
import { setCharacterParts, type CarKind } from '../entities/models';
import { isBlenderCar, prepareBlenderCar } from '../entities/blenderCar';

/** Licensed GLB cars ingested by `npm run ingest:glb` (listed in public/models/manifest.json). Empty when no GLB was ingested. */
const cars = new Map<CarKind, THREE.Object3D>();
export const carGLB = (k: CarKind) => cars.get(k);
export const registryReport: string[] = [];

export async function loadModelManifest(assets: Assets) {
  try {
    const r = await fetch(new URL('models/manifest.json', document.baseURI)); if (!r.ok) { registryReport.push('no manifest: procedural cars/characters only'); return; }
    const m = await r.json() as { cars?: Record<string, { url: string }>; characters?: Record<string, { url: string; rigged: boolean }> };
    for (const [k, v] of Object.entries(m.cars ?? {})) {
      const g = await assets.load(v.url); if (!g) { registryReport.push(`car ${k}: GLB failed to load, using procedural`); continue; }
      if (isBlenderCar(g.scene)) { prepareBlenderCar(g.scene); registryReport.push(`car ${k}: Blender original GLB ${v.url}`); } else registryReport.push(`car ${k}: GLB ${v.url}`);
      cars.set(k as CarKind, g.scene);
    }
    const cp = (m as { characterParts?: { url: string } }).characterParts;
    if (cp) {
      const parts = await assets.loadNamedMeshes(cp.url);
      if (parts) { setCharacterParts(parts); registryReport.push(`characters: Blender original head/face, hair, hands+fingers, sneakers, jacket trim (${parts.length} parts, ${cp.url})`); } else registryReport.push('characters: Blender parts failed to load, procedural head/hands/shoes');
    }
    for (const k of Object.keys(m.characters ?? {})) registryReport.push(`character ${k}: validated GLB present (animation mapping not integrated, procedural rig used)`);
  } catch { registryReport.push('manifest unreadable: procedural only'); }
}

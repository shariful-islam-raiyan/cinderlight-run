import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';

/** Resolve a project file relative to the page (works with vite base './'). */
export const assetUrl = (p: string) => new URL(p, document.baseURI).toString();

/**
 * GLB loading with Draco + KTX2 + Meshopt. Decoder files are served from this project
 * (public/draco, public/basis), never from a CDN. Every load has a procedural fallback.
 */
export class Assets {
  private gltf: GLTFLoader;
  private draco: DRACOLoader;
  private ktx2: KTX2Loader;
  private cache = new Map<string, Promise<GLTF | null>>();
  loaded = 0; failed = 0;
  report: { url: string; ok: boolean; note: string }[] = [];

  constructor(renderer: THREE.WebGLRenderer) {
    this.draco = new DRACOLoader().setDecoderPath(assetUrl('draco/'));
    this.ktx2 = new KTX2Loader().setTranscoderPath(assetUrl('basis/')).detectSupport(renderer);
    this.gltf = new GLTFLoader().setDRACOLoader(this.draco).setKTX2Loader(this.ktx2).setMeshoptDecoder(MeshoptDecoder);
  }

  /** Returns null (and records the failure) instead of throwing, so callers use their fallback. */
  load(url: string): Promise<GLTF | null> {
    let p = this.cache.get(url);
    if (!p) {
      p = this.gltf.loadAsync(assetUrl(url)).then((g) => { this.loaded++; this.report.push({ url, ok: true, note: '' }); return g; })
        .catch((e) => { this.failed++; this.report.push({ url, ok: false, note: String(e?.message || e) }); return null; });
      this.cache.set(url, p);
    }
    return p;
  }

  /** First mesh geometry + material found in a GLB, or null. */
  async loadMesh(url: string): Promise<{ geo: THREE.BufferGeometry; mat: THREE.Material } | null> {
    const g = await this.load(url); if (!g) return null;
    let found: THREE.Mesh | null = null;
    g.scene.updateMatrixWorld(true);
    g.scene.traverse((o) => { if (!found && (o as THREE.Mesh).isMesh) found = o as THREE.Mesh; });
    if (!found) return null;
    const m = found as THREE.Mesh; const geo = m.geometry.clone(); geo.applyMatrix4(m.matrixWorld);
    return { geo, mat: m.material as THREE.Material };
  }

  loadMeshes(url: string) { return loadMeshes.call(this, url); }
  loadNamedMeshes(url: string) { return loadNamedMeshes.call(this, url); }
  dispose() { this.draco.dispose(); this.ktx2.dispose(); }
}

/** Load a Poly Haven CC0 EXR (512px) from public/hdri. */
export function loadEXR(name: string): Promise<THREE.Texture | null> {
  return new EXRLoader().loadAsync(assetUrl(`hdri/${name}.exr`)).then((t) => { t.mapping = THREE.EquirectangularReflectionMapping; return t; }).catch(() => null);
}

/** Every mesh primitive found in a GLB as {geo (world-baked), mat}, so multi-material props can be instanced per primitive. */
export async function loadMeshes(this: Assets, url: string): Promise<{ geo: THREE.BufferGeometry; mat: THREE.Material }[] | null> {
  const g = await this.load(url); if (!g) return null;
  const out: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
  g.scene.updateMatrixWorld(true);
  g.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const geo = m.geometry.clone(); geo.applyMatrix4(m.matrixWorld); out.push({ geo, mat: m.material as THREE.Material }); } });
  return out.length ? out : null;
}

/** Like loadMeshes but keeps the glTF node name of every mesh (character parts are named <bone>__<Role>). */
export async function loadNamedMeshes(this: Assets, url: string): Promise<{ name: string; geo: THREE.BufferGeometry }[] | null> {
  const g = await this.load(url); if (!g) return null;
  const out: { name: string; geo: THREE.BufferGeometry }[] = [];
  g.scene.updateMatrixWorld(true);
  g.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const geo = m.geometry.clone(); geo.applyMatrix4(m.matrixWorld); out.push({ name: m.name || (m.parent?.name ?? ''), geo }); } });
  return out.length ? out : null;
}

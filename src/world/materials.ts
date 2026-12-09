import * as THREE from 'three';
import { mulberry32 } from '../util';

// ------------------------------------------------------------------ procedural PBR textures (all original, generated in code)
function hash2(x: number, y: number, seed: number) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}
/** Tileable value noise on a size x size grid with the given lattice period. */
function tNoise(size: number, period: number, seed: number) {
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = (x / size) * period, fy = (y / size) * period; const ix = Math.floor(fx), iy = Math.floor(fy);
    const tx = fx - ix, ty = fy - iy; const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = hash2(ix % period, iy % period, seed), b = hash2((ix + 1) % period, iy % period, seed), c = hash2(ix % period, (iy + 1) % period, seed), d = hash2((ix + 1) % period, (iy + 1) % period, seed);
    out[y * size + x] = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
  return out;
}
function toCanvas(size: number, rgb: (i: number) => [number, number, number]) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d')!; const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) { const [r, gg, b] = rgb(i); img.data[i * 4] = r; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0); return c;
}
function normalFromHeight(h: Float32Array, size: number, strength: number) {
  const c = toCanvas(size, (i) => {
    const x = i % size, y = (i / size) | 0; const L = h[y * size + ((x - 1 + size) % size)], R = h[y * size + ((x + 1) % size)], U = h[((y - 1 + size) % size) * size + x], D = h[((y + 1) % size) * size + x];
    let nx = (L - R) * strength, ny = (U - D) * strength, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    return [(nx * 0.5 + 0.5) * 255, (ny * 0.5 + 0.5) * 255, (nz * 0.5 + 0.5) * 255];
  });
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; return t;
}
function albedoTex(c: HTMLCanvasElement) { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }

export interface PBRSet { map: THREE.Texture; normalMap: THREE.Texture }
/** Random-walk crack painter on a tileable grid (writes depth 0..1 into `mask`). */
function paintCracks(mask: Float32Array, size: number, rng: () => number, count: number, len: [number, number], branch = 0.025) {
  const wrap = (v: number) => ((v % size) + size) % size;
  const walk = (x: number, y: number, a: number, steps: number, depth: number) => {
    for (let k = 0; k < steps; k++) {
      a += (rng() - 0.5) * 0.55; x += Math.cos(a) * 1.25; y += Math.sin(a) * 1.25;
      const ix = wrap(Math.round(x)), iy = wrap(Math.round(y)); mask[iy * size + ix] = Math.max(mask[iy * size + ix], depth);
      const jx = wrap(ix + 1), jy = wrap(iy + 1); mask[iy * size + jx] = Math.max(mask[iy * size + jx], depth * 0.35); mask[jy * size + ix] = Math.max(mask[jy * size + ix], depth * 0.35);
      if (depth > 0.5 && rng() < branch) walk(x, y, a + (rng() < 0.5 ? 1 : -1) * (0.7 + rng() * 0.6), Math.floor(steps * 0.35), depth * 0.7);
    }
  };
  for (let c = 0; c < count; c++) walk(rng() * size, rng() * size, rng() * 6.28, Math.floor(len[0] + rng() * (len[1] - len[0])), 1);
}
export function makeAsphalt(size = 512): PBRSet {
  const rng = mulberry32(11); const lo = tNoise(size, 4, 1), mid = tNoise(size, 16, 2), hi = tNoise(size, 96, 3), ag = tNoise(size, 160, 4), fine = tNoise(size, 256, 6);
  const N = size * size; const h = new Float32Array(N), tone = new Float32Array(N), crack = new Float32Array(N), stain = new Float32Array(N);
  const wrap = (v: number) => ((v % size) + size) % size;
  // repair patches (slightly darker, smoother, ridge on the edge) and oil stains
  for (let p = 0; p < 3; p++) {
    const w = 80 + rng() * 110, hh = 60 + rng() * 90, x0 = rng() * size, y0 = rng() * size;
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { const i = wrap(Math.floor(y0 + y)) * size + wrap(Math.floor(x0 + x)); const e = Math.min(x, w - x, y, hh - y); stain[i] = Math.max(stain[i], e < 2 ? 0.55 : 0.4); }
  }
  for (let o = 0; o < 6; o++) {
    const cx = rng() * size, cy = rng() * size, r = 12 + rng() * 26;
    for (let y = -r * 2; y < r * 2; y++) for (let x = -r * 2; x < r * 2; x++) { const d = Math.hypot(x, y) / r; if (d > 2) continue; const i = wrap(Math.floor(cy + y)) * size + wrap(Math.floor(cx + x)); stain[i] = Math.max(stain[i], 0.45 * Math.exp(-d * d) * (0.7 + 0.3 * mid[i])); }
  }
  paintCracks(crack, size, rng, 8, [90, 240]);
  for (let i = 0; i < N; i++) {
    const stone = ag[i] > 0.72 ? (ag[i] - 0.72) * 3.2 : 0;
    h[i] = mid[i] * 0.18 + hi[i] * 0.22 + fine[i] * 0.1 + stone * 0.45 - crack[i] * 0.85 + (stain[i] > 0.5 ? 0.12 : 0);
    tone[i] = 1 + (lo[i] - 0.5) * 0.34 + (mid[i] - 0.5) * 0.18;
  }
  const map = albedoTex(toCanvas(size, (i) => {
    let v = (54 * tone[i] + hi[i] * 12 + fine[i] * 6) * (1 - 0.3 * stain[i]); v += (ag[i] > 0.72 ? (ag[i] - 0.72) * 70 : 0); v *= 1 - 0.62 * crack[i];
    return [v, v * 1.01, v * 1.05];
  }));
  return { map, normalMap: normalFromHeight(h, size, 2.6) };
}
/** Worn road-paint overlay (chips, scuffs, tyre rub); multiplied onto the paint colour. */
export function makePaintWear(size = 128): THREE.Texture {
  const a = tNoise(size, 5, 31), b = tNoise(size, 28, 32), c = tNoise(size, 64, 33); const rng = mulberry32(35);
  const t = albedoTex(toCanvas(size, (i) => {
    const wear = a[i] * 0.55 + b[i] * 0.45; let v = 1 - 0.42 * smoothstepJS(0.5, 0.82, wear); if (c[i] > 0.76) v *= 0.55 + 0.45 * ((c[i] - 0.76) * 4); if (rng() < 0.01) v *= 0.7;
    v = clamp01(v); return [v * 255, v * 255 * 0.995, v * 255 * 0.97];
  }));
  return t;
}
function smoothstepJS(a: number, b: number, x: number) { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }
function clamp01(x: number) { return x < 0 ? 0 : x > 1 ? 1 : x; }
export function makePavers(size = 512): PBRSet {
  const rng = mulberry32(7); const n = tNoise(size, 24, 3), n2 = tNoise(size, 6, 4), n3 = tNoise(size, 128, 5);
  const rows = 10, th = size / rows, cols = 5, tw = size / cols; // running-bond 2:1 pavers (each ~0.4 x 0.8 m with the 4 m repeat)
  const N = size * size; const h = new Float32Array(N), tv = new Float32Array(N), hue = new Float32Array(N), crack = new Float32Array(N);
  const tint: number[] = [], warm: number[] = [], chip: number[] = [];
  for (let i = 0; i < rows * cols; i++) { tint.push(0.84 + rng() * 0.3); warm.push((rng() - 0.5) * 0.09); chip.push(rng() < 0.3 ? rng() : -1); }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.floor(y / th); const off = (r % 2) * tw * 0.5; const xx = (x + off) % size; const c = Math.floor(xx / tw) % cols; const id = r * cols + c;
    const lx = xx - c * tw, ly = y - r * th; const edge = Math.min(lx, tw - lx, ly, th - ly);
    const grout = edge < 1.6 ? 0 : edge < 3.4 ? (edge - 1.6) / 1.8 : 1; const bevel = edge < 6 ? edge / 6 : 1; const i = y * size + x;
    h[i] = grout * (0.55 + 0.25 * bevel) + n3[i] * 0.12 + n[i] * 0.08;
    let t = tint[id] * (0.62 + 0.38 * grout); const q = chip[id]; if (q >= 0) { const cxp = (0.15 + 0.7 * q) * tw, cyp = th * 0.2; const d = Math.hypot(lx - cxp, ly - cyp); if (d < 5 + q * 4) { t *= 0.82; h[i] -= 0.18; } }
    tv[i] = t * (0.9 + 0.2 * n2[i]); hue[i] = warm[id];
  }
  paintCracks(crack, size, rng, 4, [50, 120], 0.04);
  for (let i = 0; i < N; i++) { h[i] -= crack[i] * 0.6; tv[i] *= 1 - 0.55 * crack[i]; }
  const map = albedoTex(toCanvas(size, (i) => { const v = (148 + n[i] * 32 + n3[i] * 12) * tv[i]; return [v * (1 + hue[i]), v, v * (1.02 - hue[i])]; }));
  return { map, normalMap: normalFromHeight(h, size, 3.4) };
}
export function makeGrass(size = 256): PBRSet {
  const rng = mulberry32(5); const n1 = tNoise(size, 16, 4), n2 = tNoise(size, 64, 5); const h = new Float32Array(size * size);
  for (let i = 0; i < h.length; i++) h[i] = n1[i] * 0.4 + n2[i] * 0.4 + rng() * 0.3;
  const map = albedoTex(toCanvas(size, (i) => { const v = n1[i] * 0.5 + n2[i] * 0.5; return [30 + v * 28, 70 + v * 60 + rng() * 14, 28 + v * 20]; }));
  return { map, normalMap: normalFromHeight(h, size, 1.6) };
}
export function makeSand(size = 256): PBRSet {
  const rng = mulberry32(9); const n1 = tNoise(size, 24, 6); const h = new Float32Array(size * size);
  for (let i = 0; i < h.length; i++) h[i] = n1[i] * 0.5 + rng() * 0.5;
  const map = albedoTex(toCanvas(size, (i) => { const v = 0.8 + n1[i] * 0.3 + rng() * 0.1; return [198 * v, 182 * v, 154 * v]; }));
  return { map, normalMap: normalFromHeight(h, size, 1.2) };
}
export function makeWaterNormal(size = 256) {
  const h = new Float32Array(size * size); const a = tNoise(size, 6, 21), b = tNoise(size, 14, 22), c = tNoise(size, 30, 23);
  for (let i = 0; i < h.length; i++) h[i] = a[i] * 0.5 + b[i] * 0.3 + c[i] * 0.2;
  return normalFromHeight(h, size, 5);
}
export function makeBrushedMetal(size = 128) {
  const rng = mulberry32(3); const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = rng() * 0.2 + hash2(x, 0, 3) * 0.2;
  return normalFromHeight(h, size, 1);
}

// ------------------------------------------------------------------ shared shader snippets
const GLSL_NOISE = `
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vnz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h21(i), h21(i+vec2(1.0,0.0)), f.x), mix(h21(i+vec2(0.0,1.0)), h21(i+vec2(1.0,1.0)), f.x), f.y); }
`;
const VERT_WPOS_PARS = '#include <common>\nvarying vec3 vWPos; varying vec3 vONormal;';
const VERT_WPOS = '#include <begin_vertex>\nvec4 wpos4 = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nwpos4 = instanceMatrix * wpos4;\n#endif\nvWPos = (modelMatrix * wpos4).xyz; vONormal = normal;';

export interface Shared { night: { value: number }; wet: { value: number }; lamp: { value: number }; time: { value: number } }
export const makeShared = (): Shared => ({ night: { value: 0 }, wet: { value: 0 }, lamp: { value: 0 }, time: { value: 0 } });

/** Wet-surface patch: darkening, soft puddles, analytic streetlamp reflection streaks on roads, and night lamp pools on every ground surface. */
export function patchWet(mat: THREE.MeshStandardMaterial, sh: Shared, opts: { puddles?: boolean; lamps?: boolean; strength?: number; pools?: boolean } = {}) {
  const puddles = opts.puddles ?? true, lamps = opts.lamps ?? false, st = opts.strength ?? 1, pools = opts.pools ?? true;
  mat.onBeforeCompile = (s) => {
    s.uniforms.uWet = sh.wet; s.uniforms.uLamp = sh.lamp; s.uniforms.uNight = sh.night;
    s.vertexShader = s.vertexShader.replace('#include <common>', VERT_WPOS_PARS).replace('#include <begin_vertex>', VERT_WPOS);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos; varying vec3 vONormal; uniform float uWet, uLamp, uNight;\n${GLSL_NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float pud = 0.0;
        ${puddles ? 'float pn = vnz(vWPos.xz*0.09)*0.55 + vnz(vWPos.xz*0.31)*0.3 + vnz(vWPos.xz*1.1)*0.15; pud = smoothstep(0.44, 0.72, pn) * smoothstep(0.15, 0.7, uWet);' : ''}
        diffuseColor.rgb *= (1.0 - ${(0.42 * st).toFixed(2)}*uWet) * (1.0 - 0.22*pud);
        diffuseColor.rgb *= 0.88 + 0.24*vnz(vWPos.xz*0.05);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.14, clamp(uWet*0.6*${st.toFixed(2)}, 0.0, 1.0));
        roughnessFactor = mix(roughnessFactor, 0.06, pud);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, clamp(pud*0.75 + uWet*0.25, 0.0, 0.9)));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${pools ? `
        if (uLamp > 0.05 && uNight > 0.02) {
          vec2 pb = floor((vWPos.xz + 640.0) / 80.0) * 80.0 - 640.0; float pool = 0.0;
          for (int ix = 0; ix < 2; ix++) for (int iz = 0; iz < 2; iz++) {
            vec2 PL = pb + vec2(float(ix), float(iz)) * 80.0;
            vec2 d1 = vWPos.xz - (PL + vec2(9.0)); vec2 d2 = vWPos.xz - (PL - vec2(9.0));
            pool += exp(-dot(d1,d1)/(2.0*15.0*15.0)) + exp(-dot(d2,d2)/(2.0*15.0*15.0));
          }
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.78, 0.52) * pool * uNight * uLamp * (0.75 - 0.4 * uWet);
        }` : ''}
        ${lamps ? `
        if (uWet > 0.03 && uLamp > 0.05) {
          vec2 cp = cameraPosition.xz; float hc = max(cameraPosition.y, 0.6);
          vec2 base = floor((vWPos.xz + 640.0) / 80.0) * 80.0 - 640.0;
          float acc = 0.0;
          for (int ix = 0; ix < 2; ix++) for (int iz = 0; iz < 2; iz++) {
            vec2 L = base + vec2(float(ix), float(iz)) * 80.0;
            for (int s = 0; s < 2; s++) {
              float sg = s == 0 ? 1.0 : -1.0; vec2 lp = L + vec2(9.0 * sg);
              float tt = hc / (hc + 8.2); vec2 P = cp + (lp - cp) * tt;
              float dist = length(P - cp) + 0.001; vec2 v = (P - cp) / dist; vec2 d = vWPos.xz - P;
              float a = dot(d, v); float pr = length(d - a * v);
              float sa = 1.4 + 0.3 * dist, sp = 0.45 + 0.02 * dist;
              float rip = 0.72 + 0.28 * vnz(vec2(a * 0.9, pr * 2.5) + vWPos.xz * 0.15);
              acc += exp(-pr*pr/(2.0*sp*sp)) * exp(-a*a/(2.0*sa*sa)) * rip * (1.0 - smoothstep(50.0, 110.0, dist));
            }
          }
          totalEmissiveRadiance += vec3(1.0, 0.8, 0.5) * acc * uWet * uLamp * (0.3 + 0.7*pud) * 0.8;
        }` : ''}`);
  };
  mat.customProgramCacheKey = () => `wet-v3-${puddles}-${lamps}-${st}-${pools}`;
}

/** Facade patch: 4 building styles (punched / glass curtain wall / brick piers / concrete ribbons), storefront interiors, dirt, emissive windows. */
export function patchFacade(mat: THREE.MeshStandardMaterial, sh: Shared) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uNight = sh.night; s.uniforms.uWet = sh.wet;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', VERT_WPOS_PARS + '\nattribute float aStyle; varying float vStyle;')
      .replace('#include <begin_vertex>', VERT_WPOS + '\nvStyle = aStyle;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos; varying vec3 vONormal; varying float vStyle; uniform float uNight, uWet;\n${GLSL_NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float fMask = 0.0, fLit = 0.0, fBlind = 0.0, fRoom = 1.0, fFrame = 0.0, fStore = 0.0, fLedge = 0.0, fAwn = 0.0, fCurt = 1.0, fInt = 1.0, fDepth = 0.0; vec3 fWin = vec3(1.0); float fRefl = 0.0;
        vec3 an = abs(vONormal);
        if (an.y < 0.5) {
          float u = an.x > 0.5 ? vWPos.z : vWPos.x; float y = vWPos.y;
          float seedB = dot(vec2(floor(vWPos.x/40.0), floor(vWPos.z/40.0)), vec2(12.9, 78.2));
          float sty = floor(vStyle + 0.5);
          float bayW = sty == 1.0 ? 2.4 : sty == 3.0 ? 4.2 : 3.2;
          float bay = u / bayW; float bid = floor(bay); float fx = fract(bay);
          float dirt = vnz(vec2(u * 1.7, y * 0.12) + seedB) * 0.5 + vnz(vWPos.xz * 0.9 + y * 0.3) * 0.5;
          float fbase = 1.0;
          if (y < 4.4) {
            float fy = y / 4.4;
            float glass = step(0.06, fx) * step(fx, 0.94) * step(0.07, fy) * step(fy, 0.74);
            float mull = step(abs(fx - 0.5), 0.016);
            fStore = glass; fMask = glass * (1.0 - min(mull, 1.0));
            fAwn = step(0.74, fy) * step(fy, 0.9);
            fLit = 0.9 * step(0.25, h21(vec2(bid * 5.3, seedB))); fWin = mix(vec3(1.0, 0.78, 0.48), vec3(0.5, 0.9, 1.0), step(0.7, h21(vec2(bid, seedB))));
            fCurt = 0.65 + 0.35 * h21(vec2(bid * 3.1, seedB));
            float shelf = 0.5 + 0.5 * step(0.5, fract(fy * 4.0 + bid * 0.37)); float ceil_ = step(0.6, fy) * 0.45; float col = 0.6 + 0.4 * step(0.5, fract(fx * 5.0 + h21(vec2(bid, 1.0))));
            fInt = (0.35 + 0.65 * shelf * col) + ceil_;
            fFrame = glass * (1.0 - fMask);
            float edG = min(min(fx - 0.06, 0.94 - fx), min(fy - 0.07, 0.74 - fy)); fDepth = fMask * (1.0 - smoothstep(0.0, 0.09, edG));
          } else {
            float yy = (y - 4.4) / 3.6; float fl = floor(yy); float fy = fract(yy);
            vec2 id = vec2(bid, fl); float hs = h21(id + seedB);
            float win; float edge;
            if (sty == 1.0) { // glass curtain wall
              win = step(0.03, fx) * step(fx, 0.97) * step(0.1, fy) * step(fy, 0.9);
              edge = min(min(fx - 0.03, 0.97 - fx), min(fy - 0.1, 0.9 - fy)); fRefl = 1.0;
            } else if (sty == 2.0) { // brick with piers, tall windows
              win = step(0.24, fx) * step(fx, 0.76) * step(0.16, fy) * step(fy, 0.86);
              edge = min(min(fx - 0.24, 0.76 - fx), min(fy - 0.16, 0.86 - fy));
            } else if (sty == 3.0) { // concrete ribbon windows
              win = step(0.0, fx) * step(0.32, fy) * step(fy, 0.74);
              edge = min(fy - 0.32, 0.74 - fy) * 2.0;
            } else {
              win = step(0.16, fx) * step(fx, 0.84) * step(0.22, fy) * step(fy, 0.82);
              edge = min(min(fx - 0.16, 0.84 - fx), min(fy - 0.22, 0.82 - fy));
            }
            fFrame = win * step(edge, sty == 1.0 ? 0.02 : 0.05); float mull = step(abs(fx - 0.5), sty == 1.0 ? 0.02 : 0.014) * win;
            fMask = win * (1.0 - fFrame) * (1.0 - mull); fFrame = max(fFrame, mull);
            fDepth = fMask * (1.0 - smoothstep(0.0, sty == 1.0 ? 0.035 : 0.1, edge)) * (sty == 1.0 ? 0.45 : 1.0) * (0.7 + 0.3 * smoothstep(0.3, 0.9, fy));
            fLedge = step(fy, 0.11) + step(0.2, fy) * step(fy, 0.25) * 0.5;
            if (sty == 3.0) fLedge = step(fy, 0.3) + step(0.76, fy);
            float h2 = fract(hs * 7.13);
            fLit = step(sty == 1.0 ? 0.5 : 0.55, hs); fWin = h2 < 0.68 ? vec3(1.0, 0.8, 0.5) : (h2 < 0.88 ? vec3(0.55, 0.85, 1.0) : vec3(0.85, 0.55, 0.95));
            fCurt = 0.45 + 0.55 * h21(id * 1.7 + seedB + 3.0);
            float blindH = h21(id * 2.9 + seedB + 7.0);
            fBlind = step(fy, 0.22 + blindH * 0.55) * step(0.45, blindH) * (0.55 + 0.45 * step(0.5, fract(fy * 26.0)));
            fRoom = 0.55 + 0.45 * step(0.42, fract(fx * 2.0 + h21(id + 4.0))) + 0.25 * step(0.78, fy);
            if (sty == 2.0) { // brick courses + pier tint
              float brow = floor(y / 0.22); float bcol = floor(u / 0.5 + 0.5 * mod(brow, 2.0));
              float br = 0.88 + 0.2 * h21(vec2(bcol, brow)); float mortar = step(fract(y / 0.22), 0.09) + step(fract(u / 0.5 + 0.5 * mod(brow, 2.0)), 0.05);
              fbase = br * (1.0 - 0.3 * clamp(mortar, 0.0, 1.0));
              fbase *= 1.0 - 0.18 * step(0.76, fx) * 0.0;
            }
          }
          diffuseColor.rgb *= fbase * (0.8 + 0.4 * dirt);
          diffuseColor.rgb *= 1.0 - 0.28 * smoothstep(8.0, 0.0, y) * (0.5 + dirt) - 0.22 * uWet * smoothstep(10.0, 0.0, y);
          // vertical streaks of grime under ledges
          diffuseColor.rgb *= 1.0 - 0.14 * smoothstep(0.55, 0.9, vnz(vec2(u * 3.1, y * 0.05) + seedB)) * (1.0 - fMask);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.22, clamp(fLedge, 0.0, 1.0));
          vec3 awnC = vec3(0.42, 0.16, 0.14); float ah = h21(vec2(bid * 0.37, seedB)); awnC = ah < 0.25 ? vec3(0.16, 0.3, 0.42) : (ah < 0.5 ? vec3(0.52, 0.42, 0.2) : (ah < 0.75 ? vec3(0.2, 0.38, 0.28) : awnC));
          diffuseColor.rgb = mix(diffuseColor.rgb, awnC * (0.8 + 0.2 * step(0.5, fract(u * 1.6))), fAwn);
          vec3 glassC = (sty == 1.0 ? vec3(0.035, 0.07, 0.115) : vec3(0.025, 0.04, 0.06)) * fRoom;
          glassC = mix(glassC, vec3(0.32, 0.3, 0.27), fBlind * 0.75); // blinds/curtains read in daylight, not just lit windows
          diffuseColor.rgb = mix(diffuseColor.rgb, glassC, fMask * 0.93);
          diffuseColor.rgb *= 1.0 - 0.5 * fDepth; // window reveal: shadowed inner edge gives the opening depth
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.025), clamp(fFrame, 0.0, 1.0));
        } else {
          float rn = vnz(vWPos.xz * 0.4) * 0.5 + vnz(vWPos.xz * 2.1) * 0.5;
          diffuseColor.rgb *= 0.5 + 0.4 * rn;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.88, 0.07, clamp(fMask, 0.0, 1.0)); roughnessFactor = mix(roughnessFactor, 0.35, clamp(fFrame, 0.0, 1.0)); roughnessFactor = mix(roughnessFactor, 0.2, uWet * 0.4 * (1.0 - fMask));`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(0.02, 0.85, clamp(fMask, 0.0, 1.0)); metalnessFactor = mix(metalnessFactor, 0.6, clamp(fFrame, 0.0, 1.0));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += fWin * fMask * fLit * fCurt * fInt * fRoom * (1.0 - fBlind * 0.65) * (1.0 - 0.55 * fDepth) * (uNight * 0.78 + 0.02) * (fStore > 0.5 ? 0.5 : 1.0);`);
  };
  mat.customProgramCacheKey = () => 'facade-v5-realism';
}

/** Water: two scrolling normal layers + deep/shallow colour fade towards the shore. */
export function patchWater(mat: THREE.MeshStandardMaterial, sh: Shared) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = sh.time; s.uniforms.uWet = sh.wet;
    s.vertexShader = s.vertexShader.replace('#include <common>', VERT_WPOS_PARS).replace('#include <begin_vertex>', VERT_WPOS);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos; varying vec3 vONormal; uniform float uTime, uWet;\n${GLSL_NOISE}`)
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace(
        'texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0',
        '(texture2D( normalMap, vNormalMapUv + vec2(uTime*0.012, uTime*0.007) ).xyz + texture2D( normalMap, vNormalMapUv*2.3 - vec2(uTime*0.01, -uTime*0.016) ).xyz - 1.0)'))
      .replace('#include <color_fragment>', `#include <color_fragment>
        float shoreD = max(abs(vWPos.x), abs(vWPos.z));
        float shore = smoothstep(700.0, 1150.0, shoreD);
        diffuseColor.rgb = mix(vec3(0.045, 0.34, 0.37), vec3(0.008, 0.06, 0.15), shore);
        float foamN = vnz(vWPos.xz * 0.55 + vec2(uTime * 0.35, -uTime * 0.22)) * 0.6 + vnz(vWPos.xz * 1.7 - vec2(uTime * 0.5, 0.0)) * 0.4;
        float foam = smoothstep(0.62, 0.85, foamN) * (1.0 - smoothstep(655.0, 760.0, shoreD)) * smoothstep(620.0, 660.0, shoreD);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.92, 0.94), clamp(foam, 0.0, 1.0) * 0.8);`)
  };
  mat.customProgramCacheKey = () => 'water-v3-foam';
}

// ------------------------------------------------------------------ signs / billboards (original fake brands)
export const BRANDS: { text: string; sub: string; c1: string; c2: string }[] = [
  { text: 'KAIJU NOODLE', sub: '24H BROTH BAR', c1: '#ff3fb4', c2: '#ffd34a' },
  { text: 'VOLT-UP', sub: 'ENERGY DRINK', c1: '#19e3ff', c2: '#7dff5a' },
  { text: 'HALCYON BANK', sub: 'CREDIT FOR LOWRAIL', c1: '#ffb020', c2: '#ffffff' },
  { text: 'NOVA MART', sub: 'OPEN ALL NIGHT', c1: '#7dff5a', c2: '#19e3ff' },
  { text: 'ORCHID 24', sub: 'CAPSULE STAY', c1: '#b36bff', c2: '#ff3fb4' },
  { text: 'SUNDRY & SON', sub: 'REPAIRS - PARTS', c1: '#ff7a1a', c2: '#ffd34a' },
  { text: 'GLIMMER CLUB', sub: 'LIVE SETS', c1: '#ff2a8a', c2: '#19e3ff' },
  { text: 'PAWS & PIXELS', sub: 'PET CLINIC', c1: '#4fffd0', c2: '#ffffff' },
  { text: 'DRIFT COLA', sub: 'TASTE THE ROAD', c1: '#ff3a3a', c2: '#ffffff' },
  { text: 'MERIDIAN AIR', sub: 'ORBITAL FLIGHTS', c1: '#6fa8ff', c2: '#ffffff' },
];
export function makeSignTexture(b: typeof BRANDS[number], w = 512, h = 128) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!;
  g.fillStyle = '#05060c'; g.fillRect(0, 0, w, h);
  g.strokeStyle = b.c1; g.lineWidth = 6; g.shadowColor = b.c1; g.shadowBlur = 14; g.strokeRect(6, 6, w - 12, h - 12);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = b.c1; g.shadowBlur = 16; g.fillStyle = '#fff';
  let fs = 62; g.font = `800 ${fs}px "Segoe UI", Arial, sans-serif`; while (g.measureText(b.text).width > w - 50 && fs > 20) { fs -= 2; g.font = `800 ${fs}px "Segoe UI", Arial, sans-serif`; }
  g.fillText(b.text, w / 2, h * 0.42);
  g.shadowColor = b.c2; g.shadowBlur = 8; g.fillStyle = b.c2; g.font = '600 24px "Segoe UI", Arial, sans-serif'; g.fillText(b.sub, w / 2, h * 0.8);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export function makeBillboardTexture(b: typeof BRANDS[number], tag: string, w = 1024, h = 512) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#0a0e22'); gr.addColorStop(1, b.c1 + '55'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = b.c2 + '33'; for (let i = 0; i < 9; i++) g.fillRect((i * 130 + 20) % w, h - 90 - ((i * 53) % 150), 90, 200);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = b.c1; g.shadowBlur = 30; g.fillStyle = '#fff'; g.font = '900 120px "Segoe UI", Arial, sans-serif';
  g.fillText(b.text, w / 2, h * 0.38);
  g.shadowBlur = 12; g.shadowColor = b.c2; g.fillStyle = b.c2; g.font = '700 46px "Segoe UI", Arial, sans-serif'; g.fillText(tag, w / 2, h * 0.68);
  g.font = '600 28px "Segoe UI", Arial, sans-serif'; g.fillStyle = '#ffffffaa'; g.fillText(b.sub, w / 2, h * 0.86);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export const BILLBOARD_TAGS = ['FEEL THE KESTREL', 'ALWAYS ON', 'RIDE THE RAIL', 'GLOW LOUDER', 'NO DEBT. NO LIMITS.', 'FROM LOWRAIL TO ORBIT'];

/** Soft round contact-shadow texture + shared material (cheap fake ambient occlusion under cars, people, lamps, props, trees). */
let _blob: THREE.MeshBasicMaterial | null = null;
export function blobMaterial() {
  if (_blob) return _blob;
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, 'rgba(0,0,0,0.78)'); gr.addColorStop(0.45, 'rgba(0,0,0,0.42)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  _blob = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  return _blob;
}
export function blobGeometry() { const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); return g; }

/** Foliage wind sway: height-weighted vertex bend, phase from instance/world position. Cheap, no extra draw calls. */
export function patchFoliage(mat: THREE.MeshStandardMaterial, sh: Shared) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = sh.time;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 ipos = vec4(0.0);
        #ifdef USE_INSTANCING
        ipos = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #endif
        float swayPh = ipos.x * 0.35 + ipos.z * 0.27;
        float swayAmt = smoothstep(1.2, 6.0, position.y) * 0.055;
        transformed.x += sin(uTime * 1.35 + swayPh + position.y * 0.55) * swayAmt;
        transformed.z += cos(uTime * 1.02 + swayPh * 1.3 + position.y * 0.4) * swayAmt * 0.7;`);
  };
  mat.customProgramCacheKey = () => 'foliage-wind-v1';
}

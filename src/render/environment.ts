import * as THREE from 'three';
import { loadEXR } from './assets';

export type EnvKey = 'day' | 'sunset' | 'night' | 'rain';
const FILES: Record<EnvKey, string> = { day: 'sky', sunset: 'sunset', night: 'night', rain: 'city' };

/**
 * HDRI image-based lighting. Four CC0 Poly Haven HDRIs are crossfaded on the GPU into one
 * equirect target which is then prefiltered with PMREM and used as scene.environment.
 * If the HDRIs fail to load, a procedural sky-gradient environment is used instead.
 */
export class EnvManager {
  private pmrem: THREE.PMREMGenerator;
  private tex: Partial<Record<EnvKey, THREE.Texture>> = {};
  private rt: THREE.WebGLRenderTarget;
  private quad: THREE.Mesh;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private scn = new THREE.Scene();
  private mat: THREE.ShaderMaterial;
  private cur: THREE.WebGLRenderTarget | null = null;
  private lastW = [-1, -1, -1, -1];
  private cool = 0;
  ready = false; fallback = false;
  tintDay = new THREE.Color(1, 1, 1);

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.rt = new THREE.WebGLRenderTarget(512, 256, { type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace });
    this.rt.texture.mapping = THREE.EquirectangularReflectionMapping;
    const blank = new THREE.DataTexture(new Float32Array([0, 0, 0, 1]), 1, 1, THREE.RGBAFormat, THREE.FloatType);
    blank.needsUpdate = true;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { a: { value: blank }, b: { value: blank }, c: { value: blank }, d: { value: blank }, w: { value: new THREE.Vector4(1, 0, 0, 0) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D a,b,c,d; uniform vec4 w; varying vec2 vUv; void main(){ vec3 col = texture2D(a,vUv).rgb*w.x + texture2D(b,vUv).rgb*w.y + texture2D(c,vUv).rgb*w.z + texture2D(d,vUv).rgb*w.w; gl_FragColor = vec4(col,1.0); }',
      depthTest: false, depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); this.scn.add(this.quad);
  }

  async load() {
    const keys = Object.keys(FILES) as EnvKey[];
    const res = await Promise.all(keys.map((k) => loadEXR(FILES[k])));
    let ok = 0;
    keys.forEach((k, i) => { const t = res[i]; if (t) { this.tex[k] = t; ok++; } });
    if (ok < 4) this.makeFallback();
    else { this.mat.uniforms.a.value = this.tex.day; this.mat.uniforms.b.value = this.tex.sunset; this.mat.uniforms.c.value = this.tex.night; this.mat.uniforms.d.value = this.tex.rain; }
    this.ready = true; this.apply([0, 0, 1, 0], true);
  }

  private makeFallback() {
    this.fallback = true;
    const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d')!;
    const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, '#3a5a9a'); gr.addColorStop(0.5, '#a9bfe0'); gr.addColorStop(0.52, '#303845'); gr.addColorStop(1, '#14161c');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping;
    for (const k of ['day', 'sunset', 'night', 'rain'] as EnvKey[]) this.tex[k] = t;
    this.mat.uniforms.a.value = this.mat.uniforms.b.value = this.mat.uniforms.c.value = this.mat.uniforms.d.value = t;
  }

  /** weights: [day, sunset, night, rain] summing to ~1. Re-prefilters only when they changed noticeably. */
  update(dt: number, w: [number, number, number, number]) {
    if (!this.ready) return;
    this.cool -= dt; if (this.cool > 0) return;
    let diff = 0; for (let i = 0; i < 4; i++) diff += Math.abs(w[i] - this.lastW[i]);
    if (diff < 0.04) return;
    this.cool = 0.4; this.apply(w);
  }

  private apply(w: number[], force = false) {
    const s = w[0] + w[1] + w[2] + w[3] || 1;
    this.mat.uniforms.w.value.set(w[0] / s, w[1] / s, w[2] / s, w[3] / s);
    const prevTarget = this.renderer.getRenderTarget();
    const prevTM = this.renderer.toneMapping; this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setRenderTarget(this.rt); this.renderer.render(this.scn, this.cam);
    this.renderer.setRenderTarget(prevTarget); this.renderer.toneMapping = prevTM;
    const next = this.pmrem.fromEquirectangular(this.rt.texture);
    if (this.cur) this.cur.dispose();
    this.cur = next; this.scene.environment = next.texture;
    this.lastW = w.slice(); void force;
  }
  setEnabled(on: boolean) { this.scene.environment = on && this.cur ? this.cur.texture : null; }
}

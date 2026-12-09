import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import type { QualityPreset } from '../config';
import type { Grade } from '../world/sky';

const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: 0.012 }, uCA: { value: 0.0007 }, uVig: { value: 0.5 }, uHurt: { value: 0 },
    uSat: { value: 1 }, uCon: { value: 1 }, uExp: { value: 1 }, uShadow: { value: new THREE.Color(1, 1, 1) }, uHigh: { value: new THREE.Color(1, 1, 1) },
    uRes: { value: new THREE.Vector2(1280, 720) }, uDof: { value: 0 }, uBars: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `
uniform sampler2D tDiffuse; uniform float uTime, uGrain, uCA, uVig, uHurt, uSat, uCon, uExp, uDof, uBars; uniform vec3 uShadow, uHigh; uniform vec2 uRes;
varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec2 d = vUv - 0.5; float r2 = dot(d, d);
  vec2 off = d * r2 * uCA * 4.0;
  vec3 c = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
  vec2 px = 1.0 / uRes; vec3 blur = (texture2D(tDiffuse, vUv + vec2(px.x,0.0)).rgb + texture2D(tDiffuse, vUv - vec2(px.x,0.0)).rgb + texture2D(tDiffuse, vUv + vec2(0.0,px.y)).rgb + texture2D(tDiffuse, vUv - vec2(0.0,px.y)).rgb) * 0.25;
  c += (c - blur) * 0.32; // subtle detail sharpening (not a substitute for real texture resolution)
  if (uDof > 0.001) { // cheap radial blur for cutscene / photo depth-of-field look
    vec3 s = c; float k = uDof * smoothstep(0.1, 0.6, length(d)) * 0.012;
    for (int i = 0; i < 6; i++) { float a = float(i) * 1.0472; s += texture2D(tDiffuse, vUv + vec2(cos(a), sin(a)) * k).rgb; }
    c = s / 7.0;
  }
  c *= uExp;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c *= mix(uShadow, uHigh, clamp(l * 1.5, 0.0, 1.0));
  c = mix(vec3(l), c, uSat);
  c = (c - 0.18) * uCon + 0.18; c = max(c, 0.0);
  float v = smoothstep(0.85, 0.2, length(d) * 1.25); c *= mix(1.0 - uVig, 1.0, v);
  c.r += uHurt * (1.0 - v) * 0.6;
  float g = hash(floor(vUv * uRes * 0.5) + fract(uTime) * 91.7) - 0.5; c += g * uGrain * (0.25 + 0.5 * (1.0 - clamp(l * 2.0, 0.0, 1.0)));
  float bar = step(uBars, vUv.y) * step(vUv.y, 1.0 - uBars); c *= bar;
  gl_FragColor = vec4(c, 1.0);
}`,
};

/**
 * Single post-processing chain (three.js EffectComposer only; pmndrs/postprocessing is NOT used).
 * RenderPass -> [GTAO] -> [Bloom] -> Grade(grain, CA, vignette, grading) -> [SMAA] -> OutputPass
 */
export class Post {
  composer: EffectComposer | null = null;
  bloom: UnrealBloomPass | null = null;
  grade: ShaderPass | null = null;
  gtao: GTAOPass | null = null;
  hideForAO: THREE.Object3D[] = [];
  q: QualityPreset | null = null;
  bloomBase = 0.36;
  dof = 0; bars = 0;
  private size = new THREE.Vector2();

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {}

  build(q: QualityPreset, enabled: boolean) {
    this.q = q; this.dispose();
    if (!enabled) return;
    this.renderer.getSize(this.size);
    const pr = this.renderer.getPixelRatio();
    const w = Math.max(2, Math.floor(this.size.x * pr)), h = Math.max(2, Math.floor(this.size.y * pr));
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: q.aa === 'msaa' ? q.msaa : 0 });
    const c = new EffectComposer(this.renderer, rt);
    c.setPixelRatio(pr); c.setSize(this.size.x, this.size.y);
    c.addPass(new RenderPass(this.scene, this.camera));
    if (q.ssao) {
      const g = new GTAOPass(this.scene, this.camera, w, h);
      g.output = GTAOPass.OUTPUT.Default; g.blendIntensity = 0.9;
      g.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
      g.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 8 });
      const orig = g.render.bind(g);
      g.render = (...a: Parameters<GTAOPass['render']>) => { const vis = this.hideForAO.map((o) => o.visible); this.hideForAO.forEach((o) => (o.visible = false)); orig(...a); this.hideForAO.forEach((o, i) => (o.visible = vis[i])); };
      c.addPass(g); this.gtao = g;
    }
    if (q.bloom) { this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), this.bloomBase, 0.55, 0.85); c.addPass(this.bloom); }
    this.grade = new ShaderPass(GRADE_SHADER);
    this.grade.uniforms.uGrain.value = q.grain ? 0.011 : 0; this.grade.uniforms.uCA.value = q.ca ? 0.0003 : 0;
    this.grade.uniforms.uRes.value.set(w, h);
    c.addPass(this.grade);
    c.addPass(new OutputPass());
    if (q.aa === 'smaa') c.addPass(new SMAAPass(w, h)); // after tone mapping/sRGB so edges are detected on display colours
    this.composer = c;
  }

  setSize(w: number, h: number) {
    if (!this.composer) return;
    const pr = this.renderer.getPixelRatio(); this.composer.setPixelRatio(pr); this.composer.setSize(w, h);
    this.grade?.uniforms.uRes.value.set(w * pr, h * pr);
  }

  /** Per-frame uniforms from the time-of-day grade + game state. */
  update(g: Grade, time: number, hurt: number, night: number, rain: number, flash: number) {
    if (this.grade) {
      const u = this.grade.uniforms;
      u.uTime.value = time; u.uHurt.value = hurt; u.uSat.value = g.sat; u.uCon.value = g.contrast; u.uExp.value = g.exposure;
      const norm = (src: THREE.Color, dst: THREE.Color) => { const m = Math.max(src.r, src.g, src.b, 1e-4); dst.setRGB(src.r / m, src.g / m, src.b / m); };
      norm(g.shadow, u.uShadow.value); norm(g.highlight, u.uHigh.value);
      u.uDof.value = this.dof; u.uBars.value = this.bars;
      u.uVig.value = 0.42 + 0.05 * night;
    }
    if (this.bloom) this.bloom.strength = this.bloomBase * (0.55 + 0.9 * night + 0.3 * rain) + flash * 0.6;
  }

  render() { if (this.composer) { this.composer.render(); return true; } return false; }

  dispose() {
    if (this.composer) { this.composer.dispose(); this.composer = null; }
    this.bloom = null; this.grade = null; this.gtao = null;
  }
}

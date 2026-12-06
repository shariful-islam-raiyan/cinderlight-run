import * as THREE from 'three';
import { clamp, damp, rand } from '../util';
import type { WeatherSetting } from '../config';

export type WeatherName = 'clear' | 'rain' | 'storm';
const TARGET: Record<WeatherName, { rain: number; over: number }> = { clear: { rain: 0, over: 0.0 }, rain: { rain: 0.7, over: 0.72 }, storm: { rain: 1, over: 1 } };

const RAIN_VS = `
attribute vec4 seed; attribute float tip;
uniform vec3 uCam; uniform float uTime, uIntensity, uFall; uniform vec3 uWind;
varying float vA;
void main(){
  float R = 30.0, H = 26.0;
  vec3 p;
  p.x = uCam.x + (seed.x - 0.5) * 2.0 * R;
  p.z = uCam.z + (seed.z - 0.5) * 2.0 * R;
  float fall = uFall * (0.85 + 0.3 * seed.w);
  p.y = uCam.y - 8.0 + mod(seed.y * H - uTime * fall + seed.w * 13.0, H);
  p.xz += uWind.xz * (p.y - uCam.y) * -0.12;
  vec3 vel = vec3(uWind.x, -fall, uWind.z);
  p -= normalize(vel) * 0.9 * tip;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float d = length(mv.xyz);
  vA = (1.0 - smoothstep(14.0, 34.0, d)) * step(seed.w, uIntensity) * (0.28 + 0.4 * (1.0 - tip));
  gl_Position = projectionMatrix * mv;
}`;
const RAIN_FS = `varying float vA; void main(){ if(vA < 0.01) discard; gl_FragColor = vec4(0.72, 0.8, 0.95, vA); }`;

const SPL_VS = `
attribute vec4 seed; uniform vec3 uCam; uniform float uTime, uIntensity, uPix;
varying float vA; varying float vPh;
void main(){
  float R = 22.0;
  vec3 p = vec3(uCam.x + (seed.x - 0.5) * 2.0 * R, 0.12, uCam.z + (seed.z - 0.5) * 2.0 * R);
  float ph = fract(uTime * (1.4 + seed.w) + seed.y);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float d = -mv.z;
  vPh = ph; vA = (1.0 - ph) * (1.0 - smoothstep(6.0, 16.0, d)) * step(seed.w, uIntensity) * 0.8;
  gl_PointSize = clamp((0.05 + ph * 0.07) * uPix / max(d, 1.5), 1.5, 7.0);
  gl_Position = projectionMatrix * mv;
}`;
const SPL_FS = `varying float vA; varying float vPh; void main(){ vec2 c = gl_PointCoord - 0.5; float r = length(c) * 2.0; float dot_ = pow(max(1.0 - r, 0.0), 2.2); float a = dot_ * vA * 0.55; if (a < 0.02) discard; gl_FragColor = vec4(0.8, 0.88, 1.0, a); }`;

export class Weather {
  name: WeatherName = 'clear';
  rain = 0; overcast = 0; wet = 0; flash = 0;
  wetU = { value: 0 };
  mode: WeatherSetting = 'auto';
  group = new THREE.Group();
  private rainMat: THREE.ShaderMaterial; private splMat: THREE.ShaderMaterial;
  private rainLines: THREE.LineSegments; private splashes: THREE.Points;
  private autoT = rand(120, 240);
  private flashQ: number[] = []; private flashT = 0; private nextBolt = 6;
  onThunder: ((delay: number, loud: number) => void) | null = null;
  private count = 0;

  constructor(scene: THREE.Scene) {
    this.rainMat = new THREE.ShaderMaterial({
      uniforms: { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uIntensity: { value: 0 }, uFall: { value: 34 }, uWind: { value: new THREE.Vector3(3, 0, 1.5) } },
      vertexShader: RAIN_VS, fragmentShader: RAIN_FS, transparent: true, depthWrite: false, fog: false,
    });
    this.splMat = new THREE.ShaderMaterial({
      uniforms: { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uIntensity: { value: 0 }, uPix: { value: 700 } },
      vertexShader: SPL_VS, fragmentShader: SPL_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    });
    this.rainLines = new THREE.LineSegments(new THREE.BufferGeometry(), this.rainMat); this.rainLines.frustumCulled = false; this.rainLines.visible = false;
    this.splashes = new THREE.Points(new THREE.BufferGeometry(), this.splMat); this.splashes.frustumCulled = false; this.splashes.visible = false;
    this.group.add(this.rainLines, this.splashes); scene.add(this.group);
    this.setQuality(2200);
  }

  setQuality(n: number) {
    if (n === this.count) return; this.count = n;
    const seed = new Float32Array(n * 2 * 4), tip = new Float32Array(n * 2), pos = new Float32Array(n * 2 * 3);
    for (let i = 0; i < n; i++) {
      const s = [Math.random(), Math.random(), Math.random(), Math.random()];
      for (let k = 0; k < 2; k++) { seed.set(s, (i * 2 + k) * 4); tip[i * 2 + k] = k; }
    }
    this.rainLines.geometry.dispose();
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 4)); g.setAttribute('tip', new THREE.BufferAttribute(tip, 1));
    this.rainLines.geometry = g;
    const m = Math.max(80, Math.floor(n / 4));
    const sp = new Float32Array(m * 4), pp = new Float32Array(m * 3);
    for (let i = 0; i < m * 4; i++) sp[i] = Math.random();
    this.splashes.geometry.dispose();
    const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.BufferAttribute(pp, 3)); g2.setAttribute('seed', new THREE.BufferAttribute(sp, 4));
    this.splashes.geometry = g2;
  }

  set(name: WeatherName, instant = false) {
    this.name = name;
    if (instant) { const t = TARGET[name]; this.rain = t.rain; this.overcast = t.over; this.wet = name === 'clear' ? 0 : name === 'rain' ? 0.85 : 1; }
  }
  setMode(m: WeatherSetting) { this.mode = m; if (m !== 'auto') this.set(m); }

  update(dt: number, cam: THREE.Vector3, time: number, pixelH: number) {
    if (this.mode === 'auto') {
      this.autoT -= dt;
      if (this.autoT <= 0) {
        if (this.name === 'clear') { this.set(Math.random() < 0.3 ? 'storm' : 'rain'); this.autoT = rand(80, 170); }
        else { this.set('clear'); this.autoT = rand(150, 320); }
      }
    }
    const t = TARGET[this.name];
    this.rain = damp(this.rain, t.rain, 0.25, dt);
    this.overcast = damp(this.overcast, t.over, 0.2, dt);
    this.wet = damp(this.wet, this.rain > 0.08 ? Math.min(1, this.rain * 1.3) : 0, this.rain > 0.08 ? 0.18 : 0.02, dt); // dries slowly
    this.wetU.value = this.wet;
    // lightning
    if (this.name === 'storm' && this.rain > 0.5) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.nextBolt = rand(5, 13); const loud = rand(0.3, 1);
        this.flashQ = [1, 0.15, 0.85, 0.05, 0.5, 0]; this.flashT = 0;
        this.onThunder?.(rand(0.4, 3.2), loud);
      }
    }
    if (this.flashQ.length) {
      this.flashT += dt; const idx = Math.floor(this.flashT / 0.05);
      if (idx >= this.flashQ.length) { this.flashQ = []; this.flash = 0; } else this.flash = this.flashQ[idx];
    } else this.flash = damp(this.flash, 0, 12, dt);
    // visuals
    const on = this.rain > 0.02;
    this.rainLines.visible = on; this.splashes.visible = on;
    this.rainMat.uniforms.uCam.value.copy(cam); this.splMat.uniforms.uCam.value.copy(cam);
    this.rainMat.uniforms.uTime.value = time; this.splMat.uniforms.uTime.value = time;
    this.rainMat.uniforms.uIntensity.value = clamp(this.rain, 0, 1); this.splMat.uniforms.uIntensity.value = clamp(this.rain, 0, 1);
    this.splMat.uniforms.uPix.value = pixelH;
  }
}

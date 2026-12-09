import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../util';

interface Stop {
  e: number; zenith: number; horizon: number; sun: number; sunI: number; hemiSky: number; hemiGround: number; hemiI: number;
  exposure: number; env: [number, number, number]; envI: number; glow: number;
}
// Lighting keyed by sun elevation (-1..1). Golden-hour coastal light sits around e = 0.03..0.22.
const STOPS: Stop[] = [
  { e: -0.30, zenith: 0x071026, horizon: 0x16224a, sun: 0x8fa6dc, sunI: 0.85, hemiSky: 0x5a72c0, hemiGround: 0x241a3e, hemiI: 0.88, exposure: 1.58, env: [0, 0, 1], envI: 0.8, glow: 0 },
  { e: -0.10, zenith: 0x141a48, horizon: 0x4a3570, sun: 0x9a8cd8, sunI: 0.8, hemiSky: 0x6a6cb8, hemiGround: 0x22163c, hemiI: 0.85, exposure: 1.38, env: [0, 0.35, 0.65], envI: 0.75, glow: 0.2 },
  { e: 0.02, zenith: 0x353a6e, horizon: 0xe87a4e, sun: 0xff7a3a, sunI: 2.6, hemiSky: 0xff9a78, hemiGround: 0x3a2030, hemiI: 0.75, exposure: 1.0, env: [0, 1, 0], envI: 0.95, glow: 1 },
  { e: 0.20, zenith: 0x4a74c0, horizon: 0xeeb287, sun: 0xffb866, sunI: 3.0, hemiSky: 0xffd2a8, hemiGround: 0x4a3a34, hemiI: 0.8, exposure: 0.95, env: [0.3, 0.7, 0], envI: 1.0, glow: 0.7 },
  { e: 0.60, zenith: 0x2f6fd0, horizon: 0xb4d6f2, sun: 0xffe6c0, sunI: 3.2, hemiSky: 0xbfdcff, hemiGround: 0x4a4a52, hemiI: 0.8, exposure: 0.85, env: [1, 0, 0], envI: 1.0, glow: 0.2 },
];

export interface Grade { shadow: THREE.Color; highlight: THREE.Color; sat: number; contrast: number; exposure: number }
const GRADES: Record<'day' | 'sunset' | 'night' | 'rain', { sh: number; hi: number; sat: number; con: number; exp: number }> = {
  day: { sh: 0xdde8ff, hi: 0xfff4e0, sat: 1.08, con: 1.04, exp: 1.0 },
  sunset: { sh: 0xd8c4ff, hi: 0xffc890, sat: 1.12, con: 1.1, exp: 1.0 },
  night: { sh: 0xc4cdf0, hi: 0xffe2f4, sat: 1.1, con: 1.1, exp: 1.0 },
  rain: { sh: 0xb8c8e0, hi: 0xd8e4f0, sat: 0.82, con: 1.08, exp: 1.0 },
};

const SKY_VS = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;
const SKY_FS = `
varying vec3 vDir;
uniform vec3 uZenith, uHorizon, uGround, uSunDir, uSunCol, uMoonDir;
uniform float uTime, uGlow, uCover, uNight, uFlash, uSunVis, uOvercast;
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for(int i=0;i<5;i++){ s += a*vn(p); p = p*2.03 + 7.1; a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vDir);
  float e = d.y;
  float t = pow(clamp(e, 0.0, 1.0), 0.45);
  vec3 col = mix(uHorizon, uZenith, t);
  col = mix(col, uGround, smoothstep(0.0, -0.18, e));
  col = mix(col, uHorizon * 1.06, (1.0 - smoothstep(0.0, 0.16, abs(e))) * 0.35); // coastal haze band at horizon
  float sd = max(dot(d, uSunDir), 0.0);
  // golden-hour glare + sun disc
  vec3 glowCol = uSunCol * (pow(sd, 6.0) * 0.55 + pow(sd, 48.0) * 1.1) * uGlow * uSunVis * (1.0 - uOvercast*0.7);
  col += glowCol * (0.5 + 0.5*smoothstep(0.5, 0.0, e));
  col += uSunCol * smoothstep(0.99955, 0.99985, sd) * 28.0 * uSunVis * (1.0 - uOvercast);
  // moon
  float md = max(dot(d, uMoonDir), 0.0);
  col += vec3(0.75, 0.82, 1.0) * (smoothstep(0.9993, 0.9997, md) * 6.0 + pow(md, 90.0) * 0.5 + pow(md, 8.0) * 0.06) * uNight * (1.0 - uOvercast*0.8);
  // clouds on a projected plane
  if (e > 0.0) {
    vec2 uv = d.xz / (e + 0.18) * 0.9 + vec2(uTime * 0.004, uTime * 0.0015);
    float n = fbm(uv * 1.6) * 0.72 + fbm(uv * 4.7 + vec2(uTime * 0.01, 0.0)) * 0.28; // two cloud scales
    float cov = mix(0.52, 0.12, uCover);
    float c = smoothstep(cov, cov + 0.28, n);
    c *= smoothstep(0.0, 0.14, e);
    float nl = fbm(uv * 1.6 + uSunDir.xz * 0.12);
    float lit = clamp(0.55 + (n - nl) * 3.2, 0.0, 1.0);
    vec3 shade = mix(uHorizon, uZenith, 0.5) * 0.55;
    vec3 lightC = mix(vec3(1.0), uSunCol, 0.6 + 0.4*uGlow) * (0.5 + 0.9 * (1.0 - uNight));
    vec3 cc = mix(shade, lightC, lit) * (1.0 - uOvercast*0.35);
    cc = mix(cc, vec3(0.34,0.38,0.43) * (0.35 + 0.65*(1.0-uNight)), uOvercast);
    col = mix(col, cc, c * mix(0.85, 1.0, uOvercast));
  }
  col += vec3(0.6, 0.65, 0.8) * uFlash * (0.4 + 0.6 * fbm(d.xz * 4.0 + d.y * 3.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  hour = 17.4;
  night = 1;
  elevation = 0;
  sunDir = new THREE.Vector3();
  color = new THREE.Color();
  stars: THREE.Points;
  dome: THREE.Mesh;
  overcast = 0; // 0 clear .. 1 storm
  flash = 0; // lightning
  envWeights: [number, number, number, number] = [0, 0, 1, 0];
  exposure = 1;
  envIntensity = 1;
  grade: Grade = { shadow: new THREE.Color(), highlight: new THREE.Color(), sat: 1, contrast: 1, exposure: 1 };
  moonLight: THREE.DirectionalLight | null = null;
  dayLength = 18 * 60; // real seconds per in-game day
  frozen = false;
  private u: Record<string, { value: any }>;
  private tmp = new THREE.Color();
  private tmp2 = new THREE.Color();
  private time = 0;
  private fogBase = 520;

  constructor(private scene: THREE.Scene, public sun: THREE.DirectionalLight, public hemi: THREE.HemisphereLight) {
    const n = 1400; const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      pos[i * 3] = Math.cos(a) * r * 900; pos[i * 3 + 1] = Math.abs(u) * 900 + 30; pos[i * 3 + 2] = Math.sin(a) * r * 900;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 2.4, sizeAttenuation: false, transparent: true, fog: false, depthWrite: false }));
    this.stars.frustumCulled = false; this.stars.renderOrder = -900; scene.add(this.stars);
    this.u = {
      uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
      uTime: { value: 0 }, uGlow: { value: 0 }, uCover: { value: 0.4 }, uNight: { value: 0 }, uFlash: { value: 0 }, uSunVis: { value: 1 }, uOvercast: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), mat);
    this.dome.frustumCulled = false; this.dome.renderOrder = -1000; scene.add(this.dome);
    scene.fog = new THREE.Fog(0x04061a, 40, 520);
  }

  setHour(h: number) { this.hour = ((h % 24) + 24) % 24; }

  private sunElevation(h: number) {
    // sunrise 06:00, sunset 19:00 (coastal summer day)
    if (h >= 6 && h <= 19) return Math.sin(Math.PI * (h - 6) / 13);
    const t = h > 19 ? h - 19 : h + 5; // hours since sunset (0..11)
    return -Math.sin(Math.PI * t / 11) * 0.8;
  }

  private sampleStops(e: number) {
    let a = STOPS[0], b = STOPS[0], t = 0;
    if (e <= STOPS[0].e) { a = b = STOPS[0]; }
    else if (e >= STOPS[STOPS.length - 1].e) { a = b = STOPS[STOPS.length - 1]; }
    else for (let i = 0; i < STOPS.length - 1; i++) if (e >= STOPS[i].e && e <= STOPS[i + 1].e) { a = STOPS[i]; b = STOPS[i + 1]; t = (e - a.e) / (b.e - a.e); break; }
    return { a, b, t };
  }

  update(dt: number, camPos: THREE.Vector3, shadowTarget: THREE.Vector3, fogFar: number, texel = 0) {
    if (!this.frozen) this.hour = (this.hour + dt * (24 / this.dayLength)) % 24;
    this.time += dt;
    const el = this.sunElevation(this.hour); this.elevation = el;
    const azi = ((this.hour - 6) / 13) * Math.PI; // east -> west
    this.sunDir.set(Math.cos(azi), Math.max(el, -0.99), 0.35).normalize();
    if (el < 0) this.sunDir.y = el;
    this.sunDir.normalize();
    this.night = clamp(0.5 - el * 3.2, 0, 1);
    const { a, b, t } = this.sampleStops(el);
    const L = (ca: number, cb: number, out: THREE.Color) => out.set(ca).lerp(this.tmp2.set(cb), t);
    const o = this.overcast;
    const grey = (c: THREE.Color, amt: number, lum: number) => { const l = (c.r * 0.3 + c.g * 0.55 + c.b * 0.15) * lum; c.r = lerp(c.r, l, amt); c.g = lerp(c.g, l, amt); c.b = lerp(c.b, l * 1.05, amt); return c; };
    const u = this.u;
    const flashAdd = this.flash * 0.7;
    grey(L(a.zenith, b.zenith, u.uZenith.value), o * 0.85, 1 - o * 0.25).addScalar(flashAdd * 0.3);
    grey(L(a.horizon, b.horizon, u.uHorizon.value), o * 0.9, 1 - o * 0.2).addScalar(flashAdd * 0.3);
    u.uGround.value.copy(u.uHorizon.value).multiplyScalar(0.55);
    u.uSunDir.value.copy(this.sunDir);
    u.uMoonDir.value.set(-this.sunDir.x, Math.abs(this.sunDir.y) * 0.9 + 0.35, -this.sunDir.z).normalize();
    L(a.sun, b.sun, u.uSunCol.value);
    u.uTime.value = this.time; u.uGlow.value = lerp(a.glow, b.glow, t); u.uNight.value = this.night; u.uFlash.value = this.flash;
    u.uSunVis.value = smoothstep(-0.08, 0.02, el); u.uOvercast.value = o; u.uCover.value = clamp(0.35 + o * 0.7, 0, 1);
    this.color.copy(u.uHorizon.value);
    this.scene.background = null;

    // fog
    const fog = this.scene.fog as THREE.Fog;
    this.fogBase = fogFar;
    fog.color.copy(u.uHorizon.value).lerp(this.tmp.set(0x0a1020), this.night * 0.35).multiplyScalar(1 - this.night * 0.1);
    fog.far = fogFar * lerp(1, 0.42, o); fog.near = lerp(lerp(46, 36, this.night), 10, o);

    // key light = sun by day, moon at night
    const keyDir = el > -0.04 ? this.sunDir : u.uMoonDir.value;
    this.sun.position.copy(shadowTarget).addScaledVector(keyDir, 220);
    if (texel > 0) { // snap shadow frustum to texel grid to stop shimmering
      this.sun.position.x = Math.round(this.sun.position.x / texel) * texel; this.sun.position.z = Math.round(this.sun.position.z / texel) * texel;
      this.sun.target.position.set(Math.round(shadowTarget.x / texel) * texel, 0, Math.round(shadowTarget.z / texel) * texel);
    } else this.sun.target.position.copy(shadowTarget);
    const sunVis = smoothstep(-0.06, 0.02, el);
    L(a.sun, b.sun, this.sun.color);
    this.sun.intensity = lerp(a.sunI, b.sunI, t) * lerp(1, 0.3, o) * (el > -0.04 ? 1 : 1) + this.flash * 2.2;
    void sunVis;
    L(a.hemiSky, b.hemiSky, this.hemi.color); L(a.hemiGround, b.hemiGround, this.hemi.groundColor);
    this.hemi.intensity = lerp(a.hemiI, b.hemiI, t) * lerp(1, 1.15, o) + this.flash * 1.6;
    this.exposure = lerp(a.exposure, b.exposure, t) * lerp(1, 1.12, o);
    this.envIntensity = lerp(a.envI, b.envI, t) * lerp(1, 0.9, o);
    const w0 = lerp(a.env[0], b.env[0], t), w1 = lerp(a.env[1], b.env[1], t), w2 = lerp(a.env[2], b.env[2], t);
    this.envWeights = [w0 * (1 - o), w1 * (1 - o), w2 * (1 - o * 0.55), o * (0.55 + 0.45 * (1 - this.night))];

    // stars
    const sm = this.stars.material as THREE.PointsMaterial;
    sm.opacity = this.night * (1 - o); this.stars.visible = sm.opacity > 0.02; this.stars.position.copy(camPos);
    this.dome.position.copy(camPos);

    // colour grade (blend of presets)
    const day = smoothstep(0.25, 0.55, el) * (1 - this.night), sunset = smoothstep(-0.12, 0.0, el) * (1 - smoothstep(0.18, 0.4, el));
    let wd = day, ws = sunset, wn = this.night; const wr = o;
    const tot = wd + ws + wn || 1; wd = wd / tot * (1 - wr); ws = ws / tot * (1 - wr); wn = wn / tot * (1 - wr);
    const g = this.grade; g.shadow.setRGB(0, 0, 0); g.highlight.setRGB(0, 0, 0); g.sat = 0; g.contrast = 0; g.exposure = 0;
    const mix = (k: keyof typeof GRADES, w: number) => {
      const p = GRADES[k]; g.shadow.add(this.tmp.set(p.sh).multiplyScalar(w)); g.highlight.add(this.tmp.set(p.hi).multiplyScalar(w));
      g.sat += p.sat * w; g.contrast += p.con * w; g.exposure += p.exp * w;
    };
    mix('day', wd); mix('sunset', ws); mix('night', wn); mix('rain', wr);
  }

  get clock() {
    const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  get fogFarBase() { return this.fogBase; }
}

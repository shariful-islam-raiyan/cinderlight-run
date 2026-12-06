import * as THREE from 'three';

export class Particles {
  readonly max = 700;
  points: THREE.Points;
  private pos = new Float32Array(this.max * 3);
  private col = new Float32Array(this.max * 3);
  private siz = new Float32Array(this.max);
  private vel = new Float32Array(this.max * 3);
  private life = new Float32Array(this.max);
  private life0 = new Float32Array(this.max);
  private grav = new Float32Array(this.max);
  private size0 = new Float32Array(this.max);
  private head = 0;
  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.siz, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, vertexColors: true,
      vertexShader: `attribute float size; varying vec3 vC; void main(){ vC = color; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = size*(260.0/-mv.z); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vC; void main(){ vec2 d = gl_PointCoord-0.5; float a = smoothstep(0.5,0.1,length(d)); if(a<0.02) discard; gl_FragColor = vec4(vC, a); }`,
    });
    this.points = new THREE.Points(g, m); this.points.frustumCulled = false;
    for (let i = 0; i < this.max; i++) this.pos[i * 3 + 1] = -999;
    scene.add(this.points);
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, r: number, g: number, b: number, gravity = 0) {
    const i = this.head; this.head = (this.head + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life; this.life0[i] = life; this.size0[i] = size; this.siz[i] = size; this.grav[i] = gravity;
    this.col[i * 3] = r; this.col[i * 3 + 1] = g; this.col[i * 3 + 2] = b;
  }
  sparks(x: number, y: number, z: number, n = 8) {
    for (let i = 0; i < n; i++) this.emit(x, y, z, (Math.random() - 0.5) * 8, Math.random() * 5, (Math.random() - 0.5) * 8, 0.35 + Math.random() * 0.25, 0.35, 1, 0.8, 0.3, -12);
  }
  smoke(x: number, y: number, z: number) {
    const k = 0.25 + Math.random() * 0.2;
    this.emit(x, y, z, (Math.random() - 0.5) * 1.5, 2 + Math.random() * 2, (Math.random() - 0.5) * 1.5, 1.4, 1.6, k, k, k * 1.1, 0);
  }
  fire(x: number, y: number, z: number) {
    this.emit(x + (Math.random() - 0.5), y, z + (Math.random() - 0.5), (Math.random() - 0.5), 3 + Math.random() * 3, (Math.random() - 0.5), 0.7, 1.4, 1, 0.45 + Math.random() * 0.3, 0.1, 0);
  }
  explosion(x: number, y: number, z: number) {
    for (let i = 0; i < 40; i++) this.emit(x, y, z, (Math.random() - 0.5) * 18, Math.random() * 12, (Math.random() - 0.5) * 18, 0.6 + Math.random() * 0.6, 2.4, 1, 0.4 + Math.random() * 0.4, 0.1, -6);
  }
  update(dt: number) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { continue; }
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -999; this.siz[i] = 0; continue; }
      this.vel[i * 3 + 1] += this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const t = this.life[i] / this.life0[i];
      this.siz[i] = this.size0[i] * (0.4 + 0.6 * t);
    }
    const g = this.points.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.size as THREE.BufferAttribute).needsUpdate = true;
  }
}

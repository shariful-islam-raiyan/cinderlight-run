(globalThis as any).ProgressEvent = class { constructor(public type:string, public init:any={}){} };
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import fs from 'node:fs';
import { setCharacterParts, buildHuman, ENEMY_LOOK } from '/home/hatch/workspace/cinderlight-run-fix/src/entities/models';
const buf = fs.readFileSync('/home/hatch/workspace/cinderlight-run-fix/assets_src/glb_raw/char_parts.glb');
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const draco:any = new DRACOLoader(); draco.setDecoderPath('http://127.0.0.1:8765/draco/'); draco.setDecoderConfig({type:'js'}); const gltf:any = await new GLTFLoader().setDRACOLoader(draco).parseAsync(ab, '');
const parts:any[] = [];
gltf.scene.updateMatrixWorld(true);
gltf.scene.traverse((o:any)=>{ if(o.isMesh){ const geo=o.geometry.clone(); geo.applyMatrix4(o.matrixWorld); parts.push({name:o.name||o.parent?.name||'', geo}); }});
console.log('parts', parts.length, parts.slice(0,5).map(p=>p.name));
setCharacterParts(parts);
const human = buildHuman(ENEMY_LOOK.player);
// pose: arms crossed-ish like reference (rotate shoulders/elbows)
const r = human.rig;
human.group.updateMatrixWorld(true);
const geo = human.mesh.geometry as THREE.BufferGeometry;
const pos = geo.attributes.position, nor = geo.attributes.normal, col = geo.attributes.color;
const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
const bones = human.mesh.skeleton.bones, inv = human.mesh.skeleton.boneInverses;
const mats = bones.map((b,i)=> new THREE.Matrix4().multiplyMatrices(b.matrixWorld, inv[i]));
const outPos = new Float32Array(pos.count*3), outNor = new Float32Array(pos.count*3);
const v=new THREE.Vector3(), n=new THREE.Vector3(), tv=new THREE.Vector3(), tn=new THREE.Vector3();
for(let i=0;i<pos.count;i++){
  v.fromBufferAttribute(pos,i); n.fromBufferAttribute(nor,i);
  let px=0,py=0,pz=0,nx=0,ny=0,nz=0;
  for(let k=0;k<4;k++){ const w=sw.getComponent(i,k); if(!w) continue; const m=mats[si.getComponent(i,k)];
    tv.copy(v).applyMatrix4(m); px+=tv.x*w; py+=tv.y*w; pz+=tv.z*w;
    tn.copy(n).transformDirection(m); nx+=tn.x*w; ny+=tn.y*w; nz+=tn.z*w; }
  outPos.set([px,py,pz], i*3); const l=Math.hypot(nx,ny,nz)||1; outNor.set([nx/l,ny/l,nz/l], i*3);
}
const idx = geo.index ? geo.index.array : null;
fs.writeFileSync('/tmp/hero-pos.bin', Buffer.from(outPos.buffer));
fs.writeFileSync('/tmp/hero-nor.bin', Buffer.from(outNor.buffer));
fs.writeFileSync('/tmp/hero-col.bin', Buffer.from((col.array as Float32Array).buffer));
fs.writeFileSync('/tmp/hero-idx.bin', Buffer.from(new Uint32Array(idx as any).buffer));
console.log('verts', pos.count, 'tris', (idx?idx.length/3:pos.count/3));

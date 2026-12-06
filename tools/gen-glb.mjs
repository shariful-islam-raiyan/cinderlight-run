// Generates ORIGINAL street-prop GLBs (cone, hydrant, bin, bollard) with @gltf-transform/core,
// then tools/optimize-glb.mjs runs the glTF Transform CLI (Draco / Meshopt). Output: public/models/props/*.glb
import { Document, NodeIO } from '@gltf-transform/core';
import fs from 'node:fs';

function prim() { return { pos: [], nor: [], idx: [] }; }
function addBox(p, w, h, d, x, y, z) {
  const hw = w / 2, hh = h / 2, hd = d / 2;
  const faces = [
    [[1, 0, 0], [[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]]],
    [[-1, 0, 0], [[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]]],
    [[0, 1, 0], [[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]]],
    [[0, -1, 0], [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]]],
    [[0, 0, 1], [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]]],
    [[0, 0, -1], [[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]]],
  ];
  for (const [n, vs] of faces) {
    const b = p.pos.length / 3;
    for (const v of vs) { p.pos.push(v[0] + x, v[1] + y + hh, v[2] + z); p.nor.push(...n); }
    p.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
}
function addCyl(p, r0, r1, h, seg, x, y, z) { // r0 bottom, r1 top, y = base
  const dr = r0 - r1; const nl = Math.hypot(h, dr);
  const base = p.pos.length / 3;
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    p.pos.push(x + c * r0, y, z + s * r0); p.nor.push(c * h / nl, dr / nl, s * h / nl);
    p.pos.push(x + c * r1, y + h, z + s * r1); p.nor.push(c * h / nl, dr / nl, s * h / nl);
  }
  for (let i = 0; i < seg; i++) { const a = base + i * 2; p.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  if (r1 > 0) { // top cap
    const c0 = p.pos.length / 3; p.pos.push(x, y + h, z); p.nor.push(0, 1, 0);
    for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2; p.pos.push(x + Math.cos(a) * r1, y + h, z + Math.sin(a) * r1); p.nor.push(0, 1, 0); }
    for (let i = 0; i < seg; i++) p.idx.push(c0, c0 + 2 + i, c0 + 1 + i);
  }
}
function write(name, parts) {
  const doc = new Document(); const buf = doc.createBuffer(); const scene = doc.createScene(name);
  const node = doc.createNode(name); const mesh = doc.createMesh(name);
  for (const { geo, mat } of parts) {
    const m = doc.createMaterial(mat.name).setBaseColorFactor(mat.color).setRoughnessFactor(mat.rough).setMetallicFactor(mat.metal);
    if (mat.emissive) m.setEmissiveFactor(mat.emissive);
    const pos = doc.createAccessor().setType('VEC3').setArray(new Float32Array(geo.pos)).setBuffer(buf);
    const nor = doc.createAccessor().setType('VEC3').setArray(new Float32Array(geo.nor)).setBuffer(buf);
    const idx = doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(geo.idx)).setBuffer(buf);
    mesh.addPrimitive(doc.createPrimitive().setAttribute('POSITION', pos).setAttribute('NORMAL', nor).setIndices(idx).setMaterial(m));
  }
  node.setMesh(mesh); scene.addChild(node);
  fs.mkdirSync('tools/_glb_raw', { recursive: true });
  return new NodeIO().write(`tools/_glb_raw/${name}.glb`, doc);
}
const orange = { name: 'cone_orange', color: [0.95, 0.38, 0.04, 1], rough: 0.55, metal: 0 };
const white = { name: 'reflect_white', color: [0.9, 0.9, 0.88, 1], rough: 0.4, metal: 0 };
const dark = { name: 'rubber', color: [0.05, 0.05, 0.06, 1], rough: 0.9, metal: 0 };
const red = { name: 'hydrant_red', color: [0.7, 0.07, 0.05, 1], rough: 0.45, metal: 0.25 };
const steel = { name: 'steel', color: [0.55, 0.57, 0.6, 1], rough: 0.4, metal: 0.85 };
const green = { name: 'bin_green', color: [0.1, 0.32, 0.2, 1], rough: 0.6, metal: 0.2 };
const yellow = { name: 'bollard_yellow', color: [0.9, 0.72, 0.1, 1], rough: 0.5, metal: 0.1 };
{ const a = prim(), b = prim(), c = prim(); addBox(a, 0.5, 0.04, 0.5, 0, 0, 0); addCyl(b, 0.2, 0.04, 0.68, 14, 0, 0.04, 0); addCyl(c, 0.135, 0.095, 0.1, 14, 0, 0.3, 0); addCyl(c, 0.105, 0.075, 0.08, 14, 0, 0.5, 0);
  await write('cone', [{ geo: a, mat: dark }, { geo: b, mat: orange }, { geo: c, mat: white }]); }
{ const a = prim(), b = prim(); addCyl(a, 0.16, 0.14, 0.6, 12, 0, 0, 0); addCyl(a, 0.14, 0.1, 0.12, 12, 0, 0.6, 0); addCyl(a, 0.07, 0.02, 0.08, 10, 0, 0.72, 0); addBox(a, 0.46, 0.1, 0.1, 0, 0.4, 0); addCyl(b, 0.055, 0.055, 0.08, 8, 0.2, 0.44, 0); 
  await write('hydrant', [{ geo: a, mat: red }, { geo: b, mat: steel }]); }
{ const a = prim(), b = prim(); addCyl(a, 0.34, 0.38, 0.95, 14, 0, 0, 0); addCyl(b, 0.4, 0.4, 0.07, 14, 0, 0.95, 0); addBox(b, 0.12, 0.05, 0.12, 0, 1.02, 0);
  await write('bin', [{ geo: a, mat: green }, { geo: b, mat: steel }]); }
{ const a = prim(), b = prim(); addCyl(a, 0.11, 0.11, 0.85, 10, 0, 0, 0); addCyl(b, 0.115, 0.115, 0.1, 10, 0, 0.55, 0); addCyl(b, 0.0, 0.11, 0.0, 3, 0, 0.85, 0);
  await write('bollard', [{ geo: a, mat: yellow }, { geo: b, mat: dark }]); }
console.log('raw GLBs written');

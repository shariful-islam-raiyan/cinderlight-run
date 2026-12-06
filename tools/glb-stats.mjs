import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { createRequire } from 'module'; import { execSync } from 'child_process';
// draco3dgltf ships with the glTF Transform CLI (npm i -g @gltf-transform/cli); look for it next to the CLI if the project does not have it
const req = createRequire(import.meta.url); let draco3d;
try { draco3d = req('draco3dgltf'); } catch { const cli = execSync('npm root -g').toString().trim() + '/@gltf-transform/cli/'; draco3d = createRequire(cli).call ? createRequire(cli + 'x.js')('draco3dgltf') : null; }
// usage: node tools/glb-stats.mjs   -> prints per-GLB size / triangles / primitives / LOD split and writes /tmp/glb_stats.json
import fs from 'fs'; import path from 'path';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
const out = [];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.glb') ? [path.join(d, e.name)] : []);
for (const f of walk('public/models')) {
  const doc = await io.read(f); const root = doc.getRoot(); let tris = 0, prims = 0, verts = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) { prims++; const idx = p.getIndices(); tris += idx ? idx.getCount() / 3 : p.getAttribute('POSITION').getCount() / 3; verts += p.getAttribute('POSITION').getCount(); }
  // per-LOD split for cars
  const lod = {}; for (const n of root.listNodes()) { const nm = n.getName(); if (/^(Body_L0|Body_L1)/.test(nm) && n.getMesh()) { let t = 0; for (const p of n.getMesh().listPrimitives()) t += p.getIndices().getCount() / 3; lod[nm] = t; } }
  out.push({ file: f.replace('public/models/', ''), kb: +(fs.statSync(f).size / 1024).toFixed(1), tris: Math.round(tris), verts, prims, materials: root.listMaterials().length, textures: root.listTextures().length, lod });
}
console.log(JSON.stringify(out, null, 1));
fs.writeFileSync('/tmp/glb_stats.json', JSON.stringify(out));

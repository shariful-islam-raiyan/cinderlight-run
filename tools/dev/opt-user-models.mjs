// Optimize user-uploaded models for the web build (run from repo root).
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, prune, flatten, join, weld, simplify, palette, textureCompress, meshopt, resample } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs';

await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const OUT = 'public/models/user';
const report = async (name, doc) => {
  let tris = 0;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
  const path = `${OUT}/${name}.glb`;
  await io.write(path, doc);
  console.log(name, 'tris', Math.round(tris), 'bytes', fs.statSync(path).size,
    'meshes', doc.getRoot().listMeshes().length, 'mats', doc.getRoot().listMaterials().length,
    'tex', doc.getRoot().listTextures().length, 'anims', doc.getRoot().listAnimations().length);
};

// Custom decimation: position-grid vertex merge (breaks UV seams, fine for
// untextured/low-tex assets) + meshopt simplify + attribute compaction.
async function decimate(doc, ratio, grid, error) {
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const posAcc = prim.getAttribute('POSITION');
      const idxAcc = prim.getIndices();
      if (!posAcc || !idxAcc) continue;
      const pos = posAcc.getArray(), idx = idxAcc.getArray();
      const map = new Map(), remap = new Uint32Array(pos.length / 3), keep = [];
      for (let i = 0; i < pos.length / 3; i++) {
        const k = `${Math.round(pos[i * 3] / grid)},${Math.round(pos[i * 3 + 1] / grid)},${Math.round(pos[i * 3 + 2] / grid)}`;
        let j = map.get(k);
        if (j === undefined) { j = keep.length; map.set(k, j); keep.push(i); }
        remap[i] = j;
      }
      const npos = new Float32Array(keep.length * 3);
      keep.forEach((src, dst) => { npos.set(pos.subarray(src * 3, src * 3 + 3), dst * 3); });
      let nidx = [];
      for (let i = 0; i < idx.length; i += 3) {
        const a = remap[idx[i]], b = remap[idx[i + 1]], c = remap[idx[i + 2]];
        if (a !== b && b !== c && a !== c) nidx.push(a, b, c);
      }
      nidx = new Uint32Array(nidx);
      const target = Math.max(24, Math.floor(nidx.length * ratio / 3) * 3);
      if (nidx.length > target) {
        const [out] = MeshoptSimplifier.simplify(nidx, npos, 3, target, error);
        nidx = out;
      }
      // compact: only vertices still referenced
      const used = new Map(), order = [];
      const fidx = new Uint32Array(nidx.length);
      for (let i = 0; i < nidx.length; i++) {
        let j = used.get(nidx[i]);
        if (j === undefined) { j = order.length; used.set(nidx[i], j); order.push(nidx[i]); }
        fidx[i] = j;
      }
      for (const sem of prim.listSemantics()) {
        const acc = prim.getAttribute(sem);
        const arr = acc.getArray(), size = acc.getElementSize();
        const out = new Float32Array(order.length * size);
        order.forEach((merged, dst) => {
          const src = keep[merged];
          out.set(arr.subarray(src * size, src * size + size), dst * size);
        });
        acc.setArray(out);
      }
      idxAcc.setArray(fidx);
    }
  }
}

// --- Just People: keep 10 of 20 characters (first 20 mesh nodes), animated crowd
{
  const doc = await io.read(process.env.HOME + '/workspace/.scratch/models/just_people/scene.gltf');
  const keep = new Set(); let n = 0;
  for (const node of doc.getRoot().listNodes()) if (node.getMesh() && n++ < 12) keep.add(node);
  for (const node of doc.getRoot().listNodes()) if (node.getMesh() && !keep.has(node)) node.dispose();
  await doc.transform(resample(), dedup(), prune(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.55, error: 0.01 }),
    textureCompress({ encoder: sharp, resize: [256, 256], targetFormat: 'jpeg', quality: 80 }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await report('people', doc);
}
// --- Smart phone prop
{
  const doc = await io.read(process.env.HOME + '/workspace/.scratch/models/smart_phone_school_project/scene.gltf');
  await doc.transform(dedup(), prune(), flatten(), join(), meshopt({ encoder: MeshoptEncoder }));
  await report('phone', doc);
}
// --- Sports coupe (debadged): drop logo nodes/materials, heavy simplify, hero car only
{
  const doc = await io.read(process.env.HOME + '/workspace/.scratch/models/bmw_m4csl_2_f7gb/scene.gltf');
  let dropped = 0;
  for (const node of doc.getRoot().listNodes()) {
    const nm = (node.getName() || '').toLowerCase();
    const matNames = node.getMesh()?.listPrimitives().map(p => (p.getMaterial()?.getName() || '').toLowerCase()) ?? [];
    if (nm.includes('logo') || matNames.some(m => m.includes('logo'))) { node.dispose(); dropped++; }
  }
  console.log('gt-coupe debadge: dropped', dropped, 'logo nodes');
  await doc.transform(dedup(), prune(), flatten(), join());
  await decimate(doc, 0.05, 3, 0.02);
  await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
  for (const m of doc.getRoot().listMaterials()) if (/logo|bmw/i.test(m.getName())) m.setName('trim');
  await report('gt-coupe', doc);
}
// --- City map diorama: palette-atlas materials + small textures, exhibit model
{
  const doc = await io.read(process.env.HOME + '/workspace/user/files/city_mapnot_a_scan_0_pne6.glb');
  await doc.transform(dedup(), prune(), flatten(), palette({ min: 2 }),
    textureCompress({ encoder: sharp, resize: [160, 160], targetFormat: 'jpeg', quality: 72 }),
    join());
  await decimate(doc, 0.4, 60, 0.02);
  await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await report('city-model', doc);
}
// --- Neighbourhood house (USD-extracted): simplify hard
{
  const doc = await io.read(process.env.HOME + '/workspace/.scratch/models/neighbourhood-house.glb');
  await doc.transform(dedup(), prune());
  await decimate(doc, 0.18, 0.6, 0.02);
  await doc.transform(textureCompress({ encoder: sharp, resize: [384, 384], targetFormat: 'jpeg', quality: 80 }),
    prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await report('neighbourhood-house', doc);
}

// Blender pipeline: bpy scripts (assets_src/blender) -> raw GLB (assets_src/glb_raw) -> glTF Transform (dedup, prune, draco (float geometry after decode, node transforms untouched: door hinges stay exact)) -> public/models.
// Needs Python with the `bpy` wheel:  python -m venv /tmp/bpyenv && /tmp/bpyenv/bin/pip install bpy   (set BPY_PYTHON to that python).
// The optimized GLBs are committed under public/models, so players / the game do NOT need Blender.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const py = process.env.BPY_PYTHON || '/tmp/bpyenv/bin/python';
const what = process.argv[2] || 'all';
execSync(`${py} assets_src/blender/build_all.py ${what}`, { stdio: 'inherit' });
const gt = (a) => execSync(`npx --no-install gltf-transform ${a}`, { stdio: 'pipe' }).toString();
const jobs = [];
for (const k of ['sports', 'sedan', 'police', 'coupe', 'van', 'truck', 'armored']) if (what === 'all' || what === 'cars') jobs.push([`assets_src/glb_raw/car_${k}.glb`, `public/models/cars/car_${k}.glb`]);
if (what === 'all' || what === 'props') { for (const f of fs.existsSync('assets_src/glb_raw') ? fs.readdirSync('assets_src/glb_raw') : []) if (/^prop_.*\.glb$/.test(f)) jobs.push([`assets_src/glb_raw/${f}`, `public/models/props/${f.replace('prop_', '')}`]); }
if (what === 'all' || what === 'chars') jobs.push(['assets_src/glb_raw/char_parts.glb', 'public/models/characters/char_parts.glb']);
for (const [src, dst] of jobs) {
  fs.mkdirSync(dst.replace(/\/[^/]+$/, ''), { recursive: true });
  gt(`dedup ${src} /tmp/_a.glb`); gt(`prune /tmp/_a.glb /tmp/_b.glb --keep-attributes true --keep-leaves true`); gt(`draco /tmp/_b.glb ${dst} --quantize-position 14 --quantize-normal 10 --quantize-texcoord 12 --quantize-color 8`);
  console.log(`${src} (${fs.statSync(src).size}) -> ${dst} (${fs.statSync(dst).size} bytes)`);
}

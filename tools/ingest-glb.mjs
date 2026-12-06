// Validate -> optimise -> register licensed GLBs dropped in assets_inbox/. See assets_inbox/README.md.
// Pure JS (glTF Transform core+functions); no external binaries needed.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { dedup, prune, quantize, weld } from '@gltf-transform/functions';

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const arg = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const IN = arg('--dir', 'assets_inbox'), OUT = arg('--out', 'public/models'), ASSETS_MD = arg('--assets', 'ASSETS.md');
const ALLOWED = ['CC0', 'CC-BY-4.0', 'CC-BY-3.0', 'PUBLICDOMAIN', 'PURCHASED'];
const CAR_KINDS = ['sedan', 'coupe', 'sports', 'van', 'truck', 'police', 'armored'];
const CHAR_KINDS = ['player', 'cop', 'guard', 'collector', 'trooper', 'npc'];

function readCsv(file) {
  if (!fs.existsSync(file)) return [];
  const [head, ...rows] = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim());
  const cols = head.split(',').map((s) => s.trim());
  return rows.map((r) => { const v = r.split(','); return Object.fromEntries(cols.map((c, i) => [c, (v[i] ?? '').trim()])); });
}
const rows = readCsv(path.join(IN, 'LICENSES.csv'));
const files = fs.existsSync(IN) ? fs.readdirSync(IN).filter((f) => f.toLowerCase().endsWith('.glb')) : [];
if (!files.length) { console.log(`[ingest] No .glb files in ${IN}/ — nothing to do. (The game uses its own procedural models; no third-party model is claimed.)`); process.exit(0); }

const io = new NodeIO();
const manifestPath = path.join(OUT, 'manifest.json');
const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { cars: {}, characters: {} };
const credits = [];
let bad = 0;

for (const f of files) {
  const p = path.join(IN, f); const m = /^(car|char)_([a-z]+)\.glb$/i.exec(f);
  const fail = (msg) => { console.error(`[ingest] REJECT ${f}: ${msg}`); bad++; };
  if (!m) { fail('file name must be car_<kind>.glb or char_<name>.glb (see README)'); continue; }
  const type = m[1].toLowerCase(), kind = m[2].toLowerCase();
  if (type === 'car' && !CAR_KINDS.includes(kind)) { fail(`unknown car kind "${kind}" (${CAR_KINDS.join(', ')})`); continue; }
  if (type === 'char' && !CHAR_KINDS.includes(kind)) { fail(`unknown character "${kind}" (${CHAR_KINDS.join(', ')})`); continue; }
  const row = rows.find((r) => r.file === f);
  if (!row) { fail('no row in assets_inbox/LICENSES.csv'); continue; }
  const lic = row.license.toUpperCase().replace(/\s+/g, '');
  if (!ALLOWED.includes(lic)) { fail(`licence "${row.license}" is not allowed (allowed: CC0, CC-BY-4.0, CC-BY-3.0, PublicDomain, Purchased)`); continue; }
  if (!row.author || !row.source_url) { fail('LICENSES.csv row needs author and source_url'); continue; }
  let doc;
  try { doc = await io.read(p); } catch (e) { fail(`not a readable glTF 2.0 binary: ${e.message}`); continue; }
  const root = doc.getRoot();
  let tris = 0; for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) { const idx = prim.getIndices(); tris += (idx ? idx.getCount() : prim.getAttribute('POSITION')?.getCount() ?? 0) / 3; }
  const skins = root.listSkins().length, anims = root.listAnimations().map((a) => a.getName());
  console.log(`[ingest] ${f}: ${Math.round(tris)} tris, ${root.listMeshes().length} meshes, ${root.listMaterials().length} materials, ${root.listTextures().length} textures, ${skins} skins, anims=[${anims.join(', ')}]`);
  if (type === 'car' && tris > 120000) { fail('car has more than 120000 triangles — decimate it first'); continue; }
  if (type === 'char') {
    if (tris > 60000) { fail('character has more than 60000 triangles'); continue; }
    if (!skins) { fail('character has no skeleton/skin (not rigged)'); continue; }
    if (!anims.length) { fail('character has no animation clips'); continue; }
    for (const need of ['idle', 'walk', 'run']) if (!anims.some((a) => a.toLowerCase().includes(need))) console.warn(`[ingest]   warning: no "${need}" clip found in ${f}`);
  }
  if (dry) { console.log(`[ingest]   OK (dry run, nothing written)`); continue; }
  await doc.transform(dedup(), weld(), prune(), quantize());
  const dir = path.join(OUT, type === 'car' ? 'cars' : 'characters'); fs.mkdirSync(dir, { recursive: true });
  const outFile = path.join(dir, f.toLowerCase()); await io.write(outFile, doc);
  const rel = path.relative(arg('--public', 'public'), outFile).split(path.sep).join('/');
  (type === 'car' ? manifest.cars : manifest.characters)[kind] = { url: rel, tris: Math.round(tris), license: row.license, author: row.author, source: row.source_url, rigged: skins > 0, clips: anims };
  credits.push(`- **${row.title || f}** — ${row.author} — ${row.license} — ${row.source_url} (${f} → ${rel}, ${Math.round(tris)} tris)`);
  console.log(`[ingest]   wrote ${outFile} (${fs.statSync(p).size} -> ${fs.statSync(outFile).size} bytes)`);
}
if (!dry && credits.length) {
  fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  const a = ASSETS_MD; let t = fs.existsSync(a) ? fs.readFileSync(a, 'utf8') : '';
  const B = '<!-- INGEST-CREDITS:BEGIN -->', E = '<!-- INGEST-CREDITS:END -->';
  const all = Object.entries({ ...manifest.cars, ...manifest.characters }).map(([k, v]) => `- ${k}: ${v.author} — ${v.license} — ${v.source}`);
  const block = `${B}\n## Licensed models ingested from assets_inbox\n${all.join('\n')}\n${E}`;
  t = t.includes(B) ? t.replace(new RegExp(`${B}[\\s\\S]*?${E}`), block) : `${t}\n\n${block}\n`;
  fs.writeFileSync(a, t); console.log(`[ingest] manifest + ASSETS.md credits updated (${credits.length} new)`);
}
if (bad) { console.error(`[ingest] ${bad} file(s) rejected.`); process.exit(1); }

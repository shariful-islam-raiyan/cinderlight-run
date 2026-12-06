import fs from 'node:fs';
const rows = [
 [1,'Sci Fi City 2020','9fe00d65cf0c4dec92cf1c6fb7be9e02','Giimann','city base/reference','Procedural neon grid city (instanced towers, canvas-generated window textures)'],
 [2,'Man in the metro','15365e67e2d44e6f8da6a5574d1841df','adriflex','character candidate (needs rig/animation)','Procedural low-poly humanoid with procedural walk cycle'],
 [3,'Arc Reactor Mk 1 (Iron man)','4164df7d99c3480eba7bf7c05261e764','Lt-47','prop (Marvel/Iron Man IP - must not be used)','Generic glowing energy-core prop (emissive icosahedron + rings)'],
 [4,'BMW M4csl','b53782a00cc240a191d5d7d005af1423','Mpgs.studio3DModels','player car (BMW branding - must not be used)','Generic procedural sports car'],
 [5,'Low Poly Cars Collection 003 - 30s Cars','901252f4582846e0a0db702cd0ee434d','ROH3D','traffic/player cars','Procedural sedan, coupe, van, truck, police car bodies with steerable wheels'],
 [6,'Characters_Extras_01','1811cbd6cdb744a2beecf9f3ce7a0ded','Elbolillo','NPC candidates (needs rig/animation)','Procedural pedestrians (random colours, walk bobbing)'],
 [7,'Sexy Princess','118a3a27c87844258769cb7785b6ba25','jonas_hilschmann','character (sexualized/static - excluded by brief)','Neutral procedural NPC'],
 [8,'Sexy Nurse 002','405b0a0859454bf695d42cb04b182c58','SinfulBrain','character (sexualized/static - excluded by brief)','Neutral procedural NPC'],
 [9,'red sexy girl','9fa19f61b50d48a28798b79b0351d225','Roberto Dominguez','character (sexualized/static - excluded by brief)','Neutral procedural NPC'],
 [10,'Female Sculpt Practice','bd0ca633345b4e5ca4d681ee70020b4a','SLaD','likely static sculpt','Neutral procedural NPC'],
 [11,'Aristocratic Mansion','f495ed0ed0d14788a1319200e884f3cf','Michaela Blanchfield','mission location (Hollis Manor)','Procedural manor: walled compound with house blocks and garden'],
 [12,'Nans Mansion','8e8d29427eb443ea8b3c6960b67d015a','3dmelbourne','mission location (Verrin Estate)','Procedural estate compound'],
 [13,'Mindee_skeleton_watch','b78b66b6dfc24368ac50de39a527d626','mindee_mel','collectible prop','Procedural glowing data-chip / core collectibles'],
 [14,'asphalt 8 - nevada','32e1df5cdc3844ee8966f28d1d8e383a','amogusstrikesback2','road layout inspiration only (Asphalt game asset - must not be used)','Original grid-based road network'],
 [15,'Tropical Oasis - Baked','884b079f6ab847e981fbfbe5125952dd','Amirchyk','beach/park zone','Procedural park zone with palm-like trees and water plane (Oasis Gardens / Pier Nine)'],
 [16,'Weekend Morning-Woman in bed','6133c4f9013449b3be945afda90d31de','mark.energy','not a gameplay character','Not needed'],
 [17,'Japan young woman','1c7f142755b24de99ed75d530549d19a','YOD','character candidate (needs rig, licence)','Procedural NPC variants'],
 [18,'low-poly G34 Gen6','ee45c46235c148e893bf4d9a96dead1c','D_U','weapon candidate','Procedural blocky sidearm mesh with recoil animation'],
 [19,'PPSH 41 DRUM MAGAZINE','f626d4abeed44609b54eae542b8e81b2','LM3D','weapon candidate','Procedural drum-SMG mesh'],
 [20,'Bora Dreadnought II','82a89ee1dabf43b7b317e39f368b7770','Inditrion Dradnon','late-chapter sci-fi vehicle/prop','Procedural dreadnought silhouette (Skyhook / Halberd Zone landmark)'],
 [21,'Military Woman Black Outfit','0c0ea35cd7d244d6bd9ca760ec6808cd','Ak1ura','character candidate (needs rig/animation)','Procedural black-armour trooper'],
 [22,'Osorio EET-II','c8f1fcd8563d4e94a16de3880d619fb1','wtlion','military vehicle','Procedural armoured truck (Halberd convoy)'],
 [23,'Meridian Space Station Concept','ee809904f45b4f6e9b9819d6c5b49883','Inditrion Dradnon','skybox/late-mission prop','Procedural orbital ring in the sky + Skyhook elevator cable'],
 [24,'Type 99 SPH','d4709f94d53142ce96712f2f77fd2d61','Jeyhun1985','military vehicle','Procedural tracked-vehicle prop at Halberd Depot'],
 [25,'Big banyan tree 3d model free','730023dc312a45668e0734bf6c66c265','iGauravRajput','environment','Procedural low-poly trees (instanced)'],
 [26,'Low poly big old tree 3d model free','0fa336169ce544cd9125cb8103cc228c','iGauravRajput','environment','Procedural low-poly trees (instanced)'],
];
const o = [];
o.push('# ASSETS.md', '', '## Audit result in one paragraph', '',
'**No Sketchfab model is used in this build.** While preparing this project, outbound requests to `sketchfab.com` and `api.sketchfab.com` were refused by the build sandbox\'s network proxy (HTTP 403 on CONNECT), so the downloadable flag, licence, file format and rig/animation info of the 26 listed models could not be read. Sketchfab downloads also require a logged-in account and per-model licence acceptance, and scraping or ripping models is not allowed. Because nothing could be verified as legally downloadable, **every model below is marked BLOCKED (unverified) and replaced by an original low-poly procedural stand-in** that is generated in code. The game therefore ships with zero third-party art and needs no attribution.', '',
'Columns marked `not verified` were not readable from the sandbox. They are not guesses presented as facts.', '',
'## Per-model table', '',
'| # | Title | UID | Author | URL | Downloadable? | License | Format | Rig/anim | Heaviness | Decision | Intended role | Replacement used |',
'|---|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const [n,t,u,a,role,rep] of rows) {
  const ip = /Marvel|BMW|Asphalt|sexualized|Sexy|sexy/i.test(role + t);
  const dec = ip ? 'BLOCKED (excluded by brief; also unverified) -> REPLACE' : 'BLOCKED (unverified) -> REPLACE';
  o.push(`| ${n} | ${t} | \`${u}\` | ${a} | https://sketchfab.com/3d-models/${u} | not verified | not verified | not verified | not verified | not verified | ${dec} | ${role} | ${rep} |`);
}
o.push('', '## Excluded on purpose (independent of access)', '',
'- #3 Arc Reactor Mk 1: Iron Man/Marvel IP, replaced by a generic energy core.',
'- #4 BMW M4csl: BMW branding, replaced by a generic sports car.',
'- #7, #8, #9: sexualized static characters, replaced by neutral NPCs.',
'- #14 asphalt 8 - nevada: game asset from a commercial title, not used; roads are an original grid.',
'- #16 Woman in bed: not a gameplay character.', '',
'## How to add real Sketchfab models later (optional, not implemented)', '',
'This build has no GLB loading path. If you later download models you are licensed to use, check the licence on the model page (CC-BY needs credit, CC-BY-NC forbids commercial use, "Standard" licence forbids redistribution), then integrate them with `GLTFLoader` and add the credit lines to this file. The procedural builders in `src/world/` and `src/entities/` are the single place where meshes are created, so they are where a GLB would be swapped in.', '',
'## Assets that ARE in the build', '',
'- All meshes: generated in code with Three.js primitives (original).',
'- Window/neon textures: drawn at runtime on a canvas (original).',
'- Sound: synthesized at runtime with the Web Audio API (original; no audio files).',
'- Libraries: [three](https://github.com/mrdoob/three.js) (MIT), [vite](https://github.com/vitejs/vite) (MIT), TypeScript (Apache-2.0).', '');
fs.writeFileSync('ASSETS.md', o.join('\n'));
console.log('ASSETS.md written');

# ASSETS.md

## Audit result in one paragraph

**Update 2026-12-09:** owner-supplied CC-BY-4.0 models were added later; see the "User-uploaded models" section at the end for credits and the two USDZ sets whose licence is still to be confirmed. The audit below describes the earlier build, in which no Sketchfab model was used. While preparing this project, outbound requests to `sketchfab.com` and `api.sketchfab.com` were refused by the build sandbox's network proxy (HTTP 403 on CONNECT), so the downloadable flag, licence, file format and rig/animation info of the 26 listed models could not be read. Sketchfab downloads also require a logged-in account and per-model licence acceptance, and scraping or ripping models is not allowed. Because nothing could be verified as legally downloadable, **every model below is marked BLOCKED (unverified) and replaced by an original low-poly procedural stand-in** that is generated in code. The game therefore ships with zero third-party art and needs no attribution. Art is either original Blender-authored GLBs (v4) or original procedural code.

Columns marked `not verified` were not readable from the sandbox. They are not guesses presented as facts.

## Per-model table

| # | Title | UID | Author | URL | Downloadable? | License | Format | Rig/anim | Heaviness | Decision | Intended role | Replacement used |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Sci Fi City 2020 | `9fe00d65cf0c4dec92cf1c6fb7be9e02` | Giimann | https://sketchfab.com/3d-models/9fe00d65cf0c4dec92cf1c6fb7be9e02 | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | city base/reference | Procedural neon grid city (instanced towers, canvas-generated window textures) |
| 2 | Man in the metro | `15365e67e2d44e6f8da6a5574d1841df` | adriflex | https://sketchfab.com/3d-models/15365e67e2d44e6f8da6a5574d1841df | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | character candidate (needs rig/animation) | Procedural low-poly humanoid with procedural walk cycle |
| 3 | Arc Reactor Mk 1 (Iron man) | `4164df7d99c3480eba7bf7c05261e764` | Lt-47 | https://sketchfab.com/3d-models/4164df7d99c3480eba7bf7c05261e764 | not verified | not verified | not verified | not verified | not verified | BLOCKED (excluded by brief; also unverified) -> REPLACE | prop (Marvel/Iron Man IP - must not be used) | Generic glowing energy-core prop (emissive icosahedron + rings) |
| 4 | BMW M4csl | `b53782a00cc240a191d5d7d005af1423` | Mpgs.studio3DModels | https://sketchfab.com/3d-models/b53782a00cc240a191d5d7d005af1423 | not verified | not verified | not verified | not verified | not verified | BLOCKED (excluded by brief; also unverified) -> REPLACE | player car (BMW branding - must not be used) | Generic procedural sports car |
| 5 | Low Poly Cars Collection 003 - 30s Cars | `901252f4582846e0a0db702cd0ee434d` | ROH3D | https://sketchfab.com/3d-models/901252f4582846e0a0db702cd0ee434d | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | traffic/player cars | Procedural sedan, coupe, van, truck, police car bodies with steerable wheels |
| 6 | Characters_Extras_01 | `1811cbd6cdb744a2beecf9f3ce7a0ded` | Elbolillo | https://sketchfab.com/3d-models/1811cbd6cdb744a2beecf9f3ce7a0ded | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | NPC candidates (needs rig/animation) | Procedural pedestrians (random colours, walk bobbing) |
| 7 | Sexy Princess | `118a3a27c87844258769cb7785b6ba25` | jonas_hilschmann | https://sketchfab.com/3d-models/118a3a27c87844258769cb7785b6ba25 | not verified | not verified | not verified | not verified | not verified | BLOCKED (excluded by brief; also unverified) -> REPLACE | character (sexualized/static - excluded by brief) | Neutral procedural NPC |
| 8 | Sexy Nurse 002 | `405b0a0859454bf695d42cb04b182c58` | SinfulBrain | https://sketchfab.com/3d-models/405b0a0859454bf695d42cb04b182c58 | not verified | not verified | not verified | not verified | not verified | BLOCKED (excluded by brief; also unverified) -> REPLACE | character (sexualized/static - excluded by brief) | Neutral procedural NPC |
| 9 | red sexy girl | `9fa19f61b50d48a28798b79b0351d225` | Roberto Dominguez | https://sketchfab.com/3d-models/9fa19f61b50d48a28798b79b0351d225 | not verified | not verified | not verified | not verified | not verified | BLOCKED (excluded by brief; also unverified) -> REPLACE | character (sexualized/static - excluded by brief) | Neutral procedural NPC |
| 10 | Female Sculpt Practice | `bd0ca633345b4e5ca4d681ee70020b4a` | SLaD | https://sketchfab.com/3d-models/bd0ca633345b4e5ca4d681ee70020b4a | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | likely static sculpt | Neutral procedural NPC |
| 11 | Aristocratic Mansion | `f495ed0ed0d14788a1319200e884f3cf` | Michaela Blanchfield | https://sketchfab.com/3d-models/f495ed0ed0d14788a1319200e884f3cf | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | mission location (Hollis Manor) | Procedural manor: walled compound with house blocks and garden |
| 12 | Nans Mansion | `8e8d29427eb443ea8b3c6960b67d015a` | 3dmelbourne | https://sketchfab.com/3d-models/8e8d29427eb443ea8b3c6960b67d015a | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | mission location (Verrin Estate) | Procedural estate compound |
| 13 | Mindee_skeleton_watch | `b78b66b6dfc24368ac50de39a527d626` | mindee_mel | https://sketchfab.com/3d-models/b78b66b6dfc24368ac50de39a527d626 | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | collectible prop | Procedural glowing data-chip / core collectibles |
| 14 | asphalt 8 - nevada | `32e1df5cdc3844ee8966f28d1d8e383a` | amogusstrikesback2 | https://sketchfab.com/3d-models/32e1df5cdc3844ee8966f28d1d8e383a | not verified | not verified | not verified | not verified | not verified | BLOCKED (excluded by brief; also unverified) -> REPLACE | road layout inspiration only (Asphalt game asset - must not be used) | Original grid-based road network |
| 15 | Tropical Oasis - Baked | `884b079f6ab847e981fbfbe5125952dd` | Amirchyk | https://sketchfab.com/3d-models/884b079f6ab847e981fbfbe5125952dd | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | beach/park zone | Procedural park zone with palm-like trees and water plane (Oasis Gardens / Pier Nine) |
| 16 | Weekend Morning-Woman in bed | `6133c4f9013449b3be945afda90d31de` | mark.energy | https://sketchfab.com/3d-models/6133c4f9013449b3be945afda90d31de | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | not a gameplay character | Not needed |
| 17 | Japan young woman | `1c7f142755b24de99ed75d530549d19a` | YOD | https://sketchfab.com/3d-models/1c7f142755b24de99ed75d530549d19a | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | character candidate (needs rig, licence) | Procedural NPC variants |
| 18 | low-poly G34 Gen6 | `ee45c46235c148e893bf4d9a96dead1c` | D_U | https://sketchfab.com/3d-models/ee45c46235c148e893bf4d9a96dead1c | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | weapon candidate | Procedural blocky sidearm mesh with recoil animation |
| 19 | PPSH 41 DRUM MAGAZINE | `f626d4abeed44609b54eae542b8e81b2` | LM3D | https://sketchfab.com/3d-models/f626d4abeed44609b54eae542b8e81b2 | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | weapon candidate | Procedural drum-SMG mesh |
| 20 | Bora Dreadnought II | `82a89ee1dabf43b7b317e39f368b7770` | Inditrion Dradnon | https://sketchfab.com/3d-models/82a89ee1dabf43b7b317e39f368b7770 | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | late-chapter sci-fi vehicle/prop | Procedural dreadnought silhouette (Skyhook / Halberd Zone landmark) |
| 21 | Military Woman Black Outfit | `0c0ea35cd7d244d6bd9ca760ec6808cd` | Ak1ura | https://sketchfab.com/3d-models/0c0ea35cd7d244d6bd9ca760ec6808cd | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | character candidate (needs rig/animation) | Procedural black-armour trooper |
| 22 | Osorio EET-II | `c8f1fcd8563d4e94a16de3880d619fb1` | wtlion | https://sketchfab.com/3d-models/c8f1fcd8563d4e94a16de3880d619fb1 | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | military vehicle | Procedural armoured truck (Halberd convoy) |
| 23 | Meridian Space Station Concept | `ee809904f45b4f6e9b9819d6c5b49883` | Inditrion Dradnon | https://sketchfab.com/3d-models/ee809904f45b4f6e9b9819d6c5b49883 | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | skybox/late-mission prop | Procedural orbital ring in the sky + Skyhook elevator cable |
| 24 | Type 99 SPH | `d4709f94d53142ce96712f2f77fd2d61` | Jeyhun1985 | https://sketchfab.com/3d-models/d4709f94d53142ce96712f2f77fd2d61 | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | military vehicle | Procedural tracked-vehicle prop at Halberd Depot |
| 25 | Big banyan tree 3d model free | `730023dc312a45668e0734bf6c66c265` | iGauravRajput | https://sketchfab.com/3d-models/730023dc312a45668e0734bf6c66c265 | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | environment | Procedural low-poly trees (instanced) |
| 26 | Low poly big old tree 3d model free | `0fa336169ce544cd9125cb8103cc228c` | iGauravRajput | https://sketchfab.com/3d-models/0fa336169ce544cd9125cb8103cc228c | not verified | not verified | not verified | not verified | not verified | BLOCKED (unverified) -> REPLACE | environment | Procedural low-poly trees (instanced) |

## Excluded on purpose (independent of access)

- #3 Arc Reactor Mk 1: Iron Man/Marvel IP, replaced by a generic energy core.
- #4 BMW M4csl: BMW branding, replaced by a generic sports car.
- #7, #8, #9: sexualized static characters, replaced by neutral NPCs.
- #14 asphalt 8 - nevada: game asset from a commercial title, not used; roads are an original grid.
- #16 Woman in bed: not a gameplay character.

## GLB pipeline (implemented) and how to add licensed models

The build HAS a GLB loading path. **No licensed Sketchfab model is installed.** The GLBs in the build are original Blender assets (see the Blender pass section); the pipeline below is for adding licensed models later.

- `assets_inbox/` : drop licensed `.glb` files here and add one row per file to `assets_inbox/LICENSES.csv` (source URL, author, licence, credit text). See `assets_inbox/README.md`.
- `npm run ingest:glb` : optimises with glTF Transform (dedup, weld, prune, quantize), writes `public/models/` and an `assets.json` manifest. Options: `--dry`, `--dir`, `--out`, `--assets`, `--public`. Draco/KTX2 decoders are served from `public/draco` and `public/basis`.
- `src/render/modelRegistry.ts` reads the manifest at start. If a car GLB exists for a car kind, `buildCar` uses it (wheels and discs of the procedural car are skipped). With no manifest the procedural car is used.
- Integrated in v4: car GLBs (`sports`, `sedan`, `police`) and character *parts*. **v5:** all 7 car kinds are GLBs and `char_parts.glb` is a full skinned body kit (see the v5 section). A whole third-party rigged character GLB is still not supported.
- Licence rules: CC-BY needs credit in this file, CC-BY-NC forbids commercial use, "Standard" licence forbids redistribution. Never claim a Sketchfab model is used unless it is listed in this file.

## Assets that ARE in the build

- All meshes: generated in code with Three.js primitives (original).
- Window/neon textures: drawn at runtime on a canvas (original).
- Sound: synthesized at runtime with the Web Audio API (original; no audio files).
- Libraries: [three](https://github.com/mrdoob/three.js) (MIT), [vite](https://github.com/vitejs/vite) (MIT), TypeScript (Apache-2.0).


---

# Visual upgrade (v2) additions

Re-audit result: Sketchfab (`sketchfab.com`, `api.sketchfab.com`) is still **unreachable from the build sandbox** (HTTP 403 from the network proxy), so UID, licence, format, rig, triangle count and texture size of all 26 models above remain **not verified**. Rule applied: *unverified = not used*. No Sketchfab file, embed or screenshot is in this build. Specific rejects regardless of access: #3 (Iron Man/Marvel), #4 (BMW branding), #14 (Asphalt 8 game rip), #7/#8/#9/#16/#17 (sexualised or static characters), #21 (not a rigged game asset as far as known). Every gameplay role has an original or CC0 replacement (table below). If you later download a model yourself, check its licence page first (CC0/CC-BY only, credit CC-BY in this file) and optimise with `npx gltf-transform optimize in.glb out.glb --compress meshopt`.

## Assets actually used in v2

| Asset | Source | Licence | Where | Notes |
|---|---|---|---|---|
| `public/hdri/sky.exr`, `sunset.exr`, `night.exr`, `city.exr` | Poly Haven HDRIs, taken from the npm package `@pmndrs/assets` | CC0 1.0 (`public/hdri/LICENSE-CC0.txt`) | image-based lighting and reflections, cross-faded by time of day and weather | Poly Haven could not be reached directly from the sandbox, so the npm-packaged CC0 copies are used. No credit is required; credit is given anyway. |
| `public/models/props/{cone,hydrant,bin,bollard}.glb` | **Original**, generated by `tools/gen-glb.mjs` (glTF Transform) | Original work, same licence as the project | street props, instanced | Draco/Meshopt-optimised by `tools/optimize-glb.mjs`; raw versions in `tools/_glb_raw/`. Procedural fallback if loading fails. |
| `public/draco/*`, `public/basis/*` | three.js r170 decoder files | MIT (three.js) / Apache-2.0 (Draco) / Binomial Basis Universal (Apache-2.0) | GLB decoding, served from the project (no CDN) | |
| (v1-v3 text; since v4 / v5 cars, trees, palms and the humanoid body are Blender GLBs, see the last section) guns, buildings, signs, billboards, boats, pier, textures | **Original, procedural** (canvas textures + code) | Project licence | `src/entities/models.ts`, `src/world/*` | Brands on signs/billboards/plates are invented (e.g. GLASSLINE, NOVA WATCH, RUSTJAW). |

## Blocked / not used

- All 26 Sketchfab models (see table above): **BLOCKED - unverified licence/format, not used**.
- Poly Haven textures/models beyond the four HDRIs: not reachable; PBR surface textures are generated procedurally instead.
- Any GTA / Rockstar material: none used, none referenced. No GTA name, logo, map, character or mission appears in the game.
- Remotion trailer: not produced (see VISUAL_UPGRADE.md).

## Master animation round (v3): assets
- No new external asset was added. No licensed or downloaded model, texture, animation clip or sound is in this round.
- New geometry is original procedural code: two ankle bones and flat shoe soles on the 17-bone humanoid, grip-centred pistol / SMG / rifle / arc models with `muzzle` and `support` markers, door pivots for the car enter / exit animation.
- `assets_inbox/` still contains only `README.md`, `LICENSES.csv`, `.gitkeep`. Because nothing licensed was provided or verifiable, no Sketchfab (or other) GLB is claimed anywhere. If you add one later, follow the licence steps above and record it in `assets_inbox/LICENSES.csv`.
- Nothing from GTA / Rockstar (assets, map, characters, logos, missions, names) is used; all names, brands and plates are invented.



---

# Blender pass (v4): original Blender-authored assets

**Provenance and licence.** Every GLB below was authored for this project by the scripts in `assets_src/blender/` (Blender Python, `bpy` 5.3, run headless), exported with the Blender glTF exporter and optimised with glTF Transform (dedup, prune, Draco with quantised position / normal / UV / colour; Draco and not meshopt because the node transforms, e.g. door hinges, must stay untouched). They are original work, under the same licence as the project, and need no attribution. **No Sketchfab, TurboSquid, Mixamo or other third-party model, texture, rig or animation was used, downloaded, traced or imported.** `assets_inbox/` still holds only its README, `LICENSES.csv` header and `.gitkeep`; the Sketchfab list above is still BLOCKED / not used. Nothing from GTA / Rockstar (assets, map, characters, logos, missions, names) was used; brands, plates and livery text (NOVA WATCH, RUSTJAW GARAGE ...) are invented.

## GLBs in the build (v5 final, measured with `node tools/glb-stats.mjs`)

| File | Size | Triangles | Primitives | Materials | Note |
|---|---|---|---|---|---|
| `public/models/cars/car_armored.glb` | 203.1 KB | 28,069 | 32 | 13 | Body_L0 15308 / Body_L1 2433 tris |
| `public/models/cars/car_coupe.glb` | 177.4 KB | 23,949 | 30 | 13 | Body_L0 11160 / Body_L1 1757 tris |
| `public/models/cars/car_police.glb` | 186.2 KB | 24,387 | 38 | 16 | Body_L0 12004 / Body_L1 1919 tris |
| `public/models/cars/car_sedan.glb` | 180.9 KB | 25,099 | 30 | 13 | Body_L0 11552 / Body_L1 1819 tris |
| `public/models/cars/car_sports.glb` | 181.4 KB | 24,818 | 30 | 13 | Body_L0 11524 / Body_L1 1830 tris |
| `public/models/cars/car_truck.glb` | 198.2 KB | 27,069 | 34 | 14 | Body_L0 13940 / Body_L1 2201 tris |
| `public/models/cars/car_van.glb` | 174.2 KB | 24,644 | 32 | 13 | Body_L0 12344 / Body_L1 1972 tris |
| `public/models/characters/char_parts.glb` | 296.8 KB | 15,062 | 90 | 14 |  |
| `public/models/props/acunit.glb` | 9.8 KB | 540 | 4 | 4 |  |
| `public/models/props/acunit_lod1.glb` | 1.9 KB | 56 | 1 | 1 |  |
| `public/models/props/awning.glb` | 5.1 KB | 324 | 2 | 2 |  |
| `public/models/props/awning_lod1.glb` | 3.7 KB | 288 | 1 | 1 |  |
| `public/models/props/balcony.glb` | 8.2 KB | 340 | 4 | 4 |  |
| `public/models/props/balcony_lod1.glb` | 4.0 KB | 48 | 3 | 3 |  |
| `public/models/props/bench.glb` | 5.7 KB | 280 | 2 | 2 |  |
| `public/models/props/bench_lod1.glb` | 3.9 KB | 132 | 2 | 2 |  |
| `public/models/props/bin.glb` | 9.3 KB | 548 | 4 | 4 |  |
| `public/models/props/bin_lod1.glb` | 3.7 KB | 134 | 2 | 2 |  |
| `public/models/props/bollard.glb` | 5.1 KB | 222 | 3 | 3 |  |
| `public/models/props/bollard_lod1.glb` | 3.1 KB | 82 | 2 | 2 |  |
| `public/models/props/cone.glb` | 5.1 KB | 178 | 3 | 3 |  |
| `public/models/props/hvac.glb` | 9.5 KB | 478 | 4 | 4 |  |
| `public/models/props/hvac_lod1.glb` | 4.5 KB | 90 | 3 | 3 |  |
| `public/models/props/hydrant.glb` | 8.2 KB | 588 | 2 | 2 |  |
| `public/models/props/hydrant_lod1.glb` | 3.5 KB | 208 | 1 | 1 |  |
| `public/models/props/jersey.glb` | 7.9 KB | 380 | 4 | 4 |  |
| `public/models/props/jersey_lod1.glb` | 3.7 KB | 168 | 2 | 2 |  |
| `public/models/props/lamp.glb` | 10.4 KB | 632 | 4 | 4 |  |
| `public/models/props/lamp_lod1.glb` | 4.8 KB | 228 | 2 | 2 |  |
| `public/models/props/lounger.glb` | 4.6 KB | 184 | 2 | 2 |  |
| `public/models/props/lounger_lod1.glb` | 2.9 KB | 36 | 2 | 2 |  |
| `public/models/props/palm.glb` | 36.9 KB | 1,580 | 2 | 2 |  |
| `public/models/props/palm_lod1.glb` | 11.5 KB | 332 | 2 | 2 |  |
| `public/models/props/shopfront.glb` | 9.6 KB | 380 | 5 | 5 |  |
| `public/models/props/shopfront_lod1.glb` | 3.3 KB | 72 | 2 | 2 |  |
| `public/models/props/signal.glb` | 12.8 KB | 724 | 5 | 5 |  |
| `public/models/props/signal_lod1.glb` | 5.5 KB | 200 | 3 | 3 |  |
| `public/models/props/signpost.glb` | 7.8 KB | 186 | 5 | 5 |  |
| `public/models/props/signpost_lod1.glb` | 4.0 KB | 42 | 3 | 3 |  |
| `public/models/props/tank.glb` | 8.0 KB | 672 | 2 | 2 |  |
| `public/models/props/tank_lod1.glb` | 4.7 KB | 238 | 2 | 2 |  |
| `public/models/props/tree.glb` | 17.1 KB | 1,256 | 2 | 2 |  |
| `public/models/props/tree_lod1.glb` | 5.2 KB | 224 | 2 | 2 |  |
| `public/models/props/umbrella.glb` | 4.6 KB | 262 | 2 | 2 |  |
| `public/models/props/umbrella_lod1.glb` | 4.2 KB | 208 | 2 | 2 |  |
| **Total (45 files)** | **1862.0 KB** | **205,637** | | | no textures: PBR factors + baked vertex AO (`COLOR_0`), clearcoat on car paint |

What is Blender and what is not:
- **Blender GLB**: cars `sports`, `sedan`, `police` (bevelled bodies with weighted normals, UVs, separate glass / head + tail lights / interior / seats / chrome / trim / wheels with rims, tyres, discs and calipers, `Door_0/1` hinge nodes, `Steering`, `Wheel_P/N`, `Plate_F/R`, light-bar lenses, LOD0 + LOD1 body); street / facade props (lamp, signal, bench, bin, hydrant, bollard, cone, jersey barrier, signpost, shopfront with glow pane + interior silhouettes, striped awning, balcony module, wall AC unit, rooftop HVAC and tank, beach umbrella and lounger); character parts (head, eyes, brows, nose, lips, ears, 3 hair styles, hands wrapped around a grip, shoes, collar / cuffs / hem trim) in `characters/char_parts.glb`.
- **Procedural fallback / still procedural** (code in `src/entities/models.ts`, `src/world/*`): guns; building shells (instanced boxes with a facade shader: windows with reveal depth, shop strips, dirt, emissive glass); roads, sidewalks, boats, pier, market stalls, sky, billboards. (v4 listed the cars `coupe`, `van`, `truck`, `armored`, the pedestrian body, trees and palms here: those are Blender GLBs since v5.) Every Blender asset has a procedural fallback: if a GLB fails to load the game uses the old shape (`window.__game.assetReport()` shows which path each asset took).
- The raw Blender sources are in `assets_src/glb_raw/` (GLB) and `assets_src/blend/` (.blend, one per asset).

## Regenerate (needs Python with the `bpy` wheel and the glTF Transform CLI)

```
python -m venv bpyenv && bpyenv/bin/pip install bpy        # Windows: bpyenv\Scripts\pip install bpy
set BPY_PYTHON=bpyenv\Scripts\python.exe                  # Linux/macOS: export BPY_PYTHON=bpyenv/bin/python
node tools/build-blender-assets.mjs all                    # or: cars | props | chars
node tools/glb-stats.mjs                                   # size / triangles per GLB
npm run build
```

The built GLBs are committed in `public/models/`, so **players and the normal `npm install` / `npm run build` workflow never need Blender**.

---

# Realism pass (v5): what was added

**Provenance and licence.** Everything new is authored for this project by `assets_src/blender/{char,car,props,build_all,common}.py` (Blender Python, bpy 5.3, headless). No downloaded model, no Sketchfab / Poly Haven / Rockstar asset, `assets_inbox/` is still empty (README + LICENSES.csv + .gitkeep only). Same licence as the project.

| Asset | v5 content |
|---|---|
| `characters/char_parts.glb` | 15,062 tris, 90 primitives, 14 materials, 297 KB. Lofted skinned body (neck, torso, belt, short / long sleeves with cuffs and seams, arm skin, hands, 28 finger bones' meshes, long pants + shorts with leg / hip seams, coat skirt, trims, vest plate), sculpted head (brow ridge, nose, cheeks, jaw, ears), recessed eyes (sclera, iris, pupil), upper + lower lids, curved brows, lips (upper on head bone, lower on jaw bone), mouth cavity, teeth, 3 Blender hair styles (short / long / bun; cap, mohawk, hard hat, helmet and bald are small procedural shapes), shoes. Custom attributes `_BONEA/_BONEB/_BONEW` carry the weights; AO baked in `COLOR_0` |
| `cars/car_{coupe,van,truck,armored}.glb` | new in v5 (23.9k - 28.1k tris each): bevelled bodies with weighted normals, glass, mirrors, door handles, grille, wheel arches (radius = wheel + 7.5 cm), tyre tread, rims, brake discs + calipers, interior (seats, dash, steering wheel), door hinge nodes, head / tail lights, plate anchors, per-kind boxy profiles and axle layout (van, truck, armored), wheel scale (truck / armored 1.2x, van 1.1x), LOD1 body 1.8k - 2.4k tris. Paint dirt (darker colour, higher roughness, lower clearcoat per car) and the livery decals are applied by the game code; far cars hide doors and decals. **No scratch / dent decal textures** |
| `props/tree.glb`, `props/palm.glb` + `_lod1` | tree 1,256 / 224 tris, palm 1,580 / 332 tris; ragged flat-shaded foliage blobs on a trunk with branch stubs, 14 curved fronds with leaflets on the palm, coconuts |

What is **still not** Blender-authored: building shells and facade cornices, boats, market stalls, pier parts, guns, roads / water / sky. Image textures: none for the Blender assets.

Regenerate only the v5 parts: `BPY_PYTHON=/path/to/python node tools/build-blender-assets.mjs chars` (or `cars`, `props`), then `npm run build`. The GLBs are committed in `public/models/`, so players never need Blender.


## User-uploaded models (added 2026-12-09, optimized into `public/models/user/`)

| Upload | Licence (from file) | Audit | Used as | Optimization |
|---|---|---|---|---|
| `just_people.zip` "Just People" by Miguelangelo Rosario | CC-BY-4.0, credit required | 20 people, 1 skin (703 joints), 1 animation, 54k tris | Animated crowd (6 people) at Lowrail Market + Food Street | Subset, simplify, 256px textures, meshopt; 9.0k tris, 3.7MB (mostly animation) |
| `smart_phone_school_project.zip` by Ole Gunnar Isager | CC-BY-4.0, credit required | 475 tris, no textures | Phone props on cafe/market tables | Join + meshopt; 8KB |
| `bmw_m4csl_2_f7gb.zip` by Mpgs Studios | CC-BY-4.0, credit required | 988k tris, 70MB scene.bin, BMW logos | Debadged generic "Cinder GT Coupe" show car at Rustjaw Garage (parked, not drivable) | 42 logo nodes dropped, position-merge + meshopt decimate to 26.7k tris, 187KB |
| `city_mapnot_a_scan_0_pne6.glb` "City map (not a scan)" by Pasha | CC-BY-4.0 (in GLB extras), credit required | 67k tris, 100 materials, 107 textures, 25MB | City-model exhibit on a plinth at the university | Decimate to 23.6k tris, 160px textures, meshopt; 800KB |
| `CCity_Building_Set_1.usdz` | No licence file inside USDZ — attribution TBC, user-provided | Whole city set, 31k tris, 1357 meshes, cm scale | Clinic, Paramount Cinema, Laundrette, Pawn Shop, Fish Factory, Apartments, Projects, street lamps on empty lots | USD->GLB subtree extraction (`tools/dev/usd2glb.py` equivalent), merged by material, 512px textures; ~0.1-0.16MB each |
| `Neighbourhood_City_Modular_lowpoly_1_71dt.usdz` | No licence file inside USDZ — attribution TBC, user-provided | Whole neighbourhood, 415k tris (incl. an 18k-tri car, not used) | One modular house in Marlowe Rows | USD->GLB extraction + decimate 36k -> 5.3k tris, 242KB |

Required CC-BY credits (also shown in the game's main-menu footer):
- This work is based on "Just People" (https://sketchfab.com/3d-models/just-people-9310a99c9ee54a1d9f4b51a152441813) by Miguelangelo Rosario (https://sketchfab.com/miguelangelo2k) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
- This work is based on "Smart Phone (School Project)" (https://sketchfab.com/3d-models/smart-phone-school-project-5134059a9eb844c1b106e4cb7eafd88c) by Ole Gunnar Isager (https://sketchfab.com/FrenchBaguette) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
- This work is based on "BMW M4csl" (https://sketchfab.com/3d-models/bmw-m4csl-b53782a00cc240a191d5d7d005af1423) by Mpgs Studios (https://sketchfab.com/mpgs.studio) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/) — debadged and renamed in-game; no BMW branding is shown.
- "City map (not a scan)" by Pasha (https://sketchfab.com/Pasha.) licensed under CC-BY-4.0, via Sketchfab.

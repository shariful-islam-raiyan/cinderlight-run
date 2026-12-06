# VISUAL_UPGRADE.md - Cinderlight Run "premium visual" pass

Goal: make the existing game look like a modern open-world crime game (golden-hour coast, neon night city, wet roads, rain) while keeping the story, Nova Kestrel, Kade Marrow, 10 chapters / 30 missions, save format, controls and local-server workflow. Nothing from GTA 6 / Rockstar is used. **A browser Three.js game does not reach AAA realism; this targets the best look that stays playable in a browser.**

## 1. Baseline (before any change)
- `npm run build`: passed. `npm run test:smoke`: 63/63 passed (all 30 missions complete via the runner).
- Before screenshots: `screenshots/before/` (10 PNGs).
- Visual problems found: flat vertex-colour boxes for buildings, one grey road material, no reflections or environment lighting, simple fog, no weather, blocky cars/people, a single day/night colour ramp, no post-processing beyond bloom + vignette.

## 2. Target look
Golden-hour sun (sunset ~19:00, new games start at 17:24), warm sun vs. cool shadows, neon-lit night with glowing windows and lamp cones, wet asphalt with puddles and lamp reflection streaks, rain with splash rings, storms with lightning, sea and beach on the south edge.

## 3. What was implemented (verified by screenshots + smoke test)
| Area | Implemented |
|---|---|
| Renderer | ACES tone mapping, sRGB output, PMREM image-based lighting from 4 cross-faded CC0 HDRIs (day/sunset/night/rain), dynamic sun/moon with texel-snapped shadows following the player, sky-dome shader (gradient, clouds, stars, moon, sun glow), fog tied to time/weather |
| Post (one EffectComposer only) | RenderPass -> GTAO (Ultra) -> Bloom -> custom grade (colour grade per time of day/weather, chromatic aberration, vignette, hurt flash; film grain was removed in v4) -> SMAA (High/Ultra) -> OutputPass. MSAA render target on Medium. pmndrs/postprocessing is **not** used. |
| City | Facade shader (windows, frames, mullions, storefronts, awnings, dirt, emissive windows), setback crowns, rooftop AC/tanks/antennas/beacons, balconies, 10 fake-brand sign textures, rooftop billboards, paver sidewalks, lawns, lit crosswalks/stop lines/dashes, streetlamps with light cones, cycling traffic lights (**visual only - traffic AI ignores them**), GLB street props (cone, hydrant, bin, bollard) + benches/jersey barriers, trees, palms, landmark detail (tower, estates with fence/fountain, garage, loft, noodle bar, scrap yard, precinct, metro, foundry, depot with radar dish, Skyhook), beach, sea with animated normal map, foam, pier with piles/lamps, umbrellas, rocks, bobbing boats |
| Weather | clear / rain / storm / auto cycle; rain streaks, splash rings, wetness uniform (roads darken, puddles, lamp reflection streaks), lightning flashes + procedural thunder; Settings -> Weather |
| Cars | Extruded body shells, physical clearcoat paint with dirt variants, separate tinted glass, pillars, grille/chrome, interiors, steering wheel, lathe tyres with rims and brake discs, original-text plates, police livery + light bar, brake lights, headlight beams, damage decals, distance LOD for details |
| Characters | **(v3 text; v5 replaced this - see section 13)** Skinned, articulated procedural humanoid (15 bones) with outfits (tee, jacket, hoodie, vest, uniform, coat, armor), hair styles, builds, glasses, bags; distinct police uniform/cap. *Limitation: procedural, not a licensed rigged GLB.* |
| Camera | Existing follow camera; sprint FOV kick added. |
| UI | Quality Low/Medium/High/**Ultra**, Weather setting, FPS toggle (Settings), existing HUD kept |
| Safety | `window.__game` (god mode, mission advance) exposed **only** with `?debug=1` |
| Perf | Chunked instancing (320 m chunks, frustum culled), distance culling of detail layers (`propDist` per quality), shadow/pixel-ratio/rain/AO scaled per preset |

## 4. Quality presets
| | Low | Medium | High | Ultra |
|---|---|---|---|---|
| Pixel ratio | 0.75 | 1 | 1.25 | 1.5 |
| Shadows | off | 1024 | 2048 | 4096 |
| AA | none | MSAA 4x | SMAA | SMAA |
| Bloom/grain/CA | off | bloom+grain | all | all |
| GTAO | off | off | off | on |
| Environment reflections | off | on | on | on |
| Rain particles | 700 | 2200 | 4200 | 7000 |
| Prop draw distance | 120 m | 200 m | 280 m | 380 m |

## 5. Asset plan and blocked items
See `ASSETS.md`. All 26 Sketchfab models are blocked (unverified: the sandbox could not reach Sketchfab); every role is covered by original procedural art or CC0 HDRIs. Poly Haven could not be reached directly; the CC0 HDRIs came through `@pmndrs/assets`.

## 6. Performance budget and report
Budget: 60 FPS at 1080p on a mid-range GPU for Medium/High; texture sizes hero <= 2048, props <= 1024 (procedural textures are 256-512 px).
**Measured: not measured on a real GPU.** The only environment available was headless Chrome with SwiftShader (CPU rendering), which gave ~20-22 FPS at 1280x720 on all presets - this says nothing about a real graphics card. City geometry is ~566k triangles before culling (instanced, chunked). **Please check the real FPS on your PC with Settings -> Show FPS and drop to Medium/Low if needed.**

## 7. Screenshots
`screenshots/before/` and `screenshots/after/` (menu, day, sunset, night, rain, driving, shooting, police chase, chapter-1 mission, late mission 10.1; after set captured at High).

## 8. Round 2 (final round) - what was done
Implemented in code, build clean, smoke 63/63 (re-verified at delivery, see report):
- Image: lighter asphalt, soft wet puddles + lamp streaks, 4 facade styles (punched, glass curtain, brick, ribbon), storefront interiors/awnings, brighter night/sunset grade, soft rain-splash dots, SMAA + MSAA, lower grain.
- Camera/cutscenes: follow camera rewrite (aim shoulder, speed lag, roll), cinema director (shot per dialogue line, letterbox, DOF, collision-safe), menu city tour.
- HUD: road-detailed rotating minimap with route line, weapon wheel (hold Q, slow-mo), armor bar, chapter cards, cash popups, wanted-star pulse/banner, objective distance, bust meter, loading art + tips.
- City life: parked cars, stalls, bus stops, beach people, boats, distant traffic, birds, aircraft; traffic signals obeyed by traffic with pedestrian yield; pedestrians cross/flee.
- Police: roadblocks, flanking pursuit, siren closeness + light bars.
- Characters/cars: full-rig animation (locomotion, aim, recoil, flinch, head look, driving pose, death), creased-normal car bodies, fender flares, suspension, steering wheel, brake lights, damage decals/smoke/fire, LOD.
- GLB pipeline: `npm run ingest:glb` + car GLB hook (see ASSETS.md).
- Audio: full Web Audio rewrite (engine layers, skids, ambience, reverb, music modes, distance-aware gunshots).
- Trailer: `trailer/` (Remotion, 40 s, rendered from game stills, no audio, not live gameplay; see trailer/README.md).
- Tools: `npm run perf`, `tools/timer-audit.mjs`.

## 9. NOT done / unconfirmed (honest list)
- (v2/v3 text) No licensed Sketchfab GLB is installed. Since v4/v5 all 7 cars and the character parts are original Blender GLBs used in-game; still no licensed third-party model.
- Real-GPU FPS not measured. Headless SwiftShader numbers only (see `perf-report.json`): about 0.9-4.7 FPS at the probe settings, which says nothing about a real PC.
- Audio, siren lights and cutscene pacing not judged by a human ear/eye in motion.
- Mission timers raised conservatively; human feel unconfirmed.
- Not GTA 6-level realism. Original game, original assets.

## 10. Human playtest list
See `PLAYTEST_CHECKLIST.md`.

## 11. Round 3 (master animation round) - graphics-side notes
Full detail is in `ANIMATION_AUDIT.md` and `GLITCH_REPORT.md`. This round was about motion, camera and behaviour, not new art.
- Visual changes you will notice: shoes sit flat on the road (new ankle bones), guns sit in the hand with the left hand on the support grip, doors swing open and shut around the hero, cutscene lenses stay in front of walls and parked trucks.
- Hero captures at 1280x720 / High: `screenshots/master/` 00_menu ... 17_late_mission (menu, day, sunset, night, rain, walk, run, aim, shoot, enter car, drive, exit car, NPC crossing, police chase + wide, cutscene, HUD / minimap, chapter-1 mission, late mission). Contact sheets of every animation: `screenshots/master/sheets/`.
- Measured scene cost (headless, final build, from `node tools/perf.mjs`; traffic / ped counts vary a little per probe): Low 237 draw calls / 272k tris; **Medium 460 / 468k (target preset)**; High 467 / 505k; Ultra 1143 / 1.10M. Texture memory about 31 MB in all presets; city geometry about 635k tris before culling. Bundle 1,084 kB JS (339 kB gzip).
- Headless SwiftShader FPS: 4.7 (Low), 1.2 (Medium), 1.1 (High), 0.85 (Ultra). This is software rendering of a full frame and is **not** a GPU FPS and says nothing about a real PC.
- Still not done: licensed models (none available), real-GPU tuning, audio changes (separate round), GTA-6-level realism (not claimed).

## 12. Round 4 (Blender pass) - what changed visually, measured

Original only; no GTA / Rockstar asset, map, character, logo, mission or name. Story, Nova Kestrel, Kade Marrow, 10 chapters / 30 missions, save format, controls and the local-server workflow are unchanged. Audio untouched. Asset provenance and licence: `ASSETS.md` (last section). Before / after images: `screenshots/blender-pass/50_before_after_*.jpg` (before = the master-animation build, captured with the same script).

### What is new
| Area | Change | Blender GLB or procedural |
|---|---|---|
| Cars | `sports`, `sedan`, `police`: bevelled bodies with weighted normals, clearcoat paint, separate glass / interior / seats / head + tail lights / chrome / trim / wheel wells, wheels with rims, tyres, brake discs + calipers, door hinge nodes, steering wheel, plate anchors, police light-bar lenses, NOVA WATCH livery, LOD0 (about 11.5 - 12k body triangles) + LOD1 (about 1.8 - 1.9k) | Blender GLB (v4: three kinds; **v5 added `coupe`, `van`, `truck`, `armored` as Blender GLBs too**) |
| Characters | head with eyes / iris / brows / lips / nose / ears, (v4 text) 3 hair styles, hands wrapped round a grip (pistol grip / steering wheel rim), shoes, collar / cuffs / hem trim, baked AO; outfit variants differ by colour and trim only | Blender GLB parts on the procedural skinned body |
| Buildings | shopfront modules (glass + interior silhouettes, glow modulated at night, frames, door, step), striped awnings, balconies, wall AC units, rooftop HVAC + tanks; facade shader now has window reveal depth and wear | modules Blender GLB, building shells procedural |
| Street | lamps with arm + housing, traffic signals (red on top, correct phase), benches, bins, hydrants, bollards, cones, jersey barriers, sign posts | Blender GLB, instanced |
| Roads / sidewalks | asphalt with wear and cracks, lane-paint wear map, kerb strips, paver variation with joints, wet-road reflections kept | procedural textures |
| Beach | umbrellas (striped) and loungers | Blender GLB |
| Light / post | golden hour, neon night, rain unchanged in structure; **one** post chain, bloom 0.32, chromatic aberration 0.0003, **film grain removed in every preset** (no grain / pixel edges); MSAA / SMAA unchanged | procedural |

### Cost (measured, headless, `node tools/perf.mjs`, triangle and draw-call counts are real three.js counts)
| Preset | v3 (master round) | v4 (final) |
|---|---|---|
| Low | 237 calls / 272k tris | 417 calls / 949k tris |
| **Medium (target)** | 460 calls / 468k tris | 587 calls / 1.35M tris (v5: worst measured **476 calls / 387k tris**, typical about 380 / 300k, section 13) |
| High | 467 / 505k | 717 / 1.76M |
| Ultra | 1143 / 1.10M | 1581 / 4.06M |
Texture memory about 35 MB (was 31 MB). `public/models` 770 KB, bundle about 1.08 MB JS. The first Blender-pass build measured 3.2M tris at Medium (rail / bar bevels, small props casting shadows); I found it with `node tools/tri-breakdown.mjs medium`, switched thin parts to plain boxes, one-segment chamfers, and turned shadow casting off for small facade / roof / street props, which cut the main pass from about 1.6M to about 1.0M triangles and the shadow pass from 1.56M to 0.24M. **Medium is still about 2.9x the triangle count of v3.** Whether that is smooth on your GPU is not measured here: SwiftShader FPS (0.9 at Medium, 3.2 at Low in the probe) is CPU emulation, **not** a GPU number.

### Not done / limits (honest)
- Not GTA 6-level realism. This is stylised low-poly with better silhouettes, materials and lighting. Faces are cartoon-like; no skin shader, no hair cards, no cloth sim, no facial animation.
- (v4 limit, **fixed in v5**) Fingers were one rigid hand mesh. v5 has 28 finger bones with curl / spread / grip poses.
- Building shells are still instanced boxes with a facade shader (no modelled cornices / ledges per building); only shopfront, awning, balcony, AC and rooftop modules are real geometry. (v4 text; in v5 the cars and pedestrian bodies are Blender GLBs, the guns and building shells are still procedural.)
- No Blender-baked textures: materials use PBR factors + vertex AO (keeps the download at 0.8 MB).
- Real-GPU FPS and frame pacing, and how the grade looks on your monitor, are unconfirmed (`PLAYTEST_CHECKLIST.md`).

---

## 13. Realism pass (v5)

Goal: get closer to a modern realistic open-world crime-game look **without** copying GTA 6 / Rockstar anything and **without** breaking the Medium budget. Original Blender scripts only (`assets_src/blender/*.py`, bpy 5.3, headless); no downloaded model, nothing in `assets_inbox/`.

### What changed
| Area | v4 | v5 |
|---|---|---|
| Characters | head parts on a procedural body, rigid hand, 17 bones, 6,356 tris | Blender lofted body + sculpted head (brow ridge, nose, cheekbones, jaw, ears), recessed eyes (sclera / iris / pupil), upper + lower lips, curved brows, teeth, 8 hair styles; **48 bones** (17 body + eyelids, brows, jaw + **28 finger bones**); fabric micro-normal; seams / trims; 15,062 tris |
| Face animation | none | random blink (double blink 18 %), squint on hit, closed when dead, jaw + brow motion while a dialogue line is spoken, brows knit when aggro / hurt |
| Hands | rigid mesh wrapped on grip | per-finger curl + spread: relaxed, loose fist (running), pistol grip (right) + support hand (left), steering-wheel grip; hand contact targets unchanged (max hand gap 0.037 m) |
| NPC variety | colour changes | outfit families: casual tee / jacket / hoodie / coat, runner, office, worker (hi-vis + hard hat), beach (tank / tee + shorts), police uniform, SWAT / trooper armour, gangster, smuggler, dockhand, collector, guard; enemy variants are visual only |
| Cars | 3 Blender, 4 procedural | **7 Blender** (`sports sedan police coupe van truck armored`), 24-28k tris each, body LOD1 1.8-2.4k tris, per-kind wheel scale, boxy profiles for van / truck / armored, doors on hinge nodes, far cars drop doors + decals |
| Trees / palms | procedural cones and blobs | Blender `tree` (1,256 / LOD1 224 tris) and `palm` (1,580 / LOD1 332 tris, 14 fronds), ragged flat-shaded foliage, per-instance tint |
| LOD | car LOD0 / LOD1, instanced props all-or-nothing | per-instance LOD0 / LOD1 / culled for **every** instanced prop (`LodProp`, `PROP_LOD`), shadows only on LOD0, coarse chunks for road decals, 4 character LOD levels |

### Performance budget (real three.js counts; FPS in this environment is SwiftShader CPU rendering and is **not** a GPU number)
Two probes: `node tools/perf.mjs` (one night view, post on, random traffic: it moved from 374 to 446 Medium draw calls between two runs) and the new `node tools/perf-views.mjs <preset> <repeats>` (6 camera places: downtown night, wide junction by day, glass district dusk, Pier Nine, beach sunset, rain night; Medium measured 2 x, the others 1 x). The table reports the **worst** view of the multi-view probe.
| Preset | Draw calls | Visible triangles | Texture memory (estimate) | Budget check |
|---|---|---|---|---|
| Low | worst 210 (range 60 - 210) | worst 202,285 | 35.2 MB | - |
| **Medium (target)** | **worst 476** (range 182 - 476, median 378) | **worst 386,552** (range 206k - 387k) | **35.2 MB** | **<= 500 calls, <= 800k tris, <= 64 MB: PASS, but the call margin is only about 5 %** |
| High | worst 587 | worst 508,952 | 35.2 MB | above 500 calls; not the target preset |
| Ultra | worst 1466 | worst 1,046,836 | 35.2 MB | above both limits; not the target preset |

v4 Medium was 587 calls / 1.35M tris (one view), so even the v5 worst case is **19 % fewer calls and 71 % fewer triangles** (typical view: about 35 % / 78 % fewer) while the characters and cars carry more detail. The saving comes from LOD bands (props leave LOD0 early), shadow casting only on LOD0, merged tree / palm materials, merged LOD1 wheels, coarse decal chunks, and hiding doors / decals on distant cars. Textures: no image textures are shipped for the Blender assets (PBR factors + baked vertex AO); the 35.2 MB are the procedural canvas textures + environment map. `public/models` is about 1.86 MB for 45 GLBs (205,565 triangles in the files).
Draw calls depend mostly on how many LOD0 cars are in view (a car is 30 - 38 primitives; doors, decals and small detail drop out beyond 52 m) and on rain. A 4-star chase with many cruisers in a rainy night street could exceed the 500-call ceiling at Medium; I measured 12 views, not every possible scene. `node tools/tri-breakdown.mjs medium` shows the triangle cost per element.

### Regression gates on the final build
| Gate | Result |
|---|---|
| Build + smoke (all 30 missions, save / load, retry, pause) | 63/63 PASS, 0 console / page errors |
| Foot contact (10 gaits) | PASS (stance error <= 0.32 cm, float 0, drift <= 0.09 cm) |
| Camera route (25 routes incl. outer corner, slow sweeps) | PASS, max step 0.15 m (limit 0.20 m), 0 in building / under road / in vehicle / line of sight blocked |
| Prop collision (bullets, camera, NPC, vehicles) | PASS |
| Enter / exit car, 20 trials (6 kinds, driver side / both sides / blocked) | 20/20, max body pop 0.109 m, max hand gap 0.037 m |
| Traffic red-light soak | 0 violations / 120 checks, 0 overlaps, 0 stuck |
| Cutscene subject visible | 280 shots checked, 0 failing |
| Police chase, strict legacy gate, seeds 0-5 | **FAIL on one criterion** (nearest-cruiser median spread 69 %); 0 surges, 0 stuck, mean-speed spread 16 % |
| Police chase, robust gate (see `GLITCH_REPORT.md`), seeds 0-5 and 12 fresh seeds | PASS (12-seed run: 0 surges, 0 stuck, spread 18.3 %; previous build on the same 12 seeds: FAIL, spread 42 %) |

### Not done / limits (honest)
- Building shells are still instanced boxes with the v4 facade shader; **no Blender cornice / ledge modules were made in v5**.
- Boats, market stalls and pier parts are the v4 procedural / instanced versions (not rebuilt in Blender in v5).
- No new sky, water, lighting or post-processing work beyond v4 (one post chain with GTAO, subtle bloom, SMAA, cutscene DOF, no heavy grain / CA stays).
- No image-based PBR textures (no roughness / normal maps) for cars and buildings; surfaces are PBR factors + vertex AO. Clothing has a procedural micro-normal.
- Characters are low-poly stylised (about 15k tris for the whole kit); faces will not read as photoreal. This is **not GTA 6-level realism**.
- No real-GPU frame rate. Medium is the target preset, but whether it holds 60 FPS on your GPU needs your playtest.


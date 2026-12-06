# CINDERLIGHT RUN

Ekta original story-mode open-world crime game, PC browser-e cholbe. Vite + Three.js + TypeScript. Sound/music code diye generate kora hoy (kono audio file nei). Art: **original Blender-authored GLB** (7 ta gari, 19 ta street prop / facade / gaach module, character parts with face + finger bones) ar baki (building shell, gun, road / water, sky) procedural. Kono downloaded / Sketchfab / Rockstar model nei.

Setting: neon-soaked sci-fi shohor "Lowrail". 10 chapter, 30 mission, 8 mission-template (reach, race, collect, eliminate, defend, escort, chase, evade).

> Eta GTA ba kono Rockstar game na. Nam, map, character, asset sob original.

---

## Windows-e kibhabe chalabe (copy-paste)

### Step 0: Ekbar-i install korte hobe
1. **Node.js 18 ba tar upore (LTS)**: https://nodejs.org theke install koro.
2. **Git** (jodi GitHub theke clone korte chao): https://git-scm.com

Check korte PowerShell ba Command Prompt kholo:

```
node -v
npm -v
```

### Option A: ZIP theke (shobcheye shohoj)
ZIP unzip koro, tarpor folder-er address bar-e `cmd` likhe Enter dao, ba PowerShell-e `cd` kore dhuko:

```
cd C:\Users\YOUR_NAME\Downloads\cinderlight-run
npm install
npm run serve
```

Browser-e kholo: **http://127.0.0.1:4173**

### Option B: GitHub theke
> **Note:** nicher URL ta placeholder. Tumi repo GitHub-e upload korar por `YOUR_USERNAME` bodle nao.

```
git clone https://github.com/YOUR_USERNAME/cinderlight-run.git
cd cinderlight-run
npm install
npm run serve
```

Browser-e kholo: **http://127.0.0.1:4173**

### Porer bar theke
Build already hoye gele sudhu:

```
npm start
```

### Update ashle game data delete na kore update
Game save browser-er localStorage-e thake (`cinderlight-run-save-v1`), tai code update korle save delete hoy na jodi tumi same browser-e same address use koro: **http://127.0.0.1:4173**.

GitHub theke update nite game folder-e:

```
git pull
npm install
npm run serve
```

Tarpor browser-e abar **http://127.0.0.1:4173** kholo. Browser-er site data / localStorage clear koro na, karon save oikhanei thake. ZIP diye update korle purono folder delete na kore notun ZIP alada folder-e unzip kore chalao; save browser-e thakbe jodi address same thake.

### Development mode (code edit korle live reload)
```
npm run dev
```
Kholo: http://127.0.0.1:5173

### Problem hole
- `npm` is not recognized: Node.js install-er por terminal bondho kore abar kholo.
- Port 4173 busy: onno server bondho koro, ba `package.json`-e port bodlao.
- Kalo screen / slow: browser-e hardware acceleration ON koro. Game-er Settings theke Quality **Low** koro ar Post-processing **Off** koro.
- Chrome ba Edge use koro (best tested).

---

## Controls

| Key | Kaj |
|---|---|
| W A S D | Hatha / gari chalano (W gas, S brake/reverse, A D steer) |
| Mouse | Camera ghurano (click kore game-e dhuko) |
| Shift | Dour |
| Space | Jump (gari-te handbrake) |
| E | Gari-te uthbe/namo |
| Left Click | Gun chalano |
| 1 / 2 / 3 | Weapon bodlano (story-te unlock hoy) |
| Esc | Pause menu |

Menu: Main menu, Chapter select, Mission select (age-r mission shesh na korle porer ta locked). Mission marker-e (holud/pink ring) hete dhukle mission shuru.

## Features

- Third-person controller, drivable car (arcade physics), traffic, pedestrian, gunman AI
- Police chase: heat 0-5 star, cop gari, dismount cop, bust meter
- HUD: minimap, health, money, wanted star, objective, timer
- 30 data-driven mission (`src/data/story.json`), dialogue panel, retry on fail
- Day/night cycle, neon window shader, fog, bloom + vignette (toggle-able)
- Settings: quality (low/medium/high), mouse sensitivity, master/music/sfx volume
- Auto save (localStorage), Continue button
- Instanced + chunked building, culling, LOD-style quality presets
- Procedural audio (WebAudio) + procedural animation
- Original Blender GLB assets (sports car, sedan, police car, shopfront / awning / balcony / AC / lamp / signal / bench ... modules, character head / hair / hands / shoes parts), instanced, with procedural fallback if a GLB fails to load

## Project structure

```
src/data/story.json    story ar mission data (single source)
src/game/              game loop, missions, AI, police, UI, audio
src/world/             city, sky
src/entities/          car, human, weapon models (Blender GLB where available, procedural fallback)
assets_src/blender/    Blender (bpy) scripts that author the GLBs  (cars.py, props.py, char.py, build_all.py)
assets_src/glb_raw/    raw GLB + .blend sources (before optimisation)
public/models/         optimised runtime GLBs (cars/, props/, characters/, manifest.json)
tools/                 STORY.md/ASSETS.md generator, smoke test, evidence + screenshot + GLB tools
STORY.md               full story, 30 mission detail
ASSETS.md              26 Sketchfab model audit
```

Story edit korle: `src/data/story.json` bodlao, tarpor `npm run gen:story` diye STORY.md regenerate koro.

## Test

```
npm run test:smoke
```
Eta system Chrome (headless) diye 63 ta check chalay (30 ta mission shoho). Age `npm run build` koro. Chrome auto-detect hoy (Linux ar Windows default path). Na pele PowerShell-e: `$env:CHROME_PATH="C:\Program Files\Google\Chrome\Application\chrome.exe"` dao. Linux-e test kora hoyeche, Windows-e ami chalate parini.

---

## Credits ar License

| Ki | License |
|---|---|
| Cinderlight Run code, story, procedural art | Tomar nijer (project owner) |
| three.js | MIT |
| Vite | MIT |
| TypeScript | Apache-2.0 |
| puppeteer-core (sudhu test) | Apache-2.0 |
| Font | System font, kono font file bundle kora nei |

**Sketchfab:** 26 ta model-er list-er kono model-i use kora hoyni. Build environment theke sketchfab.com-e jaoa jayni (proxy 403), tai licence/downloadable verify kora jay nai, ar scrape/rip kora hoyni. Sob jaygay original procedural low-poly replacement. Details: `ASSETS.md`. Marvel, BMW, Asphalt ar sexualized model puro baad.

## Known limitations (shotti kotha)

- **Licensed / downloaded model nei.** Sketchfab model ekta-o use hoyni (licence verify kora jayni). Ja GLB ache shob amar nijer Blender script theke banano (original). (v5: coupe / van / truck / armored ekhon Blender GLB; character-e finger bones + blink / talk / hit face rig ache.) Pedestrian body (torso, sleeves, pants, hands, fingers, head) ekhon Blender-authored skinned parts (procedural body shudhu fallback); tobu stylised low-poly, tai GTA-level realism noy.
- Headless Chrome (software rendering) e test hoyeche. **Real GPU-te FPS ar mouse pointer-lock feel ami verify korte parini.** Tomar PC-te prothom bar cholale gari/camera feel tune korte lagte pare.
- Smoke test-e mission gulo debug bot diye complete hoyeche (teleport/debug hook use kore). Evade, chase, escort mission real manush-er moto khele full pass hobe ki na, ta guarantee na.
- Art stylised low-poly: buildings ekhono shader-based boxes (GLB module sudhu shopfront / awning / balcony / AC / rooftop prop), character stylised-realistic low-poly (v5: sculpted face + 28 finger bones per rig, but not photoreal). Animation hand-written IK, not motion capture.
- Gari physics arcade, realistic na. Gari-te kichu collision edge case thakte pare.
- Mobile/touch support nei, sudhu PC keyboard + mouse.
- Audio synthesized, tai simple.
- Bundle size ~1.04 MB (`npm run perf` e dekho). FPS: shudhu headless SwiftShader (CPU) e naap hoyeche, real GPU FPS **unconfirmed**.


---

## Visual upgrade (v2): quality, weather, debug

- **Quality** (Settings): Low / Medium (default) / High / Ultra. Ultra adds GTAO ambient occlusion, 4K shadows and heavy rain. If it stutters, go down one step. **Show FPS** is in Settings.
- **Weather** (Settings): Auto cycle, Clear, Rain, Storm.
- Time of day: new games start in the golden hour (about 17:24); a full day lasts 18 real minutes.
- **Debug hook**: `window.__game` (god mode, test helpers) exists only when you open the game with `?debug=1` in the URL, e.g. `http://localhost:4173/?debug=1`. The smoke test and screenshot tools use it.
- `npm run test:smoke` - 63 checks including all 30 missions. `node tools/evidence.mjs all <outdir>` - animation / camera / traffic evidence (Chrome needed). `node tools/shots.mjs screenshots/after high` - capture screenshots (needs Chrome).
- Credits: HDRIs are CC0 (Poly Haven via @pmndrs/assets); everything else is original. Full list in `ASSETS.md`. Details of the upgrade, limits and the not-done list: `VISUAL_UPGRADE.md`.
- Known limitations: not AAA realism; characters are original Blender-authored low-poly parts on a hand-written rig (not a licensed, motion-captured character); real-GPU FPS, audio feel, mouse/camera feel ar mission timer feel human playtest chhara unconfirmed. Details: `PLAYTEST_CHECKLIST.md`.


---

## Master animation round (v3): animation, camera, NPC / traffic / police behaviour

What changed (all original, no GTA / Rockstar material; audio untouched):

- **Characters**: foot-planted walk / run / strafe / back-pedal (leg IK, flat soles, no sinking into the road), two-handed weapon aim with damped aim / low-ready / holstered blend, tracer from the muzzle.
- **Cars**: walk to the door, door opens, sit, door closes; exit through a validated safe spot; hands on the rotating wheel. 20 / 20 automated enter-exit trials from different sides and car kinds passed.
- **Camera**: smooth on-foot / aim / driving blend, wall-safe shoulder, no clipping into trucks or walls in the 10-route test, no flip when reversing. Cutscene shots keep the hero in frame.
- **City life**: traffic obeys signals (0 red-light violations in the final soak), pedestrians wait and cross, police stay unstuck in chases, solid street props.
- **Evidence**: `ANIMATION_AUDIT.md` (what / why / numbers), `GLITCH_REPORT.md` (33 glitches found and fixed, plus the exact list of what is still blocked or open), contact sheets and hero screenshots in `screenshots/master/` (`sheets/` and the numbered hero PNGs).
- Zip size note (v3 delivery): `cinderlight-run-master-animation.zip` leaves out `trailer/out/` (rendered trailer video) and `screenshots/final/`; both are in the earlier delivery zips. Sequence frames in `screenshots/master/seq/` are JPEG inside the zip.
- Re-run the evidence yourself (needs Chrome installed): `npm run build`, then `node tools/evidence.mjs all screenshots/master`, and `node tools/shots-master.mjs screenshots/master high` for the hero shots.

Honest status: build + 63 smoke checks (all 30 missions) pass and there are no console errors. FPS was only measured in headless software rendering (about 1.2 FPS at the Medium probe; that is CPU emulation, **not** a GPU number), so real-PC performance, mouse feel and car-handling feel are still for you to judge with `PLAYTEST_CHECKLIST.md`. Measured scene cost at Medium: 460 draw calls, about 468k triangles, 31 MB of textures; bundle 1.06 MB JS (339 KB gzip). (At the time of v3 everything was procedural; v4 below adds original Blender GLBs. Still no licensed / Sketchfab model.)


---

## Blender pass (v4): Blender-authored original assets + visual upgrade

Original only; nothing from GTA / Rockstar (assets, map, characters, logos, missions, names). Story, Kade Marrow, Nova Kestrel, 10 chapters / 30 missions, save format, controls and the local-server workflow are unchanged; audio untouched.

- **Open problems from the master round, fixed**: outer-building-corner aim-camera pop (slow sweeps now <= 0.20 m per step, was 0.99 m; 0 building clips), small prop collision respected by player / NPC / cars / bullets / camera, foot float / slide < 1 cm, police speed variance + roadblocks + sirens kept and cruisers no longer crawl behind a shoved civilian (crawl recovery). Numbers: `GLITCH_REPORT.md`.
- **Blender GLBs** (bpy 5.3, bevels, weighted normals, UVs, baked vertex AO, LOD0/LOD1 on cars, glTF Transform dedup + prune + draco): `car_sports`, `car_sedan`, `car_police` (about 24-25k triangles each with doors, wheels, interior; body LOD1 about 1.8k), 17 prop / facade modules (210 - 1,236 triangles each), `char_parts` (head, face details, 3 hair styles, hands, shoes, collar / cuffs / hem; 6.5k triangles). `public/models` total about 0.8 MB. Details + licence: `ASSETS.md`.
- **Visual**: wet / worn asphalt with lane-paint wear, cracks and kerb strips, paver sidewalks with colour variation, window-reveal facade shader, shopfront glow at night, awnings, balconies, wall AC units, rooftop tanks / HVAC, beach umbrellas and loungers, traffic signals with correct light order, ONE post chain (bloom 0.32, tiny chromatic aberration, no film grain). Details: `VISUAL_UPGRADE.md`.
- **Characters / cars**: hand wraps the pistol grip and the steering wheel (v5: with individually curling fingers), doors swing on the Blender hinge nodes, wheels steer, brake / head lights. Details and what is still not articulated: `ANIMATION_AUDIT.md`.
- **Screenshots**: `screenshots/blender-pass/` (JPEG <= 1280 px, `sheet_gameplay.jpg`, `sheet_assets.jpg`, `50_before_after_*.jpg`, `metrics/` raw gate JSON).
- **Regenerate the assets** (needs Blender's Python with `bpy` and the glTF Transform CLI): `BPY_PYTHON=/path/to/python node tools/build-blender-assets.mjs all` (or `cars`, `props`, `chars`), then `npm run build`. `node tools/glb-stats.mjs` prints triangle / size per GLB.
- **Re-run the gates** (Chrome needed, `npm run build` first): `npm run test:smoke`, `node tools/foot-contact.mjs`, `node tools/camera-route.mjs`, `node tools/prop-test.mjs`, `RUNS=6 SECS=70 STARS=4 npm run test:chase`, `node tools/evidence.mjs all <outdir>`, screenshots `node tools/shots-master.mjs <dir> high`, `shots-cars.mjs`, `shots-world.mjs`, `shots-chars.mjs`.

- **Zips of this round**: `cinderlight-run-blender-pass-source.zip` (source, tools, docs, `assets_src` Blender scripts + .blend, runtime GLBs, `screenshots/blender-pass/` JPEGs; no `node_modules`, no `dist`) and `cinderlight-run-blender-pass-full.zip` (same plus the built `dist/`, the earlier screenshot sets (before / after / final / master) converted to JPEG <= 1280 px, `trailer/` source + stills; still without `node_modules`, `trailer/node_modules` and the rendered trailer video). To run: unzip, `npm install`, `npm run build`, `npm run preview`.
- **Cost (v4, superseded by v5)**: Medium frame was about 587 draw calls / 1.35M triangles (v3: 460 / 468k). v5 brought it to about 380 calls / 300k triangles typical, 476 / 387k worst measured (section below; `node tools/tri-breakdown.mjs medium` shows what each prop costs).

Honest status: headless SwiftShader (CPU) was the only renderer available, so **no GPU FPS number exists**; Medium stays the target preset. The look is a clear step up from v3 but it is stylised low-poly, **not GTA 6-level realism**. Mouse / camera / car feel still needs your playtest (`PLAYTEST_CHECKLIST.md`).

---

## Realism pass (v5): faces + fingers, 7 Blender cars, trees / palms, LOD and a hard performance budget

Original only; nothing from GTA 6 / Rockstar (assets, map, characters, logos, missions, names). Story, Nova Kestrel, Kade Marrow, 10 chapters / 30 missions, save format, controls and the local-server workflow are unchanged. Audio is untouched (hooks stable). Full numbers and the honest list of what is *not* done: `VISUAL_UPGRADE.md` section 13, `ASSETS.md` (v5), `ANIMATION_AUDIT.md` (v5), `GLITCH_REPORT.md`.

- **Characters** (`char_parts.glb`, 15,062 tris, was 6,356; the whole body - neck, torso, belt, sleeves, pants, hands, fingers, head - is now Blender-authored skinned parts, the procedural body stays only as fallback): sculpted head (brow ridge, nose, cheekbones, jaw), recessed eyes with sclera / iris / pupil, upper + lower lips, ears, curved brows, teeth, 8 hair styles (short, long, bun, cap, bald, mohawk, hard hat, helmet); fabric micro-normal on clothes; **48-bone rig** = 17 body bones + eyelids, brows, jaw + **28 finger bones** (index / middle / ring / pinky x 3, thumb x 2 per hand). Fingers relax, loosely fist when running, wrap the pistol grip, hold the support hand and close round the steering-wheel rim. Random **blink** (2.5-6 s, sometimes a double blink), **squint when hit**, eyes closed when dead, **jaw talk + brow lift in dialogue**. Outfit families: city casual (tee / jacket / hoodie / coat, runner shorts, office coat), beach (tank / tee + shorts), worker (hi-vis + hard hat), police uniform, SWAT / trooper armour, gangster, smuggler, dockhand, collector, guard (visual-only variety; hp / weapons / behaviour stay keyed to the original enemy type).
- **Cars**: all 7 kinds are Blender GLBs now: `sports`, `sedan`, `police`, `coupe`, `van`, `truck`, `armored` (24-28k tris each incl. interior, bevels, glass, mirrors, handles, wheel arches, tyre tread, brake discs, door pivots, lights, plates; body LOD1 1.8-2.4k). Wheel size per kind (truck / armored 1.2x, van 1.1x). Far cars drop doors and decals.
- **Vegetation**: Blender `tree` (1,256 tris, LOD1 224) and `palm` (1,580 tris, LOD1 332, 14 fronds) replace the procedural ones; per-instance tint.
- **LOD / budget**: every instanced prop has per-instance LOD0 / LOD1 / culled distance bands (`PROP_LOD` in `src/world/city.ts`, scaled by the preset's prop distance, shadows only on LOD0); road decals use coarse chunks; characters have 4 LOD levels (`HumanModel.setLod`).
- **Performance budget (real three.js counts from a software-rendered probe, worst of 6 camera views, see `VISUAL_UPGRADE.md` section 13)**: Medium **worst 476 draw calls / 387k triangles / 35.2 MB textures** (limits 500 / 800k / 64 MB, typical view about 380 calls / 300k; the call margin is thin, traffic is random); Low worst 210 / 202k, High 587 / 509k, Ultra 1466 / 1.05M (High and Ultra are not the target preset and are above the Medium budget). v4 Medium was 587 / 1.35M. **No real-GPU FPS exists** (headless SwiftShader only).
- **Gates (run on the v5 build, then smoke 63/63, foot, prop, camera-route and the evidence run (20/20 enter-exit, red-light, cinema 280/0) were run again on a clean unzip of the delivered zip after the last two edits, wheel-spin radius and the 52 m car LOD)**: smoke **63/63** (all 30 missions), foot contact PASS (all 10 cases, < 1 cm), camera route PASS (25 routes), prop PASS, enter / exit **20/20** (max pop 0.109 m, hand gap 0.037 m), red-light soak 0 violations / 120 checks, cutscene subject check 280 shots / 0 failing, 0 console errors. **Police chase**: no surge, no stuck, no crawl, steady mean speed; the strict legacy 6-seed gate still **fails on one criterion** (nearest-cruiser median spread 69 %) - see `GLITCH_REPORT.md` for why the previous build also fails it on other seeds, and the new robust gate (PASS).
- **Not done in v5 (open)**: Blender building geometry modules (cornices / ledges), boats, market stalls and pier parts (still the v4 procedural / instanced versions), new sky / water / lighting / post work (v4 chain kept: one chain, GTAO, subtle bloom, SMAA), PBR texture maps (surfaces are PBR factors + baked vertex AO; only clothing has a micro-normal), foot / hand IK for objects other than gun and steering wheel.
- **Evidence**: `screenshots/realism-pass/` (JPEG <= 1280 px; hero shots, `before_after_*.jpg`, contact sheets, `metrics/` raw gate logs + JSON).
- **Zip**: `cinderlight-run-realism-pass-source.zip` (source, tools, docs, `assets_src` Blender scripts + .blend + raw GLBs, runtime GLBs, `screenshots/realism-pass/` and the v4 `screenshots/blender-pass/` "before" JPEGs; no `node_modules`, no `dist`, no `trailer/node_modules` or rendered trailer). **No `-full.zip` was made** (the older screenshot folders alone are about 200 MB and are already in the earlier delivery zips).
- **Re-run**: `npm install`, `npm run build`, `npm run test:smoke`, `node tools/foot-contact.mjs`, `node tools/camera-route.mjs`, `node tools/prop-test.mjs`, `node tools/evidence.mjs all <outdir>`, `node tools/perf.mjs` (one view) and `node tools/perf-views.mjs medium 2` (6 views, worst case), `RUNS=12 SEEDOFF=12 SECS=70 STARS=4 node tools/chase-repeat.mjs` (prints both the legacy and the robust chase gate; `SEEDOFF` shifts the seeds, `SURGEDBG=1` logs the neighbours of a surging cruiser). Stills: `node tools/shots-master.mjs <dir> high`, `shots-chars.mjs`, `shots-cars.mjs`, `shots-world.mjs`, `shots-beach.mjs`, then `python3 tools/compose-evidence.py <stills dir> <before-beach dir> screenshots/realism-pass`.

Honest status: this is a clear step up in faces, hands, vehicles and foliage at a lower cost than v4, but it is a stylised low-poly game and **not GTA 6-level realism**. Real-GPU FPS, mouse / camera / car feel, audio feel and long-session stability still need a human playtest (`PLAYTEST_CHECKLIST.md`).

---

## GitHub-e upload (ami push korini)

Repo URL placeholder: `https://github.com/<YOUR-USERNAME>/<YOUR-REPO>.git` (nijer ta boshao).

1. github.com e login kore **New repository** > naam dao (e.g. `cinderlight-run`) > Create (README/gitignore tick dio na).
2. Project folder-e PowerShell kholo ar chalao:
```
git init
git add .
git commit -m "Cinderlight Run visual upgrade"
git branch -M main
git remote add origin https://github.com/<YOUR-USERNAME>/<YOUR-REPO>.git
git push -u origin main
```
3. Push-er shomoy GitHub username + Personal Access Token (password-er jaygay) chaibe. Token: GitHub > Settings > Developer settings > Tokens.
4. `.gitignore` already node_modules, dist, zip ignore kore. Licensed GLB commit korar age licence/credit `ASSETS.md`-e likho.

## Trailer (optional)

`trailer/` hocche alada Remotion project (game build-er shathe jora nei). Details `trailer/README.md`.

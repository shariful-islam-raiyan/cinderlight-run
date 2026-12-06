# PLAYTEST_CHECKLIST.md - Cinderlight Run (human playtest, Windows)

Everything below is UNCONFIRMED until a person plays it on a real GPU. Automated checks (63 smoke checks, all 30 missions via the debug runner, plus the animation / camera evidence harness) prove the game runs, missions can complete and the measured animation / camera / traffic metrics are in range. They do not prove it feels good.

## Run (PowerShell, in the project folder)
```
npm install
npm run build
npm run preview -- --host 127.0.0.1 --port 4173
```
Open http://127.0.0.1:4173 in Chrome. Debug mode (optional): http://127.0.0.1:4173/?debug=1
Dev mode: `npm run dev`. Tests: `npm run test:smoke`. Perf probe: `npm run perf`.

## Settings to try
- Quality: Medium first, then High, then Ultra. Go down a step if it stutters.
- Weather: Clear, Rain, Storm. Show FPS: ON.
- Resolution: 1080p, fullscreen (F11).

## FPS to record (use Show FPS; write min / typical)
| Scene | Low | Medium | High | Ultra |
|---|---|---|---|---|
| Standing downtown at day | | | | |
| Driving fast, sunset | | | | |
| Night + rain, downtown | | | | |
| 4-star police chase | | | | |
Also note your CPU, GPU, RAM, Chrome version.

## Screenshots to capture
Menu, day, sunset, night, rain, driving, police chase, a cutscene, HUD + minimap, chapter 1 mission, a late mission.

## Missions to test first (play them like a human)
1.1, 5.3, 6.2, 7.1, 7.3, 8.3, 9.1, 10.1, 10.3.
Timers were raised conservatively for 1.2, 2.1, 2.2, 3.1, 4.3, 5.1, 8.1, 10.1 (see `tools/timer-audit.mjs`, estimates only). Write down any mission where the timer feels too short/long.

## Judge by feel (unconfirmed)
- Night visibility and wet roads: readable? too dark/bright?
- Camera: follow, aim shoulder, cutscene shots, weapon wheel (hold Q).
- Traffic lights obeyed by traffic; pedestrians crossing; police roadblocks at 4+ stars.
- Audio: engine, sirens, rain, music, gunshots - levels and harshness. Not yet auditioned by me.
- Siren light flashing in motion.
- Mouse/pointer-lock feel, car handling.

## Report back
FPS table, PC specs, screenshots, list of bugs/feel notes with mission id.

## Master round: animation / camera feel to judge by hand (human playtest)
1. Walk, sprint, strafe and back-pedal on a straight road and around corners: do the feet look planted? Any skating or twitch when you change direction fast?
2. Hold right mouse with each gun (1-3), then release: is the raise / lower smooth, is the left hand on the gun, does the muzzle flash start at the barrel?
3. Enter and exit cars from all four sides, next to walls and next to another parked car, and while the car is still rolling: any pop, stuck door, or being placed inside something?
4. Drive fast, brake hard, reverse, handbrake turn: does the camera stay behind the car without snapping or clipping into walls / trucks?
5. Aim with your back against a wall and at an outer building corner (one 1 m single-frame camera pull-in was measured at one corner, see GLITCH_REPORT O1).
6. Stand at a traffic-light junction for a full signal cycle: cars stop on red, pedestrians wait and cross.
7. Get 4 stars and drive for two minutes: do police cars keep up, get stuck, or ram the same wall again and again? (Police speed varied between test runs, see O3.)
8. Trigger a few cutscenes and mission results (e.g. 1.1, 9.3): is the hero always visible, any lens inside a building or truck?
9. Record real FPS per preset in the table above; the headless numbers in the docs are CPU emulation only.

## Blender pass (v4): what to judge by eye / by hand (human playtest)
1. FPS table above: Medium is the target preset. (v4 text) The triangle count at Medium was about 1.35M; in v5 it is about 300k typical / 387k worst with 380 typical / 476 worst draw calls. Note GPU + FPS per preset; if Medium is below 60 on your GPU, tell me and I will lower prop density / draw distance.
2. Cars: look at the sports car, sedan and police car (NOVA WATCH) from the front, rear and at night: paint, glass, lights, wheels. Do the doors swing from the hinge? Do the wheels steer? Is the police light bar readable?
3. Hero close-up (stand still and orbit with the mouse): is the face acceptable for a stylised game? Hands on the pistol grip and on the steering wheel: do they look held, not floating?
4. Streets: sidewalks (pavers, kerbs), asphalt wear, lane paint, crosswalks, puddle reflections in rain, shopfront glow and awnings at night, balconies, AC units, signal lights.
5. Night readability: can you read the street at 22:00 without the screen being too dark? Does bloom look clean (no grain, no heavy colour fringing)?
6. Four-star chase: cruisers should stay on you without crawling behind one civilian car; roadblocks and sirens present. Tell me if a cruiser still sits still for more than about 3 s.
7. Aim against an outer building corner and next to benches / hydrants / bins / bollards: no camera pop larger than a few tens of centimetres, bullets stop on the props, cars and people go around them.
8. Fall back: if any GLB fails to load, the game shows the old procedural shape (nothing breaks). In a debug tab, `window.__game.assetReport()` lists which path each asset used (`?debug=1`).

## Realism pass (v5): what to judge by eye / by hand (human playtest, real GPU)

Automated gates passed (see `GLITCH_REPORT.md`), but none of this is confirmed without a person on a real GPU:

1. **Frame rate per preset** (Show FPS, write min / typical + GPU model). v5 worst counts over 6 camera views: Low 210 calls / 202k tris, **Medium 476 / 387k** (typical about 380 / 300k), High 587 / 509k, Ultra 1466 / 1.05M. Medium's call margin to the 500 budget is thin and I did not measure a 4-star chase in rain, so look at exactly those worst places (dense downtown at night in rain, a 4-star chase, Pier Nine). If Medium is below 60 FPS on your GPU, tell me the GPU and I will lower prop density / draw distance.
2. **Faces**: stand close to Kade and to NPCs, play a mission with dialogue. Does the blink look natural (not too fast / too frequent)? Is the jaw motion while talking too big or too small? Do the eyes ever look wall-eyed or the brows float? (Faces are stylised, not photoreal.)
3. **Hands / fingers**: running (loose fist), pistol and SMG (grip + support hand), driving (wheel grip). Any finger poking through the gun or the wheel?
4. **NPC outfits**: walk through Pier Nine (beach outfits), the docks / Halberd / Skyhook (more hi-vis workers), downtown. Do the variants look distinct, any clipping of shorts / tank tops / hard hats, any outfit that looks wrong on a build (slim / broad)?
5. **All 7 cars** (sports, sedan, police, coupe, van, truck, armored): wheels inside the arches at speed and while steering, doors open / close, hands on the wheel in the van / truck / armored, wheel rotation speed vs ground speed (v5 uses the scaled rolling radius), interior visible through the glass.
6. **LOD popping**: walk and drive down a long street and along the coast. Do lamps, signals, benches, trees or palms visibly switch detail or vanish too close? If yes, tell me which prop and I will change its distance in `PROP_LOD` (`src/world/city.ts`).
7. **Beach**: sand grain, palms, umbrellas at sunset (before / after in `screenshots/realism-pass/before_after_beach.jpg`).
8. **4-star chase, 2 - 3 minutes** (missions 9.3 and the other chase missions): do cruisers keep up and stay on you, any cruiser that suddenly teleports / lunges / sits still? The strict legacy chase gate still fails on one criterion (see `GLITCH_REPORT.md` O4), so this is the check that matters.
9. **Unchanged but please still feel them**: mouse / camera feel, car handling, mission timers, audio.
10. **Fallback**: if any GLB fails to load the game shows the old procedural shape (nothing breaks). `window.__game.assetReport()` (debug tab, `?debug=1`) lists which path each asset took.


## Playtest fix pass: re-check these four
1. **On foot vs police**: get 1-2 stars, sprint away in a straight line and around corners. You should open distance; standing still next to an officer should still get you busted.
2. **Car speed**: carjack a moving traffic sedan and floor it - it should pass 100 km/h easily now (sports car ~200 km/h). Compare acceleration feel.
3. **Opening sound**: open the game at night - the menu should be a quiet pad with no high chirp. Crickets should only be faint outdoors at night.
4. **Face**: look at Kade close-up (front and three-quarter) - eyes less bulging, no black sideburn ovals, thinner brows. Still stylised; say what still looks wrong.

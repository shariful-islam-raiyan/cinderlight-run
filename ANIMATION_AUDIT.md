# ANIMATION_AUDIT.md - Cinderlight Run, master animation round + Blender pass

Date: 2026-12-05. Scope: character animation, weapon handling, car enter/exit and driving pose, camera, cutscene director, NPC / traffic / police behaviour.
Everything here is original procedural work. No GTA / Rockstar asset, rig, animation, map, name or logo was used or imitated 1:1. Audio was not touched (hooks unchanged).

## 1. How this was audited

1. Code audit of `src/entities/actor.ts`, `models.ts`, `src/game/carAnim.ts`, `game.ts` (camera), `cinema.ts`, `ai.ts`.
2. Every claim below is backed by a number or a picture from `tools/evidence.mjs` (puppeteer + system Chrome, SwiftShader, fixed 1/60 s substeps, `?debug=1` hook).
   Run: `node tools/evidence.mjs all screenshots/master` (needs Chrome). Contact sheets: `python3 tools/sheet.py out.png 4 frames...`.
3. Single frames of every sequence are in `screenshots/master/seq/` (JPEG in the delivery zip to keep it small; the harness writes PNG), contact sheets (JPEG) in `screenshots/master/sheets/`, hero shots as the numbered PNGs in `screenshots/master/`, raw numbers in `screenshots/master/seq/metrics.json`.
4. Loop used: audit -> change -> build + smoke -> capture -> look at the sheets myself -> fix -> repeat, several passes. Every glitch that came out of it is listed in `GLITCH_REPORT.md`.

## 2. Systems, before and after

| Area | Before (found in audit) | After (measured) |
|---|---|---|
| Foot planting | Sinusoidal leg swing, feet slid at about 95% of body speed | Linear stance + Hermite swing + 2-bone leg IK, contact detected from measured foot velocity. Slide ratio (foot speed during stance / body speed): walk 0.132, sprint 0.179, armed walk 0.122, back-pedal 0.120, strafe 0.123 |
| Hips / ground contact | Hip bob inverted; shoes pitched with the shin and pushed up to 11 cm into the road | Hip height solved from the leg IK; two new ankle bones (17-bone rig) keep the sole flat in world space (toe/heel rise modelled). Lowest shoe vertex vs ground: idle -0.001 m, walk -0.004 m, run -0.004 m |
| Strafe / back-pedal | Played the forward walk (moonwalk) | Legs follow measured travel direction, torso keeps facing |
| Weapon stance | Fixed arm angles, gun floating off the hand, permanent aim pose for the player, no blend | Guns rebuilt grip-centred with `muzzle` + `support` markers and a per-gun `hold` distance. Right hand IK to the grip, left hand IK to the support marker. `aimK` / `lowK` damped blend (aim, low-ready, holstered). Player only aims while aiming / firing; enemies and police always aimed |
| Shooting | Tracer started at the hand | Tracer starts at the muzzle marker |
| Car enter | Teleport into the seat | Walk to the door, door swings open, foot-in / sit blend, door closes (`carAnim.ts`). Far scripted entries (missions) appear at the door instead of walking 100 m |
| Car exit | Teleport to an unchecked spot, could land inside another car or fling the hero | Car brakes first (exit below 3.5 m/s), spot validated against buildings and oriented boxes of all vehicles, locked in car-local space |
| Driving pose | Fixed arms, hands not on the wheel | Two-bone arm IK onto the rotating wheel rim (arm bone lengths now match the rig: 0.291 / 0.272). Max hand gap 0.037 m on sedan, coupe, sports, van, police, truck |
| Camera | Hard snaps between foot / drive / aim, shoulder inside walls, lens inside or behind trucks, flip on reverse, snap when the car stops | `driveK` blend, collision-checked signed shoulder, hard geometric limit with eased release and look-ahead rays that start the pull-in before a wall edge, vehicle lift-over / eased pull-in, reverse never flips, teleport resets the follow target |
| Cutscenes | Over-shoulder and low shots could end inside a truck, hero off frame, hero lens hugging a wall | Subject guard (hero always in frame), shots mirrored to the open side when a wall is behind the lens, result-panel orbit is a +-60 degree swing around the clearest side |
| Traffic / NPC | Cars could run amber into the crossing group, peds stuck on pole nodes, thin props not solid | Light logic with hysteresis, peds and cars respect signals, poles / signs / barriers solid, jersey barriers kept off footpaths |
| Police | Cars stuck, officers dismounted and not re-seated | Reseat / remount, roadblocks at 4+ stars, stuck detection |

## 3. Evidence summary (master round; the Blender-pass re-runs are in section 6)

All numbers from the last full evidence run plus the later re-runs noted. Raw log lines are reproduced in `GLITCH_REPORT.md`.

| Gate | Result |
|---|---|
| Walk / run / aim / shoot / death sheets with moving hands and feet | `screenshots/master/sheets/walk.jpg run.jpg aim.jpg aim_walk.jpg shoot.jpg lowready.jpg aim_blend.jpg hit.jpg death.jpg idle.jpg` - inspected by me, feet alternate, arms swing, no visible skating |
| Foot slide | 0.12 - 0.18 of body speed (table above); not zero (see section 5) |
| Enter / exit car 20 times from different sides and car kinds | 20 / 20 trials, 0 failures, door open 1.0, doors closed after, max body pop 0.109 m, hand gap 0.037 m, enter animation 1.2 - 1.9 s (`enter.jpg`, `exit.jpg`, `drive.jpg`) |
| Camera collision route | 10 on-foot sweeps (5 walking: wall face 1.2 m and 0.85 m, outer corner, alley, pole; 4 aiming variants; 1 beside a parked truck) x 360 steps: 0 in building, 0 under road, 0 in vehicle, 0 line-of-sight blocked, 0 side swaps, min lens distance 1.16 m. Car entry / exit, driving turns, reverse: 0 violations. Exceptions in section 5 |
| Cutscene subject visibility | 280 shots (5 spots x 4 story directions x 14 shot types incl. 7 orbit seeds): hero in frame 16/16 samples each, 0 failing after the fix, repeated twice |
| NPC crossing + traffic lights | `junction.jpg` + junction log: peds wait at don't-walk, cross on walk, cars stop on red and go on green (see log in the report). 90 s city soak: 128 red-light checks, 0 violations, 0 stuck peds, 0 car overlaps, 0 jitter. A longer seeded soak earlier: 0 / 765 violations |
| Police chase | Pure-pursuit autopilot keeps the player's car alive for 70 s: stuck police 0, roadblocks 4, max stuck time 1.2 s, stars 2 - 4 (two runs). `chase.jpg`, `chase_wide.jpg` |
| Drift / handbrake | `drift.jpg`: handbrake turn from 61 km/h, heading swings about 70 degrees, slip angle up to 51 degrees, the car settles and stops without reversing |
| Console | 0 console / page errors in evidence runs and the 63-check smoke test |

## 4. Rig and animation facts (for whoever edits it next)

- (v4 text, replaced in v5: **48 bones** incl. eyelids, brows, jaw and 28 finger bones, and the whole body is now Blender-authored, see the v5 section below) 17 bones (hips, spine, chest, neck, head, 2x shoulder / elbow, 2x hip / knee, 2x ankle). Skinned low-poly humanoid: the body, limbs and outfit shapes are procedural; since the Blender pass the head, face details, hair, hands, shoes and collar / cuff / hem trim are Blender GLB parts (`public/models/characters/char_parts.glb`, meshes named `<bone>__<Role>`, each skinned rigidly to one bone, tinted by role, AO baked in vertex colour). Shoes are skinned to the ankle bones.
- Gait: stride from measured velocity, stance foot moves linearly in world space, swing foot Hermite curve, leg IK (thigh 0.42, shin 0.50), hip solved from the lower foot.
- Arms: `armIK` two-bone solver (upper 0.291, fore 0.272) used for the wheel and the two-handed weapon grip.
- State blends: `aimK`, `lowK` (damped, rates 13 / 9), `sitK` for seating, `driveK` in the camera. Time source is the fixed simulation substep (so evidence runs are deterministic).
- Weapon hold distances: pistol 0.50, SMG 0.28, rifle / arc 0.24 (from mid-shoulder along the aim line).

## 5. Not modelled / known limits (honest)

- No motion-capture data and no licensed rigged character. The hero is a low-poly humanoid; the hands are modelled (fist / fingers wrapped round a grip along the hand's local Z) but they are one rigid mesh per hand: **fingers were not articulated in v4** (fixed in v5: 28 finger bones with curl / spread and grip poses).
- Heel-off toe pivot is not modelled: the foot stays a flat board that rises, it does not roll. The lowest-foot-during-double-support metric still floats up to 3.8 cm.
- No cover system, vaulting, climbing, ragdoll, melee or directional hit reactions beyond the existing hit flinch and death pose.
- The metric foot slide ratio (foot speed in stance / body speed) is still not 0 (see section 6 for the v4 numbers); the < 1 cm slide / float criterion of the Blender pass is met by the gate in `tools/foot-contact.mjs`, not by a perfect planted foot.
- Camera: the outer-corner pop that was open in the master round was fixed in the Blender pass (see section 6 and `GLITCH_REPORT.md` O1).
- Everything is measured in headless software rendering. Real-GPU frame pacing, mouse / pointer-lock feel and gamepad feel are unverified (`PLAYTEST_CHECKLIST.md`).

## 6. Blender pass (v4): what changed in animation, numbers, and what did NOT change

Date: 2026-12-05. Raw numbers: `screenshots/blender-pass/metrics/` (`evidence-metrics.json`, `foot-contact.json`, `camera-route.json`, `prop-test.json`, `chase-repeat-blender-final3.json`).

**New in this pass (geometry / contact):**
- Hands are modelled meshes (fist + four fingers + thumb) that wrap a grip along the hand's local Z. Aimed, local +Z points up, so the same mesh is a pistol grip; on the steering wheel it wraps the rim; hanging, it is a loose hold. The gun holder compensates the hand's world rotation (`actor.ts`), the wheel hand IK targets the Blender car's `Steering` node (`handTargets` / `armIK`). Max hand-to-rim gap with the new hands: 0.036 - 0.037 m over 20 trials (sedan, coupe, sports, van, police, truck).
- Car doors swing on the Blender hinge nodes `Door_0 / Door_1` (the hinge origin comes from the GLB node, the swing animation is the master-round one, so the timing is unchanged: enter 1.20 - 1.88 s, exit 0.78 - 1.58 s, doors closed afterwards 20 / 20, max body pop 0.109 m).
- Shoes, head, face, hair and trim are Blender parts skinned to the existing 17 bones (foot gate unchanged and passing: stance height error <= 0.38 cm, stance drift <= 0.10 cm).
- Cars: the game steers and spins the Blender wheel empties (`Wheel_P` / `Wheel_N`), the Blender steering-wheel geometry is swapped into the game's rotating steering node, head / tail / light-bar materials stay game-controlled (night glow, brake light, siren), LOD0 / LOD1 body.

**Honest status of the animation items in the brief** (pre-existing = built in the earlier rounds and re-verified here by the gates above, not re-implemented in v4):

| Item | Status in v4 |
|---|---|
| Fingers / hand on gun grip | v4: new geometry (wrapped rigid hand), not articulated. **v5: 28 finger bones with relaxed / loose-fist / pistol-grip / support-hand / wheel-grip poses** |
| Hand on door handle | **Not done as a contact**: the hand reaches the door area and the door swings by animation; no IK target on a modelled handle |
| Hand on steering wheel | Pre-existing IK, re-measured with the Blender wheel: gap 0.036 - 0.037 m |
| Head look | Pre-existing (round 2) |
| Shoulder aim | Pre-existing (round 3: aim blend, shoulder camera, two-handed IK) |
| Hit reaction / death fall | Pre-existing flinch and death pose (`hit.jpg`, `death.jpg`); no ragdoll, no directional hit reactions |
| NPC walk variety | **Not changed in v4**: no new locomotion clips or per-NPC gait styles were added; whatever variety exists comes from the earlier rounds |
| Crosswalk waiting, flee reactions, look-at | Pre-existing (round 2 / 3); junction log: pedestrians wait while red, cross on green |
| No walking through props | Pre-existing solid props, extended in v4 to all 10 prop kinds incl. bullets and camera: pedestrians 0 inside over 9,593 samples |
| Car door timing, steering, suspension, drift smoke, brake / head light, queue spacing | Pre-existing (rounds 2 / 3); v4 only moved them onto the Blender cars. Drift test: handbrake from 61 km/h swings heading 90 -> 20 degrees, slip angle down to -51 degrees, the car stops without reversing |

Evidence-run numbers of this pass: 20 / 20 enter-exit trials, 0 failures; 67 red-light checks, 0 violations, 0 car overlaps, 0 jitter, 0 stuck pedestrians (pedMax 40); 10 camera sweeps x 360 steps: max lens step 0.09 - 0.15 m; cinema shot check: no fails; console errors 0.

---

## Realism pass (v5): faces, fingers, outfits

Still original and procedural-rig only: no motion capture, no Rockstar / GTA data, audio untouched.

| Area | What changed | How it was checked |
|---|---|---|
| Skeleton | 17 body bones + `lids`, `brows`, `jaw` + 28 finger bones (per hand: index / middle / ring / pinky x 3 joints, thumb x 2) = **48 bones**; bind rotations stay identity so all earlier IK keeps working | `shots-chars.mjs` stills; foot-contact and enter / exit gates unchanged |
| Fingers | per-hand curl targets damped at 16 /s: relaxed (0.22 - 0.42), loose fist while running, pistol grip on the right hand, support grip on the left, steering-wheel grip while driving; index finger follows the trigger recoil; slight spread when open | stills `c_aim_pistol`, `c_aim_hands`, `c_hands_shoes`; **no numeric per-finger contact metric** (the hand-to-rim gap of the IK, max 0.037 m, is the only measured contact number) |
| Blink | random every 2.5 - 6 s, 0.17 s long, 18 % chance of a quick double blink; lids closed while dead; squint (up to 1.5 rad) while hit | still `c_blink`; not timed in an automated test |
| Talking | jaw + brow motion while a dialogue line is spoken (`cinema.ts` sets `speakT` when the hero speaks); jaw amplitude 0.03 - 0.13 rad (earlier 0.2 rad opened a visible gap) | still `c_talk`; no lip-sync to audio (no phoneme data) |
| Hit / aggro | brows knit when aggro / hurt, jaw tension on hit | visual only, no numeric test |
| Face LOD | the face rig runs only at character LOD 0 (< 24 m); LOD 1 (< 55 m) has reduced parts, LOD 2 (< 120 m) is coarse at half update rate, LOD 3 hidden | `tri-breakdown` + perf probe |
| Outfits | 10+ families (see `VISUAL_UPGRADE.md` section 13), chosen with a visual-only random stream (`visRand`) so the gameplay random stream is not consumed; Pier Nine spawns beach outfits (44 of 60 nearby civilians in the check), industrial districts more workers; enemies get visual variants of their original type (hp, weapon, behaviour unchanged) | `shots-beach.mjs` prints the counts and renders `outfit_lineup` |
| Door handle contact, directional hit reactions, ragdoll | **not done** | - |

Known limits that remain: fingers do not individually collide with the grip (they curl by fixed poses), no lip-sync to the audio, no eye-look targets other than the head look, no cloth simulation, and the walk / run cycle set is unchanged from earlier rounds (no new locomotion variety).


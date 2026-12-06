# assets_inbox — drop licensed GLB cars / characters here

**Status of this project: this folder is EMPTY on purpose.** No Sketchfab (or any other third-party) car or
character is bundled or used. All cars and people in the game are original procedural models
(`src/entities/models.ts`). Nothing in `ASSETS.md` claims otherwise.

If you (Sharifull) download licensed models yourself, put them here and run one command; the tool checks the
licence, inspects the file, optimises it and wires it into the game.

## 1. Allowed licences
`CC0`, `CC-BY-4.0`, `CC-BY-3.0`, `PublicDomain`, `Purchased` (you bought a licence that allows use in a game you distribute).
**Not accepted by the tool:** `CC-BY-NC*` (non-commercial), `CC-BY-ND*`, `Editorial`, anything without a written licence,
and anything that is a copy/rip of a real game (GTA, etc.). Do not use models of real branded cars if the licence says "no trademarks".

## 2. File names (the name tells the tool what the model is)
| File | Meaning |
|---|---|
| `car_sedan.glb`, `car_coupe.glb`, `car_sports.glb`, `car_van.glb`, `car_truck.glb`, `car_police.glb`, `car_armored.glb` | replaces the procedural body of that car type |
| `char_player.glb`, `char_cop.glb`, `char_guard.glb`, `char_collector.glb`, `char_trooper.glb`, `char_npc.glb` | rigged character (needs a skeleton + idle/walk/run/aim animations) |

Car models: facing +Z (front of the car toward +Z), Y up, 1 unit = 1 metre, wheels on the ground (y = 0).
The game scales the model to the car's length automatically; wheels baked into the GLB are used as-is
(the procedural wheels, body and glass are hidden when a GLB is present; lights, plates, damage decals, siren bar and the seat are kept).

## 3. Licence sheet (required)
Create / edit `assets_inbox/LICENSES.csv` — one row per file:

```
file,title,author,source_url,license,attribution_required
car_sedan.glb,Sedan Name,Author Name,https://example.com/model-page,CC-BY-4.0,yes
```
The tool refuses any `.glb` that has no row or has a licence that is not in the allowed list.

## 4. Run (Windows PowerShell / CMD, inside the project folder)
```
npm install
npm run ingest:glb
npm run build
npm run start
```
`npm run ingest:glb` will: verify glTF 2.0, count triangles / skins / animations, enforce limits
(car <= 120 000 tris, character <= 60 000 tris and must have a skin + at least one animation),
dedup + prune + quantize with glTF Transform, write the result to `public/models/cars/` or `public/models/characters/`,
update `public/models/manifest.json`, and append the credit to `ASSETS.md` (between the `INGEST-CREDITS` markers).

Use `npm run ingest:glb -- --dry` to only validate (writes nothing).

## 5. What is and is not integrated
* **Cars:** integrated. If `manifest.json` lists a car, `buildCar()` uses it (see `src/render/modelRegistry.ts`).
* **Characters:** the tool validates and optimises them and lists them in the manifest, but
  the game still animates its own procedural skinned rig. Playing a downloaded character's animation clips needs a
  per-model bone/clip mapping that cannot be written without the actual file — send me the file name and I will add the mapping.
* Nothing is committed to the repo from here: `.gitignore` excludes `assets_inbox/*.glb` so you do not accidentally publish a licensed file.

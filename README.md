# Cinderlight Run

Cinderlight Run is an original story-mode open-world crime game for PC browsers. It is built with Vite, Three.js, and TypeScript. Audio is generated in code with Web Audio, so no audio files are bundled. The art uses original Blender-authored GLB assets and procedural geometry, plus a small set of CC-BY-4.0 models supplied by the project owner and credited in `ASSETS.md` and in the game menu. No Rockstar assets are used.

The game is set in the neon city of Lowrail / Nova Kestrel. It includes a story campaign with chapters, missions, driving, police chases, traffic, pedestrians, and third-person action.

> This is not a GTA or Rockstar game. The name, map, characters, story, and assets are original.

## Run on Windows

Install Node.js 18 or newer from https://nodejs.org. Install Git from https://git-scm.com if you want to clone the repository.

Check the installation in PowerShell or Command Prompt:

```text
node -v
npm -v
```

Clone and run the game:

```text
git clone https://github.com/shariful-islam-raiyan/cinderlight-run.git
cd cinderlight-run
npm install
npm run serve
```

Open the game in your browser:

**http://127.0.0.1:4173**

After the first build, you can start the local server with:

```text
npm start
```

For development mode with live reload:

```text
npm run dev
```

Development URL: http://127.0.0.1:5173

## Update without deleting save data

Save data is stored in the browser localStorage under `cinderlight-run-save-v1`. Updating the code does not delete the save if you keep using the same browser and the same address: **http://127.0.0.1:4173**.

To update from GitHub, run this inside the game folder:

```text
git pull
npm install
npm run serve
```

Then open **http://127.0.0.1:4173** again. Do not clear the browser site data or localStorage for that address, because the save is stored there.

If you update from a ZIP file, extract the new ZIP into a separate folder and run it from there. The save will still load if the browser and address stay the same.

## FPS check

Press **F3** in game to show FPS, frame time, 1% low, quality, resolution, draw calls, and triangles. See `PC_FPS_TEST.md` for the full PC benchmark steps.

## Troubleshooting

- If `npm` is not recognized, close the terminal after installing Node.js and open it again.
- If port 4173 is busy, close the other local server or change the port in `package.json`.
- If the screen is black or slow, enable hardware acceleration in the browser, set Quality to Low, and turn Post-processing Off in Settings.
- Chrome or Edge is recommended.

## Controls

| Key | Action |
|---|---|
| W A S D | Move / drive (W accelerate, S brake/reverse, A D steer) |
| Mouse | Move camera after clicking into the game |
| Shift | Sprint |
| Space | Jump / handbrake in a car |
| E | Enter or exit a car |
| Left Click | Shoot |
| 1 / 2 / 3 | Switch weapon when unlocked |
| Esc | Pause menu |

Walk into the yellow or pink mission marker to start a mission. Later missions stay locked until earlier missions are completed.

## Features

- Third-person controller with drivable cars, arcade vehicle physics, traffic, pedestrians, and enemy AI
- Police chase system with wanted stars, police cars, dismounted officers, roadblocks, and a bust meter
- HUD with minimap, health, money, wanted level, objective, and timer
- Data-driven story missions from `src/data/story.json`, dialogue panels, and retry on failure
- Day/night cycle, neon city lighting, fog, bloom, vignette, weather, and quality presets
- Settings for quality, mouse sensitivity, music volume, and sound volume
- Auto-save with localStorage and a Continue option
- Instanced and chunked city rendering with culling and LOD-style quality presets
- Procedural Web Audio sound and hand-written procedural animation
- Original Blender GLB assets with procedural fallback if a GLB fails to load

## Project structure

```text
src/data/story.json    Story and mission data
src/game/              Game loop, missions, AI, police, UI, and audio
src/world/             City, sky, materials, and instancing
src/entities/          Cars, characters, weapons, and model loading
assets_src/blender/    Blender Python scripts used to author GLB assets
assets_src/glb_raw/    Raw GLB sources before optimization
public/models/         Runtime GLB models
tools/                 Smoke tests, evidence tools, screenshot tools, and GLB tools
STORY.md               Full story and mission details
ASSETS.md              Asset audit and license notes
```

To edit the story, update `src/data/story.json`, then run `npm run gen:story` to regenerate `STORY.md`.

## Tests

Run the smoke test after building:

```text
npm run build
npm run test:smoke
```

The smoke test uses headless Chrome and checks the main game flow, including missions. If Chrome is not detected on Windows, set `CHROME_PATH` in PowerShell:

```powershell
$env:CHROME_PATH="C:\Program Files\Google\Chrome\Application\chrome.exe"
```

Other useful checks:

```text
node tools/foot-contact.mjs
node tools/camera-route.mjs
node tools/prop-test.mjs
node tools/evidence.mjs all <outdir>
node tools/perf.mjs
node tools/perf-views.mjs medium 2
```

## Credits and licenses

| Item | License |
|---|---|
| Cinderlight Run code, story, and original art | Project owner |
| three.js | MIT |
| Vite | MIT |
| TypeScript | Apache-2.0 |
| puppeteer-core (tests only) | Apache-2.0 |
| Fonts | System fonts; no font files are bundled |

Some owner-supplied CC-BY-4.0 models are used and credited in `ASSETS.md`. Two owner-supplied USDZ building sets had no licence file inside; confirm their source and licence before any public or commercial release. See `ASSETS.md` for details.

## Known limitations

- The game is stylized low-poly and does not claim GTA 6-level realism.
- Real-GPU FPS, mouse/camera feel, car handling feel, audio feel, mission timer feel, and long-session stability still need human playtesting on a real PC.
- Vehicle physics are arcade-style, not simulation-grade.
- Mobile and touch controls are not supported. A PC keyboard and mouse are required.
- Audio is synthesized, so it is simpler than recorded game audio.
- Binary model and HDRI assets must be present in the repository for a fresh clone to run fully. If those assets are missing, the game may fall back to procedural shapes or fail to show the intended models.

## Visual and performance notes

- Quality presets: Low, Medium, High, and Ultra. Medium is the target preset.
- Weather options include Auto, Clear, Rain, and Storm.
- The debug hook `window.__game` is available only with `?debug=1`, for example `http://127.0.0.1:4173/?debug=1`.
- Performance measurements from headless software rendering are not real GPU FPS numbers. Use Settings -> Show FPS on a real PC to check performance.

## GitHub repository

Repository: https://github.com/shariful-islam-raiyan/cinderlight-run

To update, run `git pull`, then `npm install`, then `npm run serve` inside the game folder. Save data stays in browser localStorage, so using the same browser at **http://127.0.0.1:4173** keeps the save intact. Do not clear site data for that address.

## Trailer

The `trailer/` folder contains a separate Remotion project. It is not required to build or run the game. See `trailer/README.md` for details.

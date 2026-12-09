# Real PC FPS test (Windows)

The FPS numbers measured inside Muse's sandbox use SwiftShader (CPU software
rendering) and are **not** real-PC numbers. Run this on your own PC for the
real result.

## Quick in-game check (1 minute)

```bat
cd path\to\cinderlight-run
npm install
npm run serve
```

Open `http://127.0.0.1:4173` in Chrome, start the game, press **F3**.
The overlay shows: `fps · frame ms · 1% low · quality resolution · draw calls · triangles`.
Test these spots for ~30 seconds each and note the FPS + 1% low:

1. Downtown daytime (Glass Mile)
2. Downtown at night in rain (Settings → Weather: Rain, play until dark or use High quality)
3. Beach / sea edge (Pier Nine, south)
4. Market crowd (Lowrail market)
5. Driving fast through downtown (traffic + police chase if you can trigger one)

Repeat at Medium, then High. If Medium 1% low is under ~45, drop to Low or
turn Post-processing off in Settings; if High holds 60, keep High.

## Automated benchmark (uses your real GPU)

```bat
npm run build
node tools/dev/fps-benchmark.mjs medium 8
node tools/dev/fps-benchmark.mjs high 8
```

It opens Chrome, visits 4 scenes (downtown day, downtown night rain, beach,
market), and writes `screenshots/realism/fps-benchmark.json` with avg FPS,
frame ms, 1% low, draw calls, triangles and your GPU name. Send that file
back for tuning. If Chrome is not found, set `CHROME_PATH` to your
`chrome.exe` first:

```bat
set CHROME_PATH=C:\Program Files\Google\Chrome\Application\chrome.exe
```

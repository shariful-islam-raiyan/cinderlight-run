// Multi-view cost probe (real three.js counts; FPS is not measured here): several camera places x several traffic seeds at ONE quality preset.
//   node tools/perf-views.mjs [quality=medium] [repeats=2]      -> prints a table and writes perf-views-<quality>.json
// The single-view probe (`tools/perf.mjs`) moves a few dozen draw calls from run to run because traffic and pedestrians are random; this one reports the worst view, which is what the budget has to survive.
import puppeteer from 'puppeteer-core';
import { preview } from 'vite';
import fs from 'node:fs';
const quality = process.argv[2] || 'medium'; const REPEATS = Number(process.argv[3] || 2);
const CHROME = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p));
let port = 4600 + Math.floor(Math.random() * 300); if (port === 4045 || port === 6000) port++;
const server = await preview({ root: process.cwd(), preview: { port, host: '127.0.0.1', strictPort: true } });
const VIEWS = [
  { name: 'downtown night (probe view)', x: -160, z: -80, yaw: 0.4, hour: 21.5, weather: 'clear' },
  { name: 'downtown day, wide junction', x: -480, z: -320, yaw: 1.2, hour: 14, weather: 'clear' },
  { name: 'glass district dusk', x: 40, z: 40, yaw: 2.2, hour: 18.6, weather: 'clear' },
  { name: 'Pier Nine boulevard', x: -40, z: 470, yaw: 0.0, hour: 17.4, weather: 'clear' },
  { name: 'beach sunset', x: -100, z: 664, yaw: 0.0, hour: 17.9, weather: 'clear' },
  { name: 'rain night, long street', x: -400, z: -560, yaw: 0.0, hour: 22.5, weather: 'rain' },
];
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--window-size=1280,720'], defaultViewport: { width: 1280, height: 720 } });
const rows = [];
for (let rep = 0; rep < REPEATS; rep++) {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument((q) => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: q, post: true, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: true })); } catch {} }, quality);
  await page.goto(`http://127.0.0.1:${port}/?debug=1`); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 240000 });
  await page.evaluate(() => { const g = window.__game; g.manual = true; g.startNewGame(); g.god = true; let n = 0; while (g.state === 'dialogue' && n++ < 20) g.ui.nextLine(); g.settings.cutscenes = false; g.advance(0.5); });
  for (const v of VIEWS) {
    const r = await page.evaluate((v) => {
      const g = window.__game; g.setTimeOfDay(v.hour); g.setWeather(v.weather); g.sky.frozen = true; g.player.vehicle && g.exitVehicle(true); g.police.reset?.(); g.heat = 0;
      g.placePlayerAt(v.x, v.z); g.player.yaw = v.yaw; g.camYaw = v.yaw; g.camPitch = 0.16; g.advance(14, 1 / 20); g.render();
      const info = g.renderer.info; info.autoReset = false; info.reset(); g.render(); const calls = info.render.calls, tris = info.render.triangles; info.autoReset = true;
      return { calls, tris, vehicles: g.vehicles.length, actors: g.actors.length };
    }, v);
    rows.push({ rep, view: v.name, ...r }); console.log(rep, v.name.padEnd(30), String(r.calls).padStart(4), 'calls', String(r.tris).padStart(8), 'tris', r.vehicles, 'veh', r.actors, 'actors');
  }
  await page.close();
}
const maxC = Math.max(...rows.map((r) => r.calls)), maxT = Math.max(...rows.map((r) => r.tris));
console.log(`WORST ${quality}: ${maxC} draw calls, ${maxT} triangles over ${rows.length} measurements (${VIEWS.length} views x ${REPEATS} runs)`);
fs.writeFileSync(`perf-views-${quality}.json`, JSON.stringify({ quality, note: 'real three.js counts, software rendering; FPS not measured', worstCalls: maxC, worstTris: maxT, rows }, null, 1));
await browser.close(); await server.close();

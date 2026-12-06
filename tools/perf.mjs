// Honest performance probe: node tools/perf.mjs  -> perf-report.json + table. Runs on SOFTWARE rendering (SwiftShader) when no GPU is available,
// so FPS here is NOT a real-PC number. Triangles / draw calls / texture memory are real counts from three.js.
import puppeteer from 'puppeteer-core';
import { preview } from 'vite';
import fs from 'node:fs';
const CHROME = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p));
const server = await preview({ root: process.cwd(), preview: { port: 4186, host: '127.0.0.1', strictPort: true } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = [];
for (const q of ['low', 'medium', 'high', 'ultra']) {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--window-size=1280,720'], defaultViewport: { width: 1280, height: 720 } });
  const page = await browser.newPage();
  await page.evaluateOnNewDocument((qq) => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: qq, post: true, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: true })); } catch {} }, q);
  await page.goto('http://127.0.0.1:4186/?debug=1'); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 240000 });
  await page.evaluate(() => { const g = window.__game; g.startNewGame(); g.god = true; g.setTimeOfDay(21.5); g.setWeather('clear'); g.sky.frozen = true; g.placePlayerAt(-160, -80); g.camYaw = 0.4; g.advance(4); });
  await sleep(2000);
  const fr = await page.evaluate(() => new Promise((res) => { const g = window.__game; g.renderer.info.autoReset = false; let n = 0, calls = 0, tris = 0; const t0 = performance.now();
    const step = () => { n++; if (n === 3) { g.renderer.info.reset(); } if (n === 4) { calls = g.renderer.info.render.calls; tris = g.renderer.info.render.triangles; }
      if (performance.now() - t0 > 9000 && n > 5) res({ fps: Math.round(n / ((performance.now() - t0) / 1000) * 100) / 100, calls, tris }); else requestAnimationFrame(step); };
    requestAnimationFrame(step); }));
  const r = await page.evaluate(() => {
    const g = window.__game; const info = g.renderer.info; const seen = new Set(); let texBytes = 0;
    g.scene.traverse((o) => { const m = o.material; if (!m) return; for (const mm of Array.isArray(m) ? m : [m]) for (const k of Object.keys(mm)) { const t = mm[k]; if (t && t.isTexture && !seen.has(t)) { seen.add(t); const im = t.image; const w = im?.width || 0, h = im?.height || 0; texBytes += w * h * 4 * (t.generateMipmaps === false ? 1 : 1.33); } } });
    if (g.scene.environment?.image) { const im = g.scene.environment.image; texBytes += (im.width || 0) * (im.height || 0) * 8; }
    return { fps: 0, calls: 0, triangles: 0, geometries: info.memory.geometries, textures: info.memory.textures, texMB: Math.round(texBytes / 1048576 * 10) / 10, cityTris: g.city.triCount, vehicles: g.vehicles.length, actors: g.actors.length };
  });
  Object.assign(r, { fps: fr.fps, calls: fr.calls, triangles: fr.tris }); rows.push({ quality: q, ...r }); console.log(q, JSON.stringify(r));
  await browser.close();
}
const dist = fs.existsSync('dist/assets') ? fs.readdirSync('dist/assets').map((f) => ({ f, kb: Math.round(fs.statSync('dist/assets/' + f).size / 1024) })) : [];
const out = { note: 'FPS measured with SwiftShader (CPU software GL) at 1280x720 in headless Chrome — NOT representative of a real GPU.', rows, bundle: dist };
fs.writeFileSync('perf-report.json', JSON.stringify(out, null, 2)); console.log(JSON.stringify(dist));
await server.close();

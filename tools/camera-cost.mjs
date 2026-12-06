// Camera update cost: node tools/camera-cost.mjs  -> median / p95 / max ms of updateCamera() near corners and in open street (headless SwiftShader CPU time; JS cost only)
import puppeteer from 'puppeteer-core'; import { preview } from 'vite'; import fs from 'node:fs';
const PORT = 5000 + Math.floor(Math.random() * 400);
const server = await preview({ root: process.cwd(), preview: { port: PORT, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: 'low', post: false, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: false })); } catch {} });
await page.goto(`http://127.0.0.1:${PORT}/?debug=1`); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
const r = await page.evaluate(() => {
  const g = window.__game, p = g.player; g.manual = true; g.startNewGame(); g.god = true; g.sky.frozen = true; g.settings.cutscenes = false; g.missions.abort?.(); let n = 0; while (g.state === 'dialogue' && n++ < 20) g.ui.nextLine();
  const all = (() => { const s = new Set(); for (const l of g.city.colliders) for (const a of l) s.add(a); return [...s]; })();
  const big = all.filter((a) => !a.thin && a.h > 15 && a.maxX - a.minX > 8 && a.maxZ - a.minZ > 8 && Math.abs(a.minX) < 480 && Math.abs(a.minZ) < 480);
  const stats = (arr) => { arr.sort((a, b) => a - b); return { median: +arr[arr.length >> 1].toFixed(3), p95: +arr[Math.floor(arr.length * 0.95)].toFixed(3), max: +arr[arr.length - 1].toFixed(3) }; };
  const run = (x, z, aim) => { p.x = x; p.z = z; p.y = 0; g.camYaw = 0; g.aimK = aim ? 1 : 0; const t = []; for (let i = 0; i < 300; i++) { g.camYaw += 0.02; const a = performance.now(); g.updateCamera(1 / 60); t.push(performance.now() - a); } return stats(t); };
  const a = big[3]; const corner = run(a.maxX + 1, a.maxZ + 1, false), cornerAim = run(a.maxX + 1, a.maxZ + 1, true), wall = run(a.maxX + 1, (a.minZ + a.maxZ) / 2, false), open = run(0, 0, false);
  return { corner, cornerAim, wall, open, note: 'ms per updateCamera call, SwiftShader headless CPU (JS only)' };
});
console.log(JSON.stringify(r, null, 1)); fs.mkdirSync('screenshots/blender-pass/metrics', { recursive: true }); fs.writeFileSync('screenshots/blender-pass/metrics/camera-cost.json', JSON.stringify(r, null, 1));
await browser.close(); await server.close();

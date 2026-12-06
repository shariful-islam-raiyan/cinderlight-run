// Close-up stills of Blender props / facade modules in the live game (free camera, harness only).
// node tools/shots-world.mjs [outdir] [quality]
import puppeteer from 'puppeteer-core';
import { preview } from 'vite';
import fs from 'node:fs';
const out = process.argv[2] || 'screenshots/blender-pass'; const quality = process.argv[3] || 'medium';
const CHROME = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p));
fs.mkdirSync(out, { recursive: true });
const server = await preview({ root: process.cwd(), preview: { port: 4188, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], defaultViewport: { width: 1280, height: 720 } });
const page = await browser.newPage(); const errs = [];
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push('PE ' + e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.evaluateOnNewDocument((q) => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: q, post: true, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: false })); } catch {} }, quality);
await page.goto('http://127.0.0.1:4188/?debug=1'); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
console.log(await page.evaluate(() => (window.__game.city.propReport ?? []).join(' | ')));
await page.evaluate(() => { const g = window.__game; g.manual = true; g.startNewGame(); g.god = true; let n = 0; while (g.state === 'dialogue' && n++ < 20) g.ui.nextLine(); g.settings.cutscenes = false; g.advance(0.5); });
const near = (name, px, pz, dist, off, hy, fov, yawAdd = 0) => page.evaluate((name, px, pz, dist, off, hy, fov, yawAdd) => {
  const g = window.__game; const V = g.camera.position.constructor; let best = null, bd = 1e9; const tmp = new V();
  g.scene.traverse((o) => { if (o.isInstancedMesh && o.name === name) { const M = new o.instanceMatrix.array.constructor(16); for (let i = 0; i < o.count; i++) { tmp.set(o.instanceMatrix.array[i * 16 + 12], o.instanceMatrix.array[i * 16 + 13], o.instanceMatrix.array[i * 16 + 14]); const d = Math.hypot(tmp.x - px, tmp.z - pz); if (d < bd) { bd = d; best = { x: tmp.x, y: tmp.y, z: tmp.z, m: Array.from(o.instanceMatrix.array.slice(i * 16, i * 16 + 16)) }; } } } });
  if (!best) return 'none'; const fx = best.m[8], fz = best.m[10]; const L = Math.hypot(fx, fz) || 1; // local +Z in world
  g.placePlayerAt(best.x + fx / L * 3, best.z + fz / L * 3);
  g.camera.position.set(best.x + fx / L * dist + (fz / L) * off, best.y + hy, best.z + fz / L * dist - (fx / L) * off); g.camera.lookAt(new V(best.x, best.y + hy * 0.8, best.z)); g.camera.fov = fov; g.camera.updateProjectionMatrix(); g.render(); return 'ok ' + bd.toFixed(1);
}, name, px, pz, dist, off, hy, fov, yawAdd);
const shot = async (file, fn) => { const r = await fn(); await sleep(350); await page.screenshot({ path: `${out}/${file}.png` }); console.log('shot', file, r); };
const T = (h) => page.evaluate((h) => { const g = window.__game; g.setTimeOfDay ? g.setTimeOfDay(h) : (g.sky.hour = h); g.sky.frozen = true; g.setWeather('clear'); g.player.vehicle && g.exitVehicle(true); g.advance(1.0, 1 / 30); }, h);
await T(16.5);
await page.evaluate(() => window.__game.placePlayerAt(-470, -470));
await shot('w_shopfront_day', () => near('prop-shopfront', -470, -470, 9, 0, 2.4, 50));
await T(21.5);
await shot('w_shopfront_night', () => near('prop-shopfront', -470, -470, 9, 0, 2.4, 50));
await T(16.5);
await shot('w_lamp_day', () => near('prop-lamp', -470, -470, 9, 2, 5.5, 55));
await shot('w_signal_day', () => near('prop-signal', -300, -300, 8, 1, 3.8, 55));
await shot('w_balcony_day', () => near('prop-balcony', -470, -470, 12, 0, 3.5, 50));
await shot('w_acunit_day', () => near('prop-acunit', -470, -470, 7, 0, 2.0, 50));
await shot('w_furniture_day', () => near('prop-bench', -470, -470, 5, 0, 1.4, 55));
console.log('errors:', errs.slice(0, 5)); await browser.close(); await server.close();

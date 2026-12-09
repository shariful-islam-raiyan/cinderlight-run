// Realism QA captures + SwiftShader FPS probe (NOT real PC GPU).
// Usage: node tools/dev/realism-qa.mjs <outdir>  (needs prior `npm run build`)
import puppeteer from 'puppeteer-core'; import { preview } from 'vite'; import fs from 'node:fs';
const out = process.argv[2] || 'screenshots/realism'; fs.mkdirSync(out, { recursive: true });
const chrome = process.env.CHROME_PATH || '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const server = await preview({ root: process.cwd(), preview: { port: 4198, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], defaultViewport: { width: 960, height: 540 } });
const page = await browser.newPage(); const errs = [];
page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: 'medium', post: true, sens: 1, music: 0, sfx: 0, fps: true, weather: 'clear', cutscenes: false })); } catch {} });
await page.goto('http://127.0.0.1:4198/?debug=1');
await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 240000 });
await page.click('#b-new'); await page.waitForSelector('#pname'); await page.type('#pname', 'Nova'); await page.click('#b-start');
await page.evaluate(() => { const g = window.__game; g.manual = true; g.god = true; let n = 0; while (g.state === 'dialogue' && n++ < 30) g.ui.nextLine(); g.settings.cutscenes = false; });
const shot = async (name, x, z, yaw, hour, weather, pitch = 0.2) => {
  await page.evaluate((x, z, yaw, hour, weather, pitch) => { const g = window.__game; g.setTimeOfDay(hour); g.sky.frozen = true; g.setWeather(weather); g.placePlayerAt(x, z); g.player.yaw = yaw; g.camYaw = yaw; g.camPitch = pitch; g.advance(1.6, 1 / 30); g.render(); }, x, z, yaw, hour, weather, pitch);
  await new Promise(r => setTimeout(r, 300)); await page.screenshot({ path: `${out}/${name}.png` }); console.log(name);
};
await shot('01-downtown-day', 0, -40, 0.7, 15.5, 'clear', 0.28);
await shot('02-downtown-sunset', -40, 40, 2.4, 18.4, 'clear', 0.24);
await shot('03-night-rain', 0, 40, 0.6, 22, 'rain', 0.24);
await shot('04-beach-sea', -70, 660, 0.4, 17.8, 'clear', 0.14);
await shot('05-market-crowd', -360, 80, Math.PI, 15.5, 'clear', 0.16);
await shot('06-residential', 232, -400, Math.PI - 0.55, 16.5, 'clear', 0.2);
// SwiftShader FPS probe: real-time loop, downtown day, 6 s (CPU software GL — labelled, not PC)
const fps = await page.evaluate(() => new Promise((res) => {
  const g = window.__game; g.manual = false; g.setTimeOfDay(15.5); g.setWeather('clear'); g.placePlayerAt(0, -40); g.camYaw = 0.7;
  const times = []; let last = performance.now(); const t0 = last;
  const step = (now) => { times.push(now - last); last = now;
    if (now - t0 < 6000) requestAnimationFrame(step);
    else { times.shift(); const s = [...times].sort((a, b) => b - a); const worst = s.slice(0, Math.max(1, Math.floor(s.length * 0.01)));
      res({ frames: times.length, avgFps: Math.round(times.length / ((now - t0) / 1000) * 10) / 10, low1Fps: Math.round(1000 / (worst.reduce((a, b) => a + b, 0) / worst.length)), calls: g.drawCalls, tris: g.triCount, overlayFps: g.fps }); } };
  requestAnimationFrame(step);
}));
console.log('SWIFTSHADER_FPS', JSON.stringify(fps));
console.log('ERRORS', JSON.stringify(errs));
fs.writeFileSync(`${out}/swiftshader-fps.json`, JSON.stringify({ note: 'SwiftShader CPU software GL at 960x540 medium — NOT real PC GPU FPS', ...fps, errors: errs }, null, 2));
await browser.close(); await server.close();

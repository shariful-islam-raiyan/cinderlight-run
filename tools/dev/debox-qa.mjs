// De-box QA captures. Usage: node tools/dev/debox-qa.mjs <outdir> (needs prior build)
import puppeteer from 'puppeteer-core'; import { preview } from 'vite'; import fs from 'node:fs';
const out = process.argv[2] || 'screenshots/debox'; fs.mkdirSync(out, { recursive: true });
const chrome = process.env.CHROME_PATH || '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const server = await preview({ root: process.cwd(), preview: { port: 4199, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], defaultViewport: { width: 960, height: 540 } });
const page = await browser.newPage(); const errs = [];
page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: 'medium', post: true, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: false })); } catch {} });
await page.goto('http://127.0.0.1:4199/?debug=1');
await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 240000 });
await page.click('#b-new'); await page.waitForSelector('#pname'); await page.type('#pname', 'Nova'); await page.click('#b-start');
await page.evaluate(() => { const g = window.__game; g.manual = true; g.god = true; let n = 0; while (g.state === 'dialogue' && n++ < 30) g.ui.nextLine(); g.settings.cutscenes = false; });
const shot = async (name, x, z, yaw, hour = 15.5, pitch = 0.2) => {
  await page.evaluate((x, z, yaw, hour, pitch) => { const g = window.__game; g.setTimeOfDay(hour); g.sky.frozen = true; g.setWeather('clear'); g.placePlayerAt(x, z); g.player.yaw = yaw; g.camYaw = yaw; g.camPitch = pitch; g.advance(1.6, 1 / 30); g.render(); }, x, z, yaw, hour, pitch);
  await new Promise(r => setTimeout(r, 300)); await page.screenshot({ path: `${out}/${name}.png` }); console.log(name);
};
// car close-up: frame nearest vehicle
await page.evaluate(() => { const g = window.__game; g.setTimeOfDay(15.5); g.sky.frozen = true; g.setWeather('clear'); g.placePlayerAt(0, -40); g.advance(2, 1/30);
  const v = g.vehicles.filter(v=>!v.destroyed).sort((a,b)=>Math.hypot(a.x,a.z+40)-Math.hypot(b.x,b.z+40))[0];
  g.placePlayerAt(v.x + 7, v.z + 7); g.advance(0.2, 1/30);
  g.camera.position.set(v.x + 6.5, 2.2, v.z + 6.5); g.camera.lookAt(v.x, 0.8, v.z); g.camera.fov = 42; g.camera.updateProjectionMatrix(); g.render(); });
await new Promise(r => setTimeout(r, 300)); await page.screenshot({ path: `${out}/01-car-closeup.png` }); console.log('01-car-closeup');
await shot('02-residential-homes', 232, -400, Math.PI - 0.55, 16.5, 0.2);
await shot('03-oldtown-street', -360, 80, Math.PI, 15.5, 0.16);
await shot('04-downtown', 0, -40, 0.7, 15.5, 0.28);
await shot('05-beach-sea', -70, 660, 0.4, 17.8, 0.14);
await shot('06-port', 560, 120, 2.2, 16, 0.2);
console.log('ERRORS', JSON.stringify(errs));
await browser.close(); await server.close();

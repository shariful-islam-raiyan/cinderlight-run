// Clarity QA: clean minimap + distinct districts + readable HUD at actual size.
// Usage: node tools/dev/minimap-qa.mjs <outdir>  (needs prior `npm run build`)
import puppeteer from 'puppeteer-core'; import { preview } from 'vite'; import fs from 'node:fs';
const out = process.argv[2] || 'screenshots/minimap'; fs.mkdirSync(out, { recursive: true });
const chrome = process.env.CHROME_PATH || '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const server = await preview({ root: process.cwd(), preview: { port: 4197, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], defaultViewport: { width: 1280, height: 720 } });
const page = await browser.newPage(); const errs = [];
page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: 'medium', post: true, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: false })); } catch {} });
await page.goto('http://127.0.0.1:4197/?debug=1');
await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
await page.click('#b-new'); await page.waitForSelector('#pname'); await page.type('#pname', 'Nova'); await page.click('#b-start');
await page.evaluate(() => {
  const g = window.__game; g.manual = true; g.god = true;
  let n = 0; while (g.state === 'dialogue' && n++ < 30) g.ui.nextLine();
  g.settings.cutscenes = false; g.setTimeOfDay(15.5); g.sky.frozen = true; g.setWeather('clear');
  g.advance(0.5, 1 / 30);
});
const shot = async n => { await new Promise(r => setTimeout(r, 350)); await page.screenshot({ path: `${out}/${n}.png` }); console.log(n); };
const street = async (name, x, z, yaw, pitch = 0.2) => {
  await page.evaluate((x, z, yaw, pitch) => { const g = window.__game; g.placePlayerAt(x, z); g.player.yaw = yaw; g.camYaw = yaw; g.camPitch = pitch; g.advance(1.4, 1 / 30); g.render(); }, x, z, yaw, pitch);
  await shot(name);
};
// full HUD at hospital (the user's screenshot spot) + minimap close-up at actual HUD size
await street('01-full-hud-hospital', 40, -150, Math.PI, 0.18);
await page.screenshot({ path: `${out}/02-minimap-closeup.png`, clip: { x: 0, y: 425, width: 295, height: 295 } }); console.log('02-minimap-closeup');
// minimap at beach/sea edge (island + water must read)
await street('03-beach-sea', -70, 660, 0.4, 0.14);
await page.screenshot({ path: `${out}/04-minimap-beach.png`, clip: { x: 0, y: 425, width: 295, height: 295 } }); console.log('04-minimap-beach');
await street('05-downtown-glass', 0, -40, 0.7, 0.28);
await street('06-oldtown-lowrail', -240, -116, Math.PI, 0.15);
await street('07-port-ironbell', 362, 160, Math.PI / 2, 0.2);
await street('08-residential-marlowe', 232, -400, Math.PI - 0.55, 0.2);
await street('09-terminal-skyhook', 520, -476, Math.PI, 0.24);
await street('10-market-crowd', -360, 80, Math.PI, 0.16);
await page.evaluate(() => { const g = window.__game; g.setTimeOfDay(22); g.placePlayerAt(0, 40); g.camYaw = 0.6; g.camPitch = 0.24; g.advance(1.6, 1 / 30); g.render(); });
await shot('11-night-downtown');
const report = await page.evaluate(() => ({ models: window.__game.city.userModelReport, tris: window.__game.city.triCount, buildings: window.__game.city.buildingCount }));
console.log('REPORT', JSON.stringify(report));
console.log('ERRORS', JSON.stringify(errs));
await browser.close(); await server.close();

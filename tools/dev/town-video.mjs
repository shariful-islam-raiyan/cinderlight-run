// Real gameplay video capture: automated input, rendered frames (not screenshot zoom).
// Usage: node tools/dev/town-video.mjs <framesdir>
import puppeteer from 'puppeteer-core'; import { preview } from 'vite'; import fs from 'node:fs';
const out = process.argv[2] || 'screenshots/town-video-frames'; fs.mkdirSync(out, { recursive: true });
const chrome = process.env.CHROME_PATH || '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const server = await preview({ root: process.cwd(), preview: { port: 4200, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], defaultViewport: { width: 640, height: 360 } });
const page = await browser.newPage(); const errs = [];
page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: 'low', post: false, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: false })); } catch {} });
await page.goto('http://127.0.0.1:4200/?debug=1');
await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
await page.evaluate(() => { window.__game.manual = true; window.__game.render(); });
let frame = 0; const t0 = Date.now();
const shot = async () => { await page.screenshot({ path: `${out}/f${String(frame++).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 72 }); if (frame % 30 === 0) console.log(frame, 'frames', Math.round((Date.now() - t0) / 1000) + 's'); };
const hold = async n => { for (let i = 0; i < n; i++) await shot(); };
// menu + player-name entry
await hold(10);
await page.click('#b-new'); await page.waitForSelector('#pname');
await page.type('#pname', 'Nova', { delay: 60 }); await hold(10);
await page.click('#b-start');
await page.evaluate(() => {
  const g = window.__game; g.manual = true; g.god = true;
  let n = 0; while (g.state === 'dialogue' && n++ < 30) g.ui.nextLine();
  g.settings.cutscenes = false; g.setTimeOfDay(15.5); g.sky.frozen = true; g.setWeather('clear');
  g.player.setWeapon(null);
});
// one captured frame = 1/12 s of simulated gameplay
const step = async (keys, opts = {}) => page.evaluate((keys, opts) => {
  const g = window.__game; g.input.down.clear(); g.input.rmb = !!opts.rmb; g.input.lmb = !!opts.lmb;
  for (const k of keys) g.input.down.add(k);
  if (opts.press) g.input.pressed.add(opts.press);
  if (opts.camYaw !== undefined) g.camYaw = opts.camYaw;
  if (opts.camTurn) g.camYaw += opts.camTurn;
  g.advance(1 / 12, 1 / 60); g.render();
}, keys, opts);
const run = async (n, keys, opts = {}) => { for (let i = 0; i < n; i++) { await step(keys, typeof opts === 'function' ? opts(i) : opts); await shot(); } };
const place = async (x, z, yaw, pitch = 0.16) => page.evaluate((x, z, yaw, pitch) => {
  const g = window.__game; g.input.down.clear(); g.input.rmb = g.input.lmb = false;
  g.player.setWeapon(null); g.placePlayerAt(x, z); g.player.yaw = yaw; g.camYaw = yaw; g.camPitch = pitch; g.advance(0.7, 1 / 30); g.render();
}, x, z, yaw, pitch);
// downtown: walk, sprint, turn, jump, melee
await place(8, 78, Math.PI, 0.14);
await run(16, ['KeyW']);
await run(18, ['KeyW', 'ShiftLeft']);
await run(10, ['KeyW'], { camTurn: 0.045 });
await step(['KeyW', 'ShiftLeft', 'Space'], { press: 'Space' }); await shot();
await run(11, ['KeyW', 'ShiftLeft']);
await run(8, [], {});
await step([], { press: 'KeyF' }); await shot(); await run(7, []);
// civic + districts tour (walk toward each landmark, HUD/minimap visible)
await place(6, -84, Math.PI - 0.3); await run(22, ['KeyW']);            // hospital
await place(-40, -452, Math.PI); await run(22, ['KeyW']);               // university
await place(-346, -40, Math.PI / 2); await run(22, ['KeyW']);           // food street
await place(-360, 84, Math.PI); await run(22, ['KeyW']);                // market crowd
await place(-40, 28, Math.PI); await run(18, ['KeyW']);                 // police station
await place(-120, 548, Math.PI); await run(18, ['KeyW', 'ShiftLeft']);  // park
await place(-70, 664, 0.35, 0.1); await run(30, ['KeyW', 'ShiftLeft']); // beach + sea
// GT coupe garage, then driving
await place(-492, -468, Math.PI - 0.3); await run(16, ['KeyW']);
await page.evaluate(() => { const g = window.__game; const v = g.ensurePlayerCar('sports'); g.placePlayerAt(v.x + 2.5, v.z); g.camYaw = v.heading; g.enterVehicle(v); });
await run(16, []);
await run(42, ['KeyW']);
await run(14, ['KeyW', 'KeyA']);
// shooting: aim strafe + fire on a downtown street
await page.evaluate(() => { const g = window.__game; g.exitVehicle(true); g.placePlayerAt(0, 60); g.camYaw = Math.PI; g.camPitch = 0.1; g.player.setWeapon('pistol'); g.advance(0.7, 1 / 30); });
await run(10, ['KeyD'], { rmb: true });
await run(14, [], { rmb: true, lmb: true });
console.log('FRAMES', frame, 'ERRORS', JSON.stringify(errs));
await browser.close(); await server.close();

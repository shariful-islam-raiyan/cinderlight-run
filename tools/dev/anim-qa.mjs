// Locomotion QA: idle/start/walk/sprint/stop/turn/strafe-aim/jump/land/melee captures.
// Usage: node tools/dev/anim-qa.mjs <outdir>  (needs prior `npm run build`)
import puppeteer from 'puppeteer-core'; import { preview } from 'vite'; import fs from 'node:fs';
const out = process.argv[2] || 'screenshots/animation'; fs.mkdirSync(out, { recursive: true });
const chrome = process.env.CHROME_PATH || '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const server = await preview({ root: process.cwd(), preview: { port: 4199, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], defaultViewport: { width: 800, height: 600 } });
const page = await browser.newPage(); const errs = [];
page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: 'low', post: false, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: false })); } catch {} });
await page.goto('http://127.0.0.1:4199/?debug=1');
await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
await page.click('#b-new'); await page.waitForSelector('#pname'); await page.type('#pname', 'Nova'); await page.click('#b-start');
await page.evaluate(() => {
  const g = window.__game; g.manual = true; g.god = true;
  let n = 0; while (g.state === 'dialogue' && n++ < 30) g.ui.nextLine();
  g.settings.cutscenes = false; g.setTimeOfDay(15.5); g.sky.frozen = true; g.setWeather('clear');
  g.player.setWeapon(null); g.placePlayerAt(0, 60); g.camYaw = 0; g.camPitch = 0.12; g.advance(1.2, 1 / 30);
});
const shot = async n => { await new Promise(r => setTimeout(r, 250)); await page.screenshot({ path: `${out}/${n}.png` }); console.log(n); };
const keys = async (list, secs, extra = '') => page.evaluate((list, secs, extra) => {
  const g = window.__game; g.input.down.clear(); g.input.rmb = false; g.input.lmb = false;
  for (const k of list) g.input.down.add(k);
  if (extra === 'rmb') g.input.rmb = true;
  if (extra === 'press-space') g.input.pressed.add('Space');
  if (extra === 'press-f') g.input.pressed.add('KeyF');
  g.advance(secs, 1 / 60); g.render();
  return { x: +g.player.x.toFixed(1), z: +g.player.z.toFixed(1), y: +g.player.y.toFixed(2), speed: +g.player.animSpeed.toFixed(2), yaw: +g.player.yaw.toFixed(2), phase: +g.player.phase.toFixed(2) };
}, list, secs, extra);
// D with camYaw=0 moves west across the camera = side profile of the gait
console.log('idle', await keys([], 2.2)); await shot('01-idle-weight-shift');
console.log('start', await keys(['KeyD'], 0.28)); await shot('02-start-lean');
console.log('walk', await keys(['KeyD'], 1.1)); await shot('03-walk-profile');
console.log('sprint', await keys(['KeyD', 'ShiftLeft'], 1.6)); await shot('04-sprint-profile');
console.log('stop', await keys([], 0.32)); await shot('05-stop-brake');
console.log('settled', await keys([], 1.2)); await shot('06-idle-settled');
// turn in place: armed facing follows camYaw; rotate camera slowly, feet should shuffle
await page.evaluate(() => { const g = window.__game; g.player.setWeapon('pistol'); g.placePlayerAt(0, 60); g.camYaw = 0; g.advance(0.8, 1 / 60); });
for (let i = 0; i < 5; i++) await page.evaluate(() => { const g = window.__game; g.camYaw += 0.16; g.advance(0.14, 1 / 60); g.render(); });
await shot('07-turn-in-place');
// aim strafe across camera
console.log('aim-strafe', await keys(['KeyD'], 1.0, 'rmb')); await shot('08-aim-strafe');
await page.evaluate(() => { const g = window.__game; g.player.setWeapon(null); g.input.rmb = false; g.placePlayerAt(0, 60); g.camYaw = 0; g.advance(0.6, 1 / 60); });
// jump + land (running jump for leg tuck / landing absorption)
await keys(['KeyD', 'ShiftLeft'], 1.0);
console.log('jump', await keys(['KeyD', 'ShiftLeft', 'Space'], 0.3, 'press-space')); await shot('09-jump-air');
console.log('fall', await keys(['KeyD'], 0.42)); await shot('10-fall-reach');
console.log('land', await keys([], 0.18)); await shot('11-landing-absorb');
// melee strike plant
await page.evaluate(() => { const g = window.__game; g.placePlayerAt(0, 60); g.camYaw = 0; g.player.yaw = -Math.PI / 2; g.advance(0.5, 1 / 60); });
console.log('melee', await keys([], 0.2, 'press-f')); await shot('12-melee-strike');
// pivot: sprint west then reverse east
await page.evaluate(() => { const g = window.__game; g.placePlayerAt(30, 60); g.camYaw = 0; g.advance(0.4, 1 / 60); });
await keys(['KeyD', 'ShiftLeft'], 1.4);
console.log('pivot', await keys(['KeyA', 'ShiftLeft'], 0.45)); await shot('13-pivot-reverse');
// crowd at market (Just People clip, offset phase)
await page.evaluate(() => { const g = window.__game; g.input.down.clear(); g.placePlayerAt(-360, 76); g.camYaw = Math.PI; g.camPitch = 0.16; g.advance(2.0, 1 / 30); g.render(); });
await shot('14-crowd-market');
console.log('ERRORS', JSON.stringify(errs));
await browser.close(); await server.close();

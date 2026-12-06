import puppeteer from 'puppeteer-core'; import { preview } from 'vite';
const server = await preview({ root: process.cwd(), preview: { port: 4195, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 640, height: 360 } });
const page = await browser.newPage(); page.on('pageerror', e => console.log('PE', e.message));
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: 'low', post: false, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: true })); } catch {} });
await page.goto('http://127.0.0.1:4195/?debug=1'); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
const r = await page.evaluate(() => { const g = window.__game, p = g.player; g.manual = true; g.startNewGame(); g.god = true; const out = [];
  g.placePlayerAt(-400, -560); g.advance(0.5, 1 / 60); for (const v of [...g.vehicles]) g.removeVehicle(v);
  const v = g.ensurePlayerCar('sports', 0x2255ff); v.x = -300; v.z = -560; v.heading = Math.PI / 2; v.fs = 0; g.placePlayerAt(-299.6, -557); g.enterVehicle(v); g.advance(2.5, 1 / 60); g.camYaw = v.heading;
  let last = null; const c = g.camera.position;
  for (let i = 0; i < 300; i++) { if (v.speed < 18) g.input.down.add('KeyW'); else g.input.down.delete('KeyW'); g.input.down.delete('KeyA'); g.input.down.delete('KeyD'); if ((i >= 90 && i < 130) || (i >= 210 && i < 250)) g.input.down.add('KeyD'); if (i >= 130 && i < 210) g.input.down.add('KeyA'); g.advance(1 / 60, 1 / 60);
    const st = last ? c.distanceTo(last) : 0; if (i >= 132 && i <= 150) out.push({ i, step: +st.toFixed(2), cam: [c.x, c.y, c.z].map(x => +x.toFixed(1)), car: [v.x, v.z].map(x => +x.toFixed(1)), spd: +v.speed.toFixed(1), hd: +v.heading.toFixed(2), yaw: +g.camYaw.toFixed(2), dist: +g.camInfo.dist.toFixed(2), shake: +g.camShake.toFixed(3), hp: Math.round(v.hp) }); last = c.clone(); }
  return out; });
console.log(r.map(x => JSON.stringify(x)).join('\n')); await browser.close(); await server.close();

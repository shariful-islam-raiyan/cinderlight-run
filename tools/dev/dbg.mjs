import puppeteer from 'puppeteer-core'; import { preview } from 'vite';
const server = await preview({ root: process.cwd(), preview: { port: 4192, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 640, height: 360 } });
const page = await browser.newPage(); page.on('pageerror', e => console.log('PE', e.message));
await page.goto('http://127.0.0.1:4192/?debug=1'); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
const r = await page.evaluate(() => { const g = window.__game; g.manual = true; g.startNewGame(); g.god = false; g.placePlayerAt(-400, -560); const p = g.player; g.advance(0.3, 1 / 60); g.hurtPlayer(999); const out = [];
  for (let i = 0; i < 12; i++) { g.advance(0.1, 1 / 60); out.push({ st: g.state, dead: p.dead, tilt: +p.deathTilt.toFixed(2), rx: +p.model.group.rotation.x.toFixed(2), inActors: g.actors.includes(p), far: p.far, seat: !!p.seat }); } return out; });
console.log(r.map(x => JSON.stringify(x)).join('\n')); await browser.close(); await server.close();

import puppeteer from 'puppeteer-core'; import { preview } from 'vite';
const server = await preview({ root: process.cwd(), preview: { port: 4193, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 640, height: 360 } });
const page = await browser.newPage(); page.on('pageerror', e => console.log('PE', e.message));
await page.goto('http://127.0.0.1:4193/?debug=1'); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
const r = await page.evaluate(() => {
  const g = window.__game; g.manual = true; g.startNewGame(); g.god = true; g.placePlayerAt(-400, -560); g.player.setWeapon(null); const p = g.player;
  const V = p.model.group.position.constructor; const tmp = new V(); const mesh = p.model.mesh; const pos = mesh.geometry.attributes.position;
  const minY = () => { p.model.group.updateMatrixWorld(true); let m = 9; for (let i = 0; i < pos.count; i += 1) { mesh.getVertexPosition(i, tmp); tmp.applyMatrix4(mesh.matrixWorld); if (tmp.y < m) m = tmp.y; } return m; };
  const out = {}; g.advance(1, 1 / 60); out.idle = +minY().toFixed(3); out.groundY = p.y;
  let lo = 9, hi = -9; g.input.down.add('KeyW'); for (let i = 0; i < 40; i++) { g.advance(0.05, 1 / 60); const m = minY(); lo = Math.min(lo, m); hi = Math.max(hi, m); } out.walkMin = +lo.toFixed(3); out.walkMaxOfMin = +hi.toFixed(3);
  g.input.down.add('ShiftLeft'); lo = 9; hi = -9; for (let i = 0; i < 40; i++) { g.advance(0.05, 1 / 60); const m = minY(); lo = Math.min(lo, m); hi = Math.max(hi, m); } out.runMin = +lo.toFixed(3); out.runMaxOfMin = +hi.toFixed(3);
  return out;
});
console.log(JSON.stringify(r, null, 1)); await browser.close(); await server.close();

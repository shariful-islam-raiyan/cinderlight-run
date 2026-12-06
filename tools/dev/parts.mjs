import puppeteer from 'puppeteer-core'; import { preview } from 'vite';
const server = await preview({ root: process.cwd(), preview: { port: 4194, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 800, height: 450 } });
const page = await browser.newPage(); page.on('pageerror', e => console.log('PE', e.message));
await page.goto('http://127.0.0.1:4194/?debug=1'); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
await page.evaluate(() => { const g = window.__game; g.manual = true; g.startNewGame(); g.god = true; g.sky.frozen = true; g.setTimeOfDay(13); g.placePlayerAt(-160, -80); const v = g.spawnVehicle('sedan', 0x2255ff, -160, -80, 0, 'mission'); window.__tv = v; g.advance(1, 1 / 60); });
const info = await page.evaluate(() => { const v = window.__tv; return v.model.tilt.children.map((c, i) => { const g = c.geometry; if (!g) return { i, t: c.type, kids: c.children.length, pos: c.position.toArray().map(x => +x.toFixed(2)) }; g.computeBoundingBox(); const b = g.boundingBox; return { i, t: c.type, mat: c.material?.type, col: c.material?.color?.getHexString?.(), min: b.min.toArray().map(x => +x.toFixed(2)), max: b.max.toArray().map(x => +x.toFixed(2)), pos: c.position.toArray().map(x => +x.toFixed(2)) }; }); });
for (const hide of [-1, 0, 1, 2, 4]) {
  await page.evaluate((hide) => { const g = window.__game, v = window.__tv; const V = g.camera.position.constructor; v.model.tilt.children.forEach((c, i) => { c.visible = i !== hide; }); v.model.doors.forEach(d => d && (d.visible = false)); g.camera.position.set(v.x - 5.5, 2.4, v.z + 4.5); g.camera.lookAt(new V(v.x, 1.0, v.z)); g.render(); }, hide);
  await page.screenshot({ path: `/tmp/part_${hide}.png` });
}
await browser.close(); await server.close();

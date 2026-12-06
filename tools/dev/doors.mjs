import puppeteer from 'puppeteer-core'; import { preview } from 'vite';
const server = await preview({ root: process.cwd(), preview: { port: 4193, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 800, height: 450 } });
const page = await browser.newPage(); page.on('pageerror', e => console.log('PE', e.message));
await page.goto('http://127.0.0.1:4193/?debug=1'); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
await page.evaluate(() => { const g = window.__game; g.manual = true; g.startNewGame(); g.god = true; g.sky.frozen = true; g.setTimeOfDay(13); g.placePlayerAt(-160, -80); const v = g.spawnVehicle('sedan', 0x2255ff, -160, -80, 0, 'mission'); window.__tv = v; g.advance(1, 1 / 60); });
console.log(JSON.stringify(await page.evaluate(() => { const v = window.__tv; const V = window.__game.camera.position.constructor; return v.model.doors.map((d, i) => d && ({ i, rot: d.rotation.y, pos: d.position.toArray(), vis: d.visible, doorK: v.doorK[i], bb: (() => { d.updateWorldMatrix(true, true); const b = new (V.constructor === Function ? V : V)(); return d.children.map((c) => { const bb = c.geometry.boundingBox || (c.geometry.computeBoundingBox(), c.geometry.boundingBox); return [bb.min.toArray().map((x) => +x.toFixed(2)), bb.max.toArray().map((x) => +x.toFixed(2)), c.position.toArray().map((x) => +x.toFixed(2))]; }); })() })); })));
for (const [n, ang, d, h, hide] of [['a', -1.9, 6, 1.6, 0], ['b', -1.9, 6, 1.6, 1], ['c', 1.9, 6, 1.6, 0]]) {
  await page.evaluate((hide) => { const v = window.__tv; for (const dd of v.model.doors) if (dd && hide && dd.parent) dd.parent.remove(dd); }, hide);
  await page.evaluate(([ang, d, h]) => { const g = window.__game, v = window.__tv; const V = g.camera.position.constructor; g.camera.position.set(v.x + Math.sin(ang) * d, h, v.z + Math.cos(ang) * d); g.camera.lookAt(new V(v.x, 0.9, v.z)); g.render(); }, [ang, d, h]);
  await page.screenshot({ path: `/tmp/door_${n}.png` });
}
await browser.close(); await server.close();

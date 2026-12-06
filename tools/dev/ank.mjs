import puppeteer from 'puppeteer-core'; import { preview } from 'vite';
const PORT = 4800 + Math.floor(Math.random() * 400);
const server = await preview({ root: process.cwd(), preview: { port: PORT, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 640, height: 360 } });
const page = await browser.newPage(); page.on('pageerror', e => console.log('PE', e.message));
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: 'low', post: false, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: false })); } catch {} });
await page.goto(`http://127.0.0.1:${PORT}/?debug=1`); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
const r = await page.evaluate(() => {
  const g = window.__game; g.manual = true; g.startNewGame(); g.god = true; g.sky.frozen = true; g.settings.cutscenes = false; g.missions.abort?.(); let n = 0; while (g.state === 'dialogue' && n++ < 20) g.ui.nextLine();
  const p = g.player; g.placePlayerAt(-400, -560); g.camYaw = 0; p.yaw = 0; p.setWeapon(null); g.advance(0.5, 1 / 60); g.input.down.add('KeyW'); g.advance(1, 1 / 60);
  const V = p.model.group.position.constructor; const out = []; const tmp = new V(); const mesh = p.model.mesh; const geo = mesh.geometry; const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight; const ids = []; for (let i = 0; i < si.count; i++) if (sw.getX(i) > 0.9 && si.getX(i) === 15) ids.push(i);
  for (let i = 0; i < 45; i++) { g.advance(1 / 60, 1 / 60); p.model.group.updateMatrixWorld(true); mesh.skeleton.update(); let best = null; const pts = ids.map((k) => { mesh.getVertexPosition(k, tmp); tmp.applyMatrix4(mesh.matrixWorld); return [k, tmp.y, tmp.z]; }); pts.sort((a, b) => a[1] - b[1]); const lo = pts[0]; const cnt = pts.filter((q) => q[1] < 0.006).length; out.push([i, +lo[1].toFixed(3), +lo[2].toFixed(3), lo[0], cnt, +(((p.phase / (2 * Math.PI)) % 1 + 1) % 1).toFixed(3)]); }
  const rig = p.model.rig; const w = (b) => { const v = new V(); b.getWorldPosition(v); return v; };
  const hl = w(rig.hips), kl = w(rig.knL), al = w(rig.anL);
  return { rows: out, thigh: kl.distanceTo(w(rig.thL)), shin: kl.distanceTo(al), hipToTh: w(rig.thL).distanceTo(hl) };
});
console.log('cols: frame lowY lowZ vtx nContact phase'); for (const r2 of r.rows) console.log(r2.join('  ')); console.log(r.thigh, r.shin, r.hipToTh);
await browser.close(); await server.close();

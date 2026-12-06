import puppeteer from 'puppeteer-core'; import { preview } from 'vite';
const SEED = +process.argv[2] || 1; const SECS = +process.argv[3] || 120;
const server = await preview({ root: process.cwd(), preview: { port: 4194, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 640, height: 360 } });
const page = await browser.newPage(); page.on('pageerror', e => console.log('PE', e.message));
await page.evaluateOnNewDocument((seed) => { let a = seed >>> 0; Math.random = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }, SEED);
await page.goto('http://127.0.0.1:4194/?debug=1'); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
const r = await page.evaluate((SECS) => {
  const g = window.__game, T = g.tools; g.manual = true; g.startNewGame(); g.god = true; g.sky.frozen = true; g.setWeather('clear');
  g.player.vehicle && g.exitVehicle(true); g.placePlayerAt(-160, -80); g.heat = 0; g.advance(8, 1 / 30);
  const hist = new Map(); const out = { checks: 0, viol: [] };
  for (let i = 0; i < SECS * 30; i++) {
    g.advance(1 / 30, 1 / 30);
    for (const A of g.vehicles) {
      const t = A.tag; if (A.destroyed || A.team !== 'civ' || !t || t.dx === undefined) continue;
      const icx = T.lineCoord(t.tix), icz = T.lineCoord(t.tiz); const gapC = (icx - A.x) * t.dx + (icz - A.z) * t.dz; const axis = t.dx !== 0 ? 0 : 1;
      let h = hist.get(A); if (!h) { h = { last: undefined, tr: [] }; hist.set(A, h); }
      h.tr.push({ t: +T.sigClock().toFixed(2), gap: +(gapC - 10.4).toFixed(1), fs: +A.fs.toFixed(1), sig: T.signalFor(axis), ix: t.tix, iz: t.tiz }); if (h.tr.length > 150) h.tr.shift();
      if (h.last !== undefined && h.last > 10.4 && gapC <= 10.4 && gapC > 6 && A.speed > 2.5) {
        out.checks++;
        if (T.signalFor(axis) === 'r') out.viol.push({ simT: +T.sigClock().toFixed(1), speed: +A.speed.toFixed(1), kind: A.kind, x: Math.round(A.x), z: Math.round(A.z), axis, trace: h.tr.filter((_, k) => k % 6 === 0).slice(-12), tag: { cap: t.cap, stuck: t.stuck } });
      }
      h.last = gapC;
    }
  }
  return out;
}, SECS);
console.log(JSON.stringify({ seed: SEED, checks: r.checks, violations: r.viol.length }));
for (const v of r.viol) console.log(JSON.stringify(v));
await browser.close(); await server.close();

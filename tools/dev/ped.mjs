import puppeteer from 'puppeteer-core'; import { preview } from 'vite';
const server = await preview({ root: process.cwd(), preview: { port: 4193, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 640, height: 360 } });
const page = await browser.newPage(); page.on('pageerror', e => console.log('PE', e.message));
await page.goto('http://127.0.0.1:4193/?debug=1'); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
const r = await page.evaluate(() => { const g = window.__game; const out = []; const seen = new Set();
  for (const [x, z] of [[-249, -46.7], [-249, -38.8]]) { const bi = Math.floor((x + 640) / 80), bj = Math.floor((z + 640) / 80);
    for (const l of [g.city.colliders[bi * g.tools.NBLOCKS + bj]]) for (const a of l) { if (seen.has(a)) continue; seen.add(a); if (x > a.minX - 2 && x < a.maxX + 2 && z > a.minZ - 2 && z < a.maxZ + 2) out.push({ x, z, a: [a.minX, a.maxX, a.minZ, a.maxZ, a.h, !!a.thin].map((v) => typeof v === 'number' ? +v.toFixed(2) : v) }); } }
  out.push({ L5: g.tools.lineCoord(5), L7: g.tools.lineCoord(7), L8: g.tools.lineCoord(8), NB: g.tools.NBLOCKS }); return out; });
console.log(r.map(x => JSON.stringify(x)).join('\n')); await browser.close(); await server.close();

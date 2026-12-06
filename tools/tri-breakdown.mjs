// Where do the triangles of one Medium frame come from?  node tools/tri-breakdown.mjs [quality]
// Hooks onBeforeRender of every mesh, attributes the triangles drawn between two hooks to the earlier mesh (shadow pass included), groups by name / material / geometry size.
// Software rendering (SwiftShader) is fine for this: triangle / draw counts are real three.js counts, FPS is not measured.
import puppeteer from 'puppeteer-core';
import { preview } from 'vite';
import fs from 'node:fs';
const quality = process.argv[2] || 'medium';
const CHROME = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p));
const server = await preview({ root: process.cwd(), preview: { port: 4190, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], defaultViewport: { width: 1280, height: 720 } });
const page = await browser.newPage();
await page.evaluateOnNewDocument((q) => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: q, post: true, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: false })); } catch {} }, quality);
await page.goto('http://127.0.0.1:4190/?debug=1'); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 240000 });
await page.evaluate(() => { const g = window.__game; g.startNewGame(); g.god = true; g.setTimeOfDay(21.5); g.setWeather('clear'); g.sky.frozen = true; g.placePlayerAt(-160, -80); g.camYaw = 0.4; g.advance(4); });
await new Promise((r) => setTimeout(r, 1500));
const res = await page.evaluate(() => {
  const g = window.__game, info = g.renderer.info; info.autoReset = false;
  const acc = new Map(); let last = 0, lastObj = null, lastCalls = 0, pre = -1; const callsBy = new Map();
  const metas = new Map();
  g.scene.traverse((o) => { if (!o.isMesh && !o.isLine && !o.isPoints) return;
    const geo = o.geometry; const tri = geo ? (geo.index ? geo.index.count : geo.attributes.position.count) / 3 : 0;
    const path = []; for (let p = o; p && p !== g.scene; p = p.parent) path.push(p.name || p.type); 
    metas.set(o, { key: (path.slice(0, 3).join('<') || 'mesh') + ' | ' + (Array.isArray(o.material) ? 'multi' : o.material?.name || o.material?.type) + ' | tri/inst ' + Math.round(tri) + (o.isInstancedMesh ? ' | instanced' : ''), perInst: tri, inst: o.isInstancedMesh });
    const prev = o.onBeforeRender; o.onBeforeRender = function (...a) { const t = info.render.triangles, c = info.render.calls; if (!lastObj && pre < 0) pre = t; if (lastObj) { acc.set(lastObj, (acc.get(lastObj) || 0) + t - last); callsBy.set(lastObj, (callsBy.get(lastObj) || 0) + c - lastCalls); } last = t; lastCalls = c; lastObj = this; if (prev) prev.apply(this, a); };
  });
  info.reset(); g.render();
  if (lastObj) { acc.set(lastObj, (acc.get(lastObj) || 0) + info.render.triangles - last); callsBy.set(lastObj, (callsBy.get(lastObj) || 0) + info.render.calls - lastCalls); }
  const groups = new Map(); for (const [o, t] of acc) { const m = metas.get(o); const k = m?.key || '?'; const e = groups.get(k) || { key: k, tris: 0, calls: 0, meshes: 0 }; e.tris += t; e.calls += callsBy.get(o) || 0; e.meshes++; groups.set(k, e); }
  return { pre, total: info.render.triangles, calls: info.render.calls, top: [...groups.values()].sort((a, b) => b.tris - a.tris).slice(0, 400) };
});
console.log(quality, 'total tris', res.total, 'calls', res.calls, 'drawn before the first hooked mesh:', res.pre);
for (const r of res.top) console.log(String(r.tris).padStart(9), String(r.calls).padStart(5), 'meshes', String(r.meshes).padStart(3), r.key.slice(0, 150));
await browser.close(); await server.close();

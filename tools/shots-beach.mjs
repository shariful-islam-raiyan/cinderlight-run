// Realism-pass stills that do not exist in the older shot tools: the beach / Pier Nine view and an NPC outfit line-up.
//   node tools/shots-beach.mjs [outdir] [quality]      (needs a built dist/ and Chrome; run it inside the v4 project copy to get the "before" beach image)
// Uses only window.__game (debug build). Headless SwiftShader is fine - these are stills, not FPS evidence.
import puppeteer from 'puppeteer-core';
import { preview } from 'vite';
import fs from 'node:fs';
const out = process.argv[2] || 'screenshots/realism-pass';
const quality = process.argv[3] || 'high';
const CHROME = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p));
fs.mkdirSync(out, { recursive: true });
let port = 4300 + Math.floor(Math.random() * 300); if (port === 4045 || port === 6000) port++;
const server = await preview({ root: process.cwd(), preview: { port, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], defaultViewport: { width: 1280, height: 720 } });
const page = await browser.newPage(); const errs = [];
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push('PE ' + e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.evaluateOnNewDocument((q) => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: q, post: true, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: false })); } catch {} }, quality);
await page.goto(`http://127.0.0.1:${port}/?debug=1`); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 240000 });
await page.evaluate(() => { const g = window.__game; g.manual = true; g.startNewGame(); g.god = true; let n = 0; while (g.state === 'dialogue' && n++ < 20) g.ui.nextLine(); g.settings.cutscenes = false; g.advance(0.5); });
const run = (code) => page.evaluate(new Function(code));
const W = (h) => `const g=window.__game; g.setTimeOfDay(${h}); g.setWeather('clear'); g.sky.frozen=true; g.player.vehicle&&g.exitVehicle(true); g.player.setWeapon(null); g.police.reset?.(); g.heat=0; `;
async function shot(name, code) { await run(code); await page.evaluate(() => window.__game.render()); await sleep(500); await page.screenshot({ path: `${out}/${name}.png` }); console.log('shot', name); }
// 1. beach / Pier Nine, golden hour, third-person camera looking along the shore
await shot('beach_day', W(17.9) + 'g.placePlayerAt(-100,664); g.player.yaw=0; g.camYaw=0; g.camPitch=0.1; g.advance(3);');
// 2. the ambient pedestrians that spawned around Pier Nine after a while (the v5 spawn picks beach outfits there)
await shot('beach_peds', W(17.4) + 'g.placePlayerAt(-40,470); g.camYaw=2.6; g.camPitch=0.12; g.advance(40,1/20);');
console.log('actors near the pier (total / beach-style tank+shorts / worker):', JSON.stringify(await page.evaluate(() => { const g = window.__game; const A = g.actors.filter((a) => a !== g.player && a.team === 'civ' && Math.hypot(a.x + 40, a.z - 470) < 220); return [A.length, A.filter((a) => a.outfit?.bottom === 'shorts').length, A.filter((a) => a.outfit?.top === 'worker').length]; })));
// 3. outfit line-up (staged, standing still, free camera): casual / runner / office / beach / worker / police / SWAT / gangster / smuggler / dockhand
if (!process.env.NOLINEUP) {
  const info = await page.evaluate(() => {
    const g = window.__game; g.advance(0.2);
    const L = [
      { shirt: 0xc0392b, pants: 0x20262e, skin: 0xd9a273, hair: 0x2a1f18, top: 'hoodie', hairStyle: 'short', build: 'avg', sleeves: 'long' },
      { shirt: 0x2e86c1, pants: 0x20262e, skin: 0xe8b88a, hair: 0x111111, top: 'tee', bottom: 'shorts', hairStyle: 'bun', build: 'slim', sleeves: 'short', shoes: 0xe8e8e8 },
      { shirt: 0x34495e, pants: 0x1c2833, skin: 0xa8744f, hair: 0x111111, top: 'coat', hairStyle: 'bald', build: 'avg', sleeves: 'long', glasses: true, shoes: 0x15161a },
      { shirt: 0xe84393, pants: 0xe67e22, skin: 0xf1c7a1, hair: 0x6b4a2a, top: 'tank', bottom: 'shorts', hairStyle: 'long', build: 'slim', sleeves: 'short' },
      { shirt: 0xe8661c, pants: 0x34495e, skin: 0xe8b88a, hair: 0x6b4a2a, top: 'worker', hairStyle: 'hardhat', accent: 0xf2c21b, build: 'broad', sleeves: 'long', shoes: 0x3a2a1a },
      { shirt: 0x6a8fd8, pants: 0x14213d, skin: 0xe8b88a, hair: 0x222222, top: 'uniform', hairStyle: 'cap', accent: 0x1d3a6e, build: 'avg' },
      { shirt: 0x1d2330, pants: 0x151a24, skin: 0xd9a273, hair: 0x111111, top: 'armor', hairStyle: 'helmet', accent: 0x0c0f16, build: 'broad', shoes: 0x0e0f12 },
      { shirt: 0x6b1f2a, pants: 0x14161c, skin: 0xa8744f, hair: 0x111111, top: 'jacket', hairStyle: 'bald', build: 'broad', sleeves: 'long', shoes: 0x15161a, glasses: true },
      { shirt: 0x2e5a3a, pants: 0x3a3226, skin: 0xd9a273, hair: 0x2a1f18, top: 'hoodie', hairStyle: 'cap', build: 'avg', shoes: 0x2a2a2a },
      { shirt: 0xe8e8ee, pants: 0x20242c, skin: 0xf1c7a1, hair: 0x111111, top: 'vest', hairStyle: 'mohawk', build: 'broad', sleeves: 'short' },
    ];
    const cx = -150, cz = -420; g.placePlayerAt(cx + 8, cz + 30); const acts = [];
    L.forEach((o, i) => { const a = g.spawnActor('ped', 'civ', o, cx + (i - 4.5) * 1.05, cz, 40); a.yaw = Math.PI; a.walkSpeed = 0; a.tag = undefined; acts.push(a); });
    return { cx, cz, n: acts.length };
  });
  console.log('line-up', JSON.stringify(info));
  await shot('outfit_lineup', W(16.2) + `const a=g.actors.filter((x)=>x!==g.player).slice(-10); a.forEach((x,i)=>{x.x=-150+(i-4.5)*1.05; x.z=-420; x.yaw=Math.PI; x.vx=0; x.vz=0; x.walkSpeed=0;}); g.camera.position.set(-150,1.55,-420+7.6); g.camera.lookAt(-150,1.15,-420); g.camera.fov=34; g.camera.updateProjectionMatrix(); g.render();`);
}
console.log('errors:', errs.slice(0, 5)); await browser.close(); await server.close();

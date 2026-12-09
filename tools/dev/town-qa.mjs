// Town-design QA captures: district streets, civic landmarks, beach/sea aerials, minimap.
// Usage: node tools/dev/town-qa.mjs <outdir>   (needs a prior `npm run build`)
import puppeteer from 'puppeteer-core'; import { preview } from 'vite'; import fs from 'node:fs';
const out = process.argv[2] || 'screenshots/town'; fs.mkdirSync(out, { recursive: true });
const chrome = process.env.CHROME_PATH || '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const server = await preview({ root: process.cwd(), preview: { port: 4198, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', protocolTimeout: 900000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], defaultViewport: { width: 1280, height: 720 } });
const page = await browser.newPage(); const errs = [];
page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: 'medium', post: true, sens: 1, music: 0, sfx: 0, fps: true, weather: 'clear', cutscenes: false })); } catch {} });
await page.goto('http://127.0.0.1:4198/?debug=1');
await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
// player-name entry at New Game (typed name proves HUD/dialogue substitution)
await page.click('#b-new'); await page.waitForSelector('#pname');
await page.type('#pname', 'Nova'); await new Promise(r => setTimeout(r, 350));
await page.screenshot({ path: `${out}/00-name-entry.png` }); console.log('00-name-entry');
await page.click('#b-start');
await page.evaluate(() => {
  const g = window.__game; g.manual = true; g.god = true;
  let n = 0; while (g.state === 'dialogue' && n++ < 30) g.ui.nextLine();
  g.settings.cutscenes = false; g.setTimeOfDay(15.5); g.sky.frozen = true; g.setWeather('clear');
  g.player.vehicle && g.exitVehicle(true); g.advance(0.5, 1 / 30);
});
const shot = async n => { await new Promise(r => setTimeout(r, 350)); await page.screenshot({ path: `${out}/${n}.png` }); console.log(n); };
// street view: yaw 0 = looking south (+z), PI = north, PI/2 = east
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const street = async (name, x, z, yaw, pitch = 0.2) => { if (ONLY && !ONLY.some(o => name.startsWith(o))) return;
  await page.evaluate((x, z, yaw, pitch) => { const g = window.__game; g.placePlayerAt(x, z); g.player.yaw = yaw; g.camYaw = yaw; g.camPitch = pitch; g.advance(1.4, 1 / 30); g.render(); }, x, z, yaw, pitch);
  await shot(name);
};
await street('01-downtown-glass-mile', 0, -40, 0.7, 0.28);
await street('02-oldtown-lowrail', -240, -116, Math.PI, 0.15);
await street('03-beach-boardwalk-sea', -70, 690, 0.55, 0.14);
await street('04-port-ironbell', 362, 160, Math.PI / 2, 0.2);
await street('05-residential-marlowe', 232, -400, Math.PI - 0.55, 0.2);
await street('06-hospital', 6, -110, Math.PI - 0.38, 0.2);
await street('07-university', -40, -476, Math.PI, 0.2);
await street('08-food-street', -322, -40, Math.PI / 2, 0.14);
await street('09-market', -360, 84, Math.PI, 0.2);
await street('10-police-station', -40, 4, Math.PI, 0.2);
await street('11-park-oasis', -120, 572, Math.PI, 0.18);
await street('12-terminal-skyhook', 520, -476, Math.PI, 0.24);
await page.evaluate(() => { const g = window.__game; g.setTimeOfDay(22); g.placePlayerAt(0, 40); g.camYaw = 0.6; g.camPitch = 0.24; g.advance(1.6, 1 / 30); g.render(); });
await shot('13-night-downtown-neon');
await page.evaluate(() => { const g = window.__game; g.setTimeOfDay(15.5); g.advance(0.6, 1 / 30); });
// minimap close-up (north-up) near the hospital so civic icons + district labels show
await page.evaluate(() => { const g = window.__game; g.placePlayerAt(40, -160); g.camYaw = Math.PI; g.camPitch = 0.2; g.advance(1.2, 1 / 30); g.render(); });
await new Promise(r => setTimeout(r, 350));
await page.screenshot({ path: `${out}/14-minimap-labels.png`, clip: { x: 0, y: 440, width: 290, height: 280 } });
console.log('14-minimap-labels');
// aerials: island + ocean all around, then beach/coastline/boardwalk
const aerial = async (name, cx, cy, cz, tx, ty, tz, fov) => {
  await page.evaluate((cx, cy, cz, tx, ty, tz, fov) => {
    const g = window.__game, V = g.camera.position.constructor;
    g.placePlayerAt(0, 560); g.advance(0.8, 1 / 30);
    if (g.scene?.fog) { g.scene.fog.near = 4000; g.scene.fog.far = 9000; }
    g.camera.position.set(cx, cy, cz); g.camera.lookAt(new V(tx, ty, tz));
    g.camera.fov = fov; g.camera.far = 9000; g.camera.updateProjectionMatrix(); g.render();
  }, cx, cy, cz, tx, ty, tz, fov);
  await shot(name);
};
await aerial('15-aerial-island-ocean', 0, 980, 1620, 0, 0, 60, 52);
await aerial('16-aerial-beach-coast', -560, 300, 1230, 60, 0, 640, 50);
// user-uploaded models in game
await street('18-people-crowd-market', -360, 76, Math.PI, 0.16);
await street('19-gt-coupe-garage', -492, -476, Math.PI - 0.35, 0.18);
await street('20-city-model-university', -8, -482, Math.PI, 0.2);
const modelReport = await page.evaluate(() => window.__game.city.userModelReport);
console.log('USER-MODELS', JSON.stringify(modelReport));
for (const [name, shotName] of [['paramount','21-paramount-cinema'],['clinic','22-clinic'],['neighbourhood-house','23-neighbourhood-house']]) {
  const line = modelReport.find(l => l.startsWith(name + ': placed at'));
  if (!line) continue;
  const [, xs, zs] = line.match(/placed at (-?\d+),(-?\d+)/);
  await street(shotName, Number(xs) - 20, Number(zs) + 36, Math.PI - 0.5, 0.22);
}
// dialogue/subtitle name substitution + HUD name
await page.evaluate(() => { const g = window.__game; g.placePlayerAt(-394, -314); g.camYaw = 2.4; g.camPitch = 0.25; g.advance(0.8, 1 / 30);
  g.ui.showDialogue([['Juno', 'Ryan! Garage, now.'], ['Ryan', "I'm walking, Juno."]], '1.1 Cold Start', () => {}); g.advance(1.2, 1 / 30); g.render(); });
await shot('17-player-name-dialogue');
await page.evaluate(() => { const g = window.__game; let n = 0; while (g.state === 'dialogue' && n++ < 5) g.ui.nextLine(); });
// old-save compatibility: a pre-name save (no playerName field) must load as Alex
await page.evaluate(() => localStorage.setItem('cinderlight-run-save-v1', JSON.stringify({ v: 1, completed: ['1.1'], money: 900, weapons: [], playTime: 60, kills: 2 })));
await page.reload(); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
const compat = await page.evaluate(() => ({ playerName: window.__game.playerName, continueLabel: document.querySelector('#b-cont')?.textContent ?? null }));
console.log('OLD-SAVE-COMPAT', JSON.stringify(compat));
const info = await page.evaluate(() => {
  const g = window.__game;
  return { playerName: g.playerName, state: g.state, district: g.districtName, buildings: g.city.buildingCount, triCount: Math.round(g.city.triCount), detailBatches: g.city.detail.length, colliders: g.city.colliders.reduce((a, l) => a + l.length, 0) };
});
console.log('INFO', JSON.stringify(info)); console.log('ERRORS', JSON.stringify(errs));
await browser.close(); await server.close();

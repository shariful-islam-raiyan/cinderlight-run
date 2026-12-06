// Master hero screenshots (real game camera unless noted).  node tools/shots-master.mjs [outdir] [quality]
// Needs a built dist/ and Chrome (headless SwiftShader is fine - these are stills, not FPS evidence).
import puppeteer from 'puppeteer-core';
import { preview } from 'vite';
import fs from 'node:fs';
const out = process.argv[2] || 'screenshots/master';
const quality = process.argv[3] || 'high';
const CHROME = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p));
fs.mkdirSync(out, { recursive: true });
const server = await preview({ root: process.cwd(), preview: { port: 4186, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], defaultViewport: { width: 1280, height: 720 } });
const page = await browser.newPage(); const errs = [];
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push('PE ' + e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.evaluateOnNewDocument((q) => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: q, post: true, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: false })); } catch {} }, quality);
await page.goto('http://127.0.0.1:4186/?debug=1'); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
await sleep(2500); await page.screenshot({ path: `${out}/00_menu.png` }); console.log('shot 00_menu');
await page.evaluate(() => { const g = window.__game; g.manual = true; g.startNewGame(); g.god = true; let n = 0; while (g.state === 'dialogue' && n++ < 20) g.ui.nextLine(); g.settings.cutscenes = false; g.advance(0.5); });
const W = (h, w) => `const g=window.__game; if(g.setTimeOfDay) g.setTimeOfDay(${h}); else g.sky.hour=${h}; if(g.setWeather) g.setWeather('${w}'); g.sky.frozen=true; for(const k of ["KeyW","KeyA","KeyS","KeyD","ShiftLeft","Space"]) g.input.down.delete(k); g.input.rmb=false; g.input.lmb=false;`;
const FOOT = 'g.player.vehicle&&g.exitVehicle(true); g.player.setWeapon(null); g.police.reset?.(); g.heat=0; ';
async function shot(name, code) {
  await page.evaluate(new Function(code)); await page.evaluate(() => window.__game.render()); await sleep(400);
  await page.screenshot({ path: `${out}/${name}.png` }); console.log('shot', name);
}
await shot('01_day', W(13, 'clear') + FOOT + 'g.placePlayerAt(-470,-470); g.camYaw=2.3; g.camPitch=0.25; g.advance(3);');
await shot('02_sunset', W(18.4, 'clear') + FOOT + 'g.placePlayerAt(240,-20); g.camYaw=0.5; g.camPitch=0.12; g.advance(3);');
await shot('03_night', W(22, 'clear') + FOOT + 'g.placePlayerAt(-470,-470); g.camYaw=2.3; g.camPitch=0.25; g.advance(3);');
await shot('04_rain', W(21.5, 'rain') + FOOT + 'g.placePlayerAt(-160,-80); g.camYaw=0.4; g.camPitch=0.2; g.advance(6);');
await shot('05_walk', W(17.5, 'clear') + FOOT + 'g.placePlayerAt(-400,-560); g.player.yaw=0; g.camYaw=0; g.camPitch=0.18; g.input.down.add("KeyW"); g.player.walkOnly=1; g.advance(2.2,1/60);');
await shot('06_run', W(17.5, 'clear') + FOOT + 'g.placePlayerAt(-400,-560); g.player.walkOnly=0; g.camYaw=0; g.camPitch=0.18; g.input.down.add("KeyW"); g.input.down.add("ShiftLeft"); g.advance(2.4,1/60);');
await shot('07_aim', W(18.2, 'clear') + FOOT + 'g.save.weapons=["pistol","smg"]; g.player.setWeapon("smg"); g.placePlayerAt(-400,-560); g.camYaw=0.4; g.input.rmb=true; g.advance(1.2,1/60);');
await shot('08_shoot', W(21.8, 'clear') + FOOT + 'g.save.weapons=["pistol","smg"]; g.player.setWeapon("pistol"); g.placePlayerAt(-400,-560); g.camYaw=0.4; g.input.rmb=true; g.advance(0.8,1/60); g.input.lmb=true; g.fireCd=0; g.advance(0.12,1/60);');
// enter / drive / exit through the real game camera
const CARSPOT = 'for(const v of [...g.vehicles]) if(Math.hypot(v.x+160,v.z+80)<45&&!v.tag?.keep){v.x+=900;v.z+=900;} const v=g.spawnVehicle("sports",0x2255ff,-160,-80,0.0,"mission"); v.mission=true; v.tag={keep:true,noEnter:false}; v.ctrl.hand=true; g.advance(0.3,1/60); g.player.x=v.x+2.6; g.player.z=v.z+0.4; g.player.yaw=-1.57; g.camYaw=1.57; window.__tv=v;';
await shot('09_enter_car', W(18.2, 'clear') + FOOT + 'g.placePlayerAt(-160,-80); ' + CARSPOT + 'g.enterVehicle(window.__tv); g.advance(0.55,1/60);');
await shot('10_drive', W(18.6, 'clear') + 'g.advance(2.2,1/60); const tv=window.__tv; for(const v of [...g.vehicles]) if(v!==tv && Math.abs(v.x-tv.x)<30 && v.z>tv.z-20 && v.z<tv.z+260 && !v.tag?.keep){v.x+=900;v.z+=900;} tv.ctrl.hand=false; tv.hp=tv.maxHp; g.input.down.add("KeyW"); g.advance(3.6,1/60); g.input.down.delete("KeyW");');
await shot('11_exit_car', W(18.6, 'clear') + 'const c=window.__tv; c.fs=0; c.vx=0; c.vz=0; c.ctrl.hand=true; g.advance(1.5,1/60); g.input.pressed.add("KeyE"); g.advance(0.7,1/60);');
// NPC crossing: find a pedestrian waiting at a kerb, then film that junction from the street while they cross and traffic holds
await page.evaluate(new Function(W(16.5, 'clear') + FOOT + `g.placePlayerAt(-400,-300); g.advance(10,1/30);
  window.__J=null; for(let k=0;k<400&&!window.__J;k++){ g.advance(0.5,1/30); const w=g.peds.peds.find((a)=>!a.dead&&a.tag.cross>=0&&!a.tag.go&&(a.tag.waitT||0)>0.8&&Math.hypot(a.x-g.player.x,a.z-g.player.z)<140&&Math.abs(a.x)<560&&Math.abs(a.z)<560); if(w){ const T=g.tools; window.__J={x:T.lineCoord(w.tag.cx), z:T.lineCoord(w.tag.cz)}; } }
  const J=window.__J; g.placePlayerAt(J.x+9.6, J.z+24); g.player.yaw=Math.PI; g.camYaw=Math.PI; g.camPitch=0.2; for(let k=0;k<30;k++){ g.advance(0.25,1/30); const c=g.peds.peds.filter((a)=>!a.dead&&a.tag.go&&a.tag.cross>=0&&Math.hypot(a.x-J.x,a.z-J.z)<12).length; if(c>=2) break; }`));
await page.evaluate(() => window.__game.render()); await sleep(400); await page.screenshot({ path: `${out}/12_npc_crossing.png` }); console.log('shot 12_npc_crossing');
// police chase: 4 stars, the real game camera (cruisers ahead / roadblock) + a wide chase camera (harness only) that shows the pursuers behind
await page.evaluate(new Function(W(19.0, 'clear') + `g.player.vehicle&&g.exitVehicle(true); g.police.reset?.(); for(const v of [...g.vehicles]) g.removeVehicle(v); g.placePlayerAt(-3.6,-600); const car=g.ensurePlayerCar('sports',0x2255ff); car.x=-3.6; car.z=-600; car.heading=0; car.fs=0; g.enterVehicle(car); g.advance(2.5,1/30); window.__tv=car; g.camYaw=0; g.setHeat(4); g.advance(6,1/30);
  window.__ap=(g,c,xT,hT,spd,k)=>{ const ang=(a)=>{while(a>Math.PI)a-=2*Math.PI;while(a<-Math.PI)a+=2*Math.PI;return a}; const hd=hT+Math.max(-0.4,Math.min(0.4,-(c.x-xT)*0.14)); const err=ang(hd-c.heading); const duty=Math.min(1,Math.abs(err)/0.25); const on=((k*0.6180339)%1)<duty; g.input.down.delete("KeyA"); g.input.down.delete("KeyD"); if(on&&err>0.02) g.input.down.add("KeyA"); else if(on&&err<-0.02) g.input.down.add("KeyD"); if(c.speed<spd) g.input.down.add("KeyW"); else g.input.down.delete("KeyW"); };
  for(let k=0;k<3000;k++){ car.hp=car.maxHp; window.__ap(g,car,-3.6+2.4*Math.sin(k/60*0.55),0,21,k); g.advance(1/60,1/60); if(k>330&&k%10===0&&car.speed>14&&g.police.cars.some((c)=>!c.destroyed&&!c.tag?.roadblock&&!c.tag?.dismounted&&Math.hypot(c.x-car.x,c.z-car.z)<30)) break; }`));
await page.evaluate(() => window.__game.render()); await sleep(400); await page.screenshot({ path: `${out}/13_police_chase.png` }); console.log('shot 13_police_chase');
await page.evaluate(() => { const g = window.__game, c = window.__tv, V = g.camera.position.constructor; const fx = Math.sin(c.heading), fz = Math.cos(c.heading); g.camera.position.set(c.x - fx * 21 + fz * 3, 8.5, c.z - fz * 21 - fx * 3); g.camera.lookAt(new V(c.x + fx * 6, 1.2, c.z + fz * 6)); g.camera.fov = 62; g.camera.updateProjectionMatrix(); g.render(); });
await sleep(400); await page.screenshot({ path: `${out}/13b_police_chase_wide.png` }); console.log('shot 13b_police_chase_wide');
await page.evaluate(() => { const g = window.__game; for (const k of ['KeyW', 'KeyA', 'KeyD']) g.input.down.delete(k); g.police.reset?.(); g.heat = 0; g.player.vehicle && g.exitVehicle(true); g.camera.fov = 65; g.camera.updateProjectionMatrix(); });
// cutscene (real cinema director, mission 1.1 intro), HUD/minimap, chapter-1 mission, late mission
await shot('14_cutscene', W(19.2, 'clear') + FOOT + 'g.missions.abort?.(); g.settings.cutscenes=true; g.save.completed=[]; g.missions.startFromMenu("1.1"); g.advance(2,1/30); if(g.state==="dialogue") g.ui.nextLine(); g.advance(1.5,1/30);');
await shot('15_hud_minimap', W(20.5, 'clear') + 'g.settings.cutscenes=false; let n=0; while(g.state==="dialogue"&&n++<14) g.ui.nextLine(); g.missions.abort?.(); g.setState("playing"); g.placePlayerAt(-160,-80); const v=g.ensurePlayerCar("coupe",0xd4ac0d); g.enterVehicle(v); g.camYaw=v.heading; g.advance(5,1/60);');
await shot('16_ch1_mission', W(21, 'clear') + FOOT + 'g.missions.abort?.(); g.save.completed=["1.1"]; g.missions.startFromMenu("1.2"); let n=0; while(g.state==="dialogue"&&n++<12) g.ui.nextLine(); g.advance(4,1/30);');
await shot('17_late_mission', W(23.5, 'rain') + FOOT + 'g.missions.abort?.(); g.save.completed=Array.from({length:27},(_,i)=>(Math.floor(i/3)+1)+"."+(i%3+1)); g.missions.startFromMenu("10.1"); let n=0; while(g.state==="dialogue"&&n++<12) g.ui.nextLine(); g.advance(4,1/30);');
console.log('errors:', errs.slice(0, 5));
await browser.close(); await server.close();

// Evidence harness: node tools/evidence.mjs <scenario|all> [outdir]
// Steps the game by hand (g.manual=true), records metrics + frame sequences. Software GL (SwiftShader): metrics are geometry/logic, not GPU speed.
import puppeteer from 'puppeteer-core';
import { preview } from 'vite';
import fs from 'node:fs';
const which = process.argv[2] || 'all'; const out = process.argv[3] || 'screenshots/master/seq';
const CHROME = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p));
fs.mkdirSync(out, { recursive: true });
const server = await preview({ root: process.cwd(), preview: { port: 4191, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], defaultViewport: { width: 960, height: 540 } });
const page = await browser.newPage(); const errs = [];
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push('PE ' + e.message));
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: 'medium', post: true, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: true })); } catch {} });
await page.goto('http://127.0.0.1:4191/?debug=1'); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
await page.evaluate(() => { const g = window.__game; g.manual = true; g.startNewGame(); g.god = true; g.sky.frozen = true; g.setTimeOfDay ? g.setTimeOfDay(13) : (g.sky.hour = 13); g.setWeather && g.setWeather('clear'); g.missions.abort?.(); let n = 0; while (g.state === 'dialogue' && n++ < 20) g.ui.nextLine(); g.settings.cutscenes = false; g.advance(0.5); });
const results = {};
// helper installed in page: sampling of feet, hips, hands
await page.evaluate(() => {
  const THREE_V = window.__game.camera.position.constructor;
  window.__ev = {
    foot(a, side) { const bone = side > 0 ? a.model.rig.knL : a.model.rig.knR; const v = new THREE_V(0, -0.5, 0.03); bone.localToWorld(v); return v; },
    hand(a, side) { const bone = side > 0 ? a.model.rig.handL : a.model.rig.handR; const v = new THREE_V(0, 0, 0); bone.localToWorld(v); return v; },
    wp(o) { const v = new THREE_V(); o.getWorldPosition(v); return v; },
  };
});
async function snap(name) { await page.evaluate(() => window.__game.render()); await page.screenshot({ path: `${out}/${name}.png` }); }
const R = (v) => Math.round(v * 1000) / 1000;
async function footMetrics(label, setup, keys, secs, opts = {}) {
  const r = await page.evaluate(({ setup, keys, secs, opts }) => {
    const g = window.__game, p = g.player, E = window.__ev; new Function('g', setup)(g);
    for (const k of keys) g.input.down.add(k); if (opts.rmb) g.input.rmb = true;
    g.advance(0.6, 1 / 60); // settle into gait
    const N = Math.round(secs * 60); const prev = { L: null, R: null }; const slide = []; let minY = 9, kneeMin = 9, kneeMax = -9, elMin = 9, elMax = -9, hipMin = 9, hipMax = -9, spd = 0, bodyStep = [];
    let lastBody = null;
    for (let i = 0; i < N; i++) {
      g.advance(1 / 60, 1 / 60); spd += p.animSpeed;
      const fl = E.foot(p, 1), fr = E.foot(p, -1); minY = Math.min(minY, fl.y, fr.y);
      for (const [k, f] of [['L', fl], ['R', fr]]) { const pv = prev[k]; if (pv && f.y < 0.012) slide.push(Math.hypot(f.x - pv.x, f.z - pv.z) * 60); prev[k] = f.clone(); }
      const R = p.model.rig; kneeMin = Math.min(kneeMin, R.knL.rotation.x, R.knR.rotation.x); kneeMax = Math.max(kneeMax, R.knL.rotation.x, R.knR.rotation.x);
      elMin = Math.min(elMin, R.shL.rotation.x, R.shR.rotation.x); elMax = Math.max(elMax, R.shL.rotation.x, R.shR.rotation.x);
      const hy = p.model.rig.hips.position.y; hipMin = Math.min(hipMin, hy); hipMax = Math.max(hipMax, hy);
      const bp = { x: p.x, z: p.z }; if (lastBody) bodyStep.push(Math.hypot(bp.x - lastBody.x, bp.z - lastBody.z) * 60); lastBody = bp;
    }
    for (const k of keys) g.input.down.delete(k); g.input.rmb = false;
    slide.sort((a, b) => a - b); const body = bodyStep.reduce((a, b) => a + b, 0) / Math.max(1, bodyStep.length);
    return { bodySpeed: body, contactFrames: slide.length, slideMean: slide.reduce((a, b) => a + b, 0) / Math.max(1, slide.length), slideP90: slide[Math.floor(slide.length * 0.9)] || 0, minFootY: minY, kneeRange: [kneeMin, kneeMax], armSwingRange: [elMin, elMax], hipBob: hipMax - hipMin };
  }, { setup, keys, secs, opts });
  const m = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Array.isArray(v) ? v.map(R) : R(v)]));
  m.slideRatio = R(m.slideMean / Math.max(0.1, m.bodySpeed)); results[label] = m; console.log(label, JSON.stringify(m));
}
const STREET = 'g.player.vehicle&&g.exitVehicle(true); g.placePlayerAt(-480,-470); g.camYaw=Math.PI; g.player.yaw=0; g.player.setWeapon(null);';
if (which === 'all' || which === 'foot') {
  await footMetrics('walk_speed_4.8', STREET.replace('placePlayerAt(-480,-470)', 'placePlayerAt(-400,-560)') + 'g.camYaw=0;', ['KeyW'], 3);
  await footMetrics('sprint_8.6', STREET.replace('placePlayerAt(-480,-470)', 'placePlayerAt(-400,-560)') + 'g.camYaw=0;', ['KeyW', 'ShiftLeft'], 3);
  await footMetrics('armed_walk', STREET.replace('placePlayerAt(-480,-470)', 'placePlayerAt(-400,-560)') + 'g.save.weapons=["pistol","smg"];g.player.setWeapon("pistol");g.camYaw=0;', ['KeyW'], 3, { rmb: true });
  await footMetrics('armed_backpedal', STREET.replace('placePlayerAt(-480,-470)', 'placePlayerAt(-400,-540)') + 'g.save.weapons=["pistol","smg"];g.player.setWeapon("pistol");g.camYaw=0;', ['KeyS'], 2.5, { rmb: true });
  await footMetrics('armed_strafe', STREET.replace('placePlayerAt(-480,-470)', 'placePlayerAt(-400,-540)') + 'g.save.weapons=["pistol","smg"];g.player.setWeapon("pistol");g.camYaw=0;', ['KeyD'], 2.5, { rmb: true });
}

if (which === 'all' || which === 'car') {
  const trials = await page.evaluate(() => {
    const g = window.__game, p = g.player, E = window.__ev; const V = g.camera.position.constructor; const res = [];
    const kinds = ['sedan', 'coupe', 'sports', 'van', 'police', 'truck', 'sedan', 'sports'];
    const base = [-160, -80];
    // clear traffic/peds near the test spot so only our own cars matter
    const run = (i, opt) => {
      g.player.vehicle && g.exitVehicle(true); g.placePlayerAt(base[0] - 30, base[1] - 30);
      for (const v of [...g.vehicles]) if (Math.hypot(v.x - base[0], v.z - base[1]) < 40 && !v.tag?.keep) { v.x = base[0] + 900; v.z = base[1] + 900; }
      const heading = [0, Math.PI / 2, Math.PI, -Math.PI / 2, 0.6, 2.2, -1.1, 3.9][i % 8]; const kind = opt.kind || kinds[i % kinds.length];
      const v = g.spawnVehicle(kind, 0x2255ff, base[0], base[1], heading, 'mission'); v.mission = true; v.tag = { keep: true, noEnter: false };
      v.ctrl.hand = true; const others = [];
      if (opt.block === 'driver' || opt.block === 'both') { const c = Math.cos(heading), s = Math.sin(heading); const o = g.spawnVehicle('sedan', 0xc0392b, base[0] + c * (v.width / 2 + 1.1), base[1] - s * (v.width / 2 + 1.1), heading, 'mission'); o.tag = { keep: true, noEnter: true }; o.ctrl.hand = true; others.push(o); }
      if (opt.block === 'both') { const c = Math.cos(heading), s = Math.sin(heading); const o = g.spawnVehicle('sedan', 0x1e8449, base[0] - c * (v.width / 2 + 1.1), base[1] + s * (v.width / 2 + 1.1), heading, 'mission'); o.tag = { keep: true, noEnter: true }; o.ctrl.hand = true; others.push(o); }
      g.advance(0.2, 1 / 60);
      const ang = opt.ang, dist = opt.dist; const px = v.x + Math.sin(ang) * dist, pz = v.z + Math.cos(ang) * dist;
      const r = g.city.collideCircle(px, pz, 0.5); p.x = r.x; p.z = r.z; p.y = 0; p.yaw = ang + Math.PI; p.dead = false;
      g.advance(0.1, 1 / 60);
      const rec = { i, kind, heading: +heading.toFixed(2), block: opt.block || 'none', ang: +ang.toFixed(2), dist: +dist.toFixed(1), fail: [] };
      const hipsPos = () => E.wp(p.model.rig.hips);
      let last = hipsPos(), popMax = 0, popAt = null; let lastCar = new V(v.x, 0, v.z); const step = () => { const was = !!p.seat; g.advance(1 / 60, 1 / 60); const h = hipsPos(); let d = h.distanceTo(last); if (was && p.seat) { d = h.clone().sub(last).sub(new V(v.x - lastCar.x, 0, v.z - lastCar.z)).length(); } if (d > popMax) { popMax = d; popAt = { mode: p.carAnim?.mode, seat: !!p.seat, wasSeat: was, spd: +v.speed.toFixed(1), tAnim: +(p.carAnim?.t ?? 0).toFixed(2) }; } last = h; lastCar = new V(v.x, 0, v.z); };
      // ---- enter
      g.enterVehicle(v); let t = 0, doorMax = 0; while (p.carAnim && t < 5) { step(); t += 1 / 60; doorMax = Math.max(doorMax, v.doorK[0], v.doorK[1]); }
      rec.enterT = +t.toFixed(2); rec.doorMax = +doorMax.toFixed(2);
      if (p.carAnim) rec.fail.push('enter anim never finished');
      if (p.seat !== v.model.seat) rec.fail.push('not seated'); if (p.vehicle !== v) rec.fail.push('vehicle not set');
      for (let k = 0; k < 90; k++) step(); // settle, doors close
      rec.doorsClosedAfterEnter = v.doorK[0] < 0.02 && v.doorK[1] < 0.02; if (!rec.doorsClosedAfterEnter) rec.fail.push('door still open after enter');
      // hands on wheel
      const wl = new V(), wr = new V(); v.model.steering.updateWorldMatrix(true, false); wl.set(0.15, 0, 0); wr.set(-0.15, 0, 0); v.model.steering.localToWorld(wl); v.model.steering.localToWorld(wr);
      rec.handGap = +Math.max(E.hand(p, 1).distanceTo(wl), E.hand(p, -1).distanceTo(wr)).toFixed(3); if (rec.handGap > 0.12) rec.fail.push("hand gap " + rec.handGap);
      const hs = E.wp(p.model.rig.hips).distanceTo(E.wp(v.model.seat)); rec.hipsToSeat = +hs.toFixed(3);
      // ---- drive a little then exit
      g.input.down.add('KeyW'); g.input.down.add('KeyA'); for (let k = 0; k < 60; k++) step(); g.input.down.delete('KeyW'); g.input.down.delete('KeyA'); for (let k = 0; k < 90; k++) step();
      rec.driveSpeed = +v.speed.toFixed(1);
      g.input.pressed.add('KeyE'); const e0 = popMax; t = 0; step(); let gotAnim = !!p.carAnim; while (p.carAnim && t < 5) { step(); t += 1 / 60; } rec.exitT = +t.toFixed(2); if (!gotAnim) rec.fail.push('exit anim did not start');
      for (let k = 0; k < 60; k++) step();
      rec.popMax = +popMax.toFixed(3); rec.popAt = popAt; if (popMax > 0.25) rec.fail.push('pop ' + popMax.toFixed(2));
      const px2 = p.x, pz2 = p.z; const hit = g.city.collideCircle(px2, pz2, 0.45).hit; if (hit) rec.fail.push('exit point inside a building');
      for (const o of g.vehicles) { if (o.destroyed) continue; const dx = px2 - o.x, dz = pz2 - o.z; const c = Math.cos(o.heading), s = Math.sin(o.heading); const lx = dx * c - dz * s, lz = dx * s + dz * c; if (Math.abs(lx) < o.width / 2 + 0.05 && Math.abs(lz) < o.length / 2 + 0.05) { rec.fail.push('exit point inside vehicle ' + o.kind); break; } }
      rec.exitDistFromCar = +Math.hypot(px2 - v.x, pz2 - v.z).toFixed(2); if (p.vehicle) rec.fail.push('still in vehicle'); if (p.seat) rec.fail.push('still parented to seat'); if (p.y > 0.05 || p.y < -0.05) rec.fail.push('y=' + p.y);
      rec.doorsClosedAfterExit = v.doorK[0] < 0.02 && v.doorK[1] < 0.02; if (!rec.doorsClosedAfterExit) rec.fail.push('door open after exit');
      rec.sitKAfter = +p.sitK.toFixed(2); if (p.sitK > 0.05) rec.fail.push('sit pose stuck');
      g.input.pressed.clear(); return rec;
    };
    const angs = [0, 0.8, 1.57, 2.4, 3.14, 3.9, 4.71, 5.5, 0.4, 1.2, 2.0, 2.8];
    let n = 0;
    for (let i = 0; i < 14; i++) res.push(run(n++, { ang: angs[i % angs.length], dist: 2 + (i % 4) * 0.8 }));
    for (let i = 0; i < 3; i++) res.push(run(n++, { ang: angs[(i * 4) % angs.length], dist: 2.5, block: 'driver', kind: 'sedan' }));
    for (let i = 0; i < 3; i++) res.push(run(n++, { ang: angs[(i * 3 + 1) % angs.length], dist: 2.5, block: 'both', kind: 'coupe' }));
    return res;
  });
  results.car = trials; const bad = trials.filter((t) => t.fail.length);
  console.log(`enter/exit trials: ${trials.length}, failed: ${bad.length}`); for (const b of bad) console.log(' FAIL', JSON.stringify(b));
  console.log('max pop', Math.max(...trials.map((t) => t.popMax)), 'max handGap', Math.max(...trials.map((t) => t.handGap)), 'enterT', Math.min(...trials.map((t) => t.enterT)), Math.max(...trials.map((t) => t.enterT)));
}

if (which === 'all' || which === 'world') {
  const r = await page.evaluate(() => {
    const g = window.__game, p = g.player, T = g.tools;
    g.player.vehicle && g.exitVehicle(true); g.placePlayerAt(-160, -80); g.god = true; g.heat = 0; g.police.reset?.(); g.stars = 0;
    g.sky.frozen = true; g.setWeather('clear');
    g.advance(8, 1 / 30);
    const circles = (v) => { const fx = Math.sin(v.heading), fz = Math.cos(v.heading); return [[v.x + fx * v.offset, v.z + fz * v.offset], [v.x - fx * v.offset, v.z - fz * v.offset]]; };
    const state = { frames: 0, overlapFrames: 0, maxPen: 0, pairs: new Set(), jitter: 0, redViolations: 0, redChecks: 0, violationLog: [], removedStuck: 0, carCount: [], pedCrossRed: 0, pedCrossChecks: 0, headFlips: 0 };
    const prev = new Map(); const was = new Map();
    const N = 90 * 30;
    for (let i = 0; i < N; i++) {
      g.advance(1 / 30, 1 / 30); state.frames++;
      if (i % 30 === 0) { state.pedStuck = state.pedStuck || new Set(); state.pedRec = state.pedRec || new Map(); state.pedMax = Math.max(state.pedMax || 0, g.peds.peds.length);
        for (const a of g.peds.peds) { if (a.dead || a.fleeT > 0) { state.pedRec.delete(a); continue; } const t = a.tag; const waiting = t.cross >= 0 && !t.go; const r = state.pedRec.get(a); if (!r || waiting || Math.hypot(a.x - r.x, a.z - r.z) > 0.6) state.pedRec.set(a, { x: a.x, z: a.z, t: i / 30 }); else if (i / 30 - r.t > 10) { if (!state.pedStuck.has(a)) { state.pedStuck.add(a); (state.pedStuckLog = state.pedStuckLog || []).push({ x: Math.round(a.x * 10) / 10, z: Math.round(a.z * 10) / 10, cx: t.cx, cz: t.cz, sx: t.sx, sz: t.sz }); } } } }
      const vs = g.vehicles.filter((v) => !v.destroyed);
      if (i % 30 === 0) state.carCount.push(vs.length);
      for (let a = 0; a < vs.length; a++) {
        const A = vs[a]; const ca = circles(A);
        for (let b = a + 1; b < vs.length; b++) {
          const B = vs[b]; if (Math.abs(A.x - B.x) > 8 || Math.abs(A.z - B.z) > 8) continue; const cb = circles(B); let pen = 0;
          for (const x of ca) for (const y of cb) pen = Math.max(pen, A.radius + B.radius - Math.hypot(x[0] - y[0], x[1] - y[1]));
          if (pen > 0.35) { state.overlapFrames++; state.maxPen = Math.max(state.maxPen, pen); state.pairs.add(A.kind + '/' + B.kind); }
        }
        const pv = prev.get(A);
        if (pv && A.tag?.civ !== undefined) { const dh = Math.abs(((A.heading - pv.h + Math.PI) % (Math.PI * 2)) - Math.PI); if (dh > 0.25) state.headFlips++; const d = Math.hypot(A.x - pv.x, A.z - pv.z); if (d > 3) state.jitter++; }
        prev.set(A, { h: A.heading, x: A.x, z: A.z });
        // red-light check for traffic cars: crossing the stop line while red
        const t = A.tag; if (A.team === 'civ' && t && t.dx !== undefined && A.speed > 2.5) {
          const icx = T.lineCoord(t.tix), icz = T.lineCoord(t.tiz); const gapC = (icx - A.x) * t.dx + (icz - A.z) * t.dz; const key = A;
          const lastGap = was.get(key);
          if (lastGap !== undefined && lastGap > 10.4 && gapC <= 10.4 && gapC > 6) { state.redChecks++; const axis = t.dx !== 0 ? 0 : 1; const sg = T.signalFor(axis); const ri = T.redInfo(axis); if (sg === 'r' && ri.redLeft > 0.8 || (sg === 'r')) { state.redViolations++; if (state.violationLog.length < 5) state.violationLog.push({ spd: +A.speed.toFixed(1), x: Math.round(A.x), z: Math.round(A.z), axis }); } }
          was.set(key, gapC);
        }
      }
    }
    const { pedRec, pedStuck, ...rest } = state; return { ...rest, pedStuckCount: pedStuck ? pedStuck.size : 0, pairs: [...state.pairs], carCount: [Math.min(...state.carCount), Math.max(...state.carCount)] };
  });
  results.world = r; console.log('world', JSON.stringify(r));
}
if (which === 'all' || which === 'chase') {
  const r = await page.evaluate(() => {
    const g = window.__game, p = g.player;
    g.player.vehicle && g.exitVehicle(true); g.placePlayerAt(-100, -156.4); g.god = true; g.stars = 0; g.heat = 0; g.police.reset?.();
    const car = g.ensurePlayerCar('sports', 0x2255ff); car.x = -100; car.z = -156.4; car.heading = Math.PI / 2; car.fs = 0; car.vx = car.vz = 0; g.enterVehicle(car); g.advance(3, 1 / 30);
    // pure-pursuit autopilot around a ~320 m block loop (presses A/D/W like a player; lane offsets follow the traffic convention) so the player's car stays alive for the whole 70 s
    const ang = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
    const loop = [[-160, -160], [160, -160], [160, 160], [-160, 160]]; let seg = 0; let pilotLaps = 0;
    const pilot = (k) => { for (let n = 0; n < 4; n++) { const A = loop[seg], Bp = loop[(seg + 1) % 4]; const dx = Bp[0] - A[0], dz = Bp[1] - A[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L; const hd = Math.atan2(ux, uz); const ox = -Math.cos(hd) * 3.6, oz = Math.sin(hd) * 3.6; const s = (car.x - A[0] - ox) * ux + (car.z - A[1] - oz) * uz; if (s > L - 8) { seg = (seg + 1) % 4; if (seg === 0) pilotLaps++; continue; } const look = Math.min(L, s + 22); const tx = A[0] + ox + ux * look, tz = A[1] + oz + uz * look; const err = ang(Math.atan2(tx - car.x, tz - car.z) - car.heading); const duty = Math.min(1, Math.abs(err) / 0.2); const on = ((k * 0.6180339) % 1) < duty; g.input.down.delete('KeyA'); g.input.down.delete('KeyD'); if (on && err > 0.02) g.input.down.add('KeyA'); else if (on && err < -0.02) g.input.down.add('KeyD'); const spd = s > L - 40 ? 10 : 21; if (car.speed < spd) g.input.down.add('KeyW'); else g.input.down.delete('KeyW'); return; } };
    g.setHeat(4);
    const log = { stuckPolice: 0, maxStuckT: 0, maxCars: 0, roadblocks: 0, samples: 0, speedSum: 0, stuckEvents: [], minDist: 999, rammed: 0 };
    const stuckT = new Map();
    for (let i = 0; i < 70 * 30; i++) {
      const t = i / 30; car.hp = car.maxHp; pilot(i); pilot(i + 0.5);
      g.advance(1 / 60, 1 / 60); pilot(i + 0.25); g.advance(1 / 60, 1 / 60);
      if (g.state !== 'playing') { g.ui.hideScreens(); g.player.dead = false; g.player.hp = 100; g.setState('playing'); }
      if (!p.vehicle) log.onFoot = (log.onFoot || 0) + 1; if (car.destroyed && !log.carDestroyedAt) log.carDestroyedAt = +t.toFixed(1); const cars = g.police.cars.filter((c) => !c.destroyed); log.maxCars = Math.max(log.maxCars, cars.length); log.roadblocks = Math.max(log.roadblocks, cars.filter((c) => c.tag?.roadblock).length);
      for (const c of cars) {
        if (c.tag?.roadblock) continue; const d = Math.hypot(c.x - car.x, c.z - car.z); log.minDist = Math.min(log.minDist, d); if (c.tag?.dismounted) { stuckT.set(c, 0); continue; }
        if (c.speed < 1 && d > 14) { const s = (stuckT.get(c) || 0) + 1 / 30; stuckT.set(c, s); if (s > 6 && !log.stuckEvents.includes(c.id ?? c.kind)) { log.stuckPolice++; log.stuckEvents.push(c.id ?? c.kind); log.detail = (log.detail || []).concat([{ id: c.id, dism: c.tag.dismounted, rb: !!c.tag.roadblock, slowT: +(c.tag.slowT || 0).toFixed(1), d: Math.round(d), thr: c.ctrl.throttle, steer: +c.ctrl.steer.toFixed(2), hand: c.ctrl.hand, spd: +c.speed.toFixed(2), reverseT: +(c.tag.drive?.reverseT || 0).toFixed(1), path: c.tag.drive?.path?.length, idx: c.tag.drive?.idx, x: Math.round(c.x), z: Math.round(c.z), sight: +g.police.sightT.toFixed(1), team: c.team, hp: Math.round(c.hp), burn: c.destroyed }]); } log.maxStuckT = Math.max(log.maxStuckT, s); } else stuckT.set(c, 0);
        log.samples++; log.speedSum += c.speed;
      }
    }
    log.pilotLaps = pilotLaps; log.avgPoliceSpeed = +(log.speedSum / Math.max(1, log.samples)).toFixed(1); delete log.speedSum; log.stars = g.stars; g.input.down.delete('KeyW'); g.input.down.delete('KeyA'); g.input.down.delete('KeyD');
    return log;
  });
  results.chase = r; console.log('chase', JSON.stringify(r));
}

// ---------------------------------------------------------------- frame sequences -> contact sheets
if (which === 'all' || which === 'cam') {
  const r = await page.evaluate(() => {
    const g = window.__game, p = g.player, V = g.camera.position.constructor;
    const out = { routes: {}, fails: [] };
    const aabbs = (() => { const s = new Set(); for (const l of g.city.colliders) for (const a of l) s.add(a); return [...s]; })();
    const big = aabbs.filter((a) => a.h > 15 && a.maxX - a.minX > 8 && a.maxZ - a.minZ > 8 && Math.abs(a.minX) < 500 && Math.abs(a.minZ) < 500);
    const free = (x, z, r2 = 0.6) => !g.city.collideCircle(x, z, r2).hit;
    const insideBuilding = (x, y, z, m = 0.12) => { const bi = g.tools.NBLOCKS; for (const a of aabbs) if (x > a.minX - m && x < a.maxX + m && z > a.minZ - m && z < a.maxZ + m && y < a.h + 0.1) return true; return false; };
    const insideVeh = (x, y, z) => { for (const o of g.vehicles) { if (o.destroyed) continue; const c = Math.cos(o.heading), s = Math.sin(o.heading), dx = x - o.x, dz = z - o.z; const lx = dx * c - dz * s, lz = dx * s + dz * c; if (Math.abs(lx) < o.width / 2 && Math.abs(lz) < o.length / 2 && y < 1.5) return true; } return false; };
    // --- spot finders (all from the real city colliders)
    const spots = {};
    for (const a of big) { const x = a.maxX + 1.2, z = (a.minZ + a.maxZ) / 2; if (free(x, z)) { spots.wall = { x, z, note: 'wall face 1.2 m' }; break; } }
    for (const a of big.slice(5)) { const x = a.maxX + 1.0, z = a.maxZ + 1.0; if (free(x, z)) { spots.corner = { x, z, note: 'outer building corner' }; break; } }
    outer: for (const a of big) for (const b of big) { if (a === b) continue; const ov = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ); const gap = b.minX - a.maxX; if (ov > 10 && gap > 2 && gap < 12) { const x = a.maxX + gap / 2, z = (Math.max(a.minZ, b.minZ) + Math.min(a.maxZ, b.maxZ)) / 2; if (free(x, z, 0.5)) { spots.alley = { x, z, note: `alley gap ${gap.toFixed(1)} m` }; break outer; } } }
    for (const a of aabbs) { if (a.maxX - a.minX < 3.2 && a.maxZ - a.minZ < 3.2 && a.h > 1.5 && a.h < 40) { const x = a.maxX + 1.0, z = a.maxZ + 1.0; if (free(x, z) && Math.abs(x) < 500) { spots.pole = { x, z, note: `pole/sign post h${a.h.toFixed(1)}` }; break; } } }
    for (const a of big.slice(2)) { const x = a.maxX + 0.85, z = (a.minZ + a.maxZ) / 2 + 3; if (free(x, z, 0.45)) { spots.wallTight = { x, z, note: 'wall face 0.85 m (tight)' }; break; } }
    out.spots = spots;
    const sample = (label, rec) => { const f = rec; return f; };
    // generic per-frame camera audit
    const audit = (acc, headY) => {
      const c = g.camera.position, ci = g.camInfo; const hx = acc.hx(), hz = acc.hz();
      const d = Math.hypot(c.x - hx, c.z - hz, c.y - headY);
      acc.n++; acc.minD = Math.min(acc.minD, d);
      if (insideBuilding(c.x, c.y, c.z)) { acc.inBuilding++; }
      if (c.y < 0.3) acc.underRoad++;
      if (insideVeh(c.x, c.y, c.z)) acc.inVehicle++;
      const hit = g.city.rayHit(hx, headY, hz, (c.x - hx) / d, (c.y - headY) / d, (c.z - hz) / d, d);
      if (hit < d - 0.25) acc.losBlocked++;
      if (acc.last) { const j = c.distanceTo(acc.last); acc.maxJump = Math.max(acc.maxJump, j); if (j > 0.9) { acc.bigJumps++; (acc.jumpInfo ||= []).push({ pd: acc.pd, psh: acc.psh, pl: acc.pl, yaw: +g.camYaw.toFixed(3), dist: +ci.dist.toFixed(2), limit: +ci.limit.toFixed(2), sh: +ci.shoulder.toFixed(2), lift: +ci.lift.toFixed(2), j: +j.toFixed(2), aimK: +g.aimK.toFixed(2) }); } acc.maxFovStep = Math.max(acc.maxFovStep, Math.abs(g.camera.fov - acc.lastFov)); }
      acc.pd = +ci.dist.toFixed(2); acc.psh = +ci.shoulder.toFixed(2); acc.pl = +ci.limit.toFixed(2); acc.last = c.clone(); acc.lastFov = g.camera.fov; acc.maxDist = Math.max(acc.maxDist, d);
    };
    const newAcc = (hx, hz) => ({ n: 0, minD: 99, maxDist: 0, inBuilding: 0, underRoad: 0, inVehicle: 0, losBlocked: 0, maxJump: 0, bigJumps: 0, maxFovStep: 0, hx, hz, last: null, lastFov: 65 });
    const fin = (acc) => { const o = { ...acc }; delete o.hx; delete o.hz; delete o.last; delete o.pd; delete o.psh; delete o.pl; for (const k of ['minD', 'maxJump', 'maxFovStep', 'maxDist']) o[k] = +o[k].toFixed(2); return o; };
    const setupFoot = (x, z, weapon) => { g.player.vehicle && g.exitVehicle(true); g.placePlayerAt(x, z); p.setWeapon(null); if (weapon) { g.save.weapons = ['pistol', 'smg']; p.setWeapon('pistol'); } g.camPitch = 0.3; g.camYaw = 0; g.advance(0.8, 1 / 60); };
    const sweep = (label, spot, opts = {}) => {
      if (!spot) { out.routes[label] = { skipped: 'no spot found' }; return; }
      setupFoot(spot.x, spot.z, opts.weapon); if (opts.truck) { const t = g.spawnVehicle('truck', 0x888888, spot.x + opts.truck[0], spot.z + opts.truck[1], opts.truck[2]); t.fs = 0; t.ctrl.hand = true; }
      if (opts.rmb) g.input.rmb = true;
      const acc = newAcc(() => p.x, () => p.z); let minSh = 9, maxSh = -9, sideSwaps = 0, lastSide = Math.sign(g.camInfo.shoulder) || 1;
      const steps = 6 * 60; g.camPitch = opts.pitch ?? 0.3;
      for (let i = 0; i < steps; i++) { g.camYaw = (i / steps) * Math.PI * 2; g.advance(1 / 60, 1 / 60); audit(acc, p.y + 1.55); minSh = Math.min(minSh, Math.abs(g.camInfo.shoulder)); maxSh = Math.max(maxSh, Math.abs(g.camInfo.shoulder)); const sd = Math.sign(g.camInfo.shoulder); if (sd && sd !== lastSide) { sideSwaps++; lastSide = sd; } }
      g.input.rmb = false; const o = fin(acc); o.shoulderRange = [+minSh.toFixed(2), +maxSh.toFixed(2)]; o.sideSwaps = sideSwaps; o.vehBlockSeen = false; o.note = spot.note; out.routes[label] = o;
      if (opts.truck) { for (const v of g.vehicles) if (v.kind === 'truck' && v.tag?.civ === undefined) v.destroyed = true; }
      if (o.inBuilding || o.underRoad || o.inVehicle || o.losBlocked > 2 || o.minD < 1.0) out.fails.push(label);
    };
    sweep('wall_face_sweep', spots.wall); sweep('outer_corner_sweep', spots.corner); sweep('alley_sweep', spots.alley); sweep('pole_sweep', spots.pole);
    sweep('wall_tight_sweep', spots.wallTight); sweep('aim_near_wall', spots.wall, { weapon: true, rmb: true }); sweep('aim_wall_tight', spots.wallTight, { weapon: true, rmb: true });
    sweep('aim_in_alley', spots.alley, { weapon: true, rmb: true });
    sweep('aim_at_corner', spots.corner, { weapon: true, rmb: true });
    // beside a parked truck on open street
    { const s = { x: -400, z: -560 }; g.cleanupTest?.(); sweep('beside_truck_sweep', { ...s, note: 'player 1.8 m beside parked truck' }, { truck: [1.9, 0, 0], pitch: 0.12 }); }
    return out;
  });
  results.cam = r; console.log('cam spots', JSON.stringify(r.spots)); for (const [k, v] of Object.entries(r.routes)) console.log(' ', k, JSON.stringify(v)); console.log('cam fails', JSON.stringify(r.fails));
}

const CAMLIB = `
  const g = window.__game, p = g.player;
  const aabbs = (() => { const s = new Set(); for (const l of g.city.colliders) for (const a of l) if (!a.thin) s.add(a); return [...s]; })();
  const insideBuilding = (x, y, z, m = 0.12) => { for (const a of aabbs) if (x > a.minX - m && x < a.maxX + m && z > a.minZ - m && z < a.maxZ + m && y < a.h + 0.1) return true; return false; };
  const insideVeh = (x, y, z) => { for (const o of g.vehicles) { if (o.destroyed) continue; const c = Math.cos(o.heading), s = Math.sin(o.heading), dx = x - o.x, dz = z - o.z; const lx = dx * c - dz * s, lz = dx * s + dz * c; if (Math.abs(lx) < o.width / 2 && Math.abs(lz) < o.length / 2 && y < 1.5) return true; } return false; };
  const newAcc = () => ({ n: 0, minD: 99, maxD: 0, inBuilding: 0, underRoad: 0, inVehicle: 0, losBlocked: 0, maxJump: 0, bigJumps: 0, maxFovStep: 0, maxYawStep: 0, last: null, lastFov: g.camera.fov, lastYaw: g.camYaw });
  const audit = (acc, hx, hy, hz) => {
    const c = g.camera.position; const d = Math.hypot(c.x - hx, c.z - hz, c.y - hy);
    acc.n++; acc.minD = Math.min(acc.minD, d); acc.maxD = Math.max(acc.maxD, d);
    if (insideBuilding(c.x, c.y, c.z)) acc.inBuilding++; if (c.y < 0.3) acc.underRoad++; if (insideVeh(c.x, c.y, c.z) && !(p.vehicle && Math.hypot(c.x - p.vehicle.x, c.z - p.vehicle.z) < 1.2)) acc.inVehicle++;
    const hit = g.city.rayHit(hx, hy, hz, (c.x - hx) / d, (c.y - hy) / d, (c.z - hz) / d, d); if (hit < d - 0.25) acc.losBlocked++;
    if (acc.last) { const j = c.distanceTo(acc.last); acc.maxJump = Math.max(acc.maxJump, j); if (j > 1.2) { acc.bigJumps++; (acc.jumpAt = acc.jumpAt || []).push(acc.n + ':' + j.toFixed(2) + ' cam=' + c.x.toFixed(1) + ',' + c.y.toFixed(1) + ',' + c.z.toFixed(1) + ' prev=' + acc.last.x.toFixed(1) + ',' + acc.last.y.toFixed(1) + ',' + acc.last.z.toFixed(1) + ' dist=' + g.camInfo.dist.toFixed(2) + ' lim=' + g.camInfo.limit.toFixed(2) + ' lift=' + g.camInfo.lift.toFixed(2) + ' vb=' + g.camInfo.vehBlock); } }
    acc.maxFovStep = Math.max(acc.maxFovStep, Math.abs(g.camera.fov - acc.lastFov));
    let dy = g.camYaw - acc.lastYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); acc.maxYawStep = Math.max(acc.maxYawStep, Math.abs(dy));
    acc.last = c.clone(); acc.lastFov = g.camera.fov; acc.lastYaw = g.camYaw;
  };
  const fin = (a) => { const o = { ...a }; delete o.last; delete o.lastFov; delete o.lastYaw; for (const k of ['minD', 'maxD', 'maxJump', 'maxFovStep', 'maxYawStep']) o[k] = +o[k].toFixed(3); return o; };
  const headOf = () => { const v = p.vehicle; return v ? [v.x, 1.5, v.z] : [p.x, p.y + 1.55, p.z]; };
`;
if (which === 'all' || which === 'cam2') {
  const r = await page.evaluate((CAMLIB) => {
    new Function('window', 'return 0'); // keep CSP-free sanity
    const body = CAMLIB + `
    const out = { routes: {}, fails: [] };
    const free = (x, z, r2 = 0.6) => !g.city.collideCircle(x, z, r2).hit;
    const clearVeh = () => { for (const v of [...g.vehicles]) if (v !== p.vehicle) g.removeVehicle(v); };
    const reset = (x, z, yaw) => { p.vehicle && g.exitVehicle(true); g.placePlayerAt(x, z); p.setWeapon(null); g.camYaw = yaw; g.camPitch = 0.3; clearVeh(); g.advance(0.6, 1 / 60); };
    const STREET = [-400, -560];
    // ---- car entry/exit next to a wall (camera continuity across the on-foot <-> driving blend)
    { reset(STREET[0], STREET[1], 0); const v = g.spawnVehicle('sports', 0x2255ff, STREET[0] + 3.2, STREET[1] + 6, 0.4); v.fs = 0; g.advance(0.3, 1 / 60);
      g.camYaw = 0.4; const acc = newAcc(); const dk = [];
      g.enterVehicle(v); for (let i = 0; i < 200; i++) { g.advance(1 / 60, 1 / 60); const h = headOf(); audit(acc, h[0], h[1], h[2]); dk.push(g.camInfo.driveK); }
      const enterEnd = { seated: !!p.vehicle, driveK: +g.camInfo.driveK.toFixed(2), dist: +g.camInfo.dist.toFixed(2) };
      g.exitVehicle(false); for (let i = 0; i < 260; i++) { g.advance(1 / 60, 1 / 60); const h = headOf(); audit(acc, h[0], h[1], h[2]); dk.push(g.camInfo.driveK); }
      let mono = true; for (let i = 1; i < 120; i++) if (dk[i] + 1e-6 < dk[i - 1]) mono = false;
      const o = fin(acc); o.enterEnd = enterEnd; o.driveKMonotonicOnEnter = mono; o.exitEndDriveK = +g.camInfo.driveK.toFixed(3); out.routes.car_entry_exit = o;
      if (o.inBuilding || o.underRoad || o.bigJumps || o.maxFovStep > 1.5 || !mono) out.fails.push('car_entry_exit'); }
    // ---- driving turn at speed, then hard brake, then reverse (camera must not flip)
    { reset(STREET[0], STREET[1], Math.PI / 2); p.vehicle && g.exitVehicle(true); const v = g.ensurePlayerCar('sports', 0x2255ff); v.x = -300; v.z = -560; v.heading = Math.PI / 2; v.fs = 0; g.placePlayerAt(-300 + 0.4, -560 + 3.0); g.enterVehicle(v); g.advance(2.5, 1 / 60); if (p.carAnim) g.advance(2, 1 / 60); g.camYaw = v.heading;
      const acc = newAcc(); g.god = true; let topSpeed = 0;
      for (let i = 0; i < 300; i++) { if (v.speed < 18) g.input.down.add('KeyW'); else g.input.down.delete('KeyW'); g.input.down.delete('KeyA'); g.input.down.delete('KeyD'); if ((i >= 90 && i < 112) || (i >= 190 && i < 212)) g.input.down.add('KeyD'); if (i >= 112 && i < 190) g.input.down.add('KeyA'); g.advance(1 / 60, 1 / 60); const h = headOf(); audit(acc, h[0], h[1], h[2]); topSpeed = Math.max(topSpeed, v.speed); }
      g.input.down.delete('KeyW'); g.input.down.delete('KeyA'); g.input.down.delete('KeyD');
      const o = fin(acc); o.topSpeed = +topSpeed.toFixed(1); o.seated = !!p.vehicle; out.routes.driving_turns = o; if (o.topSpeed < 12 || !o.seated) out.fails.push('driving_turns: car did not drive'); if (o.inBuilding || o.underRoad || o.losBlocked > 3 || o.bigJumps) out.fails.push('driving_turns');
      v.x = -300; v.z = -560; v.heading = Math.PI / 2; v.fs = 0; v.ls = 0; v.vx = 0; v.vz = 0; g.camYaw = v.heading; g.advance(0.5, 1 / 60); g.input.down.add('KeyS'); const acc2 = newAcc(); let revSpeed = 0;
      for (let i = 0; i < 420; i++) { g.advance(1 / 60, 1 / 60); const h = headOf(); audit(acc2, h[0], h[1], h[2]); if (v.fs < revSpeed) revSpeed = v.fs; }
      g.input.down.delete('KeyS'); const o2 = fin(acc2); o2.maxReverseSpeed = +revSpeed.toFixed(1); out.routes.reverse = o2; if (revSpeed > -3) out.fails.push('reverse: car did not reverse');
      if (o2.maxYawStep > 0.06 || o2.inBuilding || o2.underRoad || o2.bigJumps) out.fails.push('reverse');
      g.exitVehicle(true); }
    return out;`;
    return new Function(body)();
  }, CAMLIB);
  results.cam2 = r; for (const [k, v] of Object.entries(r.routes)) console.log(' ', k, JSON.stringify(v)); console.log('cam2 fails', JSON.stringify(r.fails));
}
if (which === 'all' || which === 'cinema') {
  const r = await page.evaluate((CAMLIB) => {
    const body = CAMLIB + `
    const out = { shots: [], fails: [] }; g.settings.cutscenes = true;
    const V = g.camera.position.constructor;
    const clearVeh = () => { for (const v of [...g.vehicles]) g.removeVehicle(v); };
    const spots = [
      { name: 'open street', x: -400, z: -560, truck: null },
      { name: 'beside wall 1.0 m', x: -416.55, z: -454.5, truck: null },
      { name: 'alley', x: -440.55, z: 54.5, truck: null },
      { name: 'outer corner', x: -412.42, z: -93.9, truck: null },
      { name: 'beside parked truck', x: -400, z: -560, truck: [2.2, 0, 0] },
    ];
    const frame = (focus) => { g.camera.updateMatrixWorld(true); const v = new V(focus.x, focus.y, focus.z).project(g.camera); return { x: v.x, y: v.y, z: v.z }; };
    for (const sp of spots) for (const poiMode of ['none', 'ahead', 'behind', 'side']) {
      p.vehicle && g.exitVehicle(true); g.placePlayerAt(sp.x, sp.z); p.setWeapon(null); clearVeh(); p.yaw = 0.7; g.advance(0.3, 1 / 60);
      if (sp.truck) { const t = g.spawnVehicle('truck', 0x888888, p.x + sp.truck[0], p.z + sp.truck[1], 0); t.fs = 0; t.ctrl.hand = true; }
      const f = { x: p.x, z: p.z }; const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
      const poi = poiMode === 'none' ? null : poiMode === 'ahead' ? { x: f.x + fx * 60, z: f.z + fz * 60 } : poiMode === 'behind' ? { x: f.x - fx * 60, z: f.z - fz * 60 } : { x: f.x + fz * 60, z: f.z - fx * 60 };
      g.cinema.begin(poi);
      const cuts = [['establish', () => {}], ['close', () => g.cinema.onLine(1, 'Nova')], ['over', () => g.cinema.onLine(2, 'Nova')], ['low', () => g.cinema.onLine(3, 'Nova')], ['over', () => g.cinema.onLine(1, 'Pell')], ['low', () => g.cinema.onLine(2, 'Pell')], ['establish', () => g.cinema.onLine(3, 'Pell')], ['orbit', () => g.cinema.onResult()]]; for (let k = 0; k < 6; k++) cuts.push(['orbit', () => { g.cinema.seed = k * 13.7 + 1; g.cinema.onResult(); }]);
      for (const [kind, act] of cuts) { act(); const acc = newAcc(); let vis = 0, n = 0, worst = 0;
        for (let i = 0; i < 300; i += 1) { g.cinema.update(1 / 60); g.camera.updateMatrixWorld(true); if (i % 20 === 0 || i === 299) { const fr = frame(g.cinema.focusPoint); n++; const ok = fr.z < 1 && Math.abs(fr.x) < 0.85 && Math.abs(fr.y) < 0.85; if (ok) vis++; worst = Math.max(worst, Math.max(Math.abs(fr.x), Math.abs(fr.y))); }
          const c = g.camera.position, fp = g.cinema.focusPoint; const d = Math.hypot(c.x - fp.x, c.z - fp.z, c.y - fp.y); acc.n++; acc.minD = Math.min(acc.minD, d); if (insideBuilding(c.x, c.y, c.z)) acc.inBuilding++; if (c.y < 0.3) acc.underRoad++; if (insideVeh(c.x, c.y, c.z)) acc.inVehicle++; const hit = g.city.rayHit(fp.x, fp.y, fp.z, (c.x - fp.x) / d, (c.y - fp.y) / d, (c.z - fp.z) / d, d); if (hit < d - 0.25) acc.losBlocked++; }
        const rec = { spot: sp.name, poi: poiMode, shot: g.cinema.shot, wanted: kind, subjectVisible: vis + '/' + n, worstNdc: +worst.toFixed(2), minD: +acc.minD.toFixed(2), inBuilding: acc.inBuilding, underRoad: acc.underRoad, inVehicle: acc.inVehicle, losBlocked: acc.losBlocked };
        out.shots.push(rec); if (vis < n || acc.inBuilding || acc.underRoad || acc.losBlocked > 2 || acc.inVehicle || acc.minD < 0.85) out.fails.push(rec); }
      g.cinema.end();
    }
    clearVeh(); return out;`;
    return new Function(body)();
  }, CAMLIB);
  results.cinema = r; const total = r.shots.length; console.log(`cinema shots checked: ${total}, failing: ${r.fails.length}`); for (const f of r.fails.slice(0, 12)) console.log(' FAIL', JSON.stringify(f));
}

async function setCam(mode) {
  if (mode === 'game') return;
  await page.evaluate((mode) => {
    const g = window.__game, p = g.player, V = g.camera.position.constructor; const car = p.vehicle || p.carAnim?.v || window.__tv;
    let tgt, pos;
    if (mode === 'side') { const yw = p.yaw + Math.PI / 2 * -1; tgt = new V(p.x, p.y + 0.9, p.z); pos = new V(p.x + Math.sin(yw) * 3.6, p.y + 1.0, p.z + Math.cos(yw) * 3.6); }
    else if (mode === 'front34') { const yw = p.yaw + 0.8; tgt = new V(p.x, p.y + 1.0, p.z); pos = new V(p.x + Math.sin(yw) * 3.4, p.y + 1.4, p.z + Math.cos(yw) * 3.4); }
    else if (mode === 'car') { const h = car.heading; tgt = new V(car.x, 0.9, car.z); const yw = h - 1.0; pos = new V(car.x + Math.sin(yw) * 6.2, 2.2, car.z + Math.cos(yw) * 6.2); }
    else if (mode === 'door') { const h = car.heading; const c = Math.cos(h), sn = Math.sin(h); const lx = 4.3, lz = car.model.seatLocal.z + 0.9; tgt = new V(car.x + (0.5 * c + (lz - 0.2) * sn), 0.95, car.z + (-0.5 * sn + (lz - 0.2) * c)); pos = new V(car.x + lx * c + lz * sn, 1.6, car.z - lx * sn + lz * c); }
    else if (mode === 'wheel') { const h = car.heading; tgt = new V(car.x, 1.25, car.z); const c = Math.cos(h), s = Math.sin(h); pos = new V(car.x + c * 0.2 + s * 1.5 + c * 1.4, 1.9, car.z - s * 0.2 + c * 1.5 - s * 1.4); }
    else if (mode === 'chasewide') { const h = car.heading; const fx = Math.sin(h), fz = Math.cos(h); tgt = new V(car.x + fx * 6, 1.2, car.z + fz * 6); pos = new V(car.x - fx * 21 + fz * 3, 8.5, car.z - fz * 21 - fx * 3); }
    if (mode === 'junction') { const J = window.__jc; tgt = new V(J.x, 0.6, J.z); pos = new V(J.x, 7, J.z + 21); }
    g.camera.position.copy(pos); g.camera.lookAt(tgt); g.camera.fov = mode === 'junction' ? 55 : mode === 'chasewide' ? 62 : 50; g.camera.updateProjectionMatrix();
  }, mode);
}
async function sequence(name, setup, drive, frames, every, cam, keys = []) {
  await page.evaluate(({ setup, keys }) => { const g = window.__game; new Function('g', setup)(g); for (const k of keys) g.input.down.add(k); g.advance(0.5, 1 / 60); }, { setup, keys });
  const files = [];
  for (let i = 0; i < frames; i++) {
    await page.evaluate(({ drive, i, every }) => { const g = window.__game; if (drive) new Function('g', 'i', drive)(g, i); g.advance(every / 60, 1 / 60); }, { drive, i, every });
    await setCam(cam); await page.evaluate(() => window.__game.render()); const f = `${out}/${name}_${String(i).padStart(2, '0')}.png`; await page.screenshot({ path: f }); files.push(f);
  }
  await page.evaluate((keys) => { const g = window.__game; for (const k of keys) g.input.down.delete(k); g.input.rmb = false; g.input.lmb = false; }, keys);
  results['seq_' + name] = files; console.log('sequence', name, files.length);
}
const SEQ_SPOT = 'g.player.vehicle&&g.exitVehicle(true); g.placePlayerAt(-400,-560); g.camYaw=0; g.player.yaw=0; g.player.setWeapon(null); g.god=true; g.input.rmb=false;';
const sq = (n) => !process.env.SEQ || process.env.SEQ.split(',').includes(n);
if (which === 'all' || which === 'seq') {
  if (sq('idle')) await sequence('idle', SEQ_SPOT, null, 8, 24, 'front34');
  if (sq('walk')) await sequence('walk', SEQ_SPOT + 'g.player.walkOnly=1;', null, 12, 4, 'side', ['KeyW']);
  if (sq('run')) await sequence('run', SEQ_SPOT, null, 12, 3, 'side', ['KeyW', 'ShiftLeft']);
  if (sq('aim')) await sequence('aim', SEQ_SPOT + 'g.save.weapons=["pistol","smg"];g.player.setWeapon("smg");g.input.rmb=true;', null, 6, 8, 'front34');
  if (sq('aim_walk')) await sequence('aim_walk', SEQ_SPOT + 'g.save.weapons=["pistol","smg"];g.player.setWeapon("smg");g.input.rmb=true;', null, 10, 4, 'side', ['KeyD']);
  if (sq('shoot')) await sequence('shoot', SEQ_SPOT + 'g.save.weapons=["pistol","smg"];g.player.setWeapon("pistol");g.input.rmb=true;g.fireCd=0;', 'if(i%2===0){g.input.lmb=true;g.fireCd=0;}else g.input.lmb=false;', 10, 3, 'side');
  if (sq('lowready')) await sequence('lowready', SEQ_SPOT + 'g.save.weapons=["pistol","smg"];g.player.setWeapon("pistol");g.input.rmb=false;g.fireCd=0;', null, 10, 4, 'side', ['KeyW']);
  if (sq('aim_blend')) await sequence('aim_blend', SEQ_SPOT + 'g.save.weapons=["pistol","smg"];g.player.setWeapon("smg");g.input.rmb=false;g.advance(1,1/60);', 'if(i===2) g.input.rmb=true; if(i===8) g.input.rmb=false;', 12, 3, 'front34');
  if (sq('hit')) await sequence('hit', SEQ_SPOT, 'if(i===1){g.player.flinch=1;g.player.damage&&g.player.damage(5);}', 10, 3, 'front34');
  if (sq('death')) await sequence('death', SEQ_SPOT, 'if(i===1){g.god=false;g.hurtPlayer(999);}', 10, 6, 'side');
  await page.evaluate(() => { const g = window.__game; g.god = true; g.player.dead = false; g.player.hp = 100; g.player.deathTilt = 0; g.player.model.group.rotation.x = 0; if (g.state !== 'playing') { g.ui.hideScreens(); g.setState('playing'); } });
  const CARSPOT = 'g.player.vehicle&&g.exitVehicle(true); g.placePlayerAt(-160,-80); for(const v of [...g.vehicles]) if(Math.hypot(v.x+160,v.z+80)<45&&!v.tag?.keep){v.x+=900;v.z+=900;} const v=g.spawnVehicle("sedan",0x2255ff,-160,-80,0.0,"mission"); v.mission=true; v.tag={keep:true,noEnter:false}; v.ctrl.hand=true; g.advance(0.3,1/60); g.player.x=v.x+2.6; g.player.z=v.z+0.4; g.player.yaw=-1.57; g.camYaw=1.57; window.__tv=v;';
  if (sq('enter')) await sequence('enter', CARSPOT, 'if(i===0){g.enterVehicle(window.__tv);}', 16, 6, 'door');
  if (sq('drive')) await sequence('drive', 'g.input.down.delete("KeyW");', 'const c=window.__tv; c.ctrl.hand=false; g.input.down.add("KeyW"); if(i>=2&&i<5) g.input.down.add("KeyA"); else g.input.down.delete("KeyA"); if(i>=6&&i<9) g.input.down.add("KeyD"); else g.input.down.delete("KeyD");', 12, 8, 'wheel');
  await page.evaluate(() => { const g = window.__game; for (const k of ['KeyW', 'KeyA', 'KeyD']) g.input.down.delete(k); g.advance(3, 1 / 60); });
  if (sq('exit')) await sequence('exit', 'const v=window.__tv; v.fs=0;v.ls=0;v.vx=0;v.vz=0; v.ctrl.hand=true; g.advance(1,1/60);', 'if(i===0){g.input.pressed.add("KeyE");}', 16, 6, 'door');
}

const only = (n) => !process.env.ONLY || process.env.ONLY.split(',').includes(n);
if (which === 'all' || which === 'seq2') {
  // ---- NPC crossing + traffic at a signal: find a pedestrian waiting at a kerb, then film the junction through a full light cycle
  const jc = !only('junction') ? null : await page.evaluate(() => {
    const g = window.__game; g.player.vehicle && g.exitVehicle(true); g.god = true; g.placePlayerAt(-400, -300); g.advance(10, 1 / 30);
    for (let k = 0; k < 400; k++) { g.advance(0.5, 1 / 30); const w = g.peds.peds.find((a) => !a.dead && a.tag.cross >= 0 && !a.tag.go && (a.tag.waitT || 0) > 0.8 && Math.hypot(a.x - g.player.x, a.z - g.player.z) < 140 && Math.abs(a.x) < 560 && Math.abs(a.z) < 560); if (w) { const T = g.tools; const J = { x: T.lineCoord(w.tag.cx), z: T.lineCoord(w.tag.cz) }; window.__jc = J; g.placePlayerAt(J.x + 30, J.z + 30); g.camYaw = 0; return { J, t: k * 0.5 }; } }
    return null;
  });
  console.log('junction', JSON.stringify(jc));
  const JLOG = 'const J=window.__jc; const T=g.tools; const rec={t:+T.sigClock().toFixed(1), axisX:T.signalFor(0), axisZ:T.signalFor(1)}; let w=0,c=0; for(const a of g.peds.peds){ if(a.dead) continue; const d=Math.hypot(a.x-J.x,a.z-J.z); if(d>26) continue; const t=a.tag; if(t.cross>=0&&!t.go&&d<14) w++; else if(t.go&&t.cross>=0&&(Math.abs(a.x-J.x)<7.5||Math.abs(a.z-J.z)<7.5)) c++; } let mv=0,st=0; for(const v of g.vehicles){ if(v.destroyed||v.team!=="civ") continue; if(Math.hypot(v.x-J.x,v.z-J.z)>28) continue; if(v.speed>2) mv++; else st++; } rec.pedsWaiting=w; rec.pedsCrossing=c; rec.carsMoving=mv; rec.carsStopped=st; (window.__jlog=window.__jlog||[]).push(rec);';
  if (jc) { await page.evaluate(() => { window.__jlog = []; }); await sequence('junction', '', JLOG, 16, 90, 'junction'); results.junctionLog = await page.evaluate(() => window.__jlog); console.log('junction log', JSON.stringify(results.junctionLog.map((r) => [r.t, r.axisX, r.axisZ, 'pw' + r.pedsWaiting, 'pc' + r.pedsCrossing, 'cm' + r.carsMoving, 'cs' + r.carsStopped].join(' ')))); }
  // ---- shared lane-keeping autopilot for the harness (presses A/D like a player would; PWM duty = steering amount)
  const LANE = 'window.__ap=(g,c,xT,hT,spd,k)=>{ const ang=(a)=>{while(a>Math.PI)a-=2*Math.PI;while(a<-Math.PI)a+=2*Math.PI;return a}; const hd=hT+Math.max(-0.4,Math.min(0.4,-(c.x-xT)*0.14)); const err=ang(hd-c.heading); const duty=Math.min(1,Math.abs(err)/0.25); const on=((k*0.6180339)%1)<duty; g.input.down.delete("KeyA"); g.input.down.delete("KeyD"); if(on&&err>0.02) g.input.down.add("KeyA"); else if(on&&err<-0.02) g.input.down.add("KeyD"); if(c.speed<spd) g.input.down.add("KeyW"); else g.input.down.delete("KeyW"); };';
  await page.evaluate((L) => { new Function(L)(); }, LANE);
  const CHASE_SETUP = () => { const g = window.__game; for (const k of ['KeyW', 'KeyA', 'KeyD', 'KeyS', 'Space']) g.input.down.delete(k); g.player.vehicle && g.exitVehicle(true); g.god = true; g.heat = 0; g.police.reset?.(); for (const v of [...g.vehicles]) g.removeVehicle(v); g.placePlayerAt(-3.6, -600); const car = g.ensurePlayerCar('sports', 0x2255ff); car.x = -3.6; car.z = -600; car.heading = 0; car.fs = 0; g.enterVehicle(car); g.advance(2.5, 1 / 30); window.__tv = car; g.camYaw = 0; g.setHeat(4); g.advance(6, 1 / 30); };
  const CHASE_DRIVE = 'const c=window.__tv; for(let k=0;k<30;k++){ c.hp=c.maxHp; const tt=(i*30+k)/60; window.__ap(g,c,-3.6+2.4*Math.sin(tt*0.55),0,21,i*30+k); g.advance(1/60,1/60);} g.input.down.delete("KeyA"); g.input.down.delete("KeyD"); window.__cm=(window.__cm||[]); window.__cm.push({i, x:+c.x.toFixed(1), z:+c.z.toFixed(1), kmh:Math.round(c.speed*3.6), stars:g.stars, cops:g.police.cars.filter(q=>!q.destroyed&&!q.tag?.roadblock).length, stuck:g.police.cars.filter(q=>!q.destroyed&&!q.tag?.dismounted&&!q.tag?.roadblock&&q.speed<1&&Math.hypot(q.x-c.x,q.z-c.z)>14).length});';
  if (only('chase')) {
    await page.evaluate(CHASE_SETUP); await page.evaluate(() => { window.__cm = []; });
    await sequence('chase', '', CHASE_DRIVE, 12, 1, 'game'); results.chaseLog = await page.evaluate(() => window.__cm);
    await page.evaluate(CHASE_SETUP); await page.evaluate(() => { window.__cm = []; });
    await sequence('chase_wide', '', CHASE_DRIVE, 12, 1, 'chasewide');
    results.chaseWideLog = await page.evaluate(() => window.__cm); console.log('chase log', JSON.stringify(results.chaseLog.map((r) => [r.x, r.z, r.kmh, '*' + r.stars, 'cops' + r.cops, 'stuck' + r.stuck].join(' '))));
    await page.evaluate(() => { const g = window.__game; for (const k of ['KeyW', 'KeyA', 'KeyD']) g.input.down.delete(k); g.police.reset?.(); g.heat = 0; g.player.vehicle && g.exitVehicle(true); });
  }
  // ---- drift: short handbrake turn at speed on an empty road, then counter-steer and brake to a stop
  if (only('drift')) {
    await page.evaluate(() => { const g = window.__game; for (const v of [...g.vehicles]) g.removeVehicle(v); g.heat = 0; g.police.reset?.(); g.placePlayerAt(-420, -560); const car = g.ensurePlayerCar('sports', 0xe0314b); car.x = -420; car.z = -560; car.heading = Math.PI / 2; car.fs = 0; g.enterVehicle(car); g.advance(2.5, 1 / 30); window.__tv = car; g.camYaw = car.heading; window.__dl = []; });
    await sequence('drift', '', 'const c=window.__tv; c.hp=c.maxHp; for(let k=0;k<9;k++){ const st=i*9+k; g.input.down.delete("KeyS"); if(i<5){ window.__ap(g,{x:-c.z,z:c.x,heading:c.heading,speed:c.speed},560,Math.PI/2,17,st); /*road runs along x: swap axes for the lane controller*/ g.input.down.delete("Space"); } else if(i<9){ g.input.down.delete("KeyW"); g.input.down.add("KeyD"); g.input.down.add("Space"); } else if(i<11){ g.input.down.delete("KeyD"); g.input.down.delete("Space"); g.input.down.add("KeyA"); g.input.down.delete("KeyW"); } else { g.input.down.delete("KeyA"); g.input.down.delete("Space"); if(c.fs>0.8) g.input.down.add("KeyS"); else g.input.down.delete("KeyS"); } g.advance(1/60,1/60); } const an=(a)=>{while(a>Math.PI)a-=2*Math.PI;while(a<-Math.PI)a+=2*Math.PI;return a}; window.__dl.push({i, hdg:Math.round(c.heading*57.3), kmh:Math.round(c.speed*3.6), slip:Math.round(an(Math.atan2(c.vx,c.vz)-c.heading)*57.3), x:Math.round(c.x), z:Math.round(c.z)});', 16, 1, 'car');
    results.driftLog = await page.evaluate(() => window.__dl); console.log('drift log', JSON.stringify(results.driftLog.map((r) => [r.hdg, r.kmh, r.slip, r.x, r.z].join(' '))));
    await page.evaluate(() => { const g = window.__game; for (const k of ['KeyW', 'KeyA', 'KeyD', 'KeyS', 'Space']) g.input.down.delete(k); g.player.vehicle && g.exitVehicle(true); g.god = true; });
  }
  // ---- cutscene: real cinema director on mission 1.1 intro (dialogue lines advance the shot)
  if (only('cutscene')) await sequence('cutscene', 'g.settings.cutscenes=true; g.save.completed=[]; g.missions.abort?.(); g.missions.startFromMenu("1.1");', 'if(i>0&&i%2===0&&g.state==="dialogue") g.ui.nextLine();', 12, 80, 'game');
  await page.evaluate(() => { const g = window.__game; let n = 0; while (g.state === 'dialogue' && n++ < 20) g.ui.nextLine(); g.missions.abort?.(); g.ui.hideScreens?.(); g.setState('playing'); });
}
fs.writeFileSync(`${out}/metrics.json`, JSON.stringify({ results, errors: errs.slice(0, 5) }, null, 2));
console.log('errors:', errs.slice(0, 5));
await browser.close(); await server.close();

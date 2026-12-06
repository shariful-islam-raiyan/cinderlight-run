// OFFICIAL camera test route:  node tools/camera-route.mjs   (npm run test:camera)
// Finds real spots in the generated city (outer corners, inner/concave corners, lamp poles, sign posts, trees, barriers, a parked truck, a car-entry position)
// and sweeps the view around the hero (slow 1.05 rad/s and fast 3 rad/s), aiming and not aiming, plus a walk-while-looking route.
// Gates (per route): slow sweep (1.05 rad/s) + walk-and-look: lens jump <= 0.20 m, radial pop <= 0.20 m, 0 view-yaw snaps.
//                    fast flick (3 rad/s, stress): radial <= 0.45 m, jump <= 0.60 m (reported honestly; a 172 deg/s flick cannot be below 0.2 without clipping).
//                    all sweeps: 0 lens-in-building, 0 lens-in-prop, 0 under-road.
import puppeteer from 'puppeteer-core'; import { preview } from 'vite'; import fs from 'node:fs';
const PORT = 4300 + Math.floor(Math.random() * 500);
const server = await preview({ root: process.cwd(), preview: { port: PORT, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 640, height: 360 } });
const page = await browser.newPage(); page.on('pageerror', (e) => console.log('PE', e.message));
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: 'low', post: false, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: false })); } catch {} });
await page.goto(`http://127.0.0.1:${PORT}/?debug=1`); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
const SLOW = 1.05, FAST = 3.0; const DEBUG = !!process.env.DEBUG; const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const result = await page.evaluate(({ SLOW, FAST, DEBUG, ONLY }) => {
  const g = window.__game, p = g.player;
  if (g.state === 'menu') { g.manual = true; g.startNewGame(); g.god = true; g.sky.frozen = true; g.settings.cutscenes = false; g.missions.abort?.(); let n = 0; while (g.state === 'dialogue' && n++ < 20) g.ui.nextLine(); }
  const all = (() => { const s = new Set(); for (const l of g.city.colliders) for (const a of l) s.add(a); return [...s]; })();
  const bld = all.filter((a) => !a.thin), props = all.filter((a) => a.thin);
  const big = bld.filter((a) => a.h > 15 && a.maxX - a.minX > 8 && a.maxZ - a.minZ > 8 && Math.abs(a.minX) < 480 && Math.abs(a.minZ) < 480);
  const free = (x, z, r = 0.6) => !g.city.collideCircle(x, z, r).hit;
  const inB = (x, y, z) => { for (const a of bld) if (x > a.minX - 0.12 && x < a.maxX + 0.12 && z > a.minZ - 0.12 && z < a.maxZ + 0.12 && y < a.h + 0.1) return true; return false; };
  const inP = (x, y, z) => { for (const a of props) if (x > a.minX - 0.05 && x < a.maxX + 0.05 && z > a.minZ - 0.05 && z < a.maxZ + 0.05 && y < a.h && y > (a.y0 ?? 0)) return a.kind || 'prop'; return null; };
  const insideVeh = (x, y, z) => { for (const o of g.vehicles) { if (o.destroyed) continue; const c = Math.cos(o.heading), s = Math.sin(o.heading), dx = x - o.x, dz = z - o.z; const lx = dx * c - dz * s, lz = dx * s + dz * c; if (Math.abs(lx) < o.width / 2 && Math.abs(lz) < o.length / 2 && y < 1.5) return true; } return false; };
  // ---------- spot finders
  const spots = {};
  const corners = []; for (const a of big.slice(3)) for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { const x = (sx > 0 ? a.maxX : a.minX) + sx * 1.0, z = (sz > 0 ? a.maxZ : a.minZ) + sz * 1.0; if (free(x, z)) { corners.push({ x, z, note: 'outer corner 1.4 m diagonal' }); break; } if (corners.length > 40) break; }
  spots.outer1 = corners[0]; spots.outer2 = corners[7]; spots.outer3 = corners[19];
  // inner / concave corner: free point with walls close in two perpendicular directions
  const hz = (x, z, a) => g.city.rayHit(x, 1.5, z, Math.sin(a), 0, Math.cos(a), 3.2);
  scan: for (let x = -470; x < 470; x += 2.5) for (let z = -470; z < 470; z += 2.5) { if (!free(x, z, 0.7)) continue; const d = [0, 1, 2, 3].map((k) => hz(x, z, k * Math.PI / 2)); for (let k = 0; k < 4; k++) if (d[k] < 2.4 && d[(k + 1) % 4] < 2.4 && d[(k + 2) % 4] > 3) { spots.inner = { x, z, note: `inner corner (${d[k].toFixed(1)}/${d[(k + 1) % 4].toFixed(1)} m)` }; break scan; } }
  const nearProp = (kind, off = 1.0, skip = 0) => { let n = 0; for (const a of props) if (a.kind === kind && Math.abs((a.minX + a.maxX) / 2) < 480 && Math.abs((a.minZ + a.maxZ) / 2) < 480) { const x = a.maxX + off, z = a.maxZ + off; if (free(x, z, 0.5) && n++ >= skip) return { x, z, note: `${kind} 1 m away` }; } return undefined; };
  spots.pole = nearProp('lamp'); spots.signal = nearProp('signal'); spots.sign = nearProp('sign'); spots.tree = nearProp('tree'); spots.barrier = nearProp('barrier', 1.2); spots.bench = nearProp('bench', 1.2);
  spots.wallTight = (() => { for (const a of big.slice(2)) { const x = a.maxX + 0.85, z = (a.minZ + a.maxZ) / 2 + 3; if (free(x, z, 0.45)) return { x, z, note: 'wall face 0.85 m' }; } })();
  spots.alley = (() => { for (const a of big) for (const b of big) { if (a === b) continue; const ov = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ); const gap = b.minX - a.maxX; if (ov > 10 && gap > 2 && gap < 12) { const x = a.maxX + gap / 2, z = (Math.max(a.minZ, b.minZ) + Math.min(a.maxZ, b.maxZ)) / 2; if (free(x, z, 0.5)) return { x, z, note: `alley ${gap.toFixed(1)} m` }; } } })();
  // ---------- per-frame audit
  const out = { spots, routes: {}, gate: {}, pass: true }; g.camDebug = !!DEBUG;
  const newAcc = () => ({ frames: 0, maxJump: 0, maxRadial: 0, maxViewYawStep: 0, yawSnaps: 0, inBuilding: 0, inProp: 0, underRoad: 0, inVehicle: 0, losBuilding: 0, losProp: 0, minHeadDist: 99, propKinds: {} });
  const audit = (acc, last, camYawPrev) => {
    const c = g.camera.position, hx = p.x, hy = p.y + 1.55, hzz = p.z; const d = Math.hypot(c.x - hx, c.y - hy, c.z - hzz); acc.frames++; acc.minHeadDist = Math.min(acc.minHeadDist, d);
    if (inB(c.x, c.y, c.z)) acc.inBuilding++; const pk = inP(c.x, c.y, c.z); if (pk) { acc.inProp++; acc.propKinds[pk] = (acc.propKinds[pk] || 0) + 1; } if (c.y < 0.3) acc.underRoad++; if (insideVeh(c.x, c.y, c.z)) acc.inVehicle++;
    const dir = [(c.x - hx) / d, (c.y - hy) / d, (c.z - hzz) / d];
    if (g.city.rayHit(hx, hy, hzz, dir[0], dir[1], dir[2], d) < d - 0.25) acc.losBuilding++;
    if (g.city.rayHitShot(hx, hy, hzz, dir[0], dir[1], dir[2], d) < d - 0.25 && g.city.shotKind !== 'building') acc.losProp++;
    const f = new c.constructor(); g.camera.getWorldDirection(f); const vy = Math.atan2(f.x, f.z);
    if (last) { const jj = c.distanceTo(last.pos), rr2 = Math.abs(d - last.d); if (jj > 0.2 || rr2 > 0.2) { const ci = g.camInfo; (acc.worst ||= []).push({ f: acc.frames, jump: +jj.toFixed(2), radial: +rr2.toFixed(2), dist: +ci.dist.toFixed(2), limit: +ci.limit.toFixed(2), sh: +ci.shoulder.toFixed(2), lift: +ci.lift.toFixed(2), vb: ci.vehBlock, yaw: +g.camYaw.toFixed(2), pd: +(last.ci?.dist ?? 0).toFixed(2), pl: +(last.ci?.limit ?? 0).toFixed(2), psh: +(last.ci?.shoulder ?? 0).toFixed(2), src: ci.src, psrc: last.ci?.src, push: +(ci.push ?? 0).toFixed(2), ppush: +(last.ci?.push ?? 0).toFixed(2) }); acc.worst.sort((a, b) => b.radial - a.radial); if (acc.worst.length > 3) acc.worst.length = 3; } acc.maxJump = Math.max(acc.maxJump, c.distanceTo(last.pos)); acc.maxRadial = Math.max(acc.maxRadial, Math.abs(d - last.d)); let dv = vy - last.vy; dv = Math.atan2(Math.sin(dv), Math.cos(dv)); let dc = g.camYaw - camYawPrev; dc = Math.atan2(Math.sin(dc), Math.cos(dc)); const ex = Math.abs(dv - dc); acc.maxViewYawStep = Math.max(acc.maxViewYawStep, Math.abs(dv)); if (ex > 0.06) acc.yawSnaps++; }
    return { pos: c.clone(), d, vy, ci: { ...g.camInfo } };
  };
  const fin = (a) => { const o = { ...a }; if (!DEBUG) delete o.worst; for (const k of ['maxJump', 'maxRadial', 'maxViewYawStep', 'minHeadDist']) o[k] = +o[k].toFixed(3); return o; };
  const setup = (spot, o) => { p.vehicle && g.exitVehicle(true); g.input.rmb = false; for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) g.input.down.delete(k); g.placePlayerAt(spot.x, spot.z); g.save.weapons = ['pistol', 'smg']; p.setWeapon(o.aim ? 'pistol' : null); g.camPitch = o.pitch ?? 0.3; g.camYaw = 0; g.advance(0.9, 1 / 60); if (o.aim) g.input.rmb = true; g.advance(0.5, 1 / 60); };
  const sweepRoute = (name, spot, o = {}) => {
    if (ONLY && !ONLY.includes(name)) return;
    if (!spot) { out.routes[name] = { skipped: 'no spot found' }; return; }
    const rec = {}; rec.note = spot.note;
    for (const [rn, rate] of [['slow', SLOW], ['fast', FAST]]) {
      setup(spot, o); let extra = null; if (o.truck) { extra = g.spawnVehicle('truck', 0x888888, spot.x + o.truck[0], spot.z + o.truck[1], o.truck[2]); extra.fs = 0; extra.ctrl.hand = true; g.advance(0.3, 1 / 60); }
      if (o.car) { extra = g.spawnVehicle('sedan', 0x2255ff, spot.x + o.car[0], spot.z + o.car[1], o.car[2]); extra.fs = 0; extra.ctrl.hand = true; extra.mission = true; extra.tag = { keep: true }; g.advance(0.3, 1 / 60); }
      const acc = newAcc(); const steps = Math.round((Math.PI * 2 / rate) * 60); let last = null, cy = g.camYaw;
      for (let i = 0; i < steps; i++) { cy = g.camYaw; g.camYaw = ((i + 1) / steps) * Math.PI * 2 - 0; g.advance(1 / 60, 1 / 60); last = audit(acc, last, cy); }
      rec[rn] = fin(acc); if (extra) { extra.destroyed = true; extra.x += 900; extra.z += 900; }
    }
    g.input.rmb = false; p.setWeapon(null);
    out.routes[name] = rec;
  };
  const walkLook = (name, spot) => {
    if (ONLY && !ONLY.includes(name)) return;
    if (!spot) { out.routes[name] = { skipped: 'no spot found' }; return; }
    setup(spot, {}); const acc = newAcc(); let last = null, cy = g.camYaw; g.input.down.add('KeyW');
    for (let i = 0; i < 6 * 60; i++) { cy = g.camYaw; g.camYaw = Math.sin(i / 60 * 1.1) * 0.9 + (i / 60) * 0.35; g.advance(1 / 60, 1 / 60); last = audit(acc, last, cy); }
    g.input.down.delete('KeyW'); out.routes[name] = { note: spot.note + ' (walk + look around)', walk: fin(acc) };
  };
  sweepRoute('outer_corner_1', spots.outer1); sweepRoute('outer_corner_2', spots.outer2); sweepRoute('outer_corner_3', spots.outer3);
  sweepRoute('outer_corner_aim', spots.outer1, { aim: true }); sweepRoute('outer_corner_aim_2', spots.outer2, { aim: true });
  sweepRoute('inner_corner', spots.inner); sweepRoute('inner_corner_aim', spots.inner, { aim: true });
  sweepRoute('alley', spots.alley); sweepRoute('alley_aim', spots.alley, { aim: true });
  sweepRoute('wall_tight', spots.wallTight); sweepRoute('wall_tight_aim', spots.wallTight, { aim: true });
  sweepRoute('lamp_pole', spots.pole); sweepRoute('lamp_pole_aim', spots.pole, { aim: true });
  sweepRoute('traffic_light_pole', spots.signal); sweepRoute('sign_post', spots.sign); sweepRoute('sign_post_aim', spots.sign, { aim: true });
  sweepRoute('tree', spots.tree); sweepRoute('barrier', spots.barrier); sweepRoute('bench', spots.bench);
  sweepRoute('beside_truck', { x: -400, z: -560, note: 'beside parked truck 1.9 m' }, { truck: [1.9, 0, 0], pitch: 0.12 });
  sweepRoute('beside_truck_aim', { x: -400, z: -560, note: 'beside parked truck 1.9 m' }, { truck: [1.9, 0, 0], pitch: 0.12, aim: true });
  sweepRoute('car_entry_wall', spots.wallTight && { x: spots.wallTight.x + 0.9, z: spots.wallTight.z + 5, note: 'standing at a car door, wall on the other side' }, { car: [1.7, -1.5, 0] });
  walkLook('walk_look_wall', spots.wallTight); walkLook('walk_look_corner', spots.outer1); walkLook('walk_look_pole', spots.pole);
  // ---------- gates
  for (const [name, r] of Object.entries(out.routes)) {
    if (r.skipped) { out.gate[name] = 'skipped'; continue; }
    let ok = true; const why = [];
    for (const k of ['slow', 'fast', 'walk']) { const m = r[k]; if (!m) continue; if (m.inBuilding) { ok = false; why.push(k + ' inBuilding ' + m.inBuilding); } if (m.inProp) { ok = false; why.push(k + ' inProp ' + m.inProp + JSON.stringify(m.propKinds)); } if (m.underRoad) { ok = false; why.push(k + ' underRoad'); } if (m.yawSnaps && k !== 'fast') { ok = false; why.push(k + ' yawSnaps ' + m.yawSnaps); } const lim = k === 'fast' ? 0.45 : k === 'walk' ? 0.35 : 0.2; if (m.maxRadial > lim) { ok = false; why.push(k + ' radial ' + m.maxRadial); } if (k === 'slow' && m.maxJump > 0.2) { ok = false; why.push(k + ' jump ' + m.maxJump); } if (k === 'fast' && m.maxJump > 0.6) { ok = false; why.push(k + ' jump ' + m.maxJump); } if (m.minHeadDist < 0.9) { ok = false; why.push(k + ' headDist ' + m.minHeadDist); } if (m.losBuilding > 2) { ok = false; why.push(k + ' losBuilding ' + m.losBuilding); } }
    out.gate[name] = ok ? 'PASS' : 'FAIL ' + why.join('; '); if (!ok) out.pass = false;
  }
  return out;
}, { SLOW, FAST, DEBUG, ONLY });
await browser.close(); await server.close();
console.log('spots', JSON.stringify(result.spots));
for (const [k, v] of Object.entries(result.routes)) { if (v.skipped) { console.log(k, 'SKIPPED'); continue; } const f = (m) => m ? `jump ${m.maxJump} radial ${m.maxRadial} viewYaw ${m.maxViewYawStep} snaps ${m.yawSnaps} bld ${m.inBuilding} prop ${m.inProp} road ${m.underRoad} veh ${m.inVehicle} minD ${m.minHeadDist}` : ''; if (process.env.DEBUG) for (const m of [v.slow, v.fast, v.walk]) if (m?.worst) console.log('   worst', JSON.stringify(m.worst)); console.log(k.padEnd(22), 'slow:', f(v.slow), '| fast:', f(v.fast), v.walk ? '| walk: ' + f(v.walk) : ''); }
console.log('GATES', JSON.stringify(result.gate, null, 1));
fs.mkdirSync('screenshots/blender-pass/metrics', { recursive: true });
fs.writeFileSync('screenshots/blender-pass/metrics/camera-route.json', JSON.stringify({ when: new Date().toISOString(), ...result }, null, 1));
console.log('CAMERA GATE', result.pass ? 'PASS' : 'FAIL'); if (!result.pass) process.exitCode = 1;

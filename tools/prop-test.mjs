// OFFICIAL prop-collision test:  node tools/prop-test.mjs   (npm run test:props)
//  A  bullets: real fireWeapon() from a camera aimed at every prop kind (pole, signal, sign, tree, barrier, bench, bin, hydrant, bollard, rooftop billboard); control shot 2.5 m beside it must NOT hit it
//  B  player: walks straight into every prop kind (Actor.moveBy, the same call the game uses) - centre must stay >= 0.40 m outside the collider
//  C  NPC soak: 120 s of the live pedestrian system - peds inside a prop/building, peds stuck (not moving, not waiting at a crossing)
//  D  vehicles: a car driven at full throttle into a pole / signal / tree / barrier must not end up inside it
import puppeteer from 'puppeteer-core'; import { preview } from 'vite'; import fs from 'node:fs';
const PORT = 5400 + Math.floor(Math.random() * 400);
const server = await preview({ root: process.cwd(), preview: { port: PORT, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage(); page.on('pageerror', (e) => console.log('PE', e.message));
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: 'medium', post: false, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: false })); } catch {} });
await page.goto(`http://127.0.0.1:${PORT}/?debug=1`); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
const SOAK = Number(process.env.SOAK || 120);
const out = await page.evaluate(async ({ SOAK }) => {
  const g = window.__game, p = g.player;
  g.manual = true; g.startNewGame(); g.god = true; g.sky.frozen = true; g.settings.cutscenes = false; g.missions.abort?.(); let n0 = 0; while (g.state === 'dialogue' && n0++ < 20) g.ui.nextLine();
  g.advance(0.5);
  const all = (() => { const s = new Set(); for (const l of g.city.colliders) for (const a of l) s.add(a); return [...s]; })();
  const bld = all.filter((a) => !a.thin), props = all.filter((a) => a.thin);
  const inRange = (a) => Math.abs((a.minX + a.maxX) / 2) < 470 && Math.abs((a.minZ + a.maxZ) / 2) < 470;
  const free = (x, z, r = 0.5) => !g.city.collideCircle(x, z, r).hit;
  const kinds = ['lamp', 'signal', 'sign', 'tree', 'barrier', 'bench', 'bin', 'hydrant', 'bollard', 'billboard'];
  const res = { bullets: {}, walk: {}, ped: {}, veh: {}, counts: {} };
  for (const k of kinds) res.counts[k] = props.filter((a) => a.kind === k).length;
  const rand0 = Math.random; // spread is random: pin it to the centre so the test is deterministic
  // ---------------- A: bullets
  g.save.weapons = ['pistol', 'smg']; p.setWeapon('pistol'); p.vehicle && g.exitVehicle(true);
  for (const k of kinds) {
    const list = props.filter((a) => a.kind === k && inRange(a)); const r = { tried: 0, blocked: 0, controlHit: 0, fails: [] };
    let used = 0;
    for (const a of list) {
      if (used >= 6) break;
      const cx = (a.minX + a.maxX) / 2, cz = (a.minZ + a.maxZ) / 2, ty = k === 'billboard' ? (a.y0 + a.h) / 2 : Math.max(0.35, Math.min(1.6, (a.h + (a.y0 ?? 0)) / 2));
      let found = null;
      outer: for (const dist of [7, 10, 14, 20, 28]) for (let q = 0; q < 16; q++) {
        const ph = q * Math.PI / 8, sx = cx + Math.cos(ph) * dist, sz = cz + Math.sin(ph) * dist; if (k !== 'billboard' && !free(sx, sz, 0.4)) continue;
        const ey = k === 'billboard' ? ty : 1.6, dx = cx - sx, dz = cz - sz, dy = ty - ey, L = Math.hypot(dx, dy, dz);   // a rooftop billboard is shot from a point at its own height (a gunman on a neighbouring roof / helicopter)
        if (g.city.rayHit(sx, ey, sz, dx / L, dy / L, dz / L, L - 0.4) < L - 0.4) continue;
        found = { sx, sz, ph, dist, ey }; break outer;
      }
      if (!found) continue; used++; r.tried++;
      const shoot = (tx, tz, tyy) => { g.camera.position.set(found.sx, found.ey, found.sz); g.camera.lookAt(tx, tyy, tz); g.camera.updateMatrixWorld(); g.fireCd = 0; Math.random = () => 0.5; try { g['fireWeapon'](); } finally { Math.random = rand0; } return g.lastShot; };
      const s1 = shoot(cx, cz, ty), stopKinds = ['building', ...kinds];   // blocked = the bullet stopped at/before the target, on this prop or on another obstacle in front of it
      if (s1.kind === k) r.blocked++; else if (s1.kind && stopKinds.includes(s1.kind) && s1.t <= found.dist + 0.3) { r.blocked++; r.otherFirst = (r.otherFirst || 0) + 1; } else r.fails.push({ at: [Math.round(cx), Math.round(cz)], got: s1.kind, t: +s1.t.toFixed(1) });
      // control: aim past the prop's silhouette (half diagonal + 1.2 m, perpendicular to the line of fire): this prop must not stop the bullet
      const px = -Math.sin(found.ph), pz = Math.cos(found.ph), off = Math.hypot(a.maxX - a.minX, a.maxZ - a.minZ) / 2 + 1.2; const s2 = shoot(cx + px * off, cz + pz * off, ty);
      const sh = { x: found.sx, z: found.sz }; const along = (a.minX + a.maxX) / 2 === cx ? 1 : 1; if (s2.kind === k) { const hx = found.sx + (cx + px * off - found.sx) / Math.hypot(cx + px * off - found.sx, cz + pz * off - found.sz) * s2.t, hz = found.sz + (cz + pz * off - found.sz) / Math.hypot(cx + px * off - found.sx, cz + pz * off - found.sz) * s2.t; if (hx > a.minX - 0.1 && hx < a.maxX + 0.1 && hz > a.minZ - 0.1 && hz < a.maxZ + 0.1) r.controlHit++; }
    }
    res.bullets[k] = r;
  }
  // ---------------- B: player walks into every prop
  for (const k of kinds.filter((x) => x !== 'billboard')) {
    const list = props.filter((a) => a.kind === k && inRange(a)); const r = { tried: 0, minClear: 99, inside: 0 };
    let used = 0;
    for (const a of list) {
      if (used >= 6) break;
      const cx = (a.minX + a.maxX) / 2, cz = (a.minZ + a.maxZ) / 2; let found = null;
      outer: for (let q = 0; q < 16; q++) { const ph = q * Math.PI / 8, sx = cx + Math.cos(ph) * 3, sz = cz + Math.sin(ph) * 3; let ok = free(sx, sz, 0.45); for (let t = 0; t <= 3 && ok; t += 0.5) if (!free(sx - Math.cos(ph) * t, sz - Math.sin(ph) * t, 0.2) && t < 2.4) ok = false; if (ok) { found = { sx, sz, ph }; break outer; } }
      if (!found) continue; used++; r.tried++;
      p.x = found.sx; p.z = found.sz; const dx = -Math.cos(found.ph), dz = -Math.sin(found.ph);
      for (let i = 0; i < 180; i++) { p.moveBy(dx * 0.08, dz * 0.08, g.city); const qx = Math.max(a.minX, Math.min(a.maxX, p.x)), qz = Math.max(a.minZ, Math.min(a.maxZ, p.z)); const d = Math.hypot(p.x - qx, p.z - qz); r.minClear = Math.min(r.minClear, d); if (p.x > a.minX && p.x < a.maxX && p.z > a.minZ && p.z < a.maxZ) r.inside++; }
    }
    r.minClear = +r.minClear.toFixed(2); res.walk[k] = r;
  }
  // ---------------- D: vehicles at full throttle into props
  for (const k of ['lamp', 'signal', 'tree', 'barrier', 'bench']) {
    const list = props.filter((a) => a.kind === k && inRange(a)); const r = { tried: 0, inside: 0, minClear: 99, speedAtImpact: [] };
    let used = 0;
    for (const a of list) {
      if (used >= 3) break;
      const cx = (a.minX + a.maxX) / 2, cz = (a.minZ + a.maxZ) / 2; let found = null;
      outer: for (let q = 0; q < 16; q++) { const ph = q * Math.PI / 8, c = Math.cos(ph), s = Math.sin(ph); let ok = true; for (let t = 3; t <= 16; t += 1) if (!free(cx + c * t, cz + s * t, 1.3)) { ok = false; break; } if (ok) { found = { sx: cx + c * 16, sz: cz + s * 16, ph }; break outer; } }
      if (!found) continue; used++; r.tried++;
      const heading = Math.atan2(-Math.cos(found.ph), -Math.sin(found.ph));  // forward vector is (sin h, cos h)
      const v = g.spawnVehicle('sedan', 0x2255ff, found.sx, found.sz, heading, 'mission'); v.mission = true; v.tag = { keep: true, noEnter: true }; v.hp = 9999;
      let maxFs = 0;
      for (let i = 0; i < 360; i++) { v.ctrl.throttle = 1; v.ctrl.steer = 0; g.advance(1 / 60, 1 / 60); maxFs = Math.max(maxFs, Math.abs(v.fs)); const qx = Math.max(a.minX, Math.min(a.maxX, v.x)), qz = Math.max(a.minZ, Math.min(a.maxZ, v.z)); const d = Math.hypot(v.x - qx, v.z - qz); r.minClear = Math.min(r.minClear, d); if (v.x > a.minX && v.x < a.maxX && v.z > a.minZ && v.z < a.maxZ) r.inside++; }
      r.speedAtImpact.push(+maxFs.toFixed(1)); v.destroyed = true; g.removeVehicle?.(v); v.remove = true;
    }
    r.minClear = +r.minClear.toFixed(2); res.veh[k] = r;
  }
  g.vehicles.filter((v) => v.mission && v.tag?.noEnter).forEach((v) => { v.remove = true; });
  // ---------------- C: NPC soak
  p.vehicle && g.exitVehicle(true); g.placePlayerAt(-60, -80); g.heat = 0; g.police.reset?.(); g.stars = 0; g.advance(4, 1 / 30);
  const st = { samples: 0, inProp: 0, inBuilding: 0, propKinds: {}, stuckPeds: 0, stuckEvents: [], pedsSeen: new Set(), maxPeds: 0 }; const hist = new Map();
  const T = SOAK; let tt = 0;
  while (tt < T) {
    g.advance(0.5, 1 / 30); tt += 0.5;
    for (const a of g.peds.peds) {
      if (a.dead) continue; st.samples++; st.pedsSeen.add(a); st.maxPeds = Math.max(st.maxPeds, g.peds.peds.length);
      for (const o of props) if (a.x > o.minX - 0.05 && a.x < o.maxX + 0.05 && a.z > o.minZ - 0.05 && a.z < o.maxZ + 0.05) { st.inProp++; st.propKinds[o.kind] = (st.propKinds[o.kind] || 0) + 1; break; }
      for (const o of bld) if (a.x > o.minX && a.x < o.maxX && a.z > o.minZ && a.z < o.maxZ) { st.inBuilding++; break; }
      let h = hist.get(a); if (!h) { h = { x: a.x, z: a.z, t: 0 }; hist.set(a, h); }
      const moved = Math.hypot(a.x - h.x, a.z - h.z);
      if (moved > 0.6 || a.fleeT > 0 && moved > 0.3) { h.x = a.x; h.z = a.z; h.t = 0; h.flag = false; } else { h.t += 0.5; const wait = a.tag?.waitT > 0 || (a.tag?.cross >= 0 && !a.tag?.go); if (h.t >= 8 && !wait && !h.flag) { h.flag = true; st.stuckPeds++; if (st.stuckEvents.length < 6) st.stuckEvents.push({ x: Math.round(a.x), z: Math.round(a.z), t: h.t, flee: +a.fleeT.toFixed(1) }); } }
    }
  }
  st.pedsSeen = st.pedsSeen.size; res.ped = st; res.soakSeconds = T;
  return res;
}, { SOAK });
fs.mkdirSync('screenshots/blender-pass/metrics', { recursive: true });
const fails = [];
for (const [k, r] of Object.entries(out.bullets)) { if (out.counts[k] && r.tried === 0) fails.push(`bullet ${k}: no test position`); if (r.tried && r.blocked < r.tried) fails.push(`bullet ${k}: blocked ${r.blocked}/${r.tried} ${JSON.stringify(r.fails.slice(0, 2))}`); if (r.controlHit) fails.push(`bullet ${k}: control shot hit prop ${r.controlHit}x`); }
for (const [k, r] of Object.entries(out.walk)) { if (r.tried && (r.inside || r.minClear < 0.40)) fails.push(`walk ${k}: inside ${r.inside}, minClear ${r.minClear}`); }
for (const [k, r] of Object.entries(out.veh)) { if (r.inside) fails.push(`vehicle ${k}: inside ${r.inside}`); }
if (out.ped.inProp > 0) fails.push(`ped inProp ${out.ped.inProp} ${JSON.stringify(out.ped.propKinds)}`); if (out.ped.inBuilding > 0) fails.push(`ped inBuilding ${out.ped.inBuilding}`); if (out.ped.stuckPeds > 0) fails.push(`ped stuck ${out.ped.stuckPeds} ${JSON.stringify(out.ped.stuckEvents.slice(0, 3))}`);
out.gate = fails.length ? 'FAIL' : 'PASS'; out.fails = fails;
fs.writeFileSync('screenshots/blender-pass/metrics/prop-test.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1)); console.log('PROP GATE', out.gate, fails);
await browser.close(); await server.close(); process.exit(out.gate === 'PASS' ? 0 : 1);

// Foot-contact quality probe (sole vertices of the skinned shoe meshes, world space).
// OFFICIAL foot-contact test:  node tools/foot-contact.mjs   (npm run test:feet)
// Measures the REAL skinned shoe vertices in world space: penetration, stance-foot height error, planted-foot drift, flight frames.
// Gate: penetration < 1 cm, stance height err < 1 cm, planted drift < 1 cm, no flight frames in walking / armed gaits (jog+sprint legitimately have a flight phase).
import puppeteer from 'puppeteer-core'; import { preview } from 'vite';
const PORT = 4300 + Math.floor(Math.random() * 500);
const server = await preview({ root: process.cwd(), preview: { port: PORT, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], defaultViewport: { width: 640, height: 360 } });
const page = await browser.newPage(); page.on('pageerror', e => console.log('PE', e.message));
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: 'low', post: false, sens: 1, music: 0, sfx: 0, fps: false, weather: 'clear', cutscenes: false })); } catch {} });
await page.goto(`http://127.0.0.1:${PORT}/?debug=1`); await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 180000 });
const MODES = {
  idle: { keys: [], secs: 2 },
  walk1_0: { keys: [], secs: 4, force: 1.0 },
  walk1_4: { keys: [], secs: 4, force: 1.4 },
  walk2_2: { keys: [], secs: 4, force: 2.2 },
  trot3_2: { keys: [], secs: 4, force: 3.2 },
  jog: { keys: ['KeyW'], secs: 4 },
  sprint: { keys: ['KeyW', 'ShiftLeft'], secs: 4 },
  armed_walk: { keys: ['KeyW'], secs: 4, weapon: 'pistol', rmb: true },
  armed_back: { keys: ['KeyS'], secs: 3, weapon: 'pistol', rmb: true, z: -540 },
  armed_strafe: { keys: ['KeyD'], secs: 3, weapon: 'pistol', rmb: true, z: -560 },
};
const only = (process.env.MODES || '').split(',').filter(Boolean);
const res = {};
for (const [name, m] of Object.entries(MODES)) {
  if (only.length && !only.includes(name)) continue;
  res[name] = await page.evaluate(({ m }) => {
    const g = window.__game; if (g.state === 'menu') { g.manual = true; g.startNewGame(); g.god = true; g.sky.frozen = true; g.settings.cutscenes = false; g.missions.abort?.(); let n = 0; while (g.state === 'dialogue' && n++ < 20) g.ui.nextLine(); }
    const p = g.player; p.vehicle && g.exitVehicle(true); g.placePlayerAt(-400, m.z ?? -560); g.camYaw = 0; p.yaw = 0; p.walkOnly = m.walkOnly || 0; g.save.weapons = ['pistol', 'smg']; p.setWeapon(m.weapon || null);
    for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft']) g.input.down.delete(k); g.input.rmb = !!m.rmb;
    g.advance(0.5, 1 / 60); for (const k of m.keys) g.input.down.add(k); const fz = m.force ? (() => { const D = 1 / 60; return () => { p.z += m.force * D; p.x = p.x; }; })() : null; if (fz) { for (let i = 0; i < 60; i++) { fz(); g.advance(1 / 60, 1 / 60); } } else g.advance(1.0, 1 / 60);
    const V = p.model.group.position.constructor; const tmp = new V(); const mesh = p.model.mesh; const geo = mesh.geometry; const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
    const ids = [[], []]; for (let i = 0; i < si.count; i++) { if (sw.getX(i) > 0.9) { if (si.getX(i) === 15) ids[0].push(i); if (si.getX(i) === 16) ids[1].push(i); } }
    const sample = () => { p.model.group.updateMatrixWorld(true); mesh.skeleton.update(); return ids.map((L) => L.map((i) => { mesh.getVertexPosition(i, tmp); tmp.applyMatrix4(mesh.matrixWorld); return [tmp.x, tmp.y, tmp.z]; })); };
    const N = Math.round(m.secs * 60); let stH = 0, stF = 0, flight = 0; let minY = 9, floatMax = -9, floatFrames = 0, frames = 0; const CT = 0.006; const track = [new Map(), new Map()]; const drifts = []; let prevS = null, perFrame = [];
    for (let f = 0; f < N; f++) {
      if (fz) fz(); g.advance(1 / 60, 1 / 60); const S = sample(); frames++; const anySt = p.stance[0] || p.stance[1]; if (!anySt) flight++;
      const low = S.map((L) => Math.min(...L.map((q) => q[1]))); minY = Math.min(minY, low[0], low[1]);
      const m2 = Math.min(low[0], low[1]); if (m2 > floatMax) floatMax = m2; if (m2 > 0.01) floatFrames++;
      for (let s = 0; s < 2; s++) {
        const stN = p.stance[s]; if (stN) { stH = Math.max(stH, Math.abs(low[s])); stF++; } const inC = new Set(); S[s].forEach((q, k) => { if (q[1] < CT && stN) inC.add(k); });
        for (const k of [...track[s].keys()]) if (!inC.has(k)) { const t = track[s].get(k); if (t.n >= 3) { drifts.push(t.max); (window.__dbgT ||= []).push(t); } track[s].delete(k); }
        inC.forEach((k) => { const q = S[s][k]; let t = track[s].get(k); if (!t) { t = { x0: q[0], z0: q[2], n: 0, max: 0, f0: f, k, s }; track[s].set(k, t); } (t.tr ||= []).push([f, +q[0].toFixed(3), +q[1].toFixed(3), +q[2].toFixed(3)]); t.n++; t.max = Math.max(t.max, Math.hypot(q[0] - t.x0, q[2] - t.z0)); });
        if (prevS) { S[s].forEach((q, k) => { if (q[1] < CT && prevS[s][k][1] < CT && p.stance[s]) perFrame.push(Math.hypot(q[0] - prevS[s][k][0], q[2] - prevS[s][k][2]) * 60); }); }
      }
      prevS = S;
    }
    for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft']) g.input.down.delete(k); g.input.rmb = false;
    drifts.sort((a, b) => a - b); perFrame.sort((a, b) => a - b); const q = (a, f) => a.length ? a[Math.min(a.length - 1, Math.floor(a.length * f))] : 0;
    
    return { stanceHeightErrCm: +(stH * 100).toFixed(2), stanceFrames: stF, flightFrames: flight, speed: +p.animSpeed.toFixed(2), penetrationCm: +Math.max(0, -minY * 100).toFixed(2), floatMaxCm: +(floatMax * 100).toFixed(2), floatFrames, frames, driftP50cm: +(q(drifts, 0.5) * 100).toFixed(2), driftP95cm: +(q(drifts, 0.95) * 100).toFixed(2), driftMaxCm: +(q(drifts, 1) * 100).toFixed(2), contactSeq: drifts.length, slipSpeedP95: +q(perFrame, 0.95).toFixed(3) };
  }, { m });
  console.log(name, JSON.stringify(res[name]));
}
await browser.close(); await server.close();
import fs from 'node:fs';
const gate = {}; let pass = true;
for (const [n, r] of Object.entries(res)) { const run = /^(jog|sprint)$/.test(n); const ok = r.penetrationCm < 1 && r.stanceHeightErrCm < 1 && r.driftMaxCm < 1 && (run || r.flightFrames === 0); gate[n] = ok; if (!ok) pass = false; }
fs.mkdirSync('screenshots/blender-pass/metrics', { recursive: true });
fs.writeFileSync('screenshots/blender-pass/metrics/foot-contact.json', JSON.stringify({ when: new Date().toISOString(), pass, gate, res }, null, 1));
console.log('FOOT GATE', pass ? 'PASS' : 'FAIL', JSON.stringify(gate)); if (!pass) process.exitCode = 1;

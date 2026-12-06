// Conservative timed-step audit: estimates the *minimum* human time for each timed step from road distances and flags tight timers.
// Prints a table and the TIMER_TUNING object used by src/game/missions.ts. Human feel is NOT confirmed — see PLAYTEST_CHECKLIST.md.
import fs from 'node:fs';
const story = JSON.parse(fs.readFileSync('src/data/story.json', 'utf8')); const P = story.pois;
const pt = (v) => (typeof v === 'string' ? [P[v].x, P[v].z] : v); const man = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
const out = {}; const rows = [];
for (const c of story.chapters) for (const m of c.missions) {
  let cur = pt(m.start); (m.steps || []).forEach((st, si) => {
    let est = 0;
    if (st.type === 'reach') { const to = pt(st.to); est = man(cur, to) / 18 + (st.car ? 10 : 0); cur = to; }
    else if (st.type === 'race') { let d = 0, p = cur; for (const cp of st.cps) { const q = pt(cp); d += man(p, q); p = q; } est = d / 24 + 6; cur = p; }
    else if (st.type === 'collect') { est = (st.n * st.radius * 0.9 * 1.3) / 14 + 10; cur = pt(st.center); }
    if (st.time) {
      const target = Math.ceil((est * 1.5) / 5) * 5; const tuned = Math.max(st.time, target);
      rows.push({ id: m.id, step: si, type: st.type, orig: st.time, estMin: Math.round(est), ratio: +(st.time / est).toFixed(2), tuned });
      if (tuned !== st.time) (out[m.id] ||= {})[si] = tuned;
    }
  });
}
console.table(rows); console.log('TIMER_TUNING =', JSON.stringify(out));
fs.writeFileSync('timer-audit.json', JSON.stringify({ rows, TIMER_TUNING: out }, null, 2));

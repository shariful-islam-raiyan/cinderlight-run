/** One shared traffic-signal clock used by the visual lights (city.ts), the traffic AI and the pedestrians.
 *  axis 0 = vehicles travelling along X, axis 1 = vehicles travelling along Z. 4 phases x 6 s:
 *  0: axis0 green / axis1 red, 1: axis0 amber, 2: axis1 green / axis0 red, 3: axis1 amber. */
export type Sig = 'g' | 'y' | 'r';
export const PHASE_LEN = 6;
/** Signals run on simulation time (not wall time) so they pause with the game and tests are deterministic. */
let SIM_T = 0;
export const sigClock = () => SIM_T;
export const advanceSig = (dt: number) => { SIM_T += dt; };
export const phaseOf = (t: number) => Math.floor(t / PHASE_LEN) % 4;
export function signalFor(axis: number, t = sigClock()): Sig {
  const ph = phaseOf(t);
  if (axis === 0) return ph === 0 ? 'g' : ph === 1 ? 'y' : 'r';
  return ph === 2 ? 'g' : ph === 3 ? 'y' : 'r';
}
/** Seconds until this axis next turns red (0 if already red) and seconds red remains. */
export function redInfo(axis: number, t = sigClock()) {
  const ph = phaseOf(t); const inPh = t % PHASE_LEN; const s = signalFor(axis, t);
  if (s === 'r') { const redPhases = axis === 0 ? [2, 3] : [0, 1]; let left = PHASE_LEN - inPh; let p = (ph + 1) % 4; while (redPhases.includes(p) && left < 12) { left += PHASE_LEN; p = (p + 1) % 4; } return { s, untilRed: 0, redLeft: left }; }
  const greenPhase = axis === 0 ? 0 : 2; const toRed = ((greenPhase + 2 - ph + 4) % 4) * PHASE_LEN - inPh; return { s, untilRed: toRed, redLeft: 0 };
}

// All audio is synthesized with Web Audio (no audio files, no copyrighted music or voices).
// Design rules for a non-harsh mix: every pitched voice runs through a low-pass that tracks its
// fundamental (saw/square harmonics never reach the ear raw), every envelope has a soft attack,
// continuous beds sit on their own bus so dialogue can duck music + ambience, and one-shots can
// be stereo-panned / distance-dulled from the listener position the game feeds in each frame.
export type MusicMode = 'menu' | 'game' | 'chase' | 'cinema' | 'off';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export class AudioSys {
  ctx: AudioContext | null = null;
  master!: GainNode; musicGain!: GainNode; sfxGain!: GainNode; ambGain!: GainNode; verb!: ConvolverNode; verbSend!: GainNode;
  // continuous voices
  private eng1!: OscillatorNode; private eng2!: OscillatorNode; private engLp!: BiquadFilterNode; engGain!: GainNode; private engNoiseGain!: GainNode; private engNoiseBp!: BiquadFilterNode;
  private sirA!: OscillatorNode; private sirB!: OscillatorNode; private sirLfo!: OscillatorNode; sirGain!: GainNode; private sirPan!: StereoPannerNode;
  private skidGain!: GainNode; private rainGain!: GainNode; private rainPatGain!: GainNode; private cityGain!: GainNode; private trafficGain!: GainNode;
  private windGain!: GainNode; private waveGain!: GainNode; private cricketGain!: GainNode; private cricketDepth!: GainNode;
  musicVol = 0.5; sfxVol = 0.7;
  private duckK = 1; // 1 = full, ~0.35 under dialogue
  private musicTimer: number | null = null; private step = 0; private mode: MusicMode = 'menu'; private nextStepT = 0;
  private noiseBuf: AudioBuffer | null = null;
  private gear = 0; private shiftT = 0;
  private listener = { x: 0, z: 0, yaw: 0 };
  private lastStepAt = 0; private stepSide = 1; private lastSpeakAt = 0; private nextAmbEvent = 0;

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    try { const AC = window.AudioContext || (window as any).webkitAudioContext; this.ctx = new AC(); } catch { return; }
    const c = this.ctx!;
    // gentle glue compressor: catches stacked one-shots without pumping the beds
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 18; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.24;
    comp.connect(c.destination);
    this.master = c.createGain(); this.master.gain.value = 0.9; this.master.connect(comp);
    this.musicGain = c.createGain(); this.musicGain.connect(this.master);
    this.sfxGain = c.createGain(); this.sfxGain.connect(this.master);
    this.ambGain = c.createGain(); this.ambGain.connect(this.master);
    // small dark plate reverb (generated impulse, low-passed return) shared by music, stings, thunder
    this.verb = c.createConvolver(); const ir = c.createBuffer(2, c.sampleRate * 1.8, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; lp += 0.32 * (w - lp); d[i] = lp * Math.pow(1 - i / d.length, 2.2); } }
    this.verb.buffer = ir; this.verbSend = c.createGain(); this.verbSend.gain.value = 0.32;
    const verbLp = c.createBiquadFilter(); verbLp.type = 'lowpass'; verbLp.frequency.value = 3800;
    this.verbSend.connect(this.verb); this.verb.connect(verbLp); verbLp.connect(this.master);
    this.applyVolumes(0);
    const nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = nb.getChannelData(0);
    let pink = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; pink = pink * 0.94 + w * 0.06; d[i] = w * 0.55 + pink * 2.2; } // pinkish: less hiss, more body
    this.noiseBuf = nb;
    // engine: saw fundamental + triangle sub-octave through a soft low-pass, plus filtered exhaust noise.
    // (The old saw+square through a Q=3 filter was the main harshness while driving.)
    this.eng1 = c.createOscillator(); this.eng1.type = 'sawtooth'; this.eng2 = c.createOscillator(); this.eng2.type = 'triangle';
    this.engLp = c.createBiquadFilter(); this.engLp.type = 'lowpass'; this.engLp.frequency.value = 280; this.engLp.Q.value = 1.1;
    this.engGain = c.createGain(); this.engGain.gain.value = 0; const e2g = c.createGain(); e2g.gain.value = 0.8;
    this.eng1.connect(this.engLp); this.eng2.connect(e2g); e2g.connect(this.engLp); this.engLp.connect(this.engGain); this.engGain.connect(this.sfxGain);
    const ens = c.createBufferSource(); ens.buffer = nb; ens.loop = true; ens.playbackRate.value = 0.7;
    this.engNoiseBp = c.createBiquadFilter(); this.engNoiseBp.type = 'bandpass'; this.engNoiseBp.frequency.value = 420; this.engNoiseBp.Q.value = 0.6;
    this.engNoiseGain = c.createGain(); this.engNoiseGain.gain.value = 0;
    ens.connect(this.engNoiseBp); this.engNoiseBp.connect(this.engNoiseGain); this.engNoiseGain.connect(this.sfxGain); ens.start();
    this.eng1.start(); this.eng2.start();
    // siren: sine + soft triangle wail (no saw/square), panned toward the nearest cruiser
    this.sirA = c.createOscillator(); this.sirA.type = 'sine'; this.sirB = c.createOscillator(); this.sirB.type = 'triangle'; this.sirLfo = c.createOscillator(); this.sirLfo.frequency.value = 0.5;
    const lfoG = c.createGain(); lfoG.gain.value = 150; const base = c.createConstantSource(); base.offset.value = 780;
    this.sirLfo.connect(lfoG); lfoG.connect(this.sirA.frequency); lfoG.connect(this.sirB.frequency);
    base.connect(this.sirA.frequency); base.connect(this.sirB.frequency); this.sirB.detune.value = 1205; base.start(); // B ~ octave above A
    const sf = c.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 1000; sf.Q.value = 0.6;
    const sbG = c.createGain(); sbG.gain.value = 0.25;
    this.sirGain = c.createGain(); this.sirGain.gain.value = 0; this.sirPan = c.createStereoPanner();
    this.sirA.connect(sf); this.sirB.connect(sbG); sbG.connect(sf); sf.connect(this.sirGain); this.sirGain.connect(this.sirPan); this.sirPan.connect(this.sfxGain); this.sirGain.connect(this.verbSend);
    this.sirA.start(); this.sirB.start(); this.sirLfo.start();
    // continuous noise beds on the ambience bus: skid (sfx), rain wash + patter, city rumble,
    // traffic hiss, wind, surf, crickets. Slow LFOs keep them from sounding like a static loop.
    const bed = (type: BiquadFilterType, f: number, q: number, dest: GainNode = this.ambGain, rate = 1) => {
      const s = c.createBufferSource(); s.buffer = nb; s.loop = true; s.playbackRate.value = rate;
      const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      const g = c.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(dest); s.start(); return g;
    };
    this.skidGain = bed('bandpass', 1500, 1.6, this.sfxGain);
    this.rainGain = bed('lowpass', 1500, 0.4); this.rainPatGain = bed('highpass', 4200, 0.4, this.ambGain, 1.3);
    this.cityGain = bed('lowpass', 170, 0.5, this.ambGain, 0.6); this.trafficGain = bed('bandpass', 650, 0.4, this.ambGain, 0.85);
    this.windGain = bed('bandpass', 380, 0.7, this.ambGain, 0.5); this.waveGain = bed('lowpass', 520, 0.5, this.ambGain, 0.8);
    const cr = c.createOscillator(); cr.type = 'sine'; cr.frequency.value = 4200; const crAm = c.createOscillator(); crAm.frequency.value = 11;
    // AM depth is a separate gain driven by ambience(): a fixed-depth LFO made the tone audible regardless of target.
    this.cricketDepth = c.createGain(); this.cricketDepth.gain.value = 0;
    this.cricketGain = c.createGain(); this.cricketGain.gain.value = 0; crAm.connect(this.cricketDepth); this.cricketDepth.connect(this.cricketGain.gain);
    cr.connect(this.cricketGain); this.cricketGain.connect(this.ambGain); cr.start(); crAm.start();
    this.nextAmbEvent = c.currentTime + 6;
    this.startMusic();
  }
  private applyVolumes(tc: number) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    const set = (g: GainNode, v: number) => { if (tc > 0) g.gain.setTargetAtTime(v, t, tc); else g.gain.value = v; };
    set(this.musicGain, this.musicVol * 0.5 * (0.3 + 0.7 * this.duckK));
    set(this.sfxGain, this.sfxVol);
    set(this.ambGain, this.sfxVol * (0.55 + 0.45 * this.duckK));
  }
  setVolumes(music: number, sfx: number) { this.musicVol = music; this.sfxVol = sfx; this.applyVolumes(0.05); }
  /** Duck music + ambience under dialogue/cutscenes so lines sit on top of the mix. */
  duck(on: boolean) { this.duckK = on ? 0.35 : 1; this.applyVolumes(0.35); }
  /** Listener for spatial cues: player position + camera yaw (radians, forward = sin/cos). */
  setListener(x: number, z: number, yaw: number) { this.listener.x = x; this.listener.z = z; this.listener.yaw = yaw; }
  /** Stereo pan (-1..1) for a world position relative to the listener. */
  panFor(x: number, z: number): number {
    const dx = x - this.listener.x, dz = z - this.listener.z, d = Math.hypot(dx, dz) || 1;
    const rx = Math.cos(this.listener.yaw), rz = -Math.sin(this.listener.yaw); // camera right
    return Math.max(-0.85, Math.min(0.85, ((dx * rx + dz * rz) / d) * Math.min(1, d / 6)));
  }

  private panNode(pan: number, dest: AudioNode): AudioNode {
    if (!pan || !this.ctx) return dest;
    const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(dest); return p;
  }
  /** Soft-attack pitched voice, low-passed at ~5x fundamental so no raw saw/square edge survives. */
  private tone(freq: number, dur: number, type: OscillatorType, vol: number, dest: AudioNode, when = 0, slideTo?: number, wet = 0, pan = 0) {
    const c = this.ctx; if (!c) return; const t = c.currentTime + Math.max(0, when);
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.4;
    lp.frequency.value = Math.min(6500, Math.max(700, freq * 5));
    const g = c.createGain(); const atk = Math.min(0.03, dur * 0.25);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp); lp.connect(g); g.connect(this.panNode(pan, dest));
    if (wet > 0) { const w = c.createGain(); w.gain.value = wet; g.connect(w); w.connect(this.verbSend); }
    o.start(t); o.stop(t + dur + 0.05);
  }
  /** Piano-ish note: triangle fundamental + sine partials, long natural decay. */
  private piano(freq: number, dur: number, vol: number, when = 0, pan = 0) {
    this.tone(freq, dur, 'triangle', vol, this.musicGain, when, undefined, 0.55, pan);
    this.tone(freq * 2, dur * 0.55, 'sine', vol * 0.32, this.musicGain, when, undefined, 0.55, pan);
    this.tone(freq * 3, dur * 0.3, 'sine', vol * 0.1, this.musicGain, when, undefined, 0.5, pan);
  }
  private noise(dur: number, vol: number, freq: number, type: BiquadFilterType = 'bandpass', q = 0.7, when = 0, wet = 0, sweepTo?: number, pan = 0, dest?: AudioNode) {
    const c = this.ctx; if (!c || !this.noiseBuf) return; const t = c.currentTime + Math.max(0, when);
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.playbackRate.value = 0.85 + Math.random() * 0.3;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), t + dur); f.Q.value = q;
    const g = c.createGain(); const atk = Math.min(0.012, dur * 0.2);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.panNode(pan, dest ?? this.sfxGain));
    if (wet > 0) { const w = c.createGain(); w.gain.value = wet; g.connect(w); w.connect(this.verbSend); }
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  /** Gunshot with per-shot variation; `dist` (m) makes far shots quieter, duller and slightly delayed. */
  shot(kind: string, dist = 0, pan = 0) {
    if (!this.ctx) return; const far = Math.min(1, dist / 90); const v = 1 - 0.82 * far; const lp = 1 - 0.75 * far;
    const j = 0.92 + Math.random() * 0.16; const delay = dist / 340;
    if (kind === 'arc') {
      this.tone(980 * j, 0.3, 'sine', 0.2 * v, this.sfxGain, delay, 150, 0.3, pan);
      this.tone(1960 * j, 0.12, 'triangle', 0.07 * v, this.sfxGain, delay, 620, 0.2, pan);
      this.noise(0.14, 0.14 * v, 4200 * lp, 'highpass', 0.5, delay, 0.1, undefined, pan); return;
    }
    const smg = kind === 'smg';
    this.noise(smg ? 0.06 : 0.11, (smg ? 0.42 : 0.58) * v, (smg ? 2300 : 1500) * j * lp, 'bandpass', 0.6, delay, 0.14, undefined, pan); // crack
    this.noise(smg ? 0.13 : 0.28, 0.26 * v, 400 * j, 'lowpass', 0.5, delay, 0.22, undefined, pan);                                // body
    this.tone((smg ? 170 : 125) * j, 0.13, 'sine', 0.2 * v, this.sfxGain, delay, 52, 0, pan);                                      // chest thump
    this.noise(0.03, 0.08 * v, 3200 * lp, 'highpass', 0.6, delay + 0.055, 0, undefined, pan);                                       // action cycle
    if (far > 0.35) this.noise(0.55, 0.1 * v, 650, 'lowpass', 0.5, delay + 0.06, 0.45, undefined, pan);                              // distant tail
  }
  /** Positional shot from a world point: distance + pan derived from the listener. */
  shotFrom(kind: string, x: number, z: number) {
    const d = Math.hypot(x - this.listener.x, z - this.listener.z);
    this.shot(kind, d, this.panFor(x, z));
  }
  /** loud 0..1.5, dist 0 (overhead) .. 1 (far horizon) */
  thunder(loud: number, dist = 0.4) {
    if (!this.ctx) return; const d = clamp01(dist); const v = loud * (1 - 0.6 * d); const pan = (Math.random() - 0.5) * 0.7;
    if (d < 0.35) this.noise(0.22, 0.7 * v, 3000, 'highpass', 0.5, 0, 0.3, undefined, pan);
    this.noise(2.0 + d * 3.2, 0.45 * v, 150 + (1 - d) * 200, 'lowpass', 0.6, d * 0.4, 0.5, 60, pan);
    this.noise(1.2 + d * 2.0, 0.26 * v, 380 * (1 - d * 0.6), 'bandpass', 0.8, 0.1 + d * 0.5, 0.5, undefined, pan);
    this.tone(46, 1.6 + d * 2, 'sine', 0.18 * v, this.sfxGain, d * 0.3, 26, 0.3, pan);
  }
  hit() { this.noise(0.06, 0.22, 750 * (0.85 + Math.random() * 0.3)); this.tone(105, 0.07, 'sine', 0.12, this.sfxGain, 0, 58); }
  boom() {
    this.noise(0.9, 0.85, 210, 'lowpass', 0.6, 0, 0.35, 65); this.tone(82, 0.65, 'sine', 0.42, this.sfxGain, 0, 27, 0.2);
    this.noise(0.22, 0.5, 2400, 'highpass', 0.5); this.noise(1.4, 0.16, 500, 'bandpass', 0.7, 0.12, 0.5, 160);
  }
  crash() {
    this.noise(0.24, 0.55, 460 * (0.8 + Math.random() * 0.5)); this.tone(66, 0.22, 'sine', 0.22, this.sfxGain, 0, 38);
    this.noise(0.16, 0.26, 3200, 'highpass', 0.5, 0.03); this.noise(0.3, 0.14, 1100, 'bandpass', 1.4, 0.06, 0.25, 500);
  }
  /** Footstep: heel thud + sole scuff, alternating slight pan; `wet` adds a splash layer. intensity 0..1. */
  footstep(intensity = 0.5, wet = 0) {
    if (!this.ctx) return; const now = this.ctx.currentTime; if (now - this.lastStepAt < 0.09) return; this.lastStepAt = now;
    this.stepSide = -this.stepSide; const pan = this.stepSide * 0.12; const v = 0.05 + 0.11 * clamp01(intensity);
    const j = 0.9 + Math.random() * 0.2;
    this.noise(0.09, v, 260 * j, 'lowpass', 0.6, 0, 0, undefined, pan);
    this.noise(0.05, v * 0.55, (850 + Math.random() * 500) * j, 'bandpass', 0.8, 0.008, 0, undefined, pan);
    if (wet > 0.15) this.noise(0.12, v * 0.7 * wet, 2600, 'highpass', 0.5, 0.01, 0.08, 1400, pan);
  }
  /** Melee whoosh (arm swing) and contact thud — replaces the old UI click for punches. */
  meleeSwing() { this.noise(0.16, 0.13, 480, 'bandpass', 1.1, 0, 0, 1700); }
  meleeHit() {
    this.noise(0.09, 0.34, 320, 'lowpass', 0.6); this.tone(92, 0.11, 'sine', 0.24, this.sfxGain, 0, 50);
    this.noise(0.05, 0.14, 900, 'bandpass', 0.8, 0.01);
  }
  click() { this.tone(740, 0.07, 'sine', 0.05, this.sfxGain); this.tone(1480, 0.04, 'sine', 0.018, this.sfxGain); }
  pickup() { this.tone(880, 0.12, 'triangle', 0.14, this.sfxGain, 0, undefined, 0.2); this.tone(1318, 0.18, 'triangle', 0.14, this.sfxGain, 0.08, undefined, 0.25); }
  /** Objective/checkpoint tick: two soft notes, quieter than pickup. */
  objective() { this.tone(659, 0.14, 'triangle', 0.1, this.sfxGain, 0, undefined, 0.3); this.tone(988, 0.2, 'triangle', 0.1, this.sfxGain, 0.09, undefined, 0.35); }
  /** Subtle spoken-line murmur under subtitles: formant-ish syllable blips pitched per speaker.
   *  Deliberately quiet and unintelligible — it reads as "someone is talking", not a fake voice. */
  speak(who: string, seconds = 2.4) {
    if (!this.ctx) return; const now = this.ctx.currentTime; if (now - this.lastSpeakAt < 0.4) return; this.lastSpeakAt = now;
    let h = 0; for (let i = 0; i < who.length; i++) h = (h * 31 + who.charCodeAt(i)) >>> 0;
    const base = 95 + (h % 70); const n = Math.min(16, Math.max(3, Math.round(seconds / 0.24)));
    for (let i = 0; i < n; i++) {
      if (Math.random() < 0.18) continue; // breath gaps
      const f = base * (0.92 + Math.random() * 0.22);
      this.tone(f, 0.13, 'triangle', 0.028, this.sfxGain, i * 0.24, f * 0.94, 0.18);
      this.tone(f * 2.7, 0.09, 'sine', 0.01, this.sfxGain, i * 0.24 + 0.02, undefined, 0.18);
    }
  }
  /** Mission-start sting: low pulse rising a fifth, sets the scene without shouting. */
  missionStart() {
    this.tone(110, 0.9, 'sine', 0.16, this.sfxGain, 0, undefined, 0.35);
    this.tone(164.8, 1.1, 'triangle', 0.12, this.sfxGain, 0.22, undefined, 0.45);
    this.tone(220, 1.3, 'triangle', 0.1, this.sfxGain, 0.44, undefined, 0.5);
  }
  /** Chapter card: deep bell partials + slow pad swell (calm cinematic opening). */
  chapter() {
    [130.8, 196, 261.6, 392].forEach((f, i) => this.tone(f, 2.6 - i * 0.35, 'sine', 0.13 - i * 0.022, this.sfxGain, i * 0.05, undefined, 0.65));
    [220, 261.6, 329.6].forEach((f) => this.tone(f, 3.2, 'sine', 0.04, this.musicGain, 0.15, undefined, 0.85));
  }
  /** Mission-passed sting: warm major arpeggio on piano partials, bass swell, soft shimmer. */
  success() {
    [392, 523.3, 659.3, 784, 1046.5].forEach((f, i) => { this.tone(f, 0.9, 'triangle', 0.15, this.sfxGain, i * 0.11, undefined, 0.55); this.tone(f * 2, 0.5, 'sine', 0.045, this.sfxGain, i * 0.11, undefined, 0.55); });
    this.tone(130.8, 1.8, 'sine', 0.16, this.sfxGain, 0, undefined, 0.35); this.tone(196, 1.8, 'sine', 0.11, this.sfxGain, 0.05, undefined, 0.35);
    this.noise(1.1, 0.045, 6000, 'highpass', 0.5, 0.45, 0.6);
  }
  fail() {
    [392, 349.2, 311.1, 261.6].forEach((f, i) => this.tone(f, 0.55, 'triangle', 0.13, this.sfxGain, i * 0.17, undefined, 0.45));
    this.tone(65.4, 1.4, 'sine', 0.18, this.sfxGain, 0.1, undefined, 0.3);
  }

  /** Engine pitch follows a simulated gearbox: rpm climbs inside each gear and drops on up-shifts. */
  engine(active: boolean, speedRatio: number, throttle = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    if (!active) { this.engGain.gain.setTargetAtTime(0, t, 0.12); this.engNoiseGain.gain.setTargetAtTime(0, t, 0.12); this.gear = 0; return; }
    const gears = 5; const g = Math.min(gears - 1, Math.floor(speedRatio * gears * 0.98)); const f = Math.min(1, speedRatio * gears * 0.98 - g);
    if (g !== this.gear) { if (g > this.gear) this.shiftT = 0.18; this.gear = g; }
    this.shiftT = Math.max(0, this.shiftT - 1 / 60);
    const rpm = 0.22 + 0.78 * (g === 0 ? Math.min(1, f * 1.25) : 0.35 + 0.65 * f) - (this.shiftT > 0 ? 0.18 : 0);
    const freq = 32 + rpm * 105;
    this.eng1.frequency.setTargetAtTime(freq, t, 0.06); this.eng2.frequency.setTargetAtTime(freq * 0.5, t, 0.06);
    this.engLp.frequency.setTargetAtTime(220 + rpm * 720 + Math.abs(throttle) * 260, t, 0.09);
    this.engNoiseBp.frequency.setTargetAtTime(320 + rpm * 900, t, 0.1);
    const load = this.shiftT > 0 ? 0.5 : 0.75 + 0.25 * Math.abs(throttle);
    this.engGain.gain.setTargetAtTime((0.034 + rpm * 0.03) * load, t, 0.07);
    this.engNoiseGain.gain.setTargetAtTime((0.008 + rpm * 0.02) * load, t, 0.09);
  }
  /** Tyre squeal level 0..1 (call every frame while driving). */
  skid(level: number) { if (!this.ctx) return; this.skidGain.gain.setTargetAtTime(Math.min(0.11, level * 0.11), this.ctx.currentTime, 0.05); }
  /** on = any cruiser within hearing; closeness 0 (far) .. 1 (right next to you); pan toward it. */
  siren(on: boolean, closeness = 1, pan = 0) {
    if (!this.ctx) return; const t = this.ctx.currentTime; const cl = clamp01(closeness);
    this.sirGain.gain.setTargetAtTime(on ? 0.006 + 0.02 * cl : 0, t, 0.3);
    this.sirLfo.frequency.setTargetAtTime(0.42 + 0.3 * cl, t, 0.5);
    this.sirPan.pan.setTargetAtTime(Math.max(-0.85, Math.min(0.85, pan)), t, 0.3);
  }
  /** City life: rain wash+patter, traffic rumble/hiss, wind, night crickets, surf; plus occasional
   *  distant events (passing car, far horn) so the city feels inhabited between missions. */
  ambience(rain: number, night: number, beach: number, inCar = false) {
    if (!this.ctx) return; const t = this.ctx.currentTime; const muff = inCar ? 0.45 : 1;
    this.rainGain.gain.setTargetAtTime(Math.min(0.075, rain * 0.085) * muff, t, 0.6);
    this.rainPatGain.gain.setTargetAtTime(Math.min(0.016, rain * 0.02) * muff, t, 0.6);
    this.cityGain.gain.setTargetAtTime((0.04 + 0.025 * (1 - night)) * (1 - beach * 0.5) * muff, t, 0.9);
    this.trafficGain.gain.setTargetAtTime((0.012 + 0.014 * (1 - night)) * (1 - rain * 0.5) * muff, t, 1.1);
    this.windGain.gain.setTargetAtTime((0.008 + 0.02 * beach + 0.012 * rain) * muff, t, 1.2);
    const cricket = night > 0.5 && rain < 0.1 ? 0.003 * night * muff : 0;
    this.cricketGain.gain.setTargetAtTime(cricket * 0.5, t, 1.2); this.cricketDepth.gain.setTargetAtTime(cricket * 0.5, t, 1.2);
    this.waveGain.gain.setTargetAtTime(beach * (0.05 + 0.035 * Math.sin(t * 0.55)) * muff, t, 0.7);
    if (t >= this.nextAmbEvent && !inCar) {
      this.nextAmbEvent = t + 9 + Math.random() * 16;
      if (Math.random() < 0.55) this.passBy(); else if (rain < 0.3) this.farHorn();
    }
  }
  /** A car passes somewhere nearby: filtered noise sweeping across the stereo field. */
  private passBy() {
    const c = this.ctx; if (!c || !this.noiseBuf) return; const t = c.currentTime; const dir = Math.random() < 0.5 ? 1 : -1;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true; s.playbackRate.value = 0.8;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.7;
    f.frequency.setValueAtTime(500, t); f.frequency.exponentialRampToValueAtTime(1100, t + 1.1); f.frequency.exponentialRampToValueAtTime(420, t + 2.4);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.035, t + 1.1); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    const p = c.createStereoPanner(); p.pan.setValueAtTime(-0.8 * dir, t); p.pan.linearRampToValueAtTime(0.8 * dir, t + 2.4);
    s.connect(f); f.connect(g); g.connect(p); p.connect(this.ambGain); s.start(t, Math.random()); s.stop(t + 2.5);
  }
  private farHorn() {
    const pan = (Math.random() - 0.5) * 1.4; const f = 330 + Math.random() * 120;
    this.tone(f, 0.5, 'triangle', 0.016, this.ambGain, 0, undefined, 0.6, pan);
    this.tone(f * 1.26, 0.5, 'triangle', 0.012, this.ambGain, 0, undefined, 0.6, pan);
  }

  setMusicMode(m: MusicMode) { if (m !== this.mode) { this.mode = m; this.step = 0; this.nextStepT = 0; } }
  // Chord world shared by every mode so mode changes feel like one score: Am9 – Fmaj7 – Cmaj7 – G6.
  private static CHORDS = [
    { root: 55, pad: [220, 261.6, 329.6, 493.9], arp: [440, 523.3, 659.3, 783.99] },
    { root: 43.65, pad: [174.6, 220, 261.6, 329.6], arp: [349.2, 440, 523.3, 659.3] },
    { root: 65.4, pad: [261.6, 329.6, 392, 493.9], arp: [523.3, 659.3, 784, 987.8] },
    { root: 49, pad: [196, 246.9, 293.7, 329.6], arp: [392, 493.9, 587.3, 659.3] },
  ];
  private startMusic() {
    if (this.musicTimer !== null || !this.ctx) return;
    // lookahead scheduler: steps are placed on the audio clock, not the jittery interval
    this.musicTimer = window.setInterval(() => {
      const c = this.ctx; if (!c || this.musicVol <= 0.001 || this.mode === 'off') return;
      if (this.nextStepT < c.currentTime) this.nextStepT = c.currentTime + 0.06;
      while (this.nextStepT < c.currentTime + 0.35) {
        const when = this.nextStepT - c.currentTime; const s = this.step++;
        this.nextStepT += this.scheduleStep(s, when);
      }
    }, 110);
  }
  /** Schedules one step, returns its duration in seconds. */
  private scheduleStep(s: number, when: number): number {
    const chords = AudioSys.CHORDS;
    if (this.mode === 'menu' || this.mode === 'cinema') {
      // calm cinematic opening: one slow chord per bar, sparse piano melody on top.
      // Cinema mode is sparser/quieter still so dialogue leads.
      const bar = Math.floor(s / 8) % 4, ch = chords[bar], cine = this.mode === 'cinema';
      if (s % 8 === 0) {
        ch.pad.forEach((f, i) => this.tone(f, 4.4, 'sine', (cine ? 0.032 : 0.045) - i * 0.006, this.musicGain, when, undefined, 0.85, (i - 1.5) * 0.18));
        this.tone(ch.root * 2, 4.4, 'triangle', cine ? 0.05 : 0.07, this.musicGain, when, undefined, 0.4);
      }
      const mel = [0, -1, 2, -1, 1, -1, 3, 2][s % 8];
      if (mel >= 0 && (!cine || s % 4 === 0)) this.piano(ch.arp[mel], 1.9, cine ? 0.045 : 0.065, when, (mel - 1.5) * 0.12);
      return 0.55; // bar = 4.4 s
    }
    if (this.mode === 'chase') {
      // tense but rounded: triangle bass pulse on a minor pattern, brushed hats, rare high arp
      const bar = Math.floor(s / 16) % 4, ch = chords[bar];
      const bassPat = [1, 1, 1.5, 1, 1, 1.189, 1, 0.891];
      if (s % 2 === 0) this.tone(ch.root * 2 * bassPat[(s >> 1) % 8], 0.24, 'triangle', 0.17, this.musicGain, when);
      if (s % 4 === 2) this.noise(0.05, 0.02, 6500, 'highpass', 0.5, when, 0, undefined, 0.15, this.musicGain);
      if (s % 16 === 0) ch.pad.slice(0, 3).forEach((f) => this.tone(f, 2.2, 'sine', 0.026, this.musicGain, when, undefined, 0.7));
      if (s % 16 === 12) this.piano(ch.arp[3], 0.7, 0.035, when, -0.15);
      return 0.214; // ~140 bpm 16ths
    }
    // free-roam game: Rhodes-ish chord stabs, soft sub bass, brushed hats, occasional pluck
    const bar = Math.floor(s / 16) % 4, ch = chords[bar];
    if (s % 16 === 0 || s % 16 === 10) ch.pad.slice(0, 3).forEach((f, i) =>
      this.tone(f, 1.6, 'triangle', 0.045 - i * 0.008, this.musicGain, when, undefined, 0.5, (i - 1) * 0.15));
    if (s % 8 === 0) this.tone(ch.root * 2, 0.9, 'sine', 0.13, this.musicGain, when, undefined, 0.15);
    if (s % 8 === 6) this.tone(ch.root * 3, 0.5, 'sine', 0.07, this.musicGain, when, undefined, 0.15);
    if (s % 4 === 2) this.noise(0.04, 0.011, 7000, 'highpass', 0.5, when, 0, undefined, -0.12, this.musicGain);
    if (s % 32 === 20) this.piano(ch.arp[1 + (bar % 3)], 1.2, 0.04, when, 0.18);
    return 0.27;
  }
}

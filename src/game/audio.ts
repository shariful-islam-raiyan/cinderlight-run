// All audio is synthesized with Web Audio (no audio files, no copyrighted music or voices).
export type MusicMode = 'menu' | 'game' | 'chase' | 'off';
export class AudioSys {
  ctx: AudioContext | null = null;
  master!: GainNode; musicGain!: GainNode; sfxGain!: GainNode; verb!: ConvolverNode; verbSend!: GainNode;
  // continuous voices
  private eng1!: OscillatorNode; private eng2!: OscillatorNode; private engLp!: BiquadFilterNode; engGain!: GainNode;
  private sirA!: OscillatorNode; private sirB!: OscillatorNode; private sirLfo!: OscillatorNode; sirGain!: GainNode;
  private skidGain!: GainNode; private rainGain!: GainNode; private cityGain!: GainNode; private waveGain!: GainNode; private cricketGain!: GainNode; private cricketDepth!: GainNode; private waveLfoGain!: GainNode;
  musicVol = 0.5; sfxVol = 0.7;
  private musicTimer: number | null = null; private step = 0; private mode: MusicMode = 'menu';
  private noiseBuf: AudioBuffer | null = null;
  private lastEngRatio = 0; private gear = 0; private shiftT = 0;

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    try { const AC = window.AudioContext || (window as any).webkitAudioContext; this.ctx = new AC(); } catch { return; }
    const c = this.ctx!;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(c.destination);
    this.master = c.createGain(); this.master.gain.value = 0.9; this.master.connect(comp);
    this.musicGain = c.createGain(); this.musicGain.connect(this.master);
    this.sfxGain = c.createGain(); this.sfxGain.connect(this.master);
    // small plate reverb (generated impulse) shared by music, stings, thunder
    this.verb = c.createConvolver(); const ir = c.createBuffer(2, c.sampleRate * 1.6, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.4); }
    this.verb.buffer = ir; this.verbSend = c.createGain(); this.verbSend.gain.value = 0.35; this.verbSend.connect(this.verb); this.verb.connect(this.master);
    this.setVolumes(this.musicVol, this.sfxVol);
    const nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.noiseBuf = nb;
    // engine: saw + detuned square through a lowpass whose cutoff follows rpm
    this.eng1 = c.createOscillator(); this.eng1.type = 'sawtooth'; this.eng2 = c.createOscillator(); this.eng2.type = 'square';
    this.engLp = c.createBiquadFilter(); this.engLp.type = 'lowpass'; this.engLp.frequency.value = 300; this.engLp.Q.value = 3;
    this.engGain = c.createGain(); this.engGain.gain.value = 0; const e2g = c.createGain(); e2g.gain.value = 0.45;
    this.eng1.connect(this.engLp); this.eng2.connect(e2g); e2g.connect(this.engLp); this.engLp.connect(this.engGain); this.engGain.connect(this.sfxGain); this.eng1.start(); this.eng2.start();
    // siren: two detuned voices with a smooth wail LFO
    this.sirA = c.createOscillator(); this.sirA.type = 'sawtooth'; this.sirB = c.createOscillator(); this.sirB.type = 'square'; this.sirLfo = c.createOscillator(); this.sirLfo.frequency.value = 0.55;
    const lfoG = c.createGain(); lfoG.gain.value = 190; const base = c.createConstantSource(); base.offset.value = 820; this.sirLfo.connect(lfoG); lfoG.connect(this.sirA.frequency); lfoG.connect(this.sirB.frequency);
    base.connect(this.sirA.frequency); base.connect(this.sirB.frequency); this.sirB.detune.value = 9; base.start();
    const sf = c.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 1100; sf.Q.value = 0.8;
    this.sirGain = c.createGain(); this.sirGain.gain.value = 0; this.sirA.connect(sf); this.sirB.connect(sf); sf.connect(this.sirGain); this.sirGain.connect(this.sfxGain); this.sirGain.connect(this.verbSend); this.sirA.start(); this.sirB.start(); this.sirLfo.start();
    // continuous noise beds: tyre skid, rain, city rumble, surf, crickets
    const bed = (type: BiquadFilterType, f: number, q: number) => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(this.sfxGain); s.start(); return g; };
    this.skidGain = bed('bandpass', 1700, 2.2); this.rainGain = bed('highpass', 2600, 0.5); this.cityGain = bed('lowpass', 180, 0.7); this.waveGain = bed('lowpass', 520, 0.6);
    const waveLfo = c.createOscillator(); waveLfo.frequency.value = 0.11; this.waveLfoGain = c.createGain(); this.waveLfoGain.gain.value = 0.5; waveLfo.connect(this.waveLfoGain); waveLfo.start();
    const cr = c.createOscillator(); cr.type = 'sine'; cr.frequency.value = 4300; const crAm = c.createOscillator(); crAm.frequency.value = 11;
    // The AM depth is a separate gain driven by ambience(): connecting the LFO straight to cricketGain.gain with a fixed 0.5 depth
    // made the 4.3 kHz tone audible at ~±0.5 gain regardless of the ambience target (the harsh opening sound).
    this.cricketDepth = c.createGain(); this.cricketDepth.gain.value = 0;
    this.cricketGain = c.createGain(); this.cricketGain.gain.value = 0; crAm.connect(this.cricketDepth); this.cricketDepth.connect(this.cricketGain.gain); cr.connect(this.cricketGain); this.cricketGain.connect(this.sfxGain); cr.start(); crAm.start();
    this.startMusic();
  }
  setVolumes(music: number, sfx: number) {
    this.musicVol = music; this.sfxVol = sfx;
    if (!this.ctx) return;
    this.musicGain.gain.value = music * 0.5; this.sfxGain.gain.value = sfx;
  }
  private tone(freq: number, dur: number, type: OscillatorType, vol: number, dest: AudioNode, when = 0, slideTo?: number, wet = 0) {
    const c = this.ctx; if (!c) return; const t = c.currentTime + when;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); if (wet > 0) { const w = c.createGain(); w.gain.value = wet; g.connect(w); w.connect(this.verbSend); } o.start(t); o.stop(t + dur + 0.02);
  }
  private noise(dur: number, vol: number, freq: number, type: BiquadFilterType = 'bandpass', q = 0.7, when = 0, wet = 0, sweepTo?: number) {
    const c = this.ctx; if (!c || !this.noiseBuf) return; const t = c.currentTime + when;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur); f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(Math.max(0.0002, vol), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.sfxGain); if (wet > 0) { const w = c.createGain(); w.gain.value = wet; g.connect(w); w.connect(this.verbSend); } s.start(t, Math.random()); s.stop(t + dur);
  }
  /** Gunshot with per-shot variation; `dist` (m) makes far shots quieter, duller and slightly delayed. */
  shot(kind: string, dist = 0) {
    if (!this.ctx) return; const far = Math.min(1, dist / 90); const v = (1 - 0.8 * far); const lp = 1 - 0.75 * far; const j = 0.9 + Math.random() * 0.2; const delay = dist / 340;
    if (kind === 'arc') { this.tone(1100 * j, 0.28, 'sawtooth', 0.22 * v, this.sfxGain, delay, 140, 0.25); this.tone(2200 * j, 0.1, 'square', 0.06 * v, this.sfxGain, delay, 700); this.noise(0.12, 0.2 * v, 5000 * lp, 'highpass', 0.5, delay); return; }
    const smg = kind === 'smg';
    this.noise(smg ? 0.07 : 0.13, (smg ? 0.55 : 0.75) * v, (smg ? 2400 : 1500) * j * lp, 'bandpass', 0.7, delay, 0.12); // crack
    this.noise(smg ? 0.14 : 0.3, 0.3 * v, 420 * j, 'lowpass', 0.5, delay, 0.2);                                         // body
    this.tone((smg ? 190 : 140) * j, 0.12, 'square', 0.16 * v, this.sfxGain, delay, 55);                                // thump
    if (far > 0.35) this.noise(0.5, 0.12 * v, 700, 'lowpass', 0.5, delay + 0.05, 0.4);                                   // distant tail
  }
  /** loud 0..1.5, dist 0 (overhead) .. 1 (far horizon) */
  thunder(loud: number, dist = 0.4) {
    if (!this.ctx) return; const d = Math.min(1, Math.max(0, dist)); const v = loud * (1 - 0.6 * d);
    if (d < 0.35) this.noise(0.25, 0.9 * v, 3500, 'highpass', 0.5, 0, 0.3); // sharp crack when close
    this.noise(2.0 + d * 3.2, 0.5 * v, 150 + (1 - d) * 200, 'lowpass', 0.6, d * 0.4, 0.5, 60);
    this.noise(1.2 + d * 2.0, 0.3 * v, 380 * (1 - d * 0.6), 'bandpass', 0.8, 0.1 + d * 0.5, 0.5);
    this.tone(48, 1.6 + d * 2, 'sawtooth', 0.2 * v, this.sfxGain, d * 0.3, 26, 0.3);
  }
  hit() { this.noise(0.05, 0.3, 900 * (0.85 + Math.random() * 0.3)); this.tone(120, 0.06, 'square', 0.1, this.sfxGain, 0, 60); }
  boom() { this.noise(0.9, 1, 220, 'lowpass', 0.6, 0, 0.35, 70); this.tone(90, 0.6, 'sawtooth', 0.4, this.sfxGain, 0, 28, 0.2); this.noise(0.25, 0.7, 2800, 'highpass', 0.5); }
  crash() { this.noise(0.25, 0.7, 500 * (0.8 + Math.random() * 0.5)); this.tone(70, 0.2, 'square', 0.2, this.sfxGain, 0, 40); this.noise(0.18, 0.35, 3800, 'highpass', 0.5, 0.03); }
  click() { this.tone(660, 0.06, 'square', 0.08, this.sfxGain); }
  pickup() { this.tone(880, 0.1, 'triangle', 0.2, this.sfxGain, 0, undefined, 0.15); this.tone(1320, 0.14, 'triangle', 0.2, this.sfxGain, 0.08, undefined, 0.15); }
  /** Mission-passed sting: major arpeggio, bass swell, shimmer. */
  success() {
    [392, 523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.5, 'triangle', 0.22, this.sfxGain, i * 0.11, undefined, 0.5));
    this.tone(130.8, 1.6, 'sawtooth', 0.14, this.sfxGain, 0, undefined, 0.3); this.tone(196, 1.6, 'sine', 0.14, this.sfxGain, 0.05, undefined, 0.3);
    this.noise(1.1, 0.07, 6500, 'highpass', 0.5, 0.45, 0.6); [1568, 2093].forEach((f, i) => this.tone(f, 0.8, 'sine', 0.06, this.sfxGain, 0.55 + i * 0.1, undefined, 0.6));
  }
  fail() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.38, 'sawtooth', 0.14, this.sfxGain, i * 0.16, undefined, 0.35)); this.tone(65, 1.2, 'sine', 0.2, this.sfxGain, 0.1); }

  /** Engine pitch follows a simulated gearbox: rpm climbs inside each gear and drops on up-shifts. */
  engine(active: boolean, speedRatio: number, throttle = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    if (!active) { this.engGain.gain.setTargetAtTime(0, t, 0.1); this.gear = 0; return; }
    const gears = 5; const g = Math.min(gears - 1, Math.floor(speedRatio * gears * 0.98)); const f = Math.min(1, speedRatio * gears * 0.98 - g);
    if (g !== this.gear) { if (g > this.gear) this.shiftT = 0.18; this.gear = g; }
    this.shiftT = Math.max(0, this.shiftT - 1 / 60);
    const rpm = 0.22 + 0.78 * (g === 0 ? Math.min(1, f * 1.25) : 0.35 + 0.65 * f) - (this.shiftT > 0 ? 0.18 : 0);
    const freq = 34 + rpm * 120; this.eng1.frequency.setTargetAtTime(freq, t, 0.05); this.eng2.frequency.setTargetAtTime(freq * 0.502, t, 0.05);
    this.engLp.frequency.setTargetAtTime(240 + rpm * 900 + Math.abs(throttle) * 300, t, 0.08);
    this.engGain.gain.setTargetAtTime((0.045 + rpm * 0.035) * (this.shiftT > 0 ? 0.55 : 0.8 + 0.2 * Math.abs(throttle)), t, 0.06);
    this.lastEngRatio = speedRatio;
  }
  /** Tyre squeal level 0..1 (call every frame while driving). */
  skid(level: number) { if (!this.ctx) return; const t = this.ctx.currentTime; this.skidGain.gain.setTargetAtTime(Math.min(0.2, level * 0.2), t, 0.05); }
  /** on = any cruiser within hearing; closeness 0 (far) .. 1 (right next to you) scales volume and brightness. */
  siren(on: boolean, closeness = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.sirGain.gain.setTargetAtTime(on ? 0.01 + 0.03 * Math.min(1, Math.max(0, closeness)) : 0, t, 0.25);
    this.sirLfo.frequency.setTargetAtTime(0.45 + 0.35 * closeness, t, 0.5);
  }
  /** City life: rain bed, traffic rumble, night crickets, surf near the beach. */
  ambience(rain: number, night: number, beach: number, inCar = false) {
    if (!this.ctx) return; const t = this.ctx.currentTime; const muff = inCar ? 0.5 : 1;
    this.rainGain.gain.setTargetAtTime(Math.min(0.09, rain * 0.1) * muff, t, 0.5);
    this.cityGain.gain.setTargetAtTime((0.05 + 0.03 * (1 - night)) * (1 - beach * 0.5), t, 0.8);
    const cricket = night > 0.5 && rain < 0.1 ? 0.0035 * night * muff : 0;
    this.cricketGain.gain.setTargetAtTime(cricket * 0.5, t, 1.2); this.cricketDepth.gain.setTargetAtTime(cricket * 0.5, t, 1.2);
    this.waveGain.gain.setTargetAtTime(beach * (0.06 + 0.04 * Math.sin(t * 0.7)), t, 0.6);
  }
  setMusicMode(m: MusicMode) { this.mode = m; }
  private startMusic() {
    if (this.musicTimer !== null || !this.ctx) return;
    const bass = [55, 55, 43.65, 43.65, 49, 49, 41.2, 41.2];
    const arp = [220, 262, 330, 392, 330, 262, 220, 196];
    const pad = [[220, 262, 330], [174.6, 220, 262], [196, 247, 294], [164.8, 207.7, 247]];
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || this.musicVol <= 0.001 || this.mode === 'off') return;
      const s = this.step++; const bar = Math.floor(s / 8) % bass.length;
      if (this.mode === 'menu') { // slow looping pad + sparse bell arp (8 bars, then repeats seamlessly)
        const b4 = Math.floor(s / 16) % 4;
        if (s % 16 === 0) pad[b4].forEach((f) => this.tone(f, 3.4, 'sine', 0.055, this.musicGain, 0, undefined, 0.8));
        if (s % 16 === 0) this.tone(pad[b4][0] / 4, 3.4, 'triangle', 0.09, this.musicGain);
        if (s % 4 === 2) this.tone(pad[b4][(s >> 2) % 3] * 2, 0.9, 'triangle', 0.028, this.musicGain, 0, undefined, 0.9);
        return;
      }
      const chase = this.mode === 'chase';
      if (s % (chase ? 2 : 4) === 0) this.tone(bass[bar], chase ? 0.25 : 0.5, 'sawtooth', chase ? 0.34 : 0.28, this.musicGain);
      const n = arp[s % 8] * (bar % 4 === 2 ? 0.9 : 1) * (chase ? 1.5 : 1);
      this.tone(n, chase ? 0.1 : 0.18, chase ? 'square' : 'triangle', chase ? 0.07 : 0.12, this.musicGain, 0, undefined, chase ? 0.1 : 0.3);
      if (!chase && s % 16 === 0) this.tone(n / 2, 1.8, 'sine', 0.12, this.musicGain, 0, undefined, 0.6);
      if (chase && s % 4 === 0) this.noise(0.05, 0.05, 6000, 'highpass', 0.5, 0, 0);
    }, 220);
  }
}

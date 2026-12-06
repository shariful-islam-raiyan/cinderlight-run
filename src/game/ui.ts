import { HALF, NLINES, Quality, ROAD_W, lineCoord, snapLine } from '../config';
import { POIS, districtAt } from '../world/city';
import { allMissions, chapters } from './missions';
import { clearSave } from './storage';
import type { Game, GState } from './game';
import { WEAPONS } from './game';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface ResultOpts { title: string; sub: string; lines: string[]; tone: 'ok' | 'bad'; buttons: { label: string; action: () => void }[] }

export class UI {
  private screen = $('screen'); private hud = $('hud'); private dlg = $('dialogue'); private loading = $('loading'); private wasted = $('wasted');
  private mini = $<HTMLCanvasElement>('mini'); private mctx: CanvasRenderingContext2D | null = null;
  private mapBase: HTMLCanvasElement | null = null;
  private lines: string[][] = []; private li = 0; private onDlgDone: (() => void) | null = null;
  private backTo: 'menu' | 'pause' = 'menu';
  private lastStars = -1;

  constructor(private g: Game) {
    this.mctx = this.mini.getContext('2d'); this.startTips();
    window.addEventListener('keydown', (e) => {
      if (!this.dlg.classList.contains('hidden')) {
        if (e.code === 'Space' || e.code === 'Enter') { this.nextLine(); e.preventDefault(); }
        else if (e.code === 'Escape') { this.endDialogue(); }
      }
    });
    this.dlg.addEventListener('mousedown', () => this.nextLine());
    document.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (b) { (b as HTMLElement).blur(); g.audio.init(); g.audio.click(); } });
  }

  // ---------------------------------------------------------------- loading
  setLoading(p: number, text: string) { $('load-bar').style.width = `${Math.round(p * 100)}%`; $('load-text').textContent = text; }
  hideLoading() { this.loading.classList.add('hidden'); }

  onState(s: GState) {
    const playing = s === 'playing';
    this.hud.classList.toggle('hidden', !(playing || s === 'paused' || s === 'dead'));
    if (s !== 'dead') this.wasted.classList.add('hidden');
    if (s !== 'playing') this.closeWheel();
  }

  // ---------------------------------------------------------------- screens
  hideScreens() { this.screen.classList.add('hidden'); this.screen.innerHTML = ''; this.screen.className = 'hidden'; this.dlg.classList.add('hidden'); }
  private open(html: string, menu = false) {
    this.screen.className = menu ? 'menu' : ''; this.screen.innerHTML = html; this.screen.classList.remove('hidden');
  }
  private on(sel: string, fn: () => void) { const el = this.screen.querySelector(sel); el?.addEventListener('click', fn); }

  showMainMenu() {
    const g = this.g; this.hideScreens();
    this.open(`<div>
      <h1 class="title">CINDERLIGHT<br>RUN</h1><div class="tag">Every debt burns bright</div>
      <div class="stack" style="width:300px">
        ${g.hasSave ? '<button id="b-cont" class="primary">Continue</button>' : ''}
        <button id="b-new" ${g.hasSave ? '' : 'class="primary"'}>New Game</button>
        <button id="b-ch">Chapter Select</button>
        <button id="b-set">Settings</button>
        <button id="b-ctl">Controls</button>
      </div><p style="opacity:.55;margin-top:28px;font-size:12px">Original story. PC browser build. Click once in the game to capture the mouse.</p></div>`, true);
    this.on('#b-cont', () => g.continueGame());
    this.on('#b-new', () => {
      if (!g.hasSave) { g.startNewGame(); return; }
      this.open(`<div class="card"><h2>Start a new game?</h2><p class="sub">This overwrites your current save.</p><div class="stack"><button id="y" class="primary">Yes, overwrite</button><button id="n">Cancel</button></div></div>`);
      this.on('#y', () => { clearSave(); g.startNewGame(); }); this.on('#n', () => this.showMainMenu());
    });
    this.on('#b-ch', () => { this.backTo = 'menu'; this.showChapters(); });
    this.on('#b-set', () => { this.backTo = 'menu'; this.showSettings(); });
    this.on('#b-ctl', () => this.showControls());
  }

  showControls() {
    this.open(`<div class="card"><h2>Controls</h2><p class="sub">Keyboard and mouse</p><div class="keys">
      <b>W A S D</b><span>Move / drive</span><b>Mouse</b><span>Camera (arrow keys also work)</span><b>Shift</b><span>Sprint</span><b>Space</b><span>Jump / handbrake</span>
      <b>E</b><span>Enter or exit a car, interact</span><b>Left mouse</b><span>Shoot (weapon equipped)</span><b>1 / 2 / 3</b><span>Sidearm / Drum SMG / Arc Pulse (unlocked by story)</span>
      <b>Esc</b><span>Pause</span><b>F3</b><span>FPS counter</span></div><div class="stack"><button id="bk">Back</button></div></div>`);
    this.on('#bk', () => (this.g.state === 'paused' ? this.showPause() : this.showMainMenu()));
  }

  showChapters() {
    const g = this.g;
    const cards = chapters.map((c) => {
      const first = c.missions[0].id; const unlocked = g.isUnlocked(first);
      const done = c.missions.filter((m) => g.save.completed.includes(m.id)).length;
      return `<div class="ch ${unlocked ? '' : 'locked'}" data-ch="${c.n}"><b>${c.n}</b><div>${c.title}</div><small>${unlocked ? `${done}/3 complete` : 'Locked'}</small></div>`;
    }).join('');
    this.open(`<div class="card" style="width:min(1000px,94vw)"><h2>Chapter select</h2><p class="sub">Finish every mission in order to unlock the next chapter.</p><div class="grid">${cards}</div><div class="stack"><button id="bk">Back</button></div></div>`);
    this.screen.querySelectorAll('.ch').forEach((el) => el.addEventListener('click', () => { if (!el.classList.contains('locked')) this.showMissions(Number((el as HTMLElement).dataset.ch)); }));
    this.on('#bk', () => (this.backTo === 'pause' ? this.showPause() : this.showMainMenu()));
  }

  showMissions(ch: number) {
    const g = this.g; const c = chapters.find((q) => q.n === ch)!;
    const rows = c.missions.map((m) => {
      const done = g.save.completed.includes(m.id), ok = g.isUnlocked(m.id);
      return `<div class="mrow"><b>${m.id}</b><div><div>${m.title}</div><small style="opacity:.7">${m.objective}</small></div><span class="st ${done ? 'done' : ok ? '' : 'lock'}">${done ? 'COMPLETED' : ok ? 'AVAILABLE' : 'LOCKED'}</span><button data-m="${m.id}" ${ok ? '' : 'disabled'}>${done ? 'Replay' : 'Play'}</button></div>`;
    }).join('');
    this.open(`<div class="card" style="width:min(820px,94vw)"><h2>Chapter ${c.n}: ${c.title}</h2><p class="sub">${c.summary}</p>${rows}<div class="stack"><button id="bk">Back</button></div></div>`);
    this.screen.querySelectorAll('button[data-m]').forEach((el) => el.addEventListener('click', () => {
      const id = (el as HTMLElement).dataset.m!; g.missions.startFromMenu(id);
    }));
    this.on('#bk', () => this.showChapters());
  }

  showSettings() {
    const g = this.g, s = g.settings;
    this.open(`<div class="card"><h2>Settings</h2><p class="sub">Saved automatically</p>
      <div class="row"><span>Graphics quality</span><select id="s-q"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="ultra">Ultra (GTAO, 4K shadows)</option></select></div>
      <div class="row"><span>Weather</span><select id="s-w"><option value="auto">Auto cycle</option><option value="clear">Clear</option><option value="rain">Rain</option><option value="storm">Storm</option></select></div>
      <div class="row"><span>Bloom + vignette (performance toggle)</span><input type="checkbox" id="s-p"></div>
      <div class="row"><span>Mouse sensitivity</span><input type="range" id="s-m" min="0.3" max="2.5" step="0.05"></div>
      <div class="row"><span>Music volume</span><input type="range" id="s-mu" min="0" max="1" step="0.05"></div>
      <div class="row"><span>Sound volume</span><input type="range" id="s-sf" min="0" max="1" step="0.05"></div>
      <div class="row"><span>Show FPS</span><input type="checkbox" id="s-f"></div>
      <div class="stack"><button id="bk" class="primary">Back</button></div></div>`);
    const q = this.screen.querySelector('#s-q') as HTMLSelectElement; q.value = s.quality;
    (this.screen.querySelector('#s-p') as HTMLInputElement).checked = s.post;
    (this.screen.querySelector('#s-m') as HTMLInputElement).value = String(s.sens);
    (this.screen.querySelector('#s-mu') as HTMLInputElement).value = String(s.music);
    (this.screen.querySelector('#s-sf') as HTMLInputElement).value = String(s.sfx);
    (this.screen.querySelector('#s-f') as HTMLInputElement).checked = s.fps;
    const wsel = this.screen.querySelector('#s-w') as HTMLSelectElement; wsel.value = s.weather;
    wsel.addEventListener('change', () => { s.weather = wsel.value as any; g.applySettings(); });
    q.addEventListener('change', () => { s.quality = q.value as Quality; g.applySettings(); });
    this.screen.querySelector('#s-p')!.addEventListener('change', (e) => { s.post = (e.target as HTMLInputElement).checked; g.applySettings(); });
    this.screen.querySelector('#s-m')!.addEventListener('input', (e) => { s.sens = Number((e.target as HTMLInputElement).value); g.applySettings(); });
    this.screen.querySelector('#s-mu')!.addEventListener('input', (e) => { s.music = Number((e.target as HTMLInputElement).value); g.applySettings(); });
    this.screen.querySelector('#s-sf')!.addEventListener('input', (e) => { s.sfx = Number((e.target as HTMLInputElement).value); g.applySettings(); });
    this.screen.querySelector('#s-f')!.addEventListener('change', (e) => { s.fps = (e.target as HTMLInputElement).checked; g.applySettings(); });
    this.on('#bk', () => (this.backTo === 'pause' ? this.showPause() : this.showMainMenu()));
  }

  showPause() {
    const g = this.g;
    this.open(`<div class="card"><h2>Paused</h2><p class="sub">Money $${g.save.money} &nbsp;|&nbsp; Missions ${g.save.completed.length}/30</p><div class="stack">
      <button id="r" class="primary">Resume</button><button id="m">Mission select</button><button id="s">Settings</button><button id="ctl">Controls</button><button id="sv">Save game</button><button id="q">Quit to main menu</button></div></div>`);
    this.on('#r', () => g.resume());
    this.on('#m', () => { this.backTo = 'pause'; this.showChapters(); });
    this.on('#s', () => { this.backTo = 'pause'; this.showSettings(); });
    this.on('#ctl', () => this.showControls());
    this.on('#sv', () => { g.writeSave(); this.toast('Game saved.'); });
    this.on('#q', () => g.quitToMenu());
  }

  showResult(o: ResultOpts) {
    const color = o.tone === 'ok' ? '#7dff5a' : '#ff5a6a';
    this.g.cinema.onResult();
    this.open(`<div class="card cine" style="text-align:center;min-width:420px"><h2 style="color:${color};font-size:40px">${o.title}</h2><p class="sub">${o.sub}</p>${o.lines.map((l) => `<div style="margin:6px 0">${l}</div>`).join('')}<div class="stack">${o.buttons.map((b, i) => `<button data-i="${i}" ${i === 0 ? 'class="primary"' : ''}>${b.label}</button>`).join('')}</div></div>`);
    this.screen.querySelectorAll('button[data-i]').forEach((el) => el.addEventListener('click', () => o.buttons[Number((el as HTMLElement).dataset.i)].action()));
  }

  showWasted(text: string) { this.wasted.textContent = text; this.wasted.classList.remove('hidden'); }

  // ---------------------------------------------------------------- dialogue
  showDialogue(lines: string[][], title: string, done: () => void) {
    this.hideScreens(); this.lines = lines; this.li = 0; this.onDlgDone = done;
    $('d-title').textContent = title; this.dlg.classList.remove('hidden'); this.renderLine();
  }
  private renderLine() {
    const [who, text] = this.lines[this.li];
    $('d-who').textContent = who; $('d-line').textContent = text; $('d-count').textContent = `${this.li + 1} / ${this.lines.length}`;
    this.g.cinema.onLine(this.li, who);
  }
  private cardFinish: (() => void) | null = null;
  nextLine() {
    if (this.cardFinish) { this.cardFinish(); return; }
    if (this.dlg.classList.contains('hidden')) return;
    this.li++; if (this.li >= this.lines.length) this.endDialogue(); else { this.renderLine(); this.g.audio.click(); }
  }
  private endDialogue() {
    this.dlg.classList.add('hidden'); this.g.cinema.end(); const cb = this.onDlgDone; this.onDlgDone = null; if (cb) cb();
  }

  /** Full-screen chapter title card (skippable with Esc/Space/click). */
  showChapterCard(n: number, title: string, summary: string, done: () => void) {
    if (!document.getElementById('cine-css')) {
      const st = document.createElement('style'); st.id = 'cine-css';
      st.textContent = `#chcard{position:absolute;inset:0;z-index:40;display:flex;flex-direction:column;align-items:center;justify-content:center;background:radial-gradient(ellipse at center,rgba(8,6,20,.55),rgba(0,0,0,.92));animation:chfade 3.6s ease both;pointer-events:auto;text-align:center}
      #chcard .n{letter-spacing:.7em;color:#ffb347;font-size:15px;text-transform:uppercase;animation:chrise 1.4s ease both}
      #chcard h1{font-size:clamp(34px,6vw,76px);letter-spacing:.14em;margin:14px 0 10px;text-transform:uppercase;text-shadow:0 0 40px rgba(255,63,180,.6);animation:chrise 1.6s .2s ease both}
      #chcard p{max-width:640px;opacity:.75;line-height:1.5;animation:chrise 1.8s .5s ease both}
      #chcard .bar{position:absolute;left:0;right:0;height:11vh;background:#000}#chcard .t{top:0}#chcard .b{bottom:0}
      @keyframes chfade{0%{opacity:0}12%{opacity:1}85%{opacity:1}100%{opacity:0}}@keyframes chrise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
      #screen .card.cine h2{letter-spacing:.3em;animation:chrise 1.2s ease both}#screen .card.cine{backdrop-filter:blur(3px)}`;
      document.head.appendChild(st);
    }
    const el = document.createElement('div'); el.id = 'chcard';
    el.innerHTML = `<div class="bar t"></div><div class="bar b"></div><div class="n">Chapter ${n}</div><h1>${title}</h1><p>${summary}</p>`;
    $('app')?.appendChild(el) ?? document.body.appendChild(el);
    let fin = false; const finish = () => { if (fin) return; fin = true; this.cardFinish = null; el.remove(); window.removeEventListener('keydown', kd); clearTimeout(tm); done(); };
    const kd = (e: KeyboardEvent) => { if (e.code === 'Escape' || e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); finish(); } };
    window.addEventListener('keydown', kd); el.addEventListener('mousedown', finish); this.cardFinish = finish;
    const tm = window.setTimeout(finish, 3600);
  }

  // ---------------------------------------------------------------- hud
  toast(text: string) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = text;
    const box = $('toasts'); box.appendChild(t); while (box.children.length > 4) box.firstChild!.remove();
    setTimeout(() => t.remove(), 3300);
  }

  /** Pre-rendered city map: sea + beach, district-tinted blocks, road grid, buildings, POI icons. 1 px = 1 m. */
  private buildMapBase() {
    const W = HALF * 2, Hh = HALF * 2 + 150;
    const c = document.createElement('canvas'); c.width = W; c.height = Hh; const x = c.getContext('2d')!;
    const px = (v: number) => v + HALF;
    x.fillStyle = '#101826'; x.fillRect(0, 0, W, Hh);
    // districts
    const tint: Record<string, string> = { glass: '#17283f', lowrail: '#1e2230', ironbell: '#2a2118', halberd: '#1d2a22', skyhook: '#2a1c34', pier: '#162b33', mixed: '#161f2e' };
    for (let i = 0; i < NLINES - 1; i++) for (let j = 0; j < NLINES - 1; j++) {
      const cx = lineCoord(i) + 40, cz = lineCoord(j) + 40; x.fillStyle = tint[districtAt(cx, cz)]; x.fillRect(px(lineCoord(i)), px(lineCoord(j)), 80, 80);
    }
    // beach + sea
    const seaTop = HALF + 77;
    x.fillStyle = '#4b4430'; x.fillRect(0, px(HALF), W, seaTop - HALF + 2);
    const sg = x.createLinearGradient(0, px(seaTop), 0, Hh); sg.addColorStop(0, '#0e5470'); sg.addColorStop(1, '#082a3d');
    x.fillStyle = sg; x.fillRect(0, px(seaTop), W, Hh - px(seaTop));
    x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, px(seaTop)); x.lineTo(W, px(seaTop)); x.stroke();
    // roads
    x.fillStyle = '#566580';
    for (let i = 0; i < NLINES; i++) { const L = lineCoord(i); x.fillRect(px(L) - ROAD_W / 2, 0, ROAD_W, W); x.fillRect(0, px(L) - ROAD_W / 2, W, ROAD_W); }
    x.fillStyle = 'rgba(255,214,120,.5)';
    for (let i = 0; i < NLINES; i++) { const L = lineCoord(i); x.fillRect(px(L) - 0.8, 0, 1.6, W); x.fillRect(0, px(L) - 0.8, W, 1.6); }
    // buildings
    const seen = new Set<unknown>();
    for (const list of this.g.city.colliders) for (const a of list) {
      if (seen.has(a)) continue; seen.add(a);
      x.fillStyle = a.h > 60 ? '#0b121e' : '#0f1726'; x.fillRect(px(a.minX), px(a.minZ), a.maxX - a.minX, a.maxZ - a.minZ);
      x.strokeStyle = 'rgba(120,150,200,.28)'; x.lineWidth = 1; x.strokeRect(px(a.minX) + .5, px(a.minZ) + .5, a.maxX - a.minX - 1, a.maxZ - a.minZ - 1);
    }
    // POIs
    for (const p of Object.values(POIS)) {
      x.beginPath(); x.arc(px(p.x), px(p.z), 7, 0, 7); x.fillStyle = '#0a0f18'; x.fill();
      x.beginPath(); x.arc(px(p.x), px(p.z), 5, 0, 7); x.fillStyle = '#ffd34a'; x.fill();
    }
    this.mapBase = c;
  }

  private routeKinds = ['goal', 'target', 'item', 'start', 'cp'];
  private objectiveMarker() {
    const g = this.g; for (const k of this.routeKinds) { const m = g.markers.find((q) => q.kind === k); if (m) return m; } return null;
  }

  private drawMinimap() {
    const x = this.mctx; if (!x) return; if (!this.mapBase) this.buildMapBase();
    const g = this.g; const p = g.player; const S = this.mini.width; const R = S / 2; const scale = 0.85 * S / 200;
    const px = p.vehicle ? p.vehicle.x : p.x, pz = p.vehicle ? p.vehicle.z : p.z;
    const rot = g.camYaw - Math.PI;
    x.clearRect(0, 0, S, S);
    x.save(); x.beginPath(); x.arc(R, R, R - 2, 0, 7); x.clip();
    x.fillStyle = '#050810'; x.fillRect(0, 0, S, S);
    x.translate(R, R); x.rotate(rot); x.scale(scale, scale); x.translate(-px, -pz);
    x.drawImage(this.mapBase!, -HALF, -HALF);
    const lim = (R - 10) / scale;
    const dot = (mx: number, mz: number, color: string, r: number, ring = false) => {
      let dx = mx - px, dz = mz - pz; const d = Math.hypot(dx, dz);
      if (d > lim) { dx = (dx / d) * lim; dz = (dz / d) * lim; }
      x.beginPath(); x.arc(px + dx, pz + dz, r / scale, 0, 7);
      if (ring) { x.strokeStyle = color; x.lineWidth = 2.4 / scale; x.stroke(); } else { x.fillStyle = color; x.fill(); x.lineWidth = 1 / scale; x.strokeStyle = 'rgba(0,0,0,.7)'; x.stroke(); }
    };
    // route line along the road grid to the objective
    const om = this.objectiveMarker();
    if (om) {
      const ax = snapLine(px), az = snapLine(pz), bx = snapLine(om.x), bz = snapLine(om.z);
      const pts: [number, number][] = [[px, pz], [px, az], [ax, az], [bx, az], [bx, bz], [om.x, bz], [om.x, om.z]];
      x.save(); x.lineJoin = 'round'; x.lineCap = 'round';
      x.strokeStyle = 'rgba(0,0,0,.65)'; x.lineWidth = 6 / scale; x.beginPath(); pts.forEach((q, i) => (i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]))); x.stroke();
      x.strokeStyle = '#ff3fb4'; x.lineWidth = 3.4 / scale; x.beginPath(); pts.forEach((q, i) => (i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]))); x.stroke();
      x.restore();
    }
    for (const v of g.vehicles) { if (v.team === 'police' && g.stars > 0 && !v.destroyed) dot(v.x, v.z, (Math.floor(g.time * 4) % 2) ? '#ff3030' : '#3070ff', 4.5); }
    for (const a of g.actors) { if (a.team === 'enemy' && !a.dead && Math.hypot(a.x - px, a.z - pz) < 130) dot(a.x, a.z, '#ff4a4a', 3.2); }
    for (const m of g.markers) {
      const col = { goal: '#35f0ff', item: '#7dff5a', cp: '#ff3fb4', cp2: '#a04a80', target: '#ff4a4a', start: '#ffd34a', zone: '#ffa030' }[m.kind];
      dot(m.x, m.z, col, m.kind === 'cp2' ? 3.2 : 6.5, m.kind === 'goal' || m.kind === 'start' || m.kind === 'zone');
    }
    x.restore();
    // view cone + player arrow (map is rotated so the camera direction is always up)
    x.save(); x.translate(R, R);
    const cone = x.createRadialGradient(0, 0, 4, 0, -R * 0.7, R * 0.7); cone.addColorStop(0, 'rgba(255,255,255,.28)'); cone.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = cone; x.beginPath(); x.moveTo(0, 0); x.lineTo(-R * 0.45, -R * 0.78); x.lineTo(R * 0.45, -R * 0.78); x.closePath(); x.fill();
    const heading = p.vehicle ? p.vehicle.heading : p.yaw; x.rotate(g.camYaw - heading);
    x.fillStyle = '#ffffff'; x.strokeStyle = '#000'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(0, -11); x.lineTo(7.5, 9); x.lineTo(0, 4); x.lineTo(-7.5, 9); x.closePath(); x.fill(); x.stroke();
    x.restore();
    // north indicator
    const nx = Math.sin(rot), ny = -Math.cos(rot); const bx = R + nx * (R - 14), by = R + ny * (R - 14);
    x.beginPath(); x.arc(bx, by, 10, 0, 7); x.fillStyle = 'rgba(8,12,24,.9)'; x.fill(); x.strokeStyle = '#35f0ff'; x.lineWidth = 1.5; x.stroke();
    x.fillStyle = '#ffffff'; x.font = 'bold 13px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('N', bx, by + 0.5);
  }

  // ---------------------------------------------------------------- weapon wheel (hold Q)
  private wheel: HTMLCanvasElement | null = null; private wheelItems: { key: string | null; name: string; locked: boolean; sub: string }[] = [];
  private wheelSel = 0; private wheelCur = { x: 0, y: 0 }; private wheelOpenFlag = false;
  get wheelIsOpen() { return this.wheelOpenFlag; }
  openWheel(current: string | null) {
    const g = this.g; this.wheelItems = [{ key: null, name: 'Unarmed', locked: false, sub: 'Fists' }];
    for (const k of Object.keys(WEAPONS)) { const w = WEAPONS[k]; this.wheelItems.push({ key: k, name: w.name, locked: !g.save.weapons.includes(k), sub: `DMG ${w.dmg} · ${w.auto ? 'AUTO' : 'SEMI'}` }); }
    this.wheelSel = Math.max(0, this.wheelItems.findIndex((q) => q.key === current)); this.wheelCur = { x: 0, y: 0 };
    if (!this.wheel) { this.wheel = document.createElement('canvas'); this.wheel.id = 'wheel'; this.wheel.width = 560; this.wheel.height = 560; $('app').appendChild(this.wheel); }
    this.wheel.classList.remove('hidden'); this.wheelOpenFlag = true; this.drawWheel();
  }
  moveWheel(dx: number, dy: number) {
    if (!this.wheelOpenFlag) return;
    this.wheelCur.x += dx * 0.012; this.wheelCur.y += dy * 0.012; const l = Math.hypot(this.wheelCur.x, this.wheelCur.y); if (l > 1) { this.wheelCur.x /= l; this.wheelCur.y /= l; }
    if (l > 0.28) { const n = this.wheelItems.length; let ang = Math.atan2(this.wheelCur.x, -this.wheelCur.y); if (ang < 0) ang += Math.PI * 2; this.wheelSel = Math.round(ang / (Math.PI * 2 / n)) % n; }
    this.drawWheel();
  }
  closeWheel(): { key: string | null } | null {
    if (!this.wheelOpenFlag) return null; this.wheelOpenFlag = false; this.wheel?.classList.add('hidden');
    const it = this.wheelItems[this.wheelSel]; return it && !it.locked ? { key: it.key } : null;
  }
  private drawWheel() {
    const c = this.wheel!; const x = c.getContext('2d')!; const C = c.width / 2; const n = this.wheelItems.length; x.clearRect(0, 0, c.width, c.height);
    const R0 = 80, R1 = 250, gap = 0.05;
    x.beginPath(); x.arc(C, C, R1 + 14, 0, 7); x.fillStyle = 'rgba(2,4,12,.55)'; x.fill();
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2 - Math.PI / n - Math.PI / 2 + gap, a1 = ((i + 1) / n) * Math.PI * 2 - Math.PI / n - Math.PI / 2 - gap; const it = this.wheelItems[i]; const sel = i === this.wheelSel;
      x.beginPath(); x.arc(C, C, R1, a0, a1); x.arc(C, C, R0, a1, a0, true); x.closePath();
      x.fillStyle = sel ? (it.locked ? 'rgba(120,40,40,.7)' : 'rgba(255,63,180,.55)') : 'rgba(10,18,36,.82)'; x.fill();
      x.strokeStyle = sel ? '#35f0ff' : 'rgba(53,240,255,.35)'; x.lineWidth = sel ? 3 : 1.5; x.stroke();
      const am = (a0 + a1) / 2, rr = (R0 + R1) / 2; const tx = C + Math.cos(am) * rr, ty = C + Math.sin(am) * rr;
      x.textAlign = 'center'; x.fillStyle = it.locked ? 'rgba(255,255,255,.35)' : '#fff'; x.font = 'bold 19px sans-serif'; x.fillText(it.name.toUpperCase(), tx, ty - 2);
      x.font = '12px sans-serif'; x.fillStyle = it.locked ? '#ff8a8a' : '#ffd34a'; x.fillText(it.locked ? 'LOCKED' : it.sub, tx, ty + 18);
    }
    x.beginPath(); x.arc(C, C, R0 - 12, 0, 7); x.fillStyle = 'rgba(2,4,12,.85)'; x.fill(); x.strokeStyle = 'rgba(53,240,255,.5)'; x.stroke();
    x.beginPath(); x.arc(C + this.wheelCur.x * (R0 - 26), C + this.wheelCur.y * (R0 - 26), 5, 0, 7); x.fillStyle = '#35f0ff'; x.fill();
    x.fillStyle = '#fff'; x.font = '12px sans-serif'; x.textAlign = 'center'; x.fillText('MOVE MOUSE · RELEASE Q', C, C + 4);
  }

  // ---------------------------------------------------------------- misc HUD feedback
  banner(text: string, color: string) {
    const b = document.createElement('div'); b.id = 'banner'; b.textContent = text; b.style.color = color; this.hud.appendChild(b); setTimeout(() => b.remove(), 2300);
  }
  fadeBlack(ms = 700) { const f = $('tourfade'); f.style.transition = 'none'; f.style.opacity = '1'; requestAnimationFrame(() => requestAnimationFrame(() => { f.style.transition = `opacity ${ms}ms`; f.style.opacity = '0'; })); }
  private lastMoney = -1; private lastArmor = 0;
  private tips = ['Hold Q for the weapon wheel · press E to enter or leave a car', 'Police lose you faster when you break line of sight and leave the siren zone', 'Rain makes roads slick — brake early and keep the handbrake for corners', 'Armor soaks 70% of incoming damage until it runs out', 'Walk into the yellow marker to start the next mission', 'Esc skips a cutscene · F3 shows the FPS counter'];
  private tipI = 0;
  startTips() { const t = $('load-tip'); const next = () => { t.textContent = this.tips[this.tipI++ % this.tips.length]; }; next(); window.setInterval(() => { if (!this.loading.classList.contains('hidden')) next(); }, 3200); }

  updateHUD(dt: number) {
    const g = this.g, p = g.player, v = p.vehicle;
    void dt;
    $('money').textContent = `$${g.save.money.toLocaleString()}`;
    if (this.lastMoney >= 0 && g.save.money !== this.lastMoney) {
      const d = g.save.money - this.lastMoney; const sp = document.createElement('span'); sp.textContent = `${d > 0 ? '+' : '-'}$${Math.abs(d).toLocaleString()}`; if (d < 0) sp.className = 'neg'; $('cashpop').appendChild(sp); setTimeout(() => sp.remove(), 2000);
    }
    this.lastMoney = g.save.money;
    const st = g.stars;
    if (st !== this.lastStars) {
      if (this.lastStars >= 0) {
        if (st > this.lastStars) { this.banner(st >= 4 ? 'Most wanted' : 'Wanted', '#ff4a5a'); g.audio.fail(); }
        else if (st === 0) this.banner('Wanted level cleared', '#7dff5a');
        const sEl = $('stars'); sEl.classList.remove('pulse'); void sEl.offsetWidth; sEl.classList.add('pulse');
      }
      this.lastStars = st; $('stars').innerHTML = [1, 2, 3, 4, 5].map((i) => `<span class="${i <= st ? 'on' : 'off'}">&#9733;</span>`).join(''); }
    $('stars').classList.toggle('flash', st > 0 && g.police.sightT < 3);
    ($('hpbar').firstElementChild as HTMLElement).style.width = `${Math.max(0, p.hp)}%`;
    ($('armbar').firstElementChild as HTMLElement).style.width = `${Math.max(0, g.armor)}%`; $('armbar').style.opacity = g.armor > 0.5 || this.lastArmor > 0.5 ? '1' : '0.35'; this.lastArmor = g.armor;
    const wk = p.weapon; $('weapon').textContent = v ? `Driving ${v.kind}` : wk ? WEAPONS[wk].name : 'Unarmed (1-3 to equip)';
    $('speed').innerHTML = v ? `${Math.round(v.speed * 3.6)} <small>km/h</small>` : '';
    $('crosshair').classList.toggle('hidden', !(wk && !v));
    $('zone').textContent = `${g.districtName}  ${g.sky.clock}`;
    const ob = g.objective; const has = !!ob.title;
    $('objective').classList.toggle('hidden', !has);
    $('obj-title').textContent = ob.title; $('obj-text').textContent = ob.text;
    $('obj-timer').textContent = ob.timer !== null ? `${Math.floor(Math.max(0, ob.timer) / 60)}:${String(Math.floor(Math.max(0, ob.timer) % 60)).padStart(2, '0')}` : '';
    $('obj-extra').textContent = ob.extra;
    const om = this.objectiveMarker(); const ppx = p.vehicle ? p.vehicle.x : p.x, ppz = p.vehicle ? p.vehicle.z : p.z;
    $('obj-dist').textContent = om ? `${Math.round(Math.hypot(om.x - ppx, om.z - ppz))} m` : '';
    if (!g.missions.active && !g.nextMission()) { $('obj-title').textContent = 'Free roam'; $('obj-text').textContent = 'Story complete.'; }
    // prompt
    let prompt = '';
    if (p.carAnim) prompt = '';                                   // door animation running: no prompt (and E is ignored)
    else if (v) prompt = v.driverIsPlayer ? 'E: exit vehicle' : '';
    else {
      let near = false;
      for (const c of g.vehicles) { if (!c.destroyed && !c.tag?.noEnter && Math.hypot(c.x - p.x, c.z - p.z) < c.length / 2 + 2.2) { near = true; break; } }
      if (near) prompt = 'E: enter vehicle';
    }
    const pr = $('prompt'); pr.textContent = prompt; pr.classList.toggle('hidden', !prompt);
    const bust = $('bust'); bust.classList.toggle('hidden', g.police.bustT <= 0.05); const bp = Math.min(100, (g.police.bustT / 2.6) * 100); $('bust-i').style.width = `${bp}%`; bust.classList.toggle('hot', bp > 60);
    const fps = $('fps'); fps.classList.toggle('hidden', !g.settings.fps); fps.textContent = `${g.fps} fps  v:${g.vehicles.length} a:${g.actors.length}`;
    if (this.wheelOpenFlag) this.drawWheel();
    const hurt = $('hurt'); hurt.style.opacity = String(g.settings.post ? 0 : g.hurtFlash * 0.8);
    this.drawMinimap();
  }
}

export { allMissions };

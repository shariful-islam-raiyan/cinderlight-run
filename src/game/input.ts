export class Input {
  down = new Set<string>();
  pressed = new Set<string>();
  mouseDX = 0; mouseDY = 0;
  lmb = false; rmb = false;
  locked = false;
  lastMouseMove = 0;
  constructor(public canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code) && (e.target as HTMLElement)?.tagName !== 'INPUT') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => { this.down.delete(e.code); });
    window.addEventListener('blur', () => { this.down.clear(); this.lmb = false; this.rmb = false; });
    canvas.addEventListener('mousedown', (e) => { if (e.button === 0) this.lmb = true; if (e.button === 2) this.rmb = true; });
    window.addEventListener('mouseup', (e) => { if (e.button === 0) this.lmb = false; if (e.button === 2) this.rmb = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (this.locked) { this.mouseDX += e.movementX; this.mouseDY += e.movementY; this.lastMouseMove = performance.now(); }
    });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; });
  }
  key(c: string) { return this.down.has(c); }
  was(c: string) { return this.pressed.has(c); }
  endFrame() { this.pressed.clear(); this.mouseDX = 0; this.mouseDY = 0; }
  lock() { try { const r = this.canvas.requestPointerLock() as unknown; if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(() => {}); } catch { /* not available */ } }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
}

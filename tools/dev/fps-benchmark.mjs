// FPS benchmark: node tools/dev/fps-benchmark.mjs [quality] [secondsPerScene]
// On a real PC this uses your real GPU (headed Chrome if CHROME_PATH set / channel chrome).
// In CI/headless SwiftShader the FPS is CPU software rendering — NOT a real-PC number; the
// report says which renderer was used so the two are never confused.
import puppeteer from 'puppeteer-core'; import { preview } from 'vite'; import fs from 'node:fs';
const quality = process.argv[2] || 'medium';
const secs = Math.max(3, Number(process.argv[3] || 8));
const chrome = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p))
  || '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
const swift = chrome.includes('headless_shell') || process.env.SWIFTSHADER === '1';
const server = await preview({ root: process.cwd(), preview: { port: 4199, host: '127.0.0.1', strictPort: true } });
const browser = await puppeteer.launch({ executablePath: chrome, headless: swift ? 'new' : false, protocolTimeout: 900000,
  args: ['--no-sandbox', ...(swift ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : []), '--window-size=1280,720'],
  defaultViewport: { width: 1280, height: 720 } });
const page = await browser.newPage(); const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.evaluateOnNewDocument((q) => { try { localStorage.setItem('cinderlight-run-settings-v1', JSON.stringify({ quality: q, post: true, sens: 1, music: 0, sfx: 0, fps: true, weather: 'clear', cutscenes: false })); } catch {} }, quality);
await page.goto('http://127.0.0.1:4199/?debug=1');
await page.waitForFunction(() => window.__game?.state === 'menu', { timeout: 240000 });
const gpu = await page.evaluate(() => {
  const gl = window.__game.renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
});
await page.click('#b-new'); await page.waitForSelector('#pname'); await page.type('#pname', 'Bench'); await page.click('#b-start');
await page.evaluate(() => { const g = window.__game; g.god = true; g.settings.cutscenes = false; let n = 0; while (g.state === 'dialogue' && n++ < 30) g.ui.nextLine(); });
const scenes = [
  ['downtown-day', 0, -40, 0.7, 15.5, 'clear'],
  ['downtown-night-rain', 0, 40, 0.6, 22, 'rain'],
  ['beach-sea', -70, 660, 0.4, 17.8, 'clear'],
  ['market-crowd', -360, 80, Math.PI, 15.5, 'clear'],
];
const rows = [];
for (const [name, x, z, yaw, hour, weather] of scenes) {
  await page.evaluate((x, z, yaw, hour, weather) => {
    const g = window.__game; g.setTimeOfDay(hour); g.sky.frozen = true; g.setWeather(weather);
    g.placePlayerAt(x, z); g.player.yaw = yaw; g.camYaw = yaw; g.camPitch = 0.22;
  }, x, z, yaw, hour, weather);
  await new Promise((r) => setTimeout(r, 1500)); // warm-up: shaders/LOD settle, not measured
  const m = await page.evaluate((secs) => new Promise((res) => {
    const g = window.__game; const times = []; let last = performance.now(); const t0 = last;
    const step = (now) => { times.push(now - last); last = now;
      if (now - t0 < secs * 1000) requestAnimationFrame(step);
      else { times.shift(); const sorted = [...times].sort((a, b) => b - a);
        const worst = sorted.slice(0, Math.max(1, Math.floor(sorted.length * 0.01)));
        res({ frames: times.length, avgFps: Math.round(times.length / ((now - t0) / 1000) * 10) / 10,
          frameMs: Math.round(times.reduce((a, b) => a + b, 0) / times.length * 10) / 10,
          low1Fps: Math.round(1000 / (worst.reduce((a, b) => a + b, 0) / worst.length)),
          calls: g.drawCalls, tris: g.triCount }); } };
    requestAnimationFrame(step);
  }), secs);
  rows.push({ scene: name, ...m }); console.log(name, JSON.stringify(m));
}
const report = { quality, resolution: '1280x720', gpu, rendererKind: swift || /swiftshader/i.test(gpu) ? 'SwiftShader CPU software GL — NOT real PC GPU' : 'real GPU', scenes: rows, errors: errs };
fs.mkdirSync('screenshots/realism', { recursive: true });
fs.writeFileSync('screenshots/realism/fps-benchmark.json', JSON.stringify(report, null, 2));
console.log('REPORT', JSON.stringify(report));
await browser.close(); await server.close();

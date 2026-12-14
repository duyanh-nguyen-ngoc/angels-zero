// ANGELS ZERO — 4-angle headless WebGL2 visual evaluation harness for 3D clouds.
// Boots NAVAL_BATTLE in Playwright Chromium, captures 4 deterministic camera angles
// modeled on aerial cumulus reference shots, and stitches a 1280x720 2x2 contact sheet.
// Usage: node angel-zero/scripts/cloud_visual_eval.mjs --tag=baseline

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.EVAL_PORT) || 8793;
const BASE = `http://127.0.0.1:${PORT}/index.html`;
const OUT_DIR = 'C:/Users/nguye/.gemini/antigravity/brain/e1d5223d-a301-40fc-ae6f-d2dc4c40e147/scratch/cloud_eval';
const tagArg = process.argv.find(a => a.startsWith('--tag='));
const TAG = (tagArg ? tagArg.slice(6) : 'latest').replace(/[^a-zA-Z0-9_-]/g, '_');

fs.mkdirSync(OUT_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.glb': 'model/gltf-binary', '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.webp': 'image/webp', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon'
};

const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, BASE).pathname); }
  catch { res.writeHead(400); res.end('bad url'); return; }
  if (pathname === '/') pathname = '/index.html';
  const file = path.join(SRC_ROOT, path.normalize(pathname).replace(/^([/\\])+/, ''));
  if (!file.startsWith(SRC_ROOT)) { res.writeHead(403); res.end('forbidden'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*'
    });
    res.end(data);
  });
});

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try { if ((await fetch(BASE)).status === 200) return; } catch { /* wait */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('static server did not become ready');
}

const SHOTS = [
  {
    id: '01_low_towers',
    label: '1. LOW TOWERS (FLAT BASE)',
    weather: 'SCATTERED',
    cloudSea: false,
    atmo: 'DAYLIGHT',
    az: 120,
    pos: [0, 180, 0],
    yawDeg: -20,
    pitchDeg: 8,
    showJet: false
  },
  {
    id: '02_between_walls',
    label: '2. BETWEEN CUMULUS WALLS',
    weather: 'SCATTERED',
    cloudSea: false,
    atmo: 'DAYLIGHT',
    az: 110,
    pos: [0, 1650, -1800],
    yawDeg: 25,
    pitchDeg: 3,
    coverage: 0.66,
    showJet: true
  },
  {
    id: '03_above_sea',
    label: '3. ABOVE CLOUD SEA',
    weather: 'CLOUD_SEA',
    cloudSea: true,
    atmo: 'CLOUD_SEA',
    az: 55,
    pos: [0, 2950, 0],
    yawDeg: -25,
    pitchDeg: -13,
    showJet: false
  },
  {
    id: '04_golden_backlit',
    label: '4. GOLDEN BACKLIT RIMS',
    weather: 'SCATTERED',
    cloudSea: false,
    atmo: 'GOLDEN_HOUR',
    az: 15,
    pos: [0, 680, 0],
    yawDeg: -28,
    pitchDeg: 6,
    coverage: 0.74,
    showJet: false
  }
];

let browser = null;
try {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', resolve);
  });
  await waitForServer();

  const { chromium } = await import('playwright');
  const glArgs = process.env.EVAL_GPU === '1'
    ? ['--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox']
    : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'];

  browser = await chromium.launch({ headless: true, args: glArgs });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await context.route('**/*', route => {
    const u = route.request().url();
    if (!u.startsWith(`http://127.0.0.1:${PORT}/`) && !u.startsWith('data:')) return route.abort();
    return route.continue();
  });
  await context.addInitScript(() => { window.onbeforeunload = null; });

  const page = await context.newPage();
  await page.goto(`${BASE}?debug&nointro&nobgm&nowarm&aircraft=F22A&mission=NAVAL_BATTLE`, {
    waitUntil: 'domcontentloaded',
    timeout: 180000
  });
  await page.waitForFunction(() => window.__az && window.__az.ready === true && window.__az.sortie?.active, null, {
    polling: 250,
    timeout: 180000
  });
  await page.waitForFunction(() => !document.getElementById('status'), null, { polling: 100, timeout: 60000 });

  // Pause main rAF loop and hide 2D HUD overlays so screenshots isolate the 3D sky & ocean.
  await page.evaluate(() => {
    window.__azOrigRAF = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    for (const sel of ['#hud', '#hudCanvas', '#touchControls', '#radioBox', '#comms', '#minimap', '#swGpuNotice']) {
      const el = document.querySelector(sel);
      if (el) el.style.display = 'none';
    }
    window.__az.vfx.setCloudQuality(true);
    window.__az.vfx.setCloudSteps(32);
    document.querySelectorAll('canvas').forEach(c => {
      if (c !== window.__az.renderer.domElement) c.style.display = 'none';
    });
  });

  const shotBuffers = [];
  for (const shot of SHOTS) {
    const res = await page.evaluate(s => {
      const az = window.__az;
      az.vfx.setCloudQuality(true);
      az.vfx.setCloudSteps(72);
      az.vfx.setCloudSea(!!s.cloudSea);
      az.weatherSys.set(s.weather, { instant: true });
      az.atmo.applyTimeOfDay(s.atmo, { instant: true, az: s.az });
      az.vfx.setCloudCoverage(s.coverage !== undefined ? s.coverage : (s.cloudSea ? 0.56 : 0.72));

      const yaw = s.yawDeg * Math.PI / 180;
      const pitch = s.pitchDeg * Math.PI / 180;
      const cam = az.camera;
      if (s.showJet && az.jet) {
        az.jet.visible = true;
        az.state.position.set(s.pos[0], s.pos[1], s.pos[2]);
        az.state.quaternion.setFromAxisAngle(az.camera.up, yaw);
        az.state.speed = 210;
        az.jet.position.copy(az.state.position);
        az.jet.quaternion.copy(az.state.quaternion);
        az.jet.updateMatrixWorld(true);
        // Place chase camera 22 m behind and 5.5 m above the jet.
        const backX = Math.sin(yaw) * 22;
        const backZ = Math.cos(yaw) * 22;
        cam.position.set(s.pos[0] + backX, s.pos[1] + 5.5, s.pos[2] + backZ);
        cam.rotation.order = 'YXZ';
        cam.rotation.set(pitch, yaw, 0);
      } else {
        if (az.jet) az.jet.visible = false;
        cam.position.set(s.pos[0], s.pos[1], s.pos[2]);
        cam.rotation.order = 'YXZ';
        cam.rotation.set(pitch, yaw, 0);
      }
      cam.updateMatrixWorld(true);
      az.atmo.update(1 / 60, 0, false);
      if (az.oceanSys && az.oceanSys.update) az.oceanSys.update(1 / 60, cam);
      if (az.world && az.world.update) az.world.update(cam.position);
      if (!Number.isFinite(az.renderer.toneMappingExposure)) az.renderer.toneMappingExposure = 1.0;
      az.vfx.syncCamera();
      az.renderer.setRenderTarget(null);
      az.renderer.render(az.scene, cam);
      const gl = az.renderer.getContext();
      const px = new Uint8Array(4), pxTop = new Uint8Array(4), pxBot = new Uint8Array(4);
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      gl.readPixels(Math.floor(w / 2), Math.floor(h / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.readPixels(Math.floor(w / 2), Math.floor(h * 0.85), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pxTop);
      gl.readPixels(Math.floor(w / 2), Math.floor(h * 0.15), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pxBot);
      return {
        dataUrl: az.renderer.domElement.toDataURL('image/png'),
        centerRGB: [px[0], px[1], px[2], px[3]],
        topRGB: [pxTop[0], pxTop[1], pxTop[2]],
        botRGB: [pxBot[0], pxBot[1], pxBot[2]],
        exp: az.renderer.toneMappingExposure,
        wh: [w, h],
        calls: az.renderer.info.render.calls
      };
    }, shot);

    const outPath = path.join(OUT_DIR, `${TAG}_${shot.id}.png`);
    fs.writeFileSync(outPath, Buffer.from(res.dataUrl.split(',')[1], 'base64'));
    shotBuffers.push({ label: shot.label, dataUrl: res.dataUrl });
    console.log(`[CLOUD_EVAL] captured ${shot.id} top=${JSON.stringify(res.topRGB)} mid=${JSON.stringify(res.centerRGB)} bot=${JSON.stringify(res.botRGB)} exp=${res.exp} wh=${JSON.stringify(res.wh)} calls=${res.calls}`);
  }

  // Stitch 2x2 contact sheet (1280x720) in browser canvas.
  const sheetB64 = await page.evaluate(async items => {
    const W = 1280, H = 720, hw = W / 2, hh = H / 2;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#0b1018';
    ctx.fillRect(0, 0, W, H);
    const loadImg = src => new Promise((res, rej) => {
      const img = new window.Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = src;
    });
    for (let i = 0; i < items.length; i++) {
      const img = await loadImg(items[i].dataUrl);
      const x = (i % 2) * hw, y = Math.floor(i / 2) * hh;
      ctx.drawImage(img, x, y, hw, hh);
      ctx.fillStyle = 'rgba(8, 12, 20, 0.72)';
      ctx.fillRect(x + 8, y + 8, 250, 24);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 13px monospace';
      ctx.fillText(items[i].label, x + 16, y + 24);
    }
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(hw, 0); ctx.lineTo(hw, H); ctx.moveTo(0, hh); ctx.lineTo(W, hh); ctx.stroke();
    return c.toDataURL('image/png').split(',')[1];
  }, shotBuffers);

  const sheetPath = path.join(OUT_DIR, `contact_sheet_${TAG}.png`);
  fs.writeFileSync(sheetPath, Buffer.from(sheetB64, 'base64'));
  console.log(`[CLOUD_EVAL] saved ${sheetPath}`);
} finally {
  try { if (browser) await browser.close(); } catch { /* ignore */ }
  try { await new Promise(r => server.close(r)); } catch { /* ignore */ }
  server.closeAllConnections?.();
}

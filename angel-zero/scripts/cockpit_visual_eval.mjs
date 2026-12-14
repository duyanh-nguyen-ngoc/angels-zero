// ANGELS ZERO — 4-angle headless WebGL2 visual evaluation harness for the F-22A cockpit.
// Boots FREE_FLIGHT in F-22A cockpit mode, captures 4 deterministic cockpit-local angles
// (close-up panel matching Photo 1, pilot-eye HUD sightline matching Photo 2, HOTAS/consoles,
// and night pilot-eye), and stitches a 1280x720 2x2 contact sheet.
// Usage: node angel-zero/scripts/cockpit_visual_eval.mjs --tag=baseline

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.EVAL_PORT) || 8795;
const BASE = `http://127.0.0.1:${PORT}/index.html`;
const OUT_DIR = 'C:/Users/nguye/.gemini/antigravity/brain/e1d5223d-a301-40fc-ae6f-d2dc4c40e147/scratch/cockpit_eval';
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
    id: '01_oblique_3q_day',
    label: '1. 3/4 OBLIQUE SMOOTHNESS',
    weather: 'CLEAR',
    atmo: 'DAYLIGHT',
    az: 148,
    fov: 58,
    hideJet: true,
    localPos: [-0.74, 0.36, 0.42],
    localLook: [0.02, -0.38, -0.34]
  },
  {
    id: '02_pilot_hud_day',
    label: '2. PILOT-EYE HUD SIGHTLINE',
    weather: 'SCATTERED',
    atmo: 'DAYLIGHT',
    az: 145,
    fov: 74,
    localPos: [0, 0.0, 0.02],
    localLook: [0, -0.14, -1.0]
  },
  {
    id: '03_closeup_panel_day',
    label: '3. CLOSE-UP PANEL & CONSOLES',
    weather: 'CLEAR',
    atmo: 'DAYLIGHT',
    az: 155,
    fov: 68,
    localPos: [0, -0.04, -0.10],
    localLook: [0, -0.40, -0.62]
  },
  {
    id: '04_pilot_hud_night',
    label: '4. NIGHT COCKPIT & SCREENS',
    weather: 'CLEAR',
    atmo: 'NIGHT',
    az: 145,
    fov: 74,
    localPos: [0, 0.0, 0.02],
    localLook: [0, -0.14, -1.0]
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
  await page.goto(`${BASE}?debug&nointro&nobgm&nowarm&cockpit&aircraft=F22A&mission=FREE_FLIGHT`, {
    waitUntil: 'domcontentloaded',
    timeout: 180000
  });
  await page.waitForFunction(() => window.__az && window.__az.ready === true && window.__az.cockpit?.ready === true, null, {
    polling: 250,
    timeout: 180000
  });
  await page.waitForFunction(() => !document.getElementById('status'), null, { polling: 100, timeout: 60000 });

  await page.evaluate(() => {
    window.__azOrigRAF = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    for (const sel of ['#hud', '#hudCanvas', '#touchControls', '#radioBox', '#comms', '#minimap', '#swGpuNotice']) {
      const el = document.querySelector(sel);
      if (el) el.style.display = 'none';
    }
    document.querySelectorAll('canvas').forEach(c => {
      if (c !== window.__az.renderer.domElement) c.style.display = 'none';
    });
  });

  const shotBuffers = [];
  for (const shot of SHOTS) {
    const res = await page.evaluate(s => {
      const az = window.__az;
      az.state.position.set(0, 2200, 0);
      az.state.quaternion.identity();
      if (az.jet) {
        az.jet.position.copy(az.state.position);
        az.jet.quaternion.copy(az.state.quaternion);
        az.jet.updateMatrixWorld(true);
      }
      az.setView('COCKPIT');
      if (az.jet) az.jet.visible = !s.hideJet;
      az.cockpit.setActive(true);
      az.state.pitch = 0;
      az.state.bank = 0;
      az.state.speed = 260;
      az.state.mach = 0.85;
      az.state.throttle = 0.72;
      az.state.gear = 0;
      az.state.gearDown = false;
      az.vfx.setCloudQuality(true);
      az.vfx.setCloudSteps(32);
      az.atmo.applyTimeOfDay(s.atmo, { instant: true, az: s.az });
      az.weatherSys.set(s.weather, { instant: true });
      az.atmo.update(1 / 60, 0, false);

      const eyeWorld = az.state.position.clone().set(0, 2200 - 0.054, -7.334);
      for (let i = 0; i < 4; i++) {
        az.cockpit.update(1 / 60, 14.5 + i * 0.02, eyeWorld, az.state.quaternion);
      }

      const rig = az.cockpit.rig;
      rig.updateMatrixWorld(true);
      let hasStatic = false;
      rig.traverse(o => { if (o.name === 'Cockpit_Static') hasStatic = true; });

      const cam = az.camera;
      cam.fov = s.fov;
      cam.near = 0.02;
      cam.updateProjectionMatrix();
      cam.position.set(s.localPos[0], s.localPos[1], s.localPos[2]).applyMatrix4(rig.matrixWorld);
      const tgt = cam.position.clone().set(s.localLook[0], s.localLook[1], s.localLook[2]).applyMatrix4(rig.matrixWorld);
      cam.up.set(0, 1, 0).applyQuaternion(rig.quaternion);
      cam.lookAt(tgt);
      cam.updateMatrixWorld(true);

      az.oceanSys.oceanUniforms.uCam.value.copy(cam.position);
      az.oceanSys.followOcean();
      if (az.world && az.world.update) az.world.update(cam.position);
      az.vfx.syncCamera();
      az.renderer.setRenderTarget(null);
      az.renderer.render(az.scene, cam);

      return {
        dataUrl: az.renderer.domElement.toDataURL('image/png'),
        hasStatic,
        calls: az.renderer.info.render.calls
      };
    }, shot);

    if (!res.hasStatic) throw new Error(`Cockpit_Static not found in scene for ${shot.id}`);
    const b64 = res.dataUrl.split(',')[1];
    const buf = Buffer.from(b64, 'base64');
    fs.writeFileSync(path.join(OUT_DIR, `${shot.id}_${TAG}.png`), buf);
    shotBuffers.push({ label: shot.label, dataUrl: res.dataUrl });
    console.log(`[COCKPIT_EVAL] captured ${shot.id} hasStatic=${res.hasStatic} calls=${res.calls}`);
  }

  const sheetDataUrl = await page.evaluate(async items => {
    const W = 1280, H = 720, cw = W / 2, ch = H / 2;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#0a0e14';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < items.length; i++) {
      const img = new window.Image();
      img.src = items[i].dataUrl;
      await img.decode();
      const x = (i % 2) * cw, y = Math.floor(i / 2) * ch;
      ctx.drawImage(img, x, y, cw, ch);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
      ctx.fillRect(x + 8, y + 8, 290, 22);
      ctx.fillStyle = '#e2f1ff';
      ctx.font = 'bold 12px monospace';
      ctx.fillText(items[i].label, x + 14, y + 23);
    }
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cw, 0); ctx.lineTo(cw, H);
    ctx.moveTo(0, ch); ctx.lineTo(W, ch);
    ctx.stroke();
    return cv.toDataURL('image/png');
  }, shotBuffers);

  const sheetPath = path.join(OUT_DIR, `contact_sheet_${TAG}.png`);
  fs.writeFileSync(sheetPath, Buffer.from(sheetDataUrl.split(',')[1], 'base64'));
  console.log(`[COCKPIT_EVAL] saved ${sheetPath}`);
} finally {
  if (browser) await browser.close();
  server.close();
}

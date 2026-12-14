// ANGELS ZERO — 4-angle headless WebGL2 visual evaluation harness for the ocean.
// Boots NAVAL_BATTLE in Playwright Chromium, captures 4 deterministic camera angles
// (eye-level open sea, low jet-skim wash, high-altitude carrier wake, golden coast),
// and stitches a 1280x720 2x2 contact sheet.
// Usage: node angel-zero/scripts/ocean_visual_eval.mjs --tag=baseline

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.EVAL_PORT) || 8794;
const BASE = `http://127.0.0.1:${PORT}/index.html`;
const OUT_DIR = 'C:/Users/nguye/.gemini/antigravity/brain/e1d5223d-a301-40fc-ae6f-d2dc4c40e147/scratch/ocean_eval';
const tagArg = process.argv.find(a => a.startsWith('--tag='));
const TAG = (tagArg ? tagArg.slice(6) : 'latest').replace(/[^a-zA-Z0-9_-]/g, '_');
const sprayArg = process.argv.find(a => a.startsWith('--spray='));
const SPRAY_MODE = sprayArg && sprayArg.slice(8) === 'B' ? 'B' : 'A';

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
    id: '01_clear_calm',
    label: '1. CLEAR CALM SWELLS',
    weather: 'CLEAR',
    atmo: 'DAYLIGHT',
    az: 135,
    pos: [6000, 12, -8200],
    yawDeg: 18,
    pitchDeg: -5,
    showJet: false,
    chop: 0.05
  },
  {
    id: '02_storm_monster',
    label: '2. THUNDERSTORM MONSTER WAVES',
    weather: 'THUNDERSTORM',
    atmo: 'STORM',
    az: 135,
    pos: [6000, 5.2, -8200],
    yawDeg: 18,
    pitchDeg: 0.2,
    showJet: false,
    chop: 1.0
  },
  {
    id: '03_storm_carrier',
    label: '3. STORM CARRIER BOW SLAM',
    weather: 'THUNDERSTORM',
    atmo: 'STORM',
    az: 115,
    mode: 'carrier',
    yawDeg: 22,
    pitchDeg: -18,
    showJet: false,
    chop: 1.0
  },
  {
    id: '04_jet_skim_wake',
    label: '4. JET SKIM WAKE INTERACTION',
    weather: 'SCATTERED',
    atmo: 'DAYLIGHT',
    az: 145,
    pos: [6000, 8, -7600],
    yawDeg: 18,
    pitchDeg: -14,
    showJet: true,
    chop: 0.25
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

  await page.evaluate(() => {
    window.__azOrigRAF = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    for (const sel of ['#hud', '#hudCanvas', '#touchControls', '#radioBox', '#comms', '#minimap', '#swGpuNotice']) {
      const el = document.querySelector(sel);
      if (el) el.style.display = 'none';
    }
    window.__az.vfx.setCloudQuality(true);
    window.__az.vfx.setCloudSteps(48);
    document.querySelectorAll('canvas').forEach(c => {
      if (c !== window.__az.renderer.domElement) c.style.display = 'none';
    });
  });

  const shotBuffers = [];
  for (const shot of SHOTS) {
    const res = await page.evaluate(s => {
      const az = window.__az;
      az.vfx.setCloudQuality(true);
      az.vfx.setCloudSteps(48);
      az.vfx.setCloudSea(false);
      az.atmo.applyTimeOfDay(s.atmo, { instant: true, az: s.az });
      az.weatherSys.set(s.weather, { instant: true });
      az.vfx.setCloudCoverage(s.weather === 'THUNDERSTORM' ? 1.0 : 0.62);

      const u = az.oceanSys.oceanUniforms;
      u.uTime.value = 14.5;
      u.uChop.value = s.chop;
      u.uSwell.value = 1.0;
      az.oceanSys.setDisplacement(true);

      const yaw = s.yawDeg * Math.PI / 180;
      const pitch = s.pitchDeg * Math.PI / 180;
      const cam = az.camera;
      if (s.showJet && az.jet) {
        az.jet.visible = true;
        az.state.position.set(s.pos[0], 8, s.pos[2]);
        az.state.quaternion.setFromAxisAngle(az.camera.up, 0);
        az.state.speed = 240;
        az.jet.position.copy(az.state.position);
        az.jet.quaternion.copy(az.state.quaternion);
        az.jet.updateMatrixWorld(true);
        az.oceanSys.setJetWash(s.pos[0], s.pos[2], 0, -1, 1.0, 240, 1.0);
        cam.position.set(s.pos[0] + 24, 24, s.pos[2] + 90);
        cam.lookAt(s.pos[0], 0, s.pos[2] + 35);
      } else if (s.mode === 'carrier' && az.combat?.ally?.root) {
        if (az.jet) az.jet.visible = false;
        az.oceanSys.setJetWash(0, 0, 0, -1, 0, 0, 0);
        const cp = az.combat.ally.root.position;
        cam.position.set(cp.x - 230, 48, cp.z - 200);
        cam.lookAt(cp.x, 8, cp.z - 30);
      } else if (s.lookSun) {
        if (az.jet) az.jet.visible = false;
        az.oceanSys.setJetWash(0, 0, 0, -1, 0, 0, 0);
        az.atmo.update(1 / 60, 0, false);
        const L = u.uSun.value;
        cam.position.set(s.pos[0], s.pos[1], s.pos[2]);
        cam.lookAt(s.pos[0] + L.x * 1600, 12, s.pos[2] + L.z * 1600);
      } else {
        if (az.jet) az.jet.visible = false;
        az.oceanSys.setJetWash(0, 0, 0, -1, 0, 0, 0);
        cam.position.set(s.pos[0], s.pos[1], s.pos[2]);
        cam.rotation.order = 'YXZ';
        cam.rotation.set(pitch, yaw, 0);
      }
      cam.updateMatrixWorld(true);
      u.uCam.value.copy(cam.position);
      az.atmo.update(1 / 60, 0, false);
      if (s.weather === 'THUNDERSTORM' && az.scene?.fog) {
        az.scene.fog.color.setHex(0x636e77);
        az.scene.fog.density = 0.00095;
        u.uFog.value.copy(az.scene.fog.color);
        u.uFogD.value = 0.00095;
        u.uSky.value.set(0.28, 0.33, 0.38);
        u.uSunColor.value.set(0.48, 0.52, 0.56);
        if (s.mode === 'carrier') {
          az.renderer.toneMappingExposure = 1.12;
          az.scene.traverse(o => {
            if (o.isHemisphereLight) o.intensity = Math.max(o.intensity, 1.85);
            if (o.isDirectionalLight) o.intensity = Math.max(o.intensity, 2.65);
          });
        }
      }
      az.oceanSys.setSprayMode?.(s.sprayMode || 'A');
      if (s.forceSlam) az.oceanSys.forceBowSlam?.();
      if (az.combatSys && az.combatSys.fillWakeShips) {
        u.uShipN.value = az.combatSys.fillWakeShips(u.uShipA.value, u.uShipB.value);
      }
      az.oceanSys.followOcean();
      az.oceanSys.renderReflection(cam);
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
    }, { ...shot, sprayMode: SPRAY_MODE, forceSlam: shot.mode === 'carrier' });

    const outPath = path.join(OUT_DIR, `${TAG}_${shot.id}.png`);
    fs.writeFileSync(outPath, Buffer.from(res.dataUrl.split(',')[1], 'base64'));
    shotBuffers.push({ label: shot.label, dataUrl: res.dataUrl });
    console.log(`[OCEAN_EVAL] captured ${shot.id} top=${JSON.stringify(res.topRGB)} mid=${JSON.stringify(res.centerRGB)} bot=${JSON.stringify(res.botRGB)} exp=${res.exp} wh=${JSON.stringify(res.wh)} calls=${res.calls}`);
  }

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
      ctx.fillRect(x + 8, y + 8, 280, 24);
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
  console.log(`[OCEAN_EVAL] saved ${sheetPath}`);

  // 6-frame temporal motion strip (0.0s -> 2.5s at 0.5s intervals) on Storm Carrier Bow + Wake
  const tempFrames = [];
  for (let fi = 0; fi < 6; fi++) {
    const tSec = fi * 0.5;
    const tres = await page.evaluate(({ idx, tTarget, sprayMode }) => {
      const az = window.__az;
      const u = az.oceanSys.oceanUniforms;
      az.vfx.setCloudQuality(true);
      az.vfx.setCloudSteps(32);
      az.vfx.setCloudSea(false);
      az.atmo.applyTimeOfDay('STORM', { instant: true, az: 115 });
      az.weatherSys.set('THUNDERSTORM', { instant: true });
      az.vfx.setCloudCoverage(1.0);
      u.uChop.value = 1.0;
      u.uSwell.value = 1.0;
      az.oceanSys.setDisplacement(true);
      az.oceanSys.setSprayMode?.(sprayMode);
      if (az.jet) az.jet.visible = false;
      az.oceanSys.setJetWash(0, 0, 0, -1, 0, 0, 0);
      const cp = az.combat.ally.root.position;
      const cam = az.camera;
      cam.position.set(cp.x - 220, 46, cp.z - 195);
      cam.lookAt(cp.x, 6, cp.z - 25);
      cam.updateMatrixWorld(true);
      u.uCam.value.copy(cam.position);
      az.atmo.update(1 / 60, 0, false);
      if (az.scene?.fog) {
        az.scene.fog.color.setHex(0x636e77);
        az.scene.fog.density = 0.00095;
        u.uFog.value.copy(az.scene.fog.color);
        u.uFogD.value = 0.00095;
        u.uSky.value.set(0.28, 0.33, 0.38);
        u.uSunColor.value.set(0.48, 0.52, 0.56);
        az.renderer.toneMappingExposure = 1.12;
        az.scene.traverse(o => {
          if (o.isHemisphereLight) o.intensity = Math.max(o.intensity, 1.85);
          if (o.isDirectionalLight) o.intensity = Math.max(o.intensity, 2.65);
        });
      }
      if (az.combatSys && az.combatSys.fillWakeShips) {
        u.uShipN.value = az.combatSys.fillWakeShips(u.uShipA.value, u.uShipB.value);
      }
      if (idx === 0) {
        u.uTime.value = 14.5;
        az.oceanSys.forceBowSlam?.();
        az.oceanSys.followOcean();
      } else {
        for (let step = 0; step < 15; step++) {
          u.uTime.value += 1 / 30;
          az.oceanSys.followOcean();
        }
      }
      az.oceanSys.renderReflection(cam);
      if (az.world && az.world.update) az.world.update(cam.position);
      az.vfx.syncCamera();
      az.renderer.setRenderTarget(null);
      az.renderer.render(az.scene, cam);
      return {
        label: `t = ${tTarget.toFixed(1)}s`,
        dataUrl: az.renderer.domElement.toDataURL('image/png'),
        calls: az.renderer.info.render.calls
      };
    }, { idx: fi, tTarget: tSec, sprayMode: SPRAY_MODE });
    tempFrames.push(tres);
    console.log(`[OCEAN_EVAL] temporal ${tres.label} calls=${tres.calls}`);
  }

  const tempB64 = await page.evaluate(async items => {
    const W = 1920, H = 720, cw = W / 3, ch = H / 2;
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
      const x = (i % 3) * cw, y = Math.floor(i / 3) * ch;
      ctx.drawImage(img, x, y, cw, ch);
      ctx.fillStyle = 'rgba(8, 12, 20, 0.72)';
      ctx.fillRect(x + 8, y + 8, 120, 24);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 14px monospace';
      ctx.fillText(items[i].label, x + 16, y + 25);
    }
    return c.toDataURL('image/png').split(',')[1];
  }, tempFrames);
  const tempPath = path.join(OUT_DIR, `temporal_strip_${TAG}.png`);
  fs.writeFileSync(tempPath, Buffer.from(tempB64, 'base64'));
  console.log(`[OCEAN_EVAL] saved ${tempPath}`);
} finally {
  try { if (browser) await browser.close(); } catch { /* ignore */ }
  try { await new Promise(r => server.close(r)); } catch { /* ignore */ }
  server.closeAllConnections?.();
}

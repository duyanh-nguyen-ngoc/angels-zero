// @ts-check
// ANGELS ZERO — 3D first-person F-22A Raptor all-glass cockpit.
// Geometry is authored in Blender by scripts/build_f22_cockpit.py and shipped as
// assets/f22_cockpit.glb: faceted stealth shroud with hood wings, ICP + 2 UFDs,
// 8x8 in PMFD flanked by two 6.25 in SMFDs with real OSB rows, a fourth SMFD on the
// centre pedestal, diamond-plate canopy sills, detailed side consoles, ACES II seat,
// right-hand side-stick, left-hand twin throttles and the striped gear handle.
// Static parts carry a baked ambient-occlusion atlas (baseColorTexture) tinted by
// material extras.ckp_rgb. This module paints the 6 live canvas displays onto the
// GLB's Screen_* quads, animates Stick_Gimbal / Throttle_L/R / Gear_Handle, and
// keeps the frameless gold canopy and the HUD combiner glass procedural (the HUD
// draws through glassOutlineWorld()).

// @ts-ignore
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
// @ts-ignore
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
// @ts-ignore
import { createHeadLook } from './headlook.js?v=cec5bacd';
// @ts-ignore
import { disposeObject3D } from './mem.js?v=e8174d32';
import { createCockpitOptics } from './cockpit_optics.js';

const COCKPIT_GLB = 'assets/f22_cockpit.glb?v=682a9ae2';

/**
 * @param {any} THREE
 * @param {any} env
 */
export function createCockpitF22(THREE, env) {
  const { scene, camera, sunLight, envTex, state: S, combat: C } = env;
  const headLook = createHeadLook(THREE);
  const _hlCtx = { bank: 0, rollRate: 0, pitchRate: 0, gZ: 1, barrelRoll: false, suppress: false, aimLockK: 0 };
  const D2R = Math.PI / 180;
  const clamp = THREE.MathUtils.clamp, smooth = THREE.MathUtils.smoothstep;
  const FONT = "'Share Tech Mono', 'Consolas', monospace";
  const PITCH_BASE = -15 * D2R;
  const MFD_PAGES = ['TACTICAL SITUATION', 'AESA ATTACK', 'ALR-94 DEFENSE'];
  const F22_PLANFORM = [
    [0, -1], [0.06, -0.78], [0.13, -0.52], [0.17, -0.32],
    [0.92, 0.24], [0.92, 0.44], [0.54, 0.48], [0.35, 0.56],
    [0.64, 0.80], [0.64, 0.94], [0.22, 0.88], [0.16, 0.98], [0.05, 0.98]
  ];
  // Must match HUD_ANCHOR / HUD_TILT in scripts/build_f22_cockpit.py.
  const HUD_ANCHOR = new THREE.Vector3(0, -0.118, -0.785), HUD_TILT = 20 * D2R;

  let mfdPage = 0, mfdDirty = false;

  const rig = new THREE.Group();
  rig.visible = false;
  scene.add(rig);
  const add = (mesh, parent = rig) => { mesh.castShadow = false; mesh.receiveShadow = false; parent.add(mesh); return mesh; };

  /* Sealed cockpit tub (hotfix v1.2.61): the GLB has no opaque footwell below the
     centre pedestal / side consoles, so looking down showed the exterior jet and
     ocean. Matte dark-charcoal floor pan + console skirts + fwd/aft bulkheads,
     tucked below every interactive (screens noses well clear of the stick,
     throttles and gear handle). */
  const matFloor = new THREE.MeshStandardMaterial({ color: 0x11151b, roughness: 0.92, metalness: 0.15, side: THREE.DoubleSide });
  const floorPan = add(new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.04, 1.57), matFloor));
  floorPan.name = 'Cockpit_Footwell_Floor';
  floorPan.position.set(0, -0.86, -0.265);   // below the GLB's own footwell floor (y = -0.80)
  for (const sx of [-1, 1]) {
    const skirt = add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.36, 1.45), matFloor));
    skirt.name = sx < 0 ? 'Cockpit_Console_Skirt_L' : 'Cockpit_Console_Skirt_R';
    skirt.position.set(sx * 0.52, -0.44, -0.26);
  }
  const fwdBulk = add(new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.44, 0.04), matFloor));
  fwdBulk.name = 'Cockpit_Forward_Bulkhead';
  fwdBulk.position.set(0, -0.425, -1.05);   // top edge stays hidden behind the sill noses
  const aftBulk = add(new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.52, 0.04), matFloor));
  aftBulk.name = 'Cockpit_Aft_Bulkhead';
  aftBulk.position.set(0, -0.36, 0.52);

  /* =================================================================
     1. PROCEDURAL GLASS: FRAMELESS GOLD CANOPY + HUD COMBINER
     ================================================================= */
  const matGoldGlass = new THREE.MeshPhysicalMaterial({
    color: 0xc99c46, metalness: 0.12, roughness: 0.08, transparent: true, opacity: 0.10,
    side: THREE.DoubleSide, depthWrite: false
  });
  const matHudGlass = new THREE.MeshPhysicalMaterial({
    color: 0x76e8b8, emissive: 0x0b3324, emissiveIntensity: 0.10,
    metalness: 0.05, roughness: 0.04, clearcoat: 1.0, clearcoatRoughness: 0.04, reflectivity: 0.9,
    envMap: envTex || null, envMapIntensity: 1.35,
    transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false
  });

  const canopyArch = new THREE.CylinderGeometry(0.44, 0.44, 0.96, 32, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
  canopyArch.rotateX(Math.PI / 2);
  const archMesh = add(new THREE.Mesh(canopyArch, matGoldGlass));
  archMesh.position.set(0, -0.06, -0.14);
  archMesh.renderOrder = 6;

  const hudG = new THREE.Group();
  hudG.position.copy(HUD_ANCHOR);
  rig.add(hudG);
  const hudShape = new THREE.Shape();
  hudShape.moveTo(-0.115, -0.065);
  hudShape.lineTo(0.115, -0.065);
  hudShape.lineTo(0.108, 0.065);
  hudShape.quadraticCurveTo(0.0, 0.105, -0.108, 0.065);
  hudShape.closePath();
  const hudGlassGeo = new THREE.ExtrudeGeometry(hudShape, {
    depth: 0.004, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.0015, bevelSegments: 2, curveSegments: 16
  });
  hudGlassGeo.computeBoundingBox();
  const hudCenterY = hudGlassGeo.boundingBox ? (hudGlassGeo.boundingBox.min.y + hudGlassGeo.boundingBox.max.y) * 0.5 : 0;
  hudGlassGeo.center();
  const hudGlass = add(new THREE.Mesh(hudGlassGeo, matHudGlass), hudG);
  hudGlass.position.set(0, 0.075, 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), HUD_TILT);
  hudGlass.rotation.x = HUD_TILT;
  hudGlass.renderOrder = 5;
  hudGlass.updateMatrix();

  // glassOutline (73 points, rig space) for glassOutlineWorld(), inset inside hudGlass bounds
  const glassOutline = [];
  for (let i = 0; i < 73; i++) {
    const u = i / 72;
    let lx, ly;
    if (u < 0.3) {
      const t = u / 0.3; lx = -0.11; ly = THREE.MathUtils.lerp(-0.065, 0.065, t);
    } else if (u < 0.7) {
      const t = (u - 0.3) / 0.4;
      lx = THREE.MathUtils.lerp(-0.11, 0.11, t);
      ly = 0.065 + Math.sin(t * Math.PI) * 0.022;
    } else {
      const t = (u - 0.7) / 0.3; lx = 0.11; ly = THREE.MathUtils.lerp(0.065, -0.065, t);
    }
    const v = new THREE.Vector3(lx * 0.92, (ly - hudCenterY) * 0.90, 0).applyMatrix4(hudGlass.matrix);
    glassOutline.push(v.add(hudG.position));
  }
  const glassOutlineW = glassOutline.map(p => p.clone());

  /* =================================================================
     2. LIVE CANVAS DISPLAYS (bound to the GLB's Screen_* quads)
     ================================================================= */
  function makeScreen(px, py) {
    const cv = document.createElement('canvas'); cv.width = px; cv.height = py;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.flipY = false;   // glTF UVs are top-left origin (the exporter flips V)
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    mat.color.setScalar(1.4);   // HDR lift: white text / bright symbology crosses the 0.88 bloom knee, dark glass stays dark
    return { cv, ctx, tex, mat };
  }
  // UFDs are 1:1 square panes; the canvases keep that aspect.
  const ufdL = makeScreen(256, 256), ufdR = makeScreen(256, 256);
  const pmfd = makeScreen(512, 512);
  const smfdL = makeScreen(384, 384), smfdR = makeScreen(384, 384), smfdC = makeScreen(384, 384);
  const SCREENS = { Screen_PMFD: pmfd, Screen_SMFD_L: smfdL, Screen_SMFD_R: smfdR, Screen_SMFD_C: smfdC, Screen_UFD_L: ufdL, Screen_UFD_R: ufdR };

  /* =================================================================
     3. BLENDER COCKPIT GLB
     ================================================================= */
  // Diamond-plate tread normal map for the canopy sills (alternating 45 deg lugs).
  const diamondNormal = (() => {
    const N = 128, CELL = 32, H = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      const lx = x - cx * CELL - CELL / 2 + 0.5, ly = y - cy * CELL - CELL / 2 + 0.5;
      const sgn = (cx + cy) % 2 ? 1 : -1;
      const a = (lx + sgn * ly) / Math.SQRT2, b = (lx - sgn * ly) / Math.SQRT2;
      const ea = 1 - smooth(Math.abs(a), 9, 12), eb = 1 - smooth(Math.abs(b), 1.6, 3.2);
      H[y * N + x] = ea * eb;
    }
    const c = document.createElement('canvas'); c.width = c.height = N;
    const x2 = c.getContext('2d', { willReadFrequently: true }), img = x2.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const k = (y * N + x) * 4;
      const nx = (H[y * N + ((x - 1 + N) % N)] - H[y * N + ((x + 1) % N)]) * 2.2;
      const ny = (H[((y - 1 + N) % N) * N + x] - H[((y + 1) % N) * N + x]) * 2.2;
      const inv = 1 / Math.hypot(nx, ny, 1);
      img.data[k] = (nx * inv * 0.5 + 0.5) * 255; img.data[k + 1] = (ny * inv * 0.5 + 0.5) * 255;
      img.data[k + 2] = (inv * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
    }
    x2.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8;
    return t;
  })();

  // Cordura fabric weave normal map for ACES II seat cushions (0 extra GLB bytes).
  const fabricNormal = (() => {
    const N = 128;
    const c = document.createElement('canvas'); c.width = c.height = N;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const img = ctx.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const k = (y * N + x) * 4;
      const wx = Math.sin(x * 0.7854) * 0.35;
      const wy = Math.cos(y * 0.7854) * 0.35;
      const inv = 1 / Math.hypot(wx, wy, 1);
      img.data[k] = (wx * inv * 0.5 + 0.5) * 255;
      img.data[k + 1] = (wy * inv * 0.5 + 0.5) * 255;
      img.data[k + 2] = (inv * 0.5 + 0.5) * 255;
      img.data[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(48, 48);
    t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
    return t;
  })();

  // Fine powder-coat / Nextel micro-grain bump + roughness variation (0 extra GLB bytes).
  const microGrainTex = (() => {
    const N = 128;
    const c = document.createElement('canvas'); c.width = c.height = N;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const img = ctx.createImageData(N, N);
    let seed = 0x5f3759df;
    for (let i = 0; i < N * N; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const v = 216 + ((seed >>> 24) % 40); // 216..255 (~0.85..1.00 roughness multiplier)
      const k = i * 4;
      img.data[k] = v; img.data[k + 1] = v; img.data[k + 2] = v; img.data[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(16, 16);
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 4;
    return t;
  })();

  let matShroud = new THREE.MeshStandardMaterial();   // replaced by the GLB shroud material on load
  /** @type {any} */ let gimbal = null;
  /** @type {any} */ let gearHandle = null;
  /** @type {any} */ let gearKnobMat = null;
  let ready = false;
  /** @type {any[]} */ const emitMats = [];
  /** @type {{ pivot: any, angle: number }[]} */ const throttles = [];

  // Streams the cockpit GLB on demand (index.html calls loadCockpit() once the airframe has booted).
  let loadStarted = false, disposed = false;
  function loadCockpit() {
    if (loadStarted) return;
    loadStarted = true;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.load(COCKPIT_GLB, gltf => {
    if (disposed) return;                    // hot-swapped away while streaming: never mount
    const root = gltf.scene;
    let uvPerM = 1;
    root.traverse(o => { if (o.userData && o.userData.uv_per_m) uvPerM = o.userData.uv_per_m; });
    const tuned = new Set();
    root.traverse(o => {
      if (o.name === 'Stick_Gimbal') gimbal = o;
      else if (o.name === 'Gear_Handle') gearHandle = o;
      else if (o.name === 'Throttle_L') throttles[0] = { pivot: o, angle: 0 };
      else if (o.name === 'Throttle_R') throttles[1] = { pivot: o, angle: 0 };
      if (!o.isMesh) return;
      o.castShadow = false; o.receiveShadow = false;
      // Screen quads are single primitives named after their node; the glTF mesh
      // may sit one level below the node, so check the parent name too.
      const scr = SCREENS[o.name] || (o.parent && SCREENS[o.parent.name]);
      if (scr) {
        // Meshopt/prune can collapse or strip UVs on untextured Screen_* quads; rebuild
        // [0, 1] planar UVs from local quad bounds whenever UVs are missing or degenerate.
        const pos = o.geometry && o.geometry.attributes && o.geometry.attributes.position;
        const uv = o.geometry && o.geometry.attributes && o.geometry.attributes.uv;
        let needPlanar = !uv || uv.count < 3;
        if (!needPlanar) {
          let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
          for (let i = 0; i < uv.count; i++) {
            const u = uv.getX(i), v = uv.getY(i);
            if (u < u0) u0 = u; if (u > u1) u1 = u;
            if (v < v0) v0 = v; if (v > v1) v1 = v;
          }
          const du = u1 - u0, dv = v1 - v0;
          if (du <= 1e-6 || dv <= 1e-6) needPlanar = true;
          else if (u0 > 0.01 || u1 < 0.99 || v0 > 0.01 || v1 < 0.99 || !(uv.array instanceof Float32Array)) {
            const arr = new Float32Array(uv.count * 2);
            for (let i = 0; i < uv.count; i++) {
              arr[i * 2] = (uv.getX(i) - u0) / du;
              arr[i * 2 + 1] = (uv.getY(i) - v0) / dv;
            }
            o.geometry.setAttribute('uv', new THREE.BufferAttribute(arr, 2));
          }
        }
        if (needPlanar && pos && pos.count >= 3) {
          let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
          for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i), y = pos.getY(i);
            if (x < x0) x0 = x; if (x > x1) x1 = x;
            if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
          const dx = Math.max(1e-6, x1 - x0), dy = Math.max(1e-6, y1 - y0);
          const arr = new Float32Array(pos.count * 2);
          for (let i = 0; i < pos.count; i++) {
            arr[i * 2] = (pos.getX(i) - x0) / dx;
            arr[i * 2 + 1] = (y1 - pos.getY(i)) / dy;   // tex.flipY = false: top (y1) is v = 0, bottom (y0) is v = 1
          }
          o.geometry.setAttribute('uv', new THREE.BufferAttribute(arr, 2));
        }
        o.material = scr.mat;
        return;
      }
      const m = o.material;
      if (!m || tuned.has(m)) return;
      tuned.add(m);
      if (m.userData && m.userData.ckp_rgb) m.color.set(m.userData.ckp_rgb);
      if (envTex) {
        m.envMap = envTex;
        if (/^ckp_(metal|lens)/.test(m.name)) m.envMapIntensity = 1.25;
        else if (/^ckp_(sill|rail|hudframe)/.test(m.name)) m.envMapIntensity = 0.55;
        else if (/^ckp_(shroud|tubwall)/.test(m.name)) m.envMapIntensity = 0.28;
        else if (/^ckp_(bezel|panel|osb|key|black)/.test(m.name)) m.envMapIntensity = 0.32;
        else if (/^ckp_(seat|floor)/.test(m.name)) m.envMapIntensity = 0.30;
        else m.envMapIntensity = 0.35;
      }
      if (/^ckp_shroud/.test(m.name)) matShroud = m;
      if (/^ckp_(shroud|panel|bezel|tubwall|console|stick|throttle)/.test(m.name)) {
        if (!m.normalMap) { m.bumpMap = microGrainTex; m.bumpScale = 0.0014; }
        if (!m.roughnessMap) m.roughnessMap = microGrainTex;
      }
      if (/^ckp_seat/.test(m.name) && !m.normalMap) {
        m.normalMap = fabricNormal;
        m.normalScale.set(0.45, 0.45);
      }
      if (m.name === 'ckp_green_emit') {
        m.emissive.setHex(0x22c55e);
        m.emissiveIntensity = nvgMode ? 1.15 : 0.35;
        emitMats.push(m);
      }
      // Baked backlit legends (mid-poly GLB): same day / NVG levels as the old emissive material.
      if (m.emissiveMap && !/^ckp_(shroud|gearknob)/.test(m.name)) {
        m.emissiveIntensity = nvgMode ? 1.15 : 0.35;
        emitMats.push(m);
      }
      if (/^ckp_sill/.test(m.name)) {
        if (!m.normalMap) {
          m.normalMap = diamondNormal;
          m.normalScale.set(0.25, 0.25);
          const rep = 1 / (uvPerM * 0.064);   // one 128 px tile = 64 mm of tread
          diamondNormal.repeat.set(rep, rep);
        }
      }
      if (m.name === 'ckp_gearknob') {
        gearKnobMat = m.clone();
        gearKnobMat.emissive.set(0xff3b2f); gearKnobMat.emissiveIntensity = 0;
        o.material = gearKnobMat;
      }
      m.needsUpdate = true;
    });
    rig.add(root);
    rig.updateMatrixWorld(true);
    ready = true;
    mfdDirty = true;
  }, undefined, err => console.error('[ANGELS_ZERO] F-22 cockpit GLB failed', err));
  }

  /* =================================================================
     4. LIVE DISPLAY PAINTING (6 FULL-COLOR SCREENS)
     ================================================================= */
  const gaugeStats = { dials: 0, mfd: { page: 0, uploads: 0 } };
  const _PITCH_TICKS = [-20, -10, 10, 20];
  const _TSD_RINGS = [36, 72, 108];
  const _RADAR_RINGS_L = [52, 104, 156];
  const _RADAR_RINGS_R = [46, 92, 134];
  let nvgMode = false;

  // Glareshield annunciator pill: crisp beveled status chip on obsidian glass.
  function pill(ctx, x, y, w, h, label, fg, bg) {
    ctx.fillStyle = bg;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, 6); else ctx.rect(x, y, w, h);
    ctx.fill();
    ctx.strokeStyle = fg; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.fillStyle = fg; ctx.font = `bold 11px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 1);
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  }

  function paintUfdLeft(now = 0) {
    const ctx = ufdL.ctx, W = 256, H = 256;
    ctx.fillStyle = '#030a12'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#155e8a'; ctx.lineWidth = 2; ctx.strokeRect(4, 4, W - 8, H - 8);
    const gearK = S.gear || 0;
    const gearCol = gearK > 0.9 ? '#4ade80' : gearK > 0.01 ? '#fbbf24' : '#64748b';
    const brkOn = !!(S.wheelBrake || (S.ctl && S.ctl.airbrake > 0.05));
    pill(ctx, 12, 12, 52, 26, 'BATT', '#4ade80', 'rgba(20,60,35,0.55)');
    pill(ctx, 70, 12, 52, 26, 'GEAR', gearCol, gearK > 0.9 ? 'rgba(20,60,35,0.55)' : gearK > 0.01 ? 'rgba(70,50,10,0.55)' : 'rgba(30,41,59,0.55)');
    pill(ctx, 128, 12, 52, 26, 'FLAP', gearK > 0.9 ? '#38bdf8' : '#64748b', 'rgba(15,45,70,0.55)');
    pill(ctx, 186, 12, 52, 26, 'BRK', brkOn ? '#fbbf24' : '#64748b', brkOn ? 'rgba(70,50,10,0.55)' : 'rgba(30,41,59,0.55)');
    ctx.font = `bold 17px ${FONT}`; ctx.textBaseline = 'top';
    ctx.fillStyle = '#5eead4'; ctx.fillText('ICAW // CNI', 14, 50);
    ctx.fillStyle = '#7dd3fc';
    const fuelPct = Math.round((S.fuel / 13455) * 100);
    ctx.fillText(`FUEL  ${fuelPct}%`, 14, 80);
    ctx.fillText(`MACH  ${(S.mach || 0).toFixed(2)}`, 14, 108);
    ctx.fillText(`UHF1  220.00`, 14, 136);
    const superC = !S.afterburner && (S.mach || 0) >= 1.0;
    ctx.fillStyle = superC ? '#4ade80' : S.afterburner > 0.2 ? '#fbbf24' : '#38bdf8';
    ctx.fillText(superC ? 'SUPERCRUISE' : S.afterburner > 0.2 ? 'AFTERBURNER' : 'MIL CRUISE', 14, 166);
    if (C.mcfg && C.mcfg.freeFlight) {
      ctx.fillStyle = '#5eead4'; ctx.fillText('FREE FLIGHT', 14, 194);
    } else if (C.incoming > 0 || C.missileWarning > 0.3) {
      ctx.fillStyle = '#ff4444'; ctx.fillText('! MISSILE !', 14, 194);
    } else if (S.gLoad > 8) {
      ctx.fillStyle = '#fbbf24'; ctx.fillText('OVER-G WARN', 14, 194);
    } else if (C.bayOpen > 0.1) {
      ctx.fillStyle = '#fbbf24'; ctx.fillText('BAY OPEN // RCS', 14, 194);
    } else {
      ctx.fillStyle = '#4ade80'; ctx.fillText('SYS NORMAL', 14, 194);
    }
    ctx.fillStyle = '#94a3b8'; ctx.font = `15px ${FONT}`;
    ctx.fillText(`FLR ${C.flares || 0}  CHF ${C.chaff || 0}`, 14, 224);
    paintScreenGlitch(ctx, W, H, C.mfdGlitch || 0, now);
    ufdL.tex.needsUpdate = true;
  }

  function paintUfdRight(now = 0) {
    const ctx = ufdR.ctx, W = 256, H = 256, cx = W / 2, cy = H / 2 + 8;
    ctx.fillStyle = '#030a12'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#155e8a'; ctx.lineWidth = 2; ctx.strokeRect(4, 4, W - 8, H - 8);
    const armed = !(C.mcfg && C.mcfg.freeFlight) && ((C.ammo || 0) > 0 || (C.missiles || 0) > 0 || (C.aam4 || 0) > 0 || (C.qaam || 0) > 0 || (C.bombs || 0) > 0);
    const abOn = (S.afterburner || 0) > 0.2;
    const warnOn = (C.incoming > 0) || (C.missileWarning || 0) > 0.3 || (S.gLoad || 0) > 8;
    pill(ctx, 12, 12, 82, 26, 'MASTER ARM', armed ? '#fca5a5' : '#64748b', armed ? 'rgba(80,18,18,0.60)' : 'rgba(30,41,59,0.55)');
    pill(ctx, 100, 12, 52, 26, 'A/B', abOn ? '#fbbf24' : '#64748b', abOn ? 'rgba(70,50,10,0.55)' : 'rgba(30,41,59,0.55)');
    pill(ctx, 158, 12, 52, 26, 'WARN', warnOn ? '#ff6b6b' : '#64748b', warnOn ? 'rgba(80,18,18,0.60)' : 'rgba(30,41,59,0.55)');
    ctx.save();
    ctx.beginPath(); ctx.rect(8, 44, W - 16, H - 84); ctx.clip();
    ctx.translate(cx, cy); ctx.rotate(-S.bank);
    const py = clamp(S.pitch / (45 * D2R), -1.2, 1.2) * 62;
    // Dark-field pitch ladder (no solid cartoon sky/ground blocks)
    ctx.fillStyle = '#04121d'; ctx.fillRect(-240, -240 + py, 480, 240);
    ctx.fillStyle = '#060c0a'; ctx.fillRect(-240, py, 480, 240);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(-110, py); ctx.lineTo(110, py); ctx.stroke();
    ctx.lineWidth = 1.4;
    for (let i = 0; i < _PITCH_TICKS.length; i++) {
      const deg = _PITCH_TICKS[i];
      const yy = py - (deg / 45) * 62;
      ctx.strokeStyle = deg > 0 ? '#67e8f9' : '#22c55e';
      if (deg < 0) ctx.setLineDash([6, 4]); else ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(-36, yy); ctx.lineTo(-10, yy);
      ctx.moveTo(10, yy); ctx.lineTo(36, yy);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
    // Subtle cyan bank arc around top of ladder
    ctx.strokeStyle = 'rgba(56,189,248,0.45)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy, 74, Math.PI * 1.25, Math.PI * 1.75); ctx.stroke();
    // Fixed aircraft datum
    ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(cx - 26, cy); ctx.lineTo(cx - 8, cy); ctx.lineTo(cx, cy + 8);
    ctx.lineTo(cx + 8, cy); ctx.lineTo(cx + 26, cy); ctx.stroke();
    ctx.font = `bold 17px ${FONT}`; ctx.fillStyle = '#4ade80'; ctx.textBaseline = 'top';
    ctx.fillText(`${Math.round(S.speed * 1.94384)} KTS`, 14, 224);
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(S.position.y * 3.28084)} FT`, W - 14, 224);
    ctx.textAlign = 'left';
    paintScreenGlitch(ctx, W, H, C.mfdGlitch || 0, now);
    ufdR.tex.needsUpdate = true;
  }

  function paintScreenGlitch(ctx, W, H, g, now) {
    if (g <= 0.02) return;
    ctx.fillStyle = `rgba(0,0,0,${(g * 0.38).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
    const bars = 3 + (Math.floor(now * 23) % 3);
    for (let i = 0; i < bars; i++) {
      const seed = Math.sin(now * 67.3 + i * 19.7) * 43758.5453;
      const f = seed - Math.floor(seed);
      const y = f * (H - 14);
      const bh = 3 + ((i * 5 + Math.floor(now * 31)) % 9);
      ctx.fillStyle = i === 0 ? 'rgba(251,191,36,0.45)' : 'rgba(125,211,252,0.34)';
      ctx.fillRect(0, y, W, bh);
    }
    if (g > 0.22) {
      ctx.fillStyle = g > 0.42 ? '#ff4d3d' : '#fbbf24';
      ctx.font = `bold 15px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(g > 0.42 ? 'AVIONICS FAULT' : 'BUS VOLT LOW', W - 14, 14);
      ctx.textAlign = 'left';
    }
  }

  function paintCenterTSD(now) {
    const ctx = pmfd.ctx, W = 512, H = 512;
    ctx.fillStyle = '#030a12'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#155e8a'; ctx.lineWidth = 2; ctx.strokeRect(4, 4, W - 8, H - 8);
    const hdg = Math.round(((S.heading || 0) % 360 + 360) % 360);
    ctx.font = `bold 19px ${FONT}`; ctx.fillStyle = '#7dd3fc'; ctx.textBaseline = 'top';
    ctx.fillText(`HDG ${String(hdg).padStart(3, '0')}`, 18, 14);
    ctx.textAlign = 'right'; ctx.fillStyle = '#4ade80';
    ctx.fillText(MFD_PAGES[mfdPage], W - 18, 14);
    ctx.textAlign = 'left';
    ctx.strokeStyle = 'rgba(103,232,249,0.55)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(256, 42); ctx.lineTo(256, 470); ctx.stroke();

    // --- Left half: dark-field radar range rings + tactical symbology ---
    const lx = 130, ly = 266, lw = 228, lh = 400;
    ctx.save();
    ctx.beginPath(); ctx.rect(16, 48, lw, lh); ctx.clip();
    ctx.fillStyle = '#020b16'; ctx.fillRect(16, 48, lw, lh);
    for (let i = 0; i < _TSD_RINGS.length; i++) {
      const r = _TSD_RINGS[i];
      ctx.strokeStyle = i === 1 ? '#0ea5e9' : '#1e3a8a';
      ctx.lineWidth = i === 1 ? 1.5 : 1.1;
      ctx.beginPath(); ctx.arc(lx, ly, r, 0, Math.PI * 2); ctx.stroke();
    }
    // Crosshair & scan sector cone
    ctx.strokeStyle = 'rgba(56,189,248,0.28)'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(lx - 110, ly); ctx.lineTo(lx + 110, ly);
    ctx.moveTo(lx, ly - 112); ctx.lineTo(lx, ly + 112);
    ctx.stroke();
    const sweepAng = -Math.PI / 2 + Math.sin(now * 1.9) * 0.72;
    ctx.strokeStyle = 'rgba(103,232,249,0.55)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + Math.cos(sweepAng) * 108, ly + Math.sin(sweepAng) * 108); ctx.stroke();
    // Minimal dark-field horizon & pitch ticks (no solid fills)
    ctx.translate(lx, ly); ctx.rotate(-S.bank);
    const py = clamp(S.pitch / D2R, -45, 45) * 1.8;
    ctx.strokeStyle = 'rgba(103,232,249,0.75)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-78, py); ctx.lineTo(-18, py); ctx.moveTo(18, py); ctx.lineTo(78, py); ctx.stroke();
    ctx.lineWidth = 1.1;
    for (let i = 0; i < _PITCH_TICKS.length; i++) {
      const d = _PITCH_TICKS[i];
      const yy = py - d * 1.8;
      ctx.strokeStyle = d > 0 ? 'rgba(103,232,249,0.55)' : 'rgba(74,222,128,0.45)';
      ctx.beginPath();
      ctx.moveTo(d < 0 ? -36 : -26, yy); ctx.lineTo(d < 0 ? -10 : -8, yy);
      ctx.moveTo(d < 0 ? 10 : 8, yy); ctx.lineTo(d < 0 ? 36 : 26, yy);
      ctx.stroke();
    }
    ctx.restore();
    // Range ring labels
    ctx.font = `11px ${FONT}`; ctx.fillStyle = '#38bdf8'; ctx.textBaseline = 'top';
    ctx.fillText('40NM', lx + 4, ly - 106);
    ctx.fillText('20NM', lx + 4, ly - 70);
    // Flight-path datum + fixed aircraft symbol
    const fpX = lx + clamp((S.beta || 0) / D2R, -8, 8) * 2, fpY = ly - clamp((S.alpha || 0) / D2R, -8, 12) * 2;
    ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(fpX, fpY, 9, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(fpX - 18, fpY); ctx.lineTo(fpX - 9, fpY); ctx.moveTo(fpX + 9, fpY); ctx.lineTo(fpX + 18, fpY); ctx.stroke();
    ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(lx - 24, ly); ctx.lineTo(lx - 7, ly); ctx.lineTo(lx, ly + 7); ctx.lineTo(lx + 7, ly); ctx.lineTo(lx + 24, ly); ctx.stroke();
    ctx.font = `bold 16px ${FONT}`; ctx.fillStyle = '#7dd3fc'; ctx.textBaseline = 'top';
    ctx.fillText(`HDG ${String(hdg).padStart(3, '0')}`, 22, 52);
    ctx.fillText(`KTS ${Math.round(S.speed * 1.94384)}`, 22, 76);
    ctx.fillText(`ALT ${Math.round(S.position.y * 3.28084)}`, 22, 100);
    const vsi = S.velocity ? S.velocity.y : 0;
    ctx.fillText(`VSI ${vsi >= 0 ? '+' : ''}${Math.round(vsi * 196.85)}`, 22, 124);

    // --- Right half: F-22A planform, zone tints, contacts, engine gauges ---
    const rcx = 384, rcy = 222, sc = 122;
    const zones = C.zones;
    const zoneAt = (x, y, rx, ry, key) => {
      const k = zones ? clamp(zones[key] || 0, 0, 1) : 0;
      if (k <= 0.01) return;
      ctx.fillStyle = `rgba(239,68,68,${(k * 0.5).toFixed(3)})`;
      ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    };
    zoneAt(rcx - 72, rcy + 18, 58, 26, 'L_WING');
    zoneAt(rcx + 72, rcy + 18, 58, 26, 'R_WING');
    zoneAt(rcx - 26, rcy - 2, 26, 52, 'L_FUSE');
    zoneAt(rcx + 26, rcy - 2, 26, 52, 'R_FUSE');
    zoneAt(rcx, rcy + 82, 48, 28, 'TAIL');
    ctx.strokeStyle = '#67e8f9'; ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i < F22_PLANFORM.length; i++) {
      const px = F22_PLANFORM[i][0], pyI = F22_PLANFORM[i][1];
      if (i === 0) ctx.moveTo(rcx + px * sc, rcy + pyI * sc); else ctx.lineTo(rcx + px * sc, rcy + pyI * sc);
    }
    for (let i = F22_PLANFORM.length - 1; i >= 0; i--) ctx.lineTo(rcx - F22_PLANFORM[i][0] * sc, rcy + F22_PLANFORM[i][1] * sc);
    ctx.closePath(); ctx.stroke();
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(rcx, rcy - 118); ctx.lineTo(rcx, rcy + 116); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(rcx - 112, rcy + 34); ctx.lineTo(rcx + 112, rcy + 34); ctx.stroke();

    if (mfdPage === 0 || mfdPage === 2) {
      const hRad = (S.heading || 0) * D2R, cosH = Math.cos(hRad), sinH = Math.sin(hRad);
      const cScale = 128 / 25000;
      const enemies = env.getEnemies ? env.getEnemies() : [];
      for (const e of enemies) {
        if (!e || !e.alive) continue;
        const dx = e.pos.x - S.position.x, dz = e.pos.z - S.position.z;
        const rx = (dx * cosH + dz * sinH) * cScale, ry = (-dx * sinH + dz * cosH) * cScale;
        const px = rcx + rx, py = rcy + ry;
        if (Math.hypot(rx, ry) > 132) continue;
        ctx.strokeStyle = e === C.designated ? '#fde047' : '#ef4444'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(px, py - 9); ctx.lineTo(px + 8, py + 7); ctx.lineTo(px - 8, py + 7); ctx.closePath(); ctx.stroke();
      }
      const wing = env.getWingmen ? env.getWingmen() : [];
      for (const w of wing) {
        if (!w || !w.alive) continue;
        const dx = w.pos.x - S.position.x, dz = w.pos.z - S.position.z;
        const px = rcx + (dx * cosH + dz * sinH) * cScale, py = rcy + (-dx * sinH + dz * cosH) * cScale;
        ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.stroke();
      }
    }
    const rpm = Math.round(28 + (S.throttle || 0) * 72 + (S.afterburner || 0) * 8);
    const egt = Math.round(380 + (S.throttle || 0) * 420 + (S.afterburner || 0) * 180);
    for (let gi = 0; gi < 2; gi++) {
      const gx = gi ? 444 : 324, gy = 420, gr = 42;
      ctx.strokeStyle = 'rgba(103,232,249,0.45)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(gx, gy, gr, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke();
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(gx, gy, gr, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * clamp(rpm / 108, 0, 1))); ctx.stroke();
      ctx.font = `bold 15px ${FONT}`; ctx.fillStyle = '#e2f1ff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`${rpm}%`, gx, gy - 4);
      ctx.font = `11px ${FONT}`; ctx.fillStyle = '#7dd3fc';
      ctx.fillText(`${gi ? 'R' : 'L'} F119`, gx, gy + 12);
      ctx.fillText(`EGT ${egt}`, gx, gy + 54);
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    paintScreenGlitch(ctx, W, H, C.mfdGlitch || 0, now);
    pmfd.tex.needsUpdate = true;
  }

  function paintLeftRadar(now) {
    const ctx = smfdL.ctx, W = 384, H = 384, cx = W / 2, cy = H * 0.56;
    ctx.fillStyle = '#030a12'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#155e8a'; ctx.lineWidth = 2; ctx.strokeRect(4, 4, W - 8, H - 8);
    if (mfdPage === 1) {
      for (let i = 0; i < _RADAR_RINGS_L.length; i++) {
        const r = _RADAR_RINGS_L[i];
        ctx.strokeStyle = r === 104 ? '#38bdf8' : '#1e3a8a';
        ctx.lineWidth = r === 104 ? 2 : 1.4;
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(56,189,248,0.24)'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - 160, cy); ctx.lineTo(cx + 160, cy);
      ctx.moveTo(cx, cy - 160); ctx.lineTo(cx, cy + 160);
      ctx.stroke();
      const ang = -Math.PI / 2 + Math.sin(now * 2.2) * 0.85;
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.72)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * 156, cy + Math.sin(ang) * 156); ctx.stroke();
      ctx.font = `bold 18px ${FONT}`; ctx.fillStyle = '#7dd3fc'; ctx.textBaseline = 'top';
      ctx.fillText('APG-77 AESA', 14, 14);
      ctx.fillStyle = C.lockState === 'LOCK' ? '#4ade80' : '#94a3b8';
      ctx.fillText(C.lockState || 'SEARCH', 14, 38);
      paintScreenGlitch(ctx, W, H, C.mfdGlitch || 0, now);
      smfdL.tex.needsUpdate = true;
      return;
    }
    // Cyan HSI compass rose (heading-up) + AoA/IAS mini-dial.
    const hdg = ((S.heading || 0) % 360 + 360) % 360, R = 132;
    ctx.lineWidth = 2; ctx.strokeStyle = '#67e8f9';
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(56,189,248,0.5)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.62, 0, Math.PI * 2); ctx.stroke();
    ctx.font = `bold 15px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let deg = 0; deg < 360; deg += 10) {
      const a = (deg - hdg) * D2R, major = deg % 30 === 0, len = major ? 14 : 7;
      const sin = Math.sin(a), cos = Math.cos(a);
      ctx.strokeStyle = deg % 90 === 0 ? '#67e8f9' : '#38bdf8'; ctx.lineWidth = major ? 2 : 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + sin * (R - len), cy - cos * (R - len));
      ctx.lineTo(cx + sin * R, cy - cos * R);
      ctx.stroke();
      if (deg % 90 === 0) {
        ctx.fillStyle = deg === 0 ? '#67e8f9' : '#7dd3fc';
        ctx.fillText(deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : 'W',
          cx + sin * (R - 24), cy - cos * (R - 24));
      }
    }
    // Top lubber caret + center aircraft datum
    ctx.strokeStyle = '#fde68a'; ctx.fillStyle = '#fde68a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx - 7, cy - R - 12); ctx.lineTo(cx + 7, cy - R - 12); ctx.lineTo(cx, cy - R - 2); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#67e8f9'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(cx, cy - 16); ctx.lineTo(cx - 12, cy + 12); ctx.lineTo(cx, cy + 6); ctx.lineTo(cx + 12, cy + 12); ctx.closePath(); ctx.stroke();
    ctx.font = `bold 17px ${FONT}`; ctx.fillStyle = '#7dd3fc'; ctx.textBaseline = 'top';
    ctx.fillText(`HDG ${String(Math.round(hdg)).padStart(3, '0')}`, cx, 14);
    // AoA / IAS mini-dial, top-left
    const ax = 52, ay = 56, ar = 30;
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(ax, ay, ar, 0, Math.PI * 2); ctx.stroke();
    const aoa = (S.alpha || 0) / D2R;
    const aa = (-aoa - 10) / 30 * Math.PI * 1.5 - Math.PI * 0.75 - Math.PI / 2;
    ctx.strokeStyle = aoa > 18 ? '#fbbf24' : '#67e8f9'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + Math.cos(aa) * (ar - 6), ay + Math.sin(aa) * (ar - 6)); ctx.stroke();
    ctx.font = `bold 11px ${FONT}`; ctx.fillStyle = '#7dd3fc'; ctx.textAlign = 'center';
    ctx.fillText(`AOA ${aoa.toFixed(1)}`, ax, ay + ar + 5);
    ctx.fillStyle = '#94a3b8'; ctx.font = `11px ${FONT}`;
    ctx.fillText(`${Math.round(S.speed * 1.94384)} KT`, ax, ay + ar + 20);
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    paintScreenGlitch(ctx, W, H, C.mfdGlitch || 0, now);
    smfdL.tex.needsUpdate = true;
  }

  function paintRightDefense(now) {
    const ctx = smfdR.ctx, W = 384, H = 384, cx = W / 2, cy = H * 0.62;
    ctx.fillStyle = '#020810'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#1e3a8a'; ctx.lineWidth = 2; ctx.strokeRect(4, 4, W - 8, H - 8);
    for (let i = 0; i < _RADAR_RINGS_R.length; i++) {
      const r = _RADAR_RINGS_R[i];
      ctx.strokeStyle = r === 92 ? '#38bdf8' : '#1e3a8a';
      ctx.lineWidth = r === 92 ? 2 : 1.4;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(56,189,248,0.22)'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 134, cy); ctx.lineTo(cx + 134, cy);
    ctx.moveTo(cx, cy - 134); ctx.lineTo(cx, cy + 134);
    ctx.stroke();
    ctx.fillStyle = '#4ade80'; ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
    for (const r of (C.rwr || [])) {
      const dist = r.kind === 'msl' ? 42 : r.kind === 'lock' ? 78 : 112;
      const px = cx + Math.sin(r.b) * dist, py = cy - Math.cos(r.b) * dist;
      ctx.strokeStyle = r.kind === 'msl' ? '#ff4444' : r.kind === 'lock' ? '#fbbf24' : '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(px, py - 8); ctx.lineTo(px + 8, py); ctx.lineTo(px, py + 8); ctx.lineTo(px - 8, py); ctx.closePath(); ctx.stroke();
    }
    const chf = clamp((C.chaff || 0) / Math.max(1, C.chaffMax || 8), 0, 1);
    ctx.strokeStyle = '#38bdf8'; ctx.strokeRect(W - 34, 120, 14, 180);
    ctx.fillStyle = '#4ade80'; ctx.fillRect(W - 32, 122 + (1 - chf) * 176, 10, chf * 176);
    ctx.font = `bold 18px ${FONT}`; ctx.fillStyle = '#7dd3fc'; ctx.textBaseline = 'top';
    ctx.fillText('ALR-94 EW', 14, 14);
    ctx.fillStyle = C.ecmState === 'ACTIVE' ? '#4ade80' : '#94a3b8';
    ctx.fillText(`ECM: ${C.ecmState || 'RDY'}`, 14, 38);
    paintScreenGlitch(ctx, W, H, C.mfdGlitch || 0, now);
    smfdR.tex.needsUpdate = true;
  }

  function paintBottomStores(now) {
    const ctx = smfdC.ctx, W = 384, H = 384, cx = W / 2;
    ctx.fillStyle = '#020b07'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#14532d'; ctx.lineWidth = 2; ctx.strokeRect(4, 4, W - 8, H - 8);
    // Header & bay door status
    const bayOpen = (C.bayOpen || 0) > 0.1;
    const freeFlight = !!(C.mcfg && C.mcfg.freeFlight);
    ctx.font = `bold 16px ${FONT}`; ctx.textBaseline = 'top';
    ctx.fillStyle = '#4ade80'; ctx.textAlign = 'left';
    ctx.fillText('SMS // WEAPONS BAY', 16, 14);
    ctx.textAlign = 'right';
    ctx.fillStyle = bayOpen ? '#fbbf24' : '#22c55e';
    ctx.fillText(bayOpen ? 'DOORS OPEN' : 'DOORS CLSD', W - 16, 14);

    // Dark-green internal weapons-bay schematic
    // Outer stealth fuselage frame
    ctx.strokeStyle = 'rgba(34,197,94,0.45)'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, 54);
    ctx.lineTo(cx + 126, 146); ctx.lineTo(cx + 144, 248);
    ctx.lineTo(cx + 98, 294); ctx.lineTo(cx - 98, 294);
    ctx.lineTo(cx - 144, 248); ctx.lineTo(cx - 126, 146);
    ctx.closePath(); ctx.stroke();

    // Main center bay (split port/starboard doors)
    const mslCount = freeFlight ? 0 : (C.missiles || 0);
    const spwCount = freeFlight ? 0 : (C.weapon === 'AAM4' ? (C.aam4 || 0) : C.weapon === 'QAAM' ? (C.qaam || 0) : (C.bombs || 0));
    const gunCount = freeFlight ? 0 : (C.ammo || 0);

    const drawBay = (x, y, w, h, label, active) => {
      ctx.fillStyle = bayOpen ? 'rgba(20,83,45,0.42)' : 'rgba(6,28,18,0.85)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = active ? '#4ade80' : '#166534';
      ctx.lineWidth = active ? 1.8 : 1.2;
      ctx.strokeRect(x, y, w, h);
      ctx.font = `11px ${FONT}`; ctx.fillStyle = '#86efac'; ctx.textAlign = 'center';
      ctx.fillText(label, x + w / 2, y + h + 5);
    };

    // Side bays (AIM-9 / QAAM)
    drawBay(cx - 122, 134, 34, 110, 'L-SIDE', spwCount > 0 && C.weapon === 'QAAM');
    drawBay(cx + 88, 134, 34, 110, 'R-SIDE', spwCount > 1 && C.weapon === 'QAAM');
    // Main bays (6x AIM-120 / SPW)
    drawBay(cx - 72, 108, 66, 152, 'MAIN L', mslCount > 0);
    drawBay(cx + 6, 108, 66, 152, 'MAIN R', mslCount > 1 || spwCount > 0);

    // Individual missile rail bars inside Main L & Main R
    for (let i = 0; i < 6; i++) {
      const side = i < 3 ? -1 : 1;
      const idx = i % 3;
      const rx = side < 0 ? cx - 60 + idx * 18 : cx + 18 + idx * 18;
      const ry = 122;
      const loaded = i < Math.min(6, mslCount);
      ctx.fillStyle = loaded ? '#4ade80' : '#0b2919';
      ctx.strokeStyle = loaded ? '#86efac' : '#14532d';
      ctx.lineWidth = 1.2;
      ctx.fillRect(rx, ry, 10, 120);
      ctx.strokeRect(rx, ry, 10, 120);
    }
    // Side bay short-range rail bars
    for (let s = 0; s < 2; s++) {
      const sx = s === 0 ? cx - 110 : cx + 100;
      const loaded = spwCount > s;
      ctx.fillStyle = loaded ? '#22c55e' : '#0b2919';
      ctx.strokeStyle = loaded ? '#86efac' : '#14532d';
      ctx.lineWidth = 1.2;
      ctx.fillRect(sx, 146, 10, 84);
      ctx.strokeRect(sx, 146, 10, 84);
    }

    // M61A2 Vulcan ammo bar across top of fuselage schematic
    const gunK = clamp(gunCount / 480, 0, 1);
    ctx.strokeStyle = '#166534'; ctx.strokeRect(cx - 56, 74, 112, 12);
    ctx.fillStyle = gunK > 0.2 ? '#4ade80' : '#fbbf24';
    ctx.fillRect(cx - 54, 76, 108 * gunK, 8);
    ctx.font = `11px ${FONT}`; ctx.fillStyle = '#86efac'; ctx.textAlign = 'center';
    ctx.fillText('M61A2 20MM', cx, 90);

    // Subtle dark-green telemetry row (replaces solid orange/blue attitude block)
    ctx.font = `bold 13px ${FONT}`; ctx.fillStyle = '#22c55e';
    ctx.fillText(`BANK ${Math.round(S.bank / D2R)}  PITCH ${Math.round(S.pitch / D2R)}  SEL ${C.weapon || 'MSL'}`, cx, 298);

    // Bottom edge: compact stores readout.
    ctx.strokeStyle = 'rgba(74,222,128,0.40)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(14, H - 58); ctx.lineTo(W - 14, H - 58); ctx.stroke();
    ctx.font = `bold 19px ${FONT}`;
    if (freeFlight) {
      ctx.fillStyle = '#5eead4'; ctx.fillText('UNARMED', cx, H - 46);
    } else {
      ctx.fillStyle = '#4ade80';
      ctx.fillText(`GUN ${gunCount}  MSL ${mslCount}  SPW ${spwCount}`, cx, H - 46);
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    paintScreenGlitch(ctx, W, H, C.mfdGlitch || 0, now);
    smfdC.tex.needsUpdate = true;
  }

  /* =================================================================
     5. CAMERA RIG + HOTAS ANIMATION
     ================================================================= */
  const head = { yaw: 0, roll: 0, pitch: 0, look: 0, lookYaw: 0, off: new THREE.Vector3() };
  const MAX_ROLL_LAG = 11 * D2R, _LOOK_PITCH = 14 * D2R, _LOOK_YAW = 12 * D2R;
  const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _q = new THREE.Quaternion(), _offT = new THREE.Vector3(), _lean = new THREE.Vector3();
  const optics = createCockpitOptics();
  const _glassOut = { opacity: 0.15, emissiveIntensity: 0.05, envMapIntensity: 1.05, dayK: 1 };
  const _HUD_DAY_COL = new THREE.Color(0x1f6e47), _HUD_NIGHT_COL = new THREE.Color(0x4ec48e);
  const hotas = { pitch: 0, roll: 0, trig: 0, pickle: 0, thr: 0 };
  let active = false, frame = 0, freeLook = null, glareT = 0, glareK = 0, wasGlitching = false;

  function setFreeLook(v) { freeLook = v; }
  function setNVG(on) {
    nvgMode = !!on;
    for (let i = 0; i < emitMats.length; i++) emitMats[i].emissiveIntensity = nvgMode ? 1.15 : 0.35;
  }
  function missionClock() { return '00:00'; }
  function setActive(on) {
    active = on; rig.visible = on; sunLight.castShadow = false;
    if (!on) {
      optics.reset();
      glareT = 0; glareK = 0; matShroud.emissiveIntensity = 0;
      wasGlitching = false;
      for (const key in SCREENS) SCREENS[key].mat.color.setScalar(1.4 * power);
    }
  }

  function update(dt, now, eyeWorld, jetQuat) {
    if (!loadStarted) loadCockpit();           // safety net: index.html normally triggers it right after boot
    if (glareT > 0) {
      glareT = Math.max(0, glareT - dt);
      matShroud.emissiveIntensity = glareK * 1.4 * (glareT / 0.08);
      if (glareT <= 0) matShroud.emissiveIntensity = 0;
    }
    if (!active) return;
    frame++;
    optics.step(dt, active);
    if (Math.abs(camera.fov - optics.fov) > 0.02) { camera.fov = optics.fov; camera.updateProjectionMatrix(); }
    optics.computeGlass(sunLight ? sunLight.intensity : 1, nvgMode, _glassOut);
    matHudGlass.opacity = _glassOut.opacity;
    matHudGlass.emissiveIntensity = _glassOut.emissiveIntensity;
    matHudGlass.envMapIntensity = _glassOut.envMapIntensity;
    matHudGlass.color.copy(_HUD_NIGHT_COL).lerp(_HUD_DAY_COL, _glassOut.dayK);
    rig.position.copy(eyeWorld); rig.quaternion.copy(jetQuat); rig.updateMatrixWorld(true);
    const ex = k => Math.min(1, k * dt);

    const rollGain = S.barrelRoll ? 0.09 : 0.14;
    const tRoll = clamp(-S.rollRate * rollGain, -MAX_ROLL_LAG, MAX_ROLL_LAG);
    head.roll += (tRoll - head.roll) * ex(S.barrelRoll ? 5.5 : 8.5);

    _hlCtx.bank = S.bank; _hlCtx.rollRate = S.rollRate; _hlCtx.pitchRate = S.pitchRate;
    _hlCtx.gZ = S.gf ? S.gf.gZ : S.gLoad; _hlCtx.barrelRoll = !!S.barrelRoll;
    _hlCtx.suppress = !!(S.onGround || (S.gf && S.gf.phase === 'GLOC') || C.gunFiring ||
      (env.isAutoLook && !env.isAutoLook()) || (env.isFreeLookActive && env.isFreeLookActive()));
    _hlCtx.aimLockK = env.getAimLockK ? env.getAimLockK() : 0;
    headLook.update(dt, _hlCtx);
    head.look = headLook.state.pitch;
    head.lookYaw = headLook.state.yaw;
    head.pitch += (clamp(-S.pitchRate * 0.02, -0.05, 0.03) - head.pitch) * ex(9);
    head.yaw += (clamp(-S.yawRate * 0.05, -0.04, 0.04) - head.yaw) * ex(9);

    const airbrake = S.throttle < 0.12 && S.afterburner < 0.05 ? 1 : 0;
    const gh = S.gHead;
    _offT.set(
      clamp(S.rollRate * 0.026 + S.yawRate * 0.05, -0.09, 0.09) + gh.x + headLook.state.leanX,
      gh.y,
      0.05 * S.afterburner - 0.05 * airbrake + gh.z
    );
    head.off.lerp(_offT, ex(6));

    const fy = freeLook ? freeLook.yaw : 0, fpch = freeLook ? freeLook.pitch : 0, lean = freeLook ? freeLook.lean : 0;
    _lean.set(-0.12 * lean, 0.02 * Math.abs(lean), -0.08 * Math.abs(lean));
    const gf = S.gf, bx = gf ? gf.head.bx : 0, by = gf ? gf.head.by : 0;
    _e.set(PITCH_BASE + head.look + head.pitch + fpch + optics.pitchBias + (gf ? gf.head.pitch : 0) + by,
      head.lookYaw + head.yaw + fy + bx,
      head.roll);
    _q.setFromEuler(_e);
    camera.position.copy(head.off).add(_lean).applyQuaternion(jetQuat).add(eyeWorld);
    camera.quaternion.copy(jetQuat).multiply(_q);

    // Side-stick (x = pull aft, z = roll), throttles (forward = more thrust), gear lever
    const k = Math.min(1, 14 * dt);
    const tp = clamp((S.ctl && S.ctl.pitch) || 0, -1, 1) * 14 * D2R;
    const tr = clamp((S.ctl && S.ctl.roll) || 0, -1, 1) * 16 * D2R;
    hotas.pitch += (tp - hotas.pitch) * k; hotas.roll += (tr - hotas.roll) * k;
    const thrAng = THREE.MathUtils.lerp(18 * D2R, -26 * D2R, clamp(S.throttle + S.afterburner * 0.25, 0, 1.2) / 1.2);
    hotas.thr += (thrAng - hotas.thr) * k;
    if (ready) {
      if (gimbal) { gimbal.rotation.x = hotas.pitch; gimbal.rotation.z = -hotas.roll; }
      for (const t of throttles) if (t) { t.angle = hotas.thr; t.pivot.rotation.x = t.angle; }
      if (gearHandle) gearHandle.rotation.x += ((S.gearDown ? 0.55 : -0.45) - gearHandle.rotation.x) * 0.25;
      if (gearKnobMat) { const gp = S.gear || 0; gearKnobMat.emissiveIntensity = gp > 0.01 && gp < 0.99 ? 2.4 : 0; }
    }

    const g = C.mfdGlitch || 0;
    const glitching = g > 0.02;
    if (glitching) {
      const flk = 0.5 + 0.5 * Math.sin(now * 47.0);
      const scalar = 1.4 * power * (1 - g * 0.32 * flk);
      for (const key in SCREENS) SCREENS[key].mat.color.setScalar(scalar);
      mfdDirty = true;
    } else if (wasGlitching) {
      for (const key in SCREENS) SCREENS[key].mat.color.setScalar(1.4 * power);
      mfdDirty = true;
    }
    wasGlitching = glitching;
    if (frame % 3 === 1 || mfdDirty) {
      mfdDirty = false;
      paintUfdLeft(now); paintUfdRight(now); paintCenterTSD(now);
      paintLeftRadar(now); paintRightDefense(now); paintBottomStores(now);
      gaugeStats.dials += 6; gaugeStats.mfd.uploads += 4;
    }
  }

  let power = 1;
  function setPower(k) {
    power = Math.max(0, Math.min(1, Number.isFinite(k) ? k : 1));
    for (const key in SCREENS) SCREENS[key].mat.color.setScalar(1.4 * power);
  }

  return {
    rig, setActive, update, missionClock, setNVG, setFreeLook, setPower, loadCockpit,
    setOpticsZoom(on) { optics.setZoom(!!on); },
    toggleOpticsZoom() { return optics.toggle(); },
    get opticsZoom() { return optics.k; },
    // v1.2.67 hot-swap disposal: cancel any pending GLB mount, then free the
    // whole rig (geometries/materials/textures; canvas bitmaps zeroed).
    dispose() {
      disposed = true;
      if (rig.parent) rig.parent.remove(rig);
      disposeObject3D(rig);
      ready = false;
    },
    get power() { return power; },
    flash(kind) {
      matShroud.emissive.setHex(kind === 'GUN' ? 0xffd9a0 : 0xfff4e0);
      glareT = 0.08; glareK = kind === 'GUN' ? 0.55 : 0.85;
    },
    setMfdPage(p) { mfdPage = ((p % 3) + 3) % 3; mfdDirty = true; gaugeStats.mfd.page = mfdPage; },
    get active() { return active; },
    get ready() { return ready; },
    get glare() { return { k: glareK, t: glareT, intensity: matShroud.emissiveIntensity }; },
    get gaugeStats() { return gaugeStats; },
    get hotas() {
      return { pitch: +(hotas.pitch / D2R).toFixed(1), roll: +(hotas.roll / D2R).toFixed(1), trig: +hotas.trig.toFixed(2), pickle: +hotas.pickle.toFixed(2),
        thrL: +(hotas.thr / D2R).toFixed(1), thrR: +(hotas.thr / D2R).toFixed(1) };
    },
    glassOutlineWorld() { for (let i = 0; i < glassOutline.length; i++) glassOutlineW[i].copy(glassOutline[i]).applyMatrix4(rig.matrixWorld); return glassOutlineW; },
    get head() {
      return { roll: +(head.roll / D2R).toFixed(1), lookPitch: +(head.look / D2R).toFixed(1), lookYaw: +(head.lookYaw / D2R).toFixed(1),
        off: head.off.toArray().map(v => +v.toFixed(3)) };
    },
    get headLook() { return headLook.state; }
  };
}

// @ts-check
// ANGELS ZERO — adaptive graphics quality + hi-res texture sampling
// (extracted from index.html). Owns the AUTO/HIGH/LOW ladder, the 60-frame
// rolling frame-time ring, DPR/render-scale application, and the one-shot
// per-texture anisotropy/color-space tuning pass. Host injects renderer/nvg/
// ocean/vfx hooks through env at construction.

/**
 * @typedef {Object} GfxEnv
 * @property {any} THREE
 * @property {any} renderer
 * @property {any} nvg
 * @property {any} scene
 * @property {any} hwTier
 * @property {any} oceanSys
 * @property {any} vfx
 * @property {() => boolean} isPlay
 * @property {string} initialMode
 * @property {number} initialLevel
 * @property {boolean} isLowMem
 * @property {(v:boolean) => void} [onReflectionAllowed]
 * @property {(msg:string) => void} [log]
 */

/**
 * @param {GfxEnv} env
 * @returns {{ gfx: any, GFX_MODES: string[], GFX_SCALES: number[], applyGfx: () => void, setGfxMode: (m:string) => void, gfxTick: (realDtSec:number) => void, cockpitTick: (dt:number, now:any, eye:any, quat:any, update:(d:number, n:any, e:any, q:any) => void) => void, applyTextureQuality: () => void, tuneTexture: (t:any, isData:boolean) => void, MAX_ANISO: number, texStats: any, hasSavedGfx: boolean }}
 */
export function createGfxQuality(env) {
  const { THREE, renderer, nvg, scene, hwTier, oceanSys, vfx } = env;
  const GFX_KEY = 'angelsZero_gfx', GFX_MODES = ['AUTO', 'HIGH', 'LOW'];
  const GFX_DPR_CAP = hwTier.dprCap, GFX_SCALES = [1.0, 0.85, 0.72];
  const gfx = { mode: env.initialMode || 'AUTO', level: env.initialLevel || 0, ring: new Float32Array(60), idx: 0, n: 0, sum: 0, cool: 0, steps: 0, scale: 1, dpr: 1, cockpit10Hz: false };
  let hasSavedGfx = false;
  try {
    const sv = localStorage.getItem(GFX_KEY);
    if (GFX_MODES.includes(sv)) { gfx.mode = sv; hasSavedGfx = true; }
  } catch (_e) { /* ignore */ }
  let oceanReflAllowed = true;
  function applyGfx() {
    const low = gfx.mode === 'LOW', lv = gfx.mode === 'AUTO' ? gfx.level : 0;
    gfx.scale = low ? 1 : GFX_SCALES[Math.min(lv, 2)];
    gfx.dpr = (low ? 1 : Math.min(window.devicePixelRatio || 1, GFX_DPR_CAP)) * gfx.scale;
    if (Math.abs(renderer.getPixelRatio() - gfx.dpr) > 1e-3) { renderer.setPixelRatio(gfx.dpr); renderer.setSize(innerWidth, innerHeight, false); nvg.setSize(); }
    nvg.setRayQuality(low || lv >= 4 || !hwTier.postEnabled ? 0 : (lv >= 2 ? 18 : hwTier.skyRays));
    nvg.setDistortion(!low);
    nvg.setPostEnabled(!low && lv < 4 && hwTier.postEnabled);   // LOW / tier-0 / level 4: bypass the whole EffectComposer chain
    oceanReflAllowed = !low && lv < 3 && hwTier.reflectScale > 0;
    oceanSys.setReflection(oceanReflAllowed, Math.min(lv >= 1 ? 0.35 : 0.5, hwTier.reflectScale));
    oceanSys.setDisplacement(!low);
    vfx.setCloudQuality(!low);
    vfx.setCloudSteps(low ? 8 : lv >= 4 ? 8 : lv >= 3 ? 12 : lv >= 2 ? 18 : hwTier.cloudSteps);
    gfx.cockpit10Hz = gfx.mode === 'AUTO' && lv >= 4;           // level 4: 10 Hz cockpit canvas cadence (cockpitTick)
    const b = typeof document !== 'undefined' ? document.getElementById('gfxBtn') : null;
    if (b) b.textContent = `[ GRAPHICS: ${gfx.mode} ]`;
    if (env.onReflectionAllowed) env.onReflectionAllowed(oceanReflAllowed);
  }
  function resetGfxRing() { gfx.ring.fill(0); gfx.idx = 0; gfx.n = 0; gfx.sum = 0; }
  function setGfxMode(m) {
    gfx.mode = GFX_MODES.includes(m) ? m : 'AUTO'; gfx.level = 0; gfx.cool = 90; resetGfxRing();
    try { localStorage.setItem(GFX_KEY, gfx.mode); } catch (_e) { /* ignore */ }
    applyGfx();
  }
  function gfxTick(realDtSec) {
    if (gfx.mode !== 'AUTO' || !env.isPlay() || document.hidden) return;
    const ms = Math.min(100, realDtSec * 1000), r = gfx.ring;
    gfx.sum += ms - r[gfx.idx]; r[gfx.idx] = ms; gfx.idx = (gfx.idx + 1) % 60;
    if (gfx.n < 60) { gfx.n++; return; }
    if (gfx.cool > 0) { gfx.cool--; return; }
    const avg = gfx.sum / 60;
    if (avg > 26 && gfx.level < 4) { gfx.level++; gfx.cool = 120; gfx.steps++; applyGfx(); }
    else if (avg < 15 && gfx.level > 0) { gfx.level--; gfx.cool = 300; gfx.steps++; applyGfx(); }
  }
  // Level-4 cockpit cadence (v1.2.66): at AUTO level 4 the cockpit canvas
  // scheduler runs at 10 Hz instead of per frame (accumulator, zero alloc).
  let cockAcc = 0;
  /**
   * @param {number} dt @param {any} now @param {any} eye @param {any} quat @param {(d:number, n:any, e:any, q:any) => void} update
   */
  function cockpitTick(dt, now, eye, quat, update) {
    if (gfx.cockpit10Hz) {
      cockAcc += dt;
      if (cockAcc < 0.1) return;
      const d = cockAcc; cockAcc = 0;
      update(d, now, eye, quat);
      return;
    }
    update(dt, now, eye, quat);
  }
  // ---- v1.2.11 hi-res texture sampling (3d-high-resolution-textures) ----
  // Capped anisotropic filtering on every mipmapped scene texture (terrain detail atlas, runway
  // asphalt + markings, carrier deck, liveries, cockpit), data maps forced to NoColorSpace.
  // Runs once per texture (WeakSet), after boot and after each mission scene / carrier mount.
  const MAX_ANISO = Math.min(env.isLowMem ? (gfx.mode === 'LOW' ? 1 : 2) : 8, hwTier.maxAniso, renderer.capabilities.getMaxAnisotropy());
  const _texSeen = new WeakSet(), TEX_DATA_SLOTS = ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'bumpMap', 'displacementMap'];
  const TEX_SLOTS = ['map', 'emissiveMap', ...TEX_DATA_SLOTS];
  const texStats = { textures: 0, aniso: 0, colorFix: 0, estMiB: 0 };
  /** @param {any} t @param {boolean} isData */
  function tuneTexture(t, isData) {
    if (!t || !t.isTexture || t.isRenderTargetTexture || _texSeen.has(t)) return;
    _texSeen.add(t);
    const img = t.image, w = img && (img.width || img.videoWidth), h = img && (img.height || img.videoHeight);
    if (!w || !h) return;
    texStats.textures++; texStats.estMiB += w * h * 4 * (t.generateMipmaps !== false ? 1.333 : 1) / 1048576;
    let dirty = false;
    if (isData && t.colorSpace !== THREE.NoColorSpace) { t.colorSpace = THREE.NoColorSpace; dirty = true; texStats.colorFix++; }
    const mip = t.minFilter === THREE.LinearMipmapLinearFilter || t.minFilter === THREE.LinearMipmapNearestFilter;
    if (mip && t.magFilter !== THREE.NearestFilter && t.anisotropy !== MAX_ANISO) { t.anisotropy = MAX_ANISO; dirty = true; texStats.aniso++; }
    if (dirty) t.needsUpdate = true;
  }
  function applyTextureQuality() {
    scene.traverse(o => {
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : null;
      if (!ms) return;
      for (const m of ms) {
        for (const k of TEX_SLOTS) tuneTexture(m[k], TEX_DATA_SLOTS.includes(k));
        if (m.uniforms) for (const k in m.uniforms) { const v = m.uniforms[k] && m.uniforms[k].value; if (v && v.isTexture) tuneTexture(v, false); }
      }
    });
    if (env.log) env.log('[ANGELS_ZERO] textures ' + texStats.textures + ' aniso x' + MAX_ANISO + '=' + texStats.aniso + ' colorFix=' + texStats.colorFix + ' estVRAM=' + texStats.estMiB.toFixed(1) + ' MiB gpuTex=' + renderer.info.memory.textures);
  }
  return { gfx, GFX_MODES, GFX_SCALES, applyGfx, setGfxMode, gfxTick, cockpitTick, applyTextureQuality, tuneTexture, MAX_ANISO, texStats, hasSavedGfx };
}

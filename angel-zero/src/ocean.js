// ANGELS ZERO — ultra-realistic open ocean (v1.2.9, after the Pirate Ship Sunset water).
//
// A flat 116 km camera-following plane (ships, carrier and decks stay at y = 0) shaded
// entirely per pixel:
//   * 3-cascade spectrum (ocean_spectrum.js): 320/165/92 m macro swells + 8 Gerstner
//     components (L 68 -> 2.8 m capillary, sum Q <= 0.85) with analytic dP/dx,
//     dP/dz normals and a per-wave pixel-footprint fade
//     (fade = 1 - smoothstep(0.18 L, 0.5 L, 2 (fwidth(x) + fwidth(z)))) so the far sea never
//     boils. Phases are wrapped to [0, 2pi) on the CPU in float64, relative to the 1 km
//     snap origin, so the float32 sin() argument stays small for hours.
//   * Baked 512^2 detail tile (RG micro-normal 19 m + 7.3 m rotated, B Worley foam lattice,
//     A fbm); far field keeps the broad swells + mid normal octaves.
//   * Clamped reflection vector (R.y = |R.y| + 0.002), half-res planar reflection of the
//     coast, islands, ships and carrier (layer REFLECT_LAYER, clipped at y > -0.05, reusing
//     the frame's shadow map), Fresnel over the existing sky gradient.
//   * Sunlit subsurface crest glow, multi-lobe HDR sun glitter for the bloom pass,
//     Jacobian crest foam + wind-aligned Langmuir streaks out to 5.5 km, analytic 19.3 deg Kelvin wakes
//     behind the carrier and escorts (diverging arms, stern wash, calm slick, wave height).
//   * Kept contracts: Beer-Lambert coastal depth tint + surf from uDepth, uCloudOff cloud
//     shadows, directional Mie aerial perspective, time-of-day uLevel / uGlitter, weather
//     uChop / ambient uSwell + uScroll.
// Zero per-frame allocations: every scratch object and uniform lives in this closure.

export const REFLECT_LAYER = 3;

import { buildWaveSpectrum, MACRO_SWELLS, getOceanPreset, dispersionOmega } from './ocean_spectrum.js';

const TAU = Math.PI * 2;
// 3-cascade spectrum (ocean_spectrum.js): 320/165/92 m macro swells + 8
// Gerstner components 68 m -> 2.8 m capillary, gravity+capillary dispersion.
const MAX_SHIPS = 8;

export function createOcean(THREE, env) {
  const { scene, camera, renderer, createNoise2D, fbm, buildDepthTexture,
    terrainCenter, terrainSize, sunDir, fogColor, fogDensity } = env;
  function makeNormalMap(size, seed, scale) {
    const noise = createNoise2D(seed);
    const h = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = fbm(noise, (x / size) * scale, (y / size) * scale, 4);
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const ctx = cv.getContext('2d', { willReadFrequently: true }); const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x - 1 + size) % size)], r = h[y * size + ((x + 1) % size)];
      const d = h[((y - 1 + size) % size) * size + x], u = h[((y + 1) % size) * size + x];
      const nx = (l - r) * 2.2, ny = (d - u) * 2.2, inv = 1 / Math.hypot(nx, ny, 1);
      const k = (y * size + x) * 4;
      img.data[k] = (nx * inv * 0.5 + 0.5) * 255; img.data[k + 1] = (ny * inv * 0.5 + 0.5) * 255;
      img.data[k + 2] = (inv * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.NoColorSpace;                    // data (normals), not colour
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
    return tex;
  }

  // ---- baked detail tile & 80-component JONSWAP spectral cascade tile (single ShaderMaterial for hygiene) ----
  function bakeDetail(size) {
    const target = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: THREE.NoColorSpace
    });
    target.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const specTarget = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: THREE.NoColorSpace
    });
    specTarget.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMode: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        varying vec2 vUv;
        uniform float uMode;
        float hash11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
        float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
        float vnoiseP(vec2 p, vec2 per){
          vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          vec2 i0 = mod(i, per), i1 = mod(i + 1.0, per);
          return mix(mix(hash21(i0), hash21(vec2(i1.x, i0.y)), u.x), mix(hash21(vec2(i0.x, i1.y)), hash21(i1), u.x), u.y);
        }
        float fbmP(vec2 p, vec2 per){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * vnoiseP(p, per); p *= 2.0; per *= 2.0; a *= 0.5; } return s / 0.97; }
        float worley(vec2 p, float per){
          vec2 i = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
            vec2 g = vec2(x, y); vec2 o = hash22(mod(i + g, per)); vec2 r = g + o - f; float d = dot(r, r);
            if (d < d1){ d2 = d1; d1 = d; } else if (d < d2) d2 = d;
          }
          return sqrt(d2) - sqrt(d1);
        }
        void main(){
          vec2 uv = vUv;
          if (uMode > 0.5) {
            float hSum = 0.0, comp = 0.0;
            vec2 grad = vec2(0.0);
            vec2 windU = normalize(vec2(0.83, 0.56));
            for (int i = 0; i < 80; i++) {
              float fi = float(i);
              vec2 h = hash22(vec2(fi * 2.13, 13.7));
              float ang = h.x * 6.2831853;
              float kmag = floor(2.0 + pow(h.y, 1.55) * 46.0);
              vec2 k = floor(vec2(cos(ang), sin(ang)) * kmag + 0.5);
              float kLen = length(k);
              if (kLen < 1.0) { k = vec2(2.0, 1.0); kLen = length(k); }
              float align = abs(dot(k / kLen, windU));
              float spread = 0.42 + 0.58 * pow(align, 1.35);
              float amp = (1.15 / pow(kLen, 1.28)) * spread;
              float ph = dot(k, uv) * 6.2831853 + hash11(fi * 7.9 + 1.3) * 6.2831853;
              float s = sin(ph), c = cos(ph);
              hSum += amp * s;
              grad += k * amp * c;
              comp += kLen * amp * (-s);
            }
            gl_FragColor = vec4(
              clamp(hSum * 0.22 + 0.5, 0.0, 1.0),
              clamp(grad.x * 0.045 + 0.5, 0.0, 1.0),
              clamp(grad.y * 0.045 + 0.5, 0.0, 1.0),
              clamp(comp * 0.11 + 0.35, 0.0, 1.0)
            );
            return;
          }
          vec2 g = vec2(0.0);
          for (int i = 0; i < 48; i++){
            float fi = float(i); vec2 h = hash22(vec2(fi * 1.37, 7.1));
            float ang = h.x * 6.2831; float kmag = floor(3.0 + pow(h.y, 1.6) * 44.0);
            vec2 k = floor(vec2(cos(ang), sin(ang)) * kmag + 0.5);
            if (dot(k, k) < 1.0) k = vec2(3.0, 1.0);
            float amp = 1.0 / pow(length(k), 1.35); float ph = hash11(fi * 9.7) * 6.2831;
            g += k * amp * cos(dot(k, uv) * 6.2831 + ph);
          }
          g *= 0.9; vec3 n = normalize(vec3(-g * 0.22, 1.0));
          vec2 warp = vec2(fbmP(uv * 4.0, vec2(4.0)), fbmP(uv * 4.0 + 0.37, vec2(4.0))) - 0.5;
          vec2 wu = uv + warp * 0.09;
          float w1 = worley(wu * 9.0, 9.0), w2 = worley(wu * 21.0 + 3.0, 21.0), w3 = worley(uv * 47.0 + 7.0, 47.0);
          float lace = (1.0 - smoothstep(0.0, 0.2, w1)) * (0.6 + 0.4 * vnoiseP(uv * 36.0, vec2(36.0)));
          lace = max(lace, (1.0 - smoothstep(0.0, 0.24, w2)) * 0.7);
          float bubbles = smoothstep(0.35, 0.5, w3) * 0.35;
          float body = fbmP(wu * 7.0, vec2(7.0));
          float foam = clamp(lace * 0.75 + body * 0.75 - 0.12 + bubbles * (1.0 - lace), 0.0, 1.0);
          gl_FragColor = vec4(n.xy * 0.5 + 0.5, foam, fbmP(uv * 5.0 + 11.0, vec2(5.0)));
        }`,
      depthTest: false, depthWrite: false
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false;
    const sc = new THREE.Scene(); sc.add(quad);
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const prev = renderer.getRenderTarget();
    mat.uniforms.uMode.value = 0;
    renderer.setRenderTarget(target);
    renderer.render(sc, ortho);
    mat.uniforms.uMode.value = 1;
    renderer.setRenderTarget(specTarget);
    renderer.render(sc, ortho);
    renderer.setRenderTarget(prev);
    mat.dispose(); quad.geometry.dispose();
    return { detailTex: target.texture, spectralTex: specTarget.texture };
  }

  // ---- wave spectrum (CPU side: float64 wrapped phases) ----
  let windAngle = 1.05, targetWindAngle = 1.05;            // live wind heading (rad)
  const waves = buildWaveSpectrum(windAngle);
  const SUM_Q = waves.reduce((s, w) => s + w.Q, 0);
  // Theatre water presets (targets lerped in followOcean; zero allocations).
  const _presetDeep = new THREE.Color(), _presetShallow = new THREE.Color();
  let _presetKey = null, _presetSwellT = 1;
  function applyMapPreset(mapKey) {
    const p = getOceanPreset(mapKey);
    _presetDeep.set(p.deep); _presetShallow.set(p.shallow);
    _presetSwellT = p.swell; _presetKey = mapKey || null;
  }
  const waveDir = waves.map(w => new THREE.Vector4(w.dx, w.dz, w.k, w.A));
  const waveQ = waves.map(w => new THREE.Vector4(w.QA, w.L, 0, 0));
  const wavePhase = new Float32Array(waves.length);
  const shipA = [], shipB = [], ripples = [];
  for (let i = 0; i < MAX_SHIPS; i++) { shipA.push(new THREE.Vector4()); shipB.push(new THREE.Vector4()); }
  for (let i = 0; i < 4; i++) ripples.push(new THREE.Vector4(0, 0, 99, 0));
  let rippleIdx = 0;

  // Camera-following radial 3D ocean: 64x80 concentric rings (10k tris, 1 draw call)
  // re-centred on a 64 m grid around the camera so inner rings (~1.5-3 m) keep crisp
  // 3D wave silhouettes while float64 wrapped phases prevent vertex swimming.
  const OCEAN_SPAN = 116000, OCEAN_SNAP = 64;
  function buildRadialOceanGeo(RINGS = 96, SEGS = 128) {
    const vertCount = 1 + RINGS * SEGS;
    const pos = new Float32Array(vertCount * 3);
    const foot = new Float32Array(vertCount);
    const maxR = OCEAN_SPAN * 0.5;
    let prevRad = 0;
    for (let r = 1; r <= RINGS; r++) {
      const rad = r === RINGS ? maxR : Math.min(maxR, 1.4 * (Math.pow(1.116, r) - 1));
      const f = 1.2 * Math.max(0.5, rad - prevRad);
      prevRad = rad;
      for (let s = 0; s < SEGS; s++) {
        const a = (s / SEGS) * TAU;
        const vIdx = 1 + (r - 1) * SEGS + s;
        const idx = vIdx * 3;
        pos[idx] = Math.cos(a) * rad; pos[idx + 1] = 0; pos[idx + 2] = Math.sin(a) * rad;
        foot[vIdx] = f;
      }
    }
    const indices = [];
    for (let s = 0; s < SEGS; s++) {
      const s1 = (s + 1) % SEGS;
      indices.push(0, 1 + s1, 1 + s);                    // +Y upward winding
    }
    for (let r = 1; r < RINGS; r++) {
      const base0 = 1 + (r - 1) * SEGS, base1 = 1 + r * SEGS;
      for (let s = 0; s < SEGS; s++) {
        const s1 = (s + 1) % SEGS;
        const a = base0 + s, b = base0 + s1, c = base1 + s, d = base1 + s1;
        indices.push(a, b, c, b, d, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aFoot', new THREE.BufferAttribute(foot, 1));
    g.setIndex(indices);
    return g;
  }
  const aniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  const baked = renderer ? bakeDetail(512) : null;
  const oceanUniforms = {
    uTime: { value: 0 },
    uN1: { value: makeNormalMap(256, 1337, 6.0) },
    uN2: { value: makeNormalMap(256, 90210, 13.0) },
    uDetail: { value: baked ? baked.detailTex : null },
    uSpectral: { value: baked ? baked.spectralTex : null },
    uDepth: { value: buildDepthTexture() },          // size owned by index.html (DEPTH_N over the 40 km core)
    uDeep: { value: new THREE.Color(0x0d2133) },       // abyssal sapphire-navy
    uShallow: { value: new THREE.Color(0x168a84) },    // luminous turquoise-emerald over coastal shelves
    uTerr: { value: new THREE.Vector3(terrainCenter.x, terrainCenter.y, terrainSize) },
    uSun: { value: sunDir },
    uSunColor: { value: new THREE.Vector3(1.0, 0.88, 0.70) },
    uSky: { value: new THREE.Vector3(0.30, 0.44, 0.62) },
    uFog: { value: fogColor },                 // same Color object as the fog and sky horizon
    uFogD: { value: fogDensity },
    uFade: { value: new THREE.Vector2(30000, 52000) },  // radial dissolve into the horizon colour
    uCam: { value: new THREE.Vector3() },
    uLevel: { value: 1 },                              // time-of-day water / foam brightness
    uGlitter: { value: 1 },                            // sun / moon glitter-path width & strength
    uChop: { value: 0 },                               // weather: wind-chopped sea + whitecaps 0..1
    uSwell: { value: 1 },                              // ambient: calm -> storm swell amplitude
    uScroll: { value: new THREE.Vector2() },           // ambient: wind-driven normal-octave scroll
    uWindDir: { value: new THREE.Vector2(0.87, 0.5) }, uPresetSwell: { value: 1 },
    uMieCol: { value: new THREE.Vector3(1.0, 0.84, 0.62) },
    uMieK: { value: 0.95 },
    uCloudOff: { value: new THREE.Vector2() },
    uCloudShadowK: { value: 1.0 },
    // v1.2.9 ultra water
    uWaveDir: { value: waveDir }, uWaveQ: { value: waveQ }, uWavePhase: { value: wavePhase },
    uAmp: { value: 1 }, uSteep: { value: 1 }, uDispK: { value: 1 },
    uOrigin: { value: new THREE.Vector2() },
    uDetOffA: { value: new THREE.Vector2() }, uDetOffB: { value: new THREE.Vector2() },
    uFoamOff: { value: new THREE.Vector2() }, uFoamOff2: { value: new THREE.Vector2() },
    uRefl: { value: null }, uReflMat: { value: new THREE.Matrix4() }, uReflOn: { value: 0 },
    uShipA: { value: shipA }, uShipB: { value: shipB }, uShipN: { value: 0 },
    uRipple: { value: ripples },
    uJetPos: { value: new THREE.Vector4(0, 0, 0, 0) },
    uJetDir: { value: new THREE.Vector4(0, -1, 0, 0) }
  };
  void aniso;
  const NW = waves.length;
  const macroVert = MACRO_SWELLS.map(s => `off.y += ${(s.A * 0.95).toFixed(3)} * sw * (1.0 - smoothstep(${(s.L * 0.18).toFixed(1)}, ${(s.L * 0.5).toFixed(1)}, aFoot)) * sin(${(TAU / s.L).toFixed(7)} * dot(vec2(${s.dx.toFixed(5)}, ${s.dz.toFixed(5)}), wp.xz) - ${dispersionOmega(TAU / s.L).toFixed(6)} * tw);`).join('\n            ');
  const macroFrag = MACRO_SWELLS.map(s => `swell(p, vec2(${s.dx.toFixed(5)}, ${s.dz.toFixed(5)}), ${s.L.toFixed(1)}, ${(s.A * 0.95).toFixed(3)} * sw * specEnv * (1.0 - smoothstep(${(s.fadeFar * 0.35).toFixed(0)}.0, ${s.fadeFar.toFixed(0)}.0, dist)), tw, foot, dPdx, dPdz, hgt);`).join('\n        ');
  const ocean = new THREE.Mesh(buildRadialOceanGeo(96, 128), new THREE.ShaderMaterial({
    uniforms: oceanUniforms,
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      #define NW ${NW}
      #define MAXS ${MAX_SHIPS}
      attribute float aFoot;
      uniform vec4 uWaveDir[NW]; uniform vec4 uWaveQ[NW]; uniform float uWavePhase[NW];
      uniform float uAmp, uSteep, uDispK, uTime, uChop, uSwell, uPresetSwell;
      uniform vec2 uOrigin, uWindDir; uniform vec3 uCam, uTerr; uniform sampler2D uDepth; uniform sampler2D uSpectral;
      uniform vec4 uRipple[4];
      uniform vec4 uShipA[MAXS]; uniform vec4 uShipB[MAXS]; uniform int uShipN;
      uniform vec4 uJetPos; uniform vec4 uJetDir;
      varying vec3 vWorldPos; varying float vWaveH;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float dispY = 0.0;
        if (uDispK > 0.001) {
          float dist = length(uCam.xz - wp.xz);
          float distDamp = 1.0 - smoothstep(2800.0, 7200.0, dist);
          if (distDamp > 0.001) {
            vec2 tuv = (wp.xz - uTerr.xy) / uTerr.z + 0.5;
            float dm = 200.0;
            if (tuv.x > 0.0 && tuv.x < 1.0 && tuv.y > 0.0 && tuv.y < 1.0) {
              dm = texture2D(uDepth, tuv).r * 60.0;
            }
            float dk = uDispK * smoothstep(1.2, 14.0, dm) * distDamp;
            vec2 q = wp.xz - uOrigin;
            vec3 off = vec3(0.0);
            for (int i = 0; i < 4; i++) {
              vec4 w = uWaveDir[i]; float L = uWaveQ[i].y;
              float vFade = 1.0 - smoothstep(L * 0.18, L * 0.5, aFoot);
              if (vFade <= 0.0) continue;
              float A = w.w * vFade * uAmp * 1.45, QA = min(uWaveQ[i].x * vFade * uSteep * 1.10, 0.18 / w.z);
              float th = w.z * dot(w.xy, q) + uWavePhase[i];
              float s = sin(th), c = cos(th);
              off.x += QA * w.x * c; off.y += A * s; off.z += QA * w.y * c;
            }
            float tw = uTime * (1.0 + 0.9 * uChop);
            float sw = (0.55 + 3.80 * uChop * uChop) * uSwell * uPresetSwell;
            vec2 sDrift = uWindDir * tw * 3.8;
            float spV0 = texture2D(uSpectral, (wp.xz - sDrift * 1.1) / 340.0).r - 0.5;
            float spV1 = texture2D(uSpectral, vec2(wp.x * 0.86 - wp.z * 0.51, wp.x * 0.51 + wp.z * 0.86 - dot(sDrift, vec2(0.51, 0.86))) / 115.0).r - 0.5;
            off.y += (spV0 * 1.60 * (1.0 - smoothstep(80.0, 260.0, aFoot)) + spV1 * 1.10 * (1.0 - smoothstep(24.0, 90.0, aFoot))) * sw;
            float stormPeak = smoothstep(0.25, 1.0, uChop);
            if (stormPeak > 0.001) {
              float w1 = sin(0.024 * (wp.x * 0.82 + wp.z * 0.57) - tw * 0.45);
              float w2 = sin(0.017 * (wp.x * 0.55 - wp.z * 0.83) - tw * 0.36 + 1.1);
              float ridge = w1 * 5.8 + w2 * 3.2;
              off.y += ridge * stormPeak * (1.0 - smoothstep(180.0, 620.0, aFoot));
            }
            ${macroVert}
            for (int i = 0; i < 4; i++) {
              float age = uRipple[i].z, str = uRipple[i].w;
              if (str <= 0.001 || age > 10.0) continue;
              float r = length(wp.xz - uRipple[i].xy);
              float ring = sin(r * 0.35 - age * 14.0) * exp(-r * 0.018) * exp(-age * 0.65) * smoothstep(0.0, 3.0, r);
              off.y += ring * str * 1.1;
            }
            // Low-altitude jet-wash 3D V-trough and sleek shock crests.
            if (uJetPos.z > 0.01 && dist < 1400.0) {
              vec2 jr = wp.xz - uJetPos.xy;
              float ja = -dot(jr, uJetDir.xy);
              float jd = abs(jr.x * uJetDir.y - jr.y * uJetDir.x);
              if (ja > -6.0 && ja < 340.0 && jd < 28.0 + max(0.0, ja) * 0.30) {
                float jk = uJetPos.z * (1.0 + 0.40 * uJetPos.w) * exp(-max(0.0, ja) / 145.0) * smoothstep(-4.0, 12.0, ja);
                float armX = 2.5 + max(0.0, ja) * 0.19;
                float armW = 2.0 + max(0.0, ja) * 0.036;
                float jaN = (jd - armX) / armW;
                float jwN = jd / (3.4 + max(0.0, ja) * 0.045);
                off.y += (-2.20 * exp(-jwN * jwN) + 1.75 * exp(-jaN * jaN)) * jk;
              }
            }
            // Carrier & escort 3D Kelvin bow wave and V-arms.
            if (dist < 2600.0) {
              for (int i = 0; i < MAXS; i++) {
                if (i >= uShipN) break;
                vec2 rel = wp.xz - uShipA[i].xy;
                float sc = max(1.0, uShipB[i].x / 34.0);
                float a = (uShipB[i].x * 0.5 - dot(rel, uShipA[i].zw)) / sc;
                float d = abs(rel.x * uShipA[i].w - rel.y * uShipA[i].z) / sc;
                if (a > -6.0 && a < 220.0 && d < a * 0.42 + 12.0) {
                  float armX = 1.2 + max(0.0, a) * 0.35;
                  float w = 1.3 + max(0.0, a) * 0.035;
                  float q1 = (d - armX) / w;
                  float bow = exp(-((a + 0.6) * (a + 0.6)) / 9.0) * exp(-(d * d) / 14.0) * (1.5 + 4.8 * uChop * uChop);
                  float arm = exp(-q1 * q1) * exp(-max(0.0, a) / 90.0) * smoothstep(-2.0, 5.0, a) * 0.72;
                  off.y += (bow + arm) * smoothstep(0.8, 6.0, uShipB[i].y) * (0.4 + 0.12 * sc) * (1.0 + 0.85 * uChop * uChop);
                }
              }
            }
            wp.xyz += off * dk;
            dispY = off.y * dk;
          }
        }
        vWorldPos = wp.xyz;
        vWaveH = dispY;
        gl_Position = projectionMatrix * viewMatrix * wp;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <logdepthbuf_pars_fragment>
      #define NW ${NW}
      #define MAXS ${MAX_SHIPS}
      varying vec3 vWorldPos; varying float vWaveH;
      uniform float uTime; uniform sampler2D uN1; uniform sampler2D uN2; uniform sampler2D uDepth; uniform sampler2D uDetail; uniform sampler2D uSpectral;
      uniform vec3 uTerr; uniform vec3 uSun; uniform vec3 uSunColor; uniform vec3 uSky;
      uniform vec3 uFog; uniform float uFogD; uniform vec2 uFade; uniform vec3 uCam;
      uniform float uLevel; uniform float uGlitter; uniform float uChop;
      uniform float uSwell; uniform vec2 uScroll; uniform float uPresetSwell; uniform vec2 uWindDir;
      uniform vec3 uDeep; uniform vec3 uShallow;
      uniform vec3 uMieCol; uniform float uMieK; uniform vec2 uCloudOff; uniform float uCloudShadowK;
      uniform vec4 uWaveDir[NW]; uniform vec4 uWaveQ[NW]; uniform float uWavePhase[NW];
      uniform float uAmp, uSteep; uniform vec2 uOrigin;
      uniform vec2 uDetOffA, uDetOffB, uFoamOff, uFoamOff2;
      uniform sampler2D uRefl; uniform mat4 uReflMat; uniform float uReflOn;
      uniform vec4 uShipA[MAXS]; uniform vec4 uShipB[MAXS]; uniform int uShipN;
      uniform vec4 uRipple[4];
      uniform vec4 uJetPos; uniform vec4 uJetDir;

      // Gerstner sum with analytic partial derivatives; each wave fades at its own footprint.
      void gerstner(vec2 q, float foot, out vec3 dPdx, out vec3 dPdz, out float hgt) {
        dPdx = vec3(1.0, 0.0, 0.0); dPdz = vec3(0.0, 0.0, 1.0); hgt = 0.0;
        for (int i = 0; i < NW; i++) {
          vec4 w = uWaveDir[i]; float L = uWaveQ[i].y;
          float fade = 1.0 - smoothstep(L * 0.18, L * 0.5, foot);
          if (fade <= 0.0) continue;
          float A = w.w * fade * uAmp, QA = uWaveQ[i].x * fade * uSteep;
          float th = w.z * dot(w.xy, q) + uWavePhase[i];
          float s = sin(th), c = cos(th);
          hgt += A * s;
          float kA = w.z * A, kQA = w.z * QA;
          dPdx.x -= kQA * w.x * w.x * s; dPdx.y += kA * 1.35 * w.x * c; dPdx.z -= kQA * w.x * w.y * s;
          dPdz.x -= kQA * w.x * w.y * s; dPdz.y += kA * 1.35 * w.y * c; dPdz.z -= kQA * w.y * w.y * s;
        }
      }
      // Long swell (height-only, absolute world coords: continuous across snaps) folded into the derivatives.
      void swell(vec2 q, vec2 d, float lambda, float amp, float t, float foot, inout vec3 dPdx, inout vec3 dPdz, inout float hgt) {
        float k = 6.2831853 / lambda;
        float a = amp * (1.0 - smoothstep(lambda * 0.18, lambda * 0.5, foot));
        float th = k * dot(d, q) - sqrt(9.81 * k) * t;
        hgt += a * sin(th);
        float kc = k * a * cos(th);
        dPdx.y += kc * d.x; dPdz.y += kc * d.y;
      }
      // Analytic Kelvin wake (ship-length-normalised units; 34 m reference hull):
      // R diverging arms (19.3 deg), G stern wash, B calm slick, A Kelvin wave height.
      vec4 kelvin(vec2 p, vec4 A, vec4 B) {
        vec2 rel = p - A.xy;
        float sc = max(1.0, B.x / 34.0);
        float a = (B.x * 0.5 - dot(rel, A.zw)) / sc;
        float d = abs(rel.x * A.w - rel.y * A.z) / sc;
        if (a < -8.0 || a > 380.0 || d > a * 0.42 + 14.0) return vec4(0.0);
        float as_ = a - 34.0;
        float armX = 1.2 + a * 0.35, w = 1.1 + a * 0.03;
        float q1 = (d - armX) / w;
        float arm = exp(-q1 * q1) * exp(-a / 115.0) * smoothstep(0.0, 5.0, a);
        float q2 = (d - (3.0 + max(as_, 0.0) * 0.3)) / (1.0 + max(as_, 0.0) * 0.03);
        float armS = exp(-q2 * q2) * exp(-max(as_, 0.0) / 80.0) * smoothstep(-2.0, 6.0, as_) * 0.6;
        float ww = 2.6 + max(as_, 0.0) * 0.055;
        float wash = exp(-(d / ww) * (d / ww)) * exp(-max(as_, 0.0) / 170.0) * smoothstep(-7.0, -1.0, as_);
        float q3 = d / (ww * 1.6 + 2.0);
        float slick = exp(-q3 * q3) * exp(-max(as_, 0.0) / 260.0) * smoothstep(-6.0, 1.0, as_);
        float inWedge = smoothstep(armX + w * 2.0, armX - w, d) * smoothstep(0.0, 10.0, a);
        float bowSpray = exp(-((a + 0.6) * (a + 0.6)) / 12.0) * exp(-(d * d) / 18.0) * 1.65;
        float kh = inWedge * exp(-a / 90.0) * 0.12;
        return vec4(max(max(arm, armS), bowSpray), wash, slick, kh) * smoothstep(0.8, 6.0, B.y);
      }
      void main() {
        #include <logdepthbuf_fragment>
        vec2 p = vWorldPos.xz;
        vec2 q = p - uOrigin;                                          // small coordinates for sin()
        float dist = length(uCam - vWorldPos);
        float tw = uTime * (1.0 + 0.9 * uChop);
        vec2 fw2 = fwidth(p);
        float foot = 2.0 * max(fw2.x + fw2.y, 1e-3);                   // pixel footprint (m)
        vec3 dPdx, dPdz; float hgt;
        gerstner(q, foot, dPdx, dPdz, hgt);
        float sw = (0.55 + 3.80 * uChop * uChop) * uSwell * uPresetSwell;
        float stormK = smoothstep(0.16, 0.92, uChop);
        // 3-cascade 80-component spectral wave field (340 m, 115 m, 38 m) breaking up pure sine stripes.
        vec2 sDrift = uWindDir * tw * 3.8;
        vec2 sUv0 = (p - sDrift * 1.1) / 340.0;
        vec2 sUv1 = vec2(p.x * 0.86 - p.y * 0.51, p.x * 0.51 + p.y * 0.86 - dot(sDrift, vec2(0.51, 0.86))) / 115.0;
        vec2 sUv2 = vec2(p.x * 0.64 + p.y * 0.77, -p.x * 0.77 + p.y * 0.64 + dot(sDrift, vec2(0.77, -0.64))) / 38.0;
        vec4 sp0 = texture2D(uSpectral, sUv0);
        vec4 sp1 = texture2D(uSpectral, sUv1);
        vec4 sp2 = texture2D(uSpectral, sUv2);
        float sf0 = 1.0 - smoothstep(48.0, 170.0, foot);
        float sf1 = 1.0 - smoothstep(16.0, 60.0, foot);
        float sf2 = 1.0 - smoothstep(5.0, 20.0, foot);
        float specEnv = 0.42 + 0.88 * sp0.r;
        ${macroFrag}
        float stormPeak = smoothstep(0.25, 1.0, uChop);
        if (stormPeak > 0.001) {
          float fPeak = 1.0 - smoothstep(180.0, 620.0, foot);
          float ph1 = 0.024 * (p.x * 0.82 + p.y * 0.57) - tw * 0.45;
          float ph2 = 0.017 * (p.x * 0.55 - p.y * 0.83) - tw * 0.36 + 1.1;
          float dh1 = 5.8 * cos(ph1) * 0.024 * stormPeak * fPeak;
          float dh2 = 3.2 * cos(ph2) * 0.017 * stormPeak * fPeak;
          hgt += (sin(ph1) * 5.8 + sin(ph2) * 3.2) * stormPeak * fPeak * 0.55;
          dPdx.y += dh1 * 0.82 + dh2 * 0.55;
          dPdz.y += dh1 * 0.57 - dh2 * 0.83;
        }
        hgt += ((sp0.r - 0.5) * 1.85 * sf0 + (sp1.r - 0.5) * 0.95 * sf1 + (sp2.r - 0.5) * 0.35 * sf2) * sw;
        vec2 spSl0 = (sp0.gb - 0.5) * 0.62 * sf0;
        vec2 spSl1r = (sp1.gb - 0.5) * 0.50 * sf1;
        vec2 spSl1 = vec2(spSl1r.x * 0.86 + spSl1r.y * 0.51, -spSl1r.x * 0.51 + spSl1r.y * 0.86);
        vec2 spSl2r = (sp2.gb - 0.5) * 0.36 * sf2;
        vec2 spSl2 = vec2(spSl2r.x * 0.64 - spSl2r.y * 0.77, spSl2r.x * 0.77 + spSl2r.y * 0.64);
        vec2 specSlope = (spSl0 + spSl1 + spSl2) * sw * 1.85;
        float specCrest = clamp(((sp1.a - 0.52) * 1.35 * sf1 + (sp2.a - 0.50) * 1.10 * sf2) * (0.05 + 1.05 * stormK), 0.0, 1.0);
        vec3 Ng = normalize(cross(dPdz, dPdx));
        float J = dPdx.x * dPdz.z - dPdx.z * dPdz.x;                    // Jacobian: < 1 where crests bunch

        // Kelvin wakes (carrier + escorts): mask + wave-height gradient for the normal.
        vec4 wk = vec4(0.0); vec2 kg = vec2(0.0);
        if (dist < 7000.0) {
          for (int i = 0; i < MAXS; i++) {
            if (i >= uShipN) break;
            vec4 w0 = kelvin(p, uShipA[i], uShipB[i]);
            if (w0.r + w0.g + w0.b + abs(w0.a) <= 0.0) continue;
            float e = max(1.0, uShipB[i].x / 34.0) * 0.6;
            kg += vec2(kelvin(p + vec2(e, 0.0), uShipA[i], uShipB[i]).a - w0.a, kelvin(p + vec2(0.0, e), uShipA[i], uShipB[i]).a - w0.a) / 0.6;
            wk = max(wk, vec4(w0.rgb, 0.0)); wk.a += w0.a;
          }
          float wf = 1.0 - smoothstep(3500.0, 7000.0, dist);
          wk *= wf; kg *= wf;
        }
        // Low-altitude jet-wash disturbance: sharp V-apex, outer shock rails, narrow exhaust trench & ripples.
        if (uJetPos.z > 0.01 && dist < 2400.0) {
          vec2 jr = p - uJetPos.xy;
          float ja = -dot(jr, uJetDir.xy);
          float jd = abs(jr.x * uJetDir.y - jr.y * uJetDir.x);
          if (ja > -6.0 && ja < 340.0 && jd < 28.0 + max(0.0, ja) * 0.30) {
            float jk = uJetPos.z * (1.0 + 0.35 * uJetPos.w) * exp(-max(0.0, ja) / 135.0) * smoothstep(-4.0, 12.0, ja);
            float armX = 2.5 + max(0.0, ja) * 0.19, armW = 1.6 + max(0.0, ja) * 0.032;
            float jaN = (jd - armX) / armW, jwN = jd / (2.4 + max(0.0, ja) * 0.035);
            float jArm = exp(-jaN * jaN);
            float jWash = exp(-jwN * jwN) * 0.58;
            float jRip = sin(ja * 0.55 - jd * 1.1 - uTime * 16.0) * (jArm * 0.85 + jWash * 0.65) * jk;
            wk.r = max(wk.r, jArm * jk * 0.88);
            wk.g = max(wk.g, jWash * jk * 0.72);
            kg += uJetDir.xy * (jRip * 0.95);
          }
        }
        // Bomb / missile / splashdown concentric ripples.
        if (dist < 2600.0) {
          for (int i = 0; i < 4; i++) {
            float age = uRipple[i].z, str = uRipple[i].w;
            if (str <= 0.001 || age > 10.0) continue;
            vec2 rr = p - uRipple[i].xy;
            float r = length(rr);
            if (r > 320.0) continue;
            float env = exp(-r * 0.018) * exp(-age * 0.65) * smoothstep(0.0, 3.0, r) * str;
            float ph = r * 0.35 - age * 14.0;
            float sl = cos(ph) * 0.35 * env;
            vec2 rdir = rr / max(r, 0.1);
            kg += rdir * (sl * 0.55);
            wk.r = max(wk.r, max(0.0, sin(ph)) * env * 0.75);
          }
        }

        // Normal detail: mid / far octaves (unchanged look from altitude) + baked micro tile.
        float nearK = 1.0 - smoothstep(350.0, 4000.0, dist);
        float midK = 1.0 - smoothstep(2500.0, 22000.0, dist);
        vec3 nB = texture2D(uN1, p * 0.00031 + vec2(tw * 0.0011, -tw * 0.0008)).rgb * 2.0 - 1.0;
        vec3 n1 = vec3(0.0); vec3 n2 = vec3(0.0);
        if (midK > 0.001) {
          n1 = texture2D(uN1, p * 0.0016 + uScroll + vec2(tw * 0.006, tw * 0.008)).rgb * 2.0 - 1.0;
          n2 = texture2D(uN2, p * 0.0043 - uScroll * 0.65 + vec2(-tw * 0.011, tw * 0.007)).rgb * 2.0 - 1.0;
        }
        vec2 dA = texture2D(uDetail, q / 19.0 + uDetOffA).xy * 2.0 - 1.0;
        vec2 dB = texture2D(uDetail, vec2(q.y, -q.x) / 7.3 + uDetOffB).xy * 2.0 - 1.0;
        float dStr = (0.55 * exp(-dist / 500.0) + 0.12) * (1.0 + 1.8 * uChop) * (1.0 - 0.6 * wk.b);
        vec2 dn = (dA * 0.65 + vec2(-dB.y, dB.x) * 0.45) * dStr;
        float rough = 1.0 + 2.6 * uChop;
        vec2 slope = nB.xy * 0.055 + (n1.xy + n2.xy) * 0.14 * midK * rough * (0.65 + 0.35 * max(1.0 - nearK, stormK)) + specSlope * 1.45;
        vec3 N = normalize(Ng + vec3(-slope.x + dn.x - kg.x * 0.9, 0.0, -slope.y + dn.y - kg.y * 0.9));
        vec3 V = normalize(uCam - vWorldPos);
        vec3 L = normalize(uSun);
        float NdV = max(dot(N, V), 0.0), NdL = max(dot(N, L), 0.0);

        // Water depth + coastal coral/shoal mask under this fragment, from the active theatre height grid.
        vec2 tuv = (p - uTerr.xy) / uTerr.z + 0.5;
        float dm = 200.0;
        float shoalMask = 0.0;
        if (tuv.x > 0.0 && tuv.x < 1.0 && tuv.y > 0.0 && tuv.y < 1.0) {
          vec4 dTex = texture2D(uDepth, tuv);
          dm = dTex.r * 60.0;
          shoalMask = dTex.g;
        }

        // Body colour: deep indigo-sapphire + tight emerald-teal subsurface crest glow,
        // Beer-Lambert coastal shelves, sandy seabed, asymmetric surf and real cloud shadows.
        vec2 cUv = (p + L.xz / max(L.y, 0.18) * 1800.0 - uCloudOff) / 14000.0;
        float cRaw = texture2D(uN1, cUv * 1.1).r * 0.62 + texture2D(uDetail, cUv * 2.3 + vec2(0.37, 0.61)).a * 0.38;
        float cMask = smoothstep(0.26, 0.74, cRaw);
        float cShad = mix(1.0, mix(0.38, 1.0, cMask), uCloudShadowK * (1.0 - smoothstep(18000.0, 44000.0, dist)));
        float face = clamp(1.0 - N.y, 0.0, 1.0);
        float waveLit = smoothstep(-0.45, 0.95, mix(hgt, vWaveH, 0.45));
        float slopeSun = clamp(NdL * 1.55 - 0.22, 0.0, 1.0);
        vec3 calmTrough = uDeep * 0.14 + vec3(0.001, 0.003, 0.010);
        vec3 calmCrest = uDeep * 0.55 + vec3(0.006, 0.025, 0.055);
        vec3 troughCol = mix(calmTrough, vec3(0.010, 0.028, 0.032), stormK);
        vec3 crestCol = mix(calmCrest, vec3(0.032, 0.068, 0.068), stormK);
        vec3 deepC = mix(troughCol, crestCol, clamp(waveLit * 0.55 + slopeSun * 0.55, 0.0, 1.0)) * (0.68 + 0.48 * NdV);
        deepC *= cShad * mix(0.42, 1.0, smoothstep(0.04, 0.24, L.y));
        vec2 lh = normalize(L.xz + vec2(1e-5));
        float toward = pow(max(dot(-V.xz / max(length(V.xz), 1e-4), lh), 0.0), 2.4);
        float sharpCrest = smoothstep(0.45, 1.35, mix(hgt, vWaveH, 0.45) - (sp0.r - 0.5) * 1.6);
        float hk = smoothstep(0.15, 1.25, mix(hgt, vWaveH, 0.55));
        float sssK = (0.15 + 0.85 * toward) * pow(sharpCrest, 2.2) * (0.15 + pow(face, 1.45) * 6.5) * smoothstep(0.04, 0.22, L.y);
        vec3 sssCol = mix(vec3(0.005, 0.05, 0.10), vec3(0.010, 0.024, 0.026), stormK);
        deepC += sssCol * sssK * (0.35 + 0.65 * NdL + toward * 0.4) * (1.05 + 0.20 * stormK) * cShad;
        deepC += mix(vec3(0.03, 0.50, 0.52), vec3(0.10, 0.14, 0.16), stormK * 0.85) * 0.42 * wk.g * (1.0 - stormK * 0.45); // aerated wake water is lighter
        float coastFade = 1.0 - stormK;
        float shelfK = exp(-dm * 0.14) * (1.0 - smoothstep(22.0, 38.0, dm)) * coastFade;
        float shoalTurq = exp(-dm * 0.22) * clamp(0.35 + 0.65 * shoalMask, 0.0, 1.0) * coastFade;
        float seabedVis = exp(-dm * 0.36) * (1.0 - smoothstep(6.0, 12.0, dm)) * coastFade;
        vec3 turquoiseC = mix(uShallow, vec3(0.08, 0.58, 0.56), clamp(shoalMask * 0.72 + n2.y * 0.14, 0.0, 1.0));
        float caustic = 0.88 + 0.24 * smoothstep(0.12, 0.86, dA.x * 0.55 + n2.y * 0.45 + 0.5) * nearK;
        vec3 sandyBed = vec3(0.50, 0.45, 0.31) * (0.90 + 0.18 * n2.x) * caustic;
        vec3 body = mix(deepC, turquoiseC * (0.86 + 0.18 * n2.x) * cShad, clamp(shelfK * 0.92, 0.0, 0.94));
        body = mix(body, vec3(0.10, 0.66, 0.62) * cShad * caustic, clamp(shoalTurq * 0.68, 0.0, 0.72));
        body = mix(body, sandyBed * cShad, clamp(seabedVis * 0.76, 0.0, 0.78));
        float shore = 1.0 - smoothstep(0.0, 7.5, dm);
        float foamPatch = smoothstep(-0.35, 0.45, n1.y * 0.6 + n2.x * 0.5);
        float bands = pow(0.5 + 0.5 * sin(dm * 2.1 + uTime * 1.65 + dA.x * 3.4 + n1.y * 2.4), 2.2);
        float surfLace = texture2D(uDetail, q / 6.5 + uFoamOff).b;
        float surf = shore * smoothstep(0.28, 0.86, bands) * (0.35 + 0.65 * surfLace) * (0.45 + 0.55 * foamPatch) + (1.0 - smoothstep(0.0, 1.45, dm)) * 0.95;
        surf *= 0.74 + 0.26 * sin(uTime * 0.95 + (p.x + p.y) * 0.004);
        float caps = stormK * smoothstep(0.76 - 0.12 * uChop, 1.02, n2.x * 0.5 + 0.5 + n1.x * 0.36) * (1.0 - shore) * 0.42 * midK * (1.0 - nearK * 0.5);
        body = (body + vec3(0.78, 0.83, 0.86) * surf * 0.62 + vec3(0.74, 0.78, 0.82) * caps) * uLevel;

        // Reflection: clamped above the horizon, deep sky gradient + projected cumulus cloud reflections
        // plus the half-res planar reflection of coast, islands, ships and the carrier.
        vec3 R = reflect(-V, N);
        R.y = abs(R.y) + 0.002;
        vec3 zenithC = uSky * vec3(0.62, 0.74, 0.98);
        vec3 horizonRefl = mix(uDeep * 1.8 + vec3(0.015, 0.04, 0.08), uSky * vec3(0.52, 0.70, 0.96), smoothstep(0.06, 0.28, L.y));
        vec3 refl = mix(horizonRefl, uSky, smoothstep(0.02, 0.36, R.y));
        refl = mix(refl, zenithC, smoothstep(0.32, 0.88, R.y));
        vec2 rCloudUv = (p + R.xz / max(R.y, 0.08) * 2000.0 - uCloudOff) / 14000.0;
        float rCloud = smoothstep(0.36, 0.74, texture2D(uN1, rCloudUv * 1.1).r * 0.62 + texture2D(uDetail, rCloudUv * 2.3 + vec2(0.37, 0.61)).a * 0.38);
        vec3 rCloudCol = mix(uSky * 0.75 + vec3(0.18), uSunColor * 0.92 + vec3(0.06), 0.50 * step(0.0, L.y));
        refl = mix(refl, rCloudCol, rCloud * 0.42 * smoothstep(0.02, 0.35, R.y) * (1.0 - smoothstep(14000.0, 38000.0, dist)));
        float rSun = max(dot(R, L), 0.0);
        refl += uMieCol * (pow(rSun, 12.0) * 0.14 + pow(rSun, 40.0) * 0.24) * uMieK * step(0.0, L.y) * (1.0 - smoothstep(0.18, 0.65, R.y));
        float reflAlpha = 0.0;
        if (uReflOn > 0.5) {
          vec4 rc = uReflMat * vec4(p.x, 0.0, p.y, 1.0);
          if (rc.w > 0.0) {
            vec2 ruv = rc.xy / rc.w + N.xz * vec2(0.06, 0.03) * clamp(30.0 / dist, 0.2, 1.0);
            if (ruv.x > 0.0 && ruv.x < 1.0 && ruv.y > 0.0 && ruv.y < 1.0) {
              vec4 rt = texture2D(uRefl, ruv);
              reflAlpha = clamp(rt.a, 0.0, 1.0);
              refl = mix(refl, rt.rgb, reflAlpha * 0.92);
            }
          }
        }
        float fres = (0.08 + 0.92 * pow(1.0 - NdV, 3.8)) * (1.0 - 0.34 * clamp(shoalTurq + seabedVis * 0.5, 0.0, 1.0));
        float nearObjRefl = reflAlpha * smoothstep(140.0, 25.0, dist) * 0.26;
        float maxRefl = mix(0.26, 0.48, smoothstep(0.05, 0.25, L.y));
        float reflMix = clamp(fres * 0.52 + nearObjRefl, 0.0, mix(maxRefl, 0.68, smoothstep(5000.0, 24000.0, dist))) * mix(1.0, 0.25, stormK);
        float reflLum = dot(refl, vec3(0.299, 0.587, 0.114));
        refl = mix(refl, vec3(reflLum) * 0.92 + vec3(0.03, 0.05, 0.06) * uLevel, stormK * 0.82);
        vec3 col = mix(body, refl * 0.94, reflMix);

        // Distance-filtered GGX sun specular + close-range capillary diamond glints.
        vec3 H = normalize(L + V);
        float NdH = max(dot(N, H), 0.0);
        float widen = smoothstep(400.0, 18000.0, dist);
        float ggxAlpha = clamp(0.032 + 0.145 * uChop + widen * 0.14, 0.032, 0.38);
        float a2 = ggxAlpha * ggxAlpha;
        float denom = NdH * NdH * (a2 - 1.0) + 1.0;
        float ggxD = a2 / (3.14159 * denom * denom + 1e-5);
        float rl = max(dot(R, L), 0.0);
        float sheen = (ggxD * 0.45 + pow(rl, 16.0) * 0.25) * mix(3.2, 0.28, stormK);
        vec2 spA = texture2D(uDetail, q / 4.1 + uDetOffB * 2.3).xy * 2.0 - 1.0;
        vec2 spB = texture2D(uDetail, vec2(q.y, -q.x) / 2.4 - uDetOffA * 3.1).xy * 2.0 - 1.0;
        vec3 Ns = normalize(N + vec3((spA.x - spB.y) * 0.28, 0.0, (spA.y + spB.x) * 0.28) * (1.0 - widen));
        float rls = max(dot(reflect(-V, Ns), L), 0.0);
        float diamond = (pow(rls, 380.0) * 11.0 + smoothstep(0.985, 0.998, rls) * 32.0) * (1.0 - smoothstep(450.0, 9500.0, dist)) * (0.65 + 0.55 * hk) * (1.0 - stormK * 0.96);
        float sunShadowK = mix(0.24, 1.0, mix(1.0, cMask, uCloudShadowK));
        vec3 spec = uSunColor * (sheen + diamond) * sunShadowK * clamp(uGlitter, 0.0, 1.3) * step(0.0, L.y) * mix(1.0, 0.45, wk.g);

        // Foam: strictly storm/wake-gated Jacobian + elongated crest ridges + spindrift spray.
        vec2 wperp = vec2(-uWindDir.y, uWindDir.x);
        float along = dot(q, uWindDir), across = dot(q, wperp);
        float waveGrp = smoothstep(0.32, 0.76, texture2D(uN1, p * 0.00043 + vec2(0.17, 0.41)).r * 0.6 + texture2D(uN2, p * 0.00113 + vec2(0.53, 0.19)).g * 0.4);
        float crestFoam = max(smoothstep(0.68, 0.24, J) * smoothstep(0.48, 0.88, mix(hgt, vWaveH, 0.55)) * smoothstep(0.25, 0.68, N.y), specCrest * smoothstep(0.38, 0.88, hk)) * (0.35 + 0.90 * waveGrp) * stormK * 2.25;
        vec2 qf = q + vec2(vWaveH * 0.45, -vWaveH * 0.35);
        vec4 ft = texture2D(uDetail, qf / 6.5 + uFoamOff);
        vec4 ft2 = texture2D(uDetail, qf / 2.2 + uFoamOff2);
        float crestRidge = texture2D(uDetail, vec2(along / 18.0, across / 6.5) + uFoamOff2).b;
        float pattern = ft.b * 0.42 + ft2.b * 0.28 + crestRidge * 0.30;
        float wakeChurn = mix(1.0, 0.55 + 0.75 * pattern, stormK);
        float wakeLace = max(wk.r * 0.90 * wakeChurn * smoothstep(0.16, 0.82, pattern * 0.78 + wk.r * 0.45), wk.g * 0.92 * wakeChurn * (0.32 + 0.68 * (ft.a * 0.5 + pattern * 0.5)));
        float mask = clamp(max(crestFoam * 1.18, wakeLace), 0.0, 1.0);
        float ft3 = texture2D(uDetail, qf * 1.4 + uFoamOff2).b;
        float lace = smoothstep(0.46, 0.86, ft2.b * 0.45 + ft3 * 0.55) * smoothstep(0.28, 0.72, ft.a);
        float foam = smoothstep(0.30, 0.76, mask) * lace * (1.0 - smoothstep(220.0, 3600.0, dist));
        // Wind-advected lacy foam filaments stretched along uWindDir, strictly trailing breaking crests & wakes.
        float streak = smoothstep(0.30, 0.74, texture2D(uDetail, vec2(along / 28.0, (across + ft.b * 3.5 + dA.x * 2.0) / 3.2) + uFoamOff).b)
          * smoothstep(0.24, 0.72, texture2D(uDetail, vec2(along / 90.0, (across + ft2.b * 4.5) / 10.0) + uFoamOff2).a);
        float langmuir = streak * stormK * (1.0 - smoothstep(260.0, 4200.0, dist)) * smoothstep(0.22, 0.55, crestFoam * 1.35 + wk.g) * (0.35 + 0.75 * waveGrp);
        foam = clamp(max(max(foam, langmuir * 1.85), wakeLace * 0.90), 0.0, 1.0);
        float aer = clamp(wk.g * 1.15 + wk.r * 0.55, 0.0, 1.0) * smoothstep(0.0, 0.7, ft.a + 0.25);
        vec3 aerCol = mix(vec3(0.02, 0.40, 0.38), vec3(0.14, 0.19, 0.21), stormK * 0.85);
        col = mix(col, aerCol * 0.92 * uLevel + refl * 0.06, aer * 0.48);
        vec3 foamLit = vec3(1.12, 1.16, 1.20) * uLevel * (0.76 + 0.24 * NdL) * (0.84 + 0.16 * pattern) * mix(0.75, 1.0, cMask);
        col = mix(col, foamLit, foam);
        col += spec * (1.0 - foam);

        // Dissolve into directional Mie aerial perspective (close storm mist vs clear distant horizon).
        float sunAlign = max(dot(-V, L), 0.0);
        vec3 oceanFog = uFog + uMieCol * (pow(sunAlign, 8.0) * 0.08 + pow(sunAlign, 28.0) * 0.12) * uMieK * smoothstep(5000.0, 22000.0, dist) * (1.0 - stormK * 0.85);
        float fogDist = max(0.0, dist - mix(7500.0, 40.0, stormK));
        float fogK = (1.0 - exp(-uFogD * uFogD * fogDist * fogDist)) * mix(0.80, 0.98, stormK);
        col = mix(col, oceanFog, max(fogK, smoothstep(uFade.x, uFade.y, dist)));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  ocean.frustumCulled = false;
  scene.add(ocean);

  // Vertical 3D storm bow-slam spray plume (Y-axis camera-facing billboard at the lead ship's bow).
  const plumeGeo = new THREE.PlaneGeometry(46, 44);
  plumeGeo.translate(0, 20, 0);
  const bowPlume = new THREE.Mesh(plumeGeo, new THREE.ShaderMaterial({
    uniforms: oceanUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vUv; varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <logdepthbuf_pars_fragment>
      varying vec2 vUv; varying vec3 vWorldPos;
      uniform sampler2D uDetail; uniform sampler2D uN2;
      uniform float uTime; uniform float uChop; uniform float uLevel;
      uniform vec3 uSky; uniform vec3 uSunColor; uniform vec3 uFog; uniform float uFogD; uniform vec3 uCam;
      void main() {
        #include <logdepthbuf_fragment>
        float stormK = smoothstep(0.28, 0.95, uChop);
        float dx = abs(vUv.x - 0.5) * 2.0;
        float taperX = dx / max(0.30, 1.0 - vUv.y * 0.62);
        float dy = max(0.0, vUv.y - 0.14) / 0.86;
        float plumeEnv = exp(-(taperX * taperX * 1.45 + dy * dy * 1.25)) * smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.45, taperX) * smoothstep(1.0, 0.72, vUv.y);
        vec2 uvA = vec2(vUv.x * 2.4, vUv.y * 1.8 - uTime * 0.95);
        vec2 uvB = vec2(vUv.x * 4.8 + 0.31, vUv.y * 3.4 - uTime * 1.35);
        float fbmA = texture2D(uDetail, uvA).a;
        float fbmB = texture2D(uDetail, uvB).a;
        float spray = smoothstep(0.24, 0.74, fbmA * 0.65 + fbmB * 0.35);
        float dist = length(uCam - vWorldPos);
        float alpha = clamp(plumeEnv * mix(0.35, 1.0, spray) * stormK * 1.30 * smoothstep(25.0, 65.0, dist), 0.0, 0.96);
        if (alpha < 0.02) discard;
        vec3 sprayCol = mix(vec3(0.76, 0.80, 0.84), vec3(1.0, 1.0, 1.0), 0.35 + 0.65 * vUv.y) * (0.90 + 0.18 * spray) * 1.15 * uLevel;
        float fogK = (1.0 - exp(-uFogD * uFogD * dist * dist)) * 0.75;
        vec3 col = mix(sprayCol, uFog, fogK);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  bowPlume.frustumCulled = false;
  bowPlume.visible = false;
  scene.add(bowPlume);

  // ---- per-frame: snap, wrapped phases, scroll offsets (zero allocation) ----
  const fract = v => v - Math.floor(v);
  let waveT = 0, lastT = -1;
  const _cw = new THREE.Vector3();
  function followOcean() {
    camera.getWorldPosition(_cw);
    const ox = Math.round(_cw.x / OCEAN_SNAP) * OCEAN_SNAP, oz = Math.round(_cw.z / OCEAN_SNAP) * OCEAN_SNAP;
    ocean.position.set(ox, 0, oz);
    const U = oceanUniforms, t = U.uTime.value, chop = U.uChop.value;
    let dt = lastT < 0 ? 0 : t - lastT; lastT = t;
    if (!(dt >= 0 && dt < 0.25)) dt = 0;
    let dAng = targetWindAngle - windAngle;
    while (dAng > Math.PI) dAng -= TAU;
    while (dAng < -Math.PI) dAng += TAU;
    if (Math.abs(dAng) > 1e-4) {
      windAngle += dAng * Math.min(1, dt * 0.35);
      for (let i = 0; i < NW; i++) {
        const w = waves[i], hd = windAngle + w.rad;
        w.dx = Math.sin(hd); w.dz = Math.cos(hd);
        waveDir[i].x = w.dx; waveDir[i].y = w.dz;
      }
    }
    waveT += dt * (1 + 0.9 * chop);                           // wind speeds the sea up without phase jumps
    for (let i = 0; i < 4; i++) {
      if (ripples[i].w > 0.001) {
        ripples[i].z += dt;
        if (ripples[i].z > 10) ripples[i].w = 0;
      }
    }
    U.uOrigin.value.set(ox, oz);
    for (let i = 0; i < NW; i++) {
      const w = waves[i];
      let ph = w.k * (w.dx * ox + w.dz * oz) - w.omega * waveT + w.seed;   // float64
      ph %= TAU; if (ph < 0) ph += TAU;
      wavePhase[i] = ph;
    }
    const amp = U.uSwell.value * U.uPresetSwell.value * (0.55 + 2.85 * Math.pow(chop, 1.15));
    U.uAmp.value = amp;
    U.uSteep.value = Math.min(amp * 1.15, 0.96 / SUM_Q);
    const wx = Math.sin(windAngle), wz = Math.cos(windAngle);
    U.uWindDir.value.set(wx, wz);
    const gk = globalThis.__azOceanMap || null;
    if (gk !== _presetKey) applyMapPreset(gk);
    const pk = Math.min(1, dt * 1.5);
    if (pk > 0) {
      U.uDeep.value.lerp(_presetDeep, pk);
      U.uShallow.value.lerp(_presetShallow, pk);
      U.uPresetSwell.value += (_presetSwellT - U.uPresetSwell.value) * pk;
    }
    U.uDetOffA.value.set(fract(ox / 19 + waveT * 0.021 * wx), fract(oz / 19 + waveT * 0.021 * wz));
    U.uDetOffB.value.set(fract(oz / 7.3 + waveT * 0.043), fract(-ox / 7.3 - waveT * 0.017));
    U.uFoamOff.value.set(fract(ox / 9 + waveT * 0.004), fract(oz / 9 + waveT * 0.003));
    U.uFoamOff2.value.set(fract(ox / 3.3 - waveT * 0.009), fract(oz / 3.3 + waveT * 0.006));
    if (U.uShipN.value > 0 && chop > 0.28 && U.uShipB.value[0].y > 0.8) {
      const sA = U.uShipA.value[0], sB = U.uShipB.value[0];
      bowPlume.position.set(sA.x + sA.z * (sB.x * 0.555), 2, sA.y + sA.w * (sB.x * 0.555));
      bowPlume.rotation.y = Math.atan2(_cw.x - bowPlume.position.x, _cw.z - bowPlume.position.z);
      bowPlume.scale.setScalar(Math.max(0.85, sB.x / 280) * (0.7 + 0.45 * Math.min(1, chop)));
      bowPlume.visible = true;
    } else {
      bowPlume.visible = false;
    }
  }

  // ---- half-res planar reflection (layer REFLECT_LAYER, clipped at y > -0.05) ----
  const reflRT = renderer ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true }) : null;
  const reflCam = new THREE.PerspectiveCamera(60, 1, 1, 100000);
  reflCam.layers.set(REFLECT_LAYER);
  const reflPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.05);
  const clipOn = [reflPlane], clipOff = [];
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const _rq = new THREE.Quaternion(), _rf = new THREE.Vector3(), _ru = new THREE.Vector3(), _rl = new THREE.Vector3(), _rp = new THREE.Vector3();
  const _bufSize = new THREE.Vector2(), _prevClear = new THREE.Color();
  let reflEnabled = true, reflScale = 0.5;
  if (reflRT) oceanUniforms.uRefl.value = reflRT.texture;
  // Mark a subtree as reflected (iterative, reusable stack: no per-call closures).
  const _stack = [];
  function markReflect(root) {
    if (!root) return;
    _stack.length = 0; _stack.push(root);
    while (_stack.length) {
      const o = _stack.pop();
      o.layers.enable(REFLECT_LAYER);
      const ch = o.children;
      for (let i = 0; i < ch.length; i++) _stack.push(ch[i]);
    }
  }
  function renderReflection(viewCam) {
    if (!reflRT || !reflEnabled) { oceanUniforms.uReflOn.value = 0; return false; }
    viewCam.getWorldPosition(_rp);
    if (_rp.y > 6000 || _rp.y < 0.5) { oceanUniforms.uReflOn.value = 0; return false; }
    renderer.getDrawingBufferSize(_bufSize);
    const w = Math.max(1, Math.round(_bufSize.x * reflScale)), h = Math.max(1, Math.round(_bufSize.y * reflScale));
    if (reflRT.width !== w || reflRT.height !== h) reflRT.setSize(w, h);
    viewCam.getWorldQuaternion(_rq);
    reflCam.position.set(_rp.x, -_rp.y, _rp.z);
    _rf.set(0, 0, -1).applyQuaternion(_rq); _rf.y = -_rf.y;
    _ru.set(0, 1, 0).applyQuaternion(_rq); _ru.y = -_ru.y;
    reflCam.up.copy(_ru);
    reflCam.lookAt(_rl.copy(reflCam.position).add(_rf));
    reflCam.fov = viewCam.fov; reflCam.aspect = viewCam.aspect; reflCam.near = viewCam.near; reflCam.far = viewCam.far;
    reflCam.updateProjectionMatrix(); reflCam.updateMatrixWorld();
    oceanUniforms.uReflMat.value.copy(bias).multiply(reflCam.projectionMatrix).multiply(reflCam.matrixWorldInverse);
    const prev = renderer.getRenderTarget(), prevAlpha = renderer.getClearAlpha(), autoShadow = renderer.shadowMap.autoUpdate;
    renderer.getClearColor(_prevClear);
    renderer.clippingPlanes = clipOn;
    renderer.setRenderTarget(reflRT);
    renderer.setClearColor(0x000000, 0); renderer.clear(true, true, false);
    renderer.shadowMap.autoUpdate = false;                   // reuse this frame's shadow map
    ocean.visible = false;
    renderer.render(scene, reflCam);
    ocean.visible = true;
    renderer.shadowMap.autoUpdate = autoShadow;
    renderer.clippingPlanes = clipOff;
    renderer.setClearColor(_prevClear, prevAlpha);
    renderer.setRenderTarget(prev);
    oceanUniforms.uReflOn.value = 1;
    return true;
  }

  const SW1_X = MACRO_SWELLS[0].dx, SW1_Z = MACRO_SWELLS[0].dz, SW1_K = TAU / MACRO_SWELLS[0].L, SW1_W = dispersionOmega(SW1_K);
  const SW2_X = MACRO_SWELLS[1].dx, SW2_Z = MACRO_SWELLS[1].dz, SW2_K = TAU / MACRO_SWELLS[1].L, SW2_W = dispersionOmega(SW2_K);
  const SW3_X = MACRO_SWELLS[2].dx, SW3_Z = MACRO_SWELLS[2].dz, SW3_K = TAU / MACRO_SWELLS[2].L, SW3_W = dispersionOmega(SW3_K);
  function waveHeight(x, z) {
    const ox = ocean.position.x, oz = ocean.position.z, a = oceanUniforms.uAmp.value, st = oceanUniforms.uSteep.value;
    const sw = (0.55 + 3.80 * oceanUniforms.uChop.value * oceanUniforms.uChop.value) * oceanUniforms.uSwell.value * oceanUniforms.uPresetSwell.value;
    const qx0 = x - ox, qz0 = z - oz;
    let px = qx0, pz = qz0;
    for (let it = 0; it < 4; it++) {
      let dx = 0, dz = 0;
      for (let i = 0; i < 4; i++) {
        const w = waves[i], c = Math.cos(w.k * (w.dx * px + w.dz * pz) + wavePhase[i]) * w.QA * st;
        dx += c * w.dx; dz += c * w.dz;
      }
      px = qx0 - dx; pz = qz0 - dz;
    }
    let h = 0;
    for (let i = 0; i < NW; i++) { const w = waves[i]; h += w.A * a * Math.sin(w.k * (w.dx * px + w.dz * pz) + wavePhase[i]); }
    h += MACRO_SWELLS[0].A * sw * Math.sin(SW1_K * (SW1_X * (ox + px) + SW1_Z * (oz + pz)) - SW1_W * waveT);
    h += MACRO_SWELLS[1].A * sw * Math.sin(SW2_K * (SW2_X * (ox + px) + SW2_Z * (oz + pz)) - SW2_W * waveT);
    h += MACRO_SWELLS[2].A * sw * Math.sin(SW3_K * (SW3_X * (ox + px) + SW3_Z * (oz + pz)) - SW3_W * waveT);
    return h;
  }
  function waveNormal(x, z, out) {
    const eps = 1.5;
    const hx = waveHeight(x + eps, z) - waveHeight(x - eps, z);
    const hz = waveHeight(x, z + eps) - waveHeight(x, z - eps);
    return out.set(-hx, 2 * eps, -hz).normalize();
  }
  return {
    ocean, oceanUniforms, followOcean, OCEAN_SNAP, REFLECT_LAYER,
    markReflect, renderReflection,
    setJetWash(x, z, fx, fz, k, spd, ab) {
      oceanUniforms.uJetPos.value.set(x, z, k, ab);
      oceanUniforms.uJetDir.value.set(fx, fz, spd, 0);
    },
    addRipple(x, z, strength = 1) {
      ripples[rippleIdx].set(x, z, 0, Math.min(2, Math.max(0.2, strength)));
      rippleIdx = (rippleIdx + 1) % 4;
    },
    setWind(wx, wz) {
      if (wx * wx + wz * wz > 0.01) targetWindAngle = Math.atan2(wx, wz);
    },
    setDisplacement(on) { oceanUniforms.uDispK.value = on ? 1 : 0; },
    setMapPreset(mapKey) { applyMapPreset(mapKey); },
    dispose() {
      oceanUniforms.uN1.value.dispose();
      oceanUniforms.uN2.value.dispose();
      if (oceanUniforms.uDetail.value) oceanUniforms.uDetail.value.dispose();
      if (oceanUniforms.uSpectral.value) oceanUniforms.uSpectral.value.dispose();
      ocean.geometry.dispose();
      ocean.material.dispose();
      bowPlume.geometry.dispose();
      bowPlume.material.dispose();
      if (reflRT) reflRT.dispose();
    },
    setReflection(on, scale) { reflEnabled = !!on; if (scale) reflScale = scale; if (!reflEnabled) oceanUniforms.uReflOn.value = 0; },
    get reflectionOn() { return reflEnabled && oceanUniforms.uReflOn.value > 0.5; },
    reflectionCamera: reflCam, reflectionTarget: reflRT,
    waveHeight, waveNormal,
    shipSlots: MAX_SHIPS
  };
}

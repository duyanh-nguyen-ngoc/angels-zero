// @ts-check
// ANGELS ZERO — true 3D Perlin-Worley cloud volume + deck shader builder.
// Deterministic seeded tileable 64^3 RGBA8 volume generated once at boot:
// R = periodic 3D Perlin FBM, G/B/A = 3 octaves of periodic inverted 3D
// Worley cellular noise (cell(a) = dot(a.gba, vec3(0.64,0.265,0.095))-0.485).
// buildCloudDeckFragmentGLSL emits the raymarched sky-deck fragment shader:
// chained domain-warped billows, surface-only fine erosion, altitude wind
// shear, 3-tap sun march + open-sky aperture tap, 3-lobe HG phase and
// 3-order multiple scattering. WebGL1 falls back to a pseudo-3D 2D-slice
// sampling of the legacy noise texture through the same density function.

export const VOL_SIZE = 64;

/**
 * @typedef {Object} CloudDeckGLSLOpts
 * @property {boolean} [isGL2]
 * @property {number} [carveN]
 * @property {number} [deckScale]
 * @property {number} [near0]
 * @property {number} [near1]
 */

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic tileable RGBA volume bytes (size^3 * 4), pure JS (Node-safe).
 * @param {number} [size]
 * @param {number} [seed]
 * @returns {Uint8Array}
 */
export function generateCloudVolumeData(size = VOL_SIZE, seed = 1337) {
  const rand = mulberry32(seed);
  // Seeded permutation table for gradient hashing.
  const perm = new Uint8Array(512);
  const p0 = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p0[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = p0[i]; p0[i] = p0[j]; p0[j] = t;
  }
  for (let i = 0; i < 512; i++) perm[i] = p0[i & 255];
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a, b, t) => a + (b - a) * t;
  const GRAD = [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]];
  // Periodic gradient Perlin: lattice period P cells per unit cube.
  function perlin3(x, y, z, P) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    const u = fade(xf), v = fade(yf), w = fade(zf);
    const h3 = (i, j, k) => perm[(perm[(perm[((i % P) + P) % P] + (((j % P) + P) % P)) & 255] + (((k % P) + P) % P)) & 255];
    const corner = (i, j, k, dx, dy, dz) => {
      const g = GRAD[h3(i, j, k) % 12];
      return g[0] * dx + g[1] * dy + g[2] * dz;
    };
    const x0 = xi, x1 = xi + 1, y0 = yi, y1 = yi + 1, z0 = zi, z1 = zi + 1;
    const c000 = corner(x0, y0, z0, xf, yf, zf), c100 = corner(x1, y0, z0, xf - 1, yf, zf);
    const c010 = corner(x0, y1, z0, xf, yf - 1, zf), c110 = corner(x1, y1, z0, xf - 1, yf - 1, zf);
    const c001 = corner(x0, y0, z1, xf, yf, zf - 1), c101 = corner(x1, y0, z1, xf - 1, yf, zf - 1);
    const c011 = corner(x0, y1, z1, xf, yf - 1, zf - 1), c111 = corner(x1, y1, z1, xf - 1, yf - 1, zf - 1);
    return lerp(
      lerp(lerp(c000, c100, u), lerp(c010, c110, u), v),
      lerp(lerp(c001, c101, u), lerp(c011, c111, u), v), w);
  }
  // Integer lattice hash -> [0,1) (fast, no trig in the hot loop).
  const ihash = (x, y, z, s) => {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177) + Math.imul(s, 974711);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  // Precomputed feature-point offsets per lattice cell for each Worley octave.
  function featureTable(P, s) {
    const t = new Float32Array(P * P * P * 3);
    for (let z = 0; z < P; z++) for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) {
      const o = ((z * P) + y) * P + x;
      t[o * 3] = ihash(x, y, z, s);
      t[o * 3 + 1] = ihash(x, y, z, s + 101);
      t[o * 3 + 2] = ihash(x, y, z, s + 202);
    }
    return t;
  }
  const FT4 = featureTable(4, 11), FT8 = featureTable(8, 23), FT16 = featureTable(16, 47);
  // Periodic inverted Worley F1 at frequency P cells per unit cube.
  function worleyInv(x, y, z, P, FT) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    let f = 9;
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = xi + i, cy = yi + j, cz = zi + k;
      const wx = ((cx % P) + P) % P, wy = ((cy % P) + P) % P, wz = ((cz % P) + P) % P;
      const fo = (((wz * P) + wy) * P + wx) * 3;
      const ddx = cx + FT[fo] - x, ddy = cy + FT[fo + 1] - y, ddz = cz + FT[fo + 2] - z;
      const d = ddx * ddx + ddy * ddy + ddz * ddz;
      if (d < f) f = d;
    }
    const v = Math.pow(Math.max(0, 1 - Math.sqrt(f) * 1.02), 1.15);
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  const out = new Uint8Array(size * size * size * 4);
  for (let z = 0; z < size; z++) {
    const vz = z / size;
    for (let y = 0; y < size; y++) {
      const vy = y / size;
      for (let x = 0; x < size; x++) {
        const vx = x / size;
        // R: Perlin-Worley cumulus macro channel (smooth billowing shapes, zero hard zero-clipping).
        let r = perlin3(vx * 4, vy * 4, vz * 4, 4) * 0.65 + perlin3(vx * 8, vy * 8, vz * 8, 8) * 0.35;
        r = 0.5 + r * 0.85;
        const w4 = worleyInv(vx * 4, vy * 4, vz * 4, 4, FT4);
        const pw = Math.max(0, Math.min(1, r * 0.65 + w4 * 0.35));
        const o = ((z * size) + y) * size + x;
        out[o * 4] = Math.round(pw * 255);
        out[o * 4 + 1] = Math.round(w4 * 255);
        out[o * 4 + 2] = Math.round(worleyInv(vx * 8, vy * 8, vz * 8, 8, FT8) * 255);
        out[o * 4 + 3] = Math.round(worleyInv(vx * 16, vy * 16, vz * 16, 16, FT16) * 255);
      }
    }
  }
  return out;
}

/**
 * Wrap generated volume bytes in a THREE.Data3DTexture.
 * @param {any} THREE
 * @param {number} [size]
 * @param {number} [seed]
 * @param {Uint8Array} [data] pre-generated bytes (skips regeneration)
 * @returns {any} THREE.Data3DTexture with userData.data = source bytes
 */
export function createCloudVolumeTexture(THREE, size = VOL_SIZE, seed = 1337, data) {
  const bytes = data || generateCloudVolumeData(size, seed);
  const tex = new THREE.Data3DTexture(bytes, size, size, size);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tex.userData = { data: bytes };
  return tex;
}

/**
 * Winning Option B (high-drama cinema contrast) shading parameters shared by
 * buildCloudDeckFragmentGLSL() and deterministic look regression tests.
 */
export const CLOUD_LOOK = Object.freeze({
  tauScale: 0.027,
  powder: 0.58,
  g1: 0.65,
  p1: 0.32,
  g2: 0.82,
  p2: 0.08,
  p3: 0.10,
  shoulderMin: 0.14,
  shadowBellyMul: Object.freeze([0.30, 0.46, 0.88]),
  shadowSlateCol: Object.freeze([0.22, 0.36, 0.62]),
  shadowSlateBlend: 0.38,
  topAmbMul: Object.freeze([0.76, 0.84, 0.96]),
  ambBase: 0.18,
  ambSky: 0.32,
  openSkyFloor: 0.06,
  phaseGain: 1.65,
  sunScale: 1.58,
  gRim: 0.82,
  rimHgWeight: 0.72,
  rimPowWeight: 0.85,
  rimPowExp: 24.0,
  rimClamp: 0.62,
  fogScale: 0.22,
  fogBaseBoost: 0.65,
});

/**
 * Full sky-deck fragment shader (raymarch + multi-scatter) for deckMat.
 * GL2 samples the true 3D volume; non-GL2 falls back to pseudo-3D 2D slices
 * through the same volSample()/deckDensity3D() interface.
 * @param {CloudDeckGLSLOpts} [opts]
 * @returns {string}
 */
export function buildCloudDeckFragmentGLSL(opts = {}) {
  const L = CLOUD_LOOK;
  const f = (n) => Number(n).toFixed(2);
  const isGL2 = opts.isGL2 !== false;
  const carveN = opts.carveN || 8;
  const _deckScale = opts.deckScale || 9000;
  const near0 = opts.near0 !== undefined ? opts.near0 : 30;
  const near1 = opts.near1 !== undefined ? opts.near1 : 260;
  const volSampleGLSL = isGL2
    ? 'vec4 volSample(vec3 p) { return textureLod(uCells, fract(p), 0.0); }'
    : `vec4 volSample(vec3 p) {
        vec2 uv = p.xy; float z = p.z;
        return vec4(NOISE(uv).r, slice3(uv * 1.3, z * 1.7).g, slice3(uv * 2.1 + vec2(7.7), z * 2.3).g, slice3(uv * 3.1 + vec2(3.1), z * 2.9).b);
      }`;
  return `
      #include <common>
      #include <fog_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      ${isGL2 ? 'precision highp sampler3D;\n      uniform sampler3D uCells;' : ''}
      uniform sampler2D uNoise; uniform float uThr; uniform vec3 uWind; uniform float uMorph;
      uniform float uTime; uniform float uShear; uniform float uErosion;
      uniform vec4 uCarvePos[${carveN}]; uniform vec4 uCarveMeta[${carveN}];
      uniform vec2 uDeckY;
      uniform vec3 uWin[3];
      uniform float uHoleK;
      uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uTop; uniform vec3 uBelly; uniform float uGain; uniform float uFlash;
      uniform vec3 uCamFwd; uniform float uFrame; uniform float uCap; uniform int uCloudSteps;
      varying vec3 vWorld;
      float gLod = 0.0;
      #define NOISE(uv) ${isGL2 ? 'textureLod(uNoise, (uv), gLod)' : 'texture2D(uNoise, (uv))'}
      float ssf(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
      vec2 sliceOff(float q) { return vec2(fract(q * 0.618034) * 7.13, fract(q * 0.381966) * 5.71); }
      vec4 slice3(vec2 uv, float z) {
        float k = floor(z), f = z - k, w = f * f * (3.0 - 2.0 * f);
        vec4 m = mix(NOISE(uv + sliceOff(k)), NOISE(uv + sliceOff(k + 1.0)), w);
        return clamp(0.5 + (m - 0.5) * inversesqrt(1.0 - 2.0 * w + 2.0 * w * w), 0.0, 1.0);
      }
      ${volSampleGLSL}
      float cellOf(vec4 a) { return dot(a.gba, vec3(0.64, 0.265, 0.095)) - 0.485; }
      vec3 advect(vec3 p, float h) {
        vec2 wdir = length(uWind.xz) > 0.001 ? normalize(uWind.xz) : vec2(1.0, 0.0);
        p.xz += wdir * (h * h * uShear * 220.0);   // clean altitude shear only (no liquid ripple wobble)
        return p;
      }
      float smax(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(a, b, h) + k * h * (1.0 - h); }
      float deckDensity3D(vec3 p) {
        float h = (p.y - uDeckY.x) / uDeckY.y;
        if (h <= 0.0 || h >= 1.0) return 0.0;
        float hole = 1.0;
        if (uHoleK > 0.0) for (int i = 0; i < 3; i++) hole = min(hole, ssf(uWin[i].z - 700.0, uWin[i].z + 1400.0, length(p.xz - uWin[i].xy)));
        if (hole <= 0.0) return 0.0;
        vec3 q = advect(p, h);
        // Broad 2D weather map grounded in world xz.
        vec2 wUv = (q.xz + uWind.xz) / 14000.0;
        vec4 wx = volSample(vec3(wUv + vec2(uMorph * 0.006, 0.0), 0.19));
        vec4 wx2 = volSample(vec3(wUv * 2.4 + vec2(0.37, 0.61), 0.57));
        float wCov = clamp(wx.r * 0.72 + wx2.r * 0.28, 0.0, 1.0);
        float wType = clamp(wx.g * 0.68 + wx2.g * 0.32, 0.0, 1.0);
        float thr = uHoleK > 0.5 ? uThr - 0.16 : uThr - 0.08;
        float cov = ssf(thr, thr + 0.34, wCov);
        if (cov <= 0.005) return 0.0;
        // 3-scale isotropic 1:1:1 world-space cauliflower sculpting with multi-scale dome heights.
        vec3 sp = (q + vec3(uWind.x, 0.0, uWind.z)) / 1800.0;
        sp.y -= uTime * 0.008;   // slow upward thermal convection
        vec4 w1 = volSample(sp + vec3(0.31, 0.17, uMorph * 0.012));
        float wHeight = mix(0.24, 0.98, pow(wType, 1.65));
        float localTop = clamp(wHeight * (0.42 + 0.72 * w1.r) + (wx2.g - 0.5) * 0.26, 0.18, 0.98);
        float stratusTop = 0.20 + 0.10 * w1.r;
        if (h >= max(localTop, stratusTop)) return 0.0;
        float hFrac = clamp(h / localTop, 0.0, 1.0);
        // Steep vertical convective walls + tall domed tops (3-5x taller than lower stratus deck).
        float hGrad = ssf(0.0, 0.07, hFrac) * pow(clamp(1.0 - hFrac, 0.0, 1.0), 0.45);
        // Lower stratocumulus/stratus deck (h ~ 0.02..0.30): undulating sheet beneath towers.
        float stratusH = ssf(0.02, 0.075, h) * pow(clamp(1.0 - h / stratusTop, 0.0, 1.0), 0.70);
        float stratusCov = ssf(thr - 0.12, thr + 0.24, wCov);
        float towerMask = ssf(0.22, 0.62, wType);
        vec3 spDisplaced = sp + (w1.gba - 0.5) * 0.14 * hFrac;
        vec4 w2 = volSample(spDisplaced * 2.15 + vec3(0.19, 0.43, 0.07));
        vec4 w3 = volSample(spDisplaced * 4.1 + vec3(0.13, 0.41, uTime * 0.004));
        float macroW = dot(w1.gba, vec3(0.625, 0.25, 0.125));
        float medW = dot(w2.gba, vec3(0.625, 0.25, 0.125));
        float fineW = dot(w3.gba, vec3(0.625, 0.25, 0.125));
        // Broader pillowy cells in lower stratus; crisp multi-scale cauliflower lobes on upper domes (h > 0.25).
        float upperMask = ssf(0.20, 0.42, h);
        float stratusPuff = 0.72 * macroW + 0.22 * medW + 0.06 * fineW;
        float towerPuff = 0.46 * macroW + 0.34 * medW + 0.20 * fineW;
        float puff = mix(stratusPuff, towerPuff, upperMask);
        float stratusEnv = stratusCov * stratusH * 0.88;
        float towerEnv = h < localTop ? cov * hGrad * towerMask : 0.0;
        float env = smax(stratusEnv, towerEnv, 0.14);
        float coreGate = ssf(0.06, 0.28, env);
        float shape = ssf(0.14, 0.66, clamp(env * (0.58 + 0.92 * puff) - (1.0 - puff) * 0.32 * coreGate, 0.0, 1.0));
        if (shape <= 0.004) return 0.0;
        // Strictly surface-gated Worley erosion so interior density is never swiss-cheesed.
        float shellGate = 1.0 - ssf(0.42, 0.85, shape);
        float erode = (1.0 - (0.48 * medW + 0.52 * fineW)) * (0.16 + 0.16 * upperMask) * uErosion * shellGate * mix(0.22, 1.0, upperMask);
        float d = clamp(shape - erode, 0.0, 1.0);
        for (int i = 0; i < ${carveN}; i++) {
          if (uCarveMeta[i].x > 0.01) {
            float cd = length(p - uCarvePos[i].xyz);
            float r = uCarvePos[i].w * 1.3;
            if (cd < r) d -= ssf(r, uCarvePos[i].w * 0.35, cd) * uCarveMeta[i].x * 1.35;
          }
        }
        return clamp(d * 1.65, 0.0, 1.0) * hole;
      }
      float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (12.566 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
      void main() {
        #include <logdepthbuf_fragment>
        vec3 ro = cameraPosition, rd = normalize(vWorld - cameraPosition);
        float y0 = uDeckY.x, y1 = uDeckY.x + uDeckY.y;
        float t0, t1;
        if (abs(rd.y) < 1e-4) {
          if (ro.y < y0 || ro.y > y1) discard;
          t0 = 0.0; t1 = 30000.0;
        } else {
          float ta = (y0 - ro.y) / rd.y, tb = (y1 - ro.y) / rd.y;
          t0 = max(min(ta, tb), 0.0); t1 = min(max(ta, tb), 40000.0);
        }
        if (t1 <= t0) discard;
        float len = min(t1 - t0, 22000.0);
        const int STEPS_MAX = 80;
        int steps = clamp(uCloudSteps, 1, STEPS_MAX);
        const float GROW = 1.008;
        float stepL = len * (GROW - 1.0) / (pow(GROW, float(steps)) - 1.0);
        gLod = 0.0;
        float jit = volSample(vec3(rd.xz * 3.5 / (abs(rd.y) + 0.35) + vec2(0.13, 0.71), 0.37)).b;
        float t = t0 + min(stepL, 80.0) * (jit * 0.25);
        float tPrev = t0;
        bool inCloud = false;
        float T = 1.0, tHit = -1.0;
        vec3 col = vec3(0.0);
        float cosT = dot(rd, uSun);
        float phase = 0.14 + ${f(L.p1)} * hg(cosT, ${f(L.g1)}) + ${f(L.p2)} * hg(cosT, ${f(L.g2)}) + ${f(L.p3)} * hg(cosT, -0.32);
        vec3 sunL = uSun.y > -0.05 ? uSun : vec3(0.0, 1.0, 0.0);
        for (int i = 0; i < STEPS_MAX; i++) {
          if (i >= steps || t > t0 + len) break;
          vec3 p = ro + rd * t;
          gLod = clamp(log2(max(t, 1.0) / 4500.0), 0.0, 2.5);
          float near = smoothstep(${near0.toFixed(1)}, ${near1.toFixed(1)}, t) * (1.0 - smoothstep(16000.0, 21500.0, t));
          float d = deckDensity3D(p) * near;
          if (!inCloud && d > 0.005) {
            float lo = tPrev, hi = t;
            for (int b = 0; b < 3; b++) {
              float mid = 0.5 * (lo + hi);
              if (deckDensity3D(ro + rd * mid) * near > 0.005) hi = mid; else lo = mid;
            }
            t = hi;
            p = ro + rd * t;
            d = deckDensity3D(p) * near;
            inCloud = true;
          }
          if (d > 0.005) {
            if (tHit < 0.0) tHit = t;
            float tau = 0.0;
            if (T > 0.03) {
              float lodV = gLod;
              gLod = lodV + 0.3;
              tau += deckDensity3D(p + sunL * 35.0) * 40.0;
              tau += deckDensity3D(p + sunL * 95.0) * 75.0;
              gLod = lodV + 0.9;
              tau += deckDensity3D(p + sunL * 220.0) * 140.0;
              gLod = lodV + 1.5;
              tau += deckDensity3D(p + sunL * 480.0) * 240.0;
              gLod = lodV + 2.2;
              tau += deckDensity3D(p + sunL * 1000.0) * 390.0;
              tau += deckDensity3D(p + sunL * 1900.0) * 580.0;
              gLod = lodV;
            }
            tau *= ${L.tauScale.toFixed(3)};
            float powder = 1.0 - ${f(L.powder)} * exp(-d * 5.2);
            float powderMix = mix(1.0, powder, clamp(0.5 - 0.5 * cosT, 0.0, 1.0));
            float ms = ((0.406 + 0.103 * cosT) * exp(-0.32 * tau) + (0.221 + 0.02 * cosT) * exp(-0.094 * tau) + 0.034 * exp(-0.034 * tau)) * powderMix;
            float openSky = max(${f(L.openSkyFloor)}, exp(-(deckDensity3D(p + vec3(0.0, 220.0, 0.0)) * 0.9 + deckDensity3D(p + vec3(0.0, 680.0, 0.0)) * 1.1)));
            float shoulder = clamp(1.15 - tau * 0.09, ${f(L.shoulderMin)}, 1.15);
            float h = clamp((p.y - y0) / (y1 - y0), 0.0, 1.0);
            vec3 shadowTint = mix(uBelly * vec3(${f(L.shadowBellyMul[0])}, ${f(L.shadowBellyMul[1])}, ${f(L.shadowBellyMul[2])}), vec3(${f(L.shadowSlateCol[0])}, ${f(L.shadowSlateCol[1])}, ${f(L.shadowSlateCol[2])}), ${f(L.shadowSlateBlend)});
            vec3 amb = mix(shadowTint, uTop * vec3(${f(L.topAmbMul[0])}, ${f(L.topAmbMul[1])}, ${f(L.topAmbMul[2])}), clamp(h * 0.55 + 0.45 * openSky, 0.0, 1.0));
            vec3 S = amb * (${f(L.ambBase)} + ${f(L.ambSky)} * openSky) + uSunCol * ms * (0.16 + phase * ${f(L.phaseGain)}) * shoulder * ${f(L.sunScale)} + vec3(0.75, 0.8, 1.0) * uFlash * 0.6;
            float inStep = min(stepL * 0.45, 70.0);
            float a = 1.0 - exp(-d * 0.020 * inStep);
            col += T * a * S;
            T *= 1.0 - a;
            if (T < 0.02) break;
            tPrev = t;
            t += inStep;
          } else {
            inCloud = false;
            tPrev = t;
            t += stepL * 1.25;
          }
          stepL *= GROW;
        }
        // High-altitude wispy cirrus streaks above the cumulus deck (Refs #1, #2, #5).
        if (rd.y > 0.03 && ro.y < y1 + 3000.0 && T > 0.05) {
          float tc = (y1 + 3200.0 - ro.y) / rd.y;
          vec2 cuv = (ro.xz + rd.xz * tc + uWind.xz * 0.35) / 26000.0;
          float c1 = volSample(vec3(cuv * vec2(1.0, 3.4), 0.83)).r;
          float c2 = volSample(vec3(cuv * vec2(2.4, 5.2) + vec2(0.31, 0.17), 0.41)).g;
          float cir = ssf(0.54, 0.86, c1 * 0.72 + c2 * 0.28) * smoothstep(0.03, 0.16, rd.y) * 0.38;
          if (cir > 0.01) {
            vec3 cirCol = mix(uTop * 0.92, uSunCol * 1.16, clamp(0.4 + 0.6 * max(cosT, 0.0), 0.0, 1.0));
            col += T * cir * cirCol;
            T *= 1.0 - cir;
          }
        }
        float alpha = 1.0 - T;
        if (alpha < 0.005) discard;
        col *= uGain;
        float sunGlow = pow(max(cosT, 0.0), 10.0) * 0.05 * alpha;
        col += uSunCol * sunGlow;
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        if (lum > uCap) col *= uCap / lum;
        float bodyCap = min(uCap, 0.80);
        if (lum > bodyCap) col *= bodyCap / lum;
        float thinEdge = pow(clamp(T * alpha * 3.8, 0.0, 1.0), 1.85) * smoothstep(0.92, 0.32, alpha);
        float rimPhase = hg(cosT, ${f(L.gRim)}) * ${f(L.rimHgWeight)} + pow(max(cosT, 0.0), ${L.rimPowExp.toFixed(1)}) * ${f(L.rimPowWeight)};
        col += min(uSunCol * rimPhase * thinEdge * clamp(uGain, 0.0, 1.18) * smoothstep(-0.08, 0.06, uSun.y), vec3(${f(L.rimClamp)}));
        float lum2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float finalCap = min(uCap, 0.94);
        if (lum2 > finalCap) col *= finalCap / lum2;
        float dist = tHit > 0.0 ? tHit : t0;
        #ifdef USE_FOG
          float baseH = clamp((ro.y + rd.y * dist - y0) / max(y1 - y0, 1.0), 0.0, 1.0);
          float baseLift = 1.0 + ${f(L.fogBaseBoost)} * (1.0 - baseH);
          float af = 1.0 - exp(-fogDensity * fogDensity * dist * dist * ${f(L.fogScale)} * baseLift);
          col = mix(col, fogColor, clamp(af, 0.0, 1.0));
        #endif
        alpha *= 1.0 - smoothstep(26000.0, 38000.0, dist);
        if (ro.y > y1) alpha *= smoothstep(0.004, 0.025, -rd.y);
        else if (ro.y < y0) alpha *= smoothstep(0.008, 0.045, rd.y);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`;
}

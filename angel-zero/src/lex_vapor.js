// @ts-check
// ANGELS ZERO — Over-wing LEX vortex condensation & wingtip vapor controller.
//
// Design evaluation:
// - Option A (implemented): Attached dual-wing curved volumetric ribbon meshes
//   (2 draw calls total, 1 per wing) with animated 3-octave FBM noise and an
//   integrated inboard helical vortex-core shader. Continuous smooth sheets,
//   zero dotted sprite artifacts, zero per-frame CPU uploads, -2 draw calls
//   vs. separate shell + vortex-cone pairs.
// - Option B (rejected): Dense soft-alpha point sprites (dotted silhouettes,
//   higher pixel overdraw, per-frame buffer uploads).

const FT = 0.3048;
const RAD2DEG = 57.29577951308232;

/**
 * @typedef {{ xIn: number, xOut: number, leZIn: number, leZSpan: number, teZIn: number, teZSpan: number, yBase: number, yDrop: number, archBase: number, archInboard: number, vortexX: number, vortexWidth: number }} VaporProfile
 * @typedef {{ gLoad?: number, alpha?: number, speed?: number, altM?: number, rollRate?: number, highG?: boolean, coverage?: number, rain?: number, inCloud?: number, cloudVortexT?: number, machVaporSurge?: number, visible?: boolean, forceVapor?: boolean }} VaporFlightInput
 * @typedef {{ wingtip: number, lex: number, shell: number, humid: number }} VaporTargets
 */

/** @type {Record<string, VaporProfile>} */
export const AIRCRAFT_VAPOR_PROFILES = {
  // F-22A: chine leading-edge extension into low-set diamond wing.
  F22A: { xIn: 1.18, xOut: 5.10, leZIn: -3.55, leZSpan: 3.75, teZIn: 2.15, teZSpan: 1.45, yBase: -0.90, yDrop: 0.19, archBase: 0.26, archInboard: 0.22, vortexX: 0.14, vortexWidth: 0.18 },
  // F-15C: shoulder strake & wing root fallback.
  F15C: { xIn: 1.25, xOut: 4.35, leZIn: -2.30, leZSpan: 3.20, teZIn: 2.90, teZSpan: 1.10, yBase: -0.18, yDrop: 0.18, archBase: 0.28, archInboard: 0.18, vortexX: 0.12, vortexWidth: 0.16 },
};

/** @param {number} x */
function finiteOrZero(x) { return Number.isFinite(x) ? x : 0; }
/** @param {number} v @param {number} lo @param {number} hi */
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

/**
 * Cubic smoothstep matching GLSL & THREE.MathUtils.smoothstep.
 * @param {number} x @param {number} edge0 @param {number} edge1
 */
export function smoothstep(x, edge0, edge1) {
  if (x <= edge0) return 0;
  if (x >= edge1) return 1;
  const t = (x - edge0) / (edge1 - edge0);
  return t * t * (3 - 2 * t);
}

/**
 * Resolve aircraft geometry profile with safe fallback for non-F-22A types.
 * @param {boolean} isF22 @param {string} [aircraft] @returns {VaporProfile}
 */
export function getVaporProfile(isF22, aircraft) {
  if (aircraft && AIRCRAFT_VAPOR_PROFILES[aircraft]) return AIRCRAFT_VAPOR_PROFILES[aircraft];
  return isF22 ? AIRCRAFT_VAPOR_PROFILES.F22A : AIRCRAFT_VAPOR_PROFILES.F15C;
}

/**
 * Compute target condensation intensities from AoA, G-load, airspeed, and altitude humidity.
 * Writes into `out` when provided to avoid per-frame allocations.
 * @param {VaporFlightInput} input @param {boolean} [forceVapor] @param {VaporTargets} [out] @returns {VaporTargets}
 */
export function computeVaporTargets(input, forceVapor = false, out) {
  const res = out || { wingtip: 0, lex: 0, shell: 0, humid: 0 };
  if (input.visible === false) {
    res.wingtip = 0; res.lex = 0; res.shell = 0; res.humid = 0;
    return res;
  }

  const gLoad = finiteOrZero(input.gLoad ?? 1);
  const aoaDeg = Math.abs(finiteOrZero(input.alpha ?? 0)) * RAD2DEG;
  const speed = Math.max(0, finiteOrZero(input.speed ?? 0));
  const kts = speed * 1.94384;
  const altM = Math.max(0, finiteOrZero(input.altM ?? 0));
  const altFt = altM / FT;
  const rollRate = Math.abs(finiteOrZero(input.rollRate ?? 0));
  const coverage = clamp(finiteOrZero(input.coverage ?? 0), 0, 1);
  const rain = clamp(finiteOrZero(input.rain ?? 0), 0, 1);
  const inCloud = finiteOrZero(input.inCloud ?? 0);
  const cloudVortexT = clamp(finiteOrZero(input.cloudVortexT ?? 0), 0, 1);
  const machVaporSurge = clamp(finiteOrZero(input.machVaporSurge ?? 0), 0, 1);
  const highG = !!input.highG;

  const humid = Math.max(smoothstep(coverage, 0.6, 1.0), rain, inCloud > 0.25 ? 1 : 0);
  const dry = 1 - smoothstep(altFt, 18000, 26000);
  const rhoRatio = Math.exp(-altM / 8500);

  // Wingtip vortex condensation: brisk pulls/banks above 160 kt; dries above 22,000 ft.
  const pull = Math.max(smoothstep(gLoad, 2.0, 5.5), smoothstep(aoaDeg, 7.5, 15.0), 0.6 * smoothstep(rollRate, 1.2, 2.6));
  let wingtip = Math.min(1, Math.max(pull * (0.72 + 0.28 * (highG ? 1 : 0)), cloudVortexT * 0.85))
    * smoothstep(kts, 160, 200) * (1 + 0.4 * humid) * (0.25 + 0.75 * dry);

  // LEX vortex core: > 4.8 G or AoA > 14 deg, thick air or transonic surge.
  let lex = Math.max(smoothstep(gLoad, 4.8, 7.5), smoothstep(aoaDeg, 14.0, 24.0))
    * smoothstep(kts, 140, 190) * (1 + 0.4 * humid) * (1 - smoothstep(altFt, 14000, 20000));
  lex = Math.max(lex, machVaporSurge * 0.75, smoothstep(gLoad, 5.5, 8.0) * (1 - smoothstep(altFt, 9000, 12000)) * smoothstep(kts, 140, 190));

  // Over-wing condensation sheet: builds over low-pressure inner wing + chine.
  const gTrig = Math.max(smoothstep(gLoad, 4.8, 8.0), smoothstep(aoaDeg, 14.0, 26.0)) + (highG && gLoad > 4.8 ? 0.25 : 0);
  const baseShell = Math.min(1, gTrig) * (1 - smoothstep(altFt, 10000, 12000))
    * (0.55 + 0.45 * rhoRatio) * smoothstep(speed, 110, 190) * (1 + 0.35 * humid);
  let shell = Math.max(baseShell, machVaporSurge * 0.85);

  if (aoaDeg > 35 || forceVapor || input.forceVapor) {
    wingtip = 1; lex = 1; shell = 1;
  }

  res.wingtip = clamp(wingtip, 0, 1);
  res.lex = clamp(lex, 0, 1);
  res.shell = clamp(shell, 0, 1);
  res.humid = clamp(humid, 0, 1);
  return res;
}

export const LEX_VAPOR_VERTEX_SHADER = `#include <common>
#include <logdepthbuf_pars_vertex>
#include <fog_pars_vertex>
uniform float uAoA;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main() {
  vUv = uv;
  vec3 p = position;
  p.y += sin(uv.y * 3.14159265) * (1.0 - uv.x * 0.65) * (0.04 + 0.14 * clamp(uAoA, 0.0, 1.0));
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  vN = normalize(normalMatrix * normal); vV = -mvPosition.xyz;
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;

export const LEX_VAPOR_FRAGMENT_SHADER = `#include <logdepthbuf_pars_fragment>
#include <fog_pars_fragment>
uniform float uTime; uniform float uLevel; uniform float uLex; uniform vec3 uCol;
uniform float uVortexX; uniform float uVortexW;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;

float vh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(vh(i), vh(i + vec2(1.0, 0.0)), f.x), mix(vh(i + vec2(0.0, 1.0)), vh(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = vn(p) * 0.56;
  p = p * 2.07 + vec2(4.1, 1.7); s += vn(p) * 0.29;
  p = p * 2.13 + vec2(-2.3, 3.5); return s + vn(p) * 0.15;
}
void main() {
  #include <logdepthbuf_fragment>
  float flow = uTime * (2.6 + 2.1 * max(uLevel, uLex));
  float noise = fbm(vec2(vUv.x * 5.2 + sin(vUv.y * 6.0 - flow * 0.5) * 0.18, vUv.y * 4.4 - flow));
  float edge = smoothstep(0.0, 0.20, vUv.x) * (1.0 - smoothstep(0.76, 1.0, vUv.x))
    * smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.46, 1.0, vUv.y));
  float chord = 1.0 - smoothstep(0.24 + uLevel * 0.74, 1.0, vUv.y);
  float sheetA = uLevel * edge * chord * (0.34 + 0.88 * noise) * 0.74;
  float dx = (vUv.x - uVortexX) / max(0.05, uVortexW);
  float coreBand = exp(-dx * dx * 2.2);
  float coreAlong = smoothstep(0.0, 0.10, vUv.y) * (1.0 - smoothstep(0.40 + 0.45 * uLex, 1.0, vUv.y));
  float swirl = 0.5 + 0.5 * sin(vUv.y * 26.0 - flow * 2.4 + dx * 4.2 + noise * 2.6);
  float coreA = uLex * coreBand * coreAlong * (0.35 + 0.65 * swirl) * 0.62;
  float facing = pow(abs(dot(normalize(vN), normalize(vV))), 0.8);
  float a = max(sheetA, coreA) * (0.52 + 0.48 * facing);
  if (a < 0.004) discard;
  gl_FragColor = vec4(uCol * (0.90 + 0.18 * noise + 0.08 * coreBand * uLex), clamp(a, 0.0, 0.82));
  #include <fog_fragment>
}`;

/**
 * Build curved volumetric LEX/over-wing ribbon geometry for one wing side.
 * @param {any} THREE @param {number} sgn @param {VaporProfile} profile
 */
export function buildLexRibbonGeometry(THREE, sgn, profile) {
  const nx = 16, nz = 12, pos = [], uvs = [], idx = [];
  for (let j = 0; j <= nz; j++) {
    const v = j / nz;
    for (let i = 0; i <= nx; i++) {
      const u = i / nx;
      const x = sgn * (profile.xIn + (profile.xOut - profile.xIn) * u);
      const leZ = profile.leZIn + u * profile.leZSpan;
      const teZ = profile.teZIn + u * profile.teZSpan;
      const z = leZ + (teZ - leZ) * v;
      const y = profile.yBase - u * profile.yDrop + Math.sin(v * Math.PI) * (profile.archBase + profile.archInboard * (1 - u));
      pos.push(x, y, z); uvs.push(u, v);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + (nx + 1), d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create the dual-wing attached LEX condensation & vortex vapor subsystem.
 * @param {any} THREE @param {{ jet: any, isF22?: boolean, aircraft?: string, forceVapor?: boolean }} opts
 */
export function createLexVapor(THREE, opts) {
  const profile = getVaporProfile(!!opts.isF22, opts.aircraft);
  const forceVapor = !!opts.forceVapor;
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uLevel: { value: 0 }, uLex: { value: 0 }, uAoA: { value: 0 },
      uCol: { value: new THREE.Color(1, 1, 1) }, uVortexX: { value: profile.vortexX }, uVortexW: { value: profile.vortexWidth },
    }]),
    vertexShader: LEX_VAPOR_VERTEX_SHADER,
    fragmentShader: LEX_VAPOR_FRAGMENT_SHADER,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
  });

  const geoL = buildLexRibbonGeometry(THREE, -1, profile);
  const geoR = buildLexRibbonGeometry(THREE, 1, profile);
  const meshL = new THREE.Mesh(geoL, material);
  const meshR = new THREE.Mesh(geoR, material);
  meshL.frustumCulled = meshR.frustumCulled = false;
  meshL.renderOrder = meshR.renderOrder = 4;
  meshL.visible = meshR.visible = false;
  opts.jet.add(meshL, meshR);

  // Pre-allocated scratch structs (zero per-frame heap allocations in update).
  /** @type {VaporTargets} */
  const _targets = { wingtip: 0, lex: 0, shell: 0, humid: 0 };
  const _state = { wingtip: 0, lex: 0, shell: 0, humid: 0 };

  /**
   * @param {VaporFlightInput} input @param {number} now @param {number} dt @param {any} vaporTint
   */
  function update(input, now, dt, vaporTint) {
    const safeDt = Math.max(0, Math.min(0.25, finiteOrZero(dt)));
    computeVaporTargets(input, forceVapor, _targets);
    _state.wingtip += (_targets.wingtip - _state.wingtip) * Math.min(1, safeDt * (_targets.wingtip > _state.wingtip ? 6.0 : 2.5));
    _state.lex += (_targets.lex - _state.lex) * Math.min(1, safeDt * (_targets.lex > _state.lex ? 6.0 : 2.5));
    _state.shell += (_targets.shell - _state.shell) * Math.min(1, safeDt * (_targets.shell > _state.shell ? 6.0 : 2.2));
    _state.humid = _targets.humid;

    const show = input.visible !== false && (_state.shell >= 0.008 || _state.lex >= 0.01);
    meshL.visible = meshR.visible = show;
    if (show) {
      const u = material.uniforms;
      u.uTime.value = now; u.uLevel.value = _state.shell; u.uLex.value = _state.lex;
      u.uAoA.value = clamp(Math.abs(finiteOrZero(input.alpha ?? 0)) * RAD2DEG / 35, 0, 1);
      if (vaporTint) u.uCol.value.copy(vaporTint);
    }
    return _state;
  }

  function reset() {
    _state.wingtip = 0; _state.lex = 0; _state.shell = 0; _state.humid = 0;
    meshL.visible = meshR.visible = false;
  }
  function dispose() { geoL.dispose(); geoR.dispose(); material.dispose(); }

  return {
    update, reset, dispose,
    meshes: [meshL, meshR], material, profile,
    get vaporLevel() { return _state.shell; },
    get lexLevel() { return _state.lex; },
    get wingtipLevel() { return _state.wingtip; },
    get visible() { return meshL.visible; },
    get drawCalls() { return meshL.visible ? 2 : 0; },
  };
}

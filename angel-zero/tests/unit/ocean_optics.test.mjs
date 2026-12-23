import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { createOcean } from '../../src/ocean.js';
import { getOceanPreset } from '../../src/ocean_spectrum.js';

const oceanSrc = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '../../src/ocean.js'),
  'utf8'
);

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const srgbToLin = v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const hexToLin = h => [
  srgbToLin(((h >> 16) & 255) / 255),
  srgbToLin(((h >> 8) & 255) / 255),
  srgbToLin((h & 255) / 255)
];
const vnorm = v => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const reflect = (I, N) => {
  const d = 2 * dot(N, I);
  return [I[0] - d * N[0], I[1] - d * N[1], I[2] - d * N[2]];
};

function extractOpticsConstants() {
  const uDeepM = oceanSrc.match(/uDeep:\s*\{\s*value:\s*new THREE\.Color\((0x[0-9a-fA-F]+)\)\s*\}/);
  assert.ok(uDeepM, 'default uDeep hex found');
  const tintM = oceanSrc.match(/vec3 navyDeep = uDeep \* vec3\(([\d.]+),\s*([\d.]+),\s*([\d.]+)\);/);
  assert.ok(tintM, 'navyDeep tint found');
  const troughM = oceanSrc.match(/vec3 calmTrough = navyDeep \* ([\d.]+) \+ vec3\(([\d.]+),\s*([\d.]+),\s*([\d.]+)\);/);
  assert.ok(troughM, 'calmTrough curve found');
  const fresM = oceanSrc.match(/float fres = \(([\d.]+) \+ ([\d.]+) \* pow\(1\.0 - NdV,\s*([\d.]+)\)\)/);
  assert.ok(fresM, 'Schlick fresnel curve found');
  const reflScaleM = oceanSrc.match(/float reflMix = clamp\(fres \* ([\d.]+) \+ nearObjRefl/);
  assert.ok(reflScaleM, 'reflMix scale found');
  const maxReflM = oceanSrc.match(/float maxRefl = mix\(([\d.]+),\s*([\d.]+),\s*smoothstep\(0\.05,\s*0\.25,\s*L\.y\)\);/);
  assert.ok(maxReflM, 'maxRefl bounds found');
  const glitM = oceanSrc.match(/float glitterRaw = clamp\(uGlitter,\s*0\.0,\s*([\d.]+)\);/);
  assert.ok(glitM, 'glitter clamp found');
  return {
    defaultDeep: Number(uDeepM[1]),
    navyTint: [Number(tintM[1]), Number(tintM[2]), Number(tintM[3])],
    troughScale: Number(troughM[1]),
    troughBias: [Number(troughM[2]), Number(troughM[3]), Number(troughM[4])],
    f0: Number(fresM[1]),
    f1: Number(fresM[2]),
    fExp: Number(fresM[3]),
    reflScale: Number(reflScaleM[1]),
    maxReflLow: Number(maxReflM[1]),
    maxReflHigh: Number(maxReflM[2]),
    glitterCap: Number(glitM[1])
  };
}

function makeFakeDocument() {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement() {
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
            putImageData() {}
          };
        }
      };
    }
  };
  return () => {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  };
}

test('ocean_optics: shader preserves all 4 logdepthbuf chunks and bakeDetail allowlist', () => {
  for (const chunk of ['logdepthbuf_pars_vertex', 'logdepthbuf_vertex', 'logdepthbuf_pars_fragment', 'logdepthbuf_fragment']) {
    assert.ok(oceanSrc.includes(`#include <${chunk}>`), `missing #include <${chunk}>`);
  }
  assert.ok(oceanSrc.includes('function bakeDetail(') && oceanSrc.includes('const mat = new THREE.ShaderMaterial('), 'bakeDetail ShaderMaterial contract preserved');
});

test('ocean_optics: deep-navy trough albedo keeps B > G > R across all theatre presets', () => {
  const c = extractOpticsConstants();
  assert.equal(c.defaultDeep, 0x09192b, 'default uDeep deepened to 0x09192b');
  const keys = [null, 'archipelago', 'strait', 'gorge', 'manhattan'];
  for (const key of keys) {
    const hex = key === null ? c.defaultDeep : getOceanPreset(key).deep;
    const lin = hexToLin(hex);
    const trough = lin.map((v, i) => v * c.navyTint[i] * c.troughScale + c.troughBias[i]);
    assert.ok(
      trough[2] > trough[1] && trough[1] > trough[0],
      `preset ${key ?? 'default'} trough must be navy (B > G > R), got ${trough.map(x => x.toFixed(5))}`
    );
    const lum = 0.2126 * trough[0] + 0.7152 * trough[1] + 0.0722 * trough[2];
    assert.ok(lum < 0.01, `preset ${key ?? 'default'} trough luminance too bright: ${lum}`);
  }
});

test('ocean_optics: Schlick Fresnel stays dark steep (<0.05) and climbs >= 2.8x at grazing horizon', () => {
  const c = extractOpticsConstants();
  assert.ok(Math.abs(c.f0 - 0.022) <= 0.006, `F0=${c.f0} should be physical water ~0.022`);
  assert.ok(Math.abs((c.f0 + c.f1) - 1.0) < 1e-6, 'Schlick weights must sum to 1');
  assert.ok(c.fExp >= 4.5 && c.fExp <= 5.2, `Fresnel exponent=${c.fExp}`);
  assert.ok(c.maxReflLow >= 0.65 && c.maxReflHigh >= 0.78, `grazing ceiling too low: ${c.maxReflLow}..${c.maxReflHigh}`);

  const evalRefl = (ndv, dist, ly = 0.22) => {
    const f = c.f0 + c.f1 * Math.pow(1 - ndv, c.fExp);
    const cap = mix(mix(c.maxReflLow, c.maxReflHigh, smoothstep(0.05, 0.25, ly)), 0.82, smoothstep(5000, 24000, dist));
    return clamp(f * c.reflScale, 0, cap);
  };
  const steep = evalRefl(0.80, 800);
  const steepEdge = evalRefl(0.65, 800);
  const mid = evalRefl(0.35, 3500);
  const grazing = evalRefl(0.14, 12000);
  assert.ok(steep < 0.05 && steepEdge < 0.05, `steep reflMix must stay < 0.05 (got ${steep}, ${steepEdge})`);
  assert.ok(steep < mid && mid < grazing, 'Fresnel reflection must rise monotonically toward horizon');
  assert.ok(grazing / steep >= 2.8, `grazing/steep ratio ${grazing / steep} < 2.8x`);
});

test('ocean_optics: glitter cap unclipped for GOLDEN_HOUR (uGlitter=2.75) with broken crest contrast >= 3.5x', () => {
  const c = extractOpticsConstants();
  assert.ok(c.glitterCap >= 2.75, `uGlitter clamp ${c.glitterCap} clips GOLDEN_HOUR`);

  function evalSpec({ ndv, dist, hgt, vWaveH, sunElevDeg, uGlitter, chop = 0.1 }) {
    const el = sunElevDeg * Math.PI / 180;
    const L = [0, Math.sin(el), Math.cos(el)];
    const V = [0, ndv, -Math.sqrt(Math.max(0, 1 - ndv * ndv))];
    const N = vnorm([0, 1.0, hgt > 0.3 ? 0.10 : -0.10]);
    const NdL = Math.max(dot(N, L), 0);
    const R0 = reflect([-V[0], -V[1], -V[2]], N);
    const R = [R0[0], Math.abs(R0[1]) + 0.002, R0[2]];
    const waveLit = smoothstep(-0.45, 0.95, mix(hgt, vWaveH, 0.45));
    const hk = smoothstep(0.15, 1.25, mix(hgt, vWaveH, 0.55));
    const H = vnorm([L[0] + V[0], L[1] + V[1], L[2] + V[2]]);
    const NdH = Math.max(dot(N, H), 0);
    const rl = Math.max(dot(R, L), 0);
    const lowSun = 1.0 - smoothstep(0.10, 0.48, L[1]);
    const widen = smoothstep(500, 24000, dist);
    const a = clamp(0.028 + 0.140 * chop + widen * 0.13, 0.028, 0.36);
    const a2 = a * a, d = NdH * NdH * (a2 - 1) + 1;
    const ggxD = a2 / (Math.PI * d * d + 1e-5);
    const pathReach = 1.0 - smoothstep(mix(12000, 25000, lowSun), mix(18000, 30000, lowSun), dist);
    const ridgeMod = 0.9;
    const slopeGate = smoothstep(0.06, 0.48, NdL + 0.16 * waveLit);
    const crestMask = Math.pow(hk, 1.65) * (0.35 + 0.65 * slopeGate) * mix(0.45, 1.35, ridgeMod);
    const crestBreak = mix(mix(0.025, 1.48, crestMask), 0.72, smoothstep(6500, 22000, dist));
    const coreLobe = ggxD * 0.24 * crestBreak * mix(0.35, 1.0, pathReach);
    const colExp = mix(54.0, 32.0, lowSun);
    const pathLobe = Math.pow(rl, colExp) * mix(0.20, 0.52, lowSun) * pathReach * crestBreak;
    const glitterRaw = clamp(uGlitter, 0, c.glitterCap);
    const glitterGain = glitterRaw * mix(0.88, 0.62, clamp((glitterRaw - 1.3) / 1.5, 0, 1));
    const s = (coreLobe + pathLobe) * 2.15 * glitterGain;
    return s / (1 + s * 0.55);
  }

  const crest = evalSpec({ ndv: 0.18, dist: 2500, hgt: 0.9, vWaveH: 0.85, sunElevDeg: 10, uGlitter: 2.75 });
  const trough = evalSpec({ ndv: 0.18, dist: 2500, hgt: -0.6, vWaveH: -0.5, sunElevDeg: 10, uGlitter: 2.75 });
  assert.ok(crest / Math.max(trough, 1e-5) >= 3.5, `crest/trough contrast ${crest / trough} < 3.5x`);

  const golden24km = evalSpec({ ndv: 0.17, dist: 24000, hgt: 0.6, vWaveH: 0.6, sunElevDeg: 10, uGlitter: 2.75 });
  const day24km = evalSpec({ ndv: 0.45, dist: 24000, hgt: 0.6, vWaveH: 0.6, sunElevDeg: 28, uGlitter: 1.2 });
  assert.ok(golden24km > day24km * 1.5, `golden-hour 24km path (${golden24km}) must clearly exceed daylight (${day24km})`);
  assert.ok(oceanSrc.includes('crestBreak') && oceanSrc.includes('pathReach') && oceanSrc.includes('n2Foot'));
  assert.ok(oceanSrc.includes('skyCool') && oceanSrc.includes('spec / (1.0 + spec * 0.55)'));
});

test('ocean_optics: createOcean runtime followOcean/waveHeight/waveNormal remain finite', () => {
  const restoreDoc = makeFakeDocument();
  try {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 1, 100000);
    camera.position.set(120, 45, -340);
    camera.updateMatrixWorld();
    const api = createOcean(THREE, {
      scene,
      camera,
      renderer: null,
      createNoise2D: () => (x, y) => Math.sin(x * 0.7 + y * 1.3) * 0.5,
      fbm: (n, x, y) => n(x, y),
      buildDepthTexture: () => new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1),
      terrainCenter: new THREE.Vector2(0, 0),
      terrainSize: 40000,
      sunDir: new THREE.Vector3(0, 0.17, 0.98).normalize(),
      fogColor: new THREE.Color(0x8899aa),
      fogDensity: 0.00002
    });
    assert.equal(api.oceanUniforms.uDeep.value.getHex(), 0x09192b);
    const nOut = new THREE.Vector3();
    for (let i = 0; i < 6; i++) {
      api.oceanUniforms.uTime.value = i * 0.05;
      api.followOcean();
      const h = api.waveHeight(120 + i * 17, -340 + i * 29);
      const n = api.waveNormal(120 + i * 17, -340 + i * 29, nOut);
      assert.ok(Number.isFinite(h), `waveHeight non-finite at frame ${i}: ${h}`);
      assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.z), `waveNormal non-finite at frame ${i}`);
      assert.ok(Math.abs(n.length() - 1) < 1e-4, `waveNormal not unit length: ${n.length()}`);
    }
    api.dispose();
  } finally {
    restoreDoc();
  }
});

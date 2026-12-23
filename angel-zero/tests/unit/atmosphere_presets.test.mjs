import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { PRESETS, createAtmosphere } from '../../src/atmosphere.js';
import { createStormFX } from '../../src/stormfx.js';

const srgbToLinear = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const hexToRgb = hex => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
const relLum = hex => {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
};
const rbBalance = hex => {
  const [r, , b] = hexToRgb(hex);
  return r - b;
};

function stubCanvasGlobals() {
  const origDoc = globalThis.document;
  const gradStub = { addColorStop() {} };
  const ctxStub = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalCompositeOperation: 'source-over',
    createRadialGradient: () => gradStub,
    createLinearGradient: () => gradStub,
    fillRect() {},
    beginPath() {},
    arc() {},
    moveTo() {},
    lineTo() {},
    stroke() {}
  };
  globalThis.document = {
    createElement: tag => {
      if (tag === 'canvas') return { width: 0, height: 0, getContext: () => ctxStub };
      return {};
    }
  };
  return () => {
    globalThis.document = origDoc;
  };
}

function makeEnv() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 1, 50000);
  camera.position.set(0, 1200, 0);
  const sunDir = new THREE.Vector3(0, 1, 0);
  return {
    scene,
    camera,
    sunDir,
    fogDensity: 0.00012,
    terrainHeight: () => 0
  };
}

test('DAYLIGHT, CLOUD_SEA, and GOLDEN_HOUR show warm-top vs cool-belly separation and valid RAM env bounds', () => {
  for (const name of ['DAYLIGHT', 'CLOUD_SEA', 'GOLDEN_HOUR']) {
    const p = PRESETS[name];
    assert.ok(p.env >= 1.05 && p.env <= 1.25, `${name}.env (${p.env}) must stay in [1.05, 1.25]`);
    const topRB = rbBalance(p.cloudTop);
    const bellyRB = rbBalance(p.cloudBelly);
    assert.ok(topRB > bellyRB, `${name}: cloudTop R-B (${topRB.toFixed(3)}) must be warmer than cloudBelly (${bellyRB.toFixed(3)})`);
    const ratio = relLum(p.cloudBelly) / relLum(p.cloudTop);
    assert.ok(ratio > 0.03 && ratio < 0.24, `${name}: belly/top linear luminance ratio (${ratio.toFixed(3)}) out of range`);
  }
  assert.ok(rbBalance(PRESETS.GOLDEN_HOUR.cloudTop) - rbBalance(PRESETS.GOLDEN_HOUR.cloudBelly) > 0.38,
    'GOLDEN_HOUR must have strong warm-amber vs cool-slate separation');
  assert.equal(PRESETS.DAYLIGHT.shafts, 0.28);
  assert.equal(PRESETS.CLOUD_SEA.shafts, 0.34);
  assert.equal(PRESETS.GOLDEN_HOUR.shafts, 0.55);
  assert.equal(PRESETS.CLOUD_SEA.exact, 1);
});

test('NIGHT, DUSK, STORM, and STORM_OPS presets remain intact', () => {
  assert.equal(PRESETS.NIGHT.horizon, 0x0c172b);
  assert.equal(PRESETS.NIGHT.zenith, 0x040812);
  assert.equal(PRESETS.NIGHT.moon, true);
  assert.equal(PRESETS.NIGHT.env, 0.12);

  assert.equal(PRESETS.DUSK.horizon, 0xd95b43);
  assert.equal(PRESETS.DUSK.zenith, 0x0d152b);
  assert.equal(PRESETS.DUSK.env, 0.35);

  assert.equal(PRESETS.STORM.horizon, 0x4a525a);
  assert.equal(PRESETS.STORM.cloudTop, 0x4a525a);
  assert.equal(PRESETS.STORM.exact, 1);

  assert.equal(PRESETS.STORM_OPS.horizon, 0x2b333d);
  assert.equal(PRESETS.STORM_OPS.moon, true);
  assert.equal(PRESETS.STORM_OPS.shafts, 1);
  assert.equal(PRESETS.STORM_OPS.exact, 1);
});

test('createAtmosphere deterministic DAYLIGHT sun is forward-left while randomize rolls full 360 azimuths', () => {
  const restore = stubCanvasGlobals();
  try {
    const env = makeEnv();
    const atm = createAtmosphere(THREE, env);
    let lastRayArgs = null;
    atm.bind({
      setSkyRays: (...args) => { lastRayArgs = args; }
    });

    atm.applyTimeOfDay('DAYLIGHT', { instant: true });
    assert.equal(atm.active.az, 338);
    assert.ok(atm.current.skyDir.z < 0, `DAYLIGHT skyDir.z (${atm.current.skyDir.z}) must be in forward hemisphere (< 0)`);
    assert.ok(atm.current.skyDir.x < 0, 'DAYLIGHT default azimuth 338 sits forward-left');

    env.camera.lookAt(0, 1200, -1000);
    env.camera.updateMatrixWorld();
    atm.update(0.016, 0, false);
    assert.ok(lastRayArgs && lastRayArgs[2] > 0, 'DAYLIGHT forward sun should emit non-zero sky rays');
    assert.ok(lastRayArgs[7] >= 0.72, 'DAYLIGHT rayThresh stays safe against whiteout');

    const azimuths = [];
    for (let i = 0; i < 40; i++) {
      const a = atm.randomize({ instant: true });
      azimuths.push(a.az);
    }
    const spread = Math.max(...azimuths) - Math.min(...azimuths);
    assert.ok(spread > 180, `randomize() azimuth spread (${spread.toFixed(1)} deg) must span > 180 deg`);
  } finally {
    restore();
  }
});

test('createStormFX renders feathered daytime/overcast beams and hides cleanly when off or sun below horizon', () => {
  const env = makeEnv();
  const fx = createStormFX(THREE, env);
  assert.ok(fx.meshes.length >= 4 && fx.meshes.length <= 5, 'expected 4-5 pre-allocated shaft meshes');
  const sunUp = new THREE.Vector3(-0.3, 0.35, -0.88).normalize();
  const sunDown = new THREE.Vector3(-0.3, -0.1, -0.95).normalize();

  // Off when shafts === 0
  fx.setStrength(0, 0.12, 0xffd9a8);
  fx.update(10, sunUp);
  assert.equal(fx.visibleCount, 0);

  // Visible across DAYLIGHT..GOLDEN_HOUR and overcast 0..0.5, below bloom threshold (0.88)
  const peakAt = (shafts, oc) => {
    fx.setStrength(shafts, oc, 0xffd9a8);
    fx.update(20, sunUp);
    assert.equal(fx.visibleCount, fx.meshes.length, `shafts=${shafts} oc=${oc} should be visible`);
    const uK = fx.meshes[0].material.uniforms.uK.value;
    assert.ok(uK > 0 && uK < 0.88, `uK (${uK}) must be positive and below bloom threshold`);
    return uK;
  };

  const pDayClear = peakAt(0.28, 0.0);
  const pDayBroken = peakAt(0.28, 0.12);
  const pCloudSea = peakAt(0.34, 0.12);
  const pStormMid = peakAt(1.0, 0.5);
  const pStormHeavy = peakAt(1.0, 0.9);

  assert.ok(pDayBroken > pDayClear, 'moderate broken-cloud overcast boosts crepuscular scatter over clear sky');
  assert.ok(pCloudSea > pDayBroken, 'CLOUD_SEA (0.34) shafts are stronger than DAYLIGHT (0.28)');
  assert.ok(pStormMid > pStormHeavy * 3, 'heavy rain overcast (0.9) smoothly attenuates shafts');

  // Hidden when sun is below horizon
  fx.setStrength(0.55, 0.12, 0xffd9a8);
  fx.update(10, sunDown);
  assert.equal(fx.visibleCount, 0);
});

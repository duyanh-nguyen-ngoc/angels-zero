import test from 'node:test';
import assert from 'node:assert/strict';
import { generateCloudVolumeData, buildCloudDeckFragmentGLSL, VOL_SIZE } from '../../src/cloud_volume.js';

const at = (d, size, x, y, z, c) => d[(((z * size) + y) * size + x) * 4 + c];

test('generateCloudVolumeData is deterministic with exact byte length', () => {
  const a = generateCloudVolumeData(16, 1337);
  const b = generateCloudVolumeData(16, 1337);
  assert.equal(a.length, 16 * 16 * 16 * 4);
  assert.ok(a.every((v, i) => v === b[i]), 'seeded volume must be deterministic');
  const other = generateCloudVolumeData(16, 42);
  assert.ok(other.some((v, i) => v !== a[i]), 'different seed should differ');
});

test('all 4 channels have meaningful contrast and valid range', () => {
  const d = generateCloudVolumeData(32, 1337);
  for (let c = 0; c < 4; c++) {
    let mn = 255, mx = 0;
    for (let i = c; i < d.length; i += 4) {
      const v = d[i];
      assert.ok(Number.isFinite(v) && v >= 0 && v <= 255);
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    assert.ok(mx - mn >= 80, `channel ${c} contrast ${mx - mn} < 80`);
  }
});

test('volume tiles seamlessly across opposite cube faces', () => {
  const size = 16;
  const d = generateCloudVolumeData(size, 1337);
  let seam = 0, inner = 0, n = 0;
  for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) {
    seam += Math.abs(at(d, size, size - 1, y, z, 0) - at(d, size, 0, y, z, 0));
    inner += Math.abs(at(d, size, 8, y, z, 0) - at(d, size, 7, y, z, 0));
    n++;
  }
  const seamMean = seam / n, innerMean = inner / n;
  assert.ok(seamMean < innerMean * 3, `x-seam discontinuity: seam=${seamMean} inner=${innerMean}`);
  let seamZ = 0, innerZ = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    seamZ += Math.abs(at(d, size, x, y, size - 1, 1) - at(d, size, x, y, 0, 1));
    innerZ += Math.abs(at(d, size, x, y, 8, 1) - at(d, size, x, y, 7, 1));
  }
  assert.ok(seamZ / (size * size) < (innerZ / (size * size)) * 3, 'z-seam discontinuity');
});

test('default volume is 64^3 indexable within byte budget', () => {
  assert.equal(VOL_SIZE, 64);
  const d = generateCloudVolumeData();
  assert.equal(d.length, 64 * 64 * 64 * 4);
});

test('buildCloudDeckFragmentGLSL carries the shader contract', () => {
  const glsl = buildCloudDeckFragmentGLSL({ isGL2: true, carveN: 4, deckScale: 18000, near0: 120, near1: 420 });
  assert.ok(glsl.includes('sampler3D'), 'GL2 path must declare sampler3D');
  assert.ok(glsl.includes('precision highp sampler3D'), 'sampler3D needs explicit precision');
  assert.ok(glsl.includes('uCells'), 'uCells uniform missing');
  assert.ok(glsl.includes('uCloudSteps'), 'uCloudSteps uniform missing');
  assert.ok(glsl.includes('#include <logdepthbuf_pars_fragment>'), 'missing logdepthbuf pars fragment');
  assert.ok(glsl.includes('#include <logdepthbuf_fragment>'), 'missing logdepthbuf fragment');
  for (const term of ['0.32', '0.094', '0.034']) assert.ok(glsl.includes(term), `multi-scatter term ${term} missing`);
  for (const fn of ['deckDensity3D', 'advect', 'boundaryErode', 'cellOf']) {
    // boundary erosion is inlined in deckDensity3D per the surface-only gate
    if (fn === 'boundaryErode') assert.ok(glsl.includes('uErosion'), 'erosion uniform missing');
    else assert.ok(glsl.includes(fn), `${fn} missing`);
  }
  // Regression: liquid domain-warp multipliers must stay gone; tau is physically scaled.
  assert.ok(!/\*\s*1\.7(?!\d)/.test(glsl), 'liquid domain-warp * 1.7 must not return');
  assert.ok(!glsl.includes('* 1.15'), 'liquid domain-warp * 1.15 must not return');
  assert.ok(/\((?:mac|w1)\.gba - 0\.5\) \* 0\.(?:0[5-9]|1[0-8])/.test(glsl), 'subtle cumulus warp missing');
  assert.ok(/tau \*= 0\.0(?:0[4-9]|1\d|2\d)/.test(glsl), 'tau optical-depth scaling missing');
  assert.ok(glsl.includes('sp.y -= uTime *'), 'upward thermal convection missing');
  assert.ok(glsl.includes('pow(wType,') || glsl.includes('pow(clamp('), 'emergent turret shaping missing');
  assert.ok(glsl.includes('smoothstep(0.004, 0.025, -rd.y)'), 'above-deck grazing fade missing');
  const fb = buildCloudDeckFragmentGLSL({ isGL2: false });
  assert.ok(!fb.includes('sampler3D'), 'WebGL1 fallback must not declare sampler3D');
  assert.ok(fb.includes('#include <logdepthbuf_fragment>'), 'fallback keeps logdepthbuf');
});

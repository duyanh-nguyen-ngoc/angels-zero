import test from 'node:test';
import assert from 'node:assert/strict';
import { F22_RAM_DEFAULTS, isF22RamMaterial, applyF22RamFinish } from '../../src/f22_ram_material.js';

function makeMockMat(name, metalness = 1, roughness = 1, rgb = [1, 1, 1]) {
  return {
    name,
    metalness,
    roughness,
    color: {
      r: rgb[0], g: rgb[1], b: rgb[2],
      multiplyScalar(s) { this.r *= s; this.g *= s; this.b *= s; return this; }
    },
    userData: {},
    needsUpdate: false
  };
}

test('isF22RamMaterial matches only F-22A exterior RAM paint materials', () => {
  for (const name of ['Body', 'Body_1', 'Body_cabin', 'Body.001', 'Tail', 'Gray_nose']) {
    assert.equal(isF22RamMaterial({ name }), true, `${name} should match`);
  }
  for (const name of ['Glass', 'Cabin_black', 'Air_tube.001', 'Air_tube.002', 'Black', 'Black.001', 'Rocket_Main', 'body_f15']) {
    assert.equal(isF22RamMaterial({ name }), false, `${name} should not match`);
  }
  assert.equal(isF22RamMaterial(null), false);
  assert.equal(isF22RamMaterial({}), false);
});

test('applyF22RamFinish calibrates Tail & Body PBR scalars and is idempotent', () => {
  const tail = makeMockMat('Tail', 0, 1, [1, 1, 1]);
  tail.metalnessMap = { isTexture: true };
  assert.equal(applyF22RamFinish(tail), true);
  assert.equal(tail.metalnessMap, null, 'zero-metalness Tail drops metalnessMap so metalness takes effect');
  assert.ok(tail.metalness >= F22_RAM_DEFAULTS.minMetalness, 'Tail metalness lifted');
  assert.ok(tail.roughness <= F22_RAM_DEFAULTS.maxRoughness, 'Tail roughness tightened');
  assert.ok(Math.abs(tail.color.r - F22_RAM_DEFAULTS.albedoScale) < 1e-6);
  assert.equal(tail.userData.envMul, F22_RAM_DEFAULTS.envMul);
  assert.equal(tail.userData.f22RamApplied, true);
  assert.equal(tail.needsUpdate, true);

  // Second call is a no-op (does not double-darken albedo).
  assert.equal(applyF22RamFinish(tail), false);
  assert.ok(Math.abs(tail.color.r - F22_RAM_DEFAULTS.albedoScale) < 1e-6);
});

test('applyF22RamFinish leaves non-RAM and F-15C materials untouched', () => {
  const f15Body = makeMockMat('body_f15', 0.2, 0.7, [0.8, 0.8, 0.8]);
  const canopy = makeMockMat('Glass', 0.24, 0.0, [0.06, 0.07, 0.08]);
  assert.equal(applyF22RamFinish(f15Body), false);
  assert.equal(applyF22RamFinish(canopy), false);
  assert.equal(f15Body.metalness, 0.2);
  assert.equal(f15Body.userData.envMul, undefined);
  assert.equal(canopy.roughness, 0.0);
});

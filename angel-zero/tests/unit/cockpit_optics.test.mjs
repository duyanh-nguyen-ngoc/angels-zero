import test from 'node:test';
import assert from 'node:assert/strict';
import { OPTICS_DEFAULTS, createCockpitOptics } from '../../src/cockpit_optics.js';

test('cockpit optics zoom converges smoothly to zoomFov and returns to baseFov', () => {
  const opt = createCockpitOptics();
  assert.equal(opt.k, 0);
  assert.equal(opt.fov, OPTICS_DEFAULTS.baseFov);
  assert.equal(opt.pitchBias, 0);

  assert.equal(opt.toggle(), true);
  for (let i = 0; i < 60; i++) opt.step(1 / 60, true);
  assert.ok(opt.k > 0.99, `expected k -> 1, got ${opt.k}`);
  assert.ok(Math.abs(opt.fov - OPTICS_DEFAULTS.zoomFov) < 0.05);
  assert.ok(Math.abs(opt.pitchBias - OPTICS_DEFAULTS.pitchBiasRad) < 1e-3);

  assert.equal(opt.toggle(), false);
  for (let i = 0; i < 60; i++) opt.step(1 / 60, true);
  assert.ok(opt.k < 0.01, `expected k -> 0, got ${opt.k}`);
  assert.ok(Math.abs(opt.fov - OPTICS_DEFAULTS.baseFov) < 0.05);
});

test('cockpit optics resets immediately on inactive view switch and ignores bad dt', () => {
  const opt = createCockpitOptics();
  opt.setZoom(true);
  opt.step(0.1, true);
  assert.ok(opt.k > 0.5);

  // Bad dt values stay finite and clamped
  opt.step(0, true);
  opt.step(-1, true);
  opt.step(Number.NaN, true);
  assert.ok(Number.isFinite(opt.k) && opt.k >= 0 && opt.k <= 1);

  // Leaving cockpit resets target and k immediately
  opt.step(1 / 60, false);
  assert.equal(opt.target, 0);
  assert.equal(opt.k, 0);
  assert.equal(opt.fov, OPTICS_DEFAULTS.baseFov);
});

test('computeGlass adapts opacity/emissive between daylight and night/NVG in place', () => {
  const opt = createCockpitOptics();
  const out = { opacity: 0, emissiveIntensity: 0, envMapIntensity: 0, dayK: 0 };

  const retDay = opt.computeGlass(1.0, false, out);
  assert.equal(retDay, out);
  assert.equal(out.dayK, 1);
  assert.equal(out.opacity, OPTICS_DEFAULTS.dayOpacity);

  opt.computeGlass(0.05, false, out);
  assert.equal(out.dayK, 0);
  assert.equal(out.opacity, OPTICS_DEFAULTS.nightOpacity);

  // NVG mode forces low-glare night combiner settings even in daylight
  opt.computeGlass(1.0, true, out);
  assert.equal(out.dayK, 0);
  assert.equal(out.opacity, OPTICS_DEFAULTS.nightOpacity);
});

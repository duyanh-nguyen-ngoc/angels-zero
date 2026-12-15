import test from 'node:test';
import assert from 'node:assert/strict';
import { clamp, shaped } from '../../src/input_math.js';
import { sweptClosestSq, createInputBuffer } from '../../src/missile_guidance.js';
import { createCloudMoisture } from '../../src/cloud_moisture.js';
import { dispersionOmega, buildWaveSpectrum, getOceanPreset, OCEAN_PRESETS, OCEAN_WAVE_TABLE, MACRO_SWELLS } from '../../src/ocean_spectrum.js';
import { createHullCollision, sweptSurfaceHit } from '../../src/collision.js';

test('input_math clamp: interior identity, exterior saturates, reversed bounds deterministic', () => {
  assert.equal(clamp(0.5, 0, 1), 0.5);
  assert.equal(clamp(-5, 0, 1), 0);
  assert.equal(clamp(9, 0, 1), 1);
  assert.equal(clamp(0, 0, 0), 0);
  assert.equal(clamp(2, 3, 1), 3);
});

test('input_math shaped: deadzone zeroes micro-input; full throw saturates; sign preserved', () => {
  assert.equal(shaped(0), 0);
  assert.equal(shaped(0.02), 0);
  assert.equal(shaped(-0.03), 0);
  assert.equal(shaped(1), 1);
  assert.equal(shaped(-1), -1);
  assert.ok(shaped(0.5) > 0.3 && shaped(0.5) < 0.7, `mid curve ${shaped(0.5)}`);
  assert.equal(shaped(2.5), 1);
  assert.equal(shaped(0.5, 0), Math.pow(0.5, 1.35));
});

test('sweptClosestSq: perpendicular foot, clamped ends, degenerate segment', () => {
  assert.equal(sweptClosestSq(0, 0, 0, 10, 0, 0, 5, 3, 0), 9);
  assert.equal(sweptClosestSq(0, 0, 0, 10, 0, 0, -4, 0, 0), 16);
  assert.equal(sweptClosestSq(0, 0, 0, 10, 0, 0, 14, 0, 0), 16);
  assert.equal(sweptClosestSq(2, 2, 2, 2, 2, 2, 2, 2, 5), 9);
  assert.ok(Number.isFinite(sweptClosestSq(0, 0, 0, 0, 0, 0, 0, 0, 0)));
});

test('input buffer: each slot queues, drains once, and consumed counters accumulate', () => {
  const buf = createInputBuffer(140);
  buf.queue('fire'); buf.queue('flare'); buf.queue('chaff'); buf.queue('ecm');
  let fired = 0;
  const tryYes = () => { fired++; return true; };
  buf.drain(0.01, true, tryYes, tryYes, tryYes, tryYes);
  assert.equal(fired, 4);
  assert.equal(buf.fireConsumed, 1);
  buf.drain(0.01, true, tryYes, tryYes, tryYes, tryYes);
  assert.equal(fired, 4, 'consumed slots stay consumed');
});

test('input buffer: inactive clears without firing; refusal keeps slot alive in window', () => {
  const buf = createInputBuffer(100);
  buf.queue('fire');
  let tries = 0;
  buf.drain(0.01, false, () => { tries++; return true; }, () => false, () => false, () => false);
  assert.equal(tries, 0);
  assert.equal(buf.fire, 0, 'inactive clears the buffer');
  buf.queue('fire');
  buf.drain(0.05, true, () => { tries++; return false; }, () => false, () => false, () => false);
  assert.equal(tries, 1);
  assert.ok(buf.fire > 0, 'refused press stays buffered until expiry');
  buf.clear();
  assert.equal(buf.fire, 0);
});

test('cloud moisture: shallow burrow below threshold fires no impulse', () => {
  const cm = createCloudMoisture();
  for (let i = 0; i < 60; i++) cm.update(1 / 60, 0.28, 0, 1);
  for (let i = 0; i < 300; i++) cm.update(1 / 60, 0, 0, 1);
  assert.ok(cm.canopyWet < 0.05, `wet=${cm.canopyWet}`);
  assert.ok(cm.rainbow < 0.05, `rainbow=${cm.rainbow}`);
});

test('cloud moisture: rain sustains wetness; no sun means no rainbow ever', () => {
  const cm = createCloudMoisture();
  for (let i = 0; i < 120; i++) cm.update(1 / 60, 0, 0.8, 0);
  assert.ok(cm.canopyWet >= 0.8, `rain-held wet=${cm.canopyWet}`);
  assert.equal(cm.rainbow, 0);
});

test('cloud moisture: NaN/negative/huge inputs remain finite and clamped', () => {
  const cm = createCloudMoisture();
  for (let i = 0; i < 10; i++) cm.update(NaN, NaN, -5, 999);
  for (let i = 0; i < 10; i++) cm.update(1e9, 2, 2, 2);
  assert.ok(Number.isFinite(cm.canopyWet) && cm.canopyWet >= 0 && cm.canopyWet <= 1);
  assert.ok(Number.isFinite(cm.rainbow) && cm.rainbow >= 0 && cm.rainbow <= 1);
});

test('ocean dispersion: zero/negative k gives 0; omega grows with k', () => {
  assert.equal(dispersionOmega(0), 0);
  assert.equal(dispersionOmega(-1), 0);
  assert.equal(dispersionOmega(NaN), 0);
  const a = dispersionOmega(0.02), b = dispersionOmega(0.2), c = dispersionOmega(2);
  assert.ok(a > 0 && b > a && c > b);
  assert.ok(Math.abs(dispersionOmega(0.1) - Math.sqrt(9.81 * 0.1 + 7.4e-5 * 0.001)) < 1e-9);
});

test('ocean spectrum: table sums, directions rotate with wind angle, presets safe-fallback', () => {
  const sumQ = OCEAN_WAVE_TABLE.reduce((s, w) => s + w[3], 0);
  assert.ok(Math.abs(sumQ - 0.8) < 1e-9, `sumQ=${sumQ}`);
  const s0 = buildWaveSpectrum(0);
  assert.equal(s0.length, 8);
  assert.ok(s0.every(w => Math.abs(Math.hypot(w.dx, w.dz) - 1) < 1e-9));
  assert.ok(s0.every(w => Math.abs(w.omega - dispersionOmega(w.k)) < 1e-12));
  const s1 = buildWaveSpectrum(Math.PI / 2);
  assert.ok(Math.abs(s1[0].dx - 1) < 1e-9 && Math.abs(s1[0].dz) < 1e-9, 'wind +90deg rotates first component to +X');
  assert.equal(getOceanPreset('strait'), OCEAN_PRESETS.strait);
  assert.ok(getOceanPreset('nope') && getOceanPreset(null) && getOceanPreset(undefined));
  for (const m of MACRO_SWELLS) assert.ok(Math.abs(Math.hypot(m.dx, m.dz) - 1) < 1e-9);
});

test('input buffer: clear() zeroes all slots but keeps consumed counters', () => {
  const buf = createInputBuffer();
  buf.queue('fire');
  buf.drain(0.01, true, () => true, () => false, () => false, () => false);
  assert.equal(buf.fireConsumed, 1);
  buf.queue('flare');
  buf.clear();
  assert.equal(buf.flare, 0);
  assert.equal(buf.fireConsumed, 1, 'counters survive clear (lifetime telemetry)');
});

test('collision: zero-length step still probes the hull at the point', () => {
  const env = { terrainHeight: () => 10, waterHeight: () => -100, isExempt: () => false };
  const p = { x: 0, y: 10.2, z: 0 };
  const hit = sweptSurfaceHit(p, p, { x: 0, y: 0, z: 0, w: 1 }, env);
  assert.equal(hit.hit, true, 'belly at 8.8 below surface 10 must hit in place');
});

test('collision: exemption short-circuits before any sampling', () => {
  let sampled = 0;
  const env = { terrainHeight: () => { sampled++; return 100; }, waterHeight: () => 100, isExempt: () => true };
  const hit = sweptSurfaceHit({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -9 }, { x: 0, y: 0, z: 0, w: 1 }, env);
  assert.equal(hit.hit, false);
  assert.equal(sampled, 0, 'exempt path must not sample');
});

test('collision: steep dive catches mid-step terrain the endpoint misses', () => {
  const terrain = (x) => (Math.abs(x) < 5 ? 50 : 0);
  const env = { terrainHeight: (x) => terrain(x), waterHeight: () => -100, isExempt: () => false };
  const hit = sweptSurfaceHit({ x: -8, y: 49, z: 0 }, { x: 8, y: 49, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }, env);
  assert.equal(hit.hit, true);
  assert.ok(hit.x > -8 && hit.x < 8, `mid-step contact x=${hit.x}`);
  const endSafe = terrain(8) === 0;
  assert.ok(endSafe, 'endpoint alone would have escaped');
  void createHullCollision;
});

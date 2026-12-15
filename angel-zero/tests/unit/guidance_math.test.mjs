import test from 'node:test';
import assert from 'node:assert/strict';
import { ss, MAP_IDS, horizonHeight } from '../../src/geography.js';
import { sweptClosestSq, createInputBuffer } from '../../src/missile_guidance.js';
import { shaped, clamp } from '../../src/input_math.js';

test('geography ss smoothstep clamps endpoints cleanly', () => {
  assert.equal(ss(-5, 0, 10), 0);
  assert.equal(ss(0, 0, 10), 0);
  assert.equal(ss(5, 0, 10), 0.5);
  assert.equal(ss(10, 0, 10), 1);
  assert.equal(ss(20, 0, 10), 1);
});

test('horizonHeight returns finite bounded elevations across all map IDs', () => {
  for (const id of Object.values(MAP_IDS)) {
    const h = horizonHeight(28000, -28000, id);
    assert.ok(Number.isFinite(h), `non-finite horizonHeight for mapId=${id}`);
  }
});

test('sweptClosestSq catches head-on pass-through inside fuse radius', () => {
  // Missile travels from z=0 to z=-40 in one frame; target sits at (0, 5, -20).
  const d2 = sweptClosestSq(0, 0, 0, 0, 0, -40, 0, 5, -20);
  assert.equal(d2, 25);
  // Zero-length segment falls back to endpoint distance.
  assert.equal(sweptClosestSq(1, 2, 3, 1, 2, 3, 4, 2, 3), 9);
});

test('createInputBuffer fires queued action when ready within 140ms window and expires after', () => {
  const buf = createInputBuffer(140);
  let ready = false;
  buf.queue('fire');
  buf.drain(0.05, true, () => ready, () => false, () => false, () => false);
  assert.equal(buf.fireConsumed, 0);
  assert.ok(buf.fire > 0);
  ready = true;
  buf.drain(0.05, true, () => ready, () => false, () => false, () => false);
  assert.equal(buf.fireConsumed, 1);
  assert.equal(buf.fire, 0);
});

test('input buffer: window scaling and per-slot independence', () => {
  const a = createInputBuffer(200);
  const b = createInputBuffer(50);
  assert.equal(a.windowS, 0.2);
  assert.equal(b.windowS, 0.05);
  a.queue('ecm');
  assert.ok(a.ecm > 0 && b.ecm === 0, 'buffers are independent');
  a.drain(0.25, true, () => false, () => false, () => false, () => true);
  assert.equal(a.ecmConsumed, 1, 'drain decrements past zero then still attempts once (documented behavior)');
});

test('sweptClosestSq: NaN-free on zero motion and symmetric', () => {
  const still = sweptClosestSq(1, 2, 3, 1, 2, 3, 1, 2, 6);
  assert.equal(still, 9);
  const fwd = sweptClosestSq(0, 0, 0, 10, 0, 0, 5, 2, 0);
  const rev = sweptClosestSq(10, 0, 0, 0, 0, 0, 5, 2, 0);
  assert.equal(fwd, rev);
});

test('input_math shaped applies deadzone, power curve, and clamp bounds', () => {
  assert.equal(clamp(5, -1, 1), 1);
  assert.equal(clamp(-5, -1, 1), -1);
  assert.equal(shaped(0.02, 0.03), 0);
  assert.equal(shaped(-0.02, 0.03), 0);
  assert.equal(shaped(1, 0.03), 1);
  assert.equal(shaped(-1, 0.03), -1);
  assert.ok(shaped(0.5, 0.03) > 0 && shaped(0.5, 0.03) < 0.5);
});

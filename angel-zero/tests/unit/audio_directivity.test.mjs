import test from 'node:test';
import assert from 'node:assert/strict';
import { computeChaseDirectivity, DIRECTIVITY_DEFAULTS } from '../../src/audio_directivity.js';

const out = () => ({ chLpHz: 0, chShelfDb: 0, exhaustMul: 0, abCrackMul: 0, intakeMul: 0 });

test('directivity: monotonic across rearAspect [-1,-0.5,0,0.5,1]', () => {
  const steps = [-1, -0.5, 0, 0.5, 1].map(a => computeChaseDirectivity(a, out()));
  for (let i = 1; i < steps.length; i++) {
    assert.ok(steps[i].chLpHz >= steps[i - 1].chLpHz, `chLpHz ${i}`);
    assert.ok(steps[i].chShelfDb >= steps[i - 1].chShelfDb, `chShelfDb ${i}`);
    assert.ok(steps[i].exhaustMul >= steps[i - 1].exhaustMul, `exhaustMul ${i}`);
    assert.ok(steps[i].abCrackMul >= steps[i - 1].abCrackMul, `abCrackMul ${i}`);
    assert.ok(steps[i].intakeMul <= steps[i - 1].intakeMul, `intakeMul ${i} (decreasing nose->tail)`);
  }
});

test('directivity: spectral contrast >= 8 dB shelf, LP 1800->10500 Hz', () => {
  const nose = computeChaseDirectivity(-1, out());
  const tail = computeChaseDirectivity(1, out());
  assert.ok(tail.chShelfDb - nose.chShelfDb >= 8, `shelf contrast ${tail.chShelfDb - nose.chShelfDb} dB`);
  assert.ok(tail.chLpHz >= 9000, `tail LP ${tail.chLpHz}`);
  assert.ok(nose.chLpHz <= 2200, `nose LP ${nose.chLpHz}`);
  assert.equal(nose.chLpHz, 1800);
  assert.equal(tail.chLpHz, 10500);
  assert.equal(nose.exhaustMul, 0.62);
  assert.equal(tail.exhaustMul, 1.18);
  assert.equal(nose.abCrackMul, 0.35);
  assert.equal(tail.abCrackMul, 1.35);
  assert.equal(nose.intakeMul, 1.28);
  assert.equal(tail.intakeMul, 0.72);
});

test('directivity: rear-lobe shaping — mid-aspect sits below linear', () => {
  const mid = computeChaseDirectivity(0, out());
  // rearK(0) = 0.25 -> chLpHz = 1800 + 8700*0.25 = 3975 (below linear 6150)
  assert.equal(mid.chLpHz, 3975);
  assert.equal(mid.chShelfDb, -2.25);
});

test('directivity: safety — undefined/NaN default to rear; extremes clamp', () => {
  const tail = computeChaseDirectivity(1, out());
  assert.deepEqual(computeChaseDirectivity(undefined, out()), tail);
  assert.deepEqual(computeChaseDirectivity(NaN, out()), tail);
  assert.deepEqual(computeChaseDirectivity(null, out()), tail);
  assert.deepEqual(computeChaseDirectivity(5, out()), tail, '+5 clamps to +1');
  assert.deepEqual(computeChaseDirectivity(-5, out()), computeChaseDirectivity(-1, out()), '-5 clamps to -1');
});

test('directivity: in-place mutation returns same object (zero allocations)', () => {
  const o = out();
  const r = computeChaseDirectivity(0.5, o);
  assert.strictEqual(r, o);
  assert.ok(Number.isFinite(o.chLpHz));
  // Reuse across calls keeps single identity.
  assert.strictEqual(computeChaseDirectivity(-0.5, o), o);
});

test('directivity: defaults constant matches +1 rear-chase endpoint', () => {
  assert.deepEqual(DIRECTIVITY_DEFAULTS, computeChaseDirectivity(1, out()));
});

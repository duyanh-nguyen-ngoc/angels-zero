import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LAUNCH_PROFILES,
  resolveLaunchProfile,
  applySeparationKick,
  ignitionPlumeScale,
  measureDropClearance,
  F22_BAY_OFFSETS,
  baySpawnOffset,
} from '../../src/missile_launch.js';

function makeVec(x = 0, y = 0, z = 0) {
  return {
    x, y, z,
    set(nx, ny, nz) { this.x = nx; this.y = ny; this.z = nz; return this; },
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; },
    addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; },
    applyQuaternion(q) {
      const ix = q.w * this.x + q.y * this.z - q.z * this.y;
      const iy = q.w * this.y + q.z * this.x - q.x * this.z;
      const iz = q.w * this.z + q.x * this.y - q.y * this.x;
      const iw = -q.x * this.x - q.y * this.y - q.z * this.z;
      this.x = ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y;
      this.y = iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z;
      this.z = iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x;
      return this;
    },
  };
}

const Q_IDENTITY = { x: 0, y: 0, z: 0, w: 1 };
const Q_INVERTED = { x: 0, y: 0, z: 1, w: 0 }; // 180 deg roll around Z
const Q_BANK_R90 = { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 }; // 90 deg right bank

test('resolveLaunchProfile selects sam, eject, and rail cleanly', () => {
  assert.equal(resolveLaunchProfile({ isSam: true, isAam: true, hasVisualStore: false }).kind, 'sam');
  assert.equal(resolveLaunchProfile({ isSam: false, isAam: true, hasVisualStore: true }).kind, 'eject');
  assert.equal(resolveLaunchProfile({ isSam: false, isAam: false, hasVisualStore: false, isF22: true }).kind, 'eject');
  assert.equal(resolveLaunchProfile({ isSam: false, isAam: false, hasVisualStore: true, isF22: false }).kind, 'rail');
  assert.equal(LAUNCH_PROFILES.rail.motorDelay, 0.30);
  assert.equal(LAUNCH_PROFILES.eject.motorDelay, LAUNCH_PROFILES.rail.motorDelay);
  assert.ok(LAUNCH_PROFILES.rail.motorDelay > LAUNCH_PROFILES.sam.motorDelay);
});

test('applySeparationKick separates along local body-down across upright, inverted, and banked attitudes', () => {
  const fromVel = makeVec(0, 0, -250);
  const velOut = makeVec();
  const sDown = makeVec();
  const sFwd = makeVec();

  // Upright: body-down is world -Y
  const r1 = applySeparationKick(velOut, fromVel, Q_IDENTITY, LAUNCH_PROFILES.eject, sDown, sFwd);
  assert.equal(r1, velOut); // in-place zero allocation
  assert.ok(velOut.y < -10.4 && Math.abs(velOut.x) < 1e-6);
  assert.equal(velOut.z, -250);

  // Inverted (180 deg roll): body-down is world +Y (away from canopy)
  applySeparationKick(velOut, fromVel, Q_INVERTED, LAUNCH_PROFILES.eject, sDown, sFwd);
  assert.ok(velOut.y > 10.4 && Math.abs(velOut.x) < 1e-6);

  // 90 deg right bank: body-down is world -X
  applySeparationKick(velOut, fromVel, Q_BANK_R90, LAUNCH_PROFILES.eject, sDown, sFwd);
  assert.ok(velOut.x < -10.4 && Math.abs(velOut.y) < 1e-6);

  // Rail launch drops clear and adds modest forward push along local -Z
  applySeparationKick(velOut, fromVel, Q_IDENTITY, LAUNCH_PROFILES.rail, sDown, sFwd);
  assert.ok(Math.abs(velOut.y + 9.5) < 1e-6);
  assert.ok(Math.abs(velOut.z + 253.0) < 1e-6);
});

test('measureDropClearance confirms >= 3 m level clearance and positive +8G clearance', () => {
  const optionA = measureDropClearance(LAUNCH_PROFILES.eject, 0);
  const optionB = measureDropClearance({ ...LAUNCH_PROFILES.eject, motorDelay: 0.42, ejectDown: 9.0 }, 0);
  const pull8G = measureDropClearance(LAUNCH_PROFILES.eject, 7 * 9.81);
  assert.ok(optionA >= 3.0 && optionA < optionB, `expected 3.0 <= ${optionA.toFixed(2)} < ${optionB.toFixed(2)}`);
  assert.ok(pull8G > optionA);
  assert.ok(measureDropClearance(LAUNCH_PROFILES.rail, 0) >= 3.0);
});

test('ignitionPlumeScale stays 0 before delay, peaks at ignition, and settles to 1.0', () => {
  const p = LAUNCH_PROFILES.eject;
  assert.equal(ignitionPlumeScale(0, p.motorDelay, p.flashS, p.flashPeak), 0);
  assert.equal(ignitionPlumeScale(p.motorDelay - 0.001, p.motorDelay, p.flashS, p.flashPeak), 0);
  assert.equal(ignitionPlumeScale(p.motorDelay, p.motorDelay, p.flashS, p.flashPeak), p.flashPeak);
  const mid = ignitionPlumeScale(p.motorDelay + p.flashS * 0.5, p.motorDelay, p.flashS, p.flashPeak);
  assert.ok(mid > 1.0 && mid < p.flashPeak);
  assert.equal(ignitionPlumeScale(p.motorDelay + p.flashS, p.motorDelay, p.flashS, p.flashPeak), 1.0);
  assert.equal(ignitionPlumeScale(p.motorDelay + 1.0, p.motorDelay, p.flashS, p.flashPeak), 1.0);
});

test('baySpawnOffset returns F-22A internal bay points and falls back to RAILS for F-15C', () => {
  const out = makeVec();
  const rails = [makeVec(-2.7, -0.95, 0.9), makeVec(2.7, -0.95, 0.9)];

  // F-22A main ventral bay (AMRAAM)
  const rMain = baySpawnOffset(out, true, 'main', 0, rails);
  assert.equal(rMain, out);
  assert.ok(Math.abs(out.x) < 1.7 && out.y < -1.5 && out.z < -1.8);
  assert.equal(out.x, F22_BAY_OFFSETS.main[0][0]);

  // F-22A side cheek bay (AIM-9)
  baySpawnOffset(out, true, 'side', 1, rails);
  assert.ok(Math.abs(out.x) < 1.7 && out.y < -1.5 && out.z < -1.8);
  assert.equal(out.x, F22_BAY_OFFSETS.side[1][0]);

  // F-15C fallback to wing rails
  baySpawnOffset(out, false, 'side', 1, rails);
  assert.equal(out.x, 2.7);
  assert.equal(out.y, -0.95);
  assert.equal(out.z, 0.9);
});

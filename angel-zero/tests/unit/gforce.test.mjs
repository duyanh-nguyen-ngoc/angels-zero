import test from 'node:test';
import assert from 'node:assert/strict';
import { createGForce } from '../../src/gforce.js';

function makeMockTHREE() {
  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
    divideScalar(s) { this.x /= s; this.y /= s; this.z /= s; return this; }
    length() { return Math.hypot(this.x, this.y, this.z); }
    applyQuaternion() { return this; }
  }
  class Quaternion {
    copy() { return this; }
    invert() { return this; }
  }
  const MathUtils = {
    clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    lerp: (a, b, t) => a + (b - a) * t,
    smoothstep: (x, min, max) => {
      if (x <= min) return 0;
      if (x >= max) return 1;
      const t = (x - min) / (max - min);
      return t * t * (3 - 2 * t);
    }
  };
  return { Vector3, Quaternion, MathUtils };
}

test('createGForce measures 1G in level flight and accumulates strain at 9G', () => {
  const THREE = makeMockTHREE();
  const state = {
    position: new THREE.Vector3(0, 1000, 0),
    velocity: new THREE.Vector3(0, 0, -250),
    quaternion: new THREE.Quaternion(),
    pitchRate: 0, rollRate: 0, yawRate: 0, alpha: 0, speed: 250,
    gStrain: 0, negGStrain: 0, glocT: 0, glocWakeT: 0, pilotK: 1
  };
  const gsys = createGForce(THREE, {
    state,
    AC: { gMaxClean: 9, gMin: -3 },
    storeCounts: () => ({ msl: 4, bomb: 0 }),
    getDifficulty: () => 'NORMAL',
    getBeatPhase: () => 0,
    nogloc: false,
    Q: new URLSearchParams(),
    DEBUG: false
  });

  // 1G level specific force (+9.81 m/s^2 up)
  const ctx = { active: true, onGround: false, overrideG: 0, aeroAcc: new THREE.Vector3(0, 9.81, 0), gFelt: 1 };
  for (let i = 0; i < 30; i++) gsys.tick(1 / 60, ctx);
  assert.ok(Math.abs(state.gf.gZ - 1) < 0.05);
  assert.equal(state.gf.isOverG, false);

  // Sustained 9.5G pull drains stamina/perfusion
  ctx.aeroAcc.set(0, 9.5 * 9.81, 0);
  ctx.gFelt = 9.5;
  for (let i = 0; i < 120; i++) gsys.tick(1 / 60, ctx);
  assert.ok(state.gf.gZ > 8.5);
  assert.ok(state.gf.stamina < 1);
  assert.ok(state.gf.isOverG);
});

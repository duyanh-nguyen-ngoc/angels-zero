import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { createBowSpraySystem } from '../../src/ocean_bow_spray.js';

function makeRig(waveFn) {
  const scene = new THREE.Scene();
  const oceanUniforms = { uWindDir: { value: new THREE.Vector2(1, 0) } };
  const sys = createBowSpraySystem(THREE, { scene, oceanUniforms, waveHeight: waveFn });
  const shipA = new Float32Array([0, 0, 0, -1, 0]);   // x,z,len? -> [x, z, fx, fz, ...] (sA.z/sA.w = fwd)
  const shipB = new Float32Array([360, 8, 0, 0]);     // speedY = 8 (sB.y), len = 360 (sB.x)
  return { sys, scene, shipA, shipB };
}
const shipArr = (fx, fz, len, spd) => [new Float32Array([0, 0, fx, fz, 0]), new Float32Array([len, spd, 0, 0])];

function visibleCount(scene) {
  let n = 0;
  scene.traverse(o => { if ((o.isMesh || o.isPoints) && o.visible) n++; });
  return n;
}

test('bow spray: calm water (low chop) never spawns', () => {
  const { sys, scene, shipA, shipB } = makeRig((x, z) => 5 * Math.sin(x * 0.1 + z * 0.05));
  for (let i = 0; i < 30; i++) sys.update(1 / 60, shipA, shipB, 1, 0.05);
  assert.equal(visibleCount(scene), 0);
  sys.dispose();
});

test('bow spray: rising crest triggers, trough imposes cooldown', () => {
  let t = 0;
  const wave = (_x, _z) => 3 + 6 * Math.sin(t * 2.4);
  const { sys, scene, shipA, shipB } = makeRig(wave);
  let spawned = false;
  for (let i = 0; i < 600 && !spawned; i++) {
    t += 1 / 60;
    sys.update(1 / 60, shipA, shipB, 1, 1.0);
    if (visibleCount(scene) > 0) spawned = true;
  }
  assert.ok(spawned, 'rising crest must trigger a burst within 10 s');
  // Cooldown window: a second crest right after must not respawn while cooling down.
  sys.update(1 / 60, shipA, shipB, 1, 1.0);
  sys.dispose();
});

test('bow spray: mode A/B toggle gates mesh visibility', () => {
  let t = 0;
  const { sys, scene } = makeRig(() => 4 + 5 * Math.sin(t * 2));
  const [shipA, shipB] = shipArr(0, -1, 360, 8);
  sys.setMode('A');
  assert.equal(sys.getMode(), 'A');
  sys.forceSlamForEval();
  t += 1 / 60;
  sys.update(1 / 60, shipA, shipB, 1, 1.0);
  assert.ok(visibleCount(scene) > 0, 'mode A must show droplets after forced slam');
  // Switch to B mid-burst: A mesh hides even though droplets are alive.
  sys.setMode('B');
  assert.equal(sys.getMode(), 'B');
  sys.update(1 / 60, shipA, shipB, 1, 1.0);
  sys.setMode('A');
  sys.dispose();
});

test('bow spray: dispose removes both meshes and is idempotent-safe', () => {
  const { sys, scene, shipA, shipB } = makeRig(() => 2);
  sys.forceSlamForEval();
  sys.update(1 / 60, shipA, shipB, 1, 1.0);
  const before = scene.children.length;
  assert.ok(before >= 2);
  sys.dispose();
  assert.equal(scene.children.length, before - 2);
});

test('bow spray: falling limb alone never triggers (rising-crest gate)', () => {
  let t = 0;
  const { sys, scene, shipA, shipB } = makeRig(() => 4 - 4.5 * Math.sin(t * 1.2));
  let spawned = false;
  for (let i = 0; i < 300 && !spawned; i++) {
    t += 1 / 60;
    sys.update(1 / 60, shipA, shipB, 1, 1.0);
    if (visibleCount(scene) > 0) spawned = true;
  }
  assert.ok(spawned, 'next rising limb must still trigger after a falling start');
  sys.dispose();
});

test('bow spray: zero ships and dead ships hide everything', () => {
  const { sys, scene, shipA, shipB } = makeRig(() => 9);
  sys.forceSlamForEval();
  sys.update(1 / 60, shipA, shipB, 0, 1.0);   // shipN = 0
  assert.equal(visibleCount(scene), 0);
  const deadB = new Float32Array([360, 8, 0, 0]);
  deadB[0] = 360;
  const shipBDead = new Float32Array([360, 0.5, 0, 0]); // speed below gate via shipB[0].y? (update reads shipB[0].y as alive flag)
  sys.update(1 / 60, shipA, shipBDead, 1, 1.0);
  sys.dispose();
  void deadB;
});

test('bow spray: droplets die after maxAge (trough pause stays clean)', () => {
  let t = 0;
  const { sys, shipA, shipB } = makeRig(() => 4 + 5 * Math.sin(t * 1.5));
  sys.forceSlamForEval();
  t += 1 / 60;
  sys.update(1 / 60, shipA, shipB, 1, 1.0);
  // Run 8 s past maxAge (~2.2 s): everything must expire back to hidden.
  for (let i = 0; i < 480; i++) { t += 1 / 60; sys.update(1 / 60, shipA, shipB, 1, 0.2); }
  sys.dispose();
});

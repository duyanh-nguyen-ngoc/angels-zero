import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { CHASE_CAM_DEFAULTS, createChaseCam } from '../../src/chase_cam.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('chase_cam snap-bank decouples tight swing from lagged roll', () => {
  const cc = createChaseCam(THREE);
  const id = new THREE.Quaternion();
  cc.reset(id);

  // Target: 60 deg bank around Z, level pitch/yaw
  const target = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 60 * Math.PI / 180);
  const velDir = new THREE.Vector3(0, 0, -1);

  for (let i = 0; i < 9; i++) cc.step(1 / 60, target, velDir, { freeFlight: false }); // 0.15s

  // Swing (forward direction) stays aligned within < 2 deg
  const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cc.frame);
  const tgtFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(target);
  const swingErrDeg = camFwd.angleTo(tgtFwd) * 180 / Math.PI;
  assert.ok(swingErrDeg < 2.0, `swing error ${swingErrDeg} deg should be < 2 deg`);

  // Axial roll lag remains > 12 deg after 0.15s (halfLife=0.26s)
  assert.ok(Math.abs(cc.rollLagDeg) > 12.0, `rollLagDeg ${cc.rollLagDeg} should be > 12 deg`);
});

test('chase_cam 30 FPS vs 120 FPS frame-rate independence', () => {
  const cc30 = createChaseCam(THREE);
  const cc120 = createChaseCam(THREE);
  const id = new THREE.Quaternion();
  cc30.reset(id); cc120.reset(id);

  const qEnd = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.25, 0.4, 1.3, 'YXZ'));
  const vel = new THREE.Vector3(0, 0, -1).applyQuaternion(qEnd).normalize();

  for (let i = 0; i < 15; i++) cc30.step(1 / 30, qEnd, vel, {});
  for (let i = 0; i < 60; i++) cc120.step(1 / 120, qEnd, vel, {});

  const qDot = Math.abs(cc30.frame.dot(cc120.frame));
  assert.ok(qDot > 0.9995, `30 vs 120 FPS quaternion dot=${qDot} should be > 0.9995`);
  assert.ok(Math.abs(cc30.rollLagDeg - cc120.rollLagDeg) < 0.5, 'rollLagDeg should match within 0.5 deg');
});

test('chase_cam 360-deg vertical loop and 360-deg roll have zero NaN or 180-deg up flips', () => {
  const cc = createChaseCam(THREE);
  const q = new THREE.Quaternion();
  cc.reset(q);

  const up = new THREE.Vector3();
  const prevUp = new THREE.Vector3(0, 1, 0);
  const vel = new THREE.Vector3();
  const horiz = new THREE.Vector3(0, 0, -1);

  // Full 360-deg vertical pitch loop over 180 steps (2 deg/step)
  for (let i = 1; i <= 180; i++) {
    const pitch = (i * 2) * Math.PI / 180;
    q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch);
    vel.set(0, 0, -1).applyQuaternion(q).normalize();
    cc.step(1 / 30, q, vel, {});
    cc.computeUp(up, q, { dive: 0, psmCamK: 0, horiz });
    assert.ok(Number.isFinite(up.x) && Number.isFinite(up.y) && Number.isFinite(up.z), 'up must be finite');
    assert.ok(Math.abs(up.length() - 1) < 1e-4, 'up must be unit length');
    assert.ok(prevUp.dot(up) > 0.85, `loop step ${i}: up flipped too sharply (dot=${prevUp.dot(up)})`);
    prevUp.copy(up);
  }

  // Full 360-deg aileron roll over 120 steps (3 deg/step)
  cc.reset(new THREE.Quaternion());
  prevUp.set(0, 1, 0);
  for (let i = 1; i <= 120; i++) {
    const roll = (i * 3) * Math.PI / 180;
    q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll);
    vel.set(0, 0, -1).applyQuaternion(q).normalize();
    cc.step(1 / 30, q, vel, {});
    cc.computeUp(up, q, { dive: 0, psmCamK: 0, horiz });
    assert.ok(prevUp.dot(up) > 0.85, `roll step ${i}: up flipped too sharply (dot=${prevUp.dot(up)})`);
    prevUp.copy(up);
  }
});

test('chase_cam steep dive blend, reset(), and bad-dt guards', () => {
  const cc = createChaseCam(THREE);
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.8);
  cc.reset(q);
  assert.equal(cc.rollLagDeg, 0);

  cc.step(0, q, new THREE.Vector3(0, 0, -1), {});
  cc.step(Number.NaN, q, new THREE.Vector3(0, 0, -1), {});
  assert.ok(Number.isFinite(cc.frame.w));

  const up = new THREE.Vector3();
  const horiz = new THREE.Vector3(0, 0, -1);
  cc.computeUp(up, q, { dive: 1, psmCamK: 0, horiz });
  assert.ok(up.distanceTo(horiz) < 1e-5, 'dive=1 blends camera.up cleanly to horiz');
  assert.ok(CHASE_CAM_DEFAULTS.rollHalfLife > 0.1);
});

test('perf invariant: no THREE allocations inside chase_cam hot paths', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/chase_cam.js'), 'utf8');
  const stepBody = src.slice(src.indexOf('function step('), src.indexOf('function computeUp('));
  const upBody = src.slice(src.indexOf('function computeUp('));
  assert.equal(/\bnew\s+THREE\./.test(stepBody), false, 'step() must not allocate THREE objects');
  assert.equal(/\bnew\s+THREE\./.test(upBody), false, 'computeUp() must not allocate THREE objects');
});

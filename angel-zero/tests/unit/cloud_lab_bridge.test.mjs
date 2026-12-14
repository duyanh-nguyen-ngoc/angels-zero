import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { cameraToCloudLab, sunToCloudLab, pickCloudLabPreset } from '../../src/cloud_lab_bridge.js';

const camOut = () => ({ position: [0, 0, 0], yaw: 0, pitch: 0, roll: 0, fov: 60 });
const quatFromEuler = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));

test('cameraToCloudLab: -Z forward maps to yaw PI, mirrored X & clamped km altitude', () => {
  const out = cameraToCloudLab(new THREE.Vector3(1500, 2500, -3000), new THREE.Quaternion(), 60, camOut());
  assert.equal(out.position[0], -1.5);
  assert.ok(Math.abs(out.position[1] - (0.15 + 2.5 * 0.65)) < 1e-9, `y=${out.position[1]}`);
  assert.equal(out.position[2], -3);
  assert.ok(Math.abs(Math.abs(out.yaw) - Math.PI) < 1e-9, `yaw=${out.yaw}`);
  assert.ok(Math.abs(out.pitch) < 1e-9 && Math.abs(out.roll) < 1e-9);
  assert.equal(out.fov, 60);
});

test('cameraToCloudLab: +X facing gives yaw -PI/2 (right turn matches left-handed cloud-lab)', () => {
  const q = quatFromEuler(0, -Math.PI / 2, 0);   // three.js yaw -90deg faces +X
  const out = cameraToCloudLab(new THREE.Vector3(0, 1000, 0), q, 55, camOut());
  assert.ok(Math.abs(out.yaw + Math.PI / 2) < 1e-6, `yaw=${out.yaw}`);
  assert.ok(Math.abs(out.position[1] - 0.8) < 1e-9);
});

test('cameraToCloudLab: pitched up/down and rolled stay finite and antisymmetric', () => {
  const up = cameraToCloudLab(new THREE.Vector3(0, 0, 0), quatFromEuler(0.3, 0, 0), 60, camOut());
  assert.ok(up.pitch > 0.2 && up.pitch < 0.4, `pitch up=${up.pitch}`);
  const down = cameraToCloudLab(new THREE.Vector3(0, 0, 0), quatFromEuler(-0.3, 0, 0), 60, camOut());
  assert.ok(down.pitch < -0.2 && down.pitch > -0.4, `pitch down=${down.pitch}`);
  const bankR = cameraToCloudLab(new THREE.Vector3(0, 0, 0), quatFromEuler(0, 0, -0.5), 60, camOut());
  const bankL = cameraToCloudLab(new THREE.Vector3(0, 0, 0), quatFromEuler(0, 0, 0.5), 60, camOut());
  assert.ok(Number.isFinite(bankR.roll) && Math.abs(bankR.roll + bankL.roll) < 1e-6 && Math.abs(bankR.roll) > 0.2, `bankR=${bankR.roll} bankL=${bankL.roll}`);
  for (const o of [up, down, bankR, bankL]) {
    assert.ok(o.position.every(Number.isFinite) && Number.isFinite(o.yaw) && Number.isFinite(o.pitch) && Number.isFinite(o.roll));
  }
});

test('sunToCloudLab: zenith/horizon/azimuth degrees clamped [-35, 89]', () => {
  const out = { bearing: 0, elevation: 0 };
  sunToCloudLab(new THREE.Vector3(0, 1, 0), out);
  assert.ok(Math.abs(out.elevation - 89) < 1e-9, `zenith elevation=${out.elevation}`);
  sunToCloudLab(new THREE.Vector3(0, 0, 1), out);
  assert.ok(Math.abs(out.bearing) < 1e-9 && Math.abs(out.elevation) < 1e-9, `forward bearing=${out.bearing} elev=${out.elevation}`);
  sunToCloudLab(new THREE.Vector3(1, 0, 0), out);
  assert.ok(Math.abs(out.bearing + 90) < 1e-9, `east bearing=${out.bearing}`);
  sunToCloudLab(new THREE.Vector3(0, -1, 0), out);
  assert.equal(out.elevation, -35);
  sunToCloudLab(new THREE.Vector3(0.3, 0.5, -0.8), out);
  assert.ok(out.elevation >= -35 && out.elevation <= 89 && Number.isFinite(out.bearing));
});

test('pickCloudLabPreset: infinite MIRRORED_REPEAT clouds + lighting presets', () => {
  assert.equal(pickCloudLabPreset(0.5, true, 0.8).cloud, 'sea');
  assert.equal(pickCloudLabPreset(0.9, false, 0.8).cloud, 'sea');
  assert.equal(pickCloudLabPreset(0.5, false, 0.8).cloud, 'sea');
  assert.equal(pickCloudLabPreset(0.1, false, 0.8).cloud, 'stratocumulus');
  assert.equal(pickCloudLabPreset(0.5, false, -0.2).lighting, 'moon');
  assert.ok(['gold', 'dawn', 'ember'].includes(pickCloudLabPreset(0.4, false, 0.06).lighting));
  assert.ok(['alpine', 'silver'].includes(pickCloudLabPreset(0.4, false, 0.9).lighting));
  assert.ok(['alpine', 'silver', 'dawn'].includes(pickCloudLabPreset(0.2, false, 0.35).lighting));
});

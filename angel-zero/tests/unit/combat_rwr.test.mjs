import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { createRWR } from '../../src/combat_rwr.js';

function makeRwr(randVal = 0.99) {
  const S = { position: new THREE.Vector3(0, 1000, 0), heading: 0 };
  const C = { mcfg: null, dead: false, jamming: 0 };
  const enemies = [], missiles = [], taskForce = [];
  const calls = { say: [], sfx: [] };
  const inputBuf = { ecm: 0 };
  let draining = false;
  const rwr = createRWR({
    S, C, enemies, missiles, taskForce,
    occluded: () => false,
    say: (t) => calls.say.push(t),
    onSfx: (k) => calls.sfx.push(k),
    isReady: () => true, getDrainingBuf: () => draining, inputBuf, INPUT_BUFFER_S: 0.14,
    D2R: Math.PI / 180, B_LOCK_RANGE: 3.2 * 1852, B_SOFT: 0.45,
    rand: () => randVal,
  });
  return { rwr, S, C, enemies, missiles, taskForce, calls, inputBuf, setDraining: v => { draining = v; } };
}
const bandit = (x, y, z, bLock, tac = 'ENGAGE', id = 1) => ({
  alive: true, pos: new THREE.Vector3(x, y, z), bLock, tac, id, ace: false, aceFlight: false, type: 'F-15C',
});

test('rwr: kind classification lock/acq/paint by bLock thresholds', () => {
  const { rwr, C, enemies } = makeRwr();
  enemies.push(bandit(0, 1000, -2000, 1));
  enemies.push(bandit(1000, 1000, -2000, 0.5));
  enemies.push(bandit(-1000, 1000, -2000, 0, 'ENGAGE'));
  enemies.push(bandit(0, 1000, -2000, 0, 'PATROL'));
  enemies.push({ alive: false, pos: new THREE.Vector3(), bLock: 3, tac: 'ENGAGE', id: 9 });
  rwr.updateRWR(true);
  const kinds = C.rwr.map(r => r.kind).sort();
  assert.deepEqual(kinds, ['acq', 'lock', 'paint']);
  assert.equal(C.rwrLevel, 2, 'lock => level 2');
});

test('rwr: missile track forces level 3; inactive player clears picture', () => {
  const { rwr, C, missiles, enemies } = makeRwr();
  enemies.push(bandit(0, 1000, -2000, 1));
  missiles.push({ active: true, enemy: true, target: { isPlayer: true }, lostTrack: false, guidance: 'RADAR', mesh: { position: new THREE.Vector3(500, 1000, -500) } });
  rwr.updateRWR(true);
  assert.equal(C.rwrLevel, 3);
  assert.ok(C.rwr.some(r => r.kind === 'msl' && r.g === 'RADAR'));
  rwr.updateRWR(false);
  assert.deepEqual(C.rwr, []);
  assert.equal(C.rwrLevel, 0);
});

test('rwr: task-force paint respects 9 km gate and occlusion', () => {
  const { rwr, C, taskForce } = makeRwr();
  taskForce.push({ alive: true, pos: new THREE.Vector3(0, 1000, -5000), id: 7 });
  taskForce.push({ alive: true, pos: new THREE.Vector3(0, 1000, -20000), id: 8 });
  rwr.updateRWR(true);
  assert.equal(C.rwr.length, 1);
  assert.equal(C.rwr[0].id, 7);
  assert.equal(C.rwr[0].kind, 'paint');
});

test('rwr: bearing math — ahead 0, right +90deg (three.js heading 0 = -Z)', () => {
  const { rwr, S } = makeRwr();
  const ahead = rwr.relBearing(new THREE.Vector3(S.position.x, 1000, S.position.z - 1000));
  assert.ok(Math.abs(ahead) < 1e-9, `ahead=${ahead}`);
  const right = rwr.relBearing(new THREE.Vector3(S.position.x + 1000, 1000, S.position.z));
  assert.ok(Math.abs(right - Math.PI / 2) < 1e-9, `right=${right}`);
});

test('ecm: READY->ACTIVE(6s)->RECHARGE(14s)->READY cycle with break rolls', () => {
  const { rwr, C, enemies } = makeRwr(0);   // rand 0 => every break roll succeeds
  enemies.push(bandit(0, 1000, -2000, 1));
  assert.equal(rwr.activateECM(), true);
  assert.equal(C.ecmState, 'ACTIVE');
  assert.equal(C.ecmT, 6);
  rwr.updateECM(1 / 60);
  assert.equal(enemies[0].bLock, 0, 'lock broken by jammer');
  assert.equal(C.ecmBreaks, 1);
  rwr.updateECM(6);
  assert.equal(C.ecmState, 'RECHARGE');
  assert.equal(C.ecmT, 14);
  rwr.updateECM(14);
  assert.equal(C.ecmState, 'READY');
  assert.equal(C.ecmT, 0);
});

test('ecm: refused while recharging (buffers near-ready press); free-flight suppresses', () => {
  const { rwr, C, inputBuf } = makeRwr();
  C.ecmState = 'RECHARGE'; C.ecmT = 0.1;
  assert.equal(rwr.activateECM(), false);
  assert.ok(inputBuf.ecm > 0, 'near-ready press buffered');
  C.ecmT = 5;
  assert.equal(rwr.activateECM(), false);
  C.ecmState = 'READY';
  C.mcfg = { freeFlight: true };
  assert.equal(rwr.activateECM(), false, 'free flight has no ECM');
});

test('rwr: jammer corruption adds ghost bearings under jamming > 0.5', () => {
  const { rwr, C, enemies } = makeRwr(0.99);
  C.jamming = 1;
  enemies.push(bandit(0, 1000, -2000, 1));
  rwr.updateRWR(true);
  assert.ok(C.rwr.some(r => r.id === 'JAM'), 'ghost paint tracks injected');
  assert.ok(C.rwrLevel >= 1);
});

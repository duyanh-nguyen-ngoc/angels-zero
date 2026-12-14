import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { createBandits } from '../../src/combat_bandits.js';

const KT = 0.514444;
function makeBandits(rand = () => 0.5) {
  return createBandits({ THREE, rand, D2R: Math.PI / 180, KT, WAVE_SIZE: 6, WING_HP: 30 });
}

test('bandits: pool builds WAVE_SIZE records with locked defaults', () => {
  const b = makeBandits();
  assert.equal(b.enemies.length, 6);
  const e = b.enemies[0];
  assert.equal(e.id, 0);
  assert.equal(e.alive, false);
  assert.equal(e.mode, 'PATROL');
  assert.equal(e.tac, 'PATROL');
  assert.equal(e.hp, 100);
  assert.equal(e.hpMax, 100);
  assert.equal(e.label, 'BANDIT 01');
  assert.equal(e.type, 'SU-30SM');
  assert.equal(b.enemies[5].label, 'BANDIT 06');
  assert.equal(b.enemies[5].type, 'TYPHOON');
  assert.equal(b.enemies[6]?.type, undefined);
});

test('bandits: TYPES cycle and labels pad correctly', () => {
  const b = makeBandits();
  assert.deepEqual(b.TYPES, ['SU-30SM', 'MIG-29A', 'SU-35S', 'F-15J', 'SU-33', 'TYPHOON']);
  assert.equal(b.makeEnemy(6).type, 'SU-30SM');
  assert.equal(b.makeEnemy(11).label, 'BANDIT 12');
});

test('bandits: ACE/BOMBER tables lock', () => {
  const b = makeBandits();
  assert.equal(b.ACE.hp, 360);
  assert.equal(b.ACE.wing, 70);
  assert.equal(b.ACE.flares, 6);
  assert.equal(b.BOMBER.hp, 260);
  assert.equal(b.BOMBER.scale, 1.35);
});

test('bandits: resetAI restores patrol defaults within randomized bands', () => {
  const b = makeBandits();
  const e = b.enemies[0];
  e.alive = true; e.tac = 'ENGAGE'; e.wingL = 0; e.engineFire = true; e.aceFlight = true; e.bLock = 0.9;
  b.resetAI(e);
  assert.equal(e.tac, 'PATROL');
  assert.equal(e.mode, 'PATROL');
  assert.equal(e.wingL, 30);
  assert.equal(e.wingR, 30);
  assert.equal(b.enemies[1].wingL, 30, 'pool default wings at 30');
  assert.equal(e.engineFire, false);
  assert.equal(e.aceFlight, false);
  assert.ok(e.cruise >= 360 * KT && e.cruise < 440 * KT, `cruise=${e.cruise}`);
  assert.ok(e.abSpeed >= 520 * KT && e.abSpeed < 640 * KT);
  assert.ok(e.gMax >= 6.0 && e.gMax < 6.8);
  assert.ok(e.flaresLeft === 1 || e.flaresLeft === 2);
  assert.equal(e.speed, e.cruise);
});

test('bandits: orient maps fwd to -Z lookAt and derives heading', () => {
  const b = makeBandits();
  const e = b.enemies[0];
  e.fwd.set(0, 0, -1); e.bank = 0;
  b.orient(e);
  assert.equal(e.heading, 0);
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(e.quat);
  assert.ok(Math.abs(fwd.x) < 1e-9 && Math.abs(fwd.z + 1) < 1e-9, `fwd=${fwd.x},${fwd.y},${fwd.z}`);
  e.fwd.set(1, 0, 0);
  b.orient(e);
  assert.ok(Math.abs(e.heading - 90) < 1e-6, `heading east=${e.heading}`);
  e.fwd.set(0, 0, 1);
  b.orient(e);
  assert.ok(Math.abs(e.heading - 180) < 1e-6, `heading south=${e.heading}`);
});

test('bandits: orient applies bank roll about the body axis', () => {
  const b = makeBandits();
  const e = b.enemies[0];
  e.fwd.set(0, 0, -1);
  e.bank = 0;
  b.orient(e);
  const up0 = new THREE.Vector3(0, 1, 0).applyQuaternion(e.quat);
  e.bank = Math.PI / 2;
  b.orient(e);
  const up1 = new THREE.Vector3(0, 1, 0).applyQuaternion(e.quat);
  assert.ok(Math.abs(up0.y - 1) < 1e-9, 'level up = +Y');
  assert.ok(Math.abs(up1.y) < 1e-6, '90deg bank puts up vector horizontal');
});

test('bandits: damage-tell release frees slot and zeroes accumulators', () => {
  const released = [];
  const b = createBandits({
    THREE, rand: () => 0.5, D2R: Math.PI / 180, KT, WAVE_SIZE: 6, WING_HP: 30,
    dmgTrails: { release: i => released.push(i) },
  });
  const e = b.enemies[0];
  e.dmgTrail = 3; e.sparkT = 2; e.sparkAcc = 5;
  b.releaseDamageTell(e);
  assert.deepEqual(released, [3]);
  assert.equal(e.dmgTrail, -1);
  assert.equal(e.sparkT, 0);
  assert.equal(e.sparkAcc, 0);
  b.releaseDamageTell(e);
  assert.deepEqual(released, [3], 'second release is a no-op');
});

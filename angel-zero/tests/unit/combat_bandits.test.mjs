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

test('bandits: makeAce scales roll/G by aceMult and stamps C.ace', () => {
  const b = makeBandits();
  const e = b.enemies[0];
  const C = {};
  let tinted = 0;
  b.makeAce(e, { aceMult: 1.2, C, tintFleet: () => { tinted++; } });
  assert.equal(e.ace, true);
  assert.equal(e.hp, 360);
  assert.equal(e.wingL, 70);
  assert.equal(e.flaresLeft, 6);
  assert.ok(Math.abs(e.rollRate - 175 * Math.PI / 180 * 1.2) < 1e-9);
  assert.ok(Math.abs(e.gMax - Math.min(10.2, 8.5 * 1.2)) < 1e-9);
  assert.equal(C.ace.name, 'CRIMSON VULTURE');
  assert.equal(tinted, 1);
});

test('bandits: clearAce restores bandit identity for ace/bomber/aceFlight', () => {
  const b = makeBandits();
  const e = b.enemies[2];
  let tinted = 0;
  const ctx = { tintFleet: () => { tinted++; } };
  e.ace = true; e.duel = true; e.bfm = {}; e.hpMax = 360;
  b.clearAce(e, ctx);
  assert.equal(e.ace, false);
  assert.equal(e.duel, false);
  assert.equal(e.bfm, null);
  assert.equal(e.label, 'BANDIT 03');
  assert.equal(e.hpMax, 100);
  e.bomber = true; e.type = 'SU-34';
  b.clearAce(e, ctx);
  assert.equal(e.bomber, false);
  assert.equal(e.type, 'SU-35S');
  e.aceFlight = true; e.ace = false;
  const before = tinted;
  b.clearAce(e, ctx);
  assert.equal(e.aceFlight, false);
  assert.equal(tinted, before, 'aceFlight clear does not retint (ace branch only)');
});

test('bandits: makeBomber locks strike profile', () => {
  const b = makeBandits();
  const e = b.enemies[4];
  b.makeBomber(e, 2);
  assert.equal(e.bomber, true);
  assert.equal(e.label, 'STRIKE 2');
  assert.equal(e.hp, 260);
  assert.equal(e.scale, 1.35);
  assert.equal(e.mslCD, 999);
});

test('bandits: hitZone routes wing/core/engine/tail and respects sever + envelope', () => {
  const b = makeBandits();
  const e = b.enemies[0];
  const V = (x, y, z) => ({ x, y, z });
  assert.equal(b.hitZone(e, V(-3, 0, 0), 1), 'L');
  assert.equal(b.hitZone(e, V(3, 0, 0), 1), 'R');
  assert.equal(b.hitZone(e, V(0, 0, 0), 1), 'CORE');
  assert.equal(b.hitZone(e, V(0, 0, 5), 1), 'ENG');
  assert.equal(b.hitZone(e, V(3, 0, 8), 1), 'TAIL');
  assert.equal(b.hitZone(e, V(0, 5, 0), 1), null, 'above envelope misses');
  assert.equal(b.hitZone(e, V(9, 0, 0), 1), null, 'beyond wingtip span misses');
  assert.equal(b.hitZone(e, V(0, 0, 20), 1), null, 'behind airframe misses');
  // Severed wing passes through.
  e.wingOffL = true;
  assert.equal(b.hitZone(e, V(-3, 0, 0), 1), null, 'severed left wing is air');
  assert.equal(b.hitZone(e, V(3, 0, 0), 1), 'R');
  // Forgiving scale widens the envelope.
  assert.equal(b.hitZone(e, V(5, 0, 0), 1), 'R');
  assert.equal(b.hitZone(e, V(9, 0, 0), 1.5), 'R', 'k=1.5 admits x=9');
  assert.equal(b.WING_HP, 30);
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

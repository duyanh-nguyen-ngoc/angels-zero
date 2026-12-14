import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { createCountermeasures } from '../../src/combat_countermeasures.js';

function makeCm() {
  const _o = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, s0: 0, s1: 0, r: 0, g: 0, b: 0, a: undefined, drag: undefined, rise: undefined };
  const spo = (x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise) => {
    Object.assign(_o, { x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise }); return _o;
  };
  const S = { position: new THREE.Vector3(0, 3000, 0), velocity: new THREE.Vector3(0, 0, -180), quaternion: new THREE.Quaternion() };
  const C = { flares: 4, flareMax: 4, chaff: 8, chaffMax: 8, dead: false, mcfg: null, score: 0, decoyed: 0 };
  const scene = new THREE.Scene();
  const enemy = { alive: true, pos: new THREE.Vector3(0, 3000, -400), bLock: 3, quat: new THREE.Quaternion() };
  const missile = { active: true, enemy: true, guidance: 'IR', target: { isPlayer: true }, lostTrack: false, flareSalvo: -1, sam: false, samFlared: false, losPrev: new THREE.Vector3(), mesh: { position: new THREE.Vector3(0, 3000, -200) } };
  const inputBuf = { flare: 0, chaff: 0 };
  let draining = false;
  const events = [];
  const env = {
    THREE, S, C, scene, isReady: () => true, getDrainingBuf: () => draining,
    inputBuf, INPUT_BUFFER_S: 0.14,
    DIFF: { flareDecoyP: 1, chaffDecoyP: 1 },
    enemies: [enemy], missiles: [missile],
    spo, fire: { spawn() {} }, smoke: { spawn() {} },
    groundLevel: () => 0, say() {}, onSfx() {}, pushEvent: (...a) => events.push(a),
    FLR_MAX: 4, FLR_RECHARGE: 8, FLR_PER_SALVO: 6, FLR_DECOY_RANGE: 1.2 * 1852, NM: 1852, G0: 9.81,
    rand: () => 0.5,
  };
  // rand is destructured from env by the factory; ensure it exists:
  env.rand = () => 0.5;
  const cm = createCountermeasures(env);
  return { cm, C, S, enemy, missile, scene, inputBuf, setDraining: v => { draining = v; }, events };
}

test('countermeasures: pool claim/release is zero-alloc and bounded', () => {
  const { cm } = makeCm();
  assert.equal(cm.flarePool.length, 96);
  assert.equal(cm.chaffPool.length, 32);
  const f = cm.claimFlare();
  assert.ok(f && f.isFlare === true);
  // Claiming does not mark alive: caller sets it; release frees it again.
  f.alive = true;
  assert.notEqual(cm.claimFlare(), f);
  f.alive = false;
  cm.resetPools();
  assert.ok(cm.flarePool.every(x => !x.alive));
  assert.ok(cm.chaffPool.every(x => !x.alive));
});

test('countermeasures: dispense spends stores, breaks locks, decoys IR seeker', () => {
  const { cm, C, S, enemy, missile } = makeCm();
  assert.equal(cm.dispenseFlares(), true);
  assert.equal(C.flares, 3);
  assert.equal(enemy.bLock, 0, 'nearby bandit lock broken');
  const live = cm.flarePool.filter(f => f.alive);
  assert.equal(live.length, 6, 'one 6-flare salvo');
  assert.ok(live.every(f => f.pos.distanceTo(S.position) < 30), 'flares emanate from tail dispensers');
  // Advance two frames: decoy roll must retarget the IR missile onto a flare.
  cm.updateFlares(1 / 60);
  cm.updateFlares(1 / 60);
  assert.equal(missile.target.isFlare, true, 'missile diverted to flare (p=1 fixture)');
  assert.equal(C.decoyed, 1);
  assert.ok(C.score >= 250);
});

test('countermeasures: cooldown buffers input; free-flight suppresses entirely', () => {
  const { cm, C, inputBuf } = makeCm();
  assert.equal(cm.dispenseFlares(), true);
  assert.equal(cm.dispenseFlares(), false, 'second salvo blocked by cooldown');
  assert.ok(inputBuf.flare > 0, 'press buffered for the drain window');
  C.mcfg = { freeFlight: true };
  cm.updateFlares(1);
  const before = C.flares;
  assert.equal(cm.dispenseFlares(), false);
  assert.equal(C.flares, before);
  assert.equal(cm.dispenseChaff(), false);
});

test('countermeasures: chaff spends a cartridge and decoys RADAR seekers', () => {
  const { cm, C, missile } = makeCm();
  missile.guidance = 'RADAR';
  missile.chaffSalvo = -1;
  assert.equal(cm.dispenseChaff(), true);
  assert.equal(C.chaff, 7);
  const live = cm.chaffPool.filter(c => c.alive);
  assert.equal(live.length, 1);
  cm.updateChaff(1 / 60);
  assert.equal(missile.target.isChaff, true, 'radar missile retargeted to chaff cloud');
});

test('countermeasures: recharge timers restore stores on schedule', () => {
  const { cm, C } = makeCm();
  C.flares = 0; C.chaff = 0;
  cm.setFlareRecharge(0.1);
  cm.updateFlares(0.2);
  assert.equal(C.flares, 1, 'flare recharged after timer');
  cm.updateChaff(11);
  assert.ok(C.chaff >= 1, 'chaff recharged after timer');
});

test('countermeasures: resetPools restores full stores and clears timers', () => {
  const { cm, C } = makeCm();
  cm.dispenseFlares(); cm.dispenseChaff();
  C.flares = 1; C.chaff = 2;
  cm.resetPools();
  assert.equal(C.flares, 1, 'flare count untouched by pool reset (host owns restock)');
  assert.equal(C.chaff, C.chaffMax, 'chaff restored');
  assert.equal(C.notchT, 0);
  assert.equal(cm.getFlareRecharge(), 0);
  assert.equal(cm.getChaffCD(), 0);
});

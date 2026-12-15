import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { DIFFICULTY_PRESETS, DIFFICULTY_ORDER, loadDifficulty, saveDifficulty } from '../../src/difficulty.js';
import { GEAR_H, GEAR_PTS, GEAR_UNITS } from '../../src/gear.js';
import { createHeadLook } from '../../src/headlook.js';
import { createEjection } from '../../src/eject.js';
import { createDamageFX } from '../../src/damagefx.js';

const D2R = Math.PI / 180;

test('difficulty presets: monotonic escalation ROOKIE < NORMAL < ACE', () => {
  assert.deepEqual(DIFFICULTY_ORDER, ['ROOKIE', 'NORMAL', 'ACE']);
  for (const id of DIFFICULTY_ORDER) assert.ok(DIFFICULTY_PRESETS[id], id + ' preset exists');
  assert.ok(DIFFICULTY_PRESETS.ROOKIE.maxEnemyMissiles <= DIFFICULTY_PRESETS.NORMAL.maxEnemyMissiles);
  assert.ok(DIFFICULTY_PRESETS.NORMAL.maxEnemyMissiles <= DIFFICULTY_PRESETS.ACE.maxEnemyMissiles);
  assert.ok(DIFFICULTY_PRESETS.ROOKIE.seekerHalfDeg >= DIFFICULTY_PRESETS.ACE.seekerHalfDeg, 'easier = wider seeker');
  assert.ok(DIFFICULTY_PRESETS.ROOKIE.lockTime <= DIFFICULTY_PRESETS.NORMAL.lockTime);
  assert.ok(DIFFICULTY_PRESETS.NORMAL.lockTime <= DIFFICULTY_PRESETS.ACE.lockTime);
  // Countermeasure quality eases downward with difficulty (rookie flares always bite).
  assert.ok(DIFFICULTY_PRESETS.ROOKIE.flareDecoyP >= DIFFICULTY_PRESETS.ACE.flareDecoyP);
  assert.ok(DIFFICULTY_PRESETS.ROOKIE.chaffDecoyP >= DIFFICULTY_PRESETS.ACE.chaffDecoyP);
});

test('difficulty persistence: invalid id rejected, storage failure falls back to NORMAL', () => {
  assert.equal(saveDifficulty('NOPE'), false);
  globalThis.window = { localStorage: { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } } };
  try {
    assert.equal(loadDifficulty(), 'NORMAL');
    assert.equal(saveDifficulty('ACE'), false);
  } finally { delete globalThis.window; }
  globalThis.window = { localStorage: { getItem: () => 'ACE', setItem: () => {} } };
  try { assert.equal(loadDifficulty(), 'ACE'); } finally { delete globalThis.window; }
});

test('gear geometry: every tyre bottom rests on -GEAR_H; unit angles finite', () => {
  assert.equal(GEAR_H, 2.9);
  assert.equal(GEAR_PTS.nose[1], -GEAR_H);
  for (const [ac, units] of Object.entries(GEAR_UNITS)) {
    for (const [name, u] of Object.entries(units)) {
      const bottom = u.y - u.L - u.r;
      assert.ok(Math.abs(bottom + GEAR_H) < 1e-6, `${ac}.${name} bottom=${bottom} vs ${-GEAR_H}`);
      assert.ok(Number.isFinite(u.angle) && u.angle > 0, `${ac}.${name} angle`);
      assert.ok(u.r > 0 && u.L > 0, `${ac}.${name} dims`);
    }
  }
});

test('headlook: wings-level hands stay neutral; banked pull looks into the turn', () => {
  const hl = createHeadLook(THREE);
  let s = hl.update(1 / 60, { bank: 0, rollRate: 0, pitchRate: 0, gZ: 1 });
  assert.ok(Math.abs(s.yaw) < 1e-6 && Math.abs(s.pitch) < 1e-3, `level yaw=${s.yaw} pitch=${s.pitch}`);
  for (let i = 0; i < 120; i++) s = hl.update(1 / 60, { bank: -1.0, rollRate: 0, pitchRate: 0.6, gZ: 4 });
  assert.ok(s.yaw < -5 * D2R, `left-bank glance yaw=${s.yaw}`);
  assert.ok(s.pitch > 2 * D2R, `pull pitch-up pitch=${s.pitch}`);
  assert.ok(Math.abs(s.yaw) <= 28 * D2R + 1e-9 && Math.abs(s.pitch) <= 32 * D2R + 1e-9, 'clamped to maxima');
  hl.reset();
  const r = hl.update(1 / 60, { bank: 0, rollRate: 0, pitchRate: 0, gZ: 1 });
  assert.ok(Math.abs(r.yaw) < 1e-6);
});

test('headlook: barrel roll saturates roll-up; suppress zeroes targets smoothly', () => {
  const hl = createHeadLook(THREE);
  let s;
  for (let i = 0; i < 90; i++) s = hl.update(1 / 60, { bank: 0, rollRate: 3, pitchRate: 0, gZ: 1, barrelRoll: true });
  assert.ok(s.rollUp >= 0.8, `rollUp=${s.rollUp}`);
  for (let i = 0; i < 180; i++) s = hl.update(1 / 60, { bank: 0, rollRate: 0, pitchRate: 0, gZ: 1, suppress: true });
  assert.ok(Math.abs(s.yaw) < 1e-3 && s.pitch < 1e-3, `suppressed yaw=${s.yaw} pitch=${s.pitch}`);
});

function makeEjectRig() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 10000);
  const jet = new THREE.Group();
  const state = { position: new THREE.Vector3(0, 3000, 0), velocity: new THREE.Vector3(0, -20, -180), quaternion: new THREE.Quaternion() };
  const env = {
    scene, camera, jet, state, mouse: { nx: 0, ny: 0 }, keys: {},
    groundLevel: () => 0, terrainHeight: () => 0,
    fx: { explosion() {}, splash() {}, emitFire() {}, emitSmoke() {} },
    say() {},
  };
  return { sys: createEjection(THREE, env), state };
}

test('eject: full sequence deploy -> chute -> respawn boundary', () => {
  const { sys, state } = makeEjectRig();
  assert.equal(sys.active, false);
  sys.start({ eye: state.position.clone(), quat: state.quaternion.clone(), vel: state.velocity.clone(), crashed: false });
  assert.equal(sys.active, true);
  // Pre-deploy: no chute yet.
  for (let i = 0; i < 30; i++) sys.update(1 / 60);
  assert.equal(sys.info.chute, false);
  // Past DEPLOY_AT (0.7 s): chute deploys.
  for (let i = 0; i < 30; i++) sys.update(1 / 60);
  assert.equal(sys.info.chute, true);
  assert.ok(sys.info.deploy > 0 && sys.info.deploy <= 1);
  // Respawn exactly at RESPAWN_AFTER (5 s cumulative).
  let done = false;
  for (let i = 0; i < 320 && !done; i++) done = sys.update(1 / 60);
  assert.equal(done, true);
  sys.stop();
  assert.equal(sys.active, false);
  void state;
});

test('damagefx: construction is quiet at zero damage; update handles zero state', () => {
  const rig = new THREE.Group();
  const calls = { smoke: 0, spark: 0 };
  const env = {
    camera: rig,
    state: { position: new THREE.Vector3(0, 1000, 0), velocity: new THREE.Vector3(0, 0, -200), quaternion: new THREE.Quaternion() },
    combat: { zones: { L_WING: 0, R_WING: 0, L_FUSE: 0, R_FUSE: 0, TAIL: 0 } },
    emitSmoke() { calls.smoke++; }, spark() { calls.spark++; },
  };
  const fx = createDamageFX(THREE, env);
  assert.ok(fx, 'factory returns a system');
  if (typeof fx.update === 'function') {
    for (let i = 0; i < 60; i++) fx.update(1 / 60);
  }
  assert.equal(calls.smoke, 0, 'no smoke at zero damage');
});

test('headlook: zero/negative dt returns state unchanged', () => {
  const hl = createHeadLook(THREE);
  const a = hl.update(1 / 60, { bank: -1, rollRate: 0, pitchRate: 0.5, gZ: 3 });
  const yawBefore = a.yaw;
  const b = hl.update(0, { bank: 1, rollRate: 2, pitchRate: 1, gZ: 5 });
  assert.strictEqual(b, a);
  assert.equal(b.yaw, yawBefore);
  const c = hl.update(-1, { bank: 1, rollRate: 2, pitchRate: 1, gZ: 5 });
  assert.equal(c.yaw, yawBefore);
});

test('difficulty presets: every numeric field finite and positive where required', () => {
  for (const id of DIFFICULTY_ORDER) {
    const p = DIFFICULTY_PRESETS[id];
    for (const [k, v] of Object.entries(p)) {
      if (typeof v === 'number') assert.ok(Number.isFinite(v), `${id}.${k} finite`);
    }
    assert.ok(p.maxEnemyMissiles >= 1 && p.lockTime > 0);
    assert.ok(p.flareDecoyP >= 0 && p.flareDecoyP <= 1);
    assert.ok(p.chaffDecoyP >= 0 && p.chaffDecoyP <= 1);
  }
});

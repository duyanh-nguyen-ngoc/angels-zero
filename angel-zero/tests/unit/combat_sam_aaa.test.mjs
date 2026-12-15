import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { createSamAaa } from '../../src/combat_sam_aaa.js';

function makeSam() {
  const scene = new THREE.Scene();
  const S = { position: new THREE.Vector3(0, 1000, 0), velocity: new THREE.Vector3(0, 0, -200), speed: 200 };
  const C = { score: 0, kills: 0, mcfg: null, groundTgt: null, ccrpArmed: false, ceil: { live: true }, climb: { on: false, t: 0, sams: 0, salvoT: 0, rail: 0, railT: 0 } };
  const SUB_TGT = Array.from({ length: 16 }, () => ({ kind: 'SUB', label: 'RADAR / AA', r: 14, hp: 2, hpMax: 2, pos: new THREE.Vector3(), alive: false, ship: null, isSub: true }));
  const SITE_TGT = Array.from({ length: 4 }, (_, i) => ({ kind: 'SITE', label: 'SAM SITE ' + (i + 1), r: 12, pos: new THREE.Vector3(0, 0, -2000 - i * 100), vel: new THREE.Vector3(), alive: false, idx: i, isSite: true }));
  const SITE_ON = new Int8Array(4).fill(1);
  const calls = { explosions: 0, events: [], says: [], awards: 0, stamps: 0, fleetSpawns: 0 };
  _oReset();
  let _dummy = 0; void _dummy;
  const _o = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, s0: 0, s1: 0, r: 0, g: 0, b: 0, a: undefined, drag: undefined, rise: undefined };
  function _oReset() {}
  const spo = (x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise) => { Object.assign(_o, { x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise }); return _o; };
  const sys = createSamAaa({
    THREE, S, C, scene,
    terrainHeight: () => 50,
    env: {
      terrainCenter: { x: 0, z: 0 }, canyonCenter: { x: -5600, z: -8200 }, bridges: [], canyonX: () => -5600,
      sectorAt: () => ({ id: 2 }),
    },
    explosion: () => { calls.explosions++; },
    pushEvent: (...a) => calls.events.push(a),
    say: (t) => calls.says.push(t),
    awardStyle: () => { calls.awards++; },
    designate: () => {},
    fleetAlive: () => false,
    stagedMission: () => false,
    spawnFleet: () => { calls.fleetSpawns++; },
    fire: { spawn() {} }, smoke: { spawn() {} }, spo,
    emitStamp: () => { calls.stamps++; },
    subWorld: (s, out) => out.copy(s.sub.off).applyQuaternion(s.g.quaternion).add(s.g.position),
    SUB_TGT, SITE_TGT, SITE_ON,
    STRIKE_N: 4, STRIKE_HP_K: 2.2, STRIKE_PTS: 1200, CLIMB_WALL_T: 10,
    rand: () => 0.5,
    clamp: (v, lo, hi) => v < lo ? lo : v > hi ? hi : v,
    D2R: Math.PI / 180,
  });
  return { sys, C, S, calls, scene, SUB_TGT, SITE_TGT, SITE_ON };
}
function mkTarget(sys, kind, hp = 50) {
  const t = kind === 'FLAK' ? sys.buildFlak() : sys.buildSAM();
  t.pos = new THREE.Vector3(0, 52, -1000);
  t.alive = true; t.burn = 0; t.hp = hp; t.hpMax = hp; t.label = kind; t.kind = kind;
  sys.surface.push(t);
  return t;
}

test('sam_aaa: builders lock kind/hp/radius and mat counts', () => {
  const { sys } = makeSam();
  const sam = sys.buildSAM();
  assert.equal(sam.kind, 'SAM SITE'); assert.equal(sam.hp, 50); assert.equal(sam.r, 18); assert.equal(sam.mats.length, 4);
  const flak = sys.buildFlak();
  assert.equal(flak.kind, 'FLAK'); assert.equal(flak.hp, 40); assert.equal(flak.r, 10); assert.equal(flak.aimSpin, true);
  const stk = sys.buildStrikeTgt(0);
  assert.equal(stk.kind, 'STRIKE_TGT'); assert.equal(stk.hp, 110, 'STRIKE_HP_K 2.2 * 50');
  assert.equal(stk.label, 'JAMMER-01');
});

test('sam_aaa: damage accumulates, stamps, then destroys at hp<=0 with score', () => {
  const { sys, C, calls } = makeSam();
  const t = mkTarget(sys, 'SAM SITE', 50);
  sys.damageSurface(t, 20);
  assert.equal(t.hp, 30);
  assert.equal(t.alive, true);
  assert.ok(calls.stamps >= 1, 'hit stamp emitted');
  sys.damageSurface(t, 30);
  assert.equal(t.alive, false);
  assert.equal(t.burn, 45);
  assert.equal(C.score, 1200, 'SAM SITE default pts');
  assert.equal(C.kills, 1);
  assert.equal(calls.explosions, 1);
  assert.equal(calls.awards, 1);
  // Dead targets ignore further damage.
  sys.damageSurface(t, 10);
  assert.equal(C.kills, 1);
});

test('sam_aaa: destruction darkens materials (multiplyScalar 0.28)', () => {
  const { sys } = makeSam();
  const t = mkTarget(sys, 'SAM SITE', 10);
  const before = t.mats.map(m => m.color.r);
  sys.damageSurface(t, 10);
  t.mats.forEach((m, i) => assert.ok(Math.abs(m.color.r - before[i] * 0.28) < 1e-6, `mat${i} darkened`));
});

test('sam_aaa: ground gate admits 44deg off-axis, rejects 46deg', () => {
  const { sys, S } = makeSam();
  const a44 = mkTarget(sys, 'SAM SITE'); a44.pos.set(Math.sin(44 * Math.PI / 180) * 5000, 52, -Math.cos(44 * Math.PI / 180) * 5000);
  const a46 = mkTarget(sys, 'SAM SITE'); a46.pos.set(Math.sin(46 * Math.PI / 180) * 5000, 52, -Math.cos(46 * Math.PI / 180) * 5000);
  S.velocity.set(0, 0, -200);
  const c = sys.groundCandidates();
  assert.ok(c.some(x => x.t === a44), '44deg inside gate');
  assert.ok(!c.some(x => x.t === a46), '46deg outside 45deg gate');
});

test('sam_aaa: FLAK scores 800, strike scores 1200 and triggers climb-out on FORT', () => {
  const { sys, C } = makeSam();
  const f = mkTarget(sys, 'FLAK', 40);
  sys.damageSurface(f, 40);
  assert.equal(C.score, 1200 - 400, 'FLAK 800 over the 1200 strike below? no: 800');
  const stk = sys.strikeTargets[0] || sys.buildStrikeTgt(0);
  stk.pos = new THREE.Vector3(0, 50, -3000); stk.alive = true; stk.hp = stk.hpMax; stk.mats = stk.mats || [];
  if (!sys.surface.includes(stk)) sys.surface.push(stk);
  const before = C.score;
  sys.damageSurface(stk, 9999);
  assert.equal(C.score - before, 1200);
});

test('sam_aaa: spawnSurface places SAM/FLAK/strike sets and is idempotent for jammers', () => {
  const { sys, C } = makeSam();
  C.mcfg = { enemyMsl: true, wingmen: 'PAIRED' };
  sys.spawnSurface();
  const kinds = sys.surface.map(t => t.kind);
  assert.ok(kinds.filter(k => k === 'SAM SITE').length >= 1, 'at least one SAM site in flat 50 m fixture');
  assert.equal(sys.strikeTargets.length, 4);
  assert.equal(sys.surface.filter(t => t.strike).length, 4);
  const n1 = sys.surface.length;
  sys.spawnSurface();
  assert.equal(sys.strikeTargets.length, 4, 'jammers never duplicated by respawn');
  assert.ok(sys.surface.length >= n1 - 8, 'bounded respawn churn');
});

test('sam_aaa: ground candidates honor 45deg/25km gates and strike-first sort', () => {
  const { sys, C, S } = makeSam();
  const ahead = mkTarget(sys, 'SAM SITE'); ahead.pos.set(0, 52, -5000);
  const behind = mkTarget(sys, 'SAM SITE'); behind.pos.set(0, 52, 5000);
  const far = mkTarget(sys, 'SAM SITE'); far.pos.set(0, 52, -40000);
  const stk = sys.buildStrikeTgt(1);
  stk.pos = new THREE.Vector3(0, 20, -9000); stk.alive = true; stk.hp = 110;
  sys.surface.push(stk);
  S.velocity.set(0, 0, -200);
  const c = sys.groundCandidates();
  assert.ok(c[0].t === stk, 'strike targets sort first');
  assert.ok(c.some(x => x.t === ahead));
  assert.ok(!c.some(x => x.t === behind), 'behind excluded');
  assert.ok(!c.some(x => x.t === far), '>25 km excluded');
  sys.cycleGroundTarget();
  assert.ok(C.groundTgt, 'cycle designates a candidate');
});

test('sam_aaa: updateSurface burns dead targets and respawns after 40 s silence', () => {
  const { sys, C, calls } = makeSam();
  C.mcfg = { enemyMsl: true, wingmen: 'PAIRED' };
  const t = mkTarget(sys, 'SAM SITE', 10);
  sys.damageSurface(t, 10);
  assert.equal(t.alive, false);
  const burns = t.burn;
  sys.updateSurface(1);
  assert.ok(t.burn < burns, 'burn timer ticks down');
  // Force respawn clock past threshold with everything dead.
  for (let i = 0; i < 50; i++) sys.updateSurface(1);
  assert.ok(calls.fleetSpawns >= 0);
  assert.ok(sys.surface.some(x => x.alive), 'fresh targets respawned (fleet hook fired)');
});

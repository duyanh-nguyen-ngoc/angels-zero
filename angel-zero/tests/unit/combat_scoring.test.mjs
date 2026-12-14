import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { createScoring } from '../../src/combat_scoring.js';
import { performance } from 'node:perf_hooks';

function makeScoring() {
  const S = { position: new THREE.Vector3(0, 1000, 0), speed: 200, velocity: new THREE.Vector3(0, 0, -200) };
  const C = { score: 0, flares: 2, flareMax: 4, gunHeat: 0.8, gunOverheat: true, dead: false };
  const calls = { sfx: [], radio: [], refills: 0 };
  const sc = createScoring({
    S, C,
    terrainHeight: () => 0,
    env: { bridges: [], onSfx: (k, p, s) => calls.sfx.push([k, s]), onRadio: (k) => calls.radio.push(k) },
    onFlareRefillFull: () => { calls.refills++; },
    GUN_RESUME: 0.45, LIMP_SAVE_PTS: 1500, BW_PTS: 2000, INTR_BONUS: 1500,
  });
  return { sc, S, C, calls };
}

test('scoring: STYLE table locks pts/mult/color for all 13 kinds', () => {
  const { sc } = makeScoring();
  const exp = {
    KILL: [0, 0.5], ACE_KILL: [5000, 1.0], WING_RIP: [300, 0.5], WING_SAVED: [1500, 0],
    GUNS_KILL: [400, 0.5], SWEEP: [500, 0.75], CLOSE_CALL: [250, 0.5], BRIDGE_THREAD: [600, 1.0],
    DANGER_CLOSE: [0, 0], PSM: [400, 0.5], QUAD_SPLASH: [0, 0], BROKEN_WING: [2000, 1.0], INTRUSION: [1500, 0.5],
  };
  assert.equal(Object.keys(sc.STYLE).length, 13);
  for (const [k, [pts, mult]] of Object.entries(exp)) {
    assert.equal(sc.STYLE[k].pts, pts, k + ' pts');
    assert.equal(sc.STYLE[k].mult, mult, k + ' mult');
    assert.ok(sc.STYLE[k].text && sc.STYLE[k].color, k + ' text/color');
  }
});

test('scoring: combo accumulates to 5x cap, timer refreshes, expiry resets to 1x', () => {
  const { sc, C } = makeScoring();
  sc.awardStyle('ACE_KILL');
  assert.equal(C.comboMult, 2);
  assert.equal(C.score, 5000);
  sc.awardStyle('ACE_KILL');
  assert.equal(C.comboMult, 3);
  for (let i = 0; i < 10; i++) sc.awardStyle('ACE_KILL');
  assert.equal(C.comboMult, 5, 'capped at COMBO_MAX');
  assert.equal(C.comboTimer, 12, 'timer refreshed to COMBO_T on award');
  sc.updateStyle(6, false);
  assert.ok(C.comboTimer > 0 && C.comboMult > 1, 'chain alive mid-window');
  sc.updateStyle(12.5, false);
  assert.equal(C.comboMult, 1, 'chain drops when timer expires');
  assert.equal(C.comboTimer, 0);
});

test('scoring: per-frame multiplier bonus applies once per score delta', () => {
  const { sc, C } = makeScoring();
  sc.awardStyle('ACE_KILL');           // mult 2.0 (+5000 pts baseline)
  sc.updateStyle(1 / 60, false);        // resync scoreSeen baseline
  const before = C.score;
  C.score += 1000;                       // external score delta this frame
  sc.updateStyle(1 / 60, false);
  assert.equal(C.score - before, 2000, 'x2.0 mult => delta 1000 + bonus 1000');
  assert.equal(C.comboBonus, 6000, 'resync frame also bonused the ACE_KILL delta at x2 (5000) + this frame (1000)');
  sc.updateStyle(1 / 60, false);
  assert.equal(C.score - before, 2000, 'no double-bonus on the next frame');
});

test('scoring: WING_RIP vents heat below resume and refills one flare', () => {
  const { sc, C, calls } = makeScoring();
  C.gunHeat = 0.8; C.gunOverheat = true; C.flares = 2;
  sc.awardStyle('WING_RIP');
  assert.equal(C.gunHeat, 0.4, 'heat halved');
  assert.equal(C.gunOverheat, false, 'cleared below GUN_RESUME 0.45');
  assert.equal(C.flares, 3);
  assert.equal(calls.refills, 0, 'not full yet');
  sc.awardStyle('GUNS_KILL');
  assert.equal(C.flares, 4);
  assert.equal(calls.refills, 1, 'full-flare hook fires once');
  const feed = C.styleFeed[C.styleFeed.length - 1];
  assert.ok(feed.refill, 'refill flag set');
});

test('scoring: SWEEP requires 2 kills inside 2.5 s, once per salvo', () => {
  const { sc, C } = makeScoring();
  sc.updateStyle(0.1, false); sc.noteSweepKill();
  sc.updateStyle(0.5, false); sc.noteSweepKill();
  assert.equal(C.styleCounts.SWEEP, 1, 'sweep awarded');
  sc.noteSweepKill();
  assert.equal(C.styleCounts.SWEEP, 1, 'same salvo does not re-award');
  for (let i = 0; i < 40; i++) sc.updateStyle(1, false);   // >2.5 s window passes
  sc.noteSweepKill();
  assert.equal(C.styleCounts.SWEEP, 1, 'stale kills outside window do not count');
});

test('scoring: CLOSE_CALL fires once when missile opens beyond miss distance', () => {
  const { sc, C, S } = makeScoring();
  const m = { closeCall: false, hitPlayer: false, target: { isPlayer: true }, minD: Infinity };
  const at = (d) => new THREE.Vector3(S.position.x + d, S.position.y, S.position.z);
  sc.checkCloseCall(m, at(200));   // approaching: tracks minD
  assert.equal(m.minD, 200);
  sc.checkCloseCall(m, at(80));    // closer
  assert.equal(m.minD, 80);
  sc.checkCloseCall(m, at(120));   // opening: d > minD + 15 and minD < 95 -> award once
  assert.equal(m.closeCall, true);
  assert.equal(C.styleCounts.CLOSE_CALL, 1);
  sc.checkCloseCall(m, at(200));
  assert.equal(C.styleCounts.CLOSE_CALL, 1, 'once only');
});

test('scoring: style feed caps at 6 and expires after 3.2 s', () => {
  const { sc, C } = makeScoring();
  for (let i = 0; i < 10; i++) sc.awardStyle('KILL');
  assert.equal(C.styleFeed.length, 6);
  const born = C.styleFeed[0].born;
  assert.ok(C.styleFeed.every(f => f.born >= born));
  // Expire: fake clock advance via updateStyle real time is not controllable here;
  // instead verify filter predicate behavior through a fresh feed entry aging.
  C.styleFeed.push({ text: 'OLD', pts: 0, sub: '', refill: false, color: '#fff', born: performance.now() - 4000, mult: 1 });
  sc.updateStyle(1 / 60, false);
  assert.ok(!C.styleFeed.some(f => f.text === 'OLD'), 'stale entries filtered');
});

test('scoring: DANGER_CLOSE requires low/fast over water with 6 s feed cooldown', () => {
  // terrainHeight fixture returns 0 (land): danger needs th<0 or canyon, so use
  // a sea-level rig by overriding via a fresh scoring instance with sub-sea terrain.
  const S2 = { position: new THREE.Vector3(5000, 30, 5000), speed: 250, velocity: new THREE.Vector3(0, 0, -250) };
  const C2 = { score: 0, flares: 2, flareMax: 4, gunHeat: 0, gunOverheat: false, dead: false };
  const sc = createScoring({
    S: S2, C: C2, terrainHeight: () => -20,
    env: { bridges: [] }, onFlareRefillFull: () => {}, GUN_RESUME: 0.45,
    LIMP_SAVE_PTS: 1500, BW_PTS: 2000, INTR_BONUS: 1500,
  });
  const C = C2, S = S2;
  sc.updateStyle(1 / 60, true);
  assert.equal(C.dangerClose, true);
  assert.equal(C.dangerMult, 1.5);
  assert.equal(C.styleCounts.DANGER_CLOSE, 1);
  sc.updateStyle(1 / 60, true);
  assert.equal(C.styleCounts.DANGER_CLOSE, 1, 'held condition does not re-feed');
  S.position.y = 5000;
  sc.updateStyle(1 / 60, true);
  assert.equal(C.dangerClose, false, 'high altitude clears it');
});

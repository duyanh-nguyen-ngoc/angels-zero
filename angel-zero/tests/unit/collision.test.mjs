import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { sweptSurfaceHit, createHullCollision } from '../../src/collision.js';

// Deterministic swept-hull vs surface tests. Convention: jet faces -Z at
// identity quaternion; nose probe = center + fwd*7.5, belly = center - 1.4y,
// wingtips = center +/- 6.5x. Sea modes use waterHeight = -Infinity so only
// terrain counts (and vice versa below).

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const ID = new THREE.Quaternion();
const NOSEA = { terrainHeight: (x, z) => terrain(x, z), waterHeight: () => -Infinity, isExempt: () => false };
function terrain(x, _z) {
  const d = Math.abs(x);
  if (d < 10) return 100 - (100 * d) / 10;   // 20 m wide triangular ridge, crest y=100 at x=0
  return 0;
}
const FLAT0 = { terrainHeight: () => 0, waterHeight: () => -Infinity, isExempt: () => false };

function eulerQuat(x, y, z) { return new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ')); }

test('Mach 1.8 ridge tunnel-through: swept catches, single-point lookahead misses', () => {
  const dt = 1 / 60, spd = 612;                       // 612 m/s * 1/60 = 10.2 m per step
  const step = spd * dt;
  const noseOff = 7.5;
  // Dive along -Z across the ridge: start 8 m before the crest plane, level at y=97.
  // Single-point lookahead (center only, next position) jumps the 20 m ridge:
  // center x goes -8 -> +2.2 at y=97; terrain at x=2.2 is 78 -> no hit. Nose at start
  // is x=-0.5 (terrain 95) still above y=97... place center start so nose crosses crest:
  const y = 98;
  const prev = V3(-14, y, 0), pos = V3(-14 + step, y, 0);
  // Center ends at x=-3.8 (terrain 62) — single-point center test misses entirely.
  const centerEndSurf = terrain(pos.x, pos.z);
  assert.ok(pos.y > centerEndSurf, 'lookahead center-only must miss (precondition)');
  const hit = sweptSurfaceHit(prev, pos, ID, NOSEA);
  assert.equal(hit.hit, true, 'swept hull must catch the ridge');
  assert.ok(hit.probe === 0 || hit.probe === 2 || hit.probe === 3, `probe=${hit.probe}`);
  // Crossing the crest line itself: start just before, end just past, at crest height+1.
  const hit2 = sweptSurfaceHit(V3(-2, 99, 0), V3(2, 99, 0), ID, NOSEA);
  assert.equal(hit2.hit, true, 'crest crossing at y=99 vs crest 100 must hit');
  assert.ok(Number.isFinite(hit2.t) && hit2.t >= 0 && hit2.t <= 1);
  void noseOff;
});

test('shallow terrain graze (-0.2 m) crashes gear-up and gear-down off-runway', () => {
  // Belly probe sits 1.4 below center: center at y=1.2 => belly at -0.2 (below 0).
  const hit = sweptSurfaceHit(V3(0, 1.2, 0), V3(0, 1.2, -5), ID, FLAT0);
  assert.equal(hit.hit, true);
  assert.equal(hit.probe, 1);
  // Gear-down off-runway: exemption false (offAirfield) — same geometry crashes.
  const envDown = { terrainHeight: () => 0, waterHeight: () => -Infinity, isExempt: () => false };
  assert.equal(sweptSurfaceHit(V3(0, 1.2, 0), V3(0, 1.2, -5), ID, envDown).hit, true);
});

test('calm water graze y=-0.1 and storm crest +8.5 vs jet y=+6.0 both impact', () => {
  const calm = { terrainHeight: () => -50, waterHeight: () => 0, isExempt: () => false };
  const h1 = sweptSurfaceHit(V3(0, 1.3, 0), V3(0, 1.3, -5), ID, calm);   // belly at -0.1
  assert.equal(h1.hit, true);
  assert.equal(h1.probe, 1);
  const storm = { terrainHeight: () => -50, waterHeight: () => 8.5, isExempt: () => false };
  const h2 = sweptSurfaceHit(V3(0, 6.0, 0), V3(0, 6.0, -5), ID, storm);
  assert.equal(h2.hit, true, 'storm crest must impact a jet at y=6');
  // Nose probe rides at center height (cheaper/lethal first contact is fine here).
});

test('wingtip strike: 45 deg roll, center radalt +4 m, low tip clips', () => {
  const q = eulerQuat(0, 0, Math.PI / 4);              // roll 45 deg about forward (-Z world when level)
  const hit = sweptSurfaceHit(V3(0, 4, 0), V3(0, 4, -3), q, FLAT0);
  assert.equal(hit.hit, true, 'rolled wingtip must clip y=0 at center y=4');
  assert.ok(hit.probe === 2 || hit.probe === 3, `probe=${hit.probe}`);
  // Level at the same altitude: tips at y=4 -> no hit (control).
  assert.equal(sweptSurfaceHit(V3(0, 4, 0), V3(0, 4, -3), ID, FLAT0).hit, false);
});

test('legal runway touchdown/takeoff and carrier deck return no crash', () => {
  const rwy = { terrainHeight: () => 0, waterHeight: () => -Infinity, isExempt: () => true };
  // Gear-down touchdown geometry: center at gear height 2.2, belly would graze.
  assert.equal(sweptSurfaceHit(V3(0, 2.2, 0), V3(0, 2.2, -8), ID, rwy).hit, false);
  // Carrier trap/catapult deck: exempt while in the carrier sequence.
  const deck = { terrainHeight: () => -50, waterHeight: () => 0, isExempt: () => true };
  assert.equal(sweptSurfaceHit(V3(0, 10, 0), V3(0, 10, -20), ID, deck).hit, false);
});

test('collision: pitched nose-down strikes with the nose probe where level flight clears', () => {
  const flat50 = { terrainHeight: () => 50, waterHeight: () => -Infinity, isExempt: () => false };
  // Level at y=52: belly probe at 50.6 clears the 50 m surface.
  assert.equal(sweptSurfaceHit(V3(0, 52, 0), V3(0, 52, -6), ID, flat50).hit, false);
  // eulerQuat uses YXZ: +x rotation pitches the -Z nose UP in three.js, so use -0.6 for nose-down.
  const noseDown = eulerQuat(-0.6, 0, 0);
  const hitDown = sweptSurfaceHit(V3(0, 52, 0), V3(0, 52, -6), noseDown, flat50);
  assert.equal(hitDown.hit, true);
  assert.equal(hitDown.probe, 0, 'nose strikes first when pitched down');
});

test('collision: inverted jet (180 deg roll) belly probe points up and clears where level strikes', () => {
  // Roll about the body forward axis (-Z) by PI: up vector flips to -Y, so the
  // belly probe sits ABOVE the centerline; wingtips return to center height.
  const inv = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, -1), Math.PI);
  // Level at y=1.2: belly probe at -0.2 -> strike. Inverted: lowest probe is at 1.2 -> clear.
  assert.equal(sweptSurfaceHit(V3(0, 1.2, 0), V3(0, 1.2, -4), ID, FLAT0).hit, true);
  assert.equal(sweptSurfaceHit(V3(0, 1.2, 0), V3(0, 1.2, -4), inv, FLAT0).hit, false);
});

test('collision: steep vertical dive catches terrain between endpoints', () => {
  const hit = sweptSurfaceHit(V3(0, 100, 0), V3(0, 0, 0), ID, FLAT0);
  assert.equal(hit.hit, true);
  assert.ok(hit.probe === 0 || hit.probe === 1, `probe=${hit.probe}`);
  assert.ok(hit.y <= 2.1, `contact y=${hit.y} near surface`);
});

test('collision: custom step size still catches thin ridges (no tunnel at 1.5 m steps)', () => {
  const thin = { terrainHeight: (x) => (Math.abs(x) < 1 ? 60 : 0), waterHeight: () => -Infinity, isExempt: () => false };
  const hit = sweptSurfaceHit(V3(-12, 55, 0), V3(12, 55, 0), ID, thin, { stepSize: 1.5 });
  assert.equal(hit.hit, true);
});

test('zero-allocation contract: shared result object, finite on extremes', () => {
  const checker = createHullCollision(FLAT0);
  const a = checker.check(V3(0, 50, 0), V3(0, 50, -10), ID);
  const b = checker.check(V3(0, 1.2, 0), V3(0, 1.2, -5), ID);
  assert.strictEqual(a, b, 'result object must be reused');
  assert.strictEqual(a, checker.result);
  const c = sweptSurfaceHit(V3(1e6, 1e6, 1e6), V3(-1e6, -1e6, -1e6), ID, FLAT0);
  assert.ok(Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.z));
  assert.ok(Number.isFinite(c.t) && Number.isFinite(c.surf));
  // NaN guard: degenerate position falls back to center, never throws.
  const d = sweptSurfaceHit(V3(NaN, 100, 0), V3(0, 100, -5), ID, FLAT0);
  assert.ok(Number.isFinite(d.t));
});

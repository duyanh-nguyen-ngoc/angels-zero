import test from 'node:test';
import assert from 'node:assert/strict';
import { createCombatDirector } from '../../src/combat_missiles.js';

const hostile = () => ({ active: true, enemy: true, target: { isPlayer: true }, lostTrack: false });
const friendly = () => ({ active: true, enemy: false, target: { isPlayer: false }, lostTrack: false });
const lost = () => ({ active: true, enemy: true, target: { isPlayer: true }, lostTrack: true });

test('director: defaults match legacy (max 2, stagger 3.5)', () => {
  const d = createCombatDirector([]);
  assert.equal(d.max, 2);
  assert.equal(d.stagger, 3.5);
  assert.equal(d.canLaunch(), true);
});

test('director: friendly missiles never consume hostile budget', () => {
  const pool = [hostile(), friendly(), friendly(), friendly()];
  const d = createCombatDirector(pool);
  assert.equal(d.canLaunch(), true, '1 hostile of 2 slots free despite 3 friendlies');
  d.tick(0.01);
  assert.equal(d.inFlight, 1);
  assert.equal(d.canLaunch(), true);
  assert.equal(d._hostileTracking(), 1, 'predicate counts only active hostile tracking missiles');
  pool[1].target = { isPlayer: true };
  pool[1].enemy = true;
  assert.equal(d._hostileTracking(), 2, 'flipping a friendly to a hostile tracker raises the count');
  pool.push({ active: false, enemy: true, target: { isPlayer: true }, lostTrack: false });
  assert.equal(d._hostileTracking(), 2, 'inactive records never count (flipped friendly + original hostile)');
  // Player missiles (enemy=false but target.isPlayer=false) must not count either:
  const pool2 = [{ active: true, enemy: false, target: { isPlayer: false }, lostTrack: false }, hostile()];
  const d2 = createCombatDirector(pool2);
  d2.tick(0.01);
  assert.equal(d2.inFlight, 1, 'only the hostile tracking missile counts');
});

test('director: concurrency cap counts only active hostile tracking missiles', () => {
  const pool = [hostile(), hostile(), friendly(), lost(), { active: false, enemy: true, target: { isPlayer: true }, lostTrack: false }];
  const d = createCombatDirector(pool);
  assert.equal(d.canLaunch(), false, '2 tracking hostiles saturate max=2');
  pool[0].lostTrack = true;
  assert.equal(d.canLaunch(), true, 'lost track frees its slot');
});

test('director: stagger cooldown blocks then releases; peak/inFlight track', () => {
  const pool = [hostile()];
  const d = createCombatDirector(pool);
  d.noteLaunch();
  assert.equal(d.launches, 1);
  assert.equal(d.cooldown, 3.5);
  assert.equal(d.inFlight, 1);
  assert.equal(d.peak, 1);
  assert.equal(d.canLaunch(), false, 'stagger blocks immediate relaunch');
  d.tick(3.5);
  assert.equal(d.cooldown, 0);
  assert.equal(d.canLaunch(), true);
  pool.push(hostile(), hostile());
  d.tick(0.01);
  assert.equal(d.inFlight, 3);
  assert.equal(d.peak, 3);
  assert.equal(d.canLaunch(), false, 'over cap blocks even with zero cooldown');
});

test('director: reset zeroes counters but keeps tuning', () => {
  const d = createCombatDirector([hostile()]);
  d.max = 4; d.stagger = 1.8;
  d.noteLaunch(); d.noteDenied(); d.tick(0.1);
  d.reset();
  assert.equal(d.launches, 0);
  assert.equal(d.denied, 0);
  assert.equal(d.cooldown, 0);
  assert.equal(d.max, 4, 'tuning preserved across reset');
  assert.equal(d.stagger, 1.8);
});

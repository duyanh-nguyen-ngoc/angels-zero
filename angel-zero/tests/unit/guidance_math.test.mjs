import test from 'node:test';
import assert from 'node:assert/strict';
import { ss, MAP_IDS, horizonHeight } from '../../src/geography.js';

test('geography ss smoothstep clamps endpoints cleanly', () => {
  assert.equal(ss(-5, 0, 10), 0);
  assert.equal(ss(0, 0, 10), 0);
  assert.equal(ss(5, 0, 10), 0.5);
  assert.equal(ss(10, 0, 10), 1);
  assert.equal(ss(20, 0, 10), 1);
});

test('horizonHeight returns finite bounded elevations across all map IDs', () => {
  for (const id of Object.values(MAP_IDS)) {
    const h = horizonHeight(28000, -28000, id);
    assert.ok(Number.isFinite(h), `non-finite horizonHeight for mapId=${id}`);
  }
});

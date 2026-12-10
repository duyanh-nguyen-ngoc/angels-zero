import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeCityPack, decodeCityPack, CITY_GRID_N, CITY_HALF_EXTENT } from '../../src/city_pack.js';
import { createCityCollider } from '../../src/city_collider.js';
import { steerUrbanAvoidance } from '../../src/urban_ai.js';

function colliderWith(buildings) {
  const ceilGrid = new Uint16Array(CITY_GRID_N * CITY_GRID_N);
  const bytes = encodeCityPack({ halfExtent: CITY_HALF_EXTENT, gridN: CITY_GRID_N, buildings, ceilGrid });
  return createCityCollider(decodeCityPack(bytes.buffer));
}

const out = () => ({ turnX: 0, climbY: 0, urgent: false });

test('centered tower triggers lateral turn toward the open side', () => {
  // Wide tower offset left of the nose: centre ray hits, left ray hits, right ray open.
  const col = colliderWith([{ cx: -90, cz: -500, hx: 180, hz: 60, h: 300, yaw: 0, style: 0, flags: 1 }]);
  const o = steerUrbanAvoidance(col, { x: 0, y: 120, z: -100 }, { x: 0, y: 0, z: -1 }, 200, out());
  assert.ok(o.turnX > 0.1, `expected rightward weave toward open side, got turnX=${o.turnX}`);
  assert.equal(o.urgent, false);
});

test('three-wall dead-end triggers urgent climb', () => {
  // One wide wall ahead spanning all three rays.
  const col = colliderWith([{ cx: 0, cz: -600, hx: 400, hz: 60, h: 300, yaw: 0, style: 0, flags: 1 }]);
  const o = steerUrbanAvoidance(col, { x: 0, y: 120, z: -100 }, { x: 0, y: 0, z: -1 }, 600, out());
  assert.ok(o.climbY > 0, `expected positive climbY, got ${o.climbY}`);
  assert.equal(o.urgent, true);
});

test('open sky returns zero steering', () => {
  const col = colliderWith([{ cx: 0, cz: -500, hx: 40, hz: 40, h: 300, yaw: 0, style: 0, flags: 1 }]);
  const o = steerUrbanAvoidance(col, { x: 1500, y: 400, z: 1500 }, { x: 0, y: 0, z: -1 }, 200, out());
  assert.equal(o.turnX, 0);
  assert.equal(o.climbY, 0);
  assert.equal(o.urgent, false);
});

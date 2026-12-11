import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeCityPack, decodeCityPack, CITY_GRID_N, CITY_HALF_EXTENT } from '../../src/city_pack.js';
import { createCityCollider } from '../../src/city_collider.js';
import { generateHarborCity } from '../../src/harbor_city_gen.js';

function makeTestCollider() {
  const ceilGrid = new Uint16Array(CITY_GRID_N * CITY_GRID_N);
  const bytes = encodeCityPack({
    halfExtent: CITY_HALF_EXTENT,
    gridN: CITY_GRID_N,
    buildings: [
      { cx: 0, cz: -500, hx: 40, hz: 40, h: 300, yaw: 0, style: 0, flags: 1 }
    ],
    ceilGrid
  });
  return createCityCollider(decodeCityPack(bytes.buffer));
}

test('collideSphere distinguishes fatal head-on impact from shallow wing-scrape', () => {
  const col = makeTestCollider();
  const out = { hit: false, fatal: false, nx: 0, ny: 0, nz: 0, pen: 0 };
  // Head-on into south face (z = -460)
  assert.equal(col.collideSphere(0, 120, -456, 8, 0, 0, -220, out), true);
  assert.equal(out.fatal, true);
  assert.ok(out.nz > 0.9);
  // Shallow parallel scrape along east face (x = 44)
  assert.equal(col.collideSphere(44, 120, -500, 8, 10, 0, -220, out), true);
  assert.equal(out.fatal, false);
  assert.ok(out.nx > 0.9);
});

test('losClear and raycastSegment detect skyscraper occlusion vs open avenue', () => {
  const col = makeTestCollider();
  const hit = { hit: false, t: 1, idx: -1, nx: 0, ny: 0, nz: 0 };
  assert.equal(col.losClear(0, 100, -200, 0, 100, -800), false);
  assert.equal(col.losClear(120, 100, -200, 120, 100, -800), true);
  assert.equal(col.raycastSegment(0, 100, -200, 0, 100, -800, hit), true);
  assert.ok(hit.t > 0.3 && hit.t < 0.6);
});

test('Harbor Bay: flying under the 220 m skybridge is clean, deck and shafts collide', () => {
  const col = createCityCollider(generateHarborCity());
  const out = { hit: false, fatal: false, nx: 0, ny: 0, nz: 0, pen: 0 };
  // Boulevard centreline under the span (span band y 215..245 at z=1500)
  assert.equal(col.collideSphere(0, 120, 1500, 6, 0, 0, -200, out), false);
  assert.equal(col.collideSphere(0, 225, 1500, 6, 0, 0, -200, out), true);
  // Twin shaft face (x=95 tower, south face z=1462)
  assert.equal(col.collideSphere(95, 300, 1458, 6, 0, 0, -200, out), true);
  // LOS under the deck vs through the deck band
  assert.equal(col.losClear(0, 120, 1200, 0, 120, 1800), true);
  assert.equal(col.losClear(0, 230, 1200, 0, 230, 1800), false);
  // Bridge deck band (yMin 85) over the west water gap
  assert.equal(col.losClear(-2270, 120, 580, -2270, 120, 640), true);
  assert.equal(col.losClear(-2270, 89, 500, -2270, 89, 720), false);
});

test('collideSphere and rooftopAt handle NaN and out-of-bounds safely', () => {
  const col = makeTestCollider();
  const out = { hit: false, fatal: false, nx: 0, ny: 0, nz: 0, pen: 0 };
  assert.equal(col.collideSphere(NaN, 100, 0, 8, 0, 0, -200, out), false);
  assert.equal(col.rooftopAt(1e6, -1e6), 0);
});

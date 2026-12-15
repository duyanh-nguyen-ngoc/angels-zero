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

test('collider DST: rooftop grid reads 0 on raw pack; zero-velocity contacts behave', () => {
  const col = makeTestCollider();
  // rooftopAt reads the ceilGrid channel (0 in this synthetic pack) — the box
  // list, not the grid, is authoritative for collideSphere.
  const roof = col.rooftopAt(0, -500);
  assert.equal(roof, 0);
  const out = { hit: false, fatal: false, nx: 0, ny: 0, nz: 0, pen: 0 };
  // Hovering above the roof with no velocity: no contact.
  assert.equal(col.collideSphere(0, 320, -500, 6, 0, 0, 0, out), false);
  // Inside the shaft at rest: contact reported, not fatal (no closing velocity).
  const inside = col.collideSphere(0, 150, -500, 6, 0, 0, 0, out);
  assert.equal(inside, true);
  assert.equal(out.fatal, false);
});

test('collider DST: raycastSegment along open avenue misses; through tower reports t in (0,1)', () => {
  const col = makeTestCollider();
  const hit = { hit: false, t: 1, idx: -1, nx: 0, ny: 0, nz: 0 };
  assert.equal(col.raycastSegment(300, 100, -200, 300, 100, -800, hit), false);
  assert.equal(col.raycastSegment(0, 100, -200, 0, 100, -800, hit), true);
  assert.ok(hit.t >= 0 && hit.t <= 1);
  // Slanted drop onto the roofline: enters the shaft side face below the top.
  assert.equal(col.raycastSegment(0, 500, -700, 0, 100, -500, hit), true);
  assert.ok(hit.t >= 0 && hit.t <= 1);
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
  // Avenue centreline under the span (span band y 215..245 at twin z=900)
  assert.equal(col.collideSphere(1200, 120, 900, 6, 0, 0, -200, out), false);
  assert.equal(col.collideSphere(1200, 225, 900, 6, 0, 0, -200, out), true);
  // Twin shaft face (west tower cx=1105, south face z=862)
  assert.equal(col.collideSphere(1105, 300, 860, 6, 0, 0, -200, out), true);
  // LOS under the deck vs through the deck band
  assert.equal(col.losClear(1200, 120, 600, 1200, 120, 1200), true);
  assert.equal(col.losClear(1200, 230, 600, 1200, 230, 1200), false);
  // Bay causeway deck band (yMin 85) at the west bridge midpoint
  assert.equal(col.losClear(2900, 120, -1250, 2900, 120, -1000), true);
  assert.equal(col.losClear(2900, 89, -1250, 2900, 89, -1000), false);
});

test('Harbor Bay: outer mainland collisions and highway fly-under at yMin 30', () => {
  const pack = generateHarborCity();
  const col = createCityCollider(pack);
  const out = { hit: false, fatal: false, nx: 0, ny: 0, nz: 0, pen: 0 };
  // Find a real outer-mainland building and probe its centre.
  let probe = null;
  for (let i = 0; i < pack.count; i++) {
    if (pack.yMin[i] > 0) continue;
    const cx = pack.buildings[i * 8];
    if (cx < -11500) { probe = { cx, cz: pack.buildings[i * 8 + 1], h: pack.buildings[i * 8 + 4] }; break; }
  }
  assert.ok(probe, 'expected a building beyond x=-11500');
  assert.equal(col.collideSphere(probe.cx, probe.h / 2, probe.cz, 6, 0, 0, -200, out), true);
  const hit = { hit: false, t: 1, idx: -1, nx: 0, ny: 0, nz: 0 };
  assert.equal(col.raycastSegment(Math.max(probe.cx - 400, -11990), probe.h / 2, probe.cz, probe.cx + 400, probe.h / 2, probe.cz, hit), true);
  // River bridge fly-under (yMin 65) at the eastern river crossing midpoint.
  const rb = pack.bridges[3];
  const rmx = (rb.x0 + rb.x1) / 2, rmz = (rb.z0 + rb.z1) / 2;
  assert.equal(col.collideSphere(rmx, 40, rmz, 4, 0, 0, 0, out), false);
  assert.equal(col.collideSphere(rmx, 68, rmz, 4, 0, 0, 0, out), true);
  // Highway deck fly-under at the first segment midpoint.
  const pts = pack.highwayLoop.points;
  const mx = (pts[0].x + pts[1].x) / 2, mz = (pts[0].z + pts[1].z) / 2;
  assert.equal(col.collideSphere(mx, 15, mz, 4, 0, 0, 0, out), false);
  assert.equal(col.collideSphere(mx, 33, mz, 4, 0, 0, 0, out), true);
});

test('collideSphere and rooftopAt handle NaN and out-of-bounds safely', () => {
  const col = makeTestCollider();
  const out = { hit: false, fatal: false, nx: 0, ny: 0, nz: 0, pen: 0 };
  assert.equal(col.collideSphere(NaN, 100, 0, 8, 0, 0, -200, out), false);
  assert.equal(col.rooftopAt(1e6, -1e6), 0);
});

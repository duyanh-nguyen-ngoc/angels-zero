import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeCityPack, decodeCityPack, CITY_GRID_N, CITY_HALF_EXTENT } from '../../src/city_pack.js';
import { generateHarborCity, HARBOR_HALF_EXTENT } from '../../src/harbor_city_gen.js';

test('encodeCityPack and decodeCityPack round-trip buildings and ceiling grid', () => {
  const ceilGrid = new Uint16Array(CITY_GRID_N * CITY_GRID_N);
  ceilGrid[10] = 320;
  const bytes = encodeCityPack({
    halfExtent: CITY_HALF_EXTENT,
    gridN: CITY_GRID_N,
    buildings: [
      { cx: 120, cz: -450, hx: 32, hz: 24, h: 380, yaw: 0.42, style: 1, flags: 1 },
      { cx: -800, cz: 900, hx: 18, hz: 22, h: 95, yaw: -0.25, style: 2, flags: 0 }
    ],
    ceilGrid
  });
  const pack = decodeCityPack(bytes.buffer);
  assert.equal(pack.count, 2);
  assert.equal(pack.halfExtent, CITY_HALF_EXTENT);
  assert.equal(pack.gridN, CITY_GRID_N);
  assert.equal(pack.buildings[0], 120);
  assert.equal(pack.buildings[4], 380);
  assert.equal(pack.buildings[8 + 4], 95);
  assert.equal(pack.ceilGrid[10], 320);
});

test('decodeCityPack rejects invalid magic header', () => {
  assert.throws(() => decodeCityPack(new Uint8Array(64).buffer), /magic/i);
});

test('generateHarborCity is deterministic, in-bounds, dense, and has all 6 archetypes', () => {
  const a = generateHarborCity();
  const b = generateHarborCity();
  assert.equal(a.count, b.count);
  assert.ok(a.buildings.every((v, i) => v === b.buildings[i]), 'seeded layout must be deterministic');
  assert.equal(a.halfExtent, HARBOR_HALF_EXTENT);
  assert.equal(a.halfExtent, 5000);
  assert.ok(a.count >= 1500, `expected >= 1500 towers, got ${a.count}`);
  const styles = new Set();
  for (let i = 0; i < a.count; i++) {
    const o = i * 8;
    assert.ok(Math.abs(a.buildings[o]) <= 5000 && Math.abs(a.buildings[o + 1]) <= 5000, 'building out of bounds');
    styles.add(a.buildings[o + 6]);
  }
  for (let s = 0; s <= 5; s++) assert.ok(styles.has(s), `archetype style ${s} missing`);
});

test('Twin Skybridge Towers are 550 m with a flyable yMin span over the boulevard', () => {
  const p = generateHarborCity();
  const shafts = [];
  let span = null, decks = 0;
  for (let i = 0; i < p.count; i++) {
    const o = i * 8;
    if (p.buildings[o + 6] === 5 && p.yMin[i] === 0) shafts.push({ x: p.buildings[o], z: p.buildings[o + 1], h: p.buildings[o + 4] });
    if (p.yMin[i] >= 200) span = { yMin: p.yMin[i], top: p.yMin[i] + p.buildings[o + 4], cz: p.buildings[o + 1] };
    if (p.yMin[i] === 85) decks++;
  }
  assert.equal(shafts.length, 2);
  assert.ok(shafts.every(s => s.h === 550 && Math.abs(s.x) === 95 && s.z === 1500), JSON.stringify(shafts));
  assert.ok(span && span.yMin >= 210 && span.top <= 250 && span.cz === 1500, JSON.stringify(span));
  assert.equal(decks, 2);
  assert.equal(p.skybridge.towerH, 550);
  assert.equal(p.bridges.length, 2);
});

test('no ground buildings float over the bay water gaps', () => {
  const p = generateHarborCity();
  for (let i = 0; i < p.count; i++) {
    if (p.yMin[i] > 0) continue;
    const cx = p.buildings[i * 8], cz = p.buildings[i * 8 + 1];
    if (cx < -2700 || cx > 2700) continue;   // coastal districts
    const e = (cx / 1800) ** 2 + (cz / 2600) ** 2;
    assert.ok(e <= 1.0, `island building over water at ${cx},${cz}`);
  }
});

test('120 m boulevard canyons stay clear of ground buildings', () => {
  const p = generateHarborCity();
  for (let i = 0; i < p.count; i++) {
    if (p.yMin[i] > 0 || p.buildings[i * 8 + 6] === 5) continue;
    const cx = p.buildings[i * 8], cz = p.buildings[i * 8 + 1];
    const hx = p.buildings[i * 8 + 2], hz = p.buildings[i * 8 + 3];
    assert.ok(cx - hx >= 55 || cx + hx <= -55, `N-S boulevard intrusion at x=${cx}`);
    assert.ok(Math.abs(cz - 200) - hz >= 55, `E-W boulevard intrusion at z=${cz}`);
  }
});

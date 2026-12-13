import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeCityPack, decodeCityPack, CITY_GRID_N, CITY_HALF_EXTENT } from '../../src/city_pack.js';
import { generateHarborCity, HARBOR_HALF_EXTENT, HARBOR_LAYOUT, isOnLand } from '../../src/harbor_city_gen.js';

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
  assert.equal(a.halfExtent, 12000);
  assert.ok(a.count >= 7500, `expected >= 7500 towers, got ${a.count}`);
  const styles = new Set();
  const zones = { N: 0, C: 0, S: 0, I: 0 };
  for (let i = 0; i < a.count; i++) {
    const o = i * 8;
    assert.ok(Math.abs(a.buildings[o]) <= 12000 && Math.abs(a.buildings[o + 1]) <= 12000, 'building out of bounds');
    styles.add(a.buildings[o + 6]);
    if (a.yMin[i] === 0 && a.buildings[o + 4] >= 160) {
      const cx = a.buildings[o], cz = a.buildings[o + 1];
      if (cz < -3500) zones.N++; else if (cz > 3500) zones.S++; else zones.C++;
      if (cx < -3500) zones.I++;
    }
  }
  for (let s = 0; s <= 5; s++) assert.ok(styles.has(s), `archetype style ${s} missing`);
  assert.ok(zones.N > 0 && zones.C > 0 && zones.S > 0 && zones.I > 0,
    `high-rise (h>=160) spread missing in a zone: ${JSON.stringify(zones)}`);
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
  assert.ok(shafts.every(s => s.h === 550 && Math.abs(s.x - HARBOR_LAYOUT.twinX) === 95 && s.z === 900), JSON.stringify(shafts));
  assert.ok(span && span.yMin >= 210 && span.top <= 250 && span.cz === 900, JSON.stringify(span));
  assert.equal(decks, 2);
  assert.equal(p.skybridge.towerH, 550);
  assert.ok(p.bridges.length >= 4, `bridges=${p.bridges.length}`);
  assert.ok(p.bridges.filter(b => b.deckY === 85).length >= 2, 'bay causeways yMin 85');
  assert.ok(p.bridges.filter(b => b.deckY === 65).length >= 2, 'river bridges yMin 65');
  let highwayDecks = 0, riverDecks = 0;
  for (let i = 0; i < p.count; i++) {
    if (p.yMin[i] >= 25 && p.yMin[i] < 60) highwayDecks++;
    if (p.yMin[i] === 65) riverDecks++;
  }
  assert.ok(highwayDecks >= 9, `highway loop deck segments=${highwayDecks}`);
  assert.equal(riverDecks, 2);
  assert.ok(p.highwayLoop && p.highwayLoop.points.length >= 8 && p.highwayLoop.deckY >= 25);
  assert.ok(p.stadium && p.stadium.r > 0);
  assert.ok(isOnLand(p.stadium.x + p.stadium.r, p.stadium.z) && isOnLand(p.stadium.x - p.stadium.r, p.stadium.z),
    'inland stadium must sit on dry land');
  assert.ok(p.portCranes && p.portCranes.length >= 4, `port cranes=${p.portCranes && p.portCranes.length}`);
  assert.ok(p.smokePlumes.length >= 6 && p.smokePlumes.length <= 8);
  assert.ok(p.treeClusters.length / 3 >= 2000, `tree clusters=${p.treeClusters.length / 3}`);
});

test('no ground building floats over bay water (isOnLand holds)', () => {
  const p = generateHarborCity();
  for (let i = 0; i < p.count; i++) {
    if (p.yMin[i] > 0 || p.buildings[i * 8 + 7] === 8) continue;
    const cx = p.buildings[i * 8], cz = p.buildings[i * 8 + 1];
    assert.ok(isOnLand(cx, cz), `building over water at ${cx},${cz}`);
  }
});

test('both 130 m breakout avenues stay clear of ground building footprints', () => {
  const p = generateHarborCity();
  const L = HARBOR_LAYOUT, a2 = L.avenue2;
  const segDist = (px, pz) => {
    const dx = a2.x1 - a2.x0, dz = a2.z1 - a2.z0;
    const t = Math.max(0, Math.min(1, ((px - a2.x0) * dx + (pz - a2.z0) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(px - (a2.x0 + dx * t), pz - (a2.z0 + dz * t));
  };
  for (let i = 0; i < p.count; i++) {
    if (p.yMin[i] > 0 || p.buildings[i * 8 + 6] === 5) continue;
    const cx = p.buildings[i * 8], cz = p.buildings[i * 8 + 1];
    const hx = p.buildings[i * 8 + 2], hz = p.buildings[i * 8 + 3];
    assert.ok(cx - hx >= L.avenue1X - 65 || cx + hx <= L.avenue1X + 65, `avenue1 intrusion at x=${cx}`);
    assert.ok(segDist(cx, cz) - Math.max(hx, hz) >= 60, `avenue2 intrusion at ${cx},${cz}`);
  }
});

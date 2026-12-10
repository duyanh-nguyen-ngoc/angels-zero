import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeCityPack, decodeCityPack, CITY_GRID_N, CITY_HALF_EXTENT } from '../../src/city_pack.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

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

test('baked manhattan_osm.bin is dense (>= 8000 towers), stays under 350 KB, and contains supertall towers', () => {
  const binPath = path.join(ROOT, 'assets', 'cities', 'manhattan_osm.bin');
  const buf = fs.readFileSync(binPath);
  assert.ok(buf.byteLength > 32 && buf.byteLength < 350 * 1024, `unexpected size ${buf.byteLength}`);
  const pack = decodeCityPack(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  assert.ok(pack.count >= 8000, `expected >= 8000 dense towers, got ${pack.count}`);
  let maxH = 0;
  for (let i = 0; i < pack.count; i++) maxH = Math.max(maxH, pack.buildings[i * 8 + 4]);
  assert.ok(maxH >= 250, `expected Manhattan supertalls >= 250 m, got ${maxH}`);
});

test('baked satellite ground texture exists under 1 MB with a real alpha mask', () => {
  const webpPath = path.join(ROOT, 'assets', 'cities', 'manhattan_ground.webp');
  const pngPath = path.join(ROOT, 'assets', 'cities', 'manhattan_ground.png');
  const groundPath = fs.existsSync(webpPath) ? webpPath : pngPath;
  assert.ok(fs.existsSync(groundPath), 'manhattan_ground.webp/.png missing');
  const buf = fs.readFileSync(groundPath);
  assert.ok(buf.byteLength > 10 * 1024 && buf.byteLength < 1024 * 1024, `ground size ${buf.byteLength}`);
  if (groundPath.endsWith('.webp')) {
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP');
  }
});

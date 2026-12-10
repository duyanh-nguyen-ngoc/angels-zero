import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// NOTE: world.js itself cannot load under plain Node (its import chain uses
// the bare 'three' specifier, resolved in-browser via importmap), so the
// constants are imported from geography.js — the exact objects world.js
// re-exports — plus a static assertion on the re-export statement below.
import { WORLD, RWY, CORE, MAP_IDS, horizonHeight } from '../../src/geography.js';
import { createSampler, assemblePack, decodeHeight, buildNormals } from '../../src/terrainpack.js';

// Boundary / finiteness invariants for geography + terrainpack sampling.

// Small synthetic pack (n=64) so the suite stays fast; meta mirrors the
// baked archipelago core shape (assets/terrain/archipelago/meta.json).
function synthPack(heightFill) {
  const n = 64, sn = 32;
  const meta = {
    map: 'archipelago', mapId: 0,
    core: { n, splatN: sn, cx: 0, cz: -2500, size: 40000, step: 40000 / n, minH: -260, maxH: 1950 },
    horizon: { n: 16, cx: 0, cz: -2500, size: 131000, step: 131000 / 16 },
    stats: { bytes: { total: 0 }, maxH: 1950 }
  };
  const hb = new Uint8Array(2 * n * n);
  const sb = new Uint8Array(sn * sn);
  for (let i = 0; i < hb.length; i++) hb[i] = heightFill(i);
  for (let i = 0; i < sb.length; i++) sb[i] = (i * 37) & 255;
  const hzb = new Uint8Array(2 * 16 * 16);
  for (let i = 0; i < hzb.length; i++) hzb[i] = (i * 91) & 255;
  return assemblePack(meta, hb, sb, hzb);
}

test('runway and arena constants are finite and well-ordered', () => {
  // world.js re-export contract (static: world.js needs the browser importmap)
  const worldSrc = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../src/world.js'), 'utf8');
  assert.match(worldSrc, /export \{ WORLD, RWY, CORE \} from '\.\/geography\.js/);
  for (const v of [RWY.x, RWY.z0, RWY.z1, RWY.elev, WORLD.SIZE, WORLD.CX, WORLD.CZ, CORE.SIZE, CORE.CX, CORE.CZ, CORE.N, CORE.MIN_H, CORE.MAX_H]) {
    assert.ok(Number.isFinite(v), `constant not finite: ${v}`);
  }
  assert.ok(RWY.z1 > RWY.z0, 'runway z1 must exceed z0');
  assert.ok(WORLD.SIZE > 0 && CORE.SIZE > 0 && CORE.N > 0);
  assert.ok(CORE.MIN_H < CORE.MAX_H);
  assert.deepEqual(Object.values(MAP_IDS).sort(), [0, 1, 2]);
});

test('sampler heightAt/baseHeight/slopeAt/splatAt finite at corners, negatives, and ±1e6 extremes', () => {
  const pack = synthPack(i => (i * 73) & 255);
  const S = createSampler(pack);
  S.setViewer(0, -2500);
  const c = pack.meta.core, x0 = c.cx - c.size / 2, x1 = c.cx + c.size / 2, z1 = c.cz + c.size / 2;
  const pts = [
    [0, 0], [x0, c.cz - c.size / 2], [x1, z1], [x0, z1], [x1, c.cz - c.size / 2],
    [-1, -1], [-1e6, 1e6], [1e6, -1e6], [-1e6, -1e6], [1e6, 1e6]
  ];
  for (const [x, z] of pts) {
    assert.ok(Number.isFinite(S.heightAt(x, z)), `heightAt(${x},${z})`);
    assert.ok(Number.isFinite(S.baseHeight(x, z)), `baseHeight(${x},${z})`);
    assert.ok(Number.isFinite(S.slopeAt(x, z)), `slopeAt(${x},${z})`);
    assert.ok(Number.isFinite(S.splatAt(x, z, 3)), `splatAt(${x},${z})`);
  }
});

test('horizonHeight finite for every MAP_IDS value at extreme coordinates', () => {
  for (const id of Object.values(MAP_IDS)) {
    for (const [x, z] of [[0, 0], [-1e6, 1e6], [1e6, -1e6], [123456, -654321]]) {
      assert.ok(Number.isFinite(horizonHeight(x, z, id)), `horizonHeight(${x},${z},${id})`);
    }
  }
});

test('decodeHeight boundaries: flat zeros, steep alternation, max-range bytes stay in Uint16 range', () => {
  const n = 16, N2 = n * n;
  const flat = decodeHeight(new Uint8Array(2 * N2), n);
  assert.ok(flat.every(v => v === 0), 'all-zero residuals must decode to all-zero heights');

  const steep = new Uint8Array(2 * N2);
  for (let i = 0; i < steep.length; i++) steep[i] = (i % 2) ? 255 : 0;
  const qs = decodeHeight(steep, n);
  assert.equal(qs.length, N2);
  for (const v of qs) assert.ok(Number.isInteger(v) && v >= 0 && v <= 65535, `steep height out of range: ${v}`);

  const maxed = decodeHeight(new Uint8Array(2 * N2).fill(255), n);
  for (const v of maxed) assert.ok(Number.isInteger(v) && v >= 0 && v <= 65535, `max-range height out of range: ${v}`);
});

test('buildNormals: flat heights give neutral (128,128) bytes; steep heights stay in byte range', () => {
  const n = 16;
  const flatQ = new Uint16Array(n * n).fill(32768);
  const flatN = buildNormals(flatQ, n, 625, 0, 1000);
  assert.equal(flatN.length, n * n * 2);
  for (let i = 0; i < flatN.length; i++) assert.equal(flatN[i], 128, `flat normal byte ${i} should be neutral 128, got ${flatN[i]}`);

  const steepQ = new Uint16Array(n * n);
  for (let i = 0; i < steepQ.length; i++) steepQ[i] = (i % n) * 4096;
  const steepN = buildNormals(steepQ, n, 625, 0, 65535);
  let varied = false;
  for (let i = 0; i < steepN.length; i++) {
    assert.ok(Number.isInteger(steepN[i]) && steepN[i] >= 0 && steepN[i] <= 255, `normal byte ${i} out of range`);
    if (steepN[i] !== 128) varied = true;
  }
  assert.ok(varied, 'steep heights must tilt normals away from neutral');
});

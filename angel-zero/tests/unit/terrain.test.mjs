import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeHeight, decodeSplat, buildNormals, createSampler, assemblePack } from '../../src/terrainpack.js';

test('decodeHeight reconstructs gradient-predicted zigzag Uint16 grid', () => {
  const n = 2;
  // 4 flat cells = value 100 everywhere -> residual 100 at (0,0), 0 elsewhere.
  const bytes = new Uint8Array([
    0, 0, 0, 0,   // hi bytes
    100, 0, 0, 0  // lo bytes (zigzag(0) = 0, zigzag(100) -> use 200 -> 100)
  ]);
  bytes[4] = 200; // unsigned zigzag(100) = 200
  const q = decodeHeight(bytes, n);
  assert.deepEqual(Array.from(q), [100, 100, 100, 100]);
});

test('decodeSplat interleaves planar R|G|B|A into RGBA8', () => {
  const sn = 2;
  const planar = new Uint8Array([
    10, 11, 12, 13,
    20, 21, 22, 23,
    30, 31, 32, 33,
    40, 41, 42, 43
  ]);
  const rgba = decodeSplat(planar, sn);
  assert.equal(rgba.length, 16);
  assert.deepEqual(Array.from(rgba.slice(0, 8)), [10, 20, 30, 40, 11, 21, 31, 41]);
});

test('buildNormals produces flat upward unit normal (128,128) on flat terrain', () => {
  const q = new Uint16Array(9).fill(1000);
  const nrm = buildNormals(q, 3, 20, 0, 2000);
  assert.equal(nrm[4 * 2], 128);
  assert.equal(nrm[4 * 2 + 1], 128);
});

test('createSampler.heightAt matches exact bilinear heights inside core', () => {
  const n = 2, sn = 2;
  const meta = {
    map: 'archipelago',
    mapId: 0,
    core: { n, splatN: sn, step: 100, cx: 0, cz: 0, size: 100, minH: 0, maxH: 65535 }
  };
  // Use assemblePack on flat encoded zeros, then set known corner heights.
  const pack = assemblePack(meta, new Uint8Array(n * n * 2), new Uint8Array(sn * sn * 4));
  pack.q[0] = 0;      // (-50, -50) -> 0 m
  pack.q[1] = 1000;   // (+50, -50) -> 1000 m
  pack.q[2] = 0;      // (-50, +50) -> 0 m
  pack.q[3] = 1000;   // (+50, +50) -> 1000 m
  const sampler = createSampler(pack);
  assert.ok(Math.abs(sampler.heightAt(-50, -50) - 0) < 1e-6);
  assert.ok(Math.abs(sampler.heightAt(50, -50) - 1000) < 1e-6);
  assert.ok(Math.abs(sampler.heightAt(0, 0) - 500) < 1e-6);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import {
  roadWidthForClass, buildRoadsMesh, buildWaterMesh, createTreeGeometry, buildTreesMesh, buildTerrainSkirt,
  MAX_ROAD_TRIS, MAX_TREES_PER_TILE
} from '../../src/freeflight_layers.js';

const tile = { key: 't', tx: 10, ty: 20, x0: 0, z0: 0, w: 1000, d: 1000 };
const flat10 = () => 10;
const fanTri = (flat) => {
  const n = flat.length >> 1;
  const idx = [];
  for (let i = 1; i + 1 < n; i++) idx.push(0, i, i + 1);
  return idx;
};

test('roadWidthForClass ordering motorway > trunk > primary > secondary > street', () => {
  assert.ok(roadWidthForClass('motorway') > roadWidthForClass('trunk'));
  assert.ok(roadWidthForClass('trunk') > roadWidthForClass('primary'));
  assert.ok(roadWidthForClass('primary') > roadWidthForClass('secondary'));
  assert.ok(roadWidthForClass('secondary') > roadWidthForClass('street'));
  assert.ok(roadWidthForClass('unknown-class') > 0);
});

test('buildRoadsMesh conforms to terrain; bridge deck elevated; tris capped', () => {
  const mat = new THREE.MeshStandardMaterial();
  const roads = [{ cls: 'primary', brunnel: '', extent: 4096, lines: [[0, 0, 2048, 0, 2048, 2048]] }];
  const mesh = buildRoadsMesh(THREE, tile, roads, flat10, mat);
  assert.ok(mesh, 'road mesh expected');
  const p = mesh.geometry.attributes.position.array;
  assert.ok(p.length >= 18);
  assert.ok(Math.abs(p[1] - 10.6) < 1e-6, `first vertex should sit on terrain+0.6, got y=${p[1]}`);
  const bridge = [{ cls: 'primary', brunnel: 'bridge', extent: 4096, lines: [[0, 0, 2048, 0]] }];
  const bm = buildRoadsMesh(THREE, tile, bridge, flat10, mat);
  const bp = bm.geometry.attributes.position.array;
  assert.ok(bp[1] >= 10.6 + 4.5, `bridge deck should be elevated +4.5 m, got y=${bp[1]}`);
  // Cap: a long polyline cannot exceed MAX_ROAD_TRIS.
  const many = [];
  for (let i = 0; i < 20000; i++) many.push(i * 10, 0);
  const big = buildRoadsMesh(THREE, tile, [{ cls: 'street', brunnel: '', extent: 4096, lines: [many] }], flat10, mat);
  const bigTris = big.geometry.attributes.position.count / 3;
  assert.ok(bigTris <= MAX_ROAD_TRIS, `road tris ${bigTris} > cap`);
  assert.equal(buildRoadsMesh(THREE, tile, [], flat10, mat), null);
});

test('buildWaterMesh: upward normals, finite vertices, null on empty', () => {
  const mat = new THREE.MeshStandardMaterial();
  const water = [{ rings: [[0, 0, 4096, 0, 4096, 4096, 0, 4096, 0, 0]], extent: 4096 }];
  const mesh = buildWaterMesh(THREE, tile, water, flat10, mat, fanTri);
  assert.ok(mesh, 'water mesh expected');
  const pos = mesh.geometry.attributes.position.array;
  const nor = mesh.geometry.attributes.normal.array;
  assert.ok(pos.length > 0 && pos.every(Number.isFinite), 'water positions must be finite');
  for (let i = 0; i < nor.length; i += 3) {
    assert.equal(nor[i], 0); assert.equal(nor[i + 1], 1); assert.equal(nor[i + 2], 0);
  }
  assert.equal(buildWaterMesh(THREE, tile, [], flat10, mat, fanTri), null);
});

test('buildTreesMesh: deterministic, capped, avoidCheck respected, null when empty', () => {
  const geo = createTreeGeometry(THREE);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
  const green = [{ rings: [[0, 0, 4096, 0, 4096, 4096, 0, 4096, 0, 0]], extent: 4096 }];
  const avoidRight = (x) => x > 500;
  const a = buildTreesMesh(THREE, tile, green, flat10, geo, mat, avoidRight);
  const b = buildTreesMesh(THREE, tile, green, flat10, geo, mat, avoidRight);
  assert.ok(a && b, 'tree meshes expected');
  assert.equal(a.count, b.count, 'deterministic count');
  assert.ok(a.count > 0 && a.count <= MAX_TREES_PER_TILE);
  const arr = a.instanceMatrix.array;
  const xsA = [];
  for (let i = 0; i < a.count; i++) { xsA.push(arr[i * 16 + 12]); assert.ok(arr[i * 16 + 12] <= 500, 'avoidCheck side violated'); }
  for (let i = 0; i < b.count; i++) assert.equal(arr[i * 16 + 12], b.instanceMatrix.array[i * 16 + 12], 'deterministic placement');
  assert.equal(buildTreesMesh(THREE, tile, [], flat10, geo, mat), null);
  assert.equal(buildTreesMesh(THREE, tile, green, flat10, geo, mat, () => true), null);
});

test('buildTerrainSkirt drops border vertices and keeps indices valid', () => {
  const GN = 4;
  const positions = new Float32Array(GN * GN * 3);
  let k = 0;
  for (let iz = 0; iz < GN; iz++) for (let ix = 0; ix < GN; ix++) {
    positions[k++] = ix * 100; positions[k++] = 10; positions[k++] = iz * 100;
  }
  const indices = [];
  for (let iz = 0; iz < GN - 1; iz++) for (let ix = 0; ix < GN - 1; ix++) {
    const a = iz * GN + ix, b = a + 1, c = a + GN, d = c + 1;
    indices.push(a, c, b, b, c, d);
  }
  const sk = buildTerrainSkirt(positions, indices, GN, 30);
  const borderCount = 3 * GN;
  assert.equal(sk.positions.length / 3, GN * GN + borderCount * 2);
  let minY = Infinity;
  for (let i = 1; i < sk.positions.length; i += 3) minY = Math.min(minY, sk.positions[i]);
  assert.equal(minY, -20);
  assert.ok(sk.indices.length > indices.length);
  for (const ix of sk.indices) assert.ok(ix >= 0 && ix < sk.positions.length / 3, 'index out of range');
});

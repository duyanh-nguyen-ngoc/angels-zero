import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { encodeCityPack, decodeCityPack, CITY_GRID_N, CITY_HALF_EXTENT } from '../../src/city_pack.js';
import { createCityRenderer } from '../../src/city_renderer.js';
import { createManhattanTheatre } from '../../src/theatres/manhattan.js';

// Faithful merge for uniform-attribute indexed geometries (the vendored
// BufferGeometryUtils needs the browser importmap for bare 'three').
function mergeGeometries(geos) {
  if (!geos.length) return null;
  const attrs = ['position', 'normal', 'uv', 'color'];
  const out = new THREE.BufferGeometry();
  let vOff = 0;
  const index = [];
  for (const name of attrs) {
    const src0 = geos[0].attributes[name];
    if (!src0) continue;
    const itemSize = src0.itemSize;
    const arr = new Float32Array(geos.reduce((n, g) => n + g.attributes[name].count, 0) * itemSize);
    let o = 0;
    for (const g of geos) { arr.set(g.attributes[name].array, o); o += g.attributes[name].count * itemSize; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, itemSize));
  }
  for (const g of geos) {
    const idx = g.index.array;
    for (let i = 0; i < idx.length; i++) index.push(idx[i] + vOff);
    vOff += g.attributes.position.count;
  }
  out.setIndex(index);
  return out;
}

function fakeScene() {
  return {
    children: [],
    add(o) { this.children.push(o); },
    remove(o) { const i = this.children.indexOf(o); if (i >= 0) this.children.splice(i, 1); }
  };
}

function fakeCtx() {
  return { fillStyle: '', strokeStyle: '', lineWidth: 1, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} };
}

function fakeCanvasTexture(THREE_NS) {
  return (size, draw) => {
    const cv = { width: size, height: size, getContext: () => fakeCtx() };
    draw(fakeCtx());
    return new THREE_NS.CanvasTexture(cv);
  };
}

function testPack() {
  const ceilGrid = new Uint16Array(CITY_GRID_N * CITY_GRID_N);
  const bytes = encodeCityPack({
    halfExtent: CITY_HALF_EXTENT,
    gridN: CITY_GRID_N,
    buildings: [
      { cx: -3000, cz: -3000, hx: 30, hz: 25, h: 320, yaw: 0.2, style: 2, flags: 1 },
      { cx: 2800, cz: 2900, hx: 35, hz: 20, h: 190, yaw: -0.15, style: 1, flags: 1 },
      { cx: 0, cz: 0, hx: 22, hz: 22, h: 80, yaw: 0, style: 0, flags: 0 }
    ],
    ceilGrid
  });
  return decodeCityPack(bytes.buffer);
}

test('renderer builds <= 16 tower chunks and <= 20 total draw calls with beacons on tall towers', () => {
  const scene = fakeScene();
  const r = createCityRenderer(THREE, testPack(), {
    scene, mergeGeometries, makeCanvasTexture: fakeCanvasTexture(THREE)
  });
  r.mount();
  const s = r.stats();
  assert.ok(s.mounted);
  assert.ok(s.chunkCount <= 16, `chunkCount ${s.chunkCount} > 16`);
  assert.ok(s.drawCalls <= 20, `drawCalls ${s.drawCalls} > 20`);
  assert.equal(s.beaconCount, 2);                    // 320 m + 190 m towers only
  // 320m: shaft+tier+penthouse+spire; 190m: shaft+tier+penthouse; 80m: shaft => >= 100 tris
  assert.ok(s.tris >= 100, `setback/spire geometry missing, tris=${s.tris}`);
  const ground = r.group.children.find(o => o.geometry && o.geometry.type === 'PlaneGeometry');
  assert.ok(ground, 'satellite ground mesh missing');
  assert.equal(ground.position.y, 1.2);
  assert.equal(ground.material.transparent, true);
  assert.equal(ground.material.alphaTest, 0.08);
  assert.equal(scene.children.length, 1);
  r.dispose();
});

test('dispose() detaches the group and zeroes stats (clean unmount)', () => {
  const scene = fakeScene();
  const r = createCityRenderer(THREE, testPack(), {
    scene, mergeGeometries, makeCanvasTexture: fakeCanvasTexture(THREE)
  });
  r.mount();
  assert.equal(scene.children.length, 1);
  r.dispose();
  assert.equal(scene.children.length, 0);
  const s = r.stats();
  assert.equal(s.drawCalls, 0);
  assert.equal(s.mounted, false);
});

test('manhattan theatre mount/unmount lifecycle disposes the renderer', () => {
  const scene = fakeScene();
  const th = createManhattanTheatre(THREE, {
    scene, pack: testPack(), mergeGeometries, makeCanvasTexture: fakeCanvasTexture(THREE)
  });
  assert.equal(th.id, 'manhattan');
  th.mount();
  assert.ok(th.mounted);
  assert.ok(th.stats().drawCalls > 0 && th.stats().drawCalls <= 20);
  th.unmount();
  assert.equal(th.mounted, false);
  assert.equal(th.stats().drawCalls, 0);
  assert.equal(scene.children.length, 0);
});

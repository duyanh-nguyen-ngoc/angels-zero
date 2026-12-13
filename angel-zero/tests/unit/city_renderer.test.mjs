import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { encodeCityPack, decodeCityPack, CITY_GRID_N, CITY_HALF_EXTENT } from '../../src/city_pack.js';
import { createCityRenderer } from '../../src/city_renderer.js';
import { createManhattanTheatre } from '../../src/theatres/manhattan.js';
import { emitBuildingGeometry } from '../../src/city_building_kit.js';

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
    if (g.index) {
      const idx = g.index.array;
      for (let i = 0; i < idx.length; i++) index.push(idx[i] + vOff);
    } else {
      for (let i = 0; i < g.attributes.position.count; i++) index.push(i + vOff);
    }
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
  return { fillStyle: '', strokeStyle: '', lineWidth: 1, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
    closePath() {}, fill() {}, clip() {}, save() {}, restore() {}, clearRect() {}, arc() {},
    createRadialGradient() { return { addColorStop() {} }; } };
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
      { cx: -2000, cz: -2000, hx: 26, hz: 26, h: 210, yaw: 0.1, style: 0, flags: 1 },
      { cx: 0, cz: -1800, hx: 30, hz: 30, h: 340, yaw: 0, style: 1, flags: 1 },
      { cx: 1800, cz: -1600, hx: 26, hz: 24, h: 260, yaw: -0.2, style: 2, flags: 1 },
      { cx: -1600, cz: 800, hx: 28, hz: 22, h: 130, yaw: 0.3, style: 3, flags: 0 },
      { cx: 1600, cz: 600, hx: 40, hz: 30, h: 85, yaw: 0, style: 4, flags: 0 },
      { cx: 1105, cz: 900, hx: 38, hz: 38, h: 550, yaw: 0, style: 5, flags: 1 },
      { cx: 1295, cz: 900, hx: 38, hz: 38, h: 550, yaw: 0, style: 5, flags: 1 },
      { cx: 1200, cz: 900, hx: 133, hz: 22, h: 30, yaw: 0, style: 5, flags: 2 }
    ],
    ceilGrid
  });
  const pack = decodeCityPack(bytes.buffer);
  pack.yMin = new Float32Array(pack.count);
  pack.yMin[7] = 215;
  pack.bridges = [{ x0: 1850, z0: -1300, x1: 3950, z1: -950, deckY: 85 }, { x0: 900, z0: -776, x1: 900, z1: 74, deckY: 65 }];
  pack.portCranes = [{ x: 1000, z: 200, yaw: 0 }, { x: 1300, z: 260, yaw: 0 }];
  pack.skybridge = { x: 1200, z: 900, spanZ: 44, deckY: 215, deckH: 30, towerH: 550 };
  pack.highwayLoop = { points: [{ x: 1500, z: -3200 }, { x: 900, z: -1800 }, { x: 1100, z: 200 }], deckY: 30 };
  pack.stadium = { x: 1500, z: -3400, r: 260 };
  pack.smokePlumes = [{ x: 0, z: 0, h: 200 }, { x: 400, z: 300, h: 260 }];
  pack.treeClusters = new Float32Array([100, 100, 1, -200, 300, 1.2, 500, -500, 0.8]);
  return pack;
}

test('renderer builds <= 16 chunks and <= 28 total draws (6 archetypes + islands + landmarks)', () => {
  const scene = fakeScene();
  const r = createCityRenderer(THREE, testPack(), {
    scene, mergeGeometries, makeCanvasTexture: fakeCanvasTexture(THREE)
  });
  r.mount();
  const s = r.stats();
  assert.ok(s.mounted);
  assert.ok(s.chunkCount <= 16, `chunkCount ${s.chunkCount} > 16`);
  assert.ok(s.drawCalls <= 28, `drawCalls ${s.drawCalls} > 28`);
  assert.equal(s.beaconCount, 5);                    // 210/340/260 m + both 550 m twins
  assert.ok(s.tris >= 500 && s.tris <= 360000, `tris=${s.tris} outside budget`);
  const island = r.group.children.find(o => o.material && o.material.map && o.material.map.image && o.material.map.image.width === 2048);
  assert.ok(island, 'sculpted island mesh with 2048 deck texture missing');
  const landmarks = r.group.children.find(o => o.name === 'harborLandmarks');
  assert.ok(landmarks && landmarks.children.length === 5, `landmark layers=${landmarks && landmarks.children.length}`);
  assert.equal(scene.children.length, 1);
  r.dispose();
});

test('kit variation: same style at different coords yields distinct UV/color attributes', () => {
  const mk = (cx, cz, idx) => {
    const list = [], beacons = [];
    emitBuildingGeometry(THREE, { cx, cz, hx: 28, hz: 22, h: 180, yaw: 0.2, style: 0, idx }, list, beacons);
    return list[0];
  };
  const g1 = mk(-3000, 1000, 3), g2 = mk(2400, -2600, 41);
  const uv1 = Array.from(g1.attributes.uv.array.slice(0, 24)).join(',');
  const uv2 = Array.from(g2.attributes.uv.array.slice(0, 24)).join(',');
  const c1 = Array.from(g1.attributes.color.array.slice(0, 12)).join(',');
  const c2 = Array.from(g2.attributes.color.array.slice(0, 12)).join(',');
  assert.ok(uv1 !== uv2, 'UV phase offsets should differ per building');
  assert.ok(c1 !== c2, 'architectural tint/AO should differ per building');
});

test('updateLighting scales emissiveIntensity day < golden < night without allocating', () => {
  const scene = fakeScene();
  const r = createCityRenderer(THREE, testPack(), {
    scene, mergeGeometries, makeCanvasTexture: fakeCanvasTexture(THREE)
  });
  const mat = r.group.children.find(o => o.material && o.material.emissiveMap).material;
  r.updateLighting(1, 0);
  const day = mat.emissiveIntensity;
  r.updateLighting(0.05, 0.5);
  const golden = mat.emissiveIntensity;
  r.updateLighting(-0.3, 1);
  const night = mat.emissiveIntensity;
  assert.ok(day < golden && golden < night, `day=${day} golden=${golden} night=${night}`);
  assert.ok(Math.abs(night - 1.45) < 1e-9, `night intensity ${night} != 1.45 cap`);
  // 3-arg form: scrolls smoke UV + pulses beacons; 2-arg calls above did not.
  const landmarks = r.group.children.find(o => o.name === 'harborLandmarks');
  const smokeMat = landmarks.children[landmarks.children.length - 1].material;
  assert.equal(smokeMat.map.offset.y, 0, 'smoke offset should be untouched by 2-arg calls');
  const beacons = r.group.children.find(o => o.isInstancedMesh);
  r.updateLighting(0.5, 0.2, 12.3);
  assert.ok(Math.abs(smokeMat.map.offset.y + 0.3075) < 1e-6, `smoke offset.y=${smokeMat.map.offset.y}`);
  assert.ok(beacons.material.color.r < 0.9, `beacon pulse color=${beacons.material.color.r}`);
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
  assert.ok(th.stats().drawCalls > 0 && th.stats().drawCalls <= 28);
  th.unmount();
  assert.equal(th.mounted, false);
  assert.equal(th.stats().drawCalls, 0);
  assert.equal(scene.children.length, 0);
});

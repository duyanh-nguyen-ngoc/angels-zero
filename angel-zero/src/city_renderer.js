// @ts-check
// ANGELS ZERO — Endless Coastal Metropolis renderer (18x18 km SKYLINE_DUEL).
// FREE_FLIGHT-style extruded massing via city_building_kit.js merged into a
// 4x4 chunk grid (<=16 draws) on one PBR material (6-col facade atlas +
// roughness + night emissive, updateLighting day/golden/night), sculpted
// seawall mainland + barrier islands with one merged draw, city_landmarks.js
// overlays (bridges/highway, stadium, trees, horizon skirt, smoke = 5 draws)
// and instanced rooftop beacons — <= 26 draw calls, <= 280k merged tris.

import { disposeObject3D } from './mem.js';
import { paintFacadeAtlas, emitBuildingGeometry, emitSkybridge } from './city_building_kit.js';
import { createCityLandmarks } from './city_landmarks.js';
import { HARBOR_LAYOUT, coastlineX } from './harbor_city_gen.js';

/**
 * @typedef {Object} CityRendererEnv
 * @property {any} scene scene the group mounts into
 * @property {(geometries: any[]) => any} mergeGeometries BufferGeometryUtils.mergeGeometries
 * @property {(size: number, draw: (ctx: any) => void) => any} [makeCanvasTexture]
 */

/**
 * @typedef {Object} CityRenderer
 * @property {any} group
 * @property {() => void} mount
 * @property {() => void} unmount
 * @property {() => void} dispose
 * @property {(sunY: number, duskK: number) => void} updateLighting
 * @property {() => { drawCalls: number, chunkCount: number, beaconCount: number, tris: number, mounted: boolean }} stats
 */

const ATLAS = 1024;
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;

function defaultCanvasTexture(THREE, size, draw) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  draw(ctx);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Land outline points (world coords): mainland coastline + barrier ellipses.
function landOutline() {
  const L = HARBOR_LAYOUT, pts = [];
  pts.push([-9000, -9000], [-9000, 9000]);
  for (let z = 9000; z >= -9000; z -= 300) pts.push([coastlineX(z), z]);
  return pts;
}

/**
 * @param {any} ctx 2d context (2048x2048 over [-half,+half]^2)
 * @param {number} half
 */
function paintDeck(ctx, half) {
  const S = 2048;
  const X = w => (w + half) / (2 * half) * S;
  const L = HARBOR_LAYOUT;
  const mainlandPath = () => {
    ctx.beginPath();
    const pts = landOutline();
    pts.forEach(([px, pz], i) => { if (i === 0) ctx.moveTo(X(px), X(pz)); else ctx.lineTo(X(px), X(pz)); });
    ctx.closePath();
  };
  const islandPath = (cz) => {
    ctx.beginPath();
    for (let k = 0; k <= 48; k++) {
      const th = k / 48 * Math.PI * 2;
      const px = X(L.barrierX + Math.cos(th) * L.barrierRx), py = X(cz + Math.sin(th) * L.barrierRz);
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };
  ctx.fillStyle = '#6a6e70';
  mainlandPath(); ctx.fill();
  islandPath(-L.barrierZ); ctx.fill();
  islandPath(L.barrierZ); ctx.fill();
  ctx.save();
  ctx.beginPath();
  const pts = landOutline();
  pts.forEach(([px, pz], i) => { if (i === 0) ctx.moveTo(X(px), X(pz)); else ctx.lineTo(X(px), X(pz)); });
  ctx.closePath();
  ctx.clip();
  ctx.strokeStyle = 'rgba(12,14,16,0.7)';
  ctx.lineWidth = 6;
  for (let w = -9000; w <= 9000; w += 132) {
    ctx.beginPath(); ctx.moveTo(X(w), 0); ctx.lineTo(X(w), S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, X(w)); ctx.lineTo(S, X(w)); ctx.stroke();
  }
  ctx.restore();
  ctx.save();
  islandPath(-L.barrierZ); ctx.clip();
  ctx.strokeStyle = 'rgba(12,14,16,0.7)';
  ctx.lineWidth = 6;
  for (let w = -4000; w <= -200; w += 132) { ctx.beginPath(); ctx.moveTo(X(w), 0); ctx.lineTo(X(w), S); ctx.stroke(); }
  for (let w = -4000; w <= -200; w += 132) { ctx.beginPath(); ctx.moveTo(0, X(w)); ctx.lineTo(S, X(w)); ctx.stroke(); }
  ctx.restore();
  ctx.save();
  islandPath(L.barrierZ); ctx.clip();
  ctx.strokeStyle = 'rgba(12,14,16,0.7)';
  ctx.lineWidth = 6;
  for (let w = 200; w <= 4000; w += 132) { ctx.beginPath(); ctx.moveTo(X(w), 0); ctx.lineTo(X(w), S); ctx.stroke(); }
  for (let w = 200; w <= 4000; w += 132) { ctx.beginPath(); ctx.moveTo(0, X(w)); ctx.lineTo(S, X(w)); ctx.stroke(); }
  ctx.restore();
  // Breakout avenues: N-S waterfront boulevard + diagonal arterial.
  ctx.fillStyle = '#7d8388';
  ctx.fillRect(X(L.avenue1X - L.avenueHalf), 0, X(L.avenueHalf * 2) - X(0), S);
  ctx.strokeStyle = '#7d8388';
  ctx.lineWidth = X(L.avenueHalf * 2) - X(0);
  ctx.beginPath(); ctx.moveTo(X(L.avenue2.x0), X(L.avenue2.z0)); ctx.lineTo(X(L.avenue2.x1), X(L.avenue2.z1)); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let w = -9000; w <= 9000; w += 48) ctx.fillRect(X(L.avenue1X - 2), X(w), Math.max(2, X(2) - X(-2)), X(w + 22) - X(w));
  // Parks + stadium apron.
  ctx.fillStyle = '#46683c';
  for (const p of L.parks) ctx.fillRect(X(p.x0), X(p.z0), X(p.x1) - X(p.x0), X(p.z1) - X(p.z0));
  ctx.beginPath(); ctx.arc(X(L.barrierX), X(L.barrierZ), X(500) - X(0), 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8b8f7d';
  ctx.fillStyle = '#9aa0a3';
  ctx.beginPath(); ctx.arc(X(L.stadium.x), X(L.stadium.z), X(L.stadium.r + 60) - X(0), 0, Math.PI * 2); ctx.fill();
}

/**
 * @param {any} THREE
 * @param {{ halfExtent: number, count: number, buildings: Int16Array, yMin?: Float32Array, bridges?: any[], skybridge?: any, highwayLoop?: any, stadium?: any, smokePlumes?: any[], treeClusters?: Float32Array }} pack
 * @param {CityRendererEnv} env
 * @returns {CityRenderer}
 */
export function createCityRenderer(THREE, pack, env) {
  const scene = env.scene;
  const makeTex = env.makeCanvasTexture || ((size, draw) => defaultCanvasTexture(THREE, size, draw));
  const half = pack.halfExtent;
  const B = pack.buildings;
  const YM = pack.yMin || null;
  const count = pack.count;
  const group = new THREE.Group();
  group.name = 'harborCity';
  let mounted = false;
  let disposed = false;
  let tris = 0;

  const atlas = makeTex(ATLAS, (ctx) => paintFacadeAtlas(ctx, 0, ATLAS));
  const roughTex = makeTex(ATLAS, (ctx) => paintFacadeAtlas(ctx, 1, ATLAS));
  const emissiveTex = makeTex(ATLAS, (ctx) => paintFacadeAtlas(ctx, 2, ATLAS));
  const cityMat = new THREE.MeshStandardMaterial({
    map: atlas, roughnessMap: roughTex, emissiveMap: emissiveTex, emissive: 0xffffff,
    emissiveIntensity: 0.04, vertexColors: true,
    roughness: 0.92, metalness: 0.15, envMapIntensity: 1.35
  });

  // Pre-scan the elevated skybridge span (drawn once with the twin shafts).
  let skySpan = pack.skybridge ? { cx: pack.skybridge.x, cz: pack.skybridge.z, hx: 133, hz: 22, y0: pack.skybridge.deckY, y1: pack.skybridge.deckY + pack.skybridge.deckH } : null;
  if (!skySpan && YM) {
    for (let i = 0; i < count; i++) {
      if (YM[i] >= 200) {
        const o = i * 8;
        skySpan = { cx: B[o], cz: B[o + 1], hx: B[o + 2], hz: B[o + 3], y0: YM[i], y1: YM[i] + B[o + 4] };
        break;
      }
    }
  }

  // --- merged building chunks (4x4) via the footprint kit ---
  const chunkGeos = Array.from({ length: 16 }, () => []);
  const beaconPos = [];
  let skyDrawn = false;
  for (let i = 0; i < count; i++) {
    const yMin = YM ? YM[i] : 0;
    if (yMin > 0) continue;   // elevated spans: skybridge/bridges/highway drawn elsewhere
    const o = i * 8;
    if (B[o + 7] === 8) continue;   // stadium collider box (landmarks draw the bowl)
    const cx = B[o], cz = B[o + 1];
    const chunkIdx = Math.max(0, Math.min(3, Math.floor((cz + half) / (2 * half) * 4))) * 4 +
      Math.max(0, Math.min(3, Math.floor((cx + half) / (2 * half) * 4)));
    const list = chunkGeos[chunkIdx];
    const style = B[o + 6] > 5 ? 5 : B[o + 6];
    emitBuildingGeometry(THREE, {
      cx, cz, hx: B[o + 2], hz: B[o + 3], h: B[o + 4], yaw: B[o + 5] / 10000, style, idx: i
    }, list, beaconPos);
    if (!skyDrawn && skySpan && style === 5 && cx < skySpan.cx) {
      skyDrawn = true;
      emitSkybridge(THREE, skySpan, list);
    }
  }
  const beaconCount = beaconPos.length / 3;
  const chunks = [];
  let towerChunks = 0;
  for (const list of chunkGeos) {
    if (!list.length) continue;
    const merged = env.mergeGeometries(list);
    for (const g of list) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    tris += (merged.index ? merged.index.count : merged.attributes.position.count) / 3;
    const mesh = new THREE.Mesh(merged, cityMat);
    mesh.matrixAutoUpdate = false;
    group.add(mesh); chunks.push(mesh); towerChunks++;
  }

  // --- rooftop aviation beacons (one instanced draw) ---
  if (beaconCount > 0) {
    const bGeo = new THREE.SphereGeometry(2.2, 8, 6);
    const bMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a, toneMapped: false, fog: false });
    const beacons = new THREE.InstancedMesh(bGeo, bMat, beaconCount);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < beaconCount; i++) {
      m4.makeTranslation(beaconPos[i * 3], beaconPos[i * 3 + 1], beaconPos[i * 3 + 2]);
      beacons.setMatrixAt(i, m4);
    }
    beacons.instanceMatrix.needsUpdate = true;
    beacons.frustumCulled = false;
    group.add(beacons); chunks.push(beacons);
  }

  // --- sculpted seawall landmass: mainland + barrier islands + piers (1 draw) ---
  {
    const L = HARBOR_LAYOUT;
    const shapes = [];
    const main = new THREE.Shape();
    landOutline().forEach(([px, pz], i) => { if (i === 0) main.moveTo(px, -pz); else main.lineTo(px, -pz); });
    shapes.push(main);
    for (const czC of [-L.barrierZ, L.barrierZ]) {
      const s = new THREE.Shape();
      s.absellipse(L.barrierX, -czC, L.barrierRx, L.barrierRz, 0, Math.PI * 2);
      shapes.push(s);
    }
    const parts = [];
    const landGeo = new THREE.ExtrudeGeometry(shapes, { depth: 10, bevelEnabled: false });
    landGeo.rotateX(-Math.PI / 2);
    landGeo.translate(0, -6, 0);
    parts.push(landGeo);
    for (let z = -8800; z <= 8800; z += 450) {
      const pier = new THREE.BoxGeometry(130, 6, 34).toNonIndexed();
      pier.translate(coastlineX(z) + 55, 1, z);
      parts.push(pier);
    }
    for (const czC of [-L.barrierZ, L.barrierZ]) {
      for (let z = czC - L.barrierRz + 150; z <= czC + L.barrierRz - 150; z += 450) {
        const e = ((z - czC) / L.barrierRz) ** 2;
        if (e > 0.92) continue;
        const xEdge = L.barrierX - L.barrierRx * Math.sqrt(1 - e);
        const pier = new THREE.BoxGeometry(110, 6, 30).toNonIndexed();
        pier.translate(xEdge - 42, 1, z);
        parts.push(pier);
      }
    }
    for (const g of parts) {
      const posA = g.attributes.position, norA = g.attributes.normal;
      const colArr = new Float32Array(posA.count * 3);
      for (let v = 0; v < posA.count; v++) {
        const ny = Math.abs(norA.getY(v));
        const c = ny > 0.9 ? 1.0 : ny < 0.1 ? 0.28 : 0.5;
        colArr[v * 3] = colArr[v * 3 + 1] = colArr[v * 3 + 2] = c;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    }
    const merged = env.mergeGeometries(parts);
    for (const g of parts) g.dispose();
    if (merged) {
      const posA = merged.attributes.position, uvA = merged.attributes.uv;
      for (let v = 0; v < posA.count; v++) uvA.setXY(v, (posA.getX(v) + half) / (2 * half), (half - posA.getZ(v)) / (2 * half));
      tris += (merged.index ? merged.index.count : posA.count) / 3;
      const islandMesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ map: makeTex(2048, (ctx) => paintDeck(ctx, half)), vertexColors: true, roughness: 0.95, metalness: 0.02 }));
      islandMesh.matrixAutoUpdate = false;
      group.add(islandMesh); chunks.push(islandMesh);
    }
  }

  // --- landmarks: bridges/highway, stadium, trees, horizon skirt, smoke ---
  const landmarks = createCityLandmarks(THREE, pack, { mergeGeometries: env.mergeGeometries, makeCanvasTexture: makeTex });
  if (landmarks.group.children.length) group.add(landmarks.group);
  tris += landmarks.tris;
  const landmarkDraws = landmarks.drawCalls;

  return {
    group,
    mount() { if (mounted || disposed) return; mounted = true; scene.add(group); },
    unmount() { if (!mounted) return; mounted = false; scene.remove(group); },
    dispose() {
      if (disposed) return;
      this.unmount(); disposed = true;
      disposeObject3D(group, { materials: true, textures: true, zeroCanvas: true });
      chunks.length = 0; tris = 0;
    },
    updateLighting(sunY, duskK) {
      if (disposed) return;
      const v = 0.04 + 0.51 * clamp01(duskK || 0) + 0.9 * clamp01((0.18 - sunY) / 0.3);
      cityMat.emissiveIntensity = v > 1.45 ? 1.45 : v;
    },
    stats() {
      return { drawCalls: mounted && !disposed ? chunks.length + landmarkDraws : 0, chunkCount: towerChunks, beaconCount, tris: Math.round(tris), mounted };
    }
  };
}

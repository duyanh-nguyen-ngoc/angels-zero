// @ts-check
// ANGELS ZERO — merged Manhattan skyline renderer (v1.3.2 Task 3).
// Builds the baked AZC1 towers into a 4x4 grid of merged, frustum-culled
// chunks (<= 16 draw calls) sharing one MeshStandardMaterial with a
// procedural 512px window/concrete atlas, floor-scaled UVs and per-vertex
// vertical AO/tint; plus one instanced rooftop-beacon mesh and one
// street/river ground plane. Total: <= 18 draw calls.
// Node-testable: the canvas factory and mergeGeometries are injected
// (defaults use document canvases, as in the browser).

import { disposeObject3D } from './mem.js';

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
 * @property {() => { drawCalls: number, chunkCount: number, beaconCount: number, tris: number, mounted: boolean }} stats
 */

const ATLAS = 512;
const STYLE_TINTS = [
  [0.92, 0.94, 0.98],   // glass curtain wall
  [1.0, 0.97, 0.9],     // limestone
  [0.82, 0.78, 0.72]    // granite / bronze
];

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

/**
 * @param {any} THREE
 * @param {{ halfExtent: number, count: number, buildings: Int16Array }} pack
 * @param {CityRendererEnv} env
 * @returns {CityRenderer}
 */
export function createCityRenderer(THREE, pack, env) {
  const scene = env.scene;
  const makeTex = env.makeCanvasTexture || ((size, draw) => defaultCanvasTexture(THREE, size, draw));
  const half = pack.halfExtent;
  const B = pack.buildings;
  const count = pack.count;
  const group = new THREE.Group();
  group.name = 'manhattanCity';
  let mounted = false;
  let disposed = false;
  let tris = 0;

  // --- procedural window/concrete atlas (512x512, one tile = one office bay) ---
  const atlas = makeTex(ATLAS, (ctx) => {
    ctx.fillStyle = '#565d63';
    ctx.fillRect(0, 0, ATLAS, ATLAS);
    // concrete spandrel bands + lit/unlit window grid
    for (let y = 0; y < ATLAS; y += 32) {
      ctx.fillStyle = '#454b52';
      ctx.fillRect(0, y, ATLAS, 10);
      for (let x = 0; x < ATLAS; x += 32) {
        const lit = ((x * 31 + y * 17) % 7) < 2;
        ctx.fillStyle = lit ? '#cfe4f2' : '#232a31';
        ctx.fillRect(x + 4, y + 13, 24, 16);
        ctx.fillStyle = 'rgba(255,255,255,0.20)';
        ctx.fillRect(x + 4, y + 13, 24, 4);
      }
    }
    // roof band (top face UV target): dark gravel + penthouse block
    ctx.fillStyle = '#33383c';
    ctx.fillRect(0, ATLAS - 26, ATLAS, 26);
    ctx.fillStyle = '#26292c';
    ctx.fillRect(120, ATLAS - 44, 90, 18);
    ctx.fillRect(320, ATLAS - 38, 60, 12);
  });
  const cityMat = new THREE.MeshStandardMaterial({ map: atlas, vertexColors: true, roughness: 0.88, metalness: 0.12 });

  // --- merged tower chunks (4x4 over [-half, half]^2) ---
  const chunkGeos = Array.from({ length: 16 }, () => []);
  let beaconCount = 0;
  const beaconPos = [];
  for (let i = 0; i < count; i++) {
    const o = i * 8;
    const cx = B[o], cz = B[o + 1], hx = B[o + 2], hz = B[o + 3], h = B[o + 4];
    const yaw = B[o + 5] / 10000, style = B[o + 6] & 3;
    const geo = new THREE.BoxGeometry(hx * 2, h, hz * 2);
    // floor UVs: scale per-face so windows read one bay per ~6 m / floor per ~3.2 m
    const uv = geo.attributes.uv;
    const posA = geo.attributes.position;
    const colArr = new Float32Array(posA.count * 3);
    const tint = STYLE_TINTS[style];
    const jit = 0.9 + ((i * 37) % 10) * 0.02;
    for (let v = 0; v < posA.count; v++) {
      const face = Math.floor(v / 4);           // BoxGeometry face order: px nx py ny pz nz
      const yLocal = posA.getY(v);
      if (face === 2) {                          // roof: remap into the atlas roof band
        uv.setXY(v, uv.getX(v) * 0.9 + 0.05, 0.93 + uv.getY(v) * 0.06);
      } else if (face === 3) {                   // underside: plain dark
        uv.setXY(v, 0, 0);
      } else {
        uv.setXY(v, uv.getX(v) * (Math.max(hx, hz) * 2 / 6), uv.getY(v) * (h / 3.2));
      }
      const ao = (0.52 + 0.48 * ((yLocal + h / 2) / h)) * jit;   // vertical AO: dark base -> bright crown
      colArr[v * 3] = tint[0] * ao;
      colArr[v * 3 + 1] = tint[1] * ao;
      colArr[v * 3 + 2] = tint[2] * ao;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    geo.rotateY(yaw);
    geo.translate(cx, h / 2, cz);
    const gx = Math.max(0, Math.min(3, Math.floor((cx + half) / (2 * half) * 4)));
    const gz = Math.max(0, Math.min(3, Math.floor((cz + half) / (2 * half) * 4)));
    chunkGeos[gz * 4 + gx].push(geo);
    if (h >= 150) { beaconCount++; beaconPos.push(cx, h + 2, cz); }
  }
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
    group.add(mesh);
    chunks.push(mesh);
    towerChunks++;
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
    group.add(beacons);
    chunks.push(beacons);
  }

  // --- street-grid + river ground (one draw) ---
  const groundTex = makeTex(ATLAS, (ctx) => {
    ctx.fillStyle = '#3a3f42';
    ctx.fillRect(0, 0, ATLAS, ATLAS);
    ctx.fillStyle = '#274b63';                                     // Hudson (west) + East River (east)
    ctx.fillRect(0, 0, ATLAS * 0.14, ATLAS);
    ctx.fillRect(ATLAS * 0.88, 0, ATLAS * 0.12, ATLAS);
    ctx.strokeStyle = '#5a6066';
    ctx.lineWidth = 3;
    for (let i = 0; i <= ATLAS; i += 32) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, ATLAS); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(ATLAS, i); ctx.stroke();
    }
    ctx.strokeStyle = '#6d7278';
    ctx.lineWidth = 7;
    for (let i = 0; i <= ATLAS; i += 128) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, ATLAS); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(ATLAS, i); ctx.stroke();
    }
  });
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(half * 2, half * 2),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1, metalness: 0 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.5;
  group.add(ground);
  chunks.push(ground);

  return {
    group,
    mount() {
      if (mounted || disposed) return;
      mounted = true;
      scene.add(group);
    },
    unmount() {
      if (!mounted) return;
      mounted = false;
      scene.remove(group);
    },
    dispose() {
      if (disposed) return;
      this.unmount();
      disposed = true;
      disposeObject3D(group);
      chunks.length = 0;
      tris = 0;
    },
    stats() {
      return {
        drawCalls: mounted && !disposed ? chunks.length : 0,
        chunkCount: towerChunks,
        beaconCount,
        tris: Math.round(tris),
        mounted
      };
    }
  };
}

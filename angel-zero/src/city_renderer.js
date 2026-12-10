// @ts-check
// ANGELS ZERO — merged Manhattan skyline renderer (v1.4 visual overhaul).
// Builds the baked AZC1 towers into a 4x4 grid of merged, frustum-culled
// chunks (<= 16 draw calls) sharing one MeshStandardMaterial: a 1024px
// 4-column architectural facade atlas (glass / silver-steel / limestone /
// bronze) + matching roughnessMap, per-style tiled floor UVs, vertical AO,
// stepped setbacks + penthouses (h>=120m) and spires (h>=240m); plus one
// instanced rooftop-beacon mesh and one real-satellite ground plane
// alpha-masked to the animated ocean. Total: <= 18 draw calls.
// Node-testable: the canvas factory and mergeGeometries are injected
// (defaults use document canvases, as in the browser).

import { disposeObject3D } from './mem.js';

/**
 * @typedef {Object} CityRendererEnv
 * @property {any} scene scene the group mounts into
 * @property {(geometries: any[]) => any} mergeGeometries BufferGeometryUtils.mergeGeometries
 * @property {(size: number, draw: (ctx: any) => void) => any} [makeCanvasTexture]
 * @property {string} [groundUrl] satellite ground texture URL (browser path)
 */

/**
 * @typedef {Object} CityRenderer
 * @property {any} group
 * @property {() => void} mount
 * @property {() => void} unmount
 * @property {() => void} dispose
 * @property {() => { drawCalls: number, chunkCount: number, beaconCount: number, tris: number, mounted: boolean }} stats
 */

const ATLAS = 1024;
const STYLE_TINTS = [
  [0.92, 0.99, 1.06],   // 0 reflective blue-cyan curtain glass
  [1.0, 1.0, 1.02],     // 1 bright silver-steel mullions
  [1.04, 0.99, 0.89],   // 2 warm sunlit limestone / Art-Deco masonry
  [0.93, 0.87, 0.78]    // 3 dark bronze / granite mid-rise
];
const fract = v => v - Math.floor(v);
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

// 4-column facade painting shared by color + roughness passes (identical
// geometry, grayscale values for roughness). Column = 256px = 8 bays across,
// 8 floors down; pattern tiles so fract() UVs seam invisibly.
const FACADE = [
  { spand: '#54626e', panes: ['#8fc6dd', '#2e4a5e', '#b5dcee', '#40657d'], roughPane: '#383838', roughSpand: '#e0e0e0' },  // glass: glossy 0.22
  { spand: '#8d969e', panes: ['#c3ccd2', '#79828a', '#dfe6ea', '#9aa4ac'], roughPane: '#5a5a5a', roughSpand: '#cccccc' },  // steel: polished 0.35
  { spand: '#b39b78', panes: ['#5d6a72', '#39434a', '#71808a', '#2e383e'], roughPane: '#c8c8c8', roughSpand: '#ebebeb' },  // limestone: matte 0.78 glass
  { spand: '#4f4a44', panes: ['#6b5f4c', '#37312b', '#857761', '#4c4335'], roughPane: '#969696', roughSpand: '#e0e0e0' }   // bronze: satin 0.59
];

/**
 * @param {any} ctx 2d context
 * @param {boolean} rough true paints the roughnessMap instead of albedo
 */
function paintFacade(ctx, rough) {
  const colW = ATLAS / 4, roofH = 40, sideY = 64, bandH = 120;
  for (let c = 0; c < 4; c++) {
    const x0 = c * colW, pal = FACADE[c];
    ctx.fillStyle = rough ? pal.roughSpand : pal.spand;
    ctx.fillRect(x0, 0, colW, ATLAS);
    // roof strip (canvas top = UV v~1): dark gravel + penthouse blocks
    ctx.fillStyle = rough ? '#e0e0e0' : '#26292c';
    ctx.fillRect(x0, 0, colW, roofH);
    ctx.fillStyle = rough ? '#c8c8c8' : '#17191c';
    ctx.fillRect(x0 + 30, 8, 70, 22);
    ctx.fillRect(x0 + 140, 12, 52, 18);
    ctx.fillRect(x0 + 210, 6, 34, 24);
    // floor bands: spandrel + window bay grid
    for (let y = sideY; y < ATLAS; y += bandH) {
      ctx.fillStyle = rough ? pal.roughSpand : pal.spand;
      ctx.fillRect(x0, y, colW, bandH);
      for (let x = x0; x < x0 + colW; x += 32) {
        const pick = ((x * 31 + y * 17 + c * 13) % 7 + 7) % 7;
        ctx.fillStyle = rough ? pal.roughPane : pal.panes[pick % pal.panes.length];
        const inset = c === 2 ? 8 : 4;               // limestone: smaller punched windows
        ctx.fillRect(x + inset, y + 34, 32 - inset * 2, 62);
        if (!rough) {                                 // sky streak on the pane head
          ctx.fillStyle = 'rgba(255,255,255,0.22)';
          ctx.fillRect(x + inset, y + 34, 32 - inset * 2, 8);
        }
        ctx.fillStyle = rough ? pal.roughPane : '#1d2126';   // mullion
        ctx.fillRect(x, y + 30, 3, bandH - 30);
      }
      ctx.fillStyle = rough ? pal.roughSpand : 'rgba(0,0,0,0.28)';
      ctx.fillRect(x0, y + bandH - 5, colW, 5);
    }
    ctx.fillStyle = rough ? '#383838' : '#14161a';   // column joint shadow
    ctx.fillRect(x0, 0, 3, ATLAS);
  }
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

  // --- architectural facade atlas + roughnessMap (1024x1024, 4 styles) ---
  const atlas = makeTex(ATLAS, (ctx) => paintFacade(ctx, false));
  const roughTex = makeTex(ATLAS, (ctx) => paintFacade(ctx, true));
  const cityMat = new THREE.MeshStandardMaterial({
    map: atlas, roughnessMap: roughTex, vertexColors: true,
    roughness: 0.92, metalness: 0.42, envMapIntensity: 1.35
  });

  // One tower part (box) with style-column UVs + vertical AO vertex colors.
  // mode 'side': tiled floors in the style column; 'dark': roof-strip UVs.
  function towerPart(w, hh, d, yBase, yaw, cx, cz, style, mode, hTotal, jit) {
    const geo = new THREE.BoxGeometry(w, hh, d);
    const uv = geo.attributes.uv, posA = geo.attributes.position;
    const colArr = new Float32Array(posA.count * 3);
    const tint = STYLE_TINTS[style], u0 = style * 0.25;
    for (let v = 0; v < posA.count; v++) {
      const face = Math.floor(v / 4);           // BoxGeometry face order: px nx py ny pz nz
      const worldY = yBase + posA.getY(v) + hh / 2;
      if (mode === 'dark' || face === 2) {
        uv.setXY(v, u0 + 0.03 + fract(uv.getX(v) * (w / 6) / 8) * 0.22, 0.975);
      } else if (face === 3) {
        uv.setXY(v, u0 + 0.01, 0.02);
      } else {
        const along = (face === 0 || face === 1) ? d : w;
        uv.setXY(v,
          u0 + fract(uv.getX(v) * (along / 6) / 8) * 0.25,
          fract(uv.getY(v) * (hh / 3.4) / 8) * 0.94);
      }
      const ao = mode === 'dark' ? 0.34 : (0.42 + 0.62 * clamp01(worldY / Math.max(hTotal, 1))) * jit;
      colArr[v * 3] = tint[0] * ao;
      colArr[v * 3 + 1] = tint[1] * ao;
      colArr[v * 3 + 2] = tint[2] * ao;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    geo.rotateY(yaw);
    geo.translate(cx, yBase + hh / 2, cz);
    return geo;
  }

  // --- merged tower chunks (4x4 over [-half, half]^2) ---
  const chunkGeos = Array.from({ length: 16 }, () => []);
  let beaconCount = 0;
  const beaconPos = [];
  for (let i = 0; i < count; i++) {
    const o = i * 8;
    const cx = B[o], cz = B[o + 1], hx = B[o + 2], hz = B[o + 3], h = B[o + 4];
    const yaw = B[o + 5] / 10000, style = B[o + 6] & 3;
    const jit = 0.92 + ((i * 37) % 10) * 0.016;
    const shaftH = h >= 120 ? h * 0.78 : h;
    const chunkIdx = Math.max(0, Math.min(3, Math.floor((cz + half) / (2 * half) * 4))) * 4 +
      Math.max(0, Math.min(3, Math.floor((cx + half) / (2 * half) * 4)));
    chunkGeos[chunkIdx].push(towerPart(hx * 2, shaftH, hz * 2, 0, yaw, cx, cz, style, 'side', h, jit));
    let topY = shaftH;
    if (h >= 120) {
      chunkGeos[chunkIdx].push(towerPart(hx * 2 * 0.72, h * 0.22, hz * 2 * 0.72, shaftH, yaw, cx, cz, style, 'side', h, jit));
      const pentH = Math.max(4, h * 0.045);
      chunkGeos[chunkIdx].push(towerPart(hx * 2 * 0.36, pentH, hz * 2 * 0.36, h, yaw, cx, cz, style, 'dark', h, jit));
      topY = h + pentH;
    }
    if (h >= 240) {
      const spireH = Math.max(18, Math.min(35, h * 0.12));
      const spGeo = new THREE.CylinderGeometry(0.7, Math.max(2, Math.min(hx, hz) * 0.35), spireH, 6, 1);
      const spUv = spGeo.attributes.uv, spPos = spGeo.attributes.position;
      const spCol = new Float32Array(spPos.count * 3);
      const spTint = STYLE_TINTS[style];
      for (let v = 0; v < spPos.count; v++) {
        spUv.setXY(v, style * 0.25 + spUv.getX(v) * 0.25, spUv.getY(v) * 0.5);
        spCol[v * 3] = spTint[0] * 0.55; spCol[v * 3 + 1] = spTint[1] * 0.55; spCol[v * 3 + 2] = spTint[2] * 0.55;
      }
      spGeo.setAttribute('color', new THREE.BufferAttribute(spCol, 3));
      spGeo.rotateY(yaw);
      spGeo.translate(cx, topY + spireH / 2, cz);
      chunkGeos[chunkIdx].push(spGeo);
      topY += spireH;
    }
    if (h >= 150) { beaconCount++; beaconPos.push(cx, topY + 2, cz); }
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

  // --- real satellite ground (one draw), alpha-masked to the ocean ---
  // Browser: TextureLoader streams manhattan_ground.webp; a procedural street
  // canvas shows until it arrives (and forever if the fetch fails / in tests).
  const groundMat = new THREE.MeshStandardMaterial({
    roughness: 1, metalness: 0, transparent: true, alphaTest: 0.08,
    polygonOffset: true, polygonOffsetFactor: -1
  });
  let groundFallback = null;
  const fallbackDraw = (ctx) => {
    ctx.fillStyle = '#3a3f42';
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#274b63';
    ctx.fillRect(0, 0, 512 * 0.14, 512);
    ctx.fillRect(512 * 0.88, 0, 512 * 0.12, 512);
    ctx.strokeStyle = '#5a6066';
    ctx.lineWidth = 3;
    for (let gy = 0; gy <= 512; gy += 32) {
      ctx.beginPath(); ctx.moveTo(gy, 0); ctx.lineTo(gy, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(512, gy); ctx.stroke();
    }
  };
  if (!env.makeCanvasTexture && env.groundUrl && THREE.TextureLoader) {
    groundFallback = makeTex(512, fallbackDraw);
    groundMat.map = groundFallback;
    new THREE.TextureLoader().load(env.groundUrl, (tex) => {
      if (disposed) { tex.dispose(); return; }
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      groundMat.map = tex;
      groundMat.needsUpdate = true;
      if (groundFallback) { groundFallback.dispose(); groundFallback = null; }
    }, undefined, () => {});
  } else {
    groundMat.map = makeTex(512, fallbackDraw);
  }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, half * 2), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 1.2;   // clear of the animated ocean swell (y=0), zero z-fighting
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

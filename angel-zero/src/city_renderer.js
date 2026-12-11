// @ts-check
// ANGELS ZERO — Harbor Bay Metropolis renderer (10x10 km SKYLINE_DUEL).
// Sculpted seawall islands/piers (1 merged draw), 6 skyscraper archetypes in a
// 4x4 chunk grid (<=16 draws) on one PBR material (facade atlas + roughness +
// emissive day/night), twin cable-stayed bridges (1 draw), beacons (1 draw).
import { disposeObject3D } from './mem.js';
import { HARBOR_LAYOUT } from './harbor_city_gen.js';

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
const STYLE_TINTS = [
  [0.92, 0.99, 1.06],   // facade col 0: reflective blue-cyan curtain glass
  [1.0, 1.0, 1.02],     // facade col 1: bright silver-steel mullions
  [1.04, 0.99, 0.89],   // facade col 2: warm sunlit limestone / Art-Deco
  [0.93, 0.87, 0.78]    // facade col 3: dark bronze / granite
];
// Archetype style -> facade column: 0 cyl glass, 1 octagon steel, 2 deco
// limestone, 3 canted glass, 4 terraced bronze, 5 twin glass.
const ARCH_COL = [0, 1, 2, 0, 3, 0];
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

// 4-column facade painting shared by albedo / roughness / emissive passes
// (identical geometry; mode 0 albedo, 1 roughness grayscale, 2 emissive).
// Column = 256px = 8 bays across, 8 floors down; tiles so fract() UVs seam.
const FACADE = [
  { spand: '#71838f', panes: ['#a8d8ec', '#4d6f88', '#cfeaf8', '#6d93ad'], roughPane: '#383838', roughSpand: '#e0e0e0' },
  { spand: '#a7b0b8', panes: ['#d3dade', '#98a2aa', '#e8eef2', '#b4bec6'], roughPane: '#5a5a5a', roughSpand: '#cccccc' },
  { spand: '#c4ab87', panes: ['#7d8b94', '#55616a', '#93a2ab', '#47525a'], roughPane: '#c8c8c8', roughSpand: '#ebebeb' },
  { spand: '#6b6459', panes: ['#8a7a63', '#554c40', '#a08b6f', '#6f6152'], roughPane: '#969696', roughSpand: '#e0e0e0' }
];
const EMISSIVE_LIT = ['#ffb45c', '#000000', '#000000', '#cfe6ff', '#000000', '#ffd9a0', '#000000'];

/**
 * @param {any} ctx 2d context
 * @param {number} mode 0 albedo, 1 roughness, 2 emissive
 */
function paintFacade(ctx, mode) {
  const colW = ATLAS / 4, roofH = 40, sideY = 64, bandH = 120;
  for (let c = 0; c < 4; c++) {
    const x0 = c * colW, pal = FACADE[c];
    ctx.fillStyle = mode === 2 ? '#000000' : mode === 1 ? pal.roughSpand : pal.spand;
    ctx.fillRect(x0, 0, colW, ATLAS);
    ctx.fillStyle = mode === 2 ? '#000000' : mode === 1 ? '#e0e0e0' : '#26292c';
    ctx.fillRect(x0, 0, colW, roofH);
    ctx.fillStyle = mode === 2 ? '#000000' : mode === 1 ? '#c8c8c8' : '#17191c';
    ctx.fillRect(x0 + 30, 8, 70, 22); ctx.fillRect(x0 + 140, 12, 52, 18); ctx.fillRect(x0 + 210, 6, 34, 24);
    for (let y = sideY; y < ATLAS; y += bandH) {
      ctx.fillStyle = mode === 2 ? '#000000' : mode === 1 ? pal.roughSpand : pal.spand;
      ctx.fillRect(x0, y, colW, bandH);
      for (let x = x0; x < x0 + colW; x += 32) {
        const pick = ((x * 31 + y * 17 + c * 13) % 7 + 7) % 7;
        ctx.fillStyle = mode === 2 ? EMISSIVE_LIT[pick] : mode === 1 ? pal.roughPane : pal.panes[pick % pal.panes.length];
        const inset = c === 2 ? 8 : 4;
        ctx.fillRect(x + inset, y + 34, 32 - inset * 2, 62);
        if (mode === 0) {
          ctx.fillStyle = 'rgba(255,255,255,0.22)';
          ctx.fillRect(x + inset, y + 34, 32 - inset * 2, 8);
        }
        ctx.fillStyle = mode === 2 ? '#000000' : mode === 1 ? pal.roughPane : '#1d2126';
        ctx.fillRect(x, y + 30, 3, bandH - 30);
      }
      if (mode !== 2) {
        ctx.fillStyle = mode === 1 ? pal.roughSpand : 'rgba(0,0,0,0.28)';
        ctx.fillRect(x0, y + bandH - 5, colW, 5);
      }
    }
    ctx.fillStyle = mode === 2 ? '#000000' : mode === 1 ? '#383838' : '#14161a';
    ctx.fillRect(x0, 0, 3, ATLAS);
  }
}

// World-space island outline (shared by the 3D seawall and the deck canvas).
function islandRadius(theta) {
  return 1 + 0.02 * Math.sin(3 * theta) + 0.015 * Math.sin(7 * theta + 1.3);
}

/**
 * @param {any} ctx 2d context (2048x2048, world-mapped over [-5000,5000]^2)
 */
function paintDeck(ctx) {
  const S = 2048, half = 5000;
  const X = wx => (wx + half) / (2 * half) * S;
  const L = HARBOR_LAYOUT;
  const islandPath = () => {
    ctx.beginPath();
    for (let k = 0; k <= 72; k++) {
      const th = k / 72 * Math.PI * 2, r = islandRadius(th);
      const px = X(Math.cos(th) * L.islandRx * r), py = X(Math.sin(th) * L.islandRz * r);
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };
  ctx.fillStyle = '#6a6e70';
  islandPath(); ctx.fill();
  ctx.fillRect(X(-5000), X(-2300), X(-2750) - X(-5000), X(2300) - X(-2300));
  ctx.fillRect(X(2750), X(-2300), X(5000) - X(2750), X(2300) - X(-2300));
  // Street grid clipped to the landmass.
  ctx.save();
  ctx.beginPath();
  islandPath();
  ctx.moveTo(X(-5000), X(-2300)); ctx.lineTo(X(-2750), X(-2300)); ctx.lineTo(X(-2750), X(2300)); ctx.lineTo(X(-5000), X(2300)); ctx.closePath();
  ctx.moveTo(X(2750), X(-2300)); ctx.lineTo(X(5000), X(-2300)); ctx.lineTo(X(5000), X(2300)); ctx.lineTo(X(2750), X(2300)); ctx.closePath();
  ctx.clip();
  ctx.strokeStyle = 'rgba(12,14,16,0.7)';
  ctx.lineWidth = 7;
  for (let w = -5000; w <= 5000; w += 110) {
    ctx.beginPath(); ctx.moveTo(X(w), 0); ctx.lineTo(X(w), S); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, X(w)); ctx.lineTo(S, X(w)); ctx.stroke();
  }
  // Boulevards: lighter asphalt + dashed centre lines.
  ctx.fillStyle = '#7d8388';
  ctx.fillRect(X(-60), X(-2600), X(60) - X(-60), X(2600) - X(-2600));
  ctx.fillRect(X(-1800), X(L.ewBoulevardZ - 60), X(1800) - X(-1800), X(60) - X(-60));
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let w = -2600; w <= 2600; w += 44) {
    ctx.fillRect(X(-2), X(w), X(2) - X(-2) + 1, X(w + 20) - X(w));
    if (w >= -1800) ctx.fillRect(X(w), X(L.ewBoulevardZ - 2), X(w + 20) - X(w), X(2) - X(-2) + 1);
  }
  // Central Park: greenbelt, paths, pond.
  ctx.fillStyle = '#46683c';
  ctx.fillRect(X(L.park.x0), X(L.park.z0), X(L.park.x1) - X(L.park.x0), X(L.park.z1) - X(L.park.z0));
  ctx.fillStyle = '#8b8f7d';
  ctx.fillRect(X(-14), X(L.park.z0), X(14) - X(-14), X(L.park.z1) - X(L.park.z0)); ctx.fillRect(X(L.park.x0), X(-980), X(L.park.x1) - X(L.park.x0), X(28) - X(-28));
  ctx.fillStyle = '#3c6e8f';
  ctx.fillRect(X(-130), X(-1150), X(130) - X(-130), X(-760) - X(-1150));
  ctx.restore();
}

/**
 * @param {any} THREE
 * @param {{ halfExtent: number, count: number, buildings: Int16Array, yMin?: Float32Array, bridges?: any[], skybridge?: any }} pack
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

  const atlas = makeTex(ATLAS, (ctx) => paintFacade(ctx, 0));
  const roughTex = makeTex(ATLAS, (ctx) => paintFacade(ctx, 1));
  const emissiveTex = makeTex(ATLAS, (ctx) => paintFacade(ctx, 2));
  const cityMat = new THREE.MeshStandardMaterial({
    map: atlas, roughnessMap: roughTex, emissiveMap: emissiveTex, emissive: 0xffffff,
    emissiveIntensity: 0.04, vertexColors: true,
    roughness: 0.92, metalness: 0.15, envMapIntensity: 1.35
  });
  // --- geometry painters: facade-column UVs + vertical AO vertex colors ---
  function paintBox(geo, w, d, hh, yBase, col, mode, hTotal, jit) {
    const uv = geo.attributes.uv, posA = geo.attributes.position;
    const colArr = new Float32Array(posA.count * 3);
    const tint = STYLE_TINTS[col], u0 = col * 0.25;
    for (let v = 0; v < posA.count; v++) {
      const face = Math.floor(v / 4);
      const worldY = yBase + posA.getY(v) + hh / 2;
      if (mode === 'dark' || face === 2) {
        uv.setXY(v, u0 + 0.03 + fract(uv.getX(v) * (w / 6) / 8) * 0.22, 0.975);
      } else if (face === 3) {
        uv.setXY(v, u0 + 0.01, 0.02);
      } else {
        const along = (face === 0 || face === 1) ? d : w;
        uv.setXY(v, u0 + fract(uv.getX(v) * (along / 6) / 8) * 0.25, fract(uv.getY(v) * (hh / 3.4) / 8) * 0.94);
      }
      const ao = mode === 'dark' ? 0.4 : (0.55 + 0.49 * clamp01(worldY / Math.max(hTotal, 1))) * jit;
      colArr[v * 3] = tint[0] * ao;
      colArr[v * 3 + 1] = tint[1] * ao;
      colArr[v * 3 + 2] = tint[2] * ao;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    return geo;
  }
  function paintCyl(geo, r, hh, yBase, col, hTotal, jit, darkK) {
    const uv = geo.attributes.uv, posA = geo.attributes.position;
    const colArr = new Float32Array(posA.count * 3);
    const tint = STYLE_TINTS[col], u0 = col * 0.25, circ = 2 * Math.PI * Math.max(r, 1);
    const dk = darkK === undefined ? 1 : darkK;
    for (let v = 0; v < posA.count; v++) {
      const worldY = yBase + posA.getY(v) + hh / 2;
      uv.setXY(v, u0 + fract(uv.getX(v) * (circ / 6) / 8) * 0.25, fract(uv.getY(v) * (hh / 3.4) / 8) * 0.94);
      const ao = (0.55 + 0.49 * clamp01(worldY / Math.max(hTotal, 1))) * jit * dk;
      colArr[v * 3] = tint[0] * ao;
      colArr[v * 3 + 1] = tint[1] * ao;
      colArr[v * 3 + 2] = tint[2] * ao;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    return geo;
  }

  // --- merged tower chunks (4x4) with 6 archetypes ---
  const chunkGeos = Array.from({ length: 16 }, () => []);
  let beaconCount = 0;
  const beaconPos = [];
  let skyDrawn = false;
  // Pre-scan the elevated skybridge span (drawn once with the twin towers).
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

  for (let i = 0; i < count; i++) {
    const yMin = YM ? YM[i] : 0;
    if (yMin > 0) continue;   // skybridge span + bridge decks drawn separately
    const o = i * 8;
    const cx = B[o], cz = B[o + 1], hx = B[o + 2], hz = B[o + 3], h = B[o + 4];
    const yaw = B[o + 5] / 10000, style = B[o + 6] > 5 ? 5 : B[o + 6];
    const col = ARCH_COL[style];
    const jit = 0.92 + ((i * 37) % 10) * 0.016;
    const chunkIdx = Math.max(0, Math.min(3, Math.floor((cz + half) / (2 * half) * 4))) * 4 +
      Math.max(0, Math.min(3, Math.floor((cx + half) / (2 * half) * 4)));
    const list = chunkGeos[chunkIdx];
    let topY = h;
    const finish = (geo, tx, ty, tz) => { geo.rotateY(yaw); geo.translate(tx, ty, tz); list.push(geo); };
    if (style === 0) {   // cylindrical glass tower + crown ring
      const r = Math.max(hx, hz);
      finish(paintCyl(new THREE.CylinderGeometry(r, r * 1.03, h * 0.94, 12, 1), r, h * 0.94, 0, col, h, jit), cx, h * 0.47, cz);
      finish(paintCyl(new THREE.CylinderGeometry(r * 1.08, r * 1.08, Math.max(3, h * 0.04), 12, 1), r, Math.max(3, h * 0.04), h * 0.94, col, h, jit), cx, h * 0.94 + Math.max(3, h * 0.04) / 2, cz);
      topY = h * 0.98;
    } else if (style === 1) {   // chamfered octagonal supertall + crown + spire
      const r = Math.max(hx, hz);
      finish(paintCyl(new THREE.CylinderGeometry(r * 0.82, r, h * 0.86, 8, 1), r, h * 0.86, 0, col, h, jit), cx, h * 0.43, cz);
      finish(paintCyl(new THREE.CylinderGeometry(r * 0.5, r * 0.82, h * 0.08, 8, 1), r, h * 0.08, h * 0.86, col, h, jit), cx, h * 0.9, cz);
      const spH = Math.max(14, Math.min(40, h * 0.14));
      finish(paintCyl(new THREE.CylinderGeometry(0.5, r * 0.16, spH, 6, 1), r * 0.16, spH, h * 0.94, col, h, jit, 0.6), cx, h * 0.94 + spH / 2, cz);
      topY = h * 0.94 + spH;
    } else if (style === 2) {   // 3-tier Art-Deco setback + penthouse + spire
      const tiers = [[1.0, 0.52], [0.76, 0.3], [0.54, 0.18]];
      let yb = 0;
      for (const [sc, fh] of tiers) {
        finish(paintBox(new THREE.BoxGeometry(hx * 2 * sc, h * fh, hz * 2 * sc), hx * 2 * sc, hz * 2 * sc, h * fh, yb, col, 'side', h, jit), cx, yb + h * fh / 2, cz);
        yb += h * fh;
      }
      const pentH = Math.max(4, h * 0.05);
      finish(paintBox(new THREE.BoxGeometry(hx * 2 * 0.3, pentH, hz * 2 * 0.3), hx * 2 * 0.3, hz * 2 * 0.3, pentH, h, col, 'dark', h, jit), cx, h + pentH / 2, cz);
      topY = h + pentH;
      if (h >= 240) {
        const spH = Math.max(16, Math.min(38, h * 0.12));
        finish(paintCyl(new THREE.CylinderGeometry(0.5, Math.max(2, hx * 0.12), spH, 6, 1), hx * 0.12, spH, h + pentH, col, h, jit, 0.6), cx, h + pentH + spH / 2, cz);
        topY += spH;
      }
    } else if (style === 3) {   // canted-roof modern glass tower (sheared top)
      const geo = new THREE.BoxGeometry(hx * 2, h, hz * 2);
      const pa = geo.attributes.position, slant = Math.min(16, h * 0.15);
      for (let v = 0; v < pa.count; v++) { const t = clamp01((pa.getY(v) + h / 2) / h); pa.setX(v, pa.getX(v) + t * t * slant); }
      geo.computeVertexNormals();
      finish(paintBox(geo, hx * 2, hz * 2, h, 0, col, 'side', h, jit), cx, h / 2, cz);
      topY = h;
    } else if (style === 4) {   // terraced podium mid-rise (podium + offset slab)
      finish(paintBox(new THREE.BoxGeometry(hx * 2, h * 0.2, hz * 2), hx * 2, hz * 2, h * 0.2, 0, col, 'side', h, jit), cx, h * 0.1, cz);
      finish(paintBox(new THREE.BoxGeometry(hx * 2 * 0.68, h * 0.8, hz * 2 * 0.68), hx * 2 * 0.68, hz * 2 * 0.68, h * 0.8, h * 0.2, col, 'side', h, jit), cx + hx * 0.3, h * 0.2 + h * 0.4, cz + hz * 0.2);
      finish(paintBox(new THREE.BoxGeometry(hx * 0.7, Math.max(4, h * 0.1), hz * 0.7), hx * 0.7, hz * 0.7, Math.max(4, h * 0.1), h * 0.2, col, 'dark', h, jit), cx - hx * 0.5, h * 0.2 + Math.max(4, h * 0.1) / 2, cz - hz * 0.4);
      topY = h;
    } else {   // 5: tower shaft (twin hero towers get the skybridge truss below)
      finish(paintBox(new THREE.BoxGeometry(hx * 2, h * 0.88, hz * 2), hx * 2, hz * 2, h * 0.88, 0, col, 'side', h, jit), cx, h * 0.44, cz);
      finish(paintBox(new THREE.BoxGeometry(hx * 2 * 0.86, h * 0.12, hz * 2 * 0.86), hx * 2 * 0.86, hz * 2 * 0.86, h * 0.12, h * 0.88, col, 'side', h, jit), cx, h * 0.88 + h * 0.06, cz);
      topY = h;
      if (!skyDrawn && skySpan && cx < 0) {
        skyDrawn = true;
        const sx = skySpan.cx, sz = skySpan.cz, spanX = skySpan.hx * 2, y0 = skySpan.y0, y1 = skySpan.y1;
        const glassH = (y1 - y0) * 0.55, glassY = y0 + (y1 - y0) * 0.22;
        const glass = paintBox(new THREE.BoxGeometry(spanX, glassH, skySpan.hz * 2 * 0.7), spanX, skySpan.hz * 2 * 0.7, glassH, glassY, 0, 'side', h, jit);
        glass.translate(sx, glassY + glassH / 2, sz); list.push(glass);
        for (const chordY of [y0 + 2, y1 - 2]) {
          const chord = paintBox(new THREE.BoxGeometry(spanX, 4, skySpan.hz * 2), spanX, skySpan.hz * 2, 4, chordY, 1, 'dark', h, jit);
          chord.translate(sx, chordY + 2, sz); list.push(chord);
        }
        for (let bx = -skySpan.hx + 8; bx <= skySpan.hx - 8; bx += 24) {
          for (const s of [-1, 1]) {
            const post = paintBox(new THREE.BoxGeometry(3, y1 - y0, 3), 3, 3, y1 - y0, y0, 1, 'dark', h, jit);
            post.translate(sx + bx, y0 + (y1 - y0) / 2, sz + s * (skySpan.hz - 2));
            list.push(post);
          }
        }
      }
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
  // --- sculpted seawall islands + piers (one merged draw) ---
  {
    const L = HARBOR_LAYOUT;
    const shape = new THREE.Shape();
    for (let k = 0; k <= 72; k++) {
      const th = k / 72 * Math.PI * 2, r = islandRadius(th);
      const px = Math.cos(th) * L.islandRx * r, py = -Math.sin(th) * L.islandRz * r;
      if (k === 0) shape.moveTo(px, py); else shape.lineTo(px, py);
    }
    const parts = [];
    const islandGeo = new THREE.ExtrudeGeometry(shape, { depth: 10, bevelEnabled: false });
    islandGeo.rotateX(-Math.PI / 2); islandGeo.translate(0, -6, 0);
    parts.push(islandGeo);
    for (const s of [-1, 1]) {
      const slab = new THREE.BoxGeometry(2250, 10, 4600).toNonIndexed();
      slab.translate(s * 3875, -1, 0); parts.push(slab);
    }
    for (let k = 0; k < 36; k++) {
      const th = k / 36 * Math.PI * 2, r = islandRadius(th);
      const px = Math.cos(th) * L.islandRx * r, pz = Math.sin(th) * L.islandRz * r;
      const dl = Math.hypot(px, pz) || 1, dx = px / dl, dz = pz / dl;
      const pier = new THREE.BoxGeometry(90, 6, 34).toNonIndexed();
      pier.rotateY(Math.atan2(-dz, dx)); pier.translate(px + dx * 34, 1, pz + dz * 34);
      parts.push(pier);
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
      const islandMesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ map: makeTex(2048, (ctx) => paintDeck(ctx)), vertexColors: true, roughness: 0.95, metalness: 0.02 }));
      islandMesh.matrixAutoUpdate = false;
      group.add(islandMesh); chunks.push(islandMesh);
    }
  }
  // --- twin cable-stayed suspension bridges (one merged draw) ---
  {
    const bridges = pack.bridges || [];
    const parts = [];
    const UP = new THREE.Vector3(0, 1, 0);
    for (const br of bridges) {
      const dx = br.x1 - br.x0, dz = br.z1 - br.z0;
      const len = Math.hypot(dx, dz), yaw = Math.atan2(-dz, dx);
      const mx = (br.x0 + br.x1) / 2, mz = (br.z0 + br.z1) / 2, dy = br.deckY;
      const local = (g) => { g.rotateY(yaw); g.translate(mx, dy, mz); parts.push(g); };
      local(new THREE.BoxGeometry(len + 60, 7, 34).translate(0, 4, 0));
      local(new THREE.BoxGeometry(len + 60, 2.5, 2).translate(0, 9, -16)); local(new THREE.BoxGeometry(len + 60, 2.5, 2).translate(0, 9, 16));
      for (const t of [0.35, 0.65]) {
        const px = -len / 2 + len * t;
        for (const s of [-1, 1]) {
          const leg = new THREE.BoxGeometry(4, 150, 4);
          leg.translate(0, 75, 0); leg.rotateZ(s * 0.16); leg.translate(px, 0, 0);
          local(leg);
        }
        local(new THREE.BoxGeometry(6, 5, 40).translate(px, 148, 0));
        const cable = (top, bot) => {
          const dir = bot.clone().sub(top), cl = dir.length();
          const cg = new THREE.CylinderGeometry(0.35, 0.35, cl, 5, 1);
          cg.translate(0, cl / 2, 0);
          cg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
          cg.translate(top.x, top.y, top.z);
          local(cg);
        };
        for (let off = -220; off <= 220; off += 55) {
          if (Math.abs(off) < 20) continue;
          for (const s of [-1, 1]) cable(new THREE.Vector3(px, 146, s * 14), new THREE.Vector3(px + off, 8, s * 17));
        }
      }
    }
    if (parts.length) {
      const merged = env.mergeGeometries(parts);
      for (const g of parts) g.dispose();
      if (merged) {
        tris += (merged.index ? merged.index.count : merged.attributes.position.count) / 3;
        const bridgeMat = new THREE.MeshStandardMaterial({ color: 0xb8c0c8, metalness: 0.6, roughness: 0.4 });
        const bridgeMesh = new THREE.Mesh(merged, bridgeMat);
        bridgeMesh.matrixAutoUpdate = false;
        group.add(bridgeMesh);
        chunks.push(bridgeMesh);
      }
    }
  }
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
      return { drawCalls: mounted && !disposed ? chunks.length : 0, chunkCount: towerChunks, beaconCount, tris: Math.round(tris), mounted };
    }
  };
}

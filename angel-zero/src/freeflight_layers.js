// @ts-check
// ANGELS ZERO — three-map-terrain-style layer builders for FREE_FLIGHT:
// extra OpenMapTiles MVT decoding (transportation / water / landcover+park),
// terrain-draped roads & elevated bridges, glossy water polygons, instanced
// low-poly tree canopies, and crack-free terrain edge skirts. Pure builders
// over shared materials/geometries; freeflight.js owns tile lifecycle.
/**
 * @typedef {Object} ExtraLayers
 * @property {Array<{ cls: string, brunnel: string, lines: number[][], extent: number }>} roads
 * @property {Array<{ rings: number[][], extent: number, cls: string }>} water
 * @property {Array<{ rings: number[][], extent: number }>} green
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const MAX_ROAD_TRIS = 14000;
export const MAX_WATER_TRIS = 8000;
export const MAX_TREES_PER_TILE = 500;
/**
 * @param {string} cls transportation class tag
 * @returns {number} road ribbon width (m)
 */
const ROAD_WIDTHS = { motorway: 16, trunk: 13, primary: 11, secondary: 9, tertiary: 7, street: 5, residential: 5, unclassified: 5, motorway_link: 9, trunk_link: 8, primary_link: 7, secondary_link: 6, service: 3.5 };
export function roadWidthForClass(cls) {
  return ROAD_WIDTHS[cls] || 4;
}
// ─── minimal MVT protobuf decoder (single pass, multi-layer) ────────────────
class PbfReader {
  constructor(buf) { this.buf = buf instanceof Uint8Array ? buf : new Uint8Array(buf); this.pos = 0; this.len = this.buf.length; }
  readVarint() {
    let val = 0, shift = 0, b;
    while (this.pos < this.len) {
      b = this.buf[this.pos++];
      if (shift < 28) val |= (b & 0x7f) << shift;
      else val += (b & 0x7f) * Math.pow(2, shift);
      if ((b & 0x80) === 0) return val >>> 0;
      shift += 7;
    }
    return val >>> 0;
  }
  readSVarint() {
    const n = this.readVarint();
    return (n >>> 1) ^ -(n & 1);
  }
  readString(end) {
    const s = new TextDecoder('utf-8').decode(this.buf.subarray(this.pos, end));
    this.pos = end; return s;
  }
  skip(wireType) {
    if (wireType === 0) { while (this.pos < this.len && (this.buf[this.pos++] & 0x80)) {} }
    else if (wireType === 1) this.pos += 8;
    else if (wireType === 2) { const l = this.readVarint(); this.pos += l; }
    else if (wireType === 5) this.pos += 4;
    else this.pos = this.len;
  }
}
function decodeMvtValue(pbf, end) {
  let val = null;
  while (pbf.pos < end) {
    const tag = pbf.readVarint();
    const field = tag >>> 3, wt = tag & 7;
    if (field === 1 && wt === 2) { const l = pbf.readVarint(); val = pbf.readString(pbf.pos + l); }
    else if (field === 2 && wt === 5) { const dv = new DataView(pbf.buf.buffer, pbf.buf.byteOffset + pbf.pos, 4); pbf.pos += 4; val = dv.getFloat32(0, true); }
    else if (field === 3 && wt === 1) { const dv = new DataView(pbf.buf.buffer, pbf.buf.byteOffset + pbf.pos, 8); pbf.pos += 8; val = dv.getFloat64(0, true); }
    else if (field === 4 && wt === 0) val = pbf.readVarint();
    else if (field === 5 && wt === 0) val = pbf.readVarint();
    else if (field === 6 && wt === 0) val = pbf.readSVarint();
    else if (field === 7 && wt === 0) val = !!pbf.readVarint();
    else pbf.skip(wt);
  }
  return val;
}
function decodeMvtFeature(pbf, end) {
  let type = 0, tags = null, geom = null;
  while (pbf.pos < end) {
    const tag = pbf.readVarint();
    const field = tag >>> 3, wt = tag & 7;
    if (field === 2 && wt === 2) {
      const l = pbf.readVarint(), e = pbf.pos + l;
      tags = [];
      while (pbf.pos < e) tags.push(pbf.readVarint());
    } else if (field === 3 && wt === 0) {
      type = pbf.readVarint();
    } else if (field === 4 && wt === 2) {
      const l = pbf.readVarint(), e = pbf.pos + l;
      geom = [];
      while (pbf.pos < e) geom.push(pbf.readVarint());
    } else pbf.skip(wt);
  }
  return { type, tags, geom };
}
function decodeGeom(geom, mode) {
  if (!geom || !geom.length) return [];
  const out = [];
  const minLen = mode === 'poly' ? 6 : 4;
  let cur = null, x = 0, y = 0, i = 0;
  const flush = () => { if (cur && cur.length >= minLen) out.push(cur); cur = null; };
  while (i < geom.length) {
    const cmdInt = geom[i++];
    const cmd = cmdInt & 0x7, count = cmdInt >>> 3;
    if (cmd === 1) {
      if (mode === 'poly') flush(); else if (cur && cur.length >= 4) { out.push(cur); cur = null; }
      cur = [];
      for (let k = 0; k < count && i + 1 < geom.length; k++) {
        x += (geom[i++] >>> 1) ^ -(geom[i++] & 1);
        y += (geom[i++] >>> 1) ^ -(geom[i++] & 1);
        cur.push(x, y);
      }
    } else if (cmd === 2) {
      if (!cur) cur = [x, y];
      for (let k = 0; k < count && i + 1 < geom.length; k++) {
        x += (geom[i++] >>> 1) ^ -(geom[i++] & 1);
        y += (geom[i++] >>> 1) ^ -(geom[i++] & 1);
        cur.push(x, y);
      }
    } else if (cmd === 7 && mode === 'poly') {
      flush();
    } else break;
  }
  flush();
  return out;
}
const decodePolygonRings = (geom) => decodeGeom(geom, 'poly');
const decodeLines = (geom) => decodeGeom(geom, 'line');
/**
 * Decode transportation / water / landcover+park layers from one MVT buffer.
 * @param {ArrayBuffer} arrayBuffer
 * @returns {ExtraLayers}
 */
export function decodeExtraMvtLayers(arrayBuffer) {
  const pbf = new PbfReader(arrayBuffer);
  /** @type {ExtraLayers} */
  const out = { roads: [], water: [], green: [] };   // single-pass layer buckets
  while (pbf.pos < pbf.len) {
    const tag = pbf.readVarint();
    const field = tag >>> 3, wt = tag & 7;
    if (field !== 3 || wt !== 2) { pbf.skip(wt); continue; }
    const layerEnd = pbf.pos + pbf.readVarint();
    let name = '', extent = 4096;
    const keys = [], values = [], raw = [];
    while (pbf.pos < layerEnd) {
      const lt = pbf.readVarint(), lf = lt >>> 3, lwt = lt & 7;
      if (lf === 1 && lwt === 2) { const l = pbf.readVarint(); name = pbf.readString(pbf.pos + l); }
      else if (lf === 2 && lwt === 2) { const l = pbf.readVarint(); raw.push(decodeMvtFeature(pbf, pbf.pos + l)); }
      else if (lf === 3 && lwt === 2) { const l = pbf.readVarint(); keys.push(pbf.readString(pbf.pos + l)); }
      else if (lf === 4 && lwt === 2) { const l = pbf.readVarint(); values.push(decodeMvtValue(pbf, pbf.pos + l)); }
      else if (lf === 5 && lwt === 0) extent = pbf.readVarint() || 4096;
      else pbf.skip(lwt);
    }
    const tagVal = (f, key) => {
      if (!f.tags) return '';
      for (let t = 0; t + 1 < f.tags.length; t += 2) if (keys[f.tags[t]] === key) return String(values[f.tags[t + 1]] ?? '');
      return '';
    };
    if (name === 'transportation') {
      for (const f of raw) {
        if (f.type !== 2) continue;
        const lines = decodeLines(f.geom);
        if (lines.length) out.roads.push({ cls: tagVal(f, 'class'), brunnel: tagVal(f, 'brunnel'), lines, extent });
      }
    } else if (name === 'water') {
      for (const f of raw) {
        if (f.type !== 3) continue;
        const rings = decodePolygonRings(f.geom);
        if (rings.length) out.water.push({ rings, extent, cls: tagVal(f, 'class') });
      }
    } else if (name === 'landcover' || name === 'park') {
      for (const f of raw) {
        if (f.type !== 3) continue;
        const cls = tagVal(f, 'class');
        if (name === 'landcover' && cls !== 'wood' && cls !== 'forest' && cls !== 'grass') continue;
        const rings = decodePolygonRings(f.geom);
        if (rings.length) out.green.push({ rings, extent });
      }
    }
  }
  return out;
}
// ─── terrain edge skirts (crack-free tile borders) ─────────────────────────
/**
 * Append downward skirt quads along all 4 border edges of a grid mesh.
 * @param {Float32Array} positions gridN*gridN*3 (row-major)
 * @param {number[]} indices grid triangle indices (modified copy returned)
 * @param {number} gridN
 * @param {number} [skirtDrop]
 * @returns {{ positions: Float32Array, indices: number[] }}
 */
export function buildTerrainSkirt(positions, indices, gridN, skirtDrop = 30) {
  const pos = Array.from(positions);
  const idx = indices.slice();
  const border = [];
  for (let ix = 0; ix < gridN; ix++) border.push(ix);                                   // north L->R
  for (let iz = 1; iz < gridN; iz++) border.push(iz * gridN + gridN - 1);               // east T->B
  for (let ix = gridN - 2; ix >= 0; ix--) border.push((gridN - 1) * gridN + ix);        // south R->L
  for (let iz = gridN - 2; iz >= 1; iz--) border.push(iz * gridN);                       // west B->T
  let base = pos.length / 3;
  for (let s = 0; s < border.length; s++) {
    const a = border[s], b = border[(s + 1) % border.length];
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const bx = pos[b * 3], bz = pos[b * 3 + 2];
    pos.push(ax, ay - skirtDrop, az, bx, pos[b * 3 + 1] - skirtDrop, bz);
    idx.push(a, b, base + 1, a, base + 1, base);
    base += 2;
  }
  return { positions: new Float32Array(pos), indices: idx };
}
// ─── roads & bridges ────────────────────────────────────────────────────────
function tilePoint(tile, feat, px, py) {
  const ext = feat.extent || 4096, qx = feat.qx || 0, qy = feat.qy || 0, qs = feat.qs || 1;
  return [tile.x0 + (qx + (px / ext) * qs) * tile.w, tile.z0 + (qy + (py / ext) * qs) * tile.d];
}
/**
 * @param {any} THREE
 * @param {any} tile {x0,z0,w,d,key?}
 * @param {Array<{cls:string, brunnel:string, lines:number[][], extent:number, qx?:number, qy?:number, qs?:number}>} roads
 * @param {(tile:any,x:number,z:number)=>number} sampleTileHeight
 * @param {any} roadMat shared material
 * @returns {any} mesh or null
 */
export function buildRoadsMesh(THREE, tile, roads, sampleTileHeight, roadMat) {
  if (!roads || !roads.length) return null;
  const pos = [];
  let tris = 0;
  for (const feat of roads) {
    const halfW = roadWidthForClass(feat.cls) / 2;
    const isBridge = feat.brunnel === 'bridge';
    for (const line of feat.lines) {
      const n = line.length >> 1;
      for (let i = 0; i + 1 < n; i++) {
        const segTris = isBridge ? 6 : 2;
        if (tris + segTris > MAX_ROAD_TRIS) break;
        const [ax, az] = tilePoint(tile, feat, line[i * 2], line[i * 2 + 1]);
        const [bx, bz] = tilePoint(tile, feat, line[(i + 1) * 2], line[(i + 1) * 2 + 1]);
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
        if (len < 0.5 || len > 6000) continue;
        const nx = -dz / len * halfW, nz = dx / len * halfW;
        let y0 = sampleTileHeight(tile, ax, az) + 0.6;
        let y1 = sampleTileHeight(tile, bx, bz) + 0.6;
        if (isBridge) {
          const deckY = Math.max(y0, y1) + 4.5;
          y0 = deckY; y1 = deckY;
        }
        pos.push(ax + nx, y0, az + nz, ax - nx, y0, az - nz, bx - nx, y1, bz - nz);
        pos.push(ax + nx, y0, az + nz, bx - nx, y1, bz - nz, bx + nx, y1, bz + nz);
        tris += 2;
        if (isBridge) {
          for (const s of [-1, 1]) {
            pos.push(ax + s * nx, y0, az + s * nz, ax + s * nx, y0 + 1.1, az + s * nz, bx + s * nx, y1 + 1.1, bz + s * nz);
            pos.push(ax + s * nx, y0, az + s * nz, bx + s * nx, y1 + 1.1, bz + s * nz, bx + s * nx, y1, bz + s * nz);
          }
          tris += 4;
        }
      }
      if (tris >= MAX_ROAD_TRIS) break;
    }
    if (tris >= MAX_ROAD_TRIS) break;
  }
  if (!pos.length) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  const mesh = new THREE.Mesh(geom, roadMat);
  mesh.name = 'roads' + (tile.key ? '_' + tile.key : '');
  return mesh;
}
// ─── water polygons ─────────────────────────────────────────────────────────
/**
 * @param {any} THREE
 * @param {any} tile
 * @param {Array<{rings:number[][], extent:number, qx?:number, qy?:number, qs?:number}>} waterPolys
 * @param {(tile:any,x:number,z:number)=>number} sampleTileHeight
 * @param {any} waterMat
 * @param {(flatXZ:number[])=>number[]} triangulate2D
 * @returns {any} mesh or null
 */
export function buildWaterMesh(THREE, tile, waterPolys, sampleTileHeight, waterMat, triangulate2D) {
  if (!waterPolys || !waterPolys.length) return null;
  const pos = [], nor = [];
  let tris = 0;
  for (const feat of waterPolys) {
    if (tris >= MAX_WATER_TRIS) break;
    let ring = null;
    for (const r of feat.rings) if (!ring || r.length > ring.length) ring = r;
    if (!ring || ring.length < 6) continue;
    const flat = [];
    for (let i = 0; i + 1 < ring.length; i += 2) {
      const [wx, wz] = tilePoint(tile, feat, ring[i], ring[i + 1]);
      flat.push(wx, wz);
    }
    const idx = triangulate2D(flat);
    const triCount = (idx.length / 3) | 0;
    if (tris + triCount > MAX_WATER_TRIS) continue;
    const ys = new Float32Array(flat.length / 2);
    for (let p = 0; p < ys.length; p++) ys[p] = sampleTileHeight(tile, flat[p * 2], flat[p * 2 + 1]) + 0.5;
    for (let t = 0; t + 2 < idx.length; t += 3) {
      const i0 = idx[t], i2 = idx[t + 2], i1 = idx[t + 1];   // (a,c,b): +Y facing
      pos.push(flat[i0 * 2], ys[i0], flat[i0 * 2 + 1], flat[i2 * 2], ys[i2], flat[i2 * 2 + 1], flat[i1 * 2], ys[i1], flat[i1 * 2 + 1]);
      for (let k = 0; k < 3; k++) nor.push(0, 1, 0);
    }
    tris += triCount;
  }
  if (!pos.length) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geom.computeBoundingSphere();
  const mesh = new THREE.Mesh(geom, waterMat);
  mesh.name = 'water' + (tile.key ? '_' + tile.key : '');
  return mesh;
}
// ─── instanced trees ────────────────────────────────────────────────────────
function tintGeo(THREE, g, r, gg, b) {
  const src = g.index ? g.toNonIndexed() : g;
  const n = src.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) { arr[v * 3] = r; arr[v * 3 + 1] = gg; arr[v * 3 + 2] = b; }
  src.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return src;
}
/**
 * Merged trunk + 2-lobe crown geometry with vertex colours (shared by all tiles).
 * @param {any} THREE
 * @returns {any} BufferGeometry (non-indexed)
 */
export function createTreeGeometry(THREE) {
  const trunk = new THREE.CylinderGeometry(1.2, 1.6, 7, 5, 1, true);
  trunk.translate(0, 3.5, 0);
  const c1 = new THREE.ConeGeometry(7.5, 19, 5, 1, true);
  c1.translate(0, 13, 0);
  const c2 = new THREE.ConeGeometry(5, 13, 5, 1, true);
  c2.translate(4.5, 10, 2);
  const parts = [tintGeo(THREE, trunk, 0.42, 0.3, 0.2), tintGeo(THREE, c1, 0.16, 0.27, 0.15), tintGeo(THREE, c2, 0.19, 0.32, 0.18)];
  const pos = [], nor = [], col = [];
  for (const g of parts) {
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
    col.push(...g.attributes.color.array);
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  return geo;
}
function pointInRing(px, pz, flatXZ) {
  let inside = false;
  const n = flatXZ.length >> 1;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = flatXZ[i * 2], zi = flatXZ[i * 2 + 1], xj = flatXZ[j * 2], zj = flatXZ[j * 2 + 1];
    if (((zi > pz) !== (zj > pz)) && (px < (xj - xi) * (pz - zi) / (zj - zi) + xi)) inside = !inside;
  }
  return inside;
}
/**
 * @param {any} THREE
 * @param {any} tile {x0,z0,w,d,tx?,ty?}
 * @param {Array<{rings:number[][], extent:number, qx?:number, qy?:number, qs?:number}>} greenPolys
 * @param {(tile:any,x:number,z:number)=>number} sampleTileHeight
 * @param {any} treeGeo shared merged tree geometry
 * @param {any} treeMat shared material
 * @param {(x:number,z:number)=>boolean} [avoidCheck] true = skip this point
 * @returns {any} InstancedMesh or null
 */
export function buildTreesMesh(THREE, tile, greenPolys, sampleTileHeight, treeGeo, treeMat, avoidCheck) {
  if (!greenPolys || !greenPolys.length) return null;
  const seed = ((tile.tx ?? Math.round(tile.x0)) * 73856093) ^ ((tile.ty ?? Math.round(tile.z0)) * 19349663);
  const rnd = mulberry32(seed >>> 0);
  const rings = [];
  for (const feat of greenPolys) {
    let ring = null;
    for (const r of feat.rings) if (!ring || r.length > ring.length) ring = r;
    if (!ring || ring.length < 6) continue;
    const flat = [];
    let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
    for (let i = 0; i + 1 < ring.length; i += 2) {
      const [wx, wz] = tilePoint(tile, feat, ring[i], ring[i + 1]);
      flat.push(wx, wz);
      if (wx < mnx) mnx = wx;
      if (wx > mxx) mxx = wx;
      if (wz < mnz) mnz = wz;
      if (wz > mxz) mxz = wz;
    }
    rings.push({ flat, mnx, mxx, mnz, mxz });
  }
  if (!rings.length) return null;
  const spots = [];
  let attempts = 0;
  while (spots.length < MAX_TREES_PER_TILE && attempts++ < MAX_TREES_PER_TILE * 8) {
    const rg = rings[Math.floor(rnd() * rings.length)];
    const x = rg.mnx + rnd() * (rg.mxx - rg.mnx);
    const z = rg.mnz + rnd() * (rg.mxz - rg.mnz);
    if (!pointInRing(x, z, rg.flat)) continue;
    if (avoidCheck && avoidCheck(x, z)) continue;
    const y = sampleTileHeight(tile, x, z);
    if (!(y >= 1)) continue;
    spots.push([x, y, z, 0.7 + rnd() * 0.9, rnd() * Math.PI * 2]);
  }
  if (!spots.length) return null;
  const mesh = new THREE.InstancedMesh(treeGeo, treeMat, spots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), eul = new THREE.Euler();
  const pv = new THREE.Vector3(), sv = new THREE.Vector3();
  for (let i = 0; i < spots.length; i++) {
    const [x, y, z, s, yaw] = spots[i];
    eul.set(0, yaw, 0);
    q.setFromEuler(eul);
    pv.set(x, y, z);
    sv.set(s, s * (0.85 + (i % 5) * 0.08), s);
    m4.compose(pv, q, sv);
    mesh.setMatrixAt(i, m4);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.matrixAutoUpdate = false;
  mesh.name = 'trees' + (tile.key ? '_' + tile.key : '');
  mesh.userData.treeCount = spots.length;
  return mesh;
}

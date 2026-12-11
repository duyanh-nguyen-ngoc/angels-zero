// @ts-check
// ANGELS ZERO — compact binary OSM city pack codec ('AZC1').
// Layout: 32-byte little-endian header + count*16B Int16 buildings + gridN*gridN Uint16 ceiling grid.

export const CITY_PACK_MAGIC = 0x31435A41; // 'AZC1'
export const CITY_PACK_VERSION = 1;
export const CITY_GRID_N = 128;
export const CITY_HALF_EXTENT = 4000;
export const BLDG_STRIDE = 8; // [cx, cz, hx, hz, h, yawQ, style, flags]

/**
 * @typedef {Object} CityBuildingInput
 * @property {number} cx
 * @property {number} cz
 * @property {number} hx
 * @property {number} hz
 * @property {number} h
 * @property {number} [yaw]
 * @property {number} [style]
 * @property {number} [flags]
 */

/**
 * @typedef {Object} CityPack
 * @property {number} version
 * @property {number} halfExtent
 * @property {number} gridN
 * @property {number} count
 * @property {Int16Array} buildings
 * @property {Uint16Array} ceilGrid
 * @property {Float32Array} [yMin] elevated-span floor per building (Harbor Bay)
 * @property {any} [skybridge]
 * @property {any} [bridges]
 */

/**
 * @param {{ halfExtent?: number, gridN?: number, buildings: CityBuildingInput[], ceilGrid: Uint16Array }} opts
 * @returns {Uint8Array}
 */
export function encodeCityPack({ halfExtent = CITY_HALF_EXTENT, gridN = CITY_GRID_N, buildings, ceilGrid }) {
  const count = buildings.length;
  const bBytes = count * BLDG_STRIDE * 2;
  const gBytes = gridN * gridN * 2;
  const out = new Uint8Array(32 + bBytes + gBytes);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, CITY_PACK_MAGIC, true);
  dv.setUint32(4, CITY_PACK_VERSION, true);
  dv.setUint32(8, count, true);
  dv.setUint32(12, gridN, true);
  dv.setUint32(16, halfExtent, true);

  const bView = new Int16Array(out.buffer, 32, count * BLDG_STRIDE);
  for (let i = 0; i < count; i++) {
    const b = buildings[i];
    const o = i * BLDG_STRIDE;
    bView[o] = Math.round(b.cx);
    bView[o + 1] = Math.round(b.cz);
    bView[o + 2] = Math.max(4, Math.round(b.hx));
    bView[o + 3] = Math.max(4, Math.round(b.hz));
    bView[o + 4] = Math.max(6, Math.round(b.h));
    bView[o + 5] = Math.round((b.yaw || 0) * 10000);
    bView[o + 6] = b.style || 0;
    bView[o + 7] = b.flags || 0;
  }

  const gView = new Uint16Array(out.buffer, 32 + bBytes, gridN * gridN);
  gView.set(ceilGrid);
  return out;
}

/**
 * @param {ArrayBuffer} buffer
 * @returns {CityPack}
 */
export function decodeCityPack(buffer) {
  if (!buffer || buffer.byteLength < 32) throw new Error('CityPack buffer too small');
  const dv = new DataView(buffer);
  const magic = dv.getUint32(0, true);
  if (magic !== CITY_PACK_MAGIC) throw new Error(`Invalid CityPack magic: 0x${magic.toString(16)}`);
  const version = dv.getUint32(4, true);
  const count = dv.getUint32(8, true);
  const gridN = dv.getUint32(12, true);
  const halfExtent = dv.getUint32(16, true);
  const bBytes = count * BLDG_STRIDE * 2;
  const gBytes = gridN * gridN * 2;
  if (buffer.byteLength < 32 + bBytes + gBytes) throw new Error('Truncated CityPack payload');
  return {
    version,
    halfExtent,
    gridN,
    count,
    buildings: new Int16Array(buffer, 32, count * BLDG_STRIDE),
    ceilGrid: new Uint16Array(buffer, 32 + bBytes, gridN * gridN)
  };
}

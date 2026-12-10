// @ts-check
// ANGELS ZERO — deterministic Harbor Bay Metropolis generator (10x10 km).
// Sculpted central island + east/west coastal districts over the bay, two
// 120 m boulevard canyons, Central Park, Twin 550 m Skybridge Towers with a
// flyable underpass span (yMin 215 m), twin cable-stayed bridge decks already
// packed as elevated spans (yMin 85 m), and the 128x128 rooftop ceiling grid.
// Output is a CityPack-shaped object (Int16 buildings + Uint16 ceilGrid) with
// an extra Float32Array yMin per building (0 = ground-based, >0 = elevated
// span whose vertical band is [yMin, yMin+h] for city_collider.js).

/**
 * @typedef {Object} HarborBuildingInput
 * @property {number} cx
 * @property {number} cz
 * @property {number} hx
 * @property {number} hz
 * @property {number} h
 * @property {number} [yaw]
 * @property {number} [style]
 * @property {number} [flags]
 * @property {number} [yMin]
 */

/**
 * @typedef {Object} HarborPack
 * @property {number} version
 * @property {number} halfExtent
 * @property {number} gridN
 * @property {number} count
 * @property {Int16Array} buildings
 * @property {Uint16Array} ceilGrid
 * @property {Float32Array} yMin
 * @property {{ x: number, z: number, spanZ: number, deckY: number, deckH: number, towerH: number }} skybridge
 * @property {Array<{ x0: number, z0: number, x1: number, z1: number, deckY: number }>} bridges
 */

export const HARBOR_HALF_EXTENT = 5000;
export const HARBOR_GRID_N = 128;

export const HARBOR_LAYOUT = {
  islandRx: 1800, islandRz: 2600,
  park: { x0: -420, x1: 420, z0: -1500, z1: -400 },
  nsBoulevardHalf: 60,                 // N-S boulevard: |x| < 60 kept clear
  ewBoulevardZ: 200, ewBoulevardHalf: 60,
  twinZ: 1500, twinDX: 95, twinH: 550,
  skyDeckY: 215, skyDeckTop: 245,
  bridgeDeckY: 85
};

const ISLAND_F = 0.94;                 // buildings stay inside the sculpted shore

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

/**
 * @param {any} b building-ish {cx, cz, hx, hz}
 * @returns {boolean} true when the footprint intersects a boulevard canyon
 */
function hitsBoulevard(b) {
  const L = HARBOR_LAYOUT;
  if (b.cx + b.hx > -L.nsBoulevardHalf && b.cx - b.hx < L.nsBoulevardHalf) return true;
  const bz = L.ewBoulevardZ;
  if (b.cz + b.hz > bz - L.ewBoulevardHalf && b.cz - b.hz < bz + L.ewBoulevardHalf) return true;
  return false;
}

/**
 * @param {number} seed
 * @returns {HarborPack}
 */
export function generateHarborCity(seed = 2026) {
  const rnd = mulberry32(seed);
  const L = HARBOR_LAYOUT;
  /** @type {HarborBuildingInput[]} */
  const list = [];

  function heightProfile(x, z, district) {
    const dCore = Math.hypot(x, z - 1200);
    const dMid = Math.hypot(x, z + 300);
    let h = 16 + 400 * Math.exp(-(dCore * dCore) / (2 * 1150 * 1150)) +
      300 * Math.exp(-(dMid * dMid) / (2 * 1600 * 1600));
    h *= 0.45 + 0.55 * rnd();
    if (district) h = Math.min(h, 24 + 130 * rnd());
    return Math.max(18, Math.min(470, h));
  }

  function archetype(h, district) {
    const r = rnd();
    if (h >= 300) return r < 0.6 ? 1 : 2;
    if (h >= 150) return r < 0.45 ? 0 : r < 0.75 ? 2 : 3;
    if (h >= 55) return r < 0.4 ? 3 : r < 0.8 ? 4 : 0;
    return district || r < 0.6 ? 4 : 3;
  }

  function footprint(style) {
    switch (style) {
      case 0: { const r = 17 + rnd() * 14; return { hx: r, hz: r }; }
      case 1: { const r = 20 + rnd() * 16; return { hx: r, hz: r }; }
      case 2: { const s = 19 + rnd() * 11; return { hx: s, hz: s * (0.85 + rnd() * 0.3) }; }
      case 3: { const s = 18 + rnd() * 12; return { hx: s * 1.2, hz: s }; }
      default: return { hx: 30 + rnd() * 16, hz: 24 + rnd() * 12 };   // 4 terraced podium
    }
  }

  function place(cx, cz, district) {
    const h = heightProfile(cx, cz, district);
    const style = archetype(h, district);
    const fp = footprint(style);
    const b = { cx, cz, hx: fp.hx, hz: fp.hz, h, yaw: rnd() < 0.7 ? 0 : (rnd() - 0.5) * 0.06, style, flags: h >= 150 ? 1 : 0, yMin: 0 };
    if (hitsBoulevard(b)) return;
    if (cx > L.park.x0 - 30 && cx < L.park.x1 + 30 && cz > L.park.z0 - 30 && cz < L.park.z1 + 30) return;
    list.push(b);
  }

  // Central island blocks (ellipse, boulevards + park carved out by place()).
  const stepI = 98;
  for (let gz = -L.islandRz * ISLAND_F; gz <= L.islandRz * ISLAND_F; gz += stepI) {
    for (let gx = -L.islandRx * ISLAND_F; gx <= L.islandRx * ISLAND_F; gx += stepI) {
      const cx = gx + (rnd() - 0.5) * 36, cz = gz + (rnd() - 0.5) * 36;
      const e = (cx / (L.islandRx * ISLAND_F)) ** 2 + (cz / (L.islandRz * ISLAND_F)) ** 2;
      if (e > 1) continue;
      if (Math.abs(cx) < 250 && Math.abs(cz - L.twinZ) < 250) continue;   // twin-tower plaza
      if (rnd() < 0.86) place(cx, cz, false);
    }
  }
  // East & West outer-bay coastal districts.
  const stepD = 118;
  for (const side of [-1, 1]) {
    for (let gz = -2300; gz <= 2300; gz += stepD) {
      for (let gx = 2800 + (side < 0 ? -2100 : 0); gx <= 2800 + (side < 0 ? 0 : 2100); gx += stepD) {
        const cx = gx + (rnd() - 0.5) * 44, cz = gz + (rnd() - 0.5) * 44;
        if (cx < -4920 || cx > 4920) continue;
        if (rnd() < 0.8) place(cx, cz, true);
      }
    }
  }

  // Twin Skybridge Towers (style 5 shafts) + elevated skybridge span.
  for (const s of [-1, 1]) {
    list.push({ cx: s * L.twinDX, cz: L.twinZ, hx: 38, hz: 38, h: L.twinH, yaw: 0, style: 5, flags: 1, yMin: 0 });
  }
  list.push({
    cx: 0, cz: L.twinZ, hx: L.twinDX + 38, hz: 22, h: L.skyDeckTop - L.skyDeckY,
    yaw: 0, style: 5, flags: 2, yMin: L.skyDeckY
  });

  // Twin cable-stayed bridge decks (elevated spans, yMin = clearance).
  const bridges = [
    { x0: -1720, z0: 480, x1: -2820, z1: 680, deckY: L.bridgeDeckY },
    { x0: 1720, z0: 980, x1: 2820, z1: 1320, deckY: L.bridgeDeckY }
  ];
  for (const br of bridges) {
    const dx = br.x1 - br.x0, dz = br.z1 - br.z0;
    const len = Math.hypot(dx, dz);
    list.push({
      cx: (br.x0 + br.x1) / 2, cz: (br.z0 + br.z1) / 2, hx: len / 2 + 24, hz: 19,
      h: 8, yaw: Math.atan2(-dz, dx), style: 5, flags: 3, yMin: br.deckY
    });
  }

  // Pack: Int16 buildings + Float32 yMin + ceiling grid (ground buildings only;
  // elevated spans excluded so rooftopAt stays the street-level ceiling).
  const count = list.length;
  const buildings = new Int16Array(count * 8);
  const yMin = new Float32Array(count);
  const ceilGrid = new Uint16Array(HARBOR_GRID_N * HARBOR_GRID_N);
  const cell = (2 * HARBOR_HALF_EXTENT) / HARBOR_GRID_N;
  for (let i = 0; i < count; i++) {
    const b = list[i], o = i * 8;
    buildings[o] = Math.round(b.cx);
    buildings[o + 1] = Math.round(b.cz);
    buildings[o + 2] = Math.max(4, Math.round(b.hx));
    buildings[o + 3] = Math.max(4, Math.round(b.hz));
    buildings[o + 4] = Math.max(6, Math.round(b.h));
    buildings[o + 5] = Math.round((b.yaw || 0) * 10000);
    buildings[o + 6] = b.style || 0;
    buildings[o + 7] = b.flags || 0;
    const ym = b.yMin || 0;
    yMin[i] = ym;
    if (ym === 0) {
      const c = Math.cos(b.yaw || 0), s = Math.sin(b.yaw || 0);
      let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
      for (const [lx, lz] of [[-b.hx, -b.hz], [b.hx, -b.hz], [b.hx, b.hz], [-b.hx, b.hz]]) {
        const wx = b.cx + lx * c + lz * s, wz = b.cz - lx * s + lz * c;
        if (wx < mnx) mnx = wx;
        if (wx > mxx) mxx = wx;
        if (wz < mnz) mnz = wz;
        if (wz > mxz) mxz = wz;
      }
      const gx0 = Math.max(0, Math.floor((mnx + HARBOR_HALF_EXTENT) / cell));
      const gx1 = Math.min(HARBOR_GRID_N - 1, Math.floor((mxx + HARBOR_HALF_EXTENT) / cell));
      const gz0 = Math.max(0, Math.floor((mnz + HARBOR_HALF_EXTENT) / cell));
      const gz1 = Math.min(HARBOR_GRID_N - 1, Math.floor((mxz + HARBOR_HALF_EXTENT) / cell));
      const hh = Math.round(b.h);
      for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
        const idx = gz * HARBOR_GRID_N + gx;
        if (hh > ceilGrid[idx]) ceilGrid[idx] = hh;
      }
    }
  }

  return {
    version: 1, halfExtent: HARBOR_HALF_EXTENT, gridN: HARBOR_GRID_N, count,
    buildings, ceilGrid, yMin,
    skybridge: { x: 0, z: L.twinZ, spanZ: 44, deckY: L.skyDeckY, deckH: L.skyDeckTop - L.skyDeckY, towerH: L.twinH },
    bridges
  };
}

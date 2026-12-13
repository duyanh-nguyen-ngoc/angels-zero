// @ts-check
// ANGELS ZERO — deterministic 24x24 km Dynamic Endless Coastal Metropolis
// generator (SKYLINE_DUEL). Continuous coastal mainland west of a curving
// shoreline, an inland river channel slicing downtown into the bay, eastern
// barrier islands, and one unified urban block grid whose density/height come
// from a smooth multi-octave value-noise + waterfront/riverfront/avenue ridge
// field (no circular-blob clusters). Output is a CityPack-shaped object
// (Int16 buildings + Uint16 ceilGrid) with Float32Array yMin per building
// (0 = ground, >0 = elevated span band [yMin, yMin+h]) plus landmark metadata.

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
 * @property {{ points: Array<{ x: number, z: number }>, deckY: number }} highwayLoop
 * @property {{ x: number, z: number, r: number }} stadium
 * @property {Array<{ x: number, z: number, h: number }>} smokePlumes
 * @property {Float32Array} treeClusters
 * @property {Array<{ x: number, z: number, yaw: number }>} portCranes
 */

export const HARBOR_HALF_EXTENT = 12000;
export const HARBOR_GRID_N = 128;

export const HARBOR_LAYOUT = {
  coastBase: 2000,
  barrierX: 4800, barrierRx: 980, barrierRz: 1850, barrierZ: 2100,
  parks: [
    { x0: -3000, x1: -2200, z0: -3100, z1: -2500 },
    { x0: -1150, x1: -450, z0: 3350, z1: 3850 }
  ],
  avenue1X: 1200, avenueHalf: 65,
  avenue2: { x0: -4200, z0: -4200, x1: 1600, z1: 2400 },
  riverHalfWidth: 210,
  twinX: 1200, twinZ: 900, twinDX: 95, twinH: 550,
  skyDeckY: 215, skyDeckTop: 245,
  bridgeDeckY: 85, riverBridgeDeckY: 65, highwayDeckY: 30,
  stadium: { x: 950, z: -4200, r: 250 }
};

export function coastlineX(z) {
  return HARBOR_LAYOUT.coastBase + 420 * Math.sin(z * 0.00042) + 260 * Math.sin(z * 0.0013 + 1.7);
}

/** Centreline of the inland river channel (z as a function of x). */
export function riverCenterZ(x) {
  return -600 + 750 * Math.sin(x * 0.00038);
}

/**
 * @param {number} x
 * @param {number} z
 * @returns {boolean} true when inside the river channel water band
 */
export function inRiver(x, z) {
  return Math.abs(z - riverCenterZ(x)) < HARBOR_LAYOUT.riverHalfWidth;
}

/**
 * @param {number} x
 * @param {number} z
 * @returns {boolean} true when (x, z) is dry land (mainland/barrier, not bay/river)
 */
export function isOnLand(x, z) {
  const L = HARBOR_LAYOUT;
  if (x >= -12000 && x <= coastlineX(z) - 24) return !inRiver(x, z);
  const ex = (x - L.barrierX) / L.barrierRx;
  if (ex * ex > 1) return false;
  const zn = (z + L.barrierZ) / L.barrierRz, zs = (z - L.barrierZ) / L.barrierRz;
  return ex * ex + zn * zn <= 1 || ex * ex + zs * zs <= 1;
}

function hash2(ix, iz) {
  const s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;

/**
 * Smooth urban intensity field: multi-octave value noise plus waterfront,
 * riverfront and avenue ridges and soft downtown cores. Returns 0..1.
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
export function skylineDensity(x, z) {
  const L = HARBOR_LAYOUT;
  const n = vnoise(x * 0.00045, z * 0.00045) * 0.62 + vnoise(x * 0.0016 + 7.3, z * 0.0016 - 2.1) * 0.28 +
    vnoise(x * 0.005 + 3.7, z * 0.005 + 9.2) * 0.1;
  const inlandRidge = vnoise(x * 0.00022 + 11.3, z * 0.00022 - 5.1) * 0.3;
  const coastD = Math.max(0, coastlineX(z) - x);
  const water = Math.exp(-(coastD * coastD) / (2 * 2300 * 2300));
  const riverD = Math.max(0, Math.abs(z - riverCenterZ(x)) - 400);
  const river = Math.exp(-(riverD * riverD) / (2 * 1500 * 1500));
  const aveD = Math.abs(x - L.avenue1X);
  const ave = Math.exp(-(aveD * aveD) / (2 * 900 * 900));
  let d = 0.16 + n * 0.34 + inlandRidge + water * 0.42 + river * 0.22 + ave * 0.16;
  for (const [gx, gz, gr] of [[-200, 800, 1500], [-1300, -1900, 1350], [500, 2700, 1250]]) {
    const dd = Math.hypot(x - gx, z - gz) / gr;
    d += 0.3 * Math.exp(-dd * dd * 1.6);
  }
  return clamp01(d);
}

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

function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  let t = ((px - ax) * dx + (pz - az) * dz) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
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
  const highwayPts = [
    { x: 1500, z: -3200 }, { x: 900, z: -1800 }, { x: 1100, z: 200 }, { x: 1500, z: 1800 },
    { x: 700, z: 3200 }, { x: -700, z: 3000 }, { x: -1500, z: 1200 }, { x: -1400, z: -1400 }, { x: -600, z: -3000 }
  ];
  const distHighway = (x, z) => {
    let m = Infinity;
    for (let i = 0; i < highwayPts.length; i++) {
      const a = highwayPts[i], b = highwayPts[(i + 1) % highwayPts.length];
      m = Math.min(m, distToSegment(x, z, a.x, a.z, b.x, b.z));
    }
    return m;
  };
  const hitsAvenue = (b) => {
    if (b.cx + b.hx > L.avenue1X - L.avenueHalf && b.cx - b.hx < L.avenue1X + L.avenueHalf) return true;
    const a = L.avenue2;
    if (distToSegment(b.cx, b.cz, a.x0, a.z0, a.x1, a.z1) < L.avenueHalf + Math.max(b.hx, b.hz)) return true;
    return false;
  };
  const inPark = (x, z) => {
    for (const p of L.parks) if (x > p.x0 - 20 && x < p.x1 + 20 && z > p.z0 - 20 && z < p.z1 + 20) return true;
    const ex = (x - L.barrierX) / 520, ez = (z - L.barrierZ) / 720;
    return ex * ex + ez * ez <= 1;
  };

  function archetype(h) {
    const r = rnd();
    if (h >= 150) return r < 0.45 ? 4 : r < 0.65 ? 1 : r < 0.8 ? 2 : 3;
    if (h >= 55) return r < 0.3 ? 0 : r < 0.55 ? 1 : r < 0.75 ? 2 : 3;
    return r < 0.45 ? 0 : r < 0.65 ? 1 : r < 0.8 ? 2 : 3;
  }
  function footprint(h) {
    const ar = 1 + rnd() * 1.6;
    const size = h >= 150 ? 40 + rnd() * 28 : h >= 55 ? 36 + rnd() * 24 : 30 + rnd() * 22;
    return { hx: Math.min(54, size / 2 * Math.sqrt(ar)), hz: Math.max(13, size / 2 / Math.sqrt(ar)) };
  }
  function yawFor(cx, cz) {
    const a2 = L.avenue2;
    if (distToSegment(cx, cz, a2.x0, a2.z0, a2.x1, a2.z1) < 420) return Math.atan2(-(a2.z1 - a2.z0), a2.x1 - a2.x0) + (rnd() - 0.5) * 0.05;
    if (cx > coastlineX(cz) - 900) return (rnd() - 0.5) * 0.3 + Math.atan2(-420 * 0.00042 * Math.cos(cz * 0.00042), 1) * 0.4;
    const r = rnd();
    return r < 0.55 ? 0 : r < 0.8 ? Math.PI / 2 : (rnd() - 0.5) * 0.08;
  }

  function place(cx, cz, h) {
    if (!isOnLand(cx, cz)) return;
    const style = archetype(h);
    const fp = footprint(h);
    const b = { cx, cz, hx: fp.hx, hz: fp.hz, h, yaw: yawFor(cx, cz), style, flags: h >= 150 ? 1 : 0, yMin: 0 };
    if (Math.abs(cz - riverCenterZ(cx)) < L.riverHalfWidth + Math.max(fp.hx, fp.hz) + 8) return;
    if (hitsAvenue(b) || inPark(cx, cz) || distHighway(cx, cz) < 34) return;
    const st = L.stadium;
    if (Math.hypot(cx - st.x, cz - st.z) < st.r + 90) return;
    list.push(b);
  }

  // Unified urban block grid over the whole mainland + barrier islands.
  const step = 112;
  for (let gz = -11900; gz <= 11900; gz += step) {
    for (let gx = -11900; gx <= 11900; gx += step) {
      const cx = gx + (rnd() - 0.5) * 68, cz = gz + (rnd() - 0.5) * 68;
      if (!isOnLand(cx, cz)) continue;
      if (Math.abs(cx - L.twinX) < 260 && Math.abs(cz - L.twinZ) < 260) continue;
      const d = skylineDensity(cx, cz);
      if (rnd() > 0.08 + 0.38 * d) continue;
      const h = Math.max(12, Math.min(520, 12 + d ** 2.4 * 500 * (0.4 + 0.6 * rnd())));
      place(cx, cz, h);
    }
  }

  // Twin Skybridge Towers + elevated span (flyable underpass on avenue A1).
  for (const s of [-1, 1]) {
    list.push({ cx: L.twinX + s * L.twinDX, cz: L.twinZ, hx: 38, hz: 38, h: L.twinH, yaw: 0, style: 5, flags: 1, yMin: 0 });
  }
  list.push({
    cx: L.twinX, cz: L.twinZ, hx: L.twinDX + 38, hz: 22, h: L.skyDeckTop - L.skyDeckY,
    yaw: 0, style: 5, flags: 2, yMin: L.skyDeckY
  });

  // Bridges: 2 bay causeways (yMin 85) + 2 river crossings (yMin 65).
  const bridges = [
    { x0: 1850, z0: -1300, x1: 3950, z1: -950, deckY: L.bridgeDeckY },
    { x0: 2050, z0: 1900, x1: 3950, z1: 2250, deckY: L.bridgeDeckY },
    { x0: -800, z0: riverCenterZ(-800) - 430, x1: -800, z1: riverCenterZ(-800) + 430, deckY: L.riverBridgeDeckY },
    { x0: 900, z0: riverCenterZ(900) - 430, x1: 900, z1: riverCenterZ(900) + 430, deckY: L.riverBridgeDeckY }
  ];
  for (const br of bridges) {
    const dx = br.x1 - br.x0, dz = br.z1 - br.z0;
    list.push({
      cx: (br.x0 + br.x1) / 2, cz: (br.z0 + br.z1) / 2, hx: Math.hypot(dx, dz) / 2 + 24, hz: 19,
      h: 8, yaw: Math.atan2(-dz, dx), style: 5, flags: 3, yMin: br.deckY
    });
  }

  // Elevated coastal highway loop deck segments.
  for (let i = 0; i < highwayPts.length; i++) {
    const a = highwayPts[i], b = highwayPts[(i + 1) % highwayPts.length];
    const dx = b.x - a.x, dz = b.z - a.z;
    list.push({
      cx: (a.x + b.x) / 2, cz: (a.z + b.z) / 2, hx: Math.hypot(dx, dz) / 2 + 12, hz: 13,
      h: 6, yaw: Math.atan2(-dz, dx), style: 5, flags: 4, yMin: L.highwayDeckY
    });
  }

  // Stadium collider box (flags 8: renderer skips, landmarks draws the bowl).
  list.push({ cx: L.stadium.x, cz: L.stadium.z, hx: L.stadium.r, hz: L.stadium.r, h: 38, yaw: 0, style: 0, flags: 8, yMin: 0 });

  // Harbor port gantry cranes along the south river-mouth bank.
  const portCranes = [];
  for (let i = 0; i < 7; i++) {
    const px = 900 + i * 160;
    portCranes.push({ x: px, z: riverCenterZ(px) + 320, yaw: 0 });
  }

  // Battle-smoke plume anchors near the cores and riverfront.
  const smokePlumes = [];
  const plumeSpots = [[-200, 900], [-700, 300], [-1300, -1700], [-900, -2300], [400, 2500], [4800, -2400], [200, 1700], [-2400, 600]];
  for (const [px, pz] of plumeSpots) smokePlumes.push({ x: px + (rnd() - 0.5) * 200, z: pz + (rnd() - 0.5) * 200, h: 150 + rnd() * 150 });

  // Tree clusters: parks, riverbanks and uniform land sampling (~2500).
  const trees = [];
  let guard = 0;
  while (trees.length < 2500 * 3 && guard++ < 60000) {
    let x, z;
    const mode = guard % 10;
    if (mode < 3) {
      const p = L.parks[guard % L.parks.length];
      x = p.x0 + rnd() * (p.x1 - p.x0); z = p.z0 + rnd() * (p.z1 - p.z0);
    } else if (mode < 5) {
      x = -11000 + rnd() * 13000; z = riverCenterZ(x) + (rnd() < 0.5 ? -1 : 1) * (240 + rnd() * 220);
    } else {
      x = -11900 + rnd() * 23800; z = -11900 + rnd() * 23800;
    }
    if (!isOnLand(x, z)) continue;
    trees.push(x, z, 0.7 + rnd() * 0.9);
  }
  const treeClusters = new Float32Array(trees);

  // Pack typed arrays + ceiling grid (ground buildings only; spans excluded).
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
    if (ym === 0 && b.flags !== 8) {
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
    skybridge: { x: L.twinX, z: L.twinZ, spanZ: 44, deckY: L.skyDeckY, deckH: L.skyDeckTop - L.skyDeckY, towerH: L.twinH },
    bridges,
    highwayLoop: { points: highwayPts, deckY: L.highwayDeckY },
    stadium: { x: L.stadium.x, z: L.stadium.z, r: L.stadium.r },
    smokePlumes,
    treeClusters,
    portCranes
  };
}

// @ts-check
// ANGELS ZERO — deterministic Endless Coastal Metropolis generator (18x18 km).
// FREE_FLIGHT-style organic massing: continuous coastal mainland west of a
// curving shoreline, a navigable bay, eastern barrier island skyline, dense
// low-rise sprawl wall-to-wall, 4 high-rise canyon clusters, two 130 m
// breakout avenues, Twin 550 m Skybridge Towers, an elevated coastal highway
// loop and twin bay causeways. Output is a CityPack-shaped object (Int16
// buildings + Uint16 ceilGrid) with Float32Array yMin per building (0 = ground
// building, >0 = elevated span band [yMin, yMin+h] for city_collider.js) plus
// landmark metadata consumed by city_landmarks.js.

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
 */

export const HARBOR_HALF_EXTENT = 9000;
export const HARBOR_GRID_N = 128;

export const HARBOR_LAYOUT = {
  // Mainland shoreline (land west of this curve), bay, barrier islands east.
  coastBase: 2000,
  barrierX: 4800, barrierRx: 980, barrierRz: 1850, barrierZ: 2100,
  parks: [
    { x0: -3000, x1: -2200, z0: -3100, z1: -2500 },
    { x0: -1150, x1: -450, z0: 3350, z1: 3850 }
  ],
  // Breakout avenue A1: N-S waterfront boulevard (130 m wide).
  avenue1X: 1200, avenueHalf: 65,
  // Breakout avenue A2: diagonal arterial.
  avenue2: { x0: -4200, z0: -4200, x1: 1600, z1: 2400 },
  twinX: 1200, twinZ: 900, twinDX: 95, twinH: 550,
  skyDeckY: 215, skyDeckTop: 245,
  bridgeDeckY: 85, highwayDeckY: 30,
  stadium: { x: 1500, z: -3400, r: 260 }
};

export function coastlineX(z) {
  return HARBOR_LAYOUT.coastBase + 420 * Math.sin(z * 0.00042) + 260 * Math.sin(z * 0.0013 + 1.7);
}

/**
 * @param {number} x
 * @param {number} z
 * @returns {boolean} true when (x, z) is dry land (mainland or barrier island)
 */
export function isOnLand(x, z) {
  const L = HARBOR_LAYOUT;
  if (x >= -9000 && x <= coastlineX(z) - 24) return true;
  const ex = (x - L.barrierX) / L.barrierRx;
  if (ex * ex > 1) return false;
  const zn = (z + L.barrierZ) / L.barrierRz, zs = (z - L.barrierZ) / L.barrierRz;
  return ex * ex + zn * zn <= 1 || ex * ex + zs * zs <= 1;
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
  const clusters = [
    { x: -200, z: 800, r: 1500, hMin: 180, hMax: 520 },
    { x: -1300, z: -1900, r: 1350, hMin: 160, hMax: 440 },
    { x: 500, z: 2700, r: 1250, hMin: 150, hMax: 380 },
    { x: L.barrierX, z: -L.barrierZ, r: 0, rx: 800, rz: 1500, hMin: 130, hMax: 320, ellipse: true }
  ];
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
    return ex * ex + ez * ez <= 1;   // south barrier island park
  };
  const nearCluster = (x, z) => {
    for (const c of clusters) {
      if (c.ellipse) {
        const e = ((x - c.x) / (c.rx * 1.05)) ** 2 + ((z - c.z) / (c.rz * 1.05)) ** 2;
        if (e <= 1) return c;
      } else if (Math.hypot(x - c.x, z - c.z) < c.r * 1.02) return c;
    }
    return null;
  };

  function archetype(h) {
    const r = rnd();
    if (h >= 150) return r < 0.45 ? 4 : r < 0.65 ? 1 : r < 0.8 ? 2 : 3;
    if (h >= 55) return r < 0.3 ? 0 : r < 0.55 ? 1 : r < 0.75 ? 2 : 3;
    return r < 0.45 ? 0 : r < 0.65 ? 1 : r < 0.8 ? 2 : 3;
  }
  function footprint(h) {
    const ar = 1 + rnd() * 1.6;                       // aspect 1:1 .. 2.6:1
    const size = h >= 150 ? 34 + rnd() * 26 : h >= 55 ? 28 + rnd() * 20 : 22 + rnd() * 18;
    const hx = Math.min(62, size / 2 * Math.sqrt(ar)), hz = Math.max(10, size / 2 / Math.sqrt(ar));
    return { hx, hz };
  }
  function yawFor(cx, cz) {
    const a2 = L.avenue2;
    if (distToSegment(cx, cz, a2.x0, a2.z0, a2.x1, a2.z1) < 420) return Math.atan2(-(a2.z1 - a2.z0), a2.x1 - a2.x0) + (rnd() - 0.5) * 0.05;
    if (cx > coastlineX(cz) - 900) return (rnd() - 0.5) * 0.3 + Math.atan2(-420 * 0.00042 * Math.cos(cz * 0.00042), 1) * 0.4;
    const r = rnd();
    return r < 0.55 ? 0 : r < 0.8 ? Math.PI / 2 : (rnd() - 0.5) * 0.08;
  }

  function place(cx, cz, h, forceStyle) {
    if (!isOnLand(cx, cz)) return;
    const style = forceStyle !== undefined ? forceStyle : archetype(h);
    const fp = style === 5 ? { hx: 38, hz: 38 } : footprint(h);
    const b = { cx, cz, hx: fp.hx, hz: fp.hz, h, yaw: style === 5 ? 0 : yawFor(cx, cz), style, flags: h >= 150 ? 1 : 0, yMin: 0 };
    if (style !== 5) {
      if (hitsAvenue(b) || inPark(cx, cz) || distHighway(cx, cz) < 34) return;
      const st = L.stadium;
      if (Math.hypot(cx - st.x, cz - st.z) < st.r + 90) return;
    }
    list.push(b);
  }

  // 4 high-rise canyon clusters.
  for (const c of clusters) {
    const step = c.ellipse ? 92 : 84;
    const rx = c.ellipse ? c.rx : c.r, rz = c.ellipse ? c.rz : c.r;
    for (let gz = c.z - rz; gz <= c.z + rz; gz += step) {
      for (let gx = c.x - rx; gx <= c.x + rx; gx += step) {
        const cx = gx + (rnd() - 0.5) * 30, cz = gz + (rnd() - 0.5) * 30;
        const e = ((cx - c.x) / rx) ** 2 + ((cz - c.z) / rz) ** 2;
        if (e > 1) continue;
        if (Math.abs(cx - L.twinX) < 260 && Math.abs(cz - L.twinZ) < 260) continue;   // twin plaza
        if (rnd() > 0.88) continue;
        const fall = 1 - e * 0.55;
        const h = c.hMin + (c.hMax - c.hMin) * fall * (0.3 + 0.7 * rnd() ** 1.4);
        place(cx, cz, h);
      }
    }
  }

  // Continuous mainland sprawl (low/mid-rise infill) + barrier island sprawl.
  const stepS = 138;
  for (let gz = -8900; gz <= 8900; gz += stepS) {
    for (let gx = -8900; gx <= 2600; gx += stepS) {
      const cx = gx + (rnd() - 0.5) * 84, cz = gz + (rnd() - 0.5) * 84;
      if (!isOnLand(cx, cz)) continue;
      if (nearCluster(cx, cz)) continue;
      const coastD = coastlineX(cz) - cx;
      const pAccept = coastD < 2600 ? 0.48 : 0.4;
      if (rnd() > pAccept) continue;
      let h = 12 + rnd() ** 2.4 * 80;
      if (rnd() < 0.02) h = 90 + rnd() * 60;
      place(cx, cz, h);
    }
  }
  for (const czC of [-L.barrierZ, L.barrierZ]) {
    for (let gz = czC - L.barrierRz; gz <= czC + L.barrierRz; gz += 130) {
      for (let gx = L.barrierX - L.barrierRx; gx <= L.barrierX + L.barrierRx; gx += 130) {
        const cx = gx + (rnd() - 0.5) * 70, cz = gz + (rnd() - 0.5) * 70;
        const e = ((cx - L.barrierX) / L.barrierRx) ** 2 + ((cz - czC) / L.barrierRz) ** 2;
        if (e > 0.85 || (czC > 0 && inPark(cx, cz))) continue;
        if (nearCluster(cx, cz)) continue;
        if (rnd() < 0.55) place(cx, cz, 16 + rnd() ** 2 * 110);
      }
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

  // Bay causeway bridge decks (elevated spans over the water gaps).
  const bridges = [
    { x0: 1850, z0: -1300, x1: 3950, z1: -950, deckY: L.bridgeDeckY },
    { x0: 2050, z0: 1900, x1: 3950, z1: 2250, deckY: L.bridgeDeckY }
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

  // Battle-smoke plume anchor points near the clusters.
  const smokePlumes = [];
  const plumeSpots = [[-200, 900], [-700, 300], [-1300, -1700], [-900, -2300], [400, 2500], [4800, -2400], [200, 1700]];
  for (const [px, pz] of plumeSpots) smokePlumes.push({ x: px + (rnd() - 0.5) * 200, z: pz + (rnd() - 0.5) * 200, h: 150 + rnd() * 150 });

  // Tree clusters: rejection-sampled land points (parks weighted).
  const trees = [];
  let guard = 0;
  while (trees.length < 850 * 3 && guard++ < 30000) {
    let x, z;
    if (trees.length % 5 < 2) {
      const p = L.parks[trees.length % L.parks.length];
      x = p.x0 + rnd() * (p.x1 - p.x0); z = p.z0 + rnd() * (p.z1 - p.z0);
    } else {
      x = -8800 + rnd() * 17600; z = -8800 + rnd() * 17600;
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
    treeClusters
  };
}

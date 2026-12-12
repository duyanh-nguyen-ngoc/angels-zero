// @ts-check
// ANGELS ZERO — zero-allocation spatial-grid city collider & LOS raycaster.
// 96x96 CSR spatial hash (187.5 m cells over the 18x18 km Harbor Bay extent)
// over the generated tower set plus the 128x128
// rooftop ceiling grid. collideSphere / raycastSegment / losClear /
// rooftopAt allocate nothing: scalars + caller-provided out objects only
// (losClear reuses one module-scope scratch). Decoupled from any renderer
// so a future live-OSM freeflight skirmish can reuse it verbatim.

/**
 * @typedef {Object} CityCollider
 * @property {(x: number, y: number, z: number, r: number, vx: number, vy: number, vz: number, out: { hit: boolean, fatal: boolean, nx: number, ny: number, nz: number, pen: number }) => boolean} collideSphere
 * @property {(ax: number, ay: number, az: number, bx: number, by: number, bz: number, out: { hit: boolean, t: number, idx: number, nx: number, ny: number, nz: number }) => boolean} raycastSegment
 * @property {(ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boolean} losClear
 * @property {(x: number, z: number) => number} rooftopAt
 * @property {{ towerCount: number, memberships: number }} stats
 */

const GRID = 96; // spatial hash cells per axis (18 km / 187.5 m cells)

/**
 * @param {{ halfExtent: number, gridN: number, count: number, buildings: Int16Array, ceilGrid: Uint16Array, yMin?: Float32Array }} pack
 * @returns {CityCollider}
 */
export function createCityCollider(pack) {
  const half = pack.halfExtent;
  const cell = (2 * half) / GRID;
  const count = pack.count;
  const B = pack.buildings;
  const YM = pack.yMin || null;   // per-building elevated-span floor (0/absent = ground)
  const cosY = new Float32Array(count);
  const sinY = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const yaw = B[i * 8 + 5] / 10000;
    cosY[i] = Math.cos(yaw);
    sinY[i] = Math.sin(yaw);
  }

  // CSR build: count memberships per cell (tower AABB of rotated corners),
  // prefix-sum into offsets, then fill.
  const offsets = new Int32Array(GRID * GRID + 1);
  function towerBounds(i) {
    const o = i * 8, cx = B[o], cz = B[o + 1], hx = B[o + 2], hz = B[o + 3];
    const c = cosY[i], s = sinY[i];
    let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
    const lx = [-hx, hx, hx, -hx], lz = [-hz, -hz, hz, hz];
    for (let k = 0; k < 4; k++) {
      const wx = cx + lx[k] * c + lz[k] * s, wz = cz - lx[k] * s + lz[k] * c;
      if (wx < mnx) mnx = wx;
      if (wx > mxx) mxx = wx;
      if (wz < mnz) mnz = wz;
      if (wz > mxz) mxz = wz;
    }
    return [mnx, mxx, mnz, mxz];
  }
  for (let i = 0; i < count; i++) {
    const [mnx, mxx, mnz, mxz] = towerBounds(i);
    const gx0 = Math.max(0, Math.floor((mnx + half) / cell)), gx1 = Math.min(GRID - 1, Math.floor((mxx + half) / cell));
    const gz0 = Math.max(0, Math.floor((mnz + half) / cell)), gz1 = Math.min(GRID - 1, Math.floor((mxz + half) / cell));
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) offsets[gz * GRID + gx + 1]++;
  }
  for (let i = 0; i < GRID * GRID; i++) offsets[i + 1] += offsets[i];
  const items = new Int32Array(offsets[GRID * GRID]);
  const cursor = new Int32Array(GRID * GRID);
  cursor.set(offsets.subarray(0, GRID * GRID));
  for (let i = 0; i < count; i++) {
    const [mnx, mxx, mnz, mxz] = towerBounds(i);
    const gx0 = Math.max(0, Math.floor((mnx + half) / cell)), gx1 = Math.min(GRID - 1, Math.floor((mxx + half) / cell));
    const gz0 = Math.max(0, Math.floor((mnz + half) / cell)), gz1 = Math.min(GRID - 1, Math.floor((mxz + half) / cell));
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
      const cellIdx = gz * GRID + gx;
      items[cursor[cellIdx]++] = i;
    }
  }

  const _losOut = { hit: false, t: 1, idx: -1, nx: 0, ny: 0, nz: 0 };
  const finite = v => typeof v === 'number' && Number.isFinite(v);

  function collideSphere(x, y, z, r, vx, vy, vz, out) {
    out.hit = false; out.fatal = false; out.nx = 0; out.ny = 0; out.nz = 0; out.pen = 0;
    if (!finite(x) || !finite(y) || !finite(z) || !finite(r) || r <= 0) return false;
    if (x < -half || x > half || z < -half || z > half) return false;
    const ring = r > 60 ? 2 : 1;
    const cxi = Math.floor((x + half) / cell), czi = Math.floor((z + half) / cell);
    const vl = Math.hypot(vx || 0, vy || 0, vz || 0);
    const ux = vl > 1e-9 ? (vx || 0) / vl : 0, uy = vl > 1e-9 ? (vy || 0) / vl : 0, uz = vl > 1e-9 ? (vz || 0) / vl : 0;
    let bestPen = 0;
    for (let gz = Math.max(0, czi - ring); gz <= Math.min(GRID - 1, czi + ring); gz++) {
      for (let gx = Math.max(0, cxi - ring); gx <= Math.min(GRID - 1, cxi + ring); gx++) {
        const cellIdx = gz * GRID + gx;
        for (let k = offsets[cellIdx]; k < offsets[cellIdx + 1]; k++) {
          const i = items[k], o = i * 8;
          const bcx = B[o], bcz = B[o + 1], hx = B[o + 2], hz = B[o + 3], h = B[o + 4];
          const yMin = YM ? YM[i] : 0, top = yMin + h;
          const c = cosY[i], s = sinY[i];
          const dx = x - bcx, dz = z - bcz;
          const lx = c * dx - s * dz, lz = s * dx + c * dz;
          const qx = Math.max(-hx, Math.min(hx, lx));
          const qy = Math.max(yMin, Math.min(top, y));
          const qz = Math.max(-hz, Math.min(hz, lz));
          let ddx = lx - qx, ddy = y - qy, ddz = lz - qz;
          let distSq = ddx * ddx + ddy * ddy + ddz * ddz;
          let nlx = 0, nly = 0, nlz = 0, pen;
          if (distSq < 1e-12) {
            // Centre inside the box: push out along the least-penetration axis.
            const px = hx - Math.abs(lx), pz = hz - Math.abs(lz), py = Math.min(y - yMin, top - y);
            if (px <= pz && px <= py) { nlx = lx >= 0 ? 1 : -1; pen = px + r; }
            else if (pz <= py) { nlz = lz >= 0 ? 1 : -1; pen = pz + r; }
            else { nly = y < yMin + h / 2 ? -1 : 1; pen = py + r; }
          } else {
            if (distSq >= r * r) continue;
            const inv = 1 / Math.sqrt(distSq);
            nlx = ddx * inv; nly = ddy * inv; nlz = ddz * inv;
            pen = r - Math.sqrt(distSq);
          }
          if (pen <= bestPen) continue;
          bestPen = pen;
          // local normal -> world (rotate by +yaw about Y)
          const nx = c * nlx + s * nlz, nz = -s * nlx + c * nlz;
          out.hit = true; out.nx = nx; out.ny = nly; out.nz = nz; out.pen = pen;
          out.fatal = vl > 1e-9 && Math.abs(ux * nx + uy * nly + uz * nz) >= 0.35;
        }
      }
    }
    return out.hit;
  }

  const seenStamp = new Int32Array(count);
  let seenEpoch = 0;
  function raycastSegment(ax, ay, az, bx, by, bz, out) {
    out.hit = false; out.t = 1; out.idx = -1; out.nx = 0; out.ny = 0; out.nz = 0;
    if (!finite(ax) || !finite(ay) || !finite(az) || !finite(bx) || !finite(by) || !finite(bz)) return false;
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const lenSq = dx * dx + dz * dz;
    if (++seenEpoch >= 2147483647) { seenStamp.fill(0); seenEpoch = 1; }
    // 2D DDA walk over grid cells along the XZ segment.
    let gx = Math.floor((ax + half) / cell), gz = Math.floor((az + half) / cell);
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const tdx = lenSq > 0 ? Math.abs(cell / dx) : Infinity;
    const tdz = lenSq > 0 ? Math.abs(cell / dz) : Infinity;
    let tmx = dx !== 0 ? ((dx > 0 ? (gx + 1) * cell - half - ax : ax - (gx * cell - half)) / Math.abs(dx)) : Infinity;
    let tmz = dz !== 0 ? ((dz > 0 ? (gz + 1) * cell - half - az : az - (gz * cell - half)) / Math.abs(dz)) : Infinity;
    let t = 0, guard = 0;
    let bestT = Infinity, bestIdx = -1, bnx = 0, bnz = 0;
    while (guard++ < 320) {
      if (gx >= 0 && gx < GRID && gz >= 0 && gz < GRID) {
        const cellIdx = gz * GRID + gx;
        for (let k = offsets[cellIdx]; k < offsets[cellIdx + 1]; k++) {
          const i = items[k];
          if (seenStamp[i] === seenEpoch) continue;
          seenStamp[i] = seenEpoch;
          const o = i * 8, bcx = B[o], bcz = B[o + 1], hx = B[o + 2], hz = B[o + 3], h = B[o + 4];
          const yMin = YM ? YM[i] : 0;
          const c = cosY[i], s = sinY[i];
          // segment endpoints in building-local XZ
          const axl = c * (ax - bcx) - s * (az - bcz), azl = s * (ax - bcx) + c * (az - bcz);
          const bxl = c * (bx - bcx) - s * (bz - bcz), bzl = s * (bx - bcx) + c * (bz - bcz);
          const ddx = bxl - axl, ddz = bzl - azl;
          let tmin = 0, tmax = 1, axis = -1, sign = 1;
          // slab X
          if (Math.abs(ddx) < 1e-12) { if (axl < -hx || axl > hx) continue; }
          else {
            let t1 = (-hx - axl) / ddx, t2 = (hx - axl) / ddx;
            if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
            if (t1 > tmin) { tmin = t1; axis = 0; sign = ddx > 0 ? -1 : 1; }
            if (t2 < tmax) tmax = t2;
            if (tmin > tmax) continue;
          }
          // slab Z
          if (Math.abs(ddz) < 1e-12) { if (azl < -hz || azl > hz) continue; }
          else {
            let t1 = (-hz - azl) / ddz, t2 = (hz - azl) / ddz;
            if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
            if (t1 > tmin) { tmin = t1; axis = 1; sign = ddz > 0 ? -1 : 1; }
            if (t2 < tmax) tmax = t2;
            if (tmin > tmax) continue;
          }
          if (tmin >= bestT) continue;
          const yAt = ay + dy * tmin;
          if (yAt < yMin || yAt > yMin + h) continue;
          bestT = tmin; bestIdx = i;
          if (axis === 0) { bnx = sign * c; bnz = -sign * s; }
          else if (axis === 1) { bnx = sign * s; bnz = sign * c; }
          else { const il = 1 / (Math.hypot(dx, dz) || 1); bnx = -dx * il; bnz = -dz * il; }
        }
      }
      if (tmx < tmz) { t = tmx; gx += stepX; tmx += tdx; }
      else { t = tmz; gz += stepZ; tmz += tdz; }
      if (t >= bestT || t > 1) break;
      if ((gx < 0 || gx >= GRID) && dx > 0) break;
      if ((gx < 0 || gx >= GRID) && dx < 0) break;
      if ((gz < 0 || gz >= GRID) && dz > 0) break;
      if ((gz < 0 || gz >= GRID) && dz < 0) break;
    }
    if (bestIdx >= 0) {
      out.hit = true; out.t = bestT; out.idx = bestIdx; out.nx = bnx; out.ny = 0; out.nz = bnz;
      return true;
    }
    return false;
  }

  function losClear(ax, ay, az, bx, by, bz) {
    return !raycastSegment(ax, ay, az, bx, by, bz, _losOut);
  }

  function rooftopAt(x, z) {
    if (!finite(x) || !finite(z)) return 0;
    if (x < -half || x > half || z < -half || z > half) return 0;
    const gn = pack.gridN;
    const gx = Math.min(gn - 1, Math.max(0, Math.floor((x + half) / (2 * half) * gn)));
    const gz = Math.min(gn - 1, Math.max(0, Math.floor((z + half) / (2 * half) * gn)));
    return pack.ceilGrid[gz * gn + gx];
  }

  return {
    collideSphere, raycastSegment, losClear, rooftopAt,
    stats: { towerCount: count, memberships: items.length }
  };
}

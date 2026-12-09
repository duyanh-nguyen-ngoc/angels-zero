// @ts-check
// ANGELS ZERO — pure missile proximity & combat input-buffer helpers.
// Zero per-frame heap allocations; safe for Node unit tests and browser runtime.

/**
 * Closest squared distance from point P(px, py, pz) to segment A(ax, ay, az) -> B(bx, by, bz).
 * Used for swept relative-motion proximity checks so supersonic missiles never tunnel past fuse radius.
 * @param {number} ax
 * @param {number} ay
 * @param {number} az
 * @param {number} bx
 * @param {number} by
 * @param {number} bz
 * @param {number} px
 * @param {number} py
 * @param {number} pz
 * @returns {number}
 */
export function sweptClosestSq(ax, ay, az, bx, by, bz, px, py, pz) {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len2 = dx * dx + dy * dy + dz * dz;
  if (len2 <= 1e-8) {
    const ox = px - ax;
    const oy = py - ay;
    const oz = pz - az;
    return ox * ox + oy * oy + oz * oz;
  }
  let t = ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / len2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + dx * t - px;
  const cy = ay + dy * t - py;
  const cz = az + dz * t - pz;
  return cx * cx + cy * cy + cz * cz;
}

/**
 * @typedef {Object} CombatInputBuffer
 * @property {number} windowS
 * @property {number} fire
 * @property {number} flare
 * @property {number} chaff
 * @property {number} ecm
 * @property {number} fireConsumed
 * @property {number} flareConsumed
 * @property {number} chaffConsumed
 * @property {number} ecmConsumed
 * @property {() => void} clear
 * @property {(slot: 'fire' | 'flare' | 'chaff' | 'ecm') => void} queue
 * @property {(dt: number, active: boolean, tryFire: () => boolean, tryFlare: () => boolean, tryChaff: () => boolean, tryEcm: () => boolean) => void} drain
 */

/**
 * Create a zero-allocation combat input buffer with a fixed time window (default 140 ms).
 * @param {number} [windowMs=140]
 * @returns {CombatInputBuffer}
 */
export function createInputBuffer(windowMs = 140) {
  const windowS = windowMs / 1000;
  /** @type {CombatInputBuffer} */
  const buf = {
    windowS,
    fire: 0,
    flare: 0,
    chaff: 0,
    ecm: 0,
    fireConsumed: 0,
    flareConsumed: 0,
    chaffConsumed: 0,
    ecmConsumed: 0,
    clear() {
      buf.fire = 0;
      buf.flare = 0;
      buf.chaff = 0;
      buf.ecm = 0;
    },
    queue(slot) {
      buf[slot] = windowS;
    },
    drain(dt, active, tryFire, tryFlare, tryChaff, tryEcm) {
      if (!active) {
        buf.clear();
        return;
      }
      if (buf.fire > 0) {
        buf.fire = Math.max(0, buf.fire - dt);
        if (tryFire()) { buf.fire = 0; buf.fireConsumed++; }
      }
      if (buf.flare > 0) {
        buf.flare = Math.max(0, buf.flare - dt);
        if (tryFlare()) { buf.flare = 0; buf.flareConsumed++; }
      }
      if (buf.chaff > 0) {
        buf.chaff = Math.max(0, buf.chaff - dt);
        if (tryChaff()) { buf.chaff = 0; buf.chaffConsumed++; }
      }
      if (buf.ecm > 0) {
        buf.ecm = Math.max(0, buf.ecm - dt);
        if (tryEcm()) { buf.ecm = 0; buf.ecmConsumed++; }
      }
    }
  };
  return buf;
}

// @ts-check
// ANGELS ZERO — pure stick/mouse input shaping helpers.

/**
 * Clamp a scalar to [lo, hi].
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Mouse/stick response curve: tight deadzone with 1.35 power curve
 * for fine gun aim near centre and full authority at full throw.
 * @param {number} v
 * @param {number} [dz=0.03]
 * @returns {number}
 */
export function shaped(v, dz = 0.03) {
  const a = Math.abs(v);
  if (a <= dz) return 0;
  const n = Math.min(1, (a - dz) / (1 - dz));
  return Math.sign(v) * Math.pow(n, 1.35);
}

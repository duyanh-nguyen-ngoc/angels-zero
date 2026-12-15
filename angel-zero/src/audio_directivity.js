// @ts-check
// ANGELS ZERO — rear-aspect chase engine directivity (P4).
// Maps camera aspect (-1 = ahead of the nose, +1 = behind the exhausts) to
// the external-view engine mix: orbiting behind the twin nozzles opens the
// chase low-pass, lifts the high shelf and AB crackle; orbiting ahead rolls
// the exhaust off and lifts compressor/intake whine. Pure scalar math over a
// caller-owned out object — zero per-frame allocations.

/**
 * @typedef {Object} ChaseDirectivity
 * @property {number} chLpHz chase low-pass cutoff (Hz)
 * @property {number} chShelfDb chase high-shelf gain (dB)
 * @property {number} exhaustMul exhaust loop multiplier
 * @property {number} abCrackMul afterburner crackle multiplier
 * @property {number} intakeMul intake/whine multiplier
 */

/** @type {ChaseDirectivity} */
export const DIRECTIVITY_DEFAULTS = {
  chLpHz: 10500,
  chShelfDb: 4.5,
  exhaustMul: 1.18,
  abCrackMul: 1.35,
  intakeMul: 0.72,
};

/**
 * @param {number | undefined | null} rearAspect clamp [-1, 1]; undefined/NaN -> +1 (rear chase)
 * @param {ChaseDirectivity} out mutated result (same object returned)
 * @returns {ChaseDirectivity}
 */
export function computeChaseDirectivity(rearAspect, out) {
  let a = typeof rearAspect === 'number' && Number.isFinite(rearAspect) ? rearAspect : 1;
  if (a < -1) a = -1; else if (a > 1) a = 1;
  const rearK = Math.pow(0.5 + 0.5 * a, 2.0);
  out.chLpHz = 1800 + (10500 - 1800) * rearK;
  out.chShelfDb = -4.5 + 9.0 * rearK;
  out.exhaustMul = 0.62 + (1.18 - 0.62) * rearK;
  out.abCrackMul = 0.35 + (1.35 - 0.35) * rearK;
  out.intakeMul = 1.28 + (0.72 - 1.28) * rearK;
  return out;
}

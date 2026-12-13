// @ts-check
// ANGELS ZERO — ocean wave spectrum & theatre water presets.
// 3-cascade deep-water spectrum: macro swells (320/165/92 m, incl. cross-sea
// interference) + 8 Gerstner components (68 m chop -> 2.8 m capillary) with
// gravity + capillary dispersion omega(k) = sqrt(g*k + (sigma/rho)*k^3).
// Pure data/functions (no THREE, no allocation after construction) so both
// ocean.js and unit tests share one calibrated source of truth.

/**
 * @typedef {Object} WaveComponent
 * @property {number} L wavelength (m)
 * @property {number} A amplitude (m)
 * @property {number} Q steepness
 * @property {number} k wavenumber (rad/m)
 * @property {number} omega angular frequency (rad/s)
 * @property {number} dx unit direction x
 * @property {number} dz unit direction z
 * @property {number} rad heading offset from wind (rad)
 * @property {number} QA Q / k (Gerstner horizontal sharpness scale)
 * @property {number} seed per-wave phase seed
 */

/**
 * @typedef {Object} MacroSwell
 * @property {number} L wavelength (m)
 * @property {number} A amplitude (m)
 * @property {number} dx unit direction x (absolute, not wind-relative)
 * @property {number} dz unit direction z
 * @property {number} fadeFar distance (m) where the swell fades out
 */

/**
 * @typedef {Object} OceanPreset
 * @property {number} deep deep-water colour (hex)
 * @property {number} shallow shallow/shelf colour (hex)
 * @property {number} swell swell multiplier
 * @property {number} chop chop amount 0..1 (feeds foam/steepness feel)
 */

const TAU = Math.PI * 2;

/**
 * Deep-water dispersion with capillary surface tension.
 * @param {number} k wavenumber (rad/m)
 * @returns {number} angular frequency (rad/s), 0 for k <= 0
 */
export function dispersionOmega(k) {
  if (!(k > 0)) return 0;
  return Math.sqrt(9.81 * k + 7.4e-5 * k * k * k);
}

// [wavelength m, amplitude m, heading deg off the wind, steepness Q] (sum Q = 0.80)
export const OCEAN_WAVE_TABLE = [
  [68, 0.62, 0, 0.16], [47, 0.46, 23, 0.15], [31, 0.28, -17, 0.13], [19, 0.17, 38, 0.11],
  [12.3, 0.1, -31, 0.09], [7.7, 0.055, 12, 0.07], [4.9, 0.032, -49, 0.05], [2.8, 0.018, 64, 0.04]
];

// Macro swells: 320 m primary + 165 m cross-sea + 92 m secondary (absolute
// headings, sources of the long-period interference pattern read from altitude).
export const MACRO_SWELLS = [
  [320, 0.85, 0.83, 0.56, 26000],
  [165, 0.42, -0.42, 0.91, 18000],
  [92, 0.3, 0.38, 0.92, 12000]
].map(([L, A, dx, dz, fadeFar]) => {
  const il = 1 / Math.hypot(dx, dz);
  return { L, A, dx: dx * il, dz: dz * il, fadeFar };
});

/**
 * Build the 8-component Gerstner spectrum for a live wind heading.
 * @param {number} [windAngle] radians (0 = +Z north convention of ocean.js)
 * @returns {WaveComponent[]}
 */
export function buildWaveSpectrum(windAngle = 0) {
  return OCEAN_WAVE_TABLE.map(([L, A, deg, Q], i) => {
    const k = TAU / L;
    const rad = deg * Math.PI / 180;
    const hd = windAngle + rad;
    return {
      L, A, Q, k, omega: dispersionOmega(k),
      dx: Math.sin(hd), dz: Math.cos(hd), rad,
      QA: Q / k, seed: (i * 2.39) % TAU
    };
  });
}

export const OCEAN_PRESETS = {
  archipelago: { deep: 0x0a2e4a, shallow: 0x1a9a8c, swell: 1.0, chop: 0.35 },
  strait: { deep: 0x16222e, shallow: 0x2e5a66, swell: 1.22, chop: 0.7 },
  gorge: { deep: 0x0d3038, shallow: 0x1f8a7a, swell: 0.55, chop: 0.25 },
  manhattan: { deep: 0x123642, shallow: 0x2a9a94, swell: 0.78, chop: 0.3 }
};
const DEFAULT_PRESET = { deep: 0x0d2133, shallow: 0x168a84, swell: 1.0, chop: 0.4 };

/**
 * Calibrated water preset for a theatre/map key (safe fallback for unknown).
 * @param {string | null | undefined} mapKey
 * @returns {OceanPreset}
 */
export function getOceanPreset(mapKey) {
  if (mapKey && Object.prototype.hasOwnProperty.call(OCEAN_PRESETS, mapKey)) return OCEAN_PRESETS[mapKey];
  return DEFAULT_PRESET;
}

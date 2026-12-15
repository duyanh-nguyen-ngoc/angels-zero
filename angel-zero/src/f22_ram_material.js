// @ts-check
// ANGELS ZERO — F-22A exterior Have-Glass-V RAM-coat PBR calibration.
// Scoped strictly to F-22A exterior paint materials; leaves canopy glass,
// nozzles, cockpit interior, stores, and F-15C liveries untouched.

export const F22_RAM_MAT_RE = /^(Body(?:_1|_cabin|\.001)?|Tail|Gray_nose)$/i;

export const F22_RAM_DEFAULTS = Object.freeze({
  albedoScale: 0.48,
  minMetalness: 0.62,
  maxRoughness: 0.34,
  roughnessScale: 0.60,
  envMul: 1.05
});

/**
 * Returns true if the material is an F-22A exterior RAM-coated paint surface.
 * @param {any} mat
 * @returns {boolean}
 */
export function isF22RamMaterial(mat) {
  return !!(mat && typeof mat.name === 'string' && F22_RAM_MAT_RE.test(mat.name));
}

/**
 * Idempotently calibrates an F-22A exterior RAM material for dark charcoal
 * gunmetal albedo and crisp directional sun/sky specular response.
 * @param {any} mat
 * @param {Partial<typeof F22_RAM_DEFAULTS>} [opts]
 * @returns {boolean}
 */
export function applyF22RamFinish(mat, opts) {
  if (!isF22RamMaterial(mat)) return false;
  if (!mat.userData) mat.userData = {};
  if (mat.userData.f22RamApplied) return false;
  const cfg = opts ? { ...F22_RAM_DEFAULTS, ...opts } : F22_RAM_DEFAULTS;
  if (mat.color && typeof mat.color.multiplyScalar === 'function') {
    mat.color.multiplyScalar(cfg.albedoScale);
  }
  const baseM = Number.isFinite(mat.metalness) ? mat.metalness : 0;
  const baseR = Number.isFinite(mat.roughness) ? mat.roughness : 0.7;
  if (baseM < 0.05 && mat.metalnessMap) mat.metalnessMap = null;
  mat.metalness = Math.max(cfg.minMetalness, baseM);
  mat.roughness = Math.min(cfg.maxRoughness, baseR * cfg.roughnessScale);
  mat.userData.envMul = cfg.envMul;
  mat.userData.f22RamApplied = true;
  mat.needsUpdate = true;
  return true;
}

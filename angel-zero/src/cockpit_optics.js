// @ts-check
// ANGELS ZERO — Smooth F-22A cockpit HUD optics zoom & adaptive combiner glass.
// Zero per-frame heap allocations; mutates caller-provided output objects.

const D2R = Math.PI / 180;

export const OPTICS_DEFAULTS = Object.freeze({
  baseFov: 74,
  zoomFov: 50,
  speed: 10,
  pitchBiasRad: 4 * D2R,
  dayOpacity: 0.34,
  nightOpacity: 0.15,
  dayEmissive: 0.08,
  nightEmissive: 0.05,
  dayEnv: 0.65,
  nightEnv: 1.05
});

function smooth01(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Creates a smooth cockpit optics zoom + day/night HUD combiner controller.
 * @param {Partial<typeof OPTICS_DEFAULTS>} [opts]
 */
export function createCockpitOptics(opts) {
  const cfg = opts ? { ...OPTICS_DEFAULTS, ...opts } : OPTICS_DEFAULTS;
  let target = 0;
  let k = 0;

  function setZoom(on) { target = on ? 1 : 0; }
  function toggle() { target = target > 0.5 ? 0 : 1; return target > 0.5; }
  function reset() { target = 0; k = 0; }

  /**
   * Advances the zoom spring; resets immediately when cockpit is inactive.
   * @param {number} dt
   * @param {boolean} active
   */
  function step(dt, active) {
    if (!active) { reset(); return k; }
    if (Number.isFinite(dt) && dt > 0) {
      k += (target - k) * (1 - Math.exp(-cfg.speed * Math.min(0.25, dt)));
      if (Math.abs(target - k) < 1e-4) k = target;
    }
    k = Math.max(0, Math.min(1, k));
    return k;
  }

  /**
   * Computes adaptive HUD combiner glass parameters into `out` (zero allocs).
   * @param {number} sunIntensity
   * @param {boolean} nvgMode
   * @param {{ opacity: number, emissiveIntensity: number, envMapIntensity: number, dayK: number }} out
   */
  function computeGlass(sunIntensity, nvgMode, out) {
    const s = Number.isFinite(sunIntensity) ? sunIntensity : 1;
    const dayK = nvgMode ? 0 : smooth01(0.15, 0.45, s);
    out.dayK = dayK;
    out.opacity = cfg.nightOpacity + (cfg.dayOpacity - cfg.nightOpacity) * dayK;
    out.emissiveIntensity = cfg.nightEmissive + (cfg.dayEmissive - cfg.nightEmissive) * dayK;
    out.envMapIntensity = cfg.nightEnv + (cfg.dayEnv - cfg.nightEnv) * dayK;
    return out;
  }

  return {
    setZoom,
    toggle,
    reset,
    step,
    computeGlass,
    get target() { return target; },
    get k() { return k; },
    get fov() { return cfg.baseFov + (cfg.zoomFov - cfg.baseFov) * k; },
    get pitchBias() { return cfg.pitchBiasRad * k; }
  };
}

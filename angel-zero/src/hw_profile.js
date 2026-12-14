// @ts-check
// ANGELS ZERO — hardware capability tiers (v1.2.66 Frame-1 auto-tuning).
//
// detectHardwareTier(renderer, opts) classifies the actual GPU/CPU class once,
// before the first frame, from WEBGL_debug_renderer_info + navigator hints
// (deviceMemory / hardwareConcurrency / coarse pointer). The returned profile
// drives the initial DPR cap, cloud raymarch steps, post-chain enable,
// planar-reflection scale, sky-ray samples, texture anisotropy ceiling and
// the gfx auto-level start point. Pure heuristics: a saved GRAPHICS preference
// always wins (index.html only consumes startLevel for fresh AUTO profiles).

export const HW_PROFILES = {
  TIER_0: { tier: 'TIER_0', dprCap: 1, cloudSteps: 12, postEnabled: false, reflectScale: 0, skyRays: 0, maxAniso: 1, startLevel: 2 },
  TIER_1: { tier: 'TIER_1', dprCap: 1.25, cloudSteps: 20, postEnabled: true, reflectScale: 0.35, skyRays: 18, maxAniso: 4, startLevel: 1 },
  TIER_2: { tier: 'TIER_2', dprCap: 1.5, cloudSteps: 32, postEnabled: true, reflectScale: 0.5, skyRays: 32, maxAniso: 8, startLevel: 0 }
};

const SOFTWARE_RE = /swiftshader|llvmpipe|software|basic render driver|mesa offscreen/i;
const WEAK_MOBILE_RE = /mali-[gmt]\d{2,3}|adreno [3-5]\d{2}|powervr|tegra/i;

/**
 * @param {any} renderer WebGLRenderer-like (may be null before GL exists)
 * @param {{ gpuName?: string }} [opts]
 * @returns {{ tier: string, dprCap: number, cloudSteps: number, postEnabled: boolean, reflectScale: number, skyRays: number, maxAniso: number, startLevel: number, gpuName: string, software: boolean, deviceMemory: number | null, cores: number | null }}
 */
export function detectHardwareTier(renderer, opts = {}) {
  let gpuName = opts.gpuName || '';
  try {
    const gl = renderer && renderer.getContext && renderer.getContext();
    if (gl) {
      const ext = gl.getExtension && gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) gpuName = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || gpuName);
      else gpuName = String(gl.getParameter(gl.RENDERER) || gpuName);
    }
  } catch (_e) { /* no GL yet / extension blocked: heuristics below still classify */ }
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const mem = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  const cores = typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null;
  const coarse = !!(typeof window !== 'undefined' && window.matchMedia && matchMedia('(pointer: coarse)').matches);
  const software = SOFTWARE_RE.test(gpuName);
  let tier;
  if (software || (mem !== null && mem <= 2) || (cores !== null && cores <= 2)) tier = 'TIER_0';
  else if ((mem !== null && mem <= 4) || (cores !== null && cores <= 4) || WEAK_MOBILE_RE.test(gpuName) || coarse) tier = 'TIER_1';
  else tier = 'TIER_2';
  return { ...HW_PROFILES[tier], gpuName, software, deviceMemory: mem, cores };
}

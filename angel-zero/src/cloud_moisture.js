// @ts-check
// ANGELS ZERO — cloud-exit canopy moisture & rainbow coupling (v1.3.1).
//
// Pure scalar state machine (zero allocations): tracks how deep the jet has
// burrowed into a cloud, and on emergence fires a canopy raindrop impulse
// (beads that whip back over ~7 s) plus a sunlit rainbow arc that fades in
// over ~1.2 s and holds/decays over ~12 s. No night rainbow: sunVisible
// gates the arc entirely, while the wet impulse still fires.

/**
 * @typedef {Object} CloudMoisture
 * @property {(dt: number, inCloud: number, rainHere: number, sunVisible: number) => void} update
 * @property {number} canopyWet 0..1 canopy droplet coverage
 * @property {number} rainbow 0..1 rainbow arc intensity
 */

/**
 * @returns {CloudMoisture}
 */
export function createCloudMoisture() {
  let peakCloud = 0;   // deepest inCloud seen this burrow (0..1)
  let prevIn = 0;      // last frame's inCloud (emergence edge detect)
  let wet = 0;         // canopyWet state
  let rb = 0;          // rainbow state
  let rbHold = 0;      // seconds of post-exit rainbow hold remaining
  let rbPeak = 0;      // peakCloud captured at the exit trigger

  /** @param {unknown} v @returns {number} finite clamp to 0..1 */
  const c01 = (v) => (typeof v === 'number' && Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0);

  return {
    /**
     * @param {number} dt frame delta (s)
     * @param {number} inCloud 0..1 cloud immersion at the jet
     * @param {number} rainHere 0..1 ambient rain intensity
     * @param {number} sunVisible 0..1 direct-sun visibility
     */
    update(dt, inCloud, rainHere, sunVisible) {
      const d = typeof dt === 'number' && Number.isFinite(dt) && dt > 0 ? dt : 0;
      const ic = c01(inCloud), rain = c01(rainHere), sun = c01(sunVisible);

      // Peak tracking + emergence trigger (hysteresis 0.25 in / 0.18 out).
      if (ic > 0.25) peakCloud = Math.max(peakCloud, ic);
      else peakCloud = Math.max(ic, peakCloud - d * 0.05);
      if (prevIn >= 0.18 && ic < 0.18 && peakCloud > 0.30) {
        wet = Math.max(wet, Math.min(0.85, 0.15 + 0.7 * peakCloud));
        rbPeak = peakCloud;
        rbHold = 12;
        peakCloud = 0;
      }
      prevIn = ic;

      // Canopy wetness: ~7 s exponential decay, sustained by rain / mist film.
      wet *= Math.exp(-d / 2.3);
      if (rain > wet) wet = rain;
      if (ic > 0.25 && ic * 0.45 > wet) wet = ic * 0.45;
      if (wet < 0.001) wet = 0;

      // Rainbow: gated by sun; fades in fast (~1.2 s), decays over ~12 s.
      let target = 0;
      if (sun > 0.35) {
        if (rbHold > 0) target = Math.min(1, sun) * (0.35 + 0.65 * rbPeak);
        else if (rain > 0.05) target = Math.min(1, sun);
      }
      rbHold = Math.max(0, rbHold - d);
      const tau = target > rb ? 0.45 : 4.0;
      rb += (target - rb) * (1 - Math.exp(-d / tau));
      if (rb < 0.001) rb = 0;
      if (rb > 1) rb = 1;
    },
    get canopyWet() { return wet; },
    get rainbow() { return rb; }
  };
}

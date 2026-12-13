// @ts-check
// ANGELS ZERO — Harbor Bay theatre lifecycle (SKYLINE_DUEL map theatre).
// Same mount/unmount contract as src/theatres/archipelago.js, backed by the
// merged city renderer: mount builds/reuses the skyline group in-scene,
// unmount detaches it and frees every GPU buffer (deterministic dispose),
// so leaving SKYLINE_DUEL returns VRAM to baseline for the [memguard].

import { createCityRenderer } from '../city_renderer.js';

/**
 * @typedef {Object} ManhattanTheatreEnv
 * @property {any} scene
 * @property {any} pack decoded AZC1 pack
 * @property {(geometries: any[]) => any} mergeGeometries
 * @property {(size: number, draw: (ctx: any) => void) => any} [makeCanvasTexture]
 */

/**
 * @param {any} THREE
 * @param {ManhattanTheatreEnv} env
 */
export function createManhattanTheatre(THREE, env) {
  let renderer = null;
  let mounted = false;
  return {
    id: 'manhattan',
    mount() {
      if (mounted) return;
      mounted = true;
      if (!renderer) renderer = createCityRenderer(THREE, env.pack, env);
      renderer.mount();
    },
    unmount() {
      if (!mounted) return;
      mounted = false;
      if (renderer) {
        renderer.dispose();
        renderer = null;
      }
    },
    updateLighting(sunY, duskK, simTime) {
      if (renderer) renderer.updateLighting(sunY, duskK, simTime);
    },
    stats() {
      return renderer ? renderer.stats() : { drawCalls: 0, chunkCount: 0, beaconCount: 0, tris: 0, mounted: false };
    },
    get mounted() { return mounted; }
  };
}

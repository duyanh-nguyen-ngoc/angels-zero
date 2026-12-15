// @ts-check
// ANGELS ZERO — CombatDirector hostile-missile budget (extracted from combat.js).
// One shared budget for every hostile missile aimed at the player (bandit full /
// soft shots, land SAM sites, shipborne SAMs, debug banditShot):
//   max      concurrent hostile missiles still tracking the player
//            (decoyed / lost ones free their slot)
//   stagger  minimum seconds between any two hostile launches
// Pure counters over the live missile pool — zero allocations per call.

/**
 * @typedef {Object} CombatDirector
 * @property {number} max
 * @property {number} stagger
 * @property {number} cooldown
 * @property {number} inFlight
 * @property {number} peak
 * @property {number} launches
 * @property {number} denied
 * @property {() => boolean} canLaunch
 * @property {() => void} noteLaunch
 * @property {(dt:number) => void} tick
 * @property {() => void} reset
 * @property {() => void} noteDenied
 * @property {() => number} _hostileTracking
 */

/**
 * @param {any[]} missiles live missile pool (host-owned records)
 * @returns {CombatDirector}
 */
export function createCombatDirector(missiles) {
  /** @type {CombatDirector} */
  const director = {
    max: 2, stagger: 3.5, cooldown: 0, inFlight: 0, peak: 0, launches: 0, denied: 0,
    canLaunch: () => false,
    noteLaunch: () => {},
    tick: () => {},
    reset: () => {},
    noteDenied: () => {},
    _hostileTracking: () => 0,
  };
  function hostileTracking() {
    let n = 0;
    for (const m of missiles) if (m.active && m.enemy && m.target && m.target.isPlayer && !m.lostTrack) n++;
    return n;
  }
  // Hostile tracking-predicate export for tests/tools (single source of truth).
  director._hostileTracking = hostileTracking;
  director.canLaunch = () => director.cooldown <= 0 && hostileTracking() < director.max;
  director.noteLaunch = () => {
    director.launches++; director.cooldown = director.stagger;
    director.inFlight = hostileTracking(); director.peak = Math.max(director.peak, director.inFlight);
  };
  director.tick = dt => {
    director.cooldown = Math.max(0, director.cooldown - dt);
    director.inFlight = hostileTracking();
    director.peak = Math.max(director.peak, director.inFlight);
  };
  director.reset = () => { director.cooldown = 0; director.inFlight = 0; director.peak = 0; director.launches = 0; director.denied = 0; };
  director.noteDenied = () => { director.denied++; };
  return director;
}

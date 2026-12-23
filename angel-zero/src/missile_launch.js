// @ts-check
// ANGELS ZERO: staged missile store separation and solid-rocket ignition profiles.
// Pure zero-allocation kinematics shared by combat.js and Node unit tests.

export const LAUNCH_GRAVITY = 9.81;

/**
 * F-22A internal bay spawn offsets (model space: x right, y up, z aft), aligned with
 * Bay_Main_L/R and Bay_Side_L/R pivots in assets/f22_prep_report.json.
 * @type {Readonly<{ main: ReadonlyArray<ReadonlyArray<number>>, side: ReadonlyArray<ReadonlyArray<number>> }>}
 */
export const F22_BAY_OFFSETS = Object.freeze({
  main: Object.freeze([Object.freeze([-0.42, -1.85, -1.95]), Object.freeze([0.42, -1.85, -1.95])]),
  side: Object.freeze([Object.freeze([-1.55, -1.58, -2.10]), Object.freeze([1.55, -1.58, -2.10])]),
});

/**
 * Write the aircraft-local missile spawn offset into outVec (zero allocations).
 * @param {{ set: (x: number, y: number, z: number) => any, copy: (v: any) => any }} outVec
 * @param {boolean} isF22
 * @param {'main' | 'side'} bayKind
 * @param {number} slotIdx
 * @param {any[]} fallbackRails
 */
export function baySpawnOffset(outVec, isF22, bayKind, slotIdx, fallbackRails) {
  if (isF22) {
    const arr = bayKind === 'main' ? F22_BAY_OFFSETS.main : F22_BAY_OFFSETS.side;
    const p = arr[slotIdx & 1];
    return outVec.set(p[0], p[1], p[2]);
  }
  return outVec.copy(fallbackRails[slotIdx & 1]);
}

/**
 * @typedef {Object} LaunchProfile
 * @property {'eject' | 'rail' | 'sam'} kind
 * @property {number} motorDelay
 * @property {number} ejectDown
 * @property {number} ejectFwd
 * @property {number} homingDelay
 * @property {number} flashS
 * @property {number} flashPeak
 */

/** @type {Readonly<Record<'eject' | 'rail' | 'sam', Readonly<LaunchProfile>>>} */
export const LAUNCH_PROFILES = Object.freeze({
  // Option A (default): brisk pneumatic ventral ejection (~3.6 m level drop before light-off).
  eject: Object.freeze({
    kind: 'eject',
    motorDelay: 0.30,
    ejectDown: 10.5,
    ejectFwd: 0.0,
    homingDelay: 0.14,
    flashS: 0.18,
    flashPeak: 2.35,
  }),
  // Side-bay / wingtip AIM-9 launch: full 0.30 s drop-eject separation before light-off.
  rail: Object.freeze({
    kind: 'rail',
    motorDelay: 0.30,
    ejectDown: 9.5,
    ejectFwd: 3.0,
    homingDelay: 0.14,
    flashS: 0.18,
    flashPeak: 2.30,
  }),
  // Vertical/turret SAM boost: minimal delay, zero downward ejection kick.
  sam: Object.freeze({
    kind: 'sam',
    motorDelay: 0.04,
    ejectDown: 0.0,
    ejectFwd: 0.0,
    homingDelay: 0.0,
    flashS: 0.12,
    flashPeak: 1.60,
  }),
});

/**
 * Select the physical launch profile for a missile shot.
 * @param {{ isSam?: boolean, isAam?: boolean, hasVisualStore?: boolean, isF22?: boolean }} opts
 * @returns {Readonly<LaunchProfile>}
 */
export function resolveLaunchProfile(opts) {
  if (opts.isSam) return LAUNCH_PROFILES.sam;
  if (opts.isAam) return LAUNCH_PROFILES.eject;
  if (!opts.hasVisualStore) return LAUNCH_PROFILES.eject;
  return LAUNCH_PROFILES.rail;
}

/**
 * Apply aircraft-frame separation impulse (local body-down and forward) in place.
 * Safe for upright, banked, inverted (180 deg roll), and high-G pulls.
 * @param {{ copy: (v: any) => any, addScaledVector: (v: any, s: number) => any }} velOut
 * @param {any} fromVel
 * @param {any} fromQuat
 * @param {Readonly<LaunchProfile>} profile
 * @param {{ set: (x: number, y: number, z: number) => any, applyQuaternion: (q: any) => any }} scratchDown
 * @param {{ set: (x: number, y: number, z: number) => any, applyQuaternion: (q: any) => any }} scratchFwd
 */
export function applySeparationKick(velOut, fromVel, fromQuat, profile, scratchDown, scratchFwd) {
  velOut.copy(fromVel);
  if (profile.ejectDown !== 0) {
    scratchDown.set(0, -1, 0).applyQuaternion(fromQuat);
    velOut.addScaledVector(scratchDown, profile.ejectDown);
  }
  if (profile.ejectFwd !== 0) {
    scratchFwd.set(0, 0, -1).applyQuaternion(fromQuat);
    velOut.addScaledVector(scratchFwd, profile.ejectFwd);
  }
  return velOut;
}

/**
 * Returns the plume scale multiplier for the solid-rocket ignition flash envelope.
 * 0 before motorDelay, decays smoothly from flashPeak to 1.0 over flashS, then 1.0.
 * @param {number} age
 * @param {number} motorDelay
 * @param {number} flashS
 * @param {number} flashPeak
 * @returns {number}
 */
export function ignitionPlumeScale(age, motorDelay, flashS, flashPeak) {
  if (age < motorDelay) return 0;
  if (flashS <= 0) return 1;
  const t = (age - motorDelay) / flashS;
  if (t >= 1) return 1;
  const rem = 1 - t;
  return 1 + (flashPeak - 1) * rem * rem;
}

/**
 * Analytical separation distance (m) below the carrier belly at t = profile.motorDelay.
 * carrierAccelUp is net world-downward-opposed acceleration relative to gravity (0 = level 1G).
 * @param {Readonly<LaunchProfile>} profile
 * @param {number} [carrierAccelUp=0]
 * @returns {number}
 */
export function measureDropClearance(profile, carrierAccelUp = 0) {
  const t = Math.max(0, profile.motorDelay);
  const relAccelDown = LAUNCH_GRAVITY + carrierAccelUp;
  return profile.ejectDown * t + 0.5 * relAccelDown * t * t;
}

// @ts-check
// ANGELS ZERO — central game-state factory (single source of truth).
// Builds the shared `state` (player rigid body / telemetry) and `combat`
// (player combat counters) objects that index.html and every subsystem
// module read/write. Extracted Wave 5: one factory, one instance per boot,
// so state identity shared across modules can never drift.

/**
 * @typedef {Object} FlightControls
 * @property {number} pitch
 * @property {number} roll
 * @property {number} yaw
 * @property {number} airbrake
 */

/**
 * @typedef {Object} PitState
 * @property {number} t
 * @property {boolean} done
 * @property {boolean} active
 */

/**
 * @typedef {Object} FlightState
 * @property {any} position
 * @property {any} velocity
 * @property {any} quaternion
 * @property {number} throttle
 * @property {number} afterburner
 * @property {number} pitchRate
 * @property {number} rollRate
 * @property {number} yawRate
 * @property {number} gLoad
 * @property {number} alpha
 * @property {number} speed
 * @property {number} mach
 * @property {number} heading
 * @property {number} pitch
 * @property {number} bank
 * @property {number} radalt
 * @property {number} gStrain
 * @property {number} negGStrain
 * @property {number} cloudIce
 * @property {number} gHoldT
 * @property {number} glocT
 * @property {number} glocWakeT
 * @property {number} gPeak
 * @property {number} gNeg
 * @property {number} gPushPull
 * @property {number} gSmooth
 * @property {number} pilotK
 * @property {number} beta
 * @property {number} mass
 * @property {number} cl
 * @property {number} cd
 * @property {boolean} stalled
 * @property {number} fuel
 * @property {number} fuelFlow
 * @property {FlightControls} ctl
 * @property {boolean} psm
 * @property {number} spin
 * @property {number} alphaPk
 * @property {number} assist
 * @property {boolean} gearDown
 * @property {number} gear
 * @property {boolean} brakeLatch
 * @property {boolean} brakeHeld
 * @property {boolean} onGround
 * @property {boolean} wheelBrake
 * @property {PitState} pit
 */

/**
 * @typedef {Object} CombatState
 * @property {number} ammo
 * @property {number} missiles
 * @property {number} reload
 * @property {number} missileReload
 * @property {any} lockTarget
 * @property {number} kills
 * @property {number} score
 * @property {number} deaths
 * @property {number} health
 * @property {boolean} dead
 * @property {number} hitFlash
 * @property {number} missileWarning
 * @property {Array<any>} comms
 * @property {number} wave
 */

/**
 * Create the canonical per-boot game state container.
 * @param {{ Vector3: new (x?: number, y?: number, z?: number) => any, Quaternion: new () => any }} THREE
 * @returns {{ state: FlightState, combat: CombatState, SPAWN: any }}
 */
export function createGameState(THREE) {
  const SPAWN = new THREE.Vector3(0, 4500 * 0.3048, 7600);     // fresh jets enter at 4,500 ft

  /** @type {CombatState} */
  const combat = {
    ammo: 940, missiles: 6, reload: 0, missileReload: 0, lockTarget: null, kills: 0, score: 0, deaths: 0,
    health: 100, dead: false, hitFlash: 0, missileWarning: 0, comms: [], wave: 0
  };

  /** @type {FlightState} */
  const state = {
    position: SPAWN.clone(), velocity: new THREE.Vector3(0, 0, -200), quaternion: new THREE.Quaternion(),
    throttle: 0.65, afterburner: 0, pitchRate: 0, rollRate: 0, yawRate: 0,
    gLoad: 1, alpha: 0, speed: 200, mach: 0.6, heading: 0, pitch: 0, bank: 0, radalt: 1500,
    gStrain: 0, negGStrain: 0, cloudIce: 0, gHoldT: 0, glocT: 0, glocWakeT: 0, gPeak: 0, gNeg: 0, gPushPull: 0,
    gSmooth: 1, pilotK: 1,                              // pilot G physiology + airframe ice accretion (0..1)
    beta: 0, mass: 20400, cl: 0, cd: 0, stalled: false, fuel: 13455, fuelFlow: 0,   // internal fuel (lb) / total burn (pph)
    ctl: { pitch: 0, roll: 0, yaw: 0, airbrake: 0 },
    psm: false, spin: 0, alphaPk: 0, assist: 0,          // post-stall / ILS-assist state for the HUD
    // Landing gear (G): commanded down + 0..1 progress (1.6 s travel); dorsal speedbrake latch (B);
    // ON_GROUND roll state + pit-stop timer (runway rearm / repair).
    gearDown: false, gear: 0, brakeLatch: false, brakeHeld: false, onGround: false, wheelBrake: false, pit: { t: 0, done: false, active: false }
  };

  return { state, combat, SPAWN };
}

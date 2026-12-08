// ANGELS ZERO — central game-state factory (single source of truth).
// Builds the shared `state` (player rigid body / telemetry) and `combat`
// (player combat counters) objects that index.html and every subsystem
// module read/write. Extracted Wave 5: one factory, one instance per boot,
// so state identity shared across modules can never drift.

export function createGameState(THREE) {
  const SPAWN = new THREE.Vector3(0, 4500 * 0.3048, 7600);     // fresh jets enter at 4,500 ft

  // Shared telemetry read by the HUD, cockpit screens and the combat module.
  const combat = {
    ammo: 940, missiles: 6, reload: 0, missileReload: 0, lockTarget: null, kills: 0, score: 0, deaths: 0,
    health: 100, dead: false, hitFlash: 0, missileWarning: 0, comms: [], wave: 0
  };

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

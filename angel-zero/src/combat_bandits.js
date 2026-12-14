// @ts-check
// ANGELS ZERO — enemy fleet records + orientation (extracted from combat.js).
// Owns the pooled bandit records (makeEnemy/resetAI), the damage-tell slot
// bookkeeping, and the quaternion orient() that maps bank-to-turn flight onto
// the airframe. The fleet AI/update loop stays host-side (it drives missiles,
// guns and BFM); this module is the pure record/orientation leaf.

/**
 * @typedef {Object} BanditsEnv
 * @property {any} THREE
 * @property {(fn?:any) => number} rand
 * @property {number} D2R
 * @property {number} KT
 * @property {number} WAVE_SIZE
 * @property {number} WING_HP
 * @property {{ release: (i:number) => void } | undefined} [dmgTrails]
 * @property {{ debug?: boolean }} [env]
 */

/**
 * @param {BanditsEnv} env
 * @returns {{ enemies: any[], makeEnemy: (i:number) => any, resetAI: (e:any) => void, orient: (e:any) => void, releaseDamageTell: (e:any) => void, resetDamageTell: (e:any) => void, TYPES: string[], ACE: any, BOMBER: any, ai: any, DMG_SMOKE_FRAC: number }}
 */
export function createBandits(env) {
  const { THREE, rand, D2R, KT, WAVE_SIZE, WING_HP } = env;
  const DMG_SMOKE_FRAC = 0.5;
  const TYPES = ['SU-30SM', 'MIG-29A', 'SU-35S', 'F-15J', 'SU-33', 'TYPHOON'];
  const ACE = { label: 'SOL-1', name: 'CRIMSON VULTURE', type: 'SU-35S', hp: 360, wing: 70, cruise: 470, ab: 760, flares: 6, msl: 150 };
  const BOMBER = { type: 'SU-34', hp: 260, msl: 130, cruise: 250, ab: 300, alt: 2100, scale: 1.35 };
  const ai = { minClear: Infinity, clamps: 0, avoid: 0, merges: 0, minSep: Infinity, minWing: Infinity, breaks: 0, rolls: 0, splitS: 0,
    extends: 0, flares: 0, spoofs: 0, rams: 0, impacts: 0, maxBank: 0, maxG: 0, abT: 0, trails: 0 };
  function releaseDamageTell(e) {
    if (e && e.dmgTrail >= 0) {
      if (env.dmgTrails) env.dmgTrails.release(e.dmgTrail);
      e.dmgTrail = -1;
    }
    if (e) { e.sparkT = 0; e.sparkAcc = 0; }
  }
  function resetDamageTell(e) { releaseDamageTell(e); e.sparkSeed = rand() * 6.283; }
  /** @param {number} i */
  function makeEnemy(i) {
    return {
      id: i, alive: false, mode: 'PATROL', tac: 'PATROL', tacT: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), fwd: new THREE.Vector3(0, 0, -1),
      quat: new THREE.Quaternion(), speed: 210, bank: 0, hp: 100, heading: 0, center: new THREE.Vector3(), radius: 2500, dir: 1, alt: 1000,
      burst: 0, burstCD: 2 + rand() * 2, tracerAcc: 0, bLock: 0, mslCD: 10 + rand() * 10, evadeDir: 1,
      wreck: null, label: 'BANDIT ' + String(i + 1).padStart(2, '0'),
      type: TYPES[i % 6], ace: false, hpMax: 100,
      acc: new THREE.Vector3(), prev: new THREE.Vector3(),
      cruise: 210, abSpeed: 300, ab: 0, gNow: 1, reactT: null, threatTm: null,
      rollPhase: 0, rollDir: 1, splitS: false, merge: 0, mergeDir: new THREE.Vector3(0, 1, 0), mergeRoll: 0,
      flaresLeft: 2, flareCD: 0, trailAcc: 0, avoiding: false, noBreak: false,
      rollRate: 125 * D2R, rollRateNow: 0, gMax: 6.4,
      wingL: 30, wingR: 30, wingOffL: false, wingOffR: false, engHits: 0, engineFire: false, speedCap: 1,
      crippled: null, crippleT: 0, crRoll: 0, sinkTarget: 25, rollVel: 0, dipV: 0,
      ambush: false, ambushT: 0, buzzCD: 0,
      dmgTrail: -1, sparkT: 0, sparkAcc: 0, sparkSeed: 0,
      aircraftId: 'F15C', _tPool: -1, _tSlot: -1
    };
  }
  const enemies = [];
  for (let i = 0; i < WAVE_SIZE; i++) enemies.push(makeEnemy(i));
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _psmQ = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0), Z_AXIS = new THREE.Vector3(0, 0, 1), X_AXIS = new THREE.Vector3(1, 0, 0), ORIGIN = new THREE.Vector3();
  /**
   * @param {any} e
   */
  function orient(e) {
    _m4.lookAt(ORIGIN, e.fwd, UP);
    e.quat.setFromRotationMatrix(_m4).multiply(_q.setFromAxisAngle(Z_AXIS, e.bank));
    // Ace PSM reversal is a *visual* pitch offset on top of the flight quaternion;
    // e.vel direction (and therefore the intercept) is deliberately unchanged.
    if (e.psmPitch) e.quat.multiply(_psmQ.setFromAxisAngle(X_AXIS, e.psmPitch));
    e.heading = (Math.atan2(e.fwd.x, -e.fwd.z) / D2R + 360) % 360;
  }
  /**
   * @param {any} e
   */
  function resetAI(e) {
    resetDamageTell(e);
    e.cruise = (360 + rand() * 80) * KT;                     // 360-440 kt cruise
    e.abSpeed = (520 + rand() * 120) * KT;                   // 520-640 kt in afterburner
    e.speed = e.cruise; e.ab = 0; e.gNow = 1; e.bank = 0; e.rollRateNow = 0;
    e.rollRate = (110 + rand() * 30) * D2R; e.gMax = 6.0 + rand() * 0.8;   // airframe limits (makeAce overrides)
    e.tac = e.mode = 'PATROL'; e.tacT = 0; e.reactT = null; e.threatTm = null; e.merge = 0; e.noBreak = false;
    e.flaresLeft = rand() < 0.5 ? 1 : 2; e.flareCD = 0; e.trailAcc = 0; e.rollPhase = 0; e.avoiding = false;
    Object.assign(e, { wingL: WING_HP, wingR: WING_HP, wingOffL: false, wingOffR: false, engHits: 0, engineFire: false, speedCap: 1,
      crippled: null, crippleT: 0, rollVel: 0, dipV: 0, zoneLog: null,
      aceFlight: false, duel: false, bfm: null, snapCD: 0, decoys: 0, chaffN: 0, decoyCD: 0, ambush: false, ambushT: 0 });
  }
  return { enemies, makeEnemy, resetAI, orient, releaseDamageTell, resetDamageTell, TYPES, ACE, BOMBER, ai, DMG_SMOKE_FRAC };
}

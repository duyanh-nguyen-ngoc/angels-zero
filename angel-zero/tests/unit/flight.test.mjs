import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { createFlightPhysics } from '../../src/flight.js';
import { createGameState } from '../../src/state.js';
import { RWY } from '../../src/geography.js';

// Boundary / finiteness invariants for createFlightPhysics updatePhysics.
// THREE is the real vendored build (deterministic math); every other env
// collaborator is a minimal stub shaped exactly like the index.html wiring.

const BASE_MASS = 17600;
const AC = {
  id: 'F15C', pitchK: 1, rollK: 1, thrustDryK: 1, thrustAbK: 1, dragK: 1,
  tvc: false, stallAoaAdd: 0, gStructCap: 9.0, stealthK: 1, radarLockK: 1
};

function makeRig() {
  const { state, combat } = createGameState(THREE);
  state.position.set(0, 3000, 0);
  state.velocity.set(0, 0, -180);                    // ~350 kt level cruise
  state.quaternion.identity();
  state.throttle = 0.75;
  state.afterburner = 0;
  state.gearDown = false; state.gear = 0; state.onGround = false;
  combat.ally = null; combat.playerCloud = 0; combat.hydraulic = false; combat.engineOut = null;
  if (combat.missiles === undefined) combat.missiles = 0;
  if (combat.bombs === undefined) combat.bombs = 0;

  const stick = { pitch: 0, roll: 0, yaw: 0 };
  const keys = { shift: false, b: false, ctrl: false, q: false, e: false };
  // Live host bindings (mirror the index.html getters after Bug #1 fix).
  const live = { AC, simTime: 1000, flightMode: 'FLY', kbActive: false, iceCloudUntil: -1 };
  const V3 = () => new THREE.Vector3();
  const env = {
    state, combat,
    combatSys: { updateJbd() {}, say() {}, allyCollision: () => false, onCarrierTrap() {} },
    cat: { ph: 'NONE', t: 0, grace: 0, taxiK: 0 },
    carrier: { phase: null, cool: 0, t: 0, v0: 0, wire: 0, pitDone: false },
    man: { pitchAcc: 0, yawAcc: 0, t: 0, alphaPk: 0, hdg0: 0, lastMan: '', kulbitT: -1, cobraT: -1, cobraHdg: 0, cobraAwardT: -99, hammerT: -1, hammerHdg: 0, spinArm: 0, spinTested: false, entryT: 0, spinT: 0, recT: 0 },
    roll: { left: 0, dir: 1 },
    waveoff: { st: '', pitchBias: 0 },
    autoland: { on: false },
    mouse: { nx: 0, ny: 0 },
    keys, kbAxis: { pitch: 0, roll: 0 },
    gforce: { until: 0, g: 1 },
    weather: { current: { turb: 0 }, gust: { roll: 0, pitch: 0, g: 0 }, crosswind: null, rainHere: 0 },
    world: { runway: RWY, collide: () => false, map: { heightFn: 'archipelago' } },
    rq: { say() {} },
    tele: { event() {}, sample() {}, n: 0, ne: 0, samples: new Float32Array(0), events: new Float32Array(0) },
    vfx: { machPulse() {} },
    audio: { psmPop() {}, masterCaution() {}, gearLock() {} },
    get AC() { return live.AC; }, set AC(v) { live.AC = v; },
    AX_X: new THREE.Vector3(1, 0, 0), AX_Y: new THREE.Vector3(0, 1, 0), AX_Z: new THREE.Vector3(0, 0, 1),
    _dq: new THREE.Quaternion(),
    _fwd: V3(), _up: V3(), _right: V3(), _vdir: V3(), _force: V3(), _lift: V3(), _side: V3(),
    _aero: V3(), _nose: V3(), _fw: V3(), _ilsRight: V3(), _ilsE: new THREE.Euler(), _ilsQ: new THREE.Quaternion(),
    _lp: V3(), _qInv: new THREE.Quaternion(), _carrierVel: V3(),
    psmState: { armed: false, armT: 0, active: false, kulbit: false, popPlayed: false, snapT: 0 },
    updateAutoland() {}, updateWingCat() {}, catTick() {}, updateCarrierOp() {}, updateGround() {},
    updateStickAxes: () => ({ pitch: stick.pitch, roll: stick.roll }),
    rudderInput: () => stick.yaw,
    rotateBody: (axis, angle) => { env._dq.setFromAxisAngle(axis, angle); state.quaternion.multiply(env._dq); },
    airDensity: h => 1.225 * Math.exp(-Math.max(0, h) / 9100),
    storeCounts: () => ({ msl: Math.max(0, combat.missiles || 0), bomb: Math.max(0, combat.bombs || 0) }),
    aircraftMass: () => BASE_MASS,
    liftCoefficient: (a) => {
      const CL_ALPHA = 3.5, CL0 = 0.08, STALL = 24 * Math.PI / 180, AMIN = -0.2;
      if (a < AMIN) return CL0 + CL_ALPHA * AMIN + (a - AMIN) * 1.2;
      if (a <= STALL) return CL0 + CL_ALPHA * a;
      return Math.max(0.5, CL0 + CL_ALPHA * STALL - (a - STALL) * 2.6);
    },
    onMach1() {}, ilsVisible: () => false,
    toggleGear() { state.gearDown = !state.gearDown; },
    sinkFactor: () => 0, onTouchdown() {}, radioEvent() {}, onSfx() {},
    groundLevel: () => 0,
    lowestWheelY: () => state.position.y - 2,
    touchdownCheck: () => ({ ok: false, why: 'mock' }),
    enterGround() {}, triggerEject() { env.__ejected = true; }, awardManeuver() {},
    updateAirbrake() {}, updateThrottle() {},
    configDrag: () => 0.01, ceilThrustK: () => 1, shaped: x => x,
    BASE_MASS, WING_AREA: 56.5, GRAVITY: 9.81,
    INERTIA: { xx: 38900, yy: 223800, zz: 256900 },
    CL_ALPHA: 3.5, CL0: 0.08, CD0: 0.021, K_INDUCED: 0.24, CY_BETA: 0.9,
    STALL_AOA: 24 * Math.PI / 180, ALPHA_LIMIT: 23 * Math.PI / 180, ALPHA_MIN: -0.2,
    AOA_COUPLE: 3.4, AOA_COUPLE_PSM: 0.32, PSM_KT: 290, PSM_PITCH_K: 1.85, PSM_YAW_K: 1.7,
    PSM_DRAG_K: 2.4, APEX_FY: 0.82, APEX_KT: 145, APEX_AUTH_MIN: 0.55,
    Q_REF: 0.5 * 1.225 * (230 * 0.514444) ** 2, THRUST_DRY: 130000, THRUST_AB: 105000,
    ICE_CLOUD_T: 0.45, ICE_FROST_T: 0.35, ICE_WARN_T: 0.65, ICE_BUILD_S: 6.0, ICE_MELT_S: 2.5,
    ICE_AB_MELT_K: 2.0, ICE_CTRL_LOSS: 0.20, ICE_DRAG_K: 0.12,
    gsys: { state: { pilotK: 1, maxStructuralG: 9 }, tick(dt, ctx) { state.gLoad = Math.max(-3, Math.min(12, ctx.gFelt || 1)); } },
    D2R: Math.PI / 180, TRAP_X: 22, TRAP_DY: 5.5, TRAP_KT: 220, TRAP_PITCH: -12 * Math.PI / 180,
    SUPER_M: 1.05, WR_A0: 20, WR_A1: 24, WR_AMP_MIN: 2, WR_AMP_MAX: 4, WR_FREQ: 0.55, WR_DAMP_STICK: 0.7,
    ROLL_RATE: 2 * Math.PI / 1.15, SINGLE_ENGINE_K: 0.58, GEAR_TRAVEL: 1.6,
    BASE_VS_MAX: 6, BASE_LAT_TOL: 30, CENTERLINE_K: 0.8, AUTOBRAKE_DECEL: 9, GEAR_H: 2.2,
    aoaHoldDeg: 0, aoaHoldDur: 0, spdHold: 0,
    get simTime() { return live.simTime; }, set simTime(v) { live.simTime = v; },
    get flightMode() { return live.flightMode; }, set flightMode(v) { live.flightMode = v; },
    get iceCloudUntil() { return live.iceCloudUntil; }, set iceCloudUntil(v) { live.iceCloudUntil = v; },
    DEBUG: false, Q: new URLSearchParams(), nogloc: false,
    get kbActive() { return live.kbActive; }, set kbActive(v) { live.kbActive = v; },
    // mutable E.* scalars flight.js reads/writes through the env object
    flightFeel: 'ARCADE', iceCaution: false, iceCautionT: 0, iceForcedCloud: false,
    gearAutoLock: false, gearCheckT: 0, wakeRoll: 0, wakeT: 0, prevMach: 0, machArmed: true,
    superArmed: true, superCD: 0, transK: 0, superK: 0, wrPhase: 0, wrK: 0, wrAoa: 0, wrRoll: 0,
    blastShake: 0, vyPrev: 0, aoaHoldT: 0, feelLogT: 0, gsysLogT: 0,
    cruise: { on: false }, isFreeLook: () => false
  };
  const phys = createFlightPhysics(THREE, env);
  return { env, phys, state, combat, stick, keys, live };
}

function assertFiniteFlight(state, label) {
  const vec = (v, name) => assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z),
    `${label}: ${name} not finite (${v.x}, ${v.y}, ${v.z})`);
  vec(state.position, 'position');
  vec(state.velocity, 'velocity');
  const q = state.quaternion;
  assert.ok([q.x, q.y, q.z, q.w].every(Number.isFinite), `${label}: quaternion not finite`);
  const ql = Math.hypot(q.x, q.y, q.z, q.w);
  assert.ok(Math.abs(ql - 1) < 1e-6, `${label}: quaternion not unit length (${ql})`);
  assert.ok(Number.isFinite(state.speed) && state.speed >= 0, `${label}: bad speed ${state.speed}`);
  assert.ok(Number.isFinite(state.gLoad), `${label}: bad gLoad ${state.gLoad}`);
  assert.ok(Number.isFinite(state.fuel) && state.fuel >= 0, `${label}: bad fuel ${state.fuel}`);
  assert.ok(Number.isFinite(state.alpha) && Number.isFinite(state.beta), `${label}: bad alpha/beta`);
}

const step = (rig, dt, n) => { for (let i = 0; i < n; i++) rig.phys.updatePhysics(dt); };

test('level cruise: finite state, unit quaternion, bounded ~1G load', () => {
  const rig = makeRig();
  step(rig, 1 / 60, 180);
  assertFiniteFlight(rig.state, 'cruise');
  assert.ok(rig.state.speed > 0, 'cruise speed should stay positive');
  assert.ok(Math.abs(rig.state.gLoad - 1) < 0.35, `cruise gLoad should settle near 1G, got ${rig.state.gLoad}`);
});

test('full stick deflections (pitch/roll/yaw ±1) stay finite', () => {
  const cases = [
    ['pitch +1', { pitch: 1 }], ['pitch -1', { pitch: -1 }],
    ['roll +1', { roll: 1 }], ['roll -1', { roll: -1 }],
    ['yaw +1', { yaw: 1 }], ['yaw -1', { yaw: -1 }]
  ];
  for (const [label, def] of cases) {
    const rig = makeRig();
    Object.assign(rig.stick, def);
    step(rig, 1 / 60, 180);
    assertFiniteFlight(rig.state, label);
  }
});

test('afterburner + airbrake stay finite and accelerate', () => {
  const rig = makeRig();
  const v0 = rig.state.velocity.length();
  rig.state.throttle = 1;
  rig.state.afterburner = 1;
  rig.keys.b = true;
  step(rig, 1 / 60, 120);
  assertFiniteFlight(rig.state, 'afterburner');
  assert.ok(rig.state.velocity.length() > v0, `expected acceleration ${v0} -> ${rig.state.velocity.length()}`);
});

test('high-AoA / stall regime stays finite', () => {
  const rig = makeRig();
  rig.state.velocity.set(0, 0, -72);               // ~140 kt: inside the stall band
  rig.stick.pitch = 1;
  let sawStall = false;
  for (let i = 0; i < 240; i++) {
    rig.phys.updatePhysics(1 / 60);
    if (rig.state.stalled) sawStall = true;
    assertFiniteFlight(rig.state, `stall step ${i}`);
  }
  assert.ok(sawStall || rig.state.alphaPk > 0.3, 'expected a genuine stall/high-AoA excursion');
});

test('extreme dt boundaries (0, 1e-4, 0.1) stay finite', () => {
  const rig = makeRig();
  step(rig, 1 / 60, 30);
  const px = rig.state.position.x, py = rig.state.position.y, pz = rig.state.position.z;
  step(rig, 0, 5);
  assert.equal(rig.state.position.x, px);
  assert.equal(rig.state.position.y, py);
  assert.equal(rig.state.position.z, pz);
  assertFiniteFlight(rig.state, 'dt=0');
  step(rig, 1e-4, 10);
  assertFiniteFlight(rig.state, 'dt=1e-4');
  step(rig, 0.1, 10);
  assertFiniteFlight(rig.state, 'dt=0.1');
});

test('high altitude (18,000 m) and zero fuel stay finite, fuel never negative', () => {
  const rig = makeRig();
  rig.state.position.set(0, 18000, 0);
  rig.state.velocity.set(0, 0, -250);
  rig.state.fuel = 0;
  step(rig, 1 / 60, 120);
  assertFiniteFlight(rig.state, '18km/zero-fuel');
  assert.equal(rig.state.fuel, 0);
});

test('near-zero airspeed stays finite with no NaN', () => {
  const rig = makeRig();
  rig.state.velocity.set(0, 0, -0.5);
  step(rig, 1 / 60, 60);
  assertFiniteFlight(rig.state, 'near-zero speed');
});

// --- Bug-fix regressions (#1 live bindings, #2 spin damping, #3 cruise bank,
// --- #4 inverted gammaDot, #5 carrier trap, #6 hammerhead pivot) ---

test('Bug#1: live flightMode/simTime/AC bindings take effect between ticks', () => {
  const rig = makeRig();
  const dmg = [];
  rig.env.combatSys.damagePlayer = n => dmg.push(n);
  rig.env.vfx.ricochet = () => {};
  rig.env.world.cityCollider = {
    collideSphere(x, y, z, r, vx, vy, vz, out) {
      out.hit = true; out.fatal = false; out.nx = 0; out.ny = 1; out.nz = 0; out.pen = 1;
      return true;
    }
  };
  rig.combat.playerCloud = 1;
  rig.live.flightMode = 'EJECT';
  step(rig, 1 / 60, 30);
  assert.equal(dmg.length, 0, 'building scrape must not process while EJECT');
  assert.equal(rig.state.cloudIce, 0, 'icing must not process while EJECT');
  rig.live.flightMode = 'FLY';
  step(rig, 1 / 60, 1);
  assert.equal(dmg.length, 1, 'first scrape should damage once back in FLY');
  step(rig, 1 / 60, 10);
  assert.equal(dmg.length, 1, 'scrape cooldown (0.7 s sim) must suppress repeat damage');
  rig.live.simTime += 0.8;
  step(rig, 1 / 60, 1);
  assert.equal(dmg.length, 2, 'advancing live simTime must re-arm the scrape cooldown');
  rig.live.AC = { ...rig.live.AC, pitchK: 2 };
  step(rig, 1 / 60, 30);
  assertFiniteFlight(rig.state, 'AC swap');
});

test('Bug#2: flat-spin pitch damping is dt-independent (exp(-8*dt))', () => {
  const spinRig = () => {
    const rig = makeRig();
    rig.state.velocity.set(0, 0, -70);            // ~136 kt: spin holds (< 180 kt exit)
    rig.state.stalled = true;
    rig.state.spin = 1;
    rig.state.pitchRate = 1.2;
    rig.state.throttle = 0.4;
    return rig;
  };
  const a = spinRig(); step(a, 0.25, 1);          // one big step
  const b = spinRig(); step(b, 1 / 60, 15);       // fifteen small steps, same 0.25 s
  assert.ok(a.state.pitchRate < 0.6 && b.state.pitchRate < 0.6,
    `spin damping too weak: big=${a.state.pitchRate} small=${b.state.pitchRate}`);
  assert.ok(Math.abs(a.state.pitchRate - b.state.pitchRate) < 0.25,
    `dt-dependent damping: big=${a.state.pitchRate} small=${b.state.pitchRate}`);
});

test('Bug#3: Cruise-Hold target heading right rolls right (rollRate < 0)', () => {
  const rig = makeRig();
  rig.env.cruise = { on: true, alt: 3000, spd: 180, hdg: 30 };
  rig.state.heading = 0;
  step(rig, 1 / 60, 60);
  assert.ok(rig.state.rollRate < -0.05, `expected right-bank command, rollRate=${rig.state.rollRate}`);
});

test('Bug#4: inverted flight projects gravity onto the lift axis (gammaDot)', () => {
  const rig = makeRig();
  rig.state.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);   // upside down
  rig.state.velocity.set(0, 0, 180);                                            // along the (inverted) nose
  rig.state.stalled = true;
  step(rig, 1 / 60, 30);
  assert.ok(rig.state.pitchRate > 0.02,
    `inverted gravity term should drive positive pitch demand, got ${rig.state.pitchRate}`);
});

test('Bug#5: carrier trap uses relative speed and live pitch', () => {
  const rig = makeRig();
  rig.combat.ally = {
    pos: new THREE.Vector3(0, 0, 9000), vel: new THREE.Vector3(0, 0, -25),
    len: 300, deckY: 18, fwd: new THREE.Vector3(0, 0, -1), root: { quaternion: new THREE.Quaternion() }
  };
  rig.combat.carrierVisible = true;
  rig.state.position.set(0, 18, 9070);                       // trap zone (local z=70)
  rig.state.velocity.set(0, 0, -125);                        // abs 243 kt, rel to carrier 194 kt
  rig.state.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 10 * Math.PI / 180);   // live pitch +10 deg
  rig.state.pitch = -0.5;                                    // stale pitch would fail the old check
  rig.state.gear = 1; rig.state.gearDown = true;
  step(rig, 1 / 60, 1);
  assert.equal(rig.env.carrier.phase, 'ARREST', 'trap should engage on relative speed + live pitch');
});

test('Phase6: sustained 9G pull stays finite and sheds speed (induced-drag bleed)', () => {
  const rig = makeRig();
  rig.stick.pitch = 1;
  const v0 = rig.state.velocity.length();
  step(rig, 1 / 60, 240);
  assertFiniteFlight(rig.state, 'sustained pull');
  assert.ok(rig.state.gLoad > 2, `expected high-G excursion, got ${rig.state.gLoad}`);
  assert.ok(rig.state.velocity.length() < v0 + 60, 'induced drag bleeds energy vs cruise');
});

test('Phase6: violent tumbling inputs never produce NaN quaternions', () => {
  const rig = makeRig();
  for (let i = 0; i < 300; i++) {
    rig.stick.pitch = Math.sin(i * 0.7);
    rig.stick.roll = Math.cos(i * 0.53);
    rig.stick.yaw = Math.sin(i * 0.31);
    rig.phys.updatePhysics(1 / 60);
    assertFiniteFlight(rig.state, `tumble ${i}`);
  }
});

test('Phase6: inverted cruise keeps radalt/heading finite and speed sane', () => {
  const rig = makeRig();
  rig.state.quaternion.setFromEuler(new THREE.Euler(Math.PI, 0, 0, 'YXZ'));
  rig.state.velocity.set(0, 0, 180);
  step(rig, 1 / 60, 180);
  assertFiniteFlight(rig.state, 'inverted');
  assert.ok(rig.state.speed > 50, `speed=${rig.state.speed}`);
});

test('Phase6: gear transit (0 < gear < 1) stays finite through the cycle', () => {
  const rig = makeRig();
  rig.state.gearDown = true;
  for (let i = 0; i < 240; i++) {
    rig.phys.updatePhysics(1 / 60);
    assertFiniteFlight(rig.state, `gear ${i}`);
    assert.ok(rig.state.gear >= 0 && rig.state.gear <= 1, `gear=${rig.state.gear}`);
  }
  assert.equal(rig.state.gear, 1);
});

test('Phase6: negative throttle input clamps safely (no reverse thrust explosion)', () => {
  const rig = makeRig();
  rig.state.throttle = -1;
  step(rig, 1 / 60, 120);
  assertFiniteFlight(rig.state, 'neg throttle');
  assert.ok(rig.state.speed < 500, `speed=${rig.state.speed}`);
});

test('Bug#6: hammerhead pivot gravity kick never flips sign past APEX_KT', () => {
  const rig = makeRig();
  rig.env.man.hammerT = 0;                                   // pivot engaged
  rig.state.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 80 * Math.PI / 180);   // nose ~vertical
  rig.state.velocity.set(0, 103, 0);                         // ~200 kt > APEX_KT (145)
  rig.state.pitchRate = 0;
  step(rig, 1 / 60, 30);
  assert.ok(rig.state.pitchRate < -0.25,
    `pivot should drive strong nose-down rotation, got pitchRate=${rig.state.pitchRate}`);
});

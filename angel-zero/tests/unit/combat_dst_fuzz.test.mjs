import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { createFlightPhysics } from '../../src/flight.js';
import { createGameState } from '../../src/state.js';
import { RWY } from '../../src/geography.js';
import { createHullCollision, sweptSurfaceHit } from '../../src/collision.js';
import { createCombatDirector } from '../../src/combat_missiles.js';
import { createScoring } from '../../src/combat_scoring.js';
import { createCountermeasures } from '../../src/combat_countermeasures.js';
import { createTelemetry, TELE_MAX } from '../../src/telemetry.js';
import { dispersionOmega } from '../../src/ocean_spectrum.js';
import { shaped } from '../../src/input_math.js';

const BASE_MASS = 17600;
const AC = { id: 'F15C', pitchK: 1, rollK: 1, thrustDryK: 1, thrustAbK: 1, dragK: 1, tvc: false, stallAoaAdd: 0, gStructCap: 9.0, stealthK: 1, radarLockK: 1 };

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeRig() {
  const { state, combat } = createGameState(THREE);
  state.position.set(0, 3000, 0);
  state.velocity.set(0, 0, -180);
  state.quaternion.identity();
  state.throttle = 0.75;
  state.afterburner = 0;
  state.gearDown = false; state.gear = 0; state.onGround = false;
  combat.ally = null; combat.playerCloud = 0; combat.hydraulic = false; combat.engineOut = null;
  if (combat.missiles === undefined) combat.missiles = 0;
  if (combat.bombs === undefined) combat.bombs = 0;
  const stick = { pitch: 0, roll: 0, yaw: 0 };
  const keys = { shift: false, b: false, ctrl: false, q: false, e: false };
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
    flightFeel: 'ARCADE', iceCaution: false, iceCautionT: 0, iceForcedCloud: false,
    gearAutoLock: false, gearCheckT: 0, wakeRoll: 0, wakeT: 0, prevMach: 0, machArmed: true,
    superArmed: true, superCD: 0, transK: 0, superK: 0, wrPhase: 0, wrK: 0, wrAoa: 0, wrRoll: 0,
    blastShake: 0, vyPrev: 0, aoaHoldT: 0, feelLogT: 0, gsysLogT: 0,
    cruise: { on: false }, isFreeLook: () => false
  };
  const phys = createFlightPhysics(THREE, env);
  return { env, phys, state, combat, stick, keys, live };
}

function assertFiniteState(state, label) {
  for (const [name, v] of [['position', state.position], ['velocity', state.velocity]]) {
    assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z), `${label}: ${name} finite (${v.x},${v.y},${v.z})`);
  }
  const q = state.quaternion;
  assert.ok([q.x, q.y, q.z, q.w].every(Number.isFinite), `${label}: quaternion finite`);
  const ql = Math.hypot(q.x, q.y, q.z, q.w);
  assert.ok(Math.abs(ql - 1) < 1e-4, `${label}: |q|=${ql}`);
  assert.ok(Number.isFinite(state.speed) && state.speed >= 0, `${label}: speed=${state.speed}`);
  assert.ok(Number.isFinite(state.gLoad), `${label}: gLoad=${state.gLoad}`);
  assert.ok(Number.isFinite(state.fuel) && state.fuel >= 0, `${label}: fuel=${state.fuel}`);
}

test('DST: 10,000 seeded ticks of flight physics stay finite (seed 1337)', () => {
  const rng = mulberry(1337);
  const rig = makeRig();
  const { state, stick } = rig;
  let maxSpeed = 0, maxG = 0;
  for (let i = 0; i < 10000; i++) {
    stick.pitch = rng() * 2 - 1;
    stick.roll = rng() * 2 - 1;
    stick.yaw = rng() * 2 - 1;
    state.throttle = 0.3 + rng() * 0.7;
    state.afterburner = rng() < 0.2 ? 1 : 0;
    rig.phys.updatePhysics(1 / 60);
    if (i % 250 === 0) assertFiniteState(state, `tick ${i}`);
    maxSpeed = Math.max(maxSpeed, state.speed);
    maxG = Math.max(maxG, Math.abs(state.gLoad));
  }
  assertFiniteState(state, 'final');
  assert.ok(maxSpeed < 1500, `maxSpeed=${maxSpeed} (no runaway energy)`);
  assert.ok(maxG < 60, `maxG=${maxG}`);
});

test('DST: replay determinism — same seed reproduces identical trajectory', () => {
  const run = () => {
    const rng = mulberry(4242);
    const rig = makeRig();
    const { state, stick } = rig;
    const trace = [];
    for (let i = 0; i < 2000; i++) {
      stick.pitch = rng() * 2 - 1; stick.roll = rng() * 2 - 1; stick.yaw = rng() * 2 - 1;
      rig.phys.updatePhysics(1 / 60);
      if (i % 100 === 0) trace.push(state.position.x, state.position.y, state.position.z, state.speed);
    }
    return trace;
  };
  const a = run(), b = run();
  assert.deepEqual(a, b, 'seeded replay is bit-identical');
});

function makeCm(rand) {
  const S = { position: new THREE.Vector3(0, 3000, 0), velocity: new THREE.Vector3(0, 0, -180), quaternion: new THREE.Quaternion() };
  const C = { flares: 4, flareMax: 4, chaff: 8, chaffMax: 8, dead: false, mcfg: null, score: 0, decoyed: 0, samFlared: 0 };
  const _o = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, s0: 0, s1: 0, r: 0, g: 0, b: 0, a: undefined, drag: undefined, rise: undefined };
  const spo = (x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise) => { Object.assign(_o, { x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise }); return _o; };
  const cm = createCountermeasures({
    THREE, S, C, scene: new THREE.Scene(), isReady: () => true, getDrainingBuf: () => false,
    inputBuf: { flare: 0, chaff: 0 }, INPUT_BUFFER_S: 0.14,
    DIFF: { flareDecoyP: 0.85, chaffDecoyP: 0.8 },
    enemies: [], missiles: [],
    spo, fire: { spawn() {} }, smoke: { spawn() {} },
    groundLevel: () => 0, say() {}, onSfx() {}, pushEvent() {},
    FLR_MAX: 4, FLR_RECHARGE: 8, FLR_PER_SALVO: 6, FLR_DECOY_RANGE: 1.2 * 1852, NM: 1852, G0: 9.81, rand,
  });
  return { cm, C, S };
}

test('DST: countermeasures pools bounded over 10,000 randomized ticks (seed 99)', () => {
  const rng = mulberry(99);
  const { cm, C } = makeCm(rng);
  for (let i = 0; i < 10000; i++) {
    if (rng() < 0.05) cm.dispenseFlares();
    if (rng() < 0.03) cm.dispenseChaff();
    cm.updateFlares(1 / 60);
    cm.updateChaff(1 / 60);
    const liveF = cm.flarePool.filter(f => f.alive).length;
    const liveC = cm.chaffPool.filter(c => c.alive).length;
    assert.ok(liveF <= 96, `tick ${i}: flares ${liveF} <= 96`);
    assert.ok(liveC <= 32, `tick ${i}: chaff ${liveC} <= 32`);
    assert.ok(C.flares >= 0 && C.flares <= C.flareMax, `tick ${i}: flares store ${C.flares}`);
    assert.ok(C.chaff >= 0 && C.chaff <= C.chaffMax, `tick ${i}: chaff store ${C.chaff}`);
    for (const f of cm.flarePool) {
      assert.ok(Number.isFinite(f.pos.x) && Number.isFinite(f.vel.y), `tick ${i}: flare finite`);
    }
  }
});

test('DST: scoring chain invariants hold over 10,000 randomized awards (seed 7)', () => {
  const rng = mulberry(7);
  const S = { position: new THREE.Vector3(0, 1000, 0), speed: 200, velocity: new THREE.Vector3(0, 0, -200) };
  const C = { score: 0, flares: 2, flareMax: 4, gunHeat: 0.5, gunOverheat: false, dead: false };
  const sc = createScoring({
    S, C, terrainHeight: () => 0, env: { bridges: [] },
    onFlareRefillFull: () => {}, GUN_RESUME: 0.45, LIMP_SAVE_PTS: 1500, BW_PTS: 2000, INTR_BONUS: 1500,
  });
  const kinds = Object.keys(sc.STYLE);
  let lastScore = 0;
  for (let i = 0; i < 10000; i++) {
    sc.awardStyle(kinds[Math.floor(rng() * kinds.length)]);
    sc.updateStyle(rng() * 0.05, rng() < 0.5);
    assert.ok(C.comboMult >= 1 && C.comboMult <= 5, `tick ${i}: mult=${C.comboMult}`);
    assert.ok(C.score >= lastScore, `tick ${i}: score monotonic ${C.score} >= ${lastScore}`);
    assert.ok(C.styleFeed.length <= 6, `tick ${i}: feed cap`);
    assert.ok(Number.isFinite(C.score));
    lastScore = C.score;
  }
});

test('DST: director budget invariants over 10,000 randomized ticks (seed 2024)', () => {
  const rng = mulberry(2024);
  const pool = [];
  const d = createCombatDirector(pool);
  d.max = 3; d.stagger = 0.5;
  for (let i = 0; i < 12000; i++) {
    const r = rng();
    if (r < 0.02 && pool.length < 40) pool.push({ active: true, enemy: true, target: { isPlayer: true }, lostTrack: false });
    else if (r < 0.04 && pool.length) { const m = pool[Math.floor(rng() * pool.length)]; m.active = false; }
    else if (r < 0.06 && pool.length) pool[Math.floor(rng() * pool.length)].lostTrack = true;
    if (d.canLaunch() && rng() < 0.3) d.noteLaunch();
    else if (!d.canLaunch()) d.noteDenied();
    d.tick(1 / 60);
    assert.ok(d.inFlight <= pool.length + 1, `tick ${i}: inFlight bounded`);
    assert.ok(d.peak >= d.inFlight, `tick ${i}: peak monotone`);
    assert.ok(d.launches + d.denied >= 0);
    assert.ok(Number.isFinite(d.cooldown) && d.cooldown >= 0);
  }
});

test('DST: swept collision finite across 500 randomized extreme states', () => {
  const rng = mulberry(555);
  const hull = createHullCollision({
    terrainHeight: (x, z) => Math.sin(x * 0.001) * 100 + Math.cos(z * 0.0007) * 60,
    waterHeight: () => 0,
    isExempt: () => false,
  });
  const q = new THREE.Quaternion();
  for (let i = 0; i < 500; i++) {
    const px = (rng() - 0.5) * 2e6, py = rng() * 20000 - 5000, pz = (rng() - 0.5) * 2e6;
    const dx = (rng() - 0.5) * 20000, dy = (rng() - 0.5) * 20000, dz = (rng() - 0.5) * 20000;
    q.setFromEuler(new THREE.Euler(rng() * Math.PI * 2, rng() * Math.PI * 2, rng() * Math.PI * 2));
    const hit = hull.check(new THREE.Vector3(px, py, pz), new THREE.Vector3(px + dx, py + dy, pz + dz), q);
    assert.ok(Number.isFinite(hit.x) && Number.isFinite(hit.y) && Number.isFinite(hit.z), `case ${i} finite`);
    assert.ok(Number.isFinite(hit.t) && hit.t >= 0 && hit.t <= 1, `case ${i} t=${hit.t}`);
  }
});

test('property: shaped() is odd, bounded, deadzone-zero across random inputs', () => {
  const rng = mulberry(31);
  for (let i = 0; i < 500; i++) {
    const v = (rng() - 0.5) * 4;
    const s = shaped(v);
    assert.ok(Math.abs(s) <= 1, `|shaped(${v})|=${s}`);
    assert.ok(Object.is(shaped(-v), -s) || (s === 0 && shaped(-v) === 0), 'odd symmetry (signed zero tolerated)');
    if (Math.abs(v) <= 0.03) assert.equal(s, 0);
  }
});

test('property: dispersionOmega finite non-negative monotone in k', () => {
  const rng = mulberry(77);
  let prev = -1;
  for (let i = 0; i < 200; i++) {
    const k = rng() * 5;
    const w = dispersionOmega(k);
    assert.ok(Number.isFinite(w) && w >= 0);
    const w2 = dispersionOmega(k + 0.01);
    assert.ok(w2 >= w, 'monotone');
    void prev; prev = w;
  }
});

test('property: telemetry buffers never exceed caps under random load', () => {
  const rng = mulberry(1234);
  const tele = createTelemetry();
  const s = { position: { x: 0, y: 0, z: 0 } };
  for (let i = 0; i < 5000; i++) {
    tele.tick(rng() * 3, s, i);
    tele.event(1, rng() * 100, rng() * 100, i);
    assert.ok(tele.n <= TELE_MAX && tele.ne <= 64, `tick ${i}: caps`);
  }
});

test('property: sweptSurfaceHit probed hit is on the swept segment', () => {
  const rng = mulberry(888);
  const env = { terrainHeight: (x) => Math.sin(x * 0.002) * 50, waterHeight: () => -10, isExempt: () => false };
  const q = new THREE.Quaternion();
  let hits = 0;
  for (let i = 0; i < 300; i++) {
    const a = new THREE.Vector3((rng() - 0.5) * 4000, rng() * 200, (rng() - 0.5) * 4000);
    const b = new THREE.Vector3(a.x + (rng() - 0.5) * 800, a.y + (rng() - 0.5) * 400, a.z + (rng() - 0.5) * 800);
    q.setFromEuler(new THREE.Euler(rng() * 6.28, rng() * 6.28, rng() * 6.28));
    const hit = sweptSurfaceHit(a, b, q, env);
    if (hit.hit) {
      hits++;
      assert.ok(hit.t >= 0 && hit.t <= 1);
      assert.ok(Number.isFinite(hit.x) && Number.isFinite(hit.y));
    }
  }
  assert.ok(hits > 20, `expected meaningful hit count, got ${hits}`);
});

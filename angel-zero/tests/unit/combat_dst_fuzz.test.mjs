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
import { createBandits } from '../../src/combat_bandits.js';
import { performance } from 'node:perf_hooks';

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

test('DST: bandit records stay finite under 5,000 randomized resetAI/orient ticks', () => {
  const rng = mulberry(31337);
  const b = createBandits({ THREE, rand: rng, D2R: Math.PI / 180, KT: 0.514444, WAVE_SIZE: 6, WING_HP: 30 });
  const e = b.enemies[0];
  for (let i = 0; i < 5000; i++) {
    if (i % 250 === 0) b.resetAI(e);
    e.fwd.set(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
    e.bank = (rng() - 0.5) * 6.28;
    b.orient(e);
    const q = e.quat;
    assert.ok(Number.isFinite(q.x) && Number.isFinite(q.w), `tick ${i}: quat finite`);
    assert.ok(Math.abs(Math.hypot(q.x, q.y, q.z, q.w) - 1) < 1e-4, `tick ${i}: unit quat`);
    assert.ok(Number.isFinite(e.heading) && e.heading >= 0 && e.heading < 360, `tick ${i}: heading ${e.heading}`);
  }
});

test('DST: hitZone classification is total over 2,000 random local points', () => {
  const rng = mulberry(2718);
  const b = createBandits({ THREE, rand: mulberry(1), D2R: Math.PI / 180, KT: 0.514444, WAVE_SIZE: 6, WING_HP: 30 });
  const e = b.enemies[0];
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const l = { x: (rng() - 0.5) * 16, y: (rng() - 0.5) * 8, z: (rng() - 0.5) * 26 };
    const z = b.hitZone(e, l, 1);
    assert.ok(z === null || ['L', 'R', 'TAIL', 'ENG', 'CORE'].includes(z), `zone=${z}`);
    if (z) seen.add(z);
  }
  assert.ok(seen.size >= 4, `all zones exercised: ${[...seen].join(',')}`);
});

test('DST: RWR picture invariants over 3,000 randomized emitter scenes', async () => {
  const { createRWR } = await import('../../src/combat_rwr.js');
  const rng = mulberry(42424);
  const S = { position: new THREE.Vector3(0, 1000, 0), heading: 0 };
  const C = { mcfg: null, dead: false, jamming: 0 };
  const enemies = [], missiles = [], taskForce = [];
  const rwr = createRWR({
    S, C, enemies, missiles, taskForce,
    occluded: () => rng() < 0.3,
    say: () => {}, onSfx: () => {},
    isReady: () => true, getDrainingBuf: () => false,
    inputBuf: { ecm: 0 }, INPUT_BUFFER_S: 0.14,
    D2R: Math.PI / 180, B_LOCK_RANGE: 3.2 * 1852, B_SOFT: 0.45, rand: rng,
  });
  for (let i = 0; i < 3000; i++) {
    enemies.length = 0;
    const n = Math.floor(rng() * 8);
    for (let k = 0; k < n; k++) {
      enemies.push({
        alive: rng() < 0.9,
        pos: new THREE.Vector3((rng() - 0.5) * 20000, 1000 + (rng() - 0.5) * 4000, (rng() - 0.5) * 20000),
        bLock: rng() * 1.2, tac: rng() < 0.5 ? 'ENGAGE' : 'PATROL', id: k, ace: false, aceFlight: false,
      });
    }
    C.jamming = rng() < 0.2 ? 1 : 0;
    rwr.updateRWR(true);
    assert.ok(C.rwrLevel >= 0 && C.rwrLevel <= 3, `scene ${i}: level ${C.rwrLevel}`);
    for (const r of C.rwr) {
      assert.ok(Number.isFinite(r.b) && Math.abs(r.b) <= Math.PI + 1e-9, `scene ${i}: bearing ${r.b}`);
      assert.ok(['paint', 'acq', 'lock', 'msl'].includes(r.kind), `scene ${i}: kind ${r.kind}`);
    }
    if (C.rwrLevel === 3) assert.ok(C.rwr.some(r => r.kind === 'msl'));
  }
});

test('DST: guns tracer pool invariants over 5,000 randomized fire/step ticks', async () => {
  const { createGuns } = await import('../../src/combat_guns.js');
  const rng = mulberry(60606);
  globalThis.document = globalThis.document || {
    createElement: () => ({
      width: 0, height: 0,
      getContext: () => ({
        createRadialGradient: () => ({ addColorStop() {} }),
        fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
        fillStyle: '', strokeStyle: '', lineWidth: 0,
      }),
    }),
  };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 100000);
  camera.position.set(0, 1000, 80); camera.lookAt(0, 1000, 0);
  const S = { position: new THREE.Vector3(0, 1000, 0), velocity: new THREE.Vector3(0, 0, -200), quaternion: new THREE.Quaternion(), speed: 200 };
  const C = { ammo: 940, reload: 0, weaponsLock: { gun: false }, mcfg: null, dead: false, gunRounds: 0, overheats: 0 };
  const _o = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, s0: 0, s1: 0, r: 0, g: 0, b: 0, a: undefined, drag: undefined, rise: undefined };
  const spo = (x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise) => { Object.assign(_o, { x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise }); return _o; };
  const guns = createGuns({
    THREE, S, C, camera, jet: new THREE.Group(), scene,
    groundLevel: () => -100, terrainHeight: () => -100,
    isReady: () => true, say: () => {}, onSfx: () => {},
    spo, fire: { spawn() {} }, smoke: { spawn() {} },
    LOG_V: '', LOG_F: '', G0: 9.81, FT: 0.3048, rand: rng,
    clamp: (v, lo, hi) => v < lo ? lo : v > hi ? hi : v,
  });
  for (let i = 0; i < 5000; i++) {
    if (rng() < 0.4) guns.fireGun(1 / 60); else guns.gunIdle();
    guns.updateGunHeat(1 / 60, false);
    guns.playerTracers.step(1 / 60, null);
    assert.ok(guns.playerTracers.list.length <= 320, `tick ${i}: pool bound`);
    assert.ok(C.ammo >= 0 && C.ammo <= 940, `tick ${i}: ammo ${C.ammo}`);
    assert.ok(C.gunHeat >= 0 && C.gunHeat <= 1, `tick ${i}: heat ${C.gunHeat}`);
    for (const b of guns.playerTracers.list) {
      assert.ok(Number.isFinite(b.p.x) && Number.isFinite(b.v.y), `tick ${i}: round finite`);
    }
    if (C.ammo <= 0) { C.ammo = 940; C.reload = 0; }
  }
});

test('DST: ECM state machine legal-transition invariant over 10,000 ticks', async () => {
  const { createRWR } = await import('../../src/combat_rwr.js');
  const rng = mulberry(8080);
  const S = { position: new THREE.Vector3(0, 1000, 0), heading: 0 };
  const C = { mcfg: null, dead: false, jamming: 0 };
  const enemies = [];
  for (let i = 0; i < 6; i++) enemies.push({ alive: true, pos: new THREE.Vector3(i * 500, 1000, -2000), bLock: 0.9, tac: 'ENGAGE', id: i, ace: false, aceFlight: false, type: 'F-15C' });
  const rwr = createRWR({
    S, C, enemies, missiles: [], taskForce: [],
    occluded: () => false, say: () => {}, onSfx: () => {},
    isReady: () => true, getDrainingBuf: () => false,
    inputBuf: { ecm: 0 }, INPUT_BUFFER_S: 0.14,
    D2R: Math.PI / 180, B_LOCK_RANGE: 3.2 * 1852, B_SOFT: 0.45, rand: rng,
  });
  const legal = { READY: ['READY', 'ACTIVE'], ACTIVE: ['RECHARGE', 'ACTIVE'], RECHARGE: ['READY', 'RECHARGE'] };
  let prev = C.ecmState;
  for (let i = 0; i < 10000; i++) {
    if (rng() < 0.05) rwr.activateECM();
    rwr.updateECM(1 / 60);
    assert.ok(['READY', 'ACTIVE', 'RECHARGE'].includes(C.ecmState), `tick ${i}: state`);
    assert.ok(legal[prev].includes(C.ecmState), `tick ${i}: ${prev} -> ${C.ecmState}`);
    assert.ok(Number.isFinite(C.ecmT), `tick ${i}: ecmT finite`);
    if (C.ecmState === 'ACTIVE') assert.ok(C.ecmT > 0 && C.ecmT <= 6, `tick ${i}: ACTIVE timer ${C.ecmT}`);
    if (C.ecmState === 'RECHARGE') assert.ok(C.ecmT > 0 && C.ecmT <= 14, `tick ${i}: RECHARGE timer ${C.ecmT}`);
    for (const e of enemies) assert.ok(e.bLock >= 0 && e.bLock <= 1.2, `tick ${i}: bLock ${e.bLock}`);
    prev = C.ecmState;
  }
});

test('DST: radio queue bounded under 8,000 randomized says/updates', async () => {
  const { createRadioQueue, Q_N } = await import('../../src/radioQueue.js');
  const rng = mulberry(9090);
  let now = performance.now() / 1000;
  const q = createRadioQueue(THREE, { audio: {}, onTx: () => 0.5, onIdle: () => {} });
  const cats = ['COMBAT', 'AMBIENT', 'CRITICAL', 'STORY', 'MISSILE'];
  const pris = { COMBAT: 1, AMBIENT: 0, CRITICAL: 3, STORY: 2, MISSILE: 1 };
  for (let i = 0; i < 8000; i++) {
    now += rng() * 0.4;
    if (rng() < 0.55) {
      const cat = cats[Math.floor(rng() * cats.length)];
      q.say({ id: 'l' + Math.floor(rng() * 40), pri: pris[cat], cat, ch: 'AWACS', text: 'x' }, { bypass: rng() < 0.3 });
    }
    q.update(now);
    const st = q.state;
    assert.ok(st.q.length <= Q_N, `tick ${i}: queue bound`);
    if (st.cur) assert.ok(cats.includes(st.cur.cat) || st.cur.cat === 'REACT' || st.cur.cat === 'DMG', `tick ${i}: cur cat`);
  }
});

test('DST: scoring STYLE table totality — every kind awards without throwing', () => {
  const rng = mulberry(1111);
  const S = { position: new THREE.Vector3(0, 1000, 0), speed: 200, velocity: new THREE.Vector3(0, 0, -200) };
  const C = { score: 0, flares: 2, flareMax: 4, gunHeat: 0.5, gunOverheat: false, dead: false };
  const sc = createScoring({
    S, C, terrainHeight: () => 0, env: { bridges: [] },
    onFlareRefillFull: () => {}, GUN_RESUME: 0.45, LIMP_SAVE_PTS: 1500, BW_PTS: 2000, INTR_BONUS: 1500,
  });
  for (const kind of Object.keys(sc.STYLE)) {
    const before = C.score;
    sc.awardStyle(kind, 'probe');
    assert.ok(C.score >= before, `${kind}: score non-decreasing`);
    assert.equal(C.styleCounts[kind] >= 1, true, `${kind}: counted`);
    assert.ok(C.comboMult >= 1 && C.comboMult <= 5);
  }
  void rng;
});

test('DST: guns heat lockout hysteresis — overheat at 1.0, resume below 0.45 only', async () => {
  const { createGuns } = await import('../../src/combat_guns.js');
  const rng = mulberry(2222);
  globalThis.document = globalThis.document || {
    createElement: () => ({
      width: 0, height: 0,
      getContext: () => ({
        createRadialGradient: () => ({ addColorStop() {} }),
        fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
        fillStyle: '', strokeStyle: '', lineWidth: 0,
      }),
    }),
  };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 100000);
  camera.position.set(0, 1000, 80); camera.lookAt(0, 1000, 0);
  const S = { position: new THREE.Vector3(0, 1000, 0), velocity: new THREE.Vector3(0, 0, -200), quaternion: new THREE.Quaternion(), speed: 200 };
  const C = { ammo: 940, reload: 0, weaponsLock: { gun: false }, mcfg: null, dead: false, gunRounds: 0, overheats: 0 };
  const _o = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, s0: 0, s1: 0, r: 0, g: 0, b: 0, a: undefined, drag: undefined, rise: undefined };
  const spo = (x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise) => { Object.assign(_o, { x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise }); return _o; };
  const guns = createGuns({
    THREE, S, C, camera, jet: new THREE.Group(), scene,
    groundLevel: () => -100, terrainHeight: () => -100,
    isReady: () => true, say: () => {}, onSfx: () => {},
    spo, fire: { spawn() {} }, smoke: { spawn() {} },
    LOG_V: '', LOG_F: '', G0: 9.81, FT: 0.3048, rand: rng,
    clamp: (v, lo, hi) => v < lo ? lo : v > hi ? hi : v,
  });
  let sawOverheat = false, sawRecover = false;
  for (let i = 0; i < 2000; i++) {
    C.gunFiring = i < 600 ? true : rng() < 0.3;
    guns.updateGunHeat(1 / 30, C.gunFiring);
    assert.ok(C.gunHeat >= 0 && C.gunHeat <= 1, `tick ${i}: heat bounds`);
    if (C.gunOverheat) sawOverheat = true;
    if (sawOverheat && !C.gunOverheat) sawRecover = true;
    if (C.gunOverheat) assert.ok(C.gunHeat >= 0.45, `tick ${i}: locked until cooled`);
  }
  assert.ok(sawOverheat, 'overheat reached under sustained fire');
  assert.ok(sawRecover, 'recovered after cooling');
});

test('DST: SAM damage monotonicity — hp never rises, death is terminal', async () => {
  const { createSamAaa } = await import('../../src/combat_sam_aaa.js');
  const rng = mulberry(3333);
  const S = { position: new THREE.Vector3(0, 1000, 0), velocity: new THREE.Vector3(0, 0, -200), speed: 200 };
  const C = { score: 0, kills: 0, mcfg: { enemyMsl: true, wingmen: 'PAIRED' }, groundTgt: null, ccrpArmed: false, ceil: { live: true }, climb: { on: false, t: 0, sams: 0, salvoT: 0, rail: 0, railT: 0 } };
  const sys = createSamAaa({
    THREE, S, C, scene: new THREE.Scene(),
    terrainHeight: () => 50,
    env: { terrainCenter: { x: 0, z: 0 }, canyonCenter: { x: -5600, z: -8200 }, bridges: [], canyonX: () => -5600, sectorAt: () => ({ id: 2 }) },
    explosion: () => {}, pushEvent: () => {}, say: () => {}, awardStyle: () => {},
    designate: () => {}, fleetAlive: () => false, stagedMission: () => false, spawnFleet: () => {},
    fire: { spawn() {} }, smoke: { spawn() {} },
    spo: (x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise) => ({ x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise }),
    emitStamp: () => {}, subWorld: (s, out) => out.copy(s.sub.off).applyQuaternion(s.g.quaternion).add(s.g.position),
    SUB_TGT: [], SITE_TGT: [], SITE_ON: new Int8Array(4).fill(1),
    STRIKE_N: 4, STRIKE_HP_K: 2.2, STRIKE_PTS: 1200, CLIMB_WALL_T: 10,
    rand: rng, clamp: (v, lo, hi) => v < lo ? lo : v > hi ? hi : v, D2R: Math.PI / 180,
  });
  const t = sys.buildSAM();
  t.pos = new THREE.Vector3(0, 52, -1000); t.alive = true; t.burn = 0;
  sys.surface.push(t);
  let prevHp = t.hp;
  for (let i = 0; i < 200; i++) {
    sys.damageSurface(t, rng() * 5);
    assert.ok(t.hp <= prevHp, `tick ${i}: hp non-increasing`);
    if (!t.alive) assert.ok(t.hp <= 0, 'dead implies hp<=0');
    prevHp = t.hp;
  }
  assert.equal(t.alive, false, 'random damage kills a 50hp site');
});

test('DST: director denied counter never exceeds attempts under full saturation', () => {
  const pool = Array.from({ length: 6 }, () => ({ active: true, enemy: true, target: { isPlayer: true }, lostTrack: false }));
  const d = createCombatDirector(pool);
  d.max = 3;
  let attempts = 0;
  for (let i = 0; i < 3000; i++) {
    attempts++;
    if (d.canLaunch()) d.noteLaunch(); else d.noteDenied();
    d.tick(1 / 60);
    assert.ok(d.launches + d.denied <= attempts + 1, `tick ${i}: accounting`);
    assert.ok(d.cooldown >= 0);
  }
  assert.ok(d.denied > 0, 'saturation produced denials');
});

test('DST: scoring combo never exceeds 5x under adversarial award spam', () => {
  const S = { position: new THREE.Vector3(0, 1000, 0), speed: 200, velocity: new THREE.Vector3(0, 0, -200) };
  const C = { score: 0, flares: 0, flareMax: 4, gunHeat: 0, gunOverheat: false, dead: false };
  const sc = createScoring({
    S, C, terrainHeight: () => 0, env: { bridges: [] },
    onFlareRefillFull: () => {}, GUN_RESUME: 0.45, LIMP_SAVE_PTS: 1500, BW_PTS: 2000, INTR_BONUS: 1500,
  });
  for (let i = 0; i < 500; i++) {
    sc.awardStyle('ACE_KILL');
    assert.ok(C.comboMult <= 5, `award ${i}: cap`);
    assert.ok(C.comboMult >= 1);
  }
  assert.equal(C.comboMult, 5);
});

test('DST: collision exemption predicate short-circuits the whole sweep', () => {
  const exempt = createHullCollision({ terrainHeight: () => 1e6, waterHeight: () => 1e6, isExempt: () => true });
  const a = new THREE.Vector3(0, 0, 0), b = new THREE.Vector3(1000, -5000, 1000);
  const hit = exempt.check(a, b, new THREE.Quaternion());
  assert.equal(hit.hit, false);
  assert.equal(hit.probe, -1);
});

test('DST: countermeasure recharge never exceeds store caps', () => {
  const rng = mulberry(3434);
  const { cm, C } = makeCm(rng);
  for (let i = 0; i < 5000; i++) {
    if (rng() < 0.2) cm.dispenseFlares();
    if (rng() < 0.1) cm.dispenseChaff();
    cm.updateFlares(1 / 60);
    cm.updateChaff(1 / 60);
    assert.ok(C.flares >= 0 && C.flares <= C.flareMax);
    assert.ok(C.chaff >= 0 && C.chaff <= C.chaffMax);
  }
});

test('DST: flight physics survives 2,000 ticks at Mach 2+ with random rolls', () => {
  const rng = mulberry(777);
  const rig = makeRig();
  const { state, stick } = rig;
  state.velocity.set(0, 0, -650);
  for (let i = 0; i < 2000; i++) {
    stick.pitch = rng() * 2 - 1; stick.roll = rng() * 2 - 1;
    rig.phys.updatePhysics(1 / 60);
    if (i % 500 === 0) assertFiniteState(state, `mach2 tick ${i}`);
  }
  assertFiniteState(state, 'mach2 final');
});

test('DST: collision sweep is monotonic — no hit reported beyond the segment end', () => {
  const env = { terrainHeight: (x) => Math.abs(x) < 20 ? 80 : 0, waterHeight: () => -5, isExempt: () => false };
  const q = new THREE.Quaternion();
  for (let i = 0; i < 200; i++) {
    const a = new THREE.Vector3(-600 + i * 6, 90, 0);
    const b = new THREE.Vector3(a.x + 12, 90, 0);
    const hit = sweptSurfaceHit(a, b, q, env);
    if (hit.hit) {
      assert.ok(hit.x >= a.x - 1 && hit.x <= b.x + 8, `hit x=${hit.x} within sweep`);
      assert.ok(hit.t >= 0 && hit.t <= 1);
    }
  }
});

test('DST: ocean dispersion stays finite at extreme wavenumbers', () => {
  for (const k of [1e-6, 1e-3, 0.1, 1, 10, 100, 1e4, 1e6]) {
    const w = dispersionOmega(k);
    assert.ok(Number.isFinite(w) && w >= 0, `k=${k} omega=${w}`);
  }
  assert.equal(dispersionOmega(0), 0);
  assert.equal(dispersionOmega(-100), 0);
});

test('DST: RWR level dominates acq/paint ordering under mixed scenes', async () => {
  const { createRWR } = await import('../../src/combat_rwr.js');
  const rng = mulberry(5150);
  const S = { position: new THREE.Vector3(0, 1000, 0), heading: 0 };
  const C = { mcfg: null, dead: false, jamming: 0 };
  const enemies = [];
  const rwr = createRWR({
    S, C, enemies, missiles: [], taskForce: [],
    occluded: () => false, say: () => {}, onSfx: () => {},
    isReady: () => true, getDrainingBuf: () => false, inputBuf: { ecm: 0 }, INPUT_BUFFER_S: 0.14,
    D2R: Math.PI / 180, B_LOCK_RANGE: 3.2 * 1852, B_SOFT: 0.45, rand: rng,
  });
  for (let trial = 0; trial < 300; trial++) {
    enemies.length = 0;
    const hasLock = rng() < 0.4;
    const hasAcq = rng() < 0.5;
    const hasPaint = rng() < 0.5;
    if (hasLock) enemies.push({ alive: true, pos: new THREE.Vector3(0, 1000, -2000), bLock: 1, tac: 'ENGAGE', id: 91, ace: false, aceFlight: false });
    if (hasAcq) enemies.push({ alive: true, pos: new THREE.Vector3(1000, 1000, -2000), bLock: 0.4, tac: 'PATROL', id: 92, ace: false, aceFlight: false });
    if (hasPaint) enemies.push({ alive: true, pos: new THREE.Vector3(-1000, 1000, -2000), bLock: 0, tac: 'ENGAGE', id: 93, ace: false, aceFlight: false });
    rwr.updateRWR(true);
    const expected = hasLock ? 2 : (hasAcq || hasPaint) ? 1 : 0;
    assert.equal(C.rwrLevel, expected, `trial ${trial}: lock=${hasLock} acq=${hasAcq} paint=${hasPaint}`);
  }
});

test('DST: director peak is monotone non-decreasing across resets of pool size', () => {
  const pool = [];
  const d = createCombatDirector(pool);
  let peak = 0;
  const rng = mulberry(606);
  for (let i = 0; i < 2000; i++) {
    if (rng() < 0.05 && pool.length < 10) pool.push({ active: true, enemy: true, target: { isPlayer: true }, lostTrack: false });
    if (rng() < 0.05 && pool.length) pool.pop();
    d.tick(1 / 60);
    assert.ok(d.peak >= peak, `tick ${i}: peak monotone`);
    peak = d.peak;
  }
});

test('DST: shaped() near-deadzone continuity (no jump at boundary)', () => {
  let prev = shaped(0);
  for (let v = 0.001; v <= 1.0001; v += 0.001) {
    const s = shaped(v);
    assert.ok(s >= prev - 1e-12, `non-decreasing at ${v}`);
    assert.ok(s - prev < 0.01, `no jump at ${v}: ${s - prev}`);
    prev = s;
  }
  assert.equal(prev, 1);
});

test('DST: telemetry round-trip via load() preserves counts', () => {
  const tele = createTelemetry();
  const pts = Array.from({ length: 50 }, (_, i) => ({ x: i, z: -i, y: 100 + i, t: i * 1.5 }));
  const evs = Array.from({ length: 10 }, (_, i) => ({ x: i, z: i, t: i, type: 2 }));
  tele.load(pts, evs);
  assert.equal(tele.n, 50);
  assert.equal(tele.ne, 10);
  assert.equal(tele.samples[0], 0);
  assert.equal(tele.samples[8], 2, 'third point x=2 at offset 8');
});

test('DST: guns pool step bounds mesh count to live rounds', async () => {
  const { createGuns } = await import('../../src/combat_guns.js');
  globalThis.document = globalThis.document || {
    createElement: () => ({
      width: 0, height: 0,
      getContext: () => ({
        createRadialGradient: () => ({ addColorStop() {} }),
        fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
        fillStyle: '', strokeStyle: '', lineWidth: 0,
      }),
    }),
  };
  const rng = mulberry(7171);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 100000);
  camera.position.set(0, 1000, 80); camera.lookAt(0, 1000, 0);
  const S = { position: new THREE.Vector3(0, 1000, 0), velocity: new THREE.Vector3(0, 0, -200), quaternion: new THREE.Quaternion(), speed: 200 };
  const C = { ammo: 940, reload: 0, weaponsLock: { gun: false }, mcfg: null, dead: false, gunRounds: 0, overheats: 0 };
  const _o = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, s0: 0, s1: 0, r: 0, g: 0, b: 0, a: undefined, drag: undefined, rise: undefined };
  const spo = (x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise) => { Object.assign(_o, { x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise }); return _o; };
  const guns = createGuns({
    THREE, S, C, camera, jet: new THREE.Group(), scene,
    groundLevel: () => -100, terrainHeight: () => -100,
    isReady: () => true, say: () => {}, onSfx: () => {},
    spo, fire: { spawn() {} }, smoke: { spawn() {} },
    LOG_V: '', LOG_F: '', G0: 9.81, FT: 0.3048, rand: rng,
    clamp: (v, lo, hi) => v < lo ? lo : v > hi ? hi : v,
  });
  for (let i = 0; i < 1000; i++) {
    if (rng() < 0.5) guns.fireGun(1 / 60);
    guns.playerTracers.step(1 / 60, null);
    assert.equal(guns.playerTracers.mesh.count, guns.playerTracers.list.length, `tick ${i}: mesh count == live`);
    assert.ok(guns.playerTracers.mesh.count <= 320);
    if (C.ammo <= 0) { C.ammo = 940; }
  }
});

test('DST: SAM ground candidates respect both gates under fuzz', async () => {
  const { createSamAaa } = await import('../../src/combat_sam_aaa.js');
  const rng = mulberry(8181);
  const S = { position: new THREE.Vector3(0, 1000, 0), velocity: new THREE.Vector3(0, 0, -200), speed: 200 };
  const C = { score: 0, kills: 0, mcfg: { enemyMsl: true, wingmen: 'PAIRED' }, groundTgt: null, ccrpArmed: false, ceil: { live: true }, climb: { on: false, t: 0, sams: 0, salvoT: 0, rail: 0, railT: 0 } };
  const sys = createSamAaa({
    THREE, S, C, scene: new THREE.Scene(),
    terrainHeight: () => 50,
    env: { terrainCenter: { x: 0, z: 0 }, canyonCenter: { x: -5600, z: -8200 }, bridges: [], canyonX: () => -5600, sectorAt: () => ({ id: 2 }) },
    explosion: () => {}, pushEvent: () => {}, say: () => {}, awardStyle: () => {},
    designate: () => {}, fleetAlive: () => false, stagedMission: () => false, spawnFleet: () => {},
    fire: { spawn() {} }, smoke: { spawn() {} },
    spo: (x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise) => ({ x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise }),
    emitStamp: () => {}, subWorld: (s, out) => out.copy(s.sub.off).applyQuaternion(s.g.quaternion).add(s.g.position),
    SUB_TGT: [], SITE_TGT: [], SITE_ON: new Int8Array(4).fill(1),
    STRIKE_N: 4, STRIKE_HP_K: 2.2, STRIKE_PTS: 1200, CLIMB_WALL_T: 10,
    rand: rng, clamp: (v, lo, hi) => v < lo ? lo : v > hi ? hi : v, D2R: Math.PI / 180,
  });
  for (let trial = 0; trial < 200; trial++) {
    sys.surface.length = 0;
    for (let k = 0; k < 5; k++) {
      const t = sys.buildSAM();
      t.pos = new THREE.Vector3((rng() - 0.5) * 60000, 52, (rng() - 0.5) * 60000);
      t.alive = true; t.burn = 0; t.label = 'T' + k;
      sys.surface.push(t);
    }
    S.velocity.set((rng() - 0.5) * 200, 0, (rng() - 0.5) * 200 - 100);
    const c = sys.groundCandidates();
    for (const cand of c) {
      const dx = cand.t.pos.x - S.position.x, dz = cand.t.pos.z - S.position.z;
      const d = Math.hypot(dx, dz);
      assert.ok(d <= 25000, `trial ${trial}: range gate`);
      const vl = Math.hypot(S.velocity.x, S.velocity.z) || 1;
      const cos = (dx * S.velocity.x + dz * S.velocity.z) / (d * vl);
      assert.ok(cos >= Math.cos(45 * Math.PI / 180) - 1e-9, `trial ${trial}: cone gate cos=${cos}`);
    }
    // Strike-first ordering preserved.
    for (let i = 1; i < c.length; i++) {
      const aStrike = c[i - 1].t.strike ? 1 : 0, bStrike = c[i].t.strike ? 1 : 0;
      assert.ok(aStrike >= bStrike, 'strike priority ordering');
    }
  }
});

test('DST: hitZone envelope scales monotonically with gunZoneScale', () => {
  const b = createBandits({ THREE, rand: () => 0.5, D2R: Math.PI / 180, KT: 0.514444, WAVE_SIZE: 6, WING_HP: 30 });
  const e = b.enemies[0];
  const probe = { x: 5, y: 0, z: 0 };
  assert.equal(b.hitZone(e, probe, 0.5), null, 'tight envelope rejects x=5');
  assert.equal(b.hitZone(e, probe, 1), 'R');
  assert.equal(b.hitZone(e, probe, 2), 'R');
  for (let k = 0.5; k <= 2.01; k += 0.25) {
    const z = b.hitZone(e, probe, k);
    assert.ok(z === null || z === 'R', `k=${k} zone=${z}`);
  }
});

test('DST: orient heading always in [0,360) for random forwards', () => {
  const rng = mulberry(9191);
  const b = createBandits({ THREE, rand: rng, D2R: Math.PI / 180, KT: 0.514444, WAVE_SIZE: 6, WING_HP: 30 });
  const e = b.enemies[0];
  for (let i = 0; i < 1000; i++) {
    e.fwd.set(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
    e.bank = 0;
    b.orient(e);
    assert.ok(e.heading >= 0 && e.heading < 360, `i=${i} heading=${e.heading}`);
  }
});

test('DST: countermeasures dispense toggling respects cooldown windows', () => {
  const rng = mulberry(2025);
  const { cm, C } = makeCm(rng);
  let lastFlareOk = -1e9, lastChaffOk = -1e9;
  let t = 0;
  for (let i = 0; i < 3000; i++) {
    t += 1 / 60;
    if (rng() < 0.3 && cm.dispenseFlares()) {
      assert.ok(t - lastFlareOk >= 0.44, `flare gap ${t - lastFlareOk}`);
      lastFlareOk = t;
    }
    if (rng() < 0.2 && cm.dispenseChaff()) {
      assert.ok(t - lastChaffOk >= 0.49, `chaff gap ${t - lastChaffOk}`);
      lastChaffOk = t;
    }
    cm.updateFlares(1 / 60);
    cm.updateChaff(1 / 60);
    if (C.flares <= 0) C.flares = 4;
    if (C.chaff <= 0) C.chaff = 8;
  }
});

test('DST: ECM break probability integrates — brakes occur but never exceed alive locks', async () => {
  const { createRWR } = await import('../../src/combat_rwr.js');
  const rng = mulberry(6060);
  const S = { position: new THREE.Vector3(0, 1000, 0), heading: 0 };
  const C = { mcfg: null, dead: false, jamming: 0 };
  const enemies = Array.from({ length: 8 }, (_, i) => ({ alive: true, pos: new THREE.Vector3(i * 700, 1000, -3000), bLock: 1, tac: 'ENGAGE', id: i, ace: false, aceFlight: false, type: 'F-15C' }));
  const rwr = createRWR({
    S, C, enemies, missiles: [], taskForce: [],
    occluded: () => false, say: () => {}, onSfx: () => {},
    isReady: () => true, getDrainingBuf: () => false, inputBuf: { ecm: 0 }, INPUT_BUFFER_S: 0.14,
    D2R: Math.PI / 180, B_LOCK_RANGE: 3.2 * 1852, B_SOFT: 0.45, rand: rng,
  });
  assert.equal(rwr.activateECM(), true);
  for (let i = 0; i < 400; i++) rwr.updateECM(1 / 60);   // 6 s ON window + margin
  assert.ok(C.ecmBreaks > 0, `breaks=${C.ecmBreaks} (p=0.35/s over 8 locks x 6 s)`);
  assert.ok(C.ecmBreaks <= 8, 'no more breaks than locks');
  assert.equal(C.ecmState, 'RECHARGE');
});

test('DST: director stagger/audit fields stay internally consistent', () => {
  const pool = [];
  const d = createCombatDirector(pool);
  d.max = 2; d.stagger = 0.25;
  for (let i = 0; i < 2000; i++) {
    d.tick(1 / 60);
    if (d.canLaunch()) d.noteLaunch();
    assert.ok(d.inFlight >= 0);
    assert.ok(d.peak >= d.inFlight);
    assert.ok(d.launches >= 0 && d.denied >= 0);
    assert.ok(Number.isFinite(d.cooldown));
  }
  assert.ok(d.launches > 0);
});

test('DST: scoring feed entries are well-formed under spam', () => {
  const S = { position: new THREE.Vector3(0, 1000, 0), speed: 200, velocity: new THREE.Vector3(0, 0, -200) };
  const C = { score: 0, flares: 0, flareMax: 4, gunHeat: 0, gunOverheat: false, dead: false };
  const sc = createScoring({
    S, C, terrainHeight: () => 0, env: { bridges: [] },
    onFlareRefillFull: () => {}, GUN_RESUME: 0.45, LIMP_SAVE_PTS: 1500, BW_PTS: 2000, INTR_BONUS: 1500,
  });
  const kinds = Object.keys(sc.STYLE);
  for (let i = 0; i < 300; i++) sc.awardStyle(kinds[i % kinds.length], 'sub' + i);
  assert.ok(C.styleFeed.length <= 6);
  for (const f of C.styleFeed) {
    assert.ok(typeof f.text === 'string' && f.text.length > 0);
    assert.ok(typeof f.color === 'string' && f.color.startsWith('#'));
    assert.ok(Number.isFinite(f.born) && Number.isFinite(f.mult));
  }
});

test('DST: collision hull result object identity stable across calls', () => {
  const hull = createHullCollision({ terrainHeight: () => 0, waterHeight: () => -10, isExempt: () => false });
  const q = new THREE.Quaternion();
  const a = new THREE.Vector3(0, 100, 0), b = new THREE.Vector3(0, 100, -100);
  const r1 = hull.check(a, b, q);
  const r2 = hull.check(a, b, q);
  assert.strictEqual(r1, r2);
  assert.strictEqual(r1, hull.result);
});

test('DST: shaped() saturates at exactly ±1 for |v|>=1', () => {
  for (const v of [1, 1.5, 2, 10, 1e6]) {
    assert.equal(shaped(v), 1);
    assert.equal(shaped(-v), -1);
  }
});

test('DST: dispersion omega strictly increasing over dense k sweep', () => {
  let prev = -1;
  for (let k = 0.001; k < 5; k += 0.001) {
    const w = dispersionOmega(k);
    assert.ok(w > prev, `k=${k}`);
    prev = w;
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

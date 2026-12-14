// @ts-check
// ANGELS ZERO — player countermeasures (flares + chaff), extracted from combat.js.
// Pooled, zero-allocation dispense/update: fixed Vector3 pools claimed/released by
// hand (v1.2.67 design preserved verbatim). The host (combat.js) supplies the live
// player state, combat state, enemy/missile lists, difficulty, particle spawners,
// input-buffer plumbing and say/onSfx callbacks through createCountermeasures(env).
//
// @typedef {import('./combat_countermeasures.js').CountermeasuresEnv} CountermeasuresEnv

/**
 * @typedef {Object} CountermeasuresEnv
 * @property {any} THREE
 * @property {any} S player state (position/velocity/quaternion)
 * @property {any} C combat state (flares/chaff counts, score, decoyed, mcfg)
 * @property {any} scene
 * @property {() => boolean} isReady
 * @property {() => boolean} getDrainingBuf
 * @property {any} inputBuf
 * @property {number} INPUT_BUFFER_S
 * @property {any} DIFF difficulty preset (flareDecoyP/chaffDecoyP)
 * @property {any[]} enemies
 * @property {any[]} missiles
 * @property {(x:number,y:number,z:number,vx:number,vy:number,vz:number,life:number,s0:number,s1:number,r:number,g:number,b:number,a?:number,drag?:number,rise?:number) => any} spo spawn-record builder
 * @property {any} fire particle pool (spawn)
 * @property {any} smoke particle pool (spawn)
 * @property {(x:number,z:number) => number} groundLevel
 * @property {(text:string, dur:number, color:string) => void} say
 * @property {(kind:string, pos:any, scale:number) => void} [onSfx]
 * @property {(kind:string, text:string, score:number, color:string) => void} pushEvent
 * @property {number} FLR_MAX
 * @property {number} FLR_RECHARGE
 * @property {number} FLR_PER_SALVO
 * @property {number} FLR_DECOY_RANGE
 * @property {number} NM
 * @property {number} G0
 * @property {() => number} rand
 */

/**
 * @param {CountermeasuresEnv} env
 * @returns {{ dispenseFlares: () => boolean, dispenseChaff: () => boolean, updateFlares: (dt:number) => void, updateChaff: (dt:number) => void, flarePool: any[], chaffPool: any[], claimFlare: () => any, DISPENSERS: any[], _bfR: any, _bfU: any, resetPools: () => void, setFlareRecharge: (v:number) => void, getFlareRecharge: () => number, getChaffCD: () => number, getChaffRecharge: () => number }}
 */
export function createCountermeasures(env) {
  const { THREE, S, C, scene, DIFF, enemies, missiles, spo, fire, smoke, groundLevel, say, pushEvent, FLR_MAX, FLR_RECHARGE, FLR_PER_SALVO, FLR_DECOY_RANGE, G0, rand } = env;
  const isReady = env.isReady;
  const INPUT_BUFFER_S = env.INPUT_BUFFER_S;
  const inputBuf = env.inputBuf;
  const getDrainingBuf = env.getDrainingBuf;
  const onSfx = env.onSfx || (() => {});

/* ================================================== flares and chaff */
// X / G: six magnesium flares + chaff from the tail dispensers. FLR 4 -> 0,
// +1 every 8 s. Bandit missiles within 1.2 NM of a burning flare roll once per
// salvo: 85 % divert onto a flare ("MISSILE EVADED"). Dispensing also breaks
// every bandit's seeker lock (bLock -> 0).
// v1.2.67 pooled countermeasures: fixed objects+vectors claimed/released by
// hand — dispensing a salvo allocates nothing (was push/clone/splice churn).
const flarePool = Array.from({ length: 96 }, () => ({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), kick: new THREE.Vector3(), side: 0, age: 0, life: 1, alive: false, isFlare: true, salvo: 0, emit: 0, owner: null }));
function claimFlare() { for (let i = 0; i < flarePool.length; i++) if (!flarePool[i].alive) return flarePool[i]; return null; }
const _bfR = new THREE.Vector3(), _bfU = new THREE.Vector3(), _flP = new THREE.Vector3(), _flV = new THREE.Vector3(), _flF = new THREE.Vector3();
const DISPENSERS = [new THREE.Vector3(-0.9, -0.55, 6.4), new THREE.Vector3(0.9, -0.55, 6.4)];
const flareLights = Array.from({ length: 2 }, () => { const l = new THREE.PointLight(0xffe0a0, 0, 260, 1.8); scene.add(l); return l; });
let flareCD = 0, flareRecharge = 0, flareSalvo = 0;
const chaffPool = Array.from({ length: 32 }, () => ({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, isChaff: true, id: 0, alive: false }));
function claimChaff() { for (let i = 0; i < chaffPool.length; i++) if (!chaffPool[i].alive) return chaffPool[i]; return null; }
let chaffCD = 0, chaffRecharge = 0, chaffSalvo = 0;
const CHAFF_CD = 0.5, CHAFF_RECHARGE = 10, CHAFF_LIFE = 4.5, CHAFF_DECOY_RANGE = 900;
function dispenseFlares() {
  if (C.mcfg && C.mcfg.freeFlight) return false;
  if (!isReady() || C.dead || C.flares <= 0 || flareCD > 0) {
    if (!getDrainingBuf() && isReady() && !C.dead && (flareCD > 0 || (C.flares <= 0 && flareRecharge > 0 && flareRecharge <= INPUT_BUFFER_S))) {
      inputBuf.flare = INPUT_BUFFER_S;
    }
    return false;
  }
  C.flares--; flareCD = 0.45; flareSalvo++;
  if (C.flares < FLR_MAX && flareRecharge <= 0) flareRecharge = FLR_RECHARGE;
  const right = _bfR.set(1, 0, 0).applyQuaternion(S.quaternion), up = _bfU.set(0, 1, 0).applyQuaternion(S.quaternion);
  const fwd = _flF.set(0, 0, -1).applyQuaternion(S.quaternion);
  for (let i = 0; i < FLR_PER_SALVO; i++) {
    const side = i % 2 ? 1 : -1;
    const f = claimFlare(); if (!f) continue;
    f.pos.copy(DISPENSERS[i % 2]).applyQuaternion(S.quaternion).add(S.position);
    f.kick.set(0, 0, 0).addScaledVector(right, side * (10 + rand() * 14)).addScaledVector(up, -(6 + rand() * 10)).addScaledVector(fwd, -(2 + rand() * 4));
    f.vel.copy(S.velocity).multiplyScalar(0.92).add(f.kick);
    f.side = i % 2; f.age = -i * 0.07; f.life = 3.4 + rand() * 0.8; f.alive = true; f.isFlare = true; f.salvo = flareSalvo; f.emit = 0; f.owner = null;
  }
  for (let i = 0; i < 28; i++) {                      // hot orange flare sparks
    const p = _flP.copy(DISPENSERS[i % 2]).applyQuaternion(S.quaternion).add(S.position);
    const v = _flV.copy(S.velocity).multiplyScalar(0.85); v.x += (rand() - 0.5) * 40; v.y += (rand() - 0.5) * 40; v.z += (rand() - 0.5) * 40;
    fire.spawn(spo(p.x, p.y, p.z, v.x, v.y, v.z, 0.35 + rand() * 0.45, 0.9, 0.5, 0.95, 0.5, 0.12, 0.8, 2.6));
  }
  for (const e of enemies) if (e.alive && e.pos.distanceTo(S.position) < 2500) e.bLock = 0;   // nearby seekers break lock
  say('FLARES — ' + C.flares + ' LEFT', 1.0, '#ffe0a0');
  if (onSfx) onSfx('flare', S.position, 1);
  return true;
}
// Z: chaff cartridge. One cartridge -> a slow foil cloud that decoys RADAR
// seekers inside 900 m (one roll per cloud per missile).
function dispenseChaff() {
  if (C.mcfg && C.mcfg.freeFlight) return false;
  if (!isReady() || C.dead || C.chaff <= 0 || chaffCD > 0) {
    if (!getDrainingBuf() && isReady() && !C.dead && (chaffCD > 0 || (C.chaff <= 0 && chaffRecharge > 0 && chaffRecharge <= INPUT_BUFFER_S))) {
      inputBuf.chaff = INPUT_BUFFER_S;
    }
    return false;
  }
  C.chaff--; chaffCD = CHAFF_CD;
  if (C.chaff < C.chaffMax && chaffRecharge <= 0) chaffRecharge = CHAFF_RECHARGE;
  const cloud = claimChaff();
  if (!cloud) return true;                              // pool exhausted: cartridge spent, no cloud (32 deep, life 4.5 s)
  cloud.pos.copy(DISPENSERS[0]).applyQuaternion(S.quaternion).add(S.position);
  cloud.pos.add(_flP.copy(DISPENSERS[1]).applyQuaternion(S.quaternion).add(S.position)).multiplyScalar(0.5);
  cloud.vel.copy(S.velocity).multiplyScalar(0.35);
  cloud.life = CHAFF_LIFE; cloud.isChaff = true; cloud.id = ++chaffSalvo; cloud.alive = true;
  const p = cloud.pos;
  for (let i = 0; i < 90; i++) {
    fire.spawn(spo(p.x + (rand() - 0.5) * 6, p.y + (rand() - 0.5) * 4, p.z + (rand() - 0.5) * 6, cloud.vel.x + (rand() - 0.5) * 14, cloud.vel.y + (rand() - 0.5) * 8, cloud.vel.z + (rand() - 0.5) * 14, 0.45 + rand() * 0.75, 0.7, 0.25, 0.7, 0.7, 0.7, 0.7, 3));
  }
  // Radar trackers beyond 2.5 km lose the picture (mirrors the flare rule close in).
  for (const e of enemies) if (e.alive && e.pos.distanceTo(S.position) > 2500) e.bLock = 0;
  say('CHAFF — ' + C.chaff + ' LEFT', 1.0, '#d8e4ee');
  if (onSfx) onSfx('chaff', S.position, 1);
  return true;
}
function updateChaff(dt) {
  chaffCD = Math.max(0, chaffCD - dt);
  if (!(C.mcfg && C.mcfg.freeFlight) && C.chaff < C.chaffMax) {
    chaffRecharge -= dt;
    if (chaffRecharge <= 0) { C.chaff++; chaffRecharge = C.chaff < C.chaffMax ? CHAFF_RECHARGE : 0; }
  }
  for (let i = chaffPool.length - 1; i >= 0; i--) {
    const c = chaffPool[i];
    if (!c.alive) continue;
    c.pos.addScaledVector(c.vel, dt); c.life -= dt;
    if (c.life <= 0) { c.alive = false; continue; }
    for (const m of missiles) {
      if (!m.active || m.guidance !== 'RADAR' || !m.enemy || !m.target || !m.target.isPlayer || m.lostTrack) continue;
      if (m.chaffSalvo === c.id || m.mesh.position.distanceTo(c.pos) > CHAFF_DECOY_RANGE) continue;
      m.chaffSalvo = c.id;
      if (rand() < DIFF.chaffDecoyP) {
        m.target = c; m.lostTrack = false; m.losPrev.copy(c.pos).sub(m.mesh.position).normalize();
        C.decoyed = (C.decoyed || 0) + 1; C.score += 250;
        pushEvent('EVADED', 'CHAFF // RADAR DECOYED', 250, '#d8e4ee');
        say('CHAFF // RADAR DECOYED', 1.6, '#d8e4ee');
      }
    }
  }
}
const _flCentre = [new THREE.Vector3(), new THREE.Vector3()], _flCnt = [0, 0];
function updateFlares(dt) {
  flareCD = Math.max(0, flareCD - dt);
  if (!(C.mcfg && C.mcfg.freeFlight) && C.flares < FLR_MAX) {
    flareRecharge -= dt;
    if (flareRecharge <= 0) { C.flares++; flareRecharge = C.flares < FLR_MAX ? FLR_RECHARGE : 0; }
  }
  let lit = 0; const centre = _flCentre, cnt = _flCnt;
  centre[0].set(0, 0, 0); centre[1].set(0, 0, 0); cnt[0] = 0; cnt[1] = 0;
  for (let i = flarePool.length - 1; i >= 0; i--) {
    const f = flarePool[i];
    if (!f.alive) continue;
    f.age += dt;
    if (f.age < 0) {                                   // staggered ejection: ride the dispenser until fired
      f.pos.copy(DISPENSERS[f.side]).applyQuaternion(S.quaternion).add(S.position);
      f.vel.copy(S.velocity).multiplyScalar(0.92).add(f.kick);
      continue;
    }
    f.vel.multiplyScalar(Math.exp(-dt * 0.6)); f.vel.y -= G0 * 0.55 * dt;
    f.pos.addScaledVector(f.vel, dt);
    if (f.age > f.life || f.pos.y < groundLevel(f.pos.x, f.pos.z) || !f.alive) { f.alive = false; continue; }
    const k = 1 - f.age / f.life;
    // Blinding magnesium core: one big short-lived additive point per frame, flickering.
    fire.spawn(spo(f.pos.x, f.pos.y, f.pos.z, f.vel.x, f.vel.y, f.vel.z, 0.05, (16 + rand() * 10) * (0.55 + 0.45 * k), 12, 1, 0.97, 0.85, 1, 0));
    f.emit += dt * 40;
    while (f.emit >= 1) {
      f.emit -= 1;
      const hot = rand();
      fire.spawn(spo(f.pos.x, f.pos.y, f.pos.z, f.vel.x * 0.3 + (rand() - 0.5) * 4, f.vel.y * 0.3 + (rand() - 0.5) * 4, f.vel.z * 0.3 + (rand() - 0.5) * 4, 0.18 + rand() * 0.16, (5 + hot * 4) * (0.5 + 0.5 * k), 1.5, 1, 0.9 + 0.1 * hot, 0.55 + 0.4 * hot, 1, 1.5));
      if (rand() < 0.45) smoke.spawn(spo(f.pos.x, f.pos.y, f.pos.z, (rand() - 0.5) * 2, (rand() - 0.5) * 2, (rand() - 0.5) * 2, 4 + rand() * 2.5, 2.5, 16 + rand() * 8, 0.93, 0.93, 0.92, 0.55, 0.9, 0.8));
    }
    const j = lit++ % 2; centre[j].add(f.pos); cnt[j]++;
  }
  for (let j = 0; j < flareLights.length; j++) {
    const l = flareLights[j];
    if (cnt[j]) { l.position.copy(centre[j].divideScalar(cnt[j])); l.intensity = 220 * (0.7 + 0.3 * rand()); } else l.intensity = 0;
  }
  // Decoy roll for bandit missiles near any burning flare (once per missile per salvo).
  for (const m of missiles) {
    if (!m.active || !m.enemy || !m.target || !m.target.isPlayer || m.lostTrack) continue;
    const samDecoy = !!m.sam && !!m.samFlared;
    if (!samDecoy && m.guidance !== 'IR') continue;
    let near = null;
    for (let k = 0; k < flarePool.length; k++) {
      const f = flarePool[k];
      if (f.alive && !f.owner && f.age >= 0 && f.salvo !== m.flareSalvo && f.pos.distanceTo(m.mesh.position) < FLR_DECOY_RANGE) { near = f; break; }
    }
    if (!near) continue;
    m.flareSalvo = near.salvo;
    if (rand() < DIFF.flareDecoyP) {
      m.target = near; m.losPrev.copy(near.pos).sub(m.mesh.position).normalize();
      C.decoyed = (C.decoyed || 0) + 1; C.score += 250;
      if (samDecoy) C.samFlared++;
      pushEvent('EVADED', 'MISSILE EVADED', 250, '#52ff9c');
      say('MISSILE EVADED', 1.8, '#4dff91');
    }
  }
}

  function resetPools() {
    for (const c of chaffPool) c.alive = false;
    chaffCD = 0; chaffRecharge = 0; C.chaff = C.chaffMax; C.notchT = 0;
    for (const f of flarePool) f.alive = false;
    flareCD = 0; flareRecharge = 0;
  }
  return {
    dispenseFlares, dispenseChaff, updateChaff, updateFlares,
    flarePool, chaffPool, claimFlare, DISPENSERS, _bfR, _bfU, resetPools,
    setFlareRecharge(v) { flareRecharge = v; },
    getFlareRecharge() { return flareRecharge; },
    getChaffCD() { return chaffCD; },
    getChaffRecharge() { return chaffRecharge; },
  };
}

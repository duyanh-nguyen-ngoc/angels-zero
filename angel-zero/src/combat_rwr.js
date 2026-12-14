// @ts-check
// ANGELS ZERO — RWR picture + ALQ-135 ECM (extracted from combat.js).
// Seam shape: env-closure factory (Phase 1 winner). The factory owns the jammer
// state machine (READY -> ACTIVE(6s) -> RECHARGE(14s)) and builds the RWR track
// list each frame; the host supplies live player/combat state and entity lists.

/**
 * @typedef {Object} RwrEnv
 * @property {any} S player state (position, heading)
 * @property {any} C combat state (mcfg, rwr, rwrLevel, ecmState/T, ecmBreaks, jamming, dead)
 * @property {any[]} enemies
 * @property {any[]} missiles
 * @property {any[]} [taskForce]
 * @property {() => any[]} [getTaskForce]
 * @property {(a:any, b:any) => boolean} [occluded] line-of-sight test
 * @property {(text:string, dur:number, color:string) => void} say
 * @property {(kind:string, pos:any, scale?:number) => void} [onSfx]
 * @property {() => boolean} isReady
 * @property {() => boolean} getDrainingBuf
 * @property {{ ecm: number }} inputBuf
 * @property {number} INPUT_BUFFER_S
 * @property {number} D2R
 * @property {number} B_LOCK_RANGE
 * @property {number} B_SOFT
 * @property {(fn?:any) => number} rand
 */

/**
 * @param {RwrEnv} env
 * @returns {{ relBearing: (p:any) => number, updateRWR: (playerActive:boolean) => void, activateECM: () => boolean, updateECM: (dt:number) => void, ECM_ON: number, ECM_RECHARGE: number, ECM_SLOW: number, ECM_BREAK: number }}
 */
export function createRWR(env) {
  const { S, C, enemies, missiles, say, D2R, B_LOCK_RANGE, B_SOFT, rand } = env;
  // Live-bind taskForce/occluded through env getters (host constructs naval later).
  const taskForceLive = () => (typeof env.getTaskForce === 'function' ? env.getTaskForce() : env.taskForce) || [];
  const occludedLive = (/** @type {any} */ a, /** @type {any} */ b) => typeof env.occluded === 'function' ? env.occluded(a, b) : false;
  const onSfx = env.onSfx || (() => {});
  const ECM_ON = 6, ECM_RECHARGE = 14, ECM_SLOW = 2.5, ECM_BREAK = 0.35;
  Object.assign(C, { rwr: [], rwrLevel: 0, ecmState: 'READY', ecmT: 0, ecmBreaks: 0, jamming: 0, sectorLow: false });
  const jamBearings = []; let jamGhostT = 0;
  function relBearing(p) {
    const a = Math.atan2(p.x - S.position.x, -(p.z - S.position.z)) - S.heading * D2R;
    return Math.atan2(Math.sin(a), Math.cos(a));
  }
  function updateRWR(playerActive) {
    if (C.mcfg && C.mcfg.freeFlight) { C.rwr = []; C.rwrLevel = 0; return; }
    const list = [];
    let level = 0;
    if (playerActive) {
      for (const e of enemies) {
        if (!e.alive) continue;
        const d = e.pos.distanceTo(S.position);
        const kind = e.bLock >= 1 ? 'lock' : e.bLock > 0.05 ? 'acq' : e.tac === 'ENGAGE' && d < B_LOCK_RANGE * 1.5 ? 'paint' : null;
        if (!kind) continue;
        list.push({ b: relBearing(e.pos), kind, d, id: e.id, g: d > 2500 ? 'RADAR' : 'IR', ace: !!(e.aceFlight || e.ace) });
        level = Math.max(level, kind === 'lock' ? 2 : 1);
      }
      for (const m of missiles) {
        if (!m.active || !m.enemy || !m.target || !m.target.isPlayer || m.lostTrack) continue;
        list.push({ b: relBearing(m.mesh.position), kind: 'msl', g: m.guidance || 'IR', d: m.mesh.position.distanceTo(S.position) });
        level = 3;
      }
      // Task-force search radars painting us (line of sight, 9 km).
      for (const t of taskForceLive()) {
        if (!t.alive) continue;
        const d = t.pos.distanceTo(S.position);
        if (d > 9000 || occludedLive(t.pos, S.position)) continue;
        list.push({ b: relBearing(t.pos), kind: 'paint', d, id: t.id, g: 'RADAR' });
        level = Math.max(level, 1);
      }
    }
    // Under friendly jamming the scope is corrupted: real tracks flicker 50 %,
    // three bogus 'paint' bearings are refreshed every 300 ms.
    if (C.jamming > 0.5) {
      const out = [];
      for (const r of list) if (Math.random() < 0.5) out.push(r);
      const nowMs = performance.now();
      if (nowMs - jamGhostT > 300 || jamBearings.length === 0) {
        jamGhostT = nowMs; jamBearings.length = 0;
        for (let i = 0; i < 3; i++) jamBearings.push((rand() * 2 - 1) * Math.PI);
      }
      for (const b of jamBearings) { out.push({ b, kind: 'paint', d: 800 + rand() * 4000, id: 'JAM' }); level = Math.max(level, 1); }
      C.rwr = out;
    } else C.rwr = list;
    C.rwrLevel = level;
  }
  // Z: ALQ-135 internal jammer, 6 s on then a 14 s capacitor recharge.
  function activateECM() {
    if (C.mcfg && C.mcfg.freeFlight) return false;
    if (!env.isReady() || C.dead || C.ecmState !== 'READY') {
      if (C.ecmState === 'RECHARGE') {
        if (!env.getDrainingBuf() && env.isReady() && !C.dead && C.ecmT <= env.INPUT_BUFFER_S) {
          env.inputBuf.ecm = env.INPUT_BUFFER_S;
          return false;
        }
        say(`ECM RECHARGING — ${C.ecmT.toFixed(1)} S`, 0.9, '#ffbf3f');
      }
      return false;
    }
    C.ecmState = 'ACTIVE'; C.ecmT = ECM_ON;
    say('ALQ-135 ECM ACTIVE — JAMMING', 1.6, '#5fe8ff');
    onSfx('ecm', null, 1);
    return true;
  }
  function updateECM(dt) {
    if (C.ecmState === 'ACTIVE') {
      C.ecmT -= dt;
      // Jamming: each established bandit track has a ~35 %/s chance to break.
      for (const e of enemies) {
        if (e.alive && e.bLock >= B_SOFT && rand() < ECM_BREAK * dt) {
          e.bLock = 0; C.ecmBreaks++;
          say('ECM — ' + (e.type || e.label) + ' LOCK BROKEN', 1.3, '#5fe8ff');
        }
      }
      if (C.ecmT <= 0) { C.ecmState = 'RECHARGE'; C.ecmT = ECM_RECHARGE; say('ECM OFF — RECHARGING', 1.0, '#ffbf3f'); }
    } else if (C.ecmState === 'RECHARGE') {
      C.ecmT -= dt;
      if (C.ecmT <= 0) { C.ecmState = 'READY'; C.ecmT = 0; say('ECM READY', 1.0, '#5fe8ff'); }
    }
  }
  return { relBearing, updateRWR, activateECM, updateECM, ECM_ON, ECM_RECHARGE, ECM_SLOW, ECM_BREAK };
}

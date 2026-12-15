// @ts-check
// ANGELS ZERO — shared bank-to-turn integrator + ace BFM state machine.
// Extracted from combat.js; zero per-frame allocations (module scratch only).
export function createAceBFM(THREE, env) {
  const { S, C, enemies, groundLevel, clamp, D2R, rand, banditFlares, fire, spo,
    G0, YOYO_PITCH, YOYO_E_MARGIN, YOYO_AOFF, YOYO_CLOSE,
    SCIS_R, SCIS_PLAYER_COS, SCIS_FLIP_T, SCIS_G, SCIS_V, COBRA_V, PSM_CD,
    PAIR_SPLIT, PAIR_CONVERGE_R, wrapPi, pFwd } = env;

  /* ---------------------------------------------------------------------------
     Shared bank-to-turn jet integrator. Used by wingmen (enemies keep their
     tuned combat integrator in updateEnemy). All scratch is module-level:
     zero allocations per frame. `lim` is a preallocated constant object.
     --------------------------------------------------------------------------- */
  const _btDir = new THREE.Vector3(), _btPerp = new THREE.Vector3(), _btUp = new THREE.Vector3(),
    _btRight = new THREE.Vector3(), _btLift = new THREE.Vector3(), _btAcc = new THREE.Vector3(),
    _btAhead = new THREE.Vector3(), _btF = new THREE.Vector3(), _btOrg = new THREE.Vector3(),
    _btQ = new THREE.Quaternion(), _btM = new THREE.Matrix4(), _btZax = new THREE.Vector3(0, 0, 1);
  function flyBTT(a, desDir, desSpeed, dt, lim) {
    const G = 9.81, v0 = Math.max(a.speed || 100, 60);
    desSpeed = Math.max(desSpeed, lim.vMin || 100);
    _btDir.copy(desDir);
    // Terrain look-ahead: blend the demand upward before the predicted path hits the floor.
    const minAGL = lim.minAGL || 0;
    if (minAGL > 0) {
      _btAhead.copy(a.fwd).multiplyScalar(Math.min(v0 * 2, 700)).add(a.pos);
      const curFloor = groundLevel(a.pos.x, a.pos.z);
      const aheadFloor = groundLevel(_btAhead.x, _btAhead.z) + minAGL;
      if (a.pos.y < curFloor + minAGL * 0.5 && a.fwd.y < 0.25) _btDir.y = Math.max(_btDir.y, 0.35);
      else if (aheadFloor > a.pos.y && a.fwd.y < 0.15) _btDir.y += clamp((aheadFloor - a.pos.y) / 400, 0, 0.5);
    }
    _btDir.normalize();
    const cosA = clamp(a.fwd.dot(_btDir), -1, 1), ang = Math.acos(cosA);
    _btPerp.copy(_btDir).addScaledVector(a.fwd, -cosA);
    if (_btPerp.lengthSq() < 1e-8) _btPerp.copy(_btUp.set(0, 1, 0)); else _btPerp.normalize();
    _btUp.set(0, 1, 0);
    _btRight.crossVectors(a.fwd, _btUp);
    if (_btRight.lengthSq() < 1e-6) _btRight.set(1, 0, 0); else _btRight.normalize();
    const maxG = lim.maxG || 6, rollRate = lim.rollRate || 2.6;
    const omega = Math.min(ang * 1.4, (maxG * G) / v0);
    const bankT = clamp(Math.atan2(-_btPerp.dot(_btRight), _btPerp.dot(_btUp)), -1.4, 1.4);
    const err = wrapPi(bankT - (a.bank || 0)), dB = clamp(err, -rollRate * dt, rollRate * dt);
    a.bank = wrapPi((a.bank || 0) + dB);
    _btLift.copy(_btUp).multiplyScalar(Math.cos(a.bank)).addScaledVector(_btRight, -Math.sin(a.bank));
    const n = clamp(omega * v0, 0, maxG * G);
    a.gNow = n / G;
    _btAcc.copy(_btLift).multiplyScalar(n).addScaledVector(_btUp, -G);
    a.fwd.addScaledVector(_btAcc, dt / v0).normalize();
    // Throttle lag + induced drag; afterburner only when the demand is large.
    const dv = desSpeed - a.speed;
    const rate = dv > 0 ? (lim.accAB || lim.acc || 9) : (lim.dec || 14);
    const induced = 0.08 * Math.max(0, a.gNow * a.gNow - 1);
    a.speed += clamp(dv, -rate * dt, rate * dt) - induced * dt;
    a.speed = clamp(a.speed, 60, lim.vMax || 340);
    a.ab = dv > 25 ? 1 : Math.max(0, (a.ab || 0) - dt);
    _btM.lookAt(_btOrg, a.fwd, _btUp);
    a.quat.setFromRotationMatrix(_btM).multiply(_btQ.setFromAxisAngle(_btZax, a.bank));
    a.vel.copy(a.fwd).multiplyScalar(a.speed);
    a.pos.addScaledVector(a.vel, dt);
    if (minAGL > 0) {
      const floorY = groundLevel(a.pos.x, a.pos.z) + 10;
      if (a.pos.y < floorY) {
        a.pos.y = floorY;
        a.fwd.y = Math.max(a.fwd.y, 0.15); a.fwd.normalize();
      }
    }
    return Math.abs(a.gNow);
  }

  // ---- Ace BFM: preallocated output struct + scratch (no per-frame allocation).
  const _bfmOut = { maxG: 0, useAB: false, bankOverride: null, desSpeed: 0 };
  const _bfmDir = new THREE.Vector3(), _bfmUp = new THREE.Vector3(), _bfmRight = new THREE.Vector3(),
    _bfmLead = new THREE.Vector3(), _bfmLos = new THREE.Vector3(), _bfmMate = new THREE.Vector3(),
    _bfmAim = new THREE.Vector3(), _bfmRel = new THREE.Vector3();
  function aceEnergy(a) {
    const p = a.pos || a.position, v = a.vel || a.velocity;
    const sp = v ? v.lengthSq() : (a.speed || 0) * (a.speed || 0);
    return (p ? p.y : 0) + sp / (2 * G0);
  }
  function enemyCM(e, kind, seduce) {
    if (kind === 'FLARE') {
      if (e.decoys > 0) { banditFlares(e); e.decoys--; }
    } else if (e.decoys > 0 && e.chaffN > 0) {
      e.chaffN--;
      for (let i = 0; i < 36; i++) {
        fire.spawn(spo(e.pos.x + (rand() - 0.5) * 10, e.pos.y + (rand() - 0.5) * 8, e.pos.z + (rand() - 0.5) * 10, (rand() - 0.5) * 14, (rand() - 0.5) * 8, (rand() - 0.5) * 14, 0.7 + rand(), 0.7, 0.25, 0.76, 0.76, 0.78, 0.75, 2.8));
      }
    }
    if (env.debug) console.log('[ANGELS_ZERO] ace cm kind=' + kind + ' seduced=' + !!seduce);
  }

  // Module-scope state setter — no closure allocation on the BFM hot path.
  function enterState(B, state, dur) {
    B.st = state; B.t = 0; B.dur = dur || 0; B.phase = '';
    if (env.debug) console.log('[ANGELS_ZERO] ace bfm=' + state);
  }
  // Returns true when a BFM state overrode the normal combat AI for this frame.
  // Priority: defensive jink > post-stall > offensive displacement > energy
  // tactics > merge lead > pair bracket > plain pursuit.
  function aceBFM(e, dt, toP, dist, playerActive, desired, out) {
    if (!(e.aceFlight || e.ace || e.isAce) || !playerActive) return false;
    if (!e.bfm) e.bfm = { st: 'ENGAGE', t: 0, phase: '', flip: 1, flipT: 0, pairT: 0, role: 'LEAD',
      cd: 0, commit: 0, bank: 0, vert: 0, roll: 0, dur: 0 };
    const B = e.bfm;
    B.t += dt; B.flipT -= dt;
    B.cd = Math.max(0, (B.cd || 0) - dt);
    B.commit = Math.max(0, (B.commit || 0) - dt);
    pFwd.set(0, 0, -1).applyQuaternion(S.quaternion);
    _bfmLos.copy(toP).normalize();
    _bfmAim.copy(_bfmLos).negate();                       // player -> ace unit vector
    const playerOn = pFwd.dot(_bfmAim) > SCIS_PLAYER_COS;  // player nose at the ace
    const gunLine = pFwd.dot(_bfmAim) > 0.92;              // tight guns solution
    const behind = e.fwd.dot(_bfmLos) < 0;
    const aceOn = e.fwd.dot(_bfmLos) > Math.cos(60 * D2R);
    const aoff = Math.acos(clamp(e.fwd.dot(_bfmLos), -1, 1));
    _bfmRel.copy(S.velocity).sub(e.vel);
    const closure = -_bfmRel.dot(_bfmLos);
    const dE = aceEnergy(e) - aceEnergy(S);
    const gCap = Math.min(10.2, e.gMax || 9.2);
    let changed = false;
    const _enter = (state, dur) => {
      B.st = state; B.t = 0; B.dur = dur || 0; B.phase = ''; changed = true;
      if (env.debug) console.log('[ANGELS_ZERO] ace bfm=' + state);
    };

    /* ---- state timeouts / commitment ------------------------------------- */
    if (B.st === 'PRE_MERGE_LEAD' && (dist < 1350 || B.t > 4)) enterState(B,'ENGAGE');
    if (B.st === 'BREAK_JINK' && (B.t > 4.5 || (B.t > 1.2 && dist > 1800 && !playerOn))) { enterState(B,'ENGAGE'); B.cd = 1.2; }
    if (B.st === 'LOW_YOYO' && (B.t >= B.dur || e.speed <= 215 || dist > 3000)) { enterState(B,'ENGAGE'); B.cd = 2.5; }
    if (B.st === 'LAG_ROLL' && B.t >= 1.4) { enterState(B,'ENGAGE'); B.cd = 1.8; }
    if (B.st === 'BREAK_SCISSORS' && B.t > 5) enterState(B,'ENGAGE');
    if ((B.st === 'COBRA' || B.st === 'KULBIT') && B.t > (B.dur || 2.4)) enterState(B,'ENGAGE');

    /* ---- defensive: rolling scissors / out-of-plane guns defense --------- */
    const jinkNow = dist < 1450 && (playerOn || (e.duel && dist < 1100 && gunLine));
    if (jinkNow && B.st !== 'BREAK_JINK' && B.commit <= 0) {
      B.flip = rand() < 0.5 ? -1 : 1; B.flipT = 0.95 + rand() * 0.4;
      B.bank = B.flip * (115 + rand() * 20) * D2R; B.vert = B.flip > 0 ? 0.45 : -0.35;
      B.commit = 1.2; enterState(B,'BREAK_JINK', 4.5);
    }
    if (B.st === 'BREAK_JINK') {
      B.commit = Math.max(B.commit, 0.01);
      if (B.flipT <= 0) {
        B.flip = -B.flip; B.flipT = 0.95 + rand() * 0.4;
        B.bank = B.flip * (115 + rand() * 20) * D2R; B.vert = B.flip > 0 ? 0.45 : -0.35;
      }
      _bfmUp.set(0, 1, 0);
      _bfmRight.crossVectors(e.fwd, _bfmUp).normalize();
      desired.copy(e.fwd).addScaledVector(_bfmRight, B.flip * 0.95).addScaledVector(_bfmUp, B.vert).normalize();
      out.maxG = Math.min(10.2, Math.max(9.5, gCap)); out.useAB = true; out.desSpeed = SCIS_V;
      out.bankOverride = B.bank;
      if (e.speed < COBRA_V && (e.psmCD || 0) <= 0 && closure > 40 && dist < 850) {
        e.psm = { kind: 'COBRA', t: 0, dur: 2.2 }; e.psmCD = PSM_CD; e.speed *= 0.55;
        enterState(B,'COBRA', 2.4);
        return true;
      }
      return true;
    }
    if (B.st === 'COBRA' || B.st === 'KULBIT') {
      desired.copy(e.fwd);
      out.maxG = 4; out.desSpeed = SCIS_V; out.bankOverride = null;
      return true;
    }

    /* ---- post-stall follow-up from the jink (player overshooting) --------- */
    if (B.st !== 'BREAK_JINK' && e.speed < COBRA_V && (e.psmCD || 0) <= 0 && closure > 40 && dist < 850 && behind && B.cd <= 0) {
      e.psm = { kind: 'COBRA', t: 0, dur: 2.2 }; e.psmCD = PSM_CD; e.speed *= 0.55;
      enterState(B,'COBRA', 2.4);
      return true;
    }

    /* ---- committed energy / displacement states -------------------------- */
    if (B.st === 'HIGH_YOYO') {
      if (B.phase === 'CLIMB' && B.t >= 1.8) { B.phase = 'ROLL'; B.t = 0; changed = true; }
      else if (B.phase === 'ROLL' && B.t >= 0.5) { B.phase = 'DIVE'; B.t = 0; changed = true; }
      else if (B.phase === 'DIVE' && B.t >= 1.8) { enterState(B,'ENGAGE'); B.cd = 1.5; }
      if (changed && env.debug) console.log('[ANGELS_ZERO] ace yoyo ph=' + B.phase);
      _bfmUp.set(0, 1, 0);
      _bfmRight.crossVectors(e.fwd, _bfmUp).normalize();
      if (B.phase === 'CLIMB') desired.copy(e.fwd).addScaledVector(_bfmUp, YOYO_PITCH * 0.6).addScaledVector(_bfmRight, -0.25).normalize();
      else if (B.phase === 'ROLL') { desired.copy(e.fwd).addScaledVector(_bfmUp, YOYO_PITCH).normalize(); out.bankOverride = 160 * D2R; }
      else {
        const tof = dist / Math.max(e.speed + 300, 1);
        _bfmLead.copy(toP).addScaledVector(S.velocity, tof);
        desired.copy(_bfmLead).sub(e.pos).normalize().addScaledVector(_bfmUp, -0.3).normalize();
      }
      out.maxG = gCap; out.useAB = B.phase !== 'DIVE';
      return true;
    }
    if (B.st === 'LOW_YOYO') {
      _bfmUp.set(0, 1, 0);
      const tof = dist / Math.max(e.speed + 300, 1);
      _bfmLead.copy(toP).addScaledVector(S.velocity, tof);
      desired.copy(_bfmLead).sub(e.pos).normalize().addScaledVector(_bfmUp, -0.45).normalize();
      out.maxG = gCap; out.useAB = true; out.desSpeed = 215;
      return true;
    }
    if (B.st === 'LAG_ROLL') {
      B.roll = wrapPi((B.roll || 0) + (2 * Math.PI / 1.4) * dt);        // full displacement roll
      _bfmUp.set(0, 1, 0);
      desired.copy(e.fwd).addScaledVector(_bfmUp, 0.55 * Math.sin(B.roll)).normalize();
      out.maxG = gCap * 0.85; out.useAB = false; out.desSpeed = e.cruise;
      out.bankOverride = B.roll;
      return true;
    }
    if (B.st === 'BREAK_SCISSORS') {
      if (B.flipT <= 0) { B.flip = -B.flip; B.flipT = SCIS_FLIP_T[0] + rand() * (SCIS_FLIP_T[1] - SCIS_FLIP_T[0]); }
      _bfmUp.set(0, 1, 0);
      _bfmRight.crossVectors(e.fwd, _bfmUp).normalize();
      desired.copy(e.fwd).addScaledVector(_bfmRight, B.flip * 0.9).addScaledVector(_bfmUp, 0.35 * B.flip).normalize();
      out.maxG = SCIS_G; out.useAB = false; out.desSpeed = SCIS_V;
      out.bankOverride = B.flip * 135 * D2R;
      return true;
    }

    /* ---- entries from plain pursuit -------------------------------------- */
    // Offensive displacement roll: stay on the 3/9 line, bleed closure.
    if (aceOn && dist < 750 && closure > 65 && !behind && B.st === 'ENGAGE' && B.cd <= 0) {
      B.roll = 0; enterState(B,'LAG_ROLL', 1.4);
      return false;
    }
    // High yo-yo: overshoot prevention with an energy edge (frame 1 now applies).
    if (aceOn && dist < 1500 && (closure > YOYO_CLOSE || aoff > YOYO_AOFF) && dE >= YOYO_E_MARGIN && B.t > 2) {
      B.phase = 'CLIMB'; enterState(B,'HIGH_YOYO', 0);
      if (env.debug) console.log('[ANGELS_ZERO] ace yoyo ph=CLIMB');
      return true;
    }
    // Low yo-yo: corner-speed gain when slow, off-angle and inside the turn circle.
    if (B.st === 'ENGAGE' && aoff > 28 * D2R && dist > 550 && dist < 2400 && e.speed < 245 && e.pos.y > 550 && B.cd <= 0) {
      enterState(B,'LOW_YOYO', 1.6 + rand() * 0.6);
      return false;
    }
    // Head-on offset + snap turn across the merge.
    if (B.st === 'ENGAGE' && dist > 1800 && dist < 5500 && closure > 240 && !behind) {
      B.flip = rand() < 0.5 ? -1 : 1; enterState(B,'PRE_MERGE_LEAD', 4);
      return false;
    }
    // Classic scissors as the last defensive resort.
    if (behind && dist < SCIS_R && playerOn) {
      B.flip = rand() < 0.5 ? -1 : 1; B.flipT = SCIS_FLIP_T[0] + rand() * (SCIS_FLIP_T[1] - SCIS_FLIP_T[0]);
      enterState(B,'BREAK_SCISSORS', 5);
      return false;
    }

    /* ---- pair bracket / drag-and-bag while two aces are alive ------------ */
    if (C.acePair && C.acePair.length === 2) {
      const mateIdx = C.acePair[0] === e.id ? C.acePair[1] : C.acePair[1] === e.id ? C.acePair[0] : -1;
      const mate = mateIdx >= 0 ? enemies[mateIdx] : null;
      if (mate && mate.alive) {
        _bfmMate.copy(mate.pos).sub(S.position);
        const mt = _bfmMate.length();
        if (dist > PAIR_CONVERGE_R) {
          const off = Math.tan(PAIR_SPLIT) * Math.min(dist, 3000) * 0.5;
          _bfmRight.crossVectors(_bfmLos, _bfmUp.set(0, 1, 0)).normalize();
          desired.addScaledVector(_bfmRight, (e.id === C.acePair[0] ? -1 : 1) * off).normalize();
        }
        if (playerOn && dist < 2500 && mt < 4000) {
          const role = e.id === C.acePair[0] ? 'DRAG' : 'BAG';
          if (B.role !== role) {
            B.role = role;
            if (role === 'DRAG' && env.onWing) env.onWing('CRIMSON-2: SHE\'S ON YOU — DRAGGING HIM TO ME', 'CRIMSON-2', '#ff3b5c');
          }
          if (role === 'DRAG') { desired.copy(e.pos).sub(S.position).normalize(); out.useAB = true; out.desSpeed = e.abSpeed; }
          else {
            const tof = dist / Math.max(e.speed + 300, 1);
            desired.copy(toP).addScaledVector(S.velocity, tof).sub(e.pos).normalize();
          }
          return true;
        }
      }
    }
    return false;
  }
  return {
    flyBTT, updateAceBFM: aceBFM, enemyCM,
    get bfmOut() { return _bfmOut; },
    get los() { return _bfmLos; }, get up() { return _bfmUp; }, get mate() { return _bfmMate; }
  };
}

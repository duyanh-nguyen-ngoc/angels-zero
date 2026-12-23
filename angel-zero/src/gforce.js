// @ts-check
// ANGELS ZERO - pilot G measurement, structural limits and physiology.
// One preallocated state object (`state.gf`), zero per-frame heap allocations.
// Receives THREE from the host: no bare 'three' import so modulepreload stays safe.
export function createGForce(THREE, env) {
  const { state, AC, storeCounts, getDifficulty, getBeatPhase, nogloc, Q, DEBUG } = env;
  const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
  const smooth = THREE.MathUtils.smoothstep;
  const D2R = Math.PI / 180;

  // Scratch, all module/instance scope — never allocated in tick/updateHead.
  const _vPrev = new THREE.Vector3(), _a = new THREE.Vector3(), _aF = new THREE.Vector3(), _tmp = new THREE.Vector3();
  const _qInv = new THREE.Quaternion();
  const G_VEC = new THREE.Vector3(0, -9.81, 0);
  let seeded = false;

  const TUNE = {
    ROOKIE: { delay: 0.15, gloc: false },
    NORMAL: { delay: 0.25, gloc: true },
    ACE: { delay: 0.45, gloc: true }
  };
  const GLOC_T = 3.0, GLOC_WAKE_S = 0.8, GLOC_EXTRA = 0;
  const AGSM_RAMP = 0.20, AGSM_DECAY = 1.0;
  const STAMINA_DRAIN = 0.028, PERFUSION_DRAIN = 0.055, ONSET_CAP = 1.25;

  const gf = {
    gX: 0, gY: 0, gZ: 1, gZRaw: 1, gFelt: 1, onset: 0,
    maxStructuralG: AC.gMaxClean || 9, minStructuralG: AC.gMin || -3,
    isOverG: false, overGT: 0, overGCount: 0, overGPeak: 0,
    stamina: 1, perfusion: 1, tolerance: 4.2, agsm: 0, suit: 0, agsmT: 0,
    phase: 'NORMAL', glocT: 0, wakeT: 0, glocExtra: 0,
    greyout: 0, tunnel: 0, redout: 0, blackout: 0,
    pilotK: 1, lookScale: 1, buffet: 0, pushPull: 0, gPeakAlias: 0,
    head: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, pitch: 0, bx: 0, by: 0 }
  };
  state.gf = gf;
  state.gHead = new THREE.Vector3();
  const postPack = { perfusion: 1, pulse: 0, wake: 0, strength: 1, blackout: 0 };
  const audioPack = { perfusion: 1, stamina: 1, agsm: 0, buffet: 0, overG: false, gZ: 1, gloc: false, exertion: 0 };

  const pinPerf = DEBUG && Q.has('perf') ? Number(Q.get('perf')) : NaN;
  const startStamina = DEBUG && Q.has('stamina') ? clamp(Number(Q.get('stamina')) || 0, 0, 1) : 1;
  const agsmMode = DEBUG && Q.has('agsm') ? String(Q.get('agsm')) : 'auto';
  gf.stamina = startStamina;

  function resetVelocity() { seeded = false; }

  function measure(dt, ctx) {
    if (dt < 1e-4) return;
    if (ctx.aeroAcc) {
      // Exact specific force from flight.js (zero AoA-coupling spike).
      const k = 1 - Math.exp(-dt / 0.06);
      _aF.x += (ctx.aeroAcc.x - _aF.x) * k;
      _aF.y += (ctx.aeroAcc.y - _aF.y) * k;
      _aF.z += (ctx.aeroAcc.z - _aF.z) * k;
      _tmp.copy(_aF).divideScalar(9.81);
      _tmp.applyQuaternion(_qInv.copy(state.quaternion).invert());
      const prev = gf.gZ;
      gf.gX = _tmp.x; gf.gZRaw = _tmp.y; gf.gZ = _tmp.y; gf.gY = -_tmp.z;
      const rawOnset = (gf.gZ - prev) / dt;
      gf.onset += (clamp(rawOnset, -60, 60) - gf.onset) * Math.min(1, dt / 0.08);
      return;
    }
    const vel = ctx.velocity || state.velocity;
    if (!seeded) { _vPrev.copy(vel); seeded = true; return; }
    _a.copy(vel).sub(_vPrev);
    const dv = _a.length();
    if (dv > 40 || dv / dt > 30 * G_VEC.length()) {
      _vPrev.copy(vel);                     // discontinuity: hold the last filtered acceleration
    } else {
      _a.divideScalar(dt);
      const k = 1 - Math.exp(-dt / 0.06);
      _aF.x += (_a.x - _aF.x) * k; _aF.y += (_a.y - _aF.y) * k; _aF.z += (_a.z - _aF.z) * k;
      _tmp.copy(_aF).sub(G_VEC).divideScalar(G_VEC.length());
      _tmp.applyQuaternion(_qInv.copy(state.quaternion).invert());
      const prev = gf.gZ;
      gf.gX = _tmp.x; gf.gZRaw = _tmp.y; gf.gZ = _tmp.y; gf.gY = -_tmp.z;
      const rawOnset = (gf.gZ - prev) / dt;
      gf.onset += (clamp(rawOnset, -60, 60) - gf.onset) * Math.min(1, dt / 0.08);
    }
    _vPrev.copy(vel);
  }

  function tick(dt, ctx) {
    if (!ctx) ctx = gf._ctx || (gf._ctx = {});
    const active = !!ctx.active;
    measure(dt, ctx);
    gf.gFelt = ctx.gFelt || 0;
    if (ctx.overrideG) {
      gf.gZ = ctx.overrideG; gf.gZRaw = ctx.overrideG;
      gf.gX = 0; gf.gY = 0;
    }

    // Structural limit: external heavy stores only. Internal fuel / AAM bays never
    // reduce the clean 9 G envelope (ACE DUEL and F-22A stay at full authority).
    const st = storeCounts();
    const heavyK = clamp((st.bomb || 0) / 12, 0, 1);
    gf.maxStructuralG = lerp(AC.gMaxClean || 9, AC.gMaxHeavy || 7, heavyK);
    gf.minStructuralG = AC.gMin || -3;

    // Over-G with hysteresis (0.15 s to set, clear only below limit - 0.3).
    const over = gf.gZ > gf.maxStructuralG + 0.15 || gf.gZ < gf.minStructuralG - 0.15;
    if (over) {
      gf.overGT += dt;
      if (!gf.isOverG && gf.overGT >= 0.15) { gf.isOverG = true; gf.overGCount++; }
    } else {
      gf.overGT = 0;
      if (gf.isOverG && gf.gZ < gf.maxStructuralG - 0.3 && gf.gZ > gf.minStructuralG + 0.3) gf.isOverG = false;
    }
    if (gf.gZ > gf.overGPeak) gf.overGPeak = gf.gZ;

    // ---- physiology ---------------------------------------------------------
    const tune = TUNE[getDifficulty()] || TUNE.NORMAL;
    // A scripted maximum-effort G step is treated as a committed High-G pull:
    // the pilot is pre-straining, so the onset delay does not apply.
    const gz = gf.gZ, mag = Math.abs(gz), highG = !!state.highG || !!ctx.overrideG;
    if (active) {
      // G-suit + automatic AGSM (forgiving arcade curve; Shift pre-strains immediately).
      if (gz > 2.5) gf.suit = Math.min(1, gf.suit + dt / 0.25);
      else if (gz < 2.0) gf.suit = Math.max(0, gf.suit - dt / 0.6);
      const wantStrain = agsmMode === 'hold' || (agsmMode !== 'off' && gz > 5.0);
      if (wantStrain) {
        gf.agsmT += dt;
        if (agsmMode === 'hold' || highG || gf.agsmT >= tune.delay) gf.agsm = Math.min(1, gf.agsm + dt / AGSM_RAMP);
      } else {
        if (gz < 3.5) gf.agsmT = 0;
        gf.agsm = Math.max(0, gf.agsm - AGSM_DECAY * dt);
      }
      if (mag > 5.5) gf.stamina = Math.max(0, gf.stamina - STAMINA_DRAIN * (mag - 5.5) * (0.5 + 0.5 * gf.agsm) * (highG ? 1.15 : 1) * dt);
      else if (mag < 4.5) gf.stamina = Math.min(1, gf.stamina + 0.18 * dt);
    } else {
      gf.suit = Math.max(0, gf.suit - dt / 0.6);
      gf.agsm = Math.max(0, gf.agsm - AGSM_DECAY * dt);
      gf.stamina = Math.min(1, gf.stamina + 0.18 * dt);
    }

    // Push-pull: gentle penalty only after strong negative G (< -2.0 G).
    if (gz < -2.0) gf.pushPull = clamp(gf.pushPull + 0.25 * (-gz - 2.0) * dt, 0, 1.25);
    else gf.pushPull = Math.max(0, gf.pushPull - dt / 5);
    // Tightened high-G tolerance (~7.6 G fresh, ~6.55 G fatigued, ~6.2 G pre-AGSM):
    // normal 4-6 G turns stay clean, while sustained 7-9 G progressively drains into GLOC.
    gf.tolerance = 5.0 + 1.2 * gf.suit + 1.4 * gf.agsm * (0.25 + 0.75 * gf.stamina) - 0.6 * smooth(gf.pushPull, 1.0, 1.25);

    // Perfusion.
    const onsetK = 1 + (ONSET_CAP - 1) * smooth(Math.abs(gf.onset), 1.5, 6);
    if (active && gz > gf.tolerance) gf.perfusion -= PERFUSION_DRAIN * (gz - gf.tolerance) * onsetK * dt;
    else if (active && gz < -2.5) gf.perfusion += 0.06 * (-2.5 - gz) * dt;
    else {
      const rate = gf.perfusion < 1 ? (gz > 5 ? 0.25 : 0.45) : 0.35;
      gf.perfusion += clamp(1 - gf.perfusion, -rate * dt, rate * dt);
    }
    gf.perfusion = clamp(gf.perfusion, 0, 1.5);

    // Phase machine.
    const allowGloc = tune.gloc && !nogloc;
    gf.glocT = Math.max(0, gf.glocT - dt);
    gf.wakeT = Math.max(0, gf.wakeT - dt);
    if (allowGloc && gf.perfusion < 0.25 && gf.glocT <= 0 && gf.phase !== 'GLOC') {
      gf.glocT = GLOC_T + (gf.perfusion < 0.1 ? GLOC_EXTRA * (0.1 - gf.perfusion) / 0.1 : 0);
      gf.glocExtra = gf.perfusion < 0.1 ? 4 : 0;
      gf.phase = 'GLOC';
      if (DEBUG) console.log('[ANGELS_ZERO] gloc enter G=' + gz.toFixed(1));
    }
    if (gf.phase === 'GLOC') {
      gf.perfusion = Math.min(1, gf.perfusion + 0.30 * dt);
      gf.blackout = 1;
      if (gf.glocT <= 0 && gf.perfusion >= 0.45) {
        gf.phase = 'WAKE'; gf.wakeT = GLOC_WAKE_S; gf.blackout = 0;
        if (env.audio && env.audio.gasp) env.audio.gasp(true);
        if (DEBUG) console.log('[ANGELS_ZERO] gloc wake alt=' + Math.round(state.position.y));
      }
    } else if (gf.wakeT > 0) {
      gf.phase = 'WAKE'; gf.blackout = 0;
    } else if (gf.perfusion > 1.10) gf.phase = 'REDOUT';
    else if (gf.perfusion < 0.70) gf.phase = 'GREYOUT';
    else gf.phase = 'NORMAL';

    // Staged progression aligned with gforceShader.js:
    // greyout (0.72 -> 0.35) leads radial tunnel (0.55 -> 0.24), which leads GLOC blackout (< 0.25).
    gf.greyout = 1 - smooth(gf.perfusion, 0.35, 0.72);
    gf.tunnel = 1 - smooth(gf.perfusion, 0.24, 0.55);
    gf.redout = smooth(gf.perfusion, 1.10, 1.45);
    if (gf.phase === 'GLOC') { gf.greyout = 1; gf.tunnel = 1; }
    else gf.blackout = 0;
    if (gf.wakeT > 0) gf.blackout = Math.min(gf.blackout, Math.max(0, gf.wakeT / 0.35 - 1.43));

    // Control authority / free look.
    if (gf.phase === 'GLOC') gf.pilotK = 0;
    else if (gf.phase === 'WAKE') gf.pilotK = lerp(0.2, 1, clamp((GLOC_WAKE_S - gf.wakeT) / 2.5, 0, 1));
    else gf.pilotK = lerp(0.65, 1, smooth(gf.perfusion, 0.25, 0.60));
    gf.pilotK *= 1 - 0.3 * gf.redout;
    gf.lookScale = gf.phase === 'GLOC' ? 0 : lerp(1, 0.45, smooth(gz, 4.0, 8.5));

    // Back-compat aliases (consumers keep working unchanged).
    state.gLoad = gf.gZ;
    state.gStrain = clamp((1 - gf.perfusion) / 0.75, 0, 1);
    state.glocT = gf.glocT;
    state.glocWakeT = gf.wakeT;
    state.gNeg = state.negGStrain = clamp((gf.perfusion - 1) / 0.45, 0, 1);
    state.pilotK = gf.pilotK;
    gf.gPeakAlias = Math.max(gf.gPeakAlias, state.gStrain);
    state.gPeak = gf.gPeakAlias;
    if (state.gStrain < 0.1) gf.gPeakAlias = state.gStrain;
    state.gPushPull = gf.pushPull;
  }

  // Damped spring head rig; deterministic buffet; writes preallocated state.gHead.
  let pitchV = 0;
  function updateHead(dt, view) {
    const active = env.isCameraActive ? env.isCameraActive() : false;
    const h = gf.head;
    const k = 55, zeta = 0.55, damp = 2 * zeta * Math.sqrt(k);
    const gz = gf.gZ;
    const box = AC.headBox || { x: 0.07, yMin: -0.10, yMax: 0.05, zMin: -0.06, zMax: 0.08 };
    const ty = clamp(-0.011 * (gz - 1), box.yMin, box.yMax);
    const tz = clamp(0.012 * gf.gY, box.zMin, box.zMax);
    const tx = clamp(-0.013 * gf.gX, -box.x, box.x);
    let tp = clamp(-0.0045 * (gz - 1), -0.05, 0.03);
    if (gf.phase === 'GLOC') { tp = -0.20; }
    const steps = dt > 1 / 45 ? 2 : 1, sdt = dt / steps;
    for (let i = 0; i < steps; i++) {
      h.vx += (-k * (h.x - tx) - damp * h.vx) * sdt; h.x += h.vx * sdt;
      h.vy += (-k * (h.y - (gf.phase === 'GLOC' ? -0.06 : ty)) - damp * h.vy) * sdt; h.y += h.vy * sdt;
      h.vz += (-k * (h.z - tz) - damp * h.vz) * sdt; h.z += h.vz * sdt;
      pitchV += (-k * (h.pitch - tp) - damp * pitchV) * sdt; h.pitch += pitchV * sdt;
    }
    const aoa = Math.abs(state.alpha || 0) / D2R;
    const amp = 0.0022 * smooth(gz, 5, 9) + 0.0030 * smooth(aoa, 14, 24) + (state.stalled ? 0.002 : 0);
    const t = env.getTime ? env.getTime() : 0;
    const viewK = (view === 'CHASE') ? 0.35 : 1;
    h.bx = amp * (Math.sin(t * Math.PI * 2 * 11.3) + 0.5 * Math.sin(t * Math.PI * 2 * 17.1 + 1.3)) * viewK;
    h.by = amp * 0.7 * (Math.sin(t * Math.PI * 2 * 9.7 + 0.6) + 0.4 * Math.sin(t * Math.PI * 2 * 14.9)) * viewK;
    gf.buffet = clamp(amp / 0.006, 0, 1);
    state.gHead.set(active ? h.x : 0, active ? h.y : 0, active ? h.z : 0);
    return state.gHead;
  }

  function post(view) {
    postPack.perfusion = Number.isFinite(pinPerf) ? pinPerf : gf.perfusion;
    const beatAge = getBeatPhase ? (performance.now() / 1000 - getBeatPhase()) : 99;
    postPack.pulse = beatAge >= 0 && beatAge < 0.28 ? (1 - beatAge / 0.28) * (1 - beatAge / 0.28) : 0;
    postPack.wake = gf.wakeT > 0 ? clamp(gf.wakeT / GLOC_WAKE_S, 0, 1) * 0.55 : 0;
    postPack.strength = view === 'CHASE' ? 0.35 : 1;
    postPack.blackout = view === 'CHASE' ? Math.min(0.85, gf.blackout) : gf.blackout;
    return postPack;
  }

  function audioMix() {
    audioPack.perfusion = gf.perfusion; audioPack.stamina = gf.stamina;
    audioPack.agsm = gf.agsm; audioPack.buffet = gf.buffet;
    audioPack.overG = gf.isOverG; audioPack.gZ = gf.gZ;
    audioPack.gloc = gf.phase === 'GLOC';
    // Sustained high-rate rolling / inverted segments count as pilot exertion.
    audioPack.exertion = Math.max(gf.agsm, smooth(Math.abs(state.rollRate || 0), 1.5, 4), gf.gZ < -1.5 ? 0.6 : 0);
    return audioPack;
  }

  function debug() {
    return { gX: +gf.gX.toFixed(2), gY: +gf.gY.toFixed(2), gZ: +gf.gZ.toFixed(2), gFelt: +gf.gFelt.toFixed(2),
      maxG: +gf.maxStructuralG.toFixed(2), overG: gf.isOverG, peak: +gf.overGPeak.toFixed(2),
      stam: +gf.stamina.toFixed(2), perf: +gf.perfusion.toFixed(2), tol: +gf.tolerance.toFixed(2),
      agsm: +gf.agsm.toFixed(2), phase: gf.phase, pilotK: +gf.pilotK.toFixed(2),
      head: [+gf.head.x.toFixed(3), +gf.head.y.toFixed(3), +gf.head.z.toFixed(3)], look: +gf.lookScale.toFixed(2) };
  }

  return { state: gf, tick, resetVelocity, updateHead, post, audioMix, debug };
}

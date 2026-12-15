// @ts-check
// ANGELS ZERO — style combo multiplier + style feed (extracted from combat.js).
// Seam shape (winner of the Phase 1 A/B prototype, see scratch/demolition_audit.md):
// an env-closure factory `createScoring(env)` returning named step functions over
// the host's live combat state — same shape as combat_countermeasures.js, so the
// seam stays uniform across the demolition series. All per-frame work is scalar
// or reuses the host's fixed arrays; only style-feed pushes allocate (bounded, 6).

/**
 * @typedef {Object} ScoringEnv
 * @property {any} S player state (position, speed)
 * @property {any} C combat state (score, comboMult/Timer, styleFeed, flares, gun heat...)
 * @property {(x:number,z:number) => number} terrainHeight
 * @property {{ canyonX?: (z:number) => number, bridges?: any[], onRadio?: (kind:string, o:any) => void, onSfx?: (kind:string, pos?:any, scale?:number) => void, debug?: boolean }} [env]
 * @property {() => void} onFlareRefillFull
 * @property {number} GUN_RESUME
 * @property {number} LIMP_SAVE_PTS
 * @property {number} BW_PTS
 * @property {number} INTR_BONUS
 */

/**
 * @param {ScoringEnv} env
 * @returns {{ awardStyle: (kind:string, sub?:string) => void, refreshCombo: () => void, noteSweepKill: () => void, checkCloseCall: (m:any, pos:any) => void, updateStyle: (dt:number, playerActive:boolean) => void, STYLE: Record<string, { text:string, pts:number, mult:number, color:string }> }}
 */
export function createScoring(env) {
  const { S, C } = env;
  const terrainHeight = env.terrainHeight;
  const onFlareRefillFull = env.onFlareRefillFull;
  const GUN_RESUME = env.GUN_RESUME;
  const e = env.env || {};
  const COMBO_MAX = 5, COMBO_T = 12, SWEEP_WIN = 2.5, CLOSE_R = 95, THREAD_CD = 10;
  const DANGER_AGL = 220 * 0.3048, DANGER_SPD = 380 / 1.94384, THREAD_SPD = 380 / 1.94384;
  const STYLE = {
    KILL:          { text: 'TARGET DESTROYED', pts: 0, mult: 0.5, color: '#58ff9a' },
    ACE_KILL:      { text: 'ACE KILL',      pts: 5000, mult: 1.0, color: '#ff3b5c' },
    WING_RIP:      { text: 'WING RIP',      pts: 300, mult: 0.5,  color: '#ffd45a' },
    WING_SAVED:    { text: 'WINGMAN SAVED', pts: env.LIMP_SAVE_PTS, mult: 0, color: '#5fe8ff' },
    GUNS_KILL:     { text: 'GUNS KILL',     pts: 400, mult: 0.5,  color: '#58ff9a' },
    SWEEP:         { text: '4AAM SWEEP',    pts: 500, mult: 0.75, color: '#ffd45a' },
    CLOSE_CALL:    { text: 'CLOSE CALL',    pts: 250, mult: 0.5,  color: '#58ff9a' },
    BRIDGE_THREAD: { text: 'BRIDGE THREAD', pts: 600, mult: 1.0,  color: '#ffd45a' },
    DANGER_CLOSE:  { text: 'DANGER CLOSE',  pts: 0,   mult: 0,    color: '#ffb838' },
    PSM:           { text: 'POST-STALL',    pts: 400, mult: 0.5,  color: '#00ff66' },
    QUAD_SPLASH:   { text: 'QUAD SPLASH',   pts: 0,   mult: 0,    color: '#ffd45a' },
    BROKEN_WING:   { text: 'BROKEN WING',    pts: env.BW_PTS, mult: 1.0, color: '#ffd45a' },
    INTRUSION:     { text: 'CRIMSON DOWN',   pts: env.INTR_BONUS, mult: 0.5, color: '#ff3b5c' }
  };
  Object.assign(C, { comboMult: 1, comboTimer: 0, comboMax: COMBO_MAX, comboWindow: COMBO_T, comboBonus: 0,
    styleFeed: [], styleCounts: {}, dangerClose: false, dangerMult: 1 });
  let scoreSeen = C.score || 0, styleClock = 0, sweepKills = [], sweepAwardT = -99, dangerFeedT = -99;
  const threadCD = [], threadSide = [];
  function refreshCombo() { if (C.comboMult > 1) C.comboTimer = COMBO_T; }
  function awardStyle(kind, sub) {
    const s = STYLE[kind];
    C.styleCounts[kind] = (C.styleCounts[kind] || 0) + 1;
    if (s.mult) { C.comboMult = Math.min(COMBO_MAX, +(C.comboMult + s.mult).toFixed(2)); C.comboTimer = COMBO_T; }
    if (s.pts) C.score += s.pts;
    if (e.onRadio && kind !== 'KILL' && kind !== 'GUNS_KILL') e.onRadio(kind, { sub });
    const nowMs = performance.now();
    if (!C.refillFlash) C.refillFlash = { gun: 0, flr: 0 };
    let refill = '', vent = false, flr = false;
    if (kind === 'WING_RIP') {
      C.gunHeat *= 0.5;                                                   // vent half the barrel heat
      if (C.gunOverheat && C.gunHeat < GUN_RESUME) C.gunOverheat = false;
      vent = true; C.refillFlash.gun = nowMs;
    }
    if (kind === 'WING_RIP' || kind === 'GUNS_KILL') {
      const had = C.flares;
      C.flares = Math.min(C.flareMax, C.flares + 1);
      if (C.flares >= C.flareMax) onFlareRefillFull();
      flr = C.flares > had;
      if (flr) C.refillFlash.flr = nowMs;
      refill = vent ? (flr ? 'HEAT -50% // +1 FLR' : 'HEAT -50% // FLR FULL') : flr ? '+1 FLR' : 'FLR FULL';
    }
    if (kind === 'DANGER_CLOSE') refill = 'SCORE x1.5';
    if (s.mult) refill = refill ? `${refill} // x${C.comboMult.toFixed(2).replace(/0$/, '')}` : `x${C.comboMult.toFixed(2).replace(/0$/, '')}`;
    C.styleFeed.push({ text: s.text, pts: s.pts, sub: sub ? `${sub} // ${refill}` : refill, refill: vent || flr, color: s.color, born: nowMs, mult: C.comboMult });
    if (C.styleFeed.length > 6) C.styleFeed.shift();
    if (e.onSfx) {
      if (kind === 'CLOSE_CALL') e.onSfx('whoosh');
      // Confirmation ping pitched up with each combo step (0 = DANGER CLOSE soft tone).
      e.onSfx('style', null, s.mult ? Math.round((C.comboMult - 1) / 0.5) : 0);
      if (vent) e.onSfx('steam');
      if (flr) e.onSfx('clack');
    }
  }
  // 4AAM SWEEP: two or more ripple-salvo kills inside 2.5 s (one award per salvo).
  function noteSweepKill() {
    sweepKills.push(styleClock);
    sweepKills = sweepKills.filter(t => styleClock - t <= SWEEP_WIN);
    if (sweepKills.length >= 2 && sweepKills[0] > sweepAwardT) { sweepAwardT = styleClock; awardStyle('SWEEP', sweepKills.length + ' KILLS'); }
    else refreshCombo();
  }
  // CLOSE CALL: a bandit missile aimed at us passes inside 55 m and opens again without detonating.
  function checkCloseCall(m, pos) {
    if (m.closeCall || m.hitPlayer || !m.target || !m.target.isPlayer) return;
    const d = pos.distanceTo(S.position);
    if (d < m.minD) { m.minD = d; return; }
    if (m.minD < CLOSE_R && d > m.minD + 15) { m.closeCall = true; awardStyle('CLOSE_CALL', Math.round(m.minD) + ' M'); }
  }
  function updateStyle(dt, playerActive) {
    styleClock += dt;
    C.comboPeak = Math.max(C.comboPeak || 1, C.comboMult);         // sortie debrief: peak multiplier
    if (C.comboTimer > 0) { C.comboTimer = Math.max(0, C.comboTimer - dt); if (C.comboTimer <= 0) C.comboMult = 1; }
    if (C.comboMult <= 1) C.comboTimer = 0;
    // DANGER CLOSE
    let danger = false;
    if (playerActive && !C.dead) {
      const p = S.position, th = terrainHeight(p.x, p.z), agl = p.y - Math.max(0, th);
      const inCanyon = e.canyonX && p.z > -10600 && p.z < -5800 && Math.abs(p.x - e.canyonX(p.z)) < 260;
      danger = agl < DANGER_AGL && agl > 0 && S.speed > DANGER_SPD && (th < 0 || inCanyon);
    }
    if (danger && !C.dangerClose && styleClock - dangerFeedT > 6) { dangerFeedT = styleClock; awardStyle('DANGER_CLOSE'); }
    C.dangerClose = danger; C.dangerMult = danger ? 1.5 : 1;
    // BRIDGE THREAD: cross the span's vertical plane under the deck, between the abutments.
    const bridges = e.bridges || [];
    for (let i = 0; i < bridges.length; i++) {
      const b = bridges[i]; threadCD[i] = Math.max(0, (threadCD[i] || 0) - dt);
      if (!playerActive) { threadSide[i] = undefined; continue; }
      const p = S.position, ax = b.b.x - b.a.x, az = b.b.z - b.a.z, L2 = ax * ax + az * az;
      const side = Math.sign(ax * (p.z - b.a.z) - az * (p.x - b.a.x));
      const along = ((p.x - b.a.x) * ax + (p.z - b.a.z) * az) / L2;
      if (threadSide[i] !== undefined && side !== threadSide[i] && side !== 0 && along > 0.04 && along < 0.96 &&
          p.y > 0 && p.y < (b.under != null ? b.under - 3 : b.a.y - 4) && S.speed > THREAD_SPD && threadCD[i] <= 0) {
        threadCD[i] = THREAD_CD;
        awardStyle('BRIDGE_THREAD', Math.round(S.speed * 1.94384) + ' KT');
      }
      if (side !== 0) threadSide[i] = side;
    }
    // Multiplier on every point scored this frame.
    const d = (C.score || 0) - scoreSeen;
    if (d > 0) {
      const k = C.comboMult * C.dangerMult;
      if (k > 1) { const bonus = Math.round(d * (k - 1)); C.score += bonus; C.comboBonus += bonus; }
    }
    scoreSeen = C.score || 0;
    const nowMs = performance.now();
    C.styleFeed = C.styleFeed.filter(s => nowMs - s.born < 3200);
  }
  return { awardStyle, refreshCombo, noteSweepKill, checkCloseCall, updateStyle, STYLE };
}

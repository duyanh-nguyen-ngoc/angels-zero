// @ts-check
// ANGELS ZERO - automatic cockpit look-into-turn & roll look-up (no Alt required).
// Zero per-frame allocations; receives THREE from caller so modulepreload stays safe.
export function createHeadLook(THREE) {
  const clamp = THREE.MathUtils.clamp;
  const smooth = THREE.MathUtils.smoothstep;
  const D2R = Math.PI / 180;

  const MAX_YAW = 28 * D2R;
  const MAX_PITCH = 32 * D2R;
  const GLANCE_HOLD_S = 0.9;

  const state = { yaw: 0, pitch: 0, leanX: 0, glanceEnv: 0, rollUp: 0 };
  let glanceT = 0, wasTurning = false;

  function reset() {
    state.yaw = 0; state.pitch = 0; state.leanX = 0;
    state.glanceEnv = 0; state.rollUp = 0;
    glanceT = 0; wasTurning = false;
  }

  function update(dt, ctx) {
    if (!(dt > 0)) return state;
    const bank = ctx.bank || 0;
    const rollRate = ctx.rollRate || 0;
    const pitchRate = ctx.pitchRate || 0;
    const gZ = ctx.gZ === undefined ? 1 : ctx.gZ;
    const barrelRoll = !!ctx.barrelRoll;
    const suppress = !!ctx.suppress;
    const aimLockK = clamp(ctx.aimLockK || 0, 0, 1);

    const bankAbs = Math.abs(bank);
    const rollAbs = Math.abs(rollRate);
    const bankK = smooth(bankAbs, 12 * D2R, 55 * D2R);
    const rollK = smooth(rollAbs, 0.35, 2.2);
    const pullK = Math.max(smooth(pitchRate, 0.18, 0.95), smooth(gZ, 2.0, 5.5));

    // Brief turn-side glance: snaps to 1.0 on turn entry, holds ~0.9s, then eases to
    // 0.45 on gentle low-G holds so you don't stay stuck sideways; stays 1.0 while pulling.
    const turning = bankAbs > 12 * D2R || rollAbs > 0.35;
    if (turning && !wasTurning) glanceT = GLANCE_HOLD_S;
    wasTurning = turning;
    if (!turning) {
      glanceT = Math.max(0, glanceT - dt * 2.5);
      state.glanceEnv += (0 - state.glanceEnv) * Math.min(1, 6 * dt);
    } else {
      glanceT = Math.max(0, glanceT - dt);
      const tgtEnv = (glanceT > 0 || pullK > 0.3) ? 1.0 : 0.45;
      state.glanceEnv += (tgtEnv - state.glanceEnv) * Math.min(1, (tgtEnv > state.glanceEnv ? 9 : 2.8) * dt);
    }

    // Turn direction: bank < 0 (right wing down) or rollRate < 0 (rolling right) -> yaw < 0 (look right).
    const dirSrc = rollAbs > 0.45 ? rollRate : (bankAbs > 8 * D2R ? bank : 0);
    const dir = dirSrc === 0 ? 0 : (dirSrc > 0 ? 1 : -1);

    const gate = suppress ? 0 : (1 - 0.45 * aimLockK);
    const tgtYaw = clamp(dir * (24 * D2R * bankK * state.glanceEnv + 10 * D2R * rollK), -MAX_YAW, MAX_YAW) * gate;

    // Look up through the upper canopy on banked pulls AND during rapid rolls / barrel rolls / inverted.
    const apexPitch = 28 * D2R * smooth(bankAbs, 20 * D2R, 65 * D2R) * pullK;
    const rollUpK = Math.max(
      smooth(rollAbs, 1.2, 3.2),
      barrelRoll ? 0.85 : 0,
      smooth(bankAbs, 100 * D2R, 150 * D2R)
    );
    state.rollUp = rollUpK;
    const rollUpPitch = 24 * D2R * rollUpK;
    const tgtPitch = clamp(Math.max(apexPitch, rollUpPitch) + 4 * D2R * bankK * state.glanceEnv, 0, MAX_PITCH) * gate;

    const kYaw = Math.min(1, (suppress ? 9.0 : Math.abs(tgtYaw) > Math.abs(state.yaw) ? 6.5 : 4.8) * dt);
    const kPitch = Math.min(1, (suppress ? 9.0 : tgtPitch > state.pitch ? 6.5 : 4.8) * dt);
    state.yaw += (tgtYaw - state.yaw) * kYaw;
    state.pitch += (tgtPitch - state.pitch) * kPitch;
    state.leanX = -0.04 * (state.yaw / MAX_YAW);
    return state;
  }

  return { update, reset, state };
}

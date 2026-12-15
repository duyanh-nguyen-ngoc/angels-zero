// @ts-check
// ANGELS ZERO — Decoupled 3rd-person chase-camera orientation.
// Decomposes directional swing (pitch/yaw + velocity-vector alignment) from axial
// roll (twist around local -Z) using module/instance scratch objects (0 allocs/frame).

export const CHASE_CAM_DEFAULTS = Object.freeze({
  swingLambda: 9.5,
  ffSwingLambda: 7.5,
  velAlign: 0.55,
  rollHalfLife: 0.32,
  horizonLock: 0.55
});

/**
 * @param {any} THREE
 * @param {Partial<typeof CHASE_CAM_DEFAULTS>} [opts]
 */
export function createChaseCam(THREE, opts) {
  const cfg = { ...CHASE_CAM_DEFAULTS, ...(opts || {}) };
  const smooth = THREE.MathUtils.smoothstep;
  const R2D = 180 / Math.PI;
  const AX_Y = new THREE.Vector3(0, 1, 0);

  const frame = new THREE.Quaternion();
  const _nose = new THREE.Vector3();
  const _align = new THREE.Quaternion();
  const _tgtQ = new THREE.Quaternion();
  const _rel = new THREE.Quaternion();
  const _twist = new THREE.Quaternion();
  const _twistInv = new THREE.Quaternion();
  const _swing = new THREE.Quaternion();
  const _dSwing = new THREE.Quaternion();
  const _dTwist = new THREE.Quaternion();
  const _acUp = new THREE.Vector3();
  const _idQ = new THREE.Quaternion();

  let lastRollLagDeg = 0;

  /**
   * Snaps camera orientation immediately to `q` and zeroes roll lag.
   * @param {any} q
   */
  function reset(q) {
    if (q) frame.copy(q);
    lastRollLagDeg = 0;
  }

  /**
   * Updates tuning parameters at runtime (used by A/B eval & presets).
   * @param {Partial<typeof CHASE_CAM_DEFAULTS>} patch
   */
  function setTuning(patch) {
    if (!patch) return;
    if (Number.isFinite(patch.swingLambda)) cfg.swingLambda = patch.swingLambda;
    if (Number.isFinite(patch.ffSwingLambda)) cfg.ffSwingLambda = patch.ffSwingLambda;
    if (Number.isFinite(patch.velAlign)) cfg.velAlign = patch.velAlign;
    if (Number.isFinite(patch.rollHalfLife)) cfg.rollHalfLife = patch.rollHalfLife;
    if (Number.isFinite(patch.horizonLock)) cfg.horizonLock = patch.horizonLock;
  }

  /**
   * Advances `frame` toward `targetQuat` (with velocity-vector swing alignment),
   * damping directional swing tightly and axial roll with frame-rate-independent half-life.
   * @param {number} dt
   * @param {any} targetQuat
   * @param {any} velDir
   * @param {{ freeFlight?: boolean }} [stepOpts]
   */
  function step(dt, targetQuat, velDir, stepOpts) {
    if (!(dt > 0) || !Number.isFinite(dt)) return frame;
    const ff = !!(stepOpts && stepOpts.freeFlight);

    _nose.set(0, 0, -1).applyQuaternion(targetQuat);
    if (velDir && velDir.lengthSq() > 1e-6 && cfg.velAlign > 0) {
      _align.setFromUnitVectors(_nose, velDir);
      _tgtQ.identity().slerp(_align, cfg.velAlign).multiply(targetQuat);
    } else {
      _tgtQ.copy(targetQuat);
    }

    // Relative rotation in camera-local space: frame^-1 * tgtQ
    _rel.copy(frame).invert().multiply(_tgtQ).normalize();
    if (_rel.w < 0) _rel.set(-_rel.x, -_rel.y, -_rel.z, -_rel.w);

    // Swing-twist decomposition around local Z axis (roll): rel = swing * twist
    const twLenSq = _rel.z * _rel.z + _rel.w * _rel.w;
    if (twLenSq > 1e-10) {
      const invLen = 1 / Math.sqrt(twLenSq);
      _twist.set(0, 0, _rel.z * invLen, _rel.w * invLen);
    } else {
      _twist.set(0, 0, 0, 1);
    }
    _twistInv.copy(_twist).conjugate();
    _swing.copy(_rel).multiply(_twistInv).normalize();

    const kSwing = 1 - Math.exp(-(ff ? cfg.ffSwingLambda : cfg.swingLambda) * dt);
    const hl = Math.max(0.01, cfg.rollHalfLife);
    const kTwist = 1 - Math.exp(-Math.LN2 * dt / hl);

    lastRollLagDeg = 2 * Math.atan2(_twist.z, _twist.w) * R2D * (1 - kTwist);

    _dSwing.copy(_idQ).slerp(_swing, kSwing);
    _dTwist.copy(_idQ).slerp(_twist, kTwist);
    frame.multiply(_dSwing).multiply(_dTwist).normalize();
    return frame;
  }

  /**
   * Computes camera.up with pitch/bank-gated partial horizon lock, steep dive
   * overhead blend, and Kulbit/PSM upright blend.
   * @param {any} outUp
   * @param {any} targetQuat
   * @param {{ dive?: number, psmCamK?: number, horiz?: any }} [upOpts]
   */
  function computeUp(outUp, targetQuat, upOpts) {
    const dive = (upOpts && upOpts.dive) || 0;
    const psmCamK = (upOpts && upOpts.psmCamK) || 0;
    const horiz = upOpts && upOpts.horiz;

    outUp.set(0, 1, 0).applyQuaternion(frame);
    if (cfg.horizonLock > 0) {
      _nose.set(0, 0, -1).applyQuaternion(targetQuat);
      _acUp.set(0, 1, 0).applyQuaternion(targetQuat);
      const pitchGate = 1 - smooth(Math.abs(_nose.y), 0.55, 0.82);
      const bankGate = smooth(_acUp.y, -0.85, -0.18);
      const hlBlend = cfg.horizonLock * pitchGate * bankGate;
      if (hlBlend > 1e-4) outUp.lerp(AX_Y, hlBlend);
    }
    if (horiz && dive > 1e-4) outUp.lerp(horiz, dive);
    if (psmCamK > 1e-3) outUp.lerp(AX_Y, psmCamK * (1 - dive));
    if (outUp.lengthSq() < 1e-8) outUp.copy(AX_Y);
    else outUp.normalize();
    return outUp;
  }

  return {
    frame,
    reset,
    step,
    computeUp,
    setTuning,
    get rollLagDeg() { return lastRollLagDeg; },
    get tuning() { return { ...cfg }; }
  };
}

// @ts-check
// ANGELS ZERO — swept multi-point hull collision against terrain + waves.
// The legacy single-point test (center radalt <= 0.5) tunneled through sharp
// ridges at Mach speeds and ignored wave crests entirely. sweptSurfaceHit
// sweeps the airframe's four hull probes (nose, belly, L/R wingtips) along
// prevPos -> pos at <= 3 m sub-steps and tests each against the higher of the
// terrain sampler and the JS wave twin — the exact surface the player sees.
// All scratch state is module-scoped and result objects are reused: the hot
// path allocates nothing per call.

/**
 * @typedef {Object} HullHit
 * @property {boolean} hit impact registered this step
 * @property {number} surf surface height at the contact (m)
 * @property {number} t fraction along the step where contact occurred (0..1)
 * @property {number} probe 0 nose, 1 belly, 2 left wingtip, 3 right wingtip, -1 none
 * @property {number} x world x at contact
 * @property {number} y world y at contact
 * @property {number} z world z at contact
 */

/**
 * @typedef {Object} HullCollisionEnv
 * @property {(x: number, z: number) => number} terrainHeight terrain-only sampler (unclamped)
 * @property {(x: number, z: number) => number} waterHeight wave twin (may return -Infinity off-sea)
 * @property {() => boolean} isExempt true on legal runway surface / carrier deck this step
 */

/**
 * @typedef {Object} HullCollisionOptions
 * @property {number} [noseLen] nose probe ahead of origin (m), default 7.5
 * @property {number} [bellyDrop] belly probe below origin (m), default 1.4
 * @property {number} [wingSpan] wingtip probe lateral offset (m), default 6.5
 * @property {number} [stepSize] sweep sub-step (m), default 3
 * @property {number} [margin] penetration tolerance (m), default 0
 */

/** @type {HullHit} */
const _hit = { hit: false, surf: 0, t: 0, probe: -1, x: 0, y: 0, z: 0 };
const _p = { x: 0, y: 0, z: 0 };
const _axis = { x: 0, y: 0, z: 0 };

/**
 * Rotate vector (vx, vy, vz) by unit quaternion (qx, qy, qz, qw) into `out`.
 * @param {number} qx @param {number} qy @param {number} qz @param {number} qw
 * @param {number} vx @param {number} vy @param {number} vz
 * @param {{ x: number, y: number, z: number }} out
 */
function rotVec(qx, qy, qz, qw, vx, vy, vz, out) {
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  out.x = vx + qw * tx + (qy * tz - qz * ty);
  out.y = vy + qw * ty + (qz * tx - qx * tz);
  out.z = vz + qw * tz + (qx * ty - qy * tx);
}

function reset() {
  _hit.hit = false; _hit.probe = -1; _hit.t = 1; _hit.surf = 0; _hit.x = 0; _hit.y = 0; _hit.z = 0;
}

/**
 * Swept hull-vs-surface test. Probes sit at the nose (+fwd*noseLen), the belly
 * (-up*bellyDrop), and both wingtips (+/-right*wingSpan), rotated by quat each
 * sub-step. A probe hits when its y is at/below
 * max(terrainHeight(x,z), waterHeight(x,z)) + margin at that xz. The FIRST
 * contact along the step wins. Result is the module-shared _hit object.
 * @param {{ x: number, y: number, z: number }} prevPos position at step start
 * @param {{ x: number, y: number, z: number }} pos position at step end
 * @param {{ x: number, y: number, z: number, w: number }} quat airframe orientation
 * @param {HullCollisionEnv} env live samplers + exemption predicate
 * @param {HullCollisionOptions} [opts]
 * @returns {HullHit} shared result object (identical reference every call)
 */
export function sweptSurfaceHit(prevPos, pos, quat, env, opts) {
  const o = opts || {};
  const noseLen = o.noseLen !== undefined ? o.noseLen : 7.5;
  const bellyDrop = o.bellyDrop !== undefined ? o.bellyDrop : 1.4;
  const wingSpan = o.wingSpan !== undefined ? o.wingSpan : 6.5;
  const stepSize = o.stepSize !== undefined ? o.stepSize : 3;
  const margin = o.margin !== undefined ? o.margin : 0;
  reset();
  if (env.isExempt()) return _hit;
  const dx = pos.x - prevPos.x, dy = pos.y - prevPos.y, dz = pos.z - prevPos.z;
  const dist = Math.hypot(dx, dy, dz);
  const steps = Math.max(1, Math.ceil(dist / stepSize));
  const qx = quat.x, qy = quat.y, qz = quat.z, qw = quat.w;
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = prevPos.x + dx * t, cy = prevPos.y + dy * t, cz = prevPos.z + dz * t;
    for (let probe = 0; probe < 4; probe++) {
      let vx = 0, vy = 0, vz = 0;
      if (probe === 0) { vx = 0; vy = 0; vz = -noseLen; }
      else if (probe === 1) { vx = 0; vy = -bellyDrop; vz = 0; }
      else if (probe === 2) { vx = -wingSpan; vy = 0; vz = 0; }
      else { vx = wingSpan; vy = 0; vz = 0; }
      rotVec(qx, qy, qz, qw, vx, vy, vz, _axis);
      _p.x = cx + _axis.x; _p.y = cy + _axis.y; _p.z = cz + _axis.z;
      if (!Number.isFinite(_p.x) || !Number.isFinite(_p.y) || !Number.isFinite(_p.z)) {
        _p.x = cx; _p.y = cy; _p.z = cz;
      }
      const th = typeof env.terrainHeight === 'function' ? env.terrainHeight(_p.x, _p.z) : -Infinity;
      const wh = typeof env.waterHeight === 'function' ? env.waterHeight(_p.x, _p.z) : -Infinity;
      const surf = Math.max(th, wh) + margin;
      if (Number.isFinite(surf) && _p.y <= surf) {
        _hit.hit = true; _hit.probe = probe; _hit.t = t; _hit.surf = surf;
        _hit.x = _p.x; _hit.y = _p.y; _hit.z = _p.z;
        return _hit;
      }
    }
  }
  return _hit;
}

/**
 * Create a reusable hull-collision checker bound to live env bindings. Sampler
 * functions and the exemption predicate are invoked through the env object on
 * every call, so host-side rebinding (map switches, gear state) stays live.
 * @param {HullCollisionEnv} env
 * @param {HullCollisionOptions} [opts]
 * @returns {{ check: (prevPos: any, pos: any, quat: any) => HullHit, result: HullHit }}
 */
export function createHullCollision(env, opts) {
  return {
    result: _hit,
    check(prevPos, pos, quat) {
      return sweptSurfaceHit(prevPos, pos, quat, env, opts);
    }
  };
}

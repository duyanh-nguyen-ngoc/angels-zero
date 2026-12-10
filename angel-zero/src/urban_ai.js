// @ts-check
// ANGELS ZERO — urban skyscraper-avoidance steering for the Ace (v1.3.2 Task 4).
// Three forward LOS rays (0 deg / +-22 deg) over a speed-scaled lookahead,
// plus the baked rooftop-ceiling margin under the jet. Pure scalars into a
// caller-provided out object: zero heap allocations per call.

/**
 * @typedef {Object} UrbanSteerOut
 * @property {number} turnX lateral steering demand, + = right, -1..1
 * @property {number} climbY vertical climb demand, 0..1
 * @property {boolean} urgent boxed-in / imminent-impact climb
 */

const _hitC = { hit: false, t: 1, idx: -1, nx: 0, ny: 0, nz: 0 };
const _hitL = { hit: false, t: 1, idx: -1, nx: 0, ny: 0, nz: 0 };
const _hitR = { hit: false, t: 1, idx: -1, nx: 0, ny: 0, nz: 0 };
const RAY_ANG = 22 * Math.PI / 180;
const ROOF_MARGIN = 35;

/**
 * @param {{ raycastSegment: (ax: number, ay: number, az: number, bx: number, by: number, bz: number, out: any) => boolean, rooftopAt: (x: number, z: number) => number }} collider
 * @param {{ x: number, y: number, z: number }} pos
 * @param {{ x: number, y: number, z: number }} fwd
 * @param {number} speed m/s
 * @param {UrbanSteerOut} out mutated result
 * @returns {UrbanSteerOut} the same out object
 */
export function steerUrbanAvoidance(collider, pos, fwd, speed, out) {
  out.turnX = 0; out.climbY = 0; out.urgent = false;
  if (!collider || !pos || !fwd) return out;
  const fx0 = fwd.x || 0, fz0 = fwd.z || 0;
  const fl = Math.hypot(fx0, fz0);
  if (!(fl > 1e-6) || !Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z)) return out;
  const fx = fx0 / fl, fz = fz0 / fl;
  const spd = Number.isFinite(speed) && speed > 0 ? speed : 0;
  const look = Math.max(260, spd * 2.2);

  const cast = (dx, dz, scratch) => {
    collider.raycastSegment(pos.x, pos.y, pos.z, pos.x + dx * look, pos.y, pos.z + dz * look, scratch);
    return scratch.hit ? scratch.t : 1;                    // clearance 0..1 (1 = open to lookahead)
  };
  const cC = cast(fx, fz, _hitC);
  const cA = Math.cos(RAY_ANG), sA = Math.sin(RAY_ANG);
  // Jet-right = fwd x up = (-fz, 0, fx); right ray rotates fwd toward it.
  const cR = cast(fx * cA - fz * sA, fx * sA + fz * cA, _hitR);   // +22 deg toward jet-right
  const cL = cast(fx * cA + fz * sA, -fx * sA + fz * cA, _hitL);  // -22 deg toward jet-left
  const roof = collider.rooftopAt(pos.x, pos.z);
  const roofGap = pos.y - roof;

  if (cC >= 1 && roofGap >= ROOF_MARGIN) return out;        // open sky: no steering at all
  const threatC = 1 - cC;
  const boxed = cL < 0.5 && cR < 0.5;
  // Steer toward the more open side (right ray is index R).
  let turn = (cR - cL) * 1.5;
  if (turn > 1) turn = 1; else if (turn < -1) turn = -1;
  let climb = 0;
  if (boxed) climb = Math.max(0.35, Math.min(1, 1.1 - Math.min(cC, cL, cR)));
  else if (threatC > 0.55) climb = Math.max(0.3, Math.min(1, threatC));
  if (roofGap < ROOF_MARGIN) {
    const roofClimb = Math.max(0, Math.min(1, (ROOF_MARGIN - roofGap) / ROOF_MARGIN)) * 0.8;
    if (roofClimb > climb) climb = roofClimb;
  }
  out.turnX = turn;
  out.climbY = climb;
  out.urgent = boxed || threatC > 0.55 || roofGap < 12;
  return out;
}

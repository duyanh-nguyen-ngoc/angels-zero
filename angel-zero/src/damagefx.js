// @ts-check
// ANGELS ZERO — Dynamic battle damage VFX: localized wing/fuselage smoke,
// fuel vapor & spark trails, plus first-person cockpit electrical sparks.
// Purely sensory; zero per-frame allocations.

export function createDamageFX(THREE, env) {
  const { camera, state, combat, emitSmoke, spark } = env;

  // ---- 1. Localized smoke / fuel-vapor / spark emitter anchors ----
  const ZONE_ANCHORS = [
    { zone: 'L_WING', x: -3.6, y: 0.15, z: 1.1, isWing: true },
    { zone: 'R_WING', x: 3.6, y: 0.15, z: 1.1, isWing: true },
    { zone: 'L_FUSE', x: -1.1, y: 0.45, z: -1.0, isWing: false },
    { zone: 'R_FUSE', x: 1.1, y: 0.45, z: -1.0, isWing: false },
    { zone: 'TAIL', x: 0.0, y: 0.52, z: 5.2, isWing: false },
  ];
  const zoneAcc = new Float32Array(ZONE_ANCHORS.length);
  const sparkAcc = new Float32Array(ZONE_ANCHORS.length);

  // Pre-allocated scratch vectors (zero per-frame heap allocations)
  const _wPos = new THREE.Vector3();
  const _wVel = new THREE.Vector3();
  const _sVel = new THREE.Vector3();
  const _aftDir = new THREE.Vector3();

  // ---- 3. First-person cockpit electrical sparks (24-particle Points pool) ----
  const COCKPIT_SPARKS = 24;
  const spPos = new Float32Array(COCKPIT_SPARKS * 3);
  const spVel = new Float32Array(COCKPIT_SPARKS * 3);
  const spLife = new Float32Array(COCKPIT_SPARKS);
  const spMax = new Float32Array(COCKPIT_SPARKS);
  for (let i = 0; i < COCKPIT_SPARKS; i++) spPos[i * 3 + 2] = 9999;

  const spGeo = new THREE.BufferGeometry();
  const spAttr = new THREE.BufferAttribute(spPos, 3);
  spAttr.setUsage(THREE.DynamicDrawUsage);
  spGeo.setAttribute('position', spAttr);
  const spMat = new THREE.PointsMaterial({
    size: 0.032,
    color: 0xffc864,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const _smokeOpt = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 0.5, s1: 1.8, life: 0.9, r: 0.3, g: 0.3, b: 0.3, a: 0.22, drag: 0.9, rise: 0.4 };
  const cockpitSparks = new THREE.Points(spGeo, spMat);
  cockpitSparks.frustumCulled = false;
  cockpitSparks.visible = false;
  cockpitSparks.renderOrder = 8;
  camera.add(cockpitSparks);

  let spCursor = 0;
  let cockpitPopT = 1.6;
  let activeCockpitSparks = 0;

  function burstCockpitSparks(count) {
    for (let i = 0; i < count; i++) {
      const idx = spCursor;
      spCursor = (spCursor + 1) % COCKPIT_SPARKS;
      const side = Math.random() < 0.5 ? -1 : 1;
      spPos[idx * 3] = side * (0.28 + Math.random() * 0.14);
      spPos[idx * 3 + 1] = -0.22 + (Math.random() - 0.5) * 0.06;
      spPos[idx * 3 + 2] = -0.58 - Math.random() * 0.24;
      spVel[idx * 3] = -side * (0.35 + Math.random() * 0.75);
      spVel[idx * 3 + 1] = 0.4 + Math.random() * 0.9;
      spVel[idx * 3 + 2] = (Math.random() - 0.35) * 0.5;
      const ttl = 0.16 + Math.random() * 0.22;
      spLife[idx] = ttl;
      spMax[idx] = ttl;
    }
    spAttr.needsUpdate = true;
  }

  function zoneWorldPos(idx, out) {
    const a = ZONE_ANCHORS[idx];
    return out.set(a.x, a.y, a.z).applyQuaternion(state.quaternion).add(state.position);
  }

  function onHit(dmg, zone, firstPerson) {
    let idx = 0;
    for (let i = 0; i < ZONE_ANCHORS.length; i++) {
      if (ZONE_ANCHORS[i].zone === zone) { idx = i; break; }
    }
    if (spark && !firstPerson) {
      zoneWorldPos(idx, _wPos);
      const count = 8 + Math.min(6, Math.floor(dmg / 8));
      for (let i = 0; i < count; i++) {
        _sVel.set(
          state.velocity.x * 0.5 + (Math.random() - 0.5) * 26,
          state.velocity.y * 0.5 + (Math.random() - 0.3) * 18,
          state.velocity.z * 0.5 + (Math.random() - 0.5) * 26
        );
        spark(_wPos, _sVel, 0.28 + Math.random() * 0.18);
      }
    }
    if (firstPerson && dmg >= 12) {
      burstCockpitSparks(Math.min(20, 10 + Math.floor(dmg / 4)));
    }
  }

  function update(dt, firstPerson, active) {
    const zones = combat.zones;

    // Update localized smoke / fuel-vapor / spark emitters
    if (active && !combat.dead && zones) {
      _aftDir.set(0, 0, 1).applyQuaternion(state.quaternion);
      for (let i = 0; i < ZONE_ANCHORS.length; i++) {
        const a = ZONE_ANCHORS[i];
        const sev = zones[a.zone] || 0;
        if (sev <= 0.18) continue;

        zoneAcc[i] += dt * (4 + sev * 10);
        if (zoneAcc[i] >= 1) {
          zoneAcc[i] -= 1;
          zoneWorldPos(i, _wPos);
          if (emitSmoke) {
            const isFuel = a.isWing && sev >= 0.45 && Math.random() < 0.35;
            const g = isFuel ? 0.86 + Math.random() * 0.1 : 0.22 + (1 - sev) * 0.25;
            _wVel.set(
              state.velocity.x * 0.18 + (Math.random() - 0.5) * 1.6,
              state.velocity.y * 0.18 + (Math.random() - 0.5) * 1.2,
              state.velocity.z * 0.18 + (Math.random() - 0.5) * 1.6
            );
            _smokeOpt.x = _wPos.x; _smokeOpt.y = _wPos.y; _smokeOpt.z = _wPos.z;
            _smokeOpt.vx = _wVel.x; _smokeOpt.vy = _wVel.y; _smokeOpt.vz = _wVel.z;
            _smokeOpt.s0 = isFuel ? 0.45 + Math.random() * 0.25 : 0.5 + sev * 0.45;
            _smokeOpt.s1 = isFuel ? 1.4 + Math.random() * 0.5 : 1.6 + sev * 1.1;
            _smokeOpt.life = isFuel ? 0.7 + Math.random() * 0.3 : 0.9 + sev * 0.5;
            _smokeOpt.r = g; _smokeOpt.g = g * 0.97; _smokeOpt.b = g * 0.94;
            _smokeOpt.a = isFuel ? 0.20 : 0.18 + sev * 0.14;
            emitSmoke(_smokeOpt);
          }
        }

        if (sev >= 0.50 && spark) {
          sparkAcc[i] += dt * (1.8 + sev * 6.5);
          if (sparkAcc[i] >= 1) {
            sparkAcc[i] = 0;
            zoneWorldPos(i, _wPos);
            const n = Math.random() < 0.4 ? 2 : 1;
            for (let s = 0; s < n; s++) {
              _sVel.set(
                state.velocity.x * 0.48 + _aftDir.x * 12 + (Math.random() - 0.5) * 8,
                state.velocity.y * 0.48 + _aftDir.y * 12 + (Math.random() - 0.5) * 8,
                state.velocity.z * 0.48 + _aftDir.z * 12 + (Math.random() - 0.5) * 8
              );
              spark(_wPos, _sVel, 0.32);
            }
          }
        }
      }
    }

    // Update first-person cockpit electrical sparks
    if (firstPerson && active && !combat.dead && (100 - combat.health) >= 65) {
      cockpitPopT -= dt;
      if (cockpitPopT <= 0) {
        cockpitPopT = 1.4 + Math.random() * 2.6;
        burstCockpitSparks(4 + Math.floor(Math.random() * 3));
      }
    }

    let alive = 0;
    if (firstPerson) {
      for (let i = 0; i < COCKPIT_SPARKS; i++) {
        if (spLife[i] <= 0) continue;
        spLife[i] -= dt;
        if (spLife[i] <= 0) {
          spPos[i * 3 + 2] = 9999;
          continue;
        }
        spVel[i * 3 + 1] -= 3.2 * dt;
        spPos[i * 3] += spVel[i * 3] * dt;
        spPos[i * 3 + 1] += spVel[i * 3 + 1] * dt;
        spPos[i * 3 + 2] += spVel[i * 3 + 2] * dt;
        alive++;
      }
      if (alive > 0 || activeCockpitSparks > 0) spAttr.needsUpdate = true;
    }
    activeCockpitSparks = alive;
    cockpitSparks.visible = firstPerson && alive > 0;
  }

  function reset() {
    for (let i = 0; i < zoneAcc.length; i++) { zoneAcc[i] = 0; sparkAcc[i] = 0; }
    for (let i = 0; i < COCKPIT_SPARKS; i++) {
      spLife[i] = 0;
      spPos[i * 3 + 2] = 9999;
    }
    spAttr.needsUpdate = true;
    activeCockpitSparks = 0;
    cockpitSparks.visible = false;
    cockpitPopT = 1.6;
  }

  return {
    update,
    onHit,
    reset,
    get stats() {
      return { decals: 0, cockpitSparks: activeCockpitSparks };
    }
  };
}

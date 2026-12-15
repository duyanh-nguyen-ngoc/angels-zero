// @ts-check
// ANGELS ZERO — Naval surface fleet, allied carrier, staged task force,
// Kelvin wakes & ship CIWS (extracted from src/combat.js, v1.3.2 Wave 3B).
// Owns the taskForce/stagedShips pools and every ship builder; combat.js
// destructures this API back so call sites and exports stay identical.
// Zero per-frame allocations: module scratch vectors only.

/**
 * @typedef {Object} CombatNavalDeps
 * @property {any} THREE
 * @property {any} C combat state
 * @property {any} S player state
 * @property {any} scene
 * @property {any} env host env (fleetLane, isTerrainOccluded, runway, isCarrierActive, loadCarrier n/a)
 * @property {() => any[]} getSurface
 * @property {() => any} getDiff
 * @property {() => any[]} getSubTgt
 * @property {(hex: number, rough?: number, metal?: number) => any} surfMat
 * @property {() => number} rand
 * @property {any} smoke
 * @property {any} fire
 * @property {(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, r: number, g: number, b: number, a: number, drag: number, rise?: number) => any} spo
 * @property {any} enemyTracers
 * @property {(kind: string) => void} missionUpdate
 * @property {(t: any, x: number, z: number, fx: number, fz: number) => void} applyShipWaves
 * @property {number} D2R
 * @property {any} SHIP_HP
 * @property {any} SHIP_SCALE
 * @property {number} SHIP_SAM_CD
 * @property {number} SUB_HP
 * @property {any} SUB_OFF
 * @property {number} FLAG_SALVO_MIN
 * @property {number} FLAG_SALVO_MAX
 * @property {number} CAT_JBD_UP
 * @property {any[]} CAT_BOW
 * @property {any[]} CAT_WAIST
 * @property {number} CAT_JBD_DZ
 * @property {number} CARRIER_LEN
 * @property {number} CARRIER_DECK_Y
 * @property {number} DECK_HALF_W
 * @property {number} DECK_HALF_L
 * @property {any} mergeGeometries
 * @property {(root: any, opts?: any) => void} disposeObject3D
 */

/**
 * @param {CombatNavalDeps} deps
 */
export function createCombatNaval(deps) {
  const { THREE, C, S, scene, env, getSurface, getDiff, getSubTgt,
    surfMat, rand, fire, spo, enemyTracers,
    missionUpdate, applyShipWaves, SHIP_HP, SHIP_SCALE,
    SUB_HP, SUB_OFF, FLAG_SALVO_MIN, FLAG_SALVO_MAX, CAT_JBD_UP,
    CAT_BOW, CAT_WAIST, CAT_JBD_DZ, CARRIER_LEN, CARRIER_DECK_Y, DECK_HALF_W,
    DECK_HALF_L, mergeGeometries, disposeObject3D } = deps;
  const _clamp = THREE.MathUtils.clamp;
  const surface = getSurface();

  const taskForce = [];
  const stagedShips = [];
  const FLEET_SPEED = 13, FLEET_A = 3500, FLEET_B = 1000, WAKE_L = 760;
  const SLOTS = [{ kind: 'CVN', along: 0, lat: 0 }, { kind: 'DDG', along: 950, lat: 0 }, { kind: 'DDG', along: -700, lat: -760 }, { kind: 'DDG', along: -700, lat: 760 }];
  const fleetState = { th: 0, clock: 0, spotted: false, hitSaid: false, provoked: false };
  const _fu = new THREE.Vector3(), _fn = new THREE.Vector3(), _fp = new THREE.Vector3(), _ft = new THREE.Vector3(), _flat = new THREE.Vector3();
  const _da = new THREE.Vector3(), _db = new THREE.Vector3(), _dv = new THREE.Vector3();
  const mountWorld = (t, local, out) => out.copy(local).applyQuaternion(t.g.quaternion).add(t.g.position);
  const occluded = (a, b) => !!(env.isTerrainOccluded && env.isTerrainOccluded(a, b));
  const fleetWeaponsFree = dist => C.phase === 2 || fleetState.provoked || dist < 3000;

  function fleetCenter(out) {
    const L = env.fleetLane;
    return L ? out.copy(L.a).add(L.b).multiplyScalar(0.5) : out.set(-6000, 0, 3000);
  }
  function fleetAlive() { return taskForce.some(t => t.alive); }
  const stagedMission = () => !!(C.mcfg && C.mcfg.stages && C.mcfg.stages.length && C.mode !== 'FURBALL');

  // Merge every static mesh of a ship group into one mesh per material (keeps `keep` subtrees live).
  function mergeStatic(g, keep = []) {
    g.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), byMat = new Map(), drop = [], m4 = new THREE.Matrix4();
    g.traverse(o => {
      if (!o.isMesh) return;
      for (let p = o; p && p !== g; p = p.parent) if (keep.includes(p)) return;
      const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      geo.applyMatrix4(m4.multiplyMatrices(inv, o.matrixWorld));
      for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') geo.deleteAttribute(k);
      if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
      geo.clearGroups();
      if (!byMat.has(o.material)) byMat.set(o.material, []);
      byMat.get(o.material).push(geo);
      drop.push(o);
    });
    for (const o of drop) o.parent.remove(o);
    for (const [m, list] of byMat) g.add(new THREE.Mesh(mergeGeometries(list), m));
  }

  function buildCarrier() {
    const g = new THREE.Group();
    const hullM = surfMat(0x59626a, 0.72, 0.3), deckM = surfMat(0x2c3034, 0.92, 0.08), supM = surfMat(0x737c84, 0.65, 0.3),
      darkM = surfMat(0x1d2124, 0.6, 0.5), lineM = surfMat(0xe6e4da, 0.8, 0.05), yelM = surfMat(0xd2ac36, 0.7, 0.1), jetM = surfMat(0x6a7178, 0.55, 0.45);
    const mats = [hullM, deckM, supM, darkM, lineM, yelM, jetM];
    const L = 300, B = 40, DECK = 16;
    const sh = new THREE.Shape();                               // top outline: flared bow (+y -> world -Z), square transom
    sh.moveTo(0, L / 2); sh.quadraticCurveTo(B * 0.5, L * 0.32, B / 2, L * 0.05); sh.lineTo(B / 2, -L / 2); sh.lineTo(-B / 2, -L / 2);
    sh.lineTo(-B / 2, L * 0.05); sh.quadraticCurveTo(-B * 0.5, L * 0.32, 0, L / 2);
    const hull = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: DECK + 8, bevelEnabled: false }), hullM);
    hull.rotation.x = -Math.PI / 2; hull.position.y = -8; g.add(hull);
    const box = (w, h, d, x, y, z, m, ry = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.rotation.y = ry; g.add(b); return b; };
    box(64, 1.4, 318, 3, DECK + 0.7, -4, deckM);               // flight deck
    box(34, 1.4, 205, -27, DECK + 0.7, 30, deckM, 0.157);      // angled landing deck sponson
    for (let k = 0; k < 14; k++) box(1.2, 0.2, 7, -27 + Math.sin(0.157) * (-80 + k * 14), DECK + 1.5, 30 + Math.cos(0.157) * (-80 + k * 14), lineM, 0.157);
    for (const s of [-1, 1]) box(0.8, 0.2, 200, -27 + s * 16 * Math.cos(0.157), DECK + 1.5, 30 - s * 16 * Math.sin(0.157), lineM, 0.157);
    for (const x of [-8, 8]) box(0.7, 0.2, 90, x, DECK + 1.5, -110, darkM);
    box(60, 0.2, 0.8, 3, DECK + 1.5, -60, yelM); box(0.8, 0.2, 260, 18, DECK + 1.5, 0, yelM);
    box(18, 1.0, 22, 32, DECK + 0.4, -20, darkM); box(18, 1.0, 22, 32, DECK + 0.4, 50, darkM); box(18, 1.0, 22, -36, DECK + 0.4, 95, darkM);   // deck-edge elevators
    box(11, 20, 40, 27, DECK + 10, 40, supM); box(9, 9, 26, 27, DECK + 24.5, 42, supM); box(9.2, 2.2, 10, 27, DECK + 21, 26, darkM);   // island + mast
    for (const z of [32, 52]) box(0.6, 6, 8, 21.5, DECK + 24, z, darkM);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, 16, 8), darkM); mast.position.set(27, DECK + 37, 44); g.add(mast);
    const spin = new THREE.Group(); spin.position.set(27, DECK + 46, 44); g.add(spin);
    spin.add(new THREE.Mesh(new THREE.BoxGeometry(9, 1.4, 0.6), darkM));
    for (let k = 0; k < 7; k++) {                                // parked strike fighters
      const x = 22 - (k % 2) * 9, z = 95 + k * 13;
      box(2.6, 2.0, 16, x, DECK + 2.4, z, jetM, -0.5); box(11, 0.4, 5, x, DECK + 2.2, z + 1.5, jetM, -0.5); box(0.4, 2.6, 3.4, x, DECK + 4.2, z + 6, jetM, -0.5);
    }
    const ciws = [], sams = [];                                  // CIWS domes + Sea Sparrow boxes
    for (const [x, z] of [[-31, -128], [31, -128], [-31, 132], [31, 132]]) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.4, 3, 12), supM); base.position.set(x, DECK + 1.5, z); g.add(base);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(1.8, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), lineM); dome.position.set(x, DECK + 3, z); g.add(dome);
      ciws.push(new THREE.Vector3(x, DECK + 4, z));
    }
    for (const [x, z] of [[-30, -100], [30, 118]]) { box(4, 3, 6, x, DECK + 2, z, supM); sams.push(new THREE.Vector3(x, DECK + 5, z)); }
    mergeStatic(g, [spin]);
    return { g, spin, mats, r: 150, kind: 'CARRIER', type: 'CVN', hp: 420, ship: true, fleet: true, len: L, beam: B, aimH: DECK, sinkMax: 26,
      ciws, sams, smokeAt: new THREE.Vector3(27, DECK + 30, 42) };
  }
  function buildDestroyer() {
    const g = new THREE.Group();
    const hullM = surfMat(0x5d666e, 0.7, 0.35), deckM = surfMat(0x3e4449, 0.85, 0.2), supM = surfMat(0x7b848b, 0.65, 0.3), darkM = surfMat(0x24282b, 0.6, 0.5);
    const mats = [hullM, deckM, supM, darkM];
    const L = 142, B = 16;
    const sh = new THREE.Shape();
    sh.moveTo(0, L / 2); sh.quadraticCurveTo(B * 0.55, L * 0.18, B / 2, -L * 0.1); sh.lineTo(B / 2 - 0.6, -L / 2); sh.lineTo(-B / 2 + 0.6, -L / 2);
    sh.lineTo(-B / 2, -L * 0.1); sh.quadraticCurveTo(-B * 0.55, L * 0.18, 0, L / 2);
    const hull = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 9, bevelEnabled: false }), hullM);
    hull.rotation.x = -Math.PI / 2; hull.position.y = -5; g.add(hull);
    const deck = new THREE.Mesh(new THREE.ShapeGeometry(sh), deckM); deck.rotation.x = -Math.PI / 2; deck.position.y = 4.05; g.add(deck);
    const box = (w, h, d, x, y, z, m = supM) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); g.add(b); return b; };
    box(11, 7, 22, 0, 7.5, -12); box(8, 5, 12, 0, 13.5, -14); box(9, 6, 26, 0, 7, 22);
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.8, 8, 12), darkM); funnel.position.set(0, 12, 6); g.add(funnel);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.7, 18, 8), darkM); mast.position.set(0, 24, -12); g.add(mast);
    const spin = new THREE.Group(); spin.position.set(0, 31, -12); g.add(spin);
    spin.add(new THREE.Mesh(new THREE.BoxGeometry(7, 1.2, 0.5), darkM));
    const turret = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.8, 2.6, 14), supM); turret.position.set(0, 5.6, -44); g.add(turret);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 7, 8), darkM); barrel.rotation.x = Math.PI / 2 - 0.15; barrel.position.set(0, 6.2, -48); g.add(barrel);
    box(5, 1.6, 7, 0, 4.9, -30, darkM);
    return { g, spin, mats, r: 46, kind: 'DESTROYER', hp: 100, ship: true };
  }
  function destroyerShip() {
    const t = buildDestroyer();
    mergeStatic(t.g, [t.spin]);
    return Object.assign(t, { type: 'DDG', hp: 170, fleet: true, len: 142, beam: 16, aimH: 6, sinkMax: 14,
      ciws: [new THREE.Vector3(0, 14, 30)], sams: [new THREE.Vector3(0, 7, -30)], smokeAt: new THREE.Vector3(0, 16, 6) });
  }

  function stagedShip(kind, idx) {
    while (stagedShips.length <= idx) {
      const t = destroyerShip();
      Object.assign(t, { staged: true, fleet: true, alive: false, stagePos: new THREE.Vector3(),
        pos: new THREE.Vector3(), vel: new THREE.Vector3(), fwd: new THREE.Vector3(0, 0, 1),
        quat: t.g.quaternion, ciwsT: 0, ciwsAcc: 0, flakCD: 0, samCD: 0, secondaries: null, secT: 0,
        sub: { on: false, hp: SUB_HP, off: new THREE.Vector3(), lastGunT: 0 }, aaOff: false,
        salvo: { st: 'IDLE', t: FLAG_SALVO_MIN + rand() * (FLAG_SALVO_MAX - FLAG_SALVO_MIN), fire: 0, fireT: 0 } });
      t.wake = makeWake(t); t.g.add(t.wake); t.g.visible = false;
      scene.add(t.g); surface.push(t); taskForce.push(t); stagedShips.push(t);
      const sg = getSubTgt()[stagedShips.length - 1];
      if (sg) sg.ship = t;
    }
    const t = stagedShips[idx];
    t.kind = kind; t.label = kind + ' ' + (idx + 1); t.id = 'S' + idx;
    t.hpMax = t.hp = SHIP_HP[kind] || 3;
    t.g.scale.setScalar(SHIP_SCALE[kind] || 1);
    t.samMount = kind === 'CG' || kind === 'CV_FLAG';
    if (kind === 'CV_FLAG') missionUpdate('flagship');
    const o = SUB_OFF[kind];
    t.sub.on = !!o; t.sub.hp = SUB_HP; t.aaOff = false;
    if (o) t.sub.off.set(o[0], o[1], o[2]);
    t.salvo.st = 'IDLE'; t.salvo.t = FLAG_SALVO_MIN + rand() * (FLAG_SALVO_MAX - FLAG_SALVO_MIN);
    t.salvo.fire = 0; t.salvo.fireT = 0;
    return t;
  }
  function clearStagedShips() {
    for (const t of stagedShips) { t.alive = false; t.g.visible = false; }
  }

  function spawnFleet() {
    for (let k = taskForce.length - 1; k >= 0; k--) {
      const t = taskForce[k];
      if (t.staged) continue;
      scene.remove(t.g); disposeShip(t);
      const i = surface.indexOf(t); if (i >= 0) surface.splice(i, 1);
      taskForce.splice(k, 1);
    }
    if (C.mcfg && C.mcfg.noShips) return;
    if (stagedMission()) return;
    let d = 0;
    SLOTS.forEach((sl, _i) => {
      const t = sl.kind === 'CVN' ? buildCarrier() : destroyerShip();
      Object.assign(t, { slot: sl, alive: true, burn: 0, sink: 0, label: sl.kind === 'CVN' ? 'CVN 1' : 'DDG ' + (++d), id: sl.kind === 'CVN' ? 'CV1' : 'D' + d,
        pos: new THREE.Vector3(), vel: new THREE.Vector3(), fwd: new THREE.Vector3(0, 0, -1), quat: t.g.quaternion, cloud: 0, hpMax: t.hp,
        ciwsT: rand() * 2, ciwsAcc: 0, flakCD: 1 + rand() * 2, samCD: 10 + rand() * 8, secondaries: null, secT: 0 });
      t.wake = makeWake(t); t.g.add(t.wake);
      scene.add(t.g); taskForce.push(t); surface.push(t);
    });
    fleetState.spotted = false; fleetState.hitSaid = false; fleetState.provoked = false;
    placeFleet(0);
  }
  function placeFleet(dt) {
    const L = env.fleetLane; if (!L) return;
    fleetCenter(_fp);
    _fu.copy(L.b).sub(L.a).setY(0).normalize(); _fn.set(-_fu.z, 0, _fu.x);
    const sp = Math.hypot(FLEET_A * Math.sin(fleetState.th), FLEET_B * Math.cos(fleetState.th));
    fleetState.th += FLEET_SPEED * dt / Math.max(sp, 1);
    const c = Math.cos(fleetState.th), s = Math.sin(fleetState.th);
    _ft.copy(_fu).multiplyScalar(-FLEET_A * s).addScaledVector(_fn, FLEET_B * c).normalize();
    _flat.set(-_ft.z, 0, _ft.x);
    for (const t of taskForce) {
      if (!t.alive) continue;
      if (t.staged && t.stagePos) {
        t.g.position.copy(t.stagePos); t.g.rotation.set(0, Math.PI, 0);
        applyShipWaves(t, t.stagePos.x, t.stagePos.z, 0, 1);
        t.pos.set(t.stagePos.x, t.aimH, t.stagePos.z);
        t.vel.set(0, 0, 8); t.fwd.set(0, 0, 1);
        continue;
      }
      const x = _fp.x + _fu.x * FLEET_A * c + _fn.x * FLEET_B * s + _ft.x * t.slot.along + _flat.x * t.slot.lat;
      const z = _fp.z + _fu.z * FLEET_A * c + _fn.z * FLEET_B * s + _ft.z * t.slot.along + _flat.z * t.slot.lat;
      t.g.position.set(x, 0, z);
      t.g.rotation.set(0, Math.atan2(-_ft.x, -_ft.z), 0);
      applyShipWaves(t, x, z, _ft.x, _ft.z);
      t.pos.set(x, t.aimH, z); t.vel.copy(_ft).multiplyScalar(FLEET_SPEED); t.fwd.copy(_ft);
    }
  }

  // Ship CIWS: 1.1 s bursts from the mount nearest the player, 1.6 s pauses.
  function updateShipCiws(t, dt, dist) {
    t.ciwsT -= dt;
    if (t.ciwsT <= -1.6) t.ciwsT = 1.1;
    if (dist < 2400 && t.ciwsT > 0) {
      let best = null, bd = Infinity;
      for (const c of t.ciws) { mountWorld(t, c, _db); const dd = _db.distanceToSquared(S.position); if (dd < bd) { bd = dd; best = c; } }
      mountWorld(t, best, _db);
      if (!occluded(_db, S.position)) {
        t.ciwsAcc += dt * 16;
        while (t.ciwsAcc >= 1) {
          t.ciwsAcc -= 1;
          const tof = Math.sqrt(bd) / 1100;
          _dv.copy(S.position).addScaledVector(S.velocity, tof).sub(_db).normalize();
          const sp = getDiff().ciwsSpread;
          _dv.x += (rand() - 0.5) * sp; _dv.y += (rand() - 0.5) * sp; _dv.z += (rand() - 0.5) * sp;
          enemyTracers.add(_db, _dv.normalize().multiplyScalar(1100), 2.4, getDiff().ciwsDmg);
        }
        if (rand() < dt * 20) fire.spawn(spo(_db.x, _db.y, _db.z, 0, 0, 0, 0.06, 3, 5, 1, 0.8, 0.4, 0.9, 0));
        C.missileWarning = Math.max(C.missileWarning, 0.3);
      }
    }
  }

  const _allyScratch = new THREE.Vector3(), _lpLocal = new THREE.Vector3(), _allyInvQ = new THREE.Quaternion();
  const _allyBox = new THREE.Box3(), _allySize = new THREE.Vector3(), _allyCenter = new THREE.Vector3();
  const _ray = new THREE.Raycaster(), _rayDown = new THREE.Vector3(0, -1, 0), _rayOrigin = new THREE.Vector3();
  const _fbBox = new THREE.Box3();
  function fastBounds(obj, out) {
    out.makeEmpty();
    obj.traverse(o => {
      if (!o.isMesh || !o.geometry || !o.geometry.boundingBox) return;
      _fbBox.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
      out.union(_fbBox);
    });
    return out;
  }
  const _deckLightGeo = new THREE.SphereGeometry(0.65, 6, 4);
  const _deckLightMat = new THREE.MeshBasicMaterial({ color: 0xfff0b0, toneMapped: false, fog: false });
  const deckLightMesh = new THREE.InstancedMesh(_deckLightGeo, _deckLightMat, 32);
  deckLightMesh.renderOrder = 6; deckLightMesh.frustumCulled = false;
  const _dlM = new THREE.Matrix4(), _dlP = new THREE.Vector3(), _dlQ = new THREE.Quaternion(), _dlS = new THREE.Vector3(1, 1, 1);
  function placeAllyLights(g, scale, localDeckY) {
    const n = Math.min(16, Math.floor((CARRIER_LEN - 20) / 30));
    for (let i = 0; i < n * 2; i++) {
      const sp = i % 2 ? 1 : -1, zi = (Math.floor(i / 2) - (n - 1) / 2) * 30;
      _dlP.set(sp * (DECK_HALF_W - 1) / scale, localDeckY + 0.3 / scale, zi / scale);
      deckLightMesh.setMatrixAt(i, _dlM.compose(_dlP, _dlQ, _dlS));
    }
    deckLightMesh.count = n * 2;
    deckLightMesh.instanceMatrix.needsUpdate = true;
    g.add(deckLightMesh);
  }
  function buildAlliedCarrier() {
    const t = buildCarrier();
    mergeStatic(t.g, [t.spin]);
    t.g.name = 'CVN-ALLY';
    const R = env.runway || { x: 900, z1: 1600 };
    const startZ = R.z1 + 3000;
    t.g.position.set(R.x, 0, startZ);
    t.g.rotation.y = 0;
    scene.add(t.g);
    const pos = t.g.position, fwd = new THREE.Vector3(0, 0, -1), vel = new THREE.Vector3(0, 0, -4.1);
    placeAllyLights(t.g, 1, t.aimH);
    C.ally = { g: t.g, root: t.g, fwd, pos, vel, deckY: t.aimH, len: t.len, beam: t.beam,
      spin: t.spin, startZ, ciws: t.ciws, sams: t.sams, glb: false, island: null, yaw0: 0, deckLocalY: t.aimH,
      deckYLocal: { bow0: t.aimH, bow1: t.aimH, waist0: t.aimH, jbd: t.aimH, trap: t.aimH } };
    C.ally.glbMounted = false;
    const cp = C.missionCarrier;
    if (cp) { pos.set(cp.pos[0], cp.pos[1], cp.pos[2]); C.ally.startZ = cp.pos[2]; }
    const jbdGeo = new THREE.BoxGeometry(11, 0.25, 4.5);
    jbdGeo.translate(0, 0, 2.25);
    const jbdMat = new THREE.MeshStandardMaterial({ color: 0x4a4d51, roughness: 0.9, metalness: 0.15 });
    C.ally.jbd = [];
    for (const trk of [CAT_BOW[0], CAT_BOW[1], CAT_WAIST[0]]) {
      const j = new THREE.Mesh(jbdGeo, jbdMat);
      j.position.set(trk.x, C.ally.deckY - pos.y, trk.z + CAT_JBD_DZ);
      j.rotation.x = 0;
      t.g.add(j); C.ally.jbd.push(j);
    }
    mountJbd(C.ally);
    return C.ally;
  }
  function mountJbd(a) {
    if (!a || !a.jbd) return;
    const sc = a.g.scale.x || 1, inv = 1 / sc;
    const trks = [CAT_BOW[0], CAT_BOW[1], CAT_WAIST[0]];
    const deck = (a.deckYLocal && a.deckYLocal.jbd) || (a.deckY - a.pos.y);
    for (let i = 0; i < a.jbd.length; i++) {
      const j = a.jbd[i], trk = trks[i];
      j.visible = true; j.scale.setScalar(inv);
      j.position.set(trk.x * inv, deck * inv, (trk.z + CAT_JBD_DZ) * inv);
      a.g.add(j);
    }
  }
  function updateJbd(a, up, dt) {
    if (!a || !a.jbd) return;
    const target = up ? CAT_JBD_UP : 0;
    for (const j of a.jbd) j.rotation.x += (target - j.rotation.x) * Math.min(1, dt * 4);
  }
  function allyCollision() {
    const a = C.ally;
    if (!a || C.carrierVisible === false) return false;
    _lpLocal.copy(S.position).sub(a.pos).applyQuaternion(_allyInvQ.copy(a.root.quaternion).invert());
    const y = _lpLocal.y;
    const onDeck = carrierActive() || S.gear >= 0.9 ||
      (Math.abs(_lpLocal.x) < 22 && Math.abs(y - CARRIER_DECK_Y) < 5.5 && S.velocity.length() * 1.94384 < 175);
    if (Math.abs(_lpLocal.x) <= DECK_HALF_W && Math.abs(_lpLocal.z) <= DECK_HALF_L && y < CARRIER_DECK_Y - 2 && !onDeck) return true;
    const i = a.island;
    if (i && y >= CARRIER_DECK_Y && y <= i.y1 && _lpLocal.x >= i.x0 && _lpLocal.x <= i.x1 && _lpLocal.z >= i.z0 && _lpLocal.z <= i.z1) return true;
    return false;
  }
  const carrierActive = () => !!(env.isCarrierActive && env.isCarrierActive());
  function placeCarrier(def) {
    const a = C.ally;
    if (!a || !def) return null;
    const root = a.root || a.g;
    const hdg = def.hdg || 0;
    root.position.set(def.pos[0], 0, def.pos[2]);
    root.rotation.y = hdg;
    if (!a.cullDone) { root.traverse(o => { o.frustumCulled = false; }); a.cullDone = true; }
    a.startZ = def.pos[2];
    a.fwd.set(-Math.sin(hdg), 0, -Math.cos(hdg));
    a.vel.copy(a.fwd).multiplyScalar(def.spd || 4.1);
    root.updateMatrixWorld(true);
    return root;
  }
  function updateAlly(dt) {
    const a = C.ally;
    if (!a) return;
    const step = 4.1 * dt;
    a.pos.addScaledVector(a.fwd, step);
    const yaw0 = a.yaw0 || 0;
    if (C.allyHold) { a.vel.copy(a.fwd).multiplyScalar(4.1); if (a.spin) a.spin.rotation.z += dt * 0.6; return; }
    if (a.fwd.z < 0 && a.pos.z < a.startZ - 3000) {
      a.fwd.set(0, 0, 1); a.root.rotation.y = yaw0 + Math.PI;
    } else if (a.fwd.z > 0 && a.pos.z > a.startZ) {
      a.fwd.set(0, 0, -1); a.root.rotation.y = yaw0;
    }
    a.vel.copy(a.fwd).multiplyScalar(4.1);
    if (a.spin) a.spin.rotation.z += dt * 0.6;
  }

  const LOG_V = '#include <common>\n#include <logdepthbuf_pars_vertex>\n';
  const LOG_F = '#include <logdepthbuf_pars_fragment>\n';
  const wakeGeoCache = new Map();
  function makeWake(t) {
    const W = 2 * (t.beam * 0.6 + 0.354 * WAKE_L + 12), key = t.len + 'x' + t.beam;
    if (!wakeGeoCache.has(key)) {
      const geo = new THREE.PlaneGeometry(W, WAKE_L, 1, 1); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, -t.len / 2 + WAKE_L / 2);
      wakeGeoCache.set(key, geo);
    }
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: { value: 0 }, uSpeed: { value: FLEET_SPEED }, uLen: { value: t.len },
        uBeam: { value: t.beam }, uWL: { value: WAKE_L }, uW: { value: W }, uFade: { value: 1 }, uLight: { value: 1 } },
      vertexShader: `${LOG_V}#include <fog_pars_vertex>
        varying vec2 vUv;
        void main() { vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
          #include <logdepthbuf_vertex>
          #include <fog_vertex>
        }`,
      fragmentShader: `${LOG_F}#include <fog_pars_fragment>
        uniform float uTime, uSpeed, uLen, uBeam, uWL, uW, uFade, uLight;
        varying vec2 vUv;
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
        void main() {
          #include <logdepthbuf_fragment>
          float d = (1.0 - vUv.y) * uWL, x = (vUv.x - 0.5) * uW, ax = abs(x);
          vec2 q = vec2(x * 0.09, (d - uTime * uSpeed) * 0.05);
          float n = vn(q * 3.0) * 0.6 + vn(q * 7.3 + 4.1) * 0.4;
          float arm = uBeam * 0.45 + d * 0.354, armW = 1.5 + d * 0.03;
          float ka = (ax - arm) / armW, ba = ax / (uBeam * 0.7);
          float kelvin = exp(-ka * ka) * exp(-d / 380.0) * smoothstep(0.0, 8.0, d);
          float bow = exp(-ba * ba) * exp(-d / 18.0);
          float sd = d - uLen, sternW = uBeam * 0.55 + max(sd, 0.0) * 0.045;
          float sa = ax / sternW, la = (ax - uBeam * 0.55) / 3.0;
          float stern = smoothstep(-10.0, 15.0, sd) * exp(-sa * sa) * exp(-max(sd, 0.0) / 520.0);
          float side = (1.0 - smoothstep(0.0, uLen, d)) * exp(-la * la) * 0.6;
          float foam = (kelvin * (0.55 + 0.6 * n) + bow * 0.9 + stern * (0.45 + 0.75 * n) + side * n) * uFade;
          float a = clamp(foam, 0.0, 0.92) * (1.0 - smoothstep(uWL * 0.8, uWL, d));
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(0.9, 0.94, 0.96) * uLight, a);
          #include <fog_fragment>
        }`,
      transparent: true, depthWrite: false, fog: true
    });
    const m = new THREE.Mesh(wakeGeoCache.get(key), mat);
    m.position.y = 0.6; m.renderOrder = 2; m.frustumCulled = false;
    return m;
  }

  // GPU parking (v1.2.68): release GPU buffers of pooled statics the current
  // mission cannot show; CPU objects stay intact and re-upload on next render.
  // zeroCanvas:false — these remount, so CPU bitmaps must survive for re-upload.
  function parkCarrierGpu() {
    const root = C.ally && (C.ally.root || C.ally.g);
    if (root) disposeObject3D(root, { zeroCanvas: false });
  }
  function parkStagedGpu() {
    for (const t of stagedShips) if (t.g) disposeObject3D(t.g, { zeroCanvas: false });
  }
  function disposeShip(t) {
    t.g.traverse(o => {
      if (o.geometry && o !== t.wake) o.geometry.dispose();
      if (o.material) { if (Array.isArray(o.material)) for (const m of o.material) m.dispose(); else o.material.dispose(); }
    });
  }

  // Ocean Kelvin wakes: write moving vessels into preallocated Vector4 arrays.
  function wakeSlot(A, B, n, pos, fwd, vel, len) {
    const sp = Math.hypot(vel.x, vel.z);
    if (sp < 0.5) return n;
    const fl = Math.hypot(fwd.x, fwd.z) || 1;
    A[n].set(pos.x, pos.z, fwd.x / fl, fwd.z / fl); B[n].set(len, sp, 1, 0);
    return n + 1;
  }
  function fillWakeShips(A, B, max) {
    let n = 0;
    const a = C.ally;
    if (a && a.g && a.g.visible && a.pos && a.vel && a.fwd) n = wakeSlot(A, B, n, a.pos, a.fwd, a.vel, a.len || 330);
    for (let i = 0; i < surface.length && n < max; i++) {
      const t = surface[i];
      if (!t || !t.ship || !t.alive || !t.pos || !t.vel || !t.fwd || (t.g && !t.g.visible)) continue;
      n = wakeSlot(A, B, n, t.pos, t.fwd, t.vel, t.len || 140);
    }
    return n;
  }
  function forEachShipRoot(fn) {
    if (C.ally && C.ally.g) fn(C.ally.g);
    for (let i = 0; i < surface.length; i++) { const t = surface[i]; if (t && t.ship && t.g) fn(t.g); }
  }

  return {
    taskForce, stagedShips, fleetState,
    fleetCenter, fleetAlive, stagedMission, fleetWeaponsFree, occluded, mountWorld,
    mergeStatic, buildCarrier, buildDestroyer, destroyerShip,
    stagedShip, clearStagedShips, spawnFleet, placeFleet, updateShipCiws,
    buildAlliedCarrier, mountJbd, updateJbd, allyCollision, carrierActive,
    placeCarrier, updateAlly, placeAllyLights, fastBounds,
    makeWake, parkCarrierGpu, parkStagedGpu, disposeShip,
    wakeSlot, fillWakeShips, forEachShipRoot,
    _allyScratch, _lpLocal, _allyInvQ, _allyBox, _allySize, _allyCenter, _ray, _rayDown, _rayOrigin, _fbBox
  };
}

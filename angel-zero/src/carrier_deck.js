// ANGELS ZERO — Living Carrier Deck & Naval Polish:
// Articulated US Navy deck crew with animated catapult shooter launch pose,
// working Fresnel Lens Optical Landing System ("Meatball") with live 3.5 deg
// glideslope tracking & wave-off lights, wing-folded parked naval fighters,
// tow tractors, crash crane, and ICC status beacons. Zero per-frame allocations.

export function createCarrierDeck(THREE, env) {
  const { state, combat, getCat, getWaveoff } = env;

  const deckGroup = new THREE.Group();
  deckGroup.name = 'CVN-LIVING-DECK';
  const crewGroup = new THREE.Group();
  const propsGroup = new THREE.Group();
  const fresnelGroup = new THREE.Group();
  deckGroup.add(crewGroup, propsGroup, fresnelGroup);

  // Shared materials
  const matPants = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.85, metalness: 0.05 });
  const matBoot = new THREE.MeshStandardMaterial({ color: 0x0b0f14, roughness: 0.9, metalness: 0.1 });
  const matSkin = new THREE.MeshStandardMaterial({ color: 0xc69372, roughness: 0.7, metalness: 0.02 });
  const matVisor = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.2, metalness: 0.6 });
  const jerseyMat = hex => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.72, metalness: 0.06 });

  // Shared crew geometries
  const torsoGeo = new THREE.BoxGeometry(0.42, 0.56, 0.24);
  const headGeo = new THREE.SphereGeometry(0.14, 10, 8);
  const visorGeo = new THREE.BoxGeometry(0.22, 0.09, 0.14);
  const armGeo = new THREE.BoxGeometry(0.12, 0.48, 0.12);
  armGeo.translate(0, -0.22, 0);
  const legGeo = new THREE.BoxGeometry(0.15, 0.54, 0.16);
  legGeo.translate(0, -0.27, 0);

  function buildCrewFigure(jerseyHex) {
    const root = new THREE.Group();
    const body = new THREE.Group();
    body.position.y = 0.54;
    root.add(body);

    const jMat = jerseyMat(jerseyHex);
    const torso = new THREE.Mesh(torsoGeo, jMat);
    torso.position.y = 0.28;
    body.add(torso);

    const head = new THREE.Mesh(headGeo, jMat);
    head.position.y = 0.70;
    const face = new THREE.Mesh(visorGeo, matSkin);
    face.position.set(0, 0.68, -0.07);
    const goggles = new THREE.Mesh(visorGeo, matVisor);
    goggles.position.set(0, 0.73, -0.08);
    body.add(head, face, goggles);

    const armL = new THREE.Group();
    armL.position.set(-0.27, 0.50, 0);
    armL.add(new THREE.Mesh(armGeo, jMat));
    const armR = new THREE.Group();
    armR.position.set(0.27, 0.50, 0);
    armR.add(new THREE.Mesh(armGeo, jMat));
    body.add(armL, armR);

    const legL = new THREE.Group();
    legL.position.set(-0.11, 0.54, 0);
    legL.add(new THREE.Mesh(legGeo, matPants));
    const legR = new THREE.Group();
    legR.position.set(0.11, 0.54, 0);
    legR.add(new THREE.Mesh(legGeo, matPants));
    root.add(legL, legR);

    return { root, body, armL, armR, legL, legR };
  }

  // Crew roster
  const shooter = buildCrewFigure(0xf5c400); // Yellow shirt — Catapult Shooter
  shooter.root.position.set(-12.5, 0, -78);
  shooter.root.rotation.y = -0.32;
  crewGroup.add(shooter.root);

  const hookCrew = buildCrewFigure(0x1fa84f); // Green shirt — Hook-up / Holdback (port catwalk)
  hookCrew.root.position.set(-11.2, 0, -68);
  hookCrew.root.rotation.y = -0.35;
  crewGroup.add(hookCrew.root);

  const planeCap = buildCrewFigure(0x7c4a21); // Brown shirt — Plane Captain
  planeCap.root.position.set(16.2, 0, -44);
  planeCap.root.rotation.y = 0.6;
  crewGroup.add(planeCap.root);

  const fuelCrew = buildCrewFigure(0x7e3af2); // Purple shirt — Fuel
  fuelCrew.root.position.set(16.5, 0, 14);
  fuelCrew.root.rotation.y = 0.9;
  crewGroup.add(fuelCrew.root);

  const ordCrew = buildCrewFigure(0xdc2626); // Red shirt — Ordnance
  ordCrew.root.position.set(17.0, 0, 42);
  ordCrew.root.rotation.y = 1.1;
  crewGroup.add(ordCrew.root);

  const lso = buildCrewFigure(0xe5e7eb); // White shirt — LSO on stern port platform
  lso.root.position.set(-22.5, 0, 138);
  lso.root.rotation.y = Math.PI; // facing aft (+Z)
  crewGroup.add(lso.root);

  // ---- Working Fresnel Lens Optical Landing System (IFLOLS "Meatball") ----
  fresnelGroup.position.set(-23.0, 2.4, 68);
  const flHousingMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.85, metalness: 0.3 });
  const flHousing = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.9, 0.7), flHousingMat);
  fresnelGroup.add(flHousing);

  const datumMat = new THREE.MeshBasicMaterial({ color: 0x22ff66 });
  const datumGeo = new THREE.BoxGeometry(0.28, 0.16, 0.12);
  for (let i = 0; i < 4; i++) {
    for (const sg of [-1, 1]) {
      const d = new THREE.Mesh(datumGeo, datumMat);
      d.position.set(sg * (0.65 + i * 0.44), 0, 0.38);
      fresnelGroup.add(d);
    }
  }

  const ballMat = new THREE.MeshBasicMaterial({ color: 0xffb820 });
  const meatball = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), ballMat);
  meatball.position.set(0, 0, 0.42);
  fresnelGroup.add(meatball);

  const waveOffMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
  const waveOffGeo = new THREE.SphereGeometry(0.18, 8, 8);
  const waveOffL = new THREE.Mesh(waveOffGeo, waveOffMat);
  waveOffL.position.set(-0.6, 1.15, 0.42);
  const waveOffR = new THREE.Mesh(waveOffGeo, waveOffMat);
  waveOffR.position.set(0.6, 1.15, 0.42);
  waveOffL.visible = false;
  waveOffR.visible = false;
  fresnelGroup.add(waveOffL, waveOffR);

  // ---- Wing-Folded Parked Naval Fighters (4x) ----
  const jetBodyMat = new THREE.MeshStandardMaterial({ color: 0x6c747c, roughness: 0.50, metalness: 0.38 });
  const jetDarkMat = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.45, metalness: 0.5 });
  const jetGlassMat = new THREE.MeshStandardMaterial({ color: 0x182430, roughness: 0.16, metalness: 0.72 });

  const fFuseGeo = new THREE.BoxGeometry(1.85, 1.05, 11.2);
  const fNoseGeo = new THREE.ConeGeometry(0.92, 4.2, 8);
  fNoseGeo.rotateX(-Math.PI / 2);
  const fIntakeGeo = new THREE.BoxGeometry(0.65, 0.75, 4.8);
  const fCanGeo = new THREE.BoxGeometry(0.96, 0.65, 3.3);
  const fInnerWingGeo = new THREE.BoxGeometry(2.6, 0.18, 4.2);
  const fOuterWingGeo = new THREE.BoxGeometry(2.8, 0.16, 3.2);
  const fTailGeo = new THREE.BoxGeometry(0.18, 2.2, 2.3);
  const fGearGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.9, 6);

  const PARK_SPOTS = [
    [19, -58, -0.55],
    [20, -24, -0.55],
    [21, 95, -0.45],
    [20, 128, -0.45],
  ];

  for (const [px, pz, pyaw] of PARK_SPOTS) {
    const jg = new THREE.Group();
    jg.position.set(px, 1.15, pz);
    jg.rotation.y = pyaw;

    const fuse = new THREE.Mesh(fFuseGeo, jetBodyMat);
    const nose = new THREE.Mesh(fNoseGeo, jetBodyMat);
    nose.position.set(0, -0.05, -7.6);
    const can = new THREE.Mesh(fCanGeo, jetGlassMat);
    can.position.set(0, 0.75, -3.4);

    const intL = new THREE.Mesh(fIntakeGeo, jetDarkMat);
    intL.position.set(-1.1, -0.1, -1.2);
    const intR = new THREE.Mesh(fIntakeGeo, jetDarkMat);
    intR.position.set(1.1, -0.1, -1.2);

    const iwL = new THREE.Mesh(fInnerWingGeo, jetBodyMat);
    iwL.position.set(-2.0, -0.05, 0.9);
    const iwR = new THREE.Mesh(fInnerWingGeo, jetBodyMat);
    iwR.position.set(2.0, -0.05, 0.9);

    // Folded outer wing panels (+-74 deg)
    const owL = new THREE.Mesh(fOuterWingGeo, jetBodyMat);
    owL.position.set(-3.8, 1.25, 1.0);
    owL.rotation.z = -74 * (Math.PI / 180);
    const owR = new THREE.Mesh(fOuterWingGeo, jetBodyMat);
    owR.position.set(3.8, 1.25, 1.0);
    owR.rotation.z = 74 * (Math.PI / 180);

    const tL = new THREE.Mesh(fTailGeo, jetBodyMat);
    tL.position.set(-1.0, 1.2, 4.6);
    tL.rotation.z = 0.28;
    const tR = new THREE.Mesh(fTailGeo, jetBodyMat);
    tR.position.set(1.0, 1.2, 4.6);
    tR.rotation.z = -0.28;

    const gN = new THREE.Mesh(fGearGeo, jetDarkMat);
    gN.position.set(0, -0.7, -4.4);
    const gL = new THREE.Mesh(fGearGeo, jetDarkMat);
    gL.position.set(-1.2, -0.7, 1.2);
    const gR = new THREE.Mesh(fGearGeo, jetDarkMat);
    gR.position.set(1.2, -0.7, 1.2);

    jg.add(fuse, nose, can, intL, intR, iwL, iwR, owL, owR, tL, tR, gN, gL, gR);
    propsGroup.add(jg);
  }

  // ---- Deck Tow Tractors ("Mules") & Crash Crane ("Tilly") ----
  const muleMat = new THREE.MeshStandardMaterial({ color: 0xebb305, roughness: 0.6, metalness: 0.2 });
  const tireMat = matBoot;
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xffaa00 });
  const muleGeo = new THREE.BoxGeometry(1.7, 0.85, 3.1);
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 8);
  wheelGeo.rotateZ(Math.PI / 2);

  let muleBeacon = null;
  for (let i = 0; i < 2; i++) {
    const mg = new THREE.Group();
    mg.position.set(18.2 + i * 0.3, 0.65, 30 + i * 24);
    mg.rotation.y = i === 0 ? 0.25 : -0.18;
    mg.add(new THREE.Mesh(muleGeo, muleMat));
    for (const [wx, wz] of [[-0.85, -1.0], [0.85, -1.0], [-0.85, 1.0], [0.85, 1.0]]) {
      const wh = new THREE.Mesh(wheelGeo, tireMat);
      wh.position.set(wx, -0.35, wz);
      mg.add(wh);
    }
    if (i === 0) {
      muleBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.24), beaconMat);
      muleBeacon.position.set(0, 0.56, -0.6);
      mg.add(muleBeacon);
    }
    propsGroup.add(mg);
  }

  // Crash crane ("Tilly")
  const crane = new THREE.Group();
  crane.position.set(19.2, 0.9, 76);
  crane.rotation.y = -0.35;
  crane.add(new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.4, 5.2), muleMat));
  const boom = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 7.6), muleMat);
  boom.position.set(0, 2.3, -2.5);
  boom.rotation.x = 0.42;
  crane.add(boom);
  propsGroup.add(crane);

  // Catapult ICC status light near Bow Cat 1
  const iccMat = new THREE.MeshBasicMaterial({ color: 0xffaa00 });
  const iccLight = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), iccMat);
  iccLight.position.set(-11.5, 0.55, -64);
  propsGroup.add(iccLight);

  let mountedAlly = null;
  let ballErr = 0;

  // Scratch vectors (zero per-frame heap allocations)
  const _locP = new THREE.Vector3();
  const _invQ = new THREE.Quaternion();

  function mount(ally) {
    if (!ally || !ally.root) return;
    mountedAlly = ally;
    const deckY = (ally.deckYLocal && ally.deckYLocal.bow0) || ally.deckY || 19;
    deckGroup.position.set(0, deckY, 0);
    ally.root.add(deckGroup);
  }

  let shootK = 0;
  let hookClearK = 0;

  function update(dt, now) {
    if (!mountedAlly || !mountedAlly.root || !mountedAlly.root.visible) {
      deckGroup.visible = false;
      return;
    }
    deckGroup.visible = true;

    const dx = state.position.x - mountedAlly.root.position.x;
    const dz = state.position.z - mountedAlly.root.position.z;
    const dist = Math.hypot(dx, dz);

    crewGroup.visible = dist < 1200;
    propsGroup.visible = dist < 2400;
    fresnelGroup.visible = dist < 3200;

    // 1. Animate flight-deck crew
    if (crewGroup.visible) {
      const cat = getCat ? getCat() : null;
      const ph = cat ? cat.ph : 'NONE';
      const arm = cat ? cat.arm : 0;

      const wantShoot = (ph === 'HOLD' && arm >= 0.35) || ph === 'LAUNCH' ? 1 : 0;
      shootK += (wantShoot - shootK) * Math.min(1, dt * 6.5);

      // Shooter pose: stand/wave -> one-knee forward-pointing launch pose
      shooter.body.position.y = 0.54 - shootK * 0.35;
      shooter.body.rotation.x = -shootK * 0.25;
      shooter.legL.rotation.x = shootK * 0.95;
      shooter.legR.rotation.x = -shootK * 0.85;
      const idleWave = ph === 'HOLD' && arm < 0.35 ? Math.sin(now * 6) * 0.55 - 1.2 : -0.2;
      shooter.armR.rotation.x = THREE.MathUtils.lerp(idleWave, -Math.PI * 0.52, shootK);
      shooter.armL.rotation.x = THREE.MathUtils.lerp(0.15, 0.45, shootK);

      const wantClear = ph === 'LAUNCH' || (ph === 'HOLD' && arm > 0.2) ? 1 : 0;
      hookClearK += (wantClear - hookClearK) * Math.min(1, dt * 4);
      hookCrew.root.position.x = THREE.MathUtils.lerp(-11.2, -13.4, hookClearK);
      hookCrew.body.position.y = THREE.MathUtils.lerp(0.32, 0.54, hookClearK);

      // Subtle idle motion on deck crew + LSO
      const sw = Math.sin(now * 2.1) * 0.08;
      planeCap.armR.rotation.x = -0.3 + sw;
      fuelCrew.armL.rotation.x = 0.2 - sw;
      ordCrew.armR.rotation.z = -0.15 + sw * 0.5;
      lso.armL.rotation.z = 0.5 + Math.sin(now * 3.4) * 0.15;
    }

    // 2. Rotate tow tractor beacon & update ICC catapult status light
    if (propsGroup.visible) {
      if (muleBeacon) muleBeacon.rotation.y += dt * 7.5;
      const cat = getCat ? getCat() : null;
      const ph = cat ? cat.ph : 'NONE';
      iccMat.color.setHex(ph === 'LAUNCH' ? 0x22ff66 : ph === 'HOLD' ? 0xffaa00 : 0x336688);
    }

    // 3. Working Fresnel Optical Landing System ("Meatball")
    if (fresnelGroup.visible && dist < 2800) {
      const deckY = (mountedAlly.deckYLocal && mountedAlly.deckYLocal.bow0) || mountedAlly.deckY || 19;
      _invQ.copy(mountedAlly.root.quaternion).invert();
      _locP.copy(state.position).sub(mountedAlly.root.position).applyQuaternion(_invQ);

      if (_locP.z > 110) {
        const aftDist = _locP.z - 102;
        const horiz = Math.hypot(_locP.x, aftDist);
        const gsDeg = Math.atan2(_locP.y - deckY, horiz) * (180 / Math.PI);
        ballErr = THREE.MathUtils.clamp((gsDeg - 3.5) / 1.5, -1, 1);
      } else {
        ballErr = 0;
      }

      meatball.position.y = ballErr * 1.15;
      ballMat.color.setHex(ballErr < -0.55 ? 0xff2e3a : 0xffb820);

      const wo = getWaveoff ? getWaveoff() : null;
      const waving = !!(wo && (wo.st === 'ABORT' || wo.st === 'AMBUSH'));
      const pulse = waving && Math.floor(now * 8) % 2 === 0;
      waveOffL.visible = pulse;
      waveOffR.visible = pulse;
    }
  }

  return {
    mount,
    update,
    get stats() {
      return { mounted: !!mountedAlly, ballErr: +ballErr.toFixed(2), deckVisible: deckGroup.visible };
    },
  };
}

// @ts-check
// ANGELS ZERO — articulated F-15C control surfaces + F100 variable nozzles.
//
// assets/angels_zero_jet.glb carries Ctrl_* nodes whose origin sits on the
// hinge line, with the hinge axis in glTF extras (userData.hinge_axis) and
// the surface type in userData.hinge_kind. Each frame every surface springs
// (dt * 12) toward a deflection derived from the live flight commands:
//   stabilators  all-moving slabs: pitch +/- roll differential, clamp +/-24 deg
//   ailerons     opposing roll, +/-20 deg
//   flaps        auto droop 0 -> 26 deg below ~260 kt / at high AoA
//   rudders      yaw (manual A/D + turn coordination), +/-22 deg
//   speedbrake   dorsal panel 0 -> 46 deg up while braking (S) or overspeed
//   intake ramps Intake_Ramp_L/R: flush below M0.7, nodding down to -11 deg by M2.0
// Supersonic aileron lockout: across M0.95 -> M1.05 the ailerons fair flush to
// 0 deg and the stabilator roll differential grows from +/-9 to +/-20 deg so the
// tails carry 100 % of the roll authority (as on the real F-15).
// Sign conventions (model axes: x right, y up, z aft): a positive rotation
// about +X moves an aft trailing edge DOWN; about +Y moves it to the RIGHT.
// Nozzle_L / Nozzle_R scale radially (x / y about the nozzle centre): relaxed
// open at idle, constricted to 0.84x at military power, flared to 1.16x in
// afterburner, with an inner turbine / afterburner glow ring.
// F-22A (GLB rig, extras.mech_kind): Nozzle_*_Upper / _Lower paddles tilt together for
// pitch vectoring and spread / close with throttle; Bay_Main_* and Bay_Side_* are the
// real weapons-bay doors. A model without those nodes falls back to the box doors below.

const D2R = Math.PI / 180;

export function createSurfaces(THREE, model, opts = {}) {
  const isF22 = !!opts.isF22;
  const clamp = THREE.MathUtils.clamp;
  const smooth = THREE.MathUtils.smoothstep;
  const surfaces = {}, nozzles = [], bayRig = { main: [], side: [] };
  const hinged = o => ({ o, base: o.quaternion.clone(), axis: new THREE.Vector3().fromArray(o.userData.hinge_axis).normalize(), rad: o.userData.open_deg * D2R });
  model.traverse(o => {
    const kind = o.userData && o.userData.hinge_kind;
    if (isF22 && o.userData && o.userData.mech_kind === 'bay_door') bayRig[/^Bay_Main/.test(o.name) ? 'main' : 'side'].push(hinged(o));
    if (!kind) return;
    if (kind === 'nozzle') { nozzles.push(makeNozzle(o)); return; }
    const ax = o.userData.hinge_axis || [1, 0, 0];
    surfaces[o.name] = { o, kind, base: o.quaternion.clone(), axis: new THREE.Vector3(ax[0], ax[1], ax[2]).normalize(), angle: 0, target: 0 };
  });

  // F-22A internal weapons bays (ventral main bay + side AIM-9 cheek bays): GLB doors, else box stand-ins.
  const bays = { main: { open: 0, hold: 0, L: null, R: null }, side: { open: 0, hold: 0, L: null, R: null } };
  if (isF22 && !(bayRig.main.length && bayRig.side.length)) {
    const bayGrp = new THREE.Group();
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x4b525c, metalness: 0.35, roughness: 0.58 });
    const makeDoor = (px, py, pz, sx, sy, sz, ox, oy) => {
      const piv = new THREE.Group(); piv.position.set(px, py, pz);
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), doorMat);
      m.position.set(ox, oy, 0); piv.add(m); bayGrp.add(piv); return piv;
    };
    bays.main.L = makeDoor(-0.88, -1.94, -1.95, 0.86, 0.05, 4.1, 0.43, 0);
    bays.main.R = makeDoor(0.88, -1.94, -1.95, 0.86, 0.05, 4.1, -0.43, 0);
    bays.side.L = makeDoor(-1.68, -1.26, -2.10, 0.05, 0.42, 2.5, 0, -0.21);
    bays.side.R = makeDoor(1.68, -1.26, -2.10, 0.05, 0.42, 2.5, 0, -0.21);
    model.add(bayGrp);
  }
  function openBay(kind = 'side') {
    if (!isF22) return;
    bays[kind === 'main' ? 'main' : 'side'].hold = 0.95;
  }

  // Inner turbine / afterburner glow ring, parented to the nozzle (dilates with it).
  function makeNozzle(o) {
    let r = 0.5, zAft = 0.5;
    const paddles = isF22 ? o.children.filter(c => c.userData && c.userData.mech_kind === 'tvc')
      .map(c => ({ ...hinged(c), spread: /Upper$/.test(c.name) ? -1 : 1 })) : [];
    const box = new THREE.Box3().setFromObject(o, true);
    if (!box.isEmpty()) {
      const inv = new THREE.Matrix4().copy(o.matrixWorld).invert();
      const lb = box.clone().applyMatrix4(inv);
      r = Math.min(lb.max.x - lb.min.x, lb.max.y - lb.min.y) * 0.5;
      zAft = lb.max.z;
    }
    const mat = new THREE.MeshBasicMaterial({ color: 0xff9a3c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(r * 0.18, r * 0.62, 32), mat);
    ring.position.set(0, 0, zAft * 0.25);                   // recessed inside the exhaust can, facing aft
    ring.renderOrder = 6;
    o.add(ring);
    const core = new THREE.Mesh(new THREE.CircleGeometry(r * 0.2, 24), mat.clone());
    core.position.set(0, 0, zAft * 0.25 - 0.02);
    core.material.color.set(0xfff0c0);
    o.add(core);
    if (paddles.length) {                                   // glow sits on the flame-holder at the back of the burner duct
      ring.geometry.dispose(); ring.geometry = new THREE.RingGeometry(0.09, 0.31, 32);
      core.geometry.dispose(); core.geometry = new THREE.CircleGeometry(0.1, 24);
      const cx = o.position.x < 0 ? 0.016 : -0.016;
      ring.position.set(cx, 0.02, -0.80); core.position.set(cx, 0.02, -0.82);
    }
    return { o, ring, core, paddles, radius: 1, baseScale: o.scale.clone(), baseQuat: o.quaternion.clone(), tvcAngle: 0 };
  }

  const _q = new THREE.Quaternion(), _axisX = new THREE.Vector3(1, 0, 0);
  const out = {};
  // c: { pitch, roll, yaw } normalised rate commands (-1..1, pitch +nose up,
  //      roll +left, yaw +nose left), kts, mach, alpha (rad), throttle,
  //      afterburner, airbrake (0..1), active (bool)
  function update(dt, c) {
    const k = Math.min(1, dt * 12);
    const rollRight = -c.roll;
    const stabPitch = -c.pitch * 20;                          // nose-up -> trailing edges up
    const lock = smooth(c.mach || 0, 0.95, 1.05);             // supersonic aileron lockout
    const diff = 9 + 11 * lock;                               // stabilator roll differential takes over
    const ramp = -11 * smooth(c.mach || 0, 0.7, 2.0);         // variable intake ramps
    const t = {
      Ctrl_Stabilator_L: clamp(stabPitch + rollRight * diff, -24, 24),
      Ctrl_Stabilator_R: clamp(stabPitch - rollRight * diff, -24, 24),
      Ctrl_Aileron_L: clamp(rollRight * 20 * (1 - lock), -20, 20),
      Ctrl_Aileron_R: clamp(-rollRight * 20 * (1 - lock), -20, 20),
      Intake_Ramp_L: ramp, Intake_Ramp_R: ramp,
      Ctrl_Rudder_L: clamp(-c.yaw * 22, -22, 22),
      Ctrl_Rudder_R: clamp(-c.yaw * 22, -22, 22),
      Ctrl_Speedbrake: -48 * clamp(c.airbrake, 0, 1)                     // dorsal spine brake, 0 -> 48 deg
    };
    // Auto flaps: droop at low speed / high AoA, flush at high speed.
    const droop = Math.max(smooth(-c.kts, -260, -170), smooth(c.alpha, 0.12, 0.24));
    t.Ctrl_Flap_L = t.Ctrl_Flap_R = 26 * droop;
    for (const name in surfaces) {
      const s = surfaces[name];
      s.target = c.active ? (t[name] ?? 0) : 0;
      s.angle += (s.target - s.angle) * k;
      s.o.quaternion.copy(s.base).multiply(_q.setFromAxisAngle(s.axis, s.angle * D2R));
      out[name] = s.angle;
    }
    // F100 / F119 convergent-divergent nozzles (F-22A adds +/-20 deg 2D pitch TVC).
    const thr = clamp(c.throttle, 0, 1), ab = clamp(c.afterburner, 0, 1);
    const dry = 1.06 + (0.84 - 1.06) * smooth(thr, 0.15, 0.75);   // relaxed open at idle -> tight at MIL
    const target = c.active ? dry + (1.16 - dry) * ab : 1.06;
    const glow = c.active ? clamp(0.15 + 0.55 * thr + 0.9 * ab, 0, 1.4) : 0;
    const tvcTarget = isF22 && c.active ? clamp((c.pitch || 0) * 20, -20, 20) : 0;
    const slit = 0.82 + 0.36 * clamp(ab + 0.35 * thr, 0, 1);
    for (const n of nozzles) {
      n.radius += (target - n.radius) * Math.min(1, dt * 6);
      if (n.paddles.length) {
        // Nose-up command -> both trailing edges up (jet deflected up, tail pushed down), like the stabilators.
        // Spread: lips closed ~6 deg each at military power, open ~6 deg in afterburner. Each paddle stays within its +/-20 deg.
        n.tvcAngle += (-tvcTarget - n.tvcAngle) * Math.min(1, dt * 14);
        for (const p of n.paddles) {
          const deg = clamp(n.tvcAngle + p.spread * (n.radius - 1) * 38, -20, 20);
          p.o.quaternion.copy(p.base).multiply(_q.setFromAxisAngle(p.axis, deg * D2R));
        }
      } else if (isF22) {
        n.tvcAngle += (tvcTarget - n.tvcAngle) * Math.min(1, dt * 14);
        n.o.quaternion.copy(n.baseQuat).multiply(_q.setFromAxisAngle(_axisX, n.tvcAngle * D2R));
        n.o.scale.set(n.baseScale.x, n.baseScale.y * slit, n.baseScale.z);
      } else {
        n.o.scale.set(n.baseScale.x * n.radius, n.baseScale.y * n.radius, n.baseScale.z);
      }
      n.ring.material.opacity = 0.55 * glow;
      n.ring.material.color.setRGB(1.0, 0.55 + 0.25 * ab, 0.18 + 0.3 * ab);
      n.core.material.opacity = 0.65 * glow * (0.4 + 0.6 * ab);
    }
    if (isF22) {
      for (const kName of ['main', 'side']) {
        const b = bays[kName];
        if (b.hold > 0) { b.hold = Math.max(0, b.hold - dt); b.open = Math.min(1, b.open + dt / 0.22); }
        else b.open = Math.max(0, b.open - dt / 0.28);
        const ang = smooth(b.open, 0, 1) * (kName === 'main' ? 88 : 78) * D2R;
        for (const d of bayRig[kName]) d.o.quaternion.copy(d.base).multiply(_q.setFromAxisAngle(d.axis, d.rad * smooth(b.open, 0, 1)));
        if (b.L) b.L.rotation.z = kName === 'main' ? ang : -ang;
        if (b.R) b.R.rotation.z = kName === 'main' ? -ang : ang;
      }
    }
    out.aileronLock = +lock.toFixed(2);
    out.nozzle = nozzles.length ? +nozzles[0].radius.toFixed(3) : null;
    out.tvcDeg = isF22 && nozzles.length ? +nozzles[0].tvcAngle.toFixed(1) : 0;
    out.bayOpen = Math.max(bays.main.open, bays.side.open);
    out.glow = +glow.toFixed(2);
    return out;
  }

  return {
    update, openBay,
    get bayOpen() { return Math.max(bays.main.open, bays.side.open); },
    get bayState() { return { main: +bays.main.open.toFixed(2), side: +bays.side.open.toFixed(2) }; },
    get names() { return Object.keys(surfaces).concat(nozzles.map(n => n.o.name)); },
    get angles() { return out; }
  };
}

// @ts-check
// ANGELS ZERO — surface targets: SAM sites, coastal AAA, strike jammers and
// ground-map designation (extracted from combat.js). Seam shape: env-factory
// over the host's live state. The host owns theming callbacks, scoring/events,
// and the naval fleet; this module owns the target records, their geometry
// builders, spawn/destroy/damage lifecycle, drift update and the >UGB
// ground-candidate selection.

/**
 * @typedef {Object} SamAaaEnv
 * @property {any} THREE
 * @property {any} S player state (position, velocity, speed)
 * @property {any} C combat state (score, kills, groundTgt, ccrpArmed, climb, ceil)
 * @property {any} scene
 * @property {(x:number,z:number) => number} terrainHeight
 * @property {{ canyonCenter?: {x:number,z:number}, bridges?: any[], canyonX?: (z:number) => number, terrainCenter: {x:number,z:number}, sectorAt?: (x:number,z:number) => {id:number}, onSmoke?: (pos:any, n:number) => void, onRadio?: (kind:string, o?:any) => void, onTele?: (kind:string, pos:any) => void, onSlowMo?: () => void, onWing?: (text:string, who:string) => void, debug?: boolean, getMapProps?: () => any }} env
 * @property {(pos:any, scale:number, opts?:any) => void} explosion
 * @property {(kind:string, text:string, points?:number, color?:string) => void} pushEvent
 * @property {(text:string, dur:number, color?:string) => void} say
 * @property {(kind:string, sub?:string) => void} awardStyle
 * @property {(e:any) => void} designate
 * @property {any} [navalState]
 * @property {() => boolean} fleetAlive
 * @property {() => boolean} stagedMission
 * @property {() => void} spawnFleet
 * @property {any} fire particle pool
 * @property {any} smoke particle pool
 * @property {(x:number,y:number,z:number,vx:number,vy:number,vz:number,life:number,s0:number,s1:number,r:number,g:number,b:number,a?:number,drag?:number,rise?:number) => any} spo
 * @property {(e:any, kind:number) => void} emitStamp
 * @property {(s:any, out:any) => any} subWorld
 * @property {any[]} SUB_TGT
 * @property {any[]} SITE_TGT
 * @property {Int8Array} SITE_ON
 * @property {number} STRIKE_N
 * @property {number} STRIKE_HP_K
 * @property {number} STRIKE_PTS
 * @property {number} CLIMB_WALL_T
 * @property {(fn?:any) => number} rand
 * @property {(v:number, lo:number, hi:number) => number} clamp
 * @property {number} D2R
 */

/**
 * @param {SamAaaEnv} env
 * @returns {{ surface: any[], strikeTargets: any[], surfMat: (hex:number, rough?:number, metal?:number) => any, buildSAM: () => any, buildFlak: () => any, buildStrikeTgt: (i:number) => any, strikeAlive: () => boolean, spawnSurface: () => void, destroySurface: (t:any) => void, damageSurface: (t:any, n:number) => void, updateSurface: (dt:number) => void, groundCandidates: () => any[], autoGroundTarget: () => void, cycleGroundTarget: () => any, SURF_RESPAWN: number }}
 */
export function createSamAaa(env) {
  const { THREE, S, C, scene, terrainHeight, explosion, pushEvent, say, awardStyle, designate, fleetAlive, stagedMission, spawnFleet, fire, smoke, spo, emitStamp, subWorld, SUB_TGT, SITE_TGT, SITE_ON, STRIKE_N, STRIKE_HP_K, STRIKE_PTS, CLIMB_WALL_T, rand, clamp, D2R } = env;
  const e = env.env;
  const surface = [];
  const SURF_RESPAWN = 40;
  let surfRespawn = 0;
  const _fp = new THREE.Vector3();
  function surfMat(hex, rough = 0.75, metal = 0.25) { return new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal }); }
  function buildSAM() {
    const g = new THREE.Group();
    const conc = surfMat(0x8d8a82, 0.95, 0), olive = surfMat(0x4b5233, 0.8, 0.2), dark = surfMat(0x2a2d2a, 0.6, 0.4), white = surfMat(0xd9dcd6, 0.5, 0.1);
    const mats = [conc, olive, dark, white];
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(16, 17, 0.8, 28), conc); pad.position.y = 0.4; g.add(pad);
    // Twin quad-tube launchers raised at 40 deg on turntables.
    for (const sx of [-6, 6]) {
      const tt = new THREE.Group(); tt.position.set(sx, 0.8, 2); g.add(tt);
      tt.add(new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.4, 6.2), olive).translateY(0.7));
      const rack = new THREE.Group(); rack.position.y = 1.8; rack.rotation.x = 0.7; tt.add(rack);
      for (const [x, y] of [[-0.6, 0], [0.6, 0], [-0.6, 1.0], [0.6, 1.0]]) {
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 6.8, 12), olive); tube.rotation.x = Math.PI / 2; tube.position.set(x, y, 0); rack.add(tube);
        const cap = new THREE.Mesh(new THREE.CircleGeometry(0.4, 12), white); cap.position.set(x, y, -3.41); cap.rotation.y = Math.PI; rack.add(cap);
      }
    }
    // Search radar truck with a rotating dish.
    const truck = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.4, 7.5), olive); truck.position.set(0, 2.0, -8); g.add(truck);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 5.5, 8), dark); mast.position.set(0, 5.9, -8); g.add(mast);
    const dish = new THREE.Group(); dish.position.set(0, 8.8, -8); g.add(dish);
    const d = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.25, 20, 1, true), dark); d.rotation.x = Math.PI / 2 - 0.3; dish.add(d);
    dish.add(new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.5, 0.3), dark));
    for (const [x, z] of [[-11, -2], [11, -4]]) { const s = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.0, 5.2), olive); s.position.set(x, 1.8, z); g.add(s); }
    return { g, spin: dish, mats, r: 18, kind: 'SAM SITE', hp: 50 };
  }
  function buildFlak() {
    const g = new THREE.Group();
    const sand = surfMat(0x8a7f62, 0.95, 0), olive = surfMat(0x4b5233, 0.8, 0.2), dark = surfMat(0x2a2d2a, 0.6, 0.4);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(5, 1.2, 6, 18), sand); ring.rotation.x = Math.PI / 2; ring.position.y = 0.9; g.add(ring);
    const spin = new THREE.Group(); spin.position.y = 1.6; g.add(spin);
    spin.add(new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2, 1.4, 10), olive));
    for (const sx of [-0.5, 0.5]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 4.2, 6), dark); b.rotation.x = Math.PI / 2 - 0.7; b.position.set(sx, 1.6, -1.5); spin.add(b); }
    return { g, spin, mats: [sand, olive, dark], r: 10, kind: 'FLAK', hp: 40, aimSpin: true };
  }
  // Jammer bunker geometry is built ONCE and shared by all four sites. Materials are
  // per-site (destroySurface darkens t.mats on death), so one kill cannot black out the rest.
  const STRIKE_GEO = {
    bunker: new THREE.BoxGeometry(14, 5, 10), roof: new THREE.BoxGeometry(15, 1.2, 11),
    mast: new THREE.CylinderGeometry(0.4, 0.6, 18, 6), cross: new THREE.BoxGeometry(6, 0.3, 0.3),
    barge: new THREE.BoxGeometry(30, 8, 30)
  };
  const strikeTargets = [];
  function buildStrikeTgt(i) {
    const g = new THREE.Group();
    const conc = surfMat(0x5a5e57, 0.92, 0.08), steel = surfMat(0x8d918f, 0.7, 0.3);
    const bunker = new THREE.Mesh(STRIKE_GEO.bunker, conc); bunker.position.y = 2.5; g.add(bunker);
    const roof = new THREE.Mesh(STRIKE_GEO.roof, conc); roof.position.y = 5.4; roof.rotation.x = -0.14; g.add(roof);
    const mast = new THREE.Mesh(STRIKE_GEO.mast, steel); mast.position.set(0, 14, 0); g.add(mast);
    const cross = new THREE.Mesh(STRIKE_GEO.cross, steel); cross.position.set(0, 20.5, 0); g.add(cross);
    const hp = Math.round(STRIKE_HP_K * 50);                 // SAM SITE hp (buildSAM)
    const t = { g, mats: [conc, steel], matHex: [0x5a5e57, 0x8d918f], r: 12, kind: 'STRIKE_TGT',
      label: 'JAMMER-0' + (i + 1), hp, hpMax: hp, strike: true };
    strikeTargets.push(t);
    return t;
  }
  function strikeAlive() { for (let i = 0; i < strikeTargets.length; i++) if (strikeTargets[i].alive) return true; return false; }
  function siteSpots() {
    const r = (() => { let a = 90731; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
    const cx = e.terrainCenter.x, cz = e.terrainCenter.z, land = [];
    let sea = null;
    // Island SAM sites: on SEC-02 Bridge Strait ground first (headlands / coasts), else anywhere.
    const inStrait = (x, z) => !e.sectorAt || e.sectorAt(x, z).id === 2;
    for (let i = 0; i < 8000 && (land.length < 3 || !sea); i++) {
      const a = r() * Math.PI * 2, d = 1500 + r() * 9000, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const h = terrainHeight(x, z);
      if (land.length < 3 && h > 12 && h < 260 && (i > 6000 || inStrait(x, z))) {
        let flat = true;
        for (const [ox, oz] of [[30, 0], [-30, 0], [0, 30], [0, -30]]) if (Math.abs(terrainHeight(x + ox, z + oz) - h) > 6) flat = false;
        if (flat && land.every(p => Math.hypot(p.x - x, p.z - z) > 2600)) land.push({ x, z, h });
      }
      if (!sea && d > 5000) {
        let deep = true;
        for (const [ox, oz] of [[0, 0], [600, 0], [-600, 0], [0, 600], [0, -600]]) if (terrainHeight(x + ox, z + oz) > -25) deep = false;
        if (deep) sea = { x, z };
      }
    }
    return { land, sea };
  }
  // Land targets (SAM sites + SEC-02 coastal flak nests); the naval task force is
  // managed separately (spawnFleet) and kept in the same `surface` list.
  // SAM / AAA sites own every geometry + material they use (buildSAM / buildFlak),
  // so a retired site must free them or each respawn leaks ~90 GPU geometries.
  function disposeGroup(g) {
    g.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) { if (Array.isArray(o.material)) for (const m of o.material) m.dispose(); else o.material.dispose(); }
    });
  }
  function spawnSurface() {
    if (C.mcfg.enemyMsl === false && C.mcfg.wingmen === 'NONE') return;
    for (let i = surface.length - 1; i >= 0; i--) if (!surface[i].fleet && !surface[i].strike) { scene.remove(surface[i].g); disposeGroup(surface[i].g); surface.splice(i, 1); }
    const { land } = siteSpots();
    land.forEach((p, i) => {
      const t = buildSAM();
      t.g.position.set(p.x, p.h, p.z); t.g.rotation.y = i * 1.7;
      Object.assign(t, { pos: new THREE.Vector3(p.x, p.h + 2, p.z), alive: true, burn: 0, label: 'SAM ' + (i + 1), id: 'S' + (i + 1) });
      scene.add(t.g); surface.push(t);
    });
    // Coastal flak nests on the bridge headlands, 260 m inland from each abutment.
    let n = 0;
    for (const b of e.bridges || []) {
      for (const [a, o] of [[b.a, b.b], [b.b, b.a]]) {
        const dx = a.x - o.x, dz = a.z - o.z, l = Math.hypot(dx, dz) || 1, x = a.x + dx / l * 260, z = a.z + dz / l * 260, h = terrainHeight(x, z);
        if (h < 4) continue;
        const t = buildFlak();
        t.g.position.set(x, h, z);
        Object.assign(t, { pos: new THREE.Vector3(x, h + 2, z), alive: true, burn: 0, label: 'AAA ' + (++n), id: 'F' + n, flakCD: rand() * 2 });
        scene.add(t.g); surface.push(t);
      }
    }
    // Strike jammers spawn once per sortie: never re-created by the 40 s surface respawn.
    if (!surface.some(t => t.strike)) {
      for (let i = 0; i < STRIKE_N; i++) {
        const t = buildStrikeTgt(i);
        let x, y, z;
        if (i < 2) {                                          // canyon floor: flat bank inside 260 m of the gorge centreline
          z = i === 0 ? -6400 : -7600;
          const cx = e.canyonX ? e.canyonX(z) : -5600;
          let found = false;
          for (let d = 0; d <= 260 && !found; d += 10) {
            const sides = d === 0 ? [1] : [1, -1];
            for (const s of sides) {
              const px = cx + s * d, h = terrainHeight(px, z);
              if (h < 1 || h > 25) continue;
              const slope = Math.hypot(terrainHeight(px + 12, z) - terrainHeight(px - 12, z),
                terrainHeight(px, z + 12) - terrainHeight(px, z - 12)) / 24;
              if (slope >= 0.35) continue;
              x = px; y = h; found = true; break;
            }
          }
          if (!found) {                                       // gorge water: pooled 30x8x30 grey barge
            x = cx; y = 8;
            const barge = new THREE.Mesh(STRIKE_GEO.barge, surfMat(0x808080, 0.85, 0.1));
            barge.position.y = -4; t.g.add(barge); t.mats.push(barge.material); t.matHex.push(0x808080);
          }
        } else {                                              // Bridge Strait main span: pier footings, 30 m inboard
          const b = e.bridges && e.bridges[0], tw = b && b.towers[i - 2];
          if (tw) {
            const mid = b.a.clone().lerp(b.b, 0.5), dx = mid.x - tw.x, dz = mid.z - tw.z, l = Math.hypot(dx, dz) || 1;
            x = tw.x + dx / l * 30; z = tw.z + dz / l * 30;
          } else { x = -2700; z = -3900; }
          y = 6;                                              // pier top
        }
        t.g.position.set(x, y, z);
        Object.assign(t, { pos: new THREE.Vector3(x, y + 2, z), vel: new THREE.Vector3(), alive: true, burn: 0, id: 'J' + (i + 1) });
        scene.add(t.g); surface.push(t);
      }
    }
    if (C.groundTgt && !surface.includes(C.groundTgt)) C.groundTgt = null;
  }
  function destroySurface(t) {
    if (!t.alive) return;
    t.alive = false; t.burn = t.fleet ? 70 : 45;
    for (const m of t.mats) m.color.multiplyScalar(0.28);
    explosion(t.pos, t.ship ? 3.2 : 2.4, { kind: t.ship ? 'ship' : 'ground' });
    // Persistent oil-fire column (ambient.js). FORT claims two and gets a fire burst.
    if (e.onSmoke) e.onSmoke(t.pos, t.kind === 'FORT' ? 2 : 1);
    const pts = t.strike ? STRIKE_PTS : t.kind === 'CARRIER' ? 6000 : t.ship ? 2500 : t.kind === 'FLAK' ? 800 : 1200;
    C.score += pts; C.kills++;
    pushEvent('DESTROYED', `${t.kind} ${t.label} ${t.ship ? 'SUNK' : 'DESTROYED'}`, pts, '#52ff9c');
    say(t.kind === 'CARRIER' ? 'CARRIER IS GOING DOWN — MASSIVE SECONDARIES!' : t.ship ? 'SHACK! DESTROYER IS GOING DOWN'
      : t.kind === 'FLAK' ? 'SHACK! FLAK NEST SILENCED' : 'SHACK! SAM SITE DESTROYED', 2.4);
    if (t.fleet) {
      t.secondaries = t.kind === 'CARRIER' ? [0.5, 1.1, 1.8, 2.6, 3.5, 4.6, 6.0, 7.6] : [0.6, 1.4, 2.5, 3.9];
      if (C.designated === t) designate(null);
      if (e.onRadio) e.onRadio(fleetAlive() ? 'SHIP_SUNK' : 'FLEET_SUNK', { kind: t.kind });
    }
    if (t.strike) {
      if (e.onTele) e.onTele('STRIKE_KILL', t.pos);
      pushEvent('DESTROYED', (t.kind === 'FORT' ? 'BUNKER DOWN // ' : 'JAMMER DOWN // ') + t.label, STRIKE_PTS, '#ffbf3f');
      if (t.kind === 'FORT') {
        C.ceil.live = false; C.climb.on = true; C.climb.t = CLIMB_WALL_T; C.climb.sams = 0;
        C.climb.salvoT = 0; C.climb.rail = 0; C.climb.railT = 0;
        if (e.onWing) e.onWing('SAM WALL — FLARES, FLARES!', 'WARDEN-2');
        C.climbBanner = performance.now();
        if (e.onSlowMo) e.onSlowMo();
        if (e.onRadio) e.onRadio('CLIMB_OUT');
        if (e.debug) console.log('[ANGELS_ZERO] fort destroyed // climb out');
      }
      if (e.onSlowMo) e.onSlowMo();
      if (!strikeAlive()) { C.strikeDoneT = performance.now(); say('[ STRIKE COMPLETE // JAMMERS DOWN ]', 3, '#ffd45a'); }
    }
    if (C.groundTgt === t) { C.groundTgt = null; C.ccrpArmed = false; }
    awardStyle('KILL');
    C.killFlash = { t: performance.now(), mult: C.comboMult };
  }
  function damageSurface(t, n) {
    if (!t.alive) return;
    if (t.ship && t.hpMax === undefined) t.hpMax = t.hp;
    t.hp -= n;
    if (t.hp > 0) emitStamp(t, 0);
    if (t.ship && !t.smokeClaimed && t.hpMax && t.hp > 0 && t.hp < t.hpMax * 0.5) {
      t.smokeClaimed = true;
      if (e.onSmoke) e.onSmoke(t.pos, 1);
    }
    if (t.fleet && env.navalState) env.navalState.provoked = true;
    if (t.fleet && env.navalState && !env.navalState.hitSaid && n >= 20) { env.navalState.hitSaid = true; if (e.onRadio) e.onRadio('FLEET_HIT'); }
    if (t.hp <= 0) destroySurface(t);
  }
  function updateSurface(dt) {
    // Keep pooled weak-point targets in sync before any hit test this frame.
    for (let i = 0; i < SUB_TGT.length; i++) {
      const v = SUB_TGT[i];
      if (v.ship && v.ship.alive && v.ship.sub.on) { subWorld(v.ship, v.pos); v.alive = true; }
      else { v.alive = false; v.ship = null; }
    }
    const canyon = !!(C.mcfg && C.mcfg.ceiling);
    for (let i = 0; i < SITE_TGT.length; i++) SITE_TGT[i].alive = canyon && SITE_ON[i] === 1;
    let anyAlive = false;
    for (const t of surface) {
      if (t.spin) t.spin.rotation.y += dt * (t.alive ? 1.6 : 0);
      if (t.ship) {
        if (t.alive && t.fleet) { /* formation steaming: updateFleet() */ }
        else if (t.alive) {
          t.ang += dt * t.speed / t.orbitR;
          t.pos.set(t.center.x + Math.cos(t.ang) * t.orbitR, 0, t.center.z + Math.sin(t.ang) * t.orbitR);
          t.vel.set(-Math.sin(t.ang) * t.speed, 0, Math.cos(t.ang) * t.speed);
          t.g.position.copy(t.pos); t.g.rotation.y = Math.PI - t.ang;              // bow (-Z local) along the direction of travel
          if (rand() < dt * 6) {                                                    // bow wave / stern wake foam
            _fp.set(0, 0, 71).applyQuaternion(t.g.quaternion).add(t.pos);
            smoke.spawn(spo(_fp.x + (rand() - 0.5) * 10, 1, _fp.z + (rand() - 0.5) * 10, 0, 0.3, 0, 6, 8, 26, 0.92, 0.95, 0.97, 0.45, 0.2));
          }
        } else {                                                                    // listing and settling
          t.sink = Math.min(t.sink + dt * 0.5, t.sinkMax || 14); t.vel.set(0, 0, 0);
          t.g.position.y = -t.sink; t.g.rotation.z = Math.min(0.32, t.sink * 0.03);
          if (t.wake) t.wake.position.y = 0.6 + t.sink;                       // wake stays on the surface
        }
      }
      if (t.alive && !t.strike) anyAlive = true;                // jammers don't gate the 40 s SAM / AAA respawn
      else if (t.burn > 0) {
        t.burn -= dt;
        if (rand() < dt * 14) fire.spawn(spo(t.pos.x + (rand() - 0.5) * t.r, t.pos.y + 3, t.pos.z + (rand() - 0.5) * t.r, 0, 6, 0, 0.7 + rand() * 0.5, 6, 14, 1, 0.5 + rand() * 0.3, 0.12, 0.85, 1.2));
        if (rand() < dt * 10) { const gg = 0.07 + rand() * 0.05; smoke.spawn(spo(t.pos.x + (rand() - 0.5) * t.r * 0.6, t.pos.y + 5, t.pos.z + (rand() - 0.5) * t.r * 0.6, (rand() - 0.5) * 3, 10 + rand() * 6, (rand() - 0.5) * 3, 8 + rand() * 4, 12, 70, gg, gg, gg, 0.75, 0.4, 2)); }
      }
    }
    // Staged missions (NAVAL / CANYON / ACE) own every surface target: no legacy
    // 40 s jammer / task-force respawn, which used to resurrect ships in ACE_DUEL.
    if (surface.length && !anyAlive && !stagedMission() && !(C.mcfg && C.mcfg.freeFlight)) {
      surfRespawn += dt;
      if (surfRespawn > SURF_RESPAWN) { surfRespawn = 0; spawnSurface(); spawnFleet(); say('NEW STRIKE TARGETS ON THE GROUND MAP', 2.5); }
    } else surfRespawn = 0;
  }
  // Ground-map designation for >UGB: nearest live target within 45 deg of the
  // flight path and 25 km. cycle=true picks the next one by range.
  const _gcPool = Array.from({ length: 64 }, () => ({ t: null, d: 0, ang: 0 })), _gcOut = [];
  const _gcV = { x: 0, z: 0 };
  function groundCandidates() {
    _gcOut.length = 0;
    const mp = e.getMapProps && e.getMapProps();
    if (mp && !mp.islands && !mp.terrain) return _gcOut;
    _gcV.x = S.velocity.x; _gcV.z = S.velocity.z;
    let vl = Math.hypot(_gcV.x, _gcV.z);
    if (vl < 1) { _gcV.x = 0; _gcV.z = -1; vl = 1; }
    _gcV.x /= vl; _gcV.z /= vl;
    let n = 0;
    const add = t => {
      if (!t || !t.alive || n >= _gcPool.length) return;
      const dx = t.pos.x - S.position.x, dz = t.pos.z - S.position.z, d = Math.hypot(dx, dz);
      if (d > 25000) return;
      const ang = Math.acos(clamp((dx * _gcV.x + dz * _gcV.z) / Math.max(d, 1), -1, 1));
      if (ang > 45 * D2R) return;
      const c = _gcPool[n++]; c.t = t; c.d = d; c.ang = ang;
    };
    for (const t of surface) add(t);
    // Linked weak points become ground-designatable virtual targets.
    for (let i = 0; i < SUB_TGT.length; i++) {
      const v = SUB_TGT[i];
      if (v.ship && v.ship.alive && v.ship.sub.on) { subWorld(v.ship, v.pos); v.alive = true; }
      else { v.alive = false; v.ship = null; }
      add(v);
    }
    const canyon = !!(C.mcfg && C.mcfg.ceiling);
    for (let i = 0; i < SITE_TGT.length; i++) {
      const v = SITE_TGT[i];
      v.alive = canyon && SITE_ON[i] === 1;
      if (v.alive) add(v);
    }
    // Insertion sort, strike targets first then by range (no array allocations).
    for (let i = 1; i < n; i++) {
      const c = _gcPool[i]; let j = i - 1;
      while (j >= 0 && ((_gcPool[j].t.strike ? 1 : 0) < (c.t.strike ? 1 : 0) ||
        ((_gcPool[j].t.strike ? 1 : 0) === (c.t.strike ? 1 : 0) && _gcPool[j].d > c.d))) { _gcPool[j + 1] = _gcPool[j]; j--; }
      _gcPool[j + 1] = c;
    }
    for (let i = 0; i < n; i++) _gcOut.push(_gcPool[i]);
    return _gcOut;
  }
  function autoGroundTarget() {
    const g = C.groundTgt;
    if (g && g.alive) {
      // Keep it while it is still ahead of the 3-9 line; once overflown, re-pick.
      const dx = g.pos.x - S.position.x, dz = g.pos.z - S.position.z;
      if (dx * S.velocity.x + dz * S.velocity.z > 0 || C.ccrpArmed) return;
    }
    const c = groundCandidates();
    C.groundTgt = c.length ? c[0].t : null;
  }
  function cycleGroundTarget() {
    const c = groundCandidates();
    if (!c.length) { C.groundTgt = null; say('NO SURFACE TARGET AHEAD', 1.0, '#ffbf3f'); return null; }
    const i = c.findIndex(x => x.t === C.groundTgt);
    C.groundTgt = c[(i + 1) % c.length].t; C.ccrpArmed = false;
    say('GROUND TGT — ' + C.groundTgt.kind + ' ' + C.groundTgt.label, 1.1);
    return C.groundTgt;
  }
  return { surface, strikeTargets, surfMat, buildSAM, buildFlak, buildStrikeTgt, strikeAlive, spawnSurface, destroySurface, damageSurface, updateSurface, groundCandidates, autoGroundTarget, cycleGroundTarget, SURF_RESPAWN };
}

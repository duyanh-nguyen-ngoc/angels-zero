// @ts-check
// ANGELS ZERO — M61A1 cannon: HDR tracer bolts, barrel heat, muzzle flash and
// 20 mm strike sparks (extracted from combat.js). Seam shape: env-factory over
// the host's live state (Phase 1 winner). The Tracers class stays host-side via
// the injected factory so the host owns InstancedMesh scene wiring; this module
// owns firing state (accumulator, heat, flash) and the strike-spark emitter.

/**
 * @typedef {Object} GunsEnv
 * @property {any} THREE
 * @property {any} S player state (position, velocity, quaternion, speed)
 * @property {any} C combat state (ammo, reload, gunHeat/Overheat, gunFiring, hitMarker)
 * @property {any} camera
 * @property {any} jet
 * @property {any} scene
 * @property {(x:number,z:number) => number} groundLevel
 * @property {(x:number,z:number) => number} terrainHeight
 * @property {() => boolean} isReady
 * @property {(text:string, dur:number, color?:string) => void} say
 * @property {(kind:string, pos:any, scale?:number) => void} [onSfx]
 * @property {(round:number) => void} [onGunRound]
 * @property {(port:any, right:any, up:any, vel:any) => void} [ejectCasing]
 * @property {(pos:any, nrm:any, water:boolean) => void} [ricochet]
 * @property {(x:number,y:number,z:number,vx:number,vy:number,vz:number,life:number,s0:number,s1:number,r:number,g:number,b:number,a?:number,drag?:number,rise?:number) => any} spo
 * @property {any} fire particle pool (spawn)
 * @property {any} smoke particle pool (spawn)
 * @property {string} LOG_V
 * @property {string} LOG_F
 * @property {number} G0
 * @property {number} FT
 * @property {(fn?:any) => number} rand
 * @property {(v:number, lo:number, hi:number) => number} clamp
 */

/**
 * @param {GunsEnv} env
 * @returns {{ playerTracers: any, enemyTracers: any, fireGun: (dt:number) => void, gunIdle: () => void, updateGunHeat: (dt:number, triggerHeld:boolean) => void, hitSparks: (p:any, v:any) => void, GUN_HEAT_T: number, GUN_RESUME: number, GUN_PORT: any, CONVERGE_M: number, DISPERSION: number, Tracers: any, muzzle: any, muzzleStreak: any, resetGunAcc: () => void }}
 */
export function createGuns(env) {
  const { THREE, S, C, camera, jet, scene, groundLevel, terrainHeight, say, rand, clamp, spo, fire, smoke } = env;
  const G0 = env.G0, FT = env.FT;
  const onSfx = env.onSfx || (() => {});
  const boltGeo = new THREE.CylinderGeometry(1, 0.3, 1, 6, 1, true); boltGeo.translate(0, 0.5, 0);   // y 0 = tail .. 1 = nose
  const BOLT_V = env.LOG_V + `
    varying float vT; varying float vF;
    void main() {
      vT = position.y; vF = instanceColor.r;
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      #include <logdepthbuf_vertex>
    }`;
  const BOLT_F = env.LOG_F + `
    uniform vec3 uHead; uniform vec3 uTail;
    varying float vT; varying float vF;
    void main() {
      #include <logdepthbuf_fragment>
      vec3 c = mix(uTail, uHead, smoothstep(0.2, 0.92, vT)) * (0.35 + 0.65 * vT) * vF;
      gl_FragColor = vec4(c, 1.0);
    }`;
  const _trbq = new THREE.Quaternion(), _trbm = new THREE.Matrix4(), _trbs = new THREE.Vector3(), _trbd = new THREE.Vector3(), _trbp = new THREE.Vector3(), _trbc = new THREE.Color(), _trBY = new THREE.Vector3(0, 1, 0);
  class Tracers {
    /**
     * @param {number} max
     * @param {any} head
     * @param {any} tail
     * @param {number} [lenMin]
     * @param {number} [lenMax]
     */
    constructor(max, head, tail, lenMin = 14, lenMax = 22) {
      this.max = max; this.lenMin = lenMin; this.lenMax = lenMax;
      this.pool = Array.from({ length: max }, () => ({ p: new THREE.Vector3(), prev: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, age: 0, dmg: 2.5 }));
      this.free = this.pool.slice();                       // recycled round objects
      this.list = [];                                      // live rounds (oldest first)
      /** @type {((b:any) => void) | null} */ this.onGround = null;
      const mat = new THREE.ShaderMaterial({ uniforms: { uHead: { value: head }, uTail: { value: tail } }, vertexShader: BOLT_V, fragmentShader: BOLT_F,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide, fog: false });
      this.mesh = new THREE.InstancedMesh(boltGeo, mat, max);
      for (let i = 0; i < max; i++) this.mesh.setColorAt(i, _trbc.setRGB(0, 0, 0));   // creates instanceColor (per-bolt fade)
      this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 9;
      scene.add(this.mesh);
    }
    /**
     * @param {any} p @param {any} v @param {number} life @param {number} [dmg]
     */
    add(p, v, life, dmg = 2.5) {
      const b = this.free.length ? this.free.pop() : this.list.shift();         // pool full: recycle the oldest round
      b.p.copy(p); b.prev.copy(p); b.v.copy(v); b.life = life; b.age = 0; b.dmg = dmg;
      this.list.push(b);
    }
    clear() { for (const b of this.list) this.free.push(b); this.list.length = 0; this.mesh.count = 0; }
    /**
     * @param {number} dt @param {(b:any) => boolean} [hitTest]
     */
    step(dt, hitTest) {
      let w = 0;
      for (let r = 0; r < this.list.length; r++) {
        const b = this.list[r];
        b.prev.copy(b.p); b.p.addScaledVector(b.v, dt); b.v.y -= G0 * dt; b.life -= dt; b.age += dt;
        if (b.life <= 0) { this.free.push(b); continue; }
        if (b.p.y < groundLevel(b.p.x, b.p.z)) {
          if (this.onGround) this.onGround(b);
          this.free.push(b); continue;
        }
        if (hitTest && hitTest(b)) { this.free.push(b); continue; }
        this.list[w++] = b;
      }
      this.list.length = w;
      const cam = camera.position;
      for (let i = 0; i < w; i++) {
        const b = this.list[i];
        const sp = b.v.length();
        _trbd.copy(b.v).divideScalar(Math.max(sp, 1e-3));
        const rel = _trbp.copy(b.v).sub(S.velocity).length();
        const L = (this.lenMin + (this.lenMax - this.lenMin) * Math.min(1, rel / 1100)) * Math.min(1, b.age * 30);
        const r = Math.max(0.22, b.p.distanceTo(cam) * 0.0024);            // >= ~3 px wide at the 62 deg FOV
        _trbq.setFromUnitVectors(_trBY, _trbd);
        _trbm.compose(_trbp.copy(b.p).addScaledVector(_trbd, -L), _trbq, _trbs.set(r, Math.max(L, 0.5), r));
        this.mesh.setMatrixAt(i, _trbm);
        this.mesh.setColorAt(i, _trbc.setRGB(Math.min(1, b.life * 2), 0, 0));
      }
      this.mesh.count = w;
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }
  // HDR bolt colours: player white-gold (2.6, 2.0, 1.15) -> amber; enemy / AAA red-orange.
  const _ricUp = new THREE.Vector3(0, 1, 0);
  const playerTracers = new Tracers(320, new THREE.Color(2.6, 2.0, 1.15), new THREE.Color(1.0, 0.42, 0.1));
  playerTracers.onGround = (/** @type {any} */ b) => { if (env.ricochet) env.ricochet(b.p, _ricUp, terrainHeight(b.p.x, b.p.z) < 0); };
  const enemyTracers = new Tracers(220, new THREE.Color(2.4, 0.95, 0.45), new THREE.Color(0.85, 0.16, 0.04));

  // M61A1 in the starboard wing-root fairing; rounds converge on the boresight at 1,500 ft.
  const GUN_PORT = new THREE.Vector3(1.45, 0.35, -1.8);
  const CONVERGE_M = 1500 * FT;
  const DISPERSION = 0.008;                                   // 8 mrad cone (diameter)
  C.gunPort = GUN_PORT; C.convergeM = CONVERGE_M;
  const flashTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    const g = x.createRadialGradient(64, 64, 2, 64, 64, 60); g.addColorStop(0, 'rgba(255,255,220,1)'); g.addColorStop(0.3, 'rgba(255,190,80,0.8)'); g.addColorStop(1, 'rgba(255,120,20,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    x.strokeStyle = 'rgba(255,230,160,0.8)'; x.lineWidth = 6;
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4; x.beginPath(); x.moveTo(64 - Math.cos(a) * 60, 64 - Math.sin(a) * 60); x.lineTo(64 + Math.cos(a) * 60, 64 + Math.sin(a) * 60); x.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  // Starboard wing-root muzzle flash: HDR star sprite + forward streak (colour
  // (2.8, 2.1, 1.2) > 1 -> crisp bloom), re-rolled rotation / scale and a fresh
  // 40 ms pulse on every frame that fires rounds.
  const muzzle = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, color: new THREE.Color(2.8, 2.1, 1.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
  muzzle.position.copy(GUN_PORT).add(new THREE.Vector3(0, 0, -0.9));
  muzzle.visible = false;
  jet.add(muzzle);
  const muzzleStreak = new THREE.Sprite(muzzle.material.clone());
  muzzleStreak.position.copy(GUN_PORT).add(new THREE.Vector3(0, 0, -2.4));
  muzzleStreak.visible = false;
  jet.add(muzzleStreak);
  let muzzleT = 0;
  const muzzleLight = new THREE.PointLight(0xffb050, 0, 32, 1.6);   // lights the starboard wing / canopy frame
  scene.add(muzzleLight);                            // keep in scene so hiding jet never changes NUM_POINT_LIGHTS

  const GUN_RATE = 100, BULLET_SPEED = 1050;
  const GUN_HEAT_T = 3.2, GUN_COOL = 0.28, GUN_RESUME = 0.45;
  Object.assign(C, { gunHeat: 0, gunOverheat: false });
  let gunAcc = 0, smokeAcc = 0, steamAcc = 0;
  const _ms0 = new THREE.Vector3(), _ms1 = new THREE.Vector3();
  const _gPort = new THREE.Vector3(), _gUp = new THREE.Vector3(), _gFwd = new THREE.Vector3(), _gRight = new THREE.Vector3();
  const _ricN = new THREE.Vector3();
  const _gBore = new THREE.Vector3(), _gDir = new THREE.Vector3(), _gVel = new THREE.Vector3(), _gSpawn = new THREE.Vector3();
  const _fxBack = new THREE.Vector3(), _fxS = new THREE.Vector3();
  function gunIdle() { muzzle.visible = muzzleStreak.visible = false; muzzleT = 0; muzzleLight.intensity = 0; C.gunFiring = false; }
  /**
   * @param {number} dt @param {boolean} _triggerHeld
   */
  function updateGunHeat(dt, _triggerHeld) {
    if (C.gunFiring) C.gunHeat = Math.min(1, C.gunHeat + dt / GUN_HEAT_T);
    else C.gunHeat = Math.max(0, C.gunHeat - (GUN_COOL + 0.12 * clamp((S.speed - 150) / 200, 0, 1)) * dt);
    if (!C.gunOverheat && C.gunHeat >= 1) {
      C.gunOverheat = true; C.overheats = (C.overheats || 0) + 1;
      say('[ GUN OVERHEAT ] — BARRELS VENTING', 2.2, '#ff4d3d');
      onSfx('overheat', null, 1);
    }
    if (C.gunOverheat && C.gunHeat < GUN_RESUME) { C.gunOverheat = false; say('GUN COOLED — READY', 1.2); }
    // Cooling steam venting from the starboard wing-root gun port.
    if (C.gunOverheat || (C.gunHeat > 0.8 && !C.gunFiring)) {
      steamAcc += dt * (C.gunOverheat ? 60 : 20);
      _gPort.copy(GUN_PORT).applyQuaternion(S.quaternion).add(S.position);
      _gUp.set(0, 1, 0).applyQuaternion(S.quaternion);
      while (steamAcc >= 1) {
        steamAcc -= 1;
        smoke.spawn(spo(_gPort.x, _gPort.y, _gPort.z, S.velocity.x * 0.9 + _gUp.x * 4 + (rand() - 0.5) * 2, S.velocity.y * 0.9 + _gUp.y * 4 + rand() * 2, S.velocity.z * 0.9 + _gUp.z * 4 + (rand() - 0.5) * 2, 0.8 + rand() * 0.6, 0.6, 3.5 + rand() * 2, 0.97, 0.98, 1.0, 0.55, 2.2, 1.2));
      }
    }
  }
  /** @param {number} dt */
  function fireGun(dt) {
    if (C.weaponsLock.gun || (C.mcfg && C.mcfg.freeFlight)) { gunIdle(); return; }
    if (!env.isReady() || C.dead || C.ammo <= 0 || C.reload > 0 || C.gunOverheat) { gunIdle(); return; }
    gunAcc += GUN_RATE * dt;
    _gFwd.set(0, 0, -1).applyQuaternion(S.quaternion);
    _gRight.set(1, 0, 0).applyQuaternion(S.quaternion); _gUp.set(0, 1, 0).applyQuaternion(S.quaternion);
    _gPort.copy(GUN_PORT).applyQuaternion(S.quaternion).add(S.position);
    // Harmonised bore line: from the port to the boresight cross 1,500 ft ahead.
    _gBore.copy(S.position).addScaledVector(_gFwd, CONVERGE_M).sub(_gPort).normalize();
    let n = 0;
    while (gunAcc >= 1 && C.ammo > 0) {
      gunAcc -= 1; C.ammo--; n++; C.gunRounds++;
      if (C.gunRounds % 3 === 0 && env.onGunRound) env.onGunRound(C.gunRounds);     // cockpit stutter-flash every 3rd round
      const r = DISPERSION * 0.5 * Math.sqrt(rand()), th = rand() * Math.PI * 2;  // uniform in the 8 mrad cone
      _gDir.copy(_gBore).addScaledVector(_gRight, Math.cos(th) * r).addScaledVector(_gUp, Math.sin(th) * r).normalize();
      _gVel.copy(_gDir).multiplyScalar(BULLET_SPEED).add(S.velocity);           // muzzle velocity + aircraft velocity
      _gSpawn.copy(_gPort).addScaledVector(_gVel, rand() * dt);
      playerTracers.add(_gSpawn, _gVel, 3.0);                                   // spread rounds through the frame
      if (env.ejectCasing) env.ejectCasing(_gPort, _gRight, _gUp, S.velocity);
    }
    if (C.ammo <= 0) { C.reload = 5; say('WINCHESTER GUN — RELOADING', 2); }
    C.gunFiring = n > 0;
    if (n > 0) {                                                  // fresh 40 ms flash pulse, new star rotation / size
      muzzleT = 0.04;
      muzzle.material.rotation = rand() * Math.PI;
      muzzle.scale.setScalar(1.3 + rand() * 1.5);
      // Streak laid along the bore as seen on screen (camera-facing sprite rotated to the projected muzzle line).
      _ms0.copy(_gPort).project(camera); _ms1.copy(_gPort).addScaledVector(_gBore, 12).project(camera);
      muzzleStreak.material.rotation = Math.atan2(_ms1.y - _ms0.y, (_ms1.x - _ms0.x) * camera.aspect) - Math.PI / 2 + (rand() - 0.5) * 0.12;
      muzzleStreak.scale.set(0.8 + rand() * 0.5, 3.0 + rand() * 2.2, 1);
    }
    muzzleT = Math.max(0, muzzleT - dt);
    muzzle.visible = muzzleStreak.visible = muzzleT > 0;
    muzzleLight.intensity = muzzleT > 0 ? 18 + rand() * 14 : 0;
    if (muzzleLight.intensity > 0) muzzleLight.position.copy(muzzle.position).applyQuaternion(S.quaternion).add(S.position);
    // Cordite gun gas streaming back over the starboard wing.
    smokeAcc += dt * 45;
    while (smokeAcc >= 1) {
      smokeAcc -= 1;
      const g = 0.55 + rand() * 0.12;
      smoke.spawn(spo(_gPort.x + _gRight.x * 0.15, _gPort.y + _gRight.y * 0.15, _gPort.z + _gRight.z * 0.15, S.velocity.x * 0.82 + _gRight.x * 3 + (rand() - 0.5) * 2, S.velocity.y * 0.82 + _gRight.y * 3 + (rand() - 0.5) * 2, S.velocity.z * 0.82 + _gRight.z * 3 + (rand() - 0.5) * 2, 1.0 + rand() * 0.8, 0.7, 4.5 + rand() * 2, g, g, g * 1.02, 0.42, 1.6, 0.4));
    }
  }

  // 20 mm strike: metallic sparks, debris smoke, HUD hit tick, impact rattle.
  /**
   * @param {any} p @param {any} v
   */
  function hitSparks(p, v) {
    if (env.ricochet && v && v.lengthSq() > 1) {
      _ricN.copy(v).normalize().multiplyScalar(-1);
      env.ricochet(p, _ricN, false);
    }
    const back = _fxBack.copy(v).normalize().multiplyScalar(-1);
    for (let i = 0; i < 10; i++) {
      const s = _fxS.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().addScaledVector(back, 0.6).normalize().multiplyScalar(40 + rand() * 90);
      const w = rand();
      fire.spawn(spo(p.x, p.y, p.z, s.x, s.y, s.z, 0.22 + rand() * 0.3, 1.4 + w, 0.4, 1, 0.75 + 0.25 * w, 0.45 + 0.5 * w, 1, 1.2));
    }
    fire.spawn(spo(p.x, p.y, p.z, 0, 0, 0, 0.12, 6, 9, 1, 0.95, 0.8, 1));
    for (let i = 0; i < 2; i++) {
      const g = 0.12 + rand() * 0.06;
      smoke.spawn(spo(p.x, p.y, p.z, (rand() - 0.5) * 8, rand() * 4, (rand() - 0.5) * 8, 1.2 + rand(), 2, 8, g, g, g, 0.6, 1.0, 1));
    }
    C.hitMarker = performance.now();
    onSfx('hit', p, 1);
  }
  return { playerTracers, enemyTracers, fireGun, gunIdle, updateGunHeat, hitSparks, GUN_HEAT_T, GUN_RESUME, GUN_PORT, CONVERGE_M, DISPERSION, Tracers, muzzle, muzzleStreak,
    resetGunAcc() { gunAcc = 0; } };
}

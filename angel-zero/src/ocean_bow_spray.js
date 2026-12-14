// @ts-check
// ANGELS ZERO — Crest-triggered ballistic carrier bow-spray system.
// Samples live ocean waveHeight() at the carrier bow and triggers discrete
// arcing + wind-advected spray bursts on wave crest impacts (zero per-frame allocs).

/**
 * @param {any} THREE
 * @param {{ scene: any, oceanUniforms: any, waveHeight: (x: number, z: number) => number }} opts
 */
export function createBowSpraySystem(THREE, { scene, oceanUniforms, waveHeight }) {
  const N_A = 80;
  const N_B = 6;
  let mode = 'A';
  let prevHBow = 0, hasPrev = false, cooldown = 0, seedCur = 1.37;
  const nextRand = () => { seedCur = (seedCur * 16807) % 2147483647; return (seedCur - 1) / 2147483646; };

  // ---- Option A: GPU-instanced soft-billboard droplet + mist pool ----
  const posScale = new Float32Array(N_A * 4);
  const lifeSeed = new Float32Array(N_A * 4);
  const velA = new Float32Array(N_A * 3);
  const ageA = new Float32Array(N_A);
  const maxAgeA = new Float32Array(N_A);
  const baseScaleA = new Float32Array(N_A);
  let cursorA = 0;

  const geoA = new THREE.PlaneGeometry(1, 1);
  const attrPosA = new THREE.InstancedBufferAttribute(posScale, 4);
  const attrLifeA = new THREE.InstancedBufferAttribute(lifeSeed, 4);
  attrPosA.setUsage(THREE.DynamicDrawUsage);
  attrLifeA.setUsage(THREE.DynamicDrawUsage);
  geoA.setAttribute('aPosScale', attrPosA);
  geoA.setAttribute('aLifeSeed', attrLifeA);

  const matA = new THREE.ShaderMaterial({
    uniforms: oceanUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 aPosScale;
      attribute vec4 aLifeSeed;
      varying vec2 vUv;
      varying vec4 vLifeSeed;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vLifeSeed = aLifeSeed;
        if (aPosScale.w <= 0.001 || aLifeSeed.y <= 0.001) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vWorldPos = vec3(0.0);
          return;
        }
        float c = cos(aLifeSeed.w), s = sin(aLifeSeed.w);
        vec2 rp = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec4 wp = vec4(aPosScale.xyz + (right * rp.x + up * rp.y) * aPosScale.w, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <logdepthbuf_pars_fragment>
      varying vec2 vUv;
      varying vec4 vLifeSeed;
      varying vec3 vWorldPos;
      uniform sampler2D uDetail;
      uniform float uLevel;
      uniform vec3 uFog;
      uniform float uFogD;
      uniform vec3 uCam;
      void main() {
        #include <logdepthbuf_fragment>
        float life = vLifeSeed.x;
        float wAlpha = vLifeSeed.y;
        if (wAlpha <= 0.001) discard;
        vec2 p = vUv * 2.0 - 1.0;
        float r2 = dot(p, p);
        if (r2 > 1.0) discard;
        float radMask = pow(1.0 - r2, 1.65);
        vec2 nuv = vUv * 1.45 + vec2(vLifeSeed.z * 0.37, vLifeSeed.z * 0.71 - life * 0.45);
        float n0 = texture2D(uDetail, nuv).a;
        float n1 = texture2D(uDetail, nuv * 2.3 + vec2(0.41, 0.19)).b;
        float puff = smoothstep(0.16, 0.78, n0 * 0.62 + n1 * 0.38);
        float fade = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.42, 1.0, life));
        float dist = length(uCam - vWorldPos);
        float alpha = clamp(radMask * mix(0.28, 1.0, puff) * fade * wAlpha * smoothstep(18.0, 50.0, dist), 0.0, 0.88);
        if (alpha < 0.015) discard;
        vec3 lit = mix(vec3(0.76, 0.82, 0.86), vec3(0.96, 0.98, 1.0), 0.45 + 0.55 * vUv.y) * (0.88 + 0.16 * puff) * uLevel;
        float fogK = (1.0 - exp(-uFogD * uFogD * dist * dist)) * 0.75;
        gl_FragColor = vec4(mix(lit, uFog, fogK), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });

  const meshA = new THREE.InstancedMesh(geoA, matA, N_A);
  meshA.frustumCulled = false;
  meshA.visible = false;
  scene.add(meshA);

  // ---- Option B: Procedural vertex-displaced multi-sheet spray curtains ----
  const origDirB = new Float32Array(N_B * 4);
  const burstPB = new Float32Array(N_B * 4);
  const shipVelB = new Float32Array(N_B * 4);
  let cursorB = 0;

  const geoB = new THREE.PlaneGeometry(1, 1, 10, 10);
  const attrOrigB = new THREE.InstancedBufferAttribute(origDirB, 4);
  const attrPB = new THREE.InstancedBufferAttribute(burstPB, 4);
  const attrVelB = new THREE.InstancedBufferAttribute(shipVelB, 4);
  attrOrigB.setUsage(THREE.DynamicDrawUsage);
  attrPB.setUsage(THREE.DynamicDrawUsage);
  attrVelB.setUsage(THREE.DynamicDrawUsage);
  geoB.setAttribute('aOriginDir', attrOrigB);
  geoB.setAttribute('aBurstP', attrPB);
  geoB.setAttribute('aShipVel', attrVelB);

  const matB = new THREE.ShaderMaterial({
    uniforms: oceanUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 aOriginDir;
      attribute vec4 aBurstP;
      attribute vec4 aShipVel;
      varying vec2 vUv;
      varying float vAge;
      varying float vAlpha;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vAge = aBurstP.x / max(0.01, aBurstP.y);
        vAlpha = aBurstP.w;
        if (vAlpha <= 0.001 || vAge >= 1.0) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vWorldPos = vec3(0.0);
          return;
        }
        float fx = aOriginDir.w, fz = aShipVel.z;
        vec3 fwd = vec3(fx, 0.0, fz);
        vec3 side = vec3(-fz, 0.0, fx);
        float t = uv.y * aBurstP.x;
        float lat = (uv.x - 0.5) * 2.0;
        vec3 p = aOriginDir.xyz
          + side * (lat * (5.5 + t * aBurstP.z * 0.65))
          + fwd * (uv.y * 5.0 - aShipVel.x * t * 0.45)
          + vec3(aShipVel.w, 0.0, 0.0) * t;
        p.y += aBurstP.z * t * (0.55 + 0.45 * uv.y) - 4.9 * t * t;
        vec4 wp = vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <logdepthbuf_pars_fragment>
      varying vec2 vUv;
      varying float vAge;
      varying float vAlpha;
      varying vec3 vWorldPos;
      uniform sampler2D uDetail;
      uniform float uLevel;
      uniform vec3 uFog;
      uniform float uFogD;
      uniform vec3 uCam;
      void main() {
        #include <logdepthbuf_fragment>
        if (vAlpha <= 0.001 || vAge >= 1.0) discard;
        float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x) * smoothstep(0.0, 0.15, vUv.y) * smoothstep(1.0, 0.65, vUv.y);
        float fbm = texture2D(uDetail, vec2(vUv.x * 3.0, vUv.y * 2.2 - vAge * 0.8)).a;
        float fade = smoothstep(0.0, 0.15, vAge) * (1.0 - smoothstep(0.4, 1.0, vAge));
        float dist = length(uCam - vWorldPos);
        float alpha = clamp(edge * smoothstep(0.22, 0.78, fbm) * fade * vAlpha * 1.4, 0.0, 0.85);
        if (alpha < 0.015) discard;
        vec3 lit = vec3(0.90, 0.94, 0.97) * uLevel;
        float fogK = (1.0 - exp(-uFogD * uFogD * dist * dist)) * 0.75;
        gl_FragColor = vec4(mix(lit, uFog, fogK), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });

  const meshB = new THREE.InstancedMesh(geoB, matB, N_B);
  meshB.frustumCulled = false;
  meshB.visible = false;
  scene.add(meshB);

  function spawnBurst(bowX, bowZ, fx, fz, shipSpd, chop, strength) {
    const sx = -fz, sz = fx; // starboard unit vector
    const wx = oceanUniforms.uWindDir.value.x, wz = oceanUniforms.uWindDir.value.y;
    const count = Math.round(14 + 6 * chop);
    for (let i = 0; i < count; i++) {
      const idx = cursorA; cursorA = (cursorA + 1) % N_A;
      const sideSign = i % 2 === 0 ? 1 : -1;
      const flare = 2.5 + nextRand() * 6.5;
      const aft = -nextRand() * 8.0;
      const p4 = idx * 4, p3 = idx * 3;
      posScale[p4] = bowX + sx * sideSign * flare + fx * aft;
      posScale[p4 + 1] = 1.2 + nextRand() * 2.2;
      posScale[p4 + 2] = bowZ + sz * sideSign * flare + fz * aft;
      baseScaleA[idx] = 4.2 + nextRand() * 6.5 * (0.7 + 0.5 * chop);
      posScale[p4 + 3] = baseScaleA[idx];
      ageA[idx] = 0;
      maxAgeA[idx] = 1.55 + nextRand() * 0.95;
      lifeSeed[p4] = 0;
      lifeSeed[p4 + 1] = (0.48 + 0.40 * nextRand()) * strength;
      lifeSeed[p4 + 2] = nextRand() * 10.0;
      lifeSeed[p4 + 3] = nextRand() * 6.283;
      const vOut = (6.0 + nextRand() * 9.0) * sideSign;
      const vUp = (13.0 + nextRand() * 12.0) * (0.65 + 0.45 * strength);
      const vFwd = shipSpd * 0.25 - nextRand() * 4.0 + wx * 6.0;
      velA[p3] = sx * vOut + fx * vFwd + wx * 4.0;
      velA[p3 + 1] = vUp;
      velA[p3 + 2] = sz * vOut + fz * vFwd + wz * 4.0;
    }
    const ib = cursorB; cursorB = (cursorB + 1) % N_B;
    const b4 = ib * 4;
    origDirB[b4] = bowX; origDirB[b4 + 1] = 1.5; origDirB[b4 + 2] = bowZ; origDirB[b4 + 3] = fx;
    burstPB[b4] = 0.02; burstPB[b4 + 1] = 1.9; burstPB[b4 + 2] = 16.0 * (0.7 + 0.4 * strength); burstPB[b4 + 3] = 0.72 * strength;
    shipVelB[b4] = shipSpd; shipVelB[b4 + 1] = 0; shipVelB[b4 + 2] = fz; shipVelB[b4 + 3] = wx * 5.0;
  }

  let forceEval = false;
  function update(dt, shipA, shipB, shipN, chop) {
    if (shipN === 0 || shipB[0].y <= 0.8 || chop <= 0.15) {
      meshA.visible = false; meshB.visible = false;
      hasPrev = false;
      return;
    }
    const sA = shipA[0], sB = shipB[0];
    const fx = sA.z, fz = sA.w, shipLen = sB.x, shipSpd = sB.y;
    const bowX = sA.x + fx * (shipLen * 0.51);
    const bowZ = sA.y + fz * (shipLen * 0.51);
    const hBow = waveHeight(bowX, bowZ);
    const dhDt = (hasPrev && dt > 1e-4) ? (hBow - prevHBow) / dt : 0;
    prevHBow = hBow; hasPrev = true;
    cooldown = Math.max(0, cooldown - dt);

    const crestThresh = 0.85 - 0.55 * chop;
    const velThresh = 1.35 - 0.65 * chop;
    if (forceEval || (cooldown <= 0 && (hBow > crestThresh || dhDt > velThresh))) {
      const strength = forceEval ? 1.0 : Math.min(1.15, 0.55 + 0.45 * chop + Math.max(0, hBow) * 0.25);
      spawnBurst(bowX, bowZ, fx, fz, shipSpd, chop, strength);
      cooldown = 1.15 + nextRand() * 0.85;
      forceEval = false;
    }

    const wx = oceanUniforms.uWindDir.value.x, wz = oceanUniforms.uWindDir.value.y;
    let activeA = false;
    for (let i = 0; i < N_A; i++) {
      const p4 = i * 4, p3 = i * 3;
      if (lifeSeed[p4 + 1] <= 0.001) continue;
      ageA[i] += dt;
      const t = ageA[i] / Math.max(0.1, maxAgeA[i]);
      if (t >= 1.0) { lifeSeed[p4 + 1] = 0; posScale[p4 + 3] = 0; continue; }
      activeA = true;
      // Gravity + relative wind & aft drag so spray arcs back into the sea and blows past the deck
      velA[p3 + 1] -= 9.81 * dt;
      const drag = Math.min(1, dt * 1.45);
      velA[p3] += (-fx * shipSpd * 0.55 + wx * 9.0 - velA[p3]) * drag;
      velA[p3 + 2] += (-fz * shipSpd * 0.55 + wz * 9.0 - velA[p3 + 2]) * drag;
      posScale[p4] += velA[p3] * dt;
      posScale[p4 + 1] += velA[p3 + 1] * dt;
      posScale[p4 + 2] += velA[p3 + 2] * dt;
      posScale[p4 + 3] = baseScaleA[i] * (0.65 + 1.55 * t);
      lifeSeed[p4] = t;
    }
    let activeB = false;
    for (let i = 0; i < N_B; i++) {
      const b4 = i * 4;
      if (burstPB[b4 + 3] <= 0.001) continue;
      burstPB[b4] += dt;
      if (burstPB[b4] >= burstPB[b4 + 1]) { burstPB[b4 + 3] = 0; continue; }
      activeB = true;
    }

    meshA.visible = mode === 'A' && activeA;
    meshB.visible = mode === 'B' && activeB;
    if (meshA.visible) { attrPosA.needsUpdate = true; attrLifeA.needsUpdate = true; }
    if (meshB.visible) { attrOrigB.needsUpdate = true; attrPB.needsUpdate = true; attrVelB.needsUpdate = true; }
  }

  return {
    update,
    setMode(m) { mode = m === 'B' ? 'B' : 'A'; },
    getMode() { return mode; },
    forceSlamForEval() { forceEval = true; cooldown = 0; },
    dispose() {
      scene.remove(meshA); geoA.dispose(); matA.dispose();
      scene.remove(meshB); geoB.dispose(); matB.dispose();
    }
  };
}

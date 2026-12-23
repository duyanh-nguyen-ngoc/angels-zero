// @ts-check
// ANGELS ZERO — storm god-ray light shafts (Storm Realism Pass, step 1).
//
// Five additive, slanted light shafts falling from the cloud base toward the sea
// along the moon / sun direction, as if the key light breaks through gaps in the
// cloud deck. Each shaft is one quad, axis-locked billboard (its long axis is the
// light direction, it turns about that axis to face the camera). Its foot sits on
// the sea 2.1-5.4 km out on the light's side and it climbs toward the light to the
// cloud base, with camera-proximity feathering so it never pops in close passes.
// Strength comes from the atmosphere preset (`shafts`: DAYLIGHT 0.28, CLOUD_SEA 0.34,
// GOLDEN_HOUR 0.55, STORM_OPS 1.0) with a subtle broken-cloud scatter boost around
// moderate overcast (0.10-0.45) and smooth attenuation under heavy rain overcast (> 0.60).
// At 0 the meshes are hidden.
//
// Built once and never disposed (no per-mission allocations); update() uses module
// scratch only: no `new`, no array/object literals, no closures.

const SHAFTS = [
  // azimuth offset from the light (rad), distance (m), width (m), length (m), phase
  { off: -0.44, d: 2100, w: 520, l: 7400, ph: 0.0 },
  { off: -0.18, d: 3100, w: 680, l: 7800, ph: 1.4 },
  { off: 0.06,  d: 3900, w: 880, l: 8200, ph: 2.7 },
  { off: 0.28,  d: 4700, w: 620, l: 7600, ph: 4.0 },
  { off: 0.48,  d: 5400, w: 560, l: 7200, ph: 5.2 }
];
const CLOUD_BASE = 2900;
const SHAFT_COLOR = 0xaabdd6;
const PEAK = 0.13;                 // additive peak (linear): soft sun beams well below bloom knee (0.88)

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export function createStormFX(THREE, env) {
  const { scene, camera } = env;
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.translate(0, -0.5, 0);       // origin at the top edge (cloud base), extends down -Y
  const meshes = [];
  for (let i = 0; i < SHAFTS.length; i++) {
    const s = SHAFTS[i];
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(SHAFT_COLOR) }, uK: { value: 0 }, uTime: { value: 0 }, uPh: { value: s.ph } },
      vertexShader: `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        varying vec2 vUv;
        varying float vCamDist;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vCamDist = length(mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `
        #include <logdepthbuf_pars_fragment>
        uniform vec3 uColor; uniform float uK; uniform float uTime; uniform float uPh;
        varying vec2 vUv;
        varying float vCamDist;
        void main() {
          #include <logdepthbuf_fragment>
          float x = abs(vUv.x * 2.0 - 1.0);
          float across = pow(max(1.0 - x, 0.0), 2.1) * (0.78 + 0.22 * exp(-x * x * 6.0));
          // brightest just under the deck, feathered softly toward both cloud base and sea
          float along = smoothstep(1.0, 0.80, vUv.y) * smoothstep(0.0, 0.48, vUv.y);
          // camera proximity safety fade for airborne 800-2200 m passes
          float camFade = smoothstep(380.0, 1400.0, vCamDist);
          // slow drifting striations inside the beam (no texture fetch)
          float st = 0.74 + 0.26 * sin(vUv.x * 19.0 + uPh + uTime * 0.11) * sin(vUv.x * 7.0 - uTime * 0.07 + uPh * 1.7);
          float breathe = 0.84 + 0.16 * sin(uTime * 0.23 + uPh);
          float a = across * along * camFade * st * breathe * uK;
          gl_FragColor = vec4(uColor * a, 1.0);
        }`,
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, fog: false, toneMapped: true
    });
    const m = new THREE.Mesh(geo, mat);
    m.matrixAutoUpdate = false; m.frustumCulled = false; m.renderOrder = 2; m.visible = false;
    scene.add(m);
    meshes.push(m);
  }

  const _axis = new THREE.Vector3(), _h = new THREE.Vector3(), _top = new THREE.Vector3();
  const _toCam = new THREE.Vector3(), _x = new THREE.Vector3(), _z = new THREE.Vector3();
  let k = 0, kTarget = 0, time = 0, visible = 0;

  // shafts 0..1 from the preset, overcast 0..1 from the weather overlay.
  // tint: optional hex — cool silver for moon/storm shafts, warm gold for dawn/golden sun shafts.
  const _tint = new THREE.Color();
  function setStrength(shafts, overcast, tint) {
    const oc = Math.max(0, Math.min(1, overcast || 0));
    // Gentle broken-cloud scatter boost around moderate overcast (0.10..0.45),
    // keeping STORM_OPS (overcast 0.5) near full strength, fading smoothly under heavy rain (> 0.60).
    const scatter = 1 + 0.18 * smoothstep(0.0, 0.18, oc) * (1 - smoothstep(0.32, 0.62, oc));
    const heavyFade = 1 - 0.85 * smoothstep(0.60, 0.95, oc);
    kTarget = Math.max(0, shafts || 0) * scatter * heavyFade;
    if (tint !== undefined) { _tint.setHex(tint); for (let i = 0; i < meshes.length; i++) meshes[i].material.uniforms.uColor.value.copy(_tint); }
  }

  // lightDir: unit vector toward the sun / moon (atmosphere's shared SUN_DIR).
  function update(dt, lightDir) {
    time += dt;
    k += (kTarget - k) * Math.min(1, dt * 0.8);
    const on = k > 0.005 && lightDir.y > 0.05;
    visible = on ? meshes.length : 0;
    for (let i = 0; i < meshes.length; i++) meshes[i].visible = on;
    if (!on) return;
    const elevSlant = 0.88 + 0.24 * (1 - smoothstep(0.08, 0.58, lightDir.y));
    _axis.copy(lightDir).negate();                         // shafts fall away from the light
    const ha = Math.atan2(lightDir.x, lightDir.z);         // light azimuth
    const cam = camera.position;
    for (let i = 0; i < meshes.length; i++) {
      const s = SHAFTS[i], m = meshes[i];
      const a = ha + s.off;
      _h.set(Math.sin(a), 0, Math.cos(a));
      // Foot on the sea s.d metres out on the light's side; the beam climbs along the
      // light direction to the cloud base, so the whole shaft stays beyond the foot
      // (a low moon gives long raking beams, never one sweeping over the camera).
      const len = Math.min(s.l, CLOUD_BASE / Math.max(0.12, lightDir.y));
      _top.set(cam.x + _h.x * s.d, 0, cam.z + _h.z * s.d).addScaledVector(lightDir, len);
      // axis-locked billboard: X = axis x toCam, Z = X x axis
      _toCam.copy(cam).sub(_top);
      _x.crossVectors(_axis, _toCam);
      if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0);
      _x.normalize();
      _z.crossVectors(_x, _axis).normalize();
      _x.multiplyScalar(s.w);
      // local Y column = -len * axis: the quad spans local y in [-1, 0], so its far end
      // lands len metres down the light axis from the cloud-base anchor.
      m.matrix.makeBasis(_x, _h.copy(_axis).multiplyScalar(-len), _z);
      m.matrix.setPosition(_top);
      m.matrixWorld.copy(m.matrix);
      m.material.uniforms.uK.value = k * PEAK * elevSlant;
      m.material.uniforms.uTime.value = time;
    }
  }

  return {
    update, setStrength, meshes,
    get strength() { return k; },
    get visibleCount() { return visible; }
  };
}
